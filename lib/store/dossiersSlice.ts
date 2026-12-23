// lib/store/dossiersSlice.ts — Phase 2 (monolithe modulaire)
// Tranche Dossiers extraite du store monolithique, comportement identique.
// Implémentation historiquement scindée en deux blocs : réunifiée ici.

import type { StateCreator } from 'zustand'
import type { AppStore } from '../store'
import type { ResultatChecklist } from '@/types/checklist'
import type { RegistreEntry } from './registresSlice'
import * as datastore from '../datastore'
import { registreUtils } from '../registreUtils'
import { supabase } from '../supabase'
import { storeEvents } from './eventBus'
import { evaluerRappelsDossier } from '../vigie'
import { dossierUtils, fusionnerHistorique, ajouterJours } from '../dossierUtils'
import { envoyerEmailUtilisateur } from '../services/emailNotificationClient'

// ─────────────────────────────────────────────────────────────
// Sync périodique dossiers (démarrée à la connexion — voir authSlice).
// Import dynamique du store : pas de cycle statique dossiersSlice ↔ store.
// ─────────────────────────────────────────────────────────────

let _syncInterval: ReturnType<typeof setInterval> | null = null
let _lastSyncAt: string | null = null

const DOSSIERS_SYNC_OVERLAP_MS = 60_000

async function synchroniserDossiers() {
  const since = new Date(
    new Date(_lastSyncAt || Date.now() - 24 * 60 * 60 * 1000).getTime() - DOSSIERS_SYNC_OVERLAP_MS,
  ).toISOString()

  const { data, error } = await supabase
    .from('dossiers')
    .select('*')
    .gt('updated_at', since)
    .order('updated_at', { ascending: false })
    .limit(1000)

  if (error || !data?.length) return

  const plusRecent = data.reduce(
    (max, d) => (String(d.updated_at || '') > max ? String(d.updated_at || '') : max),
    _lastSyncAt || '',
  )
  if (plusRecent) _lastSyncAt = plusRecent

  const { useAppStore } = await import('../store')
  const map = new Map(useAppStore.getState().dossiers.map((d) => [d.id, d]))
  for (const distant of data as unknown as Array<Record<string, unknown>>) {
    const id = String(distant.id || '')
    if (!id) continue
    // Les archives ne sont pas chargées au démarrage : une archive distante
    // signifie qu'il faut la retirer de la liste de travail locale.
    if (distant.statut === 'archive') {
      map.delete(id)
      continue
    }
    const local = map.get(id)
    const tDistant = new Date(String(distant.updated_at || distant.created_at || 0)).getTime()
    const tLocal = new Date(local?.updated_at || local?.created_at || 0).getTime()
    if (!local || !Number.isFinite(tLocal) || tDistant >= tLocal) {
      map.set(id, distant as unknown as Dossier)
    }
  }
  useAppStore.setState({ dossiers: [...map.values()] })
}

export function startDossiersSync(_userId?: string) {
  if (_syncInterval) return
  _lastSyncAt = null
  _syncInterval = setInterval(() => {
    synchroniserDossiers().catch((err) => console.error('[store] Sync dossiers:', err))
  }, 15_000)
  synchroniserDossiers().catch((err) => console.error('[store] Sync dossiers:', err))
}

export function stopDossiersSync() {
  if (_syncInterval) {
    clearInterval(_syncInterval)
    _syncInterval = null
  }
  _lastSyncAt = null
}

// ─────────────────────────────────────────────────────────────
// Types (source unique — réexportés par lib/store.ts)
// ─────────────────────────────────────────────────────────────

export interface DossierExtension {
  date: string
  jours: 3 | 7 | 10
  motif: string
  statut: 'en_attente' | 'approuve' | 'refuse'
  superieur_approbation?: string
  superieur_nom?: string
}

export interface DossierFeedback {
  id: string
  auteur_id: string
  auteur_nom: string
  role: 'chef' | 'inspecteur'
  type: 'accuse' | 'info' | 'demande_modification' | 'validation' | 'retour_travail'
  message: string
  date: string
}

export interface DossierCollaborateur {
  inspecteur_id: string
  inspecteur_nom: string
  motif: string
  date: string
}

export interface DossierAssignment {
  id: string
  inspecteur_id: string
  inspecteur_nom: string
  statut: 'attribue' | 'accuse' | 'en_cours' | 'en_validation' | 'valide' | 'termine'
  progression: 0 | 25 | 50 | 75 | 100
  date_attribution: string
  accuse_reception?: {
    date: string
    commentaire: string
  }
  feedbacks: DossierFeedback[]
  collaborateurs: DossierCollaborateur[]
  reassigne_de?: {
    from_inspecteur_id: string
    from_inspecteur_nom: string
    date: string
    motif: string
  }
  preuves: {
    nom: string
    url: string
    taille: number
    type: string
    date_upload: string
  }[]
  historique: {
    date: string
    action: string
    details?: string
  }[]
}

export interface Dossier {
  id: string
  aerodrome_id?: string
  titre: string
  reference: string
  categorie: 'reglementaire' | 'technique' | 'operationnel' | 'surveillance' | 'formation' | 'financier'
  demandeur?: {
    nom: string
    organisation: string
    contact: string
  }
  service_assigne: 'securite_aerodromes' | 'normes_aerodromes'
  inspecteur_id?: string
  instructions?: string
  date_instruction: string
  date_limite: string
  date_limite_initiale?: string
  fichiers: {
    nom: string
    url: string
    taille: number
    type: string
    date_upload: string
    ocr_extracted?: boolean
  }[]
  progression: number
  preuve_traitement?: string
  extensions?: DossierExtension[]
  statut: 'en_attente' | 'en_cours' | 'termine' | 'archive'
  historique: {
    date: string
    action: string
    utilisateur: string
    commentaire?: string
  }[]
  assignments: DossierAssignment[]
  archived_at?: string | null
  checklist_traitement?: DossierChecklistItem[]
  checklist_generee_le?: string
  analyses_ia?: Record<string, DossierAnalyseResult>
  formulaires?: DossierFormulaire[]
  created_at: string
  updated_at: string
  created_by: string
}

export interface DossierChecklistItem {
  id: string
  numero: string
  reference_reglementaire: string
  point_verification: string
  directive_sa?: string
  directive_ns?: string
  directive_nv?: string
  directive_na?: string
  prediction: ResultatChecklist
  confiance: number
  domaine?: string
  resultat?: ResultatChecklist
  commentaire?: string
}

export interface DossierAnalyseCritere {
  nom: string
  score: number
  satisfait: boolean
  commentaire: string
}

export interface DossierAnalyseResult {
  nom_fichier: string
  score_global: number
  criteres: DossierAnalyseCritere[]
  references_reglementaires: string[]
  reserves: string[]
  recommandations: string[]
  confiance: number
  analyse_le: string
}

export interface DossierFormulaire {
  id: string
  nom: string
  url: string
  taille: number
  type: string
  date_upload: string
  reference?: string
}

// ─────────────────────────────────────────────────────────────
// Interface publique du slice
// ─────────────────────────────────────────────────────────────

export interface DossierSlice {
  dossiers: Dossier[]
  currentDossier: Dossier | null
  setDossiers: (dossiers: Dossier[]) => void
  setCurrentDossier: (dossier: Dossier | null) => void
  addDossier: (dossier: Omit<Dossier, 'id' | 'created_at' | 'updated_at' | 'historique'>) => Promise<Dossier | undefined>
  updateDossier: (id: string, data: Partial<Dossier>) => Promise<void>
  extendreDossier: (id: string, extension: DossierExtension, superieurNom?: string) => Promise<void>
  traiterExtension: (dossierId: string, extensionIndex: number, statut: 'approuve' | 'refuse', superieurNom?: string) => Promise<void>
  deleteDossier: (id: string) => Promise<void>
  getDossiersByInspecteur: (inspecteurId: string) => Dossier[]
  getDossiersUrgents: () => Dossier[]
  archiverDossierAutomatique: (dossierId: string) => void
  restaurerDossier: (dossierId: string) => void
  addAssignment: (dossierId: string, assignment: Omit<DossierAssignment, 'id' | 'date_attribution' | 'feedbacks' | 'collaborateurs' | 'preuves' | 'historique'>) => Promise<void>
  updateAssignment: (dossierId: string, assignmentId: string, data: Partial<DossierAssignment>) => void
  reassignAssignment: (dossierId: string, assignmentId: string, newInspecteurId: string, newInspecteurNom: string, motif: string) => void
  addAssignmentFeedback: (dossierId: string, assignmentId: string, feedback: Omit<DossierFeedback, 'id' | 'date'>) => void
  addAssignmentCollaborateur: (dossierId: string, assignmentId: string, collaborateur: Omit<DossierCollaborateur, 'date'>) => void
  accuserReceptionAssignment: (dossierId: string, assignmentId: string, commentaire: string) => void
  enregistrerAnalyseIA: (dossierId: string, nomFichier: string, analyse: DossierAnalyseResult) => Promise<void>
  setChecklistTraitement: (dossierId: string, items: DossierChecklistItem[]) => Promise<void>
  mettreAJourItemChecklist: (dossierId: string, itemId: string, resultat: ResultatChecklist, commentaire?: string) => Promise<void>
  ajouterFormulaireDossier: (dossierId: string, formulaire: Omit<DossierFormulaire, 'id' | 'date_upload'>) => Promise<void>
  retirerFormulaireDossier: (dossierId: string, formulaireId: string) => Promise<void>
  evaluerTravailInspecteur: (dossierId: string, assignmentId: string, decision: 'valide' | 'retour', commentaire: string) => Promise<void>
  /**
   * Vigie périodique des dossiers (retard + échéances J-15/J-7/J-3).
   * Déménagé de ecartsSlice.verifierRappelsAutomatiques : chaque tranche
   * est propriétaire de sa vigie. Décisions pures dans lib/vigie.ts.
   */
  verifierRappelsDossiers: () => void
}

// ─────────────────────────────────────────────────────────────
// Créateur (composé dans lib/store.ts via ...createDossiersSlice)
// ─────────────────────────────────────────────────────────────

export const createDossiersSlice: StateCreator<AppStore, [], [], DossierSlice> = (set, get) => ({
  dossiers: [],
  currentDossier: null,

  setDossiers: (dossiers) => set({ dossiers }),

  setCurrentDossier: (dossier) => set({ currentDossier: dossier }),

  addDossier: async (dossier) => {
    const now = new Date().toISOString()
    const id = crypto.randomUUID()
    const newDossier = {
      ...dossier,
      id,
      created_at: now,
      updated_at: now,
      historique: [{
        date: now,
        action: 'Création du dossier',
        utilisateur: get().user?.id || 'system',
        commentaire: 'Dossier créé'
      }],
      assignments: dossier.assignments || []
    } as Dossier

    const { created_at: __, updated_at: ___, ...payload } = newDossier
    const construirePayload = (reference: string) => ({
      ...payload,
      reference,
      id,
      created_at: now,
      updated_at: now,
      assignments: newDossier.assignments || [],
    })

    // Persister dans Supabase. En cas de collision de référence (deux
    // créations concurrentes), recalculer la référence depuis la base.
    let reference = dossier.reference
    let result = await datastore.createDossier(construirePayload(reference))
    if (result.error && /duplicate key|unique constraint|idx_dossiers_reference_unique/i.test(result.error)) {
      const { data: references } = await datastore.listDossierReferences()
      if (references?.length) {
        reference = dossierUtils.prochaineReference(references)
        result = await datastore.createDossier(construirePayload(reference))
      }
    }

    if (result.error) {
      console.error('[store] Erreur création dossier Supabase:', result.error)
      throw new Error(result.error)
    }
    if (!result.data) {
      const message = 'Création du dossier refusée par le serveur'
      console.error('[store]', message)
      throw new Error(message)
    }

    const created = {
      ...newDossier,
      ...result.data,
      id,
      reference,
      historique: result.data.historique?.length ? result.data.historique : newDossier.historique,
    } as Dossier

    set((state) => ({
      dossiers: [...state.dossiers, created]
    }))
    return created
  },

  extendreDossier: async (id, extension, superieurNom) => {
    const now = new Date().toISOString()
    const dossier = get().dossiers.find(d => d.id === id)
    if (!dossier) return
    const estApprouve = extension.statut === 'approuve'
    const auteur = get().user?.nom || 'Système'
    // `ajouterJours` préserve le format date (AAAA-MM-JJ) sans dérive de fuseau.
    const newDateLimite = estApprouve
      ? ajouterJours(dossier.date_limite, extension.jours)
      : dossier.date_limite
    const dateLimiteInitiale = dossier.date_limite_initiale
      || (estApprouve ? dossier.date_limite : undefined)

    set((state) => ({
      dossiers: state.dossiers.map(d =>
        d.id === id
          ? {
              ...d,
              date_limite: newDateLimite,
              date_limite_initiale: dateLimiteInitiale,
              extensions: [...(d.extensions || []), { ...extension, superieur_approbation: estApprouve ? (superieurNom || 'chef') : undefined, date: now }],
              historique: [...d.historique, { date: now, action: `${estApprouve ? 'Extension' : 'Demande d\'extension'} de délai de ${extension.jours} jour(s) : ${extension.motif}`, utilisateur: auteur }],
              updated_at: now,
            }
          : d
      ),
    }))

    // Persister dans Supabase
    const updated = get().dossiers.find(d => d.id === id)
    if (updated) {
      const result = await datastore.updateDossier(id, {
        date_limite: newDateLimite,
        date_limite_initiale: dateLimiteInitiale,
        extensions: updated.extensions,
        historique: updated.historique,
        updated_at: now,
      })
      if (result.error) {
        console.error('[store] Erreur persistance extension Supabase:', result.error)
      }
    }

    // Notification aux administrateurs pour une demande à traiter,
    // ou à l'inspecteur assigné si l'admin prolonge directement.
    if (!estApprouve) {
      get().utilisateurs
        ?.filter(u => u.role === 'admin')
        .forEach(admin => {
          storeEvents.emit('notification:envoyer', {
            user_id: admin.id,
            type: 'warning',
            title: `Demande d'extension - ${dossier.reference}`,
            message: `${auteur} demande +${extension.jours} jour(s) pour « ${dossier.titre} » : ${extension.motif}`,
            canal: 'in_app',
            link: '/?module=dossiers',
          })
        })
    } else {
      const cibleId = dossier.inspecteur_id || dossier.assignments?.[0]?.inspecteur_id
      if (cibleId) {
        storeEvents.emit('notification:envoyer', {
          user_id: cibleId,
          type: 'success',
          title: `Délai étendu - ${dossier.reference}`,
          message: `Le délai du dossier « ${dossier.titre} » est étendu de ${extension.jours} jour(s).`,
          canal: 'in_app',
          link: '/?module=dossiers',
        })
      }
    }
  },

  traiterExtension: async (dossierId, extensionIndex, statut, superieurNom) => {
    const now = new Date().toISOString()
    const dossier = get().dossiers.find(d => d.id === dossierId)
    if (!dossier || !dossier.extensions?.[extensionIndex]) return
    const ext = dossier.extensions[extensionIndex]
    if (ext.statut !== 'en_attente') return

    const estApprouve = statut === 'approuve'
    // `ajouterJours` préserve le format `date` (AAAA-MM-JJ) sans dérive de
    // fuseau ; l'ancien calcul repartait de minuit UTC et rendait un timestamp.
    const newDateLimite = estApprouve
      ? ajouterJours(dossier.date_limite, ext.jours)
      : dossier.date_limite
    // Mémorisée à la première approbation : permet d'afficher le délai
    // initial (et le nombre de jours obtenus) dans le dossier.
    const dateLimiteInitiale = dossier.date_limite_initiale
      || (estApprouve ? dossier.date_limite : undefined)

    const updatedExtensions = dossier.extensions.map((e, i) =>
      i === extensionIndex
        ? { ...e, statut, superieur_approbation: superieurNom || 'chef' }
        : e
    )

    const entreeHistorique = {
      date: now,
      action: `Extension ${statut === 'approuve' ? 'approuvée' : 'refusée'} (${ext.jours}j) : ${ext.motif}`,
      utilisateur: get().user?.nom || 'Système',
    }
    const historique = [...(dossier.historique || []), entreeHistorique]

    set((state) => ({
      dossiers: state.dossiers.map(d =>
        d.id === dossierId
          ? {
              ...d,
              date_limite: newDateLimite,
              date_limite_initiale: dateLimiteInitiale,
              extensions: updatedExtensions,
              historique,
              updated_at: now,
            }
          : d
      ),
    }))

    const result = await datastore.updateDossier(dossierId, {
      date_limite: newDateLimite,
      date_limite_initiale: dateLimiteInitiale,
      extensions: updatedExtensions,
      // L'historique d'audit était mis à jour en local seulement : l'entrée
      // disparaissait au rechargement.
      historique,
      updated_at: now,
    })
    if (result.error) console.error('[store] Erreur persistance traiterExtension:', result.error)

    // L'inspecteur demandeur est informé de la décision de l'administrateur.
    const cibleId = dossier.inspecteur_id || dossier.assignments?.[0]?.inspecteur_id
    if (cibleId) {
      storeEvents.emit('notification:envoyer', {
        user_id: cibleId,
        type: estApprouve ? 'success' : 'warning',
        title: `Extension ${estApprouve ? 'approuvée' : 'refusée'} - ${dossier.reference}`,
        message: `Votre demande d'extension de ${ext.jours} jour(s) pour « ${dossier.titre} » a été ${estApprouve ? 'approuvée' : 'refusée'}.`,
        canal: 'in_app',
        link: '/?module=dossiers',
      })
    }
  },

  updateDossier: async (id, data) => {
    // Source unique : le local ne reflète que ce qui est persisté (sinon
    // « terminé ici, en cours ailleurs »). Rollback si Supabase refuse.
    const snapshot = get().dossiers
    set((state) => ({
      dossiers: state.dossiers.map(d => d.id === id ? { ...d, ...data, updated_at: new Date().toISOString() } : d)
    }))
    const result = await datastore.updateDossier(id, data)
    if (result.error) {
      console.error('[store] Erreur mise à jour dossier Supabase, rollback:', result.error)
      set({ dossiers: snapshot })
    }
  },

  deleteDossier: async (id) => {
    const dossier = get().dossiers.find(d => d.id === id)
    if (!dossier) return
    // Archiver au lieu de supprimer si terminé ou déjà archivé
    if (dossier.statut === 'termine' || dossier.statut === 'archive') {
      return get().archiverDossierAutomatique(id)
    }
    const result = await datastore.deleteDossier(id)
    if (result.error) {
      console.error('[store] Erreur suppression dossier Supabase:', result.error)
    }
    set((state) => ({
      dossiers: state.dossiers.filter(d => d.id !== id),
      currentDossier: state.currentDossier?.id === id ? null : state.currentDossier,
    }))
  },

  getDossiersByInspecteur: (inspecteurId) => get().dossiers.filter(d =>
    d.inspecteur_id === inspecteurId ||
    d.assignments?.some(a => a.inspecteur_id === inspecteurId)
  ),

  getDossiersUrgents: () => get().dossiers.filter(d => d.statut === 'en_cours' || d.statut === 'en_attente'),

  archiverDossierAutomatique: async (dossierId) => {
    const state = get()
    const dossier = state.dossiers.find((d) => d.id === dossierId)
    if (!dossier || dossier.statut !== 'termine') return
    const now = new Date().toISOString()
    const entry = registreUtils.toRegistreEntryFromDossier({ ...dossier, archived_at: now }, state.aerodromes.find(a => a.id === dossier.aerodrome_id))

    await datastore.updateDossier(dossierId, { statut: 'archive', archived_at: now, updated_at: now })

    set((state) => ({
      dossiers: state.dossiers.map((d) =>
        d.id === dossierId ? { ...d, statut: 'archive', archived_at: now } : d
      ),
    }))

    // L'entrée de registre n'était ajoutée qu'au state local : elle
    // disparaissait au rechargement (les dossiers archivés ne sont pas
    // rechargés) et le Registre ne conservait pas la trace de l'archivage.
    //
    // On persiste directement avec l'id du dossier comme id d'entrée :
    // l'upsert est alors idempotent (double clic, ré-archivage après
    // restauration) sans dépendre du cache local. Le cache pouvait en effet
    // contenir une entrée fantôme issue de l'ancien code (ajout local jamais
    // persisté), ce qui faisait sauter l'archivage via la déduplication.
    const entreeRegistre = {
      ...entry,
      id: dossierId,
      created_at: now,
      timeline: entry.timeline || [],
    } as RegistreEntry
    const saved = await datastore.saveRegistreEntry(entreeRegistre)
    if (saved.error) {
      console.error('[store] Erreur sauvegarde registre Supabase:', saved.error)
      return
    }
    set((state) => ({
      registreEntries: [
        ...(state.registreEntries || []).filter(
          e => !(e.source_id === dossierId && e.source_type === 'dossier'),
        ),
        (saved.data as RegistreEntry) || entreeRegistre,
      ],
    }))
  },

  restaurerDossier: async (dossierId) => {
    await datastore.updateDossier(dossierId, { statut: 'termine', archived_at: undefined, updated_at: new Date().toISOString() })
    set((state) => ({
      dossiers: state.dossiers.map((d) =>
        d.id === dossierId && d.statut === 'archive'
          ? { ...d, statut: 'termine', archived_at: undefined }
          : d
      ),
    }))
  },

  addAssignment: async (dossierId, assignment) => {
    const now = new Date().toISOString()
    const newAssignment: DossierAssignment = {
      id: crypto.randomUUID(),
      ...assignment,
      statut: 'attribue',
      progression: 0,
      date_attribution: now,
      feedbacks: [],
      collaborateurs: [],
      preuves: [],
      historique: [{ date: now, action: `Attribué à ${assignment.inspecteur_nom}`, details: '' }],
    }
    const auteur = get().user?.nom || 'Système'

    set((state) => {
      const dossier = state.dossiers.find(d => d.id === dossierId)
      if (!dossier) return state
      return {
        dossiers: state.dossiers.map(d =>
          d.id === dossierId
            ? {
                ...d,
                assignments: [...(d.assignments || []), newAssignment],
                historique: [...d.historique, { date: now, action: `Attribution à ${assignment.inspecteur_nom}`, utilisateur: auteur }],
                updated_at: now,
              }
            : d
        ),
      }
    })

    // Persister les assignments dans Supabase
    const updatedDossier = get().dossiers.find(d => d.id === dossierId)
    if (updatedDossier) {
      const result = await datastore.updateDossier(dossierId, {
        assignments: updatedDossier.assignments,
        updated_at: now,
      })
      if (result.error) {
        console.error('[store] Erreur persistance assignment Supabase:', result.error)
      }
    }
    // Alignement unification : notifier l'assigné (comme les autres processus).
    storeEvents.emit('notification:envoyer', {
      user_id: assignment.inspecteur_id,
      type: 'info',
      title: `Dossier assigné - ${updatedDossier?.reference || ''}`,
      message: `« ${updatedDossier?.titre || ''} » vous est attribué. Accusez réception puis traitez.`,
      canal: 'in_app',
      link: '/?module=dossiers',
    })
    // Email d'assignation (Brevo + signature SGDA/AERORISQ).
    const inspecteur = get().getUtilisateur?.(assignment.inspecteur_id)
    envoyerEmailUtilisateur({
      user: inspecteur,
      subject: `SGDA - Dossier assigné - ${updatedDossier?.reference || ''}`,
      template: 'dossier-assigne',
      data: {
        reference: updatedDossier?.reference || '',
        titre: updatedDossier?.titre || '',
        date_limite: updatedDossier?.date_limite
          ? new Date(updatedDossier.date_limite).toLocaleDateString('fr-FR')
          : undefined,
        lien: '/?module=dossiers',
      },
      link: '/?module=dossiers',
      context: { evenement: 'dossier_assigne', dossier_id: dossierId, reference: updatedDossier?.reference },
    })
  },

  updateAssignment: async (dossierId, assignmentId, data) => {
    const state = get()
    const now = new Date().toISOString()
    const dossier = state.dossiers.find(d => d.id === dossierId)
    if (!dossier) return

    const updatedAssignments = dossier.assignments.map(a => {
      if (a.id !== assignmentId) return a
      // `data.historique` peut contenir tout l'historique (append depuis une
      // copie locale) ou seulement les nouvelles entrées : on dédoublonne
      // sinon chaque mise à jour duplique l'historique entier.
      return {
        ...a,
        ...data,
        historique: fusionnerHistorique(a.historique, data.historique),
      }
    })
    const total = updatedAssignments.reduce((s, a) => s + a.progression, 0)
    const dossierProgression = Math.round(total / Math.max(updatedAssignments.length, 1))
    // Dès qu'un travail démarre (progression > 0), le dossier quitte
    // « En attente » : sinon il restait « En attente » jusqu'à la validation,
    // y compris pendant « En validation ».
    const nouveauStatut = dossierProgression > 0 && dossier.statut === 'en_attente'
      ? 'en_cours' as const
      : dossier.statut
    // Certaines bases portent encore l'ancien trigger qui réserve la
    // transition de statut à l'admin : on tente avec le statut puis on
    // retombe sur assignments/progression (statut effectif dérivé côté UI).
    const payloadBase = { assignments: updatedAssignments, progression: dossierProgression, updated_at: now }
    let result = await datastore.updateDossier(dossierId, { ...payloadBase, statut: nouveauStatut })
    if (result.error && nouveauStatut !== dossier.statut) {
      result = await datastore.updateDossier(dossierId, payloadBase)
    }
    if (result.error) console.error('[store] Erreur persistance updateAssignment:', result.error)
    set((state) => ({
      dossiers: state.dossiers.map(d =>
        d.id === dossierId ? { ...d, assignments: updatedAssignments, progression: dossierProgression, statut: nouveauStatut, updated_at: now } : d
      ),
    }))

    // L'admin suit le dossier : dès que le travail entre en validation (fin de
    // traitement par l'inspecteur), tous les administrateurs sont notifiés.
    const avant = dossier.assignments.find(a => a.id === assignmentId)
    const apres = updatedAssignments.find(a => a.id === assignmentId)
    if (apres && avant?.statut !== 'en_validation' && apres.statut === 'en_validation') {
      get().utilisateurs
        ?.filter(u => u.role === 'admin')
        .forEach(admin => {
          storeEvents.emit('notification:envoyer', {
            user_id: admin.id,
            type: 'info',
            title: `Dossier à valider — ${dossier.reference}`,
            message: `${apres.inspecteur_nom} a soumis « ${dossier.titre} » pour validation.`,
            canal: 'in_app',
            link: '/?module=dossiers',
          })
        })
    }
  },

  reassignAssignment: async (dossierId, assignmentId, newInspecteurId, newInspecteurNom, motif) => {
    const state = get()
    const now = new Date().toISOString()
    const auteur = state.user?.nom || 'Système'
    const updatedAssignments: DossierAssignment[] = (state.dossiers.find(d => d.id === dossierId)?.assignments.map(a =>
      a.id === assignmentId
        ? {
            ...a,
            inspecteur_id: newInspecteurId,
            inspecteur_nom: newInspecteurNom,
            statut: 'attribue' as const,
            // Le nouvel inspecteur reprend le dossier à zéro : il doit
            // accuser réception, traiter et fournir ses propres preuves.
            progression: 0 as const,
            preuves: [],
            accuse_reception: undefined,
            reassigne_de: {
              from_inspecteur_id: a.inspecteur_id,
              from_inspecteur_nom: a.inspecteur_nom,
              date: now,
              motif,
            },
            historique: [...a.historique, { date: now, action: `Réassigné à ${newInspecteurNom}`, details: motif }],
            feedbacks: [...a.feedbacks, {
              id: crypto.randomUUID(),
              auteur_id: auteur,
              auteur_nom: auteur,
              role: 'chef',
              type: 'info',
              message: `Réassignation: ${motif}`,
              date: now,
            }],
          }
        : a
    ) || []) as DossierAssignment[]
    const total = updatedAssignments.reduce((s, a) => s + a.progression, 0)
    const dossierProgression = Math.round(total / Math.max(updatedAssignments.length, 1))
    const result = await datastore.updateDossier(dossierId, { assignments: updatedAssignments, progression: dossierProgression, updated_at: now })
    if (result.error) console.error('[store] Erreur persistance reassignAssignment:', result.error)
    set((state) => {
      const dossier = state.dossiers.find(d => d.id === dossierId)
      if (!dossier) return state
      return {
        dossiers: state.dossiers.map(d =>
          d.id === dossierId
            ? {
                ...d,
                assignments: updatedAssignments,
                progression: dossierProgression,
                historique: [...d.historique, { date: now, action: `Réassignation du dossier à ${newInspecteurNom}`, utilisateur: auteur, commentaire: motif }],
                updated_at: now,
              }
            : d
        ),
      }
    })

    // Le nouvel inspecteur doit être prévenu de la réassignation.
    const dossierReassigne = state.dossiers.find(d => d.id === dossierId)
    storeEvents.emit('notification:envoyer', {
      user_id: newInspecteurId,
      type: 'info',
      title: `Dossier réassigné - ${dossierReassigne?.reference || ''}`,
      message: `« ${dossierReassigne?.titre || ''} » vous est attribué. Motif : ${motif}`,
      canal: 'in_app',
      link: '/?module=dossiers',
    })
    envoyerEmailUtilisateur({
      user: get().getUtilisateur?.(newInspecteurId),
      subject: `SGDA - Dossier réassigné - ${dossierReassigne?.reference || ''}`,
      template: 'dossier-assigne',
      data: {
        reference: dossierReassigne?.reference || '',
        titre: dossierReassigne?.titre || '',
        date_limite: dossierReassigne?.date_limite
          ? new Date(dossierReassigne.date_limite).toLocaleDateString('fr-FR')
          : undefined,
        motif,
        lien: '/?module=dossiers',
      },
      link: '/?module=dossiers',
      context: { evenement: 'dossier_reassigne', dossier_id: dossierId, motif },
    })
  },

  addAssignmentFeedback: async (dossierId, assignmentId, feedback) => {
    const state = get()
    const now = new Date().toISOString()
    const newFeedback: DossierFeedback = { id: crypto.randomUUID(), date: now, ...feedback }
    const updatedAssignments = state.dossiers.find(d => d.id === dossierId)?.assignments.map(a =>
      a.id === assignmentId
        ? { ...a, feedbacks: [...a.feedbacks, newFeedback], historique: [...a.historique, { date: now, action: `Feedback: ${feedback.type}`, details: feedback.message }] }
        : a
    ) || []
    const result = await datastore.updateDossier(dossierId, { assignments: updatedAssignments, updated_at: now })
    if (result.error) console.error('[store] Erreur persistance addAssignmentFeedback:', result.error)
    set((state) => ({
      dossiers: state.dossiers.map(d =>
        d.id === dossierId ? { ...d, assignments: updatedAssignments, updated_at: now } : d
      ),
    }))

    // L'inspecteur reçoit le feedback du chef (demande de modification, etc.).
    const cible = updatedAssignments.find(a => a.id === assignmentId)
    const dossierCible = state.dossiers.find(d => d.id === dossierId)
    if (cible) {
      storeEvents.emit('notification:envoyer', {
        user_id: cible.inspecteur_id,
        type: feedback.type === 'demande_modification' || feedback.type === 'retour_travail' ? 'warning' : 'info',
        title: `Feedback dossier — ${dossierCible?.reference || ''}`,
        message: feedback.message,
        canal: 'in_app',
        link: '/?module=dossiers',
      })
    }
  },

  addAssignmentCollaborateur: (dossierId, assignmentId, collaborateur) => set((state) => {
    const now = new Date().toISOString()
    const newCollab: DossierCollaborateur = { date: now, ...collaborateur }
    return {
      dossiers: state.dossiers.map(d =>
        d.id === dossierId
          ? {
              ...d,
              assignments: d.assignments.map(a =>
                a.id === assignmentId
                  ? { ...a, collaborateurs: [...a.collaborateurs, newCollab], historique: [...a.historique, { date: now, action: `Collaboration: ${collaborateur.inspecteur_nom} sollicité`, details: collaborateur.motif }] }
                  : a
              ),
              updated_at: now,
            }
          : d
      ),
    }
  }),

  accuserReceptionAssignment: async (dossierId, assignmentId, commentaire) => {
    const state = get()
    const now = new Date().toISOString()
    const dossier = state.dossiers.find(d => d.id === dossierId)
    const updatedAssignments = dossier?.assignments.map(a =>
      a.id === assignmentId
        ? { ...a, statut: 'accuse' as const, accuse_reception: { date: now, commentaire }, historique: [...a.historique, { date: now, action: 'Accusé réception', details: commentaire }] }
        : a
    ) || []
    // L'accusé de réception marque le démarrage du traitement : sans ce
    // passage le dossier restait « En attente » alors que l'inspecteur avait
    // commencé (même règle que updateAssignment pour progression > 0).
    const nouveauStatut = dossier?.statut === 'en_attente' ? 'en_cours' as const : undefined
    const payloadBase = { assignments: updatedAssignments, updated_at: now }
    let result = nouveauStatut
      ? await datastore.updateDossier(dossierId, { ...payloadBase, statut: nouveauStatut })
      : await datastore.updateDossier(dossierId, payloadBase)
    if (result.error && nouveauStatut) {
      // Compatibilité avec l'ancien trigger SQL (statut réservé admin) :
      // l'assignation reste persistée, le statut effectif est dérivé côté UI.
      result = await datastore.updateDossier(dossierId, payloadBase)
    }
    if (result.error) console.error('[store] Erreur persistance accuserReception:', result.error)
    set((state) => ({
      dossiers: state.dossiers.map(d =>
        d.id === dossierId
          ? { ...d, assignments: updatedAssignments, ...(nouveauStatut ? { statut: nouveauStatut } : {}), updated_at: now }
          : d
      ),
    }))

    // L'admin suit le dossier : l'accusé de réception lui est notifié.
    const inspecteurNom = dossier?.assignments.find(a => a.id === assignmentId)?.inspecteur_nom
    get().utilisateurs
      ?.filter(u => u.role === 'admin')
      .forEach(admin => {
        storeEvents.emit('notification:envoyer', {
          user_id: admin.id,
          type: 'success',
          title: `Accusé de réception — ${dossier?.reference || ''}`,
          message: `${inspecteurNom || 'L’inspecteur'} a accusé réception du dossier « ${dossier?.titre || ''} ».`,
          canal: 'in_app',
          link: '/?module=dossiers',
        })
      })
  },

  enregistrerAnalyseIA: async (dossierId, nomFichier, analyse) => {
    const now = new Date().toISOString()
    const dossier = get().dossiers.find(d => d.id === dossierId)
    if (!dossier) return
    const analyses = { ...(dossier.analyses_ia || {}), [nomFichier]: analyse }
    await datastore.updateDossier(dossierId, { analyses_ia: analyses, updated_at: now })
    set((state) => ({
      dossiers: state.dossiers.map(d =>
        d.id === dossierId ? { ...d, analyses_ia: analyses, updated_at: now } : d
      ),
    }))
  },

  setChecklistTraitement: async (dossierId, items) => {
    const now = new Date().toISOString()
    const dossier = get().dossiers.find(d => d.id === dossierId)
    if (!dossier) return
    await datastore.updateDossier(dossierId, { checklist_traitement: items, checklist_generee_le: now, updated_at: now })
    set((state) => ({
      dossiers: state.dossiers.map(d =>
        d.id === dossierId ? { ...d, checklist_traitement: items, checklist_generee_le: now, updated_at: now } : d
      ),
    }))
  },

  mettreAJourItemChecklist: async (dossierId, itemId, resultat, commentaire) => {
    const now = new Date().toISOString()
    const dossier = get().dossiers.find(d => d.id === dossierId)
    if (!dossier) return
    const items = (dossier.checklist_traitement || []).map(i =>
      i.id === itemId ? { ...i, resultat, commentaire } : i
    )
    await datastore.updateDossier(dossierId, { checklist_traitement: items, updated_at: now })
    set((state) => ({
      dossiers: state.dossiers.map(d =>
        d.id === dossierId ? { ...d, checklist_traitement: items, updated_at: now } : d
      ),
    }))
  },

  ajouterFormulaireDossier: async (dossierId, formulaire) => {
    const now = new Date().toISOString()
    const dossier = get().dossiers.find(d => d.id === dossierId)
    if (!dossier) return
    const newFormulaire: DossierFormulaire = { id: crypto.randomUUID(), date_upload: now, ...formulaire }
    const formulaires = [...(dossier.formulaires || []), newFormulaire]
    await datastore.updateDossier(dossierId, { formulaires, updated_at: now })
    set((state) => ({
      dossiers: state.dossiers.map(d =>
        d.id === dossierId ? { ...d, formulaires, updated_at: now } : d
      ),
    }))
  },

  retirerFormulaireDossier: async (dossierId, formulaireId) => {
    const now = new Date().toISOString()
    const dossier = get().dossiers.find(d => d.id === dossierId)
    if (!dossier) return
    const formulaires = (dossier.formulaires || []).filter(f => f.id !== formulaireId)
    await datastore.updateDossier(dossierId, { formulaires, updated_at: now })
    set((state) => ({
      dossiers: state.dossiers.map(d =>
        d.id === dossierId ? { ...d, formulaires, updated_at: now } : d
      ),
    }))
  },

  evaluerTravailInspecteur: async (dossierId, assignmentId, decision, commentaire) => {
    const state = get()
    const now = new Date().toISOString()
    const auteur = state.user?.nom || 'Chef'
    const dossier = state.dossiers.find(d => d.id === dossierId)
    if (!dossier) return

    const updatedAssignments = dossier.assignments.map(a => {
      if (a.id !== assignmentId) return a
      if (decision === 'valide') {
        return {
          ...a,
          statut: 'valide' as const,
          historique: [...a.historique, { date: now, action: 'Travail validé par le chef', details: commentaire }],
          feedbacks: [...a.feedbacks, { id: crypto.randomUUID(), date: now, auteur_id: state.user?.id || '', auteur_nom: auteur, role: 'chef' as const, type: 'validation' as const, message: commentaire || 'Travail validé' }],
        }
      }
      return {
        ...a,
        statut: 'en_cours' as const,
        // Travail renvoyé : le dossier n'est plus « terminé à 100 % ». Sans ce
        // retour au palier précédent, l'UI affichait « En cours · 100 % » et
        // l'inspecteur ne voyait pas qu'il devait resoumettre.
        progression: 75 as const,
        historique: [...a.historique, { date: now, action: 'Travail retourné pour corrections', details: commentaire }],
        feedbacks: [...a.feedbacks, { id: crypto.randomUUID(), date: now, auteur_id: state.user?.id || '', auteur_nom: auteur, role: 'chef' as const, type: 'retour_travail' as const, message: commentaire || 'Corrections demandées' }],
      }
    })

    const allValides = updatedAssignments.length > 0 && updatedAssignments.every(a => a.statut === 'valide' || a.statut === 'termine')
    const nouveauStatut = allValides ? ('termine' as const) : dossier.statut
    // Un « Retourner » fait redescendre l'assignation à 75 % : la progression
    // du dossier doit suivre, sinon il restait affiché à 100 %.
    const dossierProgression = Math.round(
      updatedAssignments.reduce((s, a) => s + a.progression, 0) / Math.max(updatedAssignments.length, 1),
    )

    const result = await datastore.updateDossier(dossierId, {
      assignments: updatedAssignments,
      progression: dossierProgression,
      statut: nouveauStatut,
      updated_at: now,
      historique: [...dossier.historique, { date: now, action: decision === 'valide' ? `Travail de ${auteur} validé` : `Travail retourné pour corrections`, utilisateur: auteur, commentaire }],
    })
    if (result.error) console.error('[store] Erreur persistance evaluerTravailInspecteur:', result.error)
    set((state) => ({
      dossiers: state.dossiers.map(d =>
        d.id === dossierId
          ? { ...d, assignments: updatedAssignments, progression: dossierProgression, statut: nouveauStatut, updated_at: now, historique: [...d.historique, { date: now, action: decision === 'valide' ? `Travail de ${auteur} validé` : `Travail retourné pour corrections`, utilisateur: auteur, commentaire }] }
          : d
      ),
    }))

    // L'inspecteur est informé de la décision du chef (validation ou retour).
    const cible = updatedAssignments.find(a => a.id === assignmentId)
    if (cible) {
      storeEvents.emit('notification:envoyer', {
        user_id: cible.inspecteur_id,
        type: decision === 'valide' ? 'success' : 'warning',
        title: decision === 'valide'
          ? `Travail validé — ${dossier.reference}`
          : `Corrections demandées — ${dossier.reference}`,
        message: decision === 'valide'
          ? `Votre traitement du dossier « ${dossier.titre} » a été validé.`
          : `Le dossier « ${dossier.titre} » vous est retourné pour corrections${commentaire ? ` : ${commentaire}` : '.'}`,
        canal: 'in_app',
        link: '/?module=dossiers',
      })
    }
  },

  verifierRappelsDossiers: () => {
    const state = get()
    const maintenant = new Date()
    const dossiersActifs = state.dossiers.filter(d => d.statut === 'en_cours' || d.statut === 'en_attente')
    dossiersActifs.forEach(dossier => {
      // Décision pure (lib/vigie) — la tranche applique.
      const decision = evaluerRappelsDossier(dossier, maintenant)
      if (decision.notifierRetard) {
        const assignes = dossier.assignments?.filter(a => a.statut !== 'termine' && a.statut !== 'valide') || []
        assignes.forEach(a => {
          storeEvents.emit('notification:envoyer', {
            user_id: a.inspecteur_id, type: 'danger', title: 'Dossier en retard',
            message: `Dossier ${dossier.reference} — ${dossier.titre} : délai dépassé`,
            canal: 'in_app',
            link: '/?module=dossiers',
          })
          envoyerEmailUtilisateur({
            user: state.getUtilisateur?.(a.inspecteur_id),
            subject: `SGDA - Dossier en retard - ${dossier.reference}`,
            template: 'dossier-rappel',
            data: {
              reference: dossier.reference,
              titre: dossier.titre,
              date_limite: dossier.date_limite ? new Date(dossier.date_limite).toLocaleDateString('fr-FR') : undefined,
              retard: true,
              lien: '/?module=dossiers',
            },
            link: '/?module=dossiers',
            context: { evenement: 'dossier_retard', dossier_id: dossier.id, reference: dossier.reference },
          })
        })
        if (dossier.created_by) {
          storeEvents.emit('notification:envoyer', {
            user_id: dossier.created_by, type: 'danger', title: 'Dossier en retard',
            message: `Dossier ${dossier.reference} — ${dossier.titre} : délai dépassé`,
            canal: 'in_app',
          })
        }
        set((s) => ({ dossiers: s.dossiers.map(d => d.id === dossier.id ? { ...d, _retard_notifie: true } : d) }))
      }
      decision.seuils.forEach(seuil => {
        const key = `_rappel_j${seuil}`
        const assignes = dossier.assignments?.filter(a => a.statut !== 'termine' && a.statut !== 'valide') || []
        assignes.forEach(a => {
          storeEvents.emit('notification:envoyer', {
            user_id: a.inspecteur_id, type: 'warning', title: `Échéance J-${seuil}`,
            message: `Dossier ${dossier.reference} — ${dossier.titre} : échéance dans ${seuil} jours`,
            canal: 'in_app',
            link: '/?module=dossiers',
          })
          envoyerEmailUtilisateur({
            user: state.getUtilisateur?.(a.inspecteur_id),
            subject: `SGDA - Rappel échéance J-${seuil} - ${dossier.reference}`,
            template: 'dossier-rappel',
            data: {
              reference: dossier.reference,
              titre: dossier.titre,
              date_limite: dossier.date_limite ? new Date(dossier.date_limite).toLocaleDateString('fr-FR') : undefined,
              jours: seuil,
              lien: '/?module=dossiers',
            },
            link: '/?module=dossiers',
            context: { evenement: 'dossier_echeance', dossier_id: dossier.id, reference: dossier.reference, jours: seuil },
          })
        })
        set((s) => ({ dossiers: s.dossiers.map(d => d.id === dossier.id ? { ...d, [key]: true } : d) }))
      })
    })
  },
})
