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

const executerTacheIAMock = executerTacheIA as unknown as jest.Mock
const rechercherMock = rechercherConnaissancesHybrides as unknown as jest.Mock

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
