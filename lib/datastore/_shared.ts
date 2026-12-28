// lib/datastore/_shared.ts — Socle du hub datastore (source unique).
// Types + helpers purs partages par les domaines. Les acces Supabase
// vivent dans les fichiers de domaine ; le hub lib/datastore.ts re-exporte.

import type { Message, Delegation, ReponseEnquete, Ecart, Planning, Inspecteur } from '../store';
import { getOACIValue } from '../risque/matrix';
import { conversationIdContexteVersDb, conversationIdDbVersContexte } from '../messagerieDemandeAvis';

export interface DatastoreResult<T> {
  data: T | null
  error: string | null
}

// Colonnes volumineuses exclues du chargement initial (chargées à la demande
// via `ensureSurveillanceDetails` / `ensureKitDocumentContents`) :
// - surveillances : `checklist_hierarchy` (~2,9 Mo), `rapport_html` (~2 Mo)
// - kit_documents : `contenu_complet` (~4,5 Mo)
// Les listes explicites évitent de rapatrier ces champs au démarrage tout en
// conservant 100 % des autres colonnes (y compris celles ajoutées en base).
const SURVEILLANCE_COLONNES_BASE = [
  'id', 'aerodrome_id', 'planning_id', 'type', 'portee', 'chef_id',
  'date_debut', 'date_fin', 'statut', 'score_global', 'progression',
  'observations', 'justification_declenchement', 'suggestions_maintien',
  'rapport_type', 'rapport_fichier_url', 'rapport_fichier_nom',
  'rapport_signe_par', 'rapport_signe_le', 'rapport_sig_url',
  'lettre_html', 'lettre_signee_url',
  'signatures_checklist', 'signatures_ecarts', 'signatures_rapport',
  'transmitted_at', 'created_at', 'updated_at', 'created_by', 'updated_by',
  'deleted_at', 'deleted_by', 'equipe_ids', 'rapport_pdf_url',
  'checklist_pdf_url', 'sgs_evaluation_prepa', 'sgs_evaluation_signee_le',
  'sgs_ecarts_signes_le', 'checklist_suivi_ecarts', 'checklist_pac',
  'rapport_sections', 'rapport_versions', 'groupes',
]
// `conformite_domaines` est ajoutée par le lot SQL 04 ; le select de secours
// sans cette colonne évite de casser le chargement si la migration n'est pas
// encore exécutée sur l'environnement.
export const SURVEILLANCE_COLONNES_LEGERES = [...SURVEILLANCE_COLONNES_BASE, 'conformite_domaines'].join(', ')
export const SURVEILLANCE_COLONNES_LEGERES_SANS_CONFORMITE = SURVEILLANCE_COLONNES_BASE.join(', ')

export const KIT_DOCUMENT_COLONNES_LEGERES = [
  'id', 'nom', 'type_document', 'version', 'date_revision', 'etat',
  'domaines', 'fichier_url', 'fichier_nom', 'fichier_taille', 'mots_cles',
  'type_document_oaci', 'resume', 'accessible_exploitant', 'telechargements',
  'created_at', 'updated_at', 'created_by', 'format', 'reference_base',
  'extraits', 'ia_analyse_at', 'ia_impact', 'shared_aerodrome_ids',
  'partage_exploitant', 'texte_extrait_le', 'items_generes',
  'items_generes_le', 'items_generes_version', 'texte_extrait_version',
  'fichier_empreinte', 'extraction_empreinte', 'extraits_empreinte',
  'items_generes_empreinte', 'confidentialite',
].join(', ')

// ── Auto-réparation des écritures ────────────────────────────────────────────
// PostgREST rejette toute écriture mentionnant une colonne absente du schéma
// (ex : migration pas encore exécutée). On extrait le nom de la colonne fautive
// du message d'erreur et on réessaie sans elle — le reste de la sauvegarde
// passe au lieu d'échouer entièrement.
export function extraireColonneInconnue(message: string): string | null {
  const pgrst204 = message.match(/Could not find the '([^']+)' column/)
  if (pgrst204) return pgrst204[1]
  const pg42703 = message.match(/column\s+\S+\.([A-Za-z0-9_]+)\s+does not exist/i)
  if (pg42703) return pg42703[1]
  return null
}

export async function ecrireAvecReparation<T>(
  ecrire: (payload: Record<string, unknown>) => PromiseLike<{ data: T | null; error: { message?: string } | null }>,
  payloadInitial: Record<string, unknown>,
): Promise<DatastoreResult<T>> {
  const payload = { ...payloadInitial }
  for (let tentative = 0; tentative < 25; tentative++) {
    const { data, error } = await ecrire(payload)
    if (!error) return { data, error: null }
    const colonne = extraireColonneInconnue(error.message ?? '')
    if (!colonne || !(colonne in payload)) {
      return { data: null, error: error.message ?? 'Erreur inconnue' }
    }
    console.warn(`[datastore] Colonne absente en base : "${colonne}" — nouvelle tentative sans elle`)
    delete payload[colonne]
  }
  return { data: null, error: 'Trop de colonnes inconnues, écriture abandonnée' }
}

export function groupEquipeIds(plannings: Planning[], equipeRows: { planning_id: string; utilisateur_id: string }[]): Planning[] {
  const map = new Map<string, string[]>()
  for (const row of equipeRows) {
    if (!map.has(row.planning_id)) map.set(row.planning_id, [])
    map.get(row.planning_id)!.push(row.utilisateur_id)
  }
  // Dédoublonnage par id : deux lectures concurrentes (ou une ligne dupliquée
  // en base) ne doivent jamais produire deux entrées — cela casse les clés React.
  const byId = new Map<string, Planning>()
  for (const p of plannings) {
    byId.set(p.id, { ...p, equipe_ids: map.get(p.id) || [] })
  }
  return Array.from(byId.values())
}

/**
 * Joint la table de jonction `surveillance_equipe` sur les surveillances.
 * Sans cette jointure, l'UI affiche « Équipe non désignée » / « 0 inspecteur(s) »
 * alors que la table contient bien les membres (le champ `equipe_ids` de la
 * ligne surveillances reste vide : la source de vérité est la table junction).
 */
export function groupSurveillanceEquipeIds<T extends { id: string }>(
  surveillances: T[],
  equipeRows: { surveillance_id: string; utilisateur_id: string }[],
): (T & { equipe_ids: string[] })[] {
  const map = new Map<string, string[]>()
  for (const row of equipeRows) {
    if (!map.has(row.surveillance_id)) map.set(row.surveillance_id, [])
    map.get(row.surveillance_id)!.push(row.utilisateur_id)
  }
  // Dédoublonnage par id : deux lectures concurrentes ne doivent jamais
  // produire deux entrées (clés React dupliquées).
  const byId = new Map<string, T & { equipe_ids: string[] }>()
  for (const s of surveillances) {
    byId.set(s.id, { ...s, equipe_ids: map.get(s.id) || [] })
  }
  return Array.from(byId.values())
}

export function marshalMessage(msg: Partial<Message>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  // to_id : toujours une string simple (UUID) — la colonne est uuid en DB
  if (msg.to_id !== undefined) {
    out.to_id = typeof msg.to_id === 'string' ? msg.to_id : msg.to_id[0]
  }
  // Colonnes JSONB / tableau UUID : PostgREST attend la valeur native (et non
  // une chaîne JSON), sinon les tableaux uuid[] échouent et les opérateurs RLS
  // (cc_id::jsonb ? ...) ne voient pas les éléments.
  if (msg.cc_id !== undefined) out.cc_id = msg.cc_id
  if (msg.read_by !== undefined) out.read_by = msg.read_by
  if (msg.archived_by !== undefined) out.archived_by = msg.archived_by
  if (msg.attachments !== undefined) out.attachments = msg.attachments
  if (msg.canal !== undefined) out.canal = msg.canal
  if (msg.from_id !== undefined) out.from_id = msg.from_id
  if (msg.from_nom !== undefined) out.from_nom = msg.from_nom
  if (msg.from_role !== undefined) out.from_role = msg.from_role
  if (msg.aerodrome_id !== undefined) out.aerodrome_id = msg.aerodrome_id
  if (msg.subject !== undefined) out.subject = msg.subject
  if (msg.body !== undefined) out.body = msg.body
  if (msg.read_at !== undefined) out.read_at = msg.read_at
  if (msg.replied_to !== undefined) out.replied_to = msg.replied_to
  if (msg.conversation_id !== undefined) {
    const convDb = conversationIdContexteVersDb(msg.conversation_id)
    if (convDb) out.conversation_id = convDb
  }
  if (msg.id !== undefined) out.id = msg.id
  if (msg.created_at !== undefined) out.created_at = msg.created_at
  return out
}

export function unmarshalMessage(data: Record<string, unknown>): Message {
  const parseJSON = (val: unknown): unknown => {
    if (typeof val === 'string') {
      try { return JSON.parse(val) } catch { return val }
    }
    return val
  }
  // Assertion contenue : la forme ligne DB est validée champ par champ ci-dessus.
  const conversationId = conversationIdDbVersContexte(
    typeof data.conversation_id === 'string' ? data.conversation_id : null,
  )
  return {
    ...data,
    ...(conversationId ? { conversation_id: conversationId } : {}),
    to_id: parseJSON(data.to_id),
    cc_id: data.cc_id ? parseJSON(data.cc_id) : undefined,
    read_by: data.read_by ? parseJSON(data.read_by) : undefined,
    archived_by: data.archived_by ? parseJSON(data.archived_by) : undefined,
    attachments: data.attachments ? parseJSON(data.attachments) : undefined,
  } as Message
}

export function marshalDelegation(d: Delegation): Record<string, unknown> {
  // assigne_nom est un champ d'affichage local, sans colonne DB.
  const colonnes = { ...d }
  delete colonnes.assigne_nom
  return colonnes as Record<string, unknown>
}

export function unmarshalDelegation(row: Record<string, unknown>): Delegation {
  return {
    ...row,
    items_ids: Array.isArray(row.items_ids) ? row.items_ids : [],
  } as Delegation
}

export function unmarshalReponseEnquete(row: Record<string, unknown>): ReponseEnquete {
  return {
    ...row,
    score_c1: row.score_c1 === null || row.score_c1 === undefined ? undefined : Number(row.score_c1),
  } as ReponseEnquete
}

export function normalizeInspecteurCompetences(ins: unknown): Inspecteur {
  const rec = ins as Record<string, unknown> | null | undefined
  if (!rec || !Array.isArray(rec.competences)) return ins as Inspecteur
  // Rétrocompatibilité : les competences étaient stockées en string[]
  // Maintenant on stocke des objets { domaine, niveau, ... }.
  // Certaines lignes historiques stockent chaque objet SÉRIALISÉ en JSON
  // ('{"domaine":"COP","niveau":3}') : on le parse, sinon le JSON brut
  // se retrouvait affiché tel quel dans les cartes (domaine = JSON string).
  rec.competences = (rec.competences as unknown[]).map((c: unknown) => {
    if (typeof c === 'string') {
      const t = c.trim()
      if (t.startsWith('{')) {
        try {
          const parsed: unknown = JSON.parse(t)
          if (parsed && typeof parsed === 'object') return parsed
        } catch { /* JSON invalide : traité comme code brut ci-dessous */ }
      }
      return { id: crypto.randomUUID(), domaine: c, niveau: 1 }
    }
    return c
  })
  return ins as Inspecteur
}

// Reconstruit ou nettoie cellule_risque_oaci.
export function sanitizeEcart(ecart: Ecart): Ecart {
  if (!ecart.cellule_risque_oaci) return ecart;
  if (/^[1-5][A-E]$/.test(ecart.cellule_risque_oaci)) return ecart;
  const meilleur = getOACIValue(ecart);
  if (meilleur) {
    console.warn(`[datastore] Reconstruit cellule_risque_oaci "${ecart.cellule_risque_oaci}" → "${meilleur}" pour ecart ${ecart.id}`);
    return { ...ecart, cellule_risque_oaci: meilleur };
  }
  console.warn(`[datastore] cellule_risque_oaci invalide "${ecart.cellule_risque_oaci}" pour ecart ${ecart.id}, impossible de reconstruire`);
  return { ...ecart, cellule_risque_oaci: undefined };
}
