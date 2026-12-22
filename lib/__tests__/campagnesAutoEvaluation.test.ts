// lib/__tests__/campagnesAutoEvaluation.test.ts
// Campagnes d'auto-évaluation : dates cibles, échéances, priorisation
// déterministe (profil, écarts, PAC, points NS).

import {
  dateCibleParDefaut,
  jalonRappelCampagne,
  joursRestants,
  typeCampagneDepuisPlanning,
  JOUR_MS,
} from '../exploitant/campagnesAutoEvaluation'
import { calculerPrioritesAutoEvaluation } from '../exploitant/prioritesAutoEvaluation'

describe('campagnes auto-évaluation — dates et types', () => {
  test('date cible = 15 jours avant la surveillance', () => {
    const now = Date.UTC(2026, 0, 1)
    const surveillance = new Date(Date.UTC(2026, 2, 20)).toISOString()
    const cible = new Date(dateCibleParDefaut(surveillance, now)).getTime()
    expect(cible).toBe(Date.UTC(2026, 2, 5))
  })

  test('date cible jamais dans le passé (au moins demain)', () => {
    const now = Date.UTC(2026, 2, 20)
    const surveillance = new Date(Date.UTC(2026, 2, 22)).toISOString()
    expect(new Date(dateCibleParDefaut(surveillance, now)).getTime()).toBe(now + JOUR_MS)
  })

  test('type de campagne : PAC pour suivi/mise en œuvre, préparation sinon', () => {
    expect(typeCampagneDepuisPlanning('suivi_ecarts')).toBe('pac')
    expect(typeCampagneDepuisPlanning('mise_oeuvre_pac')).toBe('pac')
    expect(typeCampagneDepuisPlanning('periodique')).toBe('preparation')
    expect(typeCampagneDepuisPlanning('certification')).toBe('preparation')
  })

  test('joursRestants', () => {
    const now = Date.UTC(2026, 0, 10)
    expect(joursRestants(new Date(Date.UTC(2026, 0, 15)).toISOString(), now)).toBe(5)
    expect(joursRestants(null, now)).toBeNull()
  })

  test('jalons de rappel J-7 / J-1 / retard et exclusion des campagnes transmises ou en report', () => {
    const now = Date.UTC(2026, 0, 10)
    const base = { date_cible: new Date(now + 5 * JOUR_MS).toISOString(), date_confirmee: null }
    expect(jalonRappelCampagne({ ...base, statut: 'planifiee' }, now)).toBe('j7')
    expect(jalonRappelCampagne({ ...base, statut: 'confirmee', date_cible: new Date(now + JOUR_MS).toISOString() }, now)).toBe('j1')
    expect(jalonRappelCampagne({ ...base, statut: 'en_cours', date_cible: new Date(now - JOUR_MS).toISOString() }, now)).toBe('retard')
    expect(jalonRappelCampagne({ ...base, statut: 'transmise' }, now)).toBeNull()
    expect(jalonRappelCampagne({ ...base, statut: 'report_demandee' }, now)).toBeNull()
  })
})

describe('priorités d’auto-évaluation — moteur déterministe', () => {
  test('classe les critères faibles, écarts critiques, PAC proches et points NS', () => {
    const now = Date.UTC(2026, 5, 1)
    const hierarchie = [
      {
        id: 'dom-1',
        nom: 'PHY',
        items: [
          { id: 'i1', numero: '1', point_verification: 'Piste', resultat: 'NS' },
          { id: 'i2', numero: '2', point_verification: 'Marquage', resultat: 'SA' },
        ],
      },
    ]
    const priorites = calculerPrioritesAutoEvaluation({
      now,
      profil: { c1: 42, c2: 90, c3: 80, c4: 95, c5: 80 },
      ecarts: [
        { id: 'e1', reference: 'E-01', domaine: 'SGS', niveau_risque: 'critique', statut: 'pac_attendu' },
        { id: 'e2', reference: 'E-02', domaine: 'SLI', niveau_risque: 'moyen', statut: 'pac_accepte', delai_pac: new Date(now + 5 * JOUR_MS).toISOString() },
        { id: 'e3', reference: 'E-03', domaine: 'OPS', niveau_risque: 'faible', statut: 'cloture' },
      ],
      surveillances: [
        { id: 's1', date_debut: new Date(Date.UTC(2026, 4, 20)).toISOString(), statut: 'transmise', checklist_hierarchy: hierarchie },
      ],
      max: 10,
    })
    const ids = priorites.map(p => p.id)
    expect(ids).toContain('critere-c1')
    expect(ids).toContain('ecarts-SGS')
    expect(ids).toContain('pac-e2')
    expect(ids).toContain('ns-PHY')
    expect(ids).not.toContain('ecarts-OPS')
    expect(priorites[0].niveau).toBe('critique')
    expect(priorites.find(p => p.id === 'pac-e2')?.raison).toContain('5 jour(s)')
    expect(priorites.find(p => p.id === 'ns-PHY')?.titre).toContain('1 point(s) NS')
  })

  test('le domaine des points NS suit la section de la checklist (pas le champ item.domaine hérité)', () => {
    const priorites = calculerPrioritesAutoEvaluation({
      now: Date.UTC(2026, 5, 1),
      surveillances: [{
        id: 's2',
        date_debut: new Date(Date.UTC(2026, 4, 20)).toISOString(),
        statut: 'transmise',
        checklist_hierarchy: [{
          id: 'dom-ops',
          nom: 'OPS',
          items: [{ id: 'i1', numero: 'QSC01', domaine: 'PHY', point_verification: 'Suivi', resultat: 'NS' }],
        }],
      }],
      max: 10,
    })
    expect(priorites.map(p => p.id)).toContain('ns-OPS')
    expect(priorites.map(p => p.id)).not.toContain('ns-PHY')
  })

  test('sans signal, propose une auto-évaluation générale', () => {
    const priorites = calculerPrioritesAutoEvaluation({ ecarts: [], surveillances: [] })
    expect(priorites).toHaveLength(1)
    expect(priorites[0].id).toBe('auto-eval-generale')
    expect(priorites[0].niveau).toBe('info')
  })
})
