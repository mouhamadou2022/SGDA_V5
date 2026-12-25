// lib/checklistRegroupement.ts
// Regroupement automatique des nœuds de checklist par code de domaine.
//
// Les checklists issues des vrais documents ANACIM peuvent contenir plusieurs
// sections portant le même domaine (ex. QSC_CONTINUE_SEC6.1, SEC6.2, SEC5.16…
// tous marqués « OPS »). Ce helper fusionne ces nœuds en un seul domaine
// (OPS, PHY, SLI…) pour l'affichage et la construction de la checklist.
//
// Garanties :
//  - aucun item n'est supprimé (déduplication uniquement par id strictement
//    identique, comme dedupeHierarchyItems) ;
//  - les ids, numéros, références et résultats des items sont conservés tels
//    quels (pas de renumérotation, préservation mémoire/ML/écarts liés) ;
//  - l'ordre d'apparition des domaines et des items est conservé ;
//  - la trace des sections d'origine est conservée dans `sections_origine` ;
//  - les nœuds sans domaine reconnu (« Hors périmètre », etc.) ne sont pas
//    fusionnés entre eux ;
//  - l'entrée n'est jamais mutée ; si aucun regroupement n'est nécessaire,
//    la même référence est retournée.

import { DOMAINES_SURVEILLANCE, getDomaineCode } from './domaines'

type NoeudDomaine = Record<string, any> & {
  id?: string
  nom?: string
  code?: string
  description?: string
  items?: any[]
  sousDomaines?: any[]
  sections_origine?: Array<{ id?: string; nom?: string; description?: string }>
}

const CODES_CONNUS: ReadonlySet<string> = new Set(DOMAINES_SURVEILLANCE.map(d => d.code))

const LABELS_VERS_CODE = new Map<string, string>(
  DOMAINES_SURVEILLANCE.map(d => [d.label.toUpperCase(), d.code]),
)

/** Code de domaine normalisé d'un nœud, ou null si le domaine n'est pas reconnu. */
export function codeDomaineNoeud(noeud: NoeudDomaine): string | null {
  const candidats = [noeud?.nom, noeud?.code]
    .map(v => (typeof v === 'string' ? v.trim() : ''))
    .filter(Boolean)

  for (const brut of candidats) {
    const upper = brut.toUpperCase()
    const parLabel = LABELS_VERS_CODE.get(upper)
    if (parLabel) return parLabel
    const exact = getDomaineCode(brut).toUpperCase()
    if (CODES_CONNUS.has(exact)) return exact
    // Formats « OPS — … », « OPS/… », « OPS : … » : préfixe code domaine.
    const prefixe = [...CODES_CONNUS].find(code =>
      new RegExp(`^${code}(?:[\\s\\-_/(:.]|$)`).test(upper),
    )
    if (prefixe) return prefixe
  }
  return null
}

function decrireSection(noeud: NoeudDomaine) {
  return {
    ...(noeud.id ? { id: String(noeud.id) } : {}),
    ...(noeud.nom ? { nom: String(noeud.nom) } : {}),
    ...(noeud.description ? { description: String(noeud.description) } : {}),
  }
}

function ajouterItemsUniques(base: any[], ajout: any[]): void {
  const vus = new Set<string>()
  for (const item of base) {
    if (item?.id) vus.add(String(item.id))
  }
  for (const item of ajout || []) {
    const id = item?.id ? String(item.id) : ''
    if (id && vus.has(id)) continue
    if (id) vus.add(id)
    base.push(item)
  }
}

function ajouterSousDomainesUniques(base: any[], ajout: any[]): void {
  const vus = new Set<string>()
  for (const sd of base) {
    if (sd?.id) vus.add(String(sd.id))
  }
  for (const sd of ajout || []) {
    const id = sd?.id ? String(sd.id) : ''
    if (id && vus.has(id)) continue
    if (id) vus.add(id)
    base.push(sd)
  }
}

/**
 * Fusionne les nœuds de premier niveau partageant le même code de domaine.
 * Retourne une nouvelle liste uniquement si au moins deux nœuds ont été
 * fusionnés ; sinon retourne l'entrée d'origine.
 */
export function regrouperHierarchieParDomaine<T extends NoeudDomaine>(
  domaines: T[] | null | undefined,
): T[] | null {
  if (!Array.isArray(domaines) || domaines.length === 0) return domaines ?? null

  const parCode = new Map<string, NoeudDomaine>()
  const resultat: NoeudDomaine[] = []
  let modifie = false

  for (const domaine of domaines) {
    if (!domaine || typeof domaine !== 'object') {
      resultat.push(domaine)
      continue
    }
    const code = codeDomaineNoeud(domaine)
    if (!code) {
      // Domaine non reconnu (ex. « Hors périmètre ») : jamais fusionné à tort.
      resultat.push(domaine)
      continue
    }
    const existant = parCode.get(code)
    if (!existant) {
      const copie: NoeudDomaine = {
        ...domaine,
        code: domaine.code || code,
        items: [...(domaine.items || [])],
        sousDomaines: [...(domaine.sousDomaines || [])],
        sections_origine: Array.isArray(domaine.sections_origine)
          ? [...domaine.sections_origine]
          : [decrireSection(domaine)],
      }
      parCode.set(code, copie)
      resultat.push(copie)
      continue
    }

    modifie = true
    ajouterItemsUniques(existant.items || (existant.items = []), domaine.items || [])
    ajouterSousDomainesUniques(existant.sousDomaines || (existant.sousDomaines = []), domaine.sousDomaines || [])
    existant.sections_origine = [
      ...(existant.sections_origine || []),
      decrireSection(domaine),
    ]
  }

  return modifie ? (resultat as T[]) : domaines
}
