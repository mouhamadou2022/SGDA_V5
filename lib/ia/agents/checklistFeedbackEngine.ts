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
import {
  extraireImpactChecklists,
  type ResumePacSurveillance,
  type ResumeSuiviSurveillance,
} from '@/lib/risque/impactChecklists'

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

function resumePacContexte(pac: ResumePacSurveillance) {
  return {
    nb_items: pac.nbItems,
    progression: pac.progression,
    progression_mesures: pac.progressionMesures,
    score_criteres: pac.scoreCriteres,
    efficacite: pac.efficacite,
    conclusions_sa: pac.conclusionsSa,
    conclusions_ns: pac.conclusionsNs,
    mesures_sa: pac.mesuresSa,
    mesures_ns: pac.mesuresNs,
  }
}

function resumeSuiviContexte(suivi: ResumeSuiviSurveillance) {
  return {
    nb_items: suivi.nbItems,
    score_terrain: suivi.scoreTerrain,
    conclusions_sa: suivi.conclusionsSa,
    conclusions_ns: suivi.conclusionsNs,
    en_difficulte: suivi.enDifficulte,
  }
}

export class ChecklistFeedbackEngine {
  private initialized = false
  private processedSurveillances = new Set<string>()
  private processedPacLearning = new Set<string>()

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
    domaines: DomaineConformiteResult[],
    extras?: {
      pac?: ResumePacSurveillance
      suivi?: ResumeSuiviSurveillance
      scoreTerrain?: number | null
      totalSA?: number
      totalNS?: number
      itemsEvalues?: number
      source?: string
    },
  ): Promise<void> {
    if (!profil) {
      console.log('[ChecklistFeedback] Pas de profil de risque — échantillon ML ignoré')
      return
    }
    if (this.processedSurveillances.has(surveillanceId)) return

    const totalSAStandard = domaines.reduce((s, d) => s + d.saCount, 0)
    const totalNSStandard = domaines.reduce((s, d) => s + d.nsCount, 0)
    const denomStandard = totalSAStandard + totalNSStandard
    const totalSA = denomStandard > 0 ? totalSAStandard : (extras?.totalSA ?? 0)
    const totalNS = denomStandard > 0 ? totalNSStandard : (extras?.totalNS ?? 0)
    const denom = totalSA + totalNS
    const scoreTerrainExtra = extras?.scoreTerrain
    if (denom === 0 && (scoreTerrainExtra == null || !Number.isFinite(scoreTerrainExtra))) {
      console.log('[ChecklistFeedback] Aucun item SA/NS — échantillon ML ignoré')
      return
    }
    this.processedSurveillances.add(surveillanceId)

    // Vérité terrain : conformité standard ou efficacité PAC / Suivi des écarts
    // → même échelle que scoreToLabel (100 = risque faible).
    const tauxConformite = scoreTerrainExtra != null && Number.isFinite(scoreTerrainExtra)
      ? Math.round(Math.max(0, Math.min(100, scoreTerrainExtra)))
      : Math.round((totalSA / denom) * 100)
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
            items_evalues: extras?.itemsEvalues ?? denom,
            score_formule: profil.score_global,
            niveau_formule: profil.niveau,
            domaines: domaines.map((d) => ({ domaine: d.domaine, taux: d.tauxConformite, niveau: d.niveau })),
            qualite_redactionnelle: qualiteRedaction,
            source_evaluation: extras?.source || 'standard',
            ...(extras?.pac ? { checklists_pac: resumePacContexte(extras.pac) } : {}),
            ...(extras?.suivi ? { checklists_suivi: resumeSuiviContexte(extras.suivi) } : {}),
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

    const aStandard = items.length > 0
    if (!aStandard) {
      console.log(`[ChecklistFeedback] ${surveillanceId}: aucun item standard — recherche PAC/Suivi`)
    }

    const domaines = aStandard ? computeDomaineConformite(items) : []
    if (aStandard) {
      console.log(`[ChecklistFeedback] ${surveillanceId}: ${items.length} items, ${domaines.length} domaines`)
    }

    // Checklists PAC et Suivi des écarts : progression, critères, conclusions
    // et risque résiduel alimentent le même cycle ML que la checklist standard.
    const impactChecklists = extraireImpactChecklists([surveillance], {
      // Uniquement les checklists signées : évite qu'un appel manuel sur un
      // brouillon n'alimente le dataset ML avec une évaluation provisoire.
      ecarts: store.ecarts,
    })
    const resumeSurv = impactChecklists.parSurveillance[surveillanceId]
    const pac = resumeSurv?.pac
    const suivi = resumeSurv?.suivi
    const aPac = !!pac && (pac.evaluations.length > 0 || pac.nbItems > 0)
    const aSuivi = !!suivi && suivi.nbItems > 0
    if (!aStandard && !aPac && !aSuivi) {
      console.log(`[ChecklistFeedback] Aucun résultat pour surveillance ${surveillanceId}`)
      return null
    }

    const totalSAStandard = domaines.reduce((s, d) => s + d.saCount, 0)
    const totalNSStandard = domaines.reduce((s, d) => s + d.nsCount, 0)
    const denomStandard = totalSAStandard + totalNSStandard
    const tauxStandard = denomStandard > 0 ? Math.round((totalSAStandard / denomStandard) * 100) : null
    const scorePac = aPac && pac
      ? (pac.efficacite ?? pac.progression ?? pac.scoreCriteres)
      : null
    const scoreSuivi = aSuivi && suivi ? suivi.scoreTerrain : null
    const scoresDisponibles = [tauxStandard, scorePac, scoreSuivi]
      .filter((v): v is number => v != null && Number.isFinite(v))
    if (scoresDisponibles.length === 0) {
      console.log(`[ChecklistFeedback] ${surveillanceId}: évaluations présentes mais aucune conclusion exploitable`)
      return null
    }
    const scoreTerrainGlobal = Math.round(
      scoresDisponibles.reduce((a, b) => a + b, 0) / scoresDisponibles.length,
    )
    const nbPacActions = aPac && pac
      ? pac.evaluations.reduce((s, e) => s + (e.nbActions || 0), 0)
      : 0
    const nbSuiviItems = aSuivi && suivi ? suivi.nbItems : 0
    const totalSA = denomStandard > 0
      ? totalSAStandard
      : (aPac && pac ? pac.evaluations.reduce((s, e) => s + (e.nbActionsSa || 0), 0) : 0)
        + (aSuivi && suivi ? suivi.conclusionsSa : 0)
    const totalNS = denomStandard > 0
      ? totalNSStandard
      : (aPac && pac ? pac.evaluations.reduce((s, e) => s + (e.nbActionsNs || 0), 0) : 0)
        + (aSuivi && suivi ? suivi.conclusionsNs : 0)
    const sourceEvaluation = [
      aStandard ? 'standard' : null,
      aPac ? 'pac' : null,
      aSuivi ? 'suivi' : null,
    ].filter(Boolean).join('+')

    // ── Échantillon ML labellisé terrain ──
    // Profil AVANT prise en compte des résultats (prédiction de la formule)
    // → conformité réellement constatée. Premier maillon réel de l'apprentissage.
    const profilAvant = store.profilsRisque?.[aerodromeId]
    await this.enregistrerEchantillonML(aerodromeId, surveillanceId, profilAvant, domaines, {
      pac: aPac ? pac : undefined,
      suivi: aSuivi ? suivi : undefined,
      scoreTerrain: scoreTerrainGlobal,
      totalSA,
      totalNS,
      itemsEvalues: denomStandard + nbPacActions + nbSuiviItems,
      source: sourceEvaluation,
    })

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

    // Résultats PAC / Suivi traités comme des décisions évaluées (mêmes
    // décisionTracker + outcomes que la checklist standard).
    const resultatsChecklists: Array<{
      domaine: string
      score: number
      suggestionType: string
      action: string
      justification: string
      decisionId: string
      moduleTraining: string
      texteTraining: string
    }> = []
    if (aPac && pac && scorePac != null) {
      resultatsChecklists.push({
        domaine: 'PAC',
        score: scorePac,
        suggestionType: 'resultat_checklist_pac',
        action: `Mise en œuvre PAC : progression ${pac.progression != null ? `${Math.round(pac.progression)} %` : 'non renseignée'}${pac.scoreCriteres != null ? `, critères ${Math.round(pac.scoreCriteres)} %` : ''}`,
        justification: `Conclusion SA: ${pac.conclusionsSa}, NS: ${pac.conclusionsNs}, PAC en difficulté: ${pac.evaluations.filter(e => e.conclusion === 'NS' || (typeof e.progression === 'number' && e.progression < 50)).length}`,
        decisionId: `checklist-pac-${surveillanceId}`,
        moduleTraining: 'pac-mise-en-oeuvre',
        texteTraining: `Mise en œuvre PAC — surveillance ${surveillanceId} (${String(surveillance.type || '')}) : ${pac.nbItems} item(s), progression actions ${pac.progression != null ? `${Math.round(pac.progression)} %` : 'non renseignée'}, progression mesures ${pac.progressionMesures != null ? `${Math.round(pac.progressionMesures)} %` : 'non renseignée'}, critères ${pac.scoreCriteres != null ? `${Math.round(pac.scoreCriteres)} %` : 'non évalués'}, efficacité ${Math.round(scorePac)}/100, conclusions SA ${pac.conclusionsSa} / NS ${pac.conclusionsNs}, mesures SA ${pac.mesuresSa} / NS ${pac.mesuresNs}.`,
      })
    }
    if (aSuivi && suivi && scoreSuivi != null) {
      resultatsChecklists.push({
        domaine: 'SUIVI_ECARTS',
        score: scoreSuivi,
        suggestionType: 'resultat_checklist_suivi',
        action: `Suivi des écarts : ${suivi.conclusionsSa} SA, ${suivi.conclusionsNs} NS sur ${suivi.nbItems} écart(s)`,
        justification: `Écarts en difficulté : ${suivi.enDifficulte}; risque résiduel moyen pris en compte par le moteur de profil`,
        decisionId: `checklist-suivi-${surveillanceId}`,
        moduleTraining: 'suivi-ecart',
        texteTraining: `Suivi des écarts — surveillance ${surveillanceId} (${String(surveillance.type || '')}) : ${suivi.nbItems} écart(s) évalué(s), conclusions SA ${suivi.conclusionsSa} / NS ${suivi.conclusionsNs}, score terrain ${Math.round(scoreSuivi)}/100, en difficulté ${suivi.enDifficulte}.`,
      })
    }

    for (const r of resultatsChecklists) {
      const effectiveness = mapConformiteToEffectiveness(r.score)
      effectivenessParDomaine.push({ domaine: r.domaine, taux: Math.round(r.score), effectiveness })
      const record = decisionTracker.enregistrerDecision(aerodromeId, 'type_suggestion', {
        suggestionType: r.suggestionType,
        suggestionConfiance: Math.round(r.score),
        recommendation: {
          type: 'correctif',
          domaine: r.domaine,
          action: r.action,
          justification: r.justification,
          urgence: r.score < 50 ? 'immediate' : r.score < 80 ? '3_mois' : 'prochaine_mission',
          confiance: Math.max(50, r.score),
        },
      })
      decisionTracker.appliquer(record.id)
      decisionTracker.evaluer(record.id, effectiveness, `Évaluation automatique depuis ${r.domaine} ${surveillanceId}`)
      decisionsCrees++
      outcomes.push({
        decision_id: r.decisionId,
        aerodrome_id: aerodromeId,
        score_before: null,
        score_after_6m: null,
        delta: null,
        effectiveness,
        evaluated_at: new Date().toISOString(),
        auto_evaluated: true,
      })
    }

    // Alimentation du dataset d'entraînement (ia_training_dataset) et de
    // l'apprentissage PAC : best-effort, jamais bloquant pour la signature.
    for (const r of resultatsChecklists) {
      try {
        await authFetch('/api/ia/training', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            module: r.moduleTraining,
            texte: r.texteTraining,
            contexte: {
              aerodrome_id: aerodromeId,
              surveillance_id: surveillanceId,
              source_evaluation: sourceEvaluation,
              score_terrain: Math.round(r.score),
            },
          }),
        })
      } catch { /* dataset best-effort */ }
    }

    if (aPac && pac && profilAvant && !this.processedPacLearning.has(surveillanceId)) {
      this.processedPacLearning.add(surveillanceId)
      try {
        const storeNow = useAppStore.getState()
        if (typeof storeNow.enregistrerFeedbackPAC === 'function') {
          const rawItems: any[] = Array.isArray((surveillance as any).checklist_pac?.items)
            ? (surveillance as any).checklist_pac.items
            : []
          for (const ev of pac.evaluations) {
            if (!ev.conclusion) continue
            const ecart = (storeNow.ecarts || []).find(e =>
              (ev.ecartId && e.id === ev.ecartId) || e.reference === ev.reference)
            const criteres = new Set<string>()
            for (const item of rawItems) {
              if (String(item?.reference || 'SANS_REF') !== ev.reference || String(item?.type || '') === 'mesure_atténuation') continue
              const ea = item?.evaluation_action || {}
              for (const k of ['realisation', 'conformitePAC', 'efficacite', 'perennite', 'preuves', 'effetsSecondaires']) {
                if (ea[k] === true) criteres.add(k)
              }
            }
            const decisionInspecteur = ev.conclusion === 'SA' ? 'accepte' : 'refuse'
            const decisionSysteme = (ev.progression ?? 50) >= 60 && (ev.scoreCriteres ?? 50) >= 60 ? 'accepte' : 'refuse'
            const delai = ecart?.delai_regularisation
              ? Math.ceil((new Date(ecart.delai_regularisation).getTime() - Date.now()) / 86400000)
              : 30
            storeNow.enregistrerFeedbackPAC(
              ecart?.id || ev.ecartId || ev.reference,
              aerodromeId,
              {
                score_global: profilAvant.score_global,
                tendance: profilAvant.tendance || 'stable',
                c4: profilAvant.c4,
                nb_ecarts_critiques: (storeNow.ecarts || []).filter(e =>
                  e.aerodrome_id === aerodromeId && e.statut !== 'cloture' && e.niveau_risque === 'critique').length,
                type_inspection: String(surveillance.type || 'mise_oeuvre_pac'),
                delai_restant: Number.isFinite(delai) ? delai : 30,
              },
              [],
              [...criteres],
              decisionSysteme,
              decisionInspecteur,
              decisionSysteme === decisionInspecteur ? 'oui' : 'peu',
              `Checklist mise en œuvre PAC — ${ev.reference}`,
            )
          }
        }
      } catch (err) {
        console.warn('[ChecklistFeedback] Feedback PAC non enregistré:', err)
      }
    }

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
