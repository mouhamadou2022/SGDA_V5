// lib/__tests__/decisionChecklists.test.ts
// Moteur unique de décision des checklists : type de mission, portée SGS,
// briques persistées, recommandation du moteur de risque et priorité URL.

import {
  deciderChecklistsSurveillance,
  modeChecklistDepuisTypes,
  resoudreVueChecklist,
  typesChecklistImposesParMission,
} from '../workflow/decisionChecklists'

describe('moteur unique — décision par type de mission', () => {
  test('missions dédiées : une seule checklist', () => {
    const suivi = deciderChecklistsSurveillance({ type: 'suivi_ecarts', portee: ['OPS', 'SGS'] })
    expect(suivi.types).toEqual(['suivi_ecarts'])
    expect(suivi.utilisees).toEqual(['suivi_ecarts'])
    expect(suivi.mode).toBe('suivi')

    const pac = deciderChecklistsSurveillance({ type: 'mise_oeuvre_pac', portee: ['PHY'] })
    expect(pac.types).toEqual(['pac'])
    expect(pac.utilisees).toEqual(['pac'])
    expect(pac.mode).toBe('pac')
  })

  test('SGS seul : évaluation PAOE seule, aucune checklist standard/suivi/PAC', () => {
    const d = deciderChecklistsSurveillance({ type: 'periodique', portee: ['SGS'] })
    expect(d.mode).toBe('sgs')
    expect(d.types).toEqual([])
    expect(d.utilisees).toEqual([])
    expect(d.sgsSeul).toBe(true)

    // Même en maintien, la portée SGS seule reste une évaluation PAOE.
    const maintienSgs = deciderChecklistsSurveillance({ type: 'maintien', portee: ['SGS'] })
    expect(maintienSgs.mode).toBe('sgs')
    expect(maintienSgs.utilisees).toEqual([])
  })

  test('maintien / audit complet : les 3 briques, onglets vides ignorés à la signature', () => {
    const vide = deciderChecklistsSurveillance({ type: 'maintien', portee: ['OPS'] })
    expect(vide.types).toEqual(['standard', 'suivi_ecarts', 'pac'])
    expect(vide.utilisees).toEqual(['standard'])
    expect(vide.mode).toBe('mixte')

    const rempli = deciderChecklistsSurveillance({
      type: 'audit_complet',
      portee: ['OPS'],
      checklistsPersistees: { suivi_ecarts: true, pac: true },
    })
    expect(rempli.types).toEqual(['standard', 'suivi_ecarts', 'pac'])
    expect(rempli.utilisees).toEqual(['standard', 'suivi_ecarts', 'pac'])
  })

  test('certification / homologation : standard seul, sauf brique déjà renseignée', () => {
    const cert = deciderChecklistsSurveillance({ type: 'certification', portee: ['PHY'] })
    expect(cert.types).toEqual(['standard'])
    expect(cert.mode).toBe('standard')

    const avecPac = deciderChecklistsSurveillance({
      type: 'certification',
      portee: ['PHY'],
      checklistsPersistees: { pac: true },
    })
    expect(avecPac.types).toEqual(['standard', 'pac'])
    expect(avecPac.utilisees).toEqual(['standard', 'pac'])
    expect(avecPac.mode).toBe('mixte')
  })

  test('mission générique : standard socle + recommandation sans masquer le persisté', () => {
    const d = deciderChecklistsSurveillance({
      type: 'periodique',
      portee: ['OPS'],
      recommandation: ['suivi_ecarts', 'pac'],
      checklistsPersistees: { pac: true },
    })
    expect(d.types).toEqual(['standard', 'suivi_ecarts', 'pac'])
    expect(d.utilisees).toEqual(['standard', 'pac'])
    expect(d.mode).toBe('mixte')
    expect(d.initialTab).toBe('standard')
  })
})

describe('moteur unique — checklists PAC et Écarts imposées par les écarts actifs', () => {
  const ecartPacAttendu = { aerodrome_id: 'a1', statut: 'pac_attendu' }
  const ecartPacAccepte = {
    aerodrome_id: 'a1',
    statut: 'pac_accepte',
    pac: { actions: [{ date_prevue: '2027-01-10' }] },
  }

  test('mission périodique avec écart sans PAC accepté → Suivi des écarts présent et requis', () => {
    const d = deciderChecklistsSurveillance({
      type: 'periodique',
      portee: ['OPS'],
      ecartsActifs: [ecartPacAttendu],
    })
    expect(d.types).toEqual(['standard', 'suivi_ecarts'])
    expect(d.utilisees).toEqual(['standard', 'suivi_ecarts'])
    expect(d.mode).toBe('mixte')
  })

  test('mission périodique avec PAC accepté → Mise en œuvre PAC présente et requise', () => {
    const d = deciderChecklistsSurveillance({
      type: 'periodique',
      portee: ['OPS'],
      ecartsActifs: [ecartPacAccepte],
    })
    expect(d.types).toEqual(['standard', 'pac'])
    expect(d.utilisees).toEqual(['standard', 'pac'])
    expect(d.mode).toBe('mixte')
  })

  test('les deux types d’écarts → les deux checklists présentes, même sans recommandation', () => {
    const d = deciderChecklistsSurveillance({
      type: 'periodique',
      portee: ['OPS'],
      ecartsActifs: [ecartPacAttendu, ecartPacAccepte],
    })
    expect(d.types).toEqual(['standard', 'suivi_ecarts', 'pac'])
    expect(d.utilisees).toEqual(['standard', 'suivi_ecarts', 'pac'])
  })

  test('écart clôturé ou SGS seul n’ajoute pas de brique', () => {
    const sgs = deciderChecklistsSurveillance({
      type: 'periodique',
      portee: ['SGS'],
      ecartsActifs: [ecartPacAttendu, ecartPacAccepte],
    })
    expect(sgs.types).toEqual([])
    expect(sgs.mode).toBe('sgs')

    const clos = deciderChecklistsSurveillance({
      type: 'periodique',
      portee: ['OPS'],
      ecartsActifs: [{ ...ecartPacAttendu, statut: 'cloture' }],
    })
    expect(clos.types).toEqual(['standard'])
  })
})

describe('moteur unique — helpers et vue', () => {
  test('overrides mission', () => {
    expect(typesChecklistImposesParMission('certification')).toEqual(['standard'])
    expect(typesChecklistImposesParMission('homologation')).toEqual(['standard'])
    expect(typesChecklistImposesParMission('suivi_ecarts')).toEqual(['suivi_ecarts'])
    expect(typesChecklistImposesParMission('mise_oeuvre_pac')).toEqual(['pac'])
    expect(typesChecklistImposesParMission('maintien')).toEqual(['standard', 'suivi_ecarts', 'pac'])
    expect(typesChecklistImposesParMission('audit_complet')).toEqual(['standard', 'suivi_ecarts', 'pac'])
    expect(typesChecklistImposesParMission('periodique')).toBeNull()
  })

  test('mode depuis les types', () => {
    expect(modeChecklistDepuisTypes(['pac', 'standard'])).toEqual({ mode: 'mixte', initialTab: 'standard' })
    expect(modeChecklistDepuisTypes(['suivi_ecarts', 'pac'])).toEqual({ mode: 'mixte', initialTab: 'suivi' })
    expect(modeChecklistDepuisTypes(['suivi_ecarts'])).toEqual({ mode: 'suivi', initialTab: 'suivi' })
    expect(modeChecklistDepuisTypes(['pac'])).toEqual({ mode: 'pac', initialTab: 'pac' })
    expect(modeChecklistDepuisTypes(['standard'])).toEqual({ mode: 'standard', initialTab: 'standard' })
  })

  test('vue : URL prioritaire, standard sur maintien ouvre le module mixte', () => {
    const maintien = deciderChecklistsSurveillance({ type: 'maintien', portee: ['OPS'] })
    expect(resoudreVueChecklist(maintien, 'standard')).toEqual({ mode: 'mixte', initialTab: 'standard' })
    expect(resoudreVueChecklist(maintien, null)).toEqual({ mode: 'mixte', initialTab: 'standard' })
    expect(resoudreVueChecklist(maintien, 'mixte')).toEqual({ mode: 'mixte', initialTab: 'standard' })

    // Accès direct explicite conservé (ex. consultation PAC d'une certification).
    const cert = deciderChecklistsSurveillance({ type: 'certification', portee: ['PHY'] })
    expect(resoudreVueChecklist(cert, 'pac')).toEqual({ mode: 'pac', initialTab: 'pac' })
    expect(resoudreVueChecklist(cert, 'standard')).toEqual({ mode: 'standard', initialTab: 'standard' })

    // Recommandation de profil : un accès explicite ?type=standard reste standard.
    const periodicMixte = deciderChecklistsSurveillance({
      type: 'periodique',
      portee: ['OPS'],
      recommandation: ['suivi_ecarts', 'pac'],
    })
    expect(resoudreVueChecklist(periodicMixte, 'standard')).toEqual({ mode: 'standard', initialTab: 'standard' })
    expect(resoudreVueChecklist(periodicMixte, null)).toEqual({ mode: 'mixte', initialTab: 'standard' })
  })
})
