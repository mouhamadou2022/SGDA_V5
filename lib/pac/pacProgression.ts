// lib/pac/pacProgression.ts
// Progression de la mise en œuvre des PAC et des mesures d'atténuation.
// Fonctions pures (sans store, sans réseau) partagées par la checklist PAC,
// l'entête des statistiques et les rapports (écran, impression, PDF, Word).
//
// Règles de calcul :
//  - Action réalisée (SA)      : coefficient 1
//  - Action en cours (NV)      : coefficient 0,5
//  - Action non réalisée (NS)  : coefficient 0
//  - Action non évaluée        : coefficient 0 (comptée dans le total)
// Les mesures d'atténuation sont calculées à part et ne sont JAMAIS incluses
// dans la progression globale des actions correctives.

import { getOACICoherent } from '@/lib/risque/coherence'

export type EtatMiseOeuvrePac = 'realise' | 'en_cours' | 'non_realise' | 'non_evalue'

export type SuiteDonneePac = 'cloturer' | 'maintenir_ouvert' | 'suivi_renforce'

export type NiveauReevaluationRisque = 'faible' | 'moyen' | 'eleve' | 'critique'

export const LIBELLES_SUITE_PAC: Record<SuiteDonneePac, string> = {
  cloturer: 'Clôturer',
  maintenir_ouvert: 'Maintenir ouvert',
  suivi_renforce: 'Suivi renforcé',
}

export const OPTIONS_SUITE_PAC: Array<{ value: SuiteDonneePac; label: string }> = [
  { value: 'cloturer', label: LIBELLES_SUITE_PAC.cloturer },
  { value: 'maintenir_ouvert', label: LIBELLES_SUITE_PAC.maintenir_ouvert },
  { value: 'suivi_renforce', label: LIBELLES_SUITE_PAC.suivi_renforce },
]

export const LIBELLES_NIVEAU_REEEVALUATION: Record<NiveauReevaluationRisque, string> = {
  faible: 'Faible',
  moyen: 'Moyen',
  eleve: 'Élevé',
  critique: 'Critique',
}

export const OPTIONS_NIVEAU_REEEVALUATION: Array<{ value: NiveauReevaluationRisque; label: string }> = [
  { value: 'faible', label: LIBELLES_NIVEAU_REEEVALUATION.faible },
  { value: 'moyen', label: LIBELLES_NIVEAU_REEEVALUATION.moyen },
  { value: 'eleve', label: LIBELLES_NIVEAU_REEEVALUATION.eleve },
  { value: 'critique', label: LIBELLES_NIVEAU_REEEVALUATION.critique },
]

export type ConclusionPac = 'SA' | 'NS'

export interface EvaluationPacSuivi {
  conclusion?: ConclusionPac
  suite_donnee?: SuiteDonneePac
  niveau_risque_reevalue?: NiveauReevaluationRisque
  commentaire_reevaluation?: string
}

export interface ProgressionPac {
  total: number
  realisees: number
  enCours: number
  nonRealisees: number
  nonEvaluees: number
  /** Taux pondéré arrondi à 0,1 point (ex. 62.5). */
  taux: number
}

export interface GroupeProgressionEcartPac {
  reference: string
  libelle: string
  domaine?: string
  niveau_risque?: string
  niveau_maturite?: string
  cellule_risque_oaci?: string
  items: any[]
  progression: ProgressionPac
  evaluation: EvaluationPacSuivi
}

export interface GroupeProgressionMesures {
  reference: string
  items: any[]
  progression: ProgressionPac
  conclusions: { sa: number; ns: number; nonRenseignees: number }
  evaluation: EvaluationPacSuivi
}

export interface SynthesePac {
  present: boolean
  actions: ProgressionPac
  mesures: ProgressionPac
  parEcart: GroupeProgressionEcartPac[]
  parExemption: GroupeProgressionMesures[]
  evaluations: Record<string, EvaluationPacSuivi>
  evaluationsMesures: Record<string, EvaluationPacSuivi>
}

const SUITES_VALIDES: SuiteDonneePac[] = ['cloturer', 'maintenir_ouvert', 'suivi_renforce']
const NIVEAUX_RISQUE_VALIDES: NiveauReevaluationRisque[] = ['faible', 'moyen', 'eleve', 'critique']

export function estItemMesureAttenuation(item: any): boolean {
  return item?.type === 'mesure_atténuation'
}

export function etatMiseOeuvrePac(item: any): EtatMiseOeuvrePac {
  const resultat = String(item?.resultat || '').trim().toUpperCase()
  if (resultat === 'SA') return 'realise'
  if (resultat === 'NV') return 'en_cours'
  if (resultat === 'NS') return 'non_realise'
  return 'non_evalue'
}

export function coefficientEtatPac(etat: EtatMiseOeuvrePac): number {
  if (etat === 'realise') return 1
  if (etat === 'en_cours') return 0.5
  return 0
}

export function calculerProgressionPac(items: readonly any[] | null | undefined): ProgressionPac {
  const liste = Array.isArray(items) ? items : []
  let realisees = 0
  let enCours = 0
  let nonRealisees = 0
  let nonEvaluees = 0
  for (const item of liste) {
    const etat = etatMiseOeuvrePac(item)
    if (etat === 'realise') realisees++
    else if (etat === 'en_cours') enCours++
    else if (etat === 'non_realise') nonRealisees++
    else nonEvaluees++
  }
  const total = liste.length
  const pondere = realisees * 1 + enCours * 0.5
  const taux = total > 0 ? Math.round((pondere / total) * 1000) / 10 : 0
  return { total, realisees, enCours, nonRealisees, nonEvaluees, taux }
}

export function formaterTauxPac(taux: number): string {
  if (!Number.isFinite(taux)) return '0 %'
  const arrondi = Math.round(taux * 10) / 10
  const texte = Number.isInteger(arrondi) ? String(arrondi) : arrondi.toFixed(1).replace('.', ',')
  return `${texte} %`
}

function normaliserEvaluationPac(brut: any): EvaluationPacSuivi {
  if (!brut || typeof brut !== 'object') return {}
  const suite = SUITES_VALIDES.includes(brut.suite_donnee) ? brut.suite_donnee as SuiteDonneePac : undefined
  const niveau = NIVEAUX_RISQUE_VALIDES.includes(brut.niveau_risque_reevalue)
    ? brut.niveau_risque_reevalue as NiveauReevaluationRisque
    : undefined
  const conclusion = brut.conclusion === 'SA' || brut.conclusion === 'NS' ? brut.conclusion as ConclusionPac : undefined
  const commentaire = typeof brut.commentaire_reevaluation === 'string' && brut.commentaire_reevaluation.trim()
    ? brut.commentaire_reevaluation.trim()
    : undefined
  return {
    ...(conclusion ? { conclusion } : {}),
    ...(suite ? { suite_donnee: suite } : {}),
    ...(niveau ? { niveau_risque_reevalue: niveau } : {}),
    ...(commentaire ? { commentaire_reevaluation: commentaire } : {}),
  }
}

export function normaliserEvaluationsPac(brut: any): Record<string, EvaluationPacSuivi> {
  if (!brut || typeof brut !== 'object') return {}
  const resultat: Record<string, EvaluationPacSuivi> = {}
  for (const [cle, valeur] of Object.entries(brut)) {
    const evaluation = normaliserEvaluationPac(valeur)
    if (Object.keys(evaluation).length > 0) resultat[String(cle)] = evaluation
  }
  return resultat
}

export function construireSynthesePac(entree: {
  checklistPac?: any
  ecarts?: readonly any[] | null
}): SynthesePac {
  const checklistPac = entree.checklistPac || {}
  const items: any[] = Array.isArray(checklistPac.items) ? checklistPac.items : []
  const actionsItems = items.filter(item => !estItemMesureAttenuation(item))
  const mesuresItems = items.filter(estItemMesureAttenuation)
  const evaluations = normaliserEvaluationsPac(checklistPac.evaluations_pac)
  const evaluationsMesures = normaliserEvaluationsPac(checklistPac.evaluations_mesures)

  const ecartParReference = new Map<string, any>()
  for (const ec of entree.ecarts || []) {
    if (ec?.reference) ecartParReference.set(String(ec.reference), ec)
  }

  const actionsParReference = new Map<string, any[]>()
  for (const item of actionsItems) {
    const reference = String(item?.reference || 'SANS_REF')
    if (!actionsParReference.has(reference)) actionsParReference.set(reference, [])
    actionsParReference.get(reference)!.push(item)
  }

  const parEcart: GroupeProgressionEcartPac[] = [...actionsParReference.entries()].map(([reference, liste]) => {
    const ecart = ecartParReference.get(reference)
    const premier = liste[0] || {}
    const domaine = ecart?.domaine || premier.domaine
    const niveauRisque = ecart?.niveau_risque || premier.ecart_niveau_risque
    const coherenceOaci = getOACICoherent({
      domaine,
      niveau_risque: niveauRisque,
      cellule_risque_oaci: ecart?.cellule_risque_oaci || premier.ecart_cellule_oaci,
    })
    return {
      reference,
      libelle: String(ecart?.libelle || premier.ecart_libelle || premier.description || reference),
      domaine,
      niveau_risque: coherenceOaci.niveau || niveauRisque,
      niveau_maturite: premier.ecart_niveau_maturite,
      cellule_risque_oaci: coherenceOaci.cellule || undefined,
      items: liste,
      progression: calculerProgressionPac(liste),
      evaluation: evaluations[reference] || {},
    }
  })

  const mesuresParReference = new Map<string, any[]>()
  for (const item of mesuresItems) {
    const reference = String(item?.reference || 'SANS_REF')
    if (!mesuresParReference.has(reference)) mesuresParReference.set(reference, [])
    mesuresParReference.get(reference)!.push(item)
  }
  const parExemption: GroupeProgressionMesures[] = [...mesuresParReference.entries()].map(([reference, liste]) => {
    const conclusions = {
      sa: liste.filter((i: any) => i?.conclusion === 'SA').length,
      ns: liste.filter((i: any) => i?.conclusion === 'NS').length,
      nonRenseignees: liste.filter((i: any) => i?.conclusion !== 'SA' && i?.conclusion !== 'NS').length,
    }
    const evaluationDepuisItems: EvaluationPacSuivi = conclusions.ns > 0
      ? { conclusion: 'NS' }
      : conclusions.sa === liste.length && liste.length > 0
        ? { conclusion: 'SA' }
        : {}
    return {
      reference,
      items: liste,
      progression: calculerProgressionPac(liste),
      conclusions,
      evaluation: evaluationsMesures[reference] || evaluationDepuisItems,
    }
  })

  return {
    present: items.length > 0 || Object.keys(evaluations).length > 0 || Object.keys(evaluationsMesures).length > 0,
    actions: calculerProgressionPac(actionsItems),
    mesures: calculerProgressionPac(mesuresItems),
    parEcart,
    parExemption,
    evaluations,
    evaluationsMesures,
  }
}

export interface ManqueEvaluationPac {
  reference: string
  manqueConclusion: boolean
  manqueSuite: boolean
}

/**
 * Contrôle les champs obligatoires en fin de PAC :
 *  - « Conclusion » (SA/NS) toujours obligatoire ;
 *  - « Suite donnée au PAC » toujours obligatoire.
 * Le risque résiduel est porté par l'évaluation des critères (plus de bloc
 * « Réévaluation du risque » distinct).
 */
export function evaluationsPacManquantes(
  synthese: SynthesePac,
  _sgsApplicable?: boolean,
): ManqueEvaluationPac[] {
  const manques: ManqueEvaluationPac[] = []
  for (const groupe of synthese.parEcart) {
    const evaluation = synthese.evaluations[groupe.reference] || groupe.evaluation || {}
    const manqueConclusion = !evaluation.conclusion
    const manqueSuite = !evaluation.suite_donnee
    if (manqueConclusion || manqueSuite) {
      manques.push({ reference: groupe.reference, manqueConclusion, manqueSuite })
    }
  }
  return manques
}
