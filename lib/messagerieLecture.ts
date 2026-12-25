// lib/messagerieLecture.ts
// Helpers purs de lecture / suppression par utilisateur des messages.
// Le suivi de lecture est porté par `read_by` (JSONB) ; `read_at` reste
// supporté comme repli pour les anciens messages sans `read_by`.
// La suppression « pour moi » est stockée comme marqueur `del:<userId>`
// dans `archived_by` (aucune migration DB nécessaire).

export interface MessageLectureLike {
  read_at?: string | null
  read_by?: string[] | null
  archived_by?: string[] | null
}

export function estMessageLuPar(msg: MessageLectureLike, userId: string): boolean {
  if (!userId) return !!msg.read_at
  if (Array.isArray(msg.read_by) && msg.read_by.length > 0) {
    return msg.read_by.includes(userId)
  }
  return !!msg.read_at
}

export function estMessageNonLuPour(msg: MessageLectureLike, userId: string): boolean {
  return !estMessageLuPar(msg, userId)
}

export function marqueurSuppressionUtilisateur(userId: string): string {
  return `del:${userId}`
}

export function estMessageSupprimePour(msg: MessageLectureLike, userId: string): boolean {
  if (!userId || !Array.isArray(msg.archived_by)) return false
  return msg.archived_by.includes(marqueurSuppressionUtilisateur(userId))
}

export function estMessageArchivePour(msg: MessageLectureLike, userId: string): boolean {
  if (!userId || !Array.isArray(msg.archived_by)) return false
  return msg.archived_by.includes(userId)
}

export function ajouterLectureUtilisateur(readBy: string[] | undefined | null, userId: string): string[] {
  const base = Array.isArray(readBy) ? readBy : []
  if (!userId || base.includes(userId)) return base
  return [...base, userId]
}

export function retirerLectureUtilisateur(readBy: string[] | undefined | null, userId: string): string[] {
  const base = Array.isArray(readBy) ? readBy : []
  if (!userId) return base
  return base.filter(id => id !== userId)
}
