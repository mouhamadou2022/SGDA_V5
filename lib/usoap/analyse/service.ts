// lib/usoap/analyse/service.ts
// Analyse déterministe des preuves importées (sans LLM) :
// - correspondance lexicale entre le contenu de la preuve et la PQ (question,
//   directives, preuves attendues) ;
// - proposition d'évaluation interne dans le cycle d'évaluation continue
//   (statut en_attente_validation, source ia_suggestion — jamais validé auto) ;
// - suggestion sourcée et traçée pour décision humaine.

import type { SupabaseClient } from '@supabase/supabase-js'
import { journaliserAudit, emettreEvenement } from '@/lib/usoap/audit'
import { ErreurUsoap, type ActeurUsoap } from '@/lib/usoap/types'
import { dossierPq } from '@/lib/usoap/preuves/service'
import { creerSuggestion } from '@/lib/usoap/assistant/service'

const STOPWORDS_FR = new Set([
  'les', 'des', 'une', 'que', 'qui', 'pour', 'avec', 'dans', 'sur', 'par', 'est', 'sont', 'aux', 'ses', 'son', 'sa',
  'leur', 'leurs', 'cette', 'ces', 'cet', 'tous', 'toutes', 'tout', 'plus', 'moins', 'mais', 'ou', 'et', 'en', 'du',
  'de', 'la', 'le', 'un', 'il', 'elle', 'ils', 'elles', 'on', 'au', 'aux', 'ne', 'pas', 'se', 'ce', 'sans', 'sous',
  'entre', 'comme', 'doit', 'doivent', 'être', 'etre', 'avoir', 'fait', 'faire', 'lors', 'lorsque', 'ainsi', 'dont',
  'quel', 'quelle', 'quels', 'quelles', 'comment', 'l', 'd', 's', 'n', 'y', 'a', 'à', 'au', 'aux', 'par', 'sur',
  'état', 'etat', 'autorite', 'autorité', 'national', 'nationale', 'cas', 'selon', 'notamment', 'afin', 'assure',
  'assurer', 'veille', 'veiller', 'exige', 'exiger', 'relatifs', 'relatives', 'relatif', 'relative', 'mise', 'oeuvre',
  'œuvre', 'exigences', 'exigence', 'dispositions', 'disposition', 'prescriptions', 'normes', 'norme',
])

export function normaliserTexteAnalyse(texte: string): string {
  return String(texte || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
}

export function motsClesAnalyse(texte: string): string[] {
  const normalise = normaliserTexteAnalyse(texte)
  const mots = normalise.split(/[^a-z0-9]+/).filter(m => m.length >= 3 && !STOPWORDS_FR.has(m))
  return Array.from(new Set(mots))
}

export interface ResultatAnalysePreuve {
  score_correspondance: number
  mots_cles_attendus: string[]
  mots_cles_rencontres: string[]
  mots_cles_manquants: string[]
  preuves_attendues_couvertes: string[]
  preuves_attendues_manquantes: string[]
  signaux: string[]
  resume: string
}

/**
 * Analyse lexicale déterministe et testable d'une preuve par rapport à une PQ.
 * Le score est indicatif : il ne crée jamais de statut officiel ni d'EI validé.
 */
export function analyserCorpusPreuve(params: {
  corpus: string
  question: string
  directives: string
  preuvesAttendues?: string[]
  nomFichier?: string
}): ResultatAnalysePreuve {
  const corpusComplet = `${params.corpus || ''}\n${params.nomFichier || ''}`
  const corpusNormalise = normaliserTexteAnalyse(corpusComplet)
  const attendus = motsClesAnalyse(`${params.question || ''} ${params.directives || ''}`)
  const corpusMots = new Set(motsClesAnalyse(corpusComplet))
  const rencontres = attendus.filter(m => corpusMots.has(m))
  const manquants = attendus.filter(m => !corpusMots.has(m))
  const preuvesAttendues = (params.preuvesAttendues || []).map(x => String(x).trim()).filter(Boolean)
  const couvertes: string[] = []
  const attenduesManquantes: string[] = []
  for (const attendue of preuvesAttendues) {
    const mots = motsClesAnalyse(attendue)
    const presents = mots.filter(m => corpusMots.has(m))
    const correspond = mots.length > 0
      ? (presents.length / mots.length) >= 0.3
      : corpusNormalise.includes(normaliserTexteAnalyse(attendue))
    if (correspond) couvertes.push(attendue)
    else attenduesManquantes.push(attendue)
  }
  const ratioMots = attendus.length > 0 ? rencontres.length / attendus.length : 0
  const ratioAttendues = preuvesAttendues.length > 0 ? couvertes.length / preuvesAttendues.length : null
  const scoreBrut = ratioMots * 70 + (ratioAttendues !== null ? ratioAttendues * 30 : (rencontres.length > 0 ? 10 : 0))
  const score = Math.max(0, Math.min(100, Math.round(scoreBrut * 100) / 100))

  const signaux: string[] = []
  if (corpusComplet.trim().length < 80) signaux.push('texte_faible_ou_absent')
  if (score < 30) signaux.push('faible_correspondance_pq')
  if (attenduesManquantes.length > 0) signaux.push('preuves_attendues_manquantes')
  if (couvertes.length > 0 && attenduesManquantes.length === 0) signaux.push('preuves_attendues_couvertes')

  const resume = [
    `Correspondance lexicale avec la PQ : ${score} %.`,
    rencontres.length > 0 ? `Termes de la PQ retrouvés : ${rencontres.slice(0, 12).join(', ')}.` : 'Aucun terme significatif de la PQ retrouvé.',
    preuvesAttendues.length > 0
      ? `${couvertes.length}/${preuvesAttendues.length} preuve(s) attendue(s) détectée(s) lexicalement${attenduesManquantes.length > 0 ? ` ; manquantes probables : ${attenduesManquantes.slice(0, 5).join(' ; ')}` : ''}.`
      : 'Aucune liste de preuves attendues rattachée à cette PQ.',
  ].join(' ')

  return {
    score_correspondance: score,
    mots_cles_attendus: attendus.slice(0, 60),
    mots_cles_rencontres: rencontres.slice(0, 60),
    mots_cles_manquants: manquants.slice(0, 40),
    preuves_attendues_couvertes: couvertes,
    preuves_attendues_manquantes: attenduesManquantes,
    signaux,
    resume,
  }
}

async function proposerEvaluationContinue(
  client: SupabaseClient,
  params: {
    cycleId: string
    editionId: string
    pqId: string
    pqNumero: string | null
    question: string
    ecCode: string | null
    ppq: boolean
    preuveId: string
    documentId: string | null
    analyse: ResultatAnalysePreuve
    preuvesValidees: number
    rubriquesCouvertes: number
    totalRubriques: number
    acteur: ActeurUsoap
  },
) {
  const now = new Date().toISOString()
  const couvertureSuffisante = params.preuvesValidees >= 1 && params.rubriquesCouvertes >= 3 && params.analyse.score_correspondance >= 45
  const statutSuggere = couvertureSuffisante
    ? 'satisfaisant'
    : params.preuvesValidees >= 1
      ? 'en_cours_analyse'
      : 'a_verifier'
  const justification = [
    `Analyse AERORISQ déterministe (non officielle OACI) : ${params.analyse.resume}`,
    `Dossier PQ : ${params.preuvesValidees} preuve(s) validée(s), ${params.rubriquesCouvertes}/${params.totalRubriques} rubrique(s) couverte(s).`,
    params.analyse.signaux.length > 0 ? `Signaux : ${params.analyse.signaux.join(', ')}.` : '',
  ].filter(Boolean).join(' ').slice(0, 5000)
  const synthese = `Proposition issue de l'import de la preuve ${params.preuveId.slice(0, 8)}… — statut suggéré : ${statutSuggere}. Décision humaine requise.`

  const { data: existante } = await client
    .from('usoap_evaluations')
    .select('*')
    .eq('cycle_id', params.cycleId)
    .eq('pq_id', params.pqId)
    .eq('edition_id', params.editionId)
    .maybeSingle()

  let evaluationId: string | null = existante?.id || null
  let action: 'creee' | 'mise_a_jour' | 'suggestion_seule' = 'suggestion_seule'

  if (!existante) {
    const { data: creee, error } = await client.from('usoap_evaluations').insert({
      cycle_id: params.cycleId,
      pq_id: params.pqId,
      edition_id: params.editionId,
      statut_interne: statutSuggere,
      justification,
      synthese,
      source_decision: 'ia_suggestion',
      etat_cycle_vie: 'en_attente_validation',
      propose_par: params.acteur.userId,
      propose_le: now,
      version: 1,
    }).select('*').single()
    if (error || !creee) throw new ErreurUsoap(`Proposition d’évaluation impossible : ${error?.message}`, 500)
    evaluationId = creee.id
    action = 'creee'
    await client.from('usoap_evaluation_historique').insert({
      evaluation_id: creee.id,
      version: 1,
      statut_interne: statutSuggere,
      justification,
      synthese,
      etat_cycle_vie: 'en_attente_validation',
      acteur_id: params.acteur.userId,
      acteur_role: params.acteur.role,
      action: 'proposition_ia',
      commentaire: 'Analyse automatique de preuve importée (AERORISQ).',
    })
    await journaliserAudit(client, {
      acteur: params.acteur,
      action: 'evaluation_proposee_analyse_preuve',
      entiteType: 'evaluation',
      entiteId: creee.id,
      apres: { pq_id: params.pqId, statut_suggere: statutSuggere, preuve_id: params.preuveId, score: params.analyse.score_correspondance },
    })
    await emettreEvenement(client, {
      cycleId: params.cycleId,
      typeEvenement: 'evaluation_proposee_ia',
      entiteType: 'evaluation',
      entiteId: creee.id,
      payload: { pq_id: params.pqId, statut_suggere: statutSuggere, preuve_id: params.preuveId },
      acteur: params.acteur,
    })
  } else if (['brouillon', 'en_attente_validation'].includes(existante.etat_cycle_vie) && existante.source_decision === 'ia_suggestion') {
    const version = Number(existante.version || 1) + 1
    const { data: maj, error } = await client.from('usoap_evaluations').update({
      statut_interne: statutSuggere,
      justification,
      synthese,
      source_decision: 'ia_suggestion',
      etat_cycle_vie: 'en_attente_validation',
      propose_par: params.acteur.userId,
      propose_le: now,
      version,
      updated_at: now,
    }).eq('id', existante.id).select('*').single()
    if (error || !maj) throw new ErreurUsoap(`Mise à jour de la proposition d’évaluation impossible : ${error?.message}`, 500)
    evaluationId = maj.id
    action = 'mise_a_jour'
    await client.from('usoap_evaluation_historique').insert({
      evaluation_id: maj.id,
      version,
      statut_interne: statutSuggere,
      justification,
      synthese,
      etat_cycle_vie: 'en_attente_validation',
      acteur_id: params.acteur.userId,
      acteur_role: params.acteur.role,
      action: 'proposition_ia_maj',
      commentaire: 'Nouvelle preuve importée analysée par AERORISQ.',
    })
    await journaliserAudit(client, {
      acteur: params.acteur,
      action: 'evaluation_proposee_maj',
      entiteType: 'evaluation',
      entiteId: maj.id,
      avant: { statut_interne: existante.statut_interne, version: existante.version },
      apres: { statut_interne: statutSuggere, version, preuve_id: params.preuveId },
    })
  } else {
    // Un humain a déjà proposé ou validé : on ne touche pas à l'évaluation.
    await journaliserAudit(client, {
      acteur: params.acteur,
      action: 'analyse_preuve_suggestion_evaluation',
      entiteType: 'evaluation',
      entiteId: existante.id,
      apres: { pq_id: params.pqId, statut_suggere: statutSuggere, etat_courant: existante.etat_cycle_vie, preuve_id: params.preuveId },
    })
  }

  const suggestion = await creerSuggestion(client, {
    cibleType: 'evaluation',
    cibleId: evaluationId,
    typeSuggestion: 'evaluation_continue',
    tache: 'usoap_analyse_preuve',
    contenu: {
      pq_id: params.pqId,
      pq_numero: params.pqNumero,
      ec_code: params.ecCode,
      ppq: params.ppq,
      preuve_id: params.preuveId,
      document_id: params.documentId,
      statut_suggere: statutSuggere,
      action_evaluation: action,
      justification,
      synthese,
      analyse: params.analyse,
      dossier: {
        preuves_validees: params.preuvesValidees,
        rubriques_couvertes: params.rubriquesCouvertes,
        total_rubriques: params.totalRubriques,
      },
    },
    sources: [
      { type: 'preuve', id: params.preuveId },
      ...(params.documentId ? [{ type: 'document', id: params.documentId }] : []),
      { type: 'pq', id: params.pqId, reference: params.pqNumero },
    ],
    acteur: params.acteur,
  })

  return { evaluation_id: evaluationId, action, statut_suggere: statutSuggere, suggestion_id: suggestion.id }
}

export async function analyserPreuveImportee(
  client: SupabaseClient,
  params: {
    preuveId: string
    documentId?: string | null
    versionId?: string | null
    texteExtrait?: string | null
    nomFichier?: string | null
    commentaire?: string | null
    cycleId: string
    editionId: string
    pqIds: string[]
    acteur: ActeurUsoap
  },
) {
  if (params.pqIds.length === 0) {
    return { analyses: [], evaluations_proposees: [], suggestions: [] }
  }
  const { data: preuve } = await client.from('usoap_preuves').select('*').eq('id', params.preuveId).maybeSingle()
  if (!preuve) throw new ErreurUsoap('Preuve introuvable pour l’analyse.', 404, 'PREUVE_INTROUVABLE')

  const { data: versions } = await client
    .from('usoap_pq_versions')
    .select('id, pq_id, numero_affiche, question_texte, directives_texte, ec_code, ppq')
    .eq('edition_id', params.editionId)
    .in('pq_id', params.pqIds)
    .eq('statut_ligne', 'active')

  const { data: demandes } = await client
    .from('usoap_contributions')
    .select('id, cible_id, proposition, statut')
    .eq('cycle_id', params.cycleId)
    .eq('cible_type', 'pq')
    .eq('type_demande', 'demande_preuve')
    .in('cible_id', params.pqIds)
  const attenduesParPq = new Map<string, string[]>()
  for (const d of demandes ?? []) {
    const items = Array.isArray((d as any).proposition?.preuves_attendues) ? (d as any).proposition.preuves_attendues : []
    if (!d.cible_id) continue
    const courant = attenduesParPq.get(d.cible_id) || []
    attenduesParPq.set(d.cible_id, [...courant, ...items.map((x: any) => String(x))])
  }

  const corpus = [
    params.texteExtrait || '',
    (preuve as any).extrait_texte || '',
    (preuve as any).localisation_texte || '',
    params.commentaire || '',
    params.nomFichier || '',
  ].join('\n')

  const analyses: Array<Record<string, unknown>> = []
  const evaluationsProposees: Array<Record<string, unknown>> = []
  const suggestions: string[] = []

  for (const version of versions ?? []) {
    const attendues = attenduesParPq.get(version.pq_id) || []
    const analyse = analyserCorpusPreuve({
      corpus,
      question: version.question_texte,
      directives: version.directives_texte,
      preuvesAttendues: attendues,
      nomFichier: params.nomFichier || '',
    })
    const dossier = await dossierPq(client, version.pq_id, { editionId: params.editionId })
    const proposition = await proposerEvaluationContinue(client, {
      cycleId: params.cycleId,
      editionId: params.editionId,
      pqId: version.pq_id,
      pqNumero: version.numero_affiche,
      question: version.question_texte,
      ecCode: version.ec_code,
      ppq: !!version.ppq,
      preuveId: params.preuveId,
      documentId: params.documentId || null,
      analyse,
      preuvesValidees: dossier.couverture.preuves_validees,
      rubriquesCouvertes: dossier.couverture.rubriques_couvertes,
      totalRubriques: dossier.couverture.total_rubriques,
      acteur: params.acteur,
    })
    analyses.push({
      pq_id: version.pq_id,
      pq_numero: version.numero_affiche,
      ec_code: version.ec_code,
      ppq: !!version.ppq,
      ...analyse,
      dossier: dossier.couverture,
    })
    evaluationsProposees.push({
      pq_id: version.pq_id,
      pq_numero: version.numero_affiche,
      ...proposition,
    })
    if (proposition.suggestion_id) suggestions.push(proposition.suggestion_id)
  }

  const metadata = ((preuve as any).metadata && typeof (preuve as any).metadata === 'object') ? (preuve as any).metadata : {}
  await client.from('usoap_preuves').update({
    metadata: {
      ...metadata,
      analyse_aerorisq: {
        date: new Date().toISOString(),
        source: 'moteur_deterministe',
        version: 'USOAP-ANALYSE-v1',
        analyses,
        evaluations_proposees: evaluationsProposees,
      },
    },
    updated_at: new Date().toISOString(),
  }).eq('id', params.preuveId)

  return { analyses, evaluations_proposees: evaluationsProposees, suggestions }
}
