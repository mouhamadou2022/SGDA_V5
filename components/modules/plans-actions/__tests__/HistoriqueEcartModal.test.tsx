/** @jest-environment jsdom */
// components/modules/plans-actions/__tests__/HistoriqueEcartModal.test.tsx
// Non-régression : le bouton « Voir » d'un écart ouvre bien la modale, même
// avec des données historiques partielles (fichiers/actions manquants).

import React from 'react'
import { render, screen } from '@testing-library/react'
import { useAppStore } from '@/lib/store'
import { HistoriqueEcartModal } from '../HistoriqueEcartModal'

describe('HistoriqueEcartModal — ouverture et robustesse', () => {
  const ecart = {
    id: 'e1',
    reference: 'ECA-2026-001',
    libelle: 'Balisage dégradé',
    ref_reglementaire: 'RAS 14',
    niveau_risque: 'moyen',
    statut: 'pac_soumis',
    created_at: '2026-01-01T10:00:00.000Z',
    delai_pac: '2026-01-20T10:00:00.000Z',
    delai_regularisation: '2026-03-01T10:00:00.000Z',
    inspecteur_ref_id: 'u1',
    aerodrome_id: 'a1',
    // Données partielles héritées : actions et fichiers absents
    pac: {
      version: 1,
      soumis_par: 'u2',
      soumis_le: '2026-01-10T10:00:00.000Z',
      observations: '',
    },
    preuves: {
      soumis_par: 'u2',
      soumis_le: '2026-02-01T10:00:00.000Z',
    },
    historique_ecarts: [],
  } as any

  beforeEach(() => {
    useAppStore.setState({
      ecarts: [ecart],
      utilisateurs: [],
      inspecteurs: [],
      historiqueEcarts: {},
      user: { id: 'u0', role: 'admin', email: 'admin@anacim.sn', nom: 'Admin', prenom: 'A' } as any,
    })
  })

  test('rend la modale et son contenu sans lever', () => {
    render(<HistoriqueEcartModal isOpen onClose={() => {}} ecartId="e1" userRole="admin" />)
    expect(screen.getByRole('dialog', { name: /Historique de l’écart ECA-2026-001/i })).toBeTruthy()
    expect(screen.getByText(/Balisage dégradé/)).toBeTruthy()
    expect(screen.getByText(/Chronologie des événements/)).toBeTruthy()
  })
})
