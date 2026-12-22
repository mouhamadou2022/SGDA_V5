import { authFetch } from '@/lib/api/authFetch'
// lib/store/exemptionsSlice.ts — Phase 2 (monolithe modulaire)
// Tranche Exemptions extraite du store monolithique, comportement identique.
// Règles : ce slice ne lit/écrit que ses propres clés (exemptions).
// Les consommateurs inter-slices (ex. recalcul risque) appellent ses
// sélecteurs publics (getExemptionsActives) — jamais son état brut.
// Les hooks React (useExemptionsBy*) restent dans lib/store.ts car ils
// dépendent de useAppStore (cycle d'import interdit ici).

import type { StateCreator } from 'zustand'
import type { AppStore } from '../store'
import { storeEvents } from './eventBus'
import { estExemptionActive } from '../exemptions'

/**
 * Clés d'exemption impactant le C3 (via calculateC3WithExemptions).
 * Le recalcul lui-même écrit `dernier_recalcul_risque` /
 * `dernier_score_c3_ajuste` via updateExemption : ces clés seules ne
 * doivent JAMAIS redéclencher (garde anti-boucle).
 */
const CLES_RISQUE_EXEMPTION = ['statut', 'avis_final', 'mesures', 'domaines_concerne', 'date_fin_prevue', 'ecart_id', 'decision']

// ─────────────────────────────────────────────────────────────
// Types (source unique — réexportés par lib/store.ts)
// ─────────────────────────────────────────────────────────────

export interface MesureAtténuation {
  id: string;
  description: string;
  responsable: string;
  date_debut: string;
  date_fin_prevue: string;
  date_fin_reelle?: string;
  statut: 'a_venir' | 'en_cours' | 'realisee' | 'en_retard' | 'abandonnee';
  preuves?: { id: string; nom: string; url: string; date: string }[];
  commentaire_suivi?: string;
  declencher_inspection_si_retard: boolean;
  inspection_declenchee?: boolean;
  inspection_id?: string;

  // Pour apprentissage
  efficacite_suggeree?: number;
  efficacite_validee?: number;
  dernier_evenement_surveillance_id?: string;
  dernier_resultat_mise_oeuvre?: 'SA' | 'NS' | 'NV';
}

export interface Exemption {
  id: string;
  reference: string;
  parent_id?: string;
  parent_type?: 'certification' | 'homologation';
  certification_id?: string;
  homologation_id?: string;
  aerodrome_id: string;
  /** Écart que l'exploitant ne peut corriger dans les délais requis. */
  ecart_id?: string;
  /** Contraintes justifiant l'exemption (financière, topographique, etc.). */
  contraintes?: string[];
  date_demande?: string;
  domaines_concerne?: string[];
  description: string;
  etude_securite_url?: string;
  formulaire_dg_url?: string;
  // 'refusee' = valeur neutre par défaut imposée par la contrainte SQL tant
  // que l'inspecteur n'a pas statué ; l'état réel du circuit est porté par
  // workflow_statut/avis_final (la décision finale écrase cette valeur).
  decision: 'acceptee' | 'refusee' | 'acceptee_partiellement';
  numero_arrete?: string;
  date_arrete?: string;
  date_debut: string;
  date_fin?: string;
  date_fin_prevue?: string;
  duree_mois: number;
  statut: 'active' | 'expiree' | 'cloturee' | 'revoquee' | 'renouvelee';
  mesures: MesureAtténuation[];
  // Workflow instructeur (exploitant → ANACIM)
  // Cycle : dépôt → accusé → instruction → avis (favorable / à réviser /
  // défavorable). Les trois avis sont écrits par construireDecisionExemption.
  workflow_statut?: 'en_attente' | 'accuse' | 'en_cours' | 'favorable' | 'a_reviser' | 'defavorable';
  avis_final?: 'favorable' | 'a_reviser' | 'defavorable';
  // Équipe d'instruction désignée une fois (chef pilote + externes).
  responsable_id?: string;
  equipe_ids?: string[];
  chef_id?: string;
  externes?: Array<{ id: string; nom: string; specialite?: string; organisme?: string }>;
  assigne_le?: string;
  assigne_par?: string;
  valide_par?: string;
  transmis_exploitant_le?: string;
  inspecteur_commentaires?: string;
  inspecteur_fichiers?: { nom: string; url: string }[];
  date_accuse_reception?: string;
  date_decision?: string;
  dernier_recalcul_risque?: string;
  dernier_score_c3_ajuste?: number;
  created_at: string;
  updated_at: string;
  created_by?: string;
}

// ─────────────────────────────────────────────────────────────
// Interface publique du slice
// ─────────────────────────────────────────────────────────────

export interface ExemptionSlice {
  exemptions: Exemption[];
  setExemptions: (exemptions: Exemption[]) => void;
  addExemption: (exemption: Omit<Exemption, 'id' | 'created_at' | 'updated_at'>) => void;
  updateExemption: (id: string, data: Partial<Exemption>) => void;
  deleteExemption: (id: string) => void;
  getExemptionsByParent: (parentId: string) => Exemption[];
  getExemptionsByAerodrome: (aerodromeId: string) => Exemption[];
  getExemptionsActives: (aerodromeId: string) => Exemption[];
  getMesuresByExemption: (exemptionId: string) => MesureAtténuation[];
  updateMesureAtténuation: (exemptionId: string, mesureId: string, data: Partial<MesureAtténuation>) => void;
  ajouterMesureAtténuation: (exemptionId: string, mesure: Omit<MesureAtténuation, 'id'>) => void;
  /**
   * Assigne l'équipe d'instruction (une fois, modifiable) : responsable +
   * équipe + chef (+ experts externes), tracés et notifiés. Réservé à
   * l'admin côté UI.
   */
  assignerEquipeExemption: (
    exemptionId: string,
    assignation: {
      responsable_id?: string
      equipe_ids?: string[]
      chef_id?: string
      externes?: Array<{ id: string; nom: string; specialite?: string; organisme?: string }>
    },
  ) => void;
  /**
   * Décision finale (chef ou admin) : avis + statuts + valide_par +
   * retransmission exploitant (notif + email best-effort).
   */
  deciderExemption: (
    exemptionId: string,
    avis: 'favorable' | 'a_reviser' | 'defavorable',
    details?: { commentaires?: string; fichiers?: { nom: string; url: string }[] },
  ) => void;
}

// ─────────────────────────────────────────────────────────────
// Créateur (composé dans lib/store.ts via ...createExemptionsSlice)
// ─────────────────────────────────────────────────────────────

export const createExemptionsSlice: StateCreator<AppStore, [], [], ExemptionSlice> = (set, get) => ({
  exemptions: [],

  setExemptions: (exemptions) => set({ exemptions }),

  addExemption: (exemption) => {
    const nouvelle: Exemption = {
      ...exemption,
      date_fin_prevue: exemption.date_fin_prevue || exemption.date_fin,
      ecart_id: exemption.ecart_id,
      contraintes: exemption.contraintes || [],
      id: crypto.randomUUID(),
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    } as Exemption
    set((state) => ({ exemptions: [...state.exemptions, nouvelle] }))
    if ((nouvelle as Exemption).aerodrome_id) {
      storeEvents.emit('risque:recalcul-demande', { aerodrome_id: (nouvelle as Exemption).aerodrome_id as string })
    }
    // Sync serveur best-effort (Phase 3) : le local reste la source de
    // vérité immédiate — un échec réseau ne bloque jamais l'UI.
    import('../datastore').then(({ createExemption }) => {
      createExemption(nouvelle).then(r => {
        if (r.error) console.error('[exemptions] Sync création échouée:', r.error)
      }).catch(() => {})
    }).catch(() => {})
  },

  updateExemption: (id, data) => {
    const avant = get().exemptions.find(e => e.id === id)
    set((state) => ({
      exemptions: state.exemptions.map(e => e.id === id ? { ...e, ...data, updated_at: new Date().toISOString() } : e)
    }))
    // Dynamisme C3 — sauf écritures de traçabilité du recalcul lui-même.
    if (avant?.aerodrome_id && Object.keys(data || {}).some(k => CLES_RISQUE_EXEMPTION.includes(k))) {
      storeEvents.emit('risque:recalcul-demande', { aerodrome_id: avant.aerodrome_id })
    }
    import('../datastore').then(({ updateExemption }) => {
      updateExemption(id, data).then(r => {
        if (r.error) console.error('[exemptions] Sync mise à jour échouée:', r.error)
      }).catch(() => {})
    }).catch(() => {})
  },

  deleteExemption: (id) => {
    const avant = get().exemptions.find(e => e.id === id)
    set((state) => ({
      exemptions: state.exemptions.filter(e => e.id !== id)
    }))
    if (avant?.aerodrome_id) {
      storeEvents.emit('risque:recalcul-demande', { aerodrome_id: avant.aerodrome_id })
    }
    import('../datastore').then(({ deleteExemption }) => {
      deleteExemption(id).then(r => {
        if (r.error) console.error('[exemptions] Sync suppression échouée:', r.error)
      }).catch(() => {})
    }).catch(() => {})
  },

  getExemptionsByAerodrome: (aerodromeId) => {
    return get().exemptions.filter(e => e.aerodrome_id === aerodromeId);
  },

  getExemptionsByParent: (parentId) => {
    return get().exemptions.filter(e => e.parent_id === parentId);
  },

  getExemptionsActives: (aerodromeId) => {
    const now = new Date();
    return get().exemptions.filter(e =>
      e.aerodrome_id === aerodromeId &&
      e.statut === 'active' &&
      // Seules les exemptions ACCORDÉES comptent dans le risque : une demande
      // déposée (statut 'active' par défaut côté SQL, décision neutre
      // 'refusee') ne doit pas gonfler C3 avant l'avis de l'inspecteur.
      // Constaté sur EX-HOMO-GOGG-2026-22 : score 84 → 85 dès le dépôt.
      estExemptionActive(e, now)
    );
  },

  getMesuresByExemption: (exemptionId) => {
    const exemption = get().exemptions.find(e => e.id === exemptionId);
    return exemption?.mesures || [];
  },

  updateMesureAtténuation: (exemptionId, mesureId, data) => {
    const avant = get().exemptions.find(e => e.id === exemptionId)
    set((state) => ({
      exemptions: state.exemptions.map(e =>
        e.id === exemptionId
          ? {
              ...e,
              mesures: e.mesures.map(m => m.id === mesureId ? { ...m, ...data } : m),
              updated_at: new Date().toISOString()
            }
          : e
      )
    }))
    // Efficacité des mesures → C3 : recalcul via bus.
    if (avant?.aerodrome_id) {
      storeEvents.emit('risque:recalcul-demande', { aerodrome_id: avant.aerodrome_id })
    }
    // Persistance des mesures (suivi continu, y compris après décision).
    const mesures = get().exemptions.find(e => e.id === exemptionId)?.mesures
    if (mesures) {
      import('../datastore').then(({ updateExemption }) => {
        updateExemption(exemptionId, { mesures }).then(r => {
          if (r.error) console.error('[exemptions] Sync mesure échouée:', r.error)
        }).catch(() => {})
      }).catch(() => {})
    }
  },

  ajouterMesureAtténuation: (exemptionId, mesure) => {
    const avant = get().exemptions.find(e => e.id === exemptionId)
    set((state) => ({
      exemptions: state.exemptions.map(e =>
        e.id === exemptionId
          ? {
              ...e,
              mesures: [...e.mesures, { ...mesure, id: crypto.randomUUID() }],
              updated_at: new Date().toISOString()
            }
          : e
      )
    }))
    if (avant?.aerodrome_id) {
      storeEvents.emit('risque:recalcul-demande', { aerodrome_id: avant.aerodrome_id })
    }
    // Persistance des mesures (suivi continu, y compris après décision).
    const mesures = get().exemptions.find(e => e.id === exemptionId)?.mesures
    if (mesures) {
      import('../datastore').then(({ updateExemption }) => {
        updateExemption(exemptionId, { mesures }).then(r => {
          if (r.error) console.error('[exemptions] Sync mesure échouée:', r.error)
        }).catch(() => {})
      }).catch(() => {})
    }
  },

  assignerEquipeExemption: (exemptionId, assignation) => {
    const ex = get().exemptions.find(e => e.id === exemptionId)
    if (!ex) return
    const auteur = get().user
    const auteurNom = auteur ? `${auteur.prenom || ''} ${auteur.nom || ''}`.trim() || 'Admin' : 'Admin'
    const now = new Date().toISOString()
    get().updateExemption(exemptionId, {
      responsable_id: assignation.responsable_id,
      equipe_ids: assignation.equipe_ids ?? [],
      chef_id: assignation.chef_id,
      externes: assignation.externes ?? [],
      assigne_le: now,
      assigne_par: auteurNom,
    } as Partial<Exemption>)
    const dests = [...new Set([
      assignation.responsable_id, ...(assignation.equipe_ids || []), assignation.chef_id,
    ].filter(Boolean))] as string[]
    for (const userId of dests) {
      get().addNotification({
        user_id: userId,
        type: 'info',
        title: `Instruction exemption ${ex.reference}`,
        message: 'Vous faites partie de l’équipe d’instruction.',
        canal: 'in_app',
      })
    }
  },

  deciderExemption: (exemptionId, avis, details) => {
    const ex = get().exemptions.find(e => e.id === exemptionId)
    if (!ex) return
    const now = new Date().toISOString()
    const validePar = get().user?.id
    const patch = construireDecisionExemption(avis, details, now, validePar)
    get().updateExemption(exemptionId, patch as Partial<Exemption>)
    // Retransmission : exploitants rattachés au site (notif + email best-effort).
    const aero = get().aerodromes.find(a => a.id === ex.aerodrome_id)
    const ops = get().utilisateurs.filter(u =>
      u.aerodrome_id === ex.aerodrome_id &&
      ['focal_operator', 'dg_operator', 'staff_operator'].includes(u.role ?? ''),
    )
    const titre = `Exemption ${avis === 'favorable' ? 'acceptée' : avis === 'a_reviser' ? 'à réviser' : 'refusée'} — ${ex.reference}`
    const message = `${aero?.code_oaci || ''} : ${details?.commentaires || 'voir les commentaires d’instruction dans votre portail.'}`
    for (const op of ops) {
      get().addNotification({ user_id: op.id, type: avis === 'defavorable' ? 'danger' : avis === 'a_reviser' ? 'warning' : 'success', title: titre, message, canal: 'in_app' })
      const emailTo = op.notification_email || op.email
      if (emailTo && op.notifications_email !== false) {
        authFetch('/api/notifications/email', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            to: emailTo,
            subject: `SGDA - ${titre}`,
            message: `Bonjour ${op.prenom || 'Exploitant'},\n\n${message}\n\nCordialement,\nANACIM - SGDA`,
          }),
        }).catch(() => {})
      }
    }
  },
});

/**
 * Construit le patch de décision (pur, testé) : mêmes règles que l'UI
 * historique (favorable→active/acceptee, a_reviser→sans statut, defavorable→
 * cloturee/refusee) + traçabilité valide_par + retransmission.
 */
export function construireDecisionExemption(
  avis: 'favorable' | 'a_reviser' | 'defavorable',
  details: { commentaires?: string; fichiers?: { nom: string; url: string }[] } | undefined,
  now: string,
  validePar: string | undefined,
): Record<string, unknown> {
  const base: Record<string, unknown> = {
    avis_final: avis,
    inspecteur_commentaires: details?.commentaires,
    inspecteur_fichiers: details?.fichiers || [],
    date_decision: now,
    valide_par: validePar,
    transmis_exploitant_le: now,
  }
  if (avis === 'favorable') {
    return { ...base, workflow_statut: 'favorable', statut: 'active', decision: 'acceptee' }
  }
  if (avis === 'a_reviser') {
    return { ...base, workflow_statut: 'a_reviser' }
  }
  return { ...base, workflow_statut: 'defavorable', statut: 'cloturee', decision: 'refusee' }
}
