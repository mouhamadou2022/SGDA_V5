// lib/checklistTemplatesOrganisation.ts
// Organisation d'affichage des templates du Kit Inspecteur.
//
// Un template = un document ANACIM (un seul enregistrement). Les domaines
// (OPS, PHY, SLI, SGS, COP...) sont des étiquettes internes des sections,
// pas des templates séparés. Ce module centralise :
//  - le comptage des items et la ventilation par domaine ;
//  - le rattachement d'un template aux usages métier (certification,
//    homologation aérodrome/hélistation, surveillance continue, validation) ;
//  - le contrôle de cohérence portée déclarée / domaines réels.
//
// Aucun accès réseau, aucune mutation : helpers purs testables.

import { getDomaineLabel, normaliserRecherche } from './domaines'
import { codeDomaineNoeud } from './checklistRegroupement'

export type GroupeChecklistTemplate =
  | 'certification'
  | 'homologation_aerodrome'
  | 'homologation_helistation'
  | 'surveillance_aerodrome_certifie'
  | 'surveillance_aerodrome_homologue'
  | 'surveillance_helistation'
  | 'validation_site'
  | 'autres'

export interface ResumeDomaineChecklist {
  code: string
  libelle: string
  items: number
}

export interface InfosTemplatePourClassement {
  key: string
  type?: string
  code?: string
  nom?: string
  categorie?: string
  regime?: string
  type_entite_cible?: string
  sous_type_entite?: string
}

/** Compte tous les items d'un nœud (3 niveaux de hiérarchie). */
export function compterItemsNoeud(noeud: any): number {
  if (!noeud || typeof noeud !== 'object') return 0
  let total = Array.isArray(noeud.items) ? noeud.items.length : 0
  for (const sd of noeud.sousDomaines || []) {
    if (!sd || typeof sd !== 'object') continue
    total += Array.isArray(sd.items) ? sd.items.length : 0
    for (const ssd of sd.sousSousDomaines || []) {
      if (ssd && typeof ssd === 'object' && Array.isArray(ssd.items)) total += ssd.items.length
    }
  }
  return total
}

/** Compte tous les items d'une hiérarchie complète. */
export function compterItemsHierarchie(domaines: any[] | null | undefined): number {
  if (!Array.isArray(domaines)) return 0
  return domaines.reduce((total, d) => total + compterItemsNoeud(d), 0)
}

/**
 * Ventile les items d'un template par domaine reconnu. Les sections brutes
 * portant le même code (ex. plusieurs sections OPS) sont additionnées pour
 * l'affichage, sans modifier la hiérarchie stockée. Les nœuds sans domaine
 * reconnu conservent leur nom d'origine.
 */
export function resumerDomainesChecklist(domaines: any[] | null | undefined): ResumeDomaineChecklist[] {
  if (!Array.isArray(domaines) || domaines.length === 0) return []

  const parCle = new Map<string, ResumeDomaineChecklist>()
  for (const noeud of domaines) {
    if (!noeud || typeof noeud !== 'object') continue
    const code = codeDomaineNoeud(noeud)
    const nom = typeof noeud.nom === 'string' ? noeud.nom.trim() : ''
    const cle = code ? `code:${code}` : `nom:${nom || 'inconnu'}`
    const libelle = code ? code : (nom || 'Sans domaine')
    const items = compterItemsNoeud(noeud)
    const existant = parCle.get(cle)
    if (existant) {
      existant.items += items
    } else {
      parCle.set(cle, { code: code || libelle, libelle, items })
    }
  }

  return [...parCle.values()]
}

/** Vrai si la portée déclarée correspond aux domaines réellement présents. */
export function porteeCoherente(
  portee: string[] | null | undefined,
  domaines: any[] | null | undefined,
): { coherente: boolean; declaree: string[]; reelle: string[] } {
  const declaree = [...new Set((portee || []).map(p => String(p || '').trim().toUpperCase()).filter(Boolean))].sort()
  const reelle = [...new Set(
    resumerDomainesChecklist(domaines)
      .map(d => (d.libelle || d.code || '').trim().toUpperCase())
      .filter(Boolean),
  )].sort()
  const coherente = declaree.length === reelle.length && declaree.every((v, i) => v === reelle[i])
  return { coherente, declaree, reelle }
}

function typeDepuisKey(key: string): string {
  const prefixe = String(key || '').split('_')[0].toUpperCase()
  return ['IT', 'SOP', 'QSC', 'SGS', 'VALIDATION_SITE', 'HMG', 'COP', 'AUT'].includes(prefixe)
    ? prefixe
    : ''
}

function entitesTemplate(info: InfosTemplatePourClassement): Array<'aerodrome' | 'helistation'> {
  const cible = String(info.type_entite_cible || '').toLowerCase()
  if (cible === 'helistation') return ['helistation']
  if (cible === 'mixte' || cible === 'tous') return ['aerodrome', 'helistation']
  if (cible === 'aerodrome') return ['aerodrome']

  const marqueur = normaliserRecherche([
    info.key, info.code, info.nom, info.sous_type_entite,
  ].filter(Boolean).join(' '))
  return /\bheli/.test(marqueur) ? ['helistation'] : ['aerodrome']
}

function regimeTemplate(info: InfosTemplatePourClassement): 'certifie' | 'homologue' | undefined {
  const regime = String(info.regime || '').toLowerCase()
  if (regime === 'certifie') return 'certifie'
  if (regime === 'homologue') return 'homologue'

  const marqueur = normaliserRecherche([info.key, info.code, info.nom].filter(Boolean).join(' '))
  if (/\bqsc hmg\b/.test(marqueur) || /\bhmg\b/.test(marqueur) || /homolog/.test(marqueur)) return 'homologue'
  if (/\bqsc cert\b/.test(marqueur) || /\bcert\b/.test(marqueur) || /certif/.test(marqueur)) return 'certifie'
  return undefined
}

/**
 * Placements d'un template dans les accordéons métier. Un même document peut
 * volontairement apparaître dans deux usages (ex. checklist d'homologation
 * réutilisée en surveillance continue), mais jamais dupliqué par domaine.
 */
export function classerTemplateParUsage(info: InfosTemplatePourClassement): GroupeChecklistTemplate[] {
  const type = String(info.type || typeDepuisKey(info.key) || '').toUpperCase()
  const marqueur = normaliserRecherche([info.key, info.code, info.nom].filter(Boolean).join(' '))
  const categorie = String(info.categorie || '').toLowerCase()
  const entites = entitesTemplate(info)
  const regime = regimeTemplate(info)
  const estHomologation = type === 'HMG' || categorie === 'homologation' ||
    /\bhmg\b/.test(marqueur) || /homolog/.test(marqueur)

  const placements = new Set<GroupeChecklistTemplate>()

  if (type === 'SGS') {
    // SGS_CONTINUE est la checklist de surveillance continue SGS (maturité
    // PAOE ciblée) ; SGS_PAOE reste le référentiel complet de certification.
    if (categorie === 'surveillance_continue' || /CONTINUE/i.test(`${info.code || ''} ${info.key || ''}`)) {
      placements.add('surveillance_aerodrome_certifie')
      placements.add('surveillance_aerodrome_homologue')
      return [...placements]
    }
    placements.add('certification')
    return [...placements]
  }
  if (type === 'IT' || type === 'SOP' || type === 'COP') {
    placements.add('certification')
    return [...placements]
  }
  if (type === 'VALIDATION_SITE' || categorie === 'validation_site') {
    placements.add('validation_site')
    return [...placements]
  }
  if (type === 'AUT' || categorie === 'autres') {
    placements.add('autres')
    return [...placements]
  }

  for (const entite of entites) {
    if (entite === 'helistation') {
      if (estHomologation) placements.add('homologation_helistation')
      if (stateSurveillanceAutorisee(type, categorie, estHomologation)) {
        placements.add('surveillance_helistation')
      }
      continue
    }

    if (estHomologation) {
      placements.add('homologation_aerodrome')
      // Règle métier : la checklist d'homologation est réutilisée en
      // surveillance continue pour les aérodromes homologués.
      placements.add('surveillance_aerodrome_homologue')
      continue
    }

    if (stateSurveillanceAutorisee(type, categorie, estHomologation)) {
      if (regime === 'certifie') placements.add('surveillance_aerodrome_certifie')
      else if (regime === 'homologue') placements.add('surveillance_aerodrome_homologue')
      else {
        placements.add('surveillance_aerodrome_certifie')
        placements.add('surveillance_aerodrome_homologue')
      }
    }
  }

  if (placements.size === 0) placements.add('autres')
  return [...placements]
}

function stateSurveillanceAutorisee(type: string, categorie: string, estHomologation: boolean): boolean {
  return type === 'QSC' || type === 'HMG' || estHomologation || categorie === 'surveillance_continue'
}

/** Libellé lisible d'un domaine (code connu ou nom brut). */
export function libelleDomaineResume(resume: ResumeDomaineChecklist): string {
  const code = String(resume.code || '').toUpperCase()
  const label = getDomaineLabel(code)
  return label === code ? (resume.libelle || resume.code) : label
}

/** Vrai si le template est partagé entre homologation et surveillance continue. */
export function templatePartageHomologationSurveillance(placements: GroupeChecklistTemplate[]): boolean {
  const hmg = placements.some(p => p.startsWith('homologation_'))
  const surv = placements.some(p => p.startsWith('surveillance_'))
  return hmg && surv
}
