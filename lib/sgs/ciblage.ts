// lib/sgs/ciblage.ts
// Ciblage de la surveillance SGS à partir de la maturité PAOE.
//
// Principe métier :
//  - le SGS reste évalué en maturité (jamais SA/NS/NA/NV) ;
//  - la maturité est lue aux 3 niveaux : élément -> composante -> SGS global ;
//  - les seuils de déclenchement sont dynamiques (confiance dans les données,
//    volatilité de l'historique, signaux critiques), bornés et surchargeables
//    par les valeurs apprises stockées dans ia_thresholds ;
//  - un SGS mature et stable peut accorder un crédit conditionnel qui allège
//    la pression de surveillance des autres domaines, jamais l'inverse ;
//  - un SGS non applicable (piste isolée, hélistation, etc.) n'est ni évalué
//    ni pénalisé.

import {
  PAOE_SCORES,
  SGS_COMPOSANTES_STRUCTURE,
  getPAOENiveauFromScore,
  type MaturiteSGSDetaillee,
  type PAOELevel,
} from '@/types/checklist'

export type PrioriteSgs = 'critique' | 'haute' | 'moyenne' | 'faible'
export type NiveauPrioriteSurveillanceSgs = 'allegee' | 'normale' | 'renforcee' | 'critique'

export interface SeuilsSgs {
  /** Score (0-100) sous lequel un élément est considéré comme faible. */
  seuilElementFaible: number
  /** Score sous lequel une composante est considérée comme faible. */
  seuilComposanteFaible: number
  /** Baisse minimale (points) d'un élément déclenchant un ciblage. */
  seuilBaisseElement: number
  /** Baisse minimale (points) d'une composante déclenchant un ciblage. */
  seuilBaisseComposante: number
  /** Score global minimal pour accorder un crédit SGS aux autres domaines. */
  seuilCreditGlobal: number
  /** Part minimale des éléments évalués pour avoir confiance dans le score. */
  seuilCouvertureMin: number
  /** Crédit maximal accordé aux autres domaines (0 = aucun allègement). */
  creditMax: number
}

export const SEUILS_SGS_DEFAUT: SeuilsSgs = {
  seuilElementFaible: 65,
  seuilComposanteFaible: 65,
  seuilBaisseElement: 10,
  seuilBaisseComposante: 8,
  seuilCreditGlobal: 75,
  seuilCouvertureMin: 0.7,
  creditMax: 0.35,
}

export const BORNES_SEUILS_SGS: Record<keyof SeuilsSgs, [number, number]> = {
  seuilElementFaible: [55, 80],
  seuilComposanteFaible: [55, 80],
  seuilBaisseElement: [5, 25],
  seuilBaisseComposante: [4, 20],
  seuilCreditGlobal: [70, 90],
  seuilCouvertureMin: [0.5, 1],
  creditMax: [0, 0.5],
}

/** Clés `ia_thresholds` associées aux seuils SGS. */
export const CLES_THRESHOLDS_SGS: Record<keyof SeuilsSgs, string> = {
  seuilElementFaible: 'sgs_seuil_element_faible',
  seuilComposanteFaible: 'sgs_seuil_composante_faible',
  seuilBaisseElement: 'sgs_seuil_baisse_element',
  seuilBaisseComposante: 'sgs_seuil_baisse_composante',
  seuilCreditGlobal: 'sgs_seuil_credit_global',
  seuilCouvertureMin: 'sgs_seuil_couverture_min',
  creditMax: 'sgs_credit_max',
}

function borner(valeur: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, valeur))
}

export function qualifierSeuilsSgs(partiel?: Partial<SeuilsSgs> | null): SeuilsSgs {
  const resultat = { ...SEUILS_SGS_DEFAUT }
  if (!partiel) return resultat
  for (const cle of Object.keys(SEUILS_SGS_DEFAUT) as Array<keyof SeuilsSgs>) {
    const brut = partiel[cle]
    if (brut == null || !Number.isFinite(Number(brut))) continue
    const [min, max] = BORNES_SEUILS_SGS[cle]
    resultat[cle] = cle === 'creditMax' || cle === 'seuilCouvertureMin'
      ? borner(Number(brut), min, max)
      : Math.round(borner(Number(brut), min, max))
  }
  return resultat
}

/** Extrait les surcharges `sgs_*` depuis les lignes ia_thresholds. */
export function extraireSeuilsSgs(
  rows: Array<{ parametre: string; valeur: number | string }> | null | undefined,
): SeuilsSgs {
  const map: Record<string, keyof SeuilsSgs> = {}
  for (const cle of Object.keys(CLES_THRESHOLDS_SGS) as Array<keyof SeuilsSgs>) {
    map[CLES_THRESHOLDS_SGS[cle]] = cle
  }
  const partiel: Partial<SeuilsSgs> = {}
  for (const r of rows || []) {
    const cle = map[String(r?.parametre || '').trim()]
    const valeur = Number(r?.valeur)
    if (cle && Number.isFinite(valeur)) {
      partiel[cle] = valeur
    }
  }
  return qualifierSeuilsSgs(partiel)
}

export interface SignauxCritiquesSgs {
  ecartsCritiques?: number
  evenementsCritiquesRecents?: number
  degradationBrutale?: boolean
}

/**
 * Compte les événements critiques récents non clôturés d'un aérodrome :
 * un tel signal suspend immédiatement le crédit SGS (même si la maturité
 * stockée est encore mature).
 */
export function compterEvenementsCritiquesRecents(
  evenements: Array<{
    aerodrome_id?: string | null
    gravite?: string | null
    statut?: string | null
    date?: string | null
    created_at?: string | null
  }> | null | undefined,
  aerodromeId: string,
  jours = 90,
  now: number = Date.now(),
): number {
  const seuil = now - Math.max(1, jours) * 86400000
  return (evenements || []).filter((e) => {
    if (!e || e.aerodrome_id !== aerodromeId) return false
    if (String(e.gravite || '').toLowerCase() !== 'critique') return false
    const statut = String(e.statut || '').toLowerCase()
    if (statut === 'cloture' || statut === 'refuse') return false
    const brut = e.date || e.created_at
    const t = brut ? new Date(brut).getTime() : NaN
    return Number.isFinite(t) && t >= seuil
  }).length
}

export interface OptionsCiblageSgs {
  seuils?: Partial<SeuilsSgs> | null
  maturitePrecedente?: MaturiteSGSDetaillee | null
  historiqueScores?: number[] | null
  signauxCritiques?: SignauxCritiquesSgs | null
  sgsApplicable?: boolean
  typeAerodrome?: string | null
}

export interface CiblageElementSgs {
  elementId: string
  composanteId: number
  label: string
  score: number | null
  niveau: PAOELevel | null
  scorePrecedent: number | null
  delta: number | null
  priorite: PrioriteSgs
  raisons: string[]
}

export interface CiblageComposanteSgs {
  composanteId: number
  label: string
  poids: number
  score: number | null
  niveau: PAOELevel | null
  scorePrecedent: number | null
  delta: number | null
  faible: boolean
  priorite: PrioriteSgs
  elementsCibles: string[]
}

export interface ResultatCiblageSgs {
  sgsApplicable: boolean
  seuilsEffectifs: SeuilsSgs
  scoreGlobal: number | null
  niveauGlobal: PAOELevel | null
  niveauPriorite: NiveauPrioriteSurveillanceSgs
  creditSgs: number
  facteurIntensiteAutresDomaines: number
  elements: CiblageElementSgs[]
  composantes: CiblageComposanteSgs[]
  elementsCibles: string[]
  composantesCibles: number[]
  justifications: string[]
}

const ORDRE_PRIORITE: Record<PrioriteSgs, number> = {
  faible: 0,
  moyenne: 1,
  haute: 2,
  critique: 3,
}

function maxPriorite(a: PrioriteSgs, b: PrioriteSgs): PrioriteSgs {
  return ORDRE_PRIORITE[a] >= ORDRE_PRIORITE[b] ? a : b
}

function scoreDepuisNiveau(niveau: unknown): number | null {
  const n = String(niveau || '').toLowerCase() as PAOELevel
  return n in PAOE_SCORES ? PAOE_SCORES[n] : null
}

function scoreElementStocke(element: any): number | null {
  if (!element) return null
  const questions = Array.isArray(element.questions) ? element.questions : []
  if (questions.length > 0) {
    const scores = questions
      .map((q: any) => scoreDepuisNiveau(q?.niveau))
      .filter((n: number | null): n is number => n != null)
    if (scores.length > 0) return Math.round(scores.reduce((a: number, b: number) => a + b, 0) / scores.length)
  }
  return scoreDepuisNiveau(element.niveau ?? element.niveauGlobal)
}

function scoreComposanteStockee(comp: any, elements: CiblageElementSgs[]): number | null {
  if (comp && typeof comp.score === 'number' && Number.isFinite(comp.score)) return Math.round(comp.score)
  const scores = elements.map(e => e.score).filter((s): s is number => s != null)
  if (scores.length === 0) return null
  return Math.round(scores.reduce((a, b) => a + b, 0) / scores.length)
}

function ecartType(valeurs: number[]): number {
  if (valeurs.length < 2) return 0
  const moyenne = valeurs.reduce((a, b) => a + b, 0) / valeurs.length
  const variance = valeurs.reduce((s, v) => s + (v - moyenne) ** 2, 0) / valeurs.length
  return Math.sqrt(variance)
}

function couvertureEvaluation(maturite: MaturiteSGSDetaillee | null | undefined): number {
  const totalElements = SGS_COMPOSANTES_STRUCTURE.reduce((n, c) => n + c.elements.length, 0)
  if (!maturite || totalElements === 0) return 0
  let evalues = 0
  for (const compDef of SGS_COMPOSANTES_STRUCTURE) {
    const comp = maturite.composantes?.[compDef.id as 1 | 2 | 3 | 4 | 5]
    for (const elemDef of compDef.elements) {
      const elem = comp?.elements?.find(e => e.elementId === elemDef.id)
      if (elem && (scoreElementStocke(elem) != null || elem.niveau)) evalues++
    }
  }
  return evalues / totalElements
}

/**
 * Seuils dynamiques bornés : l'incertitude (couverture faible) durcit les
 * conditions d'allègement ; la volatilité de l'historique élargit le seuil de
 * baisse pour éviter les faux positifs. Les surcharges `ia_thresholds`
 * (apprises par les modèles) restent la base, toujours bornées.
 */
export function calculerSeuilsSgsDynamiques(
  maturite: MaturiteSGSDetaillee | null | undefined,
  options: OptionsCiblageSgs = {},
): SeuilsSgs {
  const base = qualifierSeuilsSgs(options.seuils)
  const couverture = couvertureEvaluation(maturite)
  const incertitude = maturite ? Math.max(0, Math.min(1, 1 - couverture)) : 1
  const historique = (options.historiqueScores || []).filter((v): v is number => typeof v === 'number' && Number.isFinite(v))
  const volatilite = Math.min(1, ecartType(historique) / 20)
  const ajustementIncertitude = Math.round(incertitude * 10)

  return {
    seuilElementFaible: Math.round(borner(base.seuilElementFaible + ajustementIncertitude, 55, 80)),
    seuilComposanteFaible: Math.round(borner(base.seuilComposanteFaible + ajustementIncertitude, 55, 80)),
    seuilBaisseElement: Math.round(borner(base.seuilBaisseElement + Math.round(volatilite * 8), 5, 25)),
    seuilBaisseComposante: Math.round(borner(base.seuilBaisseComposante + Math.round(volatilite * 6), 4, 20)),
    seuilCreditGlobal: Math.round(borner(base.seuilCreditGlobal + ajustementIncertitude, 70, 90)),
    seuilCouvertureMin: base.seuilCouvertureMin,
    creditMax: Number(borner(base.creditMax * (1 - 0.5 * incertitude), 0, 0.5).toFixed(2)),
  }
}

const ECHANTILLON_SGS_MATURE = ['1.1', '2.2', '3.1', '4.1', '5.1', '5.2']

export function calculerCiblageSgs(
  maturite: MaturiteSGSDetaillee | null | undefined,
  options: OptionsCiblageSgs = {},
): ResultatCiblageSgs {
  const sgsApplicable = options.sgsApplicable !== false
  const seuilsEffectifs = calculerSeuilsSgsDynamiques(maturite, options)
  const justifications: string[] = []

  if (!sgsApplicable) {
    return {
      sgsApplicable: false,
      seuilsEffectifs,
      scoreGlobal: null,
      niveauGlobal: null,
      niveauPriorite: 'normale',
      creditSgs: 0,
      facteurIntensiteAutresDomaines: 1,
      elements: [],
      composantes: [],
      elementsCibles: [],
      composantesCibles: [],
      justifications: ['SGS non applicable : aucune évaluation PAOE ni crédit SGS.'],
    }
  }

  const signaux = options.signauxCritiques || {}
  const critique = (signaux.ecartsCritiques || 0) > 0
    || (signaux.evenementsCritiquesRecents || 0) > 0
    || !!signaux.degradationBrutale

  const maturitePrec = options.maturitePrecedente
  const elements: CiblageElementSgs[] = []
  const composantes: CiblageComposanteSgs[] = []

  for (const compDef of SGS_COMPOSANTES_STRUCTURE) {
    const compId = compDef.id as 1 | 2 | 3 | 4 | 5
    const compActuelle = maturite?.composantes?.[compId]
    const compPrecedente = maturitePrec?.composantes?.[compId]
    const elementsComp: CiblageElementSgs[] = []

    for (const elemDef of compDef.elements) {
      const elemActuel = compActuelle?.elements?.find(e => e.elementId === elemDef.id)
      const elemPrec = compPrecedente?.elements?.find(e => e.elementId === elemDef.id)
      const score = scoreElementStocke(elemActuel)
      const scorePrecedent = scoreElementStocke(elemPrec)
      const niveau = elemActuel?.niveau ?? (score != null ? getPAOENiveauFromScore(score) : null)
      const delta = score != null && scorePrecedent != null ? scorePrecedent - score : null
      const raisons: string[] = []
      let priorite: PrioriteSgs = 'faible'

      if (elemActuel == null) {
        priorite = 'haute'
        raisons.push('Élément non évalué (à vérifier)')
      } else if (score != null && score < 20) {
        priorite = maxPriorite(priorite, 'haute')
        raisons.push(`Niveau absent (${score}/100)`)
      } else if (score != null && score < 40) {
        priorite = maxPriorite(priorite, 'haute')
        raisons.push(`Maturité présente mais non adaptée (${score}/100)`)
      } else if (score != null && score < seuilsEffectifs.seuilElementFaible) {
        priorite = maxPriorite(priorite, 'moyenne')
        raisons.push(`Sous le seuil dynamique de ${seuilsEffectifs.seuilElementFaible}/100 (${score}/100)`)
      }
      if (delta != null && delta >= seuilsEffectifs.seuilBaisseElement) {
        priorite = maxPriorite(priorite, 'haute')
        raisons.push(`Baisse de ${delta} points (seuil ${seuilsEffectifs.seuilBaisseElement})`)
      }
      if (critique) {
        priorite = 'critique'
        raisons.push('Signal critique ou dégradation brutale')
      }

      const ciblageElem: CiblageElementSgs = {
        elementId: elemDef.id,
        composanteId: compId,
        label: elemDef.label,
        score,
        niveau,
        scorePrecedent,
        delta,
        priorite,
        raisons,
      }
      elementsComp.push(ciblageElem)
      elements.push(ciblageElem)
    }

    const scoreComp = scoreComposanteStockee(compActuelle, elementsComp)
    const scoreCompPrec = scoreComposanteStockee(compPrecedente, elementsComp.map(e => ({
      ...e,
      score: e.scorePrecedent,
    })))
    const deltaComp = scoreComp != null && scoreCompPrec != null ? scoreCompPrec - scoreComp : null
    const faible = scoreComp == null
      || scoreComp < seuilsEffectifs.seuilComposanteFaible
      || elementsComp.some(e => ORDRE_PRIORITE[e.priorite] >= ORDRE_PRIORITE.haute)
    const prioriteComp = elementsComp.reduce<PrioriteSgs>(
      (p, e) => maxPriorite(p, e.priorite),
      faible ? 'moyenne' : 'faible',
    )
    const elementsCiblesComp = elementsComp
      .filter(e => ORDRE_PRIORITE[e.priorite] >= ORDRE_PRIORITE.moyenne)
      .map(e => e.elementId)
    if (compId === 5 && (elementsCiblesComp.includes('5.1') || elementsCiblesComp.includes('5.2'))) {
      // La coordination (5.2) et la documentation des interfaces (5.1) se
      // vérifient ensemble : on cible les deux éléments de la composante 5.
      for (const sibling of ['5.1', '5.2']) {
        if (!elementsCiblesComp.includes(sibling)) elementsCiblesComp.push(sibling)
      }
    }
    const ciblageComp: CiblageComposanteSgs = {
      composanteId: compId,
      label: compDef.label,
      poids: compDef.poids,
      score: scoreComp,
      niveau: scoreComp != null ? getPAOENiveauFromScore(scoreComp) : null,
      scorePrecedent: scoreCompPrec,
      delta: deltaComp,
      faible,
      priorite: prioriteComp,
      elementsCibles: elementsCiblesComp,
    }
    composantes.push(ciblageComp)
  }

  const scoreGlobal = typeof maturite?.scoreGlobal === 'number' && Number.isFinite(maturite.scoreGlobal)
    ? Math.round(maturite.scoreGlobal)
    : (() => {
        const known = composantes.filter(c => c.score != null)
        if (known.length === 0) return null
        const totalPoids = known.reduce((s, c) => s + c.poids, 0)
        return totalPoids > 0
          ? Math.round(known.reduce((s, c) => s + (c.score as number) * c.poids, 0) / totalPoids)
          : null
      })()
  const niveauGlobal = scoreGlobal != null ? getPAOENiveauFromScore(scoreGlobal) : null
  const couverture = couvertureEvaluation(maturite)

  let elementsCibles: string[]
  if (critique || !maturite || couverture === 0 || (scoreGlobal != null && scoreGlobal < 40)) {
    elementsCibles = elements.map(e => e.elementId)
    if (critique) justifications.push('Signal critique : vérification SGS complète déclenchée.')
    else if (!maturite || couverture === 0) justifications.push('Aucune évaluation SGS disponible : première évaluation complète.')
    else justifications.push('Maturité SGS faible : vérification complète des éléments.')
  } else {
    const cibles = elements
      .filter(e => ORDRE_PRIORITE[e.priorite] >= ORDRE_PRIORITE.moyenne)
      .map(e => e.elementId)
    if (cibles.length > 0) {
      elementsCibles = cibles
    } else {
      elementsCibles = ECHANTILLON_SGS_MATURE.filter(id => elements.some(e => e.elementId === id))
      justifications.push('SGS mature et stable : échantillon de vérification allégé.')
    }
    // Une composante ciblée embarque ses éléments ciblés ; la composante 5
    // garde le couplage 5.1/5.2.
    for (const comp of composantes) {
      for (const id of comp.elementsCibles) {
        if (!elementsCibles.includes(id)) elementsCibles.push(id)
      }
    }
  }
  elementsCibles = [...new Set(elementsCibles)].sort((a, b) => {
    const [a1, a2] = a.split('.').map(Number)
    const [b1, b2] = b.split('.').map(Number)
    return a1 - b1 || a2 - b2
  })
  const composantesCibles = [...new Set(
    elements.filter(e => elementsCibles.includes(e.elementId)).map(e => e.composanteId),
  )].sort((a, b) => a - b)

  const composantesSousSeuil = composantes.filter(c => c.faible)
  const elementsSousSeuil = elements.filter(e => ORDRE_PRIORITE[e.priorite] >= ORDRE_PRIORITE.moyenne)
  const baisseGlobale = maturitePrec && typeof maturitePrec.scoreGlobal === 'number' && scoreGlobal != null
    ? maturitePrec.scoreGlobal - scoreGlobal
    : 0

  let niveauPriorite: NiveauPrioriteSurveillanceSgs = 'normale'
  let creditSgs = 0
  const eligibileCredit = sgsApplicable
    && !!maturite
    && scoreGlobal != null
    && scoreGlobal >= seuilsEffectifs.seuilCreditGlobal
    && couverture >= seuilsEffectifs.seuilCouvertureMin
    && composantesSousSeuil.length === 0
    && elementsSousSeuil.length === 0
    && baisseGlobale < seuilsEffectifs.seuilBaisseComposante
    && !critique

  if (critique) {
    niveauPriorite = 'critique'
    creditSgs = 0
    justifications.push('Priorité critique : le crédit SGS est suspendu.')
  } else if (!maturite || scoreGlobal == null || composantesSousSeuil.length > 0 || elementsSousSeuil.length > 0) {
    niveauPriorite = maturite && scoreGlobal != null && scoreGlobal < 65 ? 'renforcee' : 'normale'
    if (maturite && elementsSousSeuil.length > 0) {
      justifications.push(`${elementsSousSeuil.length} élément(s) SGS sous le seuil dynamique de ${seuilsEffectifs.seuilElementFaible}.`)
    }
    if (maturite && composantesSousSeuil.length > 0) {
      justifications.push(`${composantesSousSeuil.length} composante(s) SGS sous le seuil de ${seuilsEffectifs.seuilComposanteFaible}.`)
    }
    creditSgs = 0
  } else if (eligibileCredit) {
    niveauPriorite = 'allegee'
    const marge = (scoreGlobal - seuilsEffectifs.seuilCreditGlobal) / Math.max(1, 100 - seuilsEffectifs.seuilCreditGlobal)
    const qualite = Math.max(0, Math.min(1, marge))
    creditSgs = Number((seuilsEffectifs.creditMax * Math.max(0.15, qualite)).toFixed(2))
    justifications.push(`SGS mature (${scoreGlobal}/100, ${niveauGlobal}) et stable : crédit SGS ${Math.round(creditSgs * 100)} %.`)
  } else if (baisseGlobale >= seuilsEffectifs.seuilBaisseComposante) {
    niveauPriorite = 'renforcee'
    justifications.push(`Baisse globale de ${baisseGlobale} points : surveillance SGS renforcée.`)
  }

  if (sgsApplicable && maturite && scoreGlobal != null && scoreGlobal >= seuilsEffectifs.seuilCreditGlobal && critique) {
    // déjà couvert par critique
  }

  return {
    sgsApplicable,
    seuilsEffectifs,
    scoreGlobal,
    niveauGlobal,
    niveauPriorite,
    creditSgs,
    facteurIntensiteAutresDomaines: Number((1 - creditSgs).toFixed(2)),
    elements,
    composantes,
    elementsCibles,
    composantesCibles,
    justifications,
  }
}

/** Choisit le template SGS adapté au type de mission. */
export function codeSgsPourMission(typeMission?: string | null): 'SGS_PAOE' | 'SGS_CONTINUE' {
  const t = String(typeMission || '').trim().toLowerCase()
  if (t === 'certification' || t === 'homologation' || t === 'audit_complet') return 'SGS_PAOE'
  return 'SGS_CONTINUE'
}

/** Filtre un template SGS (clé = elementId X.Y) sur les éléments ciblés. */
export function filtrerTemplateSGSParElements<T extends Record<string, unknown>>(
  template: T | undefined,
  elementsCibles?: string[] | null,
): T | undefined {
  if (!template || !elementsCibles || elementsCibles.length === 0) return template
  const cibles = new Set(elementsCibles)
  const filtre: Record<string, unknown> = {}
  for (const [elementId, valeur] of Object.entries(template)) {
    if (cibles.has(elementId)) filtre[elementId] = valeur
  }
  return (Object.keys(filtre).length > 0 ? filtre : template) as T
}

/**
 * Allège la portée des « autres domaines » lorsqu'un crédit SGS est accordé.
 * Le SGS n'est jamais retiré ; on retire 1 à 2 domaines (les moins
 * prioritaires, en fin de liste) sans descendre sous un socle de 2 domaines.
 */
export function allegerPorteeAutresDomaines(
  portee: string[] | undefined | null,
  creditSgs: number,
): string[] {
  const resultat = [...(portee || [])]
  if (!(creditSgs > 0) || resultat.length <= 2) return resultat
  const reduction = Math.min(2, Math.max(1, Math.round(creditSgs * 6)))
  let aRetirer = reduction
  for (let i = resultat.length - 1; i >= 0 && aRetirer > 0; i--) {
    if (resultat[i] === 'SGS') continue
    const nbAutres = resultat.filter(d => d !== 'SGS').length
    if (nbAutres <= 2) break
    resultat.splice(i, 1)
    aRetirer--
  }
  return resultat
}
