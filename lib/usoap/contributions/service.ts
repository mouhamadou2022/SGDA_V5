// lib/usoap/contributions/service.ts
// Contributions humaines AERORISQ : corrections, suggestions, demandes de
// preuves ciblées (par PQ, preuve, évaluation, PAC…), avec traçabilité
// complète (journal d'événements append-only + audit) et leçons apprises.

import type { SupabaseClient } from '@supabase/supabase-js'
import {
  CIBLES_CONTRIBUTION,
  PRIORITES_CONTRIBUTION,
  STATUTS_CONTRIBUTION,
  TYPES_DEMANDE_CONTRIBUTION,
  type CibleContribution,
  type PrioriteContribution,
  type StatutContribution,
  type TypeDemandeContribution,
} from '@/lib/usoap/constantes'
import { journaliserAudit, emettreEvenement } from '@/lib/usoap/audit'
import { ErreurUsoap, type ActeurUsoap } from '@/lib/usoap/types'
import { exigerAdminUsoap, exigerProducteurUsoap } from '@/lib/usoap/roles'

export interface ContributionUsoap {
  id: string
  cycle_id: string | null
  cible_type: CibleContribution
  cible_id: string | null
  cible_libelle: string | null
  type_demande: TypeDemandeContribution
  titre: string
  motif: string | null
  proposition: Record<string, unknown>
  priorite: PrioriteContribution
  echeance: string | null
  statut: StatutContribution
  origine: string
  source_reference: string | null
  cle_externe: string | null
  demandeur_id: string | null
  demandeur_role: string | null
  traite_par: string | null
  traite_le: string | null
  decision_motif: string | null
  lecon_apprise: string | null
  applique_par: string | null
  applique_le: string | null
  note_application: string | null
  created_at: string
  updated_at: string
}

export interface EvenementContribution {
  id: string
  contribution_id: string
  type_evenement: string
  acteur_id: string | null
  acteur_role: string | null
  avant: unknown
  apres: unknown
  message: string | null
  created_at: string
}

function texte(v: unknown, max = 8000): string {
  return typeof v === 'string' ? v.trim().slice(0, max) : ''
}

function texteOuNull(v: unknown, max = 8000): string | null {
  const t = texte(v, max)
  return t || null
}

function validerEnum<T extends string>(valeur: unknown, liste: readonly T[], champ: string): T {
  const v = String(valeur ?? '')
  if (!(liste as readonly string[]).includes(v)) {
    throw new ErreurUsoap(`${champ} invalide.`, 400, 'VALEUR_INVALIDE')
  }
  return v as T
}

export async function ajouterEvenementContribution(
  client: SupabaseClient,
  params: {
    contributionId: string
    typeEvenement: string
    acteur?: ActeurUsoap | null
    avant?: unknown
    apres?: unknown
    message?: string | null
  },
): Promise<void> {
  const { error } = await client.from('usoap_contribution_evenements').insert({
    contribution_id: params.contributionId,
    type_evenement: params.typeEvenement,
    acteur_id: params.acteur?.userId ?? null,
    acteur_role: params.acteur?.role ?? null,
    avant: params.avant ?? null,
    apres: params.apres ?? null,
    message: params.message ?? null,
  })
  if (error) {
    throw new ErreurUsoap(`Journalisation de l’événement de contribution impossible : ${error.message}`, 500)
  }
}

export async function creerContribution(
  client: SupabaseClient,
  params: {
    cycleId?: string | null
    cibleType: CibleContribution | string
    cibleId?: string | null
    cibleLibelle?: string | null
    typeDemande: TypeDemandeContribution | string
    titre: string
    motif?: string | null
    proposition?: Record<string, unknown> | null
    priorite?: PrioriteContribution | string | null
    echeance?: string | null
    origine?: 'humain' | 'ia' | 'import_oaci'
    sourceReference?: string | null
    cleExterne?: string | null
    demandeurId?: string | null
    demandeurRole?: string | null
    acteur: ActeurUsoap
  },
): Promise<ContributionUsoap> {
  exigerProducteurUsoap(params.acteur)
  const cibleType = validerEnum(params.cibleType, CIBLES_CONTRIBUTION, 'cible_type')
  const typeDemande = validerEnum(params.typeDemande, TYPES_DEMANDE_CONTRIBUTION, 'type_demande')
  const priorite = validerEnum(params.priorite || 'moyenne', PRIORITES_CONTRIBUTION, 'priorite')
  const titre = texte(params.titre, 500)
  if (!titre) throw new ErreurUsoap('Le titre de la contribution est obligatoire.', 400, 'TITRE_REQUIS')
  if (typeDemande === 'demande_preuve') {
    const prop = params.proposition ?? {}
    const preuves = Array.isArray((prop as any).preuves_attendues) ? (prop as any).preuves_attendues : []
    if (preuves.length === 0 && !texte(params.motif)) {
      throw new ErreurUsoap('Une demande de preuve exige au moins une preuve attendue ou un motif.', 400, 'PREUVE_ATTENDUE_REQUISE')
    }
  }
  if (params.cleExterne) {
    const { data: existant } = await client
      .from('usoap_contributions')
      .select('*')
      .eq('cle_externe', params.cleExterne)
      .maybeSingle()
    if (existant) return existant as ContributionUsoap
  }
  const { data, error } = await client
    .from('usoap_contributions')
    .insert({
      cycle_id: params.cycleId || null,
      cible_type: cibleType,
      cible_id: params.cibleId || null,
      cible_libelle: texteOuNull(params.cibleLibelle, 500),
      type_demande: typeDemande,
      titre,
      motif: texteOuNull(params.motif),
      proposition: params.proposition || {},
      priorite,
      echeance: params.echeance || null,
      statut: 'ouverte',
      origine: params.origine || 'humain',
      source_reference: texteOuNull(params.sourceReference, 500),
      cle_externe: params.cleExterne || null,
      demandeur_id: params.demandeurId ?? params.acteur.userId,
      demandeur_role: params.demandeurRole ?? params.acteur.role,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .select('*')
    .single()
  if (error || !data) throw new ErreurUsoap(`Création de la contribution impossible : ${error?.message}`, 500)

  await ajouterEvenementContribution(client, {
    contributionId: data.id,
    typeEvenement: 'creation',
    acteur: params.acteur,
    apres: { statut: 'ouverte', type_demande: typeDemande, cible_type: cibleType, priorite },
    message: params.origine === 'import_oaci' ? `Import OACI — ${params.sourceReference || 'document source'}` : titre,
  })
  await journaliserAudit(client, {
    acteur: params.acteur,
    action: 'creation_contribution',
    entiteType: 'contribution',
    entiteId: data.id,
    apres: { cible_type: cibleType, cible_id: params.cibleId || null, type_demande: typeDemande, priorite, statut: 'ouverte' },
  })
  await emettreEvenement(client, {
    cycleId: params.cycleId || null,
    typeEvenement: 'contribution_creee',
    entiteType: 'contribution',
    entiteId: data.id,
    payload: { cible_type: cibleType, cible_id: params.cibleId || null, type_demande: typeDemande },
    acteur: params.acteur,
  })
  return data as ContributionUsoap
}

async function nomsUtilisateurs(client: SupabaseClient, ids: string[]): Promise<Map<string, string>> {
  const uniques = Array.from(new Set(ids.filter(Boolean)))
  if (uniques.length === 0) return new Map()
  const { data } = await client.from('utilisateurs').select('id, nom, prenom, email').in('id', uniques)
  return new Map((data ?? []).map((u: any) => [u.id, `${u.prenom || ''} ${u.nom || ''}`.trim() || u.email || u.id]))
}

export async function listerContributions(
  client: SupabaseClient,
  params?: {
    cycleId?: string | null
    statut?: string | null
    cibleType?: string | null
    typeDemande?: string | null
    priorite?: string | null
    demandeurId?: string | null
    q?: string | null
    limite?: number
    avecEvenements?: boolean
  },
) {
  let requete = client
    .from('usoap_contributions')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(Math.max(1, Math.min(200, params?.limite ?? 100)))
  if (params?.cycleId) requete = requete.eq('cycle_id', params.cycleId)
  if (params?.statut) requete = requete.eq('statut', params.statut)
  if (params?.cibleType) requete = requete.eq('cible_type', params.cibleType)
  if (params?.typeDemande) requete = requete.eq('type_demande', params.typeDemande)
  if (params?.priorite) requete = requete.eq('priorite', params.priorite)
  if (params?.demandeurId) requete = requete.eq('demandeur_id', params.demandeurId)
  const { data, error } = await requete
  if (error) throw new ErreurUsoap(`Lecture des contributions impossible : ${error.message}`, 500)
  let items = (data ?? []) as ContributionUsoap[]
  if (params?.q) {
    const q = params.q.toLowerCase()
    items = items.filter(c =>
      `${c.titre} ${c.motif || ''} ${c.cible_libelle || ''} ${c.source_reference || ''}`.toLowerCase().includes(q),
    )
  }
  if (items.length === 0) return []
  const ids = items.map(c => c.id)
  const [evenementsRes, noms] = await Promise.all([
    params?.avecEvenements === false
      ? Promise.resolve({ data: [] as EvenementContribution[] })
      : client.from('usoap_contribution_evenements').select('*').in('contribution_id', ids).order('created_at', { ascending: true }),
    nomsUtilisateurs(client, items.flatMap(c => [c.demandeur_id, c.traite_par, c.applique_par].filter(Boolean) as string[])),
  ])
  const evenements = (evenementsRes.data ?? []) as EvenementContribution[]
  return items.map(c => ({
    ...c,
    demandeur_nom: c.demandeur_id ? noms.get(c.demandeur_id) || null : null,
    traite_par_nom: c.traite_par ? noms.get(c.traite_par) || null : null,
    applique_par_nom: c.applique_par ? noms.get(c.applique_par) || null : null,
    evenements: evenements
      .filter(e => e.contribution_id === c.id)
      .map(e => ({ ...e, acteur_nom: e.acteur_id ? noms.get(e.acteur_id) || null : null })),
  }))
}

export async function obtenirContribution(client: SupabaseClient, contributionId: string) {
  const { data, error } = await client.from('usoap_contributions').select('*').eq('id', contributionId).maybeSingle()
  if (error) throw new ErreurUsoap(`Lecture de la contribution impossible : ${error.message}`, 500)
  if (!data) throw new ErreurUsoap('Contribution introuvable.', 404, 'CONTRIBUTION_INTROUVABLE')
  const { data: evenements } = await client
    .from('usoap_contribution_evenements')
    .select('*')
    .eq('contribution_id', contributionId)
    .order('created_at', { ascending: true })
  const { data: lecon } = await client
    .from('usoap_lecons_apprises')
    .select('*')
    .eq('contribution_id', contributionId)
    .maybeSingle()
  return { contribution: data as ContributionUsoap, evenements: (evenements ?? []) as EvenementContribution[], lecon: lecon ?? null }
}

export async function commenterContribution(
  client: SupabaseClient,
  params: { contributionId: string; message: string; acteur: ActeurUsoap },
) {
  exigerProducteurUsoap(params.acteur)
  const message = texte(params.message, 4000)
  if (!message) throw new ErreurUsoap('Message requis.', 400, 'MESSAGE_REQUIS')
  const { data: avant } = await client.from('usoap_contributions').select('*').eq('id', params.contributionId).maybeSingle()
  if (!avant) throw new ErreurUsoap('Contribution introuvable.', 404, 'CONTRIBUTION_INTROUVABLE')
  await ajouterEvenementContribution(client, {
    contributionId: params.contributionId,
    typeEvenement: 'commentaire',
    acteur: params.acteur,
    message,
  })
  await journaliserAudit(client, {
    acteur: params.acteur,
    action: 'commentaire_contribution',
    entiteType: 'contribution',
    entiteId: params.contributionId,
    apres: { message },
  })
  await client.from('usoap_contributions').update({ updated_at: new Date().toISOString() }).eq('id', params.contributionId)
  return { ok: true }
}

async function enregistrerLeconDepuisContribution(
  client: SupabaseClient,
  params: {
    contribution: ContributionUsoap
    leconApprise: string
    correctionAppliquee?: string | null
    regleAAssurer?: string | null
    acteur: ActeurUsoap
  },
) {
  if (!texte(params.leconApprise)) return null
  const { data: existante } = await client
    .from('usoap_lecons_apprises')
    .select('*')
    .eq('contribution_id', params.contribution.id)
    .maybeSingle()
  if (existante) return existante
  const { data, error } = await client
    .from('usoap_lecons_apprises')
    .insert({
      cycle_id: params.contribution.cycle_id,
      contribution_id: params.contribution.id,
      cible_type: params.contribution.cible_type,
      cible_id: params.contribution.cible_id,
      cible_libelle: params.contribution.cible_libelle,
      contexte: params.contribution.titre,
      erreur_constatee: params.contribution.motif,
      correction_appliquee: params.correctionAppliquee || params.contribution.note_application || params.contribution.decision_motif || null,
      regle_a_appliquer: params.regleAAssurer || texte(params.leconApprise),
      origine: params.contribution.origine === 'import_oaci' ? 'import_oaci' : params.contribution.origine === 'ia' ? 'suggestion' : 'correction_humaine',
      created_by: params.acteur.userId,
    })
    .select('*')
    .single()
  if (error) throw new ErreurUsoap(`Enregistrement de la leçon apprise impossible : ${error.message}`, 500)
  return data
}

export async function deciderContribution(
  client: SupabaseClient,
  contributionId: string,
  params: {
    decision: 'en_revue' | 'acceptee' | 'refusee' | 'cloturee'
    motif?: string | null
    leconApprise?: string | null
    acteur: ActeurUsoap
  },
) {
  exigerAdminUsoap(params.acteur)
  const decision = validerEnum(params.decision, ['en_revue', 'acceptee', 'refusee', 'cloturee'] as const, 'decision')
  const { data: avant } = await client.from('usoap_contributions').select('*').eq('id', contributionId).maybeSingle()
  if (!avant) throw new ErreurUsoap('Contribution introuvable.', 404, 'CONTRIBUTION_INTROUVABLE')
  if (['appliquee', 'cloturee'].includes(avant.statut)) {
    throw new ErreurUsoap(`Contribution déjà ${avant.statut === 'appliquee' ? 'appliquée' : 'clôturée'}.`, 409, 'CONTRIBUTION_FERMEE')
  }
  const maj: Record<string, unknown> = {
    statut: decision,
    traite_par: params.acteur.userId,
    traite_le: new Date().toISOString(),
    decision_motif: texteOuNull(params.motif),
    updated_at: new Date().toISOString(),
  }
  if (params.leconApprise !== undefined) maj.lecon_apprise = texteOuNull(params.leconApprise)
  const { data, error } = await client
    .from('usoap_contributions')
    .update(maj)
    .eq('id', contributionId)
    .select('*')
    .single()
  if (error || !data) throw new ErreurUsoap(`Décision sur la contribution impossible : ${error?.message}`, 500)
  await ajouterEvenementContribution(client, {
    contributionId,
    typeEvenement: `decision_${decision}`,
    acteur: params.acteur,
    avant: { statut: avant.statut },
    apres: { statut: decision, decision_motif: params.motif || null },
    message: params.motif || null,
  })
  await journaliserAudit(client, {
    acteur: params.acteur,
    action: `decision_contribution_${decision}`,
    entiteType: 'contribution',
    entiteId: contributionId,
    avant: { statut: avant.statut },
    apres: { statut: decision, decision_motif: params.motif || null, lecon_apprise: params.leconApprise || null },
    motif: params.motif || null,
  })
  await emettreEvenement(client, {
    cycleId: avant.cycle_id,
    typeEvenement: `contribution_${decision}`,
    entiteType: 'contribution',
    entiteId: contributionId,
    payload: { cible_type: avant.cible_type, cible_id: avant.cible_id, decision },
    acteur: params.acteur,
  })
  if (params.leconApprise && (decision === 'acceptee' || decision === 'cloturee')) {
    await enregistrerLeconDepuisContribution(client, {
      contribution: data as ContributionUsoap,
      leconApprise: params.leconApprise,
      acteur: params.acteur,
    })
  }
  return data as ContributionUsoap
}

export async function appliquerContribution(
  client: SupabaseClient,
  contributionId: string,
  params: {
    noteApplication?: string | null
    leconApprise?: string | null
    correctionAppliquee?: string | null
    regleAAssurer?: string | null
    acteur: ActeurUsoap
  },
) {
  exigerProducteurUsoap(params.acteur)
  const { data: avant } = await client.from('usoap_contributions').select('*').eq('id', contributionId).maybeSingle()
  if (!avant) throw new ErreurUsoap('Contribution introuvable.', 404, 'CONTRIBUTION_INTROUVABLE')
  if (params.acteur.role !== 'admin' && avant.demandeur_id !== params.acteur.userId) {
    throw new ErreurUsoap('Seul l’administrateur ou le demandeur peut marquer cette contribution comme appliquée.', 403, 'APPLICATION_NON_AUTORISEE')
  }
  if (['refusee', 'appliquee', 'cloturee'].includes(avant.statut)) {
    throw new ErreurUsoap(`Cette contribution ne peut pas être appliquée (statut : ${avant.statut}).`, 409, 'STATUT_INCOMPATIBLE')
  }
  const lecon = texteOuNull(params.leconApprise) ?? avant.lecon_apprise ?? null
  const { data, error } = await client
    .from('usoap_contributions')
    .update({
      statut: 'appliquee',
      applique_par: params.acteur.userId,
      applique_le: new Date().toISOString(),
      note_application: texteOuNull(params.noteApplication),
      lecon_apprise: lecon,
      updated_at: new Date().toISOString(),
    })
    .eq('id', contributionId)
    .select('*')
    .single()
  if (error || !data) throw new ErreurUsoap(`Application de la contribution impossible : ${error?.message}`, 500)
  await ajouterEvenementContribution(client, {
    contributionId,
    typeEvenement: 'application',
    acteur: params.acteur,
    avant: { statut: avant.statut },
    apres: { statut: 'appliquee', note_application: params.noteApplication || null },
    message: params.noteApplication || null,
  })
  await journaliserAudit(client, {
    acteur: params.acteur,
    action: 'application_contribution',
    entiteType: 'contribution',
    entiteId: contributionId,
    avant: { statut: avant.statut },
    apres: { statut: 'appliquee', note_application: params.noteApplication || null, lecon_apprise: lecon },
  })
  await emettreEvenement(client, {
    cycleId: avant.cycle_id,
    typeEvenement: 'contribution_appliquee',
    entiteType: 'contribution',
    entiteId: contributionId,
    payload: { cible_type: avant.cible_type, cible_id: avant.cible_id },
    acteur: params.acteur,
  })
  if (lecon) {
    await enregistrerLeconDepuisContribution(client, {
      contribution: data as ContributionUsoap,
      leconApprise: lecon,
      correctionAppliquee: params.correctionAppliquee || params.noteApplication || null,
      regleAAssurer: params.regleAAssurer || null,
      acteur: params.acteur,
    })
  }
  return data as ContributionUsoap
}

export async function listerLecons(
  client: SupabaseClient,
  params?: { cycleId?: string | null; limite?: number },
) {
  let q = client
    .from('usoap_lecons_apprises')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(Math.max(1, Math.min(200, params?.limite ?? 100)))
  if (params?.cycleId) q = q.eq('cycle_id', params.cycleId)
  const { data, error } = await q
  if (error) throw new ErreurUsoap(`Lecture des leçons apprises impossible : ${error.message}`, 500)
  return data ?? []
}
