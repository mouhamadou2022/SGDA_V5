// lib/services/rapportConversation.ts
// Export d'une conversation du copilote IA — PDF et Word via le MOTEUR
// PARTAGÉ des rapports ANACIM (source unique).

'use client'

import { downloadBlob } from '@/lib/pdfGenerator'
import type { MessageCopilote } from '@/lib/ia/agents/copiloteAgent'
import { markdownVersTexte } from '@/components/ui/markdown'
import {
  rendreRapportPdf,
  rendreRapportWord,
  type BlocRapportIA,
  type RapportIANormalise,
} from '@/lib/documents/rapports'

export interface RapportConversationInput {
  titre: string
  aerodromeNom?: string
  redacteur?: string
  messages: MessageCopilote[]
  date?: string
}

export function buildRapportConversationFilename(titre: string): string {
  const base = titre.trim().replace(/[^a-zA-Z0-9-_]+/g, '_').slice(0, 40) || 'conversation'
  return `conversation_${base}.`
}

export function construireRapportConversation(data: RapportConversationInput): RapportIANormalise {
  const date = data.date ? new Date(data.date).toLocaleDateString('fr-FR') : new Date().toLocaleDateString('fr-FR')
  const blocs: BlocRapportIA[] = []
  for (const m of data.messages) {
    const texte = m.role === 'user' ? m.content : markdownVersTexte(m.content)
    blocs.push({ type: 'sousTitre', texte: m.role === 'user' ? 'INSPECTEUR — QUESTION' : 'COPILOTE IA — RÉPONSE' })
    const morceaux = String(texte || '').split(/\n+/).map(s => s.trim()).filter(Boolean)
    for (const morceau of morceaux.length ? morceaux : ['']) {
      blocs.push({ type: 'paragraphe', texte: morceau })
    }
  }
  const nb = data.messages.length
  return {
    meta: {
      titre: 'COMPTE-RENDU DE DIALOGUE IA',
      sousTitre: data.titre,
      reference: data.aerodromeNom ? `Aérodrome de ${data.aerodromeNom}` : undefined,
      date,
      module: 'AERORISQ',
      ...(data.aerodromeNom ? { aerodrome: data.aerodromeNom } : {}),
      ...(data.redacteur ? { redacteur: data.redacteur } : {}),
      confidentialite: "Document confidentiel — diffusion autorisée dans le circuit d'instruction",
    },
    resume: [
      {
        type: 'paragraphe',
        texte: `Ce compte-rendu retrace le dialogue entre l'inspecteur et le copilote IA AERORISQ sur le sujet « ${data.titre} »${data.aerodromeNom ? ` (aérodrome ${data.aerodromeNom})` : ''}, établi le ${date}${data.redacteur ? ` par ${data.redacteur}` : ''}. Il rassemble ${nb} message(s) échangé(s), questions et réponses.`,
      },
      {
        type: 'kpis',
        items: [
          { valeur: String(nb), libelle: 'Messages échangés', ton: 'primary' },
          { valeur: String(data.messages.filter(m => m.role === 'user').length), libelle: 'Questions', ton: 'info' },
          { valeur: String(data.messages.filter(m => m.role === 'assistant').length), libelle: 'Réponses IA', ton: 'success' },
        ],
      },
    ],
    sections: [{ titre: 'Échange', blocs: blocs.length ? blocs : [{ type: 'paragraphe', texte: 'Aucun message dans cette conversation.' }] }],
    annexes: [],
  }
}

export async function genererRapportConversationBlob(
  data: RapportConversationInput,
  format: 'pdf' | 'word',
): Promise<Blob> {
  const rapport = construireRapportConversation(data)
  return format === 'pdf' ? rendreRapportPdf(rapport) : rendreRapportWord(rapport)
}

export async function exporterRapportConversation(
  data: RapportConversationInput,
  format: 'pdf' | 'word',
): Promise<void> {
  const blob = await genererRapportConversationBlob(data, format)
  downloadBlob(blob, `${buildRapportConversationFilename(data.titre)}${format === 'pdf' ? 'pdf' : 'docx'}`)
}
