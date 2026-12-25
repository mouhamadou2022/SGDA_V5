// lib/reglementaire/misesAJour.ts
// Mises à jour réglementaires diffusées aux exploitants (Kit Références) :
// parties amendées, échéance, formation requise et suivi par aérodrome.
// Helpers purs et testables — aucune IA.

import type { ElementCritiqueUsoap } from './elementsCritiques'

export type ImpactReglementaire = 'majeur' | 'modere' | 'mineur'
export type TypeAmendement = 'ajout' | 'modification' | 'suppression'
export type StatutSuiviReglementaire = 'a_traiter' | 'lu' | 'amendements_appliques'
export type StatutFormationReglementaire = 'non_requise' | 'a_planifier' | 'planifiee' | 'realisee'

/**
 * Origine d'un amendement au sens de la procédure CARAS (5e édition, 2019) :
 * avenant/proposition OACI, proposition interne ANACIM ou industrie.
 */
export type OrigineAmendement =
  | 'oaci_amendement'
  | 'oaci_proposition'
  | 'interne'
  | 'industrie'
  | 'autre'

export const LIBELLES_ORIGINE_AMENDEMENT: Record<OrigineAmendement, string> = {
  oaci_amendement: 'Amendement OACI adopté',
  oaci_proposition: 'Proposition d’amendement OACI',
  interne: 'Proposition interne ANACIM',
  industrie: 'Proposition de l’industrie',
  autre: 'Autre source',
}

/**
 * Métadonnées de journal d'un amendement documentaire (preuve USOAP CMA).
 * Stockées dans l'entrée `__journal__` de `regulatory_updates.parties_amendees`
 * pour rester compatibles avec le schéma existant (aucune migration DB).
 */
export interface JournalAmendement {
  marqueur: 'journal_amendement_v1'
  motif: string
  origine: OrigineAmendement
  /** Rattachement USOAP CMA : EC 2 pour les RAS, EC 5 pour guides/procédures/processus. */
  element_critique?: ElementCritiqueUsoap
  numero_amendement?: string
  reference?: string
  date_entree_vigueur?: string
  date_application?: string
  ccefod?: boolean
  differences_significatives?: string
  document_nom?: string
  document_type?: string
  fichier_nom?: string
  auteur_nom?: string
}

export interface PartieAmendee {
  reference?: string
  titre?: string
  type: TypeAmendement
  contenu: string
  /** Présent uniquement sur l'entrée technique de journal (marqueur `__journal__`). */
  journal?: JournalAmendement
}

export const REFERENCE_JOURNAL_AMENDEMENT = '__journal__'

export function construirePartieJournal(meta: JournalAmendement): PartieAmendee {
  return {
    reference: REFERENCE_JOURNAL_AMENDEMENT,
    titre: 'Journal de mise à jour',
    type: 'modification',
    contenu: meta.motif,
    journal: meta,
  }
}

export function estEntreeJournal(p: unknown): boolean {
  if (!p || typeof p !== 'object') return false
  const partie = p as Partial<PartieAmendee>
  return partie.reference === REFERENCE_JOURNAL_AMENDEMENT
    || partie.journal?.marqueur === 'journal_amendement_v1'
}

export function extraireJournal(update: Pick<MiseAJourReglementaire, 'parties_amendees'>): JournalAmendement | null {
  const items = Array.isArray(update.parties_amendees) ? update.parties_amendees : []
  for (const p of items) {
    if (estEntreeJournal(p) && p.journal && p.journal.marqueur === 'journal_amendement_v1') {
      return p.journal
    }
  }
  return null
}

export function partiesAmendeesAffichees(
  update: Pick<MiseAJourReglementaire, 'parties_amendees'>,
): PartieAmendee[] {
  const items = Array.isArray(update.parties_amendees) ? update.parties_amendees : []
  return items.filter(p => !estEntreeJournal(p))
}

export function estAmendementDocumentaire(
  update: Pick<MiseAJourReglementaire, 'parties_amendees'>,
): boolean {
  return extraireJournal(update) !== null
}

export interface MiseAJourReglementaire {
  id: string
  document_id: string
  titre: string
  version_precedente?: string | null
  version_nouvelle?: string | null
  impact: ImpactReglementaire
  resume: string
  parties_amendees: PartieAmendee[]
  date_publication: string
  echeance?: string | null
  shared_aerodrome_ids: string[]
  formation_requise: boolean
  formation_titre?: string | null
  formation_description?: string | null
  formation_duree_heures?: number | null
  statut: 'publie' | 'archive'
  created_by?: string | null
  created_at?: string
  updated_at?: string
}

export interface SuiviMiseAJourReglementaire {
  id?: string
  update_id: string
  aerodrome_id: string
  statut: StatutSuiviReglementaire
  formation_statut: StatutFormationReglementaire
  lu_par?: string | null
  lu_le?: string | null
  formation_date_prevue?: string | null
  formation_date_realisee?: string | null
  formation_participants?: string | null
  commentaire?: string | null
  updated_by?: string | null
  updated_at?: string
}

export const LIBELLES_IMPACT: Record<ImpactReglementaire, string> = {
  majeur: 'Impact majeur',
  modere: 'Impact modéré',
  mineur: 'Impact mineur',
}

export const LIBELLES_SUIVI: Record<StatutSuiviReglementaire, string> = {
  a_traiter: 'À traiter',
  lu: 'Lu',
  amendements_appliques: 'Amendements appliqués',
}

export const LIBELLES_FORMATION_STATUT: Record<StatutFormationReglementaire, string> = {
  non_requise: 'Non requise',
  a_planifier: 'Formation à planifier',
  planifiee: 'Formation planifiée',
  realisee: 'Formation réalisée',
}

const TYPES_AMENDEMENT: TypeAmendement[] = ['ajout', 'modification', 'suppression']

/**
 * Analyse la saisie d'une partie amendée. Format d'un bloc :
 *   REF | Titre | type   (première ligne optionnelle)
 *   Contenu de l'amendement...
 * Les blocs sont séparés par une ligne `---`.
 */
export function parserPartiesAmendees(saisie: string): PartieAmendee[] {
  const brut = String(saisie || '').trim()
  if (!brut) return []
  return brut
    .split(/\r?\n\s*---\s*\r?\n/)
    .map(b => b.trim())
    .filter(Boolean)
    .map((bloc) => {
      const lignes = bloc.split(/\r?\n/).map(l => l.trim())
      let premiere = lignes[0] || ''
      let type: TypeAmendement = 'modification'

      // Préfixe optionnel [ajout] / [modification] / [suppression]
      let prefixePresent = false
      const mPrefixe = premiere.match(/^\[(ajout|modification|suppression)\]\s*(.*)$/i)
      if (mPrefixe) {
        type = mPrefixe[1].toLowerCase() as TypeAmendement
        premiere = mPrefixe[2].trim()
        lignes[0] = premiere
        prefixePresent = true
      }

      let reference: string | undefined
      let titre: string | undefined
      let contenu = bloc

      if (prefixePresent && lignes.length >= 2 && !premiere.includes('|')) {
        titre = premiere || undefined
        contenu = lignes.slice(1).join('\n').trim()
      } else if (lignes.length >= 2 && premiere.includes('|')) {
        const morceaux = premiere.split('|').map(m => m.trim())
        reference = morceaux[0] || undefined
        titre = morceaux[1] || undefined
        if (morceaux[2] && TYPES_AMENDEMENT.includes(morceaux[2].toLowerCase() as TypeAmendement)) {
          type = morceaux[2].toLowerCase() as TypeAmendement
        }
        contenu = lignes.slice(1).join('\n').trim()
      } else if (lignes.length >= 2 && premiere.length <= 160 && /\s[—–-]\s/.test(premiere)) {
        const m = premiere.match(/^(.+?)\s[—–-]\s(.+)$/)
        if (m) {
          reference = m[1].trim()
          titre = m[2].trim()
          contenu = lignes.slice(1).join('\n').trim()
        }
      }

      return {
        ...(reference ? { reference } : {}),
        ...(titre ? { titre } : {}),
        type,
        contenu: contenu || titre || premiere,
      }
    })
    .filter(p => p.contenu.trim().length > 0)
}

export function formaterPartiesAmendees(parties: PartieAmendee[]): string {
  return (parties || [])
    .map((p) => {
      const entete = p.reference || p.titre
        ? `${p.reference || ''} | ${p.titre || ''} | ${p.type}`.trim()
        : ''
      return [entete, p.contenu].filter(Boolean).join('\n')
    })
    .join('\n---\n')
}

export function badgeImpact(impact: ImpactReglementaire): string {
  if (impact === 'majeur') return 'danger'
  if (impact === 'modere') return 'warning'
  return 'outline'
}

export function badgeSuivi(statut: StatutSuiviReglementaire): string {
  if (statut === 'amendements_appliques') return 'success'
  if (statut === 'lu') return 'primary'
  return 'warning'
}

export function badgeFormation(statut: StatutFormationReglementaire): string {
  if (statut === 'realisee') return 'success'
  if (statut === 'planifiee') return 'primary'
  if (statut === 'a_planifier') return 'warning'
  return 'outline'
}

/** Suivi initial implicite quand aucune ligne n'existe pour l'aérodrome. */
export function suiviParDefaut(update: Pick<MiseAJourReglementaire, 'formation_requise'>): SuiviMiseAJourReglementaire {
  return {
    update_id: '',
    aerodrome_id: '',
    statut: 'a_traiter',
    formation_statut: update.formation_requise ? 'a_planifier' : 'non_requise',
  }
}

/** Filtre les mises à jour publiées visibles par un exploitant. */
export function filtrerMisesAJourPourExploitant(
  updates: MiseAJourReglementaire[],
  documentsAccessiblesIds: string[],
  aerodromeId: string,
): MiseAJourReglementaire[] {
  const docs = new Set(documentsAccessiblesIds)
  return (updates || [])
    .filter(u => u.statut === 'publie')
    .filter(u => docs.has(u.document_id))
    .filter(u => {
      const cibles = Array.isArray(u.shared_aerodrome_ids) ? u.shared_aerodrome_ids : []
      return cibles.length === 0 || cibles.includes(aerodromeId)
    })
    .sort((a, b) => {
      const prio = (i: ImpactReglementaire) => i === 'majeur' ? 0 : i === 'modere' ? 1 : 2
      return prio(a.impact) - prio(b.impact)
        || new Date(b.date_publication).getTime() - new Date(a.date_publication).getTime()
    })
}

export function joursRestantsEcheance(echeance: string | null | undefined, now = Date.now()): number | null {
  if (!echeance) return null
  const ts = new Date(echeance).getTime()
  if (!Number.isFinite(ts)) return null
  return Math.ceil((ts - now) / 86400000)
}

export function syntheseSuiviReglementaire(
  updates: MiseAJourReglementaire[],
  suivis: SuiviMiseAJourReglementaire[],
): {
  total: number
  aTraiter: number
  lus: number
  appliques: number
  formationsAFaire: number
  formationsRealisees: number
} {
  const map = new Map(suivis.map(s => [s.update_id, s]))
  let aTraiter = 0, lus = 0, appliques = 0, formationsAFaire = 0, formationsRealisees = 0
  for (const u of updates) {
    const s = map.get(u.id) || suiviParDefaut(u)
    if (s.statut === 'amendements_appliques') appliques++
    else if (s.statut === 'lu') lus++
    else aTraiter++
    if (u.formation_requise) {
      if (s.formation_statut === 'realisee') formationsRealisees++
      else formationsAFaire++
    }
  }
  return { total: updates.length, aTraiter, lus, appliques, formationsAFaire, formationsRealisees }
}
