// lib/ia/skills/validation.ts
// Validation pure des Skills AERORISQ (client + serveur).
//  - schémas de saisie (structures et bornes) ;
//  - normalisation canonique avant empreinte/enregistrement ;
//  - complétude technique exigée pour la validation technique et l'activation.
// La validation technique n'est PAS une certification réglementaire : la revue
// méthodologique et la vérification des références sont tracées séparément.

import { z } from 'zod'
import { BORNES_SKILL, estTacheSkillAutorisee } from './constantes'
import { retirerDiacritiques } from '@/lib/domaines'
import type {
  ContenuSkill,
  DocumentMethodologiqueRef,
  IdentiteSkill,
  StatutSkill,
} from './types'

export type ResultatValidation<T> =
  | { ok: true; data: T }
  | { ok: false; erreurs: string[] }

export function normaliserTexteSkill(texte: string): string {
  return retirerDiacritiques((texte || '').toLowerCase())
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function messagesZod(error: z.ZodError): string[] {
  return error.issues.slice(0, 12).map(issue => {
    const chemin = issue.path.length > 0 ? `${issue.path.join('.')} : ` : ''
    return `${chemin}${issue.message}`
  })
}

const schemaIdentite = z.object({
  id: z.string().regex(/^[a-z0-9_]{3,64}$/, 'identifiant invalide (a-z, 0-9, _ ; 3 à 64 caractères)'),
  nom: z.string().trim().min(3, 'nom trop court').max(120, 'nom trop long'),
  description: z.string().trim().max(BORNES_SKILL.descriptionMax, 'description trop longue').default(''),
  domaine: z.string().trim().min(2, 'domaine requis').max(60, 'domaine trop long'),
  tacheGateway: z.string().refine(estTacheSkillAutorisee, 'tâche AI Gateway inconnue'),
  confidentialiteMin: z.enum(['public', 'interne', 'confidentiel']).default('interne'),
  priorite: z.number().int().min(-100).max(100).default(0),
})

const schemaEtape = z.object({
  ordre: z.number().int().min(1).max(50),
  libelle: z.string().trim().min(1, 'libellé d’étape requis').max(BORNES_SKILL.etapeLibelleMax),
  consigne: z.string().trim().min(1, 'consigne d’étape requise').max(BORNES_SKILL.etapeConsigneMax),
})

const schemaRegle = z.object({
  condition: z.string().trim().min(1, 'condition requise').max(BORNES_SKILL.regleTexteMax),
  action: z.string().trim().min(1, 'action requise').max(BORNES_SKILL.regleTexteMax),
})

const schemaDocument = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('kit_document'),
    documentId: z.string().trim().min(8, 'identifiant de document requis').max(64),
    reference: z.string().trim().max(BORNES_SKILL.referenceMax).optional(),
    titre: z.string().trim().max(200).optional(),
  }),
  z.object({
    type: z.literal('reference'),
    reference: z.string().trim().min(2, 'référence requise').max(BORNES_SKILL.referenceMax),
    titre: z.string().trim().max(200).optional(),
  }),
])

const schemaContenu = z.object({
  instructions: z.string().trim().max(BORNES_SKILL.instructionsMax, 'instructions trop longues').default(''),
  methodologie: z.array(schemaEtape).max(BORNES_SKILL.methodologieMax, 'trop d’étapes de méthodologie').default([]),
  referencesReglementaires: z.array(
    z.string().trim().min(2, 'référence trop courte').max(BORNES_SKILL.referenceMax, 'référence trop longue'),
  ).max(BORNES_SKILL.referencesMax, 'trop de références réglementaires').default([]),
  reglesDecision: z.array(schemaRegle).max(BORNES_SKILL.reglesMax, 'trop de règles de décision').default([]),
  formatRestitution: z.string().trim().max(BORNES_SKILL.formatMax, 'format de restitution trop long').default(''),
  declencheurs: z.array(
    z.string().trim().min(BORNES_SKILL.declencheurMin, 'déclencheur trop court')
      .max(BORNES_SKILL.declencheurMax, 'déclencheur trop long'),
  ).max(BORNES_SKILL.declencheursMax, 'trop de déclencheurs').default([]),
  documentsMethodologiques: z.array(schemaDocument).max(BORNES_SKILL.documentsMax, 'trop de documents méthodologiques').default([]),
}).superRefine((valeur, ctx) => {
  const vus = new Set<string>()
  for (const declencheur of valeur.declencheurs) {
    const cle = normaliserTexteSkill(declencheur)
    if (!cle) {
      ctx.addIssue({ code: 'custom', path: ['declencheurs'], message: 'déclencheur vide après normalisation' })
      continue
    }
    if (vus.has(cle)) {
      ctx.addIssue({ code: 'custom', path: ['declencheurs'], message: `déclencheur dupliqué : « ${declencheur} »` })
    }
    vus.add(cle)
  }
  const ordres = new Set<number>()
  for (const etape of valeur.methodologie) {
    if (ordres.has(etape.ordre)) {
      ctx.addIssue({ code: 'custom', path: ['methodologie'], message: `ordre d’étape dupliqué : ${etape.ordre}` })
    }
    ordres.add(etape.ordre)
  }
  for (const doc of valeur.documentsMethodologiques) {
    if (doc.type === 'kit_document') {
      const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
      if (!uuid.test(doc.documentId)) {
        ctx.addIssue({ code: 'custom', path: ['documentsMethodologiques'], message: 'documentId Kit invalide (UUID attendu)' })
      }
    }
  }
})

/** Normalise le contenu (tri méthodologie, déclencheurs en minuscules). */
export function normaliserContenuSkill(contenu: ContenuSkill): ContenuSkill {
  const documents: DocumentMethodologiqueRef[] = (contenu.documentsMethodologiques ?? []).map(doc => {
    if (doc.type === 'kit_document') {
      return {
        type: 'kit_document',
        documentId: doc.documentId.trim(),
        ...(doc.reference?.trim() ? { reference: doc.reference.trim() } : {}),
        ...(doc.titre?.trim() ? { titre: doc.titre.trim() } : {}),
      }
    }
    return {
      type: 'reference',
      reference: doc.reference.trim(),
      ...(doc.titre?.trim() ? { titre: doc.titre.trim() } : {}),
    }
  })
  return {
    instructions: (contenu.instructions ?? '').trim(),
    methodologie: [...(contenu.methodologie ?? [])]
      .map(e => ({ ordre: e.ordre, libelle: e.libelle.trim(), consigne: e.consigne.trim() }))
      .sort((a, b) => a.ordre - b.ordre),
    referencesReglementaires: (contenu.referencesReglementaires ?? [])
      .map(r => r.trim())
      .filter(Boolean),
    reglesDecision: (contenu.reglesDecision ?? [])
      .map(r => ({ condition: r.condition.trim(), action: r.action.trim() })),
    formatRestitution: (contenu.formatRestitution ?? '').trim(),
    declencheurs: (contenu.declencheurs ?? [])
      .map(d => d.trim().toLowerCase())
      .filter(Boolean),
    documentsMethodologiques: documents,
  }
}

export function validerIdentiteSkill(input: unknown): ResultatValidation<IdentiteSkill> {
  const resultat = schemaIdentite.safeParse(input)
  if (!resultat.success) return { ok: false, erreurs: messagesZod(resultat.error) }
  return {
    ok: true,
    data: {
      ...resultat.data,
      tacheGateway: resultat.data.tacheGateway as IdentiteSkill['tacheGateway'],
    },
  }
}

export function validerContenuSkill(input: unknown): ResultatValidation<ContenuSkill> {
  const resultat = schemaContenu.safeParse(input)
  if (!resultat.success) return { ok: false, erreurs: messagesZod(resultat.error) }
  return {
    ok: true,
    data: normaliserContenuSkill(resultat.data as ContenuSkill),
  }
}

export function estStatutSkillValide(valeur: unknown): valeur is StatutSkill {
  return valeur === 'brouillon' || valeur === 'valide' || valeur === 'actif' || valeur === 'desactive'
}

/**
 * Complétude technique exigée pour valider/activer une version.
 * Ne juge pas la qualité métier ni la conformité réglementaire des références.
 */
export function verifierCompletudeTechnique(contenu: ContenuSkill): string[] {
  const erreurs: string[] = []
  if ((contenu.instructions ?? '').trim().length < BORNES_SKILL.instructionsMin) {
    erreurs.push(`instructions trop courtes (${BORNES_SKILL.instructionsMin} caractères minimum)`)
  }
  if (!Array.isArray(contenu.methodologie) || contenu.methodologie.length === 0) {
    erreurs.push('méthodologie requise (au moins une étape)')
  } else {
    for (const etape of contenu.methodologie) {
      if (!etape.libelle.trim() || !etape.consigne.trim()) {
        erreurs.push('chaque étape de méthodologie doit avoir un libellé et une consigne')
        break
      }
    }
  }
  if (!Array.isArray(contenu.declencheurs) || contenu.declencheurs.length === 0) {
    erreurs.push('au moins un déclencheur est requis pour la sélection déterministe')
  }
  if ((contenu.formatRestitution ?? '').trim().length < 10) {
    erreurs.push('format de restitution requis (10 caractères minimum)')
  }
  const documents = contenu.documentsMethodologiques ?? []
  if (documents.length > BORNES_SKILL.documentsMax) {
    erreurs.push('trop de documents méthodologiques')
  }
  return erreurs
}
