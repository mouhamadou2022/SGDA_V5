// lib/ia/training/feedbackHash.ts
// Empreinte stable d'un feedback IA pour ia_training_dataset : basée sur le
// CONTENU réel (module + agent + texte normalisé), jamais sur la longueur seule.

import { createHash } from 'crypto'

export function normaliserTexteFeedback(texte: string): string {
  return String(texte ?? '')
    .replace(/\r\n/g, '\n')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

export function hacherFeedbackIa(module: string, agentId: string | null | undefined, texte: string): string {
  const base = `${String(module ?? '').trim()}|${String(agentId ?? '').trim()}|${normaliserTexteFeedback(texte)}`
  return createHash('sha256').update(base).digest('hex')
}
