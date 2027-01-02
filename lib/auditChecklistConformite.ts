// lib/auditChecklistConformite.ts
// Lot 4 — Audit de conformité des checklists (déterministe, générique).
//
// Analyse chaque template et chaque item à une date de référence :
//   - temporalité des références (en vigueur / périmée / à venir / échéance) ;
//   - références absentes, inconnues, introuvables dans le texte du Kit ;
//   - qualité des questions (vide, vague, doublon) ;
//   - directives SA/NS incomplètes, identiques ou absentes ;
//   - impact des bascules réglementaires à venir ;
//   - couverture documentaire par domaine.
//
// Chaque correction possible donne lieu à une PROPOSITION (avant → après) que
// l'inspecteur doit accepter, ajuster ou refuser : rien n'est appliqué
// automatiquement, les templates ne sont jamais mutés.
// Aucun numéro d'amendement ni de chapitre n'est codé en dur.

import type { KitDocument } from './store'
import type { ChecklistItem, DomaineChecklist } from './store/checklistSlice'
import {
  analyserReferenceReglementaire,
  cleDocumentDepuisDocument,
  formaterIdentifiantEntree,
  indexTemporelDepuisDocuments,
  resoudreDispositionsTemporalite,
  type AlerteTemporalite,
  type DispositionResolueTemporalite,
  type IndexTemporalChecklist,
  type TypePorteeTemporelle,
} from './checklistTemporalite'
import {
  construireSyntheseTemporalite,
  type TransitionReglementaire,
} from './temporaliteSynthese'
import {
  LONGUEUR_MIN_QUESTION,
  SEUIL_DOUBLON_QUESTION,
  motsSignificatifs,
} from './ia/watchdogEvaluation'
import { normaliserDateReference, type StatutTemporal } from './temporaliteReglementaire'
import { getMappingForDomaine, typeOaciCompatible } from './kitDocMapping'

// ── Types publics ────────────────────────────────────────────────────────────

export type GraviteAudit = 'critique' | 'haute' | 'moyenne' | 'basse'

export const ORDRE_GRAVITE: GraviteAudit[] = ['critique', 'haute', 'moyenne', 'basse']

export const POIDS_GRAVITE: Record<GraviteAudit, number> = {
  critique: 15,
  haute: 8,
  moyenne: 3,
  basse: 1,
}

export type TypeFindingAudit =
  | 'reference_perimee'
  | 'reference_a_venir'
  | 'reference_non_applicable'
  | 'reference_document_absent'
  | 'reference_introuvable'
  | 'reference_non_normalisee'
  | 'reference_absente'
  | 'echeance_proche'
  | 'transition_a_venir'
  | 'question_vide'
  | 'question_vague'
  | 'question_doublon'
  | 'directive_incomplete'
  | 'directive_identique'
  | 'directives_manquantes'
  | 'couverture_documentaire'
  | 'couverture_famille'
  | 'perimetre_famille'
  | 'item_manquant'
  | 'item_obsolete'

export type ChampChecklistModifiable =
  | 'reference_reglementaire'
  | 'reference_ras14'
  | 'point_verification'
  | 'description'
  | 'directive_sa'
  | 'directive_ns'
  | 'item'

export type TypePropositionAudit =
  | 'remplacer_reference'
  | 'reformuler_question'
  | 'completer_directive'
  | 'corriger_directive'
  | 'ajouter_item'
  | 'supprimer_item'

export type OrigineProposition = 'regle' | 'ia'

export interface SourcePropositionAudit {
  document?: string
  documentNom?: string
  typeDisposition?: TypePorteeTemporelle
  identifiant?: string
  /** Identifiant de la disposition de remplacement (pour delta sûr). */
  identifiant_alternative?: string
  date_debut?: string
  date_fin?: string
  date_transition?: string
  reference_alternative?: string
  message?: string
  transition_cle?: string
  domaine?: string
  /** Sous-domaine ciblé (titre d'en-tête ou nom de sous-domaine). */
  sousDomaine?: string
  /** Item après lequel insérer un nouvel item. */
  itemAncreId?: string
}

export interface PropositionAudit {
  /** Identifiant stable (template + item + champ + type + cible). */
  id: string
  /** Empreinte du contenu (avant → après + motif) pour mémoriser les décisions. */
  empreinte: string
  templateId: string
  itemId: string
  itemNumero: string
  domaine?: string
  champ: ChampChecklistModifiable
  avant: string
  apres: string
  type: TypePropositionAudit
  typeConstat: TypeFindingAudit
  gravite: GraviteAudit
  motif: string
  source: SourcePropositionAudit
  origine: OrigineProposition
  /** Clé fonctionnelle (ex. ref:5.2.10.5) pour distinguer plusieurs props d'un même item. */
  cible: string
  /** Contenu structuré d'un item à ajouter (ou snapshot d'un item à supprimer). */
  itemCible?: Partial<ChecklistItem> & Record<string, unknown>
}

export interface ConstatAudit {
  id: string
  empreinte: string
  templateId: string
  itemId?: string
  itemNumero?: string
  type: TypeFindingAudit
  gravite: GraviteAudit
  titre: string
  detail: string
  source: SourcePropositionAudit
}

export interface SyntheseTemplateAudit {
  templateId: string
  nbItems: number
  nbPropositions: number
  nbConstats: number
  parGravite: Record<GraviteAudit, number>
  score: number
}

export interface AuditChecklistResult {
  dateReference: string
  templatesAnalyses: number
  totalItems: number
  scoreGlobal: number
  parTemplate: SyntheseTemplateAudit[]
  propositions: PropositionAudit[]
  constats: ConstatAudit[]
  parGravite: Record<GraviteAudit, number>
  parType: Partial<Record<TypeFindingAudit, number>>
}

export interface OptionsAuditChecklist {
  date_reference?: string | Date | null
  seuil_echeance_jours?: number
  /** Horizon (jours) au-delà duquel une transition à venir n'est plus signalée. */
  horizon_transition_jours?: number
}

export interface ItemLocalise {
  item: ChecklistItem
  domaine: string
  sousDomaine?: string
  /** En-tête de sous-domaine détecté structurellement (exclu des contrôles qualité). */
  estSousDomaine?: boolean
}

export interface SousDomaineDetecte {
  itemId: string
  numero: string
  titre: string
  domaine: string
  parentNumero?: string
}

// ── Utilitaires purs ─────────────────────────────────────────────────────────

function fnv1a(texte: string, graine: number): string {
  let h = graine >>> 0
  for (let i = 0; i < texte.length; i++) {
    h ^= texte.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h.toString(16).padStart(8, '0')
}

/** Hash déterministe 64 bits (deux FNV-1a 32 bits) — pas de crypto async. */
export function hashStable(texte: string): string {
  return `${fnv1a(texte, 0x811c9dc5)}${fnv1a(texte, 0x9e3779b9)}`
}

function sansAccents(texte: string): string {
  return (texte || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
}

function normaliserComparaison(texte: string): string {
  return sansAccents(texte).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
}

function longueurSignificative(texte: string): number {
  return (texte || '').replace(/[^a-zA-Z0-9àâäéèêëîïôöùûüç]/gi, '').length
}

function escapeRegex(texte: string): string {
  return texte.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function compterGravitesVide(): Record<GraviteAudit, number> {
  return { critique: 0, haute: 0, moyenne: 0, basse: 0 }
}

/**
 * Remplace un identifiant de disposition dans une référence réglementaire
 * (ex. « § 5.2.10.5 » → « § 5.2.10.6 », « 19.A » → « 19.B », « Chapitre 4 » →
 * « Chapitre 4 BIS »). Retourne null si aucun remplacement n'a eu lieu.
 */
export function remplacerDispositionDansReference(
  reference: string,
  ancienIdentifiant: string,
  nouveauIdentifiant: string,
): string | null {
  const ancien = (ancienIdentifiant || '').trim()
  const nouveau = (nouveauIdentifiant || '').trim()
  if (!reference || !ancien || !nouveau || ancien === nouveau) return null
  const re = new RegExp(`(?<![0-9A-Za-z.])${escapeRegex(ancien)}(?![0-9A-Za-z.])`, 'g')
  if (!re.test(reference)) return null
  const remplacee = reference.replace(re, nouveau)
  return remplacee !== reference ? remplacee : null
}

function identifiantPresentDansTexte(texteLower: string, identifiant: string): boolean {
  const brut = identifiant.toLowerCase().trim()
  if (!brut) return false
  const chercher = (id: string): boolean => {
    const morceaux = id.split(/[.\s-]+/).filter(Boolean).map(escapeRegex)
    if (morceaux.length === 0) return false
    const motif = morceaux.join('[\\s.-]{0,2}')
    const re = new RegExp(`(^|[^0-9a-z])${motif}([^0-9a-z]|$)`, 'i')
    return re.test(texteLower)
  }
  if (chercher(brut)) return true
  // « C2 » (chapitre 2) : le texte écrit généralement « Chapitre 2 ».
  const mChap = brut.match(/^c\s*(\d+)$/)
  if (mChap && new RegExp(`(^|[^0-9a-z])(chapitre|chap\\.?)\\s*${mChap[1]}([^0-9a-z]|$)`, 'i').test(texteLower)) {
    return true
  }
  // Suffixes/prefixes OCR ou partie : « 19.1.2.E », « II8.3.5.2 » → noyau numérique.
  const noyau = brut.match(/\d+(?:\.\d+)+/)
  if (noyau && noyau[0] !== brut && chercher(noyau[0])) return true
  return false
}

function ressemblanceTokens(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0
  const [petit, grand] = a.size <= b.size ? [a, b] : [b, a]
  let inter = 0
  for (const m of petit) if (grand.has(m)) inter++
  return inter / Math.max(a.size, b.size)
}

// ── Détection structurelle des sous-domaines ────────────────────────────────
//
// Dans les templates réels, les en-têtes de sous-domaine (ex. « IT1.1 Piste »,
// « SOP2.6 Sécurité des pistes ») sont stockés comme des items ordinaires. On
// les reconnaît structurellement — sans numéro codé en dur :
//   - numéro de type préfixe + chiffres (IT1.1, SOP4.1, IT08…) ;
//   - titre court, non interrogatif ;
//   - aucune directive SA/NS ;
//   - présence d'enfants numérotés (préfixe « <numéro>. »), sur 2 niveaux max.
// Ils restent affichés dans la checklist, mais sont exclus des contrôles
// qualité / propositions / score / reference_absente.

const LONGUEUR_MAX_TITRE_SOUS_DOMAINE = 60
const RE_NUMERO_STRUCTURE = /^[A-Za-zÀ-ÿ]{1,12}\s*\d+(?:\.\d+)*$/

export function cleItemLocalise(item: ChecklistItem, domaine: string): string {
  const id = String(item?.id || '').trim()
  if (id) return id
  return `${domaine}|${String(item?.numero || '').trim()}`
}

export function estNumeroStructure(numero: string | undefined | null): boolean {
  return RE_NUMERO_STRUCTURE.test(String(numero || '').replace(/\s+/g, ' ').trim())
}

function titreCourtNonInterrogatif(texte: string): boolean {
  const t = String(texte || '').replace(/\s+/g, ' ').trim()
  if (!t || t.length > LONGUEUR_MAX_TITRE_SOUS_DOMAINE) return false
  if (/[?]/.test(t)) return false
  const lower = t.toLowerCase()
  if (/(^|[\s(:-])(est|sont|a|ont|existe|existent|dispose|disposent|veille|veillent|peut|peuvent|doit|doivent|quel|quelle|quels|quelles|comment|pourquoi|où|combien|quand)([\s,:;.)?-]|$)/.test(lower)) {
    return false
  }
  if (/\b(est|sont|a|ont|peut|doit|veut|faut)-(il|elle|ils|elles|on)\b/.test(lower)) return false
  return true
}

function itemsDuDomaine(d: DomaineChecklist): ChecklistItem[] {
  const out: ChecklistItem[] = []
  const walk = (node: any) => {
    for (const it of node?.items || []) out.push(it)
    for (const sd of node?.sousDomaines || []) walk(sd)
    for (const ssd of node?.sousSousDomaines || []) walk(ssd)
  }
  walk(d)
  return out
}

/** Détecte les en-têtes de sous-domaine structurels d'une hiérarchie. */
export function detecterSousDomaines(
  hierarchie: DomaineChecklist[] | undefined | null,
): Map<string, SousDomaineDetecte> {
  const out = new Map<string, SousDomaineDetecte>()
  for (const d of hierarchie || []) {
    const domaine = d.nom || d.code || ''
    const items = itemsDuDomaine(d)
    const numeros = items
      .map(it => String(it.numero || '').replace(/\s+/g, ' ').trim())
      .filter(n => estNumeroStructure(n))
    for (const it of items) {
      const num = String(it.numero || '').replace(/\s+/g, ' ').trim()
      if (!num || !estNumeroStructure(num)) continue
      const sa = String(it.directive_sa || '').trim()
      const ns = String(it.directive_ns || '').trim()
      if (sa || ns) continue
      const titre = String(it.point_verification || it.description || '').replace(/\s+/g, ' ').trim()
      // Un en-tête explicitement édité comme sous-domaine reste structurel même
      // si son nouveau titre sort des critères heuristiques (longueur, etc.).
      const marqueEnTete = (it as any).enTeteStructurel === true
      if (!marqueEnTete && !titreCourtNonInterrogatif(titre)) continue
      const prefixe = `${num}.`
      const aDesEnfants = numeros.some(n => n !== num && n.startsWith(prefixe))
      if (!aDesEnfants) continue
      out.set(cleItemLocalise(it, domaine), {
        itemId: String(it.id || ''),
        numero: num,
        titre,
        domaine,
      })
    }
  }
  // Parent de niveau supérieur (2 niveaux acceptés : SOP4.1 → SOP4.1.1).
  const detection = [...out.entries()]
  for (const [cle, h] of detection) {
    let parent: SousDomaineDetecte | undefined
    for (const autre of out.values()) {
      if (autre === h || autre.domaine !== h.domaine) continue
      if (h.numero.startsWith(`${autre.numero}.`)) {
        if (!parent || autre.numero.length > parent.numero.length) parent = autre
      }
    }
    if (parent) out.set(cle, { ...h, parentNumero: parent.numero })
  }
  return out
}

/** Parcours ordonné de la hiérarchie (domaines → items, sous-domaines, sous-sous-domaines). */
export function collecterItemsChecklist(hierarchie: DomaineChecklist[] | undefined | null): ItemLocalise[] {
  const headers = detecterSousDomaines(hierarchie)
  const headersParDomaine = new Map<string, SousDomaineDetecte[]>()
  for (const h of headers.values()) {
    const liste = headersParDomaine.get(h.domaine) || []
    liste.push(h)
    headersParDomaine.set(h.domaine, liste)
  }
  const out: ItemLocalise[] = []
  const pousser = (item: ChecklistItem, domaine: string, sousDomaineNoeud?: string) => {
    if (headers.has(cleItemLocalise(item, domaine))) {
      out.push({
        item,
        domaine,
        ...(sousDomaineNoeud ? { sousDomaine: sousDomaineNoeud } : {}),
        estSousDomaine: true,
      })
      return
    }
    const num = String(item?.numero || '').replace(/\s+/g, ' ').trim()
    let parent: SousDomaineDetecte | undefined
    if (num) {
      for (const cand of headersParDomaine.get(domaine) || []) {
        if (num.startsWith(`${cand.numero}.`)) {
          if (!parent || cand.numero.length > parent.numero.length) parent = cand
        }
      }
    }
    const contexte = parent?.titre || sousDomaineNoeud
    out.push({ item, domaine, ...(contexte ? { sousDomaine: contexte } : {}) })
  }
  for (const d of hierarchie || []) {
    const domaine = d.nom || d.code || ''
    for (const item of d.items || []) pousser(item, domaine)
    for (const sd of d.sousDomaines || []) {
      for (const item of sd.items || []) pousser(item, domaine, sd.nom)
      for (const ssd of sd.sousSousDomaines || []) {
        for (const item of ssd.items || []) pousser(item, domaine, ssd.nom || sd.nom)
      }
    }
  }
  return out
}

const CODES_DOMAINES_CONNUS = ['SGS', 'PHY', 'OLS', 'OPS', 'ELEC', 'RA', 'COP', 'MFP', 'SLI']

// Familles de certification (IT / SOP), SGS restant à part.
// IT = tous les domaines sauf OPS/COP ; SOP = tous les domaines (COP inclus).
const DOMAINES_CERTIFICATION = CODES_DOMAINES_CONNUS.filter(c => c !== 'SGS')
export const DOMAINES_FAMILLE_IT = DOMAINES_CERTIFICATION.filter(c => c !== 'OPS' && c !== 'COP')
export const DOMAINES_FAMILLE_SOP = [...DOMAINES_CERTIFICATION]

function typeFamilleTemplate(templateId: string): string {
  return String(templateId || '').split('_')[0].toUpperCase()
}

function domainesDuTemplate(hierarchie: DomaineChecklist[]): string[] {
  const trouves = new Set<string>()
  for (const d of hierarchie || []) {
    const source = `${d.code || ''} ${d.nom || ''}`.toUpperCase()
    for (const code of CODES_DOMAINES_CONNUS) {
      if (new RegExp(`(^|[^A-Z])${code}([^A-Z]|$)`).test(source)) trouves.add(code)
    }
  }
  return [...trouves]
}

function textesDocuments(documents: KitDocument[]): Map<string, string> {
  const textes = new Map<string, string>()
  for (const doc of documents) {
    const cle = cleDocumentDepuisDocument(doc)
    if (!cle) continue
    const morceaux: string[] = []
    if (doc.contenu_complet && doc.contenu_complet.trim()) morceaux.push(doc.contenu_complet)
    for (const e of doc.extraits || []) {
      if (e.contenu_resume) morceaux.push(e.contenu_resume)
    }
    const texte = morceaux.join('\n').trim()
    if (texte) textes.set(cle, texte.toLowerCase())
  }
  return textes
}

function nettoyerQuestions(question: string): string {
  return question.replace(/\s+/g, ' ').trim()
}

// ── Moteur d'audit ───────────────────────────────────────────────────────────

interface ContexteAudit {
  index: IndexTemporalChecklist
  dateRef: string
  seuilEcheance: number
  horizonTransition: number
  documents: KitDocument[]
  docsParCle: Map<string, KitDocument>
  textesParCle: Map<string, string>
  transitionsAVenir: Array<{
    transition: TransitionReglementaire
    sortants: Set<string>
  }>
}

function construireContexte(
  documents: KitDocument[],
  dateRef: string,
  options: OptionsAuditChecklist,
): ContexteAudit {
  const index = indexTemporelDepuisDocuments(documents)
  const docsParCle = new Map<string, KitDocument>()
  for (const doc of documents) {
    const cle = cleDocumentDepuisDocument(doc)
    if (cle) docsParCle.set(cle, doc)
  }
  const seuilEcheance = options.seuil_echeance_jours ?? 180
  // Horizon par défaut large (5 ans) pour signaler les bascules lointaines
  // (ex. campagne suivante) sans les transformer en propositions.
  const horizonTransition = options.horizon_transition_jours ?? 1825

  const synthese = construireSyntheseTemporalite(documents, {
    date_reference: dateRef,
    seuil_echeance_jours: seuilEcheance,
  })
  const limite = ajouterJoursIso(dateRef, horizonTransition)
  const transitionsAVenir = synthese.transitions
    .filter(t => t.statut !== 'passee' && (!limite || t.date <= limite))
    .map(t => {
      const sortants = new Set<string>()
      for (const p of t.sortants.principaux) sortants.add(p.identifiant)
      for (const p of t.sortants.paragraphes) sortants.add(p)
      return { transition: t, sortants }
    })
    .filter(t => t.sortants.size > 0)

  return {
    index,
    dateRef,
    seuilEcheance,
    horizonTransition,
    documents,
    docsParCle,
    textesParCle: textesDocuments(documents),
    transitionsAVenir,
  }
}

function ajouterJoursIso(iso: string, jours: number): string | null {
  const t = Date.parse(`${iso}T00:00:00Z`)
  if (!Number.isFinite(t)) return null
  return new Date(t + jours * 86400000).toISOString().slice(0, 10)
}

function nomDocument(ctx: ContexteAudit, cle: string): string {
  const doc = ctx.docsParCle.get(cle)
  return doc?.nom || doc?.reference_base || cle
}

/**
 * Clés de documents du Kit correspondant à une clé citée dans une référence.
 * Gère les parties (Doc 9981, Partie II → doc:9981), les volumes et l'alias
 * PANS (PANS AGA → document dont le nom contient « PANS »).
 */
function clesDocumentsKitPourReference(ctx: ContexteAudit, cle: string): string[] {
  if (!cle) return []
  if (ctx.docsParCle.has(cle)) return [cle]
  const clesKit = [...ctx.docsParCle.keys()]
  const parPrefixe = clesKit.filter(k => k.startsWith(`${cle}:`))
  if (parPrefixe.length > 0) return parPrefixe
  const base = cle.replace(/(:(?:vol|part)[^:]+)+$/, '')
  if (base !== cle) {
    if (ctx.docsParCle.has(base)) return [base]
    const parPrefixeBase = clesKit.filter(k => k.startsWith(`${base}:`))
    if (parPrefixeBase.length > 0) return parPrefixeBase
  }
  if (cle.startsWith('pans:')) {
    const pans = clesKit.filter(k => {
      const doc = ctx.docsParCle.get(k)
      return /\bpans\b/i.test(`${doc?.nom || ''} ${doc?.reference_base || ''}`)
    })
    if (pans.length > 0) return pans
  }
  return []
}

interface CollecteurTemplate {
  templateId: string
  propositions: PropositionAudit[]
  constats: ConstatAudit[]
  parType: Map<TypeFindingAudit, number>
  parGravite: Record<GraviteAudit, number>
}

function creerCollecteur(templateId: string): CollecteurTemplate {
  return {
    templateId,
    propositions: [],
    constats: [],
    parType: new Map(),
    parGravite: compterGravitesVide(),
  }
}

function ajouterConstat(
  col: CollecteurTemplate,
  data: Omit<ConstatAudit, 'id' | 'empreinte'> & { cible: string; detail: string },
): void {
  const { cible, ...reste } = data
  const id = `constat_${hashStable([reste.templateId, reste.itemId || '', reste.type, cible].join('|'))}`
  const empreinte = hashStable([id, reste.titre, reste.detail].join('|'))
  col.constats.push({ ...reste, id, empreinte })
  col.parType.set(reste.type, (col.parType.get(reste.type) || 0) + 1)
  col.parGravite[reste.gravite]++
}

function ajouterProposition(
  col: CollecteurTemplate,
  data: Omit<PropositionAudit, 'id' | 'empreinte'> & { cible: string },
): void {
  const id = `prop_${hashStable([data.templateId, data.itemId, data.champ, data.type, data.cible].join('|'))}`
  const empreinte = hashStable([id, data.avant, data.apres, data.motif].join('|'))
  col.propositions.push({ ...data, id, empreinte })
  col.parType.set(data.typeConstat, (col.parType.get(data.typeConstat) || 0) + 1)
  col.parGravite[data.gravite]++
}

function sourceDisposition(ctx: ContexteAudit, disp: DispositionResolueTemporalite): SourcePropositionAudit {
  return {
    document: disp.document,
    documentNom: nomDocument(ctx, disp.document),
    typeDisposition: disp.candidatType,
    identifiant: disp.candidatIdentifiant,
    ...(disp.alternative ? { identifiant_alternative: disp.alternative.identifiant } : {}),
    ...(disp.fenetre.applicable_du ? { date_debut: disp.fenetre.applicable_du } : {}),
    ...(disp.fenetre.applicable_au ? { date_fin: disp.fenetre.applicable_au } : {}),
    ...(disp.referenceAlternative ? { reference_alternative: disp.referenceAlternative } : {}),
    ...(disp.message ? { message: disp.message } : {}),
  }
}

function analyserCouvertureTemplate(
  col: CollecteurTemplate,
  hierarchie: DomaineChecklist[],
  ctx: ContexteAudit,
): void {
  for (const code of domainesDuTemplate(hierarchie)) {
    const mapping = getMappingForDomaine(code, 'aerodrome') || getMappingForDomaine(code, 'helistation')
    if (!mapping) continue
    const couvert = ctx.documents.some(doc => {
      const texte = `${doc.reference_base || ''} ${doc.nom || ''}`
      return mapping.sources.some(src => {
        if (!typeOaciCompatible(src.type_oaci, doc.type_document_oaci)) return false
        src.ref_pattern.lastIndex = 0
        return src.ref_pattern.test(texte)
      })
    })
    if (couvert) continue
    ajouterConstat(col, {
      templateId: col.templateId,
      type: 'couverture_documentaire',
      gravite: 'moyenne',
      titre: `Couverture documentaire incomplète — domaine ${code}`,
      detail: `Aucun document du Kit ne couvre le domaine ${code}. Importez ou rattachez le référentiel applicable à ce domaine.`,
      source: { domaine: code },
      cible: `domaine:${code}`,
    })
  }
}

function analyserPerimetreFamille(
  col: CollecteurTemplate,
  templateId: string,
  hierarchie: DomaineChecklist[],
): void {
  const famille = typeFamilleTemplate(templateId)
  if (famille !== 'IT' && famille !== 'SOP') return
  const interdits = famille === 'IT' ? ['OPS', 'COP'] : ['SGS']
  for (const code of domainesDuTemplate(hierarchie)) {
    if (!interdits.includes(code)) continue
    ajouterConstat(col, {
      templateId: col.templateId,
      type: 'perimetre_famille',
      gravite: 'moyenne',
      titre: `Domaine hors périmètre ${famille} — ${code}`,
      detail: famille === 'IT'
        ? `Le domaine ${code} relève de la famille SOP (organisation et procédures) et ne doit pas figurer dans une checklist IT.`
        : `Le domaine ${code} est traité par la famille SGS, séparément des checklists SOP.`,
      source: { domaine: code },
      cible: `famille:${famille}:hors:${code}`,
    })
  }
}

function analyserItem(
  col: CollecteurTemplate,
  localise: ItemLocalise,
  ctx: ContexteAudit,
  tokensQuestion: Map<string, Set<string>>,
  itemsPrecedents: Array<{ id: string; numero: string; question: string }>,
  compteurDirectivesVides: { n: number },
): { alerteEcheance: boolean } {
  const { item, domaine } = localise
  const itemId = String(item.id || '')
  const numero = String(item.numero || item.reference_ras14 || item.id || '')
  const reference = String(item.reference_reglementaire || item.reference_ras14 || '').trim()
  const champRef: ChampChecklistModifiable =
    String(item.reference_reglementaire || '').trim()
      ? 'reference_reglementaire'
      : (String(item.reference_ras14 || '').trim() ? 'reference_ras14' : 'reference_reglementaire')
  const question = nettoyerQuestions(String(item.point_verification || item.description || ''))
  const libelleItem = numero || itemId || '?'
  let alerteEcheance = false

  const base = {
    templateId: col.templateId,
    itemId,
    itemNumero: numero,
    ...(domaine ? { domaine } : {}),
  }

  // ── 1. Référence réglementaire ─────────────────────────────────────────────
  if (!reference) {
    ajouterConstat(col, {
      ...base,
      type: 'reference_absente',
      gravite: 'moyenne',
      titre: `Référence réglementaire absente (item ${libelleItem})`,
      detail: `L'item « ${question.slice(0, 80) || libelleItem} » ne cite aucun texte : un constat fondé sur cet item serait fragile en instruction.`,
      source: {},
      cible: 'ref:absente',
    })
  } else {
    const analyse = analyserReferenceReglementaire(reference)
    if (analyse.documents.length === 0) {
      ajouterConstat(col, {
        ...base,
        type: 'reference_non_normalisee',
        gravite: 'basse',
        titre: `Référence non normalisée (item ${libelleItem})`,
        detail: `La référence « ${reference.slice(0, 120)} » n'est rattachée à aucun document identifiable du Kit.`,
        source: { message: reference },
        cible: 'ref:format',
      })
    } else {
      const docsAbsents = analyse.documents.filter(k => clesDocumentsKitPourReference(ctx, k).length === 0)
      if (docsAbsents.length > 0) {
        ajouterConstat(col, {
          ...base,
          type: 'reference_document_absent',
          gravite: 'moyenne',
          titre: `Document cité absent du Kit (item ${libelleItem})`,
          detail: `La référence cite ${docsAbsents.join(', ')} qui n'est pas présent dans les documents du Kit.`,
          source: { document: docsAbsents[0] },
          cible: `ref:doc:${docsAbsents.join(',')}`,
        })
      }

      const dispositions = resoudreDispositionsTemporalite(reference, ctx.index, ctx.dateRef, {
        seuil_echeance_jours: ctx.seuilEcheance,
      })
      const dejaTraite = new Set<string>()
      for (const disp of dispositions) {
        const cleDisp = `${disp.document}|${disp.candidatType}:${disp.candidatIdentifiant}|${disp.statut}|${disp.alerte}`
        if (dejaTraite.has(cleDisp)) continue
        dejaTraite.add(cleDisp)
        const source = sourceDisposition(ctx, disp)
        const cible = `ref:${disp.candidatType}:${disp.candidatIdentifiant}`

        if (disp.statut === 'perimee') {
          const alternative = disp.alternative
          const remplacee = alternative
            ? remplacerDispositionDansReference(reference, disp.candidatIdentifiant, alternative.identifiant)
            : null
          if (alternative && remplacee && itemId) {
            const motif = `Référence périmée${disp.message ? ` (${disp.message})` : ''} — disposition applicable au ${ctx.dateRef} : ${disp.referenceAlternative || alternative.libelle}.`
            ajouterProposition(col, {
              ...base,
              champ: champRef,
              avant: reference,
              apres: remplacee,
              type: 'remplacer_reference',
              typeConstat: 'reference_perimee',
              gravite: 'critique',
              motif,
              source,
              origine: 'regle',
              cible,
            })
          } else {
            ajouterConstat(col, {
              ...base,
              type: 'reference_perimee',
              gravite: 'critique',
              titre: `Référence périmée (item ${libelleItem})`,
              detail: `${disp.message || `La disposition ${formaterIdentifiantEntree({ type: disp.candidatType, identifiant: disp.candidatIdentifiant })} est périmée au ${ctx.dateRef}.`} Aucune disposition de remplacement n'a pu être proposée automatiquement : à revoir manuellement.`,
              source,
              cible,
            })
          }
        } else if (disp.statut === 'a_venir') {
          const alternative = disp.alternative
          const remplacee = alternative
            ? remplacerDispositionDansReference(reference, disp.candidatIdentifiant, alternative.identifiant)
            : null
          if (alternative && remplacee && itemId) {
            const motif = `Référence à venir${disp.message ? ` (${disp.message})` : ''} — version applicable au ${ctx.dateRef} : ${disp.referenceAlternative || alternative.libelle}.`
            ajouterProposition(col, {
              ...base,
              champ: champRef,
              avant: reference,
              apres: remplacee,
              type: 'remplacer_reference',
              typeConstat: 'reference_a_venir',
              gravite: 'haute',
              motif,
              source,
              origine: 'regle',
              cible,
            })
          } else {
            ajouterConstat(col, {
              ...base,
              type: 'reference_non_applicable',
              gravite: 'haute',
              titre: `Référence non applicable à la date de référence (item ${libelleItem})`,
              detail: `${disp.message || `La disposition ${formaterIdentifiantEntree({ type: disp.candidatType, identifiant: disp.candidatIdentifiant })} n'est pas applicable au ${ctx.dateRef}.`} Aucune version applicable antérieure n'a été détectée.`,
              source,
              cible,
            })
          }
        } else if (disp.statut === 'en_vigueur' && disp.alerte === 'echeance_proche') {
          alerteEcheance = true
          const gravite: GraviteAudit = (disp.joursAvantEcheance ?? 999) <= 30 ? 'haute' : 'moyenne'
          ajouterConstat(col, {
            ...base,
            type: 'echeance_proche',
            gravite,
            titre: `Échéance réglementaire proche (item ${libelleItem})`,
            detail: disp.message || `Disposition applicable jusqu'au ${disp.fenetre.applicable_au}.`,
            source,
            cible,
          })
        }
      }

      // Dispositions non indexées temporellement : vérifier leur présence dans le
      // texte du Kit (distinguer « stable » de « introuvable »).
      if (dispositions.length === 0 && analyse.localisations.length > 0) {
        const clesCitees = analyse.documents.flatMap(k => clesDocumentsKitPourReference(ctx, k))
        const textes = clesCitees
          .map(k => ({ cle: k, texte: ctx.textesParCle.get(k) || '' }))
          .filter(t => t.texte.length > 0)
        if (textes.length > 0) {
          const introuvables: Array<{ type: TypePorteeTemporelle; identifiant: string; cle: string }> = []
          for (const seg of analyse.segments) {
            const cleSeg = seg.document
            if (!cleSeg) continue
            const clesKit = clesDocumentsKitPourReference(ctx, cleSeg)
            if (clesKit.length === 0) continue
            const cle = clesKit[0]
            const texte = ctx.textesParCle.get(cle)
            if (!texte) continue
            for (const loc of seg.localisations) {
              if (!identifiantPresentDansTexte(texte, loc.identifiant)) {
                introuvables.push({ type: loc.type, identifiant: loc.identifiant, cle })
              }
            }
          }
          if (introuvables.length > 0) {
            const premier = introuvables[0]
            ajouterConstat(col, {
              ...base,
              type: 'reference_introuvable',
              gravite: 'haute',
              titre: `Disposition introuvable dans le texte (item ${libelleItem})`,
              detail: `Introuvable dans ${nomDocument(ctx, premier.cle)} : ${introuvables.slice(0, 3).map(x => x.identifiant).join(', ')}${introuvables.length > 3 ? '…' : ''}. Vérifier l'OCR, la numérotation ou corriger la référence.`,
              source: {
                document: premier.cle,
                documentNom: nomDocument(ctx, premier.cle),
                typeDisposition: premier.type,
                identifiant: premier.identifiant,
              },
              cible: `ref:introuvable:${introuvables.map(x => x.identifiant).join(',')}`,
            })
          }
        }
      }

      // Transition réglementaire à venir (impact sans être encore en échéance).
      if (!alerteEcheance && analyse.documents.length > 0) {
        for (const { transition, sortants } of ctx.transitionsAVenir) {
          if (transition.echeanceProche) continue // déjà couvert par « échéance proche »
          const touche = analyse.segments.some(seg => {
            if (!seg.document) return false
            const correspond = transition.document === seg.document
              || transition.document.startsWith(`${seg.document}:`)
              || seg.document.startsWith(`${transition.document}:`)
            if (!correspond) return false
            return seg.localisations.some(loc => sortants.has(loc.identifiant))
          })
          if (!touche) continue
          ajouterConstat(col, {
            ...base,
            type: 'transition_a_venir',
            gravite: transition.joursRestants <= 30 ? 'moyenne' : 'basse',
            titre: `Transition réglementaire à venir (item ${libelleItem})`,
            detail: `${transition.type === 'bascule' ? 'Bascule' : transition.type === 'debut' ? 'Entrée en applicabilité' : "Fin d'applicabilité"} prévue le ${transition.date} pour ${transition.documentNom} : la disposition citée est concernée. Prévoir la revue du template à cette échéance.`,
            source: {
              document: transition.document,
              documentNom: transition.documentNom,
              date_transition: transition.date,
              transition_cle: transition.cle,
              message: transition.type,
            },
            cible: `transition:${transition.cle}`,
          })
          break
        }
      }
    }
  }

  // ── 2. Qualité de la question ──────────────────────────────────────────────
  if (!question) {
    const apres = `Vérifier la conformité de l'item ${libelleItem}${reference ? ` au regard de ${reference}` : ''} et consigner les preuves.`
    ajouterProposition(col, {
      ...base,
      champ: 'point_verification',
      avant: '',
      apres,
      type: 'reformuler_question',
      typeConstat: 'question_vide',
      gravite: 'haute',
      motif: `Énoncé de l'item ${libelleItem} vide : proposition d'énoncé de base à ajuster.`,
      source: {},
      origine: 'regle',
      cible: 'question:vide',
    })
  } else if (longueurSignificative(question) < LONGUEUR_MIN_QUESTION) {
    const apres = `${question.replace(/[.\s]+$/, '')} — préciser l'élément vérifié, le critère attendu et la preuve à fournir${reference ? ` (${reference})` : ''}.`
    ajouterProposition(col, {
      ...base,
      champ: 'point_verification',
      avant: question,
      apres,
      type: 'reformuler_question',
      typeConstat: 'question_vague',
      gravite: 'basse',
      motif: `Énoncé trop court ou vague (${longueurSignificative(question)} caractères significatifs, minimum ${LONGUEUR_MIN_QUESTION}).`,
      source: {},
      origine: 'regle',
      cible: 'question:longueur',
    })
  }

  if (question) {
    const tokens = tokensQuestion.get(itemId)
    if (tokens && tokens.size > 0) {
      for (const prec of itemsPrecedents) {
        if (!prec.question) continue
        const precTokens = tokensQuestion.get(prec.id)
        if (!precTokens) continue
        const score = ressemblanceTokens(tokens, precTokens)
        if (score >= SEUIL_DOUBLON_QUESTION) {
          ajouterConstat(col, {
            ...base,
            type: 'question_doublon',
            gravite: 'moyenne',
            titre: `Question en doublon (item ${libelleItem} ≈ ${prec.numero || prec.id})`,
            detail: `« ${question.slice(0, 90)} » ressemble à l'item ${prec.numero || prec.id} (« ${prec.question.slice(0, 90)} », ${Math.round(score * 100)} %). Fusionner ou préciser l'un des deux.`,
            source: {},
            cible: `question:doublon:${prec.id}`,
          })
          break
        }
      }
    }
  }

  // ── 3. Directives SA / NS ──────────────────────────────────────────────────
  const sa = String(item.directive_sa || '').trim()
  const ns = String(item.directive_ns || '').trim()
  const refSuffixe = reference ? ` (${reference})` : ''

  if (!sa && !ns) {
    compteurDirectivesVides.n++
  } else if (sa && !ns) {
    const apres = `Non satisfaisant : au moins une exigence de l'item ${libelleItem} n'est pas respectée ou n'est pas démontrée${refSuffixe}.`
    ajouterProposition(col, {
      ...base,
      champ: 'directive_ns',
      avant: '',
      apres,
      type: 'completer_directive',
      typeConstat: 'directive_incomplete',
      gravite: 'moyenne',
      motif: `Critère Non Satisfaisant manquant sur l'item ${libelleItem} alors que le critère SA est renseigné.`,
      source: {},
      origine: 'regle',
      cible: 'directive:ns',
    })
  } else if (!sa && ns) {
    const apres = `Satisfaisant : toutes les exigences de l'item ${libelleItem} sont respectées et les preuves sont disponibles${refSuffixe}.`
    ajouterProposition(col, {
      ...base,
      champ: 'directive_sa',
      avant: '',
      apres,
      type: 'completer_directive',
      typeConstat: 'directive_incomplete',
      gravite: 'moyenne',
      motif: `Critère Satisfaisant manquant sur l'item ${libelleItem} alors que le critère NS est renseigné.`,
      source: {},
      origine: 'regle',
      cible: 'directive:sa',
    })
  } else if (normaliserComparaison(sa) === normaliserComparaison(ns)) {
    let apres = `Non satisfaisant : au moins une exigence de l'item ${libelleItem} n'est pas respectée ou n'est pas démontrée.`
    if (normaliserComparaison(apres) === normaliserComparaison(ns)) {
      apres = `Non satisfaisant : l'exigence contrôlée à l'item ${libelleItem} n'est pas démontrée.`
    }
    ajouterProposition(col, {
      ...base,
      champ: 'directive_ns',
      avant: ns,
      apres,
      type: 'corriger_directive',
      typeConstat: 'directive_identique',
      gravite: 'moyenne',
      motif: `Critères Satisfaisant et Non Satisfaisant identiques sur l'item ${libelleItem} : l'inspecteur ne peut pas trancher.`,
      source: {},
      origine: 'regle',
      cible: 'directive:identique',
    })
  }

  return { alerteEcheance }
}

/**
 * Audite tous les templates de checklists fournis à la date de référence.
 * Fonction pure : ni les documents ni les templates ne sont mutés.
 */
export function auditerChecklists(
  documents: KitDocument[],
  templates: Record<string, DomaineChecklist[]>,
  options: OptionsAuditChecklist = {},
): AuditChecklistResult {
  const dateRef = normaliserDateReference(options.date_reference)
  const docs = (documents || []).filter(Boolean)
  const ctx = construireContexte(docs, dateRef, options)

  const parGravite = compterGravitesVide()
  const parTypeGlobal = new Map<TypeFindingAudit, number>()
  const syntheses: SyntheseTemplateAudit[] = []
  const toutesPropositions: PropositionAudit[] = []
  const tousConstats: ConstatAudit[] = []
  let totalItems = 0
  let templatesAnalyses = 0

  const famillesPresentes = new Set<string>()
  const domainesParFamille = new Map<string, Set<string>>()

  for (const [templateId, hierarchie] of Object.entries(templates || {})) {
    if (!Array.isArray(hierarchie) || hierarchie.length === 0) continue
    templatesAnalyses++
    // Les en-têtes de sous-domaine détectés structurellement restent dans la
    // checklist mais sont exclus de l'analyse (qualité, score, propositions).
    const localises = collecterItemsChecklist(hierarchie).filter(l => !l.estSousDomaine)
    totalItems += localises.length
    const col = creerCollecteur(templateId)

    analyserCouvertureTemplate(col, hierarchie, ctx)
    analyserPerimetreFamille(col, templateId, hierarchie)

    const famille = typeFamilleTemplate(templateId)
    if (famille === 'IT' || famille === 'SOP') {
      famillesPresentes.add(famille)
      const set = domainesParFamille.get(famille) || new Set<string>()
      for (const code of domainesDuTemplate(hierarchie)) set.add(code)
      domainesParFamille.set(famille, set)
    }

    // Pré-calcul des tokens de questions pour la détection de doublons.
    const tokensQuestion = new Map<string, Set<string>>()
    const itemsPrecedents: Array<{ id: string; numero: string; question: string }> = []
    for (const { item } of localises) {
      const q = nettoyerQuestions(String(item.point_verification || item.description || ''))
      const id = String(item.id || '')
      if (id && q) tokensQuestion.set(id, motsSignificatifs(q))
    }

    // Directives : contrôle individuel seulement si le template pratique déjà SA/NS.
    const directiveAttendue = localises.some(({ item }) =>
      String(item.directive_sa || '').trim() !== '' || String(item.directive_ns || '').trim() !== '',
    )
    const compteurDirectivesVides = { n: 0 }

    for (const localise of localises) {
      const { item } = localise
      const id = String(item.id || '')
      const question = nettoyerQuestions(String(item.point_verification || item.description || ''))
      analyserItem(
        col,
        localise,
        ctx,
        tokensQuestion,
        itemsPrecedents,
        compteurDirectivesVides,
      )
      if (id && question) {
        itemsPrecedents.push({ id, numero: String(item.numero || id), question })
      }
    }

    if (directiveAttendue && compteurDirectivesVides.n > 0) {
      ajouterConstat(col, {
        templateId,
        type: 'directives_manquantes',
        gravite: 'basse',
        titre: `${compteurDirectivesVides.n} item(s) sans critères SA/NS`,
        detail: `Ce template renseigne des directives SA/NS sur d'autres items mais ${compteurDirectivesVides.n} item(s) n'en ont aucune : l'inspecteur n'a pas de critère objectif pour trancher.`,
        source: {},
        cible: 'directive:vide:template',
      })
    } else if (!directiveAttendue && compteurDirectivesVides.n > 0) {
      // Template sans aucune directive : un seul constat agrégé pour éviter le bruit.
      ajouterConstat(col, {
        templateId,
        type: 'directives_manquantes',
        gravite: 'basse',
        titre: `Aucune directive SA/NS (${compteurDirectivesVides.n} items)`,
        detail: `Aucun item de ce template ne porte de critère Satisfaisant / Non Satisfaisant.`,
        source: {},
        cible: 'directive:vide:template',
      })
    }

    // Score du template (0-100)
    let deduction = 0
    for (const g of ORDRE_GRAVITE) {
      deduction += col.parGravite[g] * POIDS_GRAVITE[g]
      parGravite[g] += col.parGravite[g]
    }
    // Score 0-100 : pénalité moyenne par item (×15), pour que les grands
    // templates ne soient pas mécaniquement ramenés à 0 par leur volume.
    const score = Math.max(0, Math.min(100, Math.round(100 - (deduction / Math.max(1, localises.length)) * 15)))
    for (const [type, n] of col.parType) {
      parTypeGlobal.set(type, (parTypeGlobal.get(type) || 0) + n)
    }
    syntheses.push({
      templateId,
      nbItems: localises.length,
      nbPropositions: col.propositions.length,
      nbConstats: col.constats.length,
      parGravite: col.parGravite,
      score,
    })
    toutesPropositions.push(...col.propositions)
    tousConstats.push(...col.constats)
  }

  // Contrôle de couverture des familles de certification (IT / SOP). Le
  // périmètre est apprécié au niveau de la famille : une famille IT répartie
  // sur plusieurs templates (limitation d'obstacles, RA, réseaux, SLI) doit
  // couvrir ensemble tous les domaines techniques hors OPS/COP.
  for (const famille of ['IT', 'SOP'] as const) {
    if (!famillesPresentes.has(famille)) continue
    const attendus = famille === 'IT' ? [...DOMAINES_FAMILLE_IT] : [...DOMAINES_FAMILLE_SOP]
    const presents = domainesParFamille.get(famille) || new Set<string>()
    const manquants = attendus.filter(c => !presents.has(c))
    if (manquants.length === 0) continue
    const colFamille = creerCollecteur(`FAMILLE_${famille}`)
    ajouterConstat(colFamille, {
      templateId: `FAMILLE_${famille}`,
      type: 'couverture_famille',
      gravite: 'moyenne',
      titre: `Couverture de la famille ${famille} incomplète`,
      detail: famille === 'IT'
        ? `La famille IT (tous les domaines sauf OPS et COP) ne couvre pas : ${manquants.join(', ')}. Complétez les checklists IT sur ces domaines.`
        : `La famille SOP (tous les domaines, COP inclus) ne couvre pas : ${manquants.join(', ')}.`,
      source: { domaine: manquants[0], message: `Domaines manquants : ${manquants.join(', ')}` },
      cible: `famille:${famille}:manquants:${manquants.join(',')}`,
    })
    for (const c of colFamille.constats) tousConstats.push(c)
    for (const [type, n] of colFamille.parType) {
      parTypeGlobal.set(type, (parTypeGlobal.get(type) || 0) + n)
    }
    for (const g of ORDRE_GRAVITE) parGravite[g] += colFamille.parGravite[g]
  }

  syntheses.sort((a, b) => a.score - b.score || a.templateId.localeCompare(b.templateId, 'fr'))
  toutesPropositions.sort((a, b) =>
    ORDRE_GRAVITE.indexOf(a.gravite) - ORDRE_GRAVITE.indexOf(b.gravite)
    || a.templateId.localeCompare(b.templateId, 'fr')
    || a.itemNumero.localeCompare(b.itemNumero, 'fr', { numeric: true }),
  )
  tousConstats.sort((a, b) =>
    ORDRE_GRAVITE.indexOf(a.gravite) - ORDRE_GRAVITE.indexOf(b.gravite)
    || a.templateId.localeCompare(b.templateId, 'fr'),
  )

  const scoreGlobal = syntheses.length > 0
    ? Math.round(syntheses.reduce((acc, s) => acc + s.score, 0) / syntheses.length)
    : 100

  const parType: Partial<Record<TypeFindingAudit, number>> = {}
  for (const [type, n] of parTypeGlobal) parType[type] = n

  return {
    dateReference: dateRef,
    templatesAnalyses,
    totalItems,
    scoreGlobal,
    parTemplate: syntheses,
    propositions: toutesPropositions,
    constats: tousConstats,
    parGravite,
    parType,
  }
}

// ── Application ciblée sur une COPIE (jamais sur le template source) ─────────

export interface ModificationAAppliquer {
  propositionId: string
  empreinte?: string
  templateId: string
  itemId: string
  champ: ChampChecklistModifiable
  avant: string
  /** Valeur finale (après acceptation ou ajustement humain). */
  apres: string
  /** Type optionnel pour autoriser le delta sur les références. */
  type?: TypePropositionAudit
  /** Source d'origine : permet un delta ciblé quand plusieurs références évoluent. */
  source?: SourcePropositionAudit
  /** Item à ajouter (type 'ajouter_item'). */
  nouvelItem?: Partial<ChecklistItem> & Record<string, unknown>
  /** Domaine cible (nom ou code) pour un ajout d'item. */
  domaineCible?: string
  /** Sous-domaine cible (titre d'en-tête ou nom de sous-domaine) pour un ajout. */
  sousDomaineCible?: string
  /** Item après lequel insérer (ajout) ; vide = fin du domaine ou du sous-domaine. */
  itemAncreId?: string
}

export interface ResultatApplicationPropositions {
  hierarchie: DomaineChecklist[]
  appliquees: number
  ignorees: Array<{ propositionId: string; raison: string }>
}

function appliquerDeltaReference(
  valeurCourante: string,
  avant: string,
  apres: string,
  source?: SourcePropositionAudit,
): string | null {
  if (valeurCourante === avant) return apres
  if (!avant.trim()) return valeurCourante === apres ? apres : null
  if (valeurCourante === apres) return apres
  // Delta sûr uniquement si la proposition est un remplacement d'identifiant
  // pur (non ajusté) et que l'ancien identifiant est encore présent.
  const ancienId = source?.identifiant
  const nouveauId = source?.identifiant_alternative
  if (!ancienId || !nouveauId) return null
  const attendu = remplacerDispositionDansReference(avant, ancienId, nouveauId)
  if (!attendu || attendu !== apres) return null
  const re = new RegExp(`(?<![0-9A-Za-z.])${escapeRegex(ancienId)}(?![0-9A-Za-z.])`, 'g')
  if (!re.test(valeurCourante)) return null
  return valeurCourante.replace(re, nouveauId)
}

interface PorteurItem {
  item: ChecklistItem
  node: { items?: ChecklistItem[] }
  index: number
  domaine: DomaineChecklist
}

function trouverPorteurItem(hierarchie: DomaineChecklist[], itemId: string): PorteurItem | null {
  if (!itemId) return null
  for (const d of hierarchie) {
    const noeuds: Array<{ items?: ChecklistItem[] }> = [
      d as any,
      ...((d.sousDomaines || []) as any[]),
      ...((d.sousDomaines || []).flatMap(sd => (sd.sousSousDomaines || []) as any[])),
    ]
    for (const node of noeuds) {
      const index = (node.items || []).findIndex(it => String(it?.id || '') === itemId)
      if (index >= 0) return { item: node.items![index], node, index, domaine: d }
    }
  }
  return null
}

function trouverDomaineCible(hierarchie: DomaineChecklist[], cible?: string): DomaineChecklist | null {
  const brut = String(cible || '').trim()
  if (!brut) return null
  const c = brut.toUpperCase()
  return hierarchie.find(d => String(d.nom || '').toUpperCase() === c || String(d.code || '').toUpperCase() === c)
    || hierarchie.find(d => {
      const nom = String(d.nom || d.code || '').toUpperCase()
      return nom.includes(c) || c.includes(nom)
    })
    || null
}

function construireItemAjoute(mod: ModificationAAppliquer, id: string): ChecklistItem {
  const src = (mod.nouvelItem || {}) as Record<string, unknown>
  const base: Record<string, unknown> = {
    id,
    surveillance_id: '',
    type_checklist: 'standard',
    categorie: '',
    reference_ras14: '',
    description: '',
    directive_preuve: '',
    domaine: '',
    ordre: 0,
    last_modified: '',
    modified_by: '',
    numero: String(src.numero ?? ''),
    point_verification: String(src.point_verification ?? mod.apres ?? ''),
    reference_reglementaire: String(src.reference_reglementaire ?? ''),
    directive_sa: String(src.directive_sa ?? ''),
    directive_ns: String(src.directive_ns ?? ''),
    directive_nv: String(src.directive_nv ?? ''),
    directive_na: String(src.directive_na ?? ''),
  }
  for (const [k, v] of Object.entries(src)) {
    if (v !== undefined) base[k] = v
  }
  base.id = id
  if (!base.point_verification) base.point_verification = String(mod.apres ?? '')
  return base as unknown as ChecklistItem
}

function insererItem(
  copie: DomaineChecklist[],
  mod: ModificationAAppliquer,
  nouvelItem: ChecklistItem,
  headers: Map<string, SousDomaineDetecte>,
): string | null {
  const cible = mod.domaineCible || mod.source?.domaine
  const domaine = trouverDomaineCible(copie, cible)
  if (!domaine) return 'domaine_introuvable'
  const noeudDomaine = domaine as any
  const sousCible = String(mod.sousDomaineCible || mod.source?.sousDomaine || '').trim()

  // 1. Sous-domaine réel (SousDomaine / SousSousDomaine) ou en-tête structurel.
  let listeCible: ChecklistItem[] | null = null
  let indexInsertion: number | null = null
  if (sousCible) {
    const header = [...headers.values()].find(h =>
      h.domaine === (domaine.nom || domaine.code || '')
      && (h.titre.toUpperCase() === sousCible.toUpperCase() || h.numero.toUpperCase() === sousCible.toUpperCase()),
    )
    if (header) {
      // En-tête aplati dans la liste du domaine : insérer en fin de groupe.
      listeCible = noeudDomaine.items || null
      if (listeCible) {
        const idxHeader = listeCible.findIndex(it => String(it.id || '') === header.itemId)
        if (idxHeader >= 0) {
          let fin = idxHeader
          for (let i = idxHeader + 1; i < listeCible.length; i++) {
            const n = String(listeCible[i].numero || '').replace(/\s+/g, ' ').trim()
            if (n.startsWith(`${header.numero}.`)) fin = i
            else if (fin > idxHeader) break
          }
          indexInsertion = fin + 1
        }
      }
    } else {
      const sd = (noeudDomaine.sousDomaines || []).find((x: any) =>
        String(x.nom || x.code || '').toUpperCase() === sousCible.toUpperCase())
      if (sd) {
        listeCible = sd.items || (sd.items = [])
      } else {
        for (const s of noeudDomaine.sousDomaines || []) {
          const ssd = (s.sousSousDomaines || []).find((x: any) =>
            String(x.nom || x.code || '').toUpperCase() === sousCible.toUpperCase())
          if (ssd) {
            listeCible = ssd.items || (ssd.items = [])
            break
          }
        }
      }
    }
  }

  // 2. Sinon, liste principale du domaine.
  const liste: ChecklistItem[] = listeCible || (noeudDomaine.items || (noeudDomaine.items = []))

  // 3. Ancrage après un item existant de la même liste si possible.
  if (mod.itemAncreId) {
    const idxAncre = liste.findIndex(it => String(it.id || '') === mod.itemAncreId)
    if (idxAncre >= 0) indexInsertion = idxAncre + 1
  }

  if (indexInsertion !== null && indexInsertion >= 0 && indexInsertion <= liste.length) {
    liste.splice(indexInsertion, 0, nouvelItem)
  } else {
    liste.push(nouvelItem)
  }
  return null
}

/**
 * Applique des propositions acceptées/ajustées à une COPIE profonde de la
 * hiérarchie. Les modifications dont la cible n'existe plus ou dont la valeur a
 * divergé depuis l'audit sont ignorées et signalées (jamais d'écrasement
 * silencieux d'une modification humaine). Les en-têtes de sous-domaine détectés
 * structurellement ne sont jamais supprimés par une application.
 */
export function appliquerPropositionsChecklist(
  hierarchie: DomaineChecklist[],
  modifications: ModificationAAppliquer[],
): ResultatApplicationPropositions {
  const copie: DomaineChecklist[] = JSON.parse(JSON.stringify(hierarchie || []))
  const headers = detecterSousDomaines(copie)
  const parId = new Map<string, ChecklistItem>()
  for (const { item } of collecterItemsChecklist(copie)) {
    if (item.id) parId.set(String(item.id), item)
  }
  let appliquees = 0
  const ignorees: ResultatApplicationPropositions['ignorees'] = []

  for (const mod of modifications || []) {
    // ── Ajout d'item ─────────────────────────────────────────────────────────
    if (mod.type === 'ajouter_item') {
      const id = String(mod.nouvelItem?.id || mod.itemId || `audit-item-${hashStable(mod.propositionId)}`)
      if (parId.has(id)) {
        appliquees++ // idempotent : l'item a déjà été ajouté
        continue
      }
      const nouvelItem = construireItemAjoute(mod, id)
      const erreur = insererItem(copie, mod, nouvelItem, headers)
      if (erreur) {
        ignorees.push({ propositionId: mod.propositionId, raison: erreur })
        continue
      }
      parId.set(id, nouvelItem)
      appliquees++
      continue
    }

    // ── Suppression d'item ───────────────────────────────────────────────────
    if (mod.type === 'supprimer_item') {
      const porteur = trouverPorteurItem(copie, mod.itemId)
      if (!porteur) {
        ignorees.push({ propositionId: mod.propositionId, raison: 'item_introuvable' })
        continue
      }
      const domaineNom = porteur.domaine.nom || porteur.domaine.code || ''
      if (headers.has(cleItemLocalise(porteur.item, domaineNom))) {
        ignorees.push({ propositionId: mod.propositionId, raison: 'en_tete_sous_domaine' })
        continue
      }
      porteur.node.items!.splice(porteur.index, 1)
      parId.delete(String(porteur.item.id || ''))
      appliquees++
      continue
    }

    if (mod.champ === 'item') {
      ignorees.push({ propositionId: mod.propositionId, raison: 'type_item_requis' })
      continue
    }

    const item = parId.get(mod.itemId)
    if (!item) {
      ignorees.push({ propositionId: mod.propositionId, raison: 'item_introuvable' })
      continue
    }
    const champ = mod.champ as keyof ChecklistItem
    const itemDyn = item as unknown as Record<string, unknown>
    const valeurCourante = String(itemDyn[champ] ?? '').trim()
    const avant = String(mod.avant ?? '').trim()
    const apres = String(mod.apres ?? '')
    if (valeurCourante === apres.trim() && avant !== apres) {
      appliquees++
      continue
    }
    const estReference = mod.champ === 'reference_reglementaire' || mod.champ === 'reference_ras14'
    let nouvelleValeur: string | null = null
    if (valeurCourante === avant) {
      nouvelleValeur = apres
    } else if (estReference) {
      nouvelleValeur = appliquerDeltaReference(valeurCourante, avant, apres, mod.source)
    } else if (!valeurCourante && !avant) {
      nouvelleValeur = apres
    }

    if (nouvelleValeur === null) {
      ignorees.push({ propositionId: mod.propositionId, raison: 'valeur_modifiee_depuis_audit' })
      continue
    }
    itemDyn[champ] = nouvelleValeur
    appliquees++
  }

  return { hierarchie: copie, appliquees, ignorees }
}

/** Construit une proposition d'ajout ou de suppression d'item (modèle unifié). */
export function creerPropositionItemAudit(params: {
  templateId: string
  type: 'ajouter_item' | 'supprimer_item'
  itemId?: string
  itemNumero?: string
  domaine?: string
  itemCible?: Partial<ChecklistItem> & Record<string, unknown>
  motif: string
  gravite?: GraviteAudit
  source?: SourcePropositionAudit
  origine?: OrigineProposition
  cible?: string
}): PropositionAudit {
  const ajout = params.type === 'ajouter_item'
  const itemId = String(params.itemId || params.itemCible?.id || '')
  const numero = String(params.itemNumero || params.itemCible?.numero || '')
  const question = String(params.itemCible?.point_verification || params.itemCible?.description || '')
  const cible = params.cible || (ajout ? `item:add:${numero || itemId || 'nouveau'}` : `item:del:${itemId || numero}`)
  const avant = ajout ? '' : question
  const apres = ajout ? question : ''
  const id = `prop_${hashStable([params.templateId, itemId, 'item', params.type, cible].join('|'))}`
  const empreinte = hashStable([id, avant, apres, params.motif].join('|'))
  return {
    id,
    empreinte,
    templateId: params.templateId,
    itemId,
    itemNumero: numero,
    ...(params.domaine || params.source?.domaine ? { domaine: params.domaine || params.source?.domaine } : {}),
    champ: 'item',
    avant,
    apres,
    type: params.type,
    typeConstat: ajout ? 'item_manquant' : 'item_obsolete',
    gravite: params.gravite || 'moyenne',
    motif: params.motif,
    source: {
      ...(params.source || {}),
      ...(params.domaine ? { domaine: params.domaine } : {}),
    },
    origine: params.origine || 'regle',
    cible,
    ...(params.itemCible ? { itemCible: params.itemCible } : {}),
  }
}

/** Incrémente la version d'un template (« 1.0 » → « 1.1 », « 2026.1 » → « 2026.2 »). */
export function incrementerVersionTemplate(version: string | undefined | null): string {
  const brute = String(version || '').trim()
  const match = brute.match(/^(.*?)(\d+)(\D*)$/)
  if (!match) return brute ? `${brute}-audit.1` : 'audit.1'
  const [, prefixe, nombre, suffixe] = match
  return `${prefixe}${Number(nombre) + 1}${suffixe}`
}

/** Petit utilitaire d'affichage : description lisible d'une proposition. */
export function formaterDisposition(type: TypePorteeTemporelle, identifiant: string): string {
  return formaterIdentifiantEntree({ type, identifiant })
}

// Réexports utiles aux tests / UI
export type { AlerteTemporalite, StatutTemporal }
