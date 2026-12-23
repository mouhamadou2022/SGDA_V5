// lib/documents/rapports/index.ts
// MOTEUR PARTAGÉ DES RAPPORTS ANACIM — SOURCE UNIQUE.
// Modèle normalisé, paquets de données réels, charte typographique (titres 14,
// sous-titres 13, corps 12), logo ANACIM, rendus PDF et Word (page de garde,
// sommaire, résumé exécutif, en-tête ANACIM, pagination).
// Tous les modules et le copilote IA passent par ce point unique.

'use client'

export * from './theme'
export * from './modele'
export * from './donnees'
export * from './depuisPaquet'
export {
  chargerLogoAnacim,
  chargerLogoAerorisq,
  reinitialiserCacheLogoAnacim,
  type LogoAnacim,
  type LogoAerorisq,
} from './logo'
export { construireSommaire, rendreRapportIAPdf } from './renduPdf'
export { construireSommaireRapportWord, rendreRapportIAWord } from './renduWord'

export { rendreRapportIAPdf as rendreRapportPdf } from './renduPdf'
export { rendreRapportIAWord as rendreRapportWord } from './renduWord'
