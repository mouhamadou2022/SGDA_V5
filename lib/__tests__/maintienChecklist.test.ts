// lib/__tests__/maintienChecklist.test.ts
// Checklist d'une surveillance de maintien = revérification ciblée des items
// déjà conformes (SA) de l'inspection précédente. Aucun store, aucun réseau.

import {
  construireChecklistMaintien,
  construireChecklistMaintienAuLancement,
  contientItemSA,
  domainesCiblesMaintien,
  trouverInspectionPrecedente,
} from '../surveillance/maintienChecklist'
import type { ChecklistItem, DomaineChecklist } from '@/types/checklist'

const item = (id: string, resultat?: ChecklistItem['resultat']): ChecklistItem => ({
  id,
  numero: id.toUpperCase(),
  reference_reglementaire: 'RAS14',
  point_verification: `Point ${id}`,
  directive_preuve: 'Preuve',
  ordre: 1,
  resultat,
})

const domaine = (nom: string, items: ChecklistItem[]): DomaineChecklist => ({
  id: nom.toLowerCase(),
  nom,
  description: nom,
  items,
  sousDomaines: [],
  isExpanded: true,
  progression: 0,
  ordre: 0,
})

describe('domainesCiblesMaintien', () => {
  it('reprend la portée et retire toujours SGS', () => {
    expect(domainesCiblesMaintien(['SGS', 'OPS', 'OLS'], null)).toEqual(['OPS', 'OLS'])
  })

  it('ajoute les domaines dégradés du profil de risque', () => {
    const cibles = domainesCiblesMaintien(['OPS'], { c1: 40, c2: 40, c3: 40 })
    expect(cibles).toEqual(expect.arrayContaining(['OPS', 'SLI', 'RA', 'COP', 'PHY', 'OLS', 'ELEC', 'MFP']))
    expect(cibles).not.toContain('SGS')
  })

  it('ignore les composantes non dégradées', () => {
    expect(domainesCiblesMaintien(['OPS'], { c1: 25, c2: 100, c3: 100 })).toEqual(['OPS'])
  })
})

describe('contientItemSA', () => {
  it('détecte la présence d’un item conforme', () => {
    expect(contientItemSA([domaine('OPS', [item('a', 'SA')])])).toBe(true)
    expect(contientItemSA([domaine('OPS', [item('a', 'NS'), item('b', 'NV')])])).toBe(false)
    expect(contientItemSA([])).toBe(false)
  })
})

describe('trouverInspectionPrecedente', () => {
  const surv = (id: string, date: string, hierarchy: DomaineChecklist[] | null) => ({
    id,
    aerodrome_id: 'aero-1',
    type: 'periodique',
    date_debut: date,
    date_fin: date,
    checklist_hierarchy: hierarchy,
  })

  it('retient la plus récente inspection contenant des items SA', () => {
    const ancienne = surv('s1', '2026-01-10', [domaine('OPS', [item('a', 'SA')])])
    const vide = surv('s2', '2026-06-10', [domaine('OPS', [item('b')])])
    const recente = surv('s3', '2026-09-10', [domaine('OPS', [item('c', 'SA')])])

    expect(trouverInspectionPrecedente([ancienne, vide, recente], 'aero-1')?.id).toBe('s3')
  })

  it('ignore un autre aérodrome et la surveillance exclue', () => {
    const autre = { ...surv('x', '2026-09-10', [domaine('OPS', [item('a', 'SA')])]), aerodrome_id: 'aero-2' }
    const courante = surv('courante', '2026-10-10', [domaine('OPS', [item('b', 'SA')])])

    expect(trouverInspectionPrecedente([autre, courante], 'aero-1', 'courante')).toBeUndefined()
  })

  it('retourne undefined sans historique conforme', () => {
    expect(trouverInspectionPrecedente([surv('s1', '2026-01-10', [])], 'aero-1')).toBeUndefined()
  })
})

describe('construireChecklistMaintienAuLancement', () => {
  const surv = (id: string, date: string, hierarchy: DomaineChecklist[] | null) => ({
    id,
    aerodrome_id: 'aero-1',
    type: 'periodique',
    date_debut: date,
    date_fin: date,
    checklist_hierarchy: hierarchy,
  })

  it('ne construit rien sans inspection antérieure exploitable', () => {
    expect(construireChecklistMaintienAuLancement({
      surveillances: [],
      aerodromeId: 'aero-1',
      surveillanceId: 'surv-new',
      portee: ['OPS'],
    })).toBeNull()
  })

  it('construit la revérification ciblée dès le lancement', () => {
    const precedente = surv('s1', '2026-11-17', [
      domaine('OPS', [item('a', 'SA'), item('b', 'NS')]),
      domaine('SGS', [item('c', 'SA')]),
    ])

    const resultat = construireChecklistMaintienAuLancement({
      surveillances: [precedente],
      aerodromeId: 'aero-1',
      surveillanceId: 'surv-new',
      portee: ['OPS'],
      profil: { c1: 25, c2: 100, c3: 100 },
    })

    expect(resultat).not.toBeNull()
    expect(resultat?.hierarchy.map(d => d.nom)).toEqual(['OPS'])
    expect(resultat?.hierarchy[0].items.map(i => i.id)).toEqual(['a'])
    expect(resultat?.nbItems).toBe(1)
    expect(resultat?.pointsAttention.map(p => p.id)).toEqual(['b'])
  })
})

describe('construireChecklistMaintien', () => {
  const precedente = [
    domaine('OPS', [item('ops-sa', 'SA'), item('ops-ns', 'NS'), item('ops-vide')]),
    domaine('SGS', [item('sgs-sa', 'SA')]),
    domaine('SLI', [item('sli-sa', 'SA')]),
  ]

  it('ne garde que les items SA des domaines ciblés, SGS exclu', () => {
    const resultat = construireChecklistMaintien({
      surveillanceId: 'surv-1',
      portee: ['OPS'],
      profil: { c1: 25, c2: 100, c3: 100 },
      previousHierarchy: precedente,
      currentHierarchy: null,
    })

    expect(resultat.hierarchy.map(d => d.nom)).toEqual(['OPS'])
    expect(resultat.hierarchy[0].items.map(i => i.id)).toEqual(['ops-sa'])
    expect(resultat.nbItems).toBe(1)
    // Résultat vierge : l'inspecteur doit re-vérifier, pas hériter du SA.
    expect(resultat.hierarchy[0].items[0].resultat).toBeUndefined()
    expect(resultat.hierarchy[0].items[0].prediction).toBe('SA')
  })

  it('remonte les NS/NV précédents en points d’attention, jamais à revérifier', () => {
    const resultat = construireChecklistMaintien({
      surveillanceId: 'surv-1',
      portee: ['OPS'],
      previousHierarchy: precedente,
      currentHierarchy: null,
    })

    expect(resultat.pointsAttention).toHaveLength(1)
    expect(resultat.pointsAttention[0]).toMatchObject({ id: 'ops-ns', resultat: 'NS', domaine: 'OPS' })
  })

  it('conserve les résultats déjà saisis sur la surveillance courante', () => {
    const courante = [domaine('OPS', [{ ...item('ops-sa', 'NS'), observation: 'Écart constaté', modified_by: 'insp-1' }])]
    const resultat = construireChecklistMaintien({
      surveillanceId: 'surv-1',
      portee: ['OPS'],
      previousHierarchy: precedente,
      currentHierarchy: courante,
    })

    const revu = resultat.hierarchy[0].items[0]
    expect(revu.resultat).toBe('NS')
    expect(revu.observation).toBe('Écart constaté')
    expect(revu.modified_by).toBe('insp-1')
  })

  it('conserve les saisies hors périmètre dans un domaine dédié', () => {
    const courante = [domaine('PHY', [{ ...item('phy-1', 'NS'), modified_by: 'insp-1' }])]
    const resultat = construireChecklistMaintien({
      surveillanceId: 'surv-1',
      portee: ['OPS'],
      previousHierarchy: precedente,
      currentHierarchy: courante,
    })

    const hors = resultat.hierarchy.find(d => d.nom === 'Hors périmètre')
    expect(hors?.items.map(i => i.id)).toEqual(['phy-1'])
    expect(resultat.nbHorsPerimetre).toBe(1)
    expect(resultat.nbItems).toBe(1)
  })

  it('ajoute une section vide pour un domaine ciblé sans historique SA', () => {
    const resultat = construireChecklistMaintien({
      surveillanceId: 'surv-1',
      portee: ['OPS', 'RA'],
      previousHierarchy: [domaine('OPS', [item('ops-sa', 'SA')])],
      currentHierarchy: null,
    })

    const ra = resultat.hierarchy.find(d => d.nom === 'RA')
    expect(ra).toBeDefined()
    expect(ra?.items).toEqual([])
  })

  it('retourne une hiérarchie vide sans domaine ciblé', () => {
    const resultat = construireChecklistMaintien({
      surveillanceId: 'surv-1',
      portee: [],
      previousHierarchy: precedente,
      currentHierarchy: null,
    })
    expect(resultat.hierarchy).toEqual([])
    expect(resultat.nbItems).toBe(0)
  })
})
