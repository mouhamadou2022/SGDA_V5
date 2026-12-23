// lib/usoap/assistant/service.ts
// Assistant USOAP AGA sourcé et optionnel. En l'absence de LLM disponible, le
// moteur déterministe répond exclusivement à partir de sources réelles
// (référentiel PQ, chunks documentaires, preuves) et refuse explicitement sans
// source. Aucune suggestion n'est jamais appliquée automatiquement.

import type { SupabaseClient } from '@supabase/supabase-js'
import { journaliserAudit } from '@/lib/usoap/audit'
import { rechercherChunks, motsRecherche } from '@/lib/usoap/documents/service'
import { ErreurUsoap, type ActeurUsoap } from '@/lib/usoap/types'

function nettoyerRecherche(q: string): string {
  return q.replace(/[%_,()]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120)
}

function extrait(texte: string, max = 260): string {
  const t = texte.replace(/\s+/g, ' ').trim()
  return t.length > max ? `${t.slice(0, max)}…` : t
}

export async function rechercherSources(
  client: SupabaseClient,
  params: { q: string; limite?: number },
) {
  const q = nettoyerRecherche(params.q)
  const limite = Math.max(1, Math.min(20, params.limite || 8))
  if (!q) return { chunks: [], pq: [], lecons: [], preuves: [] }

  const chunks = await rechercherChunks(client, { requete: q, limite }).catch(() => [])
  const mots = motsRecherche(q)
  const termes = mots.length > 0 ? mots : [q]
  const orIlike = (champs: string[]) => {
    const clauses: string[] = []
    for (const mot of termes.slice(0, 6)) {
      const propre = mot.replace(/[%_,()]/g, '')
      if (!propre) continue
      for (const champ of champs) clauses.push(`${champ}.ilike.%${propre}%`)
    }
    return clauses.join(',')
  }

  let preuves: any[] = []
  try {
    const filtre = orIlike(['extrait_texte', 'localisation_texte'])
    let requete = client
      .from('usoap_preuves')
      .select('id, document_id, extrait_texte, localisation_texte, nature, etat_validation, date_preuve, document:usoap_documents(titre, reference)')
      .is('deleted_at', null)
      .limit(limite)
    if (filtre) requete = requete.or(filtre)
    const { data } = await requete
    preuves = data ?? []
  } catch { preuves = [] }

  let lecons: any[] = []
  try {
    const filtre = orIlike(['contexte', 'erreur_constatee', 'correction_appliquee', 'regle_a_appliquer', 'cible_libelle'])
    let requete = client
      .from('usoap_lecons_apprises')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(limite)
    if (filtre) requete = requete.or(filtre)
    const { data } = await requete
    lecons = data ?? []
  } catch { lecons = [] }

  const { data: active } = await client.from('usoap_editions').select('id').eq('statut', 'active').maybeSingle()
  let pq: any[] = []
  if (active?.id) {
    const filtre = orIlike(['numero_affiche', 'question_texte', 'directives_texte'])
    let requete = client
      .from('usoap_pq_versions')
      .select('id, pq_id, numero_affiche, question_texte, directives_texte, ec_code, ppq, references_oaci, edition_id')
      .eq('edition_id', active.id)
      .eq('statut_ligne', 'active')
      .limit(limite)
    if (filtre) requete = requete.or(filtre)
    const { data } = await requete
    pq = data ?? []
  }
  return { chunks, pq, lecons, preuves }
}

export interface ReponseAssistant {
  mode: 'deterministe'
  reponse: string
  sources: Array<Record<string, unknown>>
  refuse: boolean
  avertissement: string
}

export async function repondreAssistant(
  client: SupabaseClient,
  params: { question: string; acteur?: ActeurUsoap | null; cycleId?: string | null },
): Promise<ReponseAssistant> {
  const question = params.question.trim()
  if (!question) throw new ErreurUsoap('Question requise.', 400, 'QUESTION_REQUISE')
  const avertissement = 'Réponse produite par le moteur déterministe local à partir des sources citées. Aucune décision ni écriture automatique.'
  const { chunks, pq, lecons, preuves } = await rechercherSources(client, { q: question, limite: 6 })

  if (chunks.length === 0 && pq.length === 0 && lecons.length === 0 && preuves.length === 0) {
    const reponse: ReponseAssistant = {
      mode: 'deterministe',
      reponse: 'Aucune source documentaire ou PQ du référentiel ne permet de répondre à cette question. Ajoutez les documents ou précisez la question.',
      sources: [],
      refuse: true,
      avertissement,
    }
    await journaliserAudit(client, {
      acteur: params.acteur ?? null,
      action: 'assistant_usoap_refus',
      entiteType: 'assistant',
      entiteId: null,
      apres: { question: question.slice(0, 300), nb_sources: 0 },
    })
    return reponse
  }

  const sources: Array<Record<string, unknown>> = []
  const blocs: string[] = []

  if (lecons.length > 0) {
    const lignes: string[] = []
    for (const l of lecons as any[]) {
      const ref = `S${sources.length + 1}`
      sources.push({
        ref,
        type: 'lecon',
        id: l.id,
        cible_type: l.cible_type,
        cible_id: l.cible_id,
        cible_libelle: l.cible_libelle,
        extrait: extrait(l.regle_a_appliquer || l.correction_appliquee || l.contexte || ''),
      })
      lignes.push(`- [${ref}] ${l.cible_libelle || l.contexte || 'Leçon apprise'} : ${extrait(l.regle_a_appliquer || l.correction_appliquee || l.erreur_constatee || '', 220)}`)
    }
    blocs.push(`Leçons apprises AERORISQ (corrections validées) :\n${lignes.join('\n')}`)
  }

  if (preuves.length > 0) {
    const lignes: string[] = []
    for (const p of preuves as any[]) {
      const ref = `S${sources.length + 1}`
      const docTitre = Array.isArray(p.document) ? p.document[0]?.titre : p.document?.titre
      sources.push({
        ref,
        type: 'preuve',
        id: p.id,
        document_id: p.document_id,
        document: docTitre || null,
        localisation: p.localisation_texte || null,
        etat_validation: p.etat_validation,
        extrait: extrait(p.extrait_texte || p.localisation_texte || ''),
      })
      lignes.push(`- [${ref}] ${docTitre || 'Preuve'}${p.localisation_texte ? ` (${p.localisation_texte})` : ''} [${p.etat_validation}] : ${extrait(p.extrait_texte || p.localisation_texte || '', 220)}`)
    }
    blocs.push(`Preuves importées / référencées AERORISQ :\n${lignes.join('\n')}`)
  }

  if (pq.length > 0) {
    const lignes: string[] = []
    for (const p of pq) {
      const ref = `S${sources.length + 1}`
      sources.push({
        ref,
        type: 'pq',
        id: p.id,
        pq_id: p.pq_id,
        numero: p.numero_affiche,
        ec_code: p.ec_code,
        edition_id: p.edition_id,
        extrait: extrait(p.question_texte),
      })
      lignes.push(`- [${ref}] PQ ${p.numero_affiche} (${p.ec_code}${p.ppq ? ', PPQ' : ''}) : ${extrait(p.directives_texte || p.question_texte, 220)}`)
    }
    blocs.push(`PQ du référentiel AGA correspondantes :\n${lignes.join('\n')}`)
  }

  if (chunks.length > 0) {
    const lignes: string[] = []
    for (const c of chunks as any[]) {
      const ref = `S${sources.length + 1}`
      sources.push({
        ref,
        type: 'chunk',
        id: c.id,
        document_id: c.document_id,
        version_id: c.version_id,
        page: c.page,
        chunk_id: c.chunk_id,
        document: c.document?.titre ?? null,
        extrait: extrait(c.texte),
      })
      lignes.push(`- [${ref}] ${c.document?.titre || 'Document'}${c.page ? ` (p. ${c.page})` : ''} : ${extrait(c.texte, 240)}`)
    }
    blocs.push(`Extraits documentaires :\n${lignes.join('\n')}`)
  }

  const reponse = `Synthèse sourcée (${sources.length} source(s)) :\n\n${blocs.join('\n\n')}\n\nRéponse fondée uniquement sur les sources citées ci-dessus ; vérifiez les extraits avant toute décision.`
  const resultat: ReponseAssistant = {
    mode: 'deterministe',
    reponse,
    sources,
    refuse: false,
    avertissement,
  }
  await journaliserAudit(client, {
    acteur: params.acteur ?? null,
    action: 'assistant_usoap',
    entiteType: 'assistant',
    entiteId: null,
    apres: { question: question.slice(0, 300), nb_sources: sources.length, mode: 'deterministe' },
  })
  return resultat
}

export async function listerSuggestions(client: SupabaseClient, params?: { statut?: string | null; limite?: number }) {
  let q = client.from('usoap_suggestions_ia').select('*').order('created_at', { ascending: false }).limit(params?.limite ?? 50)
  if (params?.statut) q = q.eq('statut', params.statut)
  const { data, error } = await q
  if (error) throw new ErreurUsoap(`Lecture des suggestions impossible : ${error.message}`, 500)
  return data ?? []
}

export async function creerSuggestion(
  client: SupabaseClient,
  params: {
    cibleType: 'preuve' | 'evaluation' | 'lien_pq' | 'impact' | 'pac' | 'simulation'
    cibleId?: string | null
    typeSuggestion: string
    contenu: Record<string, unknown>
    sources: unknown[]
    acteur: ActeurUsoap
    tache?: string
  },
) {
  if (!params.sources || params.sources.length === 0) {
    throw new ErreurUsoap('Une suggestion sourcée exige au moins une source citée.', 400, 'SOURCE_REQUISE')
  }
  const { data, error } = await client
    .from('usoap_suggestions_ia')
    .insert({
      cible_type: params.cibleType,
      cible_id: params.cibleId || null,
      type_suggestion: params.typeSuggestion,
      contenu: params.contenu,
      sources: params.sources,
      modele: 'deterministe',
      tache: params.tache || 'usoap_assistant',
      statut: 'proposee',
    })
    .select('*')
    .single()
  if (error) throw new ErreurUsoap(`Création de la suggestion impossible : ${error.message}`, 500)
  await journaliserAudit(client, {
    acteur: params.acteur,
    action: 'creation_suggestion_ia',
    entiteType: 'suggestion',
    entiteId: data.id,
    apres: { cible_type: params.cibleType, type_suggestion: params.typeSuggestion, statut: 'proposee' },
  })
  return data
}

export async function deciderSuggestion(
  client: SupabaseClient,
  suggestionId: string,
  params: { decision: 'acceptee' | 'rejetee' | 'expiree'; commentaire?: string | null; acteur: ActeurUsoap },
) {
  const { data: avant } = await client.from('usoap_suggestions_ia').select('*').eq('id', suggestionId).maybeSingle()
  if (!avant) throw new ErreurUsoap('Suggestion introuvable.', 404, 'SUGGESTION_INTROUVABLE')
  const { data, error } = await client
    .from('usoap_suggestions_ia')
    .update({
      statut: params.decision,
      traite_par: params.acteur.userId,
      traite_le: new Date().toISOString(),
    })
    .eq('id', suggestionId)
    .select('*')
    .single()
  if (error) throw new ErreurUsoap(`Décision sur la suggestion impossible : ${error.message}`, 500)
  await journaliserAudit(client, {
    acteur: params.acteur,
    action: 'decision_suggestion_ia',
    entiteType: 'suggestion',
    entiteId: suggestionId,
    avant: { statut: avant.statut },
    apres: { statut: params.decision },
    motif: params.commentaire ?? null,
  })
  return data
}
