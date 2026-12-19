// components/modules/formation/__tests__/FormationCompetenceMatrix.test.tsx
// Tests d'affichage du parcours de carrière (matrice inspecteurs × grades).

import '@testing-library/jest-dom'
import React from 'react'
import { render, screen, fireEvent } from '@testing-library/react'

jest.mock('@/lib/store', () => ({
  useAppStore: (s: any) => {
    const state: Record<string, any> = {
      updateInspecteur: jest.fn(),
      addAuditLog: jest.fn(),
      user: { id: 'u1', prenom: 'Admin', nom: 'ANACIM', role: 'admin', email: 'admin@anacim.sn' },
    }
    return typeof s === 'function' ? s(state) : state[s]
  },
}))

jest.mock('@/components/ui/FormShell', () => ({
  FormShell: ({ open, title, children }: any) =>
    open ? <div data-testid="parcours-modal"><h2>{title}</h2>{children}</div> : null,
}))

import { FormationCompetenceMatrix } from '../FormationCompetenceMatrix'

const FORMATIONS_INITIALES = [
  "Familiarisation en entreprise",
  "Familiarisation dans le domaine inspecteur d'aérodromes",
  "Cours d'inspecteur aérodrome (AGA)",
  'Procédures de vérification et mise en application de la réglementation',
  'Cours SSP/SMS',
  "Techniques d'audit réglementaire",
].map((titre, i) => ({
  id: `f${i}`,
  reference: `FMT-2026-000${i}`,
  titre,
  type: 'initiale',
  domaines: [],
  date: '2026-02-01',
  duree_heures: 8,
  lieu: 'Dakar',
  formateur: 'ANACIM',
  participants: ['i1'],
  objectifs: '',
  statut: 'terminee',
  evaluation: { i1: 5 },
  created_at: '2026-01-01T00:00:00.000Z',
  created_by: 'u1',
})) as any

const inspecteur = {
  id: 'i1',
  matricule: 'INS001',
  prenom: 'Amadou',
  nom: 'Diop',
  email: 'amadou.diop@anacim.sn',
  type: 'cadre_technique',
  service: 'normes_aerodromes',
  domaine_principal: 'exploitation',
  statut: 'en_service',
  competences: [],
  formations: [],
  created_at: '2025-01-01T00:00:00.000Z',
} as any

describe('FormationCompetenceMatrix — parcours de carrière', () => {
  it('affiche le domaine fixe, les 4 grades et l’éligibilité', () => {
    render(
      <FormationCompetenceMatrix
        inspecteurs={[inspecteur]}
        formations={FORMATIONS_INITIALES}
        surveillances={[]}
        canManage={false}
      />,
    )
    expect(screen.getByText('Amadou Diop')).toBeInTheDocument()
    expect(screen.getAllByText('Exploitation').length).toBeGreaterThanOrEqual(1)
    expect(screen.getAllByText('SLI-RA').length).toBeGreaterThanOrEqual(1)
    expect(screen.getAllByText('Génie civil').length).toBeGreaterThanOrEqual(1)
    expect(screen.getAllByText('Génie électrique').length).toBeGreaterThanOrEqual(1)
    expect(screen.getAllByText('Inspecteur stagiaire').length).toBeGreaterThanOrEqual(1)
    expect(screen.getAllByText('Inspecteur principal').length).toBeGreaterThanOrEqual(1)
    expect(screen.getAllByText('Éligible').length).toBeGreaterThanOrEqual(1)
    expect(screen.getByText('Maintien des compétences')).toBeInTheDocument()
    expect(screen.getByText('Maintien incomplet')).toBeInTheDocument()
    expect(document.querySelector('table')).toBeInTheDocument()
  })

  it('ouvre le détail du dossier de nomination', () => {
    render(
      <FormationCompetenceMatrix
        inspecteurs={[inspecteur]}
        formations={FORMATIONS_INITIALES}
        surveillances={[]}
        canManage={false}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: /Ouvrir le parcours de Amadou Diop/i }))
    expect(screen.getByTestId('parcours-modal')).toBeInTheDocument()
    expect(screen.getByText(/Prochaine nomination : Inspecteur stagiaire/i)).toBeInTheDocument()
    expect(screen.getByText(/Formations exigées pour la nomination/i)).toBeInTheDocument()
    expect(screen.queryByText(/Enregistrer la nomination/i)).not.toBeInTheDocument()
  })
})
