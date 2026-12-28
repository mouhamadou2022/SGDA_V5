// lib/__tests__/kitIngestionMapping.test.ts
// Phase 0 — Ingestion fiable (empreintes, états) & mapping documentaire
// (RAS 14 Vol. I / Vol. II / RAS 19, hélistations).

import type { KitDocument } from '../store'
import {
  empreinteContenu,
  empreinteFichier,
  etatExtractionDocument,
  estExtraitSysteme,
} from '../kitIngestion'
import {
  DOMAINE_DOCUMENTS,
  HELISTATION_MAPPING,
  getSourcesForDomaine,
  matcherDocument,
  typeEntiteDocument,
  typeOaciCompatible,
  RE_RAS14_VOL_I,
  RE_RAS14_VOL_II,
  RE_RAS19,
} from '../kitDocMapping'
import { detecterReferenceBase } from '../ia/agents/kitDocAgent'
import { besoinRegenererExtraits } from '../ia/rag/reglementaireRag'
import { analyserGapsReglementaires } from '../ia/regulatoryGapAnalyzer'
import { decouperChapitres } from '../services/pdfExtractor'
import { construireChunksDocument, viderCacheChunks } from '../ia/knowledge/chunking'

function makeDoc(overrides: Partial<KitDocument> = {}): KitDocument {
  return {
    id: `doc_${Math.random().toString(36).slice(2, 8)}`,
    nom: 'RAS 14 Vol I',
    type_document: 'reglementation',
    type_document_oaci: 'RAS-14',
    version: 'v1.0',
    date_revision: '2026-01-01',
    etat: 'a_jour',
    domaines: ['PHY'],
    fichier_url: '',
    fichier_nom: 'ras14.pdf',
    fichier_taille: 0,
    mots_cles: [],
    accessible_exploitant: false,
    telechargements: 0,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    created_by: 'test',
    ...overrides,
  }
}

describe('kitIngestion — empreintes et état extraction', () => {
  test('empreinteContenu est déterministe et sensible au contenu', () => {
    expect(empreinteContenu('Amendement n°8')).toBe(empreinteContenu('Amendement n°8'))
    expect(empreinteContenu('Amendement n°8')).not.toBe(empreinteContenu('Amendement n°7'))
  })

  test('empreinteFichier combine url, taille et last-modified', () => {
    const base = empreinteFichier({ url: 'https://x/a.pdf', taille: 100, derniereModif: 't1' })
    expect(base).toBe(empreinteFichier({ url: 'https://x/a.pdf', taille: 100, derniereModif: 't1' }))
    expect(base).not.toBe(empreinteFichier({ url: 'https://x/a.pdf', taille: 101, derniereModif: 't1' }))
    expect(base).not.toBe(empreinteFichier({ url: 'https://x/b.pdf', taille: 100, derniereModif: 't1' }))
  })

  test('état extraction : non_extraite, a_reextraire, a_verifier, a_jour', () => {
    const version = 'v1.0'
    expect(etatExtractionDocument({ version })).toBe('non_extraite')
    expect(etatExtractionDocument({
      version, texte_extrait_le: '2026-01-01', texte_extrait_version: 'v0.9',
      extraction_empreinte: 'e', fichier_empreinte: 'f',
    })).toBe('a_reextraire')
    expect(etatExtractionDocument({
      version, texte_extrait_le: '2026-01-01', texte_extrait_version: version,
      extraction_empreinte: 'e',
    })).toBe('a_verifier')
    expect(etatExtractionDocument({
      version, texte_extrait_le: '2026-01-01', texte_extrait_version: version,
      extraction_empreinte: 'e', fichier_empreinte: 'f',
    })).toBe('a_jour')
  })

  test('estExtraitSysteme distingue les extraits générés des extraits manuels', () => {
    const docId = 'doc-1'
    expect(estExtraitSysteme({
      source_document_id: docId,
      reference: 'RAS 14 I — CHAPITRE 3 Pistes',
      titre: 'CHAPITRE 3 Pistes',
    }, docId)).toBe(true)
    expect(estExtraitSysteme({
      source_document_id: docId,
      reference: 'RAS 14 I §[à préciser]',
      titre: 'Générique',
    }, docId)).toBe(true)
    expect(estExtraitSysteme({
      source_document_id: docId,
      reference: 'RAS 14 I §3.2.1',
      titre: 'Pistes',
    }, docId)).toBe(false)
    expect(estExtraitSysteme({
      source_document_id: 'autre',
      reference: 'RAS 14 I — CHAPITRE 3 Pistes',
      titre: 'CHAPITRE 3 Pistes',
    }, docId)).toBe(false)
  })
})

describe('besoinRegenererExtraits — empreintes', () => {
  test('régénère si l’empreinte des extraits ne correspond plus au contenu', () => {
    const contenu = 'x'.repeat(800000)
    const extraits = Array.from({ length: 10 }, (_, i) => ({
      reference: `RAS 14 I — Chapitre ${i + 1}`,
      titre: `Chapitre ${i + 1}`,
      contenu_resume: 'Contenu réel du chapitre réglementaire. '.repeat(10),
      statut: 'ACTIF' as const,
      domaines: ['PHY'],
      type_entite_cible: 'tous' as const,
      source_document_id: 'd1',
      detecte_le: '2026-01-01',
    }))
    expect(besoinRegenererExtraits({
      contenu_complet: contenu,
      extraits,
      extraits_empreinte: empreinteContenu(contenu),
    })).toBe(false)
    expect(besoinRegenererExtraits({
      contenu_complet: contenu,
      extraits,
      extraits_empreinte: empreinteContenu('ancien contenu'),
    })).toBe(true)
  })
})

describe('kitDocMapping — RAS 14 Vol. I / Vol. II / RAS 19', () => {
  test('regex Vol. I et Vol. II non ambiguës', () => {
    expect(RE_RAS14_VOL_I.test('RAS 14 Volume I')).toBe(true)
    expect(RE_RAS14_VOL_I.test('RAS 14, Vol. I')).toBe(true)
    expect(RE_RAS14_VOL_I.test('RAS 14 Volume II')).toBe(false)
    expect(RE_RAS14_VOL_II.test('RAS 14 Volume II')).toBe(true)
    expect(RE_RAS14_VOL_II.test('RAS 14, Vol. II')).toBe(true)
    expect(RE_RAS14_VOL_II.test('RAS 14 Volume I')).toBe(false)
    expect(RE_RAS19.test('RAS 19')).toBe(true)
  })

  test('SGS (aérodrome comme hélistation) pointe sur RAS 19 + Doc 9859, jamais RAS 14', () => {
    for (const mapping of [DOMAINE_DOCUMENTS, HELISTATION_MAPPING]) {
      const sgs = mapping.find(m => m.code === 'SGS')
      expect(sgs).toBeTruthy()
      expect(sgs!.sources[0].type_oaci).toBe('RAS-19')
      expect(sgs!.sources.some(s => s.type_oaci === 'RAS-14')).toBe(false)
      expect(sgs!.sources.some(s => /9859/.test(String(s.ref_pattern)))).toBe(true)
    }
  })

  test('hélistation technique : Vol. II + Doc 9261 avec chapitres', () => {
    const phy = getSourcesForDomaine('PHY', 'helistation')
    expect(phy[0].volume).toBe('II')
    expect(phy[0].chapitre).toEqual(['3'])
    expect(phy.some(s => /9261/.test(String(s.ref_pattern)))).toBe(true)
    expect(getSourcesForDomaine('OLS', 'helistation')[0].chapitre).toEqual(['4'])
    expect(getSourcesForDomaine('SLI', 'helistation')[0].chapitre).toEqual(['6'])
    expect(getSourcesForDomaine('ELEC', 'helistation')[0].chapitre).toEqual(['5'])
  })

  test('matcherDocument tolère un type OACI absent et distingue les volumes', () => {
    expect(matcherDocument({ reference_base: 'RAS 14, Vol. II', nom: 'RAS 14 Volume II' }).volume).toBe('II')
    expect(matcherDocument({ reference_base: 'RAS 14, Vol. I', nom: 'RAS 14 Volume I' }).volume).toBe('I')
    expect(matcherDocument({ nom: 'RAS 19' }).chapitres).toEqual(['1', '2', '3', '4'])
    expect(typeOaciCompatible('RAS-19', undefined)).toBe(true)
    expect(typeOaciCompatible('RAS-19', 'RAS-14')).toBe(false)
    expect(typeEntiteDocument({ reference_base: 'RAS 14, Vol. II', nom: '' })).toBe('helistation')
    expect(typeEntiteDocument({ reference_base: 'RAS 14, Vol. I', nom: '' })).toBe('aerodrome')
    expect(typeEntiteDocument({ reference_base: 'RAS 19', nom: 'RAS 19, SGS' })).toBe('tous')
  })

  test('detecterReferenceBase respecte la référence existante et détecte RAS 19', () => {
    expect(detecterReferenceBase(makeDoc({ reference_base: 'RAS 14, Vol. I', nom: 'RAS 14 I' }))).toBe('RAS 14, Vol. I')
    expect(detecterReferenceBase(makeDoc({ nom: 'RAS 19, SGS', reference_base: undefined }))).toBe('RAS 19')
    expect(detecterReferenceBase(makeDoc({ nom: 'RAS 14 Volume II', reference_base: undefined }))).toBe('RAS 14 II')
  })
})

describe('regulatoryGapAnalyzer — chapitreCouvert ancré', () => {
  test('un chiffre isolé dans le texte ne couvre pas le chapitre attendu', () => {
    const docSansChapitre = makeDoc({
      id: 'd-ras',
      nom: 'RAS 14 Volume I',
      reference_base: 'RAS 14, Vol. I',
      type_document_oaci: 'RAS-14',
      domaines: ['PHY'],
      contenu_complet: 'Édition 2023 du règlement. Aucune numérotation de section exploitable ici.',
      extraits: [],
    })
    const rSans = analyserGapsReglementaires({ documents: [docSansChapitre], ecarts: [], surveillances: [] })
    const phySans = rSans.domaines.find(d => d.code === 'PHY')!
    expect(phySans.chapitresCouverts).not.toContain('3')

    const docAvecChapitre = {
      ...docSansChapitre,
      contenu_complet: '§ 3.1.2 Longueur de piste — la piste doit être conforme.',
    }
    const rAvec = analyserGapsReglementaires({ documents: [docAvecChapitre], ecarts: [], surveillances: [] })
    const phyAvec = rAvec.domaines.find(d => d.code === 'PHY')!
    expect(phyAvec.chapitresCouverts).toContain('3')
  })
})

describe('decouperChapitres — texte ligne par ligne (extraction PDF)', () => {
  test('ignore la table des matières, les en-têtes de page et les renvois en pleine phrase', () => {
    const texte = [
      'Amendement n°8 novembre 2026',
      'CHAPITRE 1. GÉNÉRALITÉS ................................................................ 1',
      'Chapitre 1 Page 1 de 20',
      'Edition : 1',
      'Date : Janvier 2016',
      'CHAPITRE 1. GÉNÉRALITÉS',
      '1.1 Définitions',
      'Voir le RAS 14, Volume I,',
      'Chapitre 9.',
      'Chapitre 5. Elles peuvent se résumer comme suit :',
      'CHAPITRE 2. RENSEIGNEMENTS SUR LES AÉRODROMES',
      '2.1 Données aéronautiques',
      'CHAPITRE 3. CARACTÉRISTIQUES PHYSIQUES',
      '3.1 Pistes',
    ].join('\n')
    const chapitres = decouperChapitres(texte)
    const titres = chapitres.map(c => c.titre)
    expect(titres).toContain('CHAPITRE 1. GÉNÉRALITÉS')
    expect(titres).toContain('CHAPITRE 2. RENSEIGNEMENTS SUR LES AÉRODROMES')
    expect(titres).toContain('CHAPITRE 3. CARACTÉRISTIQUES PHYSIQUES')
    expect(titres.some(t => t.includes('........'))).toBe(false)
    expect(titres.some(t => /Page \d+ de \d+/.test(t))).toBe(false)
    expect(titres.some(t => t.includes('Elles peuvent se résumer'))).toBe(false)
  })
})

describe('chunking — en-têtes de page et paragraphes', () => {
  afterEach(() => viderCacheChunks())

  test('les en-têtes de page ne deviennent ni section ni contenu de chunk', () => {
    const doc = makeDoc({
      id: 'doc-entetes',
      reference_base: 'RAS 14, Vol. I',
      nom: 'RAS 14 Volume I',
      domaines: ['PHY'],
      contenu_complet: [
        'CHAPITRE 3. CARACTÉRISTIQUES PHYSIQUES',
        'Chapitre 3 Page 4 de 25',
        'Edition : 1',
        'Date : Janvier 2016',
        'Amendement n°8 novembre 2026',
        '3.4.1 Une piste est placée à l’intérieur d’une bande.',
        '3.4.2 La bande de piste doit s’étendre en amont du seuil.',
      ].join('\n'),
    })
    const chunks = construireChunksDocument(doc)
    expect(chunks.length).toBeGreaterThan(0)
    for (const c of chunks) {
      expect(c.contenu).not.toMatch(/Page 4 de 25/)
      expect(c.contenu).not.toMatch(/Edition\s*:/)
      expect(c.section).not.toMatch(/Page \d+ de \d+/)
    }
    const chunk34 = chunks.find(c => c.contenu.includes('3.4.1'))!
    expect(chunk34.paragraphe).toBe('3.4.1')
    expect(chunk34.contenu).toContain('3.4.2')
  })
})
