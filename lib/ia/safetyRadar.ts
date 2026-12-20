// lib/ia/safetyRadar.ts
// Safety Radar AERORISQ (Lot 5) — agrégateur de signaux de sécurité.
//
// Réutilise les modèles et moteurs existants : synthetiserModeles (12 modèles),
// complianceEngine, computeHealthIndex, construireGrapheOaci/BowTie et les
// métriques déjà calculées dans ProfilRisque (prédictions, HMM, survie, EVT,
// bayésien, alertes proactives). Aucun nouveau modèle, aucune décision
// automatique : chaque alerte est une aide à la décision soumise à l'humain.

import type { Aerodrome, Ecart, EvenementSecurite, ProfilRisque, Surveillance } from '@/lib/store'
import { synthetiserModeles, type DiagnosticUnifie } from '@/lib/risque/modelSynthesis'
import { complianceEngine } from '@/lib/ia/engines/complianceEngine'
import { computeHealthIndex, type HealthIndexResult } from '@/lib/ia/healthIndex'
import { construireGrapheOaci, type GrapheOaci } from '@/lib/ia/oaciGraph'

export type FamilleRadar =
  | 'risque'
  | 'conformite'
  | 'predictif'
  | 'modeles'
  | 'surveillance'
  | 'donnees'
  | 'barrieres'

export type NiveauRadar = 'critique' | 'eleve' | 'moyen' | 'faible'

export interface AlerteRadar {
  /** Clé stable de déduplication / cycle de vie. */
  id: string
  famille: FamilleRadar
  niveau: NiveauRadar
  /** Priorité 0-100 (plus haut = plus urgent). */
  score: number
  titre: string
  detail: string
  /** Preuves chiffrées / sources de données. */
  preuve: string[]
  actionRecommandee: string
  horizonJours?: number | null
  sourceModele: string
  validationHumaineRequise: true
}

export interface InputRadarSecurite {
  profil: ProfilRisque
  ecarts?: Ecart[]
  surveillances?: Surveillance[]
  evenements?: EvenementSecurite[]
  aerodrome?: Pick<Aerodrome, 'id' | 'code_oaci' | 'nom' | 'statut_sgs'> | null
  sgsNonApplicable?: boolean
  dateReference?: string
}

export interface ResultatRadarSecurite {
  aerodromeId: string
  dateAnalyse: string
  /** Indice de vigilance 0-100 (plus haut = plus urgent). */
  indiceVigilance: number
  niveauGlobal: NiveauRadar
  alertes: AlerteRadar[]
  repartition: Record<FamilleRadar, number>
  healthIndex: HealthIndexResult
  diagnosticModeles: DiagnosticUnifie
  synthese: string
}

const MOIS_MS = 30 * 86400000
const RANG_NIVEAU: Record<NiveauRadar, number> = { critique: 4, eleve: 3, moyen: 2, faible: 1 }

function pct(v?: number | null): number | null {
  if (v === undefined || v === null || Number.isNaN(v)) return null
  const p = v <= 1 ? v * 100 : v
  return Math.min(100, Math.max(0, Math.round(p)))
}

function niveauDepuisScore(score: number): NiveauRadar {
  if (score >= 75) return 'critique'
  if (score >= 55) return 'eleve'
  if (score >= 35) return 'moyen'
  return 'faible'
}

function basculerNiveau(actuel: NiveauRadar, minimum: NiveauRadar): NiveauRadar {
  return RANG_NIVEAU[actuel] >= RANG_NIVEAU[minimum] ? actuel : minimum
}

export function evaluerRadarSecurite(input: InputRadarSecurite): ResultatRadarSecurite {
  const { profil, ecarts = [], surveillances = [], evenements = [], aerodrome } = input
  const maintenant = input.dateReference ? new Date(input.dateReference).getTime() : Date.now()
  const dateRef = Number.isFinite(maintenant) ? maintenant : Date.now()
  const sgsNonApplicable = input.sgsNonApplicable ?? aerodrome?.statut_sgs === 'non_applicable'

  // Modèles existants réutilisés tels quels.
  const diagnosticModeles = synthetiserModeles(profil)
  const healthIndex = computeHealthIndex(profil, sgsNonApplicable ? 'non_applicable' : aerodrome?.statut_sgs)
  const conformite = complianceEngine.analyser(ecarts, surveillances, profil.aerodrome_id)

  let graphe: GrapheOaci | null = null
  if ((profil.bowtie_metrics?.length ?? 0) > 0 || ecarts.length > 0 || evenements.length > 0) {
    try {
      graphe = construireGrapheOaci({
        profil,
        ecarts,
        surveillances,
        evenements,
        statut_sgs: sgsNonApplicable ? 'non_applicable' : aerodrome?.statut_sgs,
      })
    } catch { graphe = null }
  }

  const alertes: AlerteRadar[] = []
  const ajouter = (a: AlerteRadar) => {
    if (!alertes.some(x => x.id === a.id)) alertes.push(a)
  }

  // ── 1. Risque global (score C1-C5 / Health Index) ──────────────────────
  if (profil.score_global < 30) {
    ajouter({
      id: 'risque:critique',
      famille: 'risque',
      niveau: 'critique',
      score: 95,
      titre: 'Score global critique',
      detail: `Le score global est à ${Math.round(profil.score_global)}/100 : la situation exige une action immédiate.`,
      preuve: [`score_global=${Math.round(profil.score_global)}`, `niveau=${profil.niveau}`],
      actionRecommandee: 'Déclencher une mission inopinée et renforcer la surveillance sous 7 jours.',
      horizonJours: 7,
      sourceModele: 'Score global C1-C5 / computeHealthIndex',
      validationHumaineRequise: true,
    })
  } else if (profil.score_global < 50) {
    ajouter({
      id: 'risque:eleve',
      famille: 'risque',
      niveau: 'eleve',
      score: 75,
      titre: 'Score global dégradé',
      detail: `Le score global est à ${Math.round(profil.score_global)}/100 (niveau ${profil.niveau}).`,
      preuve: [`score_global=${Math.round(profil.score_global)}`, `niveau=${profil.niveau}`],
      actionRecommandee: 'Programmer une surveillance renforcée sous 30 jours.',
      horizonJours: 30,
      sourceModele: 'Score global C1-C5 / computeHealthIndex',
      validationHumaineRequise: true,
    })
  } else if (profil.score_global < 65 && profil.tendance === 'baisse') {
    ajouter({
      id: 'risque:vigilance',
      famille: 'risque',
      niveau: 'moyen',
      score: 50,
      titre: 'Profil sous vigilance',
      detail: `Score ${Math.round(profil.score_global)}/100 en baisse : à surveiller de près.`,
      preuve: [`score_global=${Math.round(profil.score_global)}`, 'tendance=baisse'],
      actionRecommandee: 'Maintenir une surveillance rapprochée et suivre les indicateurs.',
      horizonJours: 60,
      sourceModele: 'Score global C1-C5',
      validationHumaineRequise: true,
    })
  }

  // ── 2. Signal proactif existant (computeProactiveAlert persisté) ───────
  if (profil.proactive_alert && profil.proactive_alert.niveau_urgence !== 'info') {
    const u = profil.proactive_alert.niveau_urgence
    const niveau: NiveauRadar = u === 'critique' ? 'critique' : u === 'alerte' ? 'eleve' : 'moyen'
    ajouter({
      id: `predictif:proactive:${u}`,
      famille: 'predictif',
      niveau,
      score: u === 'critique' ? 92 : u === 'alerte' ? 78 : 55,
      titre: profil.proactive_alert.message_court,
      detail: profil.proactive_alert.message_long,
      preuve: [
        `urgence=${u}`,
        `probabilite_degradation_3m=${Math.round(profil.proactive_alert.probabilite_degradation_3m)}%`,
        `probabilite_seuil30_3m=${Math.round(profil.proactive_alert.probabilite_seuil30_3m)}%`,
      ],
      actionRecommandee: profil.proactive_alert.action_suggerer,
      horizonJours: profil.proactive_alert.delai_estime_jours ?? null,
      sourceModele: 'computeProactiveAlert (existant)',
      validationHumaineRequise: true,
    })
  }

  // ── 3. Dynamique / prédictions existantes ──────────────────────────────
  const vitesse = profil.velocity_metrics?.vitesse
  if (typeof vitesse === 'number' && vitesse < -1.5) {
    ajouter({
      id: 'predictif:vitesse',
      famille: 'predictif',
      niveau: vitesse < -3 ? 'critique' : 'eleve',
      score: vitesse < -3 ? 88 : 72,
      titre: 'Dégradation rapide du score',
      detail: `Vitesse de dégradation ${vitesse.toFixed(1)} pts/mois (vigilance ${profil.velocity_metrics?.niveau_vigilance || 'n/a'}).`,
      preuve: [`vitesse=${vitesse.toFixed(1)}`, `tendance=${profil.tendance}`],
      actionRecommandee: 'Analyser les causes de la chute et rapprocher la prochaine échéance de surveillance.',
      horizonJours: 30,
      sourceModele: 'computeVelocityMetrics (existant)',
      validationHumaineRequise: true,
    })
  }

  if (profil.prediction_3m < 35 || (profil.prediction_interval_3m && profil.prediction_interval_3m.lower < 30)) {
    const icBas = profil.prediction_interval_3m?.lower
    ajouter({
      id: 'predictif:projection',
      famille: 'predictif',
      niveau: profil.prediction_3m < 30 ? 'critique' : 'eleve',
      score: profil.prediction_3m < 30 ? 86 : 68,
      titre: 'Projection à 3 mois défavorable',
      detail: `Score projeté à ${Math.round(profil.prediction_3m)}/100 dans 3 mois${icBas != null ? ` (IC95 bas ${Math.round(icBas)})` : ''}.`,
      preuve: [
        `prediction_3m=${Math.round(profil.prediction_3m)}`,
        ...(icBas != null ? [`ic95_lower_3m=${Math.round(icBas)}`] : []),
        `confiance=${Math.round(profil.ensemble_confidence ?? 0)}%`,
      ],
      actionRecommandee: 'Planifier une vérification ciblée sur les critères les plus dégradés.',
      horizonJours: 90,
      sourceModele: 'computeProfilPredictions (existant)',
      validationHumaineRequise: true,
    })
  }

  const inc3 = pct(profil.incident_prediction_3m)
  const inc6 = pct(profil.incident_prediction_6m)
  if ((inc3 !== null && inc3 >= 50) || (inc6 !== null && inc6 >= 60)) {
    ajouter({
      id: 'predictif:incident',
      famille: 'predictif',
      niveau: (inc3 !== null && inc3 >= 70) || (inc6 !== null && inc6 >= 80) ? 'critique' : 'eleve',
      score: Math.max(inc3 ?? 0, inc6 ?? 0) >= 75 ? 84 : 66,
      titre: 'Probabilité d’incident élevée',
      detail: `Probabilité estimée : ${inc3 !== null ? `${inc3}% à 3 mois` : 'n/a'}${inc6 !== null ? `, ${inc6}% à 6 mois` : ''}.`,
      preuve: [
        ...(inc3 !== null ? [`incident_3m=${inc3}%`] : []),
        ...(inc6 !== null ? [`incident_6m=${inc6}%`] : []),
      ],
      actionRecommandee: 'Renforcer la prévention et vérifier les barrières critiques.',
      horizonJours: 30,
      sourceModele: 'computeIncidentPrediction / saisonnier (existant)',
      validationHumaineRequise: true,
    })
  }

  if (profil.hmm_state && (profil.hmm_state.isTransitioning || profil.hmm_state.transitionRisk > 50)) {
    ajouter({
      id: 'predictif:hmm',
      famille: 'predictif',
      niveau: profil.hmm_state.isTransitioning ? 'eleve' : 'moyen',
      score: profil.hmm_state.isTransitioning ? 70 : 50,
      titre: 'Transition de régime détectée (HMM)',
      detail: `HMM : transition ${profil.hmm_state.isTransitioning ? 'en cours' : 'possible'} vers « ${profil.hmm_state.currentStateName} » (risque ${Math.round(profil.hmm_state.transitionRisk)}%).`,
      preuve: [
        `hmm_transition=${profil.hmm_state.isTransitioning}`,
        `hmm_transition_risk=${Math.round(profil.hmm_state.transitionRisk)}%`,
        ...(profil.hmm_state.daysToCritical > 0 ? [`hmm_days_to_critical=${profil.hmm_state.daysToCritical}`] : []),
      ],
      actionRecommandee: 'Vérifier les signaux faibles et anticiper une surveillance ciblée.',
      horizonJours: 30,
      sourceModele: 'HMM (existant)',
      validationHumaineRequise: true,
    })
  }

  if (profil.bayesian_black_swan || (profil.extreme_risk?.isHeavyTailed && profil.extreme_risk.tailRisk > 0.3)) {
    ajouter({
      id: 'predictif:extreme',
      famille: 'predictif',
      niveau: profil.bayesian_black_swan ? 'critique' : 'eleve',
      score: profil.bayesian_black_swan ? 90 : 72,
      titre: profil.bayesian_black_swan ? 'Signal cygne noir' : 'Risque de queue lourde (EVT)',
      detail: profil.bayesian_black_swan
        ? 'Le modèle bayésien signale une configuration de type cygne noir.'
        : `EVT : queue lourde, risque extrême estimé à ${pct(profil.extreme_risk?.tailRisk) ?? 0}%.`,
      preuve: [
        `bayesian_black_swan=${!!profil.bayesian_black_swan}`,
        ...(profil.extreme_risk ? [`evt_tail_risk=${pct(profil.extreme_risk.tailRisk) ?? 0}%`, `evt_heavy_tailed=${profil.extreme_risk.isHeavyTailed}`] : []),
      ],
      actionRecommandee: 'Préparer un scénario de crise et vérifier les mesures d’urgence.',
      horizonJours: 30,
      sourceModele: 'Bayésien dynamique / EVT (existants)',
      validationHumaineRequise: true,
    })
  }

  // ── 4. Conformité (complianceEngine existant) ──────────────────────────
  if (conformite.ecartsCritiques > 0 || conformite.pointsBloquants.length > 0) {
    ajouter({
      id: 'conformite:critique',
      famille: 'conformite',
      niveau: conformite.ecartsCritiques >= 2 ? 'critique' : 'eleve',
      score: conformite.ecartsCritiques >= 2 ? 86 : 70,
      titre: 'Écarts critiques / points bloquants',
      detail: `${conformite.ecartsOuverts} écart(s) ouvert(s) dont ${conformite.ecartsCritiques} critique(s) ; résolution ${conformite.tauxResolution}%.${conformite.pointsBloquants.length ? ` Blocages : ${conformite.pointsBloquants.join(' ; ')}.` : ''}`,
      preuve: [
        `ecarts_ouverts=${conformite.ecartsOuverts}`,
        `ecarts_critiques=${conformite.ecartsCritiques}`,
        `taux_resolution=${conformite.tauxResolution}%`,
        `tendance_conformite=${conformite.tendanceConformite}`,
      ],
      actionRecommandee: 'Traiter en priorité les écarts critiques et relancer les PAC en retard.',
      horizonJours: 30,
      sourceModele: 'complianceEngine (existant)',
      validationHumaineRequise: true,
    })
  } else if (conformite.ecartsOuverts >= 5) {
    ajouter({
      id: 'conformite:volume',
      famille: 'conformite',
      niveau: 'moyen',
      score: 48,
      titre: 'Volume d’écarts ouverts élevé',
      detail: `${conformite.ecartsOuverts} écarts ouverts sans critique immédiat — risque d’accumulation.`,
      preuve: [`ecarts_ouverts=${conformite.ecartsOuverts}`, `tendance_conformite=${conformite.tendanceConformite}`],
      actionRecommandee: 'Planifier le traitement des écarts et suivre les échéances PAC.',
      horizonJours: 60,
      sourceModele: 'complianceEngine (existant)',
      validationHumaineRequise: true,
    })
  }

  // ── 5. Modèles : divergences / confiance insuffisante ──────────────────
  if (diagnosticModeles.signauxContradictoires.length > 0 || diagnosticModeles.confianceGlobale < 40) {
    ajouter({
      id: 'modeles:divergence',
      famille: 'modeles',
      niveau: diagnosticModeles.signauxContradictoires.length > 0 ? 'moyen' : 'moyen',
      score: diagnosticModeles.confianceGlobale < 25 ? 55 : 42,
      titre: diagnosticModeles.signauxContradictoires.length > 0
        ? 'Divergence entre modèles'
        : 'Confiance des modèles faible',
      detail: diagnosticModeles.signauxContradictoires.length > 0
        ? diagnosticModeles.signauxContradictoires.join(' ')
        : `Confiance ensemble de ${diagnosticModeles.confianceGlobale}% sur ${diagnosticModeles.votes.length} modèle(s) actif(s).`,
      preuve: [
        `confiance_ensemble=${diagnosticModeles.confianceGlobale}%`,
        `votes_actifs=${diagnosticModeles.votes.length}`,
        ...diagnosticModeles.signauxContradictoires.slice(0, 2),
      ],
      actionRecommandee: 'Vérifier les données sous-jacentes avant de conclure ; ne pas surinterpréter les prédictions.',
      horizonJours: null,
      sourceModele: 'synthetiserModeles (12 modèles existants)',
      validationHumaineRequise: true,
    })
  }

  // ── 6. Qualité des données ─────────────────────────────────────────────
  if (profil.qualityScore !== undefined && profil.qualityScore < 40) {
    ajouter({
      id: 'donnees:qualite',
      famille: 'donnees',
      niveau: 'moyen',
      score: 45,
      titre: 'Fiabilité des données faible',
      detail: `QualityScore ${Math.round(profil.qualityScore)}/100 (${profil.qualite || 'qualité non qualifiée'}) : données incomplètes ou obsolètes.`,
      preuve: [`qualityScore=${Math.round(profil.qualityScore)}`, `qualite=${profil.qualite || 'n/a'}`],
      actionRecommandee: 'Compléter les données du profil (écarts, surveillances, événements) avant de conclure.',
      horizonJours: null,
      sourceModele: 'computeQualityScore (existant)',
      validationHumaineRequise: true,
    })
  }

  // ── 7. Gap de surveillance (critère repris de vigieRisque) ─────────────
  const survAero = surveillances.filter(s =>
    s.aerodrome_id === profil.aerodrome_id && ['transmise', 'archivee'].includes(String(s.statut)),
  )
  const plusRecenteSurv = survAero
    .map(s => ({ date: s.date_fin || s.date_debut || s.created_at, t: new Date(s.date_fin || s.date_debut || s.created_at).getTime() }))
    .filter(x => Number.isFinite(x.t) && x.t <= dateRef)
    .sort((a, b) => b.t - a.t)[0]
  if (plusRecenteSurv) {
    const moisDepuis = Math.floor((dateRef - plusRecenteSurv.t) / MOIS_MS)
    if (moisDepuis > 12 && (profil.score_global < 40 || profil.tendance === 'baisse')) {
      ajouter({
        id: 'surveillance:ancienne',
        famille: 'surveillance',
        niveau: profil.score_global < 40 ? 'eleve' : 'moyen',
        score: profil.score_global < 40 ? 66 : 50,
        titre: `Aucune surveillance depuis ${moisDepuis} mois`,
        detail: `Dernière surveillance transmise/archivée le ${new Date(plusRecenteSurv.t).toLocaleDateString('fr-FR')} ; score actuel ${Math.round(profil.score_global)}/100.`,
        preuve: [`mois_depuis_derniere_surveillance=${moisDepuis}`, `score=${Math.round(profil.score_global)}`, `tendance=${profil.tendance}`],
        actionRecommandee: 'Planifier une inspection ou une surveillance ciblée.',
        horizonJours: 30,
        sourceModele: 'Critère vigieRisque (existant)',
        validationHumaineRequise: true,
      })
    }
  } else if (surveillances.filter(s => s.aerodrome_id === profil.aerodrome_id).length === 0) {
    ajouter({
      id: 'surveillance:aucune',
      famille: 'surveillance',
      niveau: 'moyen',
      score: 40,
      titre: 'Aucune surveillance enregistrée',
      detail: 'Aucune surveillance transmise ou archivée n’est disponible pour cet aérodrome.',
      preuve: ['surveillances_completees=0'],
      actionRecommandee: 'Vérifier l’historique et programmer une première surveillance si nécessaire.',
      horizonJours: 60,
      sourceModele: 'Critère vigieRisque (existant)',
      validationHumaineRequise: true,
    })
  }

  // ── 8. Barrières Bow-Tie faibles (oaciGraph existant) ──────────────────
  if (graphe && graphe.stats.barrieresFaibles > 0
    && ((profil.bowtie_metrics?.length ?? 0) > 0 || ecarts.length > 0 || evenements.length > 0)) {
    ajouter({
      id: 'barrieres:faibles',
      famille: 'barrieres',
      niveau: graphe.stats.barrieresFaibles >= 3 ? 'eleve' : 'moyen',
      score: graphe.stats.barrieresFaibles >= 3 ? 62 : 45,
      titre: `${graphe.stats.barrieresFaibles} barrière(s) Bow-Tie faible(s)`,
      detail: `Le graphe OACI signale ${graphe.stats.barrieresFaibles} barrière(s) à efficacité < 50 % sur ${graphe.stats.nbBarrieres} barrières analysées.`,
      preuve: [
        `barrieres_faibles=${graphe.stats.barrieresFaibles}`,
        `barrieres_total=${graphe.stats.nbBarrieres}`,
        `domaines_degrades=${graphe.stats.domainesDegrades}`,
      ],
      actionRecommandee: 'Prioriser le renforcement des barrières préventives les plus faibles.',
      horizonJours: 60,
      sourceModele: 'construireGrapheOaci / Bow-Tie (existant)',
      validationHumaineRequise: true,
    })
  }

  alertes.sort((a, b) => b.score - a.score || RANG_NIVEAU[b.niveau] - RANG_NIVEAU[a.niveau])

  const repartition: Record<FamilleRadar, number> = {
    risque: 0, conformite: 0, predictif: 0, modeles: 0, surveillance: 0, donnees: 0, barrieres: 0,
  }
  for (const a of alertes) repartition[a.famille] += 1

  const baseVigilance = Math.max(0, 100 - Math.round(healthIndex.score))
  const maxAlerte = alertes.reduce((m, a) => Math.max(m, a.score), 0)
  const indiceVigilance = Math.max(0, Math.min(100, Math.round(Math.max(baseVigilance, maxAlerte * 0.85))))
  const niveauGlobal = niveauDepuisScore(indiceVigilance)
  const alertesCritiques = alertes.filter(a => a.niveau === 'critique').length
  const alertesElevees = alertes.filter(a => a.niveau === 'eleve').length

  const synthese = alertes.length === 0
    ? `Radar calme : indice de vigilance ${indiceVigilance}/100, aucun signal prioritaire détecté.`
    : `Radar : indice de vigilance ${indiceVigilance}/100 (${niveauGlobal}) — ${alertes.length} signal(aux) dont ${alertesCritiques} critique(s) et ${alertesElevees} élevé(s).`

  return {
    aerodromeId: profil.aerodrome_id,
    dateAnalyse: new Date(dateRef).toISOString(),
    indiceVigilance,
    niveauGlobal,
    alertes,
    repartition,
    healthIndex,
    diagnosticModeles,
    synthese,
  }
}

/** Helper de compatibilité : niveau minimal entre deux niveaux radar. */
export function niveauRadarMaximum(a: NiveauRadar, b: NiveauRadar): NiveauRadar {
  return basculerNiveau(a, b)
}
