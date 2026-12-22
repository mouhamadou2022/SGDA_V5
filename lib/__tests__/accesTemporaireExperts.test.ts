// lib/__tests__/accesTemporaireExperts.test.ts
// Accès temporaire des experts externes : ouverture au lancement de la
// surveillance de phase 3, clôture à la signature du rapport final, et
// périmètre de données réduit à la mission.

import {
  activerAccesTemporairesExperts,
  cloreAccesTemporairesExperts,
  estAccesTemporaireActif,
  construireDescriptionAccesExpert,
  lireDescriptionAccesExpert,
  genererEmailExpert,
} from '../certification/accesTemporaireExperts'
import type { ExpertExterne } from '../certification/expertsExternes'
import {
  normaliserExpertsExternes,
  expertsExternesDepuisPhases,
} from '../certification/expertsExternes'
import {
  domainesGroupePourUtilisateur,
  normaliserGroupes,
  synchroniserExpertsDansGroupes,
} from '../certification/groupesVerification'
import { filtrerDonneesPerimetreExpert } from '../certification/perimetreExpertTemporaire'

const EXPERTS: ExpertExterne[] = [
  { id: 'ext-1', nom: 'Dr Awa Ndiaye', specialite: 'Génie civil', organisme: 'BET X' },
  { id: 'ext-2', nom: 'M. Paul Diop', specialite: 'SSLIA' },
]

describe('accès temporaire des experts externes — phase 3', () => {
  test('génère un email technique propre et un code masqué sans exposer le secret', () => {
    const email = genererEmailExpert('Dr Awa Ndiaye', 'ext-1-surv-1')
    expect(email).toMatch(/^expert\.dr\.awa\.ndiaye\.[a-z0-9]+@externe\.anacim\.sn$/)
    const { experts, nouveaux } = activerAccesTemporairesExperts(EXPERTS, {
      surveillanceId: 'surv-1',
      certificationId: 'cert-1',
      debutLe: '2026-12-22T10:00:00.000Z',
      codeOaci: 'GOBD',
      codesExistants: [],
      genereCode: (_e, i) => `GOBD-EX-ABCDE234${i}`,
    })
    expect(nouveaux).toHaveLength(2)
    expect(nouveaux[0].code).toBe('GOBD-EX-ABCDE2340')
    expect(experts[0].acces_temporaire).toMatchObject({
      statut: 'actif',
      surveillance_id: 'surv-1',
      certification_id: 'cert-1',
      debut_le: '2026-12-22T10:00:00.000Z',
      code_partiel: 'GOBD-EX-*********',
    })
    // Le code complet n'est jamais dans les métadonnées persistées
    expect(JSON.stringify(experts)).not.toContain('ABCDE2340')
    expect(estAccesTemporaireActif(experts[0].acces_temporaire, '2026-12-22T10:05:00.000Z')).toBe(true)
    // La normalisation conserve l'accès (rechargement depuis phases_data)
    expect(normaliserExpertsExternes(experts)[0].acces_temporaire?.statut).toBe('actif')
  })

  test('idempotent : un second lancement ne régénère pas de code actif', () => {
    const premier = activerAccesTemporairesExperts(EXPERTS, {
      surveillanceId: 'surv-1',
      debutLe: '2026-12-22T10:00:00.000Z',
      genereCode: (_e, i) => `GOBD-EX-ABCDE234${i}`,
    })
    const second = activerAccesTemporairesExperts(premier.experts, {
      surveillanceId: 'surv-1',
      debutLe: '2026-12-23T10:00:00.000Z',
      genereCode: () => 'GOBD-EX-ZZZZZ9999',
    })
    expect(second.nouveaux).toHaveLength(0)
    expect(second.experts[0].acces_temporaire?.email).toBe(premier.experts[0].acces_temporaire?.email)
  })

  test('clôture à la signature du rapport final : statut révoqué, fin posée, idempotent', () => {
    const { experts } = activerAccesTemporairesExperts(EXPERTS, {
      surveillanceId: 'surv-1',
      certificationId: 'cert-1',
      debutLe: '2026-12-22T10:00:00.000Z',
      genereCode: (_e, i) => `GOBD-EX-ABCDE234${i}`,
    })
    const clos = cloreAccesTemporairesExperts(experts, {
      surveillanceId: 'surv-1',
      maintenant: '2026-12-25T15:00:00.000Z',
    })
    expect(clos.revoques).toHaveLength(2)
    expect(clos.revoques[0]).toMatchObject({ expert_id: 'ext-1', surveillance_id: 'surv-1', certification_id: 'cert-1' })
    expect(clos.experts[0].acces_temporaire).toMatchObject({
      statut: 'revoque',
      fin_le: '2026-12-25T15:00:00.000Z',
      motif: 'Rapport final signé',
    })
    expect(estAccesTemporaireActif(clos.experts[0].acces_temporaire, '2026-12-25T15:01:00.000Z')).toBe(false)

    const encore = cloreAccesTemporairesExperts(clos.experts, { maintenant: '2026-12-26T00:00:00.000Z' })
    expect(encore.revoques).toHaveLength(0)
  })

  test('dossier phases_data : repli instruction et conservation des accès', () => {
    const phases = {
      instruction: { externes: EXPERTS },
      phase3: {
        experts_externes: [
          { ...EXPERTS[0], acces_temporaire: { email: 'expert.a@externe.anacim.sn', code_partiel: 'GOBD-EX-*********', debut_le: '2026-12-22T10:00:00.000Z', statut: 'actif', surveillance_id: 'surv-1' } },
        ],
      },
    }
    const experts = expertsExternesDepuisPhases(phases)
    expect(experts).toHaveLength(1)
    expect(experts[0].acces_temporaire?.email).toBe('expert.a@externe.anacim.sn')
  })

  test('description d’accès : aller-retour et rejet des descriptions non expert', () => {
    const desc = construireDescriptionAccesExpert(
      { id: 'ext-1', nom: 'Dr Awa Ndiaye' },
      { surveillanceId: 'surv-1', certificationId: 'cert-1' },
    )
    expect(lireDescriptionAccesExpert(desc)).toEqual({
      type: 'expert_externe',
      expert_id: 'ext-1',
      expert_nom: 'Dr Awa Ndiaye',
      surveillance_id: 'surv-1',
      certification_id: 'cert-1',
    })
    expect(lireDescriptionAccesExpert('Code pour GOBD')).toBeNull()
    expect(lireDescriptionAccesExpert('{"type":"autre"}')).toBeNull()
  })

  test('les groupes reconnaissent l’expert temporaire par son email de mission', () => {
    const { experts } = activerAccesTemporairesExperts(EXPERTS, {
      surveillanceId: 'surv-1',
      debutLe: '2026-12-22T10:00:00.000Z',
      genereCode: (_e, i) => `GOBD-EX-ABCDE234${i}`,
    })
    const groupes = normaliserGroupes([
      { id: 'g1', nom: 'Groupe Infra', chef_id: 'u-chef', membres_ids: ['u-m1'], experts_externes: [EXPERTS[0]], domaines: ['PHY', 'OLS'] },
      { id: 'g2', nom: 'Groupe Ops', chef_id: 'u-chef2', membres_ids: [], experts_externes: [EXPERTS[1]], domaines: ['OPS'] },
    ])
    const groupesMaj = synchroniserExpertsDansGroupes(groupes, experts)
    const email1 = experts[0].acces_temporaire!.email
    expect(domainesGroupePourUtilisateur(groupesMaj, undefined, email1)).toEqual(['PHY', 'OLS'])
    expect(domainesGroupePourUtilisateur(groupesMaj, 'u-m1', undefined)).toEqual(['PHY', 'OLS'])
    expect(domainesGroupePourUtilisateur(groupesMaj, 'u-inconnu', 'inconnu@externe.anacim.sn')).toEqual([])
  })

  test('périmètre de données réduit à la surveillance de mission', () => {
    const data = {
      aerodromes: [{ id: 'a1' }, { id: 'a2' }],
      surveillances: [
        { id: 's1', aerodrome_id: 'a1', planning_id: 'p1' },
        { id: 's2', aerodrome_id: 'a2', planning_id: 'p2' },
      ],
      ecarts: [
        { id: 'e1', surveillance_id: 's1' },
        { id: 'e2', surveillance_id: 's2' },
      ],
      plannings: [
        { id: 'p1', surveillance_id: 's1' },
        { id: 'p2', surveillance_id: 's2' },
      ],
      delegations: [
        { id: 'd1', surveillance_id: 's1' },
        { id: 'd2', surveillance_id: 's2' },
      ],
      certifications: [
        { id: 'c1', phases_data: { phase3: { surveillance_id: 's1', planning_id: 'p1' } } },
        { id: 'c2', phases_data: { phase3: { surveillance_id: 's2', planning_id: 'p2' } } },
      ],
      homologations: [],
      codesAcces: [{ id: 'code1' }],
      dossiers: [{ id: 'dos1' }],
      utilisateurs: [{ id: 'u1' }],
    }
    const scope = filtrerDonneesPerimetreExpert(data, 's1')
    expect(scope.aerodromes).toEqual([{ id: 'a1' }])
    expect(scope.surveillances).toHaveLength(1)
    expect(scope.surveillances[0].id).toBe('s1')
    expect(scope.ecarts.map(e => e.id)).toEqual(['e1'])
    expect(scope.plannings.map(p => p.id)).toEqual(['p1'])
    expect(scope.delegations.map(d => d.id)).toEqual(['d1'])
    expect(scope.certifications.map(c => c.id)).toEqual(['c1'])
    expect(scope.codesAcces).toEqual([])
    expect(scope.dossiers).toEqual([])
    expect(scope.utilisateurs).toEqual([{ id: 'u1' }])
  })
})
