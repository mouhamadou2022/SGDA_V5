// lib/documents/rapports/graphiquesResultats.ts
// Graphiques explicatifs et de progression du rapport (même définition pour
// l'écran, l'impression, le PDF et le Word). Les données sont toujours issues
// du moteur déterministe (indicateurs + historique de l'aérodrome).

import type { IndicateursRapportSurveillance } from '@/lib/documents/studio/indicateurs'
import type { TonRapport } from './modele'
import type { DefinitionProfilRapport } from './profilSurveillance'
import type { HistoriqueSurveillanceAerodrome } from './historiqueSurveillance'

export interface GraphiqueRapport {
  id: string
  titre: string
  description: string
  variante: 'barres' | 'ligne'
  items: Array<{ libelle: string; valeur: number; affichage?: string; ton?: TonRapport }>
  ton?: TonRapport
  max?: number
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

  const graphiqueEcartsConstates = (): GraphiqueRapport | null => {
    if (pointsEcarts.length < 2) return null
    const max = Math.max(1, ...pointsEcarts.map(p => p.ecartsTotal))
    return {
      id: 'ecarts-par-surveillance',
      titre: 'Écarts constatés par surveillance',
      description: 'Volume d’écarts constatés à chaque surveillance et état actuel de leur traitement (clôturés, en retard).',
      variante: 'barres',
      max,
      items: pointsEcarts.map(p => ({
        libelle: p.libelle,
        valeur: p.ecartsTotal,
        affichage: `${p.ecartsTotal} constaté(s) · ${p.ecartsClotures} clôturé(s) · ${p.ecartsEnRetard} en retard`,
        ton: p.ecartsEnRetard > 0 ? 'danger' : p.ecartsClotures < p.ecartsTotal ? 'warning' : 'success',
      })),
      note: 'Source : module Écarts — répartition par surveillance.',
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
      variante: 'barres',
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
      variante: 'barres',
      max: c.total,
      items: [
        { libelle: 'Satisfaisant (SA)', valeur: c.sa, affichage: `${c.sa} (${pct(c.sa)} %)`, ton: 'success' },
        { libelle: 'Non satisfaisant (NS)', valeur: c.ns, affichage: `${c.ns} (${pct(c.ns)} %)`, ton: 'danger' },
        { libelle: 'Non vérifié (NV)', valeur: c.nv, affichage: `${c.nv} (${pct(c.nv)} %)`, ton: 'warning' },
        { libelle: 'Non applicable (NA)', valeur: c.na, affichage: `${c.na} (${pct(c.na)} %)`, ton: 'info' },
      ],
      note: `Taux de conformité global : ${c.taux} % sur ${c.total} point(s).`,
    }
  }

  const graphiqueEcartsNiveau = (): GraphiqueRapport | null => {
    if (indicateurs.ecarts.total <= 0 || indicateurs.ecarts.parNiveau.length === 0) return null
    const max = Math.max(1, ...indicateurs.ecarts.parNiveau.map(r => r.count))
    return {
      id: 'ecarts-par-niveau',
      titre: 'Écarts constatés par niveau de risque',
      description: 'Répartition des écarts selon leur niveau de criticité.',
      variante: 'barres',
      max,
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
    graphiqueRisque(),
    graphiqueConformite(),
    graphiqueEcartsStatut(),
    graphiqueEcartsNiveau(),
    graphiqueEcartsConstates(),
    graphiqueSgs(),
    graphiqueProfilCriteres(),
    graphiqueChecklist(),
  ]
  const blocsPrioriteStandard = [
    graphiqueRisque(),
    graphiqueConformite(),
    graphiqueProfilCriteres(),
    graphiqueChecklist(),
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

export function graphiqueVersHtml(graphique: GraphiqueRapport): string {
  return `
    <div style="margin:0 0 16px;padding:10px 12px;border:1px solid #cbd5e3;border-radius:4px;background:#ffffff;break-inside:avoid;page-break-inside:avoid;">
      <div style="font-family:Times New Roman,Times,serif;font-size:12pt;font-weight:700;color:#0d1726;margin:0 0 2px;">${esc(graphique.titre)}</div>
      <div style="font-family:Arial,Helvetica,sans-serif;font-size:9.5px;color:#48566e;margin:0 0 8px;line-height:1.4;">${esc(graphique.description)}</div>
      ${graphique.variante === 'ligne' ? rendreLigneSvg(graphique) : rendreBarresHtml(graphique)}
      ${graphique.note ? `<div style="font-family:Arial,Helvetica,sans-serif;font-size:8.5px;color:#6b7a90;font-style:italic;margin-top:6px;">${esc(graphique.note)}</div>` : ''}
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
