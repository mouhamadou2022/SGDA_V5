// lib/ia/orchestrateur/orchestrateurTaches.ts
// Coordinateur d'exécution de l'AERORISQ AI Orchestrator (serveur).
// Réutilise les briques existantes, sans dupliquer aucun modèle ni agent :
//  - plan : planificateur (agents existants + modelOrchestrator + tâches gateway) ;
//  - connaissances : Knowledge Layer / RAG hybride existant ;
//  - exécution : AI Gateway souverain existant (local-first, kill switches, logs) ;
//  - gouvernance : sortie toujours soumise à validation humaine.

import type { SupabaseClient } from '@supabase/supabase-js'
import type { KitDocument } from '@/lib/store'
import { executerTacheIA } from '@/lib/ia/gateway'
import { formaterContexteReglementaire, type ExtraitCite } from '@/lib/ia/rag/reglementaireRag'
import { rechercherConnaissancesHybrides } from '@/lib/ia/knowledge/rechercheHybride'
import { planifierOrchestrationIA } from './planificateur'
import { definitionOutilMcp } from '@/lib/ia/mcp/catalogue'
import { ErreurMcp, executerOutilMcp } from '@/lib/ia/mcp/executeur'
import { chargerMemoireCorrections, moduleCorrectionsParDefaut } from '@/lib/ia/corrections/memoireCorrections'
import { skillsRuntimeActives, limitesSkillsDepuisEnv } from '@/lib/ia/skills/flag'
import {
  chargerConfidentialiteDocuments,
  chargerSkillsActifs,
  type SkillCharge,
} from '@/lib/ia/skills/storeServeur'
import { construireBlocSkills, type SkillAFormater } from '@/lib/ia/skills/formatage'
import { filtrerDocumentsMethodologiques } from '@/lib/ia/skills/confidentialite'
import type { NiveauConfidentialite } from '@/lib/ia/gateway/types'
import type { SkillJournalise } from '@/lib/ia/skills/types'
import type {
  DemandeOrchestrateur,
  OutilOrchestrateurJournalise,
  PlanOrchestrationIA,
  ResultatOrchestrationIA,
} from './typesTaches'

export interface ContexteExecutionOrchestrateur {
  admin?: SupabaseClient | null
  userId?: string | null
  userRole?: string | null
  aerodromeId?: string | null
  /** Active la lecture des données SGDA via les outils MCP (lecture seule). */
  utiliserOutils?: boolean
  /** Active la mémoire des corrections utilisateurs validées. */
  utiliserCorrections?: boolean
  /** Signal d'annulation propagé jusqu'au provider LLM. */
  signal?: AbortSignal
  /** Callback palette pour le rendu en flux (NDJSON côté route). */
  onToken?: (texte: string) => void
  /** Plan transmis dès qu'il est prêt (affichage ergonomique du plan de mission). */
  onPlan?: (plan: PlanOrchestrationIA) => void
}

const MAX_HISTORIQUE = 6

function construirePromptSysteme(
  plan: PlanOrchestrationIA,
  contexteReglementaire: string,
  blocSkills = '',
  blocContexte = '',
  siteCible?: string,
): string {
  const agent = plan.agentPrincipal
  const associes = plan.agentsAssocies.length > 0
    ? `Agents existants mobilisables en seconde lecture : ${plan.agentsAssocies.map(a => `${a.nom} (${a.id})`).join(', ')}.`
    : ''
  const modele = plan.modeleAnalyse
    ? `Le modelOrchestrator existant recommande le modèle ${plan.modeleAnalyse.selected} (confiance ${plan.modeleAnalyse.confidence}) : ${plan.modeleAnalyse.reason}.`
    : ''

  return [
    "Tu es AERORISQ, le copilote d'inspection de l'ANACIM Sénégal.",
    `Tu coordonnes l'agent existant « ${agent.nom} » (${agent.id}) : ${agent.description}`,
    associes,
    modele,
    'Règles de gouvernance :',
    "- Tu produis une aide à la décision, jamais une décision réglementaire, une certification, une homologation, une clôture d'écart ou une sanction.",
    '- Tu ne prétends pas exécuter une écriture : toute action doit être validée par un inspecteur humain.',
    '- Appuie chaque référence réglementaire uniquement sur les extraits fournis ci-dessous ; n’invente aucune référence.',
    '- Si une information manque, dis-le explicitement au lieu de la supposer.',
    '- Les données SGDA fournies ci-dessous sont la source de vérité ; en cas de divergence, privilégie les données MCP live les plus récentes.',
    siteCible
      ? `Site ciblé par la question : ${siteCible}. Ne mobilise et n’attribue que les données de ce site ; ignore les données des autres sites. Si aucune donnée n’existe pour ce site, dis-le explicitement sans emprunter les données d’un autre site.`
      : '',
    '- Réponds en français, de façon structurée et concise.',
    blocSkills,
    blocContexte,
    contexteReglementaire,
  ].filter(Boolean).join('\n')
}

interface AppelOutilPrevu {
  nom: string
  args: Record<string, unknown>
}

function siteDepuisDemande(requete: string, demande: DemandeOrchestrateur): string | undefined {
  const nom = typeof demande.aerodromeNom === 'string' ? demande.aerodromeNom.trim() : ''
  if (nom) return nom
  const exclus = new Set(['OACI', 'ICAO', 'DGAC', 'AESA', 'EASA', 'RAS', 'SGS'])
  const codes = requete.toUpperCase().match(/\b[A-Z]{4}\b/g) ?? []
  return codes.find(code => !exclus.has(code))
}

function choisirAppelsOutils(
  plan: PlanOrchestrationIA,
  requete: string,
  demande: DemandeOrchestrateur,
): AppelOutilPrevu[] {
  const site = siteDepuisDemande(requete, demande)
  const limite = 8
  const avecSite = site ? { site } : {}
  switch (plan.intention) {
    case 'risque':
      return site
        ? [{ nom: 'sgda_profil_risque', args: { site } }]
        : [{ nom: 'sgda_lister_aerodromes', args: { limite: 10 } }]
    case 'ecart':
      return [{ nom: 'sgda_lister_ecarts', args: { ...avecSite, limite } }]
    case 'surveillance':
      return [{ nom: 'sgda_etat_surveillances', args: { ...avecSite, limite } }]
    case 'planning':
      return [{ nom: 'sgda_etat_planning', args: { ...avecSite, limite } }]
    case 'certification':
      return [{ nom: 'sgda_certifications_homologations', args: { type: 'certification', ...avecSite, limite } }]
    case 'homologation':
      return [{ nom: 'sgda_certifications_homologations', args: { type: 'homologation', ...avecSite, limite } }]
    case 'evenement':
      return [{ nom: 'sgda_lister_evenements', args: { ...avecSite, limite } }]
    case 'dossier':
      return [{ nom: 'sgda_lister_dossiers', args: { limite } }]
    case 'formation':
      return [{ nom: 'sgda_lister_formations', args: { limite } }]
    default:
      return []
  }
}

function blocContexteClient(demande: DemandeOrchestrateur): string {
  const ctx = demande.contexte && typeof demande.contexte === 'object'
    ? demande.contexte as Record<string, unknown>
    : {}
  const donnees = typeof ctx.donneesApplication === 'string' ? ctx.donneesApplication.trim() : ''
  const sources = Array.isArray(ctx.sourcesApplication)
    ? ctx.sourcesApplication.filter((s): s is string => typeof s === 'string').slice(0, 12)
    : []
  const instructions = typeof ctx.instructions === 'string' ? ctx.instructions.trim().slice(0, 1000) : ''
  const morceaux: string[] = []
  if (instructions) morceaux.push(`Consigne de l'inspecteur : ${instructions}`)
  if (donnees) {
    morceaux.push(
      `=== DONNÉES RÉELLES DE L'APPLICATION SGDA (contexte interface) ===\n${donnees.slice(0, 8000)}\n=== FIN DONNÉES APPLICATION ===`,
    )
  }
  if (sources.length > 0) morceaux.push(`Sources application : ${sources.join(', ')}`)
  return morceaux.join('\n\n')
}

async function chargerContexteOutilsMcp(
  plan: PlanOrchestrationIA,
  requete: string,
  demande: DemandeOrchestrateur,
  contexte: ContexteExecutionOrchestrateur,
): Promise<{
  bloc: string
  outils: OutilOrchestrateurJournalise[]
  avertissements: string[]
}> {
  const resultat = { bloc: '', outils: [] as OutilOrchestrateurJournalise[], avertissements: [] as string[] }
  if (!contexte.admin) return resultat
  const appels = choisirAppelsOutils(plan, requete, demande)
  if (appels.length === 0) return resultat
  const role = contexte.userRole ?? null
  const donnees: Array<{ outil: string; donnees: unknown }> = []

  for (const appel of appels) {
    const definition = definitionOutilMcp(appel.nom)
    if (!definition) continue
    if (!role || !(definition.rolesMax as readonly string[]).includes(role)) {
      resultat.outils.push({ nom: appel.nom, statut: 'ignore' })
      if (plan.intention === 'dossier') {
        resultat.avertissements.push('Les dossiers techniques détaillés ne sont pas accessibles pour ce rôle.')
      }
      continue
    }
    try {
      const valeur = await executerOutilMcp(
        {
          admin: contexte.admin,
          acteur: { userId: contexte.userId ?? null, role },
          aerodromeId: contexte.aerodromeId ?? null,
        },
        appel.nom,
        appel.args,
      )
      donnees.push({ outil: appel.nom, donnees: valeur })
      resultat.outils.push({ nom: appel.nom, statut: 'succes' })
    } catch (err) {
      if (err instanceof ErreurMcp) {
        if (err.code === 'ROLE_NON_AUTORISE') {
          resultat.outils.push({ nom: appel.nom, statut: 'ignore' })
          if (plan.intention === 'dossier') {
            resultat.avertissements.push('Les dossiers techniques détaillés ne sont pas accessibles pour ce rôle.')
          }
        } else if (err.code === 'OUTIL_INACTIF' || err.code === 'MCP_FLAG_OFF' || err.code === 'MCP_DB_ABSENTE') {
          resultat.outils.push({ nom: appel.nom, statut: 'ignore' })
          resultat.avertissements.push(`Outil MCP « ${appel.nom} » indisponible (non activé) : réponse produite sans données live.`)
        } else {
          resultat.outils.push({ nom: appel.nom, statut: 'erreur' })
          resultat.avertissements.push(`Outil MCP « ${appel.nom} » en échec : réponse produite sans ses données.`)
        }
      } else {
        resultat.outils.push({ nom: appel.nom, statut: 'erreur' })
        resultat.avertissements.push(`Outil MCP « ${appel.nom} » en échec : réponse produite sans ses données.`)
      }
    }
  }

  if (donnees.length > 0) {
    const json = JSON.stringify(donnees, null, 2)
    resultat.bloc =
      `=== DONNÉES RÉELLES SGDA (outils MCP lecture seule) ===\n${json.slice(0, 12000)}\n=== FIN DONNÉES MCP ===\n`
      + "RÈGLE : utilise uniquement ces données et les extraits fournis ; cite les codes, références et chiffres exacts ; n'invente aucune donnée absente."
  }
  return resultat
}

/**
 * Exécute une demande via l'orchestrateur : planification, RAG hybride si requis,
 * puis appel du AI Gateway avec l'agent existant comme identité de routage.
 */
export async function executerOrchestrationIA(
  demande: DemandeOrchestrateur,
  contexte: ContexteExecutionOrchestrateur = {},
): Promise<ResultatOrchestrationIA> {
  const requete = (demande.requete || '').trim()
  if (!requete) throw new Error('requete requise')

  // Skills : chargés dynamiquement UNIQUEMENT si le flag est actif.
  const flagSkills = skillsRuntimeActives()
  let skillsCharges: SkillCharge[] = []
  let skillsIndisponibles = false
  if (flagSkills && contexte.admin) {
    const chargement = await chargerSkillsActifs(contexte.admin)
    if (chargement.erreur) skillsIndisponibles = true
    else skillsCharges = chargement.skills
  }

  const plan = planifierOrchestrationIA(
    { ...demande, requete },
    flagSkills ? { skillsActifs: skillsCharges, limites: limitesSkillsDepuisEnv() } : undefined,
  )
  contexte.onPlan?.(plan)
  const avertissements: string[] = []
  if (skillsIndisponibles) {
    avertissements.push('Compétences AERORISQ momentanément indisponibles : réponse produite sans Skill.')
  }
  let sources: ExtraitCite[] = []
  let contexteReglementaire = ''
  let moteurRag: string | null = null

  if (plan.ragRequis) {
    let docs: KitDocument[] = []
    if (contexte.admin) {
      try {
        const { data, error } = await contexte.admin.from('kit_documents').select('*')
        if (!error && Array.isArray(data)) docs = data as KitDocument[]
        else if (error) avertissements.push('Knowledge Layer indisponible : Kit Inspecteur non chargé.')
      } catch {
        avertissements.push('Knowledge Layer indisponible : Kit Inspecteur non chargé.')
      }
    } else {
      avertissements.push('Aucun accès base pour le Knowledge Layer : contexte réglementaire absent.')
    }

    if (docs.length > 0) {
      try {
        const rag = await rechercherConnaissancesHybrides(
          docs,
          {
            requete,
            domaines: demande.domaines,
            maxChunks: 5,
            maxChars: 2200,
          },
          { admin: contexte.admin ?? null },
        )
        sources = rag.extraits
        contexteReglementaire = rag.contexte
        moteurRag = rag.moteur
        if (sources.length === 0) {
          avertissements.push('Aucun extrait réglementaire pertinent trouvé pour cette demande.')
        }
      } catch {
        avertissements.push('Recherche Knowledge Layer en échec : réponse produite sans références du Kit.')
      }
    }

    if (!contexteReglementaire) {
      contexteReglementaire = formaterContexteReglementaire([])
    }
  }

  // Skills : injection du bloc méthodologique uniquement si le flag est actif
  // et qu'au moins un Skill a été retenu. Vérification de confidentialité des
  // documents référencés (sinon la référence est retirée — fail-safe).
  let blocSkills = ''
  let skillsJournalises: SkillJournalise[] | undefined
  if (flagSkills && plan.skills && plan.skills.length > 0 && skillsCharges.length > 0) {
    const chargeParId = new Map(skillsCharges.map(s => [s.id, s]))
    const idsDocuments: string[] = []
    for (const skill of plan.skills) {
      const charge = chargeParId.get(skill.id)
      if (!charge) continue
      for (const doc of charge.contenu.documentsMethodologiques) {
        if (doc.type === 'kit_document') idsDocuments.push(doc.documentId)
      }
    }
    const niveauxDocuments: Map<string, NiveauConfidentialite> = idsDocuments.length > 0
      ? await chargerConfidentialiteDocuments(contexte.admin, idsDocuments)
      : new Map<string, NiveauConfidentialite>()
    const aFormater: SkillAFormater[] = []
    const retenus: SkillJournalise[] = []
    let referencesRetirees = 0
    for (const skill of plan.skills) {
      const charge = chargeParId.get(skill.id)
      if (!charge) continue
      const filtre = filtrerDocumentsMethodologiques(
        charge.contenu.documentsMethodologiques,
        plan.confidentialiteTache,
        niveauxDocuments,
      )
      referencesRetirees += filtre.retires
      aFormater.push({
        id: charge.id,
        nom: charge.nom,
        version: charge.version,
        contenu: { ...charge.contenu, documentsMethodologiques: filtre.documents },
      })
      retenus.push({ id: charge.id, version: skill.version, empreinte: skill.empreinte })
    }
    if (aFormater.length > 0) {
      blocSkills = construireBlocSkills(aFormater)
      if (blocSkills) skillsJournalises = retenus
    }
    if (referencesRetirees > 0) {
      avertissements.push('Certaines références documentaires d’un Skill ont été écartées (confidentialité de la tâche).')
    }
  }

  if (plan.modeleAnalyse && plan.modeleAnalyse.confidence < 40) {
    avertissements.push(
      `Confiance faible du modèle recommandé (${plan.modeleAnalyse.selected}, ${plan.modeleAnalyse.confidence}).`,
    )
  }

  // Données réelles : contexte fourni par l'interface + lecture MCP lecture seule.
  const contexteClient = blocContexteClient(demande)
  let outilsJournalises: OutilOrchestrateurJournalise[] | undefined
  let blocOutils = ''
  if (contexte.utiliserOutils === true && contexte.admin) {
    const outilsContexte = await chargerContexteOutilsMcp(plan, requete, demande, contexte)
    avertissements.push(...outilsContexte.avertissements)
    blocOutils = outilsContexte.bloc
    if (outilsContexte.outils.length > 0) outilsJournalises = outilsContexte.outils
  }
  // Mémoire des corrections validées : injectée en few-shot ciblé.
  let blocCorrections = ''
  let correctionsUtilisees: string[] = []
  if (contexte.utiliserCorrections === true && contexte.admin) {
    const moduleCorrection = moduleCorrectionsParDefaut(demande.agentId, demande.module)
    const memoire = await chargerMemoireCorrections(contexte.admin, {
      question: requete,
      module: moduleCorrection,
      agentId: demande.agentId || 'copilote',
      intention: plan.intention,
      aerodromeId: demande.aerodromeId ?? contexte.aerodromeId ?? null,
    })
    blocCorrections = memoire.bloc
    correctionsUtilisees = memoire.ids
  }
  const blocContexte = [blocCorrections, contexteClient, blocOutils].filter(Boolean).join('\n\n')
  const siteCible = siteDepuisDemande(requete, demande)

  const messages: Array<{ role: string; content: string }> = [
    { role: 'system', content: construirePromptSysteme(plan, contexteReglementaire, blocSkills, blocContexte, siteCible) },
  ]
  const historique = Array.isArray(demande.historique)
    ? demande.historique.slice(-MAX_HISTORIQUE)
    : []
  for (const m of historique) {
    if ((m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim()) {
      messages.push({ role: m.role, content: m.content })
    }
  }
  messages.push({ role: 'user', content: requete })

  const result = await executerTacheIA(
    plan.tacheGateway,
    {
      messages,
      temperature: 0.2,
      max_tokens: Math.max(200, Math.min(4096, demande.maxTokens ?? 3500)),
    },
    {
      userId: contexte.userId ?? null,
      userRole: contexte.userRole ?? null,
      aerodromeId: contexte.aerodromeId ?? demande.aerodromeId ?? null,
      agentId: plan.agentPrincipal.id,
      signal: contexte.signal,
      ...(contexte.onToken ? { onToken: contexte.onToken } : {}),
      metadata: {
        orchestrateur: true,
        intention: plan.intention,
        ragRequis: plan.ragRequis,
        moteurRag,
        modeleAnalyse: plan.modeleAnalyse?.selected ?? null,
        ...(skillsJournalises ? { skills: skillsJournalises, skills_mode: 'runtime' as const } : {}),
        ...(outilsJournalises ? { outils: outilsJournalises, outils_mode: 'mcp_lecture' as const } : {}),
        ...(correctionsUtilisees.length > 0 ? { corrections_utilisees: correctionsUtilisees } : {}),
      },
    },
  )

  return {
    id: `orchestrateur-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    horodatage: new Date().toISOString(),
    intention: plan.intention,
    plan,
    reponse: result.content,
    sources,
    ...(outilsJournalises ? { outils: outilsJournalises } : {}),
    ...(correctionsUtilisees.length > 0 ? { correctionsUtilisees } : {}),
    fournisseur: result.provider,
    modele: result.model,
    mode: result.local ? 'local' : 'cloud',
    tokens: result.usage
      ? {
          prompt: result.usage.prompt_tokens,
          completion: result.usage.completion_tokens,
          total: result.usage.total_tokens,
        }
      : undefined,
    validationHumaineRequise: true,
    avertissements,
  }
}
