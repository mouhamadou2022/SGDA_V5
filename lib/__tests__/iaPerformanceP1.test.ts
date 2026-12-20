// lib/__tests__/iaPerformanceP1.test.ts
// Phase P1 : routage des modèles par complexité, évaluation qwen3:4b
// (rejetée, non activée par défaut), cache documentaire, meilleure sélection
// de passages (IDF + normalisation longueur) et parallélisation bornée.

import {
  copiloteAgent,
  preparerContextePieces,
  viderCacheLectureDocumentaire,
} from '../ia/agents/copiloteAgent'
import { aiClient } from '../ia/aiClient'
import { decouperEnLots, selectionnerLotsPertinents } from '../ia/documentChunking'

jest.mock('../ia/aiClient', () => ({ aiClient: { call: jest.fn() } }))
const appelIA = aiClient.call as jest.Mock

const ENV_INITIAL = { ...process.env }

function chargerProviders(): typeof import('../ia/providers') {
  let mod: typeof import('../ia/providers') | undefined
  jest.isolateModules(() => { mod = require('../ia/providers') })
  return mod!
}

beforeEach(() => {
  process.env = { ...ENV_INITIAL }
  appelIA.mockReset()
  viderCacheLectureDocumentaire()
})

afterAll(() => {
  process.env = ENV_INITIAL
})

describe('P1 — sélection de passages (IDF + normalisation par la longueur)', () => {
  test('un terme rare (« RESA ») prime sur la répétition d’un terme fréquent', () => {
    const paragraphePiste = 'La piste est ouverte aux aéronefs. '.repeat(55) + '\n\n'
    const paragrapheNeutre = 'Dispositions générales diverses sans rapport. '.repeat(45) + '\n\n'
    const paragrapheResa = 'La RESA de la piste 18R mesure 240 mètres conformément au référentiel. '.repeat(30) + '\n\n'
    const texte = paragraphePiste + paragrapheNeutre + paragrapheResa
    const lots = decouperEnLots(texte, 2000)
    const sel = selectionnerLotsPertinents(lots, 'Quelle est la longueur de la RESA de la piste 18R ?', 2400)
    expect(sel.texte).toContain('240 mètres')
  })

  test('remplit le budget restant avec un lot voisin du passage pertinent (contexte)', () => {
    const p = (mot: string) => `${mot} : ` + 'a'.repeat(880) + '\n\n'
    const texte = p('INTRODUCTION') + p('CONTEXTE AVANT') + p('CIBLE RESA 240 metres') + p('CONTEXTE APRES')
    const lots = decouperEnLots(texte, 1000)
    expect(lots.length).toBeGreaterThanOrEqual(4)
    const budget = lots[2].texte.length * 2 + 80 // place pour le meilleur lot + un voisin
    const sel = selectionnerLotsPertinents(lots, 'Quelle est la RESA ?', budget)
    expect(sel.texte).toContain('CIBLE RESA 240 metres')
    expect(sel.texte).toContain('CONTEXTE AVANT')
    expect(sel.texte).not.toContain('INTRODUCTION')
    expect(sel.complet).toBe(false)
  })
})

describe('P1 — cache documentaire (lecture intégrale map/réduce)', () => {
  const pieceLongue = {
    id: 'p-cache',
    nom: 'reglement.pdf',
    texte: Array.from({ length: 4 }, (_, i) => `Partie ${i + 1} : ${'donnee '.repeat(1300)}`).join('\n'),
    statutLecture: 'ok' as const,
  }

  test('même pièce + même question : la lecture n’est payée qu’une fois', async () => {
    appelIA.mockResolvedValue({ content: 'Fait pertinent.', ok: true, usage: { completion_tokens: 10 } })
    const question = 'Fais une synthèse complète du document.'
    const prep1 = await preparerContextePieces([pieceLongue], question, 6000)
    const appelsApres1 = appelIA.mock.calls.length
    expect(appelsApres1).toBeGreaterThanOrEqual(2)
    expect(prep1.texte).toContain('Fait pertinent.')

    const prep2 = await preparerContextePieces([pieceLongue], question, 6000)
    expect(appelIA.mock.calls.length).toBe(appelsApres1) // cache hit
    expect(prep2.texte).toBe(prep1.texte)
    expect(prep2.noteLecture).toBe(prep1.noteLecture)

    // Purge du cache : la lecture est refaite.
    viderCacheLectureDocumentaire()
    await preparerContextePieces([pieceLongue], question, 6000)
    expect(appelIA.mock.calls.length).toBe(appelsApres1 * 2)
  })

  test('une autre question ou une autre pièce ne réutilise pas la lecture', async () => {
    appelIA.mockResolvedValue({ content: 'Fait pertinent.', ok: true, usage: { completion_tokens: 10 } })
    const q1 = 'Fais une synthèse complète du document.'
    await preparerContextePieces([pieceLongue], q1, 6000)
    const n1 = appelIA.mock.calls.length

    await preparerContextePieces([pieceLongue], 'Résume tout le document en entier.', 6000)
    const n2 = appelIA.mock.calls.length
    expect(n2).toBeGreaterThan(n1)

    await preparerContextePieces([{ ...pieceLongue, texte: pieceLongue.texte + ' Ajout.' }], q1, 6000)
    expect(appelIA.mock.calls.length).toBeGreaterThan(n2)
  })
})

describe('P1 — parallélisation bornée des lectures', () => {
  const pieceMultiLots = {
    id: 'p-par',
    nom: 'gros.pdf',
    texte: Array.from({ length: 6 }, (_, i) => `Partie ${i + 1} : ${'x'.repeat(8980)}\n`).join(''),
    statutLecture: 'ok' as const,
  }
  const nbLotsPiece = decouperEnLots(pieceMultiLots.texte, 9000).length

  function mockAvecCompteur() {
    let enCours = 0
    let maxEnCours = 0
    appelIA.mockImplementation(async () => {
      enCours++
      maxEnCours = Math.max(maxEnCours, enCours)
      await new Promise(resolve => setTimeout(resolve, 5))
      enCours--
      return { content: 'Fait du lot.', ok: true, usage: { completion_tokens: 10 } }
    })
    return () => maxEnCours
  }

  test('défaut : séquentiel (1 appel à la fois) pour ne pas saturer Ollama CPU', async () => {
    delete process.env.IA_LECTURE_CONCURRENCE
    const maxEnCours = mockAvecCompteur()
    const prep = await preparerContextePieces([pieceMultiLots], 'Analyse ce document en entier.', 6000)
    expect(maxEnCours()).toBe(1)
    expect(nbLotsPiece).toBe(6)
    expect(prep.texte).toContain('— Extrait 1/6 :')
  })

  test('IA_LECTURE_CONCURRENCE=2 : au plus 2 lectures simultanées, ordre préservé', async () => {
    process.env.IA_LECTURE_CONCURRENCE = '2'
    const maxEnCours = mockAvecCompteur()
    const prep = await preparerContextePieces([pieceMultiLots], 'Analyse ce document en entier.', 12000)
    expect(maxEnCours()).toBe(2)
    expect(appelIA.mock.calls.length).toBe(6)
    // Les notes restent dans l'ordre des lots malgré la concurrence.
    expect(prep.texte.indexOf('— Extrait 1/6')).toBeLessThan(prep.texte.indexOf('— Extrait 6/6'))
    expect(prep.texte).toContain('— Extrait 6/6')
  })
})

describe('P1 — routage modèles par complexité (extraction vs analyse)', () => {
  test('sans variable dédiée : le modèle principal est conservé (aucune régression)', () => {
    const p = chargerProviders()
    expect(p.modeleLocalSelonComplexite({ messages: [], max_tokens: 400 }, 'mistral', 'AERORISQ')).toBe('mistral')
    expect(p.modeleLocalSelonComplexite({ messages: [], max_tokens: 4096 }, 'mistral', 'AERORISQ')).toBe('mistral')
  })

  test('modèle léger configuré : uniquement pour les extractions (<= 700 tokens), jamais pour les analyses', () => {
    process.env.AERORISQ_MODEL_EXTRACTION = 'modele-extraction'
    process.env.OLLAMA_MODEL_EXTRACTION = 'ollama-extraction'
    const p = chargerProviders()
    expect(p.modeleLocalSelonComplexite({ messages: [], max_tokens: 400 }, 'mistral', 'AERORISQ')).toBe('modele-extraction')
    expect(p.modeleLocalSelonComplexite({ messages: [], max_tokens: 700 }, 'mistral', 'AERORISQ')).toBe('modele-extraction')
    expect(p.modeleLocalSelonComplexite({ messages: [], max_tokens: 701 }, 'mistral', 'AERORISQ')).toBe('mistral')
    expect(p.modeleLocalSelonComplexite({ messages: [], max_tokens: 2048 }, 'mistral', 'AERORISQ')).toBe('mistral')
    expect(p.modeleLocalSelonComplexite({ messages: [], max_tokens: 4096 }, 'mistral', 'AERORISQ')).toBe('mistral')
    expect(p.modeleLocalSelonComplexite({ messages: [], max_tokens: 400 }, 'mistral', 'OLLAMA')).toBe('ollama-extraction')
    expect(p.modeleLocalSelonComplexite({ messages: [], max_tokens: 4096 }, 'mistral', 'OLLAMA')).toBe('mistral')
  })

  test('intégration : le corps envoyé à Ollama porte le bon modèle selon la complexité', async () => {
    process.env.IA_ENABLE_AERORISQ = 'true'
    process.env.IA_ENABLE_GROQ = 'false'
    process.env.IA_ENABLE_OLLAMA = 'false'
    process.env.AERORISQ_API_URL = 'http://localhost:11434/v1/chat/completions'
    process.env.AERORISQ_MODEL = 'mistral'
    process.env.AERORISQ_MODEL_EXTRACTION = 'modele-extraction'
    const p = chargerProviders()

    const fetchMock = jest.fn(async (_url: string, _init?: RequestInit) => ({
      ok: true,
      status: 200,
      headers: new Headers(),
      json: async () => ({
        model: 'modele-extraction', message: { role: 'assistant', content: 'ok' },
        prompt_eval_count: 5, eval_count: 3,
      }),
      text: async () => '',
    } as unknown as Response))
    ;(global as any).fetch = fetchMock

    await p.callWithFallback(
      { messages: [{ role: 'user', content: 'extrait' }], max_tokens: 400 },
      { localFirst: true },
    )
    await p.callWithFallback(
      { messages: [{ role: 'user', content: 'analyse longue' }], max_tokens: 4096 },
      { localFirst: true },
    )
    const appelsChat = fetchMock.mock.calls
      .filter(c => String(c[0]).endsWith('/api/chat'))
      .map(c => JSON.parse(String((c[1] as RequestInit).body)))
    expect(appelsChat.map(b => b.model)).toEqual(['modele-extraction', 'mistral'])
    // Le changement de modèle décharge l'ancien (best-effort, /api/generate).
    const dechargements = fetchMock.mock.calls.filter(c => String(c[0]).endsWith('/api/generate'))
    expect(dechargements.length).toBeGreaterThanOrEqual(1)
  })
})
