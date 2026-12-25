// lib/pac/pacRapport.ts
// Rendu de la progression PAC (actions correctives par écart + mesures
// d'atténuation séparées) pour les rapports : écran d'édition, impression,
// paquet IA et moteur normalisé PDF/Word.

import {
  formaterTauxPac,
  LIBELLES_SUITE_PAC,
  LIBELLES_NIVEAU_REEEVALUATION,
  type GroupeProgressionEcartPac,
  type SynthesePac,
} from './pacProgression'

function echapper(valeur: unknown): string {
  return String(valeur ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function tronquer(valeur: unknown, max = 120): string {
  const t = String(valeur ?? '').replace(/\s+/g, ' ').trim()
  return t.length > max ? `${t.slice(0, max - 1)}…` : t
}

export function libelleConclusionPac(groupe: GroupeProgressionEcartPac, synthese: SynthesePac): string {
  const evaluation = synthese.evaluations[groupe.reference] || groupe.evaluation || {}
  return evaluation.conclusion || 'Non renseignée'
}

export function libelleSuiteDonneePac(groupe: GroupeProgressionEcartPac, synthese: SynthesePac): string {
  const evaluation = synthese.evaluations[groupe.reference] || groupe.evaluation || {}
  return evaluation.suite_donnee ? LIBELLES_SUITE_PAC[evaluation.suite_donnee] : 'Non renseignée'
}

export function libelleReevaluationRisquePac(
  groupe: GroupeProgressionEcartPac,
  synthese: SynthesePac,
  sgsApplicable: boolean,
): string {
  const evaluation = synthese.evaluations[groupe.reference] || groupe.evaluation || {}
  if (!sgsApplicable) return 'Non applicable'
  return evaluation.niveau_risque_reevalue
    ? LIBELLES_NIVEAU_REEEVALUATION[evaluation.niveau_risque_reevalue]
    : 'Non renseignée'
}

export function construireTableauPac(
  synthese: SynthesePac,
  sgsApplicable: boolean,
): { entetes: string[]; lignes: string[][] } {
  return {
    entetes: [
      'Référence',
      'Écart',
      'Progression',
      'Réalisées',
      'En cours',
      'Non réalisées',
      'Non évaluées',
      'Conclusion',
      'Suite donnée au PAC',
    ],
    lignes: synthese.parEcart.map(groupe => [
      groupe.reference,
      tronquer(groupe.libelle, 140),
      formaterTauxPac(groupe.progression.taux),
      String(groupe.progression.realisees),
      String(groupe.progression.enCours),
      String(groupe.progression.nonRealisees),
      String(groupe.progression.nonEvaluees),
      libelleConclusionPac(groupe, synthese),
      libelleSuiteDonneePac(groupe, synthese),
    ]),
  }
}

export function construireTextePacRapport(synthese: SynthesePac, sgsApplicable: boolean): string {
  if (!synthese.present) return ''
  const a = synthese.actions
  const m = synthese.mesures
  const lignes: string[] = [
    `PROGRESSION DE LA MISE EN ŒUVRE DES PAC`,
    `- Actions correctives (PAC, global — hors mesures d'atténuation) : ${formaterTauxPac(a.taux)} (${a.realisees} réalisée(s), ${a.enCours} en cours, ${a.nonRealisees} non réalisée(s), ${a.nonEvaluees} non évaluée(s) sur ${a.total} action(s)).`,
    `- Mesures d'atténuation (calculées à part, non incluses dans la progression globale) : ${formaterTauxPac(m.taux)} (${m.realisees} réalisée(s), ${m.enCours} en cours, ${m.nonRealisees} non réalisée(s), ${m.nonEvaluees} non évaluée(s) sur ${m.total} mesure(s)).`,
  ]
  if (synthese.parEcart.length > 0) {
    lignes.push(`- Détail par écart :`)
    for (const groupe of synthese.parEcart) {
      lignes.push(
        `  • ${groupe.reference} — ${tronquer(groupe.libelle, 120)} : ${formaterTauxPac(groupe.progression.taux)} (${groupe.progression.realisees} réalisée(s), ${groupe.progression.enCours} en cours, ${groupe.progression.nonRealisees} non réalisée(s), ${groupe.progression.nonEvaluees} non évaluée(s)) ; conclusion : ${libelleConclusionPac(groupe, synthese)} ; suite donnée au PAC : ${libelleSuiteDonneePac(groupe, synthese)}.`,
      )
    }
  }
  if (synthese.parExemption.length > 0) {
    lignes.push(`- Mesures d'atténuation par exemption :`)
    for (const groupe of synthese.parExemption) {
      const conclusions = `${groupe.conclusions.sa} SA / ${groupe.conclusions.ns} NS${groupe.conclusions.nonRenseignees > 0 ? ` / ${groupe.conclusions.nonRenseignees} sans conclusion` : ''}`
      lignes.push(
        `  • ${groupe.reference} : ${formaterTauxPac(groupe.progression.taux)} (${groupe.progression.realisees} réalisée(s), ${groupe.progression.enCours} en cours, ${groupe.progression.nonRealisees} non réalisée(s), ${groupe.progression.nonEvaluees} non évaluée(s)) ; conclusions des mesures : ${conclusions}.`,
      )
    }
  }
  return lignes.join('\n')
}

function blocProgressionHtml(
  titre: string,
  progression: SynthesePac['actions'],
  note: string,
  variante: 'editor' | 'print',
): string {
  const taux = formaterTauxPac(progression.taux)
  const compteurs = `Réalisées : <strong>${progression.realisees}</strong> · En cours : <strong>${progression.enCours}</strong> · Non réalisées : <strong>${progression.nonRealisees}</strong>${progression.nonEvaluees > 0 ? ` · Non évaluées : <strong>${progression.nonEvaluees}</strong>` : ''}`
  if (variante === 'editor') {
    return `
      <div class="p-3 rounded-lg border border-border">
        <div class="flex items-center justify-between mb-1 gap-2">
          <span class="font-semibold text-sm">${echapper(titre)}</span>
          <span class="font-bold text-sm">${taux}</span>
        </div>
        <div class="progress h-1.5 mb-2"><div class="progress-bar bg-success" style="width: ${Math.max(0, Math.min(100, progression.taux))}%"></div></div>
        <div class="text-xs text-muted-foreground">${compteurs}</div>
        <div class="text-[11px] text-muted-foreground mt-1">${echapper(note)}</div>
      </div>`
  }
  return `
    <div style="border:1px solid #cbd5e3;border-radius:4pt;padding:8pt 10pt;margin:6pt 0;">
      <p style="margin:0 0 4pt;"><strong>${echapper(titre)} : ${taux}</strong></p>
      <p style="margin:0;font-size:10pt;">${compteurs} — ${echapper(note)}</p>
    </div>`
}

export function construireHtmlPacRapport(
  synthese: SynthesePac,
  options: { variante: 'editor' | 'print'; sgsApplicable: boolean },
): string {
  if (!synthese.present) return ''
  const { variante, sgsApplicable } = options
  const tableau = construireTableauPac(synthese, sgsApplicable)
  const lignesHtml = tableau.lignes.map(ligne =>
    `<tr>${ligne.map(cellule => `<td>${echapper(cellule)}</td>`).join('')}</tr>`
  ).join('')

  const tableauHtml = synthese.parEcart.length > 0
    ? `<table${variante === 'editor' ? ' class="w-full text-sm border border-border"' : ''}>
        <thead><tr>${tableau.entetes.map(entete => `<th scope="col">${echapper(entete)}</th>`).join('')}</tr></thead>
        <tbody>${lignesHtml}</tbody>
      </table>`
    : `<p${variante === 'editor' ? ' class="text-xs text-muted-foreground"' : ''}>Aucune action corrective PAC sur cette surveillance.</p>`

  const mesureNote = 'Les mesures d’atténuation sont calculées séparément et ne sont pas incluses dans la progression globale des actions correctives.'
  const blocsProgression = `
    <div${variante === 'editor' ? ' class="grid grid-cols-1 md:grid-cols-2 gap-3"' : ''}>
      ${blocProgressionHtml('Actions correctives (PAC)', synthese.actions, 'Taux pondéré : réalisé = 1 · en cours = 0,5 · non réalisé = 0.', variante)}
      ${blocProgressionHtml('Mesures d’atténuation', synthese.mesures, mesureNote, variante)}
    </div>`

  if (variante === 'print') {
    return `
      <h3>Mise en œuvre des PAC</h3>
      ${blocsProgression}
      ${tableauHtml}
      ${synthese.parExemption.length > 0 ? `<p style="font-size:10pt;">Détail des mesures d’atténuation par exemption : ${synthese.parExemption.map(g => `${echapper(g.reference)} (${formaterTauxPac(g.progression.taux)}, ${g.conclusions.sa} SA / ${g.conclusions.ns} NS)`).join(' ; ')}.</p>` : ''}
    `
  }

  return `
    <div class="card border-border">
      <div class="card-header">
        <div class="card-title text-sm">Mise en œuvre des PAC</div>
      </div>
      <div class="card-content space-y-3">
        ${blocsProgression}
        ${tableauHtml}
        ${synthese.parExemption.length > 0 ? `<p class="text-xs text-muted-foreground">Détail des mesures d’atténuation par exemption : ${synthese.parExemption.map(g => `${echapper(g.reference)} (${formaterTauxPac(g.progression.taux)}, ${g.conclusions.sa} SA / ${g.conclusions.ns} NS)`).join(' ; ')}.</p>` : ''}
      </div>
    </div>`
}
