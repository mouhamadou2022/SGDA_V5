// lib/surveillance/maintienChecklist.ts
// Construit la checklist « standard » d'une surveillance de maintien.
//
// Principe (validé métier) : une surveillance de maintien ne refait pas une
// inspection complète. Elle RE-VÉRIFIE les items déjà conformes (SA) lors de
// la dernière inspection, sur les domaines de la portée + les domaines
// dégradés du profil de risque. Le SGS est exclu : il relève de l'évaluation
// PAOE (écran dédié), jamais de la checklist standard.
//
// Les items NS/NV de l'inspection précédente ne sont PAS à revérifier : ils
// sont remontés comme « points d'attention » (lecture seule).
// Les résultats déjà saisis sur la surveillance courante sont conservés :
//  - par identifiant pour les items revérifiés ;
//  - dans un domaine « Hors périmètre » pour tout autre item déjà renseigné
//    (aucune saisie inspecteur n'est perdue).

import type { ChecklistItem, DomaineChecklist } from '@/types/checklist'
import type { ProfilRisque } from '@/lib/store'
import { getDomaineCode } from '@/lib/domaines'
import { regrouperHierarchieParDomaine } from '@/lib/checklistRegroupement'

export interface PointAttentionMaintien {
  id: string
  reference: string
  texte: string
  domaine: string
  resultat: 'NS' | 'NV'
}

export interface ChecklistMaintien {
  hierarchy: DomaineChecklist[]
  pointsAttention: PointAttentionMaintien[]
  domainesCibles: string[]
  /** Nombre d'items conformes repris de l'inspection précédente. */
  nbItems: number
  /** Nombre de résultats déjà saisis conservés hors périmètre. */
  nbHorsPerimetre: number
}

/** Forme minimale d'une surveillance pour retrouver l'inspection précédente. */
export interface SurveillanceHistorique {
  id: string
  aerodrome_id?: string
  type?: string
  date_debut?: string
  date_fin?: string | null
  checklist_hierarchy?: unknown
}

/**
 * Dernière inspection de l'aérodrome ayant des items conformes (SA).
 * C'est la seule base valable pour une revérification de maintien.
 */
export function trouverInspectionPrecedente(
  surveillances: readonly SurveillanceHistorique[],
  aerodromeId: string,
  exclureId?: string,
): SurveillanceHistorique | undefined {
  return surveillances
    .filter(s => s.aerodrome_id === aerodromeId && s.id !== exclureId)
    .filter(s => contientItemSA(s.checklist_hierarchy as DomaineChecklist[] | null | undefined))
    .sort((a, b) => (b.date_fin || b.date_debut || '').localeCompare(a.date_fin || a.date_debut || ''))[0]
}

const norm = (v?: string | null) => (v || '').trim().toUpperCase()

/** Vrai si la hiérarchie contient au moins un item déjà évalué SA. */
export function contientItemSA(hierarchy: DomaineChecklist[] | null | undefined): boolean {
  let trouve = false
  parcourirItems(hierarchy || [], (item) => {
    if (item.resultat === 'SA') trouve = true
  })
  return trouve
}

/**
 * Domaines à revérifier : portée de la mission + domaines dégradés du profil.
 * Le SGS est toujours retiré (évaluation PAOE séparée).
 */
export function domainesCiblesMaintien(
  portee: string[] | undefined,
  profil?: Pick<ProfilRisque, 'c1' | 'c2' | 'c3'> | null,
): string[] {
  const cibles = new Set<string>()

  for (const d of portee || []) {
    const code = norm(getDomaineCode(d))
    if (code) cibles.add(code)
  }

  if (profil) {
    if ((profil.c1 ?? 100) < 60) cibles.add('SGS')
    if ((profil.c2 ?? 100) < 60) ['SLI', 'RA', 'COP'].forEach(d => cibles.add(d))
    if ((profil.c3 ?? 100) < 60) ['PHY', 'OLS', 'ELEC', 'MFP'].forEach(d => cibles.add(d))
  }

  cibles.delete('SGS')
  return [...cibles]
}

function appartientAuxCibles(nom: string, cibles: Set<string>): boolean {
  const code = norm(getDomaineCode(nom))
  if (cibles.has(code)) return true
  const upper = norm(nom)
  return [...cibles].some(c =>
    upper === c
    || upper.startsWith(`${c} `)
    || upper.startsWith(`${c}-`)
    || upper.startsWith(`${c}_`)
    || upper.startsWith(`${c}(`)
    || upper.startsWith(`${c}/`),
  )
}

type VisiteurItem = (item: ChecklistItem, domaine: string) => void

function parcourirItems(domaines: DomaineChecklist[] | undefined, visiter: VisiteurItem) {
  for (const d of domaines || []) {
    for (const item of d.items || []) visiter(item, d.nom)
    for (const sd of d.sousDomaines || []) {
      for (const item of sd.items || []) visiter(item, d.nom)
      for (const ssd of sd.sousSousDomaines || []) {
        for (const item of ssd.items || []) visiter(item, d.nom)
      }
    }
  }
}

/**
 * Un item est considéré « déjà renseigné » si un inspecteur y a touché.
 * Les items générés par import portent `modified_by: 'import'` et un résultat
 * NV par défaut : ils ne doivent pas écraser la revérification ciblée.
 */
function aEteRenseigne(item: ChecklistItem): boolean {
  if (item.modified_by && item.modified_by !== 'import') return true
  if (item.observation && item.observation.trim()) return true
  if (item.observation_stylus_data) return true
  if (item.fichiers && item.fichiers.length > 0) return true
  return false
}

function itemARevoir(item: ChecklistItem): ChecklistItem {
  return {
    ...item,
    resultat: undefined,
    observation: '',
    observation_stylus_data: undefined,
    fichiers: [],
    modified_by: '',
    last_modified: new Date().toISOString(),
    prediction: 'SA',
    confiance: 70,
    justification: 'Conforme (SA) lors de la dernière surveillance',
    alerte: false,
    prefilled: false,
    aiPropose: false,
  }
}

function fusionnerSaisieCourante(base: ChecklistItem, courant: ChecklistItem): ChecklistItem {
  return {
    ...base,
    resultat: courant.resultat,
    observation: courant.observation,
    observation_stylus_data: courant.observation_stylus_data,
    fichiers: courant.fichiers,
    modified_by: courant.modified_by,
    last_modified: courant.last_modified,
    mode_saisie_obs: courant.mode_saisie_obs ?? base.mode_saisie_obs,
  }
}

/**
 * Checklist de maintien telle qu'elle doit être créée AU LANCEMENT du planning.
 * Retourne `null` s'il n'existe aucune inspection antérieure exploitable
 * (l'appelant garde alors la checklist complète générée, avec avertissement).
 */
export function construireChecklistMaintienAuLancement(params: {
  surveillances: readonly SurveillanceHistorique[]
  aerodromeId: string
  surveillanceId: string
  portee?: string[]
  profil?: Pick<ProfilRisque, 'c1' | 'c2' | 'c3'> | null
}): ChecklistMaintien | null {
  const precedente = trouverInspectionPrecedente(
    params.surveillances,
    params.aerodromeId,
    params.surveillanceId,
  )
  if (!precedente) return null

  return construireChecklistMaintien({
    surveillanceId: params.surveillanceId,
    portee: params.portee,
    profil: params.profil,
    previousHierarchy: precedente.checklist_hierarchy as DomaineChecklist[],
    // Au lancement, aucune saisie n'existe encore : la revérification part
    // uniquement de l'inspection précédente.
    currentHierarchy: null,
  })
}

export function construireChecklistMaintien(params: {
  surveillanceId: string
  portee?: string[]
  profil?: Pick<ProfilRisque, 'c1' | 'c2' | 'c3'> | null
  previousHierarchy?: DomaineChecklist[] | null
  currentHierarchy?: DomaineChecklist[] | null
}): ChecklistMaintien {
  const { surveillanceId, portee, profil, previousHierarchy, currentHierarchy } = params
  const domainesCibles = domainesCiblesMaintien(portee, profil)
  const cibles = new Set(domainesCibles)

  if (cibles.size === 0) {
    return { hierarchy: [], pointsAttention: [], domainesCibles, nbItems: 0, nbHorsPerimetre: 0 }
  }

  // Résultats déjà saisis sur la surveillance courante (à ne jamais perdre).
  const saisiesCourantes = new Map<string, ChecklistItem>()
  parcourirItems(currentHierarchy || [], (item) => {
    if (aEteRenseigne(item)) saisiesCourantes.set(item.id, item)
  })

  const idsCibles = new Set<string>()
  const hierarchy: DomaineChecklist[] = []
  const domainesVus = new Set<string>()
  const pointsAttention: PointAttentionMaintien[] = []

  const revoir = (item: ChecklistItem): ChecklistItem => {
    idsCibles.add(item.id)
    const base = itemARevoir(item)
    const courant = saisiesCourantes.get(item.id)
    return courant ? fusionnerSaisieCourante(base, courant) : base
  }

  for (const domaine of previousHierarchy || []) {
    if (!appartientAuxCibles(domaine.nom, cibles)) continue

    const domaineCode = norm(getDomaineCode(domaine.nom))

    // Points d'attention : NS/NV de la dernière inspection (jamais à revérifier).
    parcourirItems([domaine], (item) => {
      if (item.resultat !== 'NS' && item.resultat !== 'NV') return
      pointsAttention.push({
        id: item.id,
        reference: item.numero || item.reference_reglementaire || item.id.slice(0, 8),
        texte: item.point_verification || '',
        domaine: domaineCode,
        resultat: item.resultat,
      })
    })

    const items = (domaine.items || [])
      .filter(item => item.resultat === 'SA')
      .map(revoir)

    const sousDomaines = (domaine.sousDomaines || [])
      .map(sd => ({
        ...sd,
        items: (sd.items || []).filter(item => item.resultat === 'SA').map(revoir),
        sousSousDomaines: (sd.sousSousDomaines || []).map(ssd => ({
          ...ssd,
          items: (ssd.items || []).filter(item => item.resultat === 'SA').map(revoir),
        })),
      }))
      .filter(sd => (sd.items || []).length > 0 || sd.sousSousDomaines.some(ssd => ssd.items.length > 0))

    if (items.length === 0 && sousDomaines.length === 0) continue

    hierarchy.push({ ...domaine, items, sousDomaines, isExpanded: true, progression: 0 })
    domainesVus.add(domaineCode)
  }

  // Domaines ciblés sans historique SA : section vide pour garder la couverture visible.
  for (const code of domainesCibles) {
    if (domainesVus.has(code)) continue
    hierarchy.push({
      id: `maintien-${surveillanceId}-${code}`,
      nom: code,
      description: `Maintien — domaine ${code} (aucun item conforme repris)`,
      items: [],
      sousDomaines: [],
      isExpanded: true,
      progression: 0,
      ordre: hierarchy.length,
    })
  }

  // Saisies déjà faites sur des items hors revérification : conservées à part.
  const horsPerimetre: ChecklistItem[] = []
  parcourirItems(currentHierarchy || [], (item) => {
    if (!aEteRenseigne(item) || idsCibles.has(item.id)) return
    if (horsPerimetre.some(i => i.id === item.id)) return
    horsPerimetre.push(item)
  })

  if (horsPerimetre.length > 0) {
    hierarchy.push({
      id: `maintien-${surveillanceId}-hors-perimetre`,
      nom: 'Hors périmètre',
      description: 'Résultats déjà saisis sur des items non revérifiés — conservés pour ne rien perdre',
      items: horsPerimetre,
      sousDomaines: [],
      isExpanded: true,
      progression: 0,
      ordre: hierarchy.length,
    })
  }

  pointsAttention.sort((a, b) => (a.resultat === b.resultat ? 0 : a.resultat === 'NS' ? -1 : 1))

  const nbItems = hierarchy.reduce((n, d) => {
    let count = (d.items || []).length
    for (const sd of d.sousDomaines || []) {
      count += (sd.items || []).length
      for (const ssd of sd.sousSousDomaines || []) count += ssd.items.length
    }
    return n + count
  }, 0)

  return {
    hierarchy: regrouperHierarchieParDomaine(hierarchy) || hierarchy,
    pointsAttention,
    domainesCibles,
    nbItems: nbItems - horsPerimetre.length,
    nbHorsPerimetre: horsPerimetre.length,
  }
}
