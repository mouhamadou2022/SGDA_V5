// lib/__tests__/signaturesChecklists.test.ts
// Signatures multi-checklists : standard + suivi des écarts + PAC.
// Une surveillance mixte n'est « checklist signée » que quand toutes les
// checklists utilisées (non vides) sont signées ; suivi/PAC sont signés par
// l'inspecteur de continuité s'il est disponible, sinon par le chef/équipe.

import { createStore } from 'zustand/vanilla'
import type { StateCreator } from 'zustand'
import {
  checklistsUtilisees,
  estChecklistSignee,
  estToutesChecklistsSignees,
  resoudreSignataireChecklist,
  signaturesChecklist,
  signatureAutorisee,
  type ContexteSignaturesChecklist,
} from '../workflow/signaturesChecklists'
import { evaluerAvancement } from '../workflow/reglesSignature'
import { createWorkflowSlice, type WorkflowSlice } from '../store/workflowSlice'

jest.mock('../datastore', () => ({
  updateSurveillance: async () => ({ error: null }),
  fetchDelegations: async () => ({ data: [], error: null }),
  createDelegation: async () => ({ error: null }),
  updateDelegation: async () => ({ error: null }),
}))

function isolated<T>(creator: unknown) {
  return createStore<T>()(creator as StateCreator<T, [], [], T>)
}

const UTILISATEURS = [
  { id: 'u-chef', prenom: 'Chef', nom: 'Test', role: 'inspector', type_inspecteur: 'inspecteur_titulaire', statut: 'actif' },
  { id: 'u-délégué', prenom: 'Délégué', nom: 'Test', role: 'inspector', type_inspecteur: 'inspecteur_principal', statut: 'actif' },
  { id: 'u-observateur', prenom: 'Obs', nom: 'Test', role: 'inspector', type_inspecteur: 'inspecteur_stagiaire', statut: 'actif' },
]
const INSPECTEURS = [
  { id: 'f-chef', user_id: 'u-chef', prenom: 'Chef', nom: 'Test', type: 'inspecteur_titulaire', statut: 'en_service' },
  { id: 'f-del', user_id: 'u-délégué', prenom: 'Délégué', nom: 'Test', type: 'inspecteur_principal', statut: 'en_service' },
]

const ECARTS = [
  {
    id: 'e1',
    aerodrome_id: 'a1',
    statut: 'pac_accepte',
    inspecteur_ref_id: 'u-chef',
    evaluation_pac: { evalue_par: 'u-chef', evalue_le: '2026-10-01' },
  },
]

function surveillance(over: Record<string, unknown> = {}) {
  return {
    id: 's1',
    aerodrome_id: 'a1',
    type: 'maintien',
    portee: ['OPS'],
    chef_id: 'u-chef',
    equipe_ids: ['u-chef', 'u-délégué'],
    statut: 'en_cours' as const,
    checklist_hierarchy: [{ id: 'd1', nom: 'OPS', items: [{ id: 'i1' }] }],
    checklist_suivi_ecarts: { items: [{ ecart_id: 'e1', conclusion: 'SA' }] },
    checklist_pac: { items: [{ id: 'p1', resultat: 'SA' }] },
    signatures_checklist: [] as Array<Record<string, unknown>>,
    ...over,
  }
}

const ctx: ContexteSignaturesChecklist = {
  utilisateurs: UTILISATEURS as never,
  inspecteurs: INSPECTEURS as never,
  ecarts: ECARTS as never,
  delegations: [],
}

describe('checklistsUtilisees', () => {
  test('maintien avec les 3 checklists remplies → standard + suivi + pac', () => {
    expect(checklistsUtilisees(surveillance() as never)).toEqual(['standard', 'suivi_ecarts', 'pac'])
  })

  test('les onglets vides sont ignorés', () => {
    const s = surveillance({ checklist_suivi_ecarts: { items: [] }, checklist_pac: { items: [] } })
    expect(checklistsUtilisees(s as never)).toEqual(['standard'])
  })

  test('les écarts actifs imposent les checklists PAC / Suivi dans la signature', () => {
    const s = surveillance({
      type: 'periodique',
      checklist_suivi_ecarts: { items: [] },
      checklist_pac: { items: [] },
    })
    expect(checklistsUtilisees(s as never, [
      { aerodrome_id: 'a1', statut: 'pac_attendu' },
    ] as never)).toEqual(['standard', 'suivi_ecarts'])
    expect(checklistsUtilisees(s as never, [
      { aerodrome_id: 'a1', statut: 'pac_accepte', pac: { actions: [{ date_prevue: '2027-01-10' }] } },
    ] as never)).toEqual(['standard', 'pac'])
    // Écart d'un autre aérodrome : ne pollue pas la surveillance.
    expect(checklistsUtilisees(s as never, [
      { aerodrome_id: 'a2', statut: 'pac_attendu' },
    ] as never)).toEqual(['standard'])
  })

  test('mission dédiée suivi_ecarts → suivi uniquement', () => {
    const s = surveillance({
      type: 'suivi_ecarts',
      checklist_hierarchy: [],
      checklist_pac: { items: [] },
    })
    expect(checklistsUtilisees(s as never)).toEqual(['suivi_ecarts'])
  })

  test('SGS seul → aucune checklist standard/suivi/PAC', () => {
    const s = surveillance({
      type: 'maintien',
      portee: ['SGS'],
      checklist_hierarchy: [],
      checklist_suivi_ecarts: { items: [] },
      checklist_pac: { items: [] },
    })
    expect(checklistsUtilisees(s as never)).toEqual([])
  })
})

describe('signataire attendu suivi/PAC (continuité)', () => {
  test('inspecteur de continuité disponible → signataire requis', () => {
    const attendu = resoudreSignataireChecklist(surveillance() as never, 'suivi_ecarts', ctx)
    expect(attendu.mode).toBe('continuite')
    expect(attendu.requisId).toBe('u-chef')
    expect(signatureAutorisee(attendu, 'u-chef')).toBe(true)
    expect(signatureAutorisee(attendu, 'u-délégué')).toBe(false)
  })

  test('continuité indisponible (congé) → repli équipe qualifiée', () => {
    const inspecteursConge = INSPECTEURS.map(i => ({
      ...i,
      statut: i.user_id === 'u-chef' ? 'en_conge' : 'en_service',
    }))
    const attendu = resoudreSignataireChecklist(surveillance() as never, 'pac', {
      ...ctx,
      inspecteurs: inspecteursConge as never,
    })
    expect(attendu.mode).toBe('equipe')
    expect(attendu.requisId).toBeNull()
    expect(attendu.autorises).toEqual(['u-chef', 'u-délégué'])
    expect(signatureAutorisee(attendu, 'u-délégué')).toBe(true)
    // Observateur jamais autorisé
    expect(attendu.autorises).not.toContain('u-observateur')
  })
})

describe('estChecklistSignee / estToutesChecklistsSignees', () => {
  test('signatures standard historiques sans tag = standard', () => {
    const s = surveillance({
      signatures_checklist: [{ signataire_id: 'u-chef', signataire_nom: 'Chef', date_signature: 't', signature_url: 'u' }],
    })
    expect(signaturesChecklist(s as never, 'standard')).toHaveLength(1)
    expect(signaturesChecklist(s as never, 'suivi_ecarts')).toHaveLength(0)
    expect(estChecklistSignee(s as never, 'standard', ctx)).toBe(true)
    expect(estToutesChecklistsSignees(s as never, ctx)).toBe(false)
  })

  test('les tags sont isolés : signer suivi n’écrase pas standard', () => {
    const s = surveillance({
      signatures_checklist: [
        { signataire_id: 'u-chef', signataire_nom: 'Chef', date_signature: 't1', signature_url: 'u1', checklist: 'standard' },
        { signataire_id: 'u-chef', signataire_nom: 'Chef', date_signature: 't2', signature_url: 'u2', checklist: 'suivi_ecarts' },
      ],
    })
    expect(signaturesChecklist(s as never, 'standard')).toHaveLength(1)
    expect(signaturesChecklist(s as never, 'suivi_ecarts')).toHaveLength(1)
    expect(estChecklistSignee(s as never, 'pac', ctx)).toBe(false)
  })
})

describe('evaluerAvancement multi-checklists', () => {
  const base = {
    statut: 'en_cours' as const,
    portee: ['OPS'],
    delegatedIds: [],
    signatures: [{ signataire_id: 'u-chef', signataire_nom: 'Chef', date_signature: 't', signature_url: 'u' }],
    marqueSgs: false,
    utiliseStandard: true,
    utiliseSuivi: true,
    utilisePac: true,
    signataireSuiviRequis: 'u-chef',
    signatairePacRequis: 'u-chef',
  }

  test('bloqué tant que suivi et PAC ne sont pas signés', () => {
    expect(evaluerAvancement(base)).toMatchObject({
      peutAvancer: false,
      raison: expect.stringContaining('Suivi des écarts'),
    })
    expect(evaluerAvancement({
      ...base,
      signaturesSuivi: [{ signataire_id: 'u-chef', signataire_nom: 'Chef', date_signature: 't', signature_url: 'u' }],
    })).toMatchObject({
      peutAvancer: false,
      raison: expect.stringContaining('Mise en œuvre PAC'),
    })
  })

  test('avance quand les 3 checklists utilisées sont signées', () => {
    const sig = [{ signataire_id: 'u-chef', signataire_nom: 'Chef', date_signature: 't', signature_url: 'u' }]
    expect(evaluerAvancement({
      ...base,
      signaturesSuivi: sig,
      signaturesPac: sig,
    }).peutAvancer).toBe(true)
  })
})

describe('store signerChecklistSurveillance — scénario mixte', () => {
  test('standard + suivi + PAC requièrent les 3 signatures avant checklist_signee', async () => {
    type EtatTest = WorkflowSlice & { surveillances: Array<Record<string, unknown>> }
    const s = isolated<EtatTest>(createWorkflowSlice as unknown)
    const appliquer = async (id: string, data: Record<string, unknown>) => {
      s.setState(st => ({
        surveillances: st.surveillances.map((x: Record<string, unknown>) => x.id === id ? { ...x, ...data } : x),
      }) as never)
    }
    s.setState({
      surveillances: [surveillance()],
      utilisateurs: UTILISATEURS,
      inspecteurs: INSPECTEURS,
      ecarts: ECARTS,
      ecartsRedaction: [],
      delegations: [],
      getDelegationsBySurveillance: () => [],
      updateDelegation: () => {},
      updateSurveillance: appliquer,
      updateAerodrome: async () => {},
      checker: undefined,
      getChecklistItemsFromHierarchy: () => [{ id: 'i1', resultat: 'SA' }],
      calculerProgression: () => 100,
      addNotification: () => {},
      user: { id: 'u-chef' },
    } as never)

    const opts = {
      signataire_id: 'u-chef',
      signataire_nom: 'Chef Test',
      signature_url: 'data:image/png;base64,x',
    }
    const rStd = await s.getState().signerChecklistSurveillance('s1', { ...opts, checklist: 'standard', score_global: 90 })
    expect(rStd.ok).toBe(true)
    expect(rStd.avancee).toBe(false)
    expect(s.getState().surveillances[0].statut).toBe('en_cours')

    // Un autre inspecteur ne peut pas signer le suivi si la continuité est disponible.
    const rRefus = await s.getState().signerChecklistSurveillance('s1', {
      signataire_id: 'u-délégué', signataire_nom: 'Délégué Test', signature_url: 'x', checklist: 'suivi_ecarts',
    })
    expect(rRefus.ok).toBe(false)
    expect(rRefus.raison).toMatch(/continuité|réservée/i)

    const rSuivi = await s.getState().signerChecklistSurveillance('s1', { ...opts, checklist: 'suivi_ecarts' })
    expect(rSuivi.ok).toBe(true)
    expect(rSuivi.avancee).toBe(false)
    expect(s.getState().surveillances[0].statut).toBe('en_cours')

    const rPac = await s.getState().signerChecklistSurveillance('s1', { ...opts, checklist: 'pac' })
    expect(rPac.ok).toBe(true)
    expect(rPac.avancee).toBe(true)
    const final = s.getState().surveillances[0] as {
      statut: string
      signatures_checklist?: Array<{ checklist?: string }>
    }
    // 3 signatures du même signataire, une par checklist, sans écrasement.
    expect(final.signatures_checklist).toHaveLength(3)
    expect(final.signatures_checklist?.map(x => x.checklist).sort()).toEqual(['pac', 'standard', 'suivi_ecarts'])
    expect(['checklist_signee', 'ecarts_signes']).toContain(final.statut)
  })
})
