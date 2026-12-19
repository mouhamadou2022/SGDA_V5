// components/modules/formation/__tests__/FormationSuggestions.test.tsx
// Vérifie que les suggestions découlent du parcours de carrière (nomination +
// maintien par domaine) et non plus seulement des niveaux de compétence.

import '@testing-library/jest-dom'
import React from 'react'
import { render, screen } from '@testing-library/react'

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
}

jest.mock('@/lib/store', () => ({
  useAppStore: (s: any) => {
    const state: Record<string, any> = {
      inspecteurs: [inspecteur],
      formations: [],
      surveillances: [],
      kitDocuments: [],
    }
    return typeof s === 'function' ? s(state) : state[s]
  },
}))

import { FormationSuggestions } from '../FormationSuggestions'

describe('FormationSuggestions — parcours de carrière', () => {
  it('suggère les formations manquantes pour la nomination et le maintien du domaine', () => {
    render(<FormationSuggestions userRole="admin" />)
    expect(screen.getByText(/Former : Familiarisation en entreprise/i)).toBeInTheDocument()
    expect(screen.getByText(/Recyclage : Rédaction de dossiers de sécurité/i)).toBeInTheDocument()
    expect(screen.getByText(/Recyclage : Gestion de crise/i)).toBeInTheDocument()
    // Les modules spécialisés d'un autre domaine ne sont pas suggérés
    expect(screen.queryByText(/Base aérienne/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/Énergie et balisage/i)).not.toBeInTheDocument()
    // Pas de doublon nomination / maintien sur les modules de base
    expect(screen.getAllByText(/Cours d'inspecteur aérodrome/i)).toHaveLength(1)
  })
})
