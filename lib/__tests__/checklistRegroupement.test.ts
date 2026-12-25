// lib/__tests__/checklistRegroupement.test.ts
// Regroupement automatique des questions d'une checklist par domaine
// (plusieurs sections ANACIM portant le même code OPS/PHY/SLI…).

import { regrouperHierarchieParDomaine } from '../checklistRegroupement'

const item = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  numero: id,
  point_verification: `Question ${id}`,
  ...extra,
})

const domaine = (
  id: string,
  nom: string,
  items: ReturnType<typeof item>[] = [],
): {
  id: string
  nom: string
  description: string
  items: ReturnType<typeof item>[]
  sousDomaines: never[]
  isExpanded: boolean
  progression: number
  ordre: number
  sections_origine?: Array<{ id?: string; nom?: string; description?: string }>
} => ({
  id,
  nom,
  description: `Section ${id}`,
  items,
  sousDomaines: [],
  isExpanded: true,
  progression: 0,
  ordre: 0,
})

describe('regrouperHierarchieParDomaine', () => {
  test('fusionne plusieurs sections OPS en un seul domaine en conservant ordre et ids', () => {
    const entree = [
      domaine('QSC_CONTINUE_SEC', 'OPS', [item('ops-1'), item('ops-2')]),
      domaine('QSC_CONTINUE_SEC6.4', 'SLI', [item('sli-1')]),
      domaine('QSC_CONTINUE_SEC6.1', 'OPS', [item('ops-3')]),
      domaine('QSC_CONTINUE_SEC6.2', 'OPS', [item('ops-4')]),
      domaine('QSC_CONTINUE_SEC6.5', 'PHY', [item('phy-1')]),
    ]

    const resultat = regrouperHierarchieParDomaine(entree)!
    expect(resultat.map(d => d.nom)).toEqual(['OPS', 'SLI', 'PHY'])
    const ops = resultat[0]
    expect(ops.items.map(i => i.id)).toEqual(['ops-1', 'ops-2', 'ops-3', 'ops-4'])
    expect(ops.sections_origine?.map(s => s.id)).toEqual([
      'QSC_CONTINUE_SEC',
      'QSC_CONTINUE_SEC6.1',
      'QSC_CONTINUE_SEC6.2',
    ])
    // Aucun item perdu, aucune mutation de l'entrée.
    expect(resultat.reduce((n, d) => n + (d.items?.length || 0), 0)).toBe(6)
    expect(entree[0].items.map(i => i.id)).toEqual(['ops-1', 'ops-2'])
  })

  test('reconnaît les libellés complets et les préfixes de domaine', () => {
    const entree = [
      domaine('s1', 'Procédures Opérationnelles', [item('a')]),
      domaine('s2', 'OPS — Gestion des travaux', [item('b')]),
      domaine('s3', 'PHY-01', [item('c')]),
    ]
    const resultat = regrouperHierarchieParDomaine(entree)!
    expect(resultat.map(d => d.nom)).toEqual(['Procédures Opérationnelles', 'PHY-01'])
    expect(resultat[0].items.map(i => i.id)).toEqual(['a', 'b'])
  })

  test('ne fusionne jamais les domaines non reconnus (Hors périmètre)', () => {
    const entree = [
      domaine('h1', 'Hors périmètre', [item('i1')]),
      domaine('h2', 'Hors périmètre', [item('i2')]),
      domaine('o1', 'OPS', [item('o1')]),
    ]
    const resultat = regrouperHierarchieParDomaine(entree)!
    expect(resultat).toHaveLength(3)
    expect(resultat.filter(d => d.nom === 'Hors périmètre')).toHaveLength(2)
  })

  test('déduplique uniquement les items ayant strictement le même id', () => {
    const entree = [
      domaine('d1', 'OPS', [item('same'), item('a')]),
      domaine('d2', 'OPS', [item('same'), item('b')]),
    ]
    const resultat = regrouperHierarchieParDomaine(entree)!
    expect(resultat).toHaveLength(1)
    expect(resultat[0].items.map(i => i.id)).toEqual(['same', 'a', 'b'])
  })

  test('retourne la même référence si aucun regroupement n’est nécessaire', () => {
    const entree = [domaine('d1', 'OPS'), domaine('d2', 'PHY')]
    expect(regrouperHierarchieParDomaine(entree)).toBe(entree)
    expect(regrouperHierarchieParDomaine(null)).toBeNull()
    expect(regrouperHierarchieParDomaine([])).toEqual([])
  })
})
