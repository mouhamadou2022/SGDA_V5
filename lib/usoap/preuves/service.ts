// lib/usoap/preuves/service.ts
// Preuves localisées et dossier de preuves par PQ (matrice 10 rubriques).
// Une preuve est réutilisable sur plusieurs PQ sans copie de document.

import type { SupabaseClient } from '@supabase/supabase-js'
import { journaliserAudit, emettreEvenement } from '@/lib/usoap/audit'
import { ErreurUsoap, type ActeurUsoap, type PreuveUsoap } from '@/lib/usoap/types'

export async function listerRubriques(client: SupabaseClient) {
  const { data, error } = await client.from('usoap_rubriques').select('*').eq('actif', true).order('ordre', { ascending: true })
  if (error) throw new ErreurUsoap(`Lecture des rubriques impossible : ${error.message}`, 500)
  return data ?? []
}

async function resoudreRubrique(client: SupabaseClient, params: { rubriqueId?: string | null; rubriqueCode?: string | null }) {
  if (params.rubriqueId) {
    const { data } = await client.from('usoap_rubriques').select('id, code').eq('id', params.rubriqueId).maybeSingle()
    if (data) return data
  }
  if (params.rubriqueCode) {
    const { data } = await client.from('usoap_rubriques').select('id, code').eq('code', params.rubriqueCode).maybeSingle()
    if (data) return data
  }
  const { data } = await client.from('usoap_rubriques').select('id, code').eq('code', 'R1').maybeSingle()
  if (!data) throw new ErreurUsoap('Rubrique de preuve introuvable.', 404, 'RUBRIQUE_INTROUVABLE')
  return data
}

export async function listerPreuves(
  client: SupabaseClient,
  params?: { pqId?: string | null; documentId?: string | null; etat?: string | null; nature?: string | null; limite?: number },
) {
  let requete = client.from('usoap_preuves').select('*').is('deleted_at', null).order('created_at', { ascending: false })
  if (params?.documentId) requete = requete.eq('document_id', params.documentId)
  if (params?.etat) requete = requete.eq('etat_validation', params.etat)
  if (params?.nature) requete = requete.eq('nature', params.nature)
  if (params?.limite) requete = requete.limit(params.limite)
  const { data, error } = await requete
  if (error) throw new ErreurUsoap(`Lecture des preuves impossible : ${error.message}`, 500)
  let preuves = (data ?? []) as PreuveUsoap[]
  if (params?.pqId) {
    const { data: liens } = await client
      .from('usoap_pq_preuves')
      .select('preuve_id')
      .eq('pq_id', params.pqId)
      .eq('statut_lien', 'actif')
    const ids = new Set((liens ?? []).map(l => l.preuve_id))
    preuves = preuves.filter(p => ids.has(p.id))
  }
  if (preuves.length === 0) return []
  const docIds = Array.from(new Set(preuves.map(p => p.document_id).filter(Boolean)))
  const { data: docs } = docIds.length > 0
    ? await client.from('usoap_documents').select('id, titre, type_document, reference, emetteur, statut_cycle_vie').in('id', docIds)
    : { data: [] }
  const preuveIds = preuves.map(p => p.id)
  const { data: liens } = await client
    .from('usoap_pq_preuves')
    .select('*, rubrique:usoap_rubriques(id, code, libelle)')
    .in('preuve_id', preuveIds)
    .eq('statut_lien', 'actif')
  return preuves.map(p => ({
    ...p,
    document: (docs ?? []).find(d => d.id === p.document_id) || null,
    liens: (liens ?? []).filter(l => l.preuve_id === p.id),
  }))
}

export async function creerPreuve(
  client: SupabaseClient,
  params: {
    documentId?: string | null
    versionId?: string | null
    extractionId?: string | null
    chunkPk?: string | null
    localisationTexte?: string | null
    localisationJsonb?: Record<string, unknown>
    extraitTexte?: string | null
    datePreuve?: string | null
    nature?: string
    pertinence?: string
    sourceCreation?: 'humain' | 'import' | 'ia_suggestion'
    pqId?: string | null
    rubriqueId?: string | null
    rubriqueCode?: string | null
    role?: 'preuve_principale' | 'preuve_complementaire'
    commentaire?: string | null
    acteur: ActeurUsoap
  },
) {
  const { data: preuve, error } = await client
    .from('usoap_preuves')
    .insert({
      document_id: params.documentId || null,
      version_id: params.versionId || null,
      extraction_id: params.extractionId || null,
      chunk_pk: params.chunkPk || null,
      localisation_texte: params.localisationTexte || null,
      localisation_jsonb: params.localisationJsonb || {},
      extrait_texte: params.extraitTexte || null,
      date_preuve: params.datePreuve || new Date().toISOString().slice(0, 10),
      nature: params.nature || 'documentaire',
      pertinence: params.pertinence || 'directe',
      etat_validation: params.sourceCreation === 'ia_suggestion' ? 'proposee_ia' : 'brouillon',
      source_creation: params.sourceCreation || 'humain',
      created_by: params.acteur.userId,
    })
    .select('*')
    .single()
  if (error || !preuve) throw new ErreurUsoap(`Création de la preuve impossible : ${error?.message}`, 500)

  let lien = null
  if (params.pqId) {
    const rubrique = await resoudreRubrique(client, { rubriqueId: params.rubriqueId, rubriqueCode: params.rubriqueCode })
    lien = await lierPreuveAqPq(client, {
      pqId: params.pqId,
      preuveId: preuve.id,
      rubriqueId: rubrique.id,
      role: params.role || 'preuve_principale',
      commentaire: params.commentaire || null,
      acteur: params.acteur,
    })
  }
  await journaliserAudit(client, {
    acteur: params.acteur,
    action: 'creation_preuve',
    entiteType: 'preuve',
    entiteId: preuve.id,
    apres: { nature: preuve.nature, pertinence: preuve.pertinence, pq_id: params.pqId || null },
  })
  await emettreEvenement(client, {
    typeEvenement: 'preuve_creee',
    entiteType: 'preuve',
    entiteId: preuve.id,
    payload: { document_id: params.documentId || null, pq_id: params.pqId || null },
    acteur: params.acteur,
  })
  return { ...preuve, lien }
}

export async function lierPreuveAqPq(
  client: SupabaseClient,
  params: {
    pqId: string
    preuveId: string
    rubriqueId: string
    role?: 'preuve_principale' | 'preuve_complementaire'
    commentaire?: string | null
    acteur: ActeurUsoap
  },
) {
  const { data: existant } = await client
    .from('usoap_pq_preuves')
    .select('*')
    .eq('pq_id', params.pqId)
    .eq('preuve_id', params.preuveId)
    .eq('rubrique_id', params.rubriqueId)
    .maybeSingle()
  if (existant) {
    const { data, error } = await client
      .from('usoap_pq_preuves')
      .update({
        statut_lien: 'actif',
        role: params.role || existant.role,
        commentaire: params.commentaire ?? existant.commentaire,
        retire_par: null,
        retire_le: null,
        ajoute_par: params.acteur.userId,
        ajoute_le: new Date().toISOString(),
      })
      .eq('id', existant.id)
      .select('*')
      .single()
    if (error) throw new ErreurUsoap(`Liaison preuve/PQ impossible : ${error.message}`, 500)
    return data
  }
  const { data, error } = await client
    .from('usoap_pq_preuves')
    .insert({
      pq_id: params.pqId,
      preuve_id: params.preuveId,
      rubrique_id: params.rubriqueId,
      role: params.role || 'preuve_principale',
      commentaire: params.commentaire || null,
      ajoute_par: params.acteur.userId,
    })
    .select('*')
    .single()
  if (error) throw new ErreurUsoap(`Liaison preuve/PQ impossible : ${error.message}`, 500)
  await journaliserAudit(client, {
    acteur: params.acteur,
    action: 'liaison_preuve_pq',
    entiteType: 'preuve',
    entiteId: params.preuveId,
    apres: { pq_id: params.pqId, rubrique_id: params.rubriqueId },
  })
  return data
}

export async function retirerLienPreuve(
  client: SupabaseClient,
  lienId: string,
  acteur: ActeurUsoap,
) {
  const { data, error } = await client
    .from('usoap_pq_preuves')
    .update({ statut_lien: 'retire', retire_par: acteur.userId, retire_le: new Date().toISOString() })
    .eq('id', lienId)
    .select('*')
    .single()
  if (error) throw new ErreurUsoap(`Retrait du lien impossible : ${error.message}`, 500)
  await journaliserAudit(client, {
    acteur,
    action: 'retrait_lien_preuve',
    entiteType: 'pq_preuve',
    entiteId: lienId,
    apres: { statut_lien: 'retire' },
  })
  await emettreEvenement(client, {
    typeEvenement: 'preuve_retiree',
    entiteType: 'pq_preuve',
    entiteId: lienId,
    payload: { pq_id: data.pq_id, preuve_id: data.preuve_id },
    acteur,
  })
  return data
}

export async function validerPreuve(
  client: SupabaseClient,
  params: {
    preuveId: string
    decision: 'validee' | 'rejetee' | 'en_attente' | 'brouillon' | 'obsolete'
    motif?: string | null
    acteur: ActeurUsoap
  },
) {
  const { data: avant } = await client.from('usoap_preuves').select('*').eq('id', params.preuveId).maybeSingle()
  if (!avant) throw new ErreurUsoap('Preuve introuvable.', 404, 'PREUVE_INTROUVABLE')
  const { data, error } = await client
    .from('usoap_preuves')
    .update({
      etat_validation: params.decision,
      valide_par: params.decision === 'validee' || params.decision === 'rejetee' ? params.acteur.userId : null,
      valide_le: params.decision === 'validee' || params.decision === 'rejetee' ? new Date().toISOString() : null,
      motif_validation: params.motif || null,
      obsolete_le: params.decision === 'obsolete' ? new Date().toISOString() : null,
    })
    .eq('id', params.preuveId)
    .select('*')
    .single()
  if (error) throw new ErreurUsoap(`Validation de la preuve impossible : ${error.message}`, 500)
  await journaliserAudit(client, {
    acteur: params.acteur,
    action: 'validation_preuve',
    entiteType: 'preuve',
    entiteId: params.preuveId,
    avant: { etat_validation: avant.etat_validation },
    apres: { etat_validation: params.decision, motif: params.motif || null },
  })
  await emettreEvenement(client, {
    typeEvenement: params.decision === 'validee' ? 'preuve_validee' : 'preuve_maj',
    entiteType: 'preuve',
    entiteId: params.preuveId,
    payload: { etat_validation: params.decision },
    acteur: params.acteur,
  })
  return data as PreuveUsoap
}

export async function dossierPq(
  client: SupabaseClient,
  pqId: string,
  options?: { editionId?: string | null },
) {
  const { data: pq } = await client.from('usoap_pq').select('*').eq('id', pqId).maybeSingle()
  if (!pq) throw new ErreurUsoap('PQ introuvable.', 404, 'PQ_INTROUVABLE')
  let reqVersion = client.from('usoap_pq_versions').select('*').eq('pq_id', pqId).order('created_at', { ascending: false }).limit(1)
  if (options?.editionId) reqVersion = reqVersion.eq('edition_id', options.editionId)
  const { data: versions } = await reqVersion
  const version = versions?.[0] || null
  const { data: rubriques } = await client.from('usoap_rubriques').select('*').eq('actif', true).order('ordre')
  const { data: liens } = await client
    .from('usoap_pq_preuves')
    .select('*')
    .eq('pq_id', pqId)
    .eq('statut_lien', 'actif')
  const preuveIds = Array.from(new Set((liens ?? []).map(l => l.preuve_id)))
  const { data: preuves } = preuveIds.length > 0
    ? await client.from('usoap_preuves').select('*').in('id', preuveIds).is('deleted_at', null)
    : { data: [] }
  const docIds = Array.from(new Set((preuves ?? []).map(p => p.document_id).filter(Boolean)))
  const { data: docs } = docIds.length > 0
    ? await client.from('usoap_documents').select('id, titre, reference, type_document, statut_cycle_vie').in('id', docIds)
    : { data: [] }

  const rubriquesDetail = (rubriques ?? []).map(r => {
    const liensRubrique = (liens ?? []).filter(l => l.rubrique_id === r.id)
    const preuvesRubrique = liensRubrique.map(l => {
      const preuve = (preuves ?? []).find(p => p.id === l.preuve_id)
      if (!preuve) return null
      return {
        ...preuve,
        lien_id: l.id,
        role: l.role,
        commentaire_lien: l.commentaire,
        document: (docs ?? []).find(d => d.id === preuve.document_id) || null,
      }
    }).filter(Boolean)
    return {
      ...r,
      preuves: preuvesRubrique,
      nb_preuves: preuvesRubrique.length,
      nb_preuves_validees: preuvesRubrique.filter((p: any) => p.etat_validation === 'validee').length,
    }
  })
  const totalRubriques = rubriquesDetail.length
  const rubriquesCouvertes = rubriquesDetail.filter(r => r.nb_preuves_validees > 0).length
  return {
    pq: { ...pq, version },
    rubriques: rubriquesDetail,
    couverture: {
      rubriques_couvertes: rubriquesCouvertes,
      total_rubriques: totalRubriques,
      taux: totalRubriques > 0 ? Math.round((rubriquesCouvertes / totalRubriques) * 100) : null,
      preuves_validees: (preuves ?? []).filter(p => p.etat_validation === 'validee').length,
      preuves_en_attente: (preuves ?? []).filter(p => ['en_attente', 'brouillon', 'proposee_ia'].includes(p.etat_validation)).length,
    },
  }
}
