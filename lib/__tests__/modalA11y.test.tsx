import React, { useState } from 'react'
import { render, fireEvent, waitFor, cleanup } from '@testing-library/react'
import { ModalA11yManager, ensureDialogAccessibleName } from '../../components/providers/ModalA11yManager'

afterEach(() => cleanup())

function DemoModal() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Ouvrir la modale
      </button>
      {open && (
        <div className="modal-overlay">
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Fenêtre de dialogue"
            className="modal-content"
          >
            <div className="modal-title">Détails du dossier</div>
            <button
              type="button"
              className="modal-close"
              aria-label="Fermer"
              onClick={() => setOpen(false)}
            >
              X
            </button>
            <input aria-label="Nom" />
            <button type="button">Valider</button>
          </div>
        </div>
      )}
    </>
  )
}

describe('ensureDialogAccessibleName', () => {
  it('remplace le libellé générique par aria-labelledby vers le titre', () => {
    const dialog = document.createElement('div')
    dialog.setAttribute('role', 'dialog')
    dialog.setAttribute('aria-label', 'Fenêtre de dialogue')
    dialog.innerHTML = '<div class="modal-title">Mon titre</div>'
    document.body.appendChild(dialog)

    ensureDialogAccessibleName(dialog)

    expect(dialog.hasAttribute('aria-label')).toBe(false)
    const labelledBy = dialog.getAttribute('aria-labelledby')
    expect(labelledBy).toBeTruthy()
    expect(document.getElementById(labelledBy!)?.textContent).toBe('Mon titre')
    dialog.remove()
  })

  it('ne remplace pas un aria-label spécifique', () => {
    const dialog = document.createElement('div')
    dialog.setAttribute('role', 'dialog')
    dialog.setAttribute('aria-label', 'Supprimer le dossier')
    dialog.innerHTML = '<h2>Autre titre</h2>'
    document.body.appendChild(dialog)

    ensureDialogAccessibleName(dialog)

    expect(dialog.getAttribute('aria-label')).toBe('Supprimer le dossier')
    expect(dialog.hasAttribute('aria-labelledby')).toBe(false)
    dialog.remove()
  })
})

describe('ModalA11yManager', () => {
  it('nomme, focalise, piège le focus, ferme avec Échap et restitue le focus', async () => {
    const { getByText, queryByRole } = render(
      <>
        <ModalA11yManager />
        <DemoModal />
      </>
    )

    const trigger = getByText('Ouvrir la modale') as HTMLButtonElement
    trigger.focus()
    fireEvent.click(trigger)

    const dialog = await waitFor(() => {
      const el = document.querySelector<HTMLElement>('[role="dialog"]')
      expect(el).toBeTruthy()
      return el!
    })

    await waitFor(() => {
      expect(dialog.hasAttribute('aria-labelledby')).toBe(true)
    })
    expect(dialog.getAttribute('aria-label')).toBeNull()

    const input = dialog.querySelector('input') as HTMLInputElement
    const closeBtn = dialog.querySelector('.modal-close') as HTMLButtonElement
    const validateBtn = dialog.querySelectorAll('button')[1] as HTMLButtonElement

    await waitFor(() => expect(document.activeElement).toBe(input))

    // Tab depuis le dernier champ revient au premier contrôle focusable.
    validateBtn.focus()
    fireEvent.keyDown(document, { key: 'Tab' })
    expect(document.activeElement).toBe(closeBtn)

    // Maj+Tab depuis le premier contrôle revient au dernier.
    closeBtn.focus()
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(validateBtn)

    // Échap déclenche le bouton de fermeture.
    fireEvent.keyDown(document, { key: 'Escape' })
    await waitFor(() => expect(queryByRole('dialog')).toBeNull())
    await waitFor(() => expect(document.activeElement).toBe(trigger))
  })
})
