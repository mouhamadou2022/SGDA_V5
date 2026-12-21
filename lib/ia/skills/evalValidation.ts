// lib/ia/skills/evalValidation.ts
// Validation pure des jeux de tests inspecteurs et de leurs cas.
// Les listes sont normalisées (trim, dédoublonnage insensible casse/accents).

import { z } from 'zod'
import { normaliserTexteSkill, type ResultatValidation } from './validation'
import { MAX_CAS_PAR_JEU } from './evalTypes'
import type { EntreeCasEvaluation, EntreeJeuEvaluation } from './evalTypes'

function messagesZod(error: z.ZodError): string[] {
  return error.issues.slice(0, 12).map(issue => {
    const chemin = issue.path.length > 0 ? `${issue.path.join('.')} : ` : ''
    return `${chemin}${issue.message}`
  })
}

function liste(max: number, longueurMax: number, libelle: string) {
  return z.array(
    z.string().trim().min(2, `${libelle} : élément trop court`)
      .max(longueurMax, `${libelle} : élément trop long`),
  ).max(max, `trop d’éléments pour ${libelle}`).default([])
}

function dedoublonner(valeurs: string[] | undefined): string[] {
  const vus = new Set<string>()
  const sortie: string[] = []
  for (const valeur of valeurs ?? []) {
    const texte = (valeur ?? '').trim()
    if (!texte) continue
    const cle = normaliserTexteSkill(texte)
    if (!cle || vus.has(cle)) continue
    vus.add(cle)
    sortie.push(texte)
  }
  return sortie
}

const schemaJeu = z.object({
  nom: z.string().trim().min(3, 'nom trop court').max(120, 'nom trop long'),
  description: z.string().trim().max(1000, 'description trop longue').default(''),
  domaine: z.string().trim().max(60, 'domaine trop long').default(''),
})

const schemaCas = z.object({
  titre: z.string().trim().min(3, 'titre trop court').max(160, 'titre trop long'),
  demande: z.string().trim().min(5, 'demande trop courte').max(4000, 'demande trop longue'),
  contexte: z.string().trim().max(4000, 'contexte trop long').default(''),
  attendus: liste(20, 240, 'points attendus'),
  referencesAttendues: liste(10, 200, 'références attendues'),
  interdits: liste(20, 200, 'éléments interdits'),
  sectionsAttendues: liste(10, 120, 'sections attendues'),
  motsClesSujet: liste(10, 120, 'mots-clés de sujet'),
  actif: z.boolean().default(true),
  ordre: z.number().int().min(0).max(9999).default(0),
}).superRefine((valeur, ctx) => {
  const signaux = [
    valeur.attendus,
    valeur.referencesAttendues,
    valeur.interdits,
    valeur.sectionsAttendues,
    valeur.motsClesSujet,
  ]
  if (signaux.every(listeValeurs => listeValeurs.length === 0)) {
    ctx.addIssue({
      code: 'custom',
      path: ['attendus'],
      message: 'renseignez au moins un signal d’évaluation (point attendu, référence, section, mot-clé ou interdit)',
    })
  }
})

export function validerJeuEvaluation(input: unknown): ResultatValidation<EntreeJeuEvaluation> {
  const resultat = schemaJeu.safeParse(input)
  if (!resultat.success) return { ok: false, erreurs: messagesZod(resultat.error) }
  return { ok: true, data: resultat.data }
}

export function normaliserCasEvaluation(cas: EntreeCasEvaluation): EntreeCasEvaluation {
  return {
    titre: (cas.titre ?? '').trim(),
    demande: (cas.demande ?? '').trim(),
    contexte: (cas.contexte ?? '').trim(),
    attendus: dedoublonner(cas.attendus),
    referencesAttendues: dedoublonner(cas.referencesAttendues),
    interdits: dedoublonner(cas.interdits),
    sectionsAttendues: dedoublonner(cas.sectionsAttendues),
    motsClesSujet: dedoublonner(cas.motsClesSujet),
    actif: cas.actif !== false,
    ordre: Number.isFinite(cas.ordre) ? Math.max(0, Math.floor(Number(cas.ordre))) : 0,
  }
}

export function validerCasEvaluation(input: unknown): ResultatValidation<EntreeCasEvaluation> {
  const resultat = schemaCas.safeParse(input)
  if (!resultat.success) return { ok: false, erreurs: messagesZod(resultat.error) }
  return { ok: true, data: normaliserCasEvaluation(resultat.data as EntreeCasEvaluation) }
}

export function validerLotCasEvaluation(input: unknown): ResultatValidation<EntreeCasEvaluation[]> {
  const tableau = z.array(schemaCas).min(1, 'au moins un cas requis').max(MAX_CAS_PAR_JEU, 'trop de cas dans le jeu').safeParse(input)
  if (!tableau.success) return { ok: false, erreurs: messagesZod(tableau.error) }
  return { ok: true, data: tableau.data.map(c => normaliserCasEvaluation(c as EntreeCasEvaluation)) }
}
