// lib/usoap/jobs/queue.ts
// File de jobs persistante (table usoap_jobs, verrouillage atomique SQL
// fn_usoap_claim_jobs / FOR UPDATE SKIP LOCKED, reprise des baux expirés).

import type { SupabaseClient } from '@supabase/supabase-js'
import { ErreurUsoap, type ActeurUsoap } from '@/lib/usoap/types'
import { genererExport } from '@/lib/usoap/exports/service'
import { recalculerEtStockerEi } from '@/lib/usoap/ei/service'
import { evaluerAlertes } from '@/lib/usoap/alertes/service'
import { extraireDocument } from '@/lib/usoap/documents/service'
import { comparerEditions, importerReferentiel } from '@/lib/usoap/referentiel/service'
import { simulerMission } from '@/lib/usoap/preparations/service'
import { creerSuggestion } from '@/lib/usoap/assistant/service'

export const TYPES_JOBS = [
  'import_referentiel', 'comparer_referentiel', 'analyser_impact_referentiel',
  'extraire_document', 'indexer_document', 'analyser_impact_document',
  'suggestion_ia', 'simulation_auditeur', 'export_dossier',
  'recalcul_ei', 'controle_alertes',
] as const

export async function creerJob(
  client: SupabaseClient,
  params: {
    typeJob: (typeof TYPES_JOBS)[number]
    payload?: Record<string, unknown>
    dedupeKey?: string | null
    priorite?: number
    maxTentatives?: number
    creePar?: string | null
  },
) {
  if (params.dedupeKey) {
    const { data: existant } = await client
      .from('usoap_jobs')
      .select('*')
      .eq('dedupe_key', params.dedupeKey)
      .in('statut', ['en_attente', 'en_cours'])
      .maybeSingle()
    if (existant) return { job: existant, dedupe: true }
  }
  const { data, error } = await client
    .from('usoap_jobs')
    .insert({
      type_job: params.typeJob,
      statut: 'en_attente',
      priorite: params.priorite ?? 5,
      dedupe_key: params.dedupeKey || null,
      payload: params.payload ?? {},
      max_tentatives: params.maxTentatives ?? 3,
      cree_par: params.creePar || null,
    })
    .select('*')
    .single()
  if (error) {
    if (String(error.message).includes('idx_usoap_jobs_dedupe_actif') || String(error.code) === '23505') {
      const { data: existant } = await client
        .from('usoap_jobs')
        .select('*')
        .eq('dedupe_key', params.dedupeKey)
        .in('statut', ['en_attente', 'en_cours'])
        .maybeSingle()
      if (existant) return { job: existant, dedupe: true }
    }
    throw new ErreurUsoap(`Création du job impossible : ${error.message}`, 500)
  }
  return { job: data, dedupe: false }
}

export async function listerJobs(client: SupabaseClient, params?: { statut?: string | null; type?: string | null; limite?: number }) {
  let q = client.from('usoap_jobs').select('*').order('created_at', { ascending: false }).limit(Math.max(1, Math.min(200, params?.limite ?? 50)))
  if (params?.statut) q = q.eq('statut', params.statut)
  if (params?.type) q = q.eq('type_job', params.type)
  const { data, error } = await q
  if (error) throw new ErreurUsoap(`Lecture des jobs impossible : ${error.message}`, 500)
  return data ?? []
}

export async function relancerJob(client: SupabaseClient, jobId: string, acteur?: ActeurUsoap | null) {
  const { data: avant } = await client.from('usoap_jobs').select('*').eq('id', jobId).maybeSingle()
  if (!avant) throw new ErreurUsoap('Job introuvable.', 404, 'JOB_INTROUVABLE')
  if (['en_cours'].includes(avant.statut)) {
    throw new ErreurUsoap('Job déjà en cours d\'exécution.', 409, 'JOB_EN_COURS')
  }
  const { data, error } = await client
    .from('usoap_jobs')
    .update({
      statut: 'en_attente',
      tentatives: 0,
      progression: 0,
      erreur: null,
      verrou_par: null,
      verrou_le: null,
      demarre_le: null,
      termine_le: null,
    })
    .eq('id', jobId)
    .select('*')
    .single()
  if (error) throw new ErreurUsoap(`Relance du job impossible : ${error.message}`, 500)
  void acteur
  return data
}

function acteurDuJob(job: any): ActeurUsoap {
  return { userId: job.cree_par || '00000000-0000-0000-0000-000000000000', role: 'systeme' }
}

export async function executerJob(client: SupabaseClient, job: any) {
  const payload = (job.payload ?? {}) as Record<string, any>
  const acteur = acteurDuJob(job)
  try {
    let resultat: unknown = { ok: true }
    switch (job.type_job) {
      case 'export_dossier': {
        if (!payload.export_id) throw new ErreurUsoap('payload.export_id requis.', 400, 'PAYLOAD_INVALIDE')
        resultat = await genererExport(client, { exportId: payload.export_id, acteur })
        break
      }
      case 'recalcul_ei': {
        if (!payload.cycle_id || !payload.edition_id) {
          throw new ErreurUsoap('payload.cycle_id et payload.edition_id requis.', 400, 'PAYLOAD_INVALIDE')
        }
        resultat = await recalculerEtStockerEi(client, {
          cycleId: payload.cycle_id,
          editionId: payload.edition_id,
          missionId: payload.mission_id || null,
          type: payload.type || 'tous',
          declencheur: 'recalcul_manuel',
          acteur,
        })
        break
      }
      case 'controle_alertes': {
        resultat = await evaluerAlertes(client, { cycleId: payload.cycle_id || null, acteur })
        break
      }
      case 'extraire_document':
      case 'indexer_document': {
        if (!payload.document_id) throw new ErreurUsoap('payload.document_id requis.', 400, 'PAYLOAD_INVALIDE')
        resultat = await extraireDocument(client, { documentId: payload.document_id, versionId: payload.version_id || null, acteur })
        break
      }
      case 'comparer_referentiel':
      case 'analyser_impact_referentiel': {
        if (!payload.source_id || !payload.cible_id) {
          throw new ErreurUsoap('payload.source_id et payload.cible_id requis.', 400, 'PAYLOAD_INVALIDE')
        }
        resultat = await comparerEditions(client, {
          sourceId: payload.source_id,
          cibleId: payload.cible_id,
          enregistrer: payload.enregistrer !== false,
          acteur,
        })
        break
      }
      case 'import_referentiel': {
        if (!payload.contenu_base64) throw new ErreurUsoap('payload.contenu_base64 requis.', 400, 'PAYLOAD_INVALIDE')
        resultat = await importerReferentiel(client, {
          buffer: new Uint8Array(Buffer.from(String(payload.contenu_base64), 'base64')),
          fichierNom: payload.fichier_nom || 'referentiel.docx',
          editionId: payload.edition_id || null,
          codeEdition: payload.code_edition || null,
          revision: payload.revision || null,
          libelle: payload.libelle || null,
          dateEdition: payload.date_edition || null,
          acteur,
        })
        break
      }
      case 'simulation_auditeur': {
        if (!payload.preparation_id) throw new ErreurUsoap('payload.preparation_id requis.', 400, 'PAYLOAD_INVALIDE')
        resultat = await simulerMission(client, {
          preparationId: payload.preparation_id,
          modele: payload.modele || null,
          acteur,
        })
        break
      }
      case 'suggestion_ia': {
        resultat = await creerSuggestion(client, {
          cibleType: payload.cible_type || 'evaluation',
          cibleId: payload.cible_id || null,
          typeSuggestion: payload.type_suggestion || 'synthese',
          contenu: payload.contenu || {},
          sources: payload.sources || [],
          tache: payload.tache || 'usoap_assistant',
          acteur,
        })
        break
      }
      case 'analyser_impact_document': {
        const { data: doc } = await client.from('usoap_documents').select('id, titre').eq('id', payload.document_id).maybeSingle()
        if (!doc) throw new ErreurUsoap('Document introuvable pour l\'analyse d\'impact.', 404, 'DOCUMENT_INTROUVABLE')
        const { data: preuves } = await client.from('usoap_preuves').select('id, etat_validation').eq('document_id', doc.id)
        const nonValidees = (preuves ?? []).filter(p => p.etat_validation !== 'validee')
        resultat = { document_id: doc.id, preuves_liees: (preuves ?? []).length, preuves_non_validees: nonValidees.length, mode: 'deterministe' }
        break
      }
      default:
        throw new ErreurUsoap(`Type de job inconnu : ${job.type_job}`, 400, 'TYPE_JOB_INCONNU')
    }
    const { data } = await client
      .from('usoap_jobs')
      .update({
        statut: 'termine',
        progression: 100,
        etape: 'termine',
        resultat: resultat && typeof resultat === 'object' ? resultat : { valeur: resultat },
        erreur: null,
        verrou_par: null,
        verrou_le: null,
        termine_le: new Date().toISOString(),
      })
      .eq('id', job.id)
      .select('*')
      .single()
    return { ok: true, job: data }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Erreur inconnue'
    const tentatives = Number(job.tentatives || 0)
    const max = Number(job.max_tentatives || 3)
    const echecDefinitif = tentatives >= max
    const { data } = await client
      .from('usoap_jobs')
      .update({
        statut: echecDefinitif ? 'echec' : 'en_attente',
        erreur: message,
        verrou_par: null,
        verrou_le: null,
        ...(echecDefinitif ? { termine_le: new Date().toISOString() } : {}),
      })
      .eq('id', job.id)
      .select('*')
      .single()
    return { ok: false, job: data, erreur: message }
  }
}

export async function traiterFileJobs(
  client: SupabaseClient,
  params?: { type?: string | null; limite?: number; bailMinutes?: number },
) {
  let requeue = 0
  try {
    const { data } = await client.rpc('fn_usoap_requeue_baux_expires', { p_bail_minutes: params?.bailMinutes ?? 15 })
    requeue = typeof data === 'number' ? data : Number(data ?? 0) || 0
  } catch {
    requeue = 0
  }
  const { data: jobs, error } = await client.rpc('fn_usoap_claim_jobs', {
    p_type: params?.type ?? null,
    p_limit: Math.max(1, Math.min(50, params?.limite ?? 5)),
  })
  if (error) throw new ErreurUsoap(`Réservation des jobs impossible : ${error.message}`, 500)
  const liste = (Array.isArray(jobs) ? jobs : jobs ? [jobs] : []) as any[]
  const resultats: Array<{ id: string; type_job: string; ok: boolean; erreur?: string }> = []
  for (const job of liste) {
    const r = await executerJob(client, job)
    resultats.push({ id: job.id, type_job: job.type_job, ok: r.ok, ...(r.ok ? {} : { erreur: r.erreur }) })
  }
  return { requeue_baux_expires: requeue, nb_traites: resultats.length, resultats }
}
