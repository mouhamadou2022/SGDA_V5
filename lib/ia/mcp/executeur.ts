// lib/ia/mcp/executeur.ts
// Exécuteur serveur des outils MCP AERORISQ (L2) — LECTURE SEULE.
//
// Garde-fous systématiques à chaque appel :
//  - outil connu du catalogue (`catalogue.ts`) ;
//  - flag runtime `IA_MCP_ENABLED=true` exigé (fail-safe) ;
//  - outil activé dans `ia_mcp_tools` ;
//  - rôle de l'appelant dans l'allowlist de la ligne ET dans `rolesMax` de l'outil ;
//  - arguments typés et bornés (aucun SQL libre, aucune écriture SGDA) ;
//  - audit `ia_mcp_audit` sans arguments ni résultat (métadonnées techniques seules).
//
// Les outils lisent la base via le client `service_role` fourni par la route
// authentifiée. Le périmètre de données reste celui des rôles autorisés par le
// catalogue (ex. dossiers : admin/inspector uniquement, jamais dg_anacim).

import type { SupabaseClient } from '@supabase/supabase-js'
import { retirerDiacritiques } from '@/lib/domaines'
import {
  definitionOutilMcp,
  estOutilMcpConnu,
  estRoleMcp,
  rolesMcpAutorisesMax,
} from './catalogue'
import { lireFlagsRuntimeIa } from '@/lib/ia/runtimeFlags'
import type { ActionAuditMcp, RoleMcp } from './types'

export class ErreurMcp extends Error {
  readonly code: string
  readonly status: number
  readonly details?: unknown

  constructor(code: string, status: number, message: string, details?: unknown) {
    super(message)
    this.name = 'ErreurMcp'
    this.code = code
    this.status = status
    this.details = details
  }
}

export interface ActeurMcp {
  userId: string | null
  role: string | null
}

export interface ContexteExecutionMcp {
  admin: SupabaseClient
  acteur: ActeurMcp
  aerodromeId?: string | null
}

export interface EtatOutilMcp {
  nom: string
  actif: boolean
  rolesAutorises: RoleMcp[]
}

interface OutilRow {
  nom: string
  actif: boolean | null
  roles_autorises: unknown
}

export function estErreurTableMcpAbsente(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const e = error as { code?: string; message?: string }
  return e.code === '42P01'
    || /(ia_mcp_tools|ia_mcp_audit|relation .* does not exist)/i.test(e.message || '')
}

function verifierErreurDbMcp(error: unknown, contexte: string): never {
  if (estErreurTableMcpAbsente(error)) {
    throw new ErreurMcp(
      'MCP_DB_ABSENTE',
      503,
      'Tables MCP absentes : appliquez supabase/sql/06_aerorisq_exploitant.sql.',
    )
  }
  console.error(`[mcp] ${contexte}`, error instanceof Error ? error.message.slice(0, 160) : 'erreur')
  throw new ErreurMcp('ERREUR_MCP', 500, 'Opération MCP impossible pour le moment.')
}

/** Charge l'état d'activation et les allowlists de rôles depuis `ia_mcp_tools`. */
export async function chargerEtatsOutilsMcp(
  admin: SupabaseClient,
): Promise<Map<string, EtatOutilMcp>> {
  const { data, error } = await admin
    .from('ia_mcp_tools')
    .select('nom, actif, roles_autorises')
  if (error) verifierErreurDbMcp(error, 'lecture état outils MCP')
  const carte = new Map<string, EtatOutilMcp>()
  for (const row of (Array.isArray(data) ? data : []) as OutilRow[]) {
    if (!row || typeof row.nom !== 'string') continue
    carte.set(row.nom, {
      nom: row.nom,
      actif: row.actif === true,
      rolesAutorises: rolesMcpAutorisesMax(row.nom, row.roles_autorises),
    })
  }
  return carte
}

async function journaliserAuditMcp(
  admin: SupabaseClient,
  entree: {
    action: ActionAuditMcp
    outil: string
    acteur: ActeurMcp
    statut?: 'succes' | 'echec' | 'refuse' | null
    codeErreur?: string | null
    dureeMs?: number | null
    metadata?: Record<string, unknown> | null
  },
): Promise<void> {
  try {
    const { error } = await admin.from('ia_mcp_audit').insert({
      action: entree.action,
      outil: entree.outil,
      acteur: entree.acteur.userId,
      role: entree.acteur.role,
      statut: entree.statut ?? null,
      code_erreur: entree.codeErreur ?? null,
      duree_ms: entree.dureeMs ?? null,
      metadata: entree.metadata ?? null,
    })
    if (error) console.error('[mcp] audit non enregistré:', error.message?.slice(0, 120))
  } catch (err) {
    console.error('[mcp] audit non enregistré:', err instanceof Error ? err.message.slice(0, 120) : 'erreur')
  }
}

export { journaliserAuditMcp }

/** Normalisation simple pour comparer codes/noms (casse et accents ignorés). */
function normaliserTexte(valeur: unknown): string {
  return retirerDiacritiques(String(valeur ?? '').trim().toLowerCase())
    .replace(/\s+/g, ' ')
}

function nombreArrondi(valeur: unknown): number | null {
  return typeof valeur === 'number' && Number.isFinite(valeur)
    ? Math.round(valeur * 10) / 10
    : null
}

function lireLimite(valeur: unknown, defaut: number, max: number): number {
  const n = Number(valeur)
  if (!Number.isFinite(n)) return defaut
  return Math.max(1, Math.min(max, Math.floor(n)))
}

function chaineOptionnelle(valeur: unknown, max = 120): string | null {
  if (typeof valeur !== 'string') return null
  const v = valeur.trim()
  if (!v) return null
  return v.slice(0, max)
}

/** Valide la forme générale des arguments selon le schéma d'entrée déclaré. */
function validerArgumentsOutil(nom: string, args: unknown): Record<string, unknown> {
  const definition = definitionOutilMcp(nom)
  if (!definition) throw new ErreurMcp('OUTIL_INCONNU', 404, `Outil MCP « ${nom} » inconnu.`)
  if (args !== undefined && args !== null && (typeof args !== 'object' || Array.isArray(args))) {
    throw new ErreurMcp('ARGUMENTS_INVALIDES', 422, 'Les arguments d’un outil MCP doivent être un objet JSON.')
  }
  const source = (args && typeof args === 'object' ? args : {}) as Record<string, unknown>
  const schema = (definition.schemaEntree ?? {}) as {
    properties?: Record<string, { type?: string }>
    required?: string[]
  }
  const proprietes = schema.properties ?? {}
  for (const cle of Object.keys(source)) {
    if (!Object.prototype.hasOwnProperty.call(proprietes, cle)) {
      throw new ErreurMcp('ARGUMENTS_INVALIDES', 422, `Paramètre inattendu pour ${nom} : ${cle}.`)
    }
    const attendu = proprietes[cle]?.type
    const valeur = source[cle]
    if (valeur === undefined || valeur === null) continue
    if (attendu === 'string' && typeof valeur !== 'string') {
      throw new ErreurMcp('ARGUMENTS_INVALIDES', 422, `Paramètre « ${cle} » : chaîne attendue.`)
    }
    if (attendu === 'number' && (typeof valeur !== 'number' || !Number.isFinite(valeur))) {
      throw new ErreurMcp('ARGUMENTS_INVALIDES', 422, `Paramètre « ${cle} » : nombre attendu.`)
    }
  }
  for (const requis of schema.required ?? []) {
    const valeur = source[requis]
    if (valeur === undefined || valeur === null || (typeof valeur === 'string' && !valeur.trim())) {
      throw new ErreurMcp('ARGUMENTS_INVALIDES', 422, `Paramètre requis manquant : ${requis}.`)
    }
  }
  return source
}

interface AerodromeLeger {
  id: string
  code_oaci: string | null
  nom: string | null
}

async function chargerAerodromesLegers(admin: SupabaseClient): Promise<AerodromeLeger[]> {
  const { data, error } = await admin
    .from('aerodromes')
    .select('id, code_oaci, nom')
    .is('deleted_at', null)
    .limit(500)
  if (error) verifierErreurDbMcp(error, 'lecture aérodromes MCP')
  return (Array.isArray(data) ? data : []) as AerodromeLeger[]
}

async function resoudreAerodrome(
  admin: SupabaseClient,
  site: string,
): Promise<AerodromeLeger | null> {
  const cible = normaliserTexte(site)
  if (!cible) return null
  const aerodromes = await chargerAerodromesLegers(admin)
  const parCode = aerodromes.find(a => normaliserTexte(a.code_oaci) === cible)
  if (parCode) return parCode
  return aerodromes.find(a => normaliserTexte(a.nom).includes(cible)) ?? null
}

function codeErreurDb(error: unknown): string {
  return error && typeof error === 'object' && typeof (error as { code?: unknown }).code === 'string'
    ? String((error as { code?: string }).code)
    : 'ERREUR_DB'
}

// ── Outils (tous en lecture seule) ──────────────────────────────────────────

async function outilListerAerodromes(
  admin: SupabaseClient,
  args: Record<string, unknown>,
): Promise<unknown> {
  const type = chaineOptionnelle(args.type, 30)?.toLowerCase() ?? null
  if (type && type !== 'international' && type !== 'national') {
    throw new ErreurMcp('ARGUMENTS_INVALIDES', 422, 'type : international ou national attendu.')
  }
  const region = chaineOptionnelle(args.region, 80)
  const limite = lireLimite(args.limite, 15, 30)

  const { data, error } = await admin
    .from('aerodromes')
    .select('id, code_oaci, nom, type, type_entite, region, statut, statut_sgs, maturite_sgs')
    .is('deleted_at', null)
    .order('nom', { ascending: true })
    .limit(500)
  if (error) verifierErreurDbMcp(error, 'liste aérodromes MCP')

  let lignes = (Array.isArray(data) ? data : []) as Array<Record<string, unknown>>
  if (type) lignes = lignes.filter(l => String(l.type ?? '').toLowerCase() === type)
  if (region) {
    const cible = normaliserTexte(region)
    lignes = lignes.filter(l => normaliserTexte(l.region).includes(cible))
  }
  const selection = lignes.slice(0, limite)
  const ids = selection.map(l => String(l.id ?? '')).filter(Boolean)

  const profils = new Map<string, { score: number | null; niveau: string | null; tendance: string | null; c1: number | null }>()
  if (ids.length > 0) {
    const { data: profilsData, error: profilsError } = await admin
      .from('profils_risque')
      .select('aerodrome_id, score_global, niveau, tendance, c1')
      .in('aerodrome_id', ids)
    if (!profilsError && Array.isArray(profilsData)) {
      for (const row of profilsData as Array<Record<string, unknown>>) {
        const id = String(row.aerodrome_id ?? '')
        if (!id) continue
        profils.set(id, {
          score: nombreArrondi(row.score_global),
          niveau: typeof row.niveau === 'string' ? row.niveau : null,
          tendance: typeof row.tendance === 'string' ? row.tendance : null,
          c1: nombreArrondi(row.c1),
        })
      }
    }
  }

  return {
    total_affiche: selection.length,
    total_filtre: lignes.length,
    limite,
    aerodromes: selection.map(l => {
      const profil = profils.get(String(l.id ?? '')) ?? null
      const maturite = l.maturite_sgs
      return {
        code_oaci: l.code_oaci ?? null,
        nom: l.nom ?? null,
        type: l.type ?? null,
        type_entite: l.type_entite ?? null,
        region: l.region ?? null,
        // La colonne `departement` n'existe pas dans le schéma aerodromes.
        departement: null,
        statut: l.statut ?? null,
        statut_sgs: l.statut_sgs ?? null,
        maturite_sgs: nombreArrondi(maturite),
        score_global: profil?.score ?? null,
        niveau: profil?.niveau ?? null,
        c1: profil?.c1 ?? null,
        tendance: profil?.tendance ?? null,
      }
    }),
  }
}

async function outilProfilRisque(
  admin: SupabaseClient,
  args: Record<string, unknown>,
): Promise<unknown> {
  const site = chaineOptionnelle(args.site, 120)
  if (!site) throw new ErreurMcp('ARGUMENTS_INVALIDES', 422, 'Paramètre requis manquant : site.')
  const aero = await resoudreAerodrome(admin, site)
  if (!aero) throw new ErreurMcp('SITE_INTROUVABLE', 404, `Site « ${site} » introuvable.`)

  const { data: profilData, error: profilError } = await admin
    .from('profils_risque')
    .select('score_global, niveau, c1, c2, c3, c4, c5, tendance, prediction_3m, prediction_6m, computed_at')
    .eq('aerodrome_id', aero.id)
    .maybeSingle()
  if (profilError) verifierErreurDbMcp(profilError, 'lecture profil risque MCP')

  const { count, error: ecartsError } = await admin
    .from('ecarts')
    .select('id', { count: 'exact', head: true })
    .eq('aerodrome_id', aero.id)
    .neq('statut', 'cloture')
    .is('deleted_at', null)
  if (ecartsError) verifierErreurDbMcp(ecartsError, 'comptage écarts MCP')

  const profil = (profilData ?? null) as Record<string, unknown> | null
  return {
    site: aero.code_oaci,
    nom: aero.nom,
    profil: profil
      ? {
          score_global: nombreArrondi(profil.score_global),
          niveau: profil.niveau ?? null,
          criteres: {
            c1: nombreArrondi(profil.c1),
            c2: nombreArrondi(profil.c2),
            c3: nombreArrondi(profil.c3),
            c4: nombreArrondi(profil.c4),
            c5: nombreArrondi(profil.c5),
          },
          tendance: profil.tendance ?? null,
          prediction_3m: nombreArrondi(profil.prediction_3m),
          prediction_6m: nombreArrondi(profil.prediction_6m),
          calcule_le: profil.computed_at ?? null,
        }
      : null,
    ecarts_ouverts: typeof count === 'number' ? count : null,
  }
}

const GRAVITES_ECART = ['critique', 'eleve', 'moyen', 'faible', 'tres_faible'] as const
const RANG_GRAVITE: Record<string, number> = {
  critique: 0,
  eleve: 1,
  moyen: 2,
  faible: 3,
  tres_faible: 4,
}

async function outilListerEcarts(
  admin: SupabaseClient,
  args: Record<string, unknown>,
): Promise<unknown> {
  const gravite = chaineOptionnelle(args.gravite, 30)?.toLowerCase() ?? null
  if (gravite && !(GRAVITES_ECART as readonly string[]).includes(gravite)) {
    throw new ErreurMcp('ARGUMENTS_INVALIDES', 422, 'gravite : critique, eleve, moyen, faible ou tres_faible attendu.')
  }
  const site = chaineOptionnelle(args.site, 120)
  let aerodromeId: string | null = null
  if (site) {
    const aero = await resoudreAerodrome(admin, site)
    if (!aero) throw new ErreurMcp('SITE_INTROUVABLE', 404, `Site « ${site} » introuvable.`)
    aerodromeId = aero.id
  }
  const limite = lireLimite(args.limite, 15, 50)

  let requete = admin
    .from('ecarts')
    .select('id, aerodrome_id, reference, libelle, domaine, niveau_risque, statut, delai_pac')
    .is('deleted_at', null)
    .neq('statut', 'cloture')
    .limit(500)
  if (aerodromeId) requete = requete.eq('aerodrome_id', aerodromeId)
  if (gravite) requete = requete.eq('niveau_risque', gravite)
  const { data, error } = await requete
  if (error) verifierErreurDbMcp(error, 'liste écarts MCP')

  const lignes = (Array.isArray(data) ? data : []) as Array<Record<string, unknown>>
  const tries = [...lignes].sort((a, b) => {
    const ra = RANG_GRAVITE[String(a.niveau_risque ?? '').toLowerCase()] ?? 9
    const rb = RANG_GRAVITE[String(b.niveau_risque ?? '').toLowerCase()] ?? 9
    return ra - rb
  })
  const selection = tries.slice(0, limite)
  const idsAerodromes = Array.from(new Set(selection.map(l => String(l.aerodrome_id ?? '')).filter(Boolean)))
  const codes = new Map<string, string>()
  if (idsAerodromes.length > 0) {
    const { data: aeros } = await admin
      .from('aerodromes')
      .select('id, code_oaci')
      .in('id', idsAerodromes)
    for (const a of (Array.isArray(aeros) ? aeros : []) as Array<Record<string, unknown>>) {
      if (typeof a.id === 'string') codes.set(a.id, String(a.code_oaci ?? ''))
    }
  }

  return {
    total_ouverts: lignes.length,
    limite,
    ecarts: selection.map(l => ({
      site: codes.get(String(l.aerodrome_id ?? '')) ?? null,
      reference: l.reference ?? null,
      libelle: l.libelle ?? null,
      domaine: l.domaine ?? null,
      gravite: l.niveau_risque ?? null,
      statut: l.statut ?? null,
      delai_pac: l.delai_pac ?? null,
    })),
  }
}

async function outilEtatSurveillances(
  admin: SupabaseClient,
  args: Record<string, unknown>,
): Promise<unknown> {
  const site = chaineOptionnelle(args.site, 120)
  const statut = chaineOptionnelle(args.statut, 40)?.toLowerCase() ?? null
  let aerodromeId: string | null = null
  if (site) {
    const aero = await resoudreAerodrome(admin, site)
    if (!aero) throw new ErreurMcp('SITE_INTROUVABLE', 404, `Site « ${site} » introuvable.`)
    aerodromeId = aero.id
  }
  const limite = lireLimite(args.limite, 15, 50)

  let requete = admin
    .from('surveillances')
    .select('id, aerodrome_id, type, statut, date_debut, date_fin, score_global, updated_at')
    .is('deleted_at', null)
    .order('date_debut', { ascending: false })
    .limit(500)
  if (aerodromeId) requete = requete.eq('aerodrome_id', aerodromeId)
  if (statut) requete = requete.eq('statut', statut)
  const { data, error } = await requete
  if (error) verifierErreurDbMcp(error, 'liste surveillances MCP')

  const lignes = (Array.isArray(data) ? data : []) as Array<Record<string, unknown>>
  const selection = lignes.slice(0, limite)
  const idsAerodromes = Array.from(new Set(selection.map(l => String(l.aerodrome_id ?? '')).filter(Boolean)))
  const codes = new Map<string, string>()
  if (idsAerodromes.length > 0) {
    const { data: aeros } = await admin
      .from('aerodromes')
      .select('id, code_oaci')
      .in('id', idsAerodromes)
    for (const a of (Array.isArray(aeros) ? aeros : []) as Array<Record<string, unknown>>) {
      if (typeof a.id === 'string') codes.set(a.id, String(a.code_oaci ?? ''))
    }
  }

  return {
    total: lignes.length,
    limite,
    surveillances: selection.map(l => ({
      site: codes.get(String(l.aerodrome_id ?? '')) ?? null,
      type: l.type ?? null,
      statut: l.statut ?? null,
      date_debut: l.date_debut ?? null,
      date_fin: l.date_fin ?? null,
      score_global: nombreArrondi(l.score_global),
      updated_at: l.updated_at ?? null,
    })),
  }
}

const STATUTS_DOSSIER = ['en_attente', 'en_cours', 'termine', 'archive'] as const
const CATEGORIES_DOSSIER = ['reglementaire', 'technique', 'operationnel', 'surveillance', 'formation', 'financier'] as const

async function outilListerDossiers(
  admin: SupabaseClient,
  args: Record<string, unknown>,
): Promise<unknown> {
  const statut = chaineOptionnelle(args.statut, 30)?.toLowerCase() ?? null
  if (statut && !(STATUTS_DOSSIER as readonly string[]).includes(statut)) {
    throw new ErreurMcp('ARGUMENTS_INVALIDES', 422, 'statut de dossier invalide.')
  }
  const categorie = chaineOptionnelle(args.categorie, 40)?.toLowerCase() ?? null
  if (categorie && !(CATEGORIES_DOSSIER as readonly string[]).includes(categorie)) {
    throw new ErreurMcp('ARGUMENTS_INVALIDES', 422, 'catégorie de dossier invalide.')
  }
  const recherche = chaineOptionnelle(args.recherche, 120)
  const limite = lireLimite(args.limite, 15, 50)

  let requete = admin
    .from('dossiers')
    .select('id, reference, titre, categorie, statut, progression, date_limite, aerodrome_id')
    .order('date_limite', { ascending: true })
    .limit(500)
  if (statut) requete = requete.eq('statut', statut)
  if (categorie) requete = requete.eq('categorie', categorie)
  const { data, error } = await requete
  if (error) verifierErreurDbMcp(error, 'liste dossiers MCP')

  let lignes = (Array.isArray(data) ? data : []) as Array<Record<string, unknown>>
  if (recherche) {
    const cible = normaliserTexte(recherche)
    lignes = lignes.filter(l =>
      normaliserTexte(l.reference).includes(cible)
      || normaliserTexte(l.titre).includes(cible))
  }
  const selection = lignes.slice(0, limite)
  return {
    total: lignes.length,
    limite,
    dossiers: selection.map(l => ({
      reference: l.reference ?? null,
      titre: l.titre ?? null,
      categorie: l.categorie ?? null,
      statut: l.statut ?? null,
      progression: nombreArrondi(l.progression),
      date_limite: l.date_limite ?? null,
    })),
  }
}

function texteCourt(valeur: unknown, max = 600): string | null {
  if (typeof valeur !== 'string') return null
  const v = valeur.trim()
  return v ? v.slice(0, max) : null
}

function resumesPhases(phasesData: unknown): Record<string, Record<string, unknown>> {
  const out: Record<string, Record<string, unknown>> = {}
  if (!phasesData || typeof phasesData !== 'object') return out
  const source = phasesData as Record<string, unknown>
  for (const cle of ['phase1', 'phase2', 'phase3', 'phase4', 'phase5']) {
    const phase = source[cle]
    if (!phase || typeof phase !== 'object' || Array.isArray(phase)) continue
    const resume: Record<string, unknown> = {}
    for (const [champ, valeur] of Object.entries(phase as Record<string, unknown>)) {
      if (valeur === null || valeur === undefined) continue
      if (typeof valeur === 'string' || typeof valeur === 'number' || typeof valeur === 'boolean') {
        resume[champ] = typeof valeur === 'string' ? valeur.slice(0, 800) : valeur
      } else if (champ === 'documents' && typeof valeur === 'object' && !Array.isArray(valeur)) {
        resume.documents = Object.fromEntries(
          Object.entries(valeur as Record<string, unknown>).map(([doc, statut]) => [
            doc,
            typeof statut === 'boolean' ? statut : (typeof statut === 'string' && statut.trim() ? 'fourni' : false),
          ]),
        )
      } else if (Array.isArray(valeur)) {
        resume[champ] = valeur.every(v => typeof v === 'string')
          ? valeur.slice(0, 20).map(v => String(v).slice(0, 300))
          : `${valeur.length} élément(s)`
      }
    }
    out[cle] = resume
  }
  return out
}

async function outilDetailDossier(
  admin: SupabaseClient,
  args: Record<string, unknown>,
): Promise<unknown> {
  const cible = chaineOptionnelle(args.dossier, 160)
  if (!cible) throw new ErreurMcp('ARGUMENTS_INVALIDES', 422, 'Paramètre requis manquant : dossier.')
  const { data, error } = await admin
    .from('dossiers')
    .select('*')
    .order('updated_at', { ascending: false })
    .limit(500)
  if (error) verifierErreurDbMcp(error, 'détail dossier MCP')

  const lignes = (Array.isArray(data) ? data : []) as Array<Record<string, unknown>>
  const recherche = normaliserTexte(cible)
  const dossier = lignes.find(l => normaliserTexte(l.id) === recherche)
    ?? lignes.find(l => normaliserTexte(l.reference) === recherche)
    ?? lignes.find(l => normaliserTexte(l.reference).includes(recherche) || normaliserTexte(l.titre).includes(recherche))
  if (!dossier) throw new ErreurMcp('DOSSIER_INTROUVABLE', 404, `Dossier « ${cible} » introuvable.`)

  const aerodrome = typeof dossier.aerodrome_id === 'string'
    ? (await chargerAerodromesLegers(admin)).find(a => a.id === dossier.aerodrome_id) ?? null
    : null
  const fichiers = Array.isArray(dossier.fichiers) ? dossier.fichiers as Array<Record<string, unknown>> : []
  const assignments = Array.isArray(dossier.assignments) ? dossier.assignments as Array<Record<string, unknown>> : []
  const checklist = Array.isArray(dossier.checklist_traitement)
    ? dossier.checklist_traitement as Array<Record<string, unknown>>
    : []
  const analyses = dossier.analyses_ia && typeof dossier.analyses_ia === 'object'
    ? dossier.analyses_ia as Record<string, Record<string, unknown>>
    : {}
  const extensions = Array.isArray(dossier.extensions) ? dossier.extensions as Array<Record<string, unknown>> : []
  const historique = Array.isArray(dossier.historique) ? dossier.historique as Array<Record<string, unknown>> : []

  return {
    dossier: {
      reference: dossier.reference ?? null,
      titre: dossier.titre ?? null,
      categorie: dossier.categorie ?? null,
      statut: dossier.statut ?? null,
      progression: nombreArrondi(dossier.progression),
      service_assigne: dossier.service_assigne ?? null,
      site: aerodrome?.code_oaci ?? null,
      nom_site: aerodrome?.nom ?? null,
      date_instruction: dossier.date_instruction ?? null,
      date_limite: dossier.date_limite ?? null,
      instructions: texteCourt(dossier.instructions, 1200),
      preuve_traitement: texteCourt(dossier.preuve_traitement, 800),
      fichiers: fichiers.slice(0, 30).map(f => ({
        nom: f.nom ?? null,
        type: f.type ?? null,
        taille: typeof f.taille === 'number' ? f.taille : null,
        date_upload: f.date_upload ?? null,
        ocr_extrait: f.ocr_extracted === true,
      })),
      assignations: assignments.slice(0, 20).map(a => ({
        inspecteur: a.inspecteur_nom ?? null,
        statut: a.statut ?? null,
        progression: nombreArrondi(a.progression),
        date_attribution: a.date_attribution ?? null,
      })),
      checklist: {
        generee_le: dossier.checklist_generee_le ?? null,
        total: checklist.length,
        items: checklist.slice(0, 30).map(i => ({
          numero: i.numero ?? null,
          reference_reglementaire: i.reference_reglementaire ?? null,
          point_verification: i.point_verification ?? null,
          prediction: i.prediction ?? null,
          resultat: i.resultat ?? null,
          confiance: nombreArrondi(i.confiance),
        })),
      },
      analyses_ia: Object.entries(analyses).slice(0, 12).map(([nomFichier, analyse]) => ({
        fichier: nomFichier,
        score_global: nombreArrondi(analyse?.score_global),
        confiance: nombreArrondi(analyse?.confiance),
        references_reglementaires: Array.isArray(analyse?.references_reglementaires)
          ? (analyse.references_reglementaires as unknown[]).slice(0, 12).map(String)
          : [],
        reserves: Array.isArray(analyse?.reserves) ? (analyse.reserves as unknown[]).slice(0, 8).map(String) : [],
        recommandations: Array.isArray(analyse?.recommandations)
          ? (analyse.recommandations as unknown[]).slice(0, 8).map(String)
          : [],
        analyse_le: analyse?.analyse_le ?? null,
      })),
      extensions: extensions.slice(-5).map(e => ({
        date: e.date ?? null,
        jours: e.jours ?? null,
        motif: texteCourt(e.motif, 300),
        statut: e.statut ?? null,
      })),
      historique_recent: historique.slice(-10).map(h => ({
        date: h.date ?? null,
        action: h.action ?? null,
        utilisateur: h.utilisateur ?? null,
        commentaire: texteCourt(h.commentaire, 300),
      })),
      created_at: dossier.created_at ?? null,
      updated_at: dossier.updated_at ?? null,
    },
  }
}

const GRAVITES_EVENEMENT = ['critique', 'eleve', 'moyen', 'faible'] as const

async function outilListerEvenements(
  admin: SupabaseClient,
  args: Record<string, unknown>,
): Promise<unknown> {
  const gravite = chaineOptionnelle(args.gravite, 30)?.toLowerCase() ?? null
  if (gravite && !(GRAVITES_EVENEMENT as readonly string[]).includes(gravite)) {
    throw new ErreurMcp('ARGUMENTS_INVALIDES', 422, 'gravite : critique, eleve, moyen ou faible attendu.')
  }
  const statut = chaineOptionnelle(args.statut, 40)?.toLowerCase() ?? null
  const type = chaineOptionnelle(args.type, 80)
  const site = chaineOptionnelle(args.site, 120)
  let aerodromeId: string | null = null
  if (site) {
    const aero = await resoudreAerodrome(admin, site)
    if (!aero) throw new ErreurMcp('SITE_INTROUVABLE', 404, `Site « ${site} » introuvable.`)
    aerodromeId = aero.id
  }
  const limite = lireLimite(args.limite, 15, 50)

  let requete = admin
    .from('evenements_securite')
    .select('id, aerodrome_id, reference, type, gravite, classification, date, heure, localisation, description, statut, created_at')
    .order('date', { ascending: false })
    .limit(500)
  if (aerodromeId) requete = requete.eq('aerodrome_id', aerodromeId)
  const { data, error } = await requete
  if (error) verifierErreurDbMcp(error, 'liste événements MCP')

  const aerodromes = await chargerAerodromesLegers(admin)
  const codes = new Map(aerodromes.map(a => [a.id, a.code_oaci ?? '']))
  let lignes = (Array.isArray(data) ? data : []) as Array<Record<string, unknown>>
  if (gravite) lignes = lignes.filter(l => normaliserTexte(l.gravite) === gravite)
  if (statut) lignes = lignes.filter(l => normaliserTexte(l.statut) === statut)
  if (type) lignes = lignes.filter(l => normaliserTexte(l.type).includes(normaliserTexte(type)))
  const repartition: Record<string, number> = {}
  for (const l of lignes) {
    const g = String(l.gravite ?? 'inconnu').toLowerCase()
    repartition[g] = (repartition[g] ?? 0) + 1
  }
  return {
    total: lignes.length,
    limite,
    repartition_gravite: repartition,
    evenements: lignes.slice(0, limite).map(l => ({
      site: codes.get(String(l.aerodrome_id ?? '')) ?? null,
      reference: l.reference ?? null,
      type: l.type ?? null,
      gravite: l.gravite ?? null,
      classification: l.classification ?? null,
      date: l.date ?? null,
      heure: l.heure ?? null,
      localisation: l.localisation ?? null,
      description: texteCourt(l.description, 300),
      statut: l.statut ?? null,
    })),
  }
}

async function outilCertificationsHomologations(
  admin: SupabaseClient,
  args: Record<string, unknown>,
): Promise<unknown> {
  const type = chaineOptionnelle(args.type, 30)?.toLowerCase() ?? null
  if (type && type !== 'certification' && type !== 'homologation') {
    throw new ErreurMcp('ARGUMENTS_INVALIDES', 422, 'type : certification ou homologation attendu.')
  }
  const statut = chaineOptionnelle(args.statut, 40)?.toLowerCase() ?? null
  const site = chaineOptionnelle(args.site, 120)
  let aerodromeId: string | null = null
  if (site) {
    const aero = await resoudreAerodrome(admin, site)
    if (!aero) throw new ErreurMcp('SITE_INTROUVABLE', 404, `Site « ${site} » introuvable.`)
    aerodromeId = aero.id
  }
  const limite = lireLimite(args.limite, 20, 50)
  const aerodromes = await chargerAerodromesLegers(admin)
  const codes = new Map(aerodromes.map(a => [a.id, a.code_oaci ?? '']))

  let certifications: Array<Record<string, unknown>> = []
  let homologations: Array<Record<string, unknown>> = []
  if (!type || type === 'certification') {
    let requete = admin
      .from('certifications')
      .select('id, aerodrome_id, reference, phase_active, statut_global, numero_cert, date_delivrance, date_expiration, type_certification, updated_at')
      .order('updated_at', { ascending: false })
      .limit(500)
    if (aerodromeId) requete = requete.eq('aerodrome_id', aerodromeId)
    const { data, error } = await requete
    if (error) verifierErreurDbMcp(error, 'liste certifications MCP')
    certifications = (Array.isArray(data) ? data : []) as Array<Record<string, unknown>>
    if (statut) certifications = certifications.filter(l => normaliserTexte(l.statut_global) === statut)
  }
  if (!type || type === 'homologation') {
    let requete = admin
      .from('homologations')
      .select('id, aerodrome_id, reference, phase_active, statut_global, numero_decision, date_delivrance, date_expiration, type_homologation, updated_at')
      .order('updated_at', { ascending: false })
      .limit(500)
    if (aerodromeId) requete = requete.eq('aerodrome_id', aerodromeId)
    const { data, error } = await requete
    if (error) verifierErreurDbMcp(error, 'liste homologations MCP')
    homologations = (Array.isArray(data) ? data : []) as Array<Record<string, unknown>>
    if (statut) homologations = homologations.filter(l => normaliserTexte(l.statut_global) === statut)
  }

  return {
    site_filtre: site ?? null,
    type_filtre: type ?? null,
    total_certifications: certifications.length,
    total_homologations: homologations.length,
    limite,
    certifications: certifications.slice(0, limite).map(l => ({
      site: codes.get(String(l.aerodrome_id ?? '')) ?? null,
      reference: l.reference ?? null,
      phase_active: l.phase_active ?? null,
      statut_global: l.statut_global ?? null,
      numero: l.numero_cert ?? null,
      type_certification: l.type_certification ?? null,
      date_delivrance: l.date_delivrance ?? null,
      date_expiration: l.date_expiration ?? null,
      updated_at: l.updated_at ?? null,
    })),
    homologations: homologations.slice(0, limite).map(l => ({
      site: codes.get(String(l.aerodrome_id ?? '')) ?? null,
      reference: l.reference ?? null,
      phase_active: l.phase_active ?? null,
      statut_global: l.statut_global ?? null,
      numero: l.numero_decision ?? null,
      type_homologation: l.type_homologation ?? null,
      date_delivrance: l.date_delivrance ?? null,
      date_expiration: l.date_expiration ?? null,
      updated_at: l.updated_at ?? null,
    })),
  }
}

async function outilDetailCertificationHomologation(
  admin: SupabaseClient,
  args: Record<string, unknown>,
): Promise<unknown> {
  const type = chaineOptionnelle(args.type, 30)?.toLowerCase() ?? null
  if (type !== 'certification' && type !== 'homologation') {
    throw new ErreurMcp('ARGUMENTS_INVALIDES', 422, 'type : certification ou homologation attendu.')
  }
  const cible = chaineOptionnelle(args.dossier, 160)
  if (!cible) throw new ErreurMcp('ARGUMENTS_INVALIDES', 422, 'Paramètre requis manquant : dossier.')
  const table = type === 'certification' ? 'certifications' : 'homologations'
  const { data, error } = await admin
    .from(table)
    .select('*')
    .order('updated_at', { ascending: false })
    .limit(500)
  if (error) verifierErreurDbMcp(error, `détail ${type} MCP`)

  const lignes = (Array.isArray(data) ? data : []) as Array<Record<string, unknown>>
  const recherche = normaliserTexte(cible)
  const dossier = lignes.find(l => normaliserTexte(l.id) === recherche)
    ?? lignes.find(l => normaliserTexte(l.reference) === recherche)
    ?? lignes.find(l => normaliserTexte(l.reference).includes(recherche))
  if (!dossier) throw new ErreurMcp('DOSSIER_INTROUVABLE', 404, `Dossier de ${type} « ${cible} » introuvable.`)

  const aerodrome = typeof dossier.aerodrome_id === 'string'
    ? (await chargerAerodromesLegers(admin)).find(a => a.id === dossier.aerodrome_id) ?? null
    : null
  const phases = resumesPhases(dossier.phases_data)
  const documentsNonFournis: string[] = []
  for (const phase of Object.values(phases)) {
    const docs = phase.documents
    if (docs && typeof docs === 'object' && !Array.isArray(docs)) {
      for (const [doc, statut] of Object.entries(docs as Record<string, unknown>)) {
        if (statut === false) documentsNonFournis.push(doc)
      }
    }
  }
  return {
    dossier: {
      type,
      reference: dossier.reference ?? null,
      site: aerodrome?.code_oaci ?? null,
      nom_site: aerodrome?.nom ?? null,
      phase_active: dossier.phase_active ?? null,
      statut_global: dossier.statut_global ?? null,
      numero: type === 'certification' ? (dossier.numero_cert ?? null) : (dossier.numero_decision ?? null),
      type_dossier: type === 'certification' ? (dossier.type_certification ?? null) : (dossier.type_homologation ?? null),
      date_delivrance: dossier.date_delivrance ?? null,
      date_expiration: dossier.date_expiration ?? null,
      phases,
      documents_non_fournis: documentsNonFournis,
      created_at: dossier.created_at ?? null,
      updated_at: dossier.updated_at ?? null,
    },
  }
}

async function outilEtatPlanning(
  admin: SupabaseClient,
  args: Record<string, unknown>,
): Promise<unknown> {
  const site = chaineOptionnelle(args.site, 120)
  let aerodromeId: string | null = null
  if (site) {
    const aero = await resoudreAerodrome(admin, site)
    if (!aero) throw new ErreurMcp('SITE_INTROUVABLE', 404, `Site « ${site} » introuvable.`)
    aerodromeId = aero.id
  }
  let annee: number | null = null
  if (args.annee !== undefined && args.annee !== null) {
    annee = Number(args.annee)
    if (!Number.isFinite(annee) || annee < 2000 || annee > 2100) {
      throw new ErreurMcp('ARGUMENTS_INVALIDES', 422, 'annee : année valide attendue (2000 à 2100).')
    }
    annee = Math.floor(annee)
  }
  const statut = chaineOptionnelle(args.statut, 40)?.toLowerCase() ?? null
  const limite = lireLimite(args.limite, 15, 50)

  let requete = admin
    .from('plannings')
    .select('id, aerodrome_id, type, statut, priorite, date_debut, date_fin, annee_cible, est_proposition, chef_id')
    .is('deleted_at', null)
    .order('date_debut', { ascending: false })
    .limit(500)
  if (aerodromeId) requete = requete.eq('aerodrome_id', aerodromeId)
  const { data, error } = await requete
  if (error) verifierErreurDbMcp(error, 'état planning MCP')

  const aerodromes = await chargerAerodromesLegers(admin)
  const codes = new Map(aerodromes.map(a => [a.id, a.code_oaci ?? '']))
  let lignes = (Array.isArray(data) ? data : []) as Array<Record<string, unknown>>
  if (statut) lignes = lignes.filter(l => normaliserTexte(l.statut) === statut)
  if (annee !== null) {
    lignes = lignes.filter(l => {
      const cible = Number(l.annee_cible ?? new Date(String(l.date_debut ?? '')).getFullYear())
      return cible === annee
    })
  }
  return {
    total: lignes.length,
    limite,
    plannings: lignes.slice(0, limite).map(l => ({
      site: codes.get(String(l.aerodrome_id ?? '')) ?? null,
      type: l.type ?? null,
      statut: l.statut ?? null,
      priorite: l.priorite ?? null,
      date_debut: l.date_debut ?? null,
      date_fin: l.date_fin ?? null,
      annee_cible: l.annee_cible ?? null,
      est_proposition: l.est_proposition === true,
    })),
  }
}

const STATUTS_FORMATION = ['planifiee', 'en_cours', 'terminee', 'annulee'] as const
const TYPES_FORMATION = ['initiale', 'continue', 'specialisee', 'recyclage', 'certification'] as const

async function outilListerFormations(
  admin: SupabaseClient,
  args: Record<string, unknown>,
): Promise<unknown> {
  const statut = chaineOptionnelle(args.statut, 30)?.toLowerCase() ?? null
  if (statut && !(STATUTS_FORMATION as readonly string[]).includes(statut)) {
    throw new ErreurMcp('ARGUMENTS_INVALIDES', 422, 'statut de formation invalide.')
  }
  const type = chaineOptionnelle(args.type, 30)?.toLowerCase() ?? null
  if (type && !(TYPES_FORMATION as readonly string[]).includes(type)) {
    throw new ErreurMcp('ARGUMENTS_INVALIDES', 422, 'type de formation invalide.')
  }
  const domaine = chaineOptionnelle(args.domaine, 60)
  const limite = lireLimite(args.limite, 15, 50)

  let requete = admin
    .from('formations')
    .select('id, reference, titre, type, domaines, date, duree_heures, lieu, formateur, statut, participants')
    .order('date', { ascending: false })
    .limit(500)
  if (statut) requete = requete.eq('statut', statut)
  if (type) requete = requete.eq('type', type)
  const { data, error } = await requete
  if (error) verifierErreurDbMcp(error, 'liste formations MCP')

  let lignes = ((Array.isArray(data) ? data : []) as Array<Record<string, unknown>>)
    .filter(l => (l as { deleted_at?: unknown }).deleted_at === null || (l as { deleted_at?: unknown }).deleted_at === undefined)
  if (domaine) {
    const cible = normaliserTexte(domaine)
    lignes = lignes.filter(l => Array.isArray(l.domaines)
      && (l.domaines as unknown[]).some(d => normaliserTexte(d).includes(cible)))
  }
  return {
    total: lignes.length,
    limite,
    formations: lignes.slice(0, limite).map(l => ({
      reference: l.reference ?? null,
      titre: l.titre ?? null,
      type: l.type ?? null,
      domaines: Array.isArray(l.domaines) ? l.domaines : [],
      date: l.date ?? null,
      duree_heures: nombreArrondi(l.duree_heures),
      lieu: l.lieu ?? null,
      formateur: l.formateur ?? null,
      statut: l.statut ?? null,
      nb_participants: Array.isArray(l.participants) ? l.participants.length : null,
    })),
  }
}

const EXECUTEURS: Record<string, (admin: SupabaseClient, args: Record<string, unknown>) => Promise<unknown>> = {
  sgda_lister_aerodromes: outilListerAerodromes,
  sgda_profil_risque: outilProfilRisque,
  sgda_lister_ecarts: outilListerEcarts,
  sgda_etat_surveillances: outilEtatSurveillances,
  sgda_lister_dossiers: outilListerDossiers,
  sgda_detail_dossier: outilDetailDossier,
  sgda_lister_evenements: outilListerEvenements,
  sgda_certifications_homologations: outilCertificationsHomologations,
  sgda_detail_certification_homologation: outilDetailCertificationHomologation,
  sgda_etat_planning: outilEtatPlanning,
  sgda_lister_formations: outilListerFormations,
}

/**
 * Exécute un outil MCP en lecture seule avec tous les contrôles de sécurité.
 * Lève `ErreurMcp` en cas de refus/erreur (chaque échec est audité).
 */
export async function executerOutilMcp(
  contexte: ContexteExecutionMcp,
  nom: string,
  args: unknown,
): Promise<unknown> {
  const debut = Date.now()
  const acteur: ActeurMcp = { userId: contexte.acteur.userId, role: contexte.acteur.role }

  const auditer = async (
    statut: 'succes' | 'echec' | 'refuse',
    codeErreur: string | null,
    metadata: Record<string, unknown> | null = null,
  ) => {
    await journaliserAuditMcp(contexte.admin, {
      action: 'appel_outil',
      outil: nom,
      acteur,
      statut,
      codeErreur,
      dureeMs: Date.now() - debut,
      metadata,
    })
  }

  try {
    if (!estOutilMcpConnu(nom)) {
      throw new ErreurMcp('OUTIL_INCONNU', 404, `Outil MCP « ${nom} » inconnu.`)
    }
    const flagsRuntime = await lireFlagsRuntimeIa(contexte.admin)
    if (!flagsRuntime.mcp.actif) {
      throw new ErreurMcp(
        'MCP_FLAG_OFF',
        409,
        'Exécution des outils MCP désactivée (flag runtime inactif : IA_MCP_ENABLED=false ou pilotage Studio).',
      )
    }

    const etats = await chargerEtatsOutilsMcp(contexte.admin)
    const etat = etats.get(nom)
    if (!etat || !etat.actif) {
      throw new ErreurMcp('OUTIL_INACTIF', 403, `Outil MCP « ${nom} » non activé.`)
    }
    if (!estRoleMcp(acteur.role)) {
      throw new ErreurMcp('ROLE_NON_AUTORISE', 403, 'Rôle non autorisé pour les outils MCP.')
    }
    const definition = definitionOutilMcp(nom)
    if (!definition || !definition.rolesMax.includes(acteur.role)) {
      throw new ErreurMcp('ROLE_NON_AUTORISE', 403, `Rôle « ${acteur.role} » non autorisé pour ${nom}.`)
    }
    if (!etat.rolesAutorises.includes(acteur.role)) {
      throw new ErreurMcp('ROLE_NON_AUTORISE', 403, `Outil MCP « ${nom} » non autorisé pour ce rôle.`)
    }

    const argumentsValides = validerArgumentsOutil(nom, args)
    const executeur = EXECUTEURS[nom]
    if (!executeur) {
      throw new ErreurMcp('OUTIL_INCONNU', 404, `Outil MCP « ${nom} » non implémenté.`)
    }
    const resultat = await executeur(contexte.admin, argumentsValides)
    await auditer('succes', null, null)
    return resultat
  } catch (error) {
    if (error instanceof ErreurMcp) {
      const statut = error.status === 403 || error.code === 'OUTIL_INACTIF' || error.code === 'ROLE_NON_AUTORISE'
        ? 'refuse'
        : 'echec'
      await auditer(statut, error.code)
      throw error
    }
    await auditer('echec', 'ERREUR_MCP')
    throw new ErreurMcp(
      'ERREUR_MCP',
      500,
      `Erreur d’exécution de l’outil MCP « ${nom} » (${codeErreurDb(error)}).`,
    )
  }
}
