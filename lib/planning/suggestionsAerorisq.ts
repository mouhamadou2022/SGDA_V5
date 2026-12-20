// lib/planning/suggestionsAerorisq.ts
// Briques pures des suggestions AERORISQ : anti-doublon, fenêtre libre
// (sans chevauchement avec plannings/surveillances existants), équipe proposée
// (inspecteurs + chef titulaire/principal), normalisation de confiance.

import type { Formation, IaSuggestion, Inspecteur, Planning, Utilisateur } from '../store'
import { teamOptimizer } from '../ia/engines/teamOptimizer'
import { cleSuggestionIa } from '../store/iaSuggestionsSlice'

const JOUR_MS = 24 * 60 * 60 * 1000

export interface IntervalleMission {
  date_debut?: string | null
  date_fin?: string | null
  origine: 'planning' | 'surveillance' | 'suggestion'
  statut?: string
}

export interface MissionLike {
  aerodrome_id?: string
  date_debut?: string
  date_fin?: string
  statut?: string
  deleted_at?: string
}

function dateMs(valeur?: string | null): number | null {
  if (!valeur) return null
  const t = new Date(valeur).getTime()
  return Number.isFinite(t) ? t : null
}

/** Chevauchement de deux périodes (bornes incluses pour éviter deux missions le même jour). */
export function chevauchementDates(
  debutA?: string | null,
  finA?: string | null,
  debutB?: string | null,
  finB?: string | null,
): boolean {
  const dA = dateMs(debutA)
  const fA = dateMs(finA ?? debutA)
  const dB = dateMs(debutB)
  const fB = dateMs(finB ?? debutB)
  if (dA == null || fA == null || dB == null || fB == null) return false
  return dA <= fB && dB <= fA
}

export function pourcentageConfiance(valeur: unknown): number {
  const n = typeof valeur === 'number' ? valeur : Number(valeur)
  if (!Number.isFinite(n)) return 0
  const pct = n > 0 && n <= 1 ? n * 100 : n
  return Math.max(0, Math.min(100, Math.round(pct)))
}

/**
 * Intervalles déjà occupés pour un aérodrome : plannings non annulés,
 * surveillances non annulées (planifiées, en cours ou exécutées) et
 * suggestions en attente.
 */
export function intervallesOccupes(
  aerodromeId: string,
  plannings: Planning[] | undefined | null,
  surveillances: MissionLike[] | undefined | null,
  suggestions: IaSuggestion[] | undefined | null = [],
  ignorerSuggestionId?: string,
): IntervalleMission[] {
  const out: IntervalleMission[] = []
  for (const p of plannings || []) {
    if (!p || p.aerodrome_id !== aerodromeId) continue
    if (p.deleted_at || p.statut === 'annulee') continue
    if (p.est_proposition) continue
    out.push({ date_debut: p.date_debut, date_fin: p.date_fin, origine: 'planning', statut: p.statut })
  }
  for (const s of surveillances || []) {
    if (!s || s.aerodrome_id !== aerodromeId) continue
    if ((s as any).deleted_at || s.statut === 'annulee') continue
    out.push({ date_debut: s.date_debut, date_fin: s.date_fin, origine: 'surveillance', statut: s.statut })
  }
  for (const sug of suggestions || []) {
    if (!sug || sug.aerodrome_id !== aerodromeId) continue
    if (ignorerSuggestionId && sug.id === ignorerSuggestionId) continue
    out.push({ date_debut: sug.date_debut, date_fin: sug.date_fin, origine: 'suggestion' })
  }
  return out
}

/**
 * Première fenêtre libre à partir de la date souhaitée, sans chevauchement.
 * Retourne null si aucune place trouvée après plusieurs reports.
 */
export function prochaineFenetreLibre(args: {
  aerodromeId: string
  debutSouhaite: Date | string
  dureeJours: number
  plannings?: Planning[]
  surveillances?: MissionLike[]
  suggestions?: IaSuggestion[]
  ignorerSuggestionId?: string
  maxEssais?: number
}): { date_debut: string; date_fin: string } | null {
  const debutInitial = args.debutSouhaite instanceof Date
    ? args.debutSouhaite.getTime()
    : dateMs(args.debutSouhaite)
  if (debutInitial == null) return null
  const duree = Math.max(1, Math.round(args.dureeJours || 1))
  const occupes = intervallesOccupes(
    args.aerodromeId, args.plannings, args.surveillances, args.suggestions, args.ignorerSuggestionId,
  )
  let debut = debutInitial
  const maxEssais = Math.max(1, args.maxEssais ?? 80)
  for (let i = 0; i < maxEssais; i++) {
    const fin = debut + duree * JOUR_MS
    const debutIso = new Date(debut).toISOString()
    const finIso = new Date(fin).toISOString()
    const conflits = occupes.filter(iv => chevauchementDates(debutIso, finIso, iv.date_debut, iv.date_fin))
    if (conflits.length === 0) return { date_debut: debutIso, date_fin: finIso }
    const finMax = Math.max(
      debut,
      ...conflits.map(iv => dateMs(iv.date_fin) ?? dateMs(iv.date_debut) ?? debut),
    )
    debut = Math.max(debut + JOUR_MS, finMax + JOUR_MS)
  }
  return null
}

/** Une suggestion en attente existe déjà pour cet aérodrome. */
export function aDejaSuggestionEnAttente(suggestions: IaSuggestion[] | undefined | null, aerodromeId: string): boolean {
  return (suggestions || []).some(s => s.aerodrome_id === aerodromeId)
}

/** Mission déjà planifiée ou en cours pour cet aérodrome (hors annulée/archivée). */
export function aUneActiviteEnCours(
  aerodromeId: string,
  plannings: Planning[] | undefined | null,
  surveillances: Array<{ aerodrome_id?: string; statut?: string; deleted_at?: string }> | undefined | null,
): boolean {
  const planifiee = (plannings || []).some(p =>
    p && p.aerodrome_id === aerodromeId && !p.deleted_at && !p.est_proposition &&
    (p.statut === 'planifiee' || p.statut === 'en_cours'))
  if (planifiee) return true
  const statutsEnCours = new Set(['planifiee', 'en_cours', 'checklist_signee', 'ecarts_signes', 'rapport_signe', 'lettre_signee'])
  return (surveillances || []).some(s =>
    s && s.aerodrome_id === aerodromeId && !s.deleted_at && statutsEnCours.has(s.statut || ''))
}

const RANG_PRIORITE: Record<string, number> = { critique: 0, haute: 1, moyenne: 2, basse: 3 }

/** Ne conserve qu'une suggestion en attente par aérodrome (la plus prioritaire / fiable). */
export function dedoublonnerSuggestionsIa(suggestions: IaSuggestion[]): IaSuggestion[] {
  const parAerodrome = new Map<string, IaSuggestion>()
  for (const s of suggestions || []) {
    if (!s?.aerodrome_id) continue
    const existante = parAerodrome.get(s.aerodrome_id)
    if (!existante) {
      parAerodrome.set(s.aerodrome_id, s)
      continue
    }
    const rangs = (x: IaSuggestion) => RANG_PRIORITE[x.priorite] ?? 9
    const conf = (x: IaSuggestion) => pourcentageConfiance(x.confiance)
    const meilleure = rangs(s) < rangs(existante)
      || (rangs(s) === rangs(existante) && conf(s) > conf(existante))
      || (rangs(s) === rangs(existante) && conf(s) === conf(existante) && (s.created_at || '') > (existante.created_at || ''))
    if (meilleure) parAerodrome.set(s.aerodrome_id, s)
  }
  return Array.from(parAerodrome.values())
}

/**
 * Une suggestion encore pertinente : équipe + chef renseignés, et aucune
 * overlap avec un planning ou une surveillance existante (planifiée, en cours
 * ou exécutée).
 */
export function estSuggestionEncorePertinente(
  suggestion: IaSuggestion,
  plannings: Planning[] | undefined | null,
  surveillances: MissionLike[] | undefined | null,
): boolean {
  if (!suggestion || !Array.isArray(suggestion.equipe_ids) || suggestion.equipe_ids.length === 0) return false
  if (!suggestion.chef_id || !suggestion.equipe_ids.includes(suggestion.chef_id)) return false
  const existants = intervallesOccupes(suggestion.aerodrome_id, plannings, surveillances, [])
  if (existants.some(iv => chevauchementDates(
    suggestion.date_debut, suggestion.date_fin, iv.date_debut, iv.date_fin,
  ))) return false
  return true
}

export function estSuggestionSimilaire(a: IaSuggestion, b: IaSuggestion): boolean {
  if (a.aerodrome_id !== b.aerodrome_id) return false
  if (cleSuggestionIa(a) === cleSuggestionIa(b)) return true
  if (!chevauchementDates(a.date_debut, a.date_fin, b.date_debut, b.date_fin)) return false
  const domainesA = new Set(a.portee || [])
  const communs = (b.portee || []).some(d => domainesA.has(d))
  return a.type === b.type || a.source === b.source || communs
}

function lierInspecteur(u: Utilisateur, inspecteurs: Inspecteur[]): Inspecteur | undefined {
  if (u.inspecteur_id) {
    const parId = inspecteurs.find(i => i.id === u.inspecteur_id)
    if (parId) return parId
  }
  if (u.id) {
    const parUser = inspecteurs.find(i => i.user_id === u.id)
    if (parUser) return parUser
  }
  if (u.email) {
    const parEmail = inspecteurs.find(i => i.email && i.email.toLowerCase() === u.email.toLowerCase())
    if (parEmail) return parEmail
  }
  return inspecteurs.find(i => i.prenom === u.prenom && i.nom === u.nom)
}

export interface EcartSuiviContinuite {
  aerodrome_id?: string | null
  statut?: string | null
  domaine?: string | null
  inspecteur_ref_id?: string | null
  evaluation_pac?: { evalue_par?: string | null; evalue_le?: string | null } | null
  validation_preuves?: { valide_par?: string | null; valide_le?: string | null } | null
  updated_at?: string | null
  created_at?: string | null
}

export interface ContinuiteSuivi {
  userId: string
  nom: string
  nbEcarts: number
  disponible: boolean
  raison?: string
  justification: string
}

/**
 * Continuité du suivi : identifie l'inspecteur qui a évalué les PAC (ou validé
 * les preuves) des écarts actifs d'un aérodrome, afin de lui confier en
 * priorité la surveillance de suivi (maintien / suivi écarts / mise en œuvre
 * PAC). Retourne null s'il n'y a aucun écart actif évalué.
 *
 * Disponibilité : compte actif (non inactif/suspendu/supprimé), qualité
 * signataire (titulaire ou principal) et fiche inspecteur en service
 * (en_conge / en_mission / absent → indisponible, on repasse alors sur
 * l'optimiseur d'équipe classique).
 */
export function determinerInspecteurContinuiteSuivi(args: {
  aerodromeId?: string | null
  ecarts?: readonly EcartSuiviContinuite[] | null
  utilisateurs?: readonly Utilisateur[] | null
  inspecteurs?: readonly Inspecteur[] | null
}): ContinuiteSuivi | null {
  const { aerodromeId, ecarts, utilisateurs, inspecteurs } = args
  if (!aerodromeId) return null
  const actifs = (ecarts || []).filter(e =>
    e && e.aerodrome_id === aerodromeId && (e.statut || 'ouvert') !== 'cloture'
  )
  if (actifs.length === 0) return null

  const scores = new Map<string, { n: number; last: number }>()
  const ajouter = (id: string | null | undefined, date?: string | null) => {
    if (!id) return
    const t = date ? (new Date(date).getTime() || 0) : 0
    const cur = scores.get(id) || { n: 0, last: 0 }
    cur.n += 1
    if (t > cur.last) cur.last = t
    scores.set(id, cur)
  }
  for (const e of actifs) {
    const evalId = e.evaluation_pac?.evalue_par || e.validation_preuves?.valide_par
    if (evalId) {
      ajouter(evalId, e.evaluation_pac?.evalue_le || e.validation_preuves?.valide_le)
    } else {
      // Repli : référent de l'écart quand aucune évaluation n'est tracée.
      ajouter(e.inspecteur_ref_id, e.updated_at || e.created_at)
    }
  }
  if (scores.size === 0) return null

  const [userId, score] = [...scores.entries()].sort((a, b) =>
    (b[1].n - a[1].n) || (b[1].last - a[1].last)
  )[0]

  const user = (utilisateurs || []).find(u => u.id === userId)
  const fiche = user
    ? lierInspecteur(user, (inspecteurs || []) as Inspecteur[])
    : (inspecteurs || []).find(i => i.user_id === userId)
  const nom = user
    ? (`${user.prenom || ''} ${user.nom || ''}`.trim() || user.email || userId)
    : fiche
      ? (`${fiche.prenom || ''} ${fiche.nom || ''}`.trim() || userId)
      : userId

  let raison: string | undefined
  if (!user) {
    raison = 'compte inspecteur introuvable'
  } else if ((user as any).deleted_at) {
    raison = 'compte supprimé'
  } else if (['inactif', 'suspendu'].includes(user.statut || '')) {
    raison = `statut ${user.statut}`
  } else if (user.role && !['inspector', 'inspecteur_principal'].includes(user.role)) {
    raison = 'rôle non inspecteur'
  } else {
    const statutFiche = (fiche as { statut?: string } | undefined)?.statut
    if (statutFiche && statutFiche !== 'en_service') {
      raison = `inspecteur ${statutFiche.replace(/_/g, ' ')}`
    } else {
      const type = (fiche as { type?: string } | undefined)?.type || user.type_inspecteur || ''
      if (!['inspecteur_titulaire', 'inspecteur_principal'].includes(type)) {
        raison = 'qualité non signataire (observateur)'
      }
    }
  }

  const disponible = !raison
  const justification = disponible
    ? `Continuité du suivi : ${nom} a évalué ${score.n} écart(s) actif(s) sur cet aérodrome et est désigné(e) pour le suivi.`
    : `Continuité du suivi : ${nom} a évalué ${score.n} écart(s) actif(s) mais est indisponible (${raison}).`
  return { userId, nom, nbEcarts: score.n, disponible, raison, justification }
}

/**
 * Propose une équipe complète (inspecteurs + chef titulaire/principal) pour
 * une suggestion. Retourne chef_id vide si aucun inspecteur habilité n'existe.
 * Priorité de continuité : l'inspecteur qui a évalué les PAC des écarts actifs
 * de l'aérodrome est proposé comme chef s'il est disponible.
 */
export function proposerEquipeSuggestion(args: {
  utilisateurs?: Utilisateur[] | null
  inspecteurs?: Inspecteur[] | null
  plannings?: Planning[] | null
  formations?: Formation[] | null
  portee: string[]
  priorite: Planning['priorite']
  aerodromeId?: string | null
  ecarts?: readonly EcartSuiviContinuite[] | null
}): { equipe_ids: string[]; chef_id: string; justification: string } {
  const inspecteurs = args.inspecteurs || []
  const enrichis = (args.utilisateurs || [])
    .map((u) => {
      const lie = lierInspecteur(u, inspecteurs)
      return {
        ...u,
        _insp: lie,
        type_inspecteur: u.type_inspecteur || lie?.type,
      } as Utilisateur & { _insp?: Inspecteur }
    })
    .filter((u) => {
      const role = u.role || ''
      const statut = u.statut || 'actif'
      return (role === 'inspector' || role === 'inspecteur_principal')
        && !['inactif', 'suspendu'].includes(statut)
        && !(u as any).deleted_at
    })

  if (enrichis.length === 0) {
    return { equipe_ids: [], chef_id: '', justification: 'Aucun inspecteur actif disponible' }
  }

  const estChefEligible = (id: string): boolean => {
    const u = enrichis.find(x => x.id === id)
    if (!u) return false
    const type = (u as any)._insp?.type || u.type_inspecteur || ''
    return type === 'inspecteur_titulaire' || type === 'inspecteur_principal'
  }

  const planningsActifs = (args.plannings || []).filter(p => !p.deleted_at && p.statut !== 'annulee')
  const prioriteCritique = args.priorite === 'critique'
  const essais: Array<{ niveauMin?: 'confirme' | 'expert'; tailleMin?: number }> = prioriteCritique
    ? [{ niveauMin: 'confirme', tailleMin: 3 }, {}]
    : [{}]

  let proposition = teamOptimizer.proposer(
    enrichis as never, planningsActifs as never, args.portee || [], (args.formations || []) as never,
  )
  for (const essai of essais) {
    const r = teamOptimizer.proposer(
      enrichis as never, planningsActifs as never, args.portee || [], (args.formations || []) as never, essai as never,
    )
    if (r.inspecteurs.length > 0 && (r.inspecteurs.some(i => estChefEligible(i.id)) || essais.length === 1)) {
      proposition = r
      break
    }
    if (r.inspecteurs.length > 0) proposition = r
  }

  const continuite = determinerInspecteurContinuiteSuivi({
    aerodromeId: args.aerodromeId,
    ecarts: args.ecarts,
    utilisateurs: args.utilisateurs,
    inspecteurs: args.inspecteurs,
  })

  let equipeIds = (proposition.inspecteurs || []).map(i => i.id).filter(Boolean)
  const cible = Math.min(enrichis.length, prioriteCritique ? 3 : 2)

  // Compléter avec des inspecteurs actifs si l'optimiseur en a retourné trop peu.
  for (const u of enrichis) {
    if (equipeIds.length >= cible) break
    if (!equipeIds.includes(u.id)) equipeIds.push(u.id)
  }

  let chefId = proposition.chefPropose && equipeIds.includes(proposition.chefPropose) && estChefEligible(proposition.chefPropose)
    ? proposition.chefPropose
    : equipeIds.find(estChefEligible) || ''

  if (!chefId) {
    const candidatChef = enrichis.find(u => estChefEligible(u.id))
    if (candidatChef) {
      chefId = candidatChef.id
      if (!equipeIds.includes(chefId)) {
        if (equipeIds.length >= cible && equipeIds.length > 0) {
          equipeIds = [...equipeIds.slice(0, Math.max(0, cible - 1)), chefId]
        } else {
          equipeIds.push(chefId)
        }
      }
    }
  }

  // Continuité du suivi : l'évaluateur des PAC reste désigné (chef) s'il est
  // disponible. Sinon l'optimiseur classique (compétences/charge) s'applique.
  const continuiteRetenue = continuite?.disponible
    && enrichis.some(u => u.id === continuite.userId)
    ? continuite
    : null
  if (continuiteRetenue) {
    if (!equipeIds.includes(continuiteRetenue.userId)) {
      equipeIds = [continuiteRetenue.userId, ...equipeIds].slice(0, Math.max(3, equipeIds.length + 1))
    }
    if (estChefEligible(continuiteRetenue.userId)) {
      chefId = continuiteRetenue.userId
    }
  }

  if (equipeIds.length === 0 || !chefId) {
    return {
      equipe_ids: [],
      chef_id: '',
      justification: 'Aucun inspecteur habilité (titulaire ou principal) disponible',
    }
  }

  const noms = equipeIds.map(id => {
    const u = enrichis.find(x => x.id === id)
    return u ? `${u.prenom || ''} ${u.nom || ''}`.trim() || id : id
  })
  return {
    equipe_ids: equipeIds,
    chef_id: chefId,
    justification: `Équipe proposée : ${noms.join(', ')} (compétences, charge et disponibilité)`
      + (continuiteRetenue ? ` — ${continuiteRetenue.justification}` : ''),
  }
}
