// lib/ia/actions/decisionServeur.ts
// Décision d'action côté SERVEUR (Phase 2) : l'AI Gateway choisit au plus une
// action outil et ses paramètres (JSON strict validé), avec contrôle du rôle
// et journalisation ia_gateway_logs. Aucune écriture SGDA n'est faite ici :
// l'exécution reste côté client APRÈS confirmation humaine (Phase 3 = serveur).

import type { SupabaseClient } from '@supabase/supabase-js'
import { GatewayIABloqueeError, executerTacheIA } from '@/lib/ia/gateway'
import {
  construirePromptDecisionAction,
  extraireJsonObjet,
  resoudreSiteConnu,
  validerDecisionAction,
  type SiteConnu,
} from './catalogue'
import type { DecisionActionIA } from './types'

export interface EntreeDecisionServeur {
  admin: SupabaseClient
  userId: string | null
  userRole: string | null
  question: string
  historique?: Array<{ role?: unknown; content?: unknown }>
  aerodromeNom?: string
  contexte?: string
  signal?: AbortSignal
}

export interface ResultatDecisionServeur {
  ok: boolean
  decision?: DecisionActionIA
  error?: string
  code?: string
  fournisseur?: string
  modele?: string
  local?: boolean
  dureeMs?: number
}

function normaliserHistorique(
  historique: Array<{ role?: unknown; content?: unknown }> | undefined,
): Array<{ role: 'user' | 'assistant'; content: string }> {
  if (!Array.isArray(historique)) return []
  return historique
    .filter(m => (m?.role === 'user' || m?.role === 'assistant') && typeof m?.content === 'string' && m.content.trim().length > 0)
    .slice(-6)
    .map(m => ({
      role: m.role as 'user' | 'assistant',
      content: String(m.content).trim().slice(0, 2000),
    }))
}

async function chargerSitesConnus(admin: SupabaseClient): Promise<SiteConnu[]> {
  try {
    const { data, error } = await admin
      .from('aerodromes')
      .select('code_oaci, nom, region')
      .is('deleted_at', null)
      .limit(50)
    if (error || !Array.isArray(data)) return []
    return (data as Array<Record<string, unknown>>)
      .map(row => ({
        code_oaci: String(row.code_oaci ?? '').trim(),
        nom: String(row.nom ?? '').trim(),
        region: row.region ? String(row.region) : null,
      }))
      .filter(s => s.code_oaci && s.nom)
  } catch {
    return []
  }
}

export async function deciderActionServeur(entree: EntreeDecisionServeur): Promise<ResultatDecisionServeur> {
  const question = String(entree.question ?? '').trim()
  if (!question) {
    return { ok: false, code: 'QUESTION_MANQUANTE', error: 'Question requise.' }
  }

  const sites = await chargerSitesConnus(entree.admin)
  const systemPrompt = construirePromptDecisionAction(sites)
  const contexteUtilisateur = [
    `=== DEMANDE DE L'INSPECTEUR ===`,
    question,
    entree.aerodromeNom ? `Aérodrome sélectionné dans l'interface : ${String(entree.aerodromeNom).trim().slice(0, 200)}` : '',
    entree.contexte ? `Contexte de travail : ${String(entree.contexte).trim().slice(0, 500)}` : '',
  ].filter(Boolean).join('\n')

  try {
    const resultat = await executerTacheIA(
      'chat_interne',
      {
        messages: [
          { role: 'system', content: systemPrompt },
          ...normaliserHistorique(entree.historique),
          { role: 'user', content: contexteUtilisateur },
        ],
        temperature: 0.1,
        max_tokens: 700,
        response_format: { type: 'json_object' },
        think: false,
      },
      {
        userId: entree.userId,
        userRole: entree.userRole,
        agentId: 'copilote',
        signal: entree.signal,
        metadata: { processus: 'decision_action', phase: '2_decision_serveur' },
      },
    )

    const brut = extraireJsonObjet(resultat.content || '')
    if (!brut) {
      return {
        ok: false,
        code: 'DECISION_ILLISIBLE',
        error: 'Le modèle n’a pas renvoyé une décision JSON exploitable.',
        fournisseur: resultat.provider,
        modele: resultat.model,
        local: resultat.local,
        dureeMs: resultat.dureeMs,
      }
    }

    const validation = validerDecisionAction(brut, { role: entree.userRole })
    if (!validation.ok) {
      return {
        ok: false,
        code: validation.code,
        error: validation.message,
        fournisseur: resultat.provider,
        modele: resultat.model,
        local: resultat.local,
        dureeMs: resultat.dureeMs,
      }
    }

    const decision = { ...validation.decision }
    if (decision.outil !== 'aucune' && decision.parametres.site && sites.length > 0) {
      decision.parametres = {
        ...decision.parametres,
        site: resoudreSiteConnu(decision.parametres.site, sites),
      }
    }

    return {
      ok: true,
      decision,
      fournisseur: resultat.provider,
      modele: resultat.model,
      local: resultat.local,
      dureeMs: resultat.dureeMs,
    }
  } catch (error) {
    const code = error instanceof GatewayIABloqueeError ? error.code : 'ALL_PROVIDERS_FAILED'
    return {
      ok: false,
      code,
      error: error instanceof Error ? error.message : 'Décision IA indisponible.',
    }
  }
}
