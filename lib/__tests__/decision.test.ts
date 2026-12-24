// lib/__tests__/decision.test.ts
import {
  construireSyntheseDecision,
  syntheseDecisionVersHtml,
  syntheseDecisionVersTexte,
} from '../documents/rapports/decision'
import { resoudreProfilRapport } from '../documents/rapports/profilSurveillance'

describe('synthèse décisionnelle du rapport', () => {
  test('priorise les écarts critiques, les PAC en retard et les domaines faibles', () => {
    const synthese = construireSyntheseDecision({
      scoreGlobal: 48,
      niveau: 'eleve',
      tendance: 'baisse',
      checklistTotal: 40,
      tauxConformite: 62,
      ecarts: [
        { niveau_risque: 'critique', statut: 'en_retard', domaine: 'PHY' },
        { niveau_risque: 'eleve', statut: 'ouvert', domaine: 'SLI' },
        { niveau_risque: 'moyen', statut: 'cloture', domaine: 'SGS' },
      ],
      domainesChecklist: [
        { domaine: 'SLI', total: 10, sa: 5, ns: 5, nv: 0, taux: 50 },
        { domaine: 'PHY', total: 10, sa: 7, ns: 3, nv: 0, taux: 70 },
        { domaine: 'SGS', total: 10, sa: 9, ns: 1, nv: 0, taux: 90 },
      ],
      profil: resoudreProfilRapport({ type: 'periodique' }),
    })
    expect(synthese.niveauUrgence).toBe('critique')
    expect(synthese.ecartsCritiques).toBe(1)
    expect(synthese.ecartsEleves).toBe(1)
    expect(synthese.pacEnRetard).toBe(1)
    expect(synthese.domainesPrioritaires).toEqual(['SLI (50 %)', 'PHY (70 %)'])
    expect(synthese.priorites.join(' ')).toContain('écart(s) critique(s)')
    expect(synthese.priorites.join(' ')).toContain("plan(s) d'action corrective en retard")
    expect(synthese.orientations.join(' ')).toContain('niveau de sécurité acceptable')
    expect(synthese.messageCentral).toContain('sécuriser immédiatement')
  })

  test('suivi des écarts sans critique : orientation suivi et performance', () => {
    const synthese = construireSyntheseDecision({
      scoreGlobal: 72,
      tendance: 'stable',
      checklistTotal: 0,
      tauxConformite: 0,
      ecarts: [{ niveau_risque: 'eleve', statut: 'pac_accepte', domaine: 'PHY' }],
      profil: resoudreProfilRapport({ type: 'suivi_ecarts' }),
    })
    expect(synthese.niveauUrgence).toBe('eleve')
    expect(synthese.orientations.join(' ')).toContain('Poursuivre le suivi des écarts')
    expect(synthese.orientations.join(' ')).toContain('performance')
  })

  test('rendu texte et HTML de l’aide à la décision', () => {
    const synthese = construireSyntheseDecision({
      scoreGlobal: 85,
      tendance: 'hausse',
      checklistTotal: 20,
      tauxConformite: 90,
      ecarts: [],
      profil: resoudreProfilRapport({ type: 'periodique' }),
    })
    expect(synthese.niveauUrgence).toBe('faible')
    expect(syntheseDecisionVersTexte(synthese)).toContain('Décision attendue')
    expect(syntheseDecisionVersTexte(synthese)).toContain('niveau de sécurité acceptable')
    const html = syntheseDecisionVersHtml(synthese)
    expect(html).toContain('Aide à la décision')
    expect(html).toContain('Priorités immédiates')
    expect(html).toContain('Orientation performance')
    expect(html).toContain('85/100')
  })
})
