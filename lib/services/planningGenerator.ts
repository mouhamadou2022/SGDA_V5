// lib/services/planningGenerator.ts
// Générateur centralisé de planning — consolide profil + carry-over + certification
// + carry-over des missions N non clôturées + suggestions AERORISQ.
// Intégration des 6 modèles mathématiques : HMM, Survival, EVT, Negative Binomial, Copulas, Thompson Sampling
//
// Phase 1/2 du plan annuel :
// - score de pertinence traçable par proposition ;
// - seuil minimal et plafond par aérodrome/exercice (règles métier) ;
// - fusion des missions proches d'un même aérodrome ;
// - anti-doublon avec les plannings existants et les propositions refusées.

import type { Planning, ProfilRisque, Ecart, Certification, Homologation, IaSuggestion } from '@/lib/store'
import type { MaturiteSGSDetaillee } from '@/types/checklist'
import { allegerPorteeAutresDomaines, calculerCiblageSgs, type SeuilsSgs } from '@/lib/sgs/ciblage'
import { computeFinalFrequency, suggestMissionType } from '@/lib/risque/frequency'
import { detectAllTriggers } from '@/lib/risque/triggers'
import { detectSurcharge, detectC1Bas } from '@/lib/risque/aggravators'
import { normalizePlanningType } from '@/lib/planning'
import { releveChecklistPAC, releveChecklistEcarts, prochaineEcheanceActions } from '@/lib/domaines'
import { extraireImpactChecklists, niveauEffectifEcart } from '@/lib/risque/impactChecklists'
import { modelCache } from '@/lib/risque/modelCache'
import { lireReglesMetier } from '@/lib/parametres/reglesMetier'
import {
  calculerPertinence,
  compterMissionsExistantes,
  exclurePropositionsRejetees,
  fusionnerPropositions,
  intervallesSeChevauchent,
  missionsACarryOver,
  plafonnerPropositions,
  type PertinencePlanning,
  type PlanningSource,
  type SignauxPertinence,
  type SurveillanceLikePertinence,
} from '@/lib/planning/pertinence'

export type { PlanningSource, PlanningSourceType, PertinencePlanning, NiveauPertinence } from '@/lib/planning/pertinence'
export { estPlanningCloture, SOURCE_LABELS, PERTINENCE_LABELS } from '@/lib/planning/pertinence'

export type PlanningProposal = Omit<Partial<Planning>, 'aerodrome_id' | 'type'> & {
  aerodrome_id: string
  type: Planning['type']
  source: PlanningSource
  pertinence?: PertinencePlanning
  sort_order: number
}

export interface PlanningGeneratorParams {
  aerodromeId: string
  annee: number
  profilRisque?: ProfilRisque
  ecartsActifs?: Ecart[]
  certifications?: Certification[]
  homologations?: Homologation[]
  inspecteurs?: { id: string; prenom: string; nom: string; competences?: any[] }[]
  historiqueSurveillances?: { type: string; date: string; domaines: string[]; score?: number }[]
  statut_sgs?: string
  type_entite?: string
  /** Plannings existants (toutes années) pour carry-over, quota et anti-doublon. */
  planningsActifs?: Planning[]
  /** Surveillances pour déterminer la clôture réelle d'un planning et lire les checklists PAC/Suivi signées. */
  surveillances?: Array<SurveillanceLikePertinence & Record<string, any>>
  /** Suggestions AERORISQ en attente, intégrées au même arbitrage annuel. */
  suggestionsAerorisq?: IaSuggestion[]
  /** Propositions précédemment refusées (anti-régénération). */
  rejetsN1?: Planning[]
  /** Maturité SGS détaillée (éléments -> composantes -> global) pour le crédit SGS. */
  maturite_sgs_detaillee?: MaturiteSGSDetaillee | null
  /** Historique des scores SGS globaux (volatilité pour les seuils dynamiques). */
  historiqueScoresSgs?: number[]
  /** Surcharges de seuils SGS (ia_thresholds). */
  seuilsSgs?: Partial<SeuilsSgs> | null
  /** Nombre d'événements critiques récents (suspend le crédit SGS). */
  evenementsCritiquesRecents?: number
}

export function genererPlanning(params: PlanningGeneratorParams): PlanningProposal[] {
  const {
    aerodromeId, annee, profilRisque, ecartsActifs = [], certifications = [],
    historiqueSurveillances = [], statut_sgs, type_entite,
    homologations = [], planningsActifs = [], surveillances = [],
    suggestionsAerorisq = [], rejetsN1 = [],
    maturite_sgs_detaillee, historiqueScoresSgs, seuilsSgs,
    evenementsCritiquesRecents = 0,
  } = params
  const propositions: PlanningProposal[] = []
  const regles = lireReglesMetier().planning
  const maxMissions = regles.maxMissionsParAerodromeAn ?? 3
  const seuilPertinence = regles.seuilPertinenceMin ?? 45
  const fenetreFusion = regles.fenetreFusionJours ?? 45

  // Applicabilité SGS : non applicable si statut 'non_applicable' OU entité hélistation
  const sgsApplicable = statut_sgs !== 'non_applicable' && type_entite !== 'helistation'
  const exclureSGS = (d: string) => !(d === 'SGS' && !sgsApplicable)

  const ecartsNonClotures = ecartsActifs.filter(e => e.statut !== 'cloture')
  // Effets des checklists PAC / Suivi signées (progression, conclusions,
  // risque résiduel) : même extraction que le moteur de profil.
  const impactChecklists = extraireImpactChecklists(surveillances, { aerodromeId, ecarts: ecartsActifs })
  const niveauEcart = (e: Ecart): string => niveauEffectifEcart(e, impactChecklists) || e.niveau_risque
  const nbEcartsCritiques = ecartsNonClotures.filter(e => niveauEcart(e) === 'critique').length
  // Crédit SGS conditionnel : un SGS mature et stable allège la pression de
  // surveillance ; un écart critique, une baisse ou un élément faible le suspend.
  const ciblageSgs = calculerCiblageSgs(maturite_sgs_detaillee, {
    sgsApplicable,
    typeAerodrome: type_entite,
    historiqueScores: historiqueScoresSgs,
    seuils: seuilsSgs,
    signauxCritiques: {
      ecartsCritiques: nbEcartsCritiques,
      evenementsCritiquesRecents,
      degradationBrutale: profilRisque?.niveau === 'critique'
        || (typeof profilRisque?.score_global === 'number' && profilRisque.score_global < 30),
    },
  })
  const creditSgs = ciblageSgs.creditSgs
  const facteurSgs = ciblageSgs.facteurIntensiteAutresDomaines
  const nbEcartsEleves = ecartsNonClotures.filter(e => niveauEcart(e) === 'eleve').length
  const nbDelaisDepasses = ecartsNonClotures.filter(e => {
    const deadline = e.evaluation_pac?.deadline || e.validation_preuves?.deadline || e.delai_regularisation
    return !!deadline && new Date(deadline).getTime() < Date.now()
  }).length
  const aPacEnRetard = ecartsNonClotures.some(e =>
    releveChecklistPAC(e) && (() => {
      const echeance = prochaineEcheanceActions(e.pac)
      return !!echeance && new Date(echeance).getTime() < Date.now()
    })(),
  )
  const signauxBase: SignauxPertinence = {
    scoreGlobal: profilRisque?.score_global,
    niveauRisque: profilRisque?.niveau,
    ecartsCritiques: nbEcartsCritiques,
    ecartsEleves: nbEcartsEleves,
    delaisDepasses: nbDelaisDepasses,
    aPacEnRetard,
    progressionPac: impactChecklists.pac.progressionMoyenne,
    pacEnSouffrance: impactChecklists.pac.enDifficulte,
  }

  const avecPertinence = (
    prop: PlanningProposal,
    signaux: SignauxPertinence = {},
  ): PlanningProposal => ({
    ...prop,
    pertinence: calculerPertinence(prop.source, { ...signauxBase, ...signaux }),
  })

  // Missions déjà inscrites sur l'année cible (consomment le quota annuel).
  const planningsExistantsN1 = planningsActifs.filter(p => {
    if (p.deleted_at || p.est_proposition || p.statut === 'annulee') return false
    if (p.aerodrome_id !== aerodromeId) return false
    return p.date_debut && !Number.isNaN(new Date(p.date_debut).getTime())
      && new Date(p.date_debut).getFullYear() === annee
  })

  // ── Modèles mathématiques (calculés une fois, réutilisés) ──
  const scoresHistoriques = historiqueSurveillances.filter(h => h.score !== undefined).map(h => h.score!)
  const modelOverrides: {
    hmm?: { currentStateName: string; isTransitioning: boolean; transitionRisk: number; daysToCritical: number }
    survival?: { hazard90d: number; hazard180d: number; medianDays: number }
    evt?: { tailRisk: number; isHeavyTailed: boolean; maxExpected12m: number }
    nb?: { overdispersion: number; dispersionAdjustedMean: number }
    copula?: { kendallTau: number; tailDependence: number; copulaType: string }
    ts?: { recommendedAction: string; successProbability: number }
    modelReason: string[]
  } = { modelReason: [] }

  if (scoresHistoriques.length >= 3 && profilRisque) {
    // Utilise le ModelCache partagé (1 seul calcul pour riskAgent + planningGen)
    try {
      const cached = modelCache.computeAll(aerodromeId, scoresHistoriques, profilRisque)

      if (cached.hmm) {
        modelOverrides.hmm = {
          currentStateName: cached.hmm.currentStateName,
          isTransitioning: cached.hmm.isTransitioning,
          transitionRisk: cached.hmm.transitionRisk,
          daysToCritical: cached.hmm.daysToCritical,
        }
        if (cached.hmm.isTransitioning) modelOverrides.modelReason.push(`HMM: transition silencieuse détectée (risque ${cached.hmm.transitionRisk}%, J-${cached.hmm.daysToCritical})`)
      }

      if (cached.survival) {
        modelOverrides.survival = { hazard90d: cached.survival.hazard90days, hazard180d: cached.survival.hazard180days, medianDays: cached.survival.medianSurvivalDays || 999 }
        if (cached.survival.hazard90days > 0.5) modelOverrides.modelReason.push(`Survival: risque incident à 90j = ${Math.round(cached.survival.hazard90days * 100)}%`)
      }

      if (cached.evt) {
        modelOverrides.evt = { tailRisk: cached.evt.probabilityExtreme, isHeavyTailed: cached.evt.isHeavyTailed, maxExpected12m: cached.evt.maxExpected12m }
        if (cached.evt.isHeavyTailed || cached.evt.probabilityExtreme > 0.1) modelOverrides.modelReason.push(`EVT: distribution à queue lourde, risque extrême ${Math.round(cached.evt.probabilityExtreme * 100)}%`)
      }

      if (cached.nb) {
        const dispRatio = cached.nb.variance / Math.max(cached.nb.mean, 0.01)
        modelOverrides.nb = { overdispersion: Math.min(3, Math.round(dispRatio * 10) / 10), dispersionAdjustedMean: cached.nb.mean }
        if (cached.nb.isOverdispersed) modelOverrides.modelReason.push(`NB: surdispersion détectée (variance/moyenne = ${dispRatio.toFixed(1)})`)
      }

      if (cached.copula) {
        const taus = cached.copula.rankCorrelations
        const meanTau = Math.round(taus.flat().reduce((a, b) => a + b, 0) / Math.max(taus.length * taus[0].length, 1) * 100) / 100
        const maxTail = Math.max(...cached.copula.tailDependence.lower.flat())
        modelOverrides.copula = { kendallTau: meanTau, tailDependence: maxTail, copulaType: 'detected' }
        if (maxTail > 0.3) modelOverrides.modelReason.push(`Copulas: dépendance de queue ${maxTail.toFixed(2)} (τ moyen=${meanTau.toFixed(2)})`)
      }

      if (cached.ts) {
        const recommended = cached.ts.recommend(`${aerodromeId}_${annee}`)
        modelOverrides.ts = { recommendedAction: recommended.id, successProbability: cached.ts.bestProbability }
        modelOverrides.modelReason.push(`TS: action recommandée = ${recommended.name} (${Math.round(cached.ts.bestProbability * 100)}%)`)
      }
    } catch { /* Modèles indisponibles */ }
  }

  // ── SOURCE 0 : Carry-over des missions N non clôturées ──
  // Une mission N est clôturée uniquement quand sa surveillance est clôturée
  // et le rapport transmis à l'exploitant. Sinon elle est reportée sur N+1.
  const missionsReportees = missionsACarryOver(planningsActifs, annee, surveillances)
    .filter(p => p.aerodrome_id === aerodromeId)
  for (const plan of missionsReportees) {
    const liee = surveillances.find(s =>
      (!!plan.surveillance_id && s.id === plan.surveillance_id) || (!!plan.id && s.planning_id === plan.id),
    )
    const sourceDate = plan.date_debut && !Number.isNaN(new Date(plan.date_debut).getTime())
      ? new Date(plan.date_debut)
      : new Date(annee - 1, 0, 15)
    const debut = new Date(annee, sourceDate.getMonth(), sourceDate.getDate() || 1)
    const finSource = plan.date_fin && !Number.isNaN(new Date(plan.date_fin).getTime())
      ? new Date(plan.date_fin)
      : new Date(sourceDate.getTime() + 2 * 86400000)
    let fin = new Date(annee, finSource.getMonth(), finSource.getDate() || 3)
    if (fin.getTime() < debut.getTime()) fin = new Date(debut.getTime() + 2 * 86400000)
    const echeance = new Date(plan.date_fin || plan.date_debut || Date.now()).getTime()
    const joursRetard = Number.isNaN(echeance) ? 0 : Math.max(0, Math.floor((Date.now() - echeance) / 86400000))
    const statutSurv = liee?.statut || 'non démarrée'
    const prop = avecPertinence({
      aerodrome_id: aerodromeId,
      type: normalizePlanningType(plan.type) as Planning['type'],
      date_debut: debut.toISOString(),
      date_fin: fin.toISOString(),
      portee: [...(plan.portee || [])],
      equipe_ids: [...(plan.equipe_ids || [])],
      chef_id: plan.chef_id || '',
      statut: 'planifiee',
      priorite: plan.priorite || 'haute',
      objectifs: `[REPORT ${sourceDate.getFullYear()}] Mission non clôturée reportée sur ${annee}.\n${plan.objectifs || ''}\nStatut planning : ${plan.statut} · Surveillance : ${statutSurv}`,
      observations: `Reportée de ${sourceDate.getFullYear()} : la surveillance liée n'est pas clôturée / rapport non transmis.`,
      est_proposition: true,
      annee_cible: annee,
      declencheur: 'automatique',
      groupes: plan.groupes,
      source: {
        type: 'carryover_surveillance',
        raison: `Mission ${normalizePlanningType(plan.type).replace(/_/g, ' ')} de ${sourceDate.getFullYear()} non clôturée (planning ${plan.statut}, surveillance ${statutSurv})`,
        details: [
          `Mission d'origine : ${plan.date_debut ? new Date(plan.date_debut).toLocaleDateString('fr-FR') : '?'} → ${plan.date_fin ? new Date(plan.date_fin).toLocaleDateString('fr-FR') : '?'}`,
          `Domaines : ${(plan.portee || []).join(', ') || 'non précisés'}`,
          joursRetard > 0 ? `Retard : ${joursRetard} jour(s)` : 'Mission encore ouverte',
        ],
      },
      sort_order: 0,
    }, { joursRetard })
    propositions.push(prop)
  }

  // ── SOURCE 1 : Profil de risque → maintien / périodique / audit ──
  if (profilRisque) {
    const hasPendingPac = ecartsNonClotures.some(e => e.pac && ['pac_attendu', 'pac_soumis'].includes(e.statut))
      || impactChecklists.pac.enDifficulte > 0
      || (impactChecklists.pac.progressionMoyenne !== null && impactChecklists.pac.progressionMoyenne < 60)
    const isCertPhase = historiqueSurveillances.some(h => normalizePlanningType(h.type) === 'certification')

    const riskLevel = profilRisque.niveau === 'critique' ? 'critique'
      : profilRisque.niveau === 'eleve' ? 'eleve'
      : profilRisque.niveau === 'moyen' ? 'moyen'
      : 'faible'

    // Mission type — calculé AVANT la fréquence (multiplicateur par type de mission).
    // Thompson Sampling override si confiance > 70%.
    // Normalisé vers le vocabulaire canonique : le moteur TS peut retourner
    // un identifiant d'action legacy (`programmee`) ou inconnu.
    let missionType = normalizePlanningType(suggestMissionType({
      riskLevel,
      hasCriticalEcarts: nbEcartsCritiques > 0,
      hasPacInProgress: hasPendingPac,
      isCertificationPhase: isCertPhase,
    }))
    if (modelOverrides.ts && modelOverrides.ts.successProbability > 0.7) {
      const tsType = normalizePlanningType(modelOverrides.ts.recommendedAction)
      // N'accepter l'override TS que s'il désigne un vrai type de mission
      const TYPES_MISSION = ['periodique', 'inopine', 'speciale', 'suivi_ecarts', 'mise_oeuvre_pac', 'certification', 'homologation', 'audit_complet', 'urgence', 'maintien']
      if (TYPES_MISSION.includes(tsType)) missionType = tsType
    }

    // Contexte de modulation (triggers + aggravants) issu des signaux disponibles
    const signaux = computeSignauxContexte(ecartsActifs, historiqueSurveillances, profilRisque, impactChecklists)

    const freqResult = computeFinalFrequency({
      riskLevel,
      typeAeroport: profilRisque.infrastructure?.type,
      typeMission: missionType,
      hasCriticalEcarts: nbEcartsCritiques > 0,
      tendance: profilRisque.tendance,
      hasTriggers: signaux.hasTriggers,
      hasAggravators: signaux.hasAggravators,
    })
    let frequence = freqResult.frequencyPerYear || 2
    const freqLabel = freqResult.recommendations?.join(', ') || ''

    // NB → ajustement fréquence basé sur le ratio variance/moyenne (continu, pas binaire)
    if (modelOverrides.nb && modelOverrides.nb.overdispersion > 1) {
      frequence = Math.min(12, Math.round(frequence * modelOverrides.nb.overdispersion))
    }

    // Crédit SGS : si le SGS est mature et stable, on allège la fréquence de
    // surveillance (jamais sous 1 mission/an, jamais en cas de signal critique).
    const frequenceAvantCredit = frequence
    if (creditSgs > 0) {
      frequence = Math.max(1, Math.floor(frequence * facteurSgs))
    }

    // Domaines — Copulas override (élargir si dépendance de queue)
    let domainesPrioritaires: string[]
    if (modelOverrides.copula && modelOverrides.copula.tailDependence > 0.3) {
      // Forte dépendance → tous les domaines sont liés, inspecter large
      domainesPrioritaires = ['SGS', 'SLI', 'PHY', 'OLS', 'ELEC', 'MFP', 'RA', 'COP', 'OPS'].filter(exclureSGS)
    } else {
      domainesPrioritaires = (profilRisque.c3 < 50
        ? ['PHY', 'OLS', 'ELEC', 'MFP']
        : profilRisque.c2 < 50
          ? ['SLI', 'RA', 'COP', 'OPS']
          : ['SLI', 'PHY', 'OLS', 'ELEC', 'MFP', 'RA', 'COP', 'OPS']
      ).filter(exclureSGS)
    }

    // Priorité — HMM + EVT override
    let priorite: Planning['priorite']
    if (modelOverrides.hmm?.isTransitioning || (modelOverrides.evt?.tailRisk ?? 0) > 0.15) {
      priorite = 'critique'
    } else {
      priorite = profilRisque.score_global < 30 ? 'critique'
        : profilRisque.score_global < 50 ? 'haute'
        : profilRisque.score_global < 70 ? 'moyenne'
        : 'basse'
    }

    // Dates — Survival override (placer plus tôt si risque élevé)
    let startMonth = 0
    if (modelOverrides.survival && modelOverrides.survival.hazard90d > 0.5) {
      startMonth = 0 // janvier immédiat
    } else if (modelOverrides.survival && modelOverrides.survival.hazard90d > 0.3) {
      startMonth = 2 // mars
    }

    const intervalle = Math.floor(12 / Math.max(frequence, 1))

    // Crédit SGS : on réduit aussi le nombre de domaines par mission
    // (allègement de la portée des autres domaines), borné pour garder un socle.
    const reductionDomaines = creditSgs > 0 ? Math.min(2, Math.max(1, Math.round(creditSgs * 6))) : 0

    for (let i = 0; i < frequence; i++) {
      const mois = (startMonth + i * intervalle) % 12
      const debut = new Date(annee, mois, 1)
      const fin = new Date(annee, mois, 3)
      const domaines = domainesPrioritaires.slice(0, Math.max(2, Math.min(3 + i - reductionDomaines, 9)))

      const noteSgs = creditSgs > 0
        ? `\n[SGS] Maturité ${ciblageSgs.scoreGlobal ?? '—'}/100 (${ciblageSgs.niveauGlobal || 'mature'}) — crédit SGS ${Math.round(creditSgs * 100)} % : fréquence ${frequenceAvantCredit}→${frequence}/an et portée allégée.`
        : ''
      const objectifs = buildObjectifsProfil(missionType, domaines, profilRisque, freqLabel, '', modelOverrides.modelReason) + noteSgs

      propositions.push(avecPertinence({
        aerodrome_id: aerodromeId,
        type: missionType as Planning['type'],
        date_debut: debut.toISOString(),
        date_fin: fin.toISOString(),
        portee: domaines,
        equipe_ids: [],
        chef_id: '',
        statut: 'planifiee',
        priorite,
        objectifs,
        est_proposition: true,
        annee_cible: annee,
        source: {
          type: 'profil_risque',
          raison: `Fréquence ${freqLabel || `${frequence}/an`} - Score ${profilRisque.score_global}/100 (${profilRisque.niveau})${creditSgs > 0 ? ` - crédit SGS ${Math.round(creditSgs * 100)} %` : ''}${modelOverrides.modelReason.length > 0 ? ' + Modèles ML' : ''}`,
          details: [
            ...domaines.map(d => `Domaine ${d} : C1=${profilRisque.c1} C2=${profilRisque.c2} C3=${profilRisque.c3} C5=${profilRisque.c5}`),
            ...(creditSgs > 0
              ? [`SGS mature : crédit ${Math.round(creditSgs * 100)} % (facteur ${facteurSgs})`, ...ciblageSgs.justifications]
              : ciblageSgs.justifications),
            ...signaux.raisons,
            ...modelOverrides.modelReason,
          ],
        },
        sort_order: priorite === 'critique' ? 0 : priorite === 'haute' ? 1 : 3,
      }))
    }
  }

  // ── SOURCE 2 : Carry-over écarts → suivi_ecarts ──
  // Règle canonique : pré-acceptation + retards SANS acceptation (les
  // retards-acceptés vont en SOURCE 3 — l'accord existe, c'est du suivi PAC).
  const ecartsASuivre = ecartsActifs.filter(e => e.statut !== 'cloture' && releveChecklistEcarts(e))
  if (ecartsASuivre.length > 0) {
    const debut = new Date(annee, 0, 15)
    const fin = new Date(annee, 0, 16)
    const ecartsDetails = ecartsASuivre.map(e => {
      const niveau = niveauEcart(e)
      const ev = impactChecklists.evaluations.find(x =>
        (x.ecartId && e.id && x.ecartId === e.id) || x.reference === e.reference)
      const complement = ev?.risqueResiduel || ev?.conclusion
        ? ` — évaluation: ${ev.conclusion || 'en cours'}${ev.risqueResiduel ? `, résiduel: ${ev.risqueResiduel}` : ''}`
        : ''
      return `Écart ${e.reference} : ${e.libelle?.substring(0, 80) || 'sans libellé'} (${niveau}, statut: ${e.statut}${complement})`
    })
    propositions.push(avecPertinence({
      aerodrome_id: aerodromeId, type: 'suivi_ecarts', date_debut: debut.toISOString(), date_fin: fin.toISOString(),
      portee: [...new Set(ecartsASuivre.map(e => e.domaine).filter(Boolean))] as string[],
      equipe_ids: [], chef_id: '', statut: 'planifiee',
      priorite: ecartsASuivre.some(e => niveauEcart(e) === 'critique') ? 'critique' : 'haute',
      objectifs: `[CARRY-OVER] Suivi de ${ecartsASuivre.length} écart(s).\n${ecartsDetails.join('\n')}`,
      est_proposition: true, annee_cible: annee,
      source: { type: 'carryover_ecart', raison: `${ecartsASuivre.length} écart(s) nécessitent un suivi`, details: ecartsASuivre.map(e => e.reference) },
      sort_order: 1,
    }, {
      ecartsCritiques: ecartsASuivre.filter(e => niveauEcart(e) === 'critique').length,
      ecartsEleves: ecartsASuivre.filter(e => niveauEcart(e) === 'eleve').length,
    }))
  }

  // ── SOURCE 3 : Carry-over PAC → mise_oeuvre_pac ──
  // Règle canonique releveChecklistPAC (acceptés + retards-acceptés).
  // Dates calées sur la plus proche échéance d'action (jamais de 1er
  // février arbitraire) : planifier tôt, déclencher à temps — la garde de
  // lancement (justifierSurveillancePAC) fera respecter les échéances.
  const pacsASuivre = ecartsActifs.filter(e => e.statut !== 'cloture' && releveChecklistPAC(e))
  if (pacsASuivre.length > 0) {
    const echeances = pacsASuivre
      .map(e => prochaineEcheanceActions(e.pac))
      .filter((d): d is string => !!d)
      .sort()
    const cible = echeances.length > 0 ? new Date(echeances[0]) : new Date(annee, 1, 1)
    const debutAnnee = new Date(annee, 0, 1)
    const debut = new Date(Math.max(cible.getTime(), debutAnnee.getTime()))
    const fin = new Date(debut.getTime() + 86400000)
    const pacDetails = pacsASuivre.map(e => {
      const actions = (e.pac?.actions || []).map(a => `  → ${a.description?.substring(0, 60)} (resp: ${a.responsable})`).join('\n')
      const ev = impactChecklists.evaluations.find(x =>
        (x.ecartId && e.id && x.ecartId === e.id) || x.reference === e.reference)
      const suiviPac = ev
        ? `\n  [Checklist PAC] progression: ${ev.progression != null ? `${Math.round(ev.progression)} %` : 'non renseignée'}`
          + `${ev.scoreCriteres != null ? `, critères: ${Math.round(ev.scoreCriteres)} %` : ''}`
          + `${ev.conclusion ? `, conclusion: ${ev.conclusion}` : ''}`
          + `${ev.risqueResiduel ? `, risque résiduel: ${ev.risqueResiduel}` : ''}`
        : ''
      return `Écart ${e.reference} (${niveauEcart(e)}) — PAC v${e.pac?.version || '?'} :\n${actions}${suiviPac}`
    })
    const souffrancePac = pacsASuivre.filter(e => {
      const ev = impactChecklists.evaluations.find(x =>
        (x.ecartId && e.id && x.ecartId === e.id) || x.reference === e.reference)
      return ev?.conclusion === 'NS'
        || ev?.suiteDonnee === 'suivi_renforce'
        || (typeof ev?.progression === 'number' && ev.progression < 50)
    }).length
    const progressionMoyennePac = (() => {
      const vals = pacsASuivre
        .map(e => impactChecklists.evaluations.find(x =>
          (x.ecartId && e.id && x.ecartId === e.id) || x.reference === e.reference))
        .map(ev => ev?.progression)
        .filter((v): v is number => typeof v === 'number')
      if (vals.length === 0) return impactChecklists.pac.progressionMoyenne
      return Math.round(vals.reduce((a, b) => a + b, 0) / vals.length)
    })()
    propositions.push(avecPertinence({
      aerodrome_id: aerodromeId, type: 'mise_oeuvre_pac', date_debut: debut.toISOString(), date_fin: fin.toISOString(),
      portee: [...new Set(pacsASuivre.map(e => e.domaine).filter(Boolean))] as string[],
      equipe_ids: [], chef_id: '', statut: 'planifiee',
      priorite: pacsASuivre.some(e => niveauEcart(e) === 'critique') ? 'critique' : 'haute',
      objectifs: `[CARRY-OVER] Vérification ${pacsASuivre.length} PAC.\n${pacDetails.join('\n\n')}`,
      est_proposition: true, annee_cible: annee,
      source: { type: 'carryover_pac', raison: `${pacsASuivre.length} PAC sans preuves validées`, details: pacsASuivre.map(e => e.reference) },
      sort_order: 2,
    }, {
      ecartsCritiques: pacsASuivre.filter(e => niveauEcart(e) === 'critique').length,
      ecartsEleves: pacsASuivre.filter(e => niveauEcart(e) === 'eleve').length,
      progressionPac: progressionMoyennePac,
      pacEnSouffrance: souffrancePac,
    }))
  }

  // ── SOURCE 4 : Certification → renouvellement ──
  const certsExpirant = (certifications || []).filter(c => {
    if (!c.date_expiration || c.statut_global !== 'certifie') return false
    const expireAt = new Date(c.date_expiration)
    return expireAt >= new Date(annee, 0, 1) && expireAt < new Date(annee + 1, 0, 1)
  })
  for (const cert of certsExpirant) {
    const expireDate = new Date(cert.date_expiration!)
    const reglesPlanning = lireReglesMetier().planning
    const debut = new Date(expireDate.getTime() - reglesPlanning.anticipationRenouvellementCertificationJours * 24 * 60 * 60 * 1000)
    const fin = new Date(debut.getTime() + reglesPlanning.dureeRenouvellementCertificationJours * 24 * 60 * 60 * 1000)
    const joursAvantEcheance = Math.floor((expireDate.getTime() - Date.now()) / 86400000)
    propositions.push(avecPertinence({
      aerodrome_id: aerodromeId, type: 'certification', date_debut: debut.toISOString(), date_fin: fin.toISOString(),
      portee: ['SGS', 'SLI', 'PHY', 'OLS', 'RA', 'ELEC', 'MFP', 'COP', 'OPS'].filter(exclureSGS),
      equipe_ids: [], chef_id: '', statut: 'planifiee', priorite: 'haute',
      objectifs: `[RENOUVELLEMENT] Certification expire le ${expireDate.toLocaleDateString('fr-FR')}.\nPhase 1 sautée → Phase 2.\nTous domaines + SGS.`,
      est_proposition: true, annee_cible: annee, declencheur: 'renouvellement',
      source: { type: 'certification_renouvellement', raison: `Certificat expire le ${expireDate.toLocaleDateString('fr-FR')}`, details: [`Numéro: ${cert.numero_cert || 'N/A'}`] },
      sort_order: 1,
    }, { joursAvantEcheance }))
  }

  // ── SOURCE 5 : Homologation → renouvellement ──
  const homosExpirant = (homologations || []).filter(h => {
    const expiration = h.date_expiration || h.phases_data?.phase3?.date_expiration
    const statut = h.statut_global || (h.phases_data?.phase3?.numero_decision ? 'homologue' : 'en_cours')
    if (!expiration || (statut !== 'homologue' && statut !== 'en_cours')) return false
    const expireAt = new Date(expiration)
    return expireAt >= new Date(annee, 0, 1) && expireAt < new Date(annee + 1, 0, 1)
  })
  for (const homo of homosExpirant) {
    const expiration = (homo.date_expiration || homo.phases_data?.phase3?.date_expiration) as string
    const expireDate = new Date(expiration)
    const reglesPlanning = lireReglesMetier().planning
    const debut = new Date(expireDate.getTime() - reglesPlanning.anticipationRenouvellementCertificationJours * 24 * 60 * 60 * 1000)
    const fin = new Date(debut.getTime() + reglesPlanning.dureeRenouvellementCertificationJours * 24 * 60 * 60 * 1000)
    const joursAvantEcheance = Math.floor((expireDate.getTime() - Date.now()) / 86400000)
    propositions.push(avecPertinence({
      aerodrome_id: aerodromeId, type: 'homologation', date_debut: debut.toISOString(), date_fin: fin.toISOString(),
      portee: ['SGS', 'SLI', 'PHY', 'OLS', 'RA', 'ELEC', 'MFP', 'COP', 'OPS'].filter(exclureSGS),
      equipe_ids: [], chef_id: '', statut: 'planifiee', priorite: 'haute',
      objectifs: `[RENOUVELLEMENT] Homologation ${homo.reference || ''} expire le ${expireDate.toLocaleDateString('fr-FR')}.\nVérification de renouvellement à programmer.`,
      est_proposition: true, annee_cible: annee, declencheur: 'renouvellement',
      source: { type: 'homologation_renouvellement', raison: `Homologation expire le ${expireDate.toLocaleDateString('fr-FR')}`, details: [`Référence: ${homo.reference || 'N/A'}`] },
      sort_order: 1,
    }, { joursAvantEcheance }))
  }

  // ── SOURCE 6 : Suggestions AERORISQ (même arbitrage que les autres sources) ──
  for (const suggestion of suggestionsAerorisq) {
    if (suggestion.aerodrome_id !== aerodromeId) continue
    const sourceDate = new Date(suggestion.date_debut)
    if (Number.isNaN(sourceDate.getTime()) || sourceDate.getFullYear() > annee) continue
    const debut = sourceDate.getFullYear() === annee
      ? sourceDate
      : new Date(annee, sourceDate.getMonth(), sourceDate.getDate() || 1)
    const finSource = new Date(suggestion.date_fin)
    const fin = Number.isNaN(finSource.getTime())
      ? new Date(debut.getTime() + 2 * 86400000)
      : new Date(annee, finSource.getMonth(), finSource.getDate() || 3)
    if (fin.getTime() < debut.getTime()) fin.setTime(debut.getTime() + 2 * 86400000)
    // Crédit SGS : la proposition AERORISQ hérite du même allègement de portée
    // et de la même justification traçable que les autres sources.
    const porteeSuggestion = creditSgs > 0
      ? allegerPorteeAutresDomaines(suggestion.portee || [], creditSgs)
      : [...(suggestion.portee || [])]
    const bonusSgs = creditSgs > 0 ? Math.round(creditSgs * 100) : 0
    const objectifsSuggestion = suggestion.objectifs || `[AERORISQ] ${suggestion.raison || 'Suggestion de surveillance'}`
    const objectifsAvecCredit = creditSgs > 0 && !/crédit sgs/i.test(objectifsSuggestion)
      ? `${objectifsSuggestion}\n[SGS] Maturité ${ciblageSgs.scoreGlobal ?? '—'}/100 (${ciblageSgs.niveauGlobal || 'mature'}) — crédit SGS ${bonusSgs} % : portée allégée (1 à 2 domaines retirés).`
      : objectifsSuggestion
    const raisonBase = suggestion.raison || 'Suggestion AERORISQ en attente'
    propositions.push(avecPertinence({
      aerodrome_id: aerodromeId,
      type: normalizePlanningType(suggestion.type) as Planning['type'],
      date_debut: debut.toISOString(),
      date_fin: fin.toISOString(),
      portee: porteeSuggestion,
      equipe_ids: [...(suggestion.equipe_ids || [])],
      chef_id: suggestion.chef_id || '',
      statut: 'planifiee',
      priorite: suggestion.priorite || 'moyenne',
      objectifs: objectifsAvecCredit,
      observations: suggestion.raison,
      est_proposition: true,
      annee_cible: annee,
      source: {
        type: 'suggestion_aerorisq',
        raison: creditSgs > 0 && !/crédit sgs/i.test(raisonBase)
          ? `${raisonBase} · SGS mature : crédit ${bonusSgs} % (portée allégée)`
          : raisonBase,
        details: [
          ...(creditSgs > 0
            ? [`SGS mature : crédit ${bonusSgs} % (facteur ${facteurSgs})`, ...ciblageSgs.justifications]
            : []),
          `Source AERORISQ : ${suggestion.source}`,
          `Confiance : ${Math.round((suggestion.confiance || 0) * 100)} %`,
          ...(suggestion.equipe_justification ? [suggestion.equipe_justification] : []),
        ],
      },
      sort_order: 3,
    }, { confiance: suggestion.confiance }))
  }

  // ── Filtres et consolidation du plan annuel ──
  // 1. Anti-doublon avec les missions déjà inscrites sur l'exercice cible
  //    (même aérodrome, même type et périodes qui se chevauchent).
  const sansDoublonExistant = propositions.filter(prop => !planningsExistantsN1.some(existant =>
    existingMemeType(existant, prop) && intervallesSeChevauchent(existant, prop),
  ))

  // 2. Anti-régénération des propositions explicitement refusées.
  const horsRejets = exclurePropositionsRejetees(sansDoublonExistant, rejetsN1)

  // 3. Seuil de pertinence : pas de mission automatique sous le seuil.
  const pertinentes = horsRejets.filter(p => (p.pertinence?.score ?? 0) >= seuilPertinence)

  // 4. Fusion des missions proches (même aérodrome/type) pour éviter la prolifération.
  const fusionnees = fusionnerPropositions(pertinentes, fenetreFusion)

  // 5. Plafond paramétrable par aérodrome/exercice (déduit des missions déjà inscrites).
  const existantsParAerodrome = compterMissionsExistantes(planningsActifs, annee, surveillances)
  const plafonnees = plafonnerPropositions(fusionnees, maxMissions, existantsParAerodrome)

  return plafonnees.sort((a, b) => {
    if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order
    return new Date(a.date_debut || '').getTime() - new Date(b.date_debut || '').getTime()
  })
}

function existingMemeType(a: Planning, b: PlanningProposal): boolean {
  return normalizePlanningType(a.type) === normalizePlanningType(b.type)
}

/**
 * Dérive le contexte de modulation de fréquence (triggers + aggravants) à
 * partir des seuls signaux réellement disponibles au générateur.
 * Les facteurs non alimentés (incidents, changement d'exploitant, rotation,
 * absence de formation/barrière) restent inactifs faute de données.
 * `ecart_critique` est exclu des triggers car déjà porté par `hasCriticalEcarts`.
 */
function computeSignauxContexte(
  ecartsActifs: Ecart[],
  historiqueSurveillances: { type: string; date: string; domaines: string[]; score?: number }[],
  profilRisque: ProfilRisque,
  impactChecklists?: ReturnType<typeof extraireImpactChecklists>,
): { hasTriggers: boolean; hasAggravators: boolean; raisons: string[] } {
  const actifs = ecartsActifs.filter(e => e.statut !== 'cloture')
  const nbEcartsCritiques = actifs.filter(e =>
    (impactChecklists ? niveauEffectifEcart(e, impactChecklists) : null) === 'critique'
    || (!impactChecklists && e.niveau_risque === 'critique'),
  ).length
  const now = Date.now()

  const nbDelaisDepasses = actifs.filter(e => {
    const deadline = e.evaluation_pac?.deadline || e.validation_preuves?.deadline || e.delai_regularisation
    return !!deadline && new Date(deadline).getTime() < now
  }).length

  const dates = historiqueSurveillances
    .map(h => new Date(h.date).getTime())
    .filter(t => !Number.isNaN(t))
  const joursDepuisDerniereInspection = dates.length > 0
    ? Math.floor((now - Math.max(...dates)) / 86400000)
    : null

  const triggersRetenus = detectAllTriggers({
    nbEcartsCritiques,
    nbDelaisDepasses,
    nbIncidentsRecents: 0,
    moisDepuisChangement: null,
    joursDepuisDerniereInspection,
  }).filter(t => t.actif && t.type !== 'ecart_critique')

  const aggravatorsRetenus = [
    detectSurcharge(actifs.length),
    detectC1Bas(profilRisque.c1),
  ].filter(a => a.actif)
  const pacEnSouffrance = impactChecklists?.pac.enDifficulte || 0
  const raisonsAggravants = aggravatorsRetenus.map(f => f.description)
  if (pacEnSouffrance > 0) {
    raisonsAggravants.push(`${pacEnSouffrance} PAC en difficulté (checklist mise en œuvre PAC)`)
  }

  return {
    hasTriggers: triggersRetenus.length > 0,
    hasAggravators: aggravatorsRetenus.length > 0 || pacEnSouffrance > 0,
    raisons: [...triggersRetenus.map(f => f.description), ...raisonsAggravants],
  }
}

function buildObjectifsProfil(type: string, domaines: string[], profil: ProfilRisque, freqJust: string, typeJust: string, mlReasons: string[]): string {
  const details: string[] = []
  details.push(`[PROFIL] Score: ${profil.score_global}/100 (${profil.niveau})`)
  details.push(`C1=${profil.c1} C2=${profil.c2} C3=${profil.c3} C4=${profil.c4} C5=${profil.c5}`)
  details.push(`Domaines: ${domaines.join(', ')}`)
  if (freqJust) details.push(`Fréquence: ${freqJust}`)
  if (typeJust) details.push(`Type: ${type}`)
  if (mlReasons.length > 0) details.push(`[ML] ${mlReasons.join(' | ')}`)
  return details.join('\n')
}

export function genererResumeExploitant(propositions: PlanningProposal[], aerodromeNom: string, annee: number): string {
  if (propositions.length === 0) return `Aucune inspection planifiée pour ${aerodromeNom} en ${annee}.`
  const parType: Record<string, PlanningProposal[]> = {}
  for (const p of propositions) { const t = p.type || 'autre'; if (!parType[t]) parType[t] = []; parType[t].push(p) }
  const lignes: string[] = []
  lignes.push(`Plan de surveillance ${annee} — ${aerodromeNom}`)
  lignes.push(`Total : ${propositions.length} inspection(s)\n`)
  for (const [type, props] of Object.entries(parType)) {
    const label = type === 'suivi_ecarts' ? 'Suivi des écarts' : type === 'mise_oeuvre_pac' ? 'Mise en œuvre PAC' : type === 'certification' ? 'Certification' : type === 'maintien' ? 'Maintien' : type === 'audit_complet' ? 'Audit complet' : 'Périodique'
    lignes.push(`${label} (${props.length}) :`)
    for (const p of props) {
      const debut = p.date_debut ? new Date(p.date_debut).toLocaleDateString('fr-FR') : '?'
      const fin = p.date_fin ? new Date(p.date_fin).toLocaleDateString('fr-FR') : '?'
      lignes.push(`  ${debut} → ${fin} — ${p.source.raison}`)
    }
    lignes.push('')
  }
  return lignes.join('\n')
}
