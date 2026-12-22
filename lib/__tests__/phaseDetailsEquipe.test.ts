// lib/__tests__/phaseDetailsEquipe.test.ts
// Modale « Voir » phase 3 : date de fin alignée sur la clôture, progression
// dynamique, équipe de certification fixée en phase 1 et propagation, accès
// experts restreints à leur mission.

import {
  dateFinPhase3,
  etapesPhase3,
  statsChecklistHierarchy,
  synthesePhase3,
} from '../certification/phaseDetails'
import {
  equipeDepuisPhases,
  synchroniserPhase3AvecEquipe,
  fusionnerExpertsAvecAcces,
} from '../certification/equipeCertification'
import {
  estExpertTemporaire,
  accesExpertSurveillanceAutorise,
  accesExpertPlanningAutorise,
  filtrerDonneesPerimetreExpert,
} from '../certification/perimetreExpertTemporaire'

describe('phase 3 — date de fin et progression dynamique', () => {
  test('la date de fin coïncide avec la clôture réelle de la phase 3', () => {
    expect(dateFinPhase3(
      { cloture_le: '2026-12-28T10:00:00.000Z', date_fin: '2026-12-22' },
      { date_fin: '2026-12-22T00:00:00.000Z' },
    )).toMatchObject({ source: 'cloture', date: '2026-12-28T10:00:00.000Z' })
  })

  test('avant clôture : date de fin de phase ou de surveillance', () => {
    expect(dateFinPhase3({ date_fin: '2026-12-23' }, { date_fin: '2026-12-22' }))
      .toMatchObject({ source: 'phase', date: '2026-12-23' })
    expect(dateFinPhase3({}, { date_fin: '2026-12-22T00:00:00.000Z' }))
      .toMatchObject({ source: 'surveillance', date: '2026-12-22T00:00:00.000Z' })
    expect(dateFinPhase3({}, {})).toMatchObject({ source: 'aucune', date: '' })
  })

  test('statistiques checklist sur la hiérarchie complète', () => {
    const stats = statsChecklistHierarchy([
      {
        items: [{ resultat: 'SA' }, { resultat: 'NS' }, { resultat: 'NA' }],
        sousDomaines: [{ items: [{ resultat: 'SA' }, { resultat: 'NV' }] }],
      },
    ])
    expect(stats).toMatchObject({ total: 5, sa: 2, ns: 1, nv: 1, na: 1 })
    expect(stats.taux).toBe(50)
  })

  test('étapes progressives : surveillance transmise et conclusion', () => {
    const etapes = etapesPhase3({
      phase3: { planning_id: 'p1', conclusion: 'favorable' },
      surveillance: { statut: 'transmise', lettre_signee_url: 'https://x/lettre.pdf' },
      ecarts: [{ statut: 'pac_accepte' }],
    })
    expect(etapes.find(e => e.id === 'surveillance')?.etat).toBe('fait')
    expect(etapes.find(e => e.id === 'rapport')?.etat).toBe('fait')
    expect(etapes.find(e => e.id === 'transmission')?.etat).toBe('fait')
    expect(etapes.find(e => e.id === 'conclusion')?.etat).toBe('fait')
  })

  test('synthèse déterministe sans IA', () => {
    const texte = synthesePhase3({
      phase3: { date_fin: '2026-12-22' },
      surveillance: { statut: 'en_cours', portee: ['SGS', 'OPS'] },
      stats: { total: 10, sa: 8, ns: 1, nv: 1, na: 0, taux: 80 },
      ecarts: [{ statut: 'pac_attendu' }],
      dateFin: dateFinPhase3({ date_fin: '2026-12-22' }, {}),
    })
    expect(texte).toContain('2 domaine(s)')
    expect(texte).toContain('80 %')
    expect(texte).toContain('1 écart(s)')
  })
})

describe('équipe de certification — phase 1 fixe et modifiable', () => {
  const phases = {
    instruction: {
      chef_id: 'u-chef',
      equipe_ids: ['u-chef', 'u-membre'],
      externes: [
        { id: 'ext-1', nom: 'Dr Awa Ndiaye', specialite: 'Génie civil' },
        { id: 'ext-2', nom: 'M. Paul Diop', specialite: 'SSLIA' },
      ],
    },
    phase3: {
      chef_id: 'ancien-chef',
      equipe_ids: ['ancien'],
      experts_externes: [
        {
          id: 'ext-1',
          nom: 'Dr Awa Ndiaye',
          acces_temporaire: { email: 'expert.a@externe.anacim.sn', code_partiel: 'GOBD-EX-*********', debut_le: '2026-12-22', statut: 'actif', surveillance_id: 's1' },
        },
      ],
      groupes: [{ id: 'g1', nom: 'Groupe 1', chef_id: 'u-chef', membres_ids: [], experts_externes: [{ id: 'ext-1', nom: 'Dr Awa Ndiaye' }], domaines: ['PHY'] }],
    },
  }

  test('l’instruction (phase 1) est la source de l’équipe de phase 3', () => {
    const equipe = equipeDepuisPhases(phases)
    expect(equipe.chef_id).toBe('u-chef')
    expect(equipe.equipe_ids).toEqual(['u-chef', 'u-membre'])
    expect(equipe.experts.map(e => e.id)).toEqual(['ext-1', 'ext-2'])
  })

  test('les accès temporaires des experts sont préservés lors de la synchronisation', () => {
    const equipe = equipeDepuisPhases(phases)
    expect(equipe.experts[0].acces_temporaire?.email).toBe('expert.a@externe.anacim.sn')
    const maj = synchroniserPhase3AvecEquipe(phases as any, equipe)
    expect(maj.phase3.chef_id).toBe('u-chef')
    expect(maj.phase3.groupes[0].experts_externes[0].acces_temporaire?.statut).toBe('actif')
  })

  test('fusion d’une nouvelle équipe conserve les accès des experts déjà ouverts', () => {
    const fusion = fusionnerExpertsAvecAcces(
      [{ id: 'ext-1', nom: 'Dr Awa Ndiaye', specialite: 'Génie civil' }],
      [{ id: 'ext-1', nom: 'Dr Awa Ndiaye', acces_temporaire: { email: 'e@externe.anacim.sn', code_partiel: 'GOBD-EX-*********', debut_le: '2026-12-22', statut: 'actif', surveillance_id: 's1' } }],
    )
    expect(fusion[0].acces_temporaire?.email).toBe('e@externe.anacim.sn')
  })
})

describe('périmètre des experts externes temporaires', () => {
  const expert = { acces_temporaire: { type: 'expert_externe', surveillance_id: 's1' } }
  const admin = { role: 'admin' }

  test('seule la surveillance de la mission est autorisée', () => {
    expect(estExpertTemporaire(expert)).toBe(true)
    expect(estExpertTemporaire(admin)).toBe(false)
    expect(accesExpertSurveillanceAutorise(expert, 's1')).toBe(true)
    expect(accesExpertSurveillanceAutorise(expert, 's2')).toBe(false)
    expect(accesExpertSurveillanceAutorise(admin, 's2')).toBe(true)
  })

  test('le planning de préparation est limité au planning scoped de la mission', () => {
    expect(accesExpertPlanningAutorise(expert, 'p1', [{ id: 'p1' }])).toBe(true)
    expect(accesExpertPlanningAutorise(expert, 'p2', [{ id: 'p1' }])).toBe(false)
    expect(accesExpertPlanningAutorise(admin, 'p2', [{ id: 'p1' }])).toBe(true)
  })

  test('le store de l’expert ne conserve que sa mission', () => {
    const scope = filtrerDonneesPerimetreExpert({
      aerodromes: [{ id: 'a1' }, { id: 'a2' }],
      profilsRisque: [{ aerodrome_id: 'a1' }, { aerodrome_id: 'a2' }],
      surveillances: [{ id: 's1', aerodrome_id: 'a1' }, { id: 's2', aerodrome_id: 'a2' }],
      ecarts: [{ id: 'e1', surveillance_id: 's1' }, { id: 'e2', surveillance_id: 's2' }],
      plannings: [{ id: 'p1', surveillance_id: 's1' }, { id: 'p2', surveillance_id: 's2' }],
      certifications: [{ id: 'c1', phases_data: { phase3: { surveillance_id: 's1' } } }],
      homologations: [],
      delegations: [],
      codesAcces: [{ id: 'code' }],
      kitDocuments: [{ id: 'doc1', nom: 'RAS 14' }],
    }, 's1')
    expect(scope.surveillances.map((s: any) => s.id)).toEqual(['s1'])
    expect(scope.aerodromes.map((a: any) => a.id)).toEqual(['a1'])
    expect(scope.profilsRisque.map((p: any) => p.aerodrome_id)).toEqual(['a1'])
    expect(scope.codesAcces).toEqual([])
    expect(scope.kitDocuments).toEqual([{ id: 'doc1', nom: 'RAS 14' }])
  })
})
