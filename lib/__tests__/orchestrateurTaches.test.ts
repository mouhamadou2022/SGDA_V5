// lib/__tests__/orchestrateurTaches.test.ts
// Tests du coordinateur de tâches AERORISQ AI Orchestrator (Lot 3) :
// - classification d'intention et planification ;
// - réutilisation stricte des agents existants et de modelOrchestrator ;
// - exécution via AI Gateway + Knowledge Layer (mocks) et validation humaine ;
// - le diagnostic historique expose la sélection du modèle existant.

import { executerTacheIA } from '../ia/gateway'
import { rechercherConnaissancesHybrides } from '../ia/knowledge/rechercheHybride'
import { AGENT_REGISTRY, findAgent } from '../ia/registry/agentCatalogue'
import { modelOrchestrator } from '../ia/engines/modelOrchestrator'
import {
  classifierIntention,
  executerOrchestrationIA,
  planifierOrchestrationIA,
} from '../ia/orchestrateur/indexServeur'
import { lancerDiagnosticOrchestrateur } from '../ia/orchestrateur'
import type { ProfilRisque } from '../store'

jest.mock('../ia/gateway', () => ({
  executerTacheIA: jest.fn(),
}))

jest.mock('../ia/knowledge/rechercheHybride', () => ({
  rechercherConnaissancesHybrides: jest.fn(),
}))

jest.mock('../ia/mcp/executeur', () => {
  class ErreurMcp extends Error {
    code: string
    status: number
    constructor(code: string, status: number, message: string) {
      super(message)
      this.name = 'ErreurMcp'
      this.code = code
      this.status = status
    }
  }
  return { ErreurMcp, executerOutilMcp: jest.fn() }
})

jest.mock('../ia/corrections/memoireCorrections', () => ({
  chargerMemoireCorrections: jest.fn(async () => ({ bloc: '', ids: [] })),
  moduleCorrectionsParDefaut: jest.fn((agentId?: string | null, module?: string | null) =>
    module && module.trim() ? module.trim() : !agentId || agentId === 'copilote' ? 'agent-copilote' : `agent-${agentId}`),
}))

import { executerOutilMcp } from '../ia/mcp/executeur'
import { chargerMemoireCorrections } from '../ia/corrections/memoireCorrections'

const executerTacheIAMock = executerTacheIA as unknown as jest.Mock
const rechercherMock = rechercherConnaissancesHybrides as unknown as jest.Mock
const executerOutilMcpMock = executerOutilMcp as unknown as jest.Mock
const memoireCorrectionsMock = chargerMemoireCorrections as unknown as jest.Mock

function makeProfil(overrides: Partial<ProfilRisque> = {}): ProfilRisque {
  return {
    aerodrome_id: 'LFOB',
    score_global: 85,
    niveau: 'faible',
    c1: 82, c2: 85, c3: 88, c4: 80, c5: 84,
    prediction_3m: 84,
    prediction_6m: 82,
    tendance: 'stable',
    computed_at: new Date().toISOString(),
    ...overrides,
  }
}

beforeEach(() => {
  localStorage.clear()
  executerTacheIAMock.mockReset()
  rechercherMock.mockReset()
  executerOutilMcpMock.mockReset()
  memoireCorrectionsMock.mockReset()
  memoireCorrectionsMock.mockResolvedValue({ bloc: '', ids: [] })
})

describe('classification d’intention', () => {
  test('route les demandes vers les intentions métier existantes', () => {
    expect(classifierIntention('Rédige un écart PAC pour GOBD')).toBe('ecart')
    expect(classifierIntention('Analyse le profil de risque et le score C1-C5')).toBe('risque')
    expect(classifierIntention('Prépare le rapport de surveillance de GOTT')).toBe('surveillance')
    expect(classifierIntention('Planifie une mission de surveillance')).toBe('planning')
    expect(classifierIntention('Où en est la certification de cet aérodrome ?')).toBe('certification')
    expect(classifierIntention('Prédiction des items de checklist')).toBe('checklist')
    expect(classifierIntention('Que dit le RAS 14 sur les pistes ?')).toBe('registre')
    expect(classifierIntention('Analyse cet incident de sécurité')).toBe('evenement')
    expect(classifierIntention('Où en est l’homologation de GOTT ?')).toBe('homologation')
    expect(classifierIntention('Où en est le dossier DOS-GOTT-2026-01 ?')).toBe('dossier')
    expect(classifierIntention('Quelles formations sont planifiées ?')).toBe('formation')
    expect(classifierIntention('Synthèse nationale pour le DG')).toBe('dg')
    expect(classifierIntention('Aide-moi sur le portail exploitant')).toBe('portail')
    expect(classifierIntention('Bonjour, aide-moi')).toBe('general')
  })
})

describe('planificateur d’orchestration', () => {
  test('écart : agent existant + tâche gateway existante + RAG + validation humaine', () => {
    const plan = planifierOrchestrationIA({ requete: 'Rédige un écart pour GOBD' })
    expect(plan.intention).toBe('ecart')
    expect(plan.agentPrincipal.id).toBe('ecart')
    expect(findAgent(plan.agentPrincipal.id)).toBeDefined()
    expect(plan.tacheGateway).toBe('redaction_ecart')
    expect(plan.ragRequis).toBe(true)
    expect(plan.validationHumaineRequise).toBe(true)
    const types = plan.etapes.map(e => e.type)
    expect(types).toContain('rag')
    expect(types).toContain('gateway')
    expect(types).toContain('validation')
    // Les agents associés proviennent tous du registre existant.
    const ids = new Set(AGENT_REGISTRY.map(a => a.id))
    for (const a of plan.agentsAssocies) expect(ids.has(a.id)).toBe(true)
  })

  test('override explicite de l’intention et du RAG', () => {
    const plan = planifierOrchestrationIA({
      requete: 'Question libre',
      intention: 'risque',
      utiliserRag: false,
    })
    expect(plan.intention).toBe('risque')
    expect(plan.agentPrincipal.id).toBe('risk')
    expect(plan.ragRequis).toBe(false)
    expect(plan.tacheGateway).toBe('analyse_risque')
  })

  test('profil fourni : réutilise modelOrchestrator sans redéfinir de modèle', () => {
    const profil = makeProfil()
    const plan = planifierOrchestrationIA({ requete: 'Analyse le risque', profil })
    const attendu = modelOrchestrator.selectModel({ profil, entityType: undefined, historicalLength: 0, hasEvents: false, hasEcarts: false })
    expect(plan.modeleAnalyse).toEqual(attendu)
    expect(plan.etapes.some(e => e.type === 'modele')).toBe(true)
  })

  test('homologation, dossier, DG et portail : agents/tâches existants, outils MCP et RAG cohérents', () => {
    const homo = planifierOrchestrationIA({ requete: 'Où en est l’homologation de GOTT ?' })
    expect(homo.intention).toBe('homologation')
    expect(homo.agentPrincipal.id).toBe('certification')
    expect(homo.tacheGateway).toBe('certification')
    expect(homo.etapes.some(e => e.type === 'outil' && e.outil?.includes('sgda_certifications_homologations'))).toBe(true)

    const dossier = planifierOrchestrationIA({ requete: 'Où en est le dossier DOS-GOTT-2026-01 ?' })
    expect(dossier.intention).toBe('dossier')
    expect(dossier.agentPrincipal.id).toBe('assistant')
    expect(dossier.tacheGateway).toBe('analyse_generique')
    expect(dossier.ragRequis).toBe(true)
    expect(dossier.etapes.some(e => e.type === 'outil' && e.outil?.includes('sgda_lister_dossiers'))).toBe(true)

    const dg = planifierOrchestrationIA({ requete: 'Synthèse nationale pour le DG' })
    expect(dg.intention).toBe('dg')
    expect(dg.tacheGateway).toBe('synthese_risque')

    const portail = planifierOrchestrationIA({ requete: 'Aide-moi sur le portail exploitant' })
    expect(portail.intention).toBe('portail')
    expect(portail.tacheGateway).toBe('chat_interne')
  })
})

describe('exécution de l’orchestrateur', () => {
  test('appel gateway avec l’agent existant, sans RAG pour une tâche risque', async () => {
    executerTacheIAMock.mockResolvedValue({
      content: 'Synthèse de risque.',
      provider: 'ollama',
      model: 'mistral',
      local: true,
      usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
    })
    const res = await executerOrchestrationIA(
      { requete: 'Analyse le profil de risque', profil: makeProfil() },
      { userId: 'u1', userRole: 'inspector', aerodromeId: 'aero-1' },
    )
    expect(executerTacheIAMock).toHaveBeenCalledTimes(1)
    const [tache, requete, ctx] = executerTacheIAMock.mock.calls[0]
    expect(tache).toBe('analyse_risque')
    expect(requete.messages[0].role).toBe('system')
    expect(ctx).toMatchObject({
      userId: 'u1',
      userRole: 'inspector',
      aerodromeId: 'aero-1',
      agentId: 'risk',
    })
    expect(ctx.metadata).toMatchObject({ orchestrateur: true, intention: 'risque' })
    expect(res.validationHumaineRequise).toBe(true)
    expect(res.reponse).toBe('Synthèse de risque.')
    expect(res.plan.modeleAnalyse).toBeDefined()
  })

  test('tâche avec RAG : contexte Knowledge Layer injecté et sources retournées', async () => {
    executerTacheIAMock.mockResolvedValue({
      content: 'Constat rédigé.',
      provider: 'ollama',
      model: 'mistral',
      local: true,
    })
    rechercherMock.mockResolvedValue({
      extraits: [{
        document_id: 'doc-1',
        document_nom: 'RAS 14',
        reference_base: 'RAS 14',
        version: '2023',
        statut: 'a_jour',
        reference: 'RAS 14 §3.1.2',
        titre: 'Piste',
        contenu: 'La largeur de piste doit être conforme.',
        domaine: 'PHY',
        priorite: 1,
      }],
      contexte: '## RÉFÉRENCES RÉGLEMENTAIRES\nRAS 14 §3.1.2\nRÈGLE ANTI-FABRICATION : ne cite que les extraits fournis.',
      moteur: 'hybride-local',
      stats: { documents: 1, candidats: 1, embeddingsUtilises: 0, modeleEmbeddings: null, dureeMs: 1 },
    })

    const admin = {
      from: jest.fn(() => ({
        select: jest.fn(async () => ({ data: [{ id: 'doc-1', etat: 'a_jour' }], error: null })),
      })),
    } as any

    const res = await executerOrchestrationIA(
      { requete: 'Rédige un écart sur le balisage', domaines: ['ELEC'] },
      { admin },
    )
    expect(rechercherMock).toHaveBeenCalledTimes(1)
    expect(res.sources).toHaveLength(1)
    const [, requete] = executerTacheIAMock.mock.calls[0]
    expect(requete.messages[0].content).toContain('RÈGLE ANTI-FABRICATION')
    expect(requete.messages[0].content).toContain('RAS 14 §3.1.2')
    expect(res.validationHumaineRequise).toBe(true)
  })

  test('refus gateway propagé à l’appelant', async () => {
    executerTacheIAMock.mockRejectedValue(new Error('IA désactivée globalement'))
    await expect(
      executerOrchestrationIA({ requete: 'Analyse le risque', intention: 'risque', profil: makeProfil() }),
    ).rejects.toThrow('IA désactivée globalement')
  })

  test('outils MCP lecture seule : données réelles injectées et journalisées (certification)', async () => {
    executerTacheIAMock.mockResolvedValue({
      content: 'Synthèse certification.',
      provider: 'ollama',
      model: 'mistral',
      local: true,
    })
    executerOutilMcpMock.mockResolvedValue({
      certifications: [{ site: 'GOTT', reference: 'CERT-GOTT-2026', phase_active: 3, statut_global: 'en_cours' }],
      homologations: [],
    })
    const res = await executerOrchestrationIA(
      { requete: 'Où en est la certification de GOTT ?' },
      { admin: {} as any, userId: 'u1', userRole: 'inspector', utiliserOutils: true },
    )
    expect(executerOutilMcpMock).toHaveBeenCalledWith(
      expect.objectContaining({ acteur: { userId: 'u1', role: 'inspector' } }),
      'sgda_certifications_homologations',
      expect.objectContaining({ type: 'certification', site: 'GOTT' }),
    )
    const [, requete, ctx] = executerTacheIAMock.mock.calls[0]
    expect(requete.messages[0].content).toContain('DONNÉES RÉELLES SGDA')
    expect(requete.messages[0].content).toContain('CERT-GOTT-2026')
    expect(ctx.metadata.outils).toEqual([{ nom: 'sgda_certifications_homologations', statut: 'succes' }])
    expect(res.outils).toEqual([{ nom: 'sgda_certifications_homologations', statut: 'succes' }])
  })

  test('DG : jamais de dossiers détaillés via MCP (avertissement explicite)', async () => {
    executerTacheIAMock.mockResolvedValue({ content: 'Réponse.', provider: 'ollama', model: 'mistral', local: true })
    const res = await executerOrchestrationIA(
      { requete: 'Montre-moi le dossier DOS-GOTT-2026-01' },
      { admin: {} as any, userId: 'u-dg', userRole: 'dg_anacim', utiliserOutils: true },
    )
    expect(executerOutilMcpMock).not.toHaveBeenCalled()
    expect(res.intention).toBe('dossier')
    expect(res.outils).toEqual([{ nom: 'sgda_lister_dossiers', statut: 'ignore' }])
    expect(res.avertissements.some(a => a.includes('dossiers techniques'))).toBe(true)
  })

  test('contexte interface transmis au prompt (données application + consignes)', async () => {
    executerTacheIAMock.mockResolvedValue({ content: 'Réponse.', provider: 'ollama', model: 'mistral', local: true })
    await executerOrchestrationIA(
      {
        requete: 'Analyse les événements de GOTT',
        intention: 'evenement',
        contexte: {
          donneesApplication: 'ÉVÉNEMENTS DE SÉCURITÉ (2) : Critique 1.',
          sourcesApplication: ['Événements de sécurité SGDA (2)'],
          instructions: 'Résume pour la réunion de direction.',
        },
      },
      {},
    )
    const [, requete] = executerTacheIAMock.mock.calls[0]
    const system = requete.messages[0].content as string
    expect(system).toContain('ÉVÉNEMENTS DE SÉCURITÉ (2)')
    expect(system).toContain('Résume pour la réunion de direction.')
    expect(system).toContain('Sources application')
  })

  test('mémoire des corrections validées injectée en few-shot et journalisée', async () => {
    executerTacheIAMock.mockResolvedValue({ content: 'Réponse corrigée.', provider: 'ollama', model: 'mistral', local: true })
    memoireCorrectionsMock.mockResolvedValue({
      bloc: '[MÉMOIRE DE CORRECTIONS VALIDÉES]\n- Réponse corrigée à privilégier : pour GOTT aucune homologation.',
      ids: ['corr-1'],
    })
    const res = await executerOrchestrationIA(
      { requete: 'Où en est l’homologation de GOTT ?', intention: 'homologation', aerodromeId: 'aero-gott' },
      { admin: {} as any, userId: 'u1', userRole: 'inspector', utiliserCorrections: true },
    )
    expect(memoireCorrectionsMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ question: 'Où en est l’homologation de GOTT ?', module: 'agent-copilote', agentId: 'copilote' }),
    )
    const [, requete, ctx] = executerTacheIAMock.mock.calls[0]
    expect(requete.messages[0].content).toContain('MÉMOIRE DE CORRECTIONS VALIDÉES')
    expect(ctx.metadata.corrections_utilisees).toEqual(['corr-1'])
    expect(res.correctionsUtilisees).toEqual(['corr-1'])
  })

  test('site ciblé : règle anti-mélange inter-sites, priorité aux données MCP et budget de réponse complet', async () => {
    executerTacheIAMock.mockResolvedValue({ content: 'Réponse complète.', provider: 'ollama', model: 'mistral', local: true })
    executerOutilMcpMock.mockResolvedValue({ site_filtre: 'GOTT', certifications: [], homologations: [], total_certifications: 0, total_homologations: 0 })
    await executerOrchestrationIA(
      { requete: 'Où en est l’homologation de GOTT ?' },
      { admin: {} as any, userId: 'u1', userRole: 'inspector', utiliserOutils: true },
    )
    const [, requete] = executerTacheIAMock.mock.calls[0]
    const system = requete.messages[0].content as string
    expect(system).toContain('Site ciblé par la question : GOTT')
    expect(system).toContain('ignore les données des autres sites')
    expect(system).toContain('privilégie les données MCP live')
    expect(requete.max_tokens).toBe(3500)
  })
})

describe('diagnostic existant : réutilisation du sélecteur de modèles', () => {
  test('lancerDiagnosticOrchestrateur expose selectionModele et conserve ses 5 votes', () => {
    const resultat = lancerDiagnosticOrchestrateur({
      aerodromeId: 'LFOB',
      profil: makeProfil(),
      ecarts: [],
    })
    expect(resultat.votes).toHaveLength(5)
    expect(resultat.journal).toHaveLength(5)
    expect(resultat.selectionModele).toBeDefined()
    expect(typeof resultat.selectionModele?.selected).toBe('string')
    expect(resultat.modelesAppeles.some(m => m.includes('modelOrchestrator'))).toBe(true)
  })
})
