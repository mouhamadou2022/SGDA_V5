// lib/__tests__/decisionSyncUpdate.test.ts
// NON-RÉGRESSION : une décision doit être créée UNE fois dans ia_decisions, puis
// suivie (statut, efficacité). Deux bugs d'origine :
//  1. AppShell branchait decisionTracker sur createDecision pour tous les
//     événements → chaque application/évaluation insérait une ligne 'pending'
//     (463 lignes en base, toutes non évaluées) ;
//  2. `enregistrerDecision` puis `appliquer`/`evaluer` sont appelés de façon
//     synchrone (feedback checklist) : l'UUID serveur n'est pas encore revenu,
//     donc les événements suivants relançaient une création.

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

type SyncEvent = { id: string; status: string; effectiveness: string; remoteId?: string }

async function setup() {
  const tracker = new DecisionTracker()
  await tracker.initFromIDB()
  const synced: SyncEvent[] = []
  tracker.onSync(r => synced.push({ id: r.id, status: r.status, effectiveness: r.effectiveness, remoteId: r.remoteId }))
  return { tracker, synced }
}

describe('decisionTracker — création unique puis mises à jour', () => {
  test('application et évaluation juste après la création ne créent pas de doublon', async () => {
    const { tracker, synced } = await setup()
    const rec = tracker.enregistrerDecision('a1', 'recommendation', { suggestionType: 'renforcer_formations' })

    // Une seule création, sans UUID serveur à ce stade.
    expect(synced).toHaveLength(1)
    expect(synced[0]).toMatchObject({ id: rec.id, status: 'pending' })
    expect(synced[0].remoteId).toBeUndefined()

    // Le cas réel du feedback checklist : appliquer + évaluer dans la foulée.
    tracker.appliquer(rec.id)
    tracker.evaluer(rec.id, 'efficace', 'mesure appliquée sur site')
    expect(synced).toHaveLength(1)

    // L'UUID arrive : une seule mise à jour, avec l'état courant (pas 2, pas 3).
    const remoteId = '8f6e6a9c-0000-4000-8000-000000000001'
    tracker.setRemoteId(rec.id, remoteId)
    expect(synced).toHaveLength(2)
    expect(synced[1]).toMatchObject({ id: rec.id, status: 'applied', effectiveness: 'efficace', remoteId })

    // Les événements ultérieurs sont des mises à jour.
    tracker.dismiss(rec.id)
    expect(synced).toHaveLength(3)
    expect(synced[2]).toMatchObject({ status: 'dismissed', remoteId })
  })

  test('une création refusée autorise une nouvelle tentative', async () => {
    const { tracker, synced } = await setup()
    const rec = tracker.enregistrerDecision('a1', 'certificat', { certificatAction: 'renouvellement' })
    expect(synced).toHaveLength(1)

    // Échec réseau simulé côté AppShell.
    tracker.markCreateFailed(rec.id)
    tracker.appliquer(rec.id)

    // Deuxième création : l'état complet est renvoyé, rien n'est perdu.
    expect(synced).toHaveLength(2)
    expect(synced[1]).toMatchObject({ id: rec.id, status: 'applied' })
    expect(synced[1].remoteId).toBeUndefined()
  })

  test('une décision relue depuis Supabase est mise à jour directement', async () => {
    const { tracker, synced } = await setup()
    const remoteId = '0b4e2344-edbd-451e-a85a-42ca87532370'
    tracker.initFromSupabase([{
      id: remoteId,
      remoteId,
      aerodromeId: 'a1',
      date: new Date().toISOString(),
      type: 'recommendation',
      status: 'pending',
      effectiveness: 'non_evalue',
    }])

    tracker.appliquer(remoteId)
    expect(synced).toHaveLength(1)
    expect(synced[0]).toMatchObject({ id: remoteId, status: 'applied', remoteId })
  })
})
