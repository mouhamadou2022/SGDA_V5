// lib/__tests__/knowledgeLayer.test.ts
// Tests du Knowledge Layer / RAG hybride (Lot 2) :
// - chunking normalisé (page, section, paragraphe, offsets) ;
// - scoring hybride BM25 + trigrammes + boosts + diversité ;
// - embeddings locaux (cosinus, Ollama batch/fallback, repli silencieux) ;
// - historique de versions documentaire ;
// - recherche hybride serveur (local et avec embeddings).

import { construireChunksDocument, viderCacheChunks } from '../ia/knowledge/chunking'
import {
  calculerBoosts,
  construireContexteBM25,
  normaliserBM25,
  obtenirStatsChunk,
  scoreBM25,
  similariteJaccard,
  similariteTrigrammes,
  tokensRecherche,
  trigrammesDe,
} from '../ia/knowledge/scoring'
import {
  configurerEmbeddings,
  cosinusSimilarite,
  genererEmbeddings,
  reinitialiserCacheIndisponibiliteEmbeddings,
} from '../ia/knowledge/embeddings'
import {
  construireEntreeVersionDocument,
  empreinteDocument,
} from '../ia/knowledge/versions'
import { rechercherConnaissancesHybrides } from '../ia/knowledge/rechercheHybride'
import {
  classerCandidatsAvecDocs,
  recupererExtraitsAvecDocs,
} from '../ia/rag/reglementaireRag'
import type { KitDocument } from '../store'

function makeDoc(overrides: Partial<KitDocument> = {}): KitDocument {
  return {
    id: `doc_${Math.random().toString(36).slice(2, 8)}`,
    nom: 'RAS 14 Vol I',
    type_document: 'reglementation',
    type_document_oaci: 'RAS-14',
    version: '2023.1',
    date_revision: '2023-06-01',
    etat: 'a_jour',
    domaines: ['PHY'],
    fichier_url: '',
    fichier_nom: 'ras14.pdf',
    fichier_taille: 0,
    mots_cles: ['piste'],
    accessible_exploitant: false,
    telechargements: 0,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    created_by: 'test',
    ...overrides,
  }
}

describe('chunking normalisé', () => {
  afterEach(() => viderCacheChunks())

  test('extrait page, section, paragraphe et offsets', () => {
    const texte = [
      'CHAPITRE 3 — PISTES',
      '3.1.2 La longueur de piste déclarée doit être conforme aux performances.',
      '\f',
      'Page 2 sur 5',
      'SECTION 2 — BALISAGE',
      'La largeur de piste doit rester dégagée.',
    ].join('\n')
    const doc = makeDoc({ id: 'doc-meta', domaines: ['PHY'], contenu_complet: texte })
    const chunks = construireChunksDocument(doc)
    expect(chunks.length).toBeGreaterThanOrEqual(2)

    const premier = chunks[0]
    expect(premier.section).toBe('CHAPITRE 3 — PISTES')
    expect(premier.paragraphe).toBe('3.1.2')
    expect(premier.page).toBe(1)
    expect(typeof premier.offsetDebut).toBe('number')
    expect(typeof premier.offsetFin).toBe('number')
    expect(premier.chunkId).toContain('doc-meta:contenu:0:')

    const second = chunks.find(c => c.contenu.includes('largeur de piste'))
    expect(second).toBeDefined()
    expect(second?.section).toBe('SECTION 2 — BALISAGE')
    expect(second?.page).toBe(2)
  })

  test('les extraits manuels sont conservés et priorisés comme chunks citables', () => {
    const doc = makeDoc({
      id: 'doc-extrait',
      extraits: [{
        reference: 'RAS 14 I §3.1.2',
        titre: 'Longueur de piste',
        contenu_resume: 'La longueur de piste déclarée doit être conforme.',
        statut: 'ACTIF',
        domaines: ['PHY'],
        type_entite_cible: 'tous',
        source_document_id: 'doc-extrait',
        detecte_le: '2024-01-01',
      }],
    })
    const chunks = construireChunksDocument(doc)
    expect(chunks).toHaveLength(1)
    expect(chunks[0].source).toBe('extrait')
    expect(chunks[0].paragraphe).toBe('3.1.2')
  })

  test('cache : même document/content → mêmes chunks, contenu modifié → recalcul', () => {
    const doc = makeDoc({ id: 'doc-cache', contenu_complet: 'Premier contenu réglementaire suffisamment long.' })
    const a = construireChunksDocument(doc)
    const b = construireChunksDocument(doc)
    expect(b).toBe(a)
    const doc2 = makeDoc({ id: 'doc-cache2', contenu_complet: 'Deuxième contenu totalement différent.' })
    const c = construireChunksDocument(doc2)
    expect(c[0].contenu).toContain('Deuxième')
  })
})

describe('scoring hybride local', () => {
  test('BM25 classe le chunk contenant les termes de la requête', () => {
    const s1 = obtenirStatsChunk({}, 'Le balisage lumineux doit être maintenu en état.')
    const s2 = obtenirStatsChunk({}, 'Le personnel doit être formé aux procédures.')
    const req = tokensRecherche('balisage lumineux')
    const ctx = construireContexteBM25([s1, s2], req)
    const score1 = normaliserBM25(scoreBM25(req, s1, ctx))
    const score2 = normaliserBM25(scoreBM25(req, s2, ctx))
    expect(score1).toBeGreaterThan(score2)
    expect(score1).toBeGreaterThan(0)
    expect(score1).toBeLessThanOrEqual(1)
  })

  test('trigrammes : tolère les variantes morphologiques et les fautes légères', () => {
    const base = trigrammesDe('balisage lumineux de piste')
    expect(similariteTrigrammes(trigrammesDe('baliser lumineuse'), base)).toBeGreaterThan(0.15)
    expect(similariteTrigrammes(trigrammesDe('formation du personnel'), base)).toBeLessThan(0.1)
  })

  test('boosts exacts : phrase exacte, référence et nombre', () => {
    const stats = obtenirStatsChunk({}, 'RAS 14 I §3.1.2 : la largeur de piste doit être de 45 mètres minimum.')
    const boost = calculerBoosts('ras 14 §3.1.2 largeur de piste 45', stats, 'RAS 14 I §3.1.2 — Pistes')
    expect(boost).toBeGreaterThan(5)
  })

  test('similarité Jaccard pour la déduplication', () => {
    expect(similariteJaccard(new Set(['a', 'b', 'c']), new Set(['a', 'b', 'c']))).toBe(1)
    expect(similariteJaccard(new Set(['a', 'b']), new Set(['x', 'y']))).toBe(0)
  })
})

describe('embeddings locaux', () => {
  const OLD_ENV = process.env
  beforeEach(() => {
    process.env = { ...OLD_ENV }
    reinitialiserCacheIndisponibiliteEmbeddings()
  })
  afterAll(() => { process.env = OLD_ENV })

  test('cosinusSimilarite : vecteurs identiques = 1, orthogonaux = 0', () => {
    expect(cosinusSimilarite([1, 0, 0], [1, 0, 0])).toBeCloseTo(1)
    expect(cosinusSimilarite([1, 0, 0], [0, 1, 0])).toBeCloseTo(0)
    expect(cosinusSimilarite([1], [1, 0])).toBe(0)
  })

  test('configuration par défaut : actif, modèle local nomic-embed-text', () => {
    const cfg = configurerEmbeddings({})
    expect(cfg.actif).toBe(true)
    expect(cfg.modele).toBe('nomic-embed-text')
    expect(cfg.bases[0]).toBe('http://localhost:11434')
    expect(configurerEmbeddings({ RAG_EMBEDDINGS_ENABLED: 'false' }).actif).toBe(false)
  })

  test('génère des embeddings via Ollama /api/embed (lot)', async () => {
    process.env.OLLAMA_URL = 'http://127.0.0.1:11434'
    const fetchMock = jest.fn(async () => ({
      ok: true,
      json: async () => ({ embeddings: [[0.1, 0.2], [0.3, 0.4]] }),
    }))
    const original = global.fetch
    ;(global as any).fetch = fetchMock
    try {
      const vecteurs = await genererEmbeddings(['texte A', 'texte B'], {
        config: configurerEmbeddings({ ...process.env, OLLAMA_URL: 'http://127.0.0.1:11434' }),
      })
      expect(vecteurs).toEqual([[0.1, 0.2], [0.3, 0.4]])
      expect(fetchMock).toHaveBeenCalledWith(
        'http://127.0.0.1:11434/api/embed',
        expect.objectContaining({ method: 'POST' }),
      )
    } finally {
      ;(global as any).fetch = original
    }
  })

  test('Ollama indisponible : retourne null sans exception (repli silencieux)', async () => {
    const original = global.fetch
    ;(global as any).fetch = jest.fn(async () => { throw new Error('ECONNREFUSED') })
    try {
      const vecteurs = await genererEmbeddings(['texte'], {
        config: configurerEmbeddings({ ...process.env, OLLAMA_URL: 'http://127.0.0.1:11434' }),
        ignorerCacheIndisponibilite: true,
      })
      expect(vecteurs).toBeNull()
    } finally {
      ;(global as any).fetch = original
    }
  })
})

describe('historique de versions documentaire', () => {
  test('empreinte stable, change si contenu/extraits/version changent', () => {
    const base = makeDoc({ id: 'doc-v', contenu_complet: 'Texte v1', version: '1.0' })
    const e1 = empreinteDocument(base)
    const e2 = empreinteDocument({ ...base })
    const e3 = empreinteDocument({ ...base, contenu_complet: 'Texte v2' })
    const e4 = empreinteDocument({ ...base, version: '2.0' })
    expect(e1).toBe(e2)
    expect(e1).not.toBe(e3)
    expect(e1).not.toBe(e4)
  })

  test('snapshot contient les métadonnées et extraits, sans le texte intégral', () => {
    const doc = makeDoc({
      id: 'doc-snap',
      contenu_complet: 'Texte très long interne',
      extraits: [{
        reference: 'RAS 14 I §1',
        titre: 'Titre',
        contenu_resume: 'Résumé',
        statut: 'ACTIF',
        domaines: ['PHY'],
        type_entite_cible: 'tous',
        source_document_id: 'doc-snap',
        detecte_le: '2024-01-01',
      }],
    })
    const entree = construireEntreeVersionDocument(doc, 'admin-1')
    expect(entree.document_id).toBe('doc-snap')
    expect(entree.created_by).toBe('admin-1')
    expect(entree.snapshot.extraits_count).toBe(1)
    expect(entree.snapshot.contenu_hash).toBeTruthy()
    expect(JSON.stringify(entree.snapshot)).not.toContain('Texte très long interne')
  })
})

describe('recherche hybride serveur', () => {
  const OLD_ENV = process.env
  beforeEach(() => {
    process.env = { ...OLD_ENV }
    delete process.env.NEXT_PUBLIC_SUPABASE_URL
    delete process.env.SUPABASE_SERVICE_ROLE_KEY
    reinitialiserCacheIndisponibiliteEmbeddings()
    viderCacheChunks()
  })
  afterAll(() => { process.env = OLD_ENV })

  test('mode local (embeddings désactivés) : BM25 + trigrammes + métadonnées', async () => {
    const docs = [
      makeDoc({
        id: 'doc-1',
        domaines: ['ELEC'],
        extraits: [{
          reference: 'RAS 14 I §9.2.1',
          titre: 'Balisage lumineux',
          contenu_resume: 'Le balisage lumineux doit être maintenu en état de fonctionnement.',
          statut: 'ACTIF',
          domaines: ['ELEC'],
          type_entite_cible: 'tous',
          source_document_id: 'doc-1',
          detecte_le: '2024-01-01',
        }],
      }),
    ]
    const res = await rechercherConnaissancesHybrides(
      docs,
      { domaines: ['ELEC'], requete: 'balisage lumineux', maxChunks: 3, maxChars: 2000 },
      { config: { actif: false, modele: 'test', timeoutMs: 500, bases: [] } },
    )
    expect(res.moteur).toBe('hybride-local')
    expect(res.extraits).toHaveLength(1)
    expect(res.extraits[0].reference).toBe('RAS 14 I §9.2.1')
    expect(res.contexte).toContain('RÈGLE ANTI-FABRICATION')
    expect(res.stats.embeddingsUtilises).toBe(0)
  })

  test('mode embeddings : utilise Ollama local et re-classe les candidats', async () => {
    const docs = [
      makeDoc({
        id: 'doc-a',
        domaines: ['PHY'],
        extraits: [{
          reference: 'RAS 14 §1',
          titre: 'Piste',
          contenu_resume: 'La piste doit être conforme.',
          statut: 'ACTIF',
          domaines: ['PHY'],
          type_entite_cible: 'tous',
          source_document_id: 'doc-a',
          detecte_le: '2024-01-01',
        }],
      }),
    ]
    const original = global.fetch
    ;(global as any).fetch = jest.fn(async (_url: string, init: any) => {
      const body = JSON.parse(init.body)
      if (Array.isArray(body.input)) {
        return { ok: true, json: async () => ({ embeddings: body.input.map(() => [1, 0, 0]) }) }
      }
      return { ok: true, json: async () => ({ embedding: [1, 0, 0] }) }
    })
    try {
      const res = await rechercherConnaissancesHybrides(
        docs,
        { domaines: ['PHY'], requete: 'piste conforme', maxChunks: 2, maxChars: 1000 },
        { config: { actif: true, modele: 'test-embed', timeoutMs: 1000, bases: ['http://localhost:11434'] } },
      )
      expect(res.moteur).toBe('hybride-embeddings')
      expect(res.stats.embeddingsUtilises).toBeGreaterThanOrEqual(1)
      expect(res.extraits[0].scores?.embedding).toBeGreaterThan(0)
    } finally {
      ;(global as any).fetch = original
    }
  })

  test('classerCandidatsAvecDocs expose les métadonnées et la sélection respecte le budget', () => {
    const docs = [
      makeDoc({
        id: 'doc-long',
        domaines: ['OPS'],
        contenu_complet: Array.from({ length: 30 }, (_, i) => `Paragraphe ${i} : procédure opérationnelle numéro ${i}.`).join('\n'),
      }),
    ]
    const candidats = classerCandidatsAvecDocs(docs, { domaines: ['OPS'], requete: 'procédure numéro 12' })
    expect(candidats.length).toBeGreaterThan(0)
    expect(candidats[0].cite.chunk_id).toBeTruthy()
    expect(candidats[0].cite.scores).toBeDefined()
    const extraits = recupererExtraitsAvecDocs(docs, { domaines: ['OPS'], maxChars: 300, maxChunks: 20 })
    expect(extraits.reduce((s, e) => s + e.contenu.length, 0)).toBeLessThanOrEqual(300)
  })
})
