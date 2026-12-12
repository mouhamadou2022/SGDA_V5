// lib/__tests__/dossiersWorkflowNotifs.test.ts
// Workflow dossiers : l'admin suit le dossier (accusé de réception, mise en
// validation) et l'inspecteur est prévenu de la décision du chef.
// Slice testé isolément, notifications captées via le bus d'événements.

import { createStore } from 'zustand/vanilla'
import type { StateCreator } from 'zustand'
import { createDossiersSlice, type DossierSlice } from '../store/dossiersSlice'
import { storeEvents } from '../store/eventBus'
import type { Dossier, DossierAssignment } from '../store'

jest.mock('../datastore', () => ({
  updateDossier: jest.fn(async () => ({ data: null, error: null })),
  createDossier: jest.fn(async () => ({ data: null, error: null })),
  listDossierReferences: jest.fn(async () => ({ data: [], error: null })),
}))

function isolated<T>(creator: unknown) {
  return createStore<T>()(creator as StateCreator<T, [], [], T>)
}

function assignment(over: Partial<DossierAssignment> = {}): DossierAssignment {
  return {
    id: 'a1',
    inspecteur_id: 'insp-1',
    inspecteur_nom: 'Fama DEME',
    statut: 'attribue',
    progression: 0,
    date_attribution: new Date().toISOString(),
    feedbacks: [],
    collaborateurs: [],
    preuves: [],
    historique: [],
    ...over,
  }
}

function dossier(over: Partial<Dossier> = {}): Dossier {
  return {
    id: 'd1',
    reference: 'DOS-2026-0001',
    titre: 'Contrôle registre technique',
    categorie: 'technique',
    service_assigne: 'securite_aerodromes',
    date_instruction: new Date().toISOString(),
    date_limite: new Date(Date.now() + 10 * 86400000).toISOString(),
    fichiers: [],
    progression: 0,
    statut: 'en_attente',
    historique: [],
    assignments: [assignment()],
    created_by: 'admin-1',
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    ...over,
  } as Dossier
}

const ADMINS = [
  { id: 'admin-1', role: 'admin', prenom: 'Admin', nom: 'Un' },
  { id: 'admin-2', role: 'admin', prenom: 'Chef', nom: 'Deux' },
  { id: 'insp-1', role: 'inspector', prenom: 'Fama', nom: 'DEME' },
]

function monterSlice(d: Dossier) {
  const s = isolated<DossierSlice>(createDossiersSlice)
  s.setState({
    dossiers: [d],
    utilisateurs: ADMINS,
    user: { id: 'admin-1', nom: 'Admin Un', role: 'admin' },
  } as unknown as Partial<DossierSlice>)
  return s
}

describe('dossiers — notifications du workflow', () => {
  afterEach(() => storeEvents.resetForTests())

  test('accusé de réception : tous les admins sont notifiés', async () => {
    const s = monterSlice(dossier())
    const recus: Array<{ user_id: string; title?: string; type: string }> = []
    storeEvents.on('notification:envoyer', n => recus.push(n))

    await s.getState().accuserReceptionAssignment('d1', 'a1', 'Reçu, je traite')

    expect(recus.map(n => n.user_id).sort()).toEqual(['admin-1', 'admin-2'])
    expect(recus.every(n => /Accusé de réception/.test(n.title || ''))).toBe(true)
    expect(s.getState().dossiers[0].statut).toBe('en_cours')
    expect(s.getState().dossiers[0].assignments[0].statut).toBe('accuse')
  })

  test('soumission en validation : tous les admins sont notifiés une seule fois', async () => {
    const s = monterSlice(dossier())
    const recus: Array<{ user_id: string; title?: string }> = []
    storeEvents.on('notification:envoyer', n => recus.push(n))

    await s.getState().updateAssignment('d1', 'a1', { statut: 'en_validation', progression: 100 })
    expect(recus.map(n => n.user_id).sort()).toEqual(['admin-1', 'admin-2'])
    expect(recus.every(n => /Dossier à valider/.test(n.title || ''))).toBe(true)

    // Un second update sans changement de statut ne renotifie pas.
    await s.getState().updateAssignment('d1', 'a1', { historique: [] })
    expect(recus).toHaveLength(2)
  })

  test('décision du chef : l’inspecteur assigné est notifié (retour)', async () => {
    const s = monterSlice(dossier({
      statut: 'en_cours',
      progression: 100,
      assignments: [assignment({ statut: 'en_validation', progression: 100 })],
    }))
    const recus: Array<{ user_id: string; type: string; title?: string }> = []
    storeEvents.on('notification:envoyer', n => recus.push(n))

    await s.getState().evaluerTravailInspecteur('d1', 'a1', 'retour', 'Preuve illisible')

    expect(recus).toHaveLength(1)
    expect(recus[0].user_id).toBe('insp-1')
    expect(recus[0].type).toBe('warning')
    expect(recus[0].title).toMatch(/Corrections demandées/)
    expect(s.getState().dossiers[0].assignments[0].statut).toBe('en_cours')
    expect(s.getState().dossiers[0].assignments[0].progression).toBe(75)
  })
})
