// lib/documents/socle/documentNormalise.ts
// Socle documentaire normalisé : un modèle unique (métadonnées + sections
// canoniques) dérivé des données métier existantes, sans les modifier.
// Les exports PDF/Word/HTML et le préflight s'appuient sur ce même référentiel
// de sections pour éviter les dérives de structure et de libellés.

import { corrigerDoublePrefixeSite, nomAerodromeAvecCode } from '@/lib/nomAerodrome'
import { texteBrutHtml } from './texte'

export const REFERENTIEL_SURVEILLANCE_DEFAUT =
  'RAS 14, OACI Annexe 19 (SGS), Manuel SGS ANACIM et procédures DNA'

export const DEFAUT_SECTIONS_RAPPORT = {
  resume: '',
  introduction: '',
  methodologie: '',
  equipe: '',
  deroulement: { preparation: '', reunionOuverture: '', verificationSite: '', reunionCloture: '' },
  preoccupations: '',
  recommandations: '',
  conclusion: '',
  resultsIntro: '',
  resultsAnalysis: '',
}

export type SectionsRapportSurveillance = typeof DEFAUT_SECTIONS_RAPPORT

export interface MetadonneesDocument {
  titre: string
  sousTitre: string
  reference: string
  dateInspection: string
  dateDebut: string | null
  dateFin: string | null
  referentiel: string
  auteur: string
  organisme: string
  version: string
  codeOaci: string
  confidentialite: string
  /** En-tête institutionnel personnalisé depuis la page de garde. */
  ministere?: string
  direction?: string
  /** Mandataire signataire de la page de garde. */
  mandataire?: string
  fonctionMandataire?: string
}

export interface DefinitionSectionDocument {
  id: string
  titre: string
  niveau: 1 | 2
  /** Section rédigée dont l'absence est signalée par le préflight. */
  obligatoire: boolean
  /** Contenu généré automatiquement à partir des données (tableaux, signatures…). */
  generee?: boolean
  annexe?: boolean
  /** Clé de stockage dans rapport_sections (si différente de l'id). */
  cleStockage?: string
}

export interface SectionDocument {
  id: string
  titre: string
  niveau: 1 | 2
  html: string
  texte: string
  obligatoire: boolean
  generee: boolean
  annexe: boolean
}

export interface DocumentNormalise {
  type: 'rapport_surveillance'
  metadonnees: MetadonneesDocument
  sections: SectionDocument[]
}

/** Section rédigée libre ajoutée par l'inspecteur (hors référentiel canonique). */
export interface SectionPersonnaliseeRapport {
  id: string
  titre: string
  contenu: string
  generee?: boolean
  annexe?: boolean
}

export function lireSectionsPersonnalisees(sections: unknown): SectionPersonnaliseeRapport[] {
  const source = sections && typeof sections === 'object' ? (sections as Record<string, unknown>) : {}
  const brut = source._sectionsPersonnalisees ?? source.sectionsPersonnalisees
  if (!Array.isArray(brut)) return []
  return brut
    .map((item, index) => {
      const o = item && typeof item === 'object' ? item as Record<string, unknown> : {}
      const id = typeof o.id === 'string' && o.id.trim() ? o.id.trim() : `perso-${index}`
      const titre = typeof o.titre === 'string' ? o.titre : ''
      const contenu = typeof o.contenu === 'string' ? o.contenu : ''
      return { id, titre, contenu }
    })
    .filter(s => s.titre.trim() !== '' || s.contenu.trim() !== '')
}

export function lireTitresSections(sections: unknown): Record<string, string> {
  const source = sections && typeof sections === 'object' ? (sections as Record<string, unknown>) : {}
  const brut = source._titresSections ?? source.titresSections
  if (!brut || typeof brut !== 'object' || Array.isArray(brut)) return {}
  const titres: Record<string, string> = {}
  for (const [cle, valeur] of Object.entries(brut as Record<string, unknown>)) {
    if (typeof valeur === 'string' && valeur.trim()) titres[cle] = valeur.trim().slice(0, 160)
  }
  return titres
}

/** Référentiel canonique ordonné des sections du rapport de surveillance. */
export const SECTIONS_RAPPORT_SURVEILLANCE: readonly DefinitionSectionDocument[] = [
  { id: 'resume', titre: '1. Résumé exécutif', niveau: 1, obligatoire: true },
  { id: 'introduction', titre: '2. Introduction et contexte', niveau: 1, obligatoire: true },
  { id: 'methodologie', titre: '3. Méthodologie', niveau: 1, obligatoire: true },
  { id: 'equipe', titre: "4. Équipe d'inspection", niveau: 1, obligatoire: false },
  { id: 'deroulement.preparation', titre: '5.1 Préparation', niveau: 2, obligatoire: false, cleStockage: 'deroulement.preparation' },
  { id: 'deroulement.reunionOuverture', titre: "5.2 Réunion d'ouverture", niveau: 2, obligatoire: false, cleStockage: 'deroulement.reunionOuverture' },
  { id: 'deroulement.verificationSite', titre: '5.3 Vérification sur site', niveau: 2, obligatoire: false, cleStockage: 'deroulement.verificationSite' },
  { id: 'deroulement.reunionCloture', titre: '5.4 Réunion de clôture', niveau: 2, obligatoire: false, cleStockage: 'deroulement.reunionCloture' },
  { id: 'resultsIntro', titre: '6. Introduction des résultats', niveau: 2, obligatoire: false },
  { id: 'resultsAnalysis', titre: '6. Analyse approfondie des résultats', niveau: 2, obligatoire: false },
  { id: 'preoccupations', titre: '7. Préoccupations de sécurité', niveau: 1, obligatoire: true },
  { id: 'non_conformites', titre: '8. Non-conformités identifiées', niveau: 1, obligatoire: false, generee: true },
  { id: 'recommandations', titre: '9. Recommandations', niveau: 1, obligatoire: true },
  { id: 'conclusion', titre: '10. Conclusion', niveau: 1, obligatoire: true },
  { id: 'annexes', titre: '11. Annexes', niveau: 1, obligatoire: false, generee: true, annexe: true },
  { id: 'signatures', titre: '12. Signatures des inspecteurs', niveau: 1, obligatoire: false, generee: true },
]

/** Lit une valeur de section depuis l'objet stocké (gère deroulement.*). */
export function lireValeurSection(sections: Record<string, any> | null | undefined, id: string): string {
  const source = sections || {}
  if (id.startsWith('deroulement.')) {
    const cle = id.slice('deroulement.'.length)
    const valeur = source.deroulement?.[cle]
    return typeof valeur === 'string' ? valeur : ''
  }
  const valeur = source[id]
  return typeof valeur === 'string' ? valeur : ''
}

export function normaliserSectionsRapport(brut: unknown): SectionsRapportSurveillance {
  const source = brut && typeof brut === 'object' ? (brut as Record<string, any>) : {}
  const { _pageGardeFields, pageGardeFields, schemaVersion, ...reste } = source
  void _pageGardeFields; void pageGardeFields; void schemaVersion
  const deroulementSource = reste.deroulement && typeof reste.deroulement === 'object' ? reste.deroulement : {}
  return {
    ...DEFAUT_SECTIONS_RAPPORT,
    ...reste,
    deroulement: {
      ...DEFAUT_SECTIONS_RAPPORT.deroulement,
      ...deroulementSource,
    },
  } as SectionsRapportSurveillance
}

/**
 * Relit le JSON persisté dans `rapport_sections`.
 * Rétrocompatible : les anciens rapports ne contiennent que les sections ;
 * les nouveaux ajoutent la clé réservée `_pageGardeFields`.
 */
export function lireRapportSectionsPersistees(json?: string | null): {
  sections: SectionsRapportSurveillance
  pageGardeFields: Record<string, string>
} {
  let parsed: Record<string, any> = {}
  if (json) {
    try {
      const valeur = JSON.parse(json)
      if (valeur && typeof valeur === 'object') parsed = valeur
    } catch {
      parsed = {}
    }
  }
  const pgBrut = parsed._pageGardeFields || parsed.pageGardeFields
  const pageGardeFields: Record<string, string> = {}
  if (pgBrut && typeof pgBrut === 'object') {
    for (const [cle, valeur] of Object.entries(pgBrut)) {
      if (typeof valeur === 'string') pageGardeFields[cle] = valeur
    }
  }
  return {
    sections: normaliserSectionsRapport(parsed),
    pageGardeFields,
  }
}

/** Sérialise sections + page de garde dans le format persisté (clé réservée). */
export function serialiserRapportSections(
  sections: Record<string, any>,
  pageGardeFields?: Record<string, string> | null,
): string {
  return JSON.stringify({
    ...normaliserSectionsRapport(sections),
    ...(pageGardeFields ? { _pageGardeFields: pageGardeFields } : {}),
  })
}

/** Référence documentaire stable, dérivée de la date de surveillance. */
export function construireReferenceRapport(codeOaci?: string | null, dateDebut?: string | null): string {
  const base = dateDebut ? new Date(dateDebut) : new Date()
  const d = Number.isNaN(base.getTime()) ? new Date() : base
  const code = String(codeOaci ?? '').trim() || 'XXX'
  return `${code}_${d.getFullYear()}_${String(d.getMonth() + 1).padStart(2, '0')}_SURV`
}

function formatDateFr(iso?: string | null): string {
  if (!iso) return 'N/A'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return 'N/A'
  return d.toLocaleDateString('fr-FR')
}

export interface EntreeNormalisationRapport {
  sections?: Record<string, any> | null
  pageGardeFields?: Record<string, string> | null
  surveillance?: any
  aerodrome?: any
  profil?: any
  reference?: string | null
  dgNom?: string | null
}

export function construireMetadonneesRapportSurveillance(
  input: EntreeNormalisationRapport,
): MetadonneesDocument {
  const { surveillance, aerodrome, pageGardeFields, reference, dgNom } = input
  const pg: Record<string, string> = pageGardeFields || {}
  const codeOaci = String(aerodrome?.code_oaci ?? '').trim()
  const dateDebut = surveillance?.date_debut ? String(surveillance.date_debut) : null
  const dateFin = surveillance?.date_fin ? String(surveillance.date_fin) : null
  const titre = (pg.titreLigne1 || 'Rapport de surveillance').trim()
  const sousTitre = pg.titreLigne2
    ? corrigerDoublePrefixeSite(pg.titreLigne2)
    : nomAerodromeAvecCode(aerodrome?.nom, aerodrome?.code_oaci)
  const ref = pg.reference || reference || construireReferenceRapport(codeOaci, dateDebut)
  const dateInspection = pg.dateInspection
    || `du ${formatDateFr(dateDebut)} au ${formatDateFr(dateFin)}`
  const ministere = (pg.ministere || '').trim() || 'MINISTÈRE DES TRANSPORTS TERRESTRES ET AÉRIENS'
  const direction = (pg.direction || '').trim() || 'DIRECTION DE LA NAVIGATION AÉRIENNE ET DES AÉRODROMES'
  const mandataire = (pg.mandataire || '').trim() || dgNom || 'Directeur général ANACIM'
  const fonctionMandataire = (pg.fonctionMandataire || '').trim() || 'Directeur général ANACIM'
  return {
    titre,
    sousTitre,
    reference: ref,
    dateInspection,
    dateDebut,
    dateFin,
    referentiel: pg.referentiel || REFERENTIEL_SURVEILLANCE_DEFAUT,
    auteur: mandataire,
    organisme: 'ANACIM',
    version: pg.version || '1.0',
    codeOaci,
    confidentialite: pg.confidentialite || 'Document confidentiel - diffusion restreinte',
    ministere,
    direction,
    mandataire,
    fonctionMandataire,
  }
}

/** Construit le document normalisé (métadonnées + sections canoniques). */
export function normaliserRapportSurveillance(input: EntreeNormalisationRapport): DocumentNormalise {
  const sectionsSource = input.sections || {}
  const metadonnees = construireMetadonneesRapportSurveillance(input)
  const sections: SectionDocument[] = SECTIONS_RAPPORT_SURVEILLANCE.map(def => {
    const html = lireValeurSection(sectionsSource, def.id)
    return {
      id: def.id,
      titre: def.titre,
      niveau: def.niveau,
      html,
      texte: texteBrutHtml(html),
      obligatoire: def.obligatoire,
      generee: !!def.generee,
      annexe: !!def.annexe,
    }
  })
  return {
    type: 'rapport_surveillance',
    metadonnees,
    sections,
  }
}

/** Liste ordonnée des sections rédigées (hors sections générées) pour le préflight. */
export function sectionsRedigeesNormalisees(sections: Record<string, any> | null | undefined): SectionDocument[] {
  return normaliserRapportSurveillance({ sections }).sections.filter(s => !s.generee)
}
