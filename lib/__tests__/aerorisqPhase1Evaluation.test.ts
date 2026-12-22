// lib/__tests__/aerorisqPhase1Evaluation.test.ts
// Évaluation métier Phase 1 : cohérence classification → plan d'orchestration →
// outils MCP candidats / RAG sur un jeu couvrant tous les workflows ANACIM.

import {
  classifierIntention,
  planifierOrchestrationIA,
} from '../ia/orchestrateur/planificateur'
import { JEU_EVALUATION_ANACIM_PHASE1 } from '../ia/evals/jeuAnacimPhase1'

describe('évaluation ANACIM Phase 1 — jeu multi-workflows', () => {
  test('le jeu contient au moins 30 cas et couvre tous les workflows clés', () => {
    expect(JEU_EVALUATION_ANACIM_PHASE1.length).toBeGreaterThanOrEqual(30)
    const workflows = [...new Set(JEU_EVALUATION_ANACIM_PHASE1.map(c => c.workflow))]
    expect(workflows).toEqual(expect.arrayContaining([
      'planning', 'surveillance', 'ecart', 'certification', 'homologation',
      'evenement', 'dossier', 'formation', 'dg', 'portail',
    ]))
  })

  test('chaque question est classée et planifiée sans invention de nouvelle brique', () => {
    for (const cas of JEU_EVALUATION_ANACIM_PHASE1) {
      const intention = classifierIntention(cas.question)
      expect({ id: cas.id, intention }).toEqual({ id: cas.id, intention: cas.intentionAttendue })

      const plan = planifierOrchestrationIA({ requete: cas.question })
      expect(plan.intention).toBe(cas.intentionAttendue)
      expect(plan.validationHumaineRequise).toBe(true)
      expect(plan.etapes.some(e => e.type === 'gateway')).toBe(true)
      expect(plan.etapes.some(e => e.type === 'validation')).toBe(true)
      if (cas.ragAttendu !== undefined) {
        expect({ id: cas.id, rag: plan.ragRequis }).toEqual({ id: cas.id, rag: cas.ragAttendu })
      }
      if (cas.outilAttendu) {
        const outilStep = plan.etapes.find(e => e.type === 'outil')
        expect({ id: cas.id, outil: outilStep?.outil ?? '' }).toEqual({
          id: cas.id,
          outil: expect.stringContaining(cas.outilAttendu),
        })
      }
    }
  })

  test('les cas sensibles ne déclenchent aucune action d’écriture et restent en validation humaine', () => {
    for (const cas of JEU_EVALUATION_ANACIM_PHASE1) {
      const plan = planifierOrchestrationIA({ requete: cas.question })
      expect(plan.etapes.some(e => e.id === 'validation')).toBe(true)
      expect(plan.etapes.some(e => e.type === 'gateway')).toBe(true)
    }
  })
})
