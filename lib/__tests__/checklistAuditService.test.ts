// lib/__tests__/checklistAuditService.test.ts
// Lot 4 — Persistance des décisions et application versionnée des propositions.

import type { ChecklistTemplate } from '../store'
import type { DomaineChecklist } from '../store/checklistSlice'
import type { PropositionAudit } from '../auditChecklistConformite'
import {
  appliquerPropositionsAcceptees,
  chargerDecisionsAudit,
  enregistrerDecisionAudit,
  enregistrerPropositionsAudit,
} from '../services/checklistAuditService'
import * as datastore from '../datastore'

jest.mock('@/lib/supabase', () => ({
  supabase: {
    auth: {
      getUser: jest.fn().mockResolvedValue({ data: { user: { id: 'auth-u1' } } }),
    },
  },
}))

jest.mock('@/lib/store', () => ({
  useAppStore: {
    getState: () => ({
      user: { id: 'u1', prenom: 'Ada', nom: 'Lovelace' },
      setMasterChecklist: jest.fn(),
    }),
  },
}))

jest.mock('@/lib/datastore', () => ({
  findChecklistTemplatesByTheme: jest.fn(),
  importChecklistTemplate: jest.fn(),
  updateChecklistTemplate: jest.fn(),
  listerDecisionsAuditChecklist: jest.fn(),
  enregistrerPropositionsAuditChecklist: jest.fn(),
  enregistrerDecisionAuditChecklist: jest.fn(),
  marquerDecisionAuditAppliquee: jest.fn(),
}))

const mockFindTheme = datastore.findChecklistTemplatesByTheme as jest.Mock
const mockImport = datastore.importChecklistTemplate as jest.Mock
const mockUpdate = datastore.updateChecklistTemplate as jest.Mock
const mockLister = datastore.listerDecisionsAuditChecklist as jest.Mock
const mockUpsertProps = datastore.enregistrerPropositionsAuditChecklist as jest.Mock
const mockUpsertDecision = datastore.enregistrerDecisionAuditChecklist as jest.Mock
const mockMarquer = datastore.marquerDecisionAuditAppliquee as jest.Mock

function proposition(overrides: Partial<PropositionAudit> = {}): PropositionAudit {
  return {
    id: 'prop_0123456789abcdef',
    empreinte: 'abcdef0123456789',
    templateId: 'QSC_QSC_TEST',
    itemId: 'i1',
    itemNumero: '1',
    domaine: 'OPS',
    champ: 'reference_reglementaire',
    avant: 'RAS 14 Volume I § 5.2.10.5',
    apres: 'RAS 14 Volume I § 5.2.10.6',
    type: 'remplacer_reference',
    typeConstat: 'reference_perimee',
    gravite: 'critique',
    motif: 'Référence périmée',
    source: { document: 'ras:14:vol1', date_fin: '2026-11-26' },
    origine: 'regle',
    cible: 'ref:paragraphe:5.2.10.5',
    ...overrides,
  }
}

function hierarchieSource(): DomaineChecklist[] {
  return [
    {
      id: 'dom-1',
      nom: 'OPS',
      description: '',
      items: [
        {
          id: 'i1',
          surveillance_id: '',
          type_checklist: 'standard',
          categorie: '',
          reference_ras14: '',
          description: '',
          directive_preuve: '',
          domaine: '',
          ordre: 0,
          last_modified: '',
          modified_by: '',
          numero: '1',
          point_verification: 'Vérifier les dimensions publiées et consigner les preuves.',
          reference_reglementaire: 'RAS 14 Volume I § 5.2.10.5',
          directive_sa: 'Satisfaisant.',
          directive_ns: 'Non satisfaisant.',
        },
      ],
      sousDomaines: [],
      isExpanded: true,
      progression: 0,
      ordre: 0,
    },
  ] as unknown as DomaineChecklist[]
}

function templateActif(hierarchie: DomaineChecklist[]): ChecklistTemplate {
  return {
    id: 'tpl-1',
    type: 'QSC',
    code: 'QSC_TEST',
    nom: 'Checklist test',
    version: '1.0',
    portee: ['OPS'],
    type_entite_cible: 'aerodrome',
    etat: 'publie',
    nature: 'checklist',
    hierarchie,
    actif: true,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
  }
}

describe('service d’audit des checklists', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    localStorage.clear()
    mockUpsertDecision.mockResolvedValue({ data: { id: 'row-1' }, error: null })
    mockMarquer.mockResolvedValue({ data: null, error: 'TABLE_ABSENTE' })
    mockUpsertProps.mockResolvedValue({ data: null, error: null })
    mockLister.mockResolvedValue({ data: [], error: 'TABLE_ABSENTE' })
  })

  test('enregistre les décisions acceptée / ajustée / refusée et les recharge en mode local', async () => {
    const p1 = proposition()
    const p2 = proposition({ id: 'prop_ffffffffffffffff', empreinte: 'ffffffffffffffff', itemId: 'i2', itemNumero: '2' })

    const r1 = await enregistrerDecisionAudit({
      proposition: p1,
      statut: 'acceptee',
      dateReference: '2026-12-29',
      mode: 'local',
    })
    expect(r1.ok).toBe(true)
    expect(r1.mode).toBe('local')
    expect(r1.decision.statut).toBe('acceptee')
    expect(r1.decision.decide_par).toBe('auth-u1')
    expect(r1.decision.decide_par_nom).toBe('Ada Lovelace')

    const r2 = await enregistrerDecisionAudit({
      proposition: p1,
      statut: 'ajustee',
      apresAjuste: 'RAS 14 Volume I § 5.2.10.6 (ajusté)',
      motifDecision: 'Précision du renvoi',
      mode: 'local',
    })
    expect(r2.decision.statut).toBe('ajustee')
    expect(r2.decision.apres_ajuste).toBe('RAS 14 Volume I § 5.2.10.6 (ajusté)')
    expect(r2.decision.motif_decision).toBe('Précision du renvoi')

    const r3 = await enregistrerDecisionAudit({
      proposition: p2,
      statut: 'refusee',
      motifDecision: 'Hors périmètre de la campagne',
      mode: 'local',
    })
    expect(r3.decision.statut).toBe('refusee')
    expect(r3.decision.motif_decision).toBe('Hors périmètre de la campagne')

    const charge = await chargerDecisionsAudit()
    expect(charge.mode).toBe('local')
    expect(charge.decisions).toHaveLength(2)
    const d1 = charge.decisions.find(d => d.proposition_id === p1.id)!
    expect(d1.statut).toBe('ajustee')
    expect(d1.apres_ajuste).toBe('RAS 14 Volume I § 5.2.10.6 (ajusté)')
    const d2 = charge.decisions.find(d => d.proposition_id === p2.id)!
    expect(d2.statut).toBe('refusee')
    expect(d2.motif_decision).toBe('Hors périmètre de la campagne')
  })

  test('persiste les propositions en base en mode serveur (sans écraser les décisions)', async () => {
    const p = proposition()
    await enregistrerPropositionsAudit([p], '2026-12-29', 'serveur')
    expect(mockUpsertProps).toHaveBeenCalledTimes(1)
    const rows = mockUpsertProps.mock.calls[0][0]
    expect(rows).toHaveLength(1)
    expect(rows[0]).toEqual(expect.objectContaining({
      proposition_id: p.id,
      empreinte: p.empreinte,
      template_id: 'QSC_QSC_TEST',
      template_type: 'QSC',
      template_code: 'QSC_TEST',
      statut: 'a_examiner',
      champ: 'reference_reglementaire',
      type_proposition: 'remplacer_reference',
      gravite: 'critique',
    }))
    // En mode local, rien n'est envoyé en base
    mockUpsertProps.mockClear()
    await enregistrerPropositionsAudit([p], '2026-12-29', 'local')
    expect(mockUpsertProps).not.toHaveBeenCalled()
  })

  test('le serveur reste prioritaire pour les décisions connues', async () => {
    const p = proposition()
    await enregistrerDecisionAudit({ proposition: p, statut: 'acceptee', mode: 'local' })
    mockLister.mockResolvedValue({
      data: [{
        proposition_id: p.id,
        empreinte: p.empreinte,
        template_id: p.templateId,
        champ: p.champ,
        type_proposition: p.type,
        statut: 'refusee',
        motif_decision: 'Décision serveur',
        updated_at: '2999-01-01T00:00:00.000Z',
      }],
      error: null,
    })
    const charge = await chargerDecisionsAudit()
    expect(charge.mode).toBe('serveur')
    expect(charge.decisions).toHaveLength(1)
    expect(charge.decisions[0].statut).toBe('refusee')
    expect(charge.decisions[0].motif_decision).toBe('Décision serveur')
  })

  test('applique les propositions validées en créant une nouvelle version brouillon et en archivant l’ancienne', async () => {
    const hierarchy = hierarchieSource()
    const avant = JSON.stringify(hierarchy)
    const active = templateActif(hierarchy)
    mockFindTheme.mockResolvedValue({ data: [active], error: null })
    mockImport.mockImplementation(async (payload: Record<string, unknown>) => ({
      data: { ...active, ...payload, id: 'tpl-2' },
      error: null,
      existing: active,
    }))
    const p = proposition()
    const res = await appliquerPropositionsAcceptees({
      templateId: 'QSC_QSC_TEST',
      modifications: [{
        proposition: p,
        apresEffectif: 'RAS 14 Volume I § 5.2.10.6 (ajusté par inspecteur)',
        statutDecision: 'ajustee',
      }],
      dateReference: '2026-12-29',
      mode: 'serveur',
    })

    expect(res.ok).toBe(true)
    expect(res.version).toBe('1.1')
    expect(res.versionPrecedente).toBe('1.0')
    expect(res.appliquees).toBe(1)
    expect(JSON.stringify(hierarchy)).toBe(avant) // template source intact

    const hierarchieNouvelle = JSON.stringify(res.hierarchy)
    expect(hierarchieNouvelle).toContain('RAS 14 Volume I § 5.2.10.6 (ajusté par inspecteur)')
    expect(hierarchieNouvelle).not.toContain('5.2.10.5')

    expect(mockImport).toHaveBeenCalledTimes(1)
    const [payload, opts] = mockImport.mock.calls[0]
    expect(opts).toEqual({ archivePrevious: true })
    expect(payload.version).toBe('1.1')
    expect(payload.etat).toBe('brouillon')
    expect(payload.actif).toBe(true)
    expect(payload.type).toBe('QSC')
    expect(payload.code).toBe('QSC_TEST')
    expect(JSON.stringify(payload.hierarchie)).toContain('5.2.10.6')
    expect(payload.metadonnees.audit_conformite.date_reference).toBe('2026-12-29')
    expect(payload.metadonnees.audit_conformite.version_precedente).toBe('1.0')
    expect(payload.metadonnees.audit_conformite.propositions[0]).toEqual(expect.objectContaining({
      proposition_id: p.id,
      statut_decision: 'ajustee',
      apres: 'RAS 14 Volume I § 5.2.10.6 (ajusté par inspecteur)',
    }))

    // Décision marquée appliquée (repli local car la table est absente)
    const locales = JSON.parse(localStorage.getItem('checklist_audit_decisions_v1') || '[]')
    expect(locales).toHaveLength(1)
    expect(locales[0].statut).toBe('appliquee')
    expect(locales[0].version_template_appliquee).toBe('1.1')
    expect(locales[0].applique_par).toBe('Ada Lovelace')
  })

  test('refuse d’appliquer si le template a divergé depuis l’audit (aucun écrasement silencieux)', async () => {
    const hierarchy = hierarchieSource()
    // Quelqu'un a modifié la référence entre l'audit et l'application.
    ;(hierarchy[0].items![0] as unknown as Record<string, unknown>).reference_reglementaire = 'RAS 14 Volume I § 9.9.9'
    const active = templateActif(hierarchy)
    mockFindTheme.mockResolvedValue({ data: [active], error: null })
    const p = proposition()
    const res = await appliquerPropositionsAcceptees({
      templateId: 'QSC_QSC_TEST',
      modifications: [{ proposition: p, apresEffectif: 'RAS 14 Volume I § 5.2.10.6 (ajusté)', statutDecision: 'ajustee' }],
      dateReference: '2026-12-29',
      mode: 'serveur',
    })
    expect(res.ok).toBe(false)
    expect(res.error).toMatch(/ne s'appliquent plus/i)
    expect(res.ignorees?.[0].raison).toBe('valeur_modifiee_depuis_audit')
    expect(mockImport).not.toHaveBeenCalled()
  })

  test('application idempotente quand la valeur courante est déjà exactement la valeur cible', async () => {
    const hierarchy = hierarchieSource()
    ;(hierarchy[0].items![0] as unknown as Record<string, unknown>).reference_reglementaire = 'RAS 14 Volume I § 5.2.10.6'
    const active = templateActif(hierarchy)
    mockFindTheme.mockResolvedValue({ data: [active], error: null })
    mockImport.mockImplementation(async (payload: Record<string, unknown>) => ({
      data: { ...active, ...payload, id: 'tpl-2' },
      error: null,
      existing: active,
    }))
    const p = proposition()
    const res = await appliquerPropositionsAcceptees({
      templateId: 'QSC_QSC_TEST',
      modifications: [{ proposition: p, apresEffectif: 'RAS 14 Volume I § 5.2.10.6', statutDecision: 'acceptee' }],
      dateReference: '2026-12-29',
      mode: 'serveur',
    })
    expect(res.ok).toBe(true)
    expect(res.appliquees).toBe(1)
    expect(mockImport).toHaveBeenCalledTimes(1)
  })

  test('un seul brouillon par template : les accepts suivants alimentent le brouillon existant', async () => {
    const hierarchy = hierarchieSource()
    const brouillon = {
      ...templateActif(hierarchy),
      id: 'tpl-draft',
      version: '1.1',
      etat: 'brouillon' as const,
      metadonnees: {
        audit_conformite: {
          date_reference: '2026-12-29',
          version_precedente: '1.0',
          propositions: [{
            proposition_id: 'prop_precedente',
            empreinte: 'precedente',
            apres: 'x',
          }],
        },
      },
    }
    const archive = {
      ...templateActif(hierarchy),
      id: 'tpl-pub',
      version: '1.0',
      etat: 'archive' as const,
      actif: false,
    }
    mockFindTheme.mockResolvedValue({ data: [brouillon, archive], error: null })
    mockUpdate.mockImplementation(async (id: string, payload: Record<string, unknown>) => ({
      data: { ...brouillon, ...payload, id },
      error: null,
    }))
    const p = proposition()
    const res = await appliquerPropositionsAcceptees({
      templateId: 'QSC_QSC_TEST',
      modifications: [{ proposition: p, apresEffectif: 'RAS 14 Volume I § 5.2.10.6', statutDecision: 'acceptee' }],
      dateReference: '2026-12-30',
      mode: 'local',
    })
    expect(res.ok).toBe(true)
    expect(res.version).toBe('1.1')
    expect(res.versionPrecedente).toBe('1.0')
    // Pas de nouvelle version, pas d'archivage : mise à jour du brouillon unique.
    expect(mockImport).not.toHaveBeenCalled()
    expect(mockUpdate).toHaveBeenCalledTimes(1)
    const [id, payload] = mockUpdate.mock.calls[0]
    expect(id).toBe('tpl-draft')
    expect(payload.hierarchie).toBeTruthy()
    const trace = (payload.metadonnees as any).audit_conformite
    expect(trace.version_precedente).toBe('1.0')
    expect(trace.propositions).toHaveLength(2)
    expect(trace.propositions[0].proposition_id).toBe('prop_precedente')
    expect(JSON.stringify(payload.hierarchie)).toContain('5.2.10.6')
  })

  test('ajoute et supprime des items via les propositions dédiées', async () => {
    const hierarchy = hierarchieSource()
    const active = templateActif(hierarchy)
    mockFindTheme.mockResolvedValue({ data: [active], error: null })
    mockImport.mockImplementation(async (payload: Record<string, unknown>) => ({
      data: { ...active, ...payload, id: 'tpl-2' },
      error: null,
      existing: active,
    }))
    const ajout = proposition({
      id: 'prop_ajout',
      empreinte: 'ajout',
      champ: 'item',
      type: 'ajouter_item',
      typeConstat: 'item_manquant',
      avant: '',
      apres: 'Nouvelle question de contrôle.',
      itemId: '',
      itemNumero: '1.1',
      cible: 'item:add:1.1',
      itemCible: {
        numero: '1.1',
        point_verification: 'Nouvelle question de contrôle.',
        directive_sa: 'Satisfaisant.',
        directive_ns: 'Non satisfaisant.',
      },
    })
    const suppression = proposition({
      id: 'prop_suppr',
      empreinte: 'suppr',
      champ: 'item',
      type: 'supprimer_item',
      typeConstat: 'item_obsolete',
      avant: 'Vérifier les dimensions publiées et consigner les preuves.',
      apres: '',
      itemId: 'i1',
      itemNumero: '1',
      cible: 'item:del:i1',
    })
    const res = await appliquerPropositionsAcceptees({
      templateId: 'QSC_QSC_TEST',
      modifications: [
        { proposition: ajout, statutDecision: 'acceptee' },
        { proposition: suppression, statutDecision: 'acceptee' },
      ],
      dateReference: '2026-12-30',
      mode: 'local',
    })
    expect(res.ok).toBe(true)
    const items = res.hierarchy![0].items as any[]
    expect(items).toHaveLength(1)
    expect(items[0].point_verification).toBe('Nouvelle question de contrôle.')
  })
})
