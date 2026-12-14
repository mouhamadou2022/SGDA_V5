// lib/__tests__/decisionSyncUpdate.test.ts
// NON-RÉGRESSION : une décision doit être créée UNE fois dans ia_decisions, puis
// suivie (statut, efficacité). Bug d'origine : AppShell branchait decisionTracker
// sur createDecision pour tous les événements → chaque application/évaluation
// insérait une nouvelle ligne 'pending' (463 lignes en base, toutes non
// évaluées), et le cron evaluate-decisions ne pouvait rien apprendre.

import { DecisionTracker } from '../ia/decisionTracker'

// iaStorage s'appuie sur IndexedDB (absent en environnement de test) : on le
// neutralise pour ne mesurer que la sémantique de synchronisation.
jest.mock('../persistence/iaStorage', () => {
  const actual = jest.requireActual('../persistence/iaStorage')
  return {
    ...actual,
    iaStorage: {
      get: jest.fn(async () => null),
      set: jest.fn(async () => undefined),
      remove: jest.fn(async () => undefined),
      clear: jest.fn(async () => undefined),
    },
  }
})

describe('decisionTracker — création puis mise à jour', () => {
  test('le premier événement crée, les suivants portent le remoteId (donc update)', async () => {
    const tracker = new DecisionTracker()
    await tracker.initFromIDB()

    const synced: Array<{ id: string; status: string; remoteId?: string }> = []
    tracker.onSync(r => synced.push({ id: r.id, status: r.status, remoteId: r.remoteId }))

    const rec = tracker.enregistrerDecision('a1', 'recommendation', { suggestionType: 'renforcer_formations' })
    expect(synced).toHaveLength(1)
    expect(synced[0]).toMatchObject({ id: rec.id, status: 'pending' })
    // Pas encore de ligne serveur : AppShell doit créer.
    expect(synced[0].remoteId).toBeUndefined()

    const remoteId = '8f6e6a9c-0000-4000-8000-000000000001'
    tracker.setRemoteId(rec.id, remoteId)
    // setRemoteId ne doit pas re-déclencher de synchronisation (pas de boucle).
    expect(synced).toHaveLength(1)

    tracker.appliquer(rec.id)
    tracker.evaluer(rec.id, 'efficace', 'mesure appliquée sur site')

    // Application + évaluation = 2 mises à jour, jamais de nouvelle création.
    expect(synced).toHaveLength(3)
    expect(synced.slice(1).every(s => s.remoteId === remoteId)).toBe(true)
    expect(synced[1].status).toBe('applied')
    expect(synced[2].status).toBe('applied')
  })
})
