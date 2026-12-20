// lib/__tests__/suggestionsAerorisq.test.ts
// Briques des suggestions AERORISQ : anti-doublon, fenêtres libres,
// équipe proposée (inspecteurs + chef habilité), confiance normalisée.

import {
  aDejaSuggestionEnAttente,
  aUneActiviteEnCours,
  chevauchementDates,
  dedoublonnerSuggestionsIa,
  estSuggestionEncorePertinente,
  estSuggestionSimilaire,
  intervallesOccupes,
  pourcentageConfiance,
  prochaineFenetreLibre,
  proposerEquipeSuggestion,
  determinerInspecteurContinuiteSuivi,
} from '../planning/suggestionsAerorisq'

const planning = (over: Record<string, unknown> = {}) => ({
  id: 'p1',
  aerodrome_id: 'a1',
  type: 'periodique',
  date_debut: '2026-12-20T09:00:00.000Z',
  date_fin: '2026-12-22T09:00:00.000Z',
  portee: ['SGS'],
  equipe_ids: [],
  chef_id: '',
  statut: 'planifiee',
  priorite: 'moyenne',
  objectifs: '',
  est_proposition: false,
  annee_cible: 2026,
  created_at: '',
  updated_at: '',
  ...over,
}) as any

const surveillance = (over: Record<string, unknown> = {}) => ({
  id: 's1',
  aerodrome_id: 'a1',
  type: 'periodique',
  date_debut: '2026-12-20T09:00:00.000Z',
  date_fin: '2026-12-22T09:00:00.000Z',
  portee: ['SGS'],
  equipe_ids: [],
  chef_id: '',
  statut: 'en_cours',
  progression: 0,
  ...over,
}) as any

const suggestion = (over: Record<string, unknown> = {}) => ({
  id: 'sug-1',
  aerodrome_id: 'a1',
  type: 'maintien',
  portee: ['SGS'],
  date_debut: '2026-12-19T09:00:00.000Z',
  date_fin: '2026-12-21T09:00:00.000Z',
  equipe_ids: [],
  chef_id: '',
  priorite: 'haute',
  objectifs: '',
  raison: '',
  confiance: 75,
  source: 'sgs_faible',
  created_at: '2026-12-19T00:00:00.000Z',
  ...over,
}) as any

describe('suggestionsAerorisq — dates et chevauchements', () => {
  it('détecte le chevauchement (bornes incluses) et ignore les dates invalides', () => {
    expect(chevauchementDates('2026-12-20', '2026-12-22', '2026-12-22', '2026-12-24')).toBe(true)
    expect(chevauchementDates('2026-12-20', '2026-12-22', '2026-12-23', '2026-12-24')).toBe(false)
    expect(chevauchementDates('', '2026-12-22', '2026-12-20', '2026-12-22')).toBe(false)
  })

  it('collecte plannings, surveillances et suggestions en ignorant annulés/supprimés', () => {
    const iv = intervallesOccupes(
      'a1',
      [
        planning(),
        planning({ id: 'p2', statut: 'annulee' }),
        planning({ id: 'p3', deleted_at: '2026-01-01' }),
        planning({ id: 'p4', est_proposition: true }),
        planning({ id: 'p5', aerodrome_id: 'a2' }),
      ],
      [
        surveillance(),
        surveillance({ id: 's2', statut: 'archivee' }),
        surveillance({ id: 's3', statut: 'annulee' }),
      ],
      [suggestion({ id: 'sug-ignore' })],
      'sug-ignore',
    )
    // p1 + surveillance en cours + archivée (déjà exécutée) ; suggestion ignorée
    expect(iv).toHaveLength(3)
    expect(iv.map(x => x.origine).sort()).toEqual(['planning', 'surveillance', 'surveillance'])
  })

  it('décale la fenêtre pour éviter toute mission existante (planifiée, en cours, exécutée)', () => {
    const fenetre = prochaineFenetreLibre({
      aerodromeId: 'a1',
      debutSouhaite: '2026-12-20T09:00:00.000Z',
      dureeJours: 2,
      plannings: [planning()],
      surveillances: [surveillance({ id: 's2', statut: 'rapport_signe', date_debut: '2026-12-23T09:00:00.000Z', date_fin: '2026-12-24T09:00:00.000Z' })],
    })
    expect(fenetre).not.toBeNull()
    // p1 occupe 20→22, la surveillance exécutée 23→24 : départ au 25
    expect(fenetre!.date_debut.slice(0, 10)).toBe('2026-12-25')
  })

  it('retourne null si aucun créneau libre après le nombre max d’essais', () => {
    const fenetre = prochaineFenetreLibre({
      aerodromeId: 'a1',
      debutSouhaite: '2026-12-20T09:00:00.000Z',
      dureeJours: 2,
      plannings: [planning({ date_fin: '2027-12-31T09:00:00.000Z' })],
      maxEssais: 1,
    })
    expect(fenetre).toBeNull()
  })

  it('détecte une activité planifiée ou en cours mais pas terminée/archivée', () => {
    expect(aUneActiviteEnCours('a1', [planning({ statut: 'planifiee' })], [])).toBe(true)
    expect(aUneActiviteEnCours('a1', [], [surveillance({ statut: 'checklist_signee' })])).toBe(true)
    expect(aUneActiviteEnCours('a1', [planning({ statut: 'realisee' })], [surveillance({ statut: 'archivee' })])).toBe(false)
    expect(aUneActiviteEnCours('a2', [planning()], [surveillance()])).toBe(false)
  })
})

describe('suggestionsAerorisq — anti-doublon et pertinence', () => {
  it('ne conserve qu’une suggestion par aérodrome (la plus prioritaire / fiable)', () => {
    const uniques = dedoublonnerSuggestionsIa([
      suggestion({ id: 's1', aerodrome_id: 'a1', priorite: 'moyenne', confiance: 90 }),
      suggestion({ id: 's2', aerodrome_id: 'a1', priorite: 'haute', confiance: 75, source: 'risque_critique', type: 'audit_complet' }),
      suggestion({ id: 's3', aerodrome_id: 'a2', priorite: 'haute', confiance: 80 }),
      suggestion({ id: 's4', aerodrome_id: 'a1', priorite: 'haute', confiance: 0.95, source: 'sgs_absent' }),
    ])
    expect(uniques).toHaveLength(2)
    const a1 = uniques.find(s => s.aerodrome_id === 'a1')
    expect(a1?.id).toBe('s4') // haute priorité + confiance normalisée 95 %
    expect(uniques.find(s => s.aerodrome_id === 'a2')?.id).toBe('s3')
  })

  it('détecte doublon strict/similaire et suggestion en attente', () => {
    const a = suggestion()
    expect(estSuggestionSimilaire(a, suggestion({ id: 'b' }))).toBe(true)
    expect(estSuggestionSimilaire(a, suggestion({ id: 'c', date_debut: '2027-01-10', date_fin: '2027-01-12' }))).toBe(false)
    expect(aDejaSuggestionEnAttente([a], 'a1')).toBe(true)
    expect(aDejaSuggestionEnAttente([a], 'a2')).toBe(false)
  })

  it('écarte une suggestion sans équipe/chef ou qui chevauche une mission existante', () => {
    expect(estSuggestionEncorePertinente(suggestion({ equipe_ids: [], chef_id: '' }), [], [])).toBe(false)
    expect(estSuggestionEncorePertinente(suggestion({ equipe_ids: ['u1'], chef_id: '' }), [], [])).toBe(false)
    expect(estSuggestionEncorePertinente(suggestion({ equipe_ids: ['u1', 'u2'], chef_id: 'u3' }), [], [])).toBe(false)
    const valide = suggestion({ equipe_ids: ['u1', 'u2'], chef_id: 'u1', date_debut: '2027-01-10', date_fin: '2027-01-12' })
    expect(estSuggestionEncorePertinente(valide, [], [])).toBe(true)
    expect(estSuggestionEncorePertinente(valide, [planning({ date_debut: '2027-01-11', date_fin: '2027-01-13' })], [])).toBe(false)
  })

  it('normalise la confiance (0-1 ou 0-100)', () => {
    expect(pourcentageConfiance(0.75)).toBe(75)
    expect(pourcentageConfiance(85)).toBe(85)
    expect(pourcentageConfiance(1)).toBe(100)
    expect(pourcentageConfiance(undefined)).toBe(0)
    expect(pourcentageConfiance(250)).toBe(100)
  })
})

describe('suggestionsAerorisq — équipe proposée', () => {
  const inspecteurs = [
    { id: 'f1', user_id: 'u-chef', type: 'inspecteur_principal', prenom: 'A', nom: 'Chef', email: 'a@x' },
    { id: 'f2', user_id: 'u-tit', type: 'inspecteur_titulaire', prenom: 'B', nom: 'Tit', email: 'b@x' },
    { id: 'f3', user_id: 'u-sta', type: 'inspecteur_stagiaire', prenom: 'C', nom: 'Sta', email: 'c@x' },
  ] as any
  const utilisateurs = [
    { id: 'u-chef', role: 'inspector', statut: 'actif', prenom: 'A', nom: 'Chef', email: 'a@x', specialites: ['EXPL'], competences: [{ domaine: 'SGS', niveau: 3 }] },
    { id: 'u-tit', role: 'inspector', statut: 'actif', prenom: 'B', nom: 'Tit', email: 'b@x', specialites: ['SLI_RA'], competences: [{ domaine: 'SLI', niveau: 3 }] },
    { id: 'u-sta', role: 'inspector', statut: 'actif', prenom: 'C', nom: 'Sta', email: 'c@x', specialites: ['GC'], competences: [{ domaine: 'PHY', niveau: 2 }] },
  ] as any

  it('propose des inspecteurs et un chef titulaire/principal (jamais un stagiaire)', () => {
    const eq = proposerEquipeSuggestion({
      utilisateurs, inspecteurs, plannings: [], formations: [],
      portee: ['SGS', 'SLI', 'PHY'], priorite: 'haute',
    })
    expect(eq.equipe_ids.length).toBeGreaterThanOrEqual(2)
    expect(['u-chef', 'u-tit']).toContain(eq.chef_id)
    expect(eq.chef_id).not.toBe('u-sta')
    expect(eq.equipe_ids).toContain(eq.chef_id)
    expect(eq.justification).toMatch(/Équipe proposée/)
  })

  it('refuse une équipe s’il n’existe aucun chef habilité ou aucun inspecteur actif', () => {
    const sansChef = proposerEquipeSuggestion({
      utilisateurs: [utilisateurs[2]], inspecteurs: [inspecteurs[2]], plannings: [], formations: [],
      portee: ['SGS'], priorite: 'haute',
    })
    expect(sansChef.chef_id).toBe('')
    expect(sansChef.equipe_ids).toEqual([])

    const sansInspecteur = proposerEquipeSuggestion({
      utilisateurs: [], inspecteurs: [], plannings: [], formations: [],
      portee: ['SGS'], priorite: 'haute',
    })
    expect(sansInspecteur.chef_id).toBe('')
    expect(sansInspecteur.equipe_ids).toEqual([])
  })

  it('continuité : l’évaluateur des PAC des écarts actifs est proposé chef s’il est disponible', () => {
    const ecarts = [
      { aerodrome_id: 'a1', statut: 'pac_accepte', evaluation_pac: { evalue_par: 'u-tit', evalue_le: '2026-10-08' } },
      { aerodrome_id: 'a1', statut: 'pac_refuse', evaluation_pac: { evalue_par: 'u-tit', evalue_le: '2026-10-09' } },
      { aerodrome_id: 'a1', statut: 'cloture', evaluation_pac: { evalue_par: 'u-chef', evalue_le: '2026-10-10' } },
    ]
    const continuite = determinerInspecteurContinuiteSuivi({
      aerodromeId: 'a1', ecarts, utilisateurs, inspecteurs,
    })
    expect(continuite).toMatchObject({ userId: 'u-tit', nbEcarts: 2, disponible: true })
    const eq = proposerEquipeSuggestion({
      utilisateurs, inspecteurs, plannings: [], formations: [],
      portee: ['SLI', 'SGS'], priorite: 'haute', aerodromeId: 'a1', ecarts,
    })
    expect(eq.chef_id).toBe('u-tit')
    expect(eq.equipe_ids).toContain('u-tit')
    expect(eq.justification).toMatch(/Continuité du suivi/)
  })

  it('continuité : évaluateur en congé → indisponible, l’optimiseur classique reprend la main', () => {
    const inspecteursConge = inspecteurs.map((i: any) =>
      i.user_id === 'u-tit' ? { ...i, statut: 'en_conge' } : { ...i, statut: 'en_service' }
    )
    const ecarts = [
      { aerodrome_id: 'a1', statut: 'pac_accepte', evaluation_pac: { evalue_par: 'u-tit', evalue_le: '2026-10-08' } },
    ]
    const continuite = determinerInspecteurContinuiteSuivi({
      aerodromeId: 'a1', ecarts, utilisateurs, inspecteurs: inspecteursConge,
    })
    expect(continuite).toMatchObject({ userId: 'u-tit', disponible: false })
    expect(continuite?.raison).toMatch(/conge|en congé/i)
    const eq = proposerEquipeSuggestion({
      utilisateurs, inspecteurs: inspecteursConge, plannings: [], formations: [],
      portee: ['SGS'], priorite: 'haute', aerodromeId: 'a1', ecarts,
    })
    expect(eq.chef_id).toBe('u-chef')
    expect(eq.justification).not.toMatch(/Continuité du suivi/)
  })
})
