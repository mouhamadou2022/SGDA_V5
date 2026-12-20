// lib/ia/agents/checklistFeedbackEngine.ts
// Boucle de feedback : résultats de checklist → recalibrage AERORISQ
// Appelé quand une surveillance passe à "checklist_signee"

'use client'

import { authFetch } from '@/lib/api/authFetch'
import { useAppStore, ProfilRisque } from '@/lib/store'
import {
  computeDomaineConformite,
  mapConformiteToEffectiveness,
  type DomaineConformiteResult,
} from '@/lib/ia/bridge/kitAerorisqBridge'
import { decisionTracker } from '@/lib/ia/decisionTracker'
import { weightController } from '@/lib/ia/weightController'
import type { DecisionOutcome } from '@/lib/ia/evaluateOutcomes'
import { advancedModels } from '@/lib/store/models'
import { profilToFeatures, scoreToLabel } from '@/lib/risque/randomForest'

export interface ChecklistFeedbackReport {
  surveillanceId: string
  aerodromeId: string
  domaines: DomaineConformiteResult[]
  effectivenessParDomaine: Array<{
    domaine: string
    taux: number
    effectiveness: 'efficace' | 'partiel' | 'inefficace'
  }>
  weightAdjustments: number
  decisionsCrees: number
  processedAt: string
}

export interface ItemResultat {
  resultat: string
  domaine: string
}

/**
 * Repli quand la mémoire checklist est vide : aplati la hiérarchie signée
 * (persistée sur la surveillance à la signature) en couples
 * {resultat, domaine}. Sans ce repli, aucune signature n'alimentait le
 * dataset ML (mémoire vide en prod → échantillon jamais créé).
 * Pur et testé.
 */
export function extraireItemsHierarchie(
  hierarchie: Array<{
    nom?: string
    items?: Array<{ resultat?: string }>
    sousDomaines?: Array<{
      nom?: string
      items?: Array<{ resultat?: string }>
      sousSousDomaines?: Array<{ items?: Array<{ resultat?: string }> }>
    }>
  }> | null | undefined,
): ItemResultat[] {
  const items: ItemResultat[] = []
  for (const d of hierarchie || []) {
    const nom = d.nom || 'Sans domaine'
    const ramasser = (liste?: Array<{ resultat?: string }>) => {
      for (const i of liste || []) {
        if (i.resultat) items.push({ resultat: i.resultat, domaine: nom })
      }
    }
    ramasser(d.items)
    for (const sd of d.sousDomaines || []) {
      ramasser(sd.items)
      for (const ssd of sd.sousSousDomaines || []) ramasser(ssd.items)
    }
  }
  return items
}

export class ChecklistFeedbackEngine {
  private initialized = false
  private processedSurveillances = new Set<string>()

  async init(): Promise<void> {
    await decisionTracker.initFromIDB()
    await weightController.initFromIDB()
    this.initialized = true
  }

  isReady(): boolean {
    return this.initialized
  }

    /**
     * Qualité rédactionnelle d'une surveillance : part d'items justifiés
     * (observation/stylet), preuves jointes, NS tous justifiés ou non.
     * L'IA s'entraîne sur la FORME autant que sur le fond.
     */
    private qualiteRedactionnelle(surveillanceId: string): {
      items: number
      justifies: number
      preuves: number
      ns_tous_justifies: boolean
    } {
      const store = useAppStore.getState()
      const surv = store.surveillances.find(s => s.id === surveillanceId)
      const hierarchie = (surv?.checklist_hierarchy || []) as Array<{
        items?: Array<{ observation?: string; observation_stylus_data?: string; fichiers?: Array<unknown>; preuves?: Array<unknown>; resultat?: string }>
        sousDomaines?: Array<{
          items?: Array<{ observation?: string; observation_stylus_data?: string; fichiers?: Array<unknown>; preuves?: Array<unknown>; resultat?: string }>
          sousSousDomaines?: Array<{ items?: Array<{ observation?: string; observation_stylus_data?: string; fichiers?: Array<unknown>; preuves?: Array<unknown>; resultat?: string }> }>
        }>
      }>
      const plats: Array<{ observation?: string; observation_stylus_data?: string; fichiers?: Array<unknown>; preuves?: Array<unknown>; resultat?: string }> = []
      const ramasser = (items?: typeof plats) => { for (const i of items || []) plats.push(i) }
      if (hierarchie.length > 0) {
        for (const d of hierarchie) {
          ramasser(d.items)
          for (const sd of d.sousDomaines || []) {
            ramasser(sd.items)
            for (const ssd of sd.sousSousDomaines || []) ramasser(ssd.items)
          }
        }
      } else {
        const map = (store.checklistItems as Record<string, Array<typeof plats[number]> | undefined> | undefined)?.[surveillanceId]
        ramasser(map)
      }
      const justifie = (i: (typeof plats)[number]) => !!(i.observation || '').trim() || !!(i.observation_stylus_data || '').trim()
      const justifies = plats.filter(justifie).length
      const preuves = plats.reduce((s, i) => s + (i.fichiers || []).length + (i.preuves || []).length, 0)
      const ns = plats.filter(i => (i.resultat || '').toUpperCase() === 'NS')
      return {
        items: plats.length,
        justifies,
        preuves,
        ns_tous_justifies: ns.length === 0 || ns.every(justifie),
      }
    }

    // Crée un échantillon (features du profil avant inspection → niveau réel
    // constaté) : alimente la Random Forest locale + persistance centrale Supabase.
    private async enregistrerEchantillonML(
    aerodromeId: string,
    surveillanceId: string,
    profil: ProfilRisque | undefined,
    domaines: DomaineConformiteResult[]
  ): Promise<void> {
    if (!profil) {
      console.log('[ChecklistFeedback] Pas de profil de risque — échantillon ML ignoré')
      return
    }
    if (this.processedSurveillances.has(surveillanceId)) return

    const totalSA = domaines.reduce((s, d) => s + d.saCount, 0)
    const totalNS = domaines.reduce((s, d) => s + d.nsCount, 0)
    const denom = totalSA + totalNS
    if (denom === 0) {
      console.log('[ChecklistFeedback] Aucun item SA/NS — échantillon ML ignoré')
      return
    }
    this.processedSurveillances.add(surveillanceId)

    // Vérité terrain : taux de conformité global → même échelle que scoreToLabel
    const tauxConformite = Math.round((totalSA / denom) * 100)
    const niveauTerrain = scoreToLabel(tauxConformite)

    // 1) Random Forest locale (IndexedDB navigateur) — déclenche l'auto-entraînement à ≥ 20 échantillons
    try {
      advancedModels.addTrainingSample(profil, niveauTerrain, surveillanceId)
      console.log(`[ChecklistFeedback] Échantillon ML local : formule=${profil.score_global} (${profil.niveau}) → terrain=${tauxConformite}% (${niveauTerrain})`)
    } catch (err) {
      console.warn('[ChecklistFeedback] Erreur addTrainingSample:', err)
    }

    // Qualité rédactionnelle : l'IA apprend aussi COMMENT bien évaluer —
    // items justifiés (observation/stylet), preuves jointes, décisions NS
    // toutes justifiées ou non. Matière première pour : adapter les
    // checklists, évaluer PAC/preuves, rédiger des écarts.
    const qualiteRedaction = this.qualiteRedactionnelle(surveillanceId)

    // 2) Persistance centrale (Supabase ml_samples) — best-effort, pour l'entraînement serveur futur
    try {
      const res = await authFetch('/api/ia/ml-samples', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          aerodrome_id: aerodromeId,
          surveillance_id: surveillanceId,
          features: profilToFeatures(profil),
          label: niveauTerrain,
          contexte: {
            taux_conformite_global: tauxConformite,
            total_sa: totalSA,
            total_ns: totalNS,
            items_evalues: denom,
            score_formule: profil.score_global,
            niveau_formule: profil.niveau,
            domaines: domaines.map((d) => ({ domaine: d.domaine, taux: d.tauxConformite, niveau: d.niveau })),
            qualite_redactionnelle: qualiteRedaction,
          },
        }),
      }).catch((e) => {
        console.warn(`[ChecklistFeedback] POST ml-samples impossible (${surveillanceId}) :`, (e as Error)?.message || e)
        return null
      })
      if (res && !res.ok) {
        console.warn(`[ChecklistFeedback] ml-samples HTTP ${res.status} (${surveillanceId}) — l'échantillon reste en local`)
      }
    } catch {
      console.warn(`[ChecklistFeedback] ml-samples indisponible (${surveillanceId}) — l'échantillon reste en local`)
    }
  }

  async ingestSurveillanceResults(surveillanceId: string): Promise<ChecklistFeedbackReport | null> {
    const store = useAppStore.getState()
    const surveillance = store.surveillances.find(s => s.id === surveillanceId)
    if (!surveillance) {
      console.warn(`[ChecklistFeedback] Surveillance ${surveillanceId} introuvable`)
      return null
    }

    const aerodromeId = surveillance.aerodrome_id
    if (!aerodromeId) {
      console.warn(`[ChecklistFeedback] Surveillance ${surveillanceId} sans aerodrome_id`)
      return null
    }

    const records = store.checklistMemoryRecords.filter(
      r => r.dernier_resultat && r.historique_resultats.some(h => h.surveillance_id === surveillanceId)
    )

    let items: ItemResultat[] = records.map(r => ({
      resultat: r.dernier_resultat || 'NV',
      domaine: r.domaine,
    }))

    // Repli hiérarchie : la mémoire peut être vide (pas encore synchronisée)
    // alors que la checklist signée est persistée sur la surveillance.
    if (items.length === 0) {
      const hierarchie = (surveillance as { checklist_hierarchy?: unknown }).checklist_hierarchy
        || (store.checklistHierarchy as Record<string, unknown> | undefined)?.[surveillanceId]
      items = extraireItemsHierarchie(hierarchie as Parameters<typeof extraireItemsHierarchie>[0])
      if (items.length > 0) {
        console.log(`[ChecklistFeedback] ${surveillanceId}: mémoire vide — repli hiérarchie (${items.length} items)`)
      }
    }

    if (items.length === 0) {
      console.log(`[ChecklistFeedback] Aucun résultat pour surveillance ${surveillanceId}`)
      return null
    }

    const domaines = computeDomaineConformite(items)
    console.log(`[ChecklistFeedback] ${surveillanceId}: ${items.length} items, ${domaines.length} domaines`)

    // ── Échantillon ML labellisé terrain ──
    // Profil AVANT prise en compte des résultats (prédiction de la formule)
    // → conformité réellement constatée. Premier maillon réel de l'apprentissage.
    const profilAvant = store.profilsRisque?.[aerodromeId]
    await this.enregistrerEchantillonML(aerodromeId, surveillanceId, profilAvant, domaines)

    let decisionsCrees = 0
    const effectivenessParDomaine: ChecklistFeedbackReport['effectivenessParDomaine'] = []

    for (const d of domaines) {
      const effectiveness = mapConformiteToEffectiveness(d.tauxConformite)
      effectivenessParDomaine.push({ domaine: d.domaine, taux: d.tauxConformite, effectiveness })

      const record = decisionTracker.enregistrerDecision(aerodromeId, 'type_suggestion', {
        suggestionType: 'resultat_checklist',
        suggestionConfiance: Math.round(d.tauxConformite),
        recommendation: {
          type: 'correctif',
          domaine: d.domaine,
          action: `Conformité ${d.domaine} : ${d.saCount}/${d.saCount + d.nsCount} SA (${d.tauxConformite}%)`,
          justification: d.nsCount > 0
            ? `${d.nsCount} non-conformité(s) sur ${d.saCount + d.nsCount} — taux ${d.tauxConformite}%`
            : `Tous conformes — taux ${d.tauxConformite}%`,
          urgence: d.tauxConformite < 50 ? 'immediate' : d.tauxConformite < 80 ? '3_mois' : 'prochaine_mission',
          confiance: Math.max(50, d.tauxConformite),
        },
      })

      decisionTracker.appliquer(record.id)
      decisionTracker.evaluer(record.id, effectiveness, `Évaluation automatique depuis résultats checklist ${surveillanceId}`)
      decisionsCrees++
    }

    // Recalibrer les poids C1-C5
    const outcomes: DecisionOutcome[] = domaines.map(d => ({
      decision_id: `checklist-${surveillanceId}-${d.domaine}`,
      aerodrome_id: aerodromeId,
      score_before: null,
      score_after_6m: null,
      delta: null,
      effectiveness: mapConformiteToEffectiveness(d.tauxConformite),
      evaluated_at: new Date().toISOString(),
      auto_evaluated: true,
    }))

    // Dimensions réelles du profil (état AVANT prise en compte des résultats) :
    // permet au recalibrage d'attribuer la décision à la dimension réellement
    // la plus faible, plutôt qu'à un c1 figé par une carte de zéros.
    const dimensions = new Map<string, Record<string, number>>()
    if (profilAvant) {
      dimensions.set(aerodromeId, {
        c1: profilAvant.c1,
        c2: profilAvant.c2,
        c3: profilAvant.c3,
        c4: profilAvant.c4,
        c5: profilAvant.c5,
      })
    }

    let weightAdjustments = 0
    try {
      const adjustments = weightController.recalibrateFromOutcomes(outcomes, dimensions)
      weightAdjustments = adjustments.length
    } catch (err) {
      console.warn('[ChecklistFeedback] Erreur recalibrage poids:', err)
    }

    // Recalculer le profil risque
    try {
      const storeNow = useAppStore.getState()
      if (storeNow.recalculerProfilRisque) {
        storeNow.recalculerProfilRisque(aerodromeId)
      }
    } catch {
      // Silently fail
    }

    const report: ChecklistFeedbackReport = {
      surveillanceId,
      aerodromeId,
      domaines,
      effectivenessParDomaine,
      weightAdjustments,
      decisionsCrees,
      processedAt: new Date().toISOString(),
    }

    console.log(`[ChecklistFeedback] Rapport : ${JSON.stringify({
      aerodromeId,
      domaines: domaines.length,
      decisionsCrees,
      weightAdjustments,
    })}`)

    return report
  }
}

export const checklistFeedbackEngine = new ChecklistFeedbackEngine()
