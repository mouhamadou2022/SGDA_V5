// lib/store/masterChecklistsSlice.ts — Phase 2 (monolithe modulaire)
// Tranche Checklists maîtres (Kit Inspecteur) extraite du store monolithique,
// comportement identique. Utilise DomaineChecklist du slice checklist.

import type { StateCreator } from 'zustand'
import type { AppStore } from '../store'
import type { DomaineChecklist } from './checklistSlice'
import type { HelistationData } from '../types/helistation'
import { inferTypeEntite, mapTypeInstallationToSousType } from '../types/helistation'
import { ensureUniqueHierarchyItemIds } from '../checklistNormalize'
import { regrouperHierarchieParDomaine } from '../checklistRegroupement'
import type { KitDocument } from './kitDocumentsSlice'
import {
  annoterChecklistTemporalite,
  indexTemporelDepuisDocuments,
} from '../checklistTemporalite'

/** Options optionnelles de résolution : annotation temporelle des items. */
export interface OptionsResolutionChecklist {
  /** Date de référence (surveillance / planning) pour choisir la version applicable. */
  date_reference?: string | Date | null
  /** Documents du Kit à indexer (défaut : kitDocuments du store). */
  documents_kit?: KitDocument[]
  /** Seuil d'alerte d'échéance proche en jours (défaut : 180). */
  seuil_echeance_jours?: number
}

/** Contexte d'entité pour choisir le template de checklist adapté. */
export interface EntityContextChecklist {
  type_entite?: string | null
  helistation?: HelistationData
  piste_principale?: unknown
  /** Statut de l'aérodrome : oriente le choix QSC_CERT vs QSC_HMG (même checklist en homologation et surveillance continue). */
  statut_certification?: string | null
}

// ─────────────────────────────────────────────────────────────
// Interface publique du slice
// ─────────────────────────────────────────────────────────────

export interface MasterChecklistSlice {
  masterChecklists: Record<string, DomaineChecklist[]>
  /** Versions publiées (ou dernière version publiée archivée) consommées par le planning, la surveillance et le portail. */
  masterChecklistsPublies: Record<string, DomaineChecklist[]>
  /** true dès qu'une synchronisation Supabase a rempli le pool publié (sinon repli sur masterChecklists). */
  masterChecklistsPubliesCharge: boolean
  archivedMasterChecklists: Record<string, DomaineChecklist[]>
  templateVersions: Record<string, { version: string; date: string; domaines: DomaineChecklist[] }[]>
  setMasterChecklist: (id: string, checklist: DomaineChecklist[]) => void
  setMasterChecklistPublie: (id: string, checklist: DomaineChecklist[]) => void
  remplacerMasterChecklistsPublies: (checklists: Record<string, DomaineChecklist[]>) => void
  deleteMasterChecklist: (id: string) => void
  archiveMasterChecklist: (id: string) => void
  unarchiveMasterChecklist: (id: string) => void
  addTemplateVersion: (id: string, domaines: DomaineChecklist[]) => void
  findMasterChecklistForPortee: (
    portee: string[],
    typeFilters?: string[],
    entityContext?: EntityContextChecklist,
  ) => { id: string; checklist: DomaineChecklist[] } | null
  /**
   * Résolution avec assemblage par domaine (données réelles uniquement,
   * jamais d'IA) : d'abord un template unique couvrant tout (strict),
   * sinon un template par domaine, fusionnés. `manquants` liste les
   * domaines sans aucun template (à importer dans le kit).
   */
  resoudreChecklist: (
    portee: string[],
    typeFilters?: string[],
    entityContext?: EntityContextChecklist,
    temporalite?: OptionsResolutionChecklist,
  ) => { id: string; checklist: DomaineChecklist[]; manquants: string[]; assemble: boolean } | null
}

// ─────────────────────────────────────────────────────────────
// Créateur (composé dans lib/store.ts via ...createMasterChecklistsSlice)
// ─────────────────────────────────────────────────────────────

export const createMasterChecklistsSlice: StateCreator<AppStore, [], [], MasterChecklistSlice> = (set, get) => ({
  masterChecklists: {},
  masterChecklistsPublies: {},
  masterChecklistsPubliesCharge: false,
  archivedMasterChecklists: {},
  templateVersions: {},

  setMasterChecklist: (id, checklist) => set((state) => ({
    masterChecklists: {
      ...state.masterChecklists,
      [id]: ensureUniqueHierarchyItemIds(checklist) ?? [],
    }
  })),

  setMasterChecklistPublie: (id, checklist) => set((state) => ({
    masterChecklistsPublies: {
      ...state.masterChecklistsPublies,
      [id]: ensureUniqueHierarchyItemIds(checklist) ?? [],
    },
    masterChecklistsPubliesCharge: true,
  })),

  remplacerMasterChecklistsPublies: (checklists) => set(() => {
    const propres: Record<string, DomaineChecklist[]> = {}
    for (const [id, hierarchie] of Object.entries(checklists || {})) {
      propres[id] = ensureUniqueHierarchyItemIds(hierarchie) ?? []
    }
    return { masterChecklistsPublies: propres, masterChecklistsPubliesCharge: true }
  }),

  deleteMasterChecklist: (id) => set((state) => {
    const { [id]: _, ...rest } = state.masterChecklists
    return { masterChecklists: rest }
  }),

  archiveMasterChecklist: (id) => set((state) => {
    const checklist = state.masterChecklists[id]
    if (!checklist) return state
    const { [id]: _, ...rest } = state.masterChecklists
    return {
      masterChecklists: rest,
      archivedMasterChecklists: { ...state.archivedMasterChecklists, [id]: checklist }
    }
  }),

  unarchiveMasterChecklist: (id) => set((state) => {
    const checklist = state.archivedMasterChecklists[id]
    if (!checklist) return state
    const { [id]: _, ...rest } = state.archivedMasterChecklists
    return {
      archivedMasterChecklists: rest,
      masterChecklists: { ...state.masterChecklists, [id]: checklist }
    }
  }),

  addTemplateVersion: (id, domaines) => set((state) => {
    const existing = state.templateVersions[id] || []
    const version = String(existing.length + 1)
    return {
      templateVersions: {
        ...state.templateVersions,
        [id]: [...existing, { version, date: new Date().toISOString(), domaines }]
      }
    }
  }),

  findMasterChecklistForPortee: (portee, typeFilters, entityContext) => {
    const etat = get()
    const publies = etat.masterChecklistsPublies || {}
    // Le planning, la surveillance et le portail ne consomment QUE des
    // versions publiées (jamais un brouillon d'audit). Repli sur le cache
    // local uniquement quand aucune synchro Supabase n'a encore eu lieu
    // (tests, démarrage hors ligne).
    const mcs = etat.masterChecklistsPubliesCharge ? publies : etat.masterChecklists
    if (!portee || portee.length === 0) return null
    const porteeSansSGS = portee.filter(p => p.toUpperCase() !== 'SGS')
    if (porteeSansSGS.length === 0) return null
    const entriesBrutes = typeFilters && typeFilters.length > 0
      ? Object.entries(mcs).filter(([id]) => typeFilters.some(t => id.startsWith(t + '_')))
      : Object.entries(mcs)

    // Priorité aux familles demandées (ex. HMG avant QSC pour une
    // homologation), puis au régime de l'aérodrome (certifié / homologué)
    // quand deux checklists QSC couvrent la même portée.
    const statutEntite = String(entityContext?.statut_certification || '').toLowerCase()
    const rangFamille = (id: string) => {
      if (statutEntite === 'homologue' && id.startsWith('HMG_')) return -1
      if (statutEntite === 'certifie' && id.startsWith('HMG_')) return 99
      if (!typeFilters || typeFilters.length === 0) return 0
      const idx = typeFilters.findIndex(t => id.startsWith(t + '_'))
      return idx === -1 ? 999 : idx
    }
    const rangRegime = (id: string) => {
      if (statutEntite === 'homologue') {
        return /(?:^|_)HMG(?:_|$)/i.test(id) || /HOMOLOG/i.test(id) ? 0 : 1
      }
      if (statutEntite === 'certifie') {
        return /(?:^|_)CERT(?:_|$)/i.test(id) || /CERTIF/i.test(id) ? 0 : 1
      }
      return 0
    }
    const entries = entriesBrutes
      .map((entry, idx) => ({ entry, idx, famille: rangFamille(entry[0]), regime: rangRegime(entry[0]) }))
      .sort((a, b) => a.famille - b.famille || a.regime - b.regime || a.idx - b.idx)
      .map(x => x.entry)

    // Contexte entité : `type_entite` peut être absent en base (colonne ajoutée
    // sans backfill) ou incohérent. On l'infère alors depuis les données
    // hélistation, sinon une hélistation retomberait sur le premier template
    // couvrant (souvent la checklist aérodrome).
    const typeEntite = entityContext ? inferTypeEntite(entityContext) : undefined
    const estHelistation = typeEntite === 'helistation'
    const estAerodrome = typeEntite === 'aerodrome'
    const sousTypeEntite = estHelistation
      ? mapTypeInstallationToSousType(entityContext?.helistation?.type_installation)
      : undefined
    const suffixe = sousTypeEntite
      ? ({ helistation_surface: 'HELI_SURFACE', helistation_mer: 'HELI_MER', heliplateforme: 'HELI_PLATEFORME' } as const)[sousTypeEntite]
      : undefined

    // Compatibilité entité : une hélistation ne doit jamais retenir un template
    // réservé aux aérodromes (et inversement) quand un template adapté existe.
    // Les templates hélistation portent le marqueur HELI_ dans leur id.
    const compatibleEntite = (id: string) =>
      estHelistation ? id.includes('HELI_')
      : estAerodrome ? !id.includes('HELI_')
      : true

    // Repli ultime : on n'accepte jamais un template explicitement réservé à
    // l'autre type d'entité (ex. QSC_CERT/QSC_HMG pour une hélistation).
    const compatibleRepli = (id: string) =>
      estHelistation ? !/(^|_)(CERT|HMG|AERO)(_|$)/i.test(id)
      : estAerodrome ? !id.includes('HELI_')
      : true

    for (const [id, checklist] of entries) {
      const domainesCodes = checklist.map(d => d.nom.toUpperCase())
      // Matching strict : tous les domaines demandés (hors SGS) doivent correspondre exactement
      const couvre = porteeSansSGS.every(p => domainesCodes.includes(p.toUpperCase()))
      if (couvre && compatibleEntite(id) && (!suffixe || id.includes(suffixe))) {
        // Retourner la checklist sans les domaines SGS
        const filtered = checklist.filter(d => d.nom.toUpperCase() !== 'SGS')
        return { id, checklist: filtered }
      }
    }

    // Repli 1 : sous-type hélistation demandé mais aucun template dédié →
    // accepter n'importe quel template hélistation couvrant la portée.
    if (suffixe) {
      for (const [id, checklist] of entries) {
        const domainesCodes = checklist.map(d => d.nom.toUpperCase())
        const couvre = porteeSansSGS.every(p => domainesCodes.includes(p.toUpperCase()))
        if (couvre && compatibleEntite(id)) {
          const filtered = checklist.filter(d => d.nom.toUpperCase() !== 'SGS')
          return { id, checklist: filtered }
        }
      }
    }

    // Repli 2 : entité typée mais aucun template de son type → accepter un
    // template générique couvrant la portée (jamais de blocage), sans jamais
    // franchir le type d'entité.
    if (estHelistation || estAerodrome) {
      for (const [id, checklist] of entries) {
        const domainesCodes = checklist.map(d => d.nom.toUpperCase())
        const couvre = porteeSansSGS.every(p => domainesCodes.includes(p.toUpperCase()))
        if (couvre && compatibleRepli(id)) {
          const filtered = checklist.filter(d => d.nom.toUpperCase() !== 'SGS')
          return { id, checklist: filtered }
        }
      }
    }
    return null
  },

  resoudreChecklist: (portee, typeFilters, entityContext, temporalite) => {
    // Annotation temporelle optionnelle : sans date de référence, le
    // comportement historique est strictement conservé (aucune mutation).
    // Les templates maîtres ne sont jamais mutés (copie dans annoter…).
    const avecTemporalite = (
      resultat: { id: string; checklist: DomaineChecklist[]; manquants: string[]; assemble: boolean },
    ) => {
      if (!temporalite?.date_reference) return resultat
      const documents = temporalite.documents_kit ?? (get().kitDocuments || [])
      if (!documents.length) return resultat
      const index = indexTemporelDepuisDocuments(documents)
      if (!index.entrees.length) return resultat
      return {
        ...resultat,
        checklist: annoterChecklistTemporalite(resultat.checklist, index, temporalite.date_reference, {
          seuil_echeance_jours: temporalite.seuil_echeance_jours,
        }),
      }
    }

    const strict = get().findMasterChecklistForPortee(portee, typeFilters, entityContext)
    if (strict) {
      return avecTemporalite({
        ...strict,
        checklist: regrouperHierarchieParDomaine(strict.checklist) || [],
        manquants: [],
        assemble: false,
      })
    }
    // Assemblage par domaine : un template couvrant par domaine demandé.
    const demandes = (portee || [])
      .map(p => p.toUpperCase())
      .filter(p => p !== 'SGS')
    if (demandes.length === 0) return null
    const trouves: Array<{ id: string; checklist: DomaineChecklist[] }> = []
    const manquants: string[] = []
    for (const domaine of demandes) {
      const un = get().findMasterChecklistForPortee([domaine], typeFilters, entityContext)
      if (un) trouves.push(un)
      else manquants.push(domaine)
    }
    if (trouves.length === 0) return null
    return avecTemporalite({
      id: trouves.map(t => t.id).join('+'),
      checklist: regrouperHierarchieParDomaine(fusionnerDomaines(trouves.map(t => t.checklist))) || [],
      manquants,
      assemble: true,
    })
  },
})

/** Fusionne des hiérarchies (déduplique domaines/items par id, premier vu gagne l'ordre). */
function fusionnerDomaines(listes: DomaineChecklist[][]): DomaineChecklist[] {
  const parNom = new Map<string, DomaineChecklist>()
  for (const liste of listes) {
    for (const domaine of liste || []) {
      const existant = parNom.get(domaine.nom)
      if (!existant) {
        parNom.set(domaine.nom, JSON.parse(JSON.stringify(domaine)))
        continue
      }
      const vus = new Set((existant.items || []).map(i => i.id))
      for (const item of domaine.items || []) {
        if (item.id && !vus.has(item.id)) {
          vus.add(item.id)
          existant.items = [...(existant.items || []), item]
        }
      }
    }
  }
  return [...parNom.values()]
}
