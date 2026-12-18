// lib/a11y.ts
// Aides d'accessibilité partagées (clavier, focus).
import type { KeyboardEvent } from 'react';

/**
 * Active un élément non natif (carte, div cliquable) avec les touches Entrée et Espace,
 * comme un vrai bouton. Ignore les événements venant d'un contrôle enfant.
 */
export function clavierActivation(e: KeyboardEvent<HTMLElement>) {
  if (e.target !== e.currentTarget) return;
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    e.currentTarget.click();
  }
}
