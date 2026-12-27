// lib/documents/rapports/moteurRapport.ts
// Moteur unique de construction des graphiques et de l'analyse approfondie
// pour TOUS les types de rapports (modules, IA, générateurs dédiés). Les
// builders ne fabriquent jamais de série : ils partent uniquement de données
// réelles agrégées par les collecteurs.

import type {
  BlocGraphique,
  BlocRapportIA,
  RapportIANormalise,
  SectionRapportIA,
  SegmentGraphique,
  TonRapport,
} from './modele'
import type { PaquetDonneesRapport } from './donnees'

export interface AnalyseApprofondieRapport {
  /** Constats de trajectoire et de dynamique (une phrase factuelle par puce). */
  tendances: string[]
  /** Points de vigilance, précautions et limites à signaler. */
  vigilances: string[]
  /** Orientations hiérarchisées et suite à donner. */
  orientations: string[]
}

export type ItemGraphique = BlocGraphique['items'][number]

/** Ton sémantique associé à un score sur 100 (plus élevé = plus favorable). */
export function tonScoreMoteur(valeur: number): TonRapport {
  if (!Number.isFinite(valeur)) return 'primary'
  if (valeur >= 80) return 'success'
  if (valeur >= 60) return 'primary'
  if (valeur >= 30) return 'warning'
  return 'danger'
}

/** Ton associé à un niveau de risque ou de gravité textuel. */
export function tonNiveauMoteur(niveau: unknown): TonRapport {
  const n = String(niveau ?? '').toLowerCase()
  if (n.includes('critique')) return 'danger'
  if (n.includes('élev') || n.includes('elev') || n.includes('haute')) return 'warning'
  if (n.includes('moyen') || n.includes('modéré') || n.includes('modere')) return 'primary'
  return 'success'
}

function nombreArrondi(valeur: number): number {
  return Number.isFinite(valeur) ? Math.round(valeur * 10) / 10 : 0
}

export function graphiqueJauge(
  titre: string,
  options: {
    valeur: number
    max?: number
    libelle: string
    affichage?: string
    ton?: TonRapport
    note?: string
  },
): BlocGraphique {
  const max = options.max && options.max > 0 ? options.max : 100
  const valeur = Math.max(0, Math.min(max, nombreArrondi(options.valeur)))
  const ton = options.ton || tonScoreMoteur((valeur / max) * 100)
  return {
    type: 'graphique',
    titre,
    variante: 'jauge',
    max,
    ton,
    items: [{
      libelle: options.libelle,
      valeur,
      affichage: options.affichage || `${valeur}/${max}`,
      ton,
    }],
    ...(options.note ? { note: options.note } : {}),
  }
}

export function graphiqueAnneau(
  titre: string,
  items: Array<{ libelle: string; valeur: number; affichage?: string; ton?: TonRapport }>,
  options: { centre?: { valeur: string; libelle?: string }; max?: number; note?: string } = {},
): BlocGraphique | null {
  const propres = items
    .filter(i => i && Number.isFinite(i.valeur) && i.valeur > 0)
    .map(i => ({
      libelle: i.libelle,
      valeur: nombreArrondi(i.valeur),
      affichage: i.affichage || String(nombreArrondi(i.valeur)),
      ...(i.ton ? { ton: i.ton } : {}),
    }))
  if (propres.length === 0) return null
  const total = propres.reduce((somme, i) => somme + i.valeur, 0)
  const max = options.max && options.max > 0 ? options.max : total
  return {
    type: 'graphique',
    titre,
    variante: 'anneau',
    max,
    centre: options.centre || { valeur: String(nombreArrondi(total)), libelle: 'Total' },
    items: propres,
    ...(options.note ? { note: options.note } : {}),
  }
}

export function graphiqueBarres(
  titre: string,
  items: Array<{ libelle: string; valeur: number; affichage?: string; ton?: TonRapport }>,
  options: { max?: number; note?: string; ton?: TonRapport } = {},
): BlocGraphique | null {
  const propres = items
    .filter(i => i && i.libelle && Number.isFinite(i.valeur) && i.valeur >= 0)
    .map(i => ({
      libelle: i.libelle,
      valeur: nombreArrondi(i.valeur),
      affichage: i.affichage || String(nombreArrondi(i.valeur)),
      ...(i.ton ? { ton: i.ton } : {}),
    }))
  if (propres.length === 0) return null
  const max = options.max && options.max > 0
    ? options.max
    : Math.max(1, ...propres.map(i => i.valeur))
  return {
    type: 'graphique',
    titre,
    variante: 'barres',
    max,
    ...(options.ton ? { ton: options.ton } : {}),
    items: propres,
    ...(options.note ? { note: options.note } : {}),
  }
}

export function graphiqueRadar(
  titre: string,
  items: Array<{ libelle: string; valeur: number; affichage?: string; ton?: TonRapport }>,
  options: { max?: number; note?: string; ton?: TonRapport } = {},
): BlocGraphique | null {
  const propres = items
    .filter(i => i && i.libelle && Number.isFinite(i.valeur))
    .map(i => ({
      libelle: i.libelle,
      valeur: nombreArrondi(i.valeur),
      affichage: i.affichage || `${nombreArrondi(i.valeur)}/100`,
      ...(i.ton ? { ton: i.ton } : {}),
    }))
  if (propres.length === 0) return null
  const max = options.max && options.max > 0
    ? options.max
    : Math.max(1, ...propres.map(i => i.valeur))
  return {
    type: 'graphique',
    titre,
    variante: propres.length >= 3 ? 'radar' : 'barres',
    max,
    ...(options.ton ? { ton: options.ton } : {}),
    items: propres,
    ...(options.note ? { note: options.note } : {}),
  }
}

export function graphiqueLigne(
  titre: string,
  items: Array<{ libelle: string; valeur: number; affichage?: string; ton?: TonRapport }>,
  options: { max?: number; note?: string; ton?: TonRapport } = {},
): BlocGraphique | null {
  const propres = items
    .filter(i => i && i.libelle && Number.isFinite(i.valeur))
    .map(i => ({
      libelle: i.libelle,
      valeur: nombreArrondi(i.valeur),
      affichage: i.affichage || String(nombreArrondi(i.valeur)),
      ...(i.ton ? { ton: i.ton } : {}),
    }))
  if (propres.length === 0) return null
  const max = options.max && options.max > 0
    ? options.max
    : Math.max(1, ...propres.map(i => i.valeur))
  return {
    type: 'graphique',
    titre,
    variante: 'ligne',
    max,
    ...(options.ton ? { ton: options.ton } : {}),
    items: propres,
    ...(options.note ? { note: options.note } : {}),
  }
}

export function graphiqueCourbes(
  titre: string,
  categories: string[],
  series: Array<{ nom: string; ton?: TonRapport; valeurs: Array<number | null> }>,
  options: { max?: number; note?: string } = {},
): BlocGraphique | null {
  const cats = categories.map(c => String(c ?? '').trim()).filter(Boolean)
  const propresSeries = series
    .map(s => ({
      nom: String(s.nom || '').trim(),
      ...(s.ton ? { ton: s.ton } : {}),
      valeurs: s.valeurs.map(v => (v === null || v === undefined || !Number.isFinite(Number(v)) ? null : nombreArrondi(Number(v)))),
    }))
    .filter(s => s.nom && s.valeurs.some(v => v !== null))
  if (cats.length === 0 || propresSeries.length === 0) return null
  const toutes = propresSeries.flatMap(s => s.valeurs.filter((v): v is number => v !== null))
  const max = options.max && options.max > 0 ? options.max : Math.max(1, ...toutes)
  return {
    type: 'graphique',
    titre,
    variante: 'courbes',
    max,
    categories: cats,
    series: propresSeries,
    items: [],
    ...(options.note ? { note: options.note } : {}),
  }
}

export function graphiqueEmpile(
  titre: string,
  items: Array<{
    libelle: string
    valeur: number
    affichage?: string
    ton?: TonRapport
    segments: SegmentGraphique[]
  }>,
  options: { max?: number; note?: string } = {},
): BlocGraphique | null {
  const propres = items
    .filter(i => i && i.libelle && Number.isFinite(i.valeur) && i.valeur > 0)
    .map(i => {
      const segments = (i.segments || [])
        .filter(s => s && Number.isFinite(s.valeur) && s.valeur > 0)
        .map(s => ({
          libelle: s.libelle,
          valeur: nombreArrondi(s.valeur),
          affichage: s.affichage || String(nombreArrondi(s.valeur)),
          ...(s.ton ? { ton: s.ton } : {}),
        }))
      return {
        libelle: i.libelle,
        valeur: nombreArrondi(i.valeur),
        affichage: i.affichage || String(nombreArrondi(i.valeur)),
        ...(i.ton ? { ton: i.ton } : {}),
        segments,
      }
    })
    .filter(i => i.segments.length > 0)
  if (propres.length === 0) return null
  const max = options.max && options.max > 0
    ? options.max
    : Math.max(1, ...propres.map(i => i.valeur))
  return {
    type: 'graphique',
    titre,
    variante: 'empile',
    max,
    items: propres,
    ...(options.note ? { note: options.note } : {}),
  }
}

function compacterGraphiques(graphiques: Array<BlocGraphique | null | undefined>, max = 6): BlocGraphique[] {
  const vus = new Set<string>()
  const resultat: BlocGraphique[] = []
  for (const g of graphiques) {
    if (!g) continue
    const cle = `${g.titre || ''}|${g.variante || 'barres'}`
    if (vus.has(cle)) continue
    vus.add(cle)
    resultat.push(g)
    if (resultat.length >= max) break
  }
  return resultat
}

export { compacterGraphiques }

// ============================================================
// DÉRIVATION GÉNÉRIQUE DEPUIS UN PAQUET (repli universel)
// ============================================================

function extraireValeurNumerique(valeur: string): { nombre: number; max: number; affichage: string } | null {
  const texte = String(valeur ?? '').replace(/\u00a0/g, ' ').trim()
  if (!texte) return null
  const fraction = texte.match(/(-?\d+(?:[.,]\d+)?)\s*\/\s*(\d+(?:[.,]\d+)?)/)
  if (fraction) {
    const nombre = Number(fraction[1].replace(',', '.'))
    const max = Number(fraction[2].replace(',', '.'))
    if (Number.isFinite(nombre) && Number.isFinite(max) && max > 0) return { nombre, max, affichage: texte }
  }
  const pct = texte.match(/(-?\d+(?:[.,]\d+)?)\s*%/)
  if (pct) {
    const nombre = Number(pct[1].replace(',', '.'))
    if (Number.isFinite(nombre)) return { nombre, max: 100, affichage: texte }
  }
  const simple = texte.match(/^-?\d+(?:[.,]\d+)?$/)
  if (simple) {
    const nombre = Number(texte.replace(',', '.'))
    if (Number.isFinite(nombre)) return { nombre, max: 0, affichage: texte }
  }
  return null
}

function libelleCourt(libelle: string, max = 46): string {
  const t = String(libelle ?? '').replace(/\s+/g, ' ').trim()
  return t.length > max ? `${t.slice(0, max - 1)}…` : t
}

/**
 * Construit des graphiques à partir des seuls KPI et tableaux du paquet.
 * Utilisé en repli lorsque le collecteur n'a pas fourni de graphiques
 * (et comme garantie « au moins 2 blocs graphiques » pour les rapports IA).
 */
export function deriverGraphiquesDepuisPaquet(paquet: PaquetDonneesRapport | undefined | null): BlocGraphique[] {
  if (!paquet) return []
  if (Array.isArray(paquet.graphiques) && paquet.graphiques.length > 0) {
    return paquet.graphiques
  }
  const candidats: Array<BlocGraphique | null> = []

  // 1. Jauge sur le premier KPI numérique borné (score /100 ou %)
  const kpisNumeriques = (paquet.indicateursCles || [])
    .map(k => ({ ...k, n: extraireValeurNumerique(k.valeur) }))
    .filter(k => k.n !== null)
  const jaugeKpi = kpisNumeriques.find(k => k.n!.max > 0)
  if (jaugeKpi && jaugeKpi.n) {
    candidats.push(graphiqueJauge(
      jaugeKpi.libelle,
      {
        valeur: jaugeKpi.n.nombre,
        max: jaugeKpi.n.max,
        libelle: jaugeKpi.libelle,
        affichage: jaugeKpi.n.affichage,
        note: 'Source : indicateurs clés du paquet de données.',
      },
    ))
  }

  // 2. Barres sur les KPI numériques de même échelle (max identique)
  const parEchelle = new Map<number, typeof kpisNumeriques>()
  for (const k of kpisNumeriques) {
    const max = k.n!.max
    if (max <= 0) continue
    const liste = parEchelle.get(max) || []
    liste.push(k)
    parEchelle.set(max, liste)
  }
  const meilleureEchelle = [...parEchelle.entries()].sort((a, b) => b[1].length - a[1].length)[0]
  if (meilleureEchelle && meilleureEchelle[1].length >= 2) {
    const [max, liste] = meilleureEchelle
    candidats.push(graphiqueBarres(
      'Indicateurs clés comparés',
      liste.slice(0, 8).map(k => ({
        libelle: libelleCourt(k.libelle),
        valeur: k.n!.nombre,
        affichage: k.n!.affichage,
        ton: tonScoreMoteur(max === 100 ? k.n!.nombre : 50),
      })),
      { max: max === 100 ? 100 : undefined, note: 'Source : indicateurs clés du paquet de données.' },
    ))
  }

  // 3. Graphiques issus des tableaux à deux colonnes dont la 2e est numérique
  for (const tableau of (paquet.tableaux || []).slice(0, 6)) {
    if (!tableau || !Array.isArray(tableau.lignes) || tableau.lignes.length < 2) continue
    if (!Array.isArray(tableau.entetes) || tableau.entetes.length < 2) continue
    const lignes = tableau.lignes
      .slice(0, 14)
      .map(l => ({
        libelle: libelleCourt(l[0], 42),
        valeur: (() => {
          const brut = String(l[1] ?? '').replace(/\u00a0/g, ' ').trim()
          const n = extraireValeurNumerique(brut)
          return n ? n.nombre : NaN
        })(),
        affichage: String(l[1] ?? ''),
      }))
      .filter(l => l.libelle && Number.isFinite(l.valeur))
    if (lignes.length < 2) continue
    const titre = libelleCourt(tableau.titre || `Répartition — ${tableau.entetes[0]}`, 70)
    const estComptage = lignes.every(l => /^\d+$/.test(l.affichage.trim()))
    if (estComptage && lignes.length <= 7) {
      const total = lignes.reduce((s, l) => s + l.valeur, 0)
      candidats.push(graphiqueAnneau(
        titre,
        lignes.map(l => ({
          libelle: l.libelle,
          valeur: l.valeur,
          affichage: `${l.valeur} (${total > 0 ? Math.round((l.valeur / total) * 100) : 0} %)`,
          ton: tonNiveauMoteur(l.libelle),
        })),
        {
          centre: { valeur: String(total), libelle: tableau.entetes[1] || 'Total' },
          max: total,
          ...(tableau.note ? { note: tableau.note } : {}),
        },
      ))
    } else {
      const max = Math.max(1, ...lignes.map(l => l.valeur))
      candidats.push(graphiqueBarres(
        titre,
        lignes.map(l => ({
          libelle: l.libelle,
          valeur: l.valeur,
          affichage: l.affichage,
          ton: tonScoreMoteur(max === 100 ? l.valeur : (l.valeur / max) * 100),
        })),
        { max: max === 100 ? 100 : undefined, ...(tableau.note ? { note: tableau.note } : {}) },
      ))
    }
  }

  return compacterGraphiques(candidats, 4)
}

export function deriverAnalyseDepuisPaquet(paquet: PaquetDonneesRapport | undefined | null): AnalyseApprofondieRapport {
  if (!paquet) return { tendances: [], vigilances: [], orientations: [] }
  if (paquet.analyseApprofondie) {
    const a = paquet.analyseApprofondie
    return {
      tendances: [...(a.tendances || [])],
      vigilances: [...(a.vigilances || [])],
      orientations: [...(a.orientations || [])],
    }
  }
  const analyses = (paquet.analyses || []).map(a => String(a || '').trim()).filter(Boolean)
  const faits = (paquet.faits || []).map(f => String(f || '').trim()).filter(Boolean)
  const tendances = (analyses.length > 0 ? analyses.slice(0, 4) : faits.slice(0, 3))
  if (tendances.length === 0) {
    const kpis = (paquet.indicateursCles || []).slice(0, 3).map(k => `${k.libelle} : ${k.valeur}`)
    tendances.push(kpis.length > 0
      ? `Situation arrêtée au ${paquet.dateDonnees} : ${kpis.join(' ; ')}. Aucun historique antérieur n'est disponible pour établir une trajectoire.`
      : `Aucune donnée historique n'est disponible pour établir une tendance sur ${paquet.objet} à la date du ${paquet.dateDonnees}.`)
  }
  const motifVigilance = /critique|retard|dégrad|degrad|baisse|faible|alerte|limit|non vérifi|non verifi|suspend|expir|bloqu|risque|manqu|absent|introuvable/i
  const vigilances = [...analyses, ...faits]
    .filter(t => motifVigilance.test(t))
    .filter((t, i, arr) => arr.indexOf(t) === i)
    .slice(0, 4)
  if (vigilances.length === 0) {
    vigilances.push(
      'Aucun facteur de risque majeur n’est identifié au vu des données disponibles : maintenir la surveillance et consolider les preuves avant toute conclusion définitive.',
    )
  }
  vigilances.push('Les conclusions reposent sur les données arrêtées à la date du rapport ; toute donnée manquante doit être complétée avant décision.')
  const orientations: string[] = []
  if (/critique/i.test(vigilances.join(' '))) {
    orientations.push('Traiter en priorité les écarts critiques (mesures conservatoires, échéances fermes et preuves d’efficacité).')
  }
  if (/retard/i.test(vigilances.join(' '))) {
    orientations.push('Relancer les plans d’actions correctives en retard et fixer des jalons de clôture datés.')
  }
  if (/dégrad|degrad|baisse/i.test(vigilances.join(' '))) {
    orientations.push('Analyser les causes de dégradation et renforcer le suivi rapproché des sites ou indicateurs concernés.')
  }
  if (/non vérifi|manqu|limit|faible/i.test(vigilances.join(' '))) {
    orientations.push('Compléter les vérifications et données manquantes pour fiabiliser l’appréciation.')
  }
  if (orientations.length === 0) {
    orientations.push('Poursuivre le suivi périodique, consolider les preuves et actualiser l’analyse à chaque nouvelle échéance.')
  }
  if (analyses[0]) orientations.push(`Approfondir l’axe d’effort identifié : ${libelleCourt(analyses[0], 180)}`)
  return { tendances, vigilances, orientations: orientations.slice(0, 4) }
}

// ============================================================
// SECTIONS NORMALISÉES (graphiques + analyse approfondie)
// ============================================================

function texteIntroGraphiques(paquet: PaquetDonneesRapport, graphiques: BlocGraphique[]): string {
  const noms = graphiques.map(g => g.titre).filter(Boolean).join(', ')
  const morceauAnalyse = [...(paquet.analyses || []), ...(paquet.faits || [])]
    .map(t => String(t || '').trim())
    .filter(Boolean)
    .slice(0, 2)
    .join(' ')
  const base = `Cette section présente ${graphiques.length} graphique(s) construit(s) à partir des données réelles de ${paquet.objet} arrêtées au ${paquet.dateDonnees} (${noms}). Chaque valeur affichée est exacte et traçable ; aucun chiffre n’est extrapolé ni inventé.`
  return `${base}${morceauAnalyse ? ` Lecture d’ensemble : ${morceauAnalyse}` : ' Les graphiques doivent être lus avec les tableaux détaillés du rapport.'}`
}

export function construireSectionGraphiques(
  graphiques: BlocGraphique[],
  intro: string,
): SectionRapportIA | null {
  const liste = graphiques.filter(Boolean)
  if (liste.length === 0) return null
  const texte = intro.trim().length >= 120
    ? intro.trim()
    : `Cette section présente ${liste.length} graphique(s) issus des données réelles du rapport. Chaque valeur affichée est exacte et traçable ; les graphiques doivent être lus avec les tableaux détaillés ci-après pour éclairer la décision.`
  return {
    titre: 'Graphiques et lecture visuelle',
    blocs: [
      { type: 'paragraphe', texte },
      ...liste,
    ],
  }
}

export function construireSectionAnalyseApprofondie(analyse: AnalyseApprofondieRapport | undefined | null): SectionRapportIA | null {
  if (!analyse) return null
  const tendances = (analyse.tendances || []).map(t => String(t || '').trim()).filter(Boolean)
  const vigilances = (analyse.vigilances || []).map(t => String(t || '').trim()).filter(Boolean)
  const orientations = (analyse.orientations || []).map(t => String(t || '').trim()).filter(Boolean)
  if (tendances.length === 0 && vigilances.length === 0 && orientations.length === 0) return null
  const blocs: BlocRapportIA[] = [
    {
      type: 'paragraphe',
      texte: `Cette analyse approfondie complète la lecture des indicateurs par une synthèse déterministe des tendances, des points de vigilance et des précautions à prendre, puis des orientations hiérarchisées et réalisables. Elle distingue les faits observés dans les données des recommandations opérationnelles et signale explicitement les limites lorsque l’historique est insuffisant pour conclure à une trajectoire.`,
    },
  ]
  if (tendances.length > 0) {
    blocs.push({ type: 'sousTitre', texte: 'Tendances et dynamique' })
    blocs.push({ type: 'puces', items: tendances })
  }
  if (vigilances.length > 0) {
    blocs.push({ type: 'sousTitre', texte: 'Points de vigilance et précautions' })
    blocs.push({ type: 'puces', items: vigilances })
  }
  if (orientations.length > 0) {
    blocs.push({ type: 'sousTitre', texte: 'Orientations et suite à donner' })
    blocs.push({ type: 'puces', items: orientations })
  }
  return { titre: 'Analyse approfondie', blocs }
}

function compterGraphiquesRapport(rapport: RapportIANormalise): number {
  let n = 0
  for (const bloc of rapport.resume || []) if (bloc.type === 'graphique') n++
  for (const section of rapport.sections || []) {
    for (const bloc of section.blocs || []) if (bloc.type === 'graphique') n++
  }
  for (const section of rapport.annexes || []) {
    for (const bloc of section.blocs || []) if (bloc.type === 'graphique') n++
  }
  return n
}

/**
 * Garantit la présence des graphiques et de l'analyse approfondie dans un
 * rapport (IA ou déterministe) à partir du paquet de données. N'ajoute que ce
 * qui manque et n'écrase jamais les blocs déjà rédigés.
 */
export function enrichirRapportAvecPaquet(
  rapport: RapportIANormalise,
  paquet: PaquetDonneesRapport,
): RapportIANormalise {
  const sections = [...(rapport.sections || [])]
  const graphiques = deriverGraphiquesDepuisPaquet(paquet)
  const nbExistants = compterGraphiquesRapport(rapport)
  if (graphiques.length > 0 && nbExistants < 2) {
    const manquants = Math.min(graphiques.length, Math.max(2 - nbExistants, 2))
    const aAjouter = graphiques.slice(0, manquants)
    const section = construireSectionGraphiques(aAjouter, texteIntroGraphiques(paquet, aAjouter))
    if (section) sections.push(section)
  }
  const analyse = deriverAnalyseDepuisPaquet(paquet)
  const dejaAnalyse = sections.some(s => /analyse approfondie/i.test(s.titre || ''))
  if (!dejaAnalyse) {
    const sectionAnalyse = construireSectionAnalyseApprofondie(analyse)
    if (sectionAnalyse) {
      // Place l'analyse approfondie avant la conclusion si une conclusion existe.
      const idxConclusion = sections.findIndex(s => /conclusion/i.test(s.titre || ''))
      if (idxConclusion >= 0) sections.splice(idxConclusion, 0, sectionAnalyse)
      else sections.push(sectionAnalyse)
    }
  }
  return { ...rapport, sections }
}

/**
 * Génère un rapport déterministe complet (sections graphiques + analyse) à
 * partir d'un paquet — utilisé comme repli lorsque l'IA est indisponible.
 */
export function genererRapportDeterministeDepuisPaquet(
  paquet: PaquetDonneesRapport,
  construireBase: (paquet: PaquetDonneesRapport) => RapportIANormalise,
): RapportIANormalise {
  return enrichirRapportAvecPaquet(construireBase(paquet), paquet)
}
