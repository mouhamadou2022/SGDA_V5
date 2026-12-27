// lib/documents/rapports/graphiquesResultats.ts
// Graphiques explicatifs et de progression du rapport (même définition pour
// l'écran, l'impression, le PDF et le Word). Les données sont toujours issues
// du moteur déterministe (indicateurs + historique de l'aérodrome).

import type { IndicateursRapportSurveillance } from '@/lib/documents/studio/indicateurs'
import type { TonRapport, VarianteGraphique } from './modele'
import type { DefinitionProfilRapport } from './profilSurveillance'
import type { HistoriqueSurveillanceAerodrome } from './historiqueSurveillance'

export interface GraphiqueRapport {
  id: string
  titre: string
  description: string
  variante: VarianteGraphique
  items: Array<{
    libelle: string
    valeur: number
    affichage?: string
    ton?: TonRapport
    /** Composition d'une barre empilée (variante 'empile'). */
    segments?: Array<{ libelle?: string; valeur: number; affichage?: string; ton?: TonRapport }>
  }>
  ton?: TonRapport
  max?: number
  /** Texte central d'un anneau (ex. taux de conformité). */
  centre?: { valeur: string; libelle?: string }
  /** Variante 'courbes' : libellés des abscisses (ex. dates de surveillance). */
  categories?: string[]
  /** Variante 'courbes' : séries superposées alignées sur categories. */
  series?: Array<{ nom: string; ton?: TonRapport; valeurs: Array<number | null> }>
  note?: string
}

export interface EntreeGraphiquesResultats {
  indicateurs: IndicateursRapportSurveillance
  historique: HistoriqueSurveillanceAerodrome
  profil: DefinitionProfilRapport
  sgsComposantes?: Array<{ label?: string; score?: number; niveauGlobal?: string }>
}

const COULEURS_TON: Record<TonRapport, string> = {
  primary: '#965f10',
  success: '#0b7a54',
  warning: '#945c0c',
  danger: '#bd3434',
  info: '#1a63c2',
}

function esc(valeur: string): string {
  return String(valeur ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

export function tonSelonScore(valeur: number): TonRapport {
  if (valeur >= 80) return 'success'
  if (valeur >= 60) return 'primary'
  if (valeur >= 30) return 'warning'
  return 'danger'
}

function libelleNiveauScore(valeur: number): string {
  if (valeur >= 80) return 'Faible'
  if (valeur >= 60) return 'Moyen'
  if (valeur >= 30) return 'Élevé'
  return 'Critique'
}

function tonStatut(statut: string): TonRapport {
  const s = statut.toLowerCase()
  if (s.includes('clôtur') || s.includes('clotur')) return 'success'
  if (s.includes('retard') || s.includes('critique') || s.includes('refus')) return 'danger'
  if (s.includes('preuve') || s.includes('accept')) return 'info'
  return 'warning'
}

function tonNiveauRisque(niveau: string): TonRapport {
  const n = niveau.toLowerCase()
  if (n.includes('critique')) return 'danger'
  if (n.includes('élev') || n.includes('elev')) return 'warning'
  if (n.includes('moyen')) return 'primary'
  return 'success'
}

export function construireGraphiquesResultats(entree: EntreeGraphiquesResultats): GraphiqueRapport[] {
  const { indicateurs, historique, profil } = entree
  const graphiques: GraphiqueRapport[] = []
  const points = historique.points

  const pointsConformite = points.filter(p => p.conformite !== null).slice(-8)
  const pointsPac = points.filter(p => p.tauxCloturePac !== null).slice(-8)
  const pointsClotureEcarts = points.filter(p => p.tauxClotureEcarts !== null).slice(-8)
  const pointsEcarts = points.filter(p => p.ecartsTotal > 0).slice(-8)
  const pointsSgs = points.filter(p => p.maturiteSgs !== null).slice(-8)
  const pointsRisque = historique.evolutionRisque.slice(-8)

  const graphiqueRisque = (): GraphiqueRapport | null => {
    if (pointsRisque.length < 2) return null
    const dernier = pointsRisque[pointsRisque.length - 1]
    return {
      id: 'evolution-risque',
      titre: 'Évolution du niveau de risque global',
      description: 'Progression du score de risque global (0 à 100) d’une surveillance à l’autre. Un score élevé traduit un niveau de sécurité plus favorable.',
      variante: 'ligne',
      max: 100,
      ton: tonSelonScore(dernier.valeur),
      items: pointsRisque.map(p => ({
        libelle: p.libelle,
        valeur: p.valeur,
        affichage: `${p.valeur}/100 (${libelleNiveauScore(p.valeur)})`,
        ton: tonSelonScore(p.valeur),
      })),
      note: 'Source : profil de risque SGDA — historique des scores globaux.',
    }
  }

  const graphiqueConformite = (): GraphiqueRapport | null => {
    if (pointsConformite.length < 2) return null
    const dernier = pointsConformite[pointsConformite.length - 1]
    const taux = dernier.conformite ?? 0
    return {
      id: 'evolution-conformite',
      titre: 'Évolution du taux de conformité',
      description: 'Progression du taux de conformité (%) calculé sur les points satisfaisants et non satisfaisants de chaque surveillance.',
      variante: 'ligne',
      max: 100,
      ton: tonSelonScore(taux),
      items: pointsConformite.map(p => ({
        libelle: p.libelle,
        valeur: p.conformite ?? 0,
        affichage: `${p.conformite} %`,
        ton: tonSelonScore(p.conformite ?? 0),
      })),
      note: 'Source : checklists de surveillance — (SA / (SA + NS)) × 100.',
    }
  }

  const graphiqueCloturePac = (): GraphiqueRapport | null => {
    if (pointsPac.length < 2) return null
    const dernier = pointsPac[pointsPac.length - 1]
    const taux = dernier.tauxCloturePac ?? 0
    return {
      id: 'evolution-cloture-pac',
      titre: 'Évolution de la clôture des PAC',
      description: 'Progression du taux de clôture des plans d’actions correctives (%) par surveillance de l’aérodrome.',
      variante: 'ligne',
      max: 100,
      ton: tonSelonScore(taux),
      items: pointsPac.map(p => ({
        libelle: p.libelle,
        valeur: p.tauxCloturePac ?? 0,
        affichage: `${p.tauxCloturePac} % (${p.pacClotures}/${p.pacTotal})`,
        ton: tonSelonScore(p.tauxCloturePac ?? 0),
      })),
      note: 'Source : écarts et PAC — nombre de PAC clôturés / PAC engagés.',
    }
  }

  const graphiqueClotureEcarts = (): GraphiqueRapport | null => {
    if (pointsClotureEcarts.length < 2) return null
    const dernier = pointsClotureEcarts[pointsClotureEcarts.length - 1]
    const taux = dernier.tauxClotureEcarts ?? 0
    return {
      id: 'evolution-cloture-ecarts',
      titre: 'Évolution de la clôture des écarts',
      description: 'Progression du taux de clôture des écarts (%) par surveillance de l’aérodrome.',
      variante: 'ligne',
      max: 100,
      ton: tonSelonScore(taux),
      items: pointsClotureEcarts.map(p => ({
        libelle: p.libelle,
        valeur: p.tauxClotureEcarts ?? 0,
        affichage: `${p.tauxClotureEcarts} % (${p.ecartsClotures}/${p.ecartsTotal})`,
        ton: tonSelonScore(p.tauxClotureEcarts ?? 0),
      })),
      note: 'Source : écarts de surveillance — nombre d’écarts clôturés / écarts constatés.',
    }
  }

  const graphiqueEvolutionSgs = (): GraphiqueRapport | null => {
    if (pointsSgs.length < 2) return null
    const dernier = pointsSgs[pointsSgs.length - 1]
    const score = dernier.maturiteSgs ?? 0
    return {
      id: 'evolution-sgs',
      titre: 'Évolution de la maturité SGS (PAOE)',
      description: 'Progression du score global de maturité du système de gestion de la sécurité (0 à 100) évalué lors de chaque surveillance.',
      variante: 'ligne',
      max: 100,
      ton: tonSelonScore(score),
      items: pointsSgs.map(p => ({
        libelle: p.libelle,
        valeur: p.maturiteSgs ?? 0,
        affichage: `${p.maturiteSgs}/100`,
        ton: tonSelonScore(p.maturiteSgs ?? 0),
      })),
      note: 'Source : évaluations SGS / PAOE des surveillances — score global de maturité.',
    }
  }

  const graphiqueSyntheseEvolutions = (): GraphiqueRapport | null => {
    const pointsSuivis = points.filter(p =>
      p.conformite !== null || p.tauxCloturePac !== null || p.tauxClotureEcarts !== null || p.maturiteSgs !== null,
    ).slice(-8)
    if (pointsSuivis.length < 2) return null
    const series: NonNullable<GraphiqueRapport['series']> = []
    if (pointsSuivis.some(p => p.conformite !== null)) {
      series.push({ nom: 'Conformité checklist (%)', ton: 'info', valeurs: pointsSuivis.map(p => p.conformite) })
    }
    if (pointsSuivis.some(p => p.tauxCloturePac !== null)) {
      series.push({ nom: 'Clôture des PAC (%)', ton: 'success', valeurs: pointsSuivis.map(p => p.tauxCloturePac) })
    }
    if (pointsSuivis.some(p => p.tauxClotureEcarts !== null)) {
      series.push({ nom: 'Clôture des écarts (%)', ton: 'warning', valeurs: pointsSuivis.map(p => p.tauxClotureEcarts) })
    }
    if (pointsSuivis.some(p => p.maturiteSgs !== null)) {
      series.push({ nom: 'Maturité SGS (/100)', ton: 'primary', valeurs: pointsSuivis.map(p => p.maturiteSgs) })
    }
    if (series.length < 2) return null
    return {
      id: 'evolution-indicateurs',
      titre: 'Évolution comparée des indicateurs de performance',
      description: 'Trajectoire conjointe de la conformité, de la clôture des PAC et des écarts et de la maturité SGS d’une surveillance à l’autre (échelle 0–100). Toute série en recul signale une dynamique à corriger.',
      variante: 'courbes',
      max: 100,
      categories: pointsSuivis.map(p => p.libelle),
      series,
      items: [],
      note: 'Source : historique des surveillances de l’aérodrome (checklists, écarts, PAC, évaluations SGS).',
    }
  }

  const graphiqueEcartsConstates = (): GraphiqueRapport | null => {
    if (pointsEcarts.length < 2) return null
    return {
      id: 'ecarts-par-surveillance',
      titre: 'Traitement des écarts constatés par surveillance',
      description: 'Composition du sort des écarts de chaque surveillance : clôturés, en retard ou encore en cours de traitement.',
      variante: 'empile',
      items: pointsEcarts.map(p => {
        const enCours = Math.max(0, p.ecartsTotal - p.ecartsClotures - p.ecartsEnRetard)
        return {
          libelle: p.libelle,
          valeur: p.ecartsTotal,
          affichage: `${p.ecartsTotal} écart(s) — ${p.ecartsClotures} clôturé(s)`,
          ton: p.ecartsEnRetard > 0 ? 'danger' : p.ecartsClotures < p.ecartsTotal ? 'warning' : 'success',
          segments: [
            { libelle: 'Clôturés', valeur: p.ecartsClotures, ton: 'success' as const },
            { libelle: 'En retard', valeur: p.ecartsEnRetard, ton: 'danger' as const },
            { libelle: 'En cours', valeur: enCours, ton: 'warning' as const },
          ].filter(s => s.valeur > 0),
        }
      }),
      note: 'Source : module Écarts — statut de traitement des écarts par surveillance.',
    }
  }

  const graphiqueJaugeScore = (): GraphiqueRapport | null => {
    if (indicateurs.scoreGlobal == null) return null
    const score = Math.max(0, Math.min(100, Math.round(indicateurs.scoreGlobal)))
    return {
      id: 'jauge-score-global',
      titre: 'Score global de risque du site',
      description: 'Positionnement du score global de risque sur l’échelle 0–100 (zones rouge, ambre, verte) et tendance par rapport aux surveillances antérieures.',
      variante: 'jauge',
      max: 100,
      ton: tonSelonScore(score),
      items: [{
        libelle: `Niveau ${libelleNiveauScore(score).toLowerCase()} — tendance ${indicateurs.libelleTendance}`,
        valeur: score,
        affichage: `${score}/100`,
        ton: tonSelonScore(score),
      }],
      note: 'Source : profil de risque SGDA du site.',
    }
  }

  const graphiqueProfilCriteres = (): GraphiqueRapport | null => {
    const items = indicateurs.criteres
      .filter(c => c.valeur !== null)
      .map(c => ({
        libelle: `${c.code} — ${c.label}`,
        valeur: c.valeur as number,
        affichage: `${c.valeur}/100${c.maturiteSgs ? ` (${c.maturiteSgs})` : ''}`,
        ton: tonSelonScore(c.valeur as number),
      }))
    if (items.length === 0) return null
    return {
      id: 'profil-c1-c5',
      titre: 'Profil de risque actuel C1–C5',
      description: 'Lecture des cinq dimensions du profil de risque du site (score sur 100 ; plus élevé = plus favorable).',
      variante: items.length >= 3 ? 'radar' : 'barres',
      max: 100,
      items,
      note: 'Source : profil de risque SGDA du site.',
    }
  }

  const graphiqueChecklist = (): GraphiqueRapport | null => {
    const c = indicateurs.checklist
    if (c.total <= 0) return null
    const pct = (n: number) => Math.round((n / c.total) * 100)
    return {
      id: 'repartition-checklist',
      titre: 'Répartition des points de checklist',
      description: 'Répartition des points contrôlés entre satisfaisants, non satisfaisants, non vérifiés et non applicables.',
      variante: 'anneau',
      max: c.total,
      centre: { valeur: `${c.taux} %`, libelle: 'Conformité' },
      items: [
        { libelle: 'Satisfaisant (SA)', valeur: c.sa, affichage: `${c.sa} (${pct(c.sa)} %)`, ton: 'success' },
        { libelle: 'Non satisfaisant (NS)', valeur: c.ns, affichage: `${c.ns} (${pct(c.ns)} %)`, ton: 'danger' },
        { libelle: 'Non vérifié (NV)', valeur: c.nv, affichage: `${c.nv} (${pct(c.nv)} %)`, ton: 'warning' },
        { libelle: 'Non applicable (NA)', valeur: c.na, affichage: `${c.na} (${pct(c.na)} %)`, ton: 'info' },
      ],
      note: `Taux de conformité global : ${c.taux} % sur ${c.total} point(s).`,
    }
  }

  const graphiqueDomainesConformite = (): GraphiqueRapport | null => {
    const domaines = indicateurs.domainesChecklist
      .filter(d => d.sa + d.ns > 0)
      .slice()
      .sort((a, b) => a.taux - b.taux)
    if (domaines.length === 0) return null
    return {
      id: 'conformite-par-domaine',
      titre: 'Taux de conformité par domaine',
      description: 'Niveau de conformité constaté sur chaque domaine évalué de la checklist (SA / (SA + NS) × 100). Les domaines les plus sensibles apparaissent en premier.',
      variante: 'barres',
      max: 100,
      items: domaines.map(d => ({
        libelle: d.domaine,
        valeur: d.taux,
        affichage: `${d.taux} % (${d.sa} SA / ${d.ns} NS)`,
        ton: tonSelonScore(d.taux),
      })),
      note: 'Source : checklist de surveillance — points satisfaisants et non satisfaisants par domaine.',
    }
  }

  const graphiqueCompositionDomaines = (): GraphiqueRapport | null => {
    const domaines = indicateurs.domainesChecklist.filter(d => d.total > 0)
    if (domaines.length < 2) return null
    return {
      id: 'composition-checklist-domaines',
      titre: 'Composition des résultats par domaine',
      description: 'Part des points satisfaisants, non satisfaisants, non vérifiés et non applicables dans chaque domaine de la checklist (barres empilées en %).',
      variante: 'empile',
      items: domaines.map(d => ({
        libelle: d.domaine,
        valeur: d.total,
        affichage: d.taux > 0 ? `${d.taux} % SA/(SA+NS)` : 'non évalué',
        ton: tonSelonScore(d.taux),
        segments: [
          { libelle: 'Satisfaisant (SA)', valeur: d.sa, ton: 'success' as const },
          { libelle: 'Non satisfaisant (NS)', valeur: d.ns, ton: 'danger' as const },
          { libelle: 'Non vérifié (NV)', valeur: d.nv, ton: 'warning' as const },
          { libelle: 'Non applicable (NA)', valeur: d.na, ton: 'info' as const },
        ].filter(s => s.valeur > 0),
      })),
      note: 'Source : checklist de surveillance — répartition des résultats par domaine.',
    }
  }

  const graphiqueEcartsNiveau = (): GraphiqueRapport | null => {
    if (indicateurs.ecarts.total <= 0 || indicateurs.ecarts.parNiveau.length === 0) return null
    return {
      id: 'ecarts-par-niveau',
      titre: 'Écarts constatés par niveau de risque',
      description: 'Répartition des écarts selon leur niveau de criticité.',
      variante: 'anneau',
      max: indicateurs.ecarts.total,
      centre: { valeur: String(indicateurs.ecarts.total), libelle: 'Écarts' },
      items: indicateurs.ecarts.parNiveau.map(r => ({
        libelle: r.label,
        valeur: r.count,
        affichage: `${r.count} (${r.pourcentage} %)`,
        ton: tonNiveauRisque(r.label),
      })),
      note: 'Source : écarts de la surveillance.',
    }
  }

  const graphiqueEcartsStatut = (): GraphiqueRapport | null => {
    if (indicateurs.ecarts.total <= 0 || indicateurs.ecarts.parStatut.length === 0) return null
    const max = Math.max(1, ...indicateurs.ecarts.parStatut.map(r => r.count))
    return {
      id: 'ecarts-par-statut',
      titre: 'Écarts et PAC par statut de traitement',
      description: 'Positionnement des écarts dans le cycle de traitement des plans d’actions correctives (PAC).',
      variante: 'barres',
      max,
      items: indicateurs.ecarts.parStatut.map(r => ({
        libelle: r.label,
        valeur: r.count,
        affichage: `${r.count} (${r.pourcentage} %)`,
        ton: tonStatut(r.label),
      })),
      note: 'Source : module Écarts / PAC.',
    }
  }

  const graphiqueSgs = (): GraphiqueRapport | null => {
    const comps = (entree.sgsComposantes || []).filter(c => typeof c.score === 'number')
    if (comps.length === 0) return null
    return {
      id: 'sgs-composantes',
      titre: 'Maturité SGS par composante (PAOE)',
      description: 'Niveau de maturité du système de gestion de la sécurité par composante PAOE.',
      variante: 'barres',
      max: 100,
      items: comps.map(c => ({
        libelle: c.label || 'Composante',
        valeur: Math.max(0, Math.min(100, c.score as number)),
        affichage: `${c.score} %${c.niveauGlobal ? ` (${c.niveauGlobal})` : ''}`,
        ton: tonSelonScore(c.score as number),
      })),
      note: 'Source : évaluation SGS / PAOE de la surveillance.',
    }
  }

  const suiviPrioritaire = ['suivi_ecarts', 'mise_oeuvre_pac', 'mixte'].includes(profil.code)
  const blocsPrioriteSuivi = [
    graphiqueCloturePac(),
    graphiqueClotureEcarts(),
    graphiqueSyntheseEvolutions(),
    graphiqueJaugeScore(),
    graphiqueRisque(),
    graphiqueEvolutionSgs(),
    graphiqueConformite(),
    graphiqueEcartsStatut(),
    graphiqueEcartsNiveau(),
    graphiqueEcartsConstates(),
    graphiqueCompositionDomaines(),
    graphiqueChecklist(),
    graphiqueDomainesConformite(),
    graphiqueSgs(),
    graphiqueProfilCriteres(),
  ]
  const blocsPrioriteStandard = [
    graphiqueJaugeScore(),
    graphiqueRisque(),
    graphiqueSyntheseEvolutions(),
    graphiqueConformite(),
    graphiqueEvolutionSgs(),
    graphiqueProfilCriteres(),
    graphiqueChecklist(),
    graphiqueCompositionDomaines(),
    graphiqueDomainesConformite(),
    graphiqueSgs(),
    graphiqueEcartsNiveau(),
    graphiqueEcartsStatut(),
    graphiqueCloturePac(),
    graphiqueClotureEcarts(),
    graphiqueEcartsConstates(),
  ]
  for (const g of suiviPrioritaire ? blocsPrioriteSuivi : blocsPrioriteStandard) {
    if (g) graphiques.push(g)
  }
  return graphiques
}

function tronquer(valeur: string, max = 11): string {
  const t = String(valeur ?? '')
  return t.length > max ? `${t.slice(0, max - 1)}…` : t
}

function rendreBarresHtml(graphique: GraphiqueRapport): string {
  const max = Math.max(1, graphique.max ?? Math.max(...graphique.items.map(i => i.valeur), 1))
  const lignes = graphique.items.map(item => {
    const couleur = COULEURS_TON[item.ton || graphique.ton || 'primary']
    const pct = Math.max(0, Math.min(100, (item.valeur / max) * 100))
    return `
      <div style="display:flex;align-items:center;gap:8px;margin:4px 0;font-family:Arial,Helvetica,sans-serif;font-size:9.5px;color:#0d1726;">
        <span style="width:34%;min-width:110px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(item.libelle)}</span>
        <span style="flex:1;height:8px;border-radius:3px;background:#eef2f8;overflow:hidden;display:block;">
          <span style="display:block;height:100%;width:${pct.toFixed(1)}%;background:${couleur};border-radius:3px;"></span>
        </span>
        <span style="min-width:96px;text-align:right;font-weight:700;font-variant-numeric:tabular-nums;">${esc(item.affichage ?? String(item.valeur))}</span>
      </div>`
  }).join('')
  return `<div>${lignes}</div>`
}

function rendreLigneSvg(graphique: GraphiqueRapport): string {
  const items = graphique.items
  if (items.length === 0) return ''
  const W = 640
  const H = 210
  const margeG = 38
  const margeD = 16
  const margeH = 22
  const margeB = 44
  const zoneW = W - margeG - margeD
  const zoneH = H - margeH - margeB
  const max = Math.max(1, graphique.max ?? Math.max(...items.map(i => i.valeur), 1))
  const couleur = COULEURS_TON[graphique.ton || 'primary']
  const x = (index: number) => items.length === 1 ? margeG + zoneW / 2 : margeG + (index / (items.length - 1)) * zoneW
  const y = (valeur: number) => margeH + zoneH - (Math.max(0, Math.min(max, valeur)) / max) * zoneH
  const points = items.map((item, i) => ({ ...item, x: x(i), y: y(item.valeur) }))
  const polyligne = points.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')
  const aire = `${points[0].x.toFixed(1)},${(margeH + zoneH).toFixed(1)} ${polyligne} ${points[points.length - 1].x.toFixed(1)},${(margeH + zoneH).toFixed(1)}`
  const grille = [0, 0.25, 0.5, 0.75, 1].map(f => {
    const yy = margeH + zoneH - f * zoneH
    const val = Math.round(max * f)
    return `<line x1="${margeG}" y1="${yy.toFixed(1)}" x2="${W - margeD}" y2="${yy.toFixed(1)}" stroke="#e2e8f1" stroke-width="1" />
      <text x="${margeG - 5}" y="${(yy + 3).toFixed(1)}" text-anchor="end" font-family="Arial,Helvetica,sans-serif" font-size="8" fill="#6b7a90">${val}</text>`
  }).join('')
  const etiquettes = points.map(p => `<text x="${p.x.toFixed(1)}" y="${H - margeB + 15}" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-size="8" fill="#48566e">${esc(tronquer(p.libelle, 10))}</text>`).join('')
  const valeurs = points.map(p => `<text x="${p.x.toFixed(1)}" y="${Math.max(10, p.y - 7).toFixed(1)}" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-size="8.5" font-weight="700" fill="${couleur}">${esc(String(Math.round(p.valeur)))}</text>`).join('')
  const ronds = points.map(p => `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="3.2" fill="#ffffff" stroke="${couleur}" stroke-width="2" />`).join('')
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" height="auto" role="img" aria-label="${esc(graphique.titre)}" style="display:block;max-width:100%;">
    ${grille}
    <polygon points="${aire}" fill="${couleur}" fill-opacity="0.08" />
    <polyline points="${polyligne}" fill="none" stroke="${couleur}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round" />
    ${ronds}${valeurs}${etiquettes}
  </svg>`
}

function cheminSecteur(
  cx: number,
  cy: number,
  rInt: number,
  rExt: number,
  a0: number,
  a1: number,
): string {
  const grand = a1 - a0 > Math.PI ? 1 : 0
  const p = (r: number, a: number) => `${(cx + r * Math.cos(a)).toFixed(2)} ${(cy + r * Math.sin(a)).toFixed(2)}`
  return [
    `M ${p(rExt, a0)}`,
    `A ${rExt} ${rExt} 0 ${grand} 1 ${p(rExt, a1)}`,
    `L ${p(rInt, a1)}`,
    `A ${rInt} ${rInt} 0 ${grand} 0 ${p(rInt, a0)}`,
    'Z',
  ].join(' ')
}

function rendreJaugeSvg(graphique: GraphiqueRapport): string {
  const item = graphique.items[0]
  if (!item) return ''
  const max = Math.max(1, graphique.max ?? 100)
  const borne = Math.max(0, Math.min(max, item.valeur))
  const cx = 320
  const cy = 210
  const R = 150
  const ep = 30
  const rInt = R - ep / 2
  const rExt = R + ep / 2
  const zones: Array<[number, number, string]> = [
    [0, 0.4, COULEURS_TON.danger],
    [0.4, 0.6, COULEURS_TON.warning],
    [0.6, 1, COULEURS_TON.success],
  ]
  const arcs = zones.map(([f0, f1, couleur]) => {
    const a0 = Math.PI + f0 * Math.PI
    const a1 = Math.PI + f1 * Math.PI
    return `<path d="${cheminSecteur(cx, cy, rInt, rExt, a0, a1)}" fill="${couleur}" />`
  }).join('')
  const angle = Math.PI + (borne / max) * Math.PI
  const nx = cx + (R - 24) * Math.cos(angle)
  const ny = cy + (R - 24) * Math.sin(angle)
  const couleur = COULEURS_TON[item.ton || graphique.ton || 'primary']
  return `<svg viewBox="0 0 640 300" width="100%" height="auto" role="img" aria-label="${esc(graphique.titre)}" style="display:block;max-width:100%;">
    ${arcs}
    <text x="${cx - R - 6}" y="${cy + 22}" text-anchor="end" font-family="Arial,Helvetica,sans-serif" font-size="15" fill="#48566e">0</text>
    <text x="${cx + R + 6}" y="${cy + 22}" text-anchor="start" font-family="Arial,Helvetica,sans-serif" font-size="15" fill="#48566e">${max}</text>
    <line x1="${cx}" y1="${cy}" x2="${nx.toFixed(1)}" y2="${ny.toFixed(1)}" stroke="#0d1726" stroke-width="4" stroke-linecap="round" />
    <circle cx="${cx}" cy="${cy}" r="8" fill="#0d1726" />
    <circle cx="${cx}" cy="${cy}" r="3" fill="#ffffff" />
    <text x="${cx}" y="${cy + 54}" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-size="42" font-weight="700" fill="${couleur}">${esc(item.affichage || `${Math.round(borne)}/${max}`)}</text>
    <text x="${cx}" y="${cy + 82}" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-size="15" fill="#48566e">${esc(item.libelle || '')}</text>
  </svg>`
}

function rendreAnneauSvg(graphique: GraphiqueRapport): string {
  const items = graphique.items.filter(it => it.valeur > 0)
  const total = items.reduce((somme, it) => somme + it.valeur, 0)
  const cx = 130
  const cy = 125
  const rExt = 100
  const rInt = 60
  let angle = -Math.PI / 2
  const secteurs = items.map(it => {
    const part = it.valeur / Math.max(1, total)
    const fin = angle + part * Math.PI * 2
    const marge = part < 1 ? 0.012 : 0
    const couleur = COULEURS_TON[it.ton || graphique.ton || 'primary']
    const chemin = part >= 0.999
      ? `${cheminSecteur(cx, cy, rInt, rExt, 0, Math.PI)} ${cheminSecteur(cx, cy, rInt, rExt, Math.PI, Math.PI * 2)}`
      : cheminSecteur(cx, cy, rInt, rExt, angle + marge, fin - marge)
    angle = fin
    return `<path d="${chemin}" fill="${couleur}" />`
  }).join('')
  const centreValeur = graphique.centre?.valeur || String(total)
  const centreLibelle = graphique.centre?.libelle || ''
  const legende = graphique.items.map((it, i) => {
    const couleur = COULEURS_TON[it.ton || graphique.ton || 'primary']
    const pct = total > 0 ? Math.round((Math.max(0, it.valeur) / total) * 100) : 0
    const valeur = it.affichage || `${it.valeur} (${pct} %)`
    return `<div style="display:flex;align-items:center;gap:8px;margin:5px 0;font-family:Arial,Helvetica,sans-serif;font-size:12px;color:#0d1726;">
        <span style="width:11px;height:11px;border-radius:2px;background:${couleur};flex:0 0 auto;"></span>
        <span style="flex:1;min-width:0;">${esc(it.libelle)}</span>
        <span style="font-weight:700;white-space:nowrap;">${esc(valeur)}</span>
      </div>`
  }).join('')
  return `<div style="display:flex;align-items:center;gap:18px;flex-wrap:wrap;">
    <svg viewBox="0 0 260 250" width="240" height="230" role="img" aria-label="${esc(graphique.titre)}" style="display:block;flex:0 0 auto;max-width:100%;">
      ${secteurs || `<circle cx="${cx}" cy="${cy}" r="${(rExt + rInt) / 2}" fill="none" stroke="#e2e8f1" stroke-width="${rExt - rInt}" />`}
      <text x="${cx}" y="${cy + 2}" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-size="${String(centreValeur).length > 5 ? 22 : 30}" font-weight="700" fill="#0d1726">${esc(centreValeur)}</text>
      <text x="${cx}" y="${cy + 22}" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-size="12" fill="#48566e">${esc(centreLibelle)}</text>
    </svg>
    <div style="flex:1;min-width:200px;">${legende}</div>
  </div>`
}

function rendreRadarSvg(graphique: GraphiqueRapport): string {
  const items = graphique.items
  if (items.length < 3) return rendreBarresHtml(graphique)
  const max = Math.max(1, graphique.max ?? Math.max(...items.map(i => i.valeur), 1))
  const cx = 320
  const cy = 200
  const R = 135
  const n = items.length
  const point = (i: number, rayon: number) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / n
    return [cx + rayon * Math.cos(a), cy + rayon * Math.sin(a)] as const
  }
  const grille = [0.25, 0.5, 0.75, 1].map(f =>
    `<polygon points="${items.map((_, i) => point(i, R * f).join(',')).join(' ')}" fill="none" stroke="#dbe3ee" stroke-width="${f === 1 ? 1.3 : 0.8}" />`,
  ).join('')
  const axes = items.map((_, i) => {
    const [x2, y2] = point(i, R)
    return `<line x1="${cx}" y1="${cy}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="#dbe3ee" stroke-width="0.8" />`
  }).join('')
  const couleur = COULEURS_TON[graphique.ton || 'primary']
  const pointsDonnees = items.map((it, i) => point(i, R * Math.max(0, Math.min(1, it.valeur / max))))
  const polygone = `<polygon points="${pointsDonnees.map(p => p.join(',')).join(' ')}" fill="${couleur}" fill-opacity="0.2" stroke="${couleur}" stroke-width="2.4" />`
  const ronds = pointsDonnees.map(p => `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="4" fill="${couleur}" />`).join('')
  const etiquettes = items.map((it, i) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / n
    const lx = cx + (R + 22) * Math.cos(a)
    const ly = cy + (R + 22) * Math.sin(a)
    const anchor = Math.cos(a) > 0.25 ? 'start' : Math.cos(a) < -0.25 ? 'end' : 'middle'
    const ajustY = Math.sin(a) < -0.4 ? -4 : Math.sin(a) > 0.4 ? 12 : 0
    return `<text x="${lx.toFixed(1)}" y="${(ly + ajustY).toFixed(1)}" text-anchor="${anchor}" font-family="Arial,Helvetica,sans-serif" font-size="13" font-weight="700" fill="#0d1726">${esc(tronquer(it.libelle, 22))}</text>
      <text x="${lx.toFixed(1)}" y="${(ly + ajustY + 16).toFixed(1)}" text-anchor="${anchor}" font-family="Arial,Helvetica,sans-serif" font-size="12" fill="#48566e">${esc(it.affichage || `${it.valeur}/${max}`)}</text>`
  }).join('')
  return `<svg viewBox="0 0 640 400" width="100%" height="auto" role="img" aria-label="${esc(graphique.titre)}" style="display:block;max-width:100%;">
    ${grille}${axes}${polygone}${ronds}${etiquettes}
  </svg>`
}

function rendreCourbesSvg(graphique: GraphiqueRapport): string {
  const series = (graphique.series || []).filter(s => s.valeurs.some(v => v !== null))
  const categories = (graphique.categories || []).slice(0, 16)
  if (series.length === 0 || categories.length === 0) return ''
  const W = 640
  const H = 236
  const margeG = 38
  const margeD = 16
  const margeH = 20
  const margeB = 42
  const zoneW = W - margeG - margeD
  const zoneH = H - margeH - margeB
  const max = Math.max(1, graphique.max ?? 100)
  const nb = Math.max(categories.length, ...series.map(s => s.valeurs.length))
  const x = (i: number) => nb === 1 ? margeG + zoneW / 2 : margeG + (i / (nb - 1)) * zoneW
  const y = (v: number) => margeH + zoneH - (Math.max(0, Math.min(max, v)) / max) * zoneH
  const palette: TonRapport[] = ['info', 'success', 'warning', 'primary', 'danger']
  const grille = [0, 0.25, 0.5, 0.75, 1].map(f => {
    const yy = margeH + zoneH - f * zoneH
    return `<line x1="${margeG}" y1="${yy.toFixed(1)}" x2="${W - margeD}" y2="${yy.toFixed(1)}" stroke="#e2e8f1" stroke-width="1" />
      <text x="${margeG - 5}" y="${(yy + 3).toFixed(1)}" text-anchor="end" font-family="Arial,Helvetica,sans-serif" font-size="8" fill="#6b7a90">${Math.round(max * f)}</text>`
  }).join('')
  const pasLabel = nb > 6 ? Math.ceil(nb / 6) : 1
  const etiquettes = categories.map((cat, i) => {
    if (i % pasLabel !== 0) return ''
    return `<text x="${x(i).toFixed(1)}" y="${H - margeB + 16}" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-size="8" fill="#48566e">${esc(tronquer(cat, 9))}</text>`
  }).join('')
  const legendes: string[] = []
  const traces = series.map((s, idx) => {
    const ton = s.ton || palette[idx % palette.length]
    const couleur = COULEURS_TON[ton]
    const points = s.valeurs.slice(0, nb)
    let segment = ''
    let precedent: { x: number; y: number } | null = null
    points.forEach((val, i) => {
      if (val === null || !Number.isFinite(val)) { precedent = null; return }
      const p = { x: x(i), y: y(val) }
      if (precedent) segment += `<line x1="${precedent.x.toFixed(1)}" y1="${precedent.y.toFixed(1)}" x2="${p.x.toFixed(1)}" y2="${p.y.toFixed(1)}" stroke="${couleur}" stroke-width="2.2" stroke-linecap="round" />`
      precedent = p
    })
    const marqueurs = points.map((val, i) => {
      if (val === null || !Number.isFinite(val)) return ''
      return `<circle cx="${x(i).toFixed(1)}" cy="${y(val).toFixed(1)}" r="3" fill="#ffffff" stroke="${couleur}" stroke-width="1.8" />`
    }).join('')
    const derniere = [...points].reverse().find(v => v !== null && Number.isFinite(v))
    legendes.push(`<div style="display:flex;align-items:center;gap:8px;margin:4px 0;font-family:Arial,Helvetica,sans-serif;font-size:11px;color:#0d1726;">
      <span style="width:14px;height:4px;border-radius:2px;background:${couleur};flex:0 0 auto;"></span>
      <span style="flex:1;">${esc(s.nom)}</span>
      <span style="font-weight:700;white-space:nowrap;">${derniere !== undefined && derniere !== null ? `${Math.round(derniere)}${max === 100 && !/\/\s*100/.test(s.nom) ? ' %' : ''}` : '—'}</span>
    </div>`)
    return `${segment}${marqueurs}`
  }).join('')
  return `<div style="display:flex;flex-wrap:wrap;gap:14px;align-items:flex-start;">
    <svg viewBox="0 0 ${W} ${H}" style="flex:1 1 420px;min-width:300px;max-width:100%;display:block;" role="img" aria-label="${esc(graphique.titre)}">
      ${grille}${etiquettes}${traces}
    </svg>
    <div style="flex:1 1 220px;min-width:200px;">${legendes.join('')}</div>
  </div>`
}

function rendreEmpileHtml(graphique: GraphiqueRapport): string {
  const legendes: Array<{ libelle: string; couleur: string }> = []
  for (const item of graphique.items) {
    for (const sg of item.segments || []) {
      const libelle = sg.libelle || 'Part'
      if (!legendes.some(l => l.libelle === libelle)) {
        legendes.push({ libelle, couleur: COULEURS_TON[sg.ton || 'primary'] })
      }
    }
  }
  const entete = legendes.length > 0
    ? `<div style="display:flex;flex-wrap:wrap;gap:14px;margin:0 0 8px;font-family:Arial,Helvetica,sans-serif;font-size:11px;color:#0d1726;">${legendes.map(l => `<span style="display:inline-flex;align-items:center;gap:6px;"><span style="width:11px;height:11px;border-radius:2px;background:${l.couleur};display:inline-block;"></span>${esc(l.libelle)}</span>`).join('')}</div>`
    : ''
  const lignes = graphique.items.map(item => {
    const total = Math.max(1, (item.segments || []).reduce((somme, sg) => somme + Math.max(0, sg.valeur), 0) || item.valeur)
    const parts = (item.segments || []).map(sg => {
      const pct = (Math.max(0, sg.valeur) / total) * 100
      if (pct <= 0) return ''
      const couleur = COULEURS_TON[sg.ton || 'primary']
      const label = pct >= 12 ? `<span style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-family:Arial,Helvetica,sans-serif;font-size:9px;font-weight:700;color:#ffffff;">${Math.round(pct)} %</span>` : ''
      return `<span style="width:${pct.toFixed(1)}%;background:${couleur};display:block;height:100%;position:relative;">${label}</span>`
    }).join('')
    return `<div style="display:flex;align-items:center;gap:8px;margin:5px 0;font-family:Arial,Helvetica,sans-serif;font-size:10px;color:#0d1726;">
      <span style="width:30%;min-width:90px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(item.libelle)}</span>
      <span style="flex:1;height:13px;border-radius:2px;background:#eef2f8;overflow:hidden;display:flex;">${parts}</span>
      <span style="min-width:96px;text-align:right;font-weight:700;white-space:nowrap;">${esc(item.affichage ?? String(item.valeur))}</span>
    </div>`
  }).join('')
  return `<div>${entete}${lignes}</div>`
}

export function graphiqueVersHtml(graphique: GraphiqueRapport): string {
  const contenu = graphique.variante === 'ligne'
    ? rendreLigneSvg(graphique)
    : graphique.variante === 'courbes'
      ? rendreCourbesSvg(graphique)
      : graphique.variante === 'empile'
        ? rendreEmpileHtml(graphique)
        : graphique.variante === 'jauge'
          ? rendreJaugeSvg(graphique)
          : graphique.variante === 'anneau'
            ? rendreAnneauSvg(graphique)
            : graphique.variante === 'radar'
              ? rendreRadarSvg(graphique)
              : rendreBarresHtml(graphique)
  return `
    <div style="margin:0 0 16px;padding:10px 12px;border:1px solid #cbd5e3;border-radius:4px;background:#ffffff;break-inside:avoid;page-break-inside:avoid;">
      <div style="font-family:Times New Roman,Times,serif;font-size:12pt;font-weight:700;color:#0d1726;margin:0 0 2px;">${esc(graphique.titre)}</div>
      <div style="font-family:Arial,Helvetica,sans-serif;font-size:11px;color:#48566e;margin:0 0 8px;line-height:1.4;">${esc(graphique.description)}</div>
      ${contenu}
      ${graphique.note ? `<div style="font-family:Arial,Helvetica,sans-serif;font-size:10px;color:#6b7a90;font-style:italic;margin-top:6px;">${esc(graphique.note)}</div>` : ''}
    </div>`
}

export function graphiquesVersHtml(graphiques: GraphiqueRapport[]): string {
  if (!graphiques.length) return ''
  return `
    <div class="rapport-graphiques" style="margin:18px 0 10px;">
      <div style="font-family:Times New Roman,Times,serif;font-size:14pt;font-weight:700;color:#0d1726;margin:0 0 4px;">Graphiques explicatifs et évolution</div>
      <div style="font-family:Arial,Helvetica,sans-serif;font-size:9.5px;color:#48566e;margin:0 0 12px;line-height:1.45;">Lecture visuelle des résultats et de leur progression dans le temps pour appuyer la décision et le maintien du niveau de sécurité.</div>
      ${graphiques.map(graphiqueVersHtml).join('')}
    </div>`
}
