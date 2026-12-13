// lib/__tests__/checklistFeedbackWiring.test.ts
// NON-RÉGRESSION : la signature réelle d'une checklist doit alimenter la
// boucle d'apprentissage (échantillon ML terrain → /api/ia/ml-samples).
// Bug d'origine : la boucle n'était branchée que sur `passerEtapeSuivante`,
// or l'UI signe via `signerChecklistSurveillance` → ml_samples restait vide
// et benchmark / modèles ML ne pouvaient jamais s'entraîner.

import { useAppStore } from '../store'

jest.mock('../datastore', () => {
  const actual = jest.requireActual('../datastore')
  return {
    ...actual,
    updateSurveillance: jest.fn(async () => ({ error: null })),
    upsertProfilRisque: jest.fn(async () => ({ error: null })),
    sendNotification: jest.fn(async () => ({ data: null, error: null })),
  }
})

const HIERARCHIE = [
  {
    id: 'd1',
    nom: 'PHY',
    description: '',
    isExpanded: true,
    progression: 100,
    ordre: 1,
    sousDomaines: [],
    items: [{ id: 'i1', numero: 'PHY01', resultat: 'SA' }],
  },
]

describe('signature checklist → échantillon ML', () => {
  afterEach(() => {
    jest.restoreAllMocks()
    delete (global as { fetch?: unknown }).fetch
  })

  test('la signature complète poste un échantillon terrain (label + features réels)', async () => {
    const fetchMock = jest.fn(async (_url: unknown, _init: unknown) => ({ ok: true, json: async () => ({ ok: true }) }))
    ;(global as { fetch?: unknown }).fetch = fetchMock

    useAppStore.setState({
      utilisateurs: [{ id: 'u1', role: 'inspector', type_inspecteur: 'inspecteur_principal' }],
      inspecteurs: [],
      surveillances: [{
        id: 's1',
        aerodrome_id: 'a1',
        type: 'periodique',
        portee: ['PHY'],
        statut: 'en_cours',
        score_global: null,
        equipe_ids: ['u1'],
        chef_id: 'u1',
        date_debut: '2026-01-01',
        date_fin: '2026-01-03',
        created_at: '',
        updated_at: '',
        signatures_checklist: [],
      }],
      ecarts: [],
      ecartsRedaction: [],
      checklistMemoryRecords: [],
      checklistHierarchy: { s1: HIERARCHIE },
      checklistItems: {},
      profilsRisque: {
        a1: {
          aerodrome_id: 'a1',
          score_global: 87,
          niveau: 'faible',
          c1: 42, c2: 100, c3: 100, c4: 98, c5: 90,
          prediction_3m: 86, prediction_6m: 84,
          tendance: 'stable',
          computed_at: '',
        },
      },
      getDelegationsBySurveillance: () => [],
      getChecklistItemsFromHierarchy: () => [{ id: 'i1', resultat: 'SA' }],
      calculerProgression: () => 100,
      recalculerProfilRisque: jest.fn(),
    } as unknown as Partial<ReturnType<typeof useAppStore.getState>>)

    const res = await useAppStore.getState().signerChecklistSurveillance('s1', {
      signataire_id: 'u1',
      signataire_nom: 'Inspecteur Test',
      signature_url: 'data:image/png;base64,xxx',
      score_global: 80,
    })

    expect(res.ok).toBe(true)

    // La boucle tourne dans un setTimeout(0) best-effort.
    await new Promise((r) => setTimeout(r, 300))

    const appel = fetchMock.mock.calls.find(
      (c) => String(c[0]).includes('/api/ia/ml-samples'),
    ) as [string, { body: string }] | undefined
    expect(appel).toBeTruthy()

    const payload = JSON.parse(appel![1].body)
    expect(payload.aerodrome_id).toBe('a1')
    expect(payload.surveillance_id).toBe('s1')
    // 100 % SA → « faible » (même échelle que scoreToLabel).
    expect(payload.label).toBe('faible')
    expect(payload.features.score_global).toBe(87)
    expect(payload.features.c1).toBe(42)
    expect(payload.features.min_critere).toBe(42)
    expect(payload.contexte.items_evalues).toBe(1)
    expect(payload.contexte.taux_conformite_global).toBe(100)
  })
})
