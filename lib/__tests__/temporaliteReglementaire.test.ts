// lib/__tests__/temporaliteReglementaire.test.ts
// Lot 1 — Moteur générique de temporalité réglementaire :
// dates, fenêtres d'applicabilité, en-têtes tolérants OCR, découpage en
// chapitres, chunks temporels et classement RAG selon une date de référence.
// Les scénarios sont génériques (aucun numéro d'amendement codé en dur).

import type { KitDocument } from '../store'
import {
  analyserLigneTemporelle,
  detecterEnteteReglementaire,
  extraireNumeroBaseEntete,
  formaterDateFr,
  normaliserDateReference,
  parserDateReglementaire,
  statutTemporalFenetre,
} from '../temporaliteReglementaire'
import { decouperChapitres, filtrerChapitresParMapping } from '../services/pdfExtractor'
import { construireChunksDocument, viderCacheChunks } from '../ia/knowledge/chunking'
import {
  classerCandidatsAvecDocs,
  extraitsDepuisChapitres,
  formaterContexteReglementaire,
} from '../ia/rag/reglementaireRag'

function makeDoc(overrides: Partial<KitDocument> = {}): KitDocument {
  return {
    id: `doc_${Math.random().toString(36).slice(2, 8)}`,
    nom: 'RAS 14 Vol I',
    type_document: 'reglementation',
    type_document_oaci: 'RAS-14',
    version: '2026.1',
    date_revision: '2026-11-26',
    etat: 'a_jour',
    domaines: ['OPS', 'PHY'],
    extraits: [],
    mots_cles: [],
    accessible_exploitant: false,
    telechargements: 0,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    created_by: 'test',
    fichier_url: '',
    fichier_nom: 'ras14.pdf',
    fichier_taille: 0,
    ...overrides,
  }
}

describe('temporalité — parsing des dates', () => {
  test('accepte les formats français, anglais et ISO', () => {
    expect(parserDateReglementaire('21 novembre 2030')).toBe('2030-11-21')
    expect(parserDateReglementaire('1er janvier 2020')).toBe('2020-01-01')
    expect(parserDateReglementaire('28 November 2024')).toBe('2024-11-28')
    expect(parserDateReglementaire('2026-11-26')).toBe('2026-11-26')
    expect(parserDateReglementaire('27/11/2024')).toBe('2024-11-27')
    expect(parserDateReglementaire('32 novembre 2030')).toBeNull()
  })

  test('normalise et formate une date de référence', () => {
    expect(normaliserDateReference('2031-01-01')).toBe('2031-01-01')
    expect(normaliserDateReference(new Date(2026, 10, 26))).toBe('2026-11-26')
    expect(formaterDateFr('2030-11-21')).toBe('21 novembre 2030')
  })
})

describe('temporalité — statuts et fenêtres', () => {
  test('en_vigueur, a_venir, perimee, inconnu', () => {
    expect(statutTemporalFenetre({ applicable_au: '2030-11-20' }, '2026-12-29')).toBe('en_vigueur')
    expect(statutTemporalFenetre({ applicable_du: '2030-11-21' }, '2026-12-29')).toBe('a_venir')
    expect(statutTemporalFenetre({ applicable_au: '2024-11-27' }, '2026-12-29')).toBe('perimee')
    expect(statutTemporalFenetre({ applicable_du: '2024-11-28' }, '2026-12-29')).toBe('en_vigueur')
    expect(statutTemporalFenetre(null, '2026-12-29')).toBe('inconnu')
    expect(statutTemporalFenetre({ applicable_du: '2024-01-01', applicable_au: '2024-12-31' }, '2024-06-01')).toBe('en_vigueur')
  })

  test('détecte les étiquettes et clauses en tête de paragraphe', () => {
    const until = analyserLigneTemporelle('(Applicable jusqu’au 20 novembre 2030)')
    expect(until?.etiquette).toBe(true)
    expect(until?.fenetre).toMatchObject({ applicable_au: '2030-11-20' })

    const from = analyserLigneTemporelle('[Applicable à compter du 28 novembre 2024]')
    expect(from?.etiquette).toBe(true)
    expect(from?.fenetre).toMatchObject({ applicable_du: '2024-11-28' })

    const range = analyserLigneTemporelle('Applicable du 1er janvier 2024 au 31 décembre 2025')
    expect(range?.fenetre).toMatchObject({ applicable_du: '2024-01-01', applicable_au: '2025-12-31' })

    const clauseOld = analyserLigneTemporelle('3.12.9 Jusqu’au 20 novembre 2030, l’emplacement doit…')
    expect(clauseOld?.clauseDebutParagraphe).toBe(true)
    expect(clauseOld?.paragraphe).toBe('3.12.9')
    expect(clauseOld?.fenetre).toMatchObject({ applicable_au: '2030-11-20' })

    const clauseNew = analyserLigneTemporelle('3.12.9 À compter du 21 novembre 2030, l’emplacement doit…')
    expect(clauseNew?.clauseDebutParagraphe).toBe(true)
    expect(clauseNew?.fenetre).toMatchObject({ applicable_du: '2030-11-21' })

    const clauseSimple = analyserLigneTemporelle('Jusqu’au 27 novembre 2024, la méthode s’applique.')
    expect(clauseSimple?.clauseDebutParagraphe).toBe(true)
    expect(clauseSimple?.paragraphe).toBeUndefined()
    expect(clauseSimple?.fenetre).toMatchObject({ applicable_au: '2024-11-27' })

    // Ligne de sommaire ou trop longue : ignorée.
    expect(analyserLigneTemporelle('Applicable à compter du 21 novembre 2030 ........ 13')).toBeNull()
  })
})

describe('temporalité — en-têtes génériques (OCR et versions)', () => {
  test('reconnaît et normalise les variantes de chapitres / appendices / suppléments', () => {
    const ch4 = detecterEnteteReglementaire('CHAPTIRE 4 BIS. LIMITATION ET SUPPRESSION DES')
    expect(ch4).toMatchObject({ type: 'chapitre', numero: '4', suffixe: 'BIS', identifiant: '4 BIS' })
    expect(ch4?.ligneNormalisee).toContain('CHAPITRE 4 BIS.')

    const app = detecterEnteteReglementaire('APPENDICE 1. COULEURS DES FEUX')
    expect(app).toMatchObject({ type: 'appendice', numero: '1' })

    const sup = detecterEnteteReglementaire('SUPPLÉMENT A. ÉLÉMENTS INDICATIFS')
    expect(sup).toMatchObject({ type: 'supplement', numero: 'A' })
    expect(sup?.ligneNormalisee).toContain('SUPPLÉMENT')

    const sec = detecterEnteteReglementaire('SECTION 2 — BALISAGE')
    expect(sec).toMatchObject({ type: 'section', numero: '2' })
  })

  test('ignore sommaire, en-têtes de page et faux positifs', () => {
    expect(detecterEnteteReglementaire('CHAPITRE 1. GÉNÉRALITÉS ........ 1')).toBeNull()
    expect(detecterEnteteReglementaire('Chapitre 4 Page 1 de 12')).toBeNull()
    expect(detecterEnteteReglementaire('Section B-B')).toBeNull()
    expect(detecterEnteteReglementaire('section AD 1.5.')).toBeNull()
    expect(detecterEnteteReglementaire('Chapitre 4.')).toMatchObject({ identifiant: '4' })
  })

  test('le numéro de base reste disponible pour le mapping (4 et 4 BIS → 4)', () => {
    expect(extraireNumeroBaseEntete('CHAPITRE 4. LIMITATION')).toBe('4')
    expect(extraireNumeroBaseEntete('CHAPITRE 4 BIS. LIMITATION')).toBe('4')
  })
})

describe('temporalité — découpage en chapitres et filtrage par date', () => {
  const TEXTE = [
    'CHAPITRE 1. GÉNÉRALITÉS',
    '1.1 Objet',
    'Texte général.',
    'CHAPITRE 4. LIMITATION ET SUPPRESSION DES',
    'OBSTACLES',
    '(Applicable jusqu’au 20 novembre 2030)',
    '4.1 Anciennes spécifications',
    'Contenu de la version historique.',
    'CHAPTIRE 4 BIS. LIMITATION ET SUPPRESSION DES',
    'OBSTACLES',
    '(Applicable à compter du 21 novembre 2030)',
    '4.1 Nouvelles spécifications',
    'Contenu de la version future.',
    'CHAPITRE 5. AIDES VISUELLES',
    '5.1 Généralités',
    'Texte du chapitre 5.',
  ].join('\n')

  test('découpe 4 et 4 BIS avec leurs fenêtres respectives', () => {
    const chapitres = decouperChapitres(TEXTE)
    const ch4 = chapitres.find(c => c.titre.startsWith('CHAPITRE 4. LIMITATION'))
    const ch4bis = chapitres.find(c => c.titre.startsWith('CHAPITRE 4 BIS.'))
    expect(ch4?.applicable_au).toBe('2030-11-20')
    expect(ch4bis?.applicable_du).toBe('2030-11-21')
    expect(ch4bis?.contenu).toContain('version future')
  })

  test('le filtrage par domaine choisit la version applicable à la date de référence', () => {
    const chapitres = decouperChapitres(TEXTE)
    const en2026 = filtrerChapitresParMapping(chapitres, 'OLS', 'aerodrome', { date_reference: '2026-12-29' })
    expect(en2026.textes).toHaveLength(1)
    expect(en2026.textes[0]).toContain('version historique')

    const en2031 = filtrerChapitresParMapping(chapitres, 'OLS', 'aerodrome', { date_reference: '2031-01-01' })
    expect(en2031.textes).toHaveLength(1)
    expect(en2031.textes[0]).toContain('version future')

    const tout = filtrerChapitresParMapping(chapitres, 'OLS', 'aerodrome', { inclure_non_applicables: true })
    expect(tout.textes).toHaveLength(2)
  })

  test('les extraits générés propagent la fenêtre temporelle', () => {
    const chapitres = decouperChapitres(TEXTE)
    const extraits = extraitsDepuisChapitres(
      { id: 'doc-1', nom: 'RAS 14 Vol I', reference_base: 'RAS 14, Vol. I', domaines: ['OLS'] },
      chapitres,
      20,
    )
    const ex4 = extraits.find(e => e.titre.startsWith('CHAPITRE 4. LIMITATION'))
    const ex4bis = extraits.find(e => e.titre.startsWith('CHAPITRE 4 BIS.'))
    expect(ex4?.applicable_au).toBe('2030-11-20')
    expect(ex4bis?.applicable_du).toBe('2030-11-21')
  })
})

describe('temporalité — chunking et RAG', () => {
  afterEach(() => viderCacheChunks())

  const TEXTE = [
    'CHAPITRE 3. CARACTÉRISTIQUES PHYSIQUES',
    '3.12.8 Un paragraphe stable.',
    '3.12.9 Jusqu’au 20 novembre 2030, l’emplacement du point d’attente doit respecter la règle historique.',
    'Suite de la version historique.',
    '3.12.9 À compter du 21 novembre 2030, l’emplacement du point d’attente doit respecter la règle nouvelle.',
    'Suite de la version nouvelle.',
    '3.13 Aires de trafic',
    '3.13.1 Les aires de trafic sont prévues.',
    'CHAPITRE 9. SERVICES',
    '9.7 Assistance en escale',
    '(Applicable à compter du 26 novembre 2026)',
    '9.7.1 L’Autorité évalue l’assistance en escale.',
    '9.8 Utilisation des véhicules',
    '9.8.1 Les véhicules sont autorisés.',
  ].join('\n')

  test('sépare les deux versions d’un même paragraphe et rattache les fenêtres', () => {
    const doc = makeDoc({ id: 'doc-temp', contenu_complet: TEXTE })
    const chunks = construireChunksDocument(doc, 1100)

    const versions = chunks.filter(c => c.contenu.includes('3.12.9'))
    expect(versions).toHaveLength(2)
    const ancienne = versions.find(c => c.contenu.includes('règle historique'))
    const nouvelle = versions.find(c => c.contenu.includes('règle nouvelle'))
    expect(ancienne?.applicable_au).toBe('2030-11-20')
    expect(nouvelle?.applicable_du).toBe('2030-11-21')

    const assurance = chunks.find(c => c.contenu.includes('9.7.1 L’Autorité'))
    expect(assurance?.applicable_du).toBe('2026-11-26')

    const vehicules = chunks.find(c => c.contenu.includes('9.8.1 Les véhicules'))
    expect(vehicules?.applicable_du).toBeUndefined()
    expect(vehicules?.applicable_au).toBeUndefined()
  })

  test('le classement RAG privilégie la version applicable à la date demandée', () => {
    const doc = makeDoc({ id: 'doc-rag', contenu_complet: TEXTE })
    const params = {
      domaines: ['OPS'],
      requete: 'emplacement point d’attente respecter règle',
      maxChunks: 5,
    }
    const en2026 = classerCandidatsAvecDocs([doc], { ...params, date_reference: '2026-12-29' })
    const top2026 = en2026.find(c => c.cite.contenu.includes('3.12.9'))
    expect(top2026?.cite.applicable_au).toBe('2030-11-20')
    expect(top2026?.cite.statut_temporal).toBe('en_vigueur')
    const future2026 = en2026.find(c => c.cite.contenu.includes('règle nouvelle'))
    expect(future2026?.cite.statut_temporal).toBe('a_venir')
    expect(top2026!.score).toBeGreaterThan(future2026!.score)

    const en2031 = classerCandidatsAvecDocs([doc], { ...params, date_reference: '2031-01-01' })
    const top2031 = en2031.find(c => c.cite.contenu.includes('3.12.9'))
    expect(top2031?.cite.applicable_du).toBe('2030-11-21')
    expect(top2031?.cite.statut_temporal).toBe('en_vigueur')
  })

  test('formaterContexteReglementaire signale les dispositions non applicables', () => {
    const contexte = formaterContexteReglementaire([
      {
        document_id: 'doc-1',
        document_nom: 'RAS 14 Vol I',
        reference_base: 'RAS 14, Vol. I',
        version: '2026.1',
        statut: 'a_jour',
        reference: 'RAS 14, Vol. I — CHAPITRE 4 BIS',
        titre: 'CHAPITRE 4 BIS',
        contenu: 'Version future.',
        domaine: 'OLS',
        priorite: 1,
        applicable_du: '2030-11-21',
        statut_temporal: 'a_venir',
        date_reference: '2026-12-29',
      },
    ])
    expect(contexte).toContain('DISPOSITION NON APPLICABLE AU 29 décembre 2026')
  })
})
