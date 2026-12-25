// lib/sgs/maturiteContinue.ts
// Maturité SGS continue : fusion d'évaluations partielles, historique de
// snapshots et lissage pondéré (récence, couverture, source).
//
// Principe métier :
//  - une évaluation SGS_CONTINUE ciblée ne doit jamais écraser la maturité
//    globale avec les seuls éléments testés : les éléments non évalués gardent
//    leur dernière valeur connue et la couverture est tracée ;
//  - la maturité officielle est lissée sur les derniers snapshots (EWMA
//    borné), pour éviter les sauts brutaux sans masquer une dégradation ;
//  - l'auto-évaluation exploitant, si elle est un jour ingérée, pèse moins
//    qu'une évaluation inspecteur signée.

import {
  PAOE_ORDER,
  PAOE_SCORES,
  SGS_COMPOSANTES_STRUCTURE,
  computeSGSComposanteScore,
  computeSGSElementScore,
  getPAOENiveauFromScore,
  type EvaluationSGS,
  type MaturiteDeclareeSgs,
  type MaturiteSGSDetaillee,
  type PAOELevel,
  type SGSQuestion,
  type SnapshotMaturiteSgs,
  type SourceMaturiteSgs,
} from '@/types/checklist'

export type { MaturiteDeclareeSgs, SnapshotMaturiteSgs, SourceMaturiteSgs }

export interface MaturiteSgsDetailleeEtendue extends MaturiteSGSDetaillee {
  historique?: SnapshotMaturiteSgs[]
  confiance?: number
  couvertureDerniereEvaluation?: number
  sourceDerniereEvaluation?: SourceMaturiteSgs | string
  declaree?: MaturiteDeclareeSgs
}

interface QuestionDetail {
  questionId: string
  niveau: PAOELevel
  justification?: string
}

interface ElementDetail {
  elementId: string
  niveau: PAOELevel
  questions: QuestionDetail[]
}

interface ComposanteDetail {
  score: number
  niveauGlobal: PAOELevel
  elements: ElementDetail[]
}

interface OptionsMaturiteContinue {
  date?: string
  evaluePar?: string
  surveillanceId?: string
  source?: SourceMaturiteSgs | string
  /** Date de référence pour la confiance (défaut : date d'évaluation). */
  referenceDate?: string | number | Date
}

const TOTAL_ELEMENTS = SGS_COMPOSANTES_STRUCTURE.reduce((n, c) => n + c.elements.length, 0)
const MAX_SNAPSHOTS = 12

const POIDS_SOURCE: Record<string, number> = {
  SGS_PAOE: 1,
  SGS_CONTINUE: 1,
  surveillance_sgs: 1,
  inconnue: 1,
  auto_evaluation: 0.3,
}

function normaliserNiveau(niveau: unknown): PAOELevel {
  const n = String(niveau || '').trim().toLowerCase()
  return (PAOE_ORDER as string[]).includes(n) ? (n as PAOELevel) : 'absent'
}

function versQuestionsScore(questions: QuestionDetail[] | undefined): SGSQuestion[] {
  return (questions || [])
    .filter(q => q && q.questionId)
    .map(q => ({
      id: q.questionId,
      ref: '',
      texte: '',
      niveau: normaliserNiveau(q.niveau),
      ...(q.justification ? { justification: q.justification } : {}),
    }))
}

function convertirElementEvaluation(elementId: string, elem: any): ElementDetail | null {
  if (!elem) return null
  const questions: QuestionDetail[] = (Array.isArray(elem.questions) ? elem.questions : [])
    .filter((q: any) => q && q.id)
    .map((q: any) => ({
      questionId: String(q.id),
      niveau: normaliserNiveau(q.niveau),
      ...(q.justification ? { justification: q.justification } : {}),
    }))
  if (questions.length > 0) {
    const { niveauGlobal } = computeSGSElementScore(versQuestionsScore(questions))
    return { elementId, niveau: niveauGlobal, questions }
  }
  if (typeof elem.score === 'number' || elem.niveauGlobal) {
    const niveau = normaliserNiveau(
      elem.niveauGlobal || getPAOENiveauFromScore(Number.isFinite(elem.score) ? elem.score : 0),
    )
    return {
      elementId,
      niveau,
      questions: [{ questionId: `${elementId}.synthese`, niveau }],
    }
  }
  return null
}

function normaliserElementAncien(elementId: string, elem: any): ElementDetail | null {
  if (!elem) return null
  const questions: QuestionDetail[] = (Array.isArray(elem.questions) ? elem.questions : [])
    .filter((q: any) => q && q.questionId)
    .map((q: any) => ({
      questionId: String(q.questionId),
      niveau: normaliserNiveau(q.niveau),
      ...(q.justification ? { justification: q.justification } : {}),
    }))
  if (questions.length === 0) {
    if (!elem.niveau) return null
    const niveau = normaliserNiveau(elem.niveau)
    return { elementId, niveau, questions: [{ questionId: `${elementId}.n`, niveau }] }
  }
  const { niveauGlobal } = computeSGSElementScore(versQuestionsScore(questions))
  return { elementId, niveau: niveauGlobal, questions }
}

function scoreComposante(elements: ElementDetail[]): { score: number; niveauGlobal: PAOELevel } {
  if (elements.length === 0) return { score: 0, niveauGlobal: 'absent' }
  return computeSGSComposanteScore(elements.map(e => ({ questions: versQuestionsScore(e.questions) })))
}

function scorerComposantes(composantes: Record<string, ComposanteDetail>): number {
  let total = 0
  let poidsTotal = 0
  for (const def of SGS_COMPOSANTES_STRUCTURE) {
    const comp = composantes[String(def.id)]
    if (!comp) continue
    let score = comp.score
    if (comp.elements.length > 0) {
      const calcul = scoreComposante(comp.elements)
      score = calcul.score
      comp.score = calcul.score
      comp.niveauGlobal = calcul.niveauGlobal
    }
    if (!Number.isFinite(score)) continue
    total += score * def.poids
    poidsTotal += def.poids
  }
  return poidsTotal > 0 ? Math.round(total / poidsTotal) : 0
}

function inferenceSource(elementsEvalues: string[]): SourceMaturiteSgs {
  if (elementsEvalues.length === 0) return 'inconnue'
  return elementsEvalues.length >= TOTAL_ELEMENTS ? 'SGS_PAOE' : 'SGS_CONTINUE'
}

function couvertureDetail(maturite?: MaturiteSGSDetaillee | null): number {
  if (!maturite || TOTAL_ELEMENTS === 0) return 0
  let n = 0
  for (const def of SGS_COMPOSANTES_STRUCTURE) {
    const comp = maturite.composantes?.[def.id as 1 | 2 | 3 | 4 | 5]
    for (const elemDef of def.elements) {
      const elem = comp?.elements?.find(e => e.elementId === elemDef.id)
      if (elem) n++
    }
  }
  return n / TOTAL_ELEMENTS
}

/**
 * Fusionne une évaluation SGS (potentiellement partielle) avec la dernière
 * maturité connue. Les éléments non évalués sont conservés tels quels.
 */
export function fusionnerMaturiteSgs(
  actuelle: MaturiteSGSDetaillee | null | undefined,
  evaluation: EvaluationSGS,
  options: OptionsMaturiteContinue = {},
): { detail: MaturiteSgsDetailleeEtendue; elementsEvalues: string[]; scoreEvaluation: number } {
  const composantes: Record<string, ComposanteDetail> = {}
  const elementsEvalues: string[] = []

  for (const compDef of SGS_COMPOSANTES_STRUCTURE) {
    const compId = String(compDef.id)
    const compEval = (evaluation.composantes || []).find((c: any) => Number(c?.id) === compDef.id)
    const compActuelle = (actuelle as any)?.composantes?.[compDef.id]
    const elements: ElementDetail[] = []

    for (const elemDef of compDef.elements) {
      const elemEval = (compEval?.elements || []).find((e: any) => e?.elementId === elemDef.id)
      const nouveau = elemEval ? convertirElementEvaluation(elemDef.id, elemEval) : null
      if (nouveau) {
        elements.push(nouveau)
        elementsEvalues.push(elemDef.id)
        continue
      }
      const ancien = (compActuelle?.elements || []).find((e: any) => e?.elementId === elemDef.id)
      const conserve = ancien ? normaliserElementAncien(elemDef.id, ancien) : null
      if (conserve) elements.push(conserve)
    }

    if (elements.length > 0) {
      const calcul = scoreComposante(elements)
      composantes[compId] = { score: calcul.score, niveauGlobal: calcul.niveauGlobal, elements }
    } else if (compEval && (typeof compEval.score === 'number' || compEval.niveauGlobal)) {
      // Ancien format / préparation sans détail de questions : conserver le
      // score de composante tel quel (rétrocompatible avec les tests et
      // données historiques).
      const score = Number.isFinite(Number(compEval.score)) ? Math.round(Number(compEval.score)) : 0
      composantes[compId] = {
        score,
        niveauGlobal: normaliserNiveau(compEval.niveauGlobal || getPAOENiveauFromScore(score)),
        elements: [],
      }
    } else if (compActuelle && (typeof compActuelle.score === 'number' || compActuelle.niveauGlobal)) {
      const score = Number.isFinite(Number(compActuelle.score)) ? Math.round(Number(compActuelle.score)) : 0
      composantes[compId] = {
        score,
        niveauGlobal: normaliserNiveau(compActuelle.niveauGlobal || getPAOENiveauFromScore(score)),
        elements: (compActuelle.elements || []).map((e: any) => normaliserElementAncien(e.elementId, e)).filter(Boolean) as ElementDetail[],
      }
    }
  }

  const scoreFusion = scorerComposantes(composantes)
  const scoreEvaluation = Number.isFinite(Number(evaluation.scoreGlobal))
    ? Math.round(Number(evaluation.scoreGlobal))
    : scoreFusion
  const scoreGlobal = Object.keys(composantes).length > 0 && scoreFusion > 0
    ? scoreFusion
    : scoreEvaluation

  const detail: MaturiteSgsDetailleeEtendue = {
    composantes: composantes as unknown as MaturiteSGSDetaillee['composantes'],
    scoreGlobal,
    evalueLe: options.date || evaluation.date || new Date().toISOString(),
    evaluePar: options.evaluePar || evaluation.inspecteurNom || actuelle?.evaluePar || '',
    ...(actuelle?.historique ? { historique: [...actuelle.historique] } : {}),
  }

  return { detail, elementsEvalues, scoreEvaluation }
}

/**
 * Lissage pondéré des snapshots : récence (0.65^âge), poids de source
 * (auto-évaluation 0.3 vs évaluation inspecteur 1) et couverture.
 * Le premier snapshot rend exactement son score.
 */
export function lisserMaturiteSgs(historique: SnapshotMaturiteSgs[] | null | undefined): number {
  const snaps = (historique || []).filter(s => s && Number.isFinite(Number(s.scoreGlobal)))
  if (snaps.length === 0) return 0
  const retenus = snaps.slice(-MAX_SNAPSHOTS)
  let num = 0
  let den = 0
  for (let i = 0; i < retenus.length; i++) {
    const snap = retenus[i]
    const age = retenus.length - 1 - i
    const recence = Math.pow(0.65, age)
    const source = POIDS_SOURCE[String(snap.source || 'inconnue')] ?? 1
    const couvBrute = typeof snap.couverture === 'number' && Number.isFinite(snap.couverture)
      ? Math.min(1, Math.max(0, snap.couverture))
      : 1
    const couv = couvBrute > 0 ? Math.max(0.15, Math.sqrt(couvBrute)) : 1
    const poids = Math.max(0.05, recence * source * couv)
    num += Number(snap.scoreGlobal) * poids
    den += poids
  }
  return den > 0 ? Math.max(0, Math.min(100, Math.round(num / den))) : Math.round(Number(retenus[retenus.length - 1].scoreGlobal))
}

function calculerConfiance(
  maturite: MaturiteSgsDetailleeEtendue,
  historique: SnapshotMaturiteSgs[],
  referenceDate?: string | number | Date,
): number {
  const evalDate = new Date(maturite.evalueLe).getTime()
  const ref = referenceDate != null ? new Date(referenceDate).getTime() : evalDate
  const ageJours = Number.isFinite(evalDate) && Number.isFinite(ref)
    ? Math.max(0, (ref - evalDate) / 86400000)
    : 0
  const fraicheur = Math.exp(-Math.LN2 * ageJours / 365)
  const couverture = maturite.couvertureDerniereEvaluation ?? couvertureDetail(maturite)
  const bonusHistorique = 0.05 * Math.min(4, Math.max(0, historique.length - 1))
  const brut = Math.min(1, Math.max(0, couverture * (0.35 + 0.65 * fraicheur) + bonusHistorique))
  return Math.round(100 * brut)
}

/**
 * Point d'entrée : construit la maturité SGS continue à partir de la maturité
 * actuelle et d'une nouvelle évaluation signée. Retourne le détail fusionné,
 * l'historique plafonné et le score global lissé.
 */
export function construireMaturiteContinue(
  actuelle: MaturiteSGSDetaillee | null | undefined,
  evaluation: EvaluationSGS,
  options: OptionsMaturiteContinue = {},
): MaturiteSgsDetailleeEtendue {
  const { detail, elementsEvalues, scoreEvaluation } = fusionnerMaturiteSgs(actuelle, evaluation, options)

  const historiquePrecedent: SnapshotMaturiteSgs[] = Array.isArray(actuelle?.historique)
    ? [...(actuelle?.historique as SnapshotMaturiteSgs[])]
    : []
  // Seed rétrocompatible : une maturité existante sans historique devient le
  // premier point de la série (lissage à partir de l'existant).
  if (historiquePrecedent.length === 0
    && actuelle
    && typeof actuelle.scoreGlobal === 'number'
    && Number.isFinite(actuelle.scoreGlobal)) {
    historiquePrecedent.push({
      date: actuelle.evalueLe || (options.date || evaluation.date || new Date().toISOString()),
      source: 'inconnue',
      scoreGlobal: Math.round(actuelle.scoreGlobal),
      couverture: couvertureDetail(actuelle),
      evaluePar: actuelle.evaluePar || '',
    })
  }

  const dateSnapshot = options.date || evaluation.date || new Date().toISOString()
  const source = options.source || inferenceSource(elementsEvalues)
  const snapshot: SnapshotMaturiteSgs = {
    date: dateSnapshot,
    source,
    scoreGlobal: detail.scoreGlobal,
    scoreEvaluation,
    couverture: TOTAL_ELEMENTS > 0 ? Number((elementsEvalues.length / TOTAL_ELEMENTS).toFixed(3)) : 0,
    ...(elementsEvalues.length > 0 ? { elementsEvalues: [...elementsEvalues] } : {}),
    ...(options.evaluePar || evaluation.inspecteurNom
      ? { evaluePar: options.evaluePar || evaluation.inspecteurNom }
      : {}),
    ...(options.surveillanceId || evaluation.surveillanceId
      ? { surveillanceId: options.surveillanceId || evaluation.surveillanceId }
      : {}),
  }

  // Idempotence : un même surveillanceId à la même date remplace le dernier
  // snapshot au lieu de dupliquer la série.
  let historique = historiquePrecedent
  const dernier = historique[historique.length - 1]
  if (dernier && snapshot.surveillanceId && dernier.surveillanceId === snapshot.surveillanceId
    && dernier.date === snapshot.date) {
    historique = [...historique.slice(0, -1), snapshot]
  } else {
    historique = [...historique, snapshot]
  }
  historique = historique.slice(-MAX_SNAPSHOTS)

  const scoreLisse = lisserMaturiteSgs(historique)
  const resultat: MaturiteSgsDetailleeEtendue = {
    ...detail,
    composantes: detail.composantes,
    scoreGlobal: scoreLisse,
    evalueLe: dateSnapshot,
    evaluePar: options.evaluePar || detail.evaluePar || evaluation.inspecteurNom || '',
    historique,
    couvertureDerniereEvaluation: snapshot.couverture,
    sourceDerniereEvaluation: snapshot.source,
  }
  resultat.confiance = calculerConfiance(resultat, historique, options.referenceDate ?? dateSnapshot)
  return resultat
}

/**
 * Attache une maturité déclarée par l'exploitant à la fiche sans modifier la
 * maturité officielle (constatée) ni le crédit SGS. Elle reste consultable
 * pour comparaison / validation ultérieure par l'inspecteur.
 */
export function attacherMaturiteDeclaree(
  actuelle: MaturiteSGSDetaillee | null | undefined,
  declaree: MaturiteDeclareeSgs,
): MaturiteSgsDetailleeEtendue {
  const score = Math.max(0, Math.min(100, Math.round(Number(declaree.scoreGlobal) || 0)))
  const base: MaturiteSgsDetailleeEtendue = actuelle
    ? { ...(actuelle as MaturiteSgsDetailleeEtendue) }
    : { composantes: {}, scoreGlobal: 0, evalueLe: declaree.date, evaluePar: '' }
  return {
    ...base,
    declaree: { ...declaree, scoreGlobal: score, source: 'auto_evaluation' },
  }
}

/** Expose le score PAOE d'un niveau (utile aux tests/consommateurs). */
export function niveauVersScore(level: PAOELevel): number {
  return PAOE_SCORES[normaliserNiveau(level)]
}
