// lib/__tests__/boutonRapportIA.test.tsx
// Le bouton « Rapport IA » ouvre sa modale dans un portail hors du conteneur
// parent (évite tout rognage/empilement dans les en-têtes et modales).

import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import { BoutonRapportIA } from '@/components/ui/BoutonRapportIA'

afterEach(cleanup)

describe('BoutonRapportIA', () => {
  test('ouvre la modale en portail sur document.body et se ferme', () => {
    const { container } = render(
      <div style={{ transform: 'translateZ(0)', overflow: 'hidden' }}>
        <BoutonRapportIA module="aerodrome" />
      </div>,
    )
    expect(screen.queryByRole('dialog')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /Rapport IA/i }))
    const dialog = screen.getByRole('dialog', { name: /Rapport IA — Aérodromes/i })
    expect(dialog).toBeTruthy()
    // Portail : la modale n'est pas piégée dans le conteneur transformé.
    expect(container.contains(dialog)).toBe(false)
    expect(document.body.contains(dialog)).toBe(true)
    expect(screen.getByText(/page de garde/i)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Annuler' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  test('se ferme avec la touche Échap', () => {
    render(<BoutonRapportIA module="aerodrome" />)
    fireEvent.click(screen.getByRole('button', { name: /Rapport IA/i }))
    expect(screen.getByRole('dialog')).toBeTruthy()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
