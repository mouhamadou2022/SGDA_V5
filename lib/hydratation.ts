// lib/hydratation.ts — Fusions au chargement initial.
// Le PLUS RÉCENT gagne (updated_at) : l'ancien « local-prime » masquait les
// modifications d'un autre poste/utilisateur (« terminé ici, en cours
// ailleurs »). Sans updated_at des deux côtés, le local est conservé
// (brouillons hors-ligne jamais synchronisés). Testé :
// lib/__tests__/hydratation.test.ts.

import { dedupeHierarchyItems } from './checklistNormalize';
import { flattenHierarchyItems } from './store/checklistSlice';
import type {
  Surveillance, ChecklistItem, DomaineChecklist, Utilisateur, Inspecteur, KitDocument,
} from './store';

function dateDe(e: unknown): number {
  const t = (e as Record<string, unknown>)?.updated_at
  const n = typeof t === 'string' || typeof t === 'number' ? new Date(t).getTime() : NaN
  return Number.isFinite(n) ? n : NaN
}

/** Fusion par id : le plus récent (updated_at) gagne, sinon local conservé. */
export function fusionnerParId<T extends { id: string }>(
  locaux: T[] | undefined,
  distants: T[] | undefined,
): T[] {
  const parId = new Map<string, T>()
  for (const l of locaux || []) parId.set(l.id, l)
  for (const d of distants || []) {
    const actuel = parId.get(d.id)
    if (!actuel) {
      parId.set(d.id, d)
      continue
    }
    const tLocal = dateDe(actuel)
    const tDistant = dateDe(d)
    // Les deux datés : le plus récent gagne. Sinon : local conservé.
    if (Number.isFinite(tLocal) && Number.isFinite(tDistant) && tDistant > tLocal) {
      parId.set(d.id, d)
    }
  }
  return [...parId.values()]
}

/**
 * Fusion des enquêtes : l'état du workflow (statut, évaluation, retour
 * inspecteur) est écrit par d'autres postes, donc le serveur fait foi.
 * À `updated_at` égal, le serveur gagne — sinon un poste conserve
 * indéfiniment sa copie locale (« retour inspecteur reçu » / « en attente »)
 * et l'admin ne voit jamais le retour de l'inspecteur.
 * Les enquêtes locales sans équivalent serveur (brouillon hors-ligne) sont
 * conservées.
 */
export function fusionnerEnquetes<T extends { id: string }>(
  locaux: T[] | undefined,
  distants: T[] | undefined,
): T[] {
  const parId = new Map<string, T>()
  for (const l of locaux || []) parId.set(l.id, l)
  for (const d of distants || []) {
    const actuel = parId.get(d.id)
    if (!actuel) {
      parId.set(d.id, d)
      continue
    }
    const tLocal = dateDe(actuel)
    const tDistant = dateDe(d)
    // Distant daté et local non daté → le distant est la seule version fiable.
    if (!Number.isFinite(tLocal) && Number.isFinite(tDistant)) {
      parId.set(d.id, d)
      continue
    }
    // Égalité incluse : le serveur prime (cf. commentaire ci-dessus).
    if (Number.isFinite(tLocal) && Number.isFinite(tDistant) && tDistant >= tLocal) {
      parId.set(d.id, d)
    }
  }
  return [...parId.values()]
}

/** Fusion utilisateurs : déduplique par id + email. */
export function fusionnerUtilisateurs(
  locaux: Utilisateur[] | undefined,
  distants: Utilisateur[] | undefined,
): Utilisateur[] {
  const existants = locaux || []
  const ids = new Set(existants.map(u => u.id))
  const emails = new Set(existants.map(u => u.email).filter(Boolean))
  return [
    ...existants,
    ...(distants || []).filter(u =>
      !ids.has(u.id) && !(u.email && emails.has(u.email))
    ),
  ]
}

/** Fusion inspecteurs : déduplique par id + email + matricule. */
export function fusionnerInspecteurs(
  locaux: Inspecteur[] | undefined,
  distants: Inspecteur[] | undefined,
): Inspecteur[] {
  const existants = locaux || []
  const ids = new Set(existants.map(i => i.id))
  const emails = new Set(existants.map(i => i.email).filter(Boolean))
  const matricules = new Set(existants.map(i => i.matricule).filter(Boolean))
  const supabaseInspecteurs = distants || []
  return [
    ...existants,
    ...supabaseInspecteurs.filter(i =>
      !ids.has(i.id) &&
      !(i.email && emails.has(i.email)) &&
      !(i.matricule && matricules.has(i.matricule))
    ),
  ]
}

/**
 * Fusion d'une liste de surveillances allégée (sans `rapport_html` ni
 * `checklist_hierarchy`) avec le cache local déjà hydraté : les champs lourds
 * déjà présents localement sont conservés, les autres attendent
 * `ensureSurveillanceDetails`.
 */
export function fusionnerSurveillancesLegere(
  distantes: Surveillance[] | undefined,
  locales: Surveillance[] | undefined,
): Surveillance[] {
  const parId = new Map((locales || []).map(s => [s.id, s]))
  return (distantes || []).map(d => {
    const locale = parId.get(d.id)
    if (!locale) return d
    return {
      ...d,
      rapport_html: d.rapport_html !== undefined ? d.rapport_html : locale.rapport_html,
      checklist_hierarchy: d.checklist_hierarchy !== undefined ? d.checklist_hierarchy : locale.checklist_hierarchy,
    }
  })
}

/** Retire `rapport_html` du snapshot persisté (volumineux, rechargé à la demande). */
export function allegerSurveillancePourPersistance(s: Surveillance): Surveillance {
  if (!s || !('rapport_html' in s)) return s
  const copie: Record<string, unknown> = { ...s }
  delete copie.rapport_html
  return copie as unknown as Surveillance
}

/** Retire `contenu_complet` du snapshot persisté (volumineux, rechargé à la demande). */
export function allegerKitDocumentPourPersistance(doc: KitDocument): KitDocument {
  if (!doc || !('contenu_complet' in doc)) return doc
  const copie: Record<string, unknown> = { ...doc }
  delete copie.contenu_complet
  return copie as unknown as KitDocument
}

export interface ChecklistsRehydratees {
  hierarchyFromDb: Record<string, DomaineChecklist[]>;
  itemsFromDb: Record<string, ChecklistItem[]>;
}

/**
 * Réhydrate les checklists depuis la colonne persistée
 * checklist_hierarchy : sans ça, la rédaction des écarts et le rapport
 * repartent de zéro après un rechargement. Normalisation à l'hydratation :
 * les hiérarchies legacy peuvent contenir des items au même id en double
 * (artefact d'import de template) → on déduplique avant injection.
 */
export function rehydraterChecklists(
  surveillances: Surveillance[] | undefined,
): ChecklistsRehydratees {
  const hierarchyFromDb: Record<string, DomaineChecklist[]> = {}
  const itemsFromDb: Record<string, ChecklistItem[]> = {}
  for (const sv of (surveillances || []) as Surveillance[]) {
    if (Array.isArray(sv.checklist_hierarchy) && sv.checklist_hierarchy.length > 0) {
      const normalized = dedupeHierarchyItems(sv.checklist_hierarchy as never)
      hierarchyFromDb[sv.id] = (normalized as unknown as DomaineChecklist[]) ?? sv.checklist_hierarchy
      itemsFromDb[sv.id] = flattenHierarchyItems(hierarchyFromDb[sv.id])
    }
  }
  return { hierarchyFromDb, itemsFromDb }
}
