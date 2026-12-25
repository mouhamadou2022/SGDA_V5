// lib/store/iaSuggestionsSlice.ts — Phase 2 (monolithe modulaire)
// Tranche Suggestions IA extraite du store monolithique, comportement identique.

import type { StateCreator } from 'zustand'
import type { AppStore, Planning } from '../store'

// ─────────────────────────────────────────────────────────────
// Types (source unique — réexportés par lib/store.ts)
// ─────────────────────────────────────────────────────────────

export interface IaSuggestion {
  id: string;
  aerodrome_id: string;
  type: Planning['type'];
  portee: string[];
  date_debut: string;
  date_fin: string;
  equipe_ids: string[];
  chef_id: string;
  priorite: Planning['priorite'];
  objectifs: string;
  raison: string;
  confiance: number;
  source: 'risque_critique' | 'sgs_absent' | 'sgs_faible' | 'certification_fraiche' | 'homologation_fraiche' | 'ecart_actif' | 'evenement' | 'periodique' | 'declencheur_urgent';
  created_at: string;
  equipe_justification?: string;
  /** Crédit SGS conditionnel appliqué à la portée de la suggestion (0 = aucun). */
  creditSgs?: number;
  /** Justification traçable du crédit / de la suspension SGS. */
  justificationSgs?: string;
}

// ─────────────────────────────────────────────────────────────
// Interface publique du slice
// ─────────────────────────────────────────────────────────────

export interface IaSuggestionSlice {
  iaSuggestions: IaSuggestion[];
  setIaSuggestions: (suggestions: IaSuggestion[]) => void;
  addIaSuggestion: (suggestion: IaSuggestion) => void;
  removeIaSuggestion: (id: string) => void;
  clearIaSuggestions: () => void;
  getIaSuggestionsByAerodrome: (aerodromeId: string) => IaSuggestion[];
}

// ─────────────────────────────────────────────────────────────
// Créateur (composé dans lib/store.ts via ...createIaSuggestionsSlice)
// ─────────────────────────────────────────────────────────────

/** Empreinte anti-doublon d'une suggestion AERORISQ (même aérodrome, type, source et période). */
export function cleSuggestionIa(s: Pick<IaSuggestion, 'aerodrome_id' | 'type' | 'source' | 'date_debut' | 'date_fin'>): string {
  const jour = (d?: string | null) => (typeof d === 'string' ? d.slice(0, 10) : '')
  return [s.aerodrome_id, s.type, s.source || '', jour(s.date_debut), jour(s.date_fin)].join('|')
}

export const createIaSuggestionsSlice: StateCreator<AppStore, [], [], IaSuggestionSlice> = (set, get) => ({
  iaSuggestions: [],

  setIaSuggestions: (suggestions) => set({ iaSuggestions: suggestions }),

  addIaSuggestion: (suggestion) => set((state) => {
    const cle = cleSuggestionIa(suggestion)
    if (state.iaSuggestions.some(s => cleSuggestionIa(s) === cle)) return state
    return { iaSuggestions: [...state.iaSuggestions, suggestion] }
  }),

  removeIaSuggestion: (id) => set((state) => ({
    iaSuggestions: state.iaSuggestions.filter(s => s.id !== id)
  })),

  clearIaSuggestions: () => set({ iaSuggestions: [] }),

  getIaSuggestionsByAerodrome: (aerodromeId) => {
    return get().iaSuggestions.filter(s => s.aerodrome_id === aerodromeId);
  },
})
