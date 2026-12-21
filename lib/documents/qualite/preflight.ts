// lib/documents/qualite/preflight.ts
// Contrôle qualité pré-génération des rapports (pur, sans écriture de données).
// Objectif : signaler sans choisir ni réécrire les contenus du rapport.
// Les alertes sont non destructives : l'utilisateur reste décideur.

export type GravitePreflight = 'bloquant' | 'avertissement'

export interface AlertePreflight {
  code: string
  gravite: GravitePreflight
  message: string
  chemin?: string
}

export interface ResultatPreflight {
  ok: boolean
  alertes: AlertePreflight[]
}

export interface PreflightRapportSurveillanceInput {
  sections: Record<string, any>
  profil?: {
    score_global?: number | null
    tendance?: string | null
    niveau?: string | null
  } | null
  reference?: string | null
  pageGardeFields?: Record<string, string> | null
  ecarts?: any[]
  items?: any[]
}

const SECTIONS_OBLIGATOIRES: Array<[string, string]> = [
  ['resume', 'Résumé exécutif'],
  ['introduction', 'Introduction et contexte'],
  ['methodologie', 'Méthodologie'],
  ['preoccupations', 'Préoccupations de sécurité'],
  ['recommandations', 'Recommandations'],
  ['conclusion', 'Conclusion'],
]

const STATUTS_TECHNIQUES_RE = /\b(pac_accepte|pac_refuse|pac_attendu|pac_soumis|preuves_soumises|preuves_evaluees|en_attente_validation_chef|en_retard)\b/

function decoderEntites(texte: string): string {
  return texte
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&#x27;/gi, "'")
    .replace(/&eacute;/gi, 'é')
    .replace(/&egrave;/gi, 'è')
    .replace(/&agrave;/gi, 'à')
    .replace(/&ccedil;/gi, 'ç')
    .replace(/&ecirc;/gi, 'ê')
    .replace(/&ocirc;/gi, 'ô')
    .replace(/&ucirc;/gi, 'û')
    .replace(/&icirc;/gi, 'î')
    .replace(/&laquo;/gi, '«')
    .replace(/&raquo;/gi, '»')
}

export function texteBrutHtml(html: unknown): string {
  const brut = String(html ?? '')
  const sansBalises = brut
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|tr|blockquote|section)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '\n- ')
    .replace(/<[^>]+>/g, ' ')
  return decoderEntites(sansBalises)
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim()
}

export function extraireScoreEtTendance(html: unknown): {
  score: number | null
  tendance: 'hausse' | 'baisse' | 'stable' | null
} {
  const texte = texteBrutHtml(html)
  if (!texte) return { score: null, tendance: null }

  const avecContexte = texte.match(
    /(?:score(?:\s+(?:global|de\s+risque|risque))?|note\s+globale)[^0-9]{0,40}(\d{1,3})\s*(?:\/\s*100|%)/i,
  )
  const match = avecContexte || texte.match(/\b(\d{1,3})\s*\/\s*100\b/)
  let score: number | null = null
  if (match && match[1] != null) {
    const n = Number(match[1])
    if (Number.isFinite(n)) score = n
  }

  // Cherche la tendance de préférence autour de la mention du score.
  const idx = match?.index ?? 0
  const fenetre = texte.slice(Math.max(0, idx - 80), idx + 180)
  const cibles = [fenetre, texte]
  let tendance: 'hausse' | 'baisse' | 'stable' | null = null
  for (const t of cibles) {
    const baisses = t.match(/\b(?:à\s+la\s+|en\s+)?baisse\b|dégradation|préoccupante/gi) || []
    const hausses = t.match(/\b(?:à\s+la\s+|en\s+)?hausse\b|amélioration/gi) || []
    const stables = t.match(/\b(?:tendance\s+)?stable\b/gi) || []
    const candidats = new Set<'hausse' | 'baisse' | 'stable'>()
    if (baisses.length) candidats.add('baisse')
    if (hausses.length) candidats.add('hausse')
    if (stables.length) candidats.add('stable')
    if (candidats.size === 1) {
      tendance = [...candidats][0]
      break
    }
  }
  return { score, tendance }
}

/** Contrôle pré-génération du rapport de surveillance. Ne modifie aucune donnée. */
export function preflightRapportSurveillance(input: PreflightRapportSurveillanceInput): ResultatPreflight {
  const alertes: AlertePreflight[] = []
  const sections = input.sections || {}

  // 1) Sections obligatoires vides ou restées à l'état de brouillon.
  for (const [cle, label] of SECTIONS_OBLIGATOIRES) {
    const texte = texteBrutHtml(sections[cle])
    if (!texte) {
      alertes.push({
        code: 'SECTION_VIDE',
        gravite: 'avertissement',
        chemin: `sections.${cle}`,
        message: `La section « ${label} » est vide.`,
      })
    } else if (/à\s+compléter|a\s+completer/i.test(texte)) {
      alertes.push({
        code: 'SECTION_A_COMPLETER',
        gravite: 'avertissement',
        chemin: `sections.${cle}`,
        message: `La section « ${label} » contient encore la mention « À compléter... ».`,
      })
    }
  }

  // 2) Cohérence narration du résumé ↔ indicateurs courants du profil.
  if (input.profil) {
    const { score, tendance } = extraireScoreEtTendance(sections.resume)
    const scoreActuel = input.profil.score_global
    const tendanceActuelle = input.profil.tendance
    if (score != null && scoreActuel != null && Number.isFinite(Number(scoreActuel))) {
      if (score !== Number(scoreActuel)) {
        alertes.push({
          code: 'COHERENCE_SCORE_RESUME',
          gravite: 'avertissement',
          chemin: 'sections.resume',
          message: `Le résumé exécutif mentionne ${score}/100 alors que le profil de risque actuel indique ${scoreActuel}/100. La donnée source n'a pas été modifiée.`,
        })
      }
    }
    if (tendance && tendanceActuelle) {
      const attendue = String(tendanceActuelle).toLowerCase()
      if (attendue !== tendance) {
        alertes.push({
          code: 'COHERENCE_TENDANCE_RESUME',
          gravite: 'avertissement',
          chemin: 'sections.resume',
          message: `Le résumé exécutif évoque une tendance « ${tendance} » alors que le profil de risque actuel indique une tendance « ${attendue} ». Aucune valeur n'a été réécrite.`,
        })
      }
    }
  }

  // 3) Clés techniques de statut exposées dans la narration.
  for (const [cle, valeur] of Object.entries(sections)) {
    if (typeof valeur !== 'string') continue
    const texte = texteBrutHtml(valeur)
    const m = texte.match(STATUTS_TECHNIQUES_RE)
    if (m) {
      alertes.push({
        code: 'STATUT_BRUT',
        gravite: 'avertissement',
        chemin: `sections.${cle}`,
        message: `La section « ${cle} » contient la clé technique « ${m[1]} » au lieu d'un libellé français lisible.`,
      })
    }
  }

  // 4) Référence documentaire absente.
  if (input.reference !== undefined && !String(input.reference || '').trim()) {
    alertes.push({
      code: 'REFERENCE_MANQUANTE',
      gravite: 'avertissement',
      chemin: 'reference',
      message: 'La référence du rapport est absente.',
    })
  }

  return { ok: alertes.length === 0, alertes }
}

/** Libellé lisible d'une liste d'alertes pour confirmation utilisateur. */
export function formaterAlertesPreflight(alertes: AlertePreflight[]): string {
  if (!alertes.length) return ''
  return alertes.map(a => `- ${a.message}`).join('\n')
}
