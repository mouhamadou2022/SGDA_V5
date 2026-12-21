/** @jest-environment jsdom */
// components/modules/planning/__tests__/PlanningDetailsModal.test.tsx
// Le bouton « Préparer la surveillance » est réservé à l'équipe désignée
// (chef + membres) : l'admin hors équipe ne doit jamais le voir.

import React from 'react'
import { render, screen } from '@testing-library/react'
import PlanningDetailsModal from '../PlanningDetailsModal'

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn() }),
}))

const planning = {
  id: 'p1',
  aerodrome_id: 'a1',
  type: 'periodique',
  date_debut: '2026-12-20T09:00:00.000Z',
  date_fin: '2026-12-22T17:00:00.000Z',
  portee: ['SGS', 'PHY'],
  equipe_ids: ['u-chef'],
  chef_id: 'u-chef',
  statut: 'planifiee',
  priorite: 'haute',
  objectifs: 'Objectif de test',
  est_proposition: false,
  annee_cible: 2026,
  created_at: '2026-12-01T00:00:00.000Z',
  updated_at: '2026-12-01T00:00:00.000Z',
} as any

const aerodrome = { id: 'a1', code_oaci: 'GOBD', nom: 'AIBD' } as any

describe('PlanningDetailsModal — accès préparation', () => {
  test('admin hors équipe : aucun bouton « Préparer la surveillance »', () => {
    render(
      <PlanningDetailsModal
        planning={planning}
        aerodrome={aerodrome}
        userRole="admin"
        canPrepare={false}
        onClose={() => {}}
        onPrepare={() => {}}
      />,
    )
    expect(screen.queryByRole('button', { name: /Préparer la surveillance/i })).toBeNull()
  })

  test('membre de l’équipe : le bouton « Préparer la surveillance » est disponible', () => {
    render(
      <PlanningDetailsModal
        planning={planning}
        aerodrome={aerodrome}
        userRole="inspector"
        canPrepare
        onClose={() => {}}
        onPrepare={() => {}}
      />,
    )
    expect(screen.getByRole('button', { name: /Préparer la surveillance/i })).toBeTruthy()
  })
})
