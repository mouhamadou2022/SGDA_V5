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
  PlanOrchestrationIA,
  ResultatOrchestrationIA,
} from './typesTaches'

export interface ContexteExecutionOrchestrateur {
  admin?: SupabaseClient | null
  userId?: string | null
  userRole?: string | null
  aerodromeId?: string | null
  /** Signal d'annulation propagé jusqu'au provider LLM. */
  signal?: AbortSignal
}

const MAX_HISTORIQUE = 6

function construirePromptSysteme(
  plan: PlanOrchestrationIA,
  contexteReglementaire: string,
  blocSkills = '',
): string {
  const agent = plan.agentPrincipal
  const associes = plan.agentsAssocies.length > 0
    ? `Agents existants mobilisables en seconde lecture : ${plan.agentsAssocies.map(a => `${a.nom} (${a.id})`).join(', ')}.`
    : ''
  const modele = plan.modeleAnalyse
    ? `Le modelOrchestrator existant recommande le modèle ${plan.modeleAnalyse.selected} (confiance ${plan.modeleAnalyse.confidence}) : ${plan.modeleAnalyse.reason}.`
    : ''

  return [
    "Tu es l'orchestrateur AERORISQ de l'ANACIM Sénégal.",
    `Tu coordonnes l'agent existant « ${agent.nom} » (${agent.id}) : ${agent.description}`,
    associes,
    modele,
    'Règles de gouvernance :',
    "- Tu produis une aide à la décision, jamais une décision réglementaire, une certification, une homologation, une clôture d'écart ou une sanction.",
    '- Tu ne prétends pas exécuter une écriture : toute action doit être validée par un inspecteur humain.',
    '- Appuie chaque référence réglementaire uniquement sur les extraits fournis ci-dessous ; n’invente aucune référence.',
    '- Si une information manque, dis-le explicitement au lieu de la supposer.',
    '- Réponds en français, de façon structurée et concise.',
    blocSkills,
    contexteReglementaire,
  ].filter(Boolean).join('\n')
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

  const messages: Array<{ role: string; content: string }> = [
    { role: 'system', content: construirePromptSysteme(plan, contexteReglementaire, blocSkills) },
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
      max_tokens: Math.max(200, Math.min(4096, demande.maxTokens ?? 1500)),
    },
    {
      userId: contexte.userId ?? null,
      userRole: contexte.userRole ?? null,
      aerodromeId: contexte.aerodromeId ?? demande.aerodromeId ?? null,
      agentId: plan.agentPrincipal.id,
      signal: contexte.signal,
      metadata: {
        orchestrateur: true,
        intention: plan.intention,
        ragRequis: plan.ragRequis,
        moteurRag,
        modeleAnalyse: plan.modeleAnalyse?.selected ?? null,
        ...(skillsJournalises ? { skills: skillsJournalises, skills_mode: 'runtime' as const } : {}),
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
