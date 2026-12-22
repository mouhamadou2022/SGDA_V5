// lib/preparation/sgsQuestions.ts
// Construction des questions SGS (PAOE) réelles pour l'auto-évaluation
// exploitant, à partir du template SGS maître (Kit Inspecteur) et du repli
// éventuel de l'aérodrome. Remplace l'usage de l'ancien SGS_COMPOSANTES
// déprécié dont les questions étaient vides.

import { SGS_COMPOSANTES_STRUCTURE, type PAOELevel } from '@/types/checklist'
import { buildSGSTemplateFromMaster } from '@/lib/services/checklistParser'

export interface QuestionSGSConstruite {
  id: string
  elementId: string
  composanteId: number
  composanteLabel: string
  elementLabel: string
  ref: string
  texte: string
  sourceReglementaire?: string
  niveau: PAOELevel
}

export interface ElementSGSConstruit {
  id: string
  label: string
  questions: QuestionSGSConstruite[]
}

export interface ComposanteSGSConstruite {
  id: 1 | 2 | 3 | 4 | 5
  label: string
  poids: number
  elements: ElementSGSConstruit[]
}

function extraireListeQuestions(valeur: unknown): unknown[] {
  if (Array.isArray(valeur)) return valeur
  if (valeur && typeof valeur === 'object' && Array.isArray((valeur as { questions?: unknown[] }).questions)) {
    return (valeur as { questions: unknown[] }).questions
  }
  return []
}

export function construireComposantesSGS(
  masterChecklists: Record<string, unknown> | null | undefined,
  fallbackTemplate?: Record<string, unknown> | null,
): ComposanteSGSConstruite[] {
  const maitres = masterChecklists && typeof masterChecklists === 'object'
    ? masterChecklists as Record<string, never>
    : {}
  const template = buildSGSTemplateFromMaster(maitres, fallbackTemplate as never) as
    | Record<string, unknown>
    | undefined

  return SGS_COMPOSANTES_STRUCTURE.map((comp) => ({
    id: comp.id,
    label: comp.label,
    poids: comp.poids,
    elements: comp.elements.map((elem) => {
      const brut = template?.[elem.id]
      const questions = extraireListeQuestions(brut)
        .map((q, i): QuestionSGSConstruite | null => {
          const objet = (q && typeof q === 'object' ? q : {}) as Record<string, unknown>
          const texte = String(
            objet.texte ?? objet.question ?? objet.libelle ?? objet.point_verification ?? ''
          ).trim()
          if (!texte) return null
          const ref = String(
            objet.ref ?? objet.reference ?? objet.reference_reglementaire ?? ''
          ).trim()
          const sourceReglementaire = objet.sourceReglementaire ?? objet.source_reglementaire
          return {
            id: `${elem.id}.q${i + 1}`,
            elementId: elem.id,
            composanteId: comp.id,
            composanteLabel: comp.label,
            elementLabel: elem.label,
            ref,
            texte,
            ...(typeof sourceReglementaire === 'string' && sourceReglementaire.trim()
              ? { sourceReglementaire: sourceReglementaire.trim() }
              : {}),
            niveau: 'absent' as PAOELevel,
          }
        })
        .filter((q): q is QuestionSGSConstruite => q !== null)

      return { id: elem.id, label: elem.label, questions }
    }),
  }))
}

export function compterQuestionsSGS(composantes: ComposanteSGSConstruite[]): number {
  return composantes.reduce(
    (total, comp) => total + comp.elements.reduce((s, elem) => s + elem.questions.length, 0),
    0,
  )
}
