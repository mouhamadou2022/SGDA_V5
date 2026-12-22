// lib/__tests__/exemptionsEcart.test.ts
// Règle métier : une exemption est rattachée à un écart que l'exploitant ne
// peut corriger dans les délais requis (contraintes financières, topo, etc.).
// L'exemption accordée couvre l'écart pour la décision ; elle est suivie en
// surveillance continue via ses mesures d'atténuation.

import {
  estExemptionAcceptee,
  estExemptionActive,
  ecartCouvertParExemptionAcceptee,
  normaliserContraintesExemption,
  libelleContrainteExemption,
  mesuresAttenuationValides,
  MESURES_ATTENUATION_MIN,
} from '../exemptions'
import { verifierConditionsDecision } from '../workflow/decisionGate'
import {
  DEFAULT_REGLES_METIER,
  normaliserReglesMetier,
  validerReglesMetier,
} from '../parametres/reglesMetier'

const maintenant = new Date('2026-12-22T12:00:00.000Z')
const exemptionAcceptee = {
  id: 'ex-1',
  reference: 'EX-GOBD-001',
  parent_id: 'cert-1',
  ecart_id: 'ecart-1',
  avis_final: 'favorable',
  decision: 'acceptee',
  statut: 'active',
  date_debut: '2026-12-22',
  date_fin_prevue: '2027-06-22',
}

describe('modèle exemption rattachée à un écart', () => {
  test('normalise et libelle les contraintes', () => {
    expect(normaliserContraintesExemption(['financiere', 'topographique', 'inconnue', 'financiere']))
      .toEqual(['financiere', 'topographique'])
    expect(libelleContrainteExemption('environnementale')).toBe('Contrainte environnementale')
    expect(libelleContrainteExemption('autre')).toBe('Autre contrainte')
  })

  test('les mesures d’atténuation sont obligatoires et au moins deux', () => {
    expect(MESURES_ATTENUATION_MIN).toBe(2)
    expect(mesuresAttenuationValides([])).toBe(false)
    expect(mesuresAttenuationValides([{ description: 'Une seule', responsable: 'Exploitant' }])).toBe(false)
    expect(mesuresAttenuationValides([
      { description: 'Mesure 1', responsable: 'Exploitant' },
      { description: 'Mesure 2', responsable: 'Maintenance' },
    ])).toBe(true)
    expect(mesuresAttenuationValides([
      { description: 'Mesure 1', responsable: 'Exploitant' },
      { description: '', responsable: 'Maintenance' },
    ])).toBe(false)
  })

  test('une demande en attente n’est ni acceptée ni active', () => {
    const demande = { ...exemptionAcceptee, avis_final: undefined, decision: 'refusee' }
    expect(estExemptionAcceptee(demande)).toBe(false)
    expect(estExemptionActive(demande, maintenant)).toBe(false)
    expect(ecartCouvertParExemptionAcceptee('ecart-1', [demande], { parentId: 'cert-1', maintenant })).toBe(false)
  })

  test('une exemption refusée ne couvre pas l’écart', () => {
    const refusee = { ...exemptionAcceptee, avis_final: 'defavorable', decision: 'refusee', statut: 'cloturee' }
    expect(ecartCouvertParExemptionAcceptee('ecart-1', [refusee], { parentId: 'cert-1', maintenant })).toBe(false)
  })

  test('une exemption acceptée et active couvre uniquement son écart', () => {
    expect(ecartCouvertParExemptionAcceptee('ecart-1', [exemptionAcceptee], { parentId: 'cert-1', maintenant })).toBe(true)
    expect(ecartCouvertParExemptionAcceptee('ecart-2', [exemptionAcceptee], { parentId: 'cert-1', maintenant })).toBe(false)
    expect(ecartCouvertParExemptionAcceptee('ecart-1', [exemptionAcceptee], { parentId: 'cert-autre', maintenant })).toBe(false)
  })
})

describe('plafond des demandes d’exemption (configurable admin)', () => {
  test('5 demandes par dossier par défaut', () => {
    expect(DEFAULT_REGLES_METIER.exemptions.nombreMaxDemandes).toBe(5)
    expect(normaliserReglesMetier({}).exemptions.nombreMaxDemandes).toBe(5)
  })

  test('la valeur admin est normalisée et bornée', () => {
    expect(normaliserReglesMetier({ exemptions: { nombreMaxDemandes: 3 } }).exemptions.nombreMaxDemandes).toBe(3)
    expect(normaliserReglesMetier({ exemptions: { nombreMaxDemandes: 99 } }).exemptions.nombreMaxDemandes).toBe(50)
    expect(normaliserReglesMetier({ exemptions: { nombreMaxDemandes: 0 } }).exemptions.nombreMaxDemandes).toBe(1)
  })

  test('la validation refuse une valeur hors bornes', () => {
    const invalide = { ...DEFAULT_REGLES_METIER, exemptions: { nombreMaxDemandes: 0 } }
    expect(validerReglesMetier(invalide).some(e => e.includes('demandes d’exemption'))).toBe(true)
  })
})

describe('decisionGate — écart couvert par exemption acceptée', () => {
  const base = {
    surveillanceId: 'surv-1',
    surveillance: { statut: 'transmise' },
    parentId: 'cert-1',
    profilRisque: { score_global: 85, niveau: 'faible' },
  }

  test('un écart non soldé mais couvert par une exemption acceptée ne bloque pas', () => {
    const controle = verifierConditionsDecision({
      ...base,
      ecarts: [
        { id: 'ecart-1', reference: 'E-1', surveillance_id: 'surv-1', statut: 'pac_attendu', niveau_risque: 'moyen' },
      ],
      exemptions: [exemptionAcceptee],
    })
    expect(controle.ok).toBe(true)
    expect(controle.points.find(p => p.id === 'ecarts_soldes')?.ok).toBe(true)
    expect(controle.points.find(p => p.id === 'ecarts_soldes')?.detail).toContain('couvert')
  })

  test('une exemption ne couvre jamais un écart critique ou élevé à la délivrance', () => {
    for (const niveau_risque of ['critique', 'eleve']) {
      const controle = verifierConditionsDecision({
        ...base,
        ecarts: [
          { id: 'ecart-1', reference: 'E-GRAVE', surveillance_id: 'surv-1', statut: 'pac_attendu', niveau_risque },
        ],
        exemptions: [exemptionAcceptee],
      })
      expect(controle.ok).toBe(false)
      expect(controle.points.find(p => p.id === 'ecarts_graves')?.ok).toBe(false)
    }
  })

  test('une exemption en attente ne couvre pas l’écart', () => {
    const controle = verifierConditionsDecision({
      ...base,
      ecarts: [
        { id: 'ecart-1', reference: 'E-1', surveillance_id: 'surv-1', statut: 'pac_attendu', niveau_risque: 'moyen' },
      ],
      exemptions: [{ ...exemptionAcceptee, avis_final: undefined, decision: 'refusee' }],
    })
    expect(controle.ok).toBe(false)
    expect(controle.points.find(p => p.id === 'ecarts_soldes')?.ok).toBe(false)
  })

  test('une exemption à réviser ne vaut pas acceptation', () => {
    const controle = verifierConditionsDecision({
      ...base,
      ecarts: [
        { id: 'ecart-1', reference: 'E-1', surveillance_id: 'surv-1', statut: 'pac_attendu', niveau_risque: 'moyen' },
      ],
      exemptions: [{ ...exemptionAcceptee, avis_final: 'a_reviser', decision: 'refusee' }],
    })
    expect(controle.ok).toBe(false)
    expect(controle.points.find(p => p.id === 'exemptions_acceptees')?.ok).toBe(false)
    expect(controle.points.find(p => p.id === 'ecarts_soldes')?.ok).toBe(false)
  })
})
