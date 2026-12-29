// lib/ia/agents/kitDocAgent.ts
// Agent IA – Génération de checklist pré-remplie depuis le Kit Inspecteur
// ✅ R1 : 0 style inline
// ✅ R2 : 0 dangerouslySetInnerHTML
// ✅ R3 : données via AppStore uniquement
// ✅ R8 : terme "Surveillance" (pas "inspection")
// ✅ R11 : CDC V8 en premier

'use client'

import { authFetch } from '@/lib/api/authFetch'
import { useAppStore, KitDocument, ProfilRisque, Aerodrome, KitChecklistItemGenere } from '@/lib/store'
import type { DossierAnalyseResult, DossierAnalyseCritere, DossierChecklistItem, FicheBriefing } from '@/lib/store'
import type { ResultatChecklist } from '@/types/checklist'
import { riskAgent } from '@/lib/ia/agents/riskAgent'
import { checklistMemory, getTextDeltaStats, type TypeInspection } from '@/lib/checklistMemory'
import { controlerDirectivesItems, formulerConsigneRetouches, veillerQuestionsChecklist } from '@/lib/ia/watchdogEvaluation'
import { aiClient } from '@/lib/ia/aiClient'
import { KITDOC_SYSTEM_PROMPT, GENERER_ITEMS_CHECKLIST_PROMPT, ANALYSER_DOCUMENT_DOSSIER_PROMPT, GENERER_CHECKLIST_TRAITEMENT_PROMPT, GENERER_FICHE_BRIEFING_PROMPT } from '@/lib/ia/prompts'
import { expandDomaines, DOMAINES_SURVEILLANCE } from '@/lib/domaines'
import {
  getSourcesForDomaine,
  getMappingForDomaine,
  RE_RAS14_VOL_I,
  RE_RAS14_VOL_II,
  RE_ANNEXE14_VOL_I,
  RE_ANNEXE14_VOL_II,
  RE_RAS19,
} from '@/lib/kitDocMapping'
import {
  empreinteContenu,
  empreinteFichier,
  empreinteFichierDistant,
  estExtraitSysteme,
} from '@/lib/kitIngestion'
import { extractTextFromPDF, decouperChapitres, filtrerChapitresParDomaine, filtrerChapitresParMapping } from '@/lib/services/pdfExtractor'
import { decouperEnLots, normaliserTexte, selectionnerLotsPertinents } from '@/lib/ia/documentChunking'
import { construireContexteReglementaireHydrate } from '@/lib/ia/rag/reglementaireRagClient'
import { besoinRegenererExtraits } from '@/lib/ia/rag/reglementaireRag'
import { inferTypeEntite } from '@/lib/types/helistation'
import { annoterItemTemporal, indexTemporelDepuisDocuments } from '@/lib/checklistTemporalite'

// ============================================================
// TYPES EXPORTS
// ============================================================

export type TypeEntite = 'aerodrome' | 'helistation' | 'mixte'
/**
 * Aligné avec TypeInspection (checklistMemory) : le kit reçoit tous les
 * types réels de surveillance — la logique interne ne branche que sur
 * 'maintien', les autres valeurs traversent sans effet (runtime inchangé).
 */
export type TypeSurveillanceKit = TypeInspection
export type ResultatKit = 'SA' | 'NS' | 'NA' | 'NV'
export type TypeDocumentOACI =
  | 'RAS-14'
  | 'RAS-19'
  | 'Circulaires'
  | 'Guides'
  | 'Checklists'
  | 'Procédures'
  | 'Rapports'
  | 'Formulaires'

export type StatutExtrait = 'ACTIF' | 'NOUVEAU' | 'MODIFIE' | 'OBSOLETE' | 'ABROGE' | 'CONFLIT'

export interface ExtraitReglementaire {
  reference: string            // ex: "RAS 14 II §4.2.9"
  titre: string
  contenu_resume: string
  statut: StatutExtrait
  domaines: string[]
  type_entite_cible: TypeEntite | 'tous'
  seuil_numerique?: string     // ex: "210°", "3 × D", "2 minutes"
  source_document_id: string
  detecte_le: string
}

export interface KitDocChecklistParams {
  surveillance_id: string
  entite_id: string
  type_entite: TypeEntite
  type_surveillance: TypeSurveillanceKit
  portee: string[]
  profil_risque?: ProfilRisque
  prefix_numero?: string  // 'QSC' (défaut) | 'CERT' | 'HMG'
}

export interface KitChecklistItem {
  id: string
  numero: string
  reference_reglementaire: string
  point_verification: string
  /** Guide d'évaluation étape par étape (étapes numérotées) */
  directive_preuve: string
  /** Directives d'évaluation : critère pour chaque état SA/NS/NV/NA */
  directive_sa?: string
  directive_ns?: string
  directive_nv?: string
  directive_na?: string
  prediction: ResultatKit
  confiance: number
  justification: string
  alerte: boolean
  prefill: boolean
  observation?: string
  type_entite_cible: TypeEntite | 'tous'
  type_checklist?: 'standard' | 'suivi_ecarts' | 'pac'
  sous_domaine?: string
  // ── Temporalité réglementaire (Lot 2, optionnel) ───────────────────────────
  applicable_du?: string
  applicable_au?: string
  libelle_applicabilite?: string
  statut_temporal?: 'en_vigueur' | 'a_venir' | 'perimee' | 'inconnu'
  date_reference_temporalite?: string
  alerte_temporalite?: 'aucune' | 'echeance_proche' | 'version_alternative' | 'non_applicable'
  message_temporalite?: string
  reference_alternative?: string
  identifiant_temporel?: string
  jours_avant_echeance?: number
}


export interface KitSousSousDomaine {
  id: string
  nom: string
  items: KitChecklistItem[]
  ordre: number
}

export interface KitSousDomaine {
  id: string
  nom: string
  type_entite_cible: TypeEntite | 'tous'
  sous_sous_domaines: KitSousSousDomaine[]
  ordre: number
}

export interface KitDomaine {
  code: string
  label: string
  description: string
  sous_domaines: KitSousDomaine[]
}

export interface KitChecklistResult {
  surveillance_id: string
  entite_id: string
  type_entite: TypeEntite
  type_surveillance: TypeSurveillanceKit
  domaines: KitDomaine[]
  generated_at: string
  kit_documents_utilises: string[]
}

export interface KitDocAnalysis {
  document_id: string
  reference_base: string
  type_oaci_detecte: string
  extraits: ExtraitReglementaire[]
  domaines_impactes: string[]
  impact: 'majeur' | 'modere' | 'mineur' | 'aucun'
  conflits: { document_id: string; description: string }[]
  analysed_at: string
}

// ============================================================
// DÉTECTION DE RÉFÉRENCE RÉGLEMENTAIRE
// ============================================================

const REFERENCE_PATTERNS: { pattern: RegExp; reference: string; priorite: number }[] = [
  { pattern: RE_RAS19, reference: 'RAS 19', priorite: 1 },
  { pattern: RE_RAS14_VOL_II, reference: 'RAS 14 II', priorite: 1 },
  { pattern: RE_ANNEXE14_VOL_II, reference: 'RAS 14 II', priorite: 1 },
  { pattern: RE_RAS14_VOL_I, reference: 'RAS 14 I', priorite: 1 },
  { pattern: RE_ANNEXE14_VOL_I, reference: 'RAS 14 I', priorite: 1 },
  { pattern: /\bras\s*14\b/i, reference: 'RAS 14 I', priorite: 2 },
  { pattern: /\bannexe\s*14\b/i, reference: 'RAS 14 I', priorite: 3 },
  { pattern: /doc\s*9261.*part.*2/i, reference: 'Doc 9261 II', priorite: 1 },
  { pattern: /doc\s*9261/i, reference: 'Doc 9261 I', priorite: 2 },
  { pattern: /doc\s*9157.*part.*6/i, reference: 'Doc 9157 Part6', priorite: 1 },
  { pattern: /doc\s*9157.*part.*5/i, reference: 'Doc 9157 Part5', priorite: 1 },
  { pattern: /doc\s*9157.*part.*4/i, reference: 'Doc 9157 Part4', priorite: 1 },
  { pattern: /doc\s*9157.*part.*3/i, reference: 'Doc 9157 Part3', priorite: 1 },
  { pattern: /doc\s*9157.*part.*2/i, reference: 'Doc 9157 Part2', priorite: 1 },
  { pattern: /doc\s*9157.*part.*1/i, reference: 'Doc 9157 Part1', priorite: 1 },
  { pattern: /doc\s*9157/i, reference: 'Doc 9157 Part1', priorite: 2 },
  { pattern: /doc\s*9137.*part.*9/i, reference: 'Doc 9137 Part9', priorite: 1 },
  { pattern: /doc\s*9137.*part.*8/i, reference: 'Doc 9137 Part8', priorite: 1 },
  { pattern: /doc\s*9137.*part.*7/i, reference: 'Doc 9137 Part7', priorite: 1 },
  { pattern: /doc\s*9137.*part.*5/i, reference: 'Doc 9137 Part5', priorite: 1 },
  { pattern: /doc\s*9137.*part.*3/i, reference: 'Doc 9137 Part3', priorite: 1 },
  { pattern: /doc\s*9137.*part.*2/i, reference: 'Doc 9137 Part2', priorite: 1 },
  { pattern: /doc\s*9137.*part.*1/i, reference: 'Doc 9137 Part1', priorite: 1 },
  { pattern: /doc\s*9137/i, reference: 'Doc 9137 Part1', priorite: 2 },
  { pattern: /doc\s*9981/i, reference: 'Doc 9981', priorite: 1 },
  { pattern: /doc\s*9859/i, reference: 'Doc 9859', priorite: 1 },
  { pattern: /manuel.*anacim|anacim.*manuel/i, reference: 'MANUEL-ANACIM', priorite: 1 },
  { pattern: /circulaire|bulletin/i, reference: 'RAS 14 I', priorite: 3 },
  { pattern: /sgs|safety management/i, reference: 'Doc 9859', priorite: 3 },
  { pattern: /sli|sslia|incendie|sauvetage/i, reference: 'Doc 9137 Part1', priorite: 3 },
  { pattern: /hélistat|helipad|fato|tlof/i, reference: 'Doc 9261 I', priorite: 3 },
  { pattern: /obstacle|ols/i, reference: 'RAS 14 II', priorite: 3 },
  { pattern: /animalier|faune|bird/i, reference: 'Doc 9137 Part3', priorite: 3 },
  { pattern: /balisage|lumineux|elec/i, reference: 'RAS 14 II', priorite: 3 },
]

export function detecterReferenceBase(doc: KitDocument): string {
  // Une référence déjà renseignée par l'utilisateur fait foi.
  const existante = (doc.reference_base || '').trim()
  if (existante) return existante
  const texte = `${doc.nom} ${doc.resume || ''} ${(doc.mots_cles || []).join(' ')}`
  let meilleur: { reference: string; priorite: number } | null = null

  for (const { pattern, reference, priorite } of REFERENCE_PATTERNS) {
    if (pattern.test(texte)) {
      if (!meilleur || priorite < meilleur.priorite) {
        meilleur = { reference, priorite }
      }
    }
  }

  // Fallback par type_document
  if (!meilleur) {
    if (doc.type_document === 'reglementation') return 'RAS 14 I'
    if (doc.type_document === 'guide') return 'Doc 9859'
    if (doc.type_document === 'procedure') return 'MANUEL-ANACIM'
    return 'RAS 14 I'
  }

  return meilleur.reference
}

// ============================================================
// MOTEUR DE PRÉDICTION (Règles R1–R5)
// ============================================================

function appliquerPrediction(
  entite_id: string,
  type_surveillance: TypeSurveillanceKit,
  domaine_code: string,
  sous_domaine: string,
  sous_sous_domaine: string,
  item_id: string,
  item_numero: string,
  item_description: string,
  profil?: ProfilRisque
): { prediction: ResultatKit; confiance: number; justification: string; alerte: boolean } {
  // R4 : Vérifier historique checklistMemory
  const prediction = checklistMemory.getPredictionForItem(
    entite_id,
    type_surveillance,
    domaine_code,
    sous_domaine,
    sous_sous_domaine,
    { id: item_id, numero: item_numero, point_verification: item_description },
    profil
  )

  // Si l'historique existe et est fiable, l'utiliser directement
  if (prediction.confiance > 0) {
    return {
      prediction: prediction.prediction,
      confiance: prediction.confiance,
      justification: prediction.justification,
      alerte: prediction.alerte,
    }
  }

  // R2 : Prédiction par profil de risque (pas d'historique)
  if (profil) {
    const score = profil.score_global
    let pred: ResultatKit = 'NV'
    let conf = 30
    let alerte = false
    let justif = 'Aucun historique — prédiction par profil de risque'

    // R5 : Ajustement par critères spécifiques domaine
    const domainScoreMap: Record<string, number | undefined> = {
      SGS: profil.c1, COP: profil.c1,
      OPS: profil.c2,
      PHY: profil.c3, OLS: profil.c3, ELEC: profil.c3, MFP: profil.c3,
      SLI: profil.c5, RA: profil.c5,
    }
    const domaineScore = domainScoreMap[domaine_code] ?? score

    if (score >= 80 && domaineScore >= 70) {
      pred = 'SA'; conf = 75
      justif = `Profil de risque favorable (score ${score}/100, domaine ${domaineScore}/100)`
    } else if (score >= 60 && domaineScore >= 60) {
      pred = 'SA'; conf = 60; alerte = true
      justif = `Score moyen — vérification recommandée (${score}/100)`
    } else if (score >= 30) {
      pred = 'NV'; conf = 50; alerte = true
      justif = `Score risque élevé (${score}/100) — résultat incertain`
    } else {
      pred = 'NS'; conf = 65; alerte = true
      justif = `Score critique (${score}/100) — non-conformité probable`
    }

    // R3 : Ajustement par tendance
    if (profil.tendance === 'baisse') {
      conf = Math.max(0, conf - 10)
      if (pred === 'SA') { pred = 'NV'; alerte = true }
      justif += ' ⬇️ Tendance dégradée'
    } else if (profil.tendance === 'hausse') {
      conf = Math.min(100, conf + 5)
    }

    // Vigilance critique
    const vigilance = profil.velocity_metrics?.niveau_vigilance
    if (vigilance === 'alerte' || vigilance === 'critique') {
      alerte = true
    }

    return { prediction: pred, confiance: conf, justification: justif, alerte }
  }

  // Défaut : pas d'historique, pas de profil
  return {
    prediction: 'NV',
    confiance: 30,
    justification: 'Aucun historique ni profil de risque — à vérifier sur site',
    alerte: false,
  }
}

// ============================================================
// GÉNÉRATEUR DE CHECKLIST HIÉRARCHIQUE
// ============================================================

export async function generateKitChecklist(params: KitDocChecklistParams): Promise<KitChecklistResult> {
  const { surveillance_id, entite_id, type_entite, type_surveillance, portee, profil_risque } = params

  const domainesActifs = expandDomaines(portee)
  const store = useAppStore.getState()
  const kitDocs = (store.kitDocuments || []).filter(
    d => d.etat === 'a_jour' || d.etat === 'en_revision'
  )
  const kitDocsIds = kitDocs.map(d => d.id)

  await kitDocAgent.genererChecklistDepuisPortee({
    portee: domainesActifs,
    type_entite,
    type_surveillance,
    force: false,
    entite_id,
  })

  // Re-lire les documents après génération IA (items_generes a été mis à jour dans le store)
  const storeApres = useAppStore.getState()
  const kitDocsActualises = (storeApres.kitDocuments || []).filter(
    d => d.etat === 'a_jour' || d.etat === 'en_revision'
  )

  const prefix = params.prefix_numero || 'QSC'

  // Temporalité réglementaire : les items générés pour cette surveillance
  // sont annotés à la date de la surveillance (jamais stockés annotés dans
  // `items_generes`, qui reste indépendant de la date).
  const indexTemporel = indexTemporelDepuisDocuments(storeApres.kitDocuments || [])
  const dateSurveillance = storeApres.surveillances?.find(s => s.id === surveillance_id)?.date_debut

  const result: KitChecklistResult = {
    surveillance_id,
    entite_id,
    type_entite,
    type_surveillance,
    domaines: [],
    generated_at: new Date().toISOString(),
    kit_documents_utilises: kitDocsIds,
  }

  let itemCounter = 0

  for (const domaineCode of domainesActifs) {
    const domaineInfo = DOMAINES_SURVEILLANCE.find(d => d.code === domaineCode)
    if (!domaineInfo) continue
    // SGS est traité séparément (évaluation PAOE) — pas dans la checklist standard
    if (domaineCode === 'SGS' && type_surveillance !== 'maintien') continue

    const docsForDomaine = kitDocsActualises.filter(d =>
      (d.items_generes || []).some(ig => ig.domaine === domaineCode)
    )

    const items: KitChecklistItem[] = []
    const seenQuestions = new Set<string>()

    for (const doc of docsForDomaine) {
      const generes = doc.items_generes?.filter(ig => ig.domaine === domaineCode) || []
      for (const ig of generes) {
        const key = ig.point_verification.toLowerCase().trim()
        if (seenQuestions.has(key)) continue
        seenQuestions.add(key)

        itemCounter++
        const itemNum = `${prefix}-${String(itemCounter).padStart(2, '0')}`
        const itemId = `${domaineCode}_${itemNum}`

        const pred = appliquerPrediction(
          entite_id,
          type_surveillance,
          domaineCode,
          domaineInfo.label,
          ig.sous_domaine || 'Général',
          itemId,
          itemNum,
          ig.point_verification,
          profil_risque
        )

        const itemCree: KitChecklistItem = {
          id: itemId,
          numero: itemNum,
          reference_reglementaire: ig.reference_reglementaire,
          point_verification: ig.point_verification,
          directive_preuve: ig.directive_preuve,
          directive_sa: ig.directive_sa,
          directive_ns: ig.directive_ns,
          directive_nv: ig.directive_nv,
          directive_na: ig.directive_na,
          prediction: pred.prediction,
          confiance: pred.confiance,
          justification: pred.justification,
          alerte: pred.alerte,
          prefill: pred.confiance >= 70,
          observation: pred.confiance >= 85 ? `Prédiction automatique (${pred.confiance}%)` : undefined,
          type_entite_cible: ig.type_entite_cible,
          type_checklist: type_surveillance === 'maintien' ? 'standard' : 'standard',
          sous_domaine: ig.sous_domaine,
        }
        items.push(
          annoterItemTemporal(
            itemCree as unknown as Record<string, unknown>,
            indexTemporel,
            dateSurveillance,
          ) as unknown as KitChecklistItem,
        )
      }
    }

    if (items.length === 0) {
      itemCounter++
      const fbNum = `${prefix}-${String(itemCounter).padStart(2, '0')}`
      items.push({
        id: `${domaineCode}_fallback_${fbNum}`,
        numero: fbNum,
        reference_reglementaire: `RAS 14 I — ${domaineInfo.label}`,
        point_verification: `Le domaine ${domaineInfo.label} est-il conforme aux exigences réglementaires ?`,
        directive_preuve: `1. Demander la documentation ${domaineInfo.label}\n2. Vérifier la conformité aux spécifications\n3. Observer les installations sur site`,
        directive_sa: 'La documentation est complète, à jour et conforme. Les installations respectent les spécifications.',
        directive_ns: 'La documentation est manquante, incomplète ou les installations présentent des écarts.',
        directive_nv: 'La documentation ou les installations n\'ont pas pu être vérifiées lors de la visite.',
        directive_na: 'Ce domaine ne s\'applique pas à cet aérodrome selon sa classification.',
        prediction: 'NV',
        confiance: 30,
        justification: `Aucun document réglementaire chargé pour ${domaineCode} — item générique`,
        alerte: false,
        prefill: false,
        type_entite_cible: type_entite === 'helistation' ? 'helistation' : 'tous',
      })
    }

    // Grouper les items par sous-domaine (provenant de l'IA)
    const itemsBySousDomaine = new Map<string, KitChecklistItem[]>()
    for (const item of items) {
      const sd = item.sous_domaine || 'Général'
      if (!itemsBySousDomaine.has(sd)) itemsBySousDomaine.set(sd, [])
      itemsBySousDomaine.get(sd)!.push(item)
    }

    const kitDomaine: KitDomaine = {
      code: domaineCode,
      label: domaineInfo.label,
      description: domaineInfo.description,
      sous_domaines: Array.from(itemsBySousDomaine.entries()).map(([nom, sdItems], sdi) => ({
        id: `${domaineCode}_${nom.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
        nom,
        type_entite_cible: 'tous',
        sous_sous_domaines: sdItems.map((item, i) => ({
          id: `${domaineCode}_${sdi}_${i}`,
          nom: item.numero,
          items: [item],
          ordre: i,
        })),
        ordre: sdi,
      })),
    }

    if (type_surveillance === 'maintien') {
      kitDomaine.sous_domaines.push(...genererItemsMaintien(domaineCode, entite_id, profil_risque))
    }

    result.domaines.push(kitDomaine)
    console.log(`[generateKitChecklist] ${domaineCode}: ${items.length} items, ${itemsBySousDomaine.size} sous-domaines (${Array.from(itemsBySousDomaine.keys()).join(', ')})`)
  }

  console.log(`[generateKitChecklist] FINI — ${result.domaines.length} domaines, ${result.domaines.reduce((s, d) => s + d.sous_domaines.reduce((s2, sd) => s2 + sd.sous_sous_domaines.length, 0), 0)} items au total`)

  return result
}

// Items spécifiques au type de surveillance "maintien" (Doc 9859, Doc 9981)
function genererItemsMaintien(
  domaine_code: string,
  entite_id: string,
  profil?: ProfilRisque
): KitSousDomaine[] {
  if (domaine_code !== 'SGS') return []

  return [
    {
      id: `SGS_suivi_ecarts_maintien`,
      nom: 'Suivi des écarts et PAC',
      type_entite_cible: 'tous',
      sous_sous_domaines: [
        {
          id: 'SGS_suivi_ecarts_maintien_pac',
          nom: 'Avancement des Plans d\'Actions Correctives',
          ordre: 0,
          items: [
            {
              id: `SGS_M01_maintien`,
              numero: 'SGS.M01',
              reference_reglementaire: 'Doc 9859 §6.3',
              point_verification: 'Les PAC pour les écarts des surveillances précédentes font-ils l\'objet d\'un suivi et d\'une validation ANACIM ?',
              directive_preuve: `1. Demander le tableau de suivi des PAC avec les écarts en cours
2. Vérifier l'avancement de chaque action (délai, responsable, preuves)
3. Confirmer la validation ANACIM pour les PAC jugés satisfaisants`,
              directive_sa: 'Tous les PAC actifs ont un avancement tracé, les délais sont respectés et les validations ANACIM sont documentées.',
              directive_ns: 'Au moins un PAC est en retard sans justification, ou le suivi est absent ou incomplet.',
              directive_nv: 'Le tableau de suivi des PAC n\'a pas été présenté lors de la surveillance.',
              directive_na: 'Aucun écart n\'est ouvert à ce jour (premier cycle de surveillance de cet aérodrome).',
              prediction: profil && profil.c4 < 40 ? 'NS' : 'NV',
              confiance: profil && profil.c4 < 40 ? 65 : 30,
              justification: profil && profil.c4 < 40
                ? '⚠️ C4 < 40 : charge critique élevée, PAC probablement en retard'
                : 'À vérifier lors de la surveillance de maintien',
              alerte: !!(profil && profil.c4 < 40),
              prefill: !!(profil && profil.c4 < 40),
              type_entite_cible: 'tous',
            },
          ],
        },
      ],
      ordre: 99,
    },
  ]
}

// ============================================================
// CONVERSION VERS DOMAINECHECKLIST[] (format store)
// ============================================================

export function toDomaineChecklistArray(result: KitChecklistResult): any[] {
  return result.domaines.map((d, di) => ({
    id: `kit_${result.surveillance_id}_${d.code}`,
    nom: d.label,
    description: d.description,
    items: [],
    sousDomaines: d.sous_domaines.map((sd, sdi) => ({
      id: sd.id,
      nom: sd.nom,
      items: [],
      sousSousDomaines: sd.sous_sous_domaines.map((ssd) => ({
        id: ssd.id,
        nom: ssd.nom,
        ordre: ssd.ordre,
        isExpanded: false,
        items: ssd.items.map((item, ii) => ({
          id: item.id,
          numero: item.numero,
          reference_reglementaire: item.reference_reglementaire,
          point_verification: item.point_verification,
          directive_preuve: item.directive_preuve,
          directive_sa: item.directive_sa,
          directive_ns: item.directive_ns,
          directive_nv: item.directive_nv,
          directive_na: item.directive_na,
          ordre: ii,
          resultat: item.prefill ? item.prediction : undefined,
          prediction: item.prediction,
          confiance: item.confiance,
          justification: item.justification,
          alerte: item.alerte,
          prefilled: item.prefill,
          observation: item.observation,
          fichiers: [],
          // Champs store.ChecklistItem
          surveillance_id: result.surveillance_id,
          type_checklist: 'standard' as const,
          categorie: ssd.nom,
          reference_ras14: item.reference_reglementaire,
          description: item.point_verification,
          domaine: d.code,
          last_modified: result.generated_at,
          modified_by: 'kit_doc_agent',
        })),
      })),
      isExpanded: true,
      ordre: sdi,
    })),
    isExpanded: true,
    progression: 0,
    ordre: di,
  }))
}

// ============================================================
// ANALYSE D'UN DOCUMENT KIT NOUVELLEMENT AJOUTÉ
// ============================================================

/**
 * Normalise la référence de briefing venue de l'IA : un UUID brut
 * (ex. « 87470ba1-… ») ou une chaîne vide est refusé au profit d'un
 * identifiant court lisible. Jamais d'identifiant opaque dans le PDF.
 */
export function normaliserReferenceBriefing(refIA: unknown, planningId?: string): string {
  const propre = String(refIA || '').trim()
  const estUUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(propre)
  if (propre && !estUUID && propre.length <= 24) return propre
  if (planningId) return planningId.slice(0, 8).toUpperCase()
  return `BRIEF-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`
}

// ============================================================
// LECTURE INTÉGRALE DES DOCUMENTS LONGS (map → reduce)
// ============================================================

export interface AnalyseDocumentLot {
  score_global: number
  criteres: Array<{ nom: string; score: number; satisfait: boolean; commentaire: string }>
  reserves: string[]
  recommandations: string[]
  confiance: number
}

function uniques(valeurs: string[]): string[] {
  const vus = new Set<string>()
  const out: string[] = []
  for (const v of valeurs) {
    const propre = (v || '').trim()
    if (!propre) continue
    const cle = normaliserTexte(propre)
    if (vus.has(cle)) continue
    vus.add(cle)
    out.push(propre)
  }
  return out
}

/** Fusionne les analyses de tous les lots d'un document (map → reduce). */
export function fusionnerAnalysesDocument(lots: AnalyseDocumentLot[]): AnalyseDocumentLot {
  if (lots.length === 0) {
    return { score_global: 50, criteres: [], reserves: [], recommandations: [], confiance: 40 }
  }
  if (lots.length === 1) return lots[0]

  const moyenne = (valeurs: number[]) =>
    Math.round(valeurs.reduce((s, v) => s + v, 0) / Math.max(valeurs.length, 1))

  const parCritere = new Map<string, { nom: string; scores: number[]; satisfaits: boolean[]; commentaires: string[] }>()
  for (const lot of lots) {
    for (const c of lot.criteres || []) {
      const cle = normaliserTexte(c.nom || '')
      if (!cle) continue
      const entree = parCritere.get(cle) || { nom: c.nom, scores: [], satisfaits: [], commentaires: [] }
      entree.scores.push(Number(c.score) || 0)
      entree.satisfaits.push(!!c.satisfait)
      if (c.commentaire) entree.commentaires.push(c.commentaire)
      parCritere.set(cle, entree)
    }
  }

  const criteres = [...parCritere.values()].map(e => {
    const score = moyenne(e.scores)
    return {
      nom: e.nom,
      score,
      satisfait: e.satisfaits.filter(Boolean).length >= Math.ceil(e.satisfaits.length / 2),
      commentaire: uniques(e.commentaires).slice(0, 2).join(' '),
    }
  })

  return {
    score_global: moyenne(lots.map(l => Number(l.score_global) || 0)),
    criteres,
    reserves: uniques(lots.flatMap(l => l.reserves || [])).slice(0, 5),
    recommandations: uniques(lots.flatMap(l => l.recommandations || [])).slice(0, 5),
    confiance: moyenne(lots.map(l => Number(l.confiance) || 40)),
  }
}

/** Clé de déduplication d'un item généré (point de vérification normalisé). */
export function cleItemGenere(pointVerification: string): string {
  return normaliserTexte(pointVerification || '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ')
}

export class KitDocAgent {
  private initialized = false
  private analysisCache = new Map<string, KitDocAnalysis>()
  private dossierAnalysisCache = new Map<string, DossierAnalyseResult>()
  private dossierChecklistCache = new Map<string, DossierChecklistItem[]>()
  private briefingCache = new Map<string, FicheBriefing>()

  async init(): Promise<void> {
    this.initialized = true
    console.log('[KitDocAgent] Initialisé')
  }

  // Analyse un document nouvellement chargé
  async analyzeDocument(doc: KitDocument): Promise<KitDocAnalysis> {
    const cacheKey = `${doc.id}_${doc.version}`
    const cached = this.analysisCache.get(cacheKey)
    if (cached) return cached

    // Texte intégral chargé à la demande (exclu du chargement initial)
    let docSource = doc
    if (docSource.contenu_complet === undefined) {
      await useAppStore.getState().ensureKitDocumentContents(docSource.id)
      docSource = useAppStore.getState().kitDocuments.find(k => k.id === doc.id) || docSource
    }

    const reference_base = detecterReferenceBase(docSource)

    // Générer les extraits réglementaires pertinents via IA
    const extraitsIA = await this.extractRegulationExtraits(docSource, reference_base)

    // Détecter les conflits avec documents existants
    const conflits = this.detecterConflits(docSource)

    // Déterminer l'impact
    const impact = this.estimerImpact(docSource, extraitsIA)

    const analysis: KitDocAnalysis = {
      document_id: docSource.id,
      reference_base,
      type_oaci_detecte: this.detecterTypeOACI(docSource),
      extraits: extraitsIA,
      domaines_impactes: [...new Set(extraitsIA.flatMap(e => e.domaines))],
      impact,
      conflits,
      analysed_at: new Date().toISOString(),
    }

    this.analysisCache.set(cacheKey, analysis)
    return analysis
  }

  private async extractRegulationExtraits(
    doc: KitDocument,
    reference_base: string
  ): Promise<ExtraitReglementaire[]> {
    const extraitsBase: ExtraitReglementaire[] = doc.domaines.map(domaine => ({
      reference: `${reference_base} §[à préciser]`,
      titre: `Extrait ${reference_base} — domaine ${domaine}`,
      contenu_resume: doc.resume || `Document ${doc.nom} couvrant le domaine ${domaine}`,
      statut: doc.etat === 'a_jour' ? 'ACTIF' : doc.etat === 'en_revision' ? 'MODIFIE' : 'OBSOLETE' as StatutExtrait,
      domaines: [domaine],
      type_entite_cible: 'tous' as const,
      source_document_id: doc.id,
      detecte_le: new Date().toISOString(),
    }))

    // Enrichissement via IA : sur le TEXTE extrait, en sélectionnant les
    // passages les plus pertinents dans TOUT le document (et non plus les
    // 6000 premiers caractères). Le résumé seul est presque toujours vide
    // (mesuré : 0 car. sur 10 docs) et ne donnait que des génériques « §X.X ».
    const texteComplet = (doc.contenu_complet || '').trim()
    let sourceIA = ''
    if (texteComplet.length > 200) {
      const lots = decouperEnLots(texteComplet, 6000)
      sourceIA = selectionnerLotsPertinents(
        lots,
        `${doc.domaines.join(' ')} ${doc.mots_cles.join(' ')}`,
        12000,
      ).texte
    } else if (doc.resume && doc.resume.length > 20) {
      sourceIA = doc.resume
    }
    if (sourceIA) {
      type ExtraitAI = { reference: string; titre: string; resume: string; seuil?: string }
      const aiResult = await aiClient.callJSON<{ extraits: ExtraitAI[] }>(
        { tache: 'generation_contenu', agentId: 'inspecteur',
          systemPrompt: KITDOC_SYSTEM_PROMPT,
          userMessage: `Document: "${doc.nom}" (${reference_base})
Texte réglementaire (extrait) : ${sourceIA}
Domaines: ${doc.domaines.join(', ')}
Mots-clés: ${doc.mots_cles.join(', ')}

Identifie jusqu'à 5 extraits clés. Format:
{"extraits": [{"reference": "RAS 14 I §X.X.X", "titre": "...", "resume": "...", "seuil": "valeur numérique si applicable"}]}`,
          temperature: 0.2,
          maxTokens: 500,
          responseFormat: 'json_object',
        },
        { extraits: [] }
      )

      if (aiResult.extraits && aiResult.extraits.length > 0) {
        return aiResult.extraits.map((e, i) => ({
          reference: e.reference || extraitsBase[i]?.reference || `${reference_base} §X.X`,
          titre: e.titre || extraitsBase[i]?.titre || 'Extrait non titré',
          contenu_resume: e.resume || '',
          statut: 'ACTIF' as StatutExtrait,
          domaines: doc.domaines.slice(0, 2),
          type_entite_cible: 'tous' as const,
          seuil_numerique: e.seuil,
          source_document_id: doc.id,
          detecte_le: new Date().toISOString(),
        }))
      }
    }

    return extraitsBase
  }

  private detecterConflits(doc: KitDocument): { document_id: string; description: string }[] {
    const store = useAppStore.getState()
    const autresDocs = store.kitDocuments.filter(d =>
      d.id !== doc.id &&
      d.domaines.some(dom => doc.domaines.includes(dom)) &&
      d.etat === 'a_jour'
    )

    return autresDocs
      .filter(d => {
        // Conflit potentiel si même domaine + version proche ou même type
        const memeType = d.type_document === doc.type_document
        const memeNomBase = d.nom.split('-')[0].trim().toLowerCase() ===
                            doc.nom.split('-')[0].trim().toLowerCase()
        return memeType && memeNomBase
      })
      .map(d => ({
        document_id: d.id,
        description: `Conflit potentiel avec "${d.nom}" (${d.version}) — même type et domaines similaires`,
      }))
  }

  private detecterTypeOACI(doc: KitDocument): string {
    const nom = doc.nom.toLowerCase()
    if (nom.includes('ras 14') || nom.includes('annexe 14')) return 'Norme RAS 14'
    if (nom.includes('circulaire')) return 'Circulaire ANACIM'
    if (nom.includes('doc 9261')) return 'Doc OACI 9261 (Hélistations)'
    if (nom.includes('doc 9157')) return 'Doc OACI 9157 (AGA)'
    if (nom.includes('doc 9137')) return 'Doc OACI 9137 (SLI)'
    if (nom.includes('doc 9859')) return 'Doc OACI 9859 (SGS)'
    if (nom.includes('doc 9981')) return 'Doc OACI 9981 (STDOC)'
    if (nom.includes('manuel') && nom.includes('anacim')) return 'Manuel des métiers ANACIM'
    return doc.type_document
  }

  private estimerImpact(doc: KitDocument, extraits: ExtraitReglementaire[]): KitDocAnalysis['impact'] {
    if (doc.type_document === 'reglementation') {
      const hasNormes = extraits.some(e => e.reference.includes('RAS 14'))
      if (hasNormes) return 'majeur'
      return 'modere'
    }
    if (doc.type_document === 'guide' || doc.type_document === 'procedure') return 'modere'
    if (doc.type_document === 'checklist') return 'mineur'
    return 'aucun'
  }

  // Génère la checklist depuis les paramètres
  async generateChecklist(params: KitDocChecklistParams): Promise<KitChecklistResult> {
    return generateKitChecklist(params)
  }

  // Injecte la checklist dans le store (checklistHierarchy)
  injectIntoStore(surveillanceId: string, result: KitChecklistResult): void {
    const store = useAppStore.getState()
    const hierarchy = toDomaineChecklistArray(result)
    store.setChecklistHierarchy(surveillanceId, hierarchy)
  }

  /**
   * Codes domaine connus pour l'extraction dans les nomenclatures de checklist
   */
  private static CODES_DOMAINES = ['SGS','SLI','PHY','OLS','RA','ELEC','MFP','COP','OPS'] as const

  /**
   * Extrait le code domaine (SGS, PHY, ELEC…) à partir du nom ou de l'id d'un domaine.
   * Gère les formats : label long, id "kit_xxx_CODE", etc.
   */
  private static extractDomaineCode(domaine: any): string {
    const id = (domaine.id || '').toUpperCase()
    // Pattern id: kit_xxxx_ELEC ou KIT_XXXX_ELEC
    const match = id.match(/_([A-Z]{2,4})$/i)
    if (match) {
      const code = match[1].toUpperCase()
      if ((KitDocAgent.CODES_DOMAINES as readonly string[]).includes(code)) return code
    }
    const nom = (domaine.nom || '').toUpperCase()
    for (const code of KitDocAgent.CODES_DOMAINES) {
      if (nom === code || id === code) return code
    }
    return nom
  }

  /**
   * Filtre les items d'une checklist selon les caractéristiques de l'entité (aérodrome/hélistation/mixte).
   * Les items non applicables sont marqués NA avec une justification.
   * Conserve les règles R1-R6 existantes et ajoute les règles hélistation (R7-R10).
   */
  filterChecklistByAerodrome(
    checklist: any[],
    aerodrome: Partial<Pick<Aerodrome, 'horaires' | 'aides_visuelles' | 'piste_principale' | 'type_entite' | 'helistation'>>
  ): any[] {
    const typeEntite: string = inferTypeEntite(aerodrome)
    const revetementsNonRevetus = ['herbe', 'terre', 'latérite', 'latrite']
    const isPisteRevêtue = !revetementsNonRevetus.includes((aerodrome.piste_principale?.revetement || '').toLowerCase())
    const horaires = aerodrome.horaires
    const aidesVisuelles = aerodrome.aides_visuelles || []
    const typeApproche = aerodrome.piste_principale?.type_approche
    const isHelistation = typeEntite === 'helistation'
    const isMixte = typeEntite === 'mixte'
    const isAerodrome = typeEntite === 'aerodrome'

    // R7: items ciblant un type d'entité spécifique → NA si incompatible
    const filterByEntityType = (item: any): boolean => {
      const cible = item.type_entite_cible
      if (!cible || cible === 'tous') return true
      if (isMixte) return true
      if (isAerodrome && cible === 'helistation') return false
      if (isHelistation && cible === 'aerodrome') return false
      return true
    }

    const walkItems = (items: any[], domaineCode: string, _sousDomaine: string, _sousSousDomaine: string) =>
      (items || []).map(item => {
        // R7: Filtrer par type d'entité cible
        if (!filterByEntityType(item)) {
          return {
            ...item,
            resultat: 'NA' as const,
            prediction: 'NA',
            confiance: 98,
            justification: isHelistation
              ? `Non applicable — entité de type hélistation, item réservé aux aérodromes`
              : `Non applicable — entité de type aérodrome, item réservé aux hélistations`,
            prefilled: true,
            alerte: false,
          }
        }

        const texteComplet = [
          item.point_verification || item.description || '',
          item.directive_preuve || '',
          item.reference_reglementaire || '',
        ].join(' ').toLowerCase()

        // R1: ELEC — si horaires === 'jour', tout le domaine ELEC est NA
        // (inclut hélistation : pas de balisage lumineux requis de jour)
        if (domaineCode === 'ELEC' && horaires === 'jour') {
          return {
            ...item,
            resultat: 'NA' as const,
            prediction: 'NA',
            confiance: 95,
            justification: `Non applicable — ${isHelistation ? 'hélistation' : 'aérodrome'} non exploité de nuit (horaires Jour 08h-19h)`,
            prefilled: true,
            alerte: false,
          }
        }

        // R2: MFP marquage — si piste non revêtue ou hélistation, les items marquage sont NA
        if (domaineCode === 'MFP' && (isHelistation || !isPisteRevêtue) && (texteComplet.includes('marquage') || texteComplet.includes('marque') || texteComplet.includes('panneau'))) {
          return {
            ...item,
            resultat: 'NA' as const,
            prediction: 'NA',
            confiance: 95,
            justification: isHelistation
              ? 'Non applicable — hélistation sans piste, le marquage de piste n\'est pas requis'
              : 'Non applicable — piste non revêtue, le marquage au sol n\'est pas requis',
            prefilled: true,
            alerte: false,
          }
        }

        // R8: PHY/aérodrome — pour hélistation, les items piste/taxiway sont NA
        if (isHelistation && domaineCode === 'PHY' && (texteComplet.includes('piste') || texteComplet.includes('taxiway') || texteComplet.includes('resa'))) {
          return {
            ...item,
            resultat: 'NA' as const,
            prediction: 'NA',
            confiance: 97,
            justification: 'Non applicable — hélistation sans piste, les caractéristiques physiques aérodrome ne s\'appliquent pas',
            prefilled: true,
            alerte: false,
          }
        }

        // R9: SLI items piste → NA pour hélistation (utilisation FATO)
        if (isHelistation && domaineCode === 'SLI' && texteComplet.includes('piste')) {
          return {
            ...item,
            resultat: 'NA' as const,
            prediction: 'NA',
            confiance: 95,
            justification: 'Non applicable — hélistation : le temps d\'intervention s\'applique à la FATO, pas à une piste',
            prefilled: true,
            alerte: false,
          }
        }

        // R10: RA clôture → NA pour hélistation maritime/insulaire
        if (isHelistation && domaineCode === 'RA' && texteComplet.includes('clôture')) {
          return {
            ...item,
            resultat: 'NA' as const,
            prediction: 'NA',
            confiance: 93,
            justification: 'Non applicable — hélistation sans périmètre terrestre, clôture non requise',
            prefilled: true,
            alerte: false,
          }
        }

        // R3: PAPI — si non installé (sauf hélistation sans piste)
        if (domaineCode !== 'OLS' && !isHelistation && texteComplet.includes('papi') && !aidesVisuelles.includes('papi')) {
          return {
            ...item,
            resultat: 'NA' as const,
            prediction: 'NA',
            confiance: 95,
            justification: 'Non applicable — PAPI non installé sur cet aérodrome',
            prefilled: true,
            alerte: false,
          }
        }

        // R4: Feux de balisage — si non installés ou aérodrome de jour
        if (texteComplet.includes('feu') && !aidesVisuelles.includes('feux') && horaires === 'jour') {
          return {
            ...item,
            resultat: 'NA' as const,
            prediction: 'NA',
            confiance: 95,
            justification: 'Non applicable — feux de balisage non installés ou entité non exploitée de nuit',
            prefilled: true,
            alerte: false,
          }
        }

        // R5: Balises — si non installées
        if (texteComplet.includes('balise') && !aidesVisuelles.includes('balise')) {
          return {
            ...item,
            resultat: 'NA' as const,
            prediction: 'NA',
            confiance: 95,
            justification: 'Non applicable — balises non installées sur cette entité',
            prefilled: true,
            alerte: false,
          }
        }

        // R6: Approche de précision — si type d'approche incompatible (aérodrome seulement)
        if (!isHelistation && (texteComplet.includes('approche') || texteComplet.includes('ils') || texteComplet.includes('precision'))) {
          if (typeApproche && !['cat1', 'cat2'].includes(typeApproche) && (texteComplet.includes('cat') || texteComplet.includes('precision') || texteComplet.includes('ils'))) {
            return {
              ...item,
              resultat: 'NA' as const,
              prediction: 'NA',
              confiance: 90,
              justification: `Non applicable — aérodrome en approche ${typeApproche === 'a_vue' ? 'à vue' : 'classique'}, les normes d'approche de précision ne s'appliquent pas`,
              prefilled: true,
              alerte: false,
            }
          }
        }

        return item
      })

    return checklist.map(domaine => {
      const domaineCode = KitDocAgent.extractDomaineCode(domaine)
      return {
        ...domaine,
        items: walkItems(domaine.items || [], domaineCode, '', ''),
        sousDomaines: (domaine.sousDomaines || []).map((sd: any) => ({
          ...sd,
          items: walkItems(sd.items || [], domaineCode, sd.nom || '', ''),
          sousSousDomaines: (sd.sousSousDomaines || []).map((ssd: any) => ({
            ...ssd,
            items: walkItems(ssd.items || [], domaineCode, sd.nom || '', ssd.nom || ''),
          })),
        })),
      }
    })
  }

  /**
   * Applique les prédictions du profil de risque à une checklist maîtresse.
   * Parcourt tous les items à tous les niveaux et appelle appliquerPrediction()
   * pour préremplir prediction, confiance, justification, alerte.
   */
  applyRiskProfileToChecklist(
    checklist: any[],
    params: {
      entite_id: string
      type_entite: TypeEntite
      type_surveillance: TypeSurveillanceKit
      portee: string[]
      profil_risque?: ProfilRisque
    }
  ): any[] {
    const { entite_id, type_surveillance, profil_risque } = params

    return checklist.map(domaine => {
      const domaineCode = domaine.nom?.toUpperCase() || ''
      const walkItems = (items: any[], sousDomaine: string, sousSousDomaine: string) =>
        (items || []).map(item => {
          const pred = appliquerPrediction(
            entite_id,
            type_surveillance,
            domaineCode,
            sousDomaine,
            sousSousDomaine,
            item.id || '',
            item.numero || '',
            item.point_verification || item.description || '',
            profil_risque
          )
          return {
            ...item,
            prediction: pred.prediction,
            confiance: pred.confiance,
            justification: pred.justification,
            alerte: pred.alerte,
            prefilled: pred.confiance >= 70,
            resultat: item.resultat || (pred.prediction !== 'NV' ? undefined : undefined),
          }
        })

      return {
        ...domaine,
        items: walkItems(domaine.items || [], '', ''),
        sousDomaines: (domaine.sousDomaines || []).map((sd: any) => ({
          ...sd,
          items: walkItems(sd.items || [], sd.nom || '', ''),
          sousSousDomaines: (sd.sousSousDomaines || []).map((ssd: any) => ({
            ...ssd,
            items: walkItems(ssd.items || [], sd.nom || '', ssd.nom || ''),
          })),
        })),
      }
    })
  }

  // ============================================================
  // GÉNÉRATION D'APERÇU CHECKLIST DEPUIS UN DOCUMENT ANALYSÉ
  // ============================================================

  generatePreviewFromDoc(doc: KitDocument, analyse: KitDocAnalysis): any[] {
    const domainesCibles = analyse.domaines_impactes.length > 0
      ? analyse.domaines_impactes
      : doc.domaines

    const domainesActifs = expandDomaines(domainesCibles)
    const result: any[] = []
    const itemsGeneres = doc.items_generes || []

    for (const domaineCode of domainesActifs) {
      const domaineInfo = DOMAINES_SURVEILLANCE.find(d => d.code === domaineCode)
      if (!domaineInfo) continue

      const itemsDomaine = itemsGeneres.filter(ig => ig.domaine === domaineCode)
      if (itemsDomaine.length === 0) continue

      // Grouper par sous-domaine dans la preview aussi
      const previewGroups = new Map<string, typeof itemsDomaine>()
      for (const ig of itemsDomaine) {
        const sd = ig.sous_domaine || 'Général'
        if (!previewGroups.has(sd)) previewGroups.set(sd, [])
        previewGroups.get(sd)!.push(ig)
      }

      const domaine: any = {
        id: `kit_preview_${doc.id}_${domaineCode}`,
        nom: domaineInfo.label,
        description: domaineInfo.description,
        items: [],
        sousDomaines: Array.from(previewGroups.entries()).map(([sdName, sdItems], sdi) => ({
          id: `kit_preview_${doc.id}_${domaineCode}_${sdName.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
          nom: sdName,
          items: [],
          sousSousDomaines: sdItems.map((ig, i) => ({
            id: `kit_preview_${doc.id}_${domaineCode}_item_${i}`,
            nom: ig.numero,
            items: [{
              id: `preview_${doc.id}_${domaineCode}_${ig.numero}`,
              numero: ig.numero,
              reference_reglementaire: ig.reference_reglementaire,
              point_verification: ig.point_verification,
              directive_preuve: ig.directive_preuve,
              directive_sa: ig.directive_sa,
              directive_ns: ig.directive_ns,
              directive_nv: ig.directive_nv,
              directive_na: ig.directive_na,
              resultat: undefined,
              ordre: i,
              prediction: 'NV',
              confiance: 40,
              justification: `Point issu du document "${doc.nom}" (${analyse.reference_base})`,
              alerte: false,
              prefilled: false,
              observation: undefined,
              fichiers: [],
            }],
            isExpanded: true,
            ordre: i,
          })),
          isExpanded: true,
          ordre: sdi,
        })),
        isExpanded: true,
        progression: 0,
        ordre: result.length,
      }

      result.push(domaine)
    }

    return result
  }

  generatePreviewFromAllDocuments(): any[] {
    const store = useAppStore.getState()
    const allDocs = (store.kitDocuments || []).filter(d =>
      d.etat === 'a_jour' && d.items_generes && d.items_generes.length > 0
    )

    const allDomaineCodes = [...new Set(allDocs.flatMap(d => (d.items_generes || []).map(ig => ig.domaine)))]
    const domainesActifs = allDomaineCodes.length > 0
      ? allDomaineCodes
      : ['SLI','PHY','OLS','RA','ELEC','MFP','COP','OPS']

    const result: any[] = []

    for (const domaineCode of domainesActifs) {
      const domaineInfo = DOMAINES_SURVEILLANCE.find(d => d.code === domaineCode)
      if (!domaineInfo) continue

      const itemsDomaine = allDocs.flatMap(d =>
        (d.items_generes || []).filter(ig => ig.domaine === domaineCode)
      )

      if (itemsDomaine.length === 0) continue

      const seenQuestions = new Set<string>()
      const itemsUniques = itemsDomaine.filter(ig => {
        const key = ig.point_verification.toLowerCase().trim()
        if (seenQuestions.has(key)) return false
        seenQuestions.add(key)
        return true
      })

      // Grouper par sous-domaine dans la preview aussi
      const previewGroups = new Map<string, typeof itemsUniques>()
      for (const ig of itemsUniques) {
        const sd = ig.sous_domaine || 'Général'
        if (!previewGroups.has(sd)) previewGroups.set(sd, [])
        previewGroups.get(sd)!.push(ig)
      }

      const domaine: any = {
        id: `kit_preview_all_${domaineCode}`,
        nom: domaineInfo.label,
        description: domaineInfo.description,
        items: [],
        sousDomaines: Array.from(previewGroups.entries()).map(([sdName, sdItems], sdi) => ({
          id: `kit_preview_all_${domaineCode}_${sdName.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
          nom: sdName,
          items: [],
          sousSousDomaines: sdItems.map((ig, i) => ({
            id: `kit_preview_all_${domaineCode}_item_${i}`,
            nom: ig.numero,
            items: [{
              id: `preview_all_${domaineCode}_${ig.numero}_${i}`,
              numero: ig.numero,
              reference_reglementaire: ig.reference_reglementaire,
              point_verification: ig.point_verification,
              directive_preuve: ig.directive_preuve,
              directive_sa: ig.directive_sa,
              directive_ns: ig.directive_ns,
              directive_nv: ig.directive_nv,
              directive_na: ig.directive_na,
              resultat: undefined,
              ordre: i,
              prediction: 'NV',
              confiance: 40,
              justification: `Point de vérification pour le domaine ${domaineCode}`,
              alerte: false,
              prefilled: false,
              observation: undefined,
              fichiers: [],
            }],
            isExpanded: true,
            ordre: i,
          })),
          isExpanded: true,
          ordre: sdi,
        })),
        isExpanded: true,
        progression: 0,
        ordre: result.length,
      }

      result.push(domaine)
    }

    return result
  }

  async extractAnacimChecklistItems(docId: string): Promise<{
    numero: string;
    reference_reglementaire: string;
    point_verification: string;
    directive_preuve: string;
    directive_sa?: string;
    directive_ns?: string;
    directive_nv?: string;
    directive_na?: string;
    resultat?: 'SA' | 'NS' | 'NA';
    domaine: string;
  }[]> {
    const store = useAppStore.getState()
    const doc = store.kitDocuments.find(d => d.id === docId)
    if (!doc) return []

    const extraits = (doc.extraits || []) as any[]
    if (extraits.length === 0) return []

    type Row = {
      numero: string
      reference: string
      question: string
      guide_etapes: string
      directive_sa?: string
      directive_ns?: string
      directive_nv?: string
      directive_na?: string
      resultat?: string
    }

    const aiResult = await aiClient.callJSON<{ rows: Row[] }>(
      { tache: 'generation_contenu', agentId: 'inspecteur',
        systemPrompt: `Tu es un expert en réglementation aéronautique ANACIM Sénégal (RAS 14, Doc 9137, Doc 9157).
Extrais les lignes de checklist standard à partir des extraits fournis.

STRUCTURE DE CHAQUE LIGNE :
- numero : code de la question (ex: QV01, SLI.01)
- reference : référence réglementaire précise (ex: RAS 14 I §9.2.1)
- question : le point de vérification sous forme de question claire
- guide_etapes : étapes numérotées pour vérifier ce point (ex: "1. Demander le document X\n2. Vérifier Y\n3. Confirmer Z")
- directive_sa : 1-2 phrases décrivant ce qui rend la réponse SATISFAISANTE (conforme)
- directive_ns : 1-2 phrases décrivant ce qui rend la réponse NON SATISFAISANTE (non-conforme)
- directive_nv : 1 phrase décrivant quand la vérification est IMPOSSIBLE (document absent, accès refusé…)
- directive_na : 1 phrase décrivant quand la question NE S'APPLIQUE PAS à cet aérodrome
- resultat : optionnel — SA, NS, NA (mapper SO→NA, ignorer les autres valeurs)

RÈGLES :
- Ignorer les lignes d'en-tête, totaux et lignes vides
- Les directives doivent être concrètes et actionnables pour l'inspecteur terrain
- Répondre UNIQUEMENT en JSON valide`,

        userMessage: `Document: "${doc.nom}" (${doc.reference_base || ''})
Extraits disponibles :
${extraits.map((e: any, i: number) =>
  `[${i}] Réf: ${e.reference || ''} | Titre: ${e.titre || ''} | Contenu: ${(e.contenu_resume || '').substring(0, 400)}`
).join('\n')}

Génère le JSON au format :
{
  "rows": [
    {
      "numero": "QV01",
      "reference": "RAS 14 I §X.X.X",
      "question": "La question à vérifier ?",
      "guide_etapes": "1. Demander le document\\n2. Vérifier la conformité\\n3. Contrôler la date",
      "directive_sa": "Le document est présent, à jour (< 12 mois) et signé par le responsable.",
      "directive_ns": "Le document est absent, non signé ou périmé (> 12 mois).",
      "directive_nv": "Le document n'a pas été présenté lors de la visite.",
      "directive_na": "Cette exigence ne s'applique pas à cet aérodrome selon sa classification.",
      "resultat": "SA"
    }
  ]
}`,
        temperature: 0.15,
        maxTokens: 3000,
        responseFormat: 'json_object',
      },
      { rows: [] }
    )

    if (!aiResult.rows || aiResult.rows.length === 0) return []

    return aiResult.rows.map(r => {
      const { reference, question } = this.extraireReferenceQuestion(r.question)
      const refBase = r.reference || ''
      return {
        numero: reference || r.numero || '',
        reference_reglementaire: reference ? (refBase ? `${reference} — ${refBase}` : reference) : refBase,
        point_verification: question || '',
        directive_preuve: r.guide_etapes || '',
        directive_sa: r.directive_sa || undefined,
        directive_ns: r.directive_ns || undefined,
        directive_nv: r.directive_nv || undefined,
        directive_na: r.directive_na || undefined,
        resultat: r.resultat === 'SO' ? 'NA'
          : (r.resultat === 'SA' || r.resultat === 'NS' || r.resultat === 'NA')
            ? r.resultat as 'SA' | 'NS' | 'NA'
            : undefined,
        domaine: doc.domaines[0] || 'AGA',
      }
    })
  }

  // ============================================================
  // GÉNÉRATION STANDARD SA/NS/NV/NA — Questions, Directives, Guide
  // ============================================================

  /**
   * @deprecated La baseline des checklists provient des templates Word ANACIM importés
   *             (checklist_templates). L'IA ne sert plus qu'à l'enrichissement
   *             (prédiction SA/NS, suggestion contexte, détection évolution).
   *             Conservé temporairement pour compatibilité — sera supprimé après migration.
   */
  async generateStandardChecklistByIA(params: {
    aerodromeType: 'international' | 'national'
    domaineCode: string
    domaineLabel: string
    sousDomaine: string
    existingItems?: { numero: string; question: string }[]
    documentsActifs?: KitDocument[]
    profilRisque?: ProfilRisque
  }): Promise<{
    items: {
      numero: string
      reference_reglementaire: string
      point_verification: string
      directive_preuve: string
      directive_sa: string
      directive_ns: string
      directive_nv: string
      directive_na: string
    }[]
    justification: string
  }> {
    const { aerodromeType, domaineCode, domaineLabel, sousDomaine, existingItems, documentsActifs, profilRisque } = params

    const docsContext = documentsActifs && documentsActifs.length > 0
      ? `Documents réglementaires actifs :\n${documentsActifs.map(d => `- ${d.nom} (${d.reference_base || d.type_document}) v${d.version}`).join('\n')}`
      : 'Références : RAS 14 I & II (Aérodromes), Doc 9137, Doc 9157, Doc 9261'

    const existingContext = existingItems && existingItems.length > 0
      ? `Questions existantes (ne pas dupliquer) :\n${existingItems.map(i => `- ${i.numero}: ${i.question}`).join('\n')}`
      : 'Première génération — aucune question existante'

    const risqueContext = profilRisque
      ? `Profil de risque : SGS=${profilRisque.c1 ?? '?'}/100, SLI=${profilRisque.c2 ?? '?'}/100, Infrastructure=${profilRisque.c3 ?? '?'}/100`
      : ''

    const systemPrompt = `Tu es un expert en inspection d'aérodromes ANACIM Sénégal (RAS 14, Doc 9137, Doc 9157, Doc 9261 OACI).
Ta mission est de générer des questions de checklist standard d'inspection avec leurs directives SA/NS/NV/NA.

RÈGLES CRITIQUES :
1. Chaque question doit avoir une référence réglementaire précise (ex : RAS 14 I §9.2.1, Doc 9137 Part1 §4.1).
2. guide_etapes : liste d'étapes concrètes pour vérifier le point — UNE ÉTAPE PAR LIGNE, préfixée par un tiret "- ".
   NE PAS numéroter (pas de "1.", "2."…). Exemple : "- Demander le registre\n- Vérifier la date de dernière mise à jour\n- Contrôler la signature".
   Ce champ doit UNIQUEMENT contenir les étapes de vérification — PAS les critères SA/NS/NV/NA.
3. Les directives SA/NS/NV/NA sont des champs SÉPARÉS. Chacune est 1-2 phrases simples décrivant OBJECTIVEMENT l'état observé :
   - SA (Satisfaisant) : ce qui confirme la conformité réglementaire.
   - NS (Non Satisfaisant) : ce qui caractérise la non-conformité (écart mesurable ou observable).
   - NV (Non Validé) : quand la vérification est physiquement impossible lors de la visite.
   - NA (Non Applicable) : quand l'exigence ne s'applique pas à cet aérodrome selon sa catégorie.
4. Adapter le nombre de questions à la complexité du domaine (3-6 questions).
5. Type d'aérodrome : ${aerodromeType === 'international' ? 'International — inclure standards OACI/IATA' : 'National — se concentrer sur les exigences nationales RAS'}.
6. Répondre EXCLUSIVEMENT en JSON valide.

FORMAT DE RÉPONSE JSON :`

    const userMessage = `${docsContext}

Domaine : ${domaineCode} — ${domaineLabel}
Sous-domaine : ${sousDomaine}
${risqueContext}

${existingContext}

Génère un JSON avec cette structure exacte (guide_etapes = tirets, PAS de numéros) :
{
  "items": [
    {
      "numero": "${domaineCode}.01",
      "reference_reglementaire": "RAS 14 I §X.X.X",
      "point_verification": "La question à vérifier sous forme interrogative ?",
      "guide_etapes": "- Demander et examiner le document X\n- Vérifier la conformité de Y\n- Contrôler la date de Z\n- Observer l'état physique de l'équipement",
      "directive_sa": "Le document est présent, à jour et conforme aux exigences réglementaires. L'inspecteur confirme la mise en œuvre effective.",
      "directive_ns": "Le document est absent, périmé ou non conforme. Un ou plusieurs critères réglementaires ne sont pas satisfaits.",
      "directive_nv": "Le document ou l'équipement n'a pas pu être présenté lors de la visite. Une nouvelle vérification est à planifier.",
      "directive_na": "Cette exigence ne s'applique pas à cet aérodrome selon sa catégorie ou ses activités déclarées."
    }
  ],
  "justification": "Explication de la pertinence de ces questions pour ce domaine."
}`

    type StandardGenerationResult = {
      items: {
        numero: string
        reference_reglementaire: string
        point_verification: string
        guide_etapes: string
        directive_sa: string
        directive_ns: string
        directive_nv: string
        directive_na: string
      }[]
      justification: string
    }

    const result = await aiClient.callJSON<StandardGenerationResult>(
      { tache: 'generation_contenu', agentId: 'inspecteur',
        systemPrompt,
        userMessage,
        temperature: 0.2,
        maxTokens: 2000,
        responseFormat: 'json_object',
      },
      {
        items: [{
          numero: `${domaineCode}.01`,
          reference_reglementaire: 'RAS 14 I',
          point_verification: `Le domaine ${domaineLabel} est-il documenté et conforme ?`,
          guide_etapes: '- Demander la documentation\n- Vérifier la conformité\n- Confirmer la mise en œuvre',
          directive_sa: 'La documentation est complète, à jour et conforme aux exigences réglementaires.',
          directive_ns: 'La documentation est manquante, incomplète ou non conforme.',
          directive_nv: 'La documentation n\'a pas pu être présentée lors de la visite.',
          directive_na: 'Cette exigence ne s\'applique pas à cet aérodrome.',
        }],
        justification: 'Questions générées par IA',
      }
    )

    return {
      items: (result.items || []).map(i => ({
        numero: i.numero,
        reference_reglementaire: i.reference_reglementaire,
        point_verification: i.point_verification,
        directive_preuve: i.guide_etapes,
        directive_sa: i.directive_sa,
        directive_ns: i.directive_ns,
        directive_nv: i.directive_nv,
        directive_na: i.directive_na,
      })),
      justification: result.justification,
    }
  }

  isReady(): boolean {
    return this.initialized
  }

  // ============================================================
  // MODULE DOSSIERS — ANALYSE IA D'UN DOCUMENT UPLOADÉ
  // ============================================================

  async analyserDocumentDossier(params: {
    nomFichier: string
    titre: string
    categorie: string
    instructions?: string
    texte?: string
    fichierUrl?: string
    type_entite?: TypeEntite
    aerodromeId?: string
  }): Promise<DossierAnalyseResult> {
    // Extraction du texte si non fourni et URL disponible
    let texte = params.texte || ''
    if (!texte && params.fichierUrl) {
      try {
        const result = await extractTextFromPDF(params.fichierUrl)
        texte = result.texte_complet || ''
      } catch {
        /* extraction impossible — texte vide */
      }
    }

    // Document réellement illisible : réponse déterministe honnête, SANS appel
    // LLM (l'ancien code envoyait « texte non disponible » au modèle, qui
    // pouvait produire une évaluation inventée).
    if (texte.trim().length <= 50) {
      const CRITERES_NOMS_VIDE = ['Lisibilité', 'Exhaustivité', 'Réglementaire', 'Cohérence', 'Pertinence']
      return {
        nom_fichier: params.nomFichier,
        score_global: 20,
        criteres: CRITERES_NOMS_VIDE.map(nom => ({
          nom,
          score: 20,
          satisfait: false,
          commentaire: `Critère "${nom}" non évaluable : texte du document indisponible ou illisible (PDF scanné non OCRisé ?).`,
        })),
        references_reglementaires: [],
        reserves: ['Texte du document illisible ou absent : aucune analyse de contenu n\'a été effectuée.'],
        recommandations: ['Convertir le document en PDF texte/Word lisible ou lancer OCR/lecture vision puis relancer l\'analyse.'],
        confiance: 0,
        analyse_le: new Date().toISOString(),
      }
    }

    // Cache sur le CONTENU (nom + titre + empreinte du texte + consignes) :
    // deux fichiers homonymes ou modifiés ne partagent plus la même analyse.
    let empreinte = 5381
    for (let i = 0; i < texte.length; i++) empreinte = ((empreinte << 5) + empreinte + texte.charCodeAt(i)) | 0
    const cacheKey = `${params.nomFichier}_${params.titre}_${texte.length}_${(empreinte >>> 0).toString(36)}_${params.instructions || ''}`
    const cached = this.dossierAnalysisCache.get(cacheKey)
    if (cached) return cached

    // Contexte réglementaire RAG (Kit Inspecteur) — textes intégraux hydratés
    const contexteReg = await construireContexteReglementaireHydrate({
      requete: `${params.titre} ${params.categorie} ${params.instructions || ''}`,
      domaines: [],
      type_entite: params.type_entite || 'aerodrome',
      maxChars: 3500,
    })

    // Lecture INTÉGRALE : le document est découpé en lots ; chaque lot est
    // évalué (map), puis les résultats sont fusionnés (reduce). On ne se
    // contente plus des 10000 premiers caractères.
    const TEXTE_MAX_CHARS = 10000
    const lotsTexte = texte.trim().length > 50 ? decouperEnLots(texte, TEXTE_MAX_CHARS) : []

    const analyserLot = async (texteLot: string, position: string): Promise<AnalyseDocumentLot> => {
      const userMessage = `DOCUMENT À ÉVALUER :
Nom du fichier : ${params.nomFichier}
Titre du dossier : ${params.titre}
Catégorie du dossier : ${params.categorie}
${params.instructions ? `Instructions du dossier : ${params.instructions}` : ''}

TEXTE DU DOCUMENT ${position} :
${texteLot}

${contexteReg}

Évalue ce document et retourne le JSON demandé.`
      return aiClient.callJSON<AnalyseDocumentLot>(
        { tache: 'generation_contenu', agentId: 'inspecteur',
          systemPrompt: ANALYSER_DOCUMENT_DOSSIER_PROMPT,
          userMessage,
          temperature: 0.2,
          maxTokens: 4096,
          responseFormat: 'json_object',
        },
        {
          score_global: 50,
          criteres: [],
          reserves: [],
          recommandations: [],
          confiance: 40,
        }
      )
    }

    const analyses: AnalyseDocumentLot[] = []
    if (lotsTexte.length === 0) {
      try {
        analyses.push(await analyserLot('(texte non disponible — document probablement scanné, non OCRisé)', ''))
      } catch {
        analyses.push({ score_global: 50, criteres: [], reserves: [], recommandations: [], confiance: 40 })
      }
    } else {
      for (const lot of lotsTexte) {
        const position = lotsTexte.length > 1 ? `(partie ${lot.index + 1}/${lotsTexte.length})` : ''
        try {
          analyses.push(await analyserLot(lot.texte, position))
        } catch {
          analyses.push({ score_global: 50, criteres: [], reserves: [], recommandations: [], confiance: 40 })
        }
      }
    }

    const result = fusionnerAnalysesDocument(analyses)

    // Noms de critères canoniques
    const CRITERES_NOMS = ['Lisibilité', 'Exhaustivité', 'Réglementaire', 'Cohérence', 'Pertinence']
    const texteOk = texte.trim().length > 50
    const fallbackCriteres: DossierAnalyseCritere[] = CRITERES_NOMS.map(nom => {
      let score = texteOk ? 65 : 25
      if (nom === 'Réglementaire') score = contexteReg.includes('## RÉFÉRENCES') ? 55 : 35
      return {
        nom,
        score,
        satisfait: score >= 50,
        commentaire: texteOk
          ? `Critère "${nom}": document exploitable (${score}%)`
          : `Critère "${nom}": texte du document indisponible — demande OCR ou reformulation`,
      }
    })

    const criteres: DossierAnalyseCritere[] = CRITERES_NOMS.map(nom => {
      const trouve = (result.criteres || []).find(c => c.nom === nom || c.nom.toLowerCase().includes(nom.toLowerCase()))
      if (trouve) {
        return {
          nom,
          score: Math.max(0, Math.min(100, Math.round(trouve.score))),
          satisfait: typeof trouve.satisfait === 'boolean' ? trouve.satisfait : trouve.score >= 50,
          commentaire: trouve.commentaire || '',
        }
      }
      return fallbackCriteres.find(c => c.nom === nom)!
    })

    const references = contexteReg
      .split('\n')
      .filter(l => l.includes('[1]') || l.includes('[2]') || l.includes('[3]') || l.includes('[4]') || l.includes('[5]') || l.includes('[6]'))
      .map(l => l.replace(/^\[[0-9]+\]\s*/, '').split(' — «')[0].trim())
      .filter(Boolean)
      .slice(0, 6)

    const scoreGlobal = Number.isFinite(result.score_global)
      ? Math.max(0, Math.min(100, Math.round(result.score_global)))
      : Math.round(criteres.reduce((s, c) => s + c.score, 0) / Math.max(criteres.length, 1))

    const analyse: DossierAnalyseResult = {
      nom_fichier: params.nomFichier,
      score_global: scoreGlobal,
      criteres,
      references_reglementaires: references,
      reserves: (result.reserves || []).filter(Boolean).slice(0, 5),
      recommandations: (result.recommandations || []).filter(Boolean).slice(0, 5),
      confiance: Math.max(0, Math.min(100, Math.round(result.confiance || 40))),
      analyse_le: new Date().toISOString(),
    }

    this.dossierAnalysisCache.set(cacheKey, analyse)
    return analyse
  }

  // ============================================================
  // MODULE DOSSIERS — CHECKLIST DE TRAITEMENT PRÉ-GÉNÉRÉE
  // ============================================================

  async genererChecklistTraitement(params: {
    titre: string
    categorie: string
    instructions?: string
    type_entite?: TypeEntite
    domaines?: string[]
    aerodromeId?: string
  }): Promise<DossierChecklistItem[]> {
    const cacheKey = `${params.titre}_${params.categorie}_${params.instructions || ''}`
    const cached = this.dossierChecklistCache.get(cacheKey)
    if (cached) return cached

    const store = useAppStore.getState()
    const profil = params.aerodromeId ? store.profilsRisque[params.aerodromeId] ?? null : null

    const contexteReg = await construireContexteReglementaireHydrate({
      requete: `${params.titre} ${params.categorie} ${params.instructions || ''}`,
      domaines: params.domaines || [],
      type_entite: params.type_entite || 'aerodrome',
      maxChars: 3500,
    })

    const profilContext = profil
      ? `PROFIL DE RISQUE DE L'AÉRODROME :\n- Score global : ${profil.score_global}/100 (${profil.niveau})\n- Tendance : ${profil.tendance}\n- C1 (Maturité SGS) : ${profil.c1}/100\n- C5 (Interface) : ${profil.c5}/100\nPriorise les points à risque élevé pour cet aérodrome.`
      : ''

    const userMessage = `DOSSIER À INSTRUIRE :
Titre : ${params.titre}
Catégorie : ${params.categorie}
${params.instructions ? `Instructions : ${params.instructions}` : ''}
${profilContext ? `\n${profilContext}` : ''}

${contexteReg}

Génère la checklist de traitement et retourne le JSON demandé.`

    type ChecklistJSON = { items: Array<{
      numero: string
      point_verification: string
      reference_reglementaire: string
      directive_sa?: string
      directive_ns?: string
      directive_nv?: string
      directive_na?: string
      prediction: ResultatChecklist
      confiance: number
      domaine?: string
    }> }

    let json: ChecklistJSON
    try {
      json = await aiClient.callJSON<ChecklistJSON>(
        { tache: 'generation_contenu', agentId: 'inspecteur',
          systemPrompt: GENERER_CHECKLIST_TRAITEMENT_PROMPT,
          userMessage,
          temperature: 0.25,
          maxTokens: 8192,
          responseFormat: 'json_object',
        },
        { items: [] }
      )
    } catch {
      json = { items: [] }
    }

    const validResults: ResultatChecklist[] = ['SA', 'NS', 'NA', 'NV']
    const items: DossierChecklistItem[] = (json.items || [])
      .filter(i => i.point_verification && i.point_verification.trim())
      .slice(0, 25)
      .map((i, index) => {
        const prediction = validResults.includes(i.prediction) ? i.prediction : 'SA'
        return {
          id: crypto.randomUUID(),
          numero: i.numero || String(index + 1).padStart(2, '0'),
          reference_reglementaire: i.reference_reglementaire || '',
          point_verification: i.point_verification.trim(),
          directive_sa: i.directive_sa,
          directive_ns: i.directive_ns,
          directive_nv: i.directive_nv,
          directive_na: i.directive_na,
          prediction,
          confiance: Math.max(0, Math.min(100, Math.round(i.confiance || 50))),
          domaine: i.domaine || '',
        }
      })

    this.dossierChecklistCache.set(cacheKey, items)
    return items
  }

  // ============================================================
  // MODULE PLANNING — FICHE DE BRIEFING PRÉ-MISSION
  // ============================================================

  async genererFicheBriefing(params: {
    planningId: string
    aerodromeId: string
  }): Promise<FicheBriefing> {
    const cacheKey = `briefing_${params.planningId}`
    const cached = this.briefingCache.get(cacheKey)
    if (cached) return cached

    const store = useAppStore.getState()
    const planning = store.plannings.find(p => p.id === params.planningId)
    const aerodrome = store.aerodromes.find(a => a.id === params.aerodromeId)
    const profil = store.profilsRisque[params.aerodromeId] ?? null
    const ecartsActifs = store.ecarts.filter(e => e.aerodrome_id === params.aerodromeId && e.statut !== 'cloture')
    const utilisateurs = store.utilisateurs

    const equipeNoms = (planning?.equipe_ids || [])
      .map(uid => {
        const u = utilisateurs.find(ut => ut.id === uid)
        return u ? `${u.prenom} ${u.nom}` : ''
      })
      .filter(Boolean)

    const chefUser = planning?.chef_id ? utilisateurs.find(ut => ut.id === planning.chef_id) : null
    const chefNom = chefUser ? `${chefUser.prenom} ${chefUser.nom}` : ''
    const equipe = chefNom ? [chefNom, ...equipeNoms.filter(n => n !== chefNom)] : equipeNoms

    const profilContext = profil
      ? `PROFIL DE RISQUE :
- Score global : ${profil.score_global}/100 (${profil.niveau})
- Tendance : ${profil.tendance}
- C1 (Maturité SGS) : ${profil.c1}/100
- C2 (Efficacité PAC) : ${profil.c2}/100
- C3 (Conformité) : ${profil.c3}/100
- C4 (Charge critique) : ${profil.c4}/100
- C5 (Résilience) : ${profil.c5}/100`
      : 'PROFIL DE RISQUE : (non disponible)'

    const historiqueSurveillances = store.surveillances
      .filter(s => s.aerodrome_id === params.aerodromeId && s.id !== planning?.surveillance_id)
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
      .slice(0, 5)

    const historiqueContext = historiqueSurveillances.length > 0
      ? `HISTORIQUE DES SURVEILLANCES PASSÉES (${historiqueSurveillances.length} dernières) :
${historiqueSurveillances.map(s => `- ${new Date(s.created_at).toLocaleDateString('fr-FR')} — ${s.type.replace(/_/g, ' ')} (${s.statut}${s.score_global != null ? `, score ${s.score_global}/100` : ''})`).join('\n')}`
      : 'HISTORIQUE DES SURVEILLANCES PASSÉES : aucune'

    const ecartsContext = ecartsActifs.length > 0
      ? `ÉCARTS ACTIFS (${ecartsActifs.length}) :
${ecartsActifs.slice(0, 15).map(e => `- [${e.niveau_risque}] ${e.reference || e.ref_reglementaire || ''} — ${e.libelle || 'Écart'}${e.pac ? ' (PAC en cours)' : ''}${e.delai_pac ? `, délai: ${e.delai_pac}` : ''}`).join('\n')}`
      : 'ÉCARTS ACTIFS : aucun'

    const evenementsRecents = store.evenements
      .filter(ev => ev.aerodrome_id === params.aerodromeId)
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
      .slice(0, 5)

    const evenementsContext = evenementsRecents.length > 0
      ? `ÉVÉNEMENTS DE SÉCURITÉ RÉCENTS (${evenementsRecents.length}) :
${evenementsRecents.map(ev => `- ${new Date(ev.date).toLocaleDateString('fr-FR')} — ${ev.type.replace(/_/g, ' ')} (gravité ${ev.gravite}) : ${ev.description || ''}`).join('\n')}`
      : 'ÉVÉNEMENTS DE SÉCURITÉ RÉCENTS : aucun'

    const userMessage = `MISSION DE SURVEILLANCE :
Référence planning : ${planning?.id || params.planningId}
Type : ${planning?.type?.replace(/_/g, ' ') || 'non précisé'}
Aérodrome : ${aerodrome?.code_oaci || ''} - ${aerodrome?.nom || ''}
Période : ${planning?.date_debut ? new Date(planning.date_debut).toLocaleDateString('fr-FR') : '?'} → ${planning?.date_fin ? new Date(planning.date_fin).toLocaleDateString('fr-FR') : '?'}
Portée : ${(planning?.portee || []).join(', ') || 'non précisée'}
Objectifs : ${planning?.objectifs || 'non précisés'}

${profilContext}

${historiqueContext}

${ecartsContext}

${evenementsContext}

Génère la fiche de briefing de cette mission et retourne le JSON demandé.`

    type BriefingJSON = {
      reference?: string
      type_mission?: string
      aerodrome?: string
      periode?: string
      objectifs?: string[]
      portee?: string[]
      equipe?: string[]
      points_attention?: string[]
      preuves_a_verifier?: string[]
      recommandations?: string[]
      synthese?: string
      confiance?: number
    }

    let json: BriefingJSON
    try {
      json = await aiClient.callJSON<BriefingJSON>(
        { tache: 'generation_contenu', agentId: 'inspecteur',
          systemPrompt: GENERER_FICHE_BRIEFING_PROMPT,
          userMessage,
          temperature: 0.3,
          maxTokens: 4096,
          responseFormat: 'json_object',
          // Tâche dure (synthèse multi-sources) : réflexion rentable.
          think: true,
        },
        {}
      )
    } catch {
      json = {}
    }

    const contexteProfil = profil
      ? {
          score_global: profil.score_global,
          niveau: profil.niveau,
          tendance: profil.tendance,
          c1: profil.c1,
          c2: profil.c2,
          c3: profil.c3,
          c4: profil.c4,
          c5: profil.c5,
        }
      : undefined

    const contexteHistorique = historiqueSurveillances.map(s => ({
      type: s.type,
      date: s.created_at,
      statut: s.statut,
      score_global: s.score_global,
    }))

    const contexteEcarts = ecartsActifs.slice(0, 15).map(e => ({
      reference: e.reference || e.ref_reglementaire || e.id,
      libelle: e.libelle || 'Écart',
      niveau_risque: e.niveau_risque,
      statut: e.statut,
      ref_reglementaire: e.ref_reglementaire,
      pac: Boolean(e.pac),
      delai_pac: e.delai_pac || undefined,
    }))

    const contexteEvenements = evenementsRecents.map(ev => ({
      date: ev.date,
      type: ev.type,
      gravite: ev.gravite,
      description: ev.description || '',
    }))

    const fiche: FicheBriefing = {
      reference: normaliserReferenceBriefing(json.reference, planning?.id),
      type_mission: json.type_mission || planning?.type?.replace(/_/g, ' ') || 'Surveillance',
      aerodrome: json.aerodrome || (aerodrome ? `${aerodrome.code_oaci} - ${aerodrome.nom}` : ''),
      periode: json.periode || `${planning?.date_debut ? new Date(planning.date_debut).toLocaleDateString('fr-FR') : ''} → ${planning?.date_fin ? new Date(planning.date_fin).toLocaleDateString('fr-FR') : ''}`,
      objectifs: (json.objectifs || []).filter(Boolean).slice(0, 5),
      portee: (json.portee && json.portee.length > 0 ? json.portee : (planning?.portee || [])).slice(0, 8),
      equipe: (json.equipe && json.equipe.length > 0 ? json.equipe : equipe).slice(0, 8),
      points_attention: (json.points_attention || []).filter(Boolean).slice(0, 6),
      preuves_a_verifier: (json.preuves_a_verifier || []).filter(Boolean).slice(0, 4),
      recommandations: (json.recommandations || []).filter(Boolean).slice(0, 4),
      confiance: Math.max(0, Math.min(100, Math.round(json.confiance ?? 55))),
      genere_le: new Date().toISOString(),
      synthese: json.synthese?.trim() || undefined,
      contexte_profil: contexteProfil,
      contexte_historique: contexteHistorique,
      contexte_ecarts: contexteEcarts,
      contexte_evenements: contexteEvenements,
    }

    this.briefingCache.set(cacheKey, fiche)
    return fiche
  }

  // ============================================================
  // GÉNÉRATION SGS PAOE — Questions, Directives, Guides
  // ============================================================

  async generateSGSQuestions(params: {
    aerodromeType: 'international' | 'national'
    maturiteInitiale?: number
    composanteId: 1 | 2 | 3 | 4 | 5
    elementId: string
    elementLabel: string
    existingQuestions?: { ref: string; texte: string }[]
    documentsActifs?: KitDocument[]
  }): Promise<{
    questions: { ref: string; texte: string; sourceReglementaire: string }[]
    directives: { present: string[]; approprie: string[]; operationnel: string[]; efficace: string[] }
    guideEtapes: { etape: number; titre: string; actions: string[] }[]
    justification: string
  }> {
    const { inspecteurVirtuel } = await import('@/lib/ia/agents/inspecteurVirtuelAgent')
    return inspecteurVirtuel.generateSGSEvaluation(params)
  }

  /**
   * Génère les questions SGS pour TOUTES les composantes et éléments
   * Utile pour la première initialisation ou mise à jour réglementaire majeure
   */
  async generateFullSGSChecklist(params: {
    aerodromeType: 'international' | 'national'
    maturiteInitiale?: number
    documentsActifs?: KitDocument[]
  }): Promise<{
    composantes: {
      id: number
      label: string
      elements: {
        id: string
        label: string
        questions: { ref: string; texte: string; sourceReglementaire: string }[]
        directives: { present: string[]; approprie: string[]; operationnel: string[]; efficace: string[] }
        guideEtapes: { etape: number; titre: string; actions: string[] }[]
      }[]
    }[]
    generatedAt: string
    documentsUtilises: string[]
  }> {
    const { aerodromeType, maturiteInitiale, documentsActifs } = params

    const composantesDef = [
      { id: 1, label: 'Politique & objectifs de sécurité', elements: [
        { id: '1.1', label: 'Politique sécurité' },
        { id: '1.2', label: 'Objectifs sécurité' },
        { id: '1.3', label: 'Responsabilités SGS' },
        { id: '1.4', label: 'Plan de réponse urgences' },
        { id: '1.5', label: 'Engagement direction' },
      ]},
      { id: 2, label: 'Gestion des risques', elements: [
        { id: '2.1', label: 'Identification dangers' },
        { id: '2.2', label: 'Analyse risques' },
        { id: '2.3', label: 'Mesures atténuation' },
        { id: '2.4', label: 'Gestion du changement' },
        { id: '2.5', label: 'Revue périodique' },
      ]},
      { id: 3, label: 'Assurance sécurité', elements: [
        { id: '3.1', label: 'Monitoring performances' },
        { id: '3.2', label: 'Audits internes' },
        { id: '3.3', label: 'Vérification post-changement' },
        { id: '3.4', label: 'Amélioration continue' },
        { id: '3.5', label: 'Reporting sécurité' },
      ]},
      { id: 4, label: 'Promotion sécurité', elements: [
        { id: '4.1', label: 'Formation' },
        { id: '4.2', label: 'Communication' },
        { id: '4.3', label: 'Culture reporting' },
        { id: '4.4', label: 'Retours d\'expérience' },
        { id: '4.5', label: 'Sensibilisation' },
      ]},
      { id: 5, label: 'Gestion des interfaces', elements: [
        { id: '5.1', label: 'Documentation des interfaces' },
        { id: '5.2', label: 'Coordinations' },
      ]},
    ]

    const result: { composantes: any[]; generatedAt: string; documentsUtilises: string[] } = {
      composantes: [],
      generatedAt: new Date().toISOString(),
      documentsUtilises: documentsActifs?.map(d => d.nom) || [],
    }

    for (const comp of composantesDef) {
      const compResult: { id: number; label: string; elements: any[] } = {
        id: comp.id,
        label: comp.label,
        elements: [],
      }

      for (const elem of comp.elements) {
        try {
          const elemResult = await this.generateSGSQuestions({
            aerodromeType,
            maturiteInitiale,
            composanteId: comp.id as 1 | 2 | 3 | 4 | 5,
            elementId: elem.id,
            elementLabel: elem.label,
            documentsActifs,
          })

          compResult.elements.push({
            id: elem.id,
            label: elem.label,
            questions: elemResult.questions,
            directives: elemResult.directives,
            guideEtapes: elemResult.guideEtapes,
          })
        } catch (err) {
          console.error(`[KitDocAgent] Erreur génération SGS ${elem.id}:`, err)
        }
      }

      if (compResult.elements.length > 0) {
        result.composantes.push(compResult)
      }
    }

    return result
  }

  /**
   * Compare une checklist SGS existante avec une nouvelle génération IA
   * Détecte: nouvelles questions, questions obsolètes, questions modifiées
   */
  compareSGSChecklists(
    existing: { ref: string; texte: string }[],
    generated: { ref: string; texte: string; sourceReglementaire: string }[]
  ): {
    nouvelles: { ref: string; texte: string; sourceReglementaire: string }[]
    obsoletees: { ref: string; texte: string }[]
    modifiees: { ref: string; ancienTexte: string; nouveauTexte: string }[]
    inchangees: { ref: string; texte: string }[]
  } {
    const existingMap = new Map(existing.map(q => [q.ref, q]))
    const generatedMap = new Map(generated.map(q => [q.ref, q]))

    const nouvelles: { ref: string; texte: string; sourceReglementaire: string }[] = []
    const obsoletees: { ref: string; texte: string }[] = []
    const modifiees: { ref: string; ancienTexte: string; nouveauTexte: string }[] = []
    const inchangees: { ref: string; texte: string }[] = []

    for (const [ref, q] of generatedMap) {
      const existingQ = existingMap.get(ref)
      if (!existingQ) {
        nouvelles.push(q)
      } else if (existingQ.texte !== q.texte) {
        modifiees.push({ ref, ancienTexte: existingQ.texte, nouveauTexte: q.texte })
      } else {
        inchangees.push({ ref, texte: q.texte })
      }
    }

    for (const [ref, q] of existingMap) {
      if (!generatedMap.has(ref)) {
        obsoletees.push(q)
      }
    }

    return { nouvelles, obsoletees, modifiees, inchangees }
  }

  // ──────────────────────────────────────────────────────────
  // MÉTHODES DE GÉNÉRATION PAR DOCUMENTS RÉGLEMENTAIRES
  // ──────────────────────────────────────────────────────────

  /**
   * Extrait le texte d'un document PDF via pdfjs-dist et le stocke sur le document.
   * Ne fait rien si le texte a déjà été extrait (sauf si force=true).
   */
  /**
   * Remplit les extraits citables (§) d'un document depuis son texte extrait
   * (chapitres détectés) — sans LLM, en une écriture. Ne touche jamais aux
   * extraits existants (manuels). Retourne true si des extraits ont été créés.
   * C'est le chaînon manquant : analyzeDocument générait des extraits sans
   * jamais les persister, et l'enrichissement IA lisait un résumé vide.
   */
  async synchroniserExtraits(docId: string, force = false): Promise<boolean> {
    let store = useAppStore.getState()
    let doc = store.kitDocuments.find(d => d.id === docId)
    if (!doc) return false
    if (doc.contenu_complet === undefined) {
      await store.ensureKitDocumentContents(docId)
      store = useAppStore.getState()
      doc = store.kitDocuments.find(d => d.id === docId) || doc
    }
    const texte = doc.contenu_complet || ''
    if (texte.trim().length < 200) return false
    const empreinte = empreinteContenu(texte)
    const empreintePerimee = !!doc.extraits_empreinte && doc.extraits_empreinte !== empreinte
    if (!force && !empreintePerimee && !besoinRegenererExtraits(doc)) return false
    const { extraitsDepuisChapitres } = await import('@/lib/ia/rag/reglementaireRag')
    const { decouperChapitres } = await import('@/lib/services/pdfExtractor')
    // 20 extraits max : couvre tous les chapitres du RAS 14 Vol. I (10 + préambule)
    // sans tronquer le dernier chapitre comme le faisait l'ancien plafond de 10.
    const nouveaux = extraitsDepuisChapitres(doc, decouperChapitres(texte), 20)
    if (nouveaux.length === 0) return false
    const existants = doc.extraits || []
    // Préserver les extraits manuels ; ne remplacer que les extraits système.
    const manuels = existants.filter(e => !estExtraitSysteme(e, doc.id))
    const fusion = force || empreintePerimee || nouveaux.length > existants.length
      ? [...manuels, ...nouveaux]
      : nouveaux.length > manuels.length
        ? [...manuels, ...nouveaux]
        : existants
    if (fusion === existants && doc.extraits_empreinte === empreinte) return false
    await store.updateKitDocument(docId, {
      extraits: fusion,
      extraits_empreinte: empreinte,
    } as never)
    console.log(`[KitDocAgent] Extraits générés pour "${doc.nom}" : ${nouveaux.length} § citables (${manuels.length} manuel(s) préservé(s)).`)
    return true
  }

  async extraireTexteDocument(docId: string, force = false): Promise<void> {
    let store = useAppStore.getState()
    let doc = store.kitDocuments.find(d => d.id === docId)
    if (!doc) return
    // Hydrater le texte déjà extrait en base avant de décider d'extraire :
    // `undefined` signifie « non chargé », pas « document sans texte ».
    if (doc.contenu_complet === undefined) {
      await store.ensureKitDocumentContents(docId)
      store = useAppStore.getState()
      doc = store.kitDocuments.find(d => d.id === docId) || doc
    }

    const fichierUrl = doc.fichier_url
    if (!fichierUrl) {
      console.warn(`[KitDocAgent] Aucun fichier_url pour "${doc.nom}" (id=${docId}) — extraction PDF impossible`)
      return
    }

    // Décision de ré-extraction (Phase 0) : on ne se fie plus au seul numéro de
    // version. Un fichier remplacé sous la même URL est détecté par empreinte
    // HEAD (taille + last-modified), avec repli URL+taille si HEAD indisponible.
    const fpHead = await empreinteFichierDistant(fichierUrl)
    const fpFallback = empreinteFichier({ url: fichierUrl, taille: doc.fichier_taille })
    const fpMesuree = fpHead ?? fpFallback
    const fichierChange = fpHead
      ? !doc.fichier_empreinte || doc.fichier_empreinte !== fpHead
      : !doc.fichier_empreinte
    const versionAbsenteOuChangee = !doc.texte_extrait_version || doc.texte_extrait_version !== doc.version
    const extractionAbsente = !(doc.contenu_complet || '').trim() || !doc.extraction_empreinte
    if (!force && !extractionAbsente && !versionAbsenteOuChangee && !fichierChange) return

    const texteAvant = doc.contenu_complet || ''
    const ancienneEmpreinte = doc.extraction_empreinte || (texteAvant ? empreinteContenu(texteAvant) : '')

    try {
      console.log(`[KitDocAgent] Extraction document: "${doc.nom}" url=${fichierUrl.substring(0, 100)}...`)
      const nomFichier = doc.fichier_nom || ''
      let nouveauTexte = ''
      // Word/Excel/PowerPoint modernes : extraction locale instantanée (ZIP+XML),
      // jamais de vision dessus. Vieux .doc/.xls/.ppt : refusé avec consigne.
      if (/\.(docx|xlsx|pptx)$/i.test(nomFichier)) {
        const { extractTextFromOffice } = await import('@/lib/services/officeExtractor')
        const rep = await fetch(fichierUrl)
        if (!rep.ok) throw new Error(`Document inaccessible (HTTP ${rep.status}).`)
        const office = await extractTextFromOffice(await rep.arrayBuffer(), nomFichier)
        console.log(`[KitDocAgent] Extraction Office: ${doc.nom} — ${office.texte.length} caractères (${office.format})`)
        nouveauTexte = office.texte
      } else {
        const result = await extractTextFromPDF(fichierUrl)
        console.log(`[KitDocAgent] Extraction OK: ${doc.nom} — ${result.texte_complet.length} caractères, ${result.nb_pages} pages, ${result.chapitres.length} chapitres`)
        nouveauTexte = result.texte_complet
      }
      const nouvelleEmpreinte = empreinteContenu(nouveauTexte)
      const contenuChange = !!ancienneEmpreinte && nouvelleEmpreinte !== ancienneEmpreinte
      const payload: Partial<KitDocument> = {
        contenu_complet: nouveauTexte,
        texte_extrait_le: new Date().toISOString(),
        texte_extrait_version: doc.version,
        fichier_empreinte: fpMesuree,
        extraction_empreinte: nouvelleEmpreinte,
      }
      if (contenuChange) {
        // Le contenu a réellement changé : les items générés et extraits
        // système dérivés de l'ancien texte sont périmés.
        payload.items_generes = []
        payload.items_generes_le = undefined
        payload.items_generes_version = doc.version
        payload.items_generes_empreinte = undefined
        payload.extraits_empreinte = undefined
      }
      await store.updateKitDocument(docId, payload)
      // Chaînon extraits : le texte frais devient des § citables persistés
      // (remplacement des extraits système périmés, manuels préservés).
      try { await this.synchroniserExtraits(docId, contenuChange) } catch { /* RAG inchangé si échec */ }
    } catch (err) {
      console.error(`[KitDocAgent] Erreur extraction document ${doc.nom}:`, err)
    }
  }

  /**
   * OCR vision INTÉGRAL d'un PDF scanné, par tranches de 5 pages avec reprise
   * (marqueurs « --- Page N --- » → on continue où on s'était arrêté).
   * Réservé aux passes de fond (cours du soir) : JAMAIS dans le chemin de
   * génération des checklists (trop lent sur CPU). Borné par maxPages par
   * appel, persiste après chaque tranche (coupure = reprise, pas de perte).
   */
  async ocrVisionIntegral(docId: string, opts?: { maxPages?: number; onEtape?: (m: string) => void }): Promise<{ pagesLues: number; nbPages: number; termine: boolean }> {
    const vide = { pagesLues: 0, nbPages: 0, termine: true }
    let store = useAppStore.getState()
    let premier = store.kitDocuments.find(d => d.id === docId)
    if (!premier?.fichier_url) return vide
    if (!/\.pdf$/i.test(premier.fichier_nom || '')) return vide
    if (premier.contenu_complet === undefined) {
      await store.ensureKitDocumentContents(docId)
      store = useAppStore.getState()
      premier = store.kitDocuments.find(d => d.id === docId) || premier
    }
    const { rendrePagesPng, dernierePageLue } = await import('@/lib/services/pdfExtractor')
    // Plafond haut (200 pages ≈ gros RAS scanné en une passe) : la persistance
    // par tranche + la reprise sur marqueurs rendent les gros volumes sûrs.
    const maxPages = Math.min(200, Math.max(1, opts?.maxPages ?? 50))
    const dire = opts?.onEtape ?? (() => {})
    const PAQUET = 5
    let page = dernierePageLue(premier.contenu_complet || '') + 1
    let lues = 0
    let total = 0
    try {
      while (lues < maxPages) {
        const paquet = await rendrePagesPng(premier.fichier_url, Math.min(PAQUET, maxPages - lues), page)
        total = paquet.nb_pages
        if (page > total || paquet.images.length === 0) break
        dire(`Lecture visuelle : ${premier.nom} — pages ${page} à ${page + paquet.images.length - 1}…`)
        const res = await authFetch('/api/ia/lire-document', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ nom: premier.fichier_nom || premier.nom, images: paquet.images }),
        })
        const data = await res.json().catch(() => ({}))
        if (!res.ok || typeof data.texte !== 'string' || data.texte.trim().length <= 50) break
        // La route numérote 1..N par appel : on renumérote en pages absolues.
        let n = 0
        const absolu = data.texte.replace(/---\s*Page\s+(\d+)\s*---/gi, () => `--- Page ${page + (n++)} ---`)
        const actuel = useAppStore.getState().kitDocuments.find(d => d.id === docId)
        if (!actuel) break
        const base = (actuel.contenu_complet || '').trim()
        const contenuOcr = base ? `${base}\n\n${absolu}` : absolu
        await store.updateKitDocument(docId, {
          contenu_complet: contenuOcr,
          texte_extrait_le: new Date().toISOString(),
          texte_extrait_version: actuel.version,
          extraction_empreinte: empreinteContenu(contenuOcr),
        })
        lues += paquet.images.length
        page += paquet.images.length
      }
    } catch (err) {
      console.warn(`[KitDocAgent] OCR vision interrompu pour "${premier.nom}" :`, (err as Error)?.message)
    }
    const fait = useAppStore.getState().kitDocuments.find(d => d.id === docId)?.contenu_complet || ''
    const derniere = dernierePageLue(fait)
    // Chaînon extraits : le texte OCR devient des § citables persistés.
    try { await this.synchroniserExtraits(docId) } catch { /* RAG inchangé si échec */ }
    return { pagesLues: lues, nbPages: total, termine: total > 0 && derniere >= total }
  }

  /**
   * Nettoie un sous-domaine renvoyé par l'IA : supprime le préfixe slug/code
   * Ex: "OLS_surfaces_de_limitation_d_obstacles_surface_conique  Surfaces..." → "Surfaces de limitation d'obstacles - Surface conique"
   */
  private cleanSousDomaine(sd: string | undefined): string | undefined {
    if (!sd) return undefined
    // Supprime préfixe slug "RA_plan_d_urgence  " ou "OLS_surfaces_  " → garde le label après
    let cleaned = sd.replace(/^[A-Z]{2,4}_[a-z_]+(?:\s+|[_-]{2,})/, '')
    // Si encore un code domaine _ au début
    cleaned = cleaned.replace(/^[A-Z]{2,4}_/, '')
    return cleaned.trim() || sd
  }

  /**
   * Extrait le code de référence en tête d'une question extraite.
   * Ex : "IT1.1.1 — Vérifier que la piste…" → { reference: "IT1.1.1", question: "Vérifier que la piste…" }
   * Pattern : 1-5 lettres suivies de 2 à 5 groupes de chiffres séparés par des points (IT1.1.1, SOP1.4.11.1…)
   * Si aucun code n'est détecté, retourne la question inchangée.
   */
  private extraireReferenceQuestion(texte: string | undefined): { reference?: string; question: string } {
    if (!texte || !texte.trim()) return { question: texte || '' }
    const t = texte.trim()
    const m = t.match(/^([A-Za-z]{1,5}\d+(?:\.\d+){1,4})(?:[\s.,:;)\-–—]+\s*(.*))$/)
    if (m && m[1] && m[2] && m[2].trim()) {
      return { reference: m[1], question: m[2].trim() }
    }
    return { question: t }
  }

  /**
   * @deprecated La baseline des checklists provient des templates Word ANACIM importés.
   *             Cette méthode génère encore des items via IA comme fallback.
   *             Sera supprimée après migration vers checklist_templates.
   */
  async genererItemsPourDocument(docId: string, domainesCibles?: string[], type_entite: 'aerodrome' | 'helistation' | 'mixte' | 'tous' = 'aerodrome', aerodromeId?: string): Promise<KitChecklistItemGenere[]> {
    let store = useAppStore.getState()
    let doc = store.kitDocuments.find(d => d.id === docId)
    if (!doc) return []

    if (doc.contenu_complet === undefined) {
      await store.ensureKitDocumentContents(docId)
      store = useAppStore.getState()
      doc = store.kitDocuments.find(d => d.id === docId) || doc
    }
    if (!doc.contenu_complet) {
      await this.extraireTexteDocument(docId)
    }

    const docMaj = useAppStore.getState().kitDocuments.find(d => d.id === docId) || doc
    let stored = docMaj.items_generes || []

    // Invalidation automatique si la version OU le contenu réel du document a changé
    const empreinteActuelle = docMaj.contenu_complet ? empreinteContenu(docMaj.contenu_complet) : ''
    const versionChanged = !!docMaj.items_generes_version && docMaj.items_generes_version !== docMaj.version
    const contenuChanged = !!docMaj.items_generes_empreinte
      && !!empreinteActuelle
      && docMaj.items_generes_empreinte !== empreinteActuelle
    if (versionChanged || contenuChanged) {
      console.log(`[KitDocAgent] ${contenuChanged ? 'Contenu' : 'Version'} changé pour ${docMaj.nom}${versionChanged ? ` (${docMaj.items_generes_version} → ${docMaj.version})` : ''}, cache invalidé`)
      stored = []
    }

    // Invalidation si items trop peu nombreux pour couvrir tous les chapitres
    if (!versionChanged && !contenuChanged && stored.length > 0) {
      const ITEMS_PER_CHAPTER = 3
      const storedDomainCounts = new Map<string, number>()
      stored.forEach(i => storedDomainCounts.set(i.domaine, (storedDomainCounts.get(i.domaine) || 0) + 1))
      const domainesInsuffisants = [...storedDomainCounts.entries()]
        .filter(([domaine, count]) => {
          const mapping = getMappingForDomaine(domaine, 'aerodrome')
          if (!mapping) return count < 4
          const chapitresAttendus = new Set<string>()
          mapping.sources.forEach(s => {
            const chaps = Array.isArray(s.chapitre) ? s.chapitre : s.chapitre ? [s.chapitre] : []
            chaps.forEach(c => chapitresAttendus.add(c))
          })
          if (chapitresAttendus.size === 0) return count < 4
          const minAttendu = chapitresAttendus.size * ITEMS_PER_CHAPTER
          console.log(`[KitDocAgent] ${domaine}: ${count} items pour ${chapitresAttendus.size} chapitres (min attendu: ${minAttendu})`)
          return count < minAttendu
        })
        .map(([d]) => d)
      if (domainesInsuffisants.length > 0) {
        console.log(`[KitDocAgent] Items insuffisants pour ${docMaj.nom}: ${domainesInsuffisants.join(',')} — régénération forcée`)
        stored = stored.filter(i => !domainesInsuffisants.includes(i.domaine))
      }
    }

    const storedDomaines = new Set(stored.map(i => i.domaine))
    const domainesAGenerer = domainesCibles
      ? domainesCibles.filter(d => !storedDomaines.has(d))
      : docMaj.domaines.filter(d => !storedDomaines.has(d))

    console.log(`[genererItemsPourDocument] ${docMaj.nom}: domainesCibles=${domainesCibles?.join(',')} domainesAGenerer=${domainesAGenerer.join(',')} stored=${stored.length} items texte=${(docMaj.contenu_complet || '').length}chars aerodromeId=${aerodromeId || 'none'}`)

    if (domainesAGenerer.length === 0) {
      return stored.filter(i => !domainesCibles || domainesCibles.includes(i.domaine))
    }

    // Si un contexte d'aérodrome est fourni, déléguer à AERORISQ pour la génération
    if (aerodromeId) {
      console.log(`[genererItemsPourDocument] Délégation à AERORISQ pour aérodrome ${aerodromeId}`)
      if (!riskAgent.isReady()) await riskAgent.init({})
      const tousItems: KitChecklistItemGenere[] = [...stored]
      for (const domaine of domainesAGenerer) {
        const itemsAerorisq = await riskAgent.generateChecklistItems({
          docId: doc.id,
          domaine,
          type_entite,
          aerodromeId,
        })
        tousItems.push(...itemsAerorisq)
      }
      return tousItems
    }

    const texte = docMaj.contenu_complet || ''
    if (texte.length < 50) return stored

    // P2 — la boucle formulation se referme : les champs que les inspecteurs
    // recorrigent le plus deviennent une exigence du prompt de génération.
    let consigneRetouches = ''
    try {
      consigneRetouches = formulerConsigneRetouches(getTextDeltaStats().top_fields)
    } catch { /* mémoire indisponible : génération standard */ }

    const chapitres = decouperChapitres(texte)
    const nouveauxItems: KitChecklistItemGenere[] = []

    for (const domaine of domainesAGenerer) {
      // 1. Essaye le mapping structuré (numéros de chapitres exacts par domaine)
      const mapping = filtrerChapitresParMapping(chapitres, domaine, type_entite)
      // 2. Complète avec les mots-clés pour attraper le contenu non-chapitré
      const chapitresKeywords = filtrerChapitresParDomaine(chapitres, domaine, type_entite)
      // 3. Fusion : mapping en priorité, ajoute les mots-clés non déjà présents
      const seen = new Set(mapping.textes)
      const chapitresPertinents = [...mapping.textes, ...chapitresKeywords.filter(c => !seen.has(c))]

      let sourcesInfo = ''
      if (mapping.textes.length > 0) {
        sourcesInfo = `Chapitres ${mapping.numerosTrouves.join(', ')} du document ${docMaj.reference_base || docMaj.nom}`
        console.log(`[genererItemsPourDocument] ${domaine}: mapping=${mapping.numerosTrouves.length} keywords=${chapitresKeywords.length} fusion=${chapitresPertinents.length}`)
      } else {
        console.log(`[genererItemsPourDocument] ${domaine}: keywords → ${chapitresPertinents.length} chapitres trouvés`)
      }

      // Textes à parcourir : chapitres pertinents si le mapping/keywords en a
      // trouvé. Sinon, on sélectionne des extraits répartis sur TOUT le
      // document (au lieu des 8000 premiers caractères).
      const lotsTexte = chapitresPertinents.length > 0
        ? decouperEnLots(chapitresPertinents.join('\n\n'), 12000)
        : (() => {
            const lotsDoc = decouperEnLots(texte, 12000)
            const sel = selectionnerLotsPertinents(lotsDoc, domaine, 12000)
            return sel.texte.trim()
              ? [{ index: 0, texte: sel.texte, debut: 0, fin: sel.texte.length }]
              : []
          })()
      if (lotsTexte.length === 0) continue

      const indicationSources = sourcesInfo ? `\nSources identifiées: ${sourcesInfo}` : ''
      const origine = chapitresPertinents.length > 0
        ? 'chapitres pertinents'
        : `extraits répartis sur tout le document — aucun chapitre spécifique au domaine ${domaine} n'a été détecté`

      const clesVues = new Set(
        nouveauxItems.filter(i => i.domaine === domaine).map(i => cleItemGenere(i.point_verification)),
      )
      let compteurDomaine = nouveauxItems.filter(i => i.domaine === domaine).length

      // On parcourt TOUS les lots : plus aucune partie du document n'est ignorée.
      for (const lot of lotsTexte) {
        const position = lotsTexte.length > 1 ? ` (partie ${lot.index + 1}/${lotsTexte.length})` : ''
        const aiResult = await aiClient.callJSON<{ items: any[] }>(
          { tache: 'generation_contenu', agentId: 'inspecteur',
            systemPrompt: GENERER_ITEMS_CHECKLIST_PROMPT,
            userMessage: `Document: "${docMaj.nom}" (${docMaj.reference_base || ''})
Domaine cible: ${domaine}${indicationSources}

Texte réglementaire (${origine}${position}) :
${lot.texte}

Génère les items de checklist standard pour le domaine ${domaine}.
Parcours tout le texte fourni article par article, et crée un item distinct pour chaque exigence réglementaire vérifiable.
${consigneRetouches}

Format attendu (génère autant d'items que d'exigences distinctes dans le texte) :
{
  "items": [
    {
      "numero": "01",
      "reference_reglementaire": "réf. précise",
      "sous_domaine": "Pistes",
      "point_verification": "question claire ?",
      "directive_preuve": "guide détaillé étape par étape",
      "directive_sa": "critère objectif satisfaisant",
      "directive_ns": "critère objectif non satisfaisant",
      "directive_nv": "quand impossible",
      "directive_na": "quand non applicable",
      "type_entite_cible": "aerodrome|helistation|tous"
    }
  ]
}`,
            temperature: 0.15,
            maxTokens: 8192,
            responseFormat: 'json_object',
          },
          { items: [] }
        )

        for (const item of aiResult.items || []) {
          const { reference, question } = this.extraireReferenceQuestion(item.point_verification)
          const pointVerification = question || `Vérification ${domaine} — ${docMaj.nom}`
          const cle = cleItemGenere(pointVerification)
          if (clesVues.has(cle)) continue
          clesVues.add(cle)
          compteurDomaine++
          const refBase = item.reference_reglementaire || `${docMaj.reference_base || 'RAS 14 I'}`
          nouveauxItems.push({
            id: `${docId}_${domaine}_${String(compteurDomaine).padStart(2, '0')}`,
            numero: reference || item.numero || `${String(compteurDomaine).padStart(2, '0')}`,
            reference_reglementaire: reference ? `${reference} — ${refBase}` : refBase,
            point_verification: pointVerification,
            directive_preuve: Array.isArray(item.directive_preuve) ? item.directive_preuve.join('\n') : (typeof item.directive_preuve === 'string' ? item.directive_preuve : item.guide_etapes || ''),
            directive_sa: item.directive_sa,
            directive_ns: item.directive_ns,
            directive_nv: item.directive_nv,
            directive_na: item.directive_na,
            domaine,
            sous_domaine: this.cleanSousDomaine(item.sous_domaine),
            type_entite_cible: item.type_entite_cible || 'tous',
            source_document_id: docId,
          })
        }
      }
    }

    const tousItems = [...stored, ...nouveauxItems]
    console.log(`[genererItemsPourDocument] ${docMaj.nom}: généré ${nouveauxItems.length} items pour domaines ${domainesAGenerer.join(',')} — total ${tousItems.length}`)
    // Auto-contrôle qualité des NOUVEAUX items (journalisé, jamais bloquant,
    // jamais de suppression silencieuse) : doublons, sans réf, directives.
    try {
      const auto = [
        ...controlerDirectivesItems(nouveauxItems),
        ...veillerQuestionsChecklist(nouveauxItems.map(i => ({
          id: i.id, ref: i.reference_reglementaire, texte: i.point_verification,
        }))),
      ]
      if (auto.length > 0) {
        console.warn(`[genererItemsPourDocument] auto-contrôle ${docMaj.nom}: ${auto.length} remarque(s) — ${auto.slice(0, 3).map(a => a.titre).join(' ; ')}`)
      }
    } catch { /* auto-contrôle indisponible : items conservés tels quels */ }
    store.updateKitDocument(docId, {
      items_generes: tousItems,
      items_generes_le: new Date().toISOString(),
      items_generes_version: docMaj.version,
      items_generes_empreinte: empreinteContenu(docMaj.contenu_complet || ''),
    })

    return tousItems.filter(i => !domainesCibles || domainesCibles.includes(i.domaine))
  }

  /**
   * Génère les items de checklist pour une portée donnée à partir des documents disponibles.
   * Parcourt chaque domaine de la portée, trouve les documents pertinents via le mapping,
   * génère les items par IA (ou utilise le cache), et retourne une checklist structurée.
   */
  async genererChecklistDepuisPortee(options: {
    portee: string[]
    type_entite: 'aerodrome' | 'helistation' | 'mixte' | 'tous'
    type_surveillance: TypeSurveillanceKit
    force?: boolean
    entite_id?: string
  }): Promise<void> {
    const { portee, type_entite, type_surveillance, force, entite_id } = options
    // La génération de checklist a besoin du texte intégral des documents.
    await useAppStore.getState().ensureKitDocumentContents()
    const store = useAppStore.getState()
    const docs = (store.kitDocuments || []).filter(d =>
      d.etat === 'a_jour' || d.etat === 'en_revision'
    )

    for (const domaine of portee) {
      console.log(`[genererChecklistDepuisPortee] Traitement domaine "${domaine}"...`)
      if (domaine === 'SGS') {
        // SGS : générer le template d'évaluation PAOE (questions + directives + guide)
        if (type_surveillance !== 'maintien') {
          await this.genererSGSTemplate({
            aerodromeType: type_entite === 'helistation' ? 'national' : 'national',
            aerodromeId: entite_id,
          })
        }
        continue
      }

      const sources = getSourcesForDomaine(domaine, type_entite)
      if (sources.length === 0) continue

      const docsPertinents = docs.filter(d =>
        d.domaines.includes(domaine) || sources.some(s =>
          s.ref_pattern.test(`${d.reference_base || ''} ${d.nom || ''}`)
        )
      )

      // Fallback : si aucun document ne matche le domaine via domaines[] ou ref_pattern,
      // utiliser les documents qui ont du texte extrait plutôt que de laisser le domaine vide
      const docsAEssayer = docsPertinents.length > 0
        ? docsPertinents
        : docs.filter(d => d.contenu_complet && d.contenu_complet.length > 50).slice(0, 2)

      console.log(`[genererChecklistDepuisPortee] ${domaine}: ${docsPertinents.length} docs pertinents, ${docsAEssayer.length} à essayer`)

      for (const doc of docsAEssayer) {
        if (force) {
          store.updateKitDocument(doc.id, { items_generes: [] })
        }
        await this.genererItemsPourDocument(doc.id, [domaine], type_entite, entite_id)
      }
    }
  }

  /**
   * @deprecated Remplacé par l'import des templates SGS ANACIM (PAOE).
   *             Conservé comme fallback pour les aérodromes sans template importé.
   */
  async genererSGSTemplate(params: {
    aerodromeType: 'international' | 'national'
    aerodromeId?: string
    force?: boolean
  }): Promise<void> {
    const store = useAppStore.getState()
    const aerodromes = params.aerodromeId
      ? store.aerodromes.filter(a => a.id === params.aerodromeId)
      : store.aerodromes
    if (aerodromes.length === 0) return

    const MIN_QUESTIONS_PER_ELEMENT = 4

    for (const aerodrome of aerodromes) {
      const existing = aerodrome.sgs_checklist_template
      const versionChanged = aerodrome.sgs_checklist_template_version && aerodrome.sgs_checklist_template_version !== aerodrome.maturite_sgs.toString()
      if (!params.force && existing && Object.keys(existing).length > 0) {
        // Vérifier que chaque élément a assez de questions
        const elementsInsuffisants = Object.entries(existing)
          .filter(([, v]: [string, any]) => !v.questions || v.questions.length < MIN_QUESTIONS_PER_ELEMENT)
        if (!versionChanged && elementsInsuffisants.length === 0) continue
        if (elementsInsuffisants.length > 0) {
          console.log(`[KitDocAgent] Template SGS insuffisant pour ${aerodrome.nom || aerodrome.id}: ${elementsInsuffisants.length} élément(s) < ${MIN_QUESTIONS_PER_ELEMENT} questions`)
        }
      }

      const result = await this.generateFullSGSChecklist({
        aerodromeType: params.aerodromeType,
        maturiteInitiale: aerodrome.maturite_sgs,
        documentsActifs: store.kitDocuments?.filter(d => d.etat === 'a_jour' && d.domaines.includes('SGS')) || [],
      })

      const template: Record<string, any> = {}
      for (const comp of result.composantes) {
        for (const elem of comp.elements) {
          template[elem.id] = {
            questions: elem.questions,
            directives: elem.directives,
            guideEtapes: elem.guideEtapes,
          }
        }
      }

      store.updateAerodrome(aerodrome.id, { sgs_checklist_template: template as any, sgs_checklist_template_version: aerodrome.maturite_sgs.toString() })
    }
  }
}

export const kitDocAgent = new KitDocAgent()
