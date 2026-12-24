// lib/ia/agentsL2/executeur.ts
// Composition et exécution serveur des Agents AERORISQ (L2).
//
// Un Agent ne fait que COMPOSER des briques existantes :
//  - ses propres instructions + format de restitution ;
//  - des Skills actifs (méthodes, couche L0/L1) filtrés par confidentialité ;
//  - le RAG hybride optionnel (connaissances du Kit Inspecteur) ;
//  - une allowlist d'outils MCP en lecture seule (jamais exécutés tant que
//    l'outil n'est pas actif, autorisé pour le rôle et que la version de
//    l'Agent n'est pas active).
//
// L'exécution LLM passe EXCLUSIVEMENT par l'AI Gateway et exige
// `IA_AGENTS_ENABLED=true`. L'aperçu fonctionne même si les flags sont à false.
// Les journaux (Gateway + audit) ne contiennent jamais instructions, prompt,
// réponse ni résultat d'outil : uniquement des métadonnées techniques.

import type { SupabaseClient } from '@supabase/supabase-js'
import type { KitDocument } from '@/lib/store'
import type { NiveauConfidentialite, TacheIA } from '@/lib/ia/gateway/types'
import { executerTacheIA, GatewayIABloqueeError } from '@/lib/ia/gateway'
import { CATALOGUE_TACHES_IA } from '@/lib/ia/gateway/politique'
import { formaterContexteReglementaire, type ExtraitCite } from '@/lib/ia/rag/reglementaireRag'
import { rechercherConnaissancesHybrides } from '@/lib/ia/knowledge/rechercheHybride'
import { confidentialiteCompatible } from '@/lib/ia/skills/constantes'
import { construireBlocSkills, type SkillAFormater } from '@/lib/ia/skills/formatage'
import { filtrerDocumentsMethodologiques } from '@/lib/ia/skills/confidentialite'
import { skillsRuntimeActives } from '@/lib/ia/skills/flag'
import {
  chargerConfidentialiteDocuments,
  chargerSkillsActifs,
} from '@/lib/ia/skills/storeServeur'
import { definitionOutilMcp, estRoleMcp } from '@/lib/ia/mcp/catalogue'
import { chargerEtatsOutilsMcp } from '@/lib/ia/mcp/executeur'
import { lireFlagsRuntimeIa } from '@/lib/ia/runtimeFlags'
import type { EtatFlagsRuntimeIA } from '@/lib/ia/runtimeFlagsTypes'
import {
  detailAgentAdmin,
  ErreurAgentsAdmin,
  extraireContenuVersionAgent,
  tracerExecutionAgentRuntime,
  tracerTestAgentAdmin,
} from './adminStore'
import { chargerAgentsActifs } from './storeServeur'
import type {
  AgentJournalise,
  CompositionAgent,
  ContenuAgent,
  OutilAgentEffectif,
  SkillAgentEffectif,
  VersionAgent,
} from './types'

export interface ContexteActeurAgent {
  userId: string | null
  role: string | null
}

export interface EntreeExecutionAgent {
  agentId: string
  version?: number
  requete?: string
  executer?: boolean
}

export interface ResultatCompositionAgent {
  version: VersionAgent
  composition: CompositionAgent
  blocSkills: string
  contexteReglementaire: string
  sources: ExtraitCite[]
  promptSysteme: string
  skillsJournalises: SkillAgentEffectif[]
  avertissements: string[]
}

export interface ReponseAgentAdmin {
  mode: 'apercu' | 'execution'
  agentId: string
  version: number
  empreinte: string
  tache: TacheIA
  confidentialiteTache: NiveauConfidentialite
  composition: CompositionAgent
  prompt?: string
  blocSkills?: string
  sources?: ExtraitCite[]
  avertissements: string[]
  flags: {
    agentsRuntimeActives: boolean
    skillsRuntimeActives: boolean
    mcpRuntimeActif: boolean
  }
  reponse?: string
  fournisseur?: string
  modele?: string
  execution?: 'local' | 'cloud'
  tokens?: { prompt?: number; completion?: number; total?: number }
}

function estNiveauConfidentialite(valeur: unknown): valeur is NiveauConfidentialite {
  return valeur === 'public' || valeur === 'interne' || valeur === 'confidentiel'
}

function niveauDocumentKit(valeur: unknown): NiveauConfidentialite {
  return estNiveauConfidentialite(valeur) ? valeur : 'interne'
}

function rolesAgentAutorisesPourOutil(
  definitionRolesMax: string[],
  rolesAutorisesDb: string[],
  role: string | null,
): boolean {
  if (!estRoleMcp(role)) return false
  return definitionRolesMax.includes(role) && rolesAutorisesDb.includes(role)
}

async function chargerDocumentsKitFiltres(
  admin: SupabaseClient,
  confidentialiteTache: NiveauConfidentialite,
): Promise<{ docs: KitDocument[]; retires: number }> {
  try {
    const { data, error } = await admin.from('kit_documents').select('*')
    if (error || !Array.isArray(data)) return { docs: [], retires: 0 }
    const docs: KitDocument[] = []
    let retires = 0
    for (const brut of data as unknown as Array<Record<string, unknown>>) {
      const niveau = niveauDocumentKit(brut.confidentialite)
      if (!confidentialiteCompatible(confidentialiteTache, niveau)) {
        retires += 1
        continue
      }
      docs.push(brut as unknown as KitDocument)
    }
    return { docs, retires }
  } catch {
    return { docs: [], retires: 0 }
  }
}

async function resoudreOutilsAgent(
  admin: SupabaseClient,
  version: VersionAgent,
  identite: { confidentialiteMin: NiveauConfidentialite },
  role: string | null,
  flagMcp: boolean,
): Promise<{ outils: OutilAgentEffectif[]; avertissements: string[] }> {
  const avertissements: string[] = []
  const demandes = version.outilsMcp
  if (demandes.length === 0) return { outils: [], avertissements }

  let etats = new Map<string, { actif: boolean; rolesAutorises: string[] }>()
  try {
    etats = await chargerEtatsOutilsMcp(admin) as unknown as Map<
      string,
      { actif: boolean; rolesAutorises: string[] }
    >
  } catch {
    avertissements.push('Catalogue MCP momentanément indisponible : aucun outil ne sera mobilisé.')
  }

  const versionActive = version.statut === 'actif'
  const outils: OutilAgentEffectif[] = demandes.map((nom): OutilAgentEffectif => {
    const definition = definitionOutilMcp(nom)
    const etat = etats.get(nom)
    if (!definition) {
      return {
        nom,
        titre: nom,
        actif: false,
        roleAutorise: false,
        utilisable: false,
        raison: 'outil MCP inconnu du catalogue',
      }
    }
    const actif = etat?.actif === true
    const roleAutorise = etat
      ? rolesAgentAutorisesPourOutil(definition.rolesMax, etat.rolesAutorises, role)
      : false
    let raison: string | undefined
    if (!versionActive) raison = 'version de l’Agent non active'
    else if (!actif) raison = 'outil MCP désactivé dans le Studio'
    else if (!flagMcp) raison = 'couche MCP désactivée (flag runtime inactif)'
    else if (!roleAutorise) raison = 'rôle non autorisé pour cet outil MCP'
    const utilisable = !raison
    if (raison) {
      avertissements.push(`Outil MCP « ${nom} » non mobilisable : ${raison}.`)
    }
    return {
      nom,
      titre: definition.titre,
      actif,
      roleAutorise,
      utilisable,
      ...(raison ? { raison } : {}),
    }
  })
  return { outils, avertissements }
}

/**
 * Compose le prompt système et la description effective d'une version d'Agent.
 * Toujours sans appel LLM. Le filtre de confidentialité s'applique aux Skills
 * (plancher), aux documents méthodologiques référencés et aux documents du Kit.
 */
export async function composerAgent(
  admin: SupabaseClient,
  acteur: ContexteActeurAgent,
  version: VersionAgent,
  identite: {
    id: string
    nom: string
    description: string
    domaine: string
    tacheGateway: TacheIA
    confidentialiteMin: NiveauConfidentialite
  },
  options: {
    requete?: string
    pourExecution?: boolean
    flagsRuntime?: EtatFlagsRuntimeIA
  } = {},
): Promise<ResultatCompositionAgent> {
  const tache = CATALOGUE_TACHES_IA[identite.tacheGateway]
  if (!tache) {
    throw new ErreurAgentsAdmin('TACHE_INCONNUE', 422, 'Tâche AI Gateway inconnue pour cet Agent.')
  }
  if (!confidentialiteCompatible(tache.confidentialite, identite.confidentialiteMin)) {
    throw new ErreurAgentsAdmin(
      'CONFIDENTIALITE_INCOMPATIBLE',
      422,
      `Plancher de confidentialité de l’Agent incompatible avec la tâche « ${identite.tacheGateway } ».`,
    )
  }

  const flagsRuntime = options.flagsRuntime ?? await lireFlagsRuntimeIa(admin)
  const contenu: ContenuAgent = extraireContenuVersionAgent(version)
  const avertissements: string[] = []
  const skillIdsDemandes = [...contenu.skills]
  const skillsRetenus: SkillAgentEffectif[] = []
  const skillsIgnores: Array<{ id: string; raison: string }> = []
  let blocSkills = ''
  let skillsJournalises: SkillAgentEffectif[] = []
  let documentsRetires = 0

  const skillsActifsFlag = skillsRuntimeActives()
  const injecterSkills = !options.pourExecution || skillsActifsFlag
  if (contenu.skills.length > 0 && !injecterSkills) {
    avertissements.push('Skills non mobilisés à l’exécution : IA_SKILLS_ENABLED=false.')
    for (const id of contenu.skills) {
      skillsIgnores.push({ id, raison: 'couche Skills désactivée (IA_SKILLS_ENABLED=false)' })
    }
  } else if (contenu.skills.length > 0) {
    const chargement = await chargerSkillsActifs(admin)
    if (chargement.erreur) {
      avertissements.push('Skills momentanément indisponibles : Agent composé sans Skill.')
      for (const id of contenu.skills) {
        skillsIgnores.push({ id, raison: 'Skills momentanément indisponibles' })
      }
    } else {
      const parId = new Map(chargement.skills.map(s => [s.id, s]))
      const retenusCharges = contenu.skills
        .map(id => parId.get(id))
        .filter((s): s is NonNullable<typeof s> => Boolean(s))
      for (const id of contenu.skills) {
        const charge = parId.get(id)
        if (!charge) {
          skillsIgnores.push({ id, raison: 'Skill inactif ou introuvable' })
        } else if (!confidentialiteCompatible(tache.confidentialite, charge.confidentialiteMin)) {
          skillsIgnores.push({ id, raison: 'plancher de confidentialité du Skill incompatible' })
        }
      }
      const eligibles = retenusCharges.filter(
        s => confidentialiteCompatible(tache.confidentialite, s.confidentialiteMin),
      )

      const idsDocuments: string[] = []
      for (const skill of eligibles) {
        for (const doc of skill.contenu.documentsMethodologiques) {
          if (doc.type === 'kit_document') idsDocuments.push(doc.documentId)
        }
      }
      const niveaux = idsDocuments.length > 0
        ? await chargerConfidentialiteDocuments(admin, idsDocuments)
        : new Map<string, NiveauConfidentialite>()

      const aFormater: SkillAFormater[] = []
      for (const skill of eligibles) {
        const filtre = filtrerDocumentsMethodologiques(
          skill.contenu.documentsMethodologiques,
          tache.confidentialite,
          niveaux,
        )
        documentsRetires += filtre.retires
        aFormater.push({
          id: skill.id,
          nom: skill.nom,
          version: skill.version,
          contenu: { ...skill.contenu, documentsMethodologiques: filtre.documents },
        })
        const resume: SkillAgentEffectif = {
          id: skill.id,
          nom: skill.nom,
          version: skill.version,
          empreinte: skill.empreinte,
        }
        skillsRetenus.push(resume)
        skillsJournalises.push(resume)
      }
      if (aFormater.length > 0) {
        blocSkills = construireBlocSkills(aFormater)
        if (!blocSkills) skillsJournalises = []
      }
      if (documentsRetires > 0) {
        avertissements.push(
          `${documentsRetires} référence(s) documentaire(s) retirée(s) : confidentialité incompatible ou document non vérifiable.`,
        )
      }
    }
  }

  const { outils, avertissements: avertissementsOutils } = await resoudreOutilsAgent(
    admin,
    version,
    identite,
    acteur.role,
    flagsRuntime.mcp.actif,
  )
  avertissements.push(...avertissementsOutils)

  // RAG optionnel : connaissances filtrées par confidentialité de la tâche.
  let contexteReglementaire = ''
  let sources: ExtraitCite[] = []
  let documentsRagRetires = 0
  if (contenu.ragActif) {
    const requeteRag = (options.requete ?? '').trim()
      || `${identite.nom} ${identite.description}`.trim()
      || identite.domaine
    const { docs, retires } = await chargerDocumentsKitFiltres(admin, tache.confidentialite)
    documentsRagRetires = retires
    if (retires > 0) {
      avertissements.push(
        `${retires} document(s) du Kit écarté(s) de la recherche : confidentialité incompatible.`,
      )
    }
    if (docs.length > 0) {
      try {
        const rag = await rechercherConnaissancesHybrides(
          docs,
          { requete: requeteRag, maxChunks: 5, maxChars: 2200 },
          { admin },
        )
        sources = rag.extraits
        contexteReglementaire = rag.contexte
        if (sources.length === 0) {
          avertissements.push('Aucun extrait réglementaire pertinent trouvé pour cette demande.')
        }
      } catch {
        avertissements.push('Recherche Knowledge Layer en échec : réponse produite sans références du Kit.')
      }
    } else {
      avertissements.push('Knowledge Layer vide ou indisponible : aucun extrait réglementaire chargé.')
    }
    if (!contexteReglementaire) contexteReglementaire = formaterContexteReglementaire([])
  }

  const outilsUtilisables = outils.filter(o => o.utilisable)
  const blocOutils = outilsUtilisables.length > 0
    ? [
        'OUTILS MCP AUTORISÉS (lecture seule — allowlist de l’Agent) :',
        ...outilsUtilisables.map(o => `- ${o.nom} — ${o.titre} : ${definitionOutilMcp(o.nom)?.description ?? ''}`),
        'Tu ne peux pas exécuter d’écriture SGDA et tu ne dois jamais prétendre avoir appelé un outil sans résultat fourni.',
      ].join('\n')
    : ''

  const promptSysteme = [
    `Tu es l’Agent AERORISQ « ${identite.nom} » (${identite.id}, version ${version.version}), domaine : ${identite.domaine}.`,
    identite.description ? `Description : ${identite.description}` : '',
    'Cadre de gouvernance AERORISQ :',
    '- Tu produis une aide à la décision, jamais une décision réglementaire, une certification, une homologation, une clôture d’écart ou une sanction.',
    '- Toute écriture dans SGDA reste soumise à validation humaine ; tu ne modifies aucune donnée.',
    '- Ne cite que les références présentes dans les sources fournies ; n’invente aucune référence.',
    '- Si une information manque, indique-le explicitement.',
    'INSTRUCTIONS DE L’AGENT :',
    contenu.instructions,
    'FORMAT DE RESTITUTION :',
    contenu.formatRestitution,
    blocSkills,
    blocOutils,
    contexteReglementaire,
  ].filter(Boolean).join('\n\n')

  const composition: CompositionAgent = {
    skillIdsDemandes,
    skillsRetenus,
    skillsIgnores,
    outilsDemandes: [...contenu.outilsMcp],
    outils,
    ragActif: contenu.ragActif,
    avertissements,
    documentsRetires: documentsRetires + documentsRagRetires,
  }

  return {
    version,
    composition,
    blocSkills,
    contexteReglementaire,
    sources,
    promptSysteme,
    skillsJournalises,
    avertissements,
  }
}

async function chargerVersionEtIdentite(
  admin: SupabaseClient,
  agentId: string,
  versionDemandee?: number,
) {
  const detail = await detailAgentAdmin(admin, agentId)
  const identite = detail.agent
  const version = typeof versionDemandee === 'number' && Number.isFinite(versionDemandee)
    ? detail.versions.find(v => v.version === Math.floor(versionDemandee))
    : (detail.versions.find(v => v.version === identite.versionActive) ?? detail.versions[0])
  if (!version) {
    throw new ErreurAgentsAdmin('VERSION_INCONNUE', 404, 'Version de l’Agent introuvable.')
  }
  return { identite, version }
}

/**
 * Point d'entrée admin : aperçu de composition (toujours disponible) ou
 * exécution LLM réelle (exige IA_AGENTS_ENABLED=true, via AI Gateway).
 */
export async function executerAgentAdmin(
  admin: SupabaseClient,
  acteur: ContexteActeurAgent,
  entree: EntreeExecutionAgent,
): Promise<ReponseAgentAdmin> {
  const debut = Date.now()
  const agentId = typeof entree.agentId === 'string' ? entree.agentId.trim() : ''
  if (!agentId) {
    throw new ErreurAgentsAdmin('PARAMETRES_INVALIDS', 400, 'Identifiant d’Agent requis.')
  }
  const requete = typeof entree.requete === 'string' ? entree.requete.trim().slice(0, 4000) : ''
  if (requete.length < 2) {
    throw new ErreurAgentsAdmin('PARAMETRES_INVALIDS', 400, 'requete requise (2 caractères minimum).')
  }
  const executer = entree.executer === true

  const { identite, version } = await chargerVersionEtIdentite(admin, agentId, entree.version)
  const tache = CATALOGUE_TACHES_IA[identite.tacheGateway]
  if (!tache) {
    throw new ErreurAgentsAdmin('TACHE_INCONNUE', 422, 'Tâche AI Gateway inconnue pour cet Agent.')
  }

  const flagsRuntime = await lireFlagsRuntimeIa(admin)
  const flags: ReponseAgentAdmin['flags'] = {
    agentsRuntimeActives: flagsRuntime.agents.actif,
    skillsRuntimeActives: skillsRuntimeActives(),
    mcpRuntimeActif: flagsRuntime.mcp.actif,
  }
  const resultatComposition = await composerAgent(
    admin,
    acteur,
    version,
    identite,
    { requete, pourExecution: executer, flagsRuntime },
  )

  if (!executer) {
    return {
      mode: 'apercu',
      agentId: identite.id,
      version: version.version,
      empreinte: version.empreinte,
      tache: identite.tacheGateway,
      confidentialiteTache: tache.confidentialite,
      composition: resultatComposition.composition,
      prompt: resultatComposition.promptSysteme,
      blocSkills: resultatComposition.blocSkills,
      sources: resultatComposition.sources,
      avertissements: resultatComposition.avertissements,
      flags,
    }
  }

  if (!flags.agentsRuntimeActives) {
    throw new ErreurAgentsAdmin(
      'AGENTS_FLAG_OFF',
      409,
      'Exécution LLM des Agents désactivée (flag runtime inactif : IA_AGENTS_ENABLED=false ou pilotage Studio). L’aperçu reste disponible.',
    )
  }

  const journalAgent: AgentJournalise = {
    id: identite.id,
    version: version.version,
    empreinte: version.empreinte,
  }

  try {
    const resultat = await executerTacheIA(
      identite.tacheGateway,
      {
        messages: [
          { role: 'system', content: resultatComposition.promptSysteme },
          { role: 'user', content: requete },
        ],
        temperature: 0.2,
        max_tokens: 1200,
      },
      {
        userId: acteur.userId,
        userRole: acteur.role,
        agentId: `agent_${identite.id}`,
        metadata: {
          agents: [journalAgent],
          agents_mode: 'test_admin' as const,
          ...(resultatComposition.skillsJournalises.length > 0
            ? { skills: resultatComposition.skillsJournalises, skills_mode: 'test_admin' as const }
            : {}),
        },
      },
    )

    await tracerTestAgentAdmin(
      admin,
      acteur,
      identite.id,
      version.version,
      {
        version: version.version,
        statut: 'succes',
        duree_ms: Date.now() - debut,
        fournisseur: resultat.provider,
        modele: resultat.model,
        mode: resultat.local ? 'local' : 'cloud',
        nb_skills: resultatComposition.skillsJournalises.length,
        nb_outils: resultatComposition.composition.outils.filter(o => o.utilisable).length,
      },
    )

    return {
      mode: 'execution',
      agentId: identite.id,
      version: version.version,
      empreinte: version.empreinte,
      tache: identite.tacheGateway,
      confidentialiteTache: tache.confidentialite,
      composition: resultatComposition.composition,
      prompt: resultatComposition.promptSysteme,
      blocSkills: resultatComposition.blocSkills,
      sources: resultatComposition.sources,
      avertissements: resultatComposition.avertissements,
      flags,
      reponse: resultat.content,
      fournisseur: resultat.provider,
      modele: resultat.model,
      execution: resultat.local ? 'local' : 'cloud',
      tokens: resultat.usage
        ? {
            prompt: resultat.usage.prompt_tokens,
            completion: resultat.usage.completion_tokens,
            total: resultat.usage.total_tokens,
          }
        : undefined,
    }
  } catch (err) {
    const code = err instanceof GatewayIABloqueeError ? err.code : 'ERREUR_GATEWAY'
    await tracerTestAgentAdmin(
      admin,
      acteur,
      identite.id,
      version.version,
      {
        version: version.version,
        statut: 'echec',
        code,
        duree_ms: Date.now() - debut,
      },
    )
    if (err instanceof GatewayIABloqueeError) {
      throw new ErreurAgentsAdmin(err.code, 503, err.message)
    }
    console.error('[agents-admin] exécution en échec:', err instanceof Error ? err.message.slice(0, 160) : 'erreur')
    throw new ErreurAgentsAdmin('EXECUTION_ECHOUEE', 502, 'Exécution de l’Agent impossible via l’AI Gateway.')
  }
}

export interface ResultatExecutionAgentRuntime {
  agent: AgentJournalise
  reponse: string
  fournisseur: string
  modele: string
  execution: 'local' | 'cloud'
  composition: CompositionAgent
  sources: ExtraitCite[]
  avertissements: string[]
  validationHumaineRequise: true
}

/**
 * Exécute un Agent ACTIF pour le runtime (fraîcheur garantie : chargement
 * Supabase à chaque appel, aucun cache persistant). Fail-safe : un Agent
 * inactif/désactivé n'est jamais exécuté, et les outils MCP ne sont mobilisés
 * que s'ils sont actifs, autorisés pour le rôle et le flag MCP activé.
 */
export async function executerAgentActif(
  admin: SupabaseClient | null | undefined,
  acteur: ContexteActeurAgent,
  demande: {
    agentId: string
    requete: string
    aerodromeId?: string | null
    /** Plafond de tokens de sortie (défaut 1200 ; 4096 pour les rapports longs). */
    maxTokens?: number
    temperature?: number
    /** Longueur maximale de la requête (défaut 4000 ; jusqu'à 30000 pour un rapport). */
    maxRequete?: number
  },
): Promise<ResultatExecutionAgentRuntime> {
  const debut = Date.now()
  if (!admin) {
    throw new ErreurAgentsAdmin('AGENTS_INDISPONIBLES', 503, 'Base indisponible pour les Agents.')
  }
  const flagsRuntime = await lireFlagsRuntimeIa(admin)
  if (!flagsRuntime.agents.actif) {
    throw new ErreurAgentsAdmin(
      'AGENTS_FLAG_OFF',
      409,
      'Exécution runtime des Agents désactivée (flag runtime inactif : IA_AGENTS_ENABLED=false ou pilotage Studio).',
    )
  }
  const agentId = typeof demande.agentId === 'string' ? demande.agentId.trim() : ''
  const maxRequete = Math.max(2, Math.min(30000, Math.floor(Number(demande.maxRequete) || 4000)))
  const requete = typeof demande.requete === 'string' ? demande.requete.trim().slice(0, maxRequete) : ''
  if (!agentId || requete.length < 2) {
    throw new ErreurAgentsAdmin('PARAMETRES_INVALIDS', 400, 'Identifiant d’Agent et requête requis.')
  }

  const chargement = await chargerAgentsActifs(admin)
  if (chargement.erreur) {
    throw new ErreurAgentsAdmin('AGENTS_INDISPONIBLES', 503, 'Agents momentanément indisponibles.')
  }
  const charge = chargement.agents.find(a => a.id === agentId)
  if (!charge) {
    throw new ErreurAgentsAdmin('AGENT_INACTIF', 404, `Aucun Agent actif « ${agentId} ».`)
  }
  const tache = CATALOGUE_TACHES_IA[charge.tacheGateway]
  if (!tache) {
    throw new ErreurAgentsAdmin('TACHE_INCONNUE', 422, 'Tâche AI Gateway inconnue pour cet Agent.')
  }

  const version: VersionAgent = {
    id: `${charge.id}-v${charge.version}`,
    agentId: charge.id,
    version: charge.version,
    statut: 'actif',
    empreinte: charge.empreinte,
    creePar: null,
    validePar: null,
    valideLe: null,
    createdAt: '',
    ...charge.contenu,
  }

  const compose = await composerAgent(
    admin,
    acteur,
    version,
    {
      id: charge.id,
      nom: charge.nom,
      description: charge.description,
      domaine: charge.domaine,
      tacheGateway: charge.tacheGateway,
      confidentialiteMin: charge.confidentialiteMin,
    },
    { requete, pourExecution: true, flagsRuntime },
  )

  const journalAgent: AgentJournalise = {
    id: charge.id,
    version: charge.version,
    empreinte: charge.empreinte,
  }

  try {
    const resultat = await executerTacheIA(
      charge.tacheGateway,
      {
        messages: [
          { role: 'system', content: compose.promptSysteme },
          { role: 'user', content: requete },
        ],
        temperature: typeof demande.temperature === 'number' && Number.isFinite(demande.temperature)
          ? Math.max(0, Math.min(1, demande.temperature))
          : 0.2,
        max_tokens: Math.max(200, Math.min(4096, Math.floor(Number(demande.maxTokens) || 1200))),
      },
      {
        userId: acteur.userId,
        userRole: acteur.role,
        aerodromeId: demande.aerodromeId ?? null,
        agentId: `agent_${charge.id}`,
        metadata: {
          agents: [journalAgent],
          agents_mode: 'runtime' as const,
          ...(compose.skillsJournalises.length > 0
            ? { skills: compose.skillsJournalises, skills_mode: 'runtime' as const }
            : {}),
        },
      },
    )
    await tracerExecutionAgentRuntime(admin, acteur, charge.id, charge.version, {
      version: charge.version,
      statut: 'succes',
      duree_ms: Date.now() - debut,
      fournisseur: resultat.provider,
      modele: resultat.model,
      mode: resultat.local ? 'local' : 'cloud',
      nb_skills: compose.skillsJournalises.length,
      nb_outils: compose.composition.outils.filter(o => o.utilisable).length,
    })
    return {
      agent: journalAgent,
      reponse: resultat.content ?? '',
      fournisseur: resultat.provider,
      modele: resultat.model,
      execution: resultat.local ? 'local' : 'cloud',
      composition: compose.composition,
      sources: compose.sources,
      avertissements: compose.avertissements,
      validationHumaineRequise: true,
    }
  } catch (err) {
    const code = err instanceof GatewayIABloqueeError ? err.code : 'ERREUR_GATEWAY'
    await tracerExecutionAgentRuntime(admin, acteur, charge.id, charge.version, {
      version: charge.version,
      statut: 'echec',
      code,
      duree_ms: Date.now() - debut,
    })
    if (err instanceof GatewayIABloqueeError) {
      throw new ErreurAgentsAdmin(err.code, 503, err.message)
    }
    console.error('[agents-runtime] exécution en échec:', err instanceof Error ? err.message.slice(0, 160) : 'erreur')
    throw new ErreurAgentsAdmin('EXECUTION_ECHOUEE', 502, 'Exécution de l’Agent impossible via l’AI Gateway.')
  }
}
