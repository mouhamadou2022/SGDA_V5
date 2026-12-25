// lib/__tests__/ecartsRequis.test.ts
// Règle « étape écarts sans objet » : une checklist sans item NS/NV (et sans
// élément SGS à traiter) ne doit pas bloquer le workflow sur une étape qui ne
// peut produire aucun écart.

import {
  compterElementsSGSASuivre,
  etapeEcartsSansObjet,
  partieSgsEngagee,
  surveillanceSansEcarts,
} from '../workflow/ecartsRequis'

const element = (niveauGlobal: string, questions = 1) => ({
  elementId: `e-${niveauGlobal}-${questions}`,
  niveauGlobal,
  questions: Array.from({ length: questions }, (_, i) => ({ id: `q${i}`, niveau: niveauGlobal })),
})

const evaluation = (...elements: ReturnType<typeof element>[]) => ({
  composantes: [{ id: 1, label: 'Politique', elements }],
})

describe('compterElementsSGSASuivre', () => {
  test('aucune évaluation → 0', () => {
    expect(compterElementsSGSASuivre(null)).toBe(0)
    expect(compterElementsSGSASuivre(undefined)).toBe(0)
    expect(compterElementsSGSASuivre({})).toBe(0)
  })

  test('les trois niveaux PAOE collectés comptent', () => {
    expect(compterElementsSGSASuivre(evaluation(
      element('absent'),
      element('present'),
      element('approprie'),
    ))).toBe(3)
  })

  test('operationnel / efficace ne comptent pas', () => {
    expect(compterElementsSGSASuivre(evaluation(
      element('operationnel'),
      element('efficace'),
    ))).toBe(0)
  })

  test('un élément non évalué (0 question) ne crée pas d’écart fantôme', () => {
    expect(compterElementsSGSASuivre(evaluation(element('absent', 0)))).toBe(0)
  })
})

describe('partieSgsEngagee', () => {
  test('sans évaluation PAOE ni écarts SGS signés → partie SGS inactive', () => {
    expect(partieSgsEngagee(null)).toBe(false)
    expect(partieSgsEngagee({})).toBe(false)
    expect(partieSgsEngagee({ sgs_evaluation_prepa: null, sgs_ecarts_signes_le: null })).toBe(false)
  })

  test('évaluation PAOE avec éléments à suivre → partie SGS active', () => {
    expect(partieSgsEngagee({ sgs_evaluation_prepa: evaluation(element('present')) })).toBe(true)
  })

  test('évaluation PAOE sans élément à suivre → partie SGS inactive', () => {
    expect(partieSgsEngagee({ sgs_evaluation_prepa: evaluation(element('efficace')) })).toBe(false)
  })

  test('écarts SGS signés → partie SGS active', () => {
    expect(partieSgsEngagee({
      sgs_evaluation_prepa: null,
      sgs_ecarts_signes_le: '2026-11-16T10:00:00.000Z',
    })).toBe(true)
  })
})

describe('etapeEcartsSansObjet', () => {
  test('checklist 100 % SA/NA, sans écart → étape sans objet', () => {
    expect(etapeEcartsSansObjet({ itemsNSNV: 0, ecartsCount: 0 })).toBe(true)
  })

  test('un item NS/NV rend l’étape obligatoire', () => {
    expect(etapeEcartsSansObjet({ itemsNSNV: 1, ecartsCount: 0 })).toBe(false)
  })

  test('un écart déjà rédigé rend l’étape obligatoire', () => {
    expect(etapeEcartsSansObjet({ itemsNSNV: 0, ecartsCount: 2 })).toBe(false)
  })

  test('des éléments SGS à traiter rendent l’étape obligatoire', () => {
    expect(etapeEcartsSansObjet({
      itemsNSNV: 0,
      ecartsCount: 0,
      sgsEvaluation: evaluation(element('present')),
    })).toBe(false)
  })

  test('écarts SGS déjà signés → l’étape a été traitée', () => {
    expect(etapeEcartsSansObjet({
      itemsNSNV: 0,
      ecartsCount: 0,
      sgsEvaluation: evaluation(element('present')),
      sgsEcartsSignesLe: '2026-11-16T10:00:00.000Z',
    })).toBe(false)
  })
})

describe('surveillanceSansEcarts', () => {
  test('surveillance sans évaluation SGS et sans NS/NV', () => {
    expect(surveillanceSansEcarts({}, 0, 0)).toBe(true)
    expect(surveillanceSansEcarts({ sgs_evaluation_prepa: evaluation(element('absent')) }, 0, 0)).toBe(false)
    expect(surveillanceSansEcarts(null, 0, 0)).toBe(false)
  })
})
