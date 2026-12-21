// lib/ia/agentsL2/validation.ts
// Validation pure des Agents AERORISQ (client + serveur).
// Normalisation canonique avant empreinte/enregistrement, complétude
// technique exigée pour la validation et l'activation. La validation
// technique n'est pas une certification réglementaire.

import { z } from 'zod'
import { CATALOGUE_TACHES_IA } from '@/lib/ia/gateway/politique'
import { confidentialiteCompatible, estTacheSkillAutorisee } from '@/lib/ia/skills/constantes'
import { estOutilMcpConnu } from '@/lib/ia/mcp/catalogue'
import {
  BORNES_AGENT,
  MAX_OUTILS_AGENT,
  MAX_SKILLS_AGENT,
  type ContenuAgent,
  type IdentiteAgent,
  type StatutAgent,
} from './types'

export type ResultatValidationAgent<T> =
  | { ok: true; data: T }
  | { ok: false; erreurs: string[] }

const ID_SKILL = /^[a-z0-9_]{3,64}$/

function messagesZod(error: z.ZodError): string[] {
  return error.issues.slice(0, 12).map(issue => {
    const chemin = issue.path.length > 0 ? `${issue.path.join('.')} : ` : ''
    return `${chemin}${issue.message}`
  })
}

const schemaIdentite = z.object({
  id: z.string().regex(ID_SKILL, 'identifiant invalide (a-z, 0-9, _ ; 3 à 64 caractères)'),
  nom: z.string().trim().min(3, 'nom trop court').max(BORNES_AGENT.nomMax, 'nom trop long'),
  description: z.string().trim().max(BORNES_AGENT.descriptionMax, 'description trop longue').default(''),
  domaine: z.string().trim().min(2, 'domaine requis').max(BORNES_AGENT.domaineMax, 'domaine trop long'),
  tacheGateway: z.string().refine(estTacheSkillAutorisee, 'tâche AI Gateway inconnue'),
  confidentialiteMin: z.enum(['public', 'interne', 'confidentiel']).default('interne'),
  priorite: z.number().int().min(-100).max(100).default(0),
})

const schemaContenu = z.object({
  instructions: z.string().trim().max(BORNES_AGENT.instructionsMax, 'instructions trop longues').default(''),
  formatRestitution: z.string().trim().max(BORNES_AGENT.formatMax, 'format de restitution trop long').default(''),
  skills: z.array(
    z.string().trim().regex(ID_SKILL, 'identifiant de Skill invalide'),
  ).max(MAX_SKILLS_AGENT, 'trop de Skills composés').default([]),
  ragActif: z.boolean().default(false),
  outilsMcp: z.array(z.string().trim()).max(MAX_OUTILS_AGENT, 'trop d’outils MCP déclarés').default([]),
}).superRefine((valeur, ctx) => {
  const vusSkills = new Set<string>()
  for (const skill of valeur.skills) {
    if (vusSkills.has(skill)) {
      ctx.addIssue({ code: 'custom', path: ['skills'], message: `Skill dupliqué : ${skill}` })
    }
    vusSkills.add(skill)
  }
  const vusOutils = new Set<string>()
  for (const outil of valeur.outilsMcp) {
    if (!estOutilMcpConnu(outil)) {
      ctx.addIssue({ code: 'custom', path: ['outilsMcp'], message: `Outil MCP inconnu : ${outil}` })
    }
    if (vusOutils.has(outil)) {
      ctx.addIssue({ code: 'custom', path: ['outilsMcp'], message: `Outil MCP dupliqué : ${outil}` })
    }
    vusOutils.add(outil)
  }
})

export function normaliserContenuAgent(contenu: ContenuAgent): ContenuAgent {
  const uniques = (liste: string[]) => Array.from(new Set(liste.map(v => v.trim()).filter(Boolean)))
  return {
    instructions: (contenu.instructions ?? '').trim(),
    formatRestitution: (contenu.formatRestitution ?? '').trim(),
    skills: uniques(contenu.skills ?? []).sort(),
    ragActif: contenu.ragActif === true,
    outilsMcp: uniques(contenu.outilsMcp ?? []).sort(),
  }
}

export function validerIdentiteAgent(input: unknown): ResultatValidationAgent<IdentiteAgent> {
  const resultat = schemaIdentite.safeParse(input)
  if (!resultat.success) return { ok: false, erreurs: messagesZod(resultat.error) }
  return {
    ok: true,
    data: {
      ...resultat.data,
      tacheGateway: resultat.data.tacheGateway as IdentiteAgent['tacheGateway'],
    },
  }
}

export function validerContenuAgent(input: unknown): ResultatValidationAgent<ContenuAgent> {
  const resultat = schemaContenu.safeParse(input)
  if (!resultat.success) return { ok: false, erreurs: messagesZod(resultat.error) }
  return {
    ok: true,
    data: normaliserContenuAgent(resultat.data as ContenuAgent),
  }
}

/** Complétude technique exigée pour valider/activer une version d'Agent. */
export function verifierCompletudeTechniqueAgent(
  identite: Pick<IdentiteAgent, 'tacheGateway' | 'confidentialiteMin'>,
  contenu: ContenuAgent,
): string[] {
  const erreurs: string[] = []
  if ((contenu.instructions ?? '').trim().length < BORNES_AGENT.instructionsMin) {
    erreurs.push(`instructions trop courtes (${BORNES_AGENT.instructionsMin} caractères minimum)`)
  }
  if ((contenu.formatRestitution ?? '').trim().length < BORNES_AGENT.formatMin) {
    erreurs.push(`format de restitution requis (${BORNES_AGENT.formatMin} caractères minimum)`)
  }
  const tache = CATALOGUE_TACHES_IA[identite.tacheGateway]
  if (!tache) {
    erreurs.push('tâche AI Gateway inconnue')
  } else if (!confidentialiteCompatible(tache.confidentialite, identite.confidentialiteMin)) {
    erreurs.push(
      `plancher de confidentialité « ${identite.confidentialiteMin} » incompatible avec la tâche « ${identite.tacheGateway} » (${tache.confidentialite})`,
    )
  }
  for (const outil of contenu.outilsMcp ?? []) {
    if (!estOutilMcpConnu(outil)) {
      erreurs.push(`outil MCP inconnu : ${outil}`)
    }
  }
  return erreurs
}

export function estStatutAgentValide(valeur: unknown): valeur is StatutAgent {
  return valeur === 'brouillon' || valeur === 'valide' || valeur === 'actif' || valeur === 'desactive'
}
