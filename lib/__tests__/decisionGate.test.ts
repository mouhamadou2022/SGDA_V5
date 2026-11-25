// lib/__tests__/decisionGate.test.ts
// Contrôles préalables à la délivrance d'une décision (homologation / certification).

import { verifierConditionsDecision } from '../workflow/decisionGate'

const surveillanceTransmise = { statut: 'transmise' }
const profilFaible = { score_global: 85, niveau: 'faible' }

describe('verifierConditionsDecision', () => {
  it('autorise la décision quand tout est conforme', () => {
    const controle = verifierConditionsDecision({
      surveillanceId: 'surv-1',
      surveillance: surveillanceTransmise,
      ecarts: [
        { reference: 'E-1', surveillance_id: 'surv-1', statut: 'pac_accepte', niveau_risque: 'moyen' },
        { reference: 'E-2', surveillance_id: 'surv-1', statut: 'cloture', niveau_risque: 'faible' },
      ],
      exemptions: [{ reference: 'EX-1', parent_id: 'dossier-1', avis_final: 'favorable' }],
      parentId: 'dossier-1',
      profilRisque: profilFaible,
    })
    expect(controle.ok).toBe(true)
    expect(controle.points.every(p => p.ok)).toBe(true)
  })

  it('bloque si la surveillance de vérification n’est pas transmise', () => {
    const controle = verifierConditionsDecision({
      surveillanceId: 'surv-1',
      surveillance: { statut: 'checklist_signee' },
      ecarts: [],
      profilRisque: profilFaible,
    })
    expect(controle.ok).toBe(false)
    expect(controle.points.find(p => p.id === 'surveillance_transmise')?.ok).toBe(false)
  })

  it('bloque si un écart de la surveillance n’est pas soldé', () => {
    const controle = verifierConditionsDecision({
      surveillanceId: 'surv-1',
      surveillance: surveillanceTransmise,
      ecarts: [
        { reference: 'E-1', surveillance_id: 'surv-1', statut: 'pac_accepte', niveau_risque: 'moyen' },
        { reference: 'E-2', surveillance_id: 'surv-1', statut: 'pac_attendu', niveau_risque: 'moyen' },
      ],
      profilRisque: profilFaible,
    })
    expect(controle.ok).toBe(false)
    const point = controle.points.find(p => p.id === 'ecarts_soldes')
    expect(point?.ok).toBe(false)
    expect(point?.detail).toContain('E-2')
  })

  it('ignore les écarts d’une autre surveillance', () => {
    const controle = verifierConditionsDecision({
      surveillanceId: 'surv-1',
      surveillance: surveillanceTransmise,
      ecarts: [{ reference: 'AUTRE', surveillance_id: 'surv-2', statut: 'pac_attendu' }],
      profilRisque: profilFaible,
    })
    expect(controle.ok).toBe(true)
  })

  it('bloque si un écart critique ou élevé reste ouvert', () => {
    const controle = verifierConditionsDecision({
      surveillanceId: 'surv-1',
      surveillance: surveillanceTransmise,
      ecarts: [{ reference: 'E-CRIT', surveillance_id: 'surv-1', statut: 'pac_soumis', niveau_risque: 'critique' }],
      profilRisque: profilFaible,
    })
    expect(controle.ok).toBe(false)
    expect(controle.points.find(p => p.id === 'ecarts_graves')?.ok).toBe(false)
  })

  it('bloque si une exemption du dossier n’est pas évaluée', () => {
    const controle = verifierConditionsDecision({
      surveillanceId: 'surv-1',
      surveillance: surveillanceTransmise,
      ecarts: [],
      exemptions: [{ reference: 'EX-1', parent_id: 'dossier-1' }],
      parentId: 'dossier-1',
      profilRisque: profilFaible,
    })
    expect(controle.ok).toBe(false)
    expect(controle.points.find(p => p.id === 'exemptions_evaluees')?.ok).toBe(false)
  })

  it('bloque si une exemption est refusée', () => {
    const controle = verifierConditionsDecision({
      surveillanceId: 'surv-1',
      surveillance: surveillanceTransmise,
      ecarts: [],
      exemptions: [{ reference: 'EX-1', parent_id: 'dossier-1', avis_final: 'defavorable' }],
      parentId: 'dossier-1',
      profilRisque: profilFaible,
    })
    expect(controle.ok).toBe(false)
    expect(controle.points.find(p => p.id === 'exemptions_acceptees')?.ok).toBe(false)
  })

  it('ignore les exemptions d’un autre dossier', () => {
    const controle = verifierConditionsDecision({
      surveillanceId: 'surv-1',
      surveillance: surveillanceTransmise,
      ecarts: [],
      exemptions: [{ reference: 'EX-AUTRE', parent_id: 'dossier-2' }],
      parentId: 'dossier-1',
      profilRisque: profilFaible,
    })
    expect(controle.ok).toBe(true)
  })

  it('bloque un risque élevé ou critique', () => {
    const eleve = verifierConditionsDecision({
      surveillanceId: 'surv-1',
      surveillance: surveillanceTransmise,
      ecarts: [],
      profilRisque: { score_global: 55, niveau: 'eleve' },
    })
    expect(eleve.ok).toBe(false)
    expect(eleve.points.find(p => p.id === 'risque_acceptable')?.ok).toBe(false)

    const critique = verifierConditionsDecision({
      surveillanceId: 'surv-1',
      surveillance: surveillanceTransmise,
      ecarts: [],
      profilRisque: { score_global: 25, niveau: 'CRITIQUE' },
    })
    expect(critique.ok).toBe(false)
  })

  it('traite un profil absent comme un avertissement non bloquant', () => {
    const controle = verifierConditionsDecision({
      surveillanceId: 'surv-1',
      surveillance: surveillanceTransmise,
      ecarts: [],
      profilRisque: null,
    })
    expect(controle.ok).toBe(true)
    const point = controle.points.find(p => p.id === 'risque_acceptable')
    expect(point?.ok).toBe(true)
    expect(point?.bloquant).toBe(false)
  })

  it('accepte un dossier sans écart ni exemption', () => {
    const controle = verifierConditionsDecision({
      surveillanceId: 'surv-1',
      surveillance: surveillanceTransmise,
      ecarts: [],
      exemptions: [],
      parentId: 'dossier-1',
      profilRisque: { score_global: 90, niveau: 'faible' },
    })
    expect(controle.ok).toBe(true)
  })
})
