// lib/documents/studio/indicateurs.ts
// Indicateurs normalisés du rapport de surveillance : source unique pour les
// graphiques, tableaux de synthèse et contrôles (PDF / Word / HTML / préflight).

import { getSgsMaturiteLabel } from '@/lib/utils'
import { infosNiveauEcart } from '@/lib/ecarts/niveauEcart'
import { libelleStatutEcart } from '@/lib/ecarts/statutEcart'

export type CodeCritereProfil = 'C1' | 'C2' | 'C3' | 'C4' | 'C5'

export interface CritereProfilIndicateur {
  code: CodeCritereProfil
  label: string
  valeur: number | null
  /** Valeur affichée (ex. « 60/100 (N4 Opérationnel) »). */
  libelle: string
  maturiteSgs?: string
}

export interface RepartitionIndicateur {
  label: string
  count: number
  pourcentage: number
}

export interface DomaineChecklistIndicateur {
  domaine: string
  total: number
  sa: number
  ns: number
  nv: number
  na: number
  taux: number
}

export interface IndicateursChecklist {
  total: number
  sa: number
  ns: number
  nv: number
  na: number
  taux: number
}

export interface IndicateursEcarts {
  total: number
  critiques: number
  parNiveau: RepartitionIndicateur[]
  parStatut: RepartitionIndicateur[]
  parDomaine: RepartitionIndicateur[]
}

export interface IndicateursRapportSurveillance {
  scoreGlobal: number | null
  tendance: 'hausse' | 'baisse' | 'stable'
  libelleTendance: string
  niveau: string | null
  criteres: CritereProfilIndicateur[]
  checklist: IndicateursChecklist
  domainesChecklist: DomaineChecklistIndicateur[]
  ecarts: IndicateursEcarts
}

const LIBELLES_CRITERES: Array<[CodeCritereProfil, string, string]> = [
  ['C1', 'Maturité SGS', 'c1'],
  ['C2', 'Efficacité PAC', 'c2'],
  ['C3', 'Conformité', 'c3'],
  ['C4', 'Charge critique', 'c4'],
  ['C5', 'Résilience', 'c5'],
]

function versNombreOuNull(valeur: unknown): number | null {
  if (valeur === null || valeur === undefined || valeur === '') return null
  const n = Number(valeur)
  return Number.isFinite(n) ? n : null
}

function repartition(valeurs: string[]): RepartitionIndicateur[] {
  const total = valeurs.length
  const map = new Map<string, number>()
  for (const v of valeurs) map.set(v, (map.get(v) || 0) + 1)
  return [...map.entries()].map(([label, count]) => ({
    label,
    count,
    pourcentage: total > 0 ? Math.round((count / total) * 100) : 0,
  }))
}

export interface EntreeIndicateursRapportSurveillance {
  profil?: any
  items?: any[] | null
  ecarts?: any[] | null
  /** Évaluation SGS de la surveillance (pour le niveau des écarts SGS). */
  evaluationSgs?: any
}

export function construireIndicateursRapportSurveillance(
  input: EntreeIndicateursRapportSurveillance,
): IndicateursRapportSurveillance {
  const profil = input.profil || {}
  const items = Array.isArray(input.items) ? input.items : []
  const ecarts = Array.isArray(input.ecarts) ? input.ecarts : []

  const scoreGlobal = versNombreOuNull(profil.score_global)
  const tendanceBrute = String(profil.tendance ?? '').toLowerCase()
  const tendance: 'hausse' | 'baisse' | 'stable' =
    tendanceBrute === 'hausse' ? 'hausse' : tendanceBrute === 'baisse' ? 'baisse' : 'stable'
  const libelleTendance = tendance === 'hausse' ? 'en hausse' : tendance === 'baisse' ? 'en baisse' : 'stable'

  const criteres: CritereProfilIndicateur[] = LIBELLES_CRITERES.map(([code, label, cle]) => {
    const valeur = versNombreOuNull(profil[cle])
    if (code === 'C1' && valeur != null) {
      const maturiteSgs = getSgsMaturiteLabel(valeur)
      return { code, label, valeur, libelle: `${valeur}/100 (${maturiteSgs})`, maturiteSgs }
    }
    return { code, label, valeur, libelle: valeur == null ? 'N/A' : `${valeur}/100` }
  })

  const total = items.length
  const sa = items.filter(i => i?.resultat === 'SA').length
  const ns = items.filter(i => i?.resultat === 'NS').length
  const na = items.filter(i => i?.resultat === 'NA').length
  const nv = items.filter(i => i?.resultat === 'NV' || !i?.resultat).length
  const taux = (sa + ns) > 0 ? Math.round((sa / (sa + ns)) * 100) : 0

  const parDomaineBrut = new Map<string, { sa: number; ns: number; nv: number; na: number; total: number }>()
  for (const item of items) {
    const domaine = String(item?.domaine ?? '—')
    if (!parDomaineBrut.has(domaine)) parDomaineBrut.set(domaine, { sa: 0, ns: 0, nv: 0, na: 0, total: 0 })
    const st = parDomaineBrut.get(domaine)!
    st.total++
    if (item?.resultat === 'SA') st.sa++
    else if (item?.resultat === 'NS') st.ns++
    else if (item?.resultat === 'NA') st.na++
    else if (item?.resultat === 'NV' || !item?.resultat) st.nv++
  }
  const domainesChecklist: DomaineChecklistIndicateur[] = [...parDomaineBrut.entries()].map(([domaine, st]) => ({
    domaine,
    total: st.total,
    sa: st.sa,
    ns: st.ns,
    nv: st.nv,
    na: st.na,
    taux: (st.sa + st.ns) > 0 ? Math.round((st.sa / (st.sa + st.ns)) * 100) : 0,
  }))

  const lignesEcarts = ecarts.map(e => {
    const infos = infosNiveauEcart(e, { evaluation: input.evaluationSgs })
    return {
      infos,
      niveau: infos.label,
      statut: libelleStatutEcart(e?.statut),
      domaine: e?.domaine || '—',
    }
  })

  const criteresEcarts = lignesEcarts.filter(l => l.infos.kind === 'risque' && l.infos.level === 'critique')

  return {
    scoreGlobal,
    tendance,
    libelleTendance,
    niveau: profil.niveau ?? null,
    criteres,
    checklist: { total, sa, ns, nv, na, taux },
    domainesChecklist,
    ecarts: {
      total: ecarts.length,
      critiques: criteresEcarts.length,
      parNiveau: repartition(lignesEcarts.map(l => l.niveau)),
      parStatut: repartition(lignesEcarts.map(l => l.statut)),
      parDomaine: repartition(lignesEcarts.map(l => l.domaine)),
    },
  }
}
