// lib/__tests__/a11y.test.ts
import { clavierActivation } from '../a11y'

function fakeEvent(key: string, sameTarget = true) {
  const currentTarget = { click: jest.fn() }
  return {
    key,
    currentTarget,
    target: sameTarget ? currentTarget : {},
    preventDefault: jest.fn(),
  }
}

describe('clavierActivation', () => {
  it('active la cible sur Entrée', () => {
    const e = fakeEvent('Enter')
    clavierActivation(e as unknown as Parameters<typeof clavierActivation>[0])
    expect(e.preventDefault).toHaveBeenCalled()
    expect(e.currentTarget.click).toHaveBeenCalledTimes(1)
  })

  it('active la cible sur Espace', () => {
    const e = fakeEvent(' ')
    clavierActivation(e as unknown as Parameters<typeof clavierActivation>[0])
    expect(e.preventDefault).toHaveBeenCalled()
    expect(e.currentTarget.click).toHaveBeenCalledTimes(1)
  })

  it('ignore les autres touches', () => {
    const e = fakeEvent('Tab')
    clavierActivation(e as unknown as Parameters<typeof clavierActivation>[0])
    expect(e.preventDefault).not.toHaveBeenCalled()
    expect(e.currentTarget.click).not.toHaveBeenCalled()
  })

  it('ignore les événements venant d\'un contrôle enfant', () => {
    const e = fakeEvent('Enter', false)
    clavierActivation(e as unknown as Parameters<typeof clavierActivation>[0])
    expect(e.currentTarget.click).not.toHaveBeenCalled()
  })
})
