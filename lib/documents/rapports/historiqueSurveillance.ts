// lib/documents/rapports/historiqueSurveillance.ts
// Construction déterministe de l'historique d'un aérodrome : une ligne par
// surveillance (conformité, écarts, PAC) + évolution du score de risque.
// Utilisé à l'identique par l'écran, l'impression, le PDF et le Word.

export interface EntreeItemChecklistHistorique {
  resultat?: string | null
  domaine?: string | null
}

export interface EntreeEcartHistorique {
  id?: string
  surveillance_id?: string | null
  domaine?: string | null
  niveau_risque?: string | null
  niveau?: string | null
  statut?: string | null
  created_at?: string | null
}

export interface EntreeSurveillanceHistorique {
  id: string
  aerodrome_id?: string | null
  type?: string | null
  statut?: string | null
  date_debut?: string | null
  date_fin?: string | null
  created_at?: string | null
  score_global?: number | null
  /** Évaluation SGS/PAOE de la surveillance (score global 0–100). */
  sgs_evaluation_prepa?: { scoreGlobal?: number | null; score_global?: number | null } | null
}

export interface EntreePointScoreHistorique {
  date?: string | null
  score?: number | null
}

export interface EntreeProfilHistorique {
  score_global?: number | null
  computed_at?: string | null
  historical_scores?: EntreePointScoreHistorique[] | null
}

export interface EntreeHistoriqueSurveillanceAerodrome {
  aerodromeId?: string | null
  surveillanceCouranteId?: string | null
  surveillanceCourante?: EntreeSurveillanceHistorique | null
  itemsCourants?: EntreeItemChecklistHistorique[]
  ecartsCourants?: EntreeEcartHistorique[]
  surveillances?: EntreeSurveillanceHistorique[]
  checklistItemsParSurveillance?: Record<string, EntreeItemChecklistHistorique[] | undefined>
  ecarts?: EntreeEcartHistorique[]
  profil?: EntreeProfilHistorique | null
}

export interface PointEvolutionSurveillance {
  surveillanceId: string
  date: string
  libelle: string
  type: string
  typeLabel: string
  dateDebut: string | null
  dateFin: string | null
  conformite: number | null
  ecartsTotal: number
  ecartsClotures: number
  ecartsCritiques: number
  ecartsEleves: number
  ecartsEnRetard: number
  pacTotal: number
  pacClotures: number
  tauxClotureEcarts: number | null
  tauxCloturePac: number | null
  /** Score global de maturité SGS/PAOE de la surveillance (0–100), si renseigné. */
  maturiteSgs: number | null
}

export interface PointEvolutionRisque {
  date: string
  libelle: string
  valeur: number
}

export interface HistoriqueSurveillanceAerodrome {
  points: PointEvolutionSurveillance[]
  evolutionRisque: PointEvolutionRisque[]
  nbSurveillances: number
  aPlusieursSurveillances: boolean
}

const LIBELLES_TYPES: Record<string, string> = {
  periodique: 'Périodique',
  programmee: 'Programmée',
  inopine: 'Inopinée',
  inopinee: 'Inopinée',
  maintien: 'Maintien',
  certification: 'Certification',
  homologation: 'Homologation',
  audit_complet: 'Audit complet',
  suivi_ecarts: 'Suivi écarts',
  mise_oeuvre_pac: 'Mise en œuvre PAC',
  speciale: 'Spéciale',
  urgence: 'Urgence',
}

const STATUTS_PAC_ENGAGES = new Set([
  'pac_attendu', 'pac_soumis', 'pac_refuse', 'pac_accepte',
  'en_attente_validation_chef', 'preuves_soumises', 'preuves_evaluees',
  'en_retard', 'cloture', 'clos',
])

function norm(valeur: unknown): string {
  return String(valeur ?? '').trim().toLowerCase()
}

function nombreFini(valeur: unknown): number | null {
  if (valeur === null || valeur === undefined || valeur === '') return null
  const n = Number(valeur)
  return Number.isFinite(n) ? n : null
}

function formaterDateCourte(valeur?: string | null): string {
  if (!valeur) return '—'
  const d = new Date(valeur)
  if (Number.isNaN(d.getTime())) return String(valeur).slice(0, 10)
  return d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' })
}

function horodatage(valeur?: string | null): number {
  if (!valeur) return 0
  const t = new Date(valeur).getTime()
  return Number.isNaN(t) ? 0 : t
}

function calculerConformite(items: EntreeItemChecklistHistorique[]): number | null {
  let sa = 0
  let ns = 0
  for (const item of items) {
    const r = String(item?.resultat ?? '').trim().toUpperCase()
    if (r === 'SA') sa++
    else if (r === 'NS') ns++
  }
  if (sa + ns === 0) return null
  return Math.round((sa / (sa + ns)) * 100)
}

export function construireHistoriqueSurveillanceAerodrome(
  entree: EntreeHistoriqueSurveillanceAerodrome,
): HistoriqueSurveillanceAerodrome {
  const couranteId = entree.surveillanceCouranteId || entree.surveillanceCourante?.id || null
  const aerodromeId = entree.aerodromeId || entree.surveillanceCourante?.aerodrome_id || null

  const parId = new Map<string, EntreeSurveillanceHistorique>()
  for (const surv of entree.surveillances || []) {
    if (!surv?.id) continue
    if (aerodromeId && surv.aerodrome_id && surv.aerodrome_id !== aerodromeId) continue
    parId.set(surv.id, surv)
  }
  if (entree.surveillanceCourante?.id) parId.set(entree.surveillanceCourante.id, entree.surveillanceCourante)

  const ecartsTous = Array.isArray(entree.ecarts) ? entree.ecarts : []
  const points: PointEvolutionSurveillance[] = [...parId.values()].map(surv => {
    const estCourante = surv.id === couranteId
    const items = estCourante && Array.isArray(entree.itemsCourants)
      ? entree.itemsCourants
      : (entree.checklistItemsParSurveillance?.[surv.id] || [])
    const ecarts = estCourante && Array.isArray(entree.ecartsCourants)
      ? entree.ecartsCourants
      : ecartsTous.filter(e => e.surveillance_id === surv.id)

    const ecartsClotures = ecarts.filter(e => ['cloture', 'clos'].includes(norm(e.statut))).length
    const ecartsEnRetard = ecarts.filter(e => norm(e.statut) === 'en_retard').length
    const ecartsCritiques = ecarts.filter(e => norm(e.niveau_risque ?? e.niveau) === 'critique').length
    const ecartsEleves = ecarts.filter(e => ['eleve', 'élevé'].includes(norm(e.niveau_risque ?? e.niveau))).length
    const pac = ecarts.filter(e => STATUTS_PAC_ENGAGES.has(norm(e.statut)))
    const pacClotures = pac.filter(e => ['cloture', 'clos'].includes(norm(e.statut))).length
    const dateRef = surv.date_fin || surv.date_debut || surv.created_at || ''
    const dateDebut = surv.date_debut || null
    const dateFin = surv.date_fin || null
    const type = String(surv.type || '')
    const sgsBrut = surv.sgs_evaluation_prepa
    const sgsScore = sgsBrut && typeof sgsBrut === 'object'
      ? nombreFini(sgsBrut.scoreGlobal ?? sgsBrut.score_global)
      : null
    return {
      surveillanceId: surv.id,
      date: dateRef,
      libelle: formaterDateCourte(dateDebut || dateRef),
      type,
      typeLabel: LIBELLES_TYPES[type] || type || 'Surveillance',
      dateDebut,
      dateFin,
      conformite: calculerConformite(items),
      ecartsTotal: ecarts.length,
      ecartsClotures,
      ecartsCritiques,
      ecartsEleves,
      ecartsEnRetard,
      pacTotal: pac.length,
      pacClotures,
      tauxClotureEcarts: ecarts.length > 0 ? Math.round((ecartsClotures / ecarts.length) * 100) : null,
      tauxCloturePac: pac.length > 0 ? Math.round((pacClotures / pac.length) * 100) : null,
      maturiteSgs: sgsScore !== null ? Math.max(0, Math.min(100, Math.round(sgsScore))) : null,
    }
  }).sort((a, b) => {
    const da = horodatage(a.dateDebut || a.date)
    const db = horodatage(b.dateDebut || b.date)
    if (da && db && da !== db) return da - db
    return a.libelle.localeCompare(b.libelle)
  })

  const scoresBruts = Array.isArray(entree.profil?.historical_scores)
    ? entree.profil!.historical_scores!
      .map(p => ({ date: String(p?.date || ''), valeur: nombreFini(p?.score) }))
      .filter((p): p is { date: string; valeur: number } => Boolean(p.date) && p.valeur !== null)
      .map(p => ({ date: p.date, valeur: Math.max(0, Math.min(100, p.valeur)) }))
    : []
  const scoreActuel = nombreFini(entree.profil?.score_global)
  const dateActuelle = entree.profil?.computed_at || new Date().toISOString()
  const evolutionRisqueBrute = [...scoresBruts]
    .sort((a, b) => horodatage(a.date) - horodatage(b.date))
  if (scoreActuel !== null) {
    const dernier = evolutionRisqueBrute[evolutionRisqueBrute.length - 1]
    if (!dernier || dernier.valeur !== Math.round(scoreActuel)) {
      evolutionRisqueBrute.push({ date: dateActuelle, valeur: Math.round(scoreActuel) })
    }
  }
  const evolutionRisque = evolutionRisqueBrute
    .slice(-12)
    .map(p => ({ date: p.date, libelle: formaterDateCourte(p.date), valeur: p.valeur }))

  return {
    points,
    evolutionRisque,
    nbSurveillances: points.length,
    aPlusieursSurveillances: points.length > 1,
  }
}
