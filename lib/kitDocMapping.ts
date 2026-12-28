// lib/kitDocMapping.ts
// Correspondance domaine de surveillance ↔ documents du Kit Inspecteur.
//
// Règles (Phase 0) :
//  - le RAS est toujours la source primaire (priorité 1), les Doc OACI / guides
//    ANACIM la source secondaire (priorité 2/3) ;
//  - RAS 14 Vol. I (aérodromes), RAS 14 Vol. II (hélistations) et RAS 19 (SGS)
//    sont trois référentiels DISTINCTS — jamais confondus par une regex ;
//  - les regex Vol. I / Vol. II sont ancrées et n'acceptent pas « II » pour « I ».

import type { TypeDocumentOACI } from '@/lib/store'

export interface SourceMapping {
  ref_pattern: RegExp
  type_oaci?: TypeDocumentOACI | string
  volume?: string
  partie?: string
  chapitre?: string | string[]
  priorite: 1 | 2 | 3  // 1=RAS (primaire), 2=Doc technique, 3=Guide/autre
}

export interface DomaineDocMapping {
  code: string
  sources: SourceMapping[]
}

// ── Regex de référence (exportées pour être réutilisées partout) ────────────
// « RAS 14, Vol. I », « RAS 14 Vol I », « RAS 14 Volume I », « RAS 14 I »
export const RE_RAS14_VOL_I =
  /\bras\s*14\s*(?:,\s*)?(?:vol(?:ume)?\.?\s*)?(?:i(?!\w)|1(?!\d))/i
// « RAS 14, Vol. II », « RAS 14 Volume II », « RAS 14 II », « RAS 14 Volume 2 »
export const RE_RAS14_VOL_II =
  /\bras\s*14\s*(?:,\s*)?(?:vol(?:ume)?\.?\s*)?(?:ii(?!\w)|2(?!\d))/i
export const RE_ANNEXE14_VOL_I =
  /\bannexe\s*14\s*(?:,\s*)?(?:vol(?:ume)?\.?\s*)?(?:i(?!\w)|1(?!\d))/i
export const RE_ANNEXE14_VOL_II =
  /\bannexe\s*14\s*(?:,\s*)?(?:vol(?:ume)?\.?\s*)?(?:ii(?!\w)|2(?!\d))/i
export const RE_RAS19 = /\b(?:ras|annexe)\s*19\b/i
export const RE_DOC_9261 = /\bdoc\s*9261\b/i
export const RE_DOC_9981 = /\bdoc\s*9981\b/i
export const RE_DOC_9859 = /\bdoc\s*9859\b/i

export const DOMAINE_DOCUMENTS: DomaineDocMapping[] = [
  {
    code: 'SGS',
    sources: [
      { ref_pattern: RE_RAS19, type_oaci: 'RAS-19', chapitre: ['1', '2', '3', '4'], priorite: 1 },
      { ref_pattern: RE_DOC_9859, type_oaci: 'Guides', chapitre: ['8', '9'], priorite: 2 },
    ],
  },
  {
    code: 'PHY',
    sources: [
      { ref_pattern: RE_RAS14_VOL_I, type_oaci: 'RAS-14', volume: 'I', chapitre: '3', priorite: 1 },
      { ref_pattern: RE_ANNEXE14_VOL_I, type_oaci: 'RAS-14', volume: 'I', chapitre: '3', priorite: 1 },
      { ref_pattern: /doc\s*9157.*part.*1/i, type_oaci: 'Guides', partie: '1', chapitre: ['4', '5', '6'], priorite: 2 },
      { ref_pattern: /doc\s*9157.*part.*2/i, type_oaci: 'Guides', partie: '2', chapitre: ['1', '2', '3', '4'], priorite: 2 },
      { ref_pattern: /doc\s*9157.*part.*3/i, type_oaci: 'Guides', partie: '3', chapitre: ['1', '2', '3', '4'], priorite: 2 },
    ],
  },
  {
    code: 'OLS',
    sources: [
      { ref_pattern: RE_RAS14_VOL_I, type_oaci: 'RAS-14', volume: 'I', chapitre: ['4', '6'], priorite: 1 },
      { ref_pattern: RE_ANNEXE14_VOL_I, type_oaci: 'RAS-14', volume: 'I', chapitre: ['4', '6'], priorite: 1 },
      { ref_pattern: /doc\s*9137.*part.*6/i, type_oaci: 'Guides', partie: '6', priorite: 2 },
      { ref_pattern: /cir\s*301/i, priorite: 3 },
    ],
  },
  {
    code: 'OPS',
    sources: [
      { ref_pattern: RE_RAS14_VOL_I, type_oaci: 'RAS-14', volume: 'I', chapitre: ['2', '9', '10'], priorite: 1 },
      { ref_pattern: RE_ANNEXE14_VOL_I, type_oaci: 'RAS-14', volume: 'I', chapitre: ['2', '9', '10'], priorite: 1 },
      { ref_pattern: RE_DOC_9981, chapitre: ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'], priorite: 2 },
      // Doc 9981 Partie II = Gestion opérationnelle des aérodromes (chapitres 1-10) -- un seul document
      { ref_pattern: /doc\s*9157.*part.*6/i, priorite: 2 },
      { ref_pattern: /doc\s*9137.*part.*2/i, priorite: 2 },
      { ref_pattern: /doc\s*9137.*part.*8/i, priorite: 2 },
      { ref_pattern: /pans.*aerodromes/i, priorite: 2 },
      { ref_pattern: /grf/i, priorite: 3 },
      { ref_pattern: /doc\s*9774/i, priorite: 3 },
    ],
  },
  {
    code: 'ELEC',
    sources: [
      { ref_pattern: RE_RAS14_VOL_I, type_oaci: 'RAS-14', volume: 'I', chapitre: '9', priorite: 1 },
      { ref_pattern: RE_ANNEXE14_VOL_I, type_oaci: 'RAS-14', volume: 'I', chapitre: '9', priorite: 1 },
      { ref_pattern: /doc\s*9157.*part.*5/i, priorite: 2 },
    ],
  },
  {
    code: 'RA',
    sources: [
      { ref_pattern: RE_RAS14_VOL_I, type_oaci: 'RAS-14', volume: 'I', chapitre: '9', priorite: 1 },
      { ref_pattern: RE_ANNEXE14_VOL_I, type_oaci: 'RAS-14', volume: 'I', chapitre: '9', priorite: 1 },
      { ref_pattern: /doc\s*9137.*part.*3/i, priorite: 2 },
      { ref_pattern: /doc\s*9332/i, priorite: 3 },
    ],
  },
  {
    code: 'COP',
    sources: [
      { ref_pattern: RE_RAS14_VOL_I, type_oaci: 'RAS-14', volume: 'I', chapitre: '1.4', priorite: 1 },
      { ref_pattern: RE_ANNEXE14_VOL_I, type_oaci: 'RAS-14', volume: 'I', chapitre: '1.4', priorite: 1 },
      { ref_pattern: /manuel.*métiers.*anacim|manuel.*compétences.*anacim/i, priorite: 2 },
      { ref_pattern: /doc\s*9683/i, priorite: 3 },
    ],
  },
  {
    code: 'MFP',
    sources: [
      { ref_pattern: RE_RAS14_VOL_I, type_oaci: 'RAS-14', volume: 'I', chapitre: ['5', '6', '7'], priorite: 1 },
      { ref_pattern: RE_ANNEXE14_VOL_I, type_oaci: 'RAS-14', volume: 'I', chapitre: ['5', '6', '7'], priorite: 1 },
      { ref_pattern: /doc\s*9157.*part.*4/i, priorite: 2 },
    ],
  },
  {
    code: 'SLI',
    sources: [
      { ref_pattern: RE_RAS14_VOL_I, type_oaci: 'RAS-14', volume: 'I', chapitre: '9', priorite: 1 },
      { ref_pattern: RE_ANNEXE14_VOL_I, type_oaci: 'RAS-14', volume: 'I', chapitre: '9', priorite: 1 },
      { ref_pattern: /doc\s*9137.*part.*1/i, priorite: 2 },
      { ref_pattern: /doc\s*9137.*part.*7/i, priorite: 2 },
    ],
  },
]

// Vol. II — Hélistations : chapitres réels du référentiel
// 1 Généralités · 2 Renseignements · 3 Caractéristiques physiques
// 4 Obstacles · 5 Aides visuelles · 6 Interventions d'urgence
function sourcesHelistationTechnique(chapitres: string[]): SourceMapping[] {
  return [
    { ref_pattern: RE_RAS14_VOL_II, type_oaci: 'RAS-14', volume: 'II', chapitre: chapitres, priorite: 1 },
    { ref_pattern: RE_DOC_9261, type_oaci: 'Guides', partie: 'II', priorite: 2 },
  ]
}

export const HELISTATION_MAPPING: DomaineDocMapping[] = [
  {
    code: 'SGS',
    sources: [
      { ref_pattern: RE_RAS19, type_oaci: 'RAS-19', chapitre: ['1', '2', '3', '4'], priorite: 1 },
      { ref_pattern: RE_DOC_9859, type_oaci: 'Guides', chapitre: ['8', '9'], priorite: 2 },
    ],
  },
  { code: 'PHY', sources: sourcesHelistationTechnique(['3']) },
  { code: 'OLS', sources: sourcesHelistationTechnique(['4']) },
  { code: 'SLI', sources: sourcesHelistationTechnique(['6']) },
  { code: 'ELEC', sources: sourcesHelistationTechnique(['5']) },
  { code: 'MFP', sources: sourcesHelistationTechnique(['5']) },
  { code: 'COP', sources: sourcesHelistationTechnique(['1']) },
  { code: 'OPS', sources: sourcesHelistationTechnique(['2']) },
  { code: 'RA', sources: sourcesHelistationTechnique(['4']) },
]

/**
 * Un type OACI de source ne bloque la correspondance que si le document
 * porte un type explicite différent. Les documents hérités sans
 * `type_document_oaci` restent rattachables par leur référence/nom.
 */
export function typeOaciCompatible(typeSource?: string | null, typeDocument?: string | null): boolean {
  if (!typeSource) return true
  if (!typeDocument) return true
  return typeDocument === typeSource
}

/** Entité cible déduite de la référence d'un document (RAS 14 I / II / RAS 19). */
export function typeEntiteDocument(doc: {
  reference_base?: string | null
  nom?: string | null
  type_document_oaci?: string | null
}): 'aerodrome' | 'helistation' | 'tous' {
  const texte = `${doc.reference_base || ''} ${doc.nom || ''}`
  if (RE_RAS14_VOL_II.test(texte) || RE_DOC_9261.test(texte)) return 'helistation'
  if (RE_RAS14_VOL_I.test(texte)) return 'aerodrome'
  if (RE_RAS19.test(texte)) return 'tous'
  return 'tous'
}

export function getMappingForDomaine(domaine: string, type_entite: string): DomaineDocMapping | undefined {
  const mappings = type_entite === 'helistation'
    ? HELISTATION_MAPPING
    : DOMAINE_DOCUMENTS
  return mappings.find(m => m.code === domaine)
}

export function matcherDocument(
  doc: { type_document_oaci?: string; reference_base?: string; nom?: string }
): { volume?: string; partie?: string; chapitres?: string[] } {
  const text = `${doc.reference_base || ''} ${doc.nom || ''}`
  for (const mapping of [...DOMAINE_DOCUMENTS, ...HELISTATION_MAPPING]) {
    for (const source of mapping.sources) {
      if (!typeOaciCompatible(source.type_oaci, doc.type_document_oaci)) continue
      if (source.ref_pattern.test(text)) {
        return {
          volume: source.volume,
          partie: source.partie,
          chapitres: Array.isArray(source.chapitre) ? source.chapitre : source.chapitre ? [source.chapitre] : undefined,
        }
      }
    }
  }
  return {}
}

export function getSourcesForDomaine(
  domaine: string,
  type_entite: 'aerodrome' | 'helistation' | 'mixte' | 'tous'
): SourceMapping[] {
  const mapping = getMappingForDomaine(domaine, type_entite === 'helistation' ? 'helistation' : 'aerodrome')
  return mapping?.sources || []
}
