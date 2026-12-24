// lib/documents/socle/nomFichier.ts
// Nettoie un nom de fichier/archive (accents, séparateurs, caractères réservés).

export function sanitiserNomFichier(valeur?: string | null, repli = 'document'): string {
  const base = String(valeur ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[._]+|[._]+$/g, '')
    .trim()
  return base || repli
}
