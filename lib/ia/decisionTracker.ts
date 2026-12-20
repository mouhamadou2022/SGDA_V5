import { thresholdController } from './thresholdController'
import { authFetch } from '@/lib/api/authFetch'
import { iaStorage, mergeArrayById } from '@/lib/persistence/iaStorage'

export type DecisionStatus = 'pending' | 'applied' | 'dismissed' | 'expired'

import type { EffectivenessRating } from './types'
export type { EffectivenessRating }

interface Recommendation {
  type: 'prioritaire' | 'preventif' | 'correctif' | 'strategique'
  domaine?: string
  sousZone?: string
  zoneDetail?: string
  action: string
  justification: string
  urgence: 'immediate' | '3_mois' | '6_mois' | 'prochaine_mission'
  confiance?: number
  validationRequise?: boolean
}

export interface DecisionRecord {
  id: string
  /** Identifiant de la ligne correspondante dans ia_decisions (UUID serveur).
   *  Absent tant que la création n'a pas été confirmée : les événements suivants
   *  (application, évaluation) sont alors des mises à jour, pas des créations. */
  remoteId?: string
  aerodromeId: string
  date: string
  type: 'recommendation' | 'certificat' | 'declencheur' | 'type_suggestion'
  recommendation?: Recommendation
  certificatAction?: string
  declencheurType?: string
  suggestionType?: string
  suggestionConfiance?: number
  status: DecisionStatus
  effectiveness: EffectivenessRating
  autoEvaluated?: boolean
  effectivenessAuto?: EffectivenessRating
  appliedAt?: string
  commentaire?: string
}

interface DecisionStoreData {
  decisions: DecisionRecord[]
}

const STORAGE_KEY = 'sgda_decision_tracker'
const IDB_STORE = 'decisions' as const

type SyncDecisionCallback = (record: DecisionRecord) => void

export class DecisionTracker {
  private data: DecisionStoreData = { decisions: [] }
  private syncCallback: SyncDecisionCallback | null = null
  private ready: boolean = false
  private pendingQueue: Array<() => void> = []
  // Décisions dont la CRÉATION a déjà été émise mais dont l'UUID serveur n'est
  // pas encore revenu. Sans ce garde-fou, `appliquer`/`evaluer` appelés juste
  // après `enregistrerDecision` (cas du feedback checklist, synchrone)
  // relançaient une création : 3 lignes par décision au lieu d'une.
  private createSent = new Set<string>()
  // Sérialise les recalibrages bayésiens PAR domaine : le read-modify-write de
  // recalibrerDepuisDecision (get → incrément → set) n'est pas atomique ; sans
  // verrou, deux évaluations concurrentes du même domaine perdaient un comptage.
  private bayesCalibQueues: Record<string, Promise<void>> = {}

  constructor() {}

  async initFromIDB(): Promise<void> {
    const stored = await iaStorage.get<DecisionStoreData>(IDB_STORE, STORAGE_KEY)
    if (stored) {
      this.data.decisions = mergeArrayById(this.data.decisions, stored.decisions)
    }
    this.ready = true
    const queue = this.pendingQueue
    this.pendingQueue = []
    queue.forEach(fn => fn())
  }

  private executerOuFile(fn: () => void) {
    if (this.ready) {
      fn()
    } else {
      this.pendingQueue.push(fn)
    }
  }

  onSync(callback: SyncDecisionCallback) {
    this.syncCallback = callback
  }

  /** Émet une synchro : création la première fois, mise à jour ensuite.
   *  Tant que l'UUID serveur n'est pas connu, les événements suivants sont
   *  différés (ils seront rejoués par `setRemoteId` avec l'état courant). */
  private emitSync(record: DecisionRecord): void {
    if (record.remoteId) {
      this.syncCallback?.(record)
      return
    }
    if (this.createSent.has(record.id)) return
    this.createSent.add(record.id)
    this.syncCallback?.(record)
  }

  /** Mémorise l'UUID Supabase renvoyé à la création (persisté, pas de re-sync). */
  setRemoteId(id: string, remoteId: string): void {
    this.executerOuFile(() => {
      const d = this.data.decisions.find(x => x.id === id)
      if (!d || d.remoteId === remoteId) return
      d.remoteId = remoteId
      this.persist()
      // Rattrape les `appliquer`/`evaluer` arrivés pendant la création.
      if (this.createSent.delete(id)) this.syncCallback?.(d)
    })
  }

  /** La création a échoué : on autorise une nouvelle tentative au prochain événement. */
  markCreateFailed(id: string): void {
    this.createSent.delete(id)
  }

  initFromSupabase(records: DecisionRecord[]) {
    if (records.length === 0) return
    const ids = new Set(this.data.decisions.map(d => d.id))
    for (const r of records) {
      if (!ids.has(r.id)) {
        this.data.decisions.push(r)
        ids.add(r.id)
      } else {
        // Réconciliation auto vs manuel : ne pas écraser une évaluation manuelle
        const existing = this.data.decisions.find(d => d.id === r.id)
        if (existing && existing.effectiveness === 'non_evalue' && r.autoEvaluated) {
          existing.effectiveness = r.effectiveness
          existing.effectivenessAuto = r.effectiveness
          existing.autoEvaluated = true
        } else if (existing && r.autoEvaluated && existing.effectiveness !== r.effectiveness) {
          // L'auto-évaluation arrive après une évaluation manuelle différente
          // On garde la manuelle mais on stocke l'auto pour détection de conflit
          existing.effectivenessAuto = r.effectiveness
        } else if (existing && !r.autoEvaluated && !existing.autoEvaluated && existing.effectiveness !== 'non_evalue' && existing.effectiveness !== r.effectiveness) {
          // Deux évaluations manuelles divergentes — on ne les écrase pas
          // On conserve la divergence dans effectivenessAuto pour getEvalConflicts()
          existing.effectivenessAuto = r.effectiveness
        } else if (existing && !r.autoEvaluated && existing.effectiveness === 'non_evalue') {
          // Évaluation manuelle arrive sur un enregistrement non évalué → appliquer
          existing.effectiveness = r.effectiveness
          existing.autoEvaluated = false
        } else if (existing && !r.autoEvaluated && existing.autoEvaluated && existing.effectiveness !== r.effectiveness) {
          // Manuel écrase auto : l'humain a le dernier mot
          // (atteignable désormais : le cas « deux manuelles divergentes » exclut
          //  explicitement existing.autoEvaluated, sinon il captait ce scénario)
          existing.effectiveness = r.effectiveness
          existing.autoEvaluated = false
        }
      }
    }
    this.persist()
  }

  private persist(): void {
    iaStorage.set(IDB_STORE, STORAGE_KEY, this.data)
  }

  enregistrerDecision(
    aerodromeId: string,
    type: DecisionRecord['type'],
    payload: {
      recommendation?: Recommendation
      certificatAction?: string
      declencheurType?: string
      suggestionType?: string
      suggestionConfiance?: number
    },
  ): DecisionRecord {
    const record: DecisionRecord = {
      id: `dec-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`,
      aerodromeId,
      date: new Date().toISOString(),
      type,
      status: 'pending',
      effectiveness: 'non_evalue',
      ...payload,
    }
    this.executerOuFile(() => {
      this.data.decisions.push(record)
      this.persist()
      this.emitSync(record)
    })
    return record
  }

  appliquer(id: string): void {
    this.executerOuFile(() => {
      const d = this.data.decisions.find(x => x.id === id)
      if (d) {
        d.status = 'applied'
        d.appliedAt = new Date().toISOString()
        this.persist()
        this.emitSync(d)
      }
    })
  }

  dismiss(id: string): void {
    this.executerOuFile(() => {
      const d = this.data.decisions.find(x => x.id === id)
      if (d) {
        d.status = 'dismissed'
        this.persist()
        this.emitSync(d)
      }
    })
  }

  evaluer(id: string, rating: EffectivenessRating, commentaire?: string): void {
    this.executerOuFile(() => {
      const d = this.data.decisions.find(x => x.id === id)
      if (d) {
        d.effectiveness = rating
        if (commentaire) d.commentaire = commentaire
        this.persist()
        this.emitSync(d)
        if (rating === 'inefficace') {
          const ancien = thresholdController.scoreAlerteImmediate
          if (ancien < 50) {
            thresholdController.enregistrerAjustementDepuisDecision('recommendation', 'scoreAlerteImmediate', ancien, Math.min(50, ancien + 5), 'Décision évaluée inefficace — remontée du seuil d\'alerte')
          }
        }
        const efficacesRecents = this.data.decisions
          .filter(x => x.effectiveness === 'efficace' && x.status === 'applied')
          .slice(-5)
        if (efficacesRecents.length >= 5) {
          const ancien = thresholdController.scoreAlerteImmediate
          if (ancien > 20) {
            thresholdController.enregistrerAjustementDepuisDecision('recommendation', 'scoreAlerteImmediate', ancien, Math.max(20, ancien - 2), '5 décisions efficaces consécutives — baisse progressive du seuil d\'alerte')
          }
        }
        this.recalibrerDepuisDecision(d).catch(console.error)
      }
    })
  }

  getDecisionsByAerodrome(aerodromeId: string): DecisionRecord[] {
    return this.data.decisions
      .filter(d => d.aerodromeId === aerodromeId)
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
  }

  getEvalConflicts(aerodromeId: string): DecisionRecord[] {
    return this.data.decisions.filter(d =>
      d.aerodromeId === aerodromeId &&
      d.effectiveness !== 'non_evalue' &&
      d.effectivenessAuto !== undefined &&
      d.effectivenessAuto !== d.effectiveness
    )
  }

  getStats(aerodromeId: string): {
    total: number
    appliquees: number
    efficaces: number
    tauxApplication: number
    tauxEfficacite: number
    parType: Record<string, number>
  } {
    const decisions = this.getDecisionsByAerodrome(aerodromeId)
    const total = decisions.length
    const appliquees = decisions.filter(d => d.status === 'applied').length
    const efficaces = decisions.filter(d => d.effectiveness === 'efficace').length
    const parType: Record<string, number> = {}
    for (const d of decisions) {
      parType[d.type] = (parType[d.type] || 0) + 1
    }
    return {
      total,
      appliquees,
      efficaces,
      tauxApplication: total > 0 ? Math.round((appliquees / total) * 100) : 0,
      tauxEfficacite: appliquees > 0 ? Math.round((efficaces / appliquees) * 100) : 0,
      parType,
    }
  }

  private async recalibrerDepuisDecision(record: DecisionRecord): Promise<void> {
    const domaine = record.recommendation?.domaine
    if (!domaine) return
    const storeKey = `cpts_bt-${domaine}`
    // Enchaîne l'exécution par domaine pour éviter la course read-modify-write.
    const precedent = this.bayesCalibQueues[storeKey] ?? Promise.resolve()
    const suivant = precedent.then(() => this.doRecalibrerDepuisDecision(record))
    // Ne jamais casser la chaîne si une exécution échoue
    this.bayesCalibQueues[storeKey] = suivant.catch(() => {})
    return suivant
  }

  private async doRecalibrerDepuisDecision(record: DecisionRecord): Promise<void> {
    const orgStateMap: Record<string, number | undefined> = {
      'efficace': 0,
      // Valeur standard du type EffectivenessRating — 'partiellement_efficace'
      // était une valeur orpheline qui ne matchait rien, donc les outcomes
      // "partiel" ne recalibraient jamais (orgState === undefined → return).
      'partiel': 1,
      'inefficace': 2,
    }
    const orgState = orgStateMap[record.effectiveness]
    if (orgState === undefined) return

    const domaine = record.recommendation?.domaine
    if (!domaine) return

    const storeKey = `cpts_bt-${domaine}`

    const savedData = await iaStorage.get<Record<string, { observations: Record<string, number[]> }>>('bayes_cpts', storeKey) ?? {}

    const orgNodeIds = [
      `charge_travail_bt-${domaine}`,
      `formation_adequation_bt-${domaine}`,
      `supervision_quality_bt-${domaine}`,
    ]

    for (const nodeId of orgNodeIds) {
      if (!savedData[nodeId]) {
        savedData[nodeId] = { observations: { '': [0, 0, 0] } }
      }
      const obs = savedData[nodeId].observations['']
      obs[orgState] = (obs[orgState] || 0) + 1
    }

    await iaStorage.set('bayes_cpts', storeKey, savedData)

    // Push to Supabase (autorité unique)
    const aerodromeId = record.aerodromeId
    if (aerodromeId && typeof fetch !== 'undefined') {
      try {
        const noeuds = orgNodeIds.map(id => ({
          id, nom: id, parents: [], etats: ['faible', 'moyen', 'eleve'],
          type: 'organisationnel',
          cpt: { table: {}, observations: savedData[id]?.observations || { '': [0, 0, 0] } },
        }))
        await authFetch('/api/bayes-cpts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ aerodrome_id: aerodromeId, bow_tie_domaine: domaine, noeuds }),
        })
      } catch {
        // Silently fail — IndexedDB still has the data
      }
    }
  }

  clear(aerodromeId?: string): void {
    if (aerodromeId) {
      this.data.decisions = this.data.decisions.filter(d => d.aerodromeId !== aerodromeId)
    } else {
      this.data.decisions = []
    }
    this.persist()
  }
}

export const decisionTracker = new DecisionTracker()
