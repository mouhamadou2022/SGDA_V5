// lib/documents/rapportIA/modele.ts
// Modèle normalisé d'un rapport rédigé par AERORISQ (PDF ou Word).
// Le rendu garantit TOUJOURS : page de garde, résumé exécutif, sommaire,
// en-tête ANACIM et numérotation des pages — quelle que soit la demande.
// La structure des sections, elle, est libre et adaptée au contexte par l'IA.

export type TonRapport = 'primary' | 'success' | 'warning' | 'danger' | 'info'
export type AlignementTexte = 'left' | 'center' | 'right' | 'justify'

/** Mise en forme inline supportée par l'éditeur riche et les exports PDF/Word. */
export interface MarqueTexte {
  gras?: boolean
  italique?: boolean
  souligne?: boolean
  barre?: boolean
  /** Police (nom CSS/Word : Times New Roman, Arial, Calibri…). */
  police?: string
  /** Taille du texte en points. */
  taille?: number
  indice?: boolean
  exposant?: boolean
  /** Couleur de texte CSS (#rrggbb). */
  couleur?: string
  /** Couleur de surlignage CSS (#rrggbb). */
  fond?: string
  /** URL de lien ; le texte reste imprimé et cliquable dans les exports. */
  lien?: string
}

export interface SegmentTexte {
  texte: string
  marques?: MarqueTexte
}

export interface BlocParagraphe {
  type: 'paragraphe'
  texte: string
  /** Segments riches optionnels : priorité sur `texte` au rendu. */
  segments?: SegmentTexte[]
  alignement?: AlignementTexte
  /** Interligne (multiplicateur, ex. 1.15 ou 1.5). */
  interligne?: number
  /** Espacement avant/après le paragraphe en points. */
  espaceAvant?: number
  espaceApres?: number
}

export interface BlocPuces {
  type: 'puces'
  items: string[]
  /** Version riche alignée sur `items` (même longueur). */
  itemsSegments?: SegmentTexte[][]
  /** true = liste numérotée ; false/absent = liste à puces. */
  ordonnee?: boolean
  /** Niveau d'indentation par item (0 = racine). */
  niveaux?: number[]
}

export interface BlocSousTitre {
  type: 'sousTitre'
  texte: string
}

export interface BlocTableau {
  type: 'tableau'
  titre?: string
  entetes: string[]
  lignes: string[][]
  /** Largeurs relatives des colonnes (ex. [12, 34, 10]) pour un rendu lisible. */
  largeurs?: number[]
  note?: string
}

export interface BlocKpis {
  type: 'kpis'
  items: Array<{ valeur: string; libelle: string; ton?: TonRapport }>
}

export type VarianteGraphique = 'barres' | 'ligne' | 'courbes' | 'jauge' | 'anneau' | 'radar' | 'empile'

export interface SegmentGraphique {
  /** Libellé de la catégorie (ex. « Satisfaisant (SA) ») pour la légende. */
  libelle?: string
  valeur: number
  affichage?: string
  ton?: TonRapport
}

export interface BlocGraphique {
  type: 'graphique'
  titre?: string
  /** 'barres' (défaut), 'ligne' (évolution), 'courbes' (multi-séries),
   * 'jauge', 'anneau', 'radar' ou 'empile' (barres empilées). */
  variante?: VarianteGraphique
  /** Échelle maximale (ex. 100 pour des pourcentages / scores sur 100). */
  max?: number
  /** Couleur de la courbe (variante ligne). */
  ton?: TonRapport
  items: Array<{
    libelle: string
    valeur: number
    affichage?: string
    ton?: TonRapport
    /** Composition d'une barre empilée (variante 'empile'). */
    segments?: SegmentGraphique[]
  }>
  /** Texte au centre d'un anneau (ex. taux de conformité). */
  centre?: { valeur: string; libelle?: string }
  /** Variante 'courbes' : libellés des abscisses (ex. dates de surveillance). */
  categories?: string[]
  /** Variante 'courbes' : séries superposées alignées sur categories. */
  series?: Array<{ nom: string; ton?: TonRapport; valeurs: Array<number | null> }>
  note?: string
}

export interface BlocEncadre {
  type: 'encadre'
  titre?: string
  texte: string
  ton?: 'info' | 'success' | 'warning' | 'danger'
}

export interface BlocNote {
  type: 'note'
  texte: string
}

export interface BlocSignatures {
  type: 'signatures'
  items: Array<{ nom: string; fonction?: string }>
}

export type BlocRapportIA =
  | BlocParagraphe
  | BlocPuces
  | BlocSousTitre
  | BlocTableau
  | BlocKpis
  | BlocGraphique
  | BlocEncadre
  | BlocNote
  | BlocSignatures

export interface SectionRapportIA {
  titre: string
  blocs: BlocRapportIA[]
}

export interface MetaRapportIA {
  titre: string
  sousTitre?: string
  reference?: string
  date?: string
  module?: string
  aerodrome?: string
  redacteur?: string
  destinataire?: string
  confidentialite?: string
  /** Titre personnalisé du résumé exécutif (éditeur riche). */
  titreResume?: string
  /** En-tête institutionnel de la page de garde (éditable dans le rapport). */
  ministere?: string
  direction?: string
  /** Mandataire signataire de la page de garde. */
  mandataire?: string
  fonctionMandataire?: string
  referentiel?: string
  /** Mois et année de la surveillance (ex. « Décembre 2026 ») pour les en-têtes. */
  periode?: string
  /** Année de la surveillance (ex. « 2026 ») pour le titre d'en-tête. */
  annee?: string
  /** Lignes de l'équipe d'inspection affichées sur la page de garde (PDF/Word). */
  equipeInspection?: string[]
}

export interface RapportIANormalise {
  meta: MetaRapportIA
  resume: BlocRapportIA[]
  sections: SectionRapportIA[]
  annexes: SectionRapportIA[]
}

export interface RepliMetaRapportIA {
  titre?: string
  sousTitre?: string
  reference?: string
  date?: string
  module?: string
  aerodrome?: string
  redacteur?: string
  destinataire?: string
  confidentialite?: string
}

export type ResultatNormalisationRapport =
  | { ok: true; rapport: RapportIANormalise }
  | { ok: false; code: string; message: string }

function textePropre(valeur: unknown, max = 6000): string {
  return String(valeur ?? '')
    .replace(/\r\n/g, '\n')
    .replace(/[*_`]{2,}/g, '')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, max)
}

function cellule(valeur: unknown): string {
  if (valeur === null || valeur === undefined) return ''
  if (typeof valeur === 'number') return Number.isFinite(valeur) ? String(valeur) : ''
  if (typeof valeur === 'boolean') return valeur ? 'Oui' : 'Non'
  if (typeof valeur === 'object') {
    try { return JSON.stringify(valeur).slice(0, 200) } catch { return '' }
  }
  return textePropre(valeur, 220)
}

export function normaliserTon(valeur: unknown): TonRapport | undefined {
  const v = String(valeur ?? '').trim().toLowerCase()
  if (!v) return undefined
  if (['primary', 'brand', 'neutre', 'neutral', 'info'].includes(v)) return v === 'brand' ? 'primary' : v === 'neutre' || v === 'neutral' ? 'primary' : v as TonRapport
  if (['success', 'green', 'vert', 'ok', 'favorable'].includes(v)) return 'success'
  if (['warning', 'amber', 'orange', 'attention', 'vigilance'].includes(v)) return 'warning'
  if (['danger', 'red', 'rouge', 'critique', 'alerte'].includes(v)) return 'danger'
  if (['info', 'blue', 'bleu'].includes(v)) return 'info'
  return undefined
}

function normaliserTableau(brut: Record<string, unknown>): BlocTableau | null {
  const entetesBrutes = brut.entetes ?? brut.colonnes ?? brut.headers
  const lignesBrutes = brut.lignes ?? brut.rows
  if (!Array.isArray(entetesBrutes) || !Array.isArray(lignesBrutes)) return null
  const entetes = entetesBrutes.map(h => cellule(h)).filter(Boolean).slice(0, 12)
  if (entetes.length < 1) return null
  const nbCols = entetes.length
  const lignes = lignesBrutes
    .filter(l => Array.isArray(l))
    .slice(0, 120)
    .map(l => {
      const ligne = (l as unknown[]).slice(0, nbCols).map(cellule)
      while (ligne.length < nbCols) ligne.push('')
      return ligne
    })
    .filter(l => l.some(c => c !== ''))
  if (lignes.length === 0) return null
  const largeursBrutes = brut.largeurs ?? brut.columnWidths
  let largeurs: number[] | undefined
  if (Array.isArray(largeursBrutes) && largeursBrutes.length === nbCols) {
    const valeurs = largeursBrutes.map(v => Number(v))
    if (valeurs.every(v => Number.isFinite(v) && v > 0)) largeurs = valeurs
  }
  return {
    type: 'tableau',
    ...(textePropre(brut.titre ?? brut.titreTableau, 220) ? { titre: textePropre(brut.titre ?? brut.titreTableau, 220) } : {}),
    entetes,
    lignes,
    ...(largeurs ? { largeurs } : {}),
    ...(textePropre(brut.note ?? brut.source, 400) ? { note: textePropre(brut.note ?? brut.source, 400) } : {}),
  }
}

export function normaliserBloc(brut: unknown): BlocRapportIA | null {
  if (!brut || typeof brut !== 'object' || Array.isArray(brut)) return null
  const obj = brut as Record<string, unknown>
  const typeBrut = String(obj.type ?? '').trim()
  const type = typeBrut.toLowerCase().replace(/[-_\s]/g, '')

  if (type === 'paragraphe' || type === 'paragraph' || type === 'texte') {
    const texte = textePropre(obj.texte ?? obj.text ?? obj.contenu, 8000)
    return texte ? { type: 'paragraphe', texte } : null
  }
  if (type === 'puces' || type === 'liste' || type === 'bullets' || type === 'list') {
    const source = obj.items ?? obj.elements ?? obj.puces
    if (!Array.isArray(source)) return null
    const items = source.map(i => textePropre(typeof i === 'string' ? i : (i as any)?.texte ?? (i as any)?.text, 1500)).filter(Boolean).slice(0, 40)
    return items.length > 0 ? { type: 'puces', items } : null
  }
  if (type === 'soustitre' || type === 'sous-titre' || type === 'subtitle') {
    const texte = textePropre(obj.texte ?? obj.text, 240)
    return texte ? { type: 'sousTitre', texte } : null
  }
  if (type === 'tableau' || type === 'table') {
    return normaliserTableau(obj)
  }
  if (type === 'kpis' || type === 'kpi' || type === 'indicateurs') {
    const source = obj.items ?? obj.indicateurs
    if (!Array.isArray(source)) return null
    const items = source
      .map(i => {
        const o = (i ?? {}) as Record<string, unknown>
        const valeur = textePropre(o.valeur ?? o.value, 80)
        const libelle = textePropre(o.libelle ?? o.label, 160)
        if (!valeur || !libelle) return null
        const ton = normaliserTon(o.ton)
        return { valeur, libelle, ...(ton ? { ton } : {}) }
      })
      .filter((i): i is { valeur: string; libelle: string; ton?: TonRapport } => !!i)
      .slice(0, 8)
    return items.length > 0 ? { type: 'kpis', items } : null
  }
  if (type === 'graphique' || type === 'graph' || type === 'chart' || type === 'barres') {
    const source = obj.items ?? obj.barres
    if (!Array.isArray(source)) return null
    const varianteBrute = String(obj.variante ?? obj.typeGraphique ?? '').toLowerCase().replace(/[-_\s]/g, '')
    const variante: VarianteGraphique | undefined =
      ['courbes', 'multiligne', 'multiline', 'multi', 'lines', 'superpose', 'combine'].includes(varianteBrute) ? 'courbes'
        : ['ligne', 'line', 'courbe', 'evolution'].includes(varianteBrute) ? 'ligne'
          : ['jauge', 'gauge', 'cadran'].includes(varianteBrute) ? 'jauge'
            : ['anneau', 'donut', 'camembert', 'pie', 'circulaire'].includes(varianteBrute) ? 'anneau'
              : ['radar', 'toile', 'araignee'].includes(varianteBrute) ? 'radar'
                : ['empile', 'empilee', 'stacked', 'stackedbar', 'cumul'].includes(varianteBrute) ? 'empile'
                  : ['barres', 'bar', 'barre', 'histogramme'].includes(varianteBrute) ? 'barres'
                    : undefined
    const items = source
      .map(i => {
        const o = (i ?? {}) as Record<string, unknown>
        const libelle = textePropre(o.libelle ?? o.label, 160)
        const segmentsBruts = Array.isArray(o.segments) ? o.segments : null
        const segments = segmentsBruts
          ?.map(sg => {
            const so = (sg ?? {}) as Record<string, unknown>
            const valeurSegment = Number(so.valeur ?? so.value)
            if (!Number.isFinite(valeurSegment)) return null
            const affichageSegment = textePropre(so.affichage, 60) || undefined
            const tonSegment = normaliserTon(so.ton)
            const libelleSegment = textePropre(so.libelle ?? so.label, 80) || undefined
            return {
              valeur: valeurSegment,
              ...(libelleSegment ? { libelle: libelleSegment } : {}),
              ...(affichageSegment ? { affichage: affichageSegment } : {}),
              ...(tonSegment ? { ton: tonSegment } : {}),
            }
          })
          .filter((sg): sg is SegmentGraphique => !!sg)
          .slice(0, 8)
        const valeurBrute = Number(o.valeur ?? o.value)
        const valeur = Number.isFinite(valeurBrute)
          ? valeurBrute
          : segments && segments.length > 0
            ? segments.reduce((somme, sg) => somme + sg.valeur, 0)
            : NaN
        if (!libelle || !Number.isFinite(valeur)) return null
        const affichage = textePropre(o.affichage, 80) || undefined
        const ton = normaliserTon(o.ton)
        return {
          libelle,
          valeur,
          ...(affichage ? { affichage } : {}),
          ...(ton ? { ton } : {}),
          ...(segments && segments.length > 0 ? { segments } : {}),
        }
      })
      .filter((i): i is { libelle: string; valeur: number; affichage?: string; ton?: TonRapport; segments?: SegmentGraphique[] } => !!i)
      .slice(0, 24)
    const categoriesBrutes = Array.isArray(obj.categories) ? obj.categories : null
    const categories = categoriesBrutes
      ? categoriesBrutes.map(c => textePropre(c, 60)).filter(Boolean).slice(0, 16)
      : []
    const seriesBrutes = Array.isArray(obj.series) ? obj.series : null
    const series = seriesBrutes
      ?.map(s => {
        const so = (s ?? {}) as Record<string, unknown>
        const nom = textePropre(so.nom ?? so.label ?? so.libelle, 80)
        const valeursBrutes = Array.isArray(so.valeurs) ? so.valeurs : Array.isArray(so.values) ? so.values : null
        if (!nom || !valeursBrutes) return null
        const valeurs = valeursBrutes.slice(0, 16).map(v => {
          if (v === null || v === undefined || v === '') return null
          const n = Number(v)
          return Number.isFinite(n) ? n : null
        })
        if (valeurs.every(v => v === null)) return null
        const ton = normaliserTon(so.ton)
        return { nom, ...(ton ? { ton } : {}), valeurs }
      })
      .filter((s): s is { nom: string; ton?: TonRapport; valeurs: Array<number | null> } => !!s)
      .slice(0, 6) || []
    if (variante === 'courbes') {
      if (series.length === 0) return null
    } else if (items.length === 0) {
      return null
    }
    const maxBrut = Number(obj.max)
    const centreBrut = obj.centre && typeof obj.centre === 'object' ? obj.centre as Record<string, unknown> : null
    const centreValeur = centreBrut ? textePropre(centreBrut.valeur ?? centreBrut.value, 60) : ''
    const centreLibelle = centreBrut ? textePropre(centreBrut.libelle ?? centreBrut.label, 80) : ''
    const tonGraphique = normaliserTon(obj.ton)
    return {
      type: 'graphique',
      ...(textePropre(obj.titre, 220) ? { titre: textePropre(obj.titre, 220) } : {}),
      ...(variante ? { variante } : {}),
      ...(Number.isFinite(maxBrut) && maxBrut > 0 ? { max: maxBrut } : {}),
      ...(tonGraphique ? { ton: tonGraphique } : {}),
      items,
      ...(centreValeur ? { centre: { valeur: centreValeur, ...(centreLibelle ? { libelle: centreLibelle } : {}) } } : {}),
      ...(categories.length > 0 ? { categories } : {}),
      ...(series.length > 0 ? { series } : {}),
      ...(textePropre(obj.note ?? obj.source, 400) ? { note: textePropre(obj.note ?? obj.source, 400) } : {}),
    }
  }
  if (type === 'encadre' || type === 'callout') {
    const texte = textePropre(obj.texte ?? obj.text, 3000)
    if (!texte) return null
    const tonBrut = normaliserTon(obj.ton)
    const ton = tonBrut === 'success' || tonBrut === 'warning' || tonBrut === 'danger' ? tonBrut : 'info'
    return {
      type: 'encadre',
      ...(textePropre(obj.titre, 200) ? { titre: textePropre(obj.titre, 200) } : {}),
      texte,
      ton,
    }
  }
  if (type === 'note' || type === 'source') {
    const texte = textePropre(obj.texte ?? obj.text, 1500)
    return texte ? { type: 'note', texte } : null
  }
  if (type === 'signatures' || type === 'signature') {
    const source = obj.items ?? obj.signataires
    if (!Array.isArray(source)) return null
    const items = source
      .map(i => {
        if (typeof i === 'string') return { nom: textePropre(i, 160) }
        const o = (i ?? {}) as Record<string, unknown>
        const nom = textePropre(o.nom ?? o.name, 160)
        if (!nom) return null
        const fonction = textePropre(o.fonction ?? o.role, 240)
        return { nom, ...(fonction ? { fonction } : {}) }
      })
      .filter((i): i is { nom: string; fonction?: string } => !!i)
      .slice(0, 10)
    return items.length > 0 ? { type: 'signatures', items } : null
  }
  return null
}

export function normaliserBlocs(brut: unknown, maxBlocs = 40): BlocRapportIA[] {
  if (!Array.isArray(brut)) return []
  return brut.map(normaliserBloc).filter((b): b is BlocRapportIA => !!b).slice(0, maxBlocs)
}

export function normaliserResume(brut: unknown): BlocRapportIA[] {
  if (typeof brut === 'string') {
    const texte = textePropre(brut, 8000)
    return texte ? [{ type: 'paragraphe', texte }] : []
  }
  if (!Array.isArray(brut)) return []
  if (brut.length > 0 && brut.every(x => typeof x === 'string')) {
    return normaliserBlocs(brut.map(t => ({ type: 'paragraphe', texte: t })))
  }
  return normaliserBlocs(brut, 25)
}

export function normaliserSections(brut: unknown): SectionRapportIA[] {
  if (!Array.isArray(brut)) return []
  const sections: SectionRapportIA[] = []
  for (const element of brut) {
    if (!element || typeof element !== 'object') continue
    const s = element as Record<string, unknown>
    const titre = textePropre(s.titre ?? s.title, 240)
    if (!titre) continue
    const blocsBruts = s.blocs ?? s.blocks
    let blocs = normaliserBlocs(blocsBruts, 30)
    if (blocs.length === 0 && typeof s.contenu === 'string' && s.contenu.trim()) {
      blocs = [{ type: 'paragraphe', texte: textePropre(s.contenu, 8000) }]
    }
    if (blocs.length === 0) continue
    sections.push({ titre, blocs })
    if (sections.length >= 18) break
  }
  return sections
}

function formaterDateMeta(valeur: string): string {
  if (/^\d{4}-\d{2}-\d{2}/.test(valeur)) {
    const date = new Date(valeur.length === 10 ? `${valeur}T12:00:00` : valeur)
    if (!Number.isNaN(date.getTime())) return date.toLocaleDateString('fr-FR')
  }
  return valeur
}

function normaliserMeta(brut: unknown, repli: RepliMetaRapportIA = {}): MetaRapportIA {
  const o = (brut && typeof brut === 'object' && !Array.isArray(brut) ? brut : {}) as Record<string, unknown>
  const choisir = (cle: string, max = 240): string | undefined => {
    const val = textePropre(o[cle], max)
    if (val) return val
    const rep = repli[cle as keyof RepliMetaRapportIA]
    return rep ? textePropre(rep, max) : undefined
  }
  const meta: MetaRapportIA = {
    titre: choisir('titre', 200) || 'RAPPORT ANACIM',
  }
  const sousTitre = choisir('sousTitre', 300)
  if (sousTitre) meta.sousTitre = sousTitre
  const reference = choisir('reference', 120)
  if (reference) meta.reference = reference
  const date = choisir('date', 80)
  if (date) meta.date = formaterDateMeta(date)
  const module = choisir('module', 80)
  if (module) meta.module = module
  const aerodrome = choisir('aerodrome', 180)
  if (aerodrome) meta.aerodrome = aerodrome
  const redacteur = choisir('redacteur', 160)
  if (redacteur) meta.redacteur = redacteur
  const destinataire = choisir('destinataire', 200)
  if (destinataire) meta.destinataire = destinataire
  const confidentialite = choisir('confidentialite', 240)
  if (confidentialite) meta.confidentialite = confidentialite
  const titreResume = choisir('titreResume', 200)
  if (titreResume) meta.titreResume = titreResume
  const ministere = choisir('ministere', 200)
  if (ministere) meta.ministere = ministere
  const direction = choisir('direction', 200)
  if (direction) meta.direction = direction
  const mandataire = choisir('mandataire', 160)
  if (mandataire) meta.mandataire = mandataire
  const fonctionMandataire = choisir('fonctionMandataire', 160)
  if (fonctionMandataire) meta.fonctionMandataire = fonctionMandataire
  const referentiel = choisir('referentiel', 300)
  if (referentiel) meta.referentiel = referentiel
  return meta
}

/**
 * Valide et normalise la sortie JSON du modèle en rapport prêt à rendre.
 * Exige un titre, un résumé exécutif non vide et au moins une section.
 */
export function normaliserRapportIA(
  brut: unknown,
  repli: RepliMetaRapportIA = {},
): ResultatNormalisationRapport {
  if (!brut || typeof brut !== 'object' || Array.isArray(brut)) {
    return { ok: false, code: 'RAPPORT_INVALIDE', message: 'Le rapport renvoyé n’est pas un objet JSON.' }
  }
  const o = brut as Record<string, unknown>
  const meta = normaliserMeta(o.meta ?? o.metadonnees, repli)
  let resume = normaliserResume(o.resume ?? o.resume_executif ?? o.resumeExecutif)
  if (resume.length === 0 && typeof o.resume_executif === 'string') {
    resume = normaliserResume(o.resume_executif)
  }
  const sections = normaliserSections(o.sections)
  const annexes = normaliserSections(o.annexes)

  if (resume.length === 0) {
    return { ok: false, code: 'RESUME_MANQUANT', message: 'Le résumé exécutif du rapport est manquant.' }
  }
  if (sections.length === 0) {
    return { ok: false, code: 'SECTIONS_MANQUANTES', message: 'Le rapport ne contient aucune section rédigée.' }
  }
  return { ok: true, rapport: { meta, resume, sections, annexes } }
}

/**
 * Contrôle de qualité rédactionnelle : les tableaux, graphiques et KPI doivent
 * être expliqués par du texte dans la même section, et le résumé exécutif doit
 * être rédigé (pas seulement des chiffres). Retourne un message d'erreur ou null.
 */
export function verifierExplicationsRapport(rapport: RapportIANormalise): string | null {
  for (const section of rapport.sections) {
    const contientDonnees = section.blocs.some(b => b.type === 'tableau' || b.type === 'graphique' || b.type === 'kpis')
    if (!contientDonnees) continue
    const texteExplicatif = section.blocs
      .map(b => {
        if (b.type === 'paragraphe') return b.texte
        if (b.type === 'puces') return b.items.join(' ')
        if (b.type === 'encadre') return `${b.titre || ''} ${b.texte}`
        return ''
      })
      .join(' ')
      .trim()
    if (texteExplicatif.length < 120) {
      return `La section « ${section.titre} » contient des tableaux, graphiques ou KPI sans véritable texte d'explication. Ajoute dans la même section au moins un paragraphe développé (120 caractères minimum) qui introduit les données, lit les chiffres marquants et explique leur signification.`
    }
  }
  const texteResume = rapport.resume
    .filter(b => b.type === 'paragraphe')
    .map(b => b.texte)
    .join(' ')
    .trim()
  const resumeStructure = rapport.resume.some(b => b.type === 'encadre' || b.type === 'puces')
  if (texteResume.length < 80 && !resumeStructure) {
    return "Le résumé exécutif doit être un texte rédigé et explicatif (au moins un paragraphe développé), pas seulement des chiffres ou des titres."
  }
  return null
}

function assainirFichier(valeur: string): string {
  return valeur
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80) || 'Rapport_AERORISQ'
}

export type FormatRapportExport = 'pdf' | 'word' | 'csv'

export function nomFichierRapportIA(meta: MetaRapportIA, format: FormatRapportExport): string {
  const base = assainirFichier(meta.reference || meta.titre)
  const aujourdHui = new Date().toISOString().slice(0, 10).replace(/-/g, '')
  const extension = format === 'word' ? 'docx' : format === 'csv' ? 'csv' : 'pdf'
  return `${base}_${aujourdHui}.${extension}`
}
