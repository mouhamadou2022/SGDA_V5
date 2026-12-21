// lib/ia/capacites/salutations.ts
// Détection pure des messages de conversation simples (salutations, politesse,
// small talk). Aucune réponse prédéfinie ici : ces messages empruntent
// seulement un chemin IA léger (sans RAG ni outils) pour que le modèle
// comprenne, réponde naturellement et alimente son apprentissage.

function normaliser(texte: string): string {
  return String(texte ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Extrait la demande réelle quand l'instruction contient un préfixe « DEMANDE : ». */
export function extraireDemande(texte: string): string {
  const morceaux = String(texte ?? '').split(/demande\s*:/i)
  return morceaux.length > 1 ? morceaux[morceaux.length - 1] : String(texte ?? '')
}

const SALUTATIONS_EXACTES = new Set([
  'bonjour',
  'bonsoir',
  'salut',
  'hello',
  'coucou',
  'merci',
  'merci beaucoup',
  'merci bien',
  'merci infiniment',
  'au revoir',
  'a bientot',
  'ok',
  'comment ca va',
  'comment tu vas',
  'comment vas tu',
  'ca va',
  'ca va bien',
  'tu vas bien',
])

/** Vrai uniquement si le texte est une salutation/politesse simple, sans demande métier. */
export function estSalutationSimple(texte: string): boolean {
  const n = normaliser(extraireDemande(texte))
  if (!n) return false
  return SALUTATIONS_EXACTES.has(n)
}
