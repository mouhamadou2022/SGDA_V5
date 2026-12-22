// lib/__tests__/certificationExpertsGroupes.test.ts
// Phase 3 certification : experts externes (signataires du rapport final) et
// groupes de vérification (domaines → chef de groupe, coordination).

import {
  expertsExternesDepuisPhases,
  expertsExternesPourSurveillance,
  signatairesRequisRapportEtendus,
  nomSignataireRapport,
  normaliserExpertsExternes,
} from '../certification/expertsExternes'
import {
  normaliserGroupes,
  groupesDepuisPhases,
  groupesPourSurveillance,
  groupesPourPlanning,
  trouverDossierLieGroupes,
  validerGroupes,
  domainesGroupePourUtilisateur,
  construireDelegationsDepuisGroupes,
  membresInternesDesGroupes,
} from '../certification/groupesVerification'

const EXPERTS = [
  { id: 'ext-1', nom: 'Dr Awa Ndiaye', specialite: 'Génie civil', organisme: 'BET X' },
  { id: 'ext-2', nom: 'M. Paul Diop', specialite: 'SSLIA' },
]

const CERT = {
  id: 'cert-1',
  phases_data: {
    instruction: { externe: true, externes: EXPERTS },
    phase3: {
      planning_id: 'p-1',
      surveillance_id: 's-1',
      experts_externes: EXPERTS,
      groupes: [
        { id: 'g1', nom: 'Groupe Infrastructure', chef_id: 'u-chef-g1', membres_ids: ['u-m1'], experts_externes: [EXPERTS[0]], domaines: ['PHY', 'OLS'] },
        { id: 'g2', nom: 'Groupe Opérations', chef_id: 'u-chef-g2', membres_ids: [], experts_externes: [EXPERTS[1]], domaines: ['OPS'] },
      ],
    },
  },
}

describe('experts externes — phase 3 certification', () => {
  test('normalisation et repli sur instruction.externes', () => {
    expect(normaliserExpertsExternes([{ id: '', nom: '  Paul Diop ', specialite: 'SLI' }])[0])
      .toMatchObject({ nom: 'Paul Diop', specialite: 'SLI' })
    expect(expertsExternesDepuisPhases({
      instruction: { externes: EXPERTS },
    })).toHaveLength(2)
    // phase3.experts_externes = [] explicite (suppression volontaire) prime
    expect(expertsExternesDepuisPhases({
      instruction: { externes: EXPERTS },
      phase3: { experts_externes: [] },
    })).toEqual([])
  })

  test('retrouve les experts via surveillance_id ou planning_id', () => {
    expect(expertsExternesPourSurveillance({ id: 's-1' }, [CERT])).toHaveLength(2)
    expect(expertsExternesPourSurveillance({ id: 's-x', planning_id: 'p-1' }, [CERT])).toHaveLength(2)
    expect(expertsExternesPourSurveillance({ id: 's-x' }, [CERT])).toEqual([])
  })

  test('signataires requis = inspecteurs qualifiés + experts externes', () => {
    const inspecteurs = [
      { id: 'f1', user_id: 'u1', type: 'inspecteur_titulaire' },
      { id: 'f2', user_id: 'u2', type: 'cadre_technique' },
    ]
    const utilisateurs = [
      { id: 'u1', role: 'inspector', type_inspecteur: 'inspecteur_titulaire', statut: 'actif' },
      { id: 'u2', role: 'inspector', type_inspecteur: 'cadre_technique', statut: 'actif' },
    ]
    const res = signatairesRequisRapportEtendus({
      surveillance: { id: 's-1', equipe_ids: ['u1', 'u2'], chef_id: 'u1' },
      inspecteurs,
      utilisateurs,
      certifications: [CERT],
    })
    expect(res.internes).toEqual(['u1'])
    expect(res.experts.map(e => e.id)).toEqual(['ext-1', 'ext-2'])
    expect(res.tous).toEqual(['u1', 'ext-1', 'ext-2'])
    expect(nomSignataireRapport('ext-1', utilisateurs, res.experts)).toBe('Dr Awa Ndiaye')
  })
})

describe('groupes de vérification — certification phase 3', () => {
  test('normalisation et lecture depuis le dossier', () => {
    const groupes = groupesDepuisPhases(CERT.phases_data)
    expect(groupes).toHaveLength(2)
    expect(groupes[0]).toMatchObject({ nom: 'Groupe Infrastructure', chef_id: 'u-chef-g1', domaines: ['PHY', 'OLS'] })
    expect(groupes[1].experts_externes[0].nom).toBe('M. Paul Diop')
    expect(normaliserGroupes([{ nom: '', domaines: ['ops', 'OPS'] }])[0].domaines).toEqual(['OPS'])
  })

  test('lecture par surveillance et domaines du groupe pour un membre', () => {
    const groupes = groupesPourSurveillance({ id: 's-1' }, [CERT])
    expect(domainesGroupePourUtilisateur(groupes, 'u-chef-g1')).toEqual(['PHY', 'OLS'])
    expect(domainesGroupePourUtilisateur(groupes, 'u-m1')).toEqual(['PHY', 'OLS'])
    expect(domainesGroupePourUtilisateur(groupes, 'u-inconnu')).toEqual([])
  })

  test('mapping délégation domaine → chef de groupe + membres internes', () => {
    const groupes = groupesPourSurveillance({ id: 's-1' }, [CERT])
    expect(construireDelegationsDepuisGroupes(groupes)).toEqual({
      PHY: 'u-chef-g1', OLS: 'u-chef-g1', OPS: 'u-chef-g2',
    })
    expect(membresInternesDesGroupes(groupes).sort()).toEqual(['u-chef-g1', 'u-chef-g2', 'u-m1'])
  })

  test('validation : chef, domaines et conflits entre groupes', () => {
    expect(validerGroupes(groupesPourSurveillance({ id: 's-1' }, [CERT]))).toEqual([])
    const erreurs = validerGroupes(normaliserGroupes([
      { id: 'g1', nom: 'G1', chef_id: '', domaines: ['OPS'] },
      { id: 'g2', nom: 'G2', chef_id: 'u2', domaines: ['OPS'] },
    ]))
    expect(erreurs.some(e => e.includes('chef de groupe requis'))).toBe(true)
    expect(erreurs.some(e => e.includes('plusieurs groupes'))).toBe(true)
  })

  test('homologation : groupes de la phase 2 et délégations par chef de groupe', () => {
    const HOMO = {
      id: 'hom-1',
      phases_data: {
        phase2: {
          planning_id: 'hp-1',
          surveillance_id: 'hs-1',
          groupes: [
            { id: 'g1', nom: 'Groupe Infrastructure', chef_id: 'u-chef-g1', membres_ids: [], domaines: ['PHY', 'OLS'] },
            { id: 'g2', nom: 'Groupe Opérations', chef_id: 'u-chef-g2', membres_ids: [], domaines: ['OPS'] },
          ],
        },
      },
    }
    const groupes = groupesPourSurveillance({ id: 'hs-1', planning_id: 'hp-1' }, [], [HOMO])
    expect(groupes).toHaveLength(2)
    expect(construireDelegationsDepuisGroupes(groupes)).toEqual({
      PHY: 'u-chef-g1', OLS: 'u-chef-g1', OPS: 'u-chef-g2',
    })
    expect(membresInternesDesGroupes(groupes).sort()).toEqual(['u-chef-g1', 'u-chef-g2'])
    expect(domainesGroupePourUtilisateur(groupes, 'u-chef-g2')).toEqual(['OPS'])
  })

  test('planning et surveillance : groupes directs prioritaires, repli dossier lié', () => {
    const HOMO = {
      id: 'hom-2',
      phases_data: {
        phase2: {
          planning_id: 'hp-2',
          surveillance_id: 'hs-2',
          groupes: [
            { id: 'g1', nom: 'Groupe Infrastructure', chef_id: 'u-chef-g1', membres_ids: [], domaines: ['PHY'] },
          ],
        },
      },
    }
    const lie = trouverDossierLieGroupes({ planningId: 'hp-2' }, [], [HOMO])
    expect(lie?.type).toBe('homologation')
    expect(lie?.phaseKey).toBe('phase2')

    // Repli sur le dossier lié quand le planning/surveillance n'a pas encore de groupes propres
    expect(groupesPourPlanning({ id: 'hp-2' }, [], [HOMO])).toHaveLength(1)
    expect(groupesPourSurveillance({ id: 'hs-2', planning_id: 'hp-2' }, [], [HOMO])).toHaveLength(1)

    // Groupes propres prioritaires
    const groupesPropres = [
      { id: 'gp', nom: 'Groupe propre', chef_id: 'u-chef-p', membres_ids: [], domaines: ['OPS'] },
    ]
    expect(groupesPourPlanning({ id: 'hp-2', groupes: groupesPropres }, [], [HOMO])[0].nom).toBe('Groupe propre')
    expect(groupesPourSurveillance({ id: 'hs-2', planning_id: 'hp-2', groupes: groupesPropres }, [], [HOMO])[0].nom).toBe('Groupe propre')
  })
})
