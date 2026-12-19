/** @jest-environment jsdom */
// components/modules/planning/__tests__/PlanningGanttView.test.tsx
// Non-régression : le code OACI complet reste lisible dans la timeline Gantt.

import React from 'react'
import { render, screen, fireEvent } from '@testing-library/react'
import PlanningGanttView from '../PlanningGanttView'

describe('PlanningGanttView — lisibilité et interaction', () => {
  test('affiche le code OACI complet (GOBD) et ouvre le détail au clic', () => {
    const onSelect = jest.fn()
    const planning = {
      id: 'p1',
      aerodrome_id: 'a1',
      type: 'periodique',
      date_debut: '2026-10-10T00:00:00.000Z',
      date_fin: '2026-10-11T00:00:00.000Z',
      statut: 'planifiee',
      priorite: 'haute',
      equipe_ids: ['u1'],
      chef_id: 'u1',
    } as any
    render(
      <PlanningGanttView
        plannings={[planning]}
        aerodromes={[{ id: 'a1', code_oaci: 'GOBD', nom: 'Blaise Diagne' } as any]}
        selectedYear={2026}
        utilisateurs={[{ id: 'u1', prenom: 'Fama', nom: 'DEME', role: 'inspector', statut: 'actif' } as any]}
        onSelect={onSelect}
      />,
    )
    const mission = screen.getByRole('button', { name: /GOBD/ })
    expect(mission.textContent).toContain('GOBD')
    expect(mission.getAttribute('style')).toContain('min(')
    fireEvent.click(mission)
    expect(onSelect).toHaveBeenCalledWith(planning)
  })
})
