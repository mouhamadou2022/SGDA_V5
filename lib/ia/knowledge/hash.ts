// lib/ia/knowledge/hash.ts
// Empreintes déterministes légères (FNV-1a double passe) pour l'index
// documentaire et l'historique de versions. Aucune dépendance serveur :
// utilisable côté client comme côté serveur.

export function hashTexte(texte: string): string {
  const s = texte || ''
  let h1 = 0x811c9dc5
  let h2 = 0x9e3779b9
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    h1 ^= c
    h1 = Math.imul(h1, 0x01000193)
    h2 ^= c
    h2 = Math.imul(h2, 0x85ebca6b)
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}-${s.length.toString(36)}`
}
