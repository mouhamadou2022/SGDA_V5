// lib/__tests__/signaturesEcarts.test.ts
// Complétude de la signature des écarts standard (tous les délégués + chef)
// et comptage des items traités dans le périmètre affiché.

import {
  ecartsStandardSignes,
  signatairesRequisEcartsStandard,
  type ContexteSignaturesEcarts,
  type SurveillanceEcartsLike,
} from '../workflow/signaturesEcarts'
import { compterItemsTraites } from '../../components/modules/surveillance/ecartsRedactionUtils'

const UTILISATEURS = [
  { id: 'u-chef', type_inspecteur: 'inspecteur_titulaire', role: 'inspector', statut: 'actif' },
  { id: 'u-oumar', type_inspecteur: 'inspecteur_titulaire', role: 'inspector', statut: 'actif' },
  { id: 'u-alioune', type_inspecteur: 'inspecteur_principal', role: 'inspector', statut: 'actif' },
  { id: 'u-observateur', type_inspecteur: 'inspecteur_stagiaire', role: 'inspector', statut: 'actif' },
]
const INSPECTEURS = [
  { id: 'f-chef', user_id: 'u-chef', type: 'inspecteur_titulaire', statut: 'en_service' },
  { id: 'f-oumar', user_id: 'u-oumar', type: 'inspecteur_titulaire', statut: 'en_service' },
  { id: 'f-alioune', user_id: 'u-alioune', type: 'inspecteur_principal', statut: 'en_service' },
  { id: 'f-obs', user_id: 'u-observateur', type: 'inspecteur_stagiaire', statut: 'en_service' },
]
const SURV: SurveillanceEcartsLike = {
  id: 's1',
  chef_id: 'u-chef',
  planning_id: 'p1',
  signatures_ecarts: [],
}
const CTX: ContexteSignaturesEcarts = {
  utilisateurs: UTILISATEURS,
  inspecteurs: INSPECTEURS,
  delegations: [
    { surveillance_id: 's1', domaine: 'OPS', assigne_a: 'u-chef' },
    { surveillance_id: 's1', domaine: 'PHY', assigne_a: 'u-oumar' },
    { surveillance_id: 's1', domaine: 'SLI', assigne_a: 'u-alioune' },
    { surveillance_id: 's1', domaine: 'SGS', assigne_a: 'u-observateur' },
  ],
  plannings: [
    {
      id: 'p1',
      delegations: { OPS: 'u-chef', PHY: 'u-oumar', SLI: 'u-alioune', SGS: 'u-observateur' },
    },
  ],
}

describe('écarts standard — complétude de signature', () => {
  test('une signature partielle ne suffit pas (régression redirection SGS)', () => {
    expect(signatairesRequisEcartsStandard(SURV, CTX).sort()).toEqual([
      'u-alioune',
      'u-chef',
      'u-oumar',
    ])
    expect(
      ecartsStandardSignes(
        { ...SURV, signatures_ecarts: [{ signataire_id: 'u-oumar' }] },
        CTX,
      ),
    ).toBe(false)
    expect(
      ecartsStandardSignes(
        { ...SURV, signatures_ecarts: [{ signataire_id: 'u-oumar' }, { signataire_id: 'u-chef' }] },
        CTX,
      ),
    ).toBe(false)
  })

  test('tous les délégués qualifiés + chef signés → écarts standard signés', () => {
    const signatures = ['u-oumar', 'u-chef', 'u-alioune'].map(signataire_id => ({ signataire_id }))
    expect(ecartsStandardSignes({ ...SURV, signatures_ecarts: signatures }, CTX)).toBe(true)
  })

  test('observateur jamais requis et sa signature seule ne suffit pas', () => {
    expect(signatairesRequisEcartsStandard(SURV, CTX)).not.toContain('u-observateur')
    expect(
      ecartsStandardSignes(
        { ...SURV, signatures_ecarts: [{ signataire_id: 'u-observateur' }] },
        CTX,
      ),
    ).toBe(false)
    // S'il est le seul délégué hors SGS (ex. SGS observateur), il ne compte pas.
    const ctxObs: ContexteSignaturesEcarts = {
      ...CTX,
      delegations: [{ surveillance_id: 's1', domaine: 'OPS', assigne_a: 'u-observateur' }],
      plannings: [],
    }
    expect(signatairesRequisEcartsStandard(SURV, ctxObs)).toEqual(['u-chef'])
    expect(
      ecartsStandardSignes({ ...SURV, signatures_ecarts: [{ signataire_id: 'u-chef' }] }, ctxObs),
    ).toBe(true)
  })

  test('sans délégation, une signature suffit', () => {
    const ctxVide: ContexteSignaturesEcarts = { utilisateurs: UTILISATEURS, inspecteurs: INSPECTEURS, delegations: [], plannings: [] }
    expect(ecartsStandardSignes(SURV, ctxVide)).toBe(false)
    expect(
      ecartsStandardSignes({ ...SURV, signatures_ecarts: [{ signataire_id: 'u-chef' }] }, ctxVide),
    ).toBe(true)
  })
})

describe('comptage des items traités par périmètre', () => {
  test('ignore les écarts d’un autre domaine hors périmètre', () => {
    const items = [{ id: 'QSC01' }]
    const ecarts = [{ item_ids: ['QSC67'] }]
    expect(compterItemsTraites(items, ecarts)).toBe(0)
  })

  test('compte sans dépasser le total et déduplique les items', () => {
    const items = [{ id: 'QSC01' }, { id: 'QSC67' }]
    const ecarts = [
      { item_ids: ['QSC01', 'QSC67'] },
      { item_ids: ['QSC01'] },
      { item_ids: ['QSC_INCONNU'] },
    ]
    expect(compterItemsTraites(items, ecarts)).toBe(2)
  })
})
