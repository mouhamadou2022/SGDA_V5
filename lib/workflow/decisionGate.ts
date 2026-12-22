// lib/workflow/decisionGate.ts
// Contrôles préalables à la délivrance d'une décision d'homologation ou d'un
// certificat. Une décision ne peut être rendue que si :
//  - la surveillance de vérification a été transmise et signée ;
//  - tous les écarts qu'elle a relevés sont soldés (PAC soumis, évalué, accepté
//    ou écart clôturé) — les écarts et PAC continuent ensuite d'être suivis en
//    surveillance continue jusqu'à mise en œuvre effective ;
//  - les exemptions du dossier sont évaluées et acceptées (une exemption
//    refusée laisse l'exigence non satisfaite) ;
//  - le profil de risque de l'aérodrome n'est ni élevé ni critique.
// Les mesures d'atténuation ne bloquent pas la décision : elles sont suivies
// tout au long de l'exemption (ajout / modification / suppression selon leur
// efficacité).
//
// Fonction pure (aucun accès au store) → testable unitairement.

import { ecartCouvertParExemptionAcceptee, estExemptionAcceptee } from '../exemptions'

export interface PointControleDecision {
  id: string
  label: string
  /** Le contrôle est satisfait. */
  ok: boolean
  /** Non satisfait = décision interdite. false = simple avertissement. */
  bloquant: boolean
  detail?: string
}

export interface ControleDecision {
  /** true uniquement si tous les points bloquants sont satisfaits. */
  ok: boolean
  points: PointControleDecision[]
}

export interface EcartDecision {
  id?: string
  reference?: string
  surveillance_id?: string
  statut?: string
  niveau_risque?: string
  niveau?: string
}

export interface ExemptionDecision {
  id?: string
  reference?: string
  parent_id?: string
  ecart_id?: string | null
  avis_final?: string
  decision?: string
  statut?: string
  date_debut?: string | null
  date_fin?: string | null
  date_fin_prevue?: string | null
}

export interface ProfilRisqueDecision {
  score_global?: number
  niveau?: string
}

export interface ParametresControleDecision {
  /** Surveillance de vérification (phase 2 homologation / phase 3 certification). */
  surveillanceId?: string | null
  surveillance?: { statut?: string } | null
  ecarts: EcartDecision[]
  exemptions?: ExemptionDecision[]
  /** Identifiant du dossier (homologation / certification) pour filtrer les exemptions. */
  parentId?: string | null
  profilRisque?: ProfilRisqueDecision | null
}

/** Statuts d'écart considérés comme soldés pour une décision. */
export const STATUTS_ECART_SOLDES = ['pac_accepte', 'cloture', 'clos'] as const

/** Niveaux de risque qui interdisent la délivrance d'une décision. */
export const NIVEAUX_RISQUE_BLOQUANTS = ['eleve', 'critique'] as const

function normaliserNiveau(niveau?: string): string {
  return String(niveau || '').toLowerCase()
}

/**
 * Évalue les conditions de délivrance d'une décision.
 */
export function verifierConditionsDecision(params: ParametresControleDecision): ControleDecision {
  const points: PointControleDecision[] = []
  const surveillanceId = params.surveillanceId || null
  const exemptions = params.parentId
    ? (params.exemptions || []).filter(e => e.parent_id === params.parentId)
    : (params.exemptions || [])
  const estCouvertParExemption = (e: EcartDecision) =>
    ecartCouvertParExemptionAcceptee(e.id, exemptions, { parentId: params.parentId })

  // 1) Surveillance de vérification transmise.
  const statutSurveillance = params.surveillance?.statut
  points.push({
    id: 'surveillance_transmise',
    label: 'Surveillance de vérification transmise',
    ok: !!surveillanceId && statutSurveillance === 'transmise',
    bloquant: true,
    detail: !surveillanceId
      ? 'Aucune surveillance de vérification liée à la phase'
      : statutSurveillance === 'transmise'
        ? 'Rapport, checklist et lettre transmis'
        : `Statut de la surveillance : ${statutSurveillance || 'inconnu'}`,
  })

  // 2) Écarts soldés (PAC accepté, écart clôturé, ou écart couvert par une
  //    exemption accordée avec mesures d'atténuation suivies).
  const ecartsLies = surveillanceId
    ? params.ecarts.filter(e => e.surveillance_id === surveillanceId)
    : []
  const ecartsOuverts = ecartsLies.filter(e =>
    !STATUTS_ECART_SOLDES.includes(String(e.statut) as never) && !estCouvertParExemption(e),
  )
  const ecartsCouverts = ecartsLies.length - ecartsOuverts.length -
    ecartsLies.filter(e => STATUTS_ECART_SOLDES.includes(String(e.statut) as never)).length
  points.push({
    id: 'ecarts_soldes',
    label: 'Écarts soldés (PAC acceptés, clôturés ou couverts par exemption)',
    ok: ecartsOuverts.length === 0,
    bloquant: true,
    detail: ecartsLies.length === 0
      ? 'Aucun écart relevé par la surveillance'
      : ecartsOuverts.length === 0
        ? `${ecartsLies.length} écart(s) soldé(s)${ecartsCouverts > 0 ? ` dont ${ecartsCouverts} couvert(s) par exemption` : ''}`
        : `${ecartsOuverts.length}/${ecartsLies.length} écart(s) non soldé(s) : ${ecartsOuverts
            .map(e => `${e.reference || 'sans réf.'} (${e.statut || 'statut inconnu'})`)
            .slice(0, 5)
            .join(', ')}${ecartsOuverts.length > 5 ? '…' : ''}`,
  })

  // 3) Aucun écart critique/élevé encore ouvert. Une exemption ne peut pas
  //    couvrir un écart grave : il doit être soldé par un PAC accepté ou une
  //    clôture (exigence de délivrance).
  const ecartsGravesOuverts = ecartsLies.filter(e =>
    !STATUTS_ECART_SOLDES.includes(String(e.statut) as never) &&
    NIVEAUX_RISQUE_BLOQUANTS.includes(normaliserNiveau(e.niveau_risque || e.niveau) as never),
  )
  points.push({
    id: 'ecarts_graves',
    label: 'Aucun écart critique ou élevé non soldé',
    ok: ecartsGravesOuverts.length === 0,
    bloquant: true,
    detail: ecartsGravesOuverts.length === 0
      ? 'Aucun écart grave ouvert'
      : `${ecartsGravesOuverts.length} écart(s) grave(s) ouvert(s) : ${ecartsGravesOuverts
          .map(e => e.reference || 'sans réf.')
          .slice(0, 5)
          .join(', ')}`,
  })

  // 4) Exemptions du dossier évaluées puis acceptées.
  const exemptionsNonEvaluees = exemptions.filter(e => !e.avis_final)
  const exemptionsNonAcceptees = exemptions.filter(e => !estExemptionAcceptee(e))

  points.push({
    id: 'exemptions_evaluees',
    label: 'Exemptions évaluées',
    ok: exemptionsNonEvaluees.length === 0,
    bloquant: true,
    detail: exemptions.length === 0
      ? 'Aucune exemption dans le dossier'
      : exemptionsNonEvaluees.length === 0
        ? `${exemptions.length} exemption(s) évaluée(s)`
        : `${exemptionsNonEvaluees.length} exemption(s) en attente d'évaluation : ${exemptionsNonEvaluees
            .map(e => e.reference || 'sans réf.')
            .slice(0, 5)
            .join(', ')}`,
  })

  points.push({
    id: 'exemptions_acceptees',
    label: 'Exemptions acceptées',
    ok: exemptionsNonAcceptees.length === 0,
    bloquant: true,
    detail: exemptionsNonAcceptees.length === 0
      ? exemptions.length === 0
        ? 'Aucune exemption à accepter'
        : 'Toutes les exemptions sont favorables'
      : `${exemptionsNonAcceptees.length} exemption(s) non acceptée(s) : ${exemptionsNonAcceptees
          .map(e => `${e.reference || 'sans réf.'} (${e.avis_final || 'en attente'})`)
          .slice(0, 5)
          .join(', ')} — l'exigence reste à satisfaire`,
  })

  // 5) Risque acceptable (ni élevé ni critique). Profil absent = avertissement.
  const profil = params.profilRisque
  const niveauRisque = normaliserNiveau(profil?.niveau)
  const risqueBloquant = NIVEAUX_RISQUE_BLOQUANTS.includes(niveauRisque as never)
  const score = typeof profil?.score_global === 'number' ? Math.round(profil.score_global) : null
  points.push({
    id: 'risque_acceptable',
    label: 'Niveau de risque acceptable',
    ok: !risqueBloquant,
    bloquant: !!profil,
    detail: profil
      ? `Score ${score ?? '—'}/100 — niveau ${niveauRisque || 'inconnu'}${risqueBloquant ? ' : décision bloquée' : ''}`
      : 'Profil de risque indisponible : lancer le calcul avant de délivrer la décision',
  })

  return {
    ok: points.every(p => !p.bloquant || p.ok),
    points,
  }
}
