import {
  diagnostiquerItemPac,
  diagnostiquerItemSuivi,
  proposerCellulePourNiveau,
  proposerRisqueResiduelPac,
} from '../checklists/reglesEvaluation'

const criteresPacComplets = {
  realisation: true,
  conformitePAC: true,
  efficacite: true,
  perennite: true,
  preuves: true,
  effetsSecondaires: true,
}

const criteresSuiviComplets = {
  defenses_existantes: { valeur: true },
  facteurs_aggravants: { valeur: false },
  recurrence: { valeur: false },
  impact_operationnel: { valeur: true },
  delai_correction: { valeur: true },
}

describe('règles PAC', () => {
  test('réalisé exige preuve, observation et tous les critères', () => {
    const d = diagnostiquerItemPac({ resultat: 'SA' })
    expect(d.observationManquante).toBe(true)
    expect(d.preuveManquante).toBe(true)
    expect(d.criteresManquants).toHaveLength(6)

    const ok = diagnostiquerItemPac({
      resultat: 'SA',
      observation: 'Preuve vérifiée sur site',
      preuves: [{ id: 'p1', nom: 'PV.pdf' }],
      evaluation_action: criteresPacComplets,
    })
    expect(ok.messages).toEqual([])
  })

  test('non réalisé exige seulement une observation', () => {
    const d = diagnostiquerItemPac({ resultat: 'NS' })
    expect(d.observationManquante).toBe(true)
    expect(d.preuveManquante).toBe(false)
    expect(d.criteresManquants).toEqual([])
  })

  test('proposition de risque résiduel selon état et score', () => {
    expect(proposerRisqueResiduelPac({ niveauInitial: 'eleve', resultat: 'SA', scoreCriteres: 83 }))
      .toMatchObject({ niveau: 'faible', cellule: '2D' })
    expect(proposerRisqueResiduelPac({ niveauInitial: 'eleve', resultat: 'NV', scoreCriteres: 80 }))
      .toMatchObject({ niveau: 'moyen', cellule: '3C' })
    expect(proposerRisqueResiduelPac({ niveauInitial: 'eleve', resultat: 'NS', scoreCriteres: 100 }))
      .toMatchObject({ niveau: 'eleve', cellule: '4C' })
  })

  test('indice OACI proposé cohérent avec le niveau', () => {
    expect(proposerCellulePourNiveau('faible')).toBe('2D')
    expect(proposerCellulePourNiveau('critique')).toBe('5A')
  })
})

describe('règles Suivi des écarts', () => {
  test('mesure réalisée exige preuve, observation et critères', () => {
    const d = diagnostiquerItemSuivi({ statut_mesure: 'realisee' })
    expect(d.observationManquante).toBe(true)
    expect(d.preuveManquante).toBe(true)
    expect(d.criteresManquants).toHaveLength(5)

    const ok = diagnostiquerItemSuivi({
      statut_mesure: 'realisee',
      commentaire: 'Vérifié',
      preuves: [{ id: 'p1', nom: 'photo.jpg' }],
      criticite: criteresSuiviComplets,
    })
    expect(ok.messages).toEqual([])
  })

  test('conclusion SA exige preuve et critères', () => {
    const d = diagnostiquerItemSuivi({ conclusion: 'SA' })
    expect(d.preuveManquante).toBe(true)
    expect(d.criteresManquants).toHaveLength(5)
  })
})
