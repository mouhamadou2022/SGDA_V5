// lib/services/rapportConversation.ts
// Export d'une conversation du copilote IA — PDF et Word via le MOTEUR
// PARTAGÉ des rapports ANACIM (source unique).

'use client'

import { downloadBlob } from '@/lib/pdfGenerator'
import type { MessageCopilote } from '@/lib/ia/agents/copiloteAgent'
import { markdownVersTexte } from '@/components/ui/markdown'
import {
  compacterGraphiques,
  construireSectionAnalyseApprofondie,
  construireSectionGraphiques,
  graphiqueAnneau,
  graphiqueBarres,
  rendreRapportCsv,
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
  const questions = data.messages.filter(m => m.role === 'user')
  const reponses = data.messages.filter(m => m.role === 'assistant')
  const longueurMoyenne = (messages: MessageCopilote[]) =>
    messages.length > 0
      ? Math.round(messages.reduce((s, m) => s + String(m.content || '').length, 0) / messages.length)
      : 0
  const graphiquesConversation = compacterGraphiques([
    nb > 0
      ? graphiqueAnneau(
          'Répartition des messages par rôle',
          [
            { libelle: 'Questions inspecteur', valeur: questions.length, ton: 'info' as const },
            { libelle: 'Réponses IA', valeur: reponses.length, ton: 'success' as const },
          ].filter(x => x.valeur > 0).map(x => ({
            libelle: x.libelle,
            valeur: x.valeur,
            affichage: `${x.valeur} (${Math.round((x.valeur / Math.max(1, nb)) * 100)} %)`,
            ton: x.ton,
          })),
          {
            centre: { valeur: String(nb), libelle: 'Messages' },
            max: nb,
            note: 'Source : conversation enregistrée avec le copilote IA.',
          },
        )
      : null,
    nb > 0
      ? graphiqueBarres(
          'Longueur moyenne des messages par rôle',
          [
            { libelle: 'Questions inspecteur', valeur: longueurMoyenne(questions), affichage: `${longueurMoyenne(questions)} caractère(s)`, ton: 'info' as const },
            { libelle: 'Réponses IA', valeur: longueurMoyenne(reponses), affichage: `${longueurMoyenne(reponses)} caractère(s)`, ton: 'success' as const },
          ].filter(x => x.valeur > 0),
          { note: 'Source : conversation enregistrée — longueur moyenne des messages (caractères).' },
        )
      : null,
  ], 2)
  const sectionGraphiques = construireSectionGraphiques(
    graphiquesConversation,
    graphiquesConversation.length > 0
      ? `Cette section présente ${graphiquesConversation.length} graphique(s) décrivant l’échange : répartition des ${nb} message(s) entre questions de l’inspecteur (${questions.length}) et réponses du copilote IA (${reponses.length}), ainsi que la longueur moyenne des messages par rôle. Les valeurs sont calculées directement sur les messages enregistrés.`
      : `Aucun message n’est disponible dans cette conversation : aucun graphique ne peut être construit à partir des données actuelles.`,
  )
  const sectionAnalyse = construireSectionAnalyseApprofondie({
    tendances: [
      `Le dialogue sur « ${data.titre} »${data.aerodromeNom ? ` (aérodrome ${data.aerodromeNom})` : ''} établi le ${date} comporte ${nb} message(s) : ${questions.length} question(s) de l’inspecteur et ${reponses.length} réponse(s) du copilote IA AERORISQ.`,
      ...(nb > 0
        ? [`La longueur moyenne des questions est de ${longueurMoyenne(questions)} caractère(s), contre ${longueurMoyenne(reponses)} caractère(s) pour les réponses de l’IA.`]
        : ['La conversation est vide : aucune synthèse de contenu ne peut être produite.']),
    ],
    vigilances: [
      ...(nb === 0 ? ['Aucun message enregistré : vérifier que la conversation a bien été sauvegardée avant export.'] : []),
      ...(reponses.length === 0 && questions.length > 0 ? ['Aucune réponse IA n’est enregistrée : l’échange est incomplet.'] : []),
      'Ce compte-rendu restitue les échanges tels qu’ils ont été enregistrés ; les réponses de l’IA sont indicatives et engagent la responsabilité de l’inspecteur.',
    ],
    orientations: [
      ...(nb > 0 ? ['Relire et valider les éléments retenus avant de les verser au dossier de la mission.'] : []),
      'Conserver le compte-rendu dans le dossier de l’aérodrome ou du dossier d’instruction concerné.',
    ],
  })
  const sectionsConversation: RapportIANormalise['sections'] = [
    { titre: 'Échange', blocs: blocs.length ? blocs : [{ type: 'paragraphe', texte: 'Aucun message dans cette conversation.' }] },
    ...(sectionGraphiques ? [sectionGraphiques] : []),
    ...(sectionAnalyse ? [sectionAnalyse] : []),
  ]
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
          { valeur: String(questions.length), libelle: 'Questions', ton: 'info' },
          { valeur: String(reponses.length), libelle: 'Réponses IA', ton: 'success' },
        ],
      },
    ],
    sections: sectionsConversation,
    annexes: [],
  }
}

export async function genererRapportConversationBlob(
  data: RapportConversationInput,
  format: 'pdf' | 'word' | 'csv',
): Promise<Blob> {
  const rapport = construireRapportConversation(data)
  if (format === 'csv') return rendreRapportCsv(rapport)
  return format === 'pdf' ? rendreRapportPdf(rapport) : rendreRapportWord(rapport)
}

export async function exporterRapportConversation(
  data: RapportConversationInput,
  format: 'pdf' | 'word' | 'csv',
): Promise<void> {
  const blob = await genererRapportConversationBlob(data, format)
  const extension = format === 'csv' ? 'csv' : format === 'pdf' ? 'pdf' : 'docx'
  downloadBlob(blob, `${buildRapportConversationFilename(data.titre)}${extension}`)
}
