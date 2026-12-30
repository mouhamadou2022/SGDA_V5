// lib/temporaliteSynthese.ts
// Lot 3 — Échéancier et pilotage de la temporalité réglementaire.
//
// Module pur et générique : à partir des documents du Kit, construit une
// synthèse lisible des bascules/échéances réglementaires (regroupement des
// fenêtres adjacentes en « bascule », ex. version historique → version
// suivante) et mesure l'impact sur les templates de checklists à une date
// de référence (statuts, alertes, exemples d'items concernés).
// Aucun numéro d'amendement ni de chapitre n'est codé en dur.

import type { KitDocument } from './store'
import {
  flattenHierarchyItems,
  type DomaineChecklist,
} from './store/checklistSlice'
import {
  annoterItemTemporal,
  cleDocumentDepuisDocument,
  indexTemporelDepuisDocuments,
  formaterIdentifiantEntree,
  type AlerteTemporalite,
  type EntreeTemporelle,
  type IndexTemporalChecklist,
  type TypePorteeTemporelle,
} from './checklistTemporalite'
import {
  normaliserDateReference,
  type StatutTemporal,
} from './temporaliteReglementaire'

export type TypeTransitionTemporelle = 'bascule' | 'debut' | 'fin'
export type StatutTransitionTemporelle = 'passee' | 'aujourdhui' | 'a_venir'

export interface DispositionResume {
  type: TypePorteeTemporelle
  identifiant: string
  libelle: string
}

export interface GroupeDispositions {
  /** Entrées structurelles (chapitre, titre, appendice, supplément…). */
  principaux: DispositionResume[]
  /** Paragraphes cités (dédupliqués), triés. */
  paragraphes: string[]
  /** Nombre total de dispositions distinctes du groupe. */
  total: number
}

export interface TransitionReglementaire {
  cle: string
  document: string
  documentNom: string
  /** Date d'effet de la transition (début de la nouvelle version ou fin). */
  date: string
  /** Date de fin de la version sortante (pour une bascule). */
  dateFinSortante?: string
  type: TypeTransitionTemporelle
  statut: StatutTransitionTemporelle
  /** Positif = dans le futur, 0 = aujourd'hui, négatif = passé. */
  joursRestants: number
  echeanceProche: boolean
  sortants: GroupeDispositions
  entrants: GroupeDispositions
}

export interface ItemImpactTemporal {
  templateId: string
  itemId: string
  numero: string
  reference: string
  statut: StatutTemporal
  alerte: AlerteTemporalite
  message?: string
  referenceAlternative?: string
  applicableDu?: string
  applicableAu?: string
  joursAvantEcheance?: number
}

export interface TemplateImpactTemporal {
  templateId: string
  totalItems: number
  itemsAnnotes: number
  itemsEnAlerte: number
  alertesParType: Record<AlerteTemporalite, number>
  exemplesAlertes: ItemImpactTemporal[]
}

export interface SyntheseTemporalite {
  dateReference: string
  documentsConcernes: number
  dispositionsTemporelles: number
  entreesTemporelles: number
  transitions: TransitionReglementaire[]
  prochaineEcheance?: TransitionReglementaire
  templatesAnalyses: number
  templatesImpactes: TemplateImpactTemporal[]
  totalItemsAnnotes: number
  totalItemsEnAlerte: number
  alertesParType: Record<AlerteTemporalite, number>
}

export interface OptionsSyntheseTemporalite {
  date_reference?: string | Date | null
  templates?: Record<string, DomaineChecklist[]>
  seuil_echeance_jours?: number
}

const SEUIL_ECHEANCE_DEFAUT = 180

function compteurAlertesVide(): Record<AlerteTemporalite, number> {
  return { aucune: 0, echeance_proche: 0, version_alternative: 0, non_applicable: 0 }
}

function joursEntreDates(debutIso: string, finIso: string): number {
  const a = Date.parse(`${debutIso}T00:00:00Z`)
  const b = Date.parse(`${finIso}T00:00:00Z`)
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0
  return Math.round((b - a) / 86400000)
}

function ajouterJour(iso: string, jours: number): string | null {
  const t = Date.parse(`${iso}T00:00:00Z`)
  if (!Number.isFinite(t)) return null
  return new Date(t + jours * 86400000).toISOString().slice(0, 10)
}

function pousserEntree(
  map: Map<string, EntreeTemporelle[]>,
  date: string | undefined,
  entree: EntreeTemporelle,
): void {
  if (!date) return
  const liste = map.get(date)
  if (liste) liste.push(entree)
  else map.set(date, [entree])
}

function grouperDispositions(entrees: EntreeTemporelle[]): GroupeDispositions {
  // Déduplique les entrées d'un même groupe (extrait + chunk, ou plusieurs
  // chunks portant la même disposition) en gardant de préférence la source chunk.
  const parCle = new Map<string, EntreeTemporelle>()
  for (const e of entrees) {
    const cle = `${e.type}:${e.identifiant}`
    const precedent = parCle.get(cle)
    if (!precedent || (precedent.source !== 'chunk' && e.source === 'chunk')) {
      parCle.set(cle, e)
    }
  }
  const uniques = [...parCle.values()]
  const principaux = uniques
    .filter(e => e.type !== 'paragraphe')
    .sort((a, b) => a.identifiant.localeCompare(b.identifiant, 'fr', { numeric: true }))
    .map(e => ({
      type: e.type,
      identifiant: e.identifiant,
      libelle: formaterIdentifiantEntree(e),
    }))
  const paragraphes = uniques
    .filter(e => e.type === 'paragraphe')
    .map(e => e.identifiant)
    .sort((a, b) => a.localeCompare(b, 'fr', { numeric: true }))
  return { principaux, paragraphes, total: uniques.length }
}

function groupeVide(): GroupeDispositions {
  return { principaux: [], paragraphes: [], total: 0 }
}

function statutTransition(date: string, dateRef: string): StatutTransitionTemporelle {
  if (date < dateRef) return 'passee'
  if (date === dateRef) return 'aujourdhui'
  return 'a_venir'
}

function construireTransitionsDocument(
  entreesDoc: EntreeTemporelle[],
  document: string,
  documentNom: string,
  dateRef: string,
  seuil: number,
): TransitionReglementaire[] {
  const debuts = new Map<string, EntreeTemporelle[]>()
  const fins = new Map<string, EntreeTemporelle[]>()
  for (const e of entreesDoc) {
    if (e.fenetre.applicable_du) pousserEntree(debuts, e.fenetre.applicable_du, e)
    if (e.fenetre.applicable_au) pousserEntree(fins, e.fenetre.applicable_au, e)
  }

  const creer = (
    type: TypeTransitionTemporelle,
    date: string,
    entreesSortantes: EntreeTemporelle[],
    entreesEntrantes: EntreeTemporelle[],
    dateFinSortante?: string,
  ): TransitionReglementaire => {
    const jours = joursEntreDates(dateRef, date)
    return {
      cle: `${document}|${type}|${date}|${dateFinSortante || ''}`,
      document,
      documentNom,
      date,
      ...(dateFinSortante ? { dateFinSortante } : {}),
      type,
      statut: statutTransition(date, dateRef),
      joursRestants: jours,
      echeanceProche: jours >= 0 && jours <= seuil,
      sortants: entreesSortantes.length ? grouperDispositions(entreesSortantes) : groupeVide(),
      entrants: entreesEntrantes.length ? grouperDispositions(entreesEntrantes) : groupeVide(),
    }
  }

  const transitions: TransitionReglementaire[] = []
  const debutsUtilises = new Set<string>()

  for (const finDate of [...fins.keys()].sort()) {
    const entreesFin = fins.get(finDate) || []
    const dateDebut = debuts.has(finDate)
      ? finDate
      : (() => {
          const lendemain = ajouterJour(finDate, 1)
          return lendemain && debuts.has(lendemain) ? lendemain : null
        })()

    // Une fenêtre unique [du, au] avec du === au ne forme pas une bascule avec elle-même.
    const autoPaire = dateDebut === finDate
      && entreesFin.every(e => (debuts.get(finDate) || []).includes(e))

    if (dateDebut && !autoPaire) {
      const entreesDebut = debuts.get(dateDebut) || []
      transitions.push(creer('bascule', dateDebut, entreesFin, entreesDebut, finDate))
      debutsUtilises.add(dateDebut)
    } else {
      transitions.push(creer('fin', finDate, entreesFin, []))
    }
  }

  for (const dateDebut of [...debuts.keys()].sort()) {
    if (debutsUtilises.has(dateDebut)) continue
    transitions.push(creer('debut', dateDebut, [], debuts.get(dateDebut) || []))
  }

  return transitions
}

function analyserTemplates(
  templates: Record<string, DomaineChecklist[]> | undefined,
  index: IndexTemporalChecklist,
  dateRef: string,
  seuil: number,
): { analyses: number; impacts: TemplateImpactTemporal[]; totalAnnotes: number; totalAlertes: number; alertes: Record<AlerteTemporalite, number> } {
  const impacts: TemplateImpactTemporal[] = []
  let analyses = 0
  let totalAnnotes = 0
  let totalAlertes = 0
  const alertesGlobales = compteurAlertesVide()

  for (const [templateId, hierarchie] of Object.entries(templates || {})) {
    if (!Array.isArray(hierarchie) || hierarchie.length === 0) continue
    analyses++
    const items = flattenHierarchyItems(hierarchie)
    const alertesParType = compteurAlertesVide()
    const exemplesAlertes: ItemImpactTemporal[] = []
    let itemsAnnotes = 0
    let itemsEnAlerte = 0

    for (const item of items) {
      const annote = annoterItemTemporal(
        item as unknown as Record<string, unknown>,
        index,
        dateRef,
        { seuil_echeance_jours: seuil },
      ) as Record<string, unknown>
      const statut = annote.statut_temporal as StatutTemporal | undefined
      if (!statut) continue
      itemsAnnotes++
      totalAnnotes++
      const alerte = (annote.alerte_temporalite as AlerteTemporalite | undefined) || 'aucune'
      alertesParType[alerte]++
      alertesGlobales[alerte]++
      if (alerte === 'aucune') continue
      itemsEnAlerte++
      totalAlertes++
      if (exemplesAlertes.length < 8) {
        exemplesAlertes.push({
          templateId,
          itemId: String(item.id || ''),
          numero: String(item.numero || item.id || ''),
          reference: String(item.reference_reglementaire || item.reference_ras14 || ''),
          statut,
          alerte,
          ...(typeof annote.message_temporalite === 'string' ? { message: annote.message_temporalite } : {}),
          ...(typeof annote.reference_alternative === 'string' ? { referenceAlternative: annote.reference_alternative } : {}),
          ...(typeof annote.applicable_du === 'string' ? { applicableDu: annote.applicable_du } : {}),
          ...(typeof annote.applicable_au === 'string' ? { applicableAu: annote.applicable_au } : {}),
          ...(typeof annote.jours_avant_echeance === 'number' ? { joursAvantEcheance: annote.jours_avant_echeance } : {}),
        })
      }
    }

    if (itemsAnnotes > 0) {
      impacts.push({
        templateId,
        totalItems: items.length,
        itemsAnnotes,
        itemsEnAlerte,
        alertesParType,
        exemplesAlertes,
      })
    }
  }

  impacts.sort((a, b) =>
    b.itemsEnAlerte - a.itemsEnAlerte
    || b.itemsAnnotes - a.itemsAnnotes
    || a.templateId.localeCompare(b.templateId, 'fr'),
  )

  return { analyses, impacts, totalAnnotes, totalAlertes, alertes: alertesGlobales }
}

/**
 * Construit la synthèse des échéances réglementaires et de l'impact sur les
 * templates de checklists à la date de référence (aujourd'hui par défaut).
 */
export function construireSyntheseTemporalite(
  documents: KitDocument[],
  options: OptionsSyntheseTemporalite = {},
): SyntheseTemporalite {
  const dateRef = normaliserDateReference(options.date_reference)
  const seuil = options.seuil_echeance_jours ?? SEUIL_ECHEANCE_DEFAUT
  const documentsValides = (documents || []).filter(Boolean)
  const index = indexTemporelDepuisDocuments(documentsValides)

  const nomsDocuments = new Map<string, string>()
  for (const doc of documentsValides) {
    const cle = cleDocumentDepuisDocument(doc)
    if (cle) nomsDocuments.set(cle, doc.nom || doc.reference_base || cle)
  }

  const groupesParDocument = new Map<string, EntreeTemporelle[]>()
  const dispositionsUniques = new Set<string>()
  for (const entree of index.entrees) {
    const liste = groupesParDocument.get(entree.document)
    if (liste) liste.push(entree)
    else groupesParDocument.set(entree.document, [entree])
    dispositionsUniques.add(`${entree.document}|${entree.type}|${entree.identifiant}`)
  }

  const transitions: TransitionReglementaire[] = []
  for (const [document, entrees] of groupesParDocument.entries()) {
    transitions.push(...construireTransitionsDocument(
      entrees,
      document,
      nomsDocuments.get(document) || document,
      dateRef,
      seuil,
    ))
  }
  transitions.sort((a, b) =>
    a.date.localeCompare(b.date)
    || a.documentNom.localeCompare(b.documentNom, 'fr')
    || a.cle.localeCompare(b.cle),
  )

  const prochaineEcheance = transitions.find(t => t.date >= dateRef)

  const templateResult = analyserTemplates(options.templates, index, dateRef, seuil)

  return {
    dateReference: dateRef,
    documentsConcernes: index.documents.length,
    dispositionsTemporelles: dispositionsUniques.size,
    entreesTemporelles: index.entrees.length,
    transitions,
    ...(prochaineEcheance ? { prochaineEcheance } : {}),
    templatesAnalyses: templateResult.analyses,
    templatesImpactes: templateResult.impacts,
    totalItemsAnnotes: templateResult.totalAnnotes,
    totalItemsEnAlerte: templateResult.totalAlertes,
    alertesParType: templateResult.alertes,
  }
}
