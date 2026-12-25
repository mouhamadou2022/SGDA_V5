// lib/__tests__/sgsCiblage.test.ts
// Ciblage SGS : maturité élément -> composante -> SGS, seuils dynamiques et crédit conditionnel.

import type { MaturiteSGSDetaillee, PAOELevel } from '@/types/checklist'
import {
  SEUILS_SGS_DEFAUT,
  allegerPorteeAutresDomaines,
  calculerCiblageSgs,
  calculerSeuilsSgsDynamiques,
  codeSgsPourMission,
  compterEvenementsCritiquesRecents,
  extraireSeuilsSgs,
  filtrerTemplateSGSParElements,
  qualifierSeuilsSgs,
} from '../sgs/ciblage'

const ELEMENTS = [
  ['1', '1.1'], ['1', '1.2'], ['1', '1.3'], ['1', '1.4'], ['1', '1.5'],
  ['2', '2.1'], ['2', '2.2'],
  ['3', '3.1'], ['3', '3.2'], ['3', '3.3'],
  ['4', '4.1'], ['4', '4.2'],
  ['5', '5.1'], ['5', '5.2'],
]

function maturite(scoreGlobal: number, niveauParElement: Record<string, PAOELevel> = {}): MaturiteSGSDetaillee {
  const composantes: any = {}
  for (const [compId, elemId] of ELEMENTS) {
    if (!composantes[compId]) composantes[compId] = { score: 80, niveauGlobal: 'operationnel', elements: [] }
    const niveau = niveauParElement[elemId] || (scoreGlobal >= 75 ? 'operationnel' : 'approprie')
    const score = niveau === 'efficace' ? 100 : niveau === 'operationnel' ? 75 : niveau === 'approprie' ? 50 : niveau === 'present' ? 25 : 0
    composantes[compId].elements.push({
      elementId: elemId,
      niveau,
      questions: [{ questionId: `${elemId}.1`, niveau }],
    })
    composantes[compId].score = 80
  }
  return {
    composantes,
    scoreGlobal,
    evalueLe: '2026-01-01T00:00:00.000Z',
    evaluePar: 'Test',
  }
}

describe('ciblage SGS — crédit conditionnel', () => {
  test('SGS non applicable : aucun ciblage ni crédit', () => {
    const r = calculerCiblageSgs(null, { sgsApplicable: false })
    expect(r.sgsApplicable).toBe(false)
    expect(r.creditSgs).toBe(0)
    expect(r.elementsCibles).toEqual([])
    expect(r.facteurIntensiteAutresDomaines).toBe(1)
  })

  test('SGS mature et stable : allègement + crédit, échantillon incluant 5.1 et 5.2', () => {
    const r = calculerCiblageSgs(maturite(85), { sgsApplicable: true })
    expect(r.niveauPriorite).toBe('allegee')
    expect(r.creditSgs).toBeGreaterThan(0)
    expect(r.facteurIntensiteAutresDomaines).toBeLessThan(1)
    expect(r.elementsCibles).toContain('5.1')
    expect(r.elementsCibles).toContain('5.2')
  })

  test('élément faible ciblé et aucun crédit accordé', () => {
    const r = calculerCiblageSgs(maturite(60, { '2.1': 'present', '2.2': 'present' }), { sgsApplicable: true })
    expect(r.elementsCibles).toContain('2.1')
    expect(r.elementsCibles).toContain('2.2')
    expect(r.creditSgs).toBe(0)
    expect(r.niveauPriorite).not.toBe('allegee')
  })

  test('composante 5 : 5.1 et 5.2 sont ciblés ensemble', () => {
    const r = calculerCiblageSgs(maturite(70, { '5.1': 'approprie', '5.2': 'operationnel' }), { sgsApplicable: true })
    expect(r.elementsCibles).toContain('5.1')
    expect(r.elementsCibles).toContain('5.2')
  })

  test('baisse par rapport à l’évaluation précédente : ciblage renforcé', () => {
    const precedente = maturite(90)
    const actuelle = maturite(78, { '3.1': 'approprie' })
    const r = calculerCiblageSgs(actuelle, { sgsApplicable: true, maturitePrecedente: precedente })
    const elem31 = r.elements.find(e => e.elementId === '3.1')
    expect(elem31?.delta).toBeGreaterThan(0)
    expect(r.elementsCibles).toContain('3.1')
    expect(r.creditSgs).toBe(0)
  })

  test('signal critique : priorité critique et crédit suspendu même si SGS mature', () => {
    const r = calculerCiblageSgs(maturite(90), {
      sgsApplicable: true,
      signauxCritiques: { ecartsCritiques: 1 },
    })
    expect(r.niveauPriorite).toBe('critique')
    expect(r.creditSgs).toBe(0)
    expect(r.elementsCibles).toHaveLength(ELEMENTS.length)
  })
})

describe('seuils SGS dynamiques', () => {
  test('qualification et bornes', () => {
    expect(qualifierSeuilsSgs({ seuilElementFaible: 200, creditMax: 9 })).toMatchObject({
      seuilElementFaible: 80,
      creditMax: 0.5,
    })
    expect(extraireSeuilsSgs([{ parametre: 'sgs_seuil_element_faible', valeur: 70 }]).seuilElementFaible).toBe(70)
  })

  test('couverture faible : seuils plus exigeants et crédit maximal réduit', () => {
    const m = maturite(85)
    // Simule une évaluation partielle (seulement quelques éléments renseignés).
    for (const comp of Object.values(m.composantes) as any[]) comp.elements = comp.elements.slice(0, 1)
    const seuils = calculerSeuilsSgsDynamiques(m)
    expect(seuils.seuilElementFaible).toBeGreaterThan(SEUILS_SGS_DEFAUT.seuilElementFaible)
    expect(seuils.seuilCreditGlobal).toBeGreaterThan(SEUILS_SGS_DEFAUT.seuilCreditGlobal)
    expect(seuils.creditMax).toBeLessThan(SEUILS_SGS_DEFAUT.creditMax)
  })

  test('volatilité historique : le seuil de baisse augmente pour éviter les faux positifs', () => {
    const seuils = calculerSeuilsSgsDynamiques(maturite(85), { historiqueScores: [60, 90, 55, 95] })
    expect(seuils.seuilBaisseElement).toBeGreaterThan(SEUILS_SGS_DEFAUT.seuilBaisseElement)
  })
})

describe('sélection et filtrage du template SGS', () => {
  test('PAOE pour certification/homologation/audit complet, SGS_CONTINUE sinon', () => {
    expect(codeSgsPourMission('certification')).toBe('SGS_PAOE')
    expect(codeSgsPourMission('homologation')).toBe('SGS_PAOE')
    expect(codeSgsPourMission('audit_complet')).toBe('SGS_PAOE')
    expect(codeSgsPourMission('periodique')).toBe('SGS_CONTINUE')
    expect(codeSgsPourMission('maintien')).toBe('SGS_CONTINUE')
  })

  test('filtre le template sur les éléments ciblés sans le muter', () => {
    const template = { '1.1': { questions: [] }, '2.1': { questions: [] }, '5.2': { questions: [] } }
    const filtre = filtrerTemplateSGSParElements(template, ['2.1', '5.2'])
    expect(Object.keys(filtre || {})).toEqual(['2.1', '5.2'])
    expect(Object.keys(template)).toHaveLength(3)
  })
})

describe('allègement de portée par le crédit SGS', () => {
  test('crédit nul : portée inchangée', () => {
    expect(allegerPorteeAutresDomaines(['SGS', 'SLI', 'PHY', 'OLS'], 0)).toEqual(['SGS', 'SLI', 'PHY', 'OLS'])
  })

  test('crédit accordé : retire 1 à 2 domaines non-SGS en fin de liste, sans toucher SGS', () => {
    const allegee = allegerPorteeAutresDomaines(['SGS', 'SLI', 'PHY', 'OLS', 'ELEC', 'MFP'], 0.3)
    expect(allegee).toContain('SGS')
    expect(allegee.length).toBeLessThan(6)
    expect(allegee.length).toBeGreaterThanOrEqual(4)
  })

  test('socle conservé : jamais moins de 2 domaines non-SGS', () => {
    expect(allegerPorteeAutresDomaines(['SLI', 'PHY'], 0.35)).toEqual(['SLI', 'PHY'])
    expect(allegerPorteeAutresDomaines(['SGS', 'SLI', 'PHY'], 0.35)).toEqual(['SGS', 'SLI', 'PHY'])
  })

  test('événements critiques récents : seuls les non clôturés des 90 derniers jours comptent', () => {
    const now = new Date('2026-06-01T00:00:00.000Z').getTime()
    const evenements = [
      { aerodrome_id: 'a1', gravite: 'critique', statut: 'ouvert', date: '2026-05-01T00:00:00.000Z' },
      { aerodrome_id: 'a1', gravite: 'critique', statut: 'cloture', date: '2026-05-01T00:00:00.000Z' },
      { aerodrome_id: 'a1', gravite: 'critique', statut: 'ouvert', date: '2025-01-01T00:00:00.000Z' },
      { aerodrome_id: 'a2', gravite: 'critique', statut: 'ouvert', date: '2026-05-01T00:00:00.000Z' },
      { aerodrome_id: 'a1', gravite: 'eleve', statut: 'ouvert', date: '2026-05-01T00:00:00.000Z' },
    ]
    expect(compterEvenementsCritiquesRecents(evenements, 'a1', 90, now)).toBe(1)
  })
})
