// lib/services/planningGenerator.ts
// Générateur centralisé de planning — consolide profil + carry-over + certification
// Intégration des 6 modèles mathématiques : HMM, Survival, EVT, Negative Binomial, Copulas, Thompson Sampling

import type { Planning, ProfilRisque, Ecart, Certification, Homologation } from '@/lib/store'
import { computeFinalFrequency, suggestMissionType } from '@/lib/risque/frequency'
import { detectAllTriggers } from '@/lib/risque/triggers'
import { detectSurcharge, detectC1Bas } from '@/lib/risque/aggravators'
import { normalizePlanningType } from '@/lib/planning'
import { releveChecklistPAC, releveChecklistEcarts, prochaineEcheanceActions } from '@/lib/domaines'
import { modelCache } from '@/lib/risque/modelCache'
import { lireReglesMetier } from '@/lib/parametres/reglesMetier'

export interface PlanningSource {
  type: 'profil_risque' | 'carryover_ecart' | 'carryover_pac' | 'certification_renouvellement' | 'injection'
  raison: string
  details?: string[]
}

export interface PlanningProposal extends Partial<Planning> {
  source: PlanningSource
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
}

export function genererPlanning(params: PlanningGeneratorParams): PlanningProposal[] {
  const { aerodromeId, annee, profilRisque, ecartsActifs = [], certifications = [], historiqueSurveillances = [], statut_sgs, type_entite } = params
  const propositions: PlanningProposal[] = []

  // Applicabilité SGS : non applicable si statut 'non_applicable' OU entité hélistation
  const sgsApplicable = statut_sgs !== 'non_applicable' && type_entite !== 'helistation'
  const exclureSGS = (d: string) => !(d === 'SGS' && !sgsApplicable)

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

  // ── SOURCE 1 : Profil de risque → maintien / périodique / audit ──
  if (profilRisque) {
    const nbEcartsCritiques = ecartsActifs.filter(e => e.niveau_risque === 'critique').length
    const hasPendingPac = ecartsActifs.some(e => e.pac && ['pac_attendu', 'pac_soumis'].includes(e.statut))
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
    const signaux = computeSignauxContexte(ecartsActifs, historiqueSurveillances, profilRisque)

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

    for (let i = 0; i < frequence; i++) {
      const mois = (startMonth + i * intervalle) % 12
      const debut = new Date(annee, mois, 1)
      const fin = new Date(annee, mois, 3)
      const domaines = domainesPrioritaires.slice(0, Math.min(3 + i, 9))

      const objectifs = buildObjectifsProfil(missionType, domaines, profilRisque, freqLabel, '', modelOverrides.modelReason)

      propositions.push({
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
          raison: `Fréquence ${freqLabel || `${frequence}/an`} — Score ${profilRisque.score_global}/100 (${profilRisque.niveau})${modelOverrides.modelReason.length > 0 ? ' + Modèles ML' : ''}`,
          details: [...domaines.map(d => `Domaine ${d} : C1=${profilRisque.c1} C2=${profilRisque.c2} C3=${profilRisque.c3} C5=${profilRisque.c5}`), ...signaux.raisons, ...modelOverrides.modelReason],
        },
        sort_order: priorite === 'critique' ? 0 : priorite === 'haute' ? 1 : 3,
      })
    }
  }

  // ── SOURCE 2 : Carry-over écarts → suivi_ecarts ──
  // Règle canonique : pré-acceptation + retards SANS acceptation (les
  // retards-acceptés vont en SOURCE 3 — l'accord existe, c'est du suivi PAC).
  const ecartsASuivre = ecartsActifs.filter(e => e.statut !== 'cloture' && releveChecklistEcarts(e))
  if (ecartsASuivre.length > 0) {
    const debut = new Date(annee, 0, 15)
    const fin = new Date(annee, 0, 16)
    const ecartsDetails = ecartsASuivre.map(e => `Écart ${e.reference} : ${e.libelle?.substring(0, 80) || 'sans libellé'} (${e.niveau_risque}, statut: ${e.statut})`)
    propositions.push({
      aerodrome_id: aerodromeId, type: 'suivi_ecarts', date_debut: debut.toISOString(), date_fin: fin.toISOString(),
      portee: [...new Set(ecartsASuivre.map(e => e.domaine).filter(Boolean))] as string[],
      equipe_ids: [], chef_id: '', statut: 'planifiee',
      priorite: ecartsASuivre.some(e => e.niveau_risque === 'critique') ? 'critique' : 'haute',
      objectifs: `[CARRY-OVER] Suivi de ${ecartsASuivre.length} écart(s).\n${ecartsDetails.join('\n')}`,
      est_proposition: true, annee_cible: annee,
      source: { type: 'carryover_ecart', raison: `${ecartsASuivre.length} écart(s) nécessitent un suivi`, details: ecartsASuivre.map(e => e.reference) },
      sort_order: 1,
    })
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
      return `Écart ${e.reference} — PAC v${e.pac?.version || '?'} :\n${actions}`
    })
    propositions.push({
      aerodrome_id: aerodromeId, type: 'mise_oeuvre_pac', date_debut: debut.toISOString(), date_fin: fin.toISOString(),
      portee: [...new Set(pacsASuivre.map(e => e.domaine).filter(Boolean))] as string[],
      equipe_ids: [], chef_id: '', statut: 'planifiee', priorite: 'haute',
      objectifs: `[CARRY-OVER] Vérification ${pacsASuivre.length} PAC.\n${pacDetails.join('\n\n')}`,
      est_proposition: true, annee_cible: annee,
      source: { type: 'carryover_pac', raison: `${pacsASuivre.length} PAC sans preuves validées`, details: pacsASuivre.map(e => e.reference) },
      sort_order: 2,
    })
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
    propositions.push({
      aerodrome_id: aerodromeId, type: 'certification', date_debut: debut.toISOString(), date_fin: fin.toISOString(),
      portee: ['SGS', 'SLI', 'PHY', 'OLS', 'RA', 'ELEC', 'MFP', 'COP', 'OPS'].filter(exclureSGS),
      equipe_ids: [], chef_id: '', statut: 'planifiee', priorite: 'haute',
      objectifs: `[RENOUVELLEMENT] Certification expire le ${expireDate.toLocaleDateString('fr-FR')}.\nPhase 1 sautée → Phase 2.\nTous domaines + SGS.`,
      est_proposition: true, annee_cible: annee, declencheur: 'renouvellement',
      source: { type: 'certification_renouvellement', raison: `Certificat expire le ${expireDate.toLocaleDateString('fr-FR')}`, details: [`Numéro: ${cert.numero_cert || 'N/A'}`] },
      sort_order: 1,
    })
  }

  return propositions.sort((a, b) => {
    if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order
    return new Date(a.date_debut || '').getTime() - new Date(b.date_debut || '').getTime()
  })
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
): { hasTriggers: boolean; hasAggravators: boolean; raisons: string[] } {
  const actifs = ecartsActifs.filter(e => e.statut !== 'cloture')
  const nbEcartsCritiques = actifs.filter(e => e.niveau_risque === 'critique').length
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

  return {
    hasTriggers: triggersRetenus.length > 0,
    hasAggravators: aggravatorsRetenus.length > 0,
    raisons: [...triggersRetenus, ...aggravatorsRetenus].map(f => f.description),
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
