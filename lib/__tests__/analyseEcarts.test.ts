// lib/__tests__/analyseEcarts.test.ts
// Helpers de l'espace « écarts » de la surveillance : lecture, tri, doublons,
// proposition d'évolution issue du suivi des écarts.

import {
  actionsCoherentesChecklists,
  actionsCoherentesSuivi,
  ancienneteJours,
  cleCriticite,
  comparerEcarts,
  decisionInitialeDepuisChecklists,
  decisionInitialeDepuisSuivi,
  detecterDoublons,
  estClos,
  grouperParDomaine,
  indiceRisque,
  joursRetard,
  libelleDomaine,
  niveauEffectif,
  propositionDepuisChecklists,
  propositionDepuisPac,
  propositionDepuisSuivi,
  rangDomaine,
  rangNiveau,
  recouvrementTextes,
  resultatChecklistPourEcart,
  similariteTextes,
  texteEcart,
  type EcartLike,
} from '../ecarts/analyseEcarts'

const JOUR = 86400000
const MAINTENANT = new Date('2026-12-01T12:00:00.000Z').getTime()

function ecart(partial: Partial<EcartLike> & { id: string }): EcartLike {
  return {
    reference: `REF-${partial.id}`,
    libelle: 'Constat',
    domaine: 'OPS',
    niveau_risque: 'moyen',
    statut: 'pac_attendu',
    created_at: new Date(MAINTENANT - 10 * JOUR).toISOString(),
    ...partial,
  }
}

describe('indiceRisque', () => {
  test('le SGS n’a pas d’indice OACI', () => {
    expect(indiceRisque(ecart({ id: '1', domaine: 'SGS', cellule_risque_oaci: '3C' }))).toBeNull()
  })

  test('cellule valide normalisée en majuscules', () => {
    expect(indiceRisque(ecart({ id: '2', cellule_risque_oaci: '3c' }))).toBe('3C')
  })

  test('reconstruit l’indice depuis probabilité + gravité', () => {
    expect(
      indiceRisque(ecart({ id: '3', probabilite_risque: 2, gravite_risque: 'a' })),
    ).toBe('2A')
  })

  test('null si aucune donnée exploitable', () => {
    expect(indiceRisque(ecart({ id: '4', cellule_risque_oaci: 'invalide' }))).toBeNull()
  })
})

describe('niveauEffectif / criticité', () => {
  test('la cellule OACI prime sur le niveau déclaré', () => {
    expect(niveauEffectif(ecart({ id: '5', cellule_risque_oaci: '4B', niveau_risque: 'faible' }))).toBe(
      'critique',
    )
  })

  test('repli sur le niveau déclaré', () => {
    expect(niveauEffectif(ecart({ id: '6', niveau_risque: 'eleve' }))).toBe('eleve')
  })

  test('4B est plus critique que 3C', () => {
    expect(cleCriticite(ecart({ id: '7', cellule_risque_oaci: '4B' }))).toBeGreaterThan(
      cleCriticite(ecart({ id: '8', cellule_risque_oaci: '3C' })),
    )
  })

  test('rangNiveau ordonne de critique à très faible', () => {
    expect(rangNiveau('critique')).toBeGreaterThan(rangNiveau('eleve'))
    expect(rangNiveau('eleve')).toBeGreaterThan(rangNiveau('moyen'))
    expect(rangNiveau('faible')).toBeGreaterThan(rangNiveau('tres_faible'))
  })
})

describe('grouperParDomaine', () => {
  const ecarts = [
    ecart({ id: 'a', domaine: 'OPS', cellule_risque_oaci: '3C' }),
    ecart({ id: 'b', domaine: 'OPS', cellule_risque_oaci: '4B' }),
    ecart({ id: 'c', domaine: 'PHY', cellule_risque_oaci: '2A' }),
    ecart({ id: 'd', domaine: 'OPS', cellule_risque_oaci: '1A' }),
  ]

  test('respecte l’ordre métier des domaines', () => {
    const groupes = grouperParDomaine(ecarts, MAINTENANT)
    expect(groupes.map(g => g.domaine)).toEqual(['PHY', 'OPS'])
    expect(rangDomaine('PHY')).toBeLessThan(rangDomaine('OPS'))
  })

  test('trie chaque domaine par criticité décroissante', () => {
    const ops = grouperParDomaine(ecarts, MAINTENANT).find(g => g.domaine === 'OPS')
    expect(ops?.ecarts.map(e => e.id)).toEqual(['b', 'a', 'd'])
  })

  test('compte les critiques/élevés du groupe', () => {
    const ops = grouperParDomaine(ecarts, MAINTENANT).find(g => g.domaine === 'OPS')
    expect(ops?.critiques).toBe(1) // 4B uniquement
  })

  test('comparerEcarts départage par référence à criticité égale', () => {
    const a = ecart({ id: 'x', reference: 'A-1', cellule_risque_oaci: '3C' })
    const b = ecart({ id: 'y', reference: 'B-1', cellule_risque_oaci: '3C' })
    expect([b, a].sort(comparerEcarts).map(e => e.reference)).toEqual(['A-1', 'B-1'])
  })
})

describe('ancienneté et retard', () => {
  test('ancienneté en jours depuis la détection', () => {
    expect(ancienneteJours(ecart({ id: '1' }), MAINTENANT)).toBe(10)
  })

  test('retard calculé sur le délai PAC dépassé', () => {
    const e = ecart({ id: '2', delai_pac: new Date(MAINTENANT - 3 * JOUR).toISOString() })
    expect(joursRetard(e, MAINTENANT)).toBe(3)
  })

  test('pas de retard avant échéance ni pour un écart clos', () => {
    expect(
      joursRetard(ecart({ id: '3', delai_pac: new Date(MAINTENANT + JOUR).toISOString() }), MAINTENANT),
    ).toBe(0)
    expect(
      joursRetard(
        ecart({ id: '4', statut: 'cloture', delai_pac: new Date(MAINTENANT - JOUR).toISOString() }),
        MAINTENANT,
      ),
    ).toBe(0)
  })

  test('estClos ne reconnaît que le statut cloture', () => {
    expect(estClos(ecart({ id: '5', statut: 'cloture' }))).toBe(true)
    expect(estClos(ecart({ id: '6', statut: 'pac_accepte' }))).toBe(false)
  })
})

describe('texteEcart', () => {
  test('supprime le HTML résiduel', () => {
    expect(texteEcart('<p>Registre <b>non tenu</b></p>')).toBe('Registre non tenu')
  })

  test('extrait le libellé d’une réponse IA stockée en JSON', () => {
    expect(texteEcart('{"libelle":"Registre non tenu à jour"}')).toBe('Registre non tenu à jour')
  })

  test('chaîne vide conservée', () => {
    expect(texteEcart(undefined)).toBe('')
  })
})

describe('détection de doublons', () => {
  const ancien = ecart({
    id: 'old',
    reference: '2026-GOGG-PERIO-SDT-01',
    libelle:
      'Le registre des tâches déléguées aux autres entités (assistance en escale, maintenance, SSLIA) n’est pas tenu à jour.',
  })

  test('similarité forte sur un constat reformulé', () => {
    const score = similariteTextes(
      ancien.libelle,
      'Le registre des tâches déléguées aux entités (assistance en escale, maintenance) n’est pas tenu à jour.',
    )
    expect(score).toBeGreaterThan(0.5)
  })

  test('similarité nulle sur des constats sans rapport', () => {
    expect(similariteTextes(ancien.libelle, 'Le balisage lumineux de la piste est défaillant.')).toBe(0)
  })

  test('recouvrement élevé quand le constat est reformulé en plus long', () => {
    const r = recouvrementTextes(
      'L’exploitant assure-t-il un suivi des tâches déléguées aux autres entités ou individus ?',
      ancien.libelle,
    )
    expect(r.communs).toBeGreaterThanOrEqual(3)
    expect(r.score).toBeGreaterThanOrEqual(0.4)
  })

  test('detecterDoublons rattache l’item à l’écart le plus proche', () => {
    const items = [
      {
        id: 'QSC01',
        numero: 'QSC01',
        description:
          'L’exploitant assure-t-il un suivi des tâches déléguées aux autres entités ? Le registre des tâches déléguées n’est pas tenu à jour.',
        resultat: 'NS' as const,
      },
      {
        id: 'QSC02',
        numero: 'QSC02',
        description: 'Le balisage lumineux est-il conforme ?',
        resultat: 'NV' as const,
      },
    ]
    const doublons = detecterDoublons([ancien], items)
    expect(doublons).toHaveLength(1)
    expect(doublons[0].itemId).toBe('QSC01')
    expect(doublons[0].ecartReference).toBe('2026-GOGG-PERIO-SDT-01')
  })
})

describe('propositionDepuisSuivi', () => {
  const e = ecart({ id: 'E1', reference: 'R-1', niveau_risque: 'moyen' })

  test('aucune proposition sans évaluation', () => {
    expect(propositionDepuisSuivi(e, [])).toBeNull()
  })

  test('mesure réalisée + conclusion satisfaisante → résolu', () => {
    const p = propositionDepuisSuivi(e, [
      { ecart_id: 'E1', conclusion: 'SA', statut_mesure: 'realisee' },
    ])
    expect(p?.action).toBe('résolu')
    expect(p?.source).toBe('suivi')
  })

  test('mesure en cours + conclusion satisfaisante → amélioré', () => {
    expect(
      propositionDepuisSuivi(e, [{ ecart_id: 'E1', conclusion: 'SA', statut_mesure: 'en_cours' }])?.action,
    ).toBe('amélioré')
  })

  test('conclusion non satisfaisante avec risque résiduel aggravé → aggravé', () => {
    expect(
      propositionDepuisSuivi(e, [
        {
          ecart_id: 'E1',
          conclusion: 'NS',
          statut_mesure: 'realisee',
          risque_initial: 'moyen',
          risque_residuel: 'eleve',
        },
      ])?.action,
    ).toBe('aggravé')
  })

  test('conclusion non satisfaisante sans aggravation → inchangé', () => {
    expect(
      propositionDepuisSuivi(e, [{ ecart_id: 'E1', conclusion: 'NS', statut_mesure: 'aucune' }])?.action,
    ).toBe('inchangé')
  })

  test('conclusion NV → aucune proposition', () => {
    expect(propositionDepuisSuivi(e, [{ ecart_id: 'E1', conclusion: 'NV' }])).toBeNull()
  })

  test('appariement par référence quand ecart_id manque', () => {
    expect(propositionDepuisSuivi(e, [{ reference: 'R-1', conclusion: 'SA', statut_mesure: 'realisee' }])?.action).toBe(
      'résolu',
    )
  })

  test('repli PAC : preuves évaluées → amélioré', () => {
    const p = propositionDepuisSuivi(ecart({ id: 'E2', statut: 'preuves_evaluees' }), [])
    expect(p?.action).toBe('amélioré')
    expect(p?.source).toBe('pac')
  })
})

describe('cohérence réconciliation / suivi des écarts', () => {
  test('actionsCoherentesSuivi filtre selon la conclusion', () => {
    expect(actionsCoherentesSuivi('SA')).toEqual(['amélioré', 'résolu'])
    expect(actionsCoherentesSuivi('NS')).toEqual(['inchangé', 'aggravé'])
    expect(actionsCoherentesSuivi('NV')).toEqual([])
    expect(actionsCoherentesSuivi(undefined)).toBeNull()
  })

  test('SA + mesure réalisée → décision initiale résolu', () => {
    const e = ecart({ id: 'E1', niveau_risque: 'eleve' })
    expect(
      decisionInitialeDepuisSuivi(e, [
        { ecart_id: 'E1', conclusion: 'SA', statut_mesure: 'realisee' },
      ]),
    ).toEqual({ action: 'résolu' })
  })

  test('NS sans aggravation → décision initiale inchangé', () => {
    const e = ecart({ id: 'E1', niveau_risque: 'critique' })
    expect(
      decisionInitialeDepuisSuivi(e, [{ ecart_id: 'E1', conclusion: 'NS', statut_mesure: 'aucune' }]),
    ).toEqual({ action: 'inchangé' })
  })

  test('aggravation avec risque résiduel supérieur → niveau cible repris', () => {
    const e = ecart({ id: 'E1', niveau_risque: 'moyen' })
    expect(
      decisionInitialeDepuisSuivi(e, [
        {
          ecart_id: 'E1',
          conclusion: 'NS',
          statut_mesure: 'aucune',
          risque_initial: 'moyen',
          risque_residuel: 'eleve',
        },
      ]),
    ).toEqual({ action: 'aggravé', nouveauNiveau: 'eleve' })
  })

  test('amélioration sans niveau résiduel cible → pas de pré-remplissage', () => {
    const e = ecart({ id: 'E1', niveau_risque: 'eleve' })
    expect(
      decisionInitialeDepuisSuivi(e, [
        { ecart_id: 'E1', conclusion: 'SA', statut_mesure: 'en_cours' },
      ]),
    ).toBeNull()
  })

  test('amélioration avec risque résiduel inférieur → niveau cible repris', () => {
    const e = ecart({ id: 'E1', niveau_risque: 'eleve' })
    expect(
      decisionInitialeDepuisSuivi(e, [
        {
          ecart_id: 'E1',
          conclusion: 'SA',
          statut_mesure: 'en_cours',
          risque_initial: 'eleve',
          risque_residuel: 'moyen',
        },
      ]),
    ).toEqual({ action: 'amélioré', nouveauNiveau: 'moyen' })
  })

  test('SGS : l’évolution suit la maturité (jamais le niveau de risque)', () => {
    const e = ecart({ id: 'S1', domaine: 'SGS', niveau_risque: 'moyen', niveau_maturite: 'present' })
    const prop = propositionDepuisSuivi(e, [
      {
        ecart_id: 'S1',
        conclusion: 'NS',
        statut_mesure: 'aucune',
        niveau_maturite: 'present',
        niveau_maturite_residuel: 'absent',
      },
    ])
    expect(prop?.action).toBe('aggravé')
    expect(
      decisionInitialeDepuisSuivi(e, [
        {
          ecart_id: 'S1',
          conclusion: 'NS',
          statut_mesure: 'aucune',
          niveau_maturite: 'present',
          niveau_maturite_residuel: 'absent',
        },
      ]),
    ).toEqual({ action: 'aggravé', nouveauNiveau: 'absent' })
  })
})

describe('libelleDomaine', () => {
  test('retourne le libellé métier', () => {
    expect(libelleDomaine('OPS')).toContain('Procédures')
    expect(libelleDomaine('SGS')).toContain('Sécurité')
  })

  test('repli lisible pour un domaine absent', () => {
    expect(libelleDomaine(undefined)).toBe('Sans domaine')
    expect(libelleDomaine('XYZ')).toBe('XYZ')
  })
})

describe('cohérence réconciliation avec la checklist PAC', () => {
  const e = ecart({ id: 'E-PAC', reference: '2026-GOGG-OPS-01', niveau_risque: 'moyen' })

  test('conclusion SA + clôture → résolu', () => {
    const pac = { [e.reference!]: { conclusion: 'SA' as const, suite_donnee: 'cloturer' as const } }
    expect(propositionDepuisPac(e, pac)?.action).toBe('résolu')
    expect(actionsCoherentesChecklists(e, [], pac)).toEqual(['résolu'])
    expect(decisionInitialeDepuisChecklists(e, [], pac)).toEqual({ action: 'résolu' })
    expect(resultatChecklistPourEcart(e, [], pac)?.source).toBe('pac')
  })

  test('conclusion SA + maintenir ouvert → amélioré uniquement', () => {
    const pac = { [e.reference!]: { conclusion: 'SA' as const, suite_donnee: 'maintenir_ouvert' as const } }
    expect(propositionDepuisPac(e, pac)?.action).toBe('amélioré')
    expect(actionsCoherentesChecklists(e, [], pac)).toEqual(['amélioré'])
  })

  test('conclusion NS + suivi renforcé → aggravé uniquement', () => {
    const pac = { [e.reference!]: { conclusion: 'NS' as const, suite_donnee: 'suivi_renforce' as const } }
    expect(propositionDepuisPac(e, pac)?.action).toBe('aggravé')
    expect(actionsCoherentesChecklists(e, [], pac)).toEqual(['aggravé'])
  })

  test('conclusion NS + maintenir ouvert → inchangé uniquement', () => {
    const pac = { [e.reference!]: { conclusion: 'NS' as const, suite_donnee: 'maintenir_ouvert' as const } }
    expect(actionsCoherentesChecklists(e, [], pac)).toEqual(['inchangé'])
  })

  test('aucun résultat de checklist → aucune suite libre', () => {
    expect(resultatChecklistPourEcart(e, [], {})).toBeNull()
    expect(actionsCoherentesChecklists(e, [], {})).toBeNull()
    expect(propositionDepuisChecklists(e, [], {})).toBeNull()
  })

  test('la checklist Suivi des écarts reste prioritaire sur le PAC', () => {
    const pac = { [e.reference!]: { conclusion: 'NS' as const, suite_donnee: 'suivi_renforce' as const } }
    const suivi = [{ ecart_id: 'E-PAC', conclusion: 'SA' as const, statut_mesure: 'realisee' as const }]
    expect(propositionDepuisChecklists(e, suivi, pac)?.source).toBe('suivi')
    expect(actionsCoherentesChecklists(e, suivi, pac)).toEqual(['amélioré', 'résolu'])
  })

  test('SGS : le niveau cible PAC n’écrase jamais la maturité', () => {
    const sgs = ecart({ id: 'S-PAC', domaine: 'SGS', niveau_risque: 'moyen', niveau_maturite: 'present' })
    const pac = { [sgs.reference!]: { conclusion: 'NS' as const, suite_donnee: 'suivi_renforce' as const, niveau_risque_reevalue: 'critique' } }
    expect(decisionInitialeDepuisChecklists(sgs, [], pac)).toBeNull()
  })
})
