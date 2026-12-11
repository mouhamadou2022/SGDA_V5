// lib/__tests__/enquetesWorkflow.test.ts
// Workflow enquête : admin déclenche → exploitant répond → inspecteur
// responsable évalue et retourne → admin clôture. Garde-fous testés isolément.
import { createStore } from 'zustand/vanilla'
import type { StateCreator } from 'zustand'
import { createEnquetesSlice, type EnqueteSlice } from '../store/enquetesSlice'

const RESPONSABLE = 'resp-1'

function makeStore(userId = RESPONSABLE) {
  const s = createStore<EnqueteSlice>()(
    createEnquetesSlice as unknown as StateCreator<EnqueteSlice, [], [], EnqueteSlice>,
  )
  const addNotification = jest.fn()
  s.setState({
    utilisateurs: [
      { id: RESPONSABLE, role: 'inspector', prenom: 'Fama', nom: 'DEME' },
      { id: 'admin-1', role: 'admin', prenom: 'Admin', nom: 'ANACIM' },
    ],
    user: { id: userId },
    addNotification,
  } as unknown as Partial<EnqueteSlice>)
  s.getState().addEnquete({
    reference: 'ENQ-TEST',
    titre: 'Enquête de test',
    description: '',
    type_enquete: 'Culture SGS',
    aerodrome_ids: ['a1'],
    questions: [],
    deadline: '2026-12-31',
    statut: 'active',
    created_by: 'admin-1',
    responsable_id: RESPONSABLE,
    evaluation_statut: 'en_attente',
  })
  return { s, addNotification }
}

describe('workflow enquête — évaluation & retour à l’admin', () => {
  test('le responsable évalue puis retourne ; les admins sont notifiés', () => {
    const { s, addNotification } = makeStore()
    const id = s.getState().enquetes[0].id

    s.getState().retournerEnqueteAdmin(id, {
      evaluation: 'Synthèse : culture SGS correcte, quelques axes d’amélioration.',
      avis: 'Renforcer la formation des agents.',
    })

    const enq = s.getState().enquetes.find(e => e.id === id)!
    expect(enq.evaluation_statut).toBe('retournee')
    expect(enq.evaluation_inspecteur).toContain('Synthèse')
    expect(enq.avis_inspecteur).toContain('formation')
    expect(enq.evalue_par).toBe(RESPONSABLE)
    expect(enq.evalue_le).toBeTruthy()
    expect(addNotification).toHaveBeenCalledWith(
      expect.objectContaining({ user_id: 'admin-1' }),
    )
  })

  test('un inspecteur non responsable ne peut pas retourner l’évaluation', () => {
    const { s } = makeStore('autre-inspecteur')
    const id = s.getState().enquetes[0].id

    s.getState().retournerEnqueteAdmin(id, { evaluation: 'Tentative non autorisée' })

    const enq = s.getState().enquetes.find(e => e.id === id)!
    expect(enq.evaluation_statut).toBe('en_attente')
    expect(enq.evaluation_inspecteur).toBeUndefined()
  })

  test('clôture bloquée tant que le retour inspecteur n’est pas reçu', () => {
    const { s } = makeStore()
    const id = s.getState().enquetes[0].id

    s.getState().soumettreReponse({
      enquete_id: id,
      aerodrome_id: 'a1',
      repondant_id: 'op-1',
      repondant_nom: 'Exploitant',
      repondant_role: 'focal_operator',
      reponses: { q1: 4 },
      score_c1: 4,
    })

    // Réponses présentes + pas de retour → clôture refusée.
    s.getState().cloturerEnquete(id)
    expect(s.getState().enquetes.find(e => e.id === id)!.statut).toBe('active')

    // Retour de l’inspecteur → clôture possible.
    s.getState().retournerEnqueteAdmin(id, { evaluation: 'Évaluation complète des réponses.' })
    s.getState().cloturerEnquete(id)
    expect(s.getState().enquetes.find(e => e.id === id)!.statut).toBe('terminee')
  })

  test('clôture directe possible sans aucune réponse', () => {
    const { s } = makeStore()
    const id = s.getState().enquetes[0].id
    s.getState().cloturerEnquete(id)
    expect(s.getState().enquetes.find(e => e.id === id)!.statut).toBe('terminee')
  })
})
