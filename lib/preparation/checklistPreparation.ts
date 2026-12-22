// lib/preparation/checklistPreparation.ts
// Alimente la checklist de préparation exploitant :
//  - priorité à la checklist réellement préparée/envoyée par l'ANACIM
//    (`planning.checklist_hierarchy`) ;
//  - repli sur une liste générique par domaine si aucune checklist n'est
//    encore disponible (périmètre connu, documents et points clés).

import { getDomaineLabel } from '@/lib/domaines'

export interface ItemPreparation {
  id: string
  domaine: string
  domaineLabel: string
  categorie: 'documents' | 'site' | 'checklist'
  label: string
  description: string
  numero?: string
  reference?: string
}

export const DOMAINE_ITEMS: Record<string, {
  doc: { label: string; desc: string }
  site: { label: string; desc: string }
}> = {
  SGS: {
    doc: { label: 'Documentation SGS', desc: 'Manuel SGS, politique de sécurité, registres de sécurité, comptes-rendus de revue de direction' },
    site: { label: 'Affichages et culture sécurité', desc: 'Politique sécurité affichée, canaux de notification, comptes-rendus diffusés, culture juste' },
  },
  SLI: {
    doc: { label: 'Documentation SLI', desc: 'Plan d\'intervention, rapports d\'exercices, registre des équipements, conventions' },
    site: { label: 'Équipements SLI et accès', desc: 'Véhicules d\'intervention, extincteurs, EPI, alarme, accès pistes en moins de 3 min' },
  },
  PHY: {
    doc: { label: 'Plans et registres physiques', desc: 'Plan de masse, registres de surveillance, certifications des surfaces, dossier technique' },
    site: { label: 'Infrastructures et signalisation', desc: 'État des pistes/taxiways, aires de stationnement, signalisation horizontale' },
  },
  OLS: {
    doc: { label: 'Études et limitations obstacles', desc: 'Études aéronautiques, surfaces de limitation, procédures de dérogation' },
    site: { label: 'Surfaces de dégagement', desc: 'Dégagement des surfaces de limitation, obstacles recensés, suivi des permis' },
  },
  RA: {
    doc: { label: 'Plan de gestion RA', desc: 'Plan de gestion du risque animalier, registre d\'observations, analyse des tendances' },
    site: { label: 'Dispositifs RA', desc: 'Clôtures périphériques, dispositifs d\'effarouchement, gestion des déchets' },
  },
  ELEC: {
    doc: { label: 'Plans et maintenance électrique', desc: 'Plans des réseaux, registre de maintenance, rapports d\'essais, certification' },
    site: { label: 'Alimentations et secours', desc: 'Groupes électrogènes, alimentations de secours, onduleurs, éclairage de sécurité' },
  },
  MFP: {
    doc: { label: 'Registre balisage', desc: 'Registre de maintenance des feux, rapports de surveillances nocturnes, carnet de suivi' },
    site: { label: 'Balisage et marquages', desc: 'Feux de piste/taxiways, PAPI, balises obstructions, marquages au sol, panneaux' },
  },
  COP: {
    doc: { label: 'Organisation et compétences', desc: 'Organigrammes, attestations de formation, qualifications du personnel, habilitations' },
    site: { label: 'Personnel et formation', desc: 'Effectifs conformes au manuel, formations à jour, registre de présence' },
  },
  OPS: {
    doc: { label: 'Procédures opérationnelles', desc: 'SAM à jour, manuel d\'exploitation, consignes opérationnelles, procédures d\'urgence' },
    site: { label: 'Conformité opérationnelle', desc: 'Application des procédures, coordination équipages, gestion des vols, documentation piste' },
  },
}

const CODES_DOMAINES = ['SGS', 'SLI', 'PHY', 'OLS', 'RA', 'ELEC', 'MFP', 'COP', 'OPS', 'AGA']

export function normaliserCodeDomaine(domaine: unknown): string {
  const brut = String(domaine || '').toUpperCase()
  if (CODES_DOMAINES.includes(brut)) return brut
  const trouve = CODES_DOMAINES.find(c => new RegExp(`(^|[^A-Z])${c}([^A-Z]|$)`).test(brut))
  if (trouve) return trouve
  const premier = brut.split(/[^A-Z]/).find(Boolean)
  return premier || brut || 'AUTRE'
}

function labelDomaine(code: string): string {
  if (code === 'SGS') return 'SGS · Système de Gestion de la Sécurité'
  if (code === 'AUTRE') return 'Autre domaine'
  try {
    const label = getDomaineLabel(code)
    return label && label !== code ? `${code} · ${label}` : code
  } catch {
    return code
  }
}

export function getPreparationItems(portee: string[], _profilScore?: number): ItemPreparation[] {
  const codes = portee.includes('AGA')
    ? Object.keys(DOMAINE_ITEMS)
    : portee.map(normaliserCodeDomaine)
  const uniques = [...new Set(codes)].filter(c => DOMAINE_ITEMS[c])
  const result: ItemPreparation[] = []
  uniques.forEach((code) => {
    const items = DOMAINE_ITEMS[code]
    const domaineLabel = labelDomaine(code)
    result.push({
      id: `doc_${code.toLowerCase()}`,
      domaine: code,
      domaineLabel,
      categorie: 'documents',
      label: items.doc.label,
      description: items.doc.desc,
    })
    result.push({
      id: `site_${code.toLowerCase()}`,
      domaine: code,
      domaineLabel,
      categorie: 'site',
      label: items.site.label,
      description: items.site.desc,
    })
  })
  return result
}

/**
 * Aplatit la hiérarchie de checklist préparée par l'ANACIM en items de
 * préparation exploitant. Le domaine SGS est exclu : il relève de
 * l'auto-évaluation PAOE dédiée.
 */
export function extraireItemsHierarchiePreparation(domaines: unknown): ItemPreparation[] {
  const resultat: ItemPreparation[] = []
  const vus = new Set<string>()
  let compteur = 0

  const parcourir = (noeud: any, code: string, domaineLabel: string) => {
    if (!noeud || typeof noeud !== 'object') return
    const items = Array.isArray(noeud.items) ? noeud.items : []
    for (const item of items) {
      if (!item || typeof item !== 'object') continue
      const libelle = String(
        item.point_verification || item.libelle || item.description || '',
      ).trim()
      if (!libelle) continue
      const idBrut = item.id ? String(item.id) : `item-${code}-${++compteur}`
      const id = vus.has(idBrut) ? `${idBrut}-${++compteur}` : idBrut
      vus.add(id)
      const reference = String(
        item.reference_reglementaire || item.ref_reglementaire || '',
      ).trim()
      const directive = String(item.directive_preuve || '').trim()
      resultat.push({
        id,
        domaine: code,
        domaineLabel,
        categorie: 'checklist',
        label: libelle,
        description: directive,
        ...(item.numero ? { numero: String(item.numero) } : {}),
        ...(reference ? { reference } : {}),
      })
    }
    const sousDomaines = Array.isArray(noeud.sousDomaines) ? noeud.sousDomaines : []
    for (const sd of sousDomaines) parcourir(sd, code, domaineLabel)
    const sousSous = Array.isArray(noeud.sousSousDomaines) ? noeud.sousSousDomaines : []
    for (const ssd of sousSous) parcourir(ssd, code, domaineLabel)
  }

  const liste = Array.isArray(domaines) ? domaines : []
  for (const domaine of liste) {
    if (!domaine || typeof domaine !== 'object') continue
    const code = normaliserCodeDomaine((domaine as any).nom || (domaine as any).code || (domaine as any).id)
    if (code === 'SGS') continue
    parcourir(domaine, code, labelDomaine(code))
  }
  return resultat
}

/**
 * Sélectionne les items de préparation : checklist envoyée par l'ANACIM si
 * elle existe, sinon liste générique construite depuis la portée.
 */
export function itemsPreparationPourPlanning(
  portee: string[],
  checklistHierarchy?: unknown,
  profilScore?: number,
): { items: ItemPreparation[]; source: 'checklist' | 'generique' } {
  const depuisChecklist = extraireItemsHierarchiePreparation(checklistHierarchy)
  if (depuisChecklist.length > 0) {
    return { items: depuisChecklist, source: 'checklist' }
  }
  return { items: getPreparationItems(portee || [], profilScore), source: 'generique' }
}
