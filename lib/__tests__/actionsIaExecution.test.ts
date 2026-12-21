// lib/__tests__/actionsIaExecution.test.ts
// Exécution client d'une action décidée par le serveur : confirmation humaine
// obligatoire, statuts, message final laissant la parole au modèle.

jest.mock('../ia/pilote/outils', () => ({
  trouverOutil: jest.fn(),
}))

import { trouverOutil } from '../ia/pilote/outils'
import { composerMessageAction, executerPlanActionIA } from '../ia/actions/execution'

const trouverOutilMock = trouverOutil as unknown as jest.Mock

describe('exécution client des actions IA (Phase 2)', () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  test('confirmation accordée : outil exécuté et détail factuel extrait', async () => {
    const executer = jest.fn(async () => JSON.stringify({
      proposition_creee: true,
      site: 'GOTT',
      note: 'Brouillon enregistré — à valider dans le module Planning.',
    }))
    trouverOutilMock.mockReturnValue({ nom: 'proposer_surveillance', ecriture: true, executer })
    const confirmer = jest.fn(async () => true)

    const res = await executerPlanActionIA({
      outil: 'proposer_surveillance',
      parametres: { site: 'GOTT', date_debut: '2026-12-30' },
      confirmer,
      contexte: { userId: 'u1', userRole: 'inspector' },
    })

    expect(confirmer).toHaveBeenCalledWith('proposer_surveillance', { site: 'GOTT', date_debut: '2026-12-30' })
    expect(executer).toHaveBeenCalledWith({ site: 'GOTT', date_debut: '2026-12-30' }, { userId: 'u1', userRole: 'inspector' })
    expect(res.statut).toBe('executee')
    expect(res.detail).toContain('Brouillon enregistré')
  })

  test('confirmation refusée : aucune exécution, statut refusee', async () => {
    const executer = jest.fn()
    trouverOutilMock.mockReturnValue({ nom: 'creer_ecart', ecriture: true, executer })
    const res = await executerPlanActionIA({
      outil: 'creer_ecart',
      parametres: { site: 'GOTT', domaine: 'SGS', libelle: 'Test', niveau_risque: 'critique' },
      confirmer: async () => false,
      contexte: { userRole: 'inspector' },
    })
    expect(executer).not.toHaveBeenCalled()
    expect(res.statut).toBe('refusee')
  })

  test('outil qui renvoie une erreur métier : statut erreur avec le message exact', async () => {
    trouverOutilMock.mockReturnValue({
      nom: 'creer_ecart',
      ecriture: true,
      executer: jest.fn(async () => JSON.stringify({ erreur: 'Site « XXXX » introuvable.' })),
    })
    const res = await executerPlanActionIA({
      outil: 'creer_ecart',
      parametres: { site: 'XXXX' },
      confirmer: async () => true,
      contexte: { userRole: 'inspector' },
    })
    expect(res.statut).toBe('erreur')
    expect(res.detail).toBe('Site « XXXX » introuvable.')
  })

  test('outil inconnu ou exception : statut erreur sans crash', async () => {
    trouverOutilMock.mockReturnValue(undefined)
    const inconnu = await executerPlanActionIA({
      outil: 'outil_bidon',
      parametres: {},
      confirmer: async () => true,
      contexte: {},
    })
    expect(inconnu.statut).toBe('erreur')

    trouverOutilMock.mockReturnValue({
      nom: 'generer_rapport_pdf',
      ecriture: true,
      executer: jest.fn(async () => { throw new Error('Téléchargement impossible') }),
    })
    const erreur = await executerPlanActionIA({
      outil: 'generer_rapport_pdf',
      parametres: { type: 'briefing', site: 'GOTT' },
      confirmer: async () => true,
      contexte: {},
    })
    expect(erreur.statut).toBe('erreur')
    expect(erreur.detail).toContain('Téléchargement impossible')
  })

  test('message final : phrase du modèle + statut factuel + détail', () => {
    const texte = composerMessageAction({
      message: 'Je propose une surveillance périodique à GOTT le 30 décembre 2026.',
      outil: 'proposer_surveillance',
      statut: 'executee',
      detail: 'Brouillon enregistré — à valider dans le module Planning.',
    })
    expect(texte).toContain('Je propose une surveillance périodique')
    expect(texte).toContain('proposer_surveillance — exécutée')
    expect(texte).toContain('Brouillon enregistré')
    const refuse = composerMessageAction({ outil: 'creer_ecart', statut: 'refusee' })
    expect(refuse).toContain('refusée (non exécutée)')
  })
})
