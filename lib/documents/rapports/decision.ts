// lib/documents/rapports/decision.ts
// Synthèse décisionnelle commune (écran, impression, PDF, Word) : permet une
// lecture rapide orientée performance et maintien d'un niveau de sécurité acceptable.

import type { DefinitionProfilRapport } from './profilSurveillance'

export interface EcartPourDecision {
  niveau_risque?: string | null
  niveau?: string | null
  statut?: string | null
  domaine?: string | null
}

export interface DomainePourDecision {
  domaine: string
  total: number
  sa: number
  ns: number
  nv: number
  na?: number
  taux: number
}

export interface EntreeSyntheseDecision {
  scoreGlobal: number | null
  niveau?: string | null
  tendance?: string | null
  checklistTotal: number
  tauxConformite: number
  ecarts: EcartPourDecision[]
  domainesChecklist?: DomainePourDecision[]
  profil: DefinitionProfilRapport
}

export type NiveauUrgenceDecision = 'critique' | 'eleve' | 'modere' | 'faible'

export interface SyntheseDecisionRapport {
  niveauUrgence: NiveauUrgenceDecision
  libelleUrgence: string
  scoreGlobal: number | null
  tendance: string
  tauxConformite: number
  checklistTotal: number
  ecartsTotal: number
  ecartsCritiques: number
  ecartsEleves: number
  pacEnRetard: number
  domainesPrioritaires: string[]
  priorites: string[]
  orientations: string[]
  messageCentral: string
}

const LIBELLES_URGENCE: Record<NiveauUrgenceDecision, string> = {
  critique: 'Critique — action immédiate requise',
  eleve: 'Élevé — priorisation requise',
  modere: 'Modéré — amélioration continue',
  faible: 'Maîtrisé — maintien et surveillance',
}

function norm(valeur: unknown): string {
  return String(valeur ?? '').trim().toLowerCase()
}


export function construireSyntheseDecision(entree: EntreeSyntheseDecision): SyntheseDecisionRapport {
  const ecarts = Array.isArray(entree.ecarts) ? entree.ecarts : []
  const ecartsCritiques = ecarts.filter(e => norm(e.niveau_risque ?? e.niveau) === 'critique').length
  const ecartsEleves = ecarts.filter(e => ['eleve', 'élevé'].includes(norm(e.niveau_risque ?? e.niveau))).length
  const pacEnRetard = ecarts.filter(e => norm(e.statut) === 'en_retard').length
  const domainesPrioritaires = (entree.domainesChecklist || [])
    .filter(d => d.total > 0 && d.taux < 80)
    .sort((a, b) => a.taux - b.taux)
    .slice(0, 3)
    .map(d => `${d.domaine} (${d.taux} %)`)

  const tendance = entree.tendance === 'hausse' ? 'en hausse'
    : entree.tendance === 'baisse' ? 'en baisse'
      : 'stable'

  const priorites: string[] = []
  if (ecartsCritiques > 0) {
    priorites.push(`Traiter immédiatement ${ecartsCritiques} écart(s) critique(s) et sécuriser les opérations concernées.`)
  }
  if (ecartsEleves > 0) {
    priorites.push(`Programmer sans délai le traitement de ${ecartsEleves} écart(s) de niveau élevé.`)
  }
  if (pacEnRetard > 0) {
    priorites.push(`Relancer ${pacEnRetard} plan(s) d'action corrective en retard et fixer des échéances fermes.`)
  }
  if (entree.checklistTotal > 0 && entree.tauxConformite < 80) {
    priorites.push(`Renforcer la conformité opérationnelle (${entree.tauxConformite} %) par un plan ciblé sur les domaines les plus faibles.`)
  }
  if (domainesPrioritaires.length > 0) {
    priorites.push(`Concentrer les moyens sur : ${domainesPrioritaires.join(', ')}.`)
  }
  if (priorites.length === 0) {
    priorites.push('Poursuivre la surveillance et consolider les bonnes pratiques pour maintenir le niveau de sécurité atteint.')
  }

  const orientations: string[] = []
  const code = entree.profil.code
  if (code === 'suivi_ecarts') {
    orientations.push("Poursuivre le suivi des écarts : vérifier l'efficacité des actions correctives et les preuves avant toute clôture.")
    orientations.push('Piloter le taux de clôture et les délais de traitement comme indicateurs de performance du suivi.')
  } else if (code === 'mise_oeuvre_pac') {
    orientations.push("Accélérer la mise en œuvre des PAC et sécuriser les preuves de réalisation et d'efficacité.")
    orientations.push('Suivre l’avancement par échéance et anticiper les dérives de délais.')
  } else if (code === 'mixte') {
    orientations.push('Piloter conjointement la conformité du site et le traitement des écarts/PAC dans une même dynamique de progrès.')
    orientations.push('Arbitrer les priorités selon le risque résiduel et l’impact sur la sécurité des opérations.')
  } else if (code === 'inopine' || code === 'speciale') {
    orientations.push('Sécuriser immédiatement les constats critiques et engager les mesures conservatoires nécessaires.')
    orientations.push('Vérifier la durabilité des actions par un contrôle rapproché.')
  } else {
    orientations.push('Suivre l’évolution du profil de risque C1-C5 et orienter les efforts sur les critères les plus faibles.')
    orientations.push('Maintenir un niveau de conformité élevé et vérifier l’efficacité des actions correctives dans le temps.')
  }
  if (entree.scoreGlobal != null) {
    orientations.push(
      `Maintenir un niveau de sécurité acceptable : score de risque actuel ${entree.scoreGlobal}/100, tendance ${tendance}.`,
    )
  }
  if (entree.checklistTotal > 0) {
    orientations.push(`Suivre la performance de conformité (${entree.tauxConformite} %) et l’efficacité des plans d’actions.`)
  }

  const niveauUrgence: NiveauUrgenceDecision = ecartsCritiques > 0
    ? 'critique'
    : (ecartsEleves > 0 || pacEnRetard > 0 || (entree.checklistTotal > 0 && entree.tauxConformite < 70))
      ? 'eleve'
      : (entree.checklistTotal > 0 && entree.tauxConformite < 85)
        ? 'modere'
        : 'faible'

  const messageCentral = ecartsCritiques > 0
    ? `Décision attendue : sécuriser immédiatement les ${ecartsCritiques} écart(s) critique(s), puis engager le plan d'actions prioritaire pour préserver le niveau de sécurité.`
    : pacEnRetard > 0
      ? `Décision attendue : relancer les ${pacEnRetard} PAC en retard et contrôler l'efficacité des actions engagées.`
      : code === 'suivi_ecarts' || code === 'mise_oeuvre_pac'
        ? "Décision attendue : valider l'état de traitement des écarts/PAC, accélérer les actions en cours et planifier la vérification d'efficacité."
        : "Décision attendue : maintenir la surveillance et consolider les actions nécessaires au maintien d'un niveau de sécurité acceptable."

  return {
    niveauUrgence,
    libelleUrgence: LIBELLES_URGENCE[niveauUrgence],
    scoreGlobal: entree.scoreGlobal,
    tendance,
    tauxConformite: entree.tauxConformite,
    checklistTotal: entree.checklistTotal,
    ecartsTotal: ecarts.length,
    ecartsCritiques,
    ecartsEleves,
    pacEnRetard,
    domainesPrioritaires,
    priorites,
    orientations,
    messageCentral,
  }
}

export function syntheseDecisionVersTexte(synthese: SyntheseDecisionRapport): string {
  return [
    synthese.messageCentral,
    `Urgence : ${synthese.libelleUrgence}.`,
    ...synthese.priorites.map(p => `• ${p}`),
    ...synthese.orientations.map(o => `• ${o}`),
  ].join('\n')
}

function esc(valeur: string): string {
  return String(valeur ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/** Rendu HTML autonome (styles inline) pour écran, impression et aperçu. */
export function syntheseDecisionVersHtml(synthese: SyntheseDecisionRapport): string {
  const couleur = synthese.niveauUrgence === 'critique' ? '#bd3434'
    : synthese.niveauUrgence === 'eleve' ? '#945c0c'
      : synthese.niveauUrgence === 'modere' ? '#1a63c2' : '#0b7a54'
  const fond = synthese.niveauUrgence === 'critique' ? '#f8ebeb'
    : synthese.niveauUrgence === 'eleve' ? '#f3eee5'
      : synthese.niveauUrgence === 'modere' ? '#e8f0f9' : '#e7f2ee'
  const kpis = [
    synthese.scoreGlobal != null ? `${synthese.scoreGlobal}/100` : '—',
    synthese.checklistTotal > 0 ? `${synthese.tauxConformite} %` : '—',
    String(synthese.ecartsTotal),
    String(synthese.ecartsCritiques),
    String(synthese.pacEnRetard),
  ]
  const libelles = ['Score de risque', 'Conformité', 'Écarts', 'Critiques', 'PAC en retard']
  return `
    <div class="rapport-decision" style="margin:1.1em 0;padding:0.8em 1em;border:1px solid ${couleur}33;border-left:4px solid ${couleur};border-radius:4px;background:${fond};font-family:Arial,Helvetica,sans-serif;color:#0d1726;text-align:left;">
      <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:0.5em;margin-bottom:0.55em;">
        <strong style="font-size:11.5px;letter-spacing:0.3px;text-transform:uppercase;">Aide à la décision — priorisation et maintien du niveau de sécurité</strong>
        <span style="display:inline-block;padding:0.15em 0.55em;border-radius:999px;background:${couleur};color:#fff;font-size:9.5px;font-weight:700;">${esc(synthese.libelleUrgence)}</span>
      </div>
      <p style="margin:0 0 0.6em;font-size:11px;font-weight:600;line-height:1.45;">${esc(synthese.messageCentral)}</p>
      <div style="display:flex;flex-wrap:wrap;gap:0.45em;margin-bottom:0.65em;">
        ${kpis.map((valeur, i) => `<div style="flex:1 1 90px;min-width:90px;padding:0.3em 0.4em;border:1px solid #cbd5e3;border-radius:4px;background:#fff;text-align:center;"><div style="font-size:14px;font-weight:700;color:${couleur};">${esc(valeur)}</div><div style="font-size:8.5px;color:#48566e;text-transform:uppercase;letter-spacing:0.2px;">${libelles[i]}</div></div>`).join('')}
      </div>
      <p style="margin:0 0 0.2em;font-size:10px;font-weight:700;color:#0d1726;">Priorités immédiates</p>
      <ul style="margin:0 0 0.5em 1.1em;padding:0;font-size:10px;line-height:1.45;">${synthese.priorites.map(p => `<li>${esc(p)}</li>`).join('')}</ul>
      <p style="margin:0 0 0.2em;font-size:10px;font-weight:700;color:#0d1726;">Orientation performance et maintien du niveau de sécurité</p>
      <ul style="margin:0 0 0 1.1em;padding:0;font-size:10px;line-height:1.45;">${synthese.orientations.map(o => `<li>${esc(o)}</li>`).join('')}</ul>
    </div>`
}
