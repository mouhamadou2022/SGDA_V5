// lib/documents/rapports/analyseApprofondie.ts
// Analyse approfondie déterministe d'un rapport de surveillance : tendances
// dans le temps, points de vigilance, précautions et orientations. Complète
// l'analyse rédigée (IA ou inspecteur) avec des constats factuels et traçables
// issus des indicateurs et de l'historique de l'aérodrome.

import type { BlocRapportIA } from './modele'
import type { IndicateursRapportSurveillance } from '@/lib/documents/studio/indicateurs'
import type { HistoriqueSurveillanceAerodrome, PointEvolutionSurveillance } from './historiqueSurveillance'
import type { SyntheseDecisionRapport } from './decision'
import type { SynthesePac } from '@/lib/pac/pacProgression'

export interface EntreeAnalyseApprofondie {
  indicateurs: IndicateursRapportSurveillance
  historique: HistoriqueSurveillanceAerodrome
  syntheseDecision: SyntheseDecisionRapport
  synthesePac: SynthesePac
  sgsApplicable?: boolean
}

function variation(valeur: number | null, precedent: number | null): number | null {
  if (valeur == null || precedent == null) return null
  return valeur - precedent
}

function formaterVariation(v: number): string {
  if (v === 0) return 'stable'
  return `${v > 0 ? '+' : ''}${v} pt${Math.abs(v) > 1 ? 's' : ''}`
}

function sensVariation(v: number): string {
  if (v > 0) return 'en progression'
  if (v < 0) return 'en recul'
  return 'stable'
}

interface VariationIndicateur {
  libelle: string
  avant: number
  apres: number
  variation: number
  unite: string
}

function variationsSurveillances(points: PointEvolutionSurveillance[]): VariationIndicateur[] {
  if (points.length < 2) return []
  const precedent = points[points.length - 2]
  const dernier = points[points.length - 1]
  const resultats: VariationIndicateur[] = []
  const ajouter = (libelle: string, a: number | null, b: number | null, unite: string) => {
    const v = variation(b, a)
    if (v === null || a === null || b === null) return
    resultats.push({ libelle, avant: a, apres: b, variation: v, unite })
  }
  ajouter('Taux de conformité de la checklist', precedent.conformite, dernier.conformite, ' %')
  ajouter('Clôture des PAC', precedent.tauxCloturePac, dernier.tauxCloturePac, ' %')
  ajouter('Clôture des écarts', precedent.tauxClotureEcarts, dernier.tauxClotureEcarts, ' %')
  ajouter('Maturité SGS', precedent.maturiteSgs, dernier.maturiteSgs, '/100')
  return resultats
}

export function construireAnalyseApprofondie(entree: EntreeAnalyseApprofondie): BlocRapportIA[] {
  const { indicateurs, historique, syntheseDecision, synthesePac, sgsApplicable } = entree
  const blocs: BlocRapportIA[] = []
  const points = historique.points
  const variations = variationsSurveillances(points)
  const evRisque = historique.evolutionRisque
  const dernierRisque = evRisque.length >= 2 ? evRisque[evRisque.length - 1] : null
  const precedentRisque = evRisque.length >= 2 ? evRisque[evRisque.length - 2] : null
  const varRisque = dernierRisque && precedentRisque ? dernierRisque.valeur - precedentRisque.valeur : null

  // 1. Dynamique et tendances
  blocs.push({ type: 'sousTitre', texte: 'Dynamique et tendances' })
  if (points.length < 2 && evRisque.length < 2) {
    blocs.push({
      type: 'paragraphe',
      texte: `Aucune surveillance antérieure exploitable n’est disponible pour cet aérodrome : ce constat constitue la référence de départ. Les indicateurs de cette surveillance (score de risque ${indicateurs.scoreGlobal ?? 'N/A'}/100, conformité ${indicateurs.checklist.total > 0 ? `${indicateurs.checklist.taux} %` : 'non évaluée'}, ${indicateurs.ecarts.total} écart(s) dont ${indicateurs.ecarts.critiques} critique(s)) serviront de base de comparaison pour apprécier la trajectoire lors des prochaines échéances.`,
    })
  } else {
    const morceaux: string[] = []
    if (points.length >= 2) {
      morceaux.push(`L’historique couvre ${points.length} surveillance(s) de l’aérodrome, de la plus ancienne à la plus récente.`)
      const premier = points[0]
      const dernierPoint = points[points.length - 1]
      const trajectoires: string[] = []
      const ajouterTrajectoire = (libelle: string, a: number | null, b: number | null, unite: string) => {
        if (a == null || b == null) return
        const delta = b - a
        trajectoires.push(`${libelle} : de ${a}${unite} à ${b}${unite} (${formaterVariation(delta)})`)
      }
      ajouterTrajectoire('taux de conformité', premier.conformite, dernierPoint.conformite, ' %')
      ajouterTrajectoire('clôture des PAC', premier.tauxCloturePac, dernierPoint.tauxCloturePac, ' %')
      ajouterTrajectoire('clôture des écarts', premier.tauxClotureEcarts, dernierPoint.tauxClotureEcarts, ' %')
      ajouterTrajectoire('maturité SGS', premier.maturiteSgs, dernierPoint.maturiteSgs, '/100')
      if (trajectoires.length > 0) {
        morceaux.push(`Sur l’ensemble de la période, ${trajectoires.join(' ; ')}.`)
      }
    }
    if (dernierRisque && precedentRisque) {
      morceaux.push(
        varRisque !== null && varRisque !== 0
          ? `Par rapport à la surveillance précédente, le score de risque global est passé de ${precedentRisque.valeur}/100 à ${dernierRisque.valeur}/100, soit ${formaterVariation(varRisque)} (${sensVariation(varRisque)}).`
          : `Le score de risque global reste stable à ${dernierRisque.valeur}/100 par rapport à la surveillance précédente.`,
      )
    }
    blocs.push({ type: 'paragraphe', texte: morceaux.join(' ') })
    if (variations.length > 0) {
      blocs.push({
        type: 'puces',
        items: variations.map(v => `${v.libelle} : ${v.apres}${v.unite} contre ${v.avant}${v.unite} à la surveillance précédente (${formaterVariation(v.variation)}, ${sensVariation(v.variation)}).`),
      })
    }
  }

  // 2. Points de vigilance et précautions
  blocs.push({ type: 'sousTitre', texte: 'Points de vigilance et précautions' })
  const vigilances: string[] = []
  if (indicateurs.ecarts.critiques > 0) {
    vigilances.push(
      `Précaution immédiate : ${indicateurs.ecarts.critiques} écart(s) critique(s) doivent faire l’objet de mesures conservatoires pour sécuriser les opérations concernées avant toute correction définitive.`,
    )
  }
  const ecartsEleves = syntheseDecision.ecartsEleves
  if (ecartsEleves > 0) {
    vigilances.push(
      `Vigilance renforcée : ${ecartsEleves} écart(s) de niveau élevé requièrent un plan d’action daté et un suivi rapproché.`,
    )
  }
  if (syntheseDecision.pacEnRetard > 0) {
    vigilances.push(
      `Retards : ${syntheseDecision.pacEnRetard} plan(s) d’action corrective sont en retard ; relancer l’exploitant et fixer des échéances fermes avec preuves attendues.`,
    )
  }
  const domainesFaibles = indicateurs.domainesChecklist
    .filter(d => d.sa + d.ns > 0 && d.taux < 80)
    .slice()
    .sort((a, b) => a.taux - b.taux)
    .slice(0, 3)
  if (domainesFaibles.length > 0) {
    vigilances.push(
      `Conformité insuffisante (< 80 %) sur : ${domainesFaibles.map(d => `${d.domaine} (${d.taux} %, ${d.ns} NS)`).join(', ')}. Ces domaines doivent être ciblés en priorité lors des prochains contrôles.`,
    )
  }
  const c1 = indicateurs.criteres.find(c => c.code === 'C1')
  if (c1 && c1.valeur != null && c1.valeur < 60) {
    const niveau = c1.valeur < 40 ? 'limitée' : 'à consolider'
    vigilances.push(
      `Maturité SGS ${niveau} (C1 = ${c1.libelle})${sgsApplicable ? '' : ' ; l’évaluation PAOE doit être consolidée'} : renforcer la formalisation des procédures, la gestion des risques et la culture de sécurité.`,
    )
  }
  if (indicateurs.checklist.nv > 0) {
    vigilances.push(
      `${indicateurs.checklist.nv} point(s) de checklist non vérifié(s) (NV) : compléter les vérifications pour éviter une sous-estimation du niveau de conformité.`,
    )
  }
  if (indicateurs.tendance === 'baisse') {
    vigilances.push(
      `Tendance du score de risque en baisse : analyser les causes de dégradation et consolider les actions correctives déjà engagées.`,
    )
  }
  if (synthesePac.present && synthesePac.actions.total > 0 && synthesePac.actions.taux < 50) {
    vigilances.push(
      `Progression des PAC inférieure à 50 % (${synthesePac.actions.realisees} réalisée(s) sur ${synthesePac.actions.total}) : accélérer la mise en œuvre et vérifier l’efficacité des actions.`,
    )
  }
  if (varRisque !== null && varRisque < 0) {
    vigilances.push(
      `Dégradation du score de risque de ${Math.abs(varRisque)} point(s) par rapport au relevé précédent : suivre l’évolution à chaque échéance.`,
    )
  }
  if (vigilances.length === 0) {
    vigilances.push(
      'Aucun facteur de risque majeur n’est identifié à ce stade : maintenir la surveillance, consolider les preuves et prévenir toute dérive par des contrôles périodiques.',
    )
  }
  vigilances.push(
    'Les conclusions reposent sur les données disponibles à la date du rapport ; toute donnée manquante ou non vérifiée doit être complétée avant de conclure définitivement.',
  )
  blocs.push({ type: 'puces', items: vigilances })

  // 3. Orientations et suite à donner
  blocs.push({ type: 'sousTitre', texte: 'Orientations et suite à donner' })
  const orientations: string[] = []
  const priorites = (syntheseDecision.priorites || []).map(element => String(element || '').trim()).filter(Boolean)
  const orientationsDecision = (syntheseDecision.orientations || []).map(element => String(element || '').trim()).filter(Boolean)
  for (const texte of [...priorites, ...orientationsDecision.slice(0, 3)]) {
    if (texte && !orientations.includes(texte)) orientations.push(texte)
  }
  if (orientations.length === 0) {
    orientations.push('Poursuivre le traitement des écarts et PAC dans les délais prescrits et consolider les preuves d’efficacité.')
  }
  blocs.push({ type: 'puces', items: orientations })

  return blocs
}
