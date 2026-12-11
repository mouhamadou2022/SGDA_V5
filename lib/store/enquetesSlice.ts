// lib/store/enquetesSlice.ts — Phase 2 (monolithe modulaire)
// Tranche Enquêtes extraite du store monolithique, comportement identique.

import type { StateCreator } from 'zustand'
import type { AppStore } from '../store'
import { storeEvents } from './eventBus'

// ─────────────────────────────────────────────────────────────
// Types (source unique — réexportés par lib/store.ts)
// ─────────────────────────────────────────────────────────────

export interface QuestionEnquete {
  id: string
  type: string
  texte: string
  options?: string[]
  obligatoire: boolean
  ordre: number
  impact_c1: boolean
}

export interface Enquete {
  id: string
  reference: string
  titre: string
  description: string
  type_enquete: string
  aerodrome_ids: string[]
  questions: QuestionEnquete[]
  deadline: string
  statut: 'brouillon' | 'active' | 'terminee' | 'archivee'
  created_by: string
  created_at: string
  updated_at: string
  /** Date de début de l'enquête (distincte de l'échéance). */
  date_debut?: string
  /** Criticité déclarée à la création. */
  criticite?: 'basse' | 'moyenne' | 'haute' | 'critique'
  /** Contexte sécurité / raison d'être de l'enquête. */
  contexte_securite?: string
  /** Impact attendu sur la sécurité. */
  impact_securite?: string
  /** Objectif stratégique visé. */
  objectif_strategique?: string
  /** Équipe pilote (chef pilote) — même principe que les autres processus. */
  responsable_id?: string
  equipe_ids?: string[]
  chef_id?: string
  assigne_le?: string
  assigne_par?: string
  cloture_par?: string
  /** Évaluation de l'enquête par l'inspecteur responsable (retour à l'admin). */
  evaluation_inspecteur?: string
  /** Avis / recommandations de l'inspecteur à l'attention de l'admin. */
  avis_inspecteur?: string
  /** en_attente : l'inspecteur doit évaluer ; retournee : l'admin peut clôturer. */
  evaluation_statut?: 'en_attente' | 'retournee'
  evalue_le?: string
  evalue_par?: string
}

export interface ReponseEnquete {
  id: string
  enquete_id: string
  aerodrome_id: string
  repondant_id: string
  repondant_nom: string
  repondant_role: string
  reponses: Record<string, unknown>
  score_c1?: number
  submitted_at: string
}

export interface StatistiquesEnquete {
  total_reponses: number
  taux_reponse: number
  score_moyen?: number
  reponses_par_question: Record<string, {
    moyenne?: number
    repartition?: Record<string, number>
  }>
}

// ─────────────────────────────────────────────────────────────
// Interface publique du slice
// ─────────────────────────────────────────────────────────────

export interface EnqueteSlice {
  enquetes: Enquete[]
  reponsesEnquetes: ReponseEnquete[]
  currentEnquete: Enquete | null
  setEnquetes: (enquetes: Enquete[]) => void
  setReponses: (reponses: ReponseEnquete[]) => void
  addEnquete: (enquete: Omit<Enquete, 'id' | 'created_at' | 'updated_at'>) => void
  updateEnquete: (id: string, data: Partial<Enquete>) => void
  deleteEnquete: (id: string) => void
  soumettreReponse: (reponse: Omit<ReponseEnquete, 'id' | 'submitted_at'>) => void
  /**
   * Assigne l'équipe pilote (une fois, modifiable) : responsable + équipe +
   * chef, tracés et notifiés. Réservé à l'admin côté UI.
   */
  assignerEquipeEnquete: (
    enqueteId: string,
    assignation: { responsable_id?: string; equipe_ids?: string[]; chef_id?: string },
  ) => void
  /**
   * Clôture l'enquête (admin, après retour de l'inspecteur) : statut terminee
   * + traçabilité. Garde-fou : s'il y a des réponses, le retour de
   * l'inspecteur responsable est obligatoire avant clôture.
   */
  cloturerEnquete: (enqueteId: string) => void
  /**
   * Retour de l'inspecteur responsable à l'admin : synthèse d'évaluation +
   * avis. Réservé au responsable désigné. L'admin est notifié et peut clôturer.
   */
  retournerEnqueteAdmin: (enqueteId: string, data: { evaluation: string; avis?: string }) => void
  getStatistiquesEnquete: (enqueteId: string) => StatistiquesEnquete
  calculerImpactC1: (reponses: ReponseEnquete[]) => number
}

// ─────────────────────────────────────────────────────────────
// Créateur (composé dans lib/store.ts via ...createEnquetesSlice)
// ─────────────────────────────────────────────────────────────

export const createEnquetesSlice: StateCreator<AppStore, [], [], EnqueteSlice> = (set, get) => ({
  enquetes: [],
  reponsesEnquetes: [],
  currentEnquete: null,

  setEnquetes: (enquetes) => set({ enquetes }),

  setReponses: (reponses) => set({ reponsesEnquetes: reponses }),

  addEnquete: (enquete) => {
    const nouvelle = { ...enquete, id: crypto.randomUUID(), created_at: new Date().toISOString(), updated_at: new Date().toISOString() } as Enquete
    set((state) => ({
      enquetes: [...state.enquetes, nouvelle]
    }))
    // Sync serveur best-effort (Phase 3) : le local reste la source de
    // vérité immédiate — un échec réseau ne bloque jamais l'UI.
    import('../datastore').then(({ createEnquete }) => {
      createEnquete(nouvelle).then(r => {
        if (r.error) console.error('[enquetes] Sync création échouée:', r.error)
      }).catch(() => {})
    }).catch(() => {})
  },

  updateEnquete: (id, data) => {
    set((state) => ({
      enquetes: state.enquetes.map(e => e.id === id ? { ...e, ...data, updated_at: new Date().toISOString() } : e)
    }))
    import('../datastore').then(({ updateEnquete }) => {
      updateEnquete(id, data).then(r => {
        if (r.error) console.error('[enquetes] Sync mise à jour échouée:', r.error)
      }).catch(() => {})
    }).catch(() => {})
  },

  deleteEnquete: (id) => {
    set((state) => ({
      enquetes: state.enquetes.filter(e => e.id !== id),
      currentEnquete: state.currentEnquete?.id === id ? null : state.currentEnquete,
    }))
    import('../datastore').then(({ deleteEnquete }) => {
      deleteEnquete(id).then(r => {
        if (r.error) console.error('[enquetes] Sync suppression échouée:', r.error)
      }).catch(() => {})
    }).catch(() => {})
  },

  assignerEquipeEnquete: (enqueteId, assignation) => {
    const enq = get().enquetes.find(e => e.id === enqueteId)
    if (!enq) return
    const auteur = get().user
    const auteurNom = auteur ? `${auteur.prenom || ''} ${auteur.nom || ''}`.trim() || 'Admin' : 'Admin'
    const now = new Date().toISOString()
    get().updateEnquete(enqueteId, {
      responsable_id: assignation.responsable_id,
      equipe_ids: assignation.equipe_ids ?? [],
      chef_id: assignation.chef_id,
      assigne_le: now,
      assigne_par: auteurNom,
    })
    const dests = [...new Set([
      assignation.responsable_id, ...(assignation.equipe_ids || []), assignation.chef_id,
    ].filter(Boolean))] as string[]
    for (const userId of dests) {
      get().addNotification({
        user_id: userId,
        type: 'info',
        title: `Enquête ${enq.reference} — équipe désignée`,
        message: `Vous pilotez l’enquête « ${enq.titre} » (désignée par ${auteurNom}).`,
        canal: 'in_app',
      })
    }
  },

  cloturerEnquete: (enqueteId) => {
    const enq = get().enquetes.find(e => e.id === enqueteId)
    if (!enq || enq.statut === 'terminee') return
    const reponses = get().reponsesEnquetes.filter(r => r.enquete_id === enqueteId)
    if (reponses.length > 0 && enq.evaluation_statut !== 'retournee') {
      console.warn('[enquetes] Clôture impossible : retour de l\'inspecteur requis avant clôture.')
      return
    }
    get().updateEnquete(enqueteId, { statut: 'terminee', cloture_par: get().user?.id })
  },

  retournerEnqueteAdmin: (enqueteId, data) => {
    const enq = get().enquetes.find(e => e.id === enqueteId)
    const user = get().user
    // Réservé au responsable désigné : l'admin déclenche, l'inspecteur évalue.
    if (!enq || !user?.id || enq.responsable_id !== user.id) return
    const now = new Date().toISOString()
    get().updateEnquete(enqueteId, {
      evaluation_inspecteur: data.evaluation,
      avis_inspecteur: data.avis,
      evaluation_statut: 'retournee',
      evalue_le: now,
      evalue_par: user.id,
    })
    const admins = (get().utilisateurs ?? []).filter(u => u.role === 'admin')
    admins.forEach(admin => {
      get().addNotification?.({
        user_id: admin.id,
        type: 'success',
        title: `Retour d'évaluation — ${enq.reference}`,
        message: `L'inspecteur a évalué l'enquête « ${enq.titre} ». Vous pouvez consulter le retour et clôturer.`,
        canal: 'in_app',
      })
    })
  },

  soumettreReponse: (reponse) => {
    const nouvelle = { ...reponse, id: crypto.randomUUID(), submitted_at: new Date().toISOString() } as ReponseEnquete
    set((state) => ({
      reponsesEnquetes: [...state.reponsesEnquetes, nouvelle]
    }))
    // Dynamisme C1 (maturité SGS via score_c1) : toute réponse, quel que soit
    // le point d'entrée (module enquêtes, portail exploitant, import).
    if (nouvelle.aerodrome_id) {
      storeEvents.emit('risque:recalcul-demande', { aerodrome_id: nouvelle.aerodrome_id })
    }
    // L'inspecteur responsable est "imputé" des réponses : on l'informe.
    const enquete = get().enquetes.find(e => e.id === nouvelle.enquete_id)
    const dests = [...new Set([enquete?.responsable_id, enquete?.chef_id].filter(Boolean))] as string[]
    dests.forEach(userId => {
      get().addNotification?.({
        user_id: userId,
        type: 'info',
        title: `Nouvelle réponse — ${enquete?.reference || 'enquête'}`,
        message: `Une réponse a été soumise pour l'enquête « ${enquete?.titre || ''} ». Vous pouvez l'évaluer.`,
        canal: 'in_app',
      })
    })
    import('../datastore').then(({ createReponseEnquete }) => {
      createReponseEnquete(nouvelle).then(r => {
        if (r.error) console.error('[enquetes] Sync réponse échouée:', r.error)
      }).catch(() => {})
    }).catch(() => {})
  },

  getStatistiquesEnquete: (enqueteId) => {
    const reponses = get().reponsesEnquetes.filter(r => r.enquete_id === enqueteId)
    const enquete = get().enquetes.find(e => e.id === enqueteId)
    const cible = enquete?.aerodrome_ids?.length || 1
    const taux = Math.round((reponses.length / cible) * 100)
    return { total_reponses: reponses.length, taux_reponse: taux, score_moyen: 0, reponses_par_question: {} } as StatistiquesEnquete
  },

  calculerImpactC1: (reponses) => {
    const scores = reponses.map((r: ReponseEnquete) => r.score_c1).filter((s: number | undefined): s is number => s !== undefined && s !== null)
    if (scores.length === 0) return 50
    const avg = scores.reduce((a: number, b: number) => a + b, 0) / scores.length
    return Math.round((avg / 5) * 100)
  },
})
