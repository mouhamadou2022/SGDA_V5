// lib/__tests__/rapportSkillsAgents.test.ts
// Skills et Agents AERORISQ dédiés aux rapports de surveillance :
// seeds versionnés, sélection déterministe, composition du bloc Skills
// et déclaration des Agents dans le script de seed du workspace.

import fs from 'fs'
import path from 'path'
import {
  validerContenuSkill,
  validerIdentiteSkill,
  verifierCompletudeTechnique,
} from '../ia/skills/validation'
import { resoudreSkills } from '../ia/skills/resolution'
import { construireBlocSkills } from '../ia/skills/formatage'
import type { CandidatSkill, ContenuSkill } from '../ia/skills/types'

const dossierSeed = path.resolve(__dirname, '..', 'ia', 'skills', 'seed')
const scriptSeedWorkspace = path.resolve(__dirname, '..', '..', 'scripts', 'seed-aerorisq-workspace.mjs')

const IDS_RAPPORT = [
  'methodologie_surveillance_scientifique',
  'analyse_resultats_graphiques_surveillance',
  'aide_decision_performance_securite',
  'analyse_evolution_aerodrome',
] as const

type SeedSkill = ContenuSkill & {
  id: string
  nom?: string
  description?: string
  domaine?: string
  tacheGateway?: string
  confidentialiteMin?: string
  priorite?: number
}

function lireSeed(id: string): SeedSkill {
  return JSON.parse(fs.readFileSync(path.join(dossierSeed, `${id}.json`), 'utf8'))
}

describe('AERORISQ — Skills de rapport de surveillance', () => {
  test('les 4 seeds dédiés sont valides, complets et orientés rapport', () => {
    for (const id of IDS_RAPPORT) {
      const seed = lireSeed(id)
      expect(seed.id).toBe(id)
      expect(seed.tacheGateway).toBe('rapport_surveillance')
      expect(validerIdentiteSkill(seed).ok).toBe(true)
      const contenu = validerContenuSkill(seed)
      expect(contenu.ok).toBe(true)
      if (contenu.ok) expect(verifierCompletudeTechnique(contenu.data)).toEqual([])
    }
    const methodologie = lireSeed('methodologie_surveillance_scientifique')
    expect(methodologie.instructions).toMatch(/méthodologie|démarche/i)
    expect(methodologie.instructions).toMatch(/inventes aucune preuve/i)
    expect(methodologie.referencesReglementaires.join(' ')).toMatch(/Annexe 19|Doc 9859|RAS 14/)

    const analyse = lireSeed('analyse_resultats_graphiques_surveillance')
    expect(analyse.instructions).toMatch(/graphiques/i)
    expect(analyse.instructions).toMatch(/ne recalcules jamais|n'inventes/i)

    const decision = lireSeed('aide_decision_performance_securite')
    expect(decision.instructions).toMatch(/performance/i)
    expect(decision.instructions).toMatch(/niveau de sécurité acceptable/i)

    const evolution = lireSeed('analyse_evolution_aerodrome')
    expect(evolution.instructions).toMatch(/historique/i)
    expect(evolution.declencheurs).toEqual(expect.arrayContaining(['évolution', 'tendance', 'historique']))
  })

  test('sélection déterministe : les 4 Skills sont retenus sur une demande de rapport complète', () => {
    const candidats: CandidatSkill[] = IDS_RAPPORT.map(id => {
      const seed = lireSeed(id)
      return {
        id,
        nom: seed.nom ?? id,
        version: 1,
        domaine: 'rapport',
        declencheurs: seed.declencheurs,
        tacheGateway: 'rapport_surveillance',
        confidentialiteMin: 'interne',
        priorite: seed.priorite ?? 30,
        empreinte: 'test',
      }
    })
    const requete = [
      'Rédige la méthodologie et la démarche scientifique du rapport de surveillance.',
      'Analyse des résultats, graphiques, conformité, écarts et PAC.',
      'Aide à la décision, priorisation, performance et maintien du niveau de sécurité acceptable.',
      'Analyse de l’évolution et des tendances de l’historique de l’aérodrome.',
    ].join(' ')
    const res = resoudreSkills(
      { requete, tacheGateway: 'rapport_surveillance', complexite: 'complexe', limite: 4 },
      candidats,
    )
    expect(res.selections.map(s => s.id)).toEqual(expect.arrayContaining([...IDS_RAPPORT]))
    expect(res.selections).toHaveLength(4)
    expect(res.rejetes.filter(r => r.raison === 'aucun_declencheur')).toEqual([])
  })

  test('le bloc Skills formaté contient les 4 méthodes sans troncature', () => {
    const skills = IDS_RAPPORT.map(id => {
      const seed = lireSeed(id)
      return {
        id,
        nom: seed.nom ?? id,
        version: 1,
        empreinte: 'test',
        domaine: 'rapport',
        priorite: seed.priorite ?? 30,
        contenu: {
          instructions: seed.instructions,
          methodologie: seed.methodologie,
          referencesReglementaires: seed.referencesReglementaires,
          reglesDecision: seed.reglesDecision,
          formatRestitution: seed.formatRestitution,
          declencheurs: seed.declencheurs,
          documentsMethodologiques: seed.documentsMethodologiques,
        },
      }
    })
    const bloc = construireBlocSkills(skills)
    for (const id of IDS_RAPPORT) expect(bloc).toContain(`id="${id}"`)
    expect(bloc).not.toContain('tronqué pour tenir dans le budget')
    expect(bloc).toContain('COMPÉTENCES AERORISQ MOBILISÉES')
  })
})

describe('AERORISQ — Agents de rapport et de performance', () => {
  const script = fs.readFileSync(scriptSeedWorkspace, 'utf8')

  test('le seed workspace déclare les Agents Rapport et Performance avec les 4 Skills', () => {
    expect(script).toContain("id: 'agent_rapport_surveillance_decision'")
    expect(script).toContain("id: 'agent_analyse_performance_aerodrome'")
    const blocAgent = script.slice(
      script.indexOf("id: 'agent_rapport_surveillance_decision'"),
      script.indexOf("id: 'agent_analyse_performance_aerodrome'"),
    )
    for (const id of IDS_RAPPORT) expect(blocAgent).toContain(`'${id}'`)
    expect(blocAgent).toContain('JSON valide')
    expect(blocAgent).toContain('ne recalcules jamais')
    expect(blocAgent).toContain('validation humaine')
  })

  test('l’endpoint de génération passe par l’Agent quand il est demandé', () => {
    const route = fs.readFileSync(
      path.resolve(__dirname, '..', '..', 'app', 'api', 'ia', 'generate', 'route.ts'),
      'utf8',
    )
    expect(route).toContain('executerAgentActif')
    expect(route).toContain("body.agentId")
    expect(route).toContain('maxTokens')
    expect(route).toContain('repli sur la génération directe')
  })

  test('le rapport de surveillance invoque l’Agent dédié avec l’aérodrome', () => {
    const composant = fs.readFileSync(
      path.resolve(__dirname, '..', '..', 'components', 'modules', 'surveillance', 'SurveillanceRapport.tsx'),
      'utf8',
    )
    expect(composant).toContain("agentId: options?.agentId || 'agent_rapport_surveillance_decision'")
    expect(composant).toContain('generateWithIA(prompt, { aerodromeId: aerodrome?.id })')
  })
})
