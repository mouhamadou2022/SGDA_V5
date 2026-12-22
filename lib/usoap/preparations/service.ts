// lib/usoap/preparations/service.ts
// Préparations internes de missions et simulateur « auditeur OACI ».
// N'alimente JAMAIS l'EI officiel ni la frise officielle : indicateur interne
// transparent et simulaires pédagogiques sourcés.

import type { SupabaseClient } from '@supabase/supabase-js'
import { journaliserAudit, emettreEvenement } from '@/lib/usoap/audit'
import { ErreurUsoap, type ActeurUsoap } from '@/lib/usoap/types'
import { STATUTS_INTERNES_LIBELLES, type StatutInterne } from '@/lib/usoap/constantes'

export async function listerPreparations(client: SupabaseClient) {
  const { data, error } = await client
    .from('usoap_preparations')
    .select('*')
    .order('created_at', { ascending: false })
  if (error) throw new ErreurUsoap(`Lecture des préparations impossible : ${error.message}`, 500)
  return data ?? []
}

export async function creerPreparation(
  client: SupabaseClient,
  params: {
    titre: string
    typePreparation?: 'full_scope_blanc' | 'icvm_blanche' | 'revue_interne'
    editionId?: string | null
    cycleCibleId?: string | null
    dateCible?: string | null
    objectifs?: string | null
    pqIds: string[]
    perimetre?: Record<string, unknown>
    acteur: ActeurUsoap
  },
) {
  const pqIds = Array.from(new Set(params.pqIds ?? []))
  if (pqIds.length === 0) {
    throw new ErreurUsoap('Le périmètre d\'une préparation est explicite : sélectionnez au moins une PQ.', 400, 'PERIMETRE_EXPLICITE_REQUIS')
  }
  let editionId = params.editionId || null
  if (!editionId) {
    const { data: active } = await client.from('usoap_editions').select('id').eq('statut', 'active').maybeSingle()
    if (!active) throw new ErreurUsoap('Aucune édition active du référentiel.', 409, 'AUCUNE_EDITION_ACTIVE')
    editionId = active.id
  }
  const { data: versions } = await client
    .from('usoap_pq_versions')
    .select('id, pq_id').eq('edition_id', editionId).eq('statut_ligne', 'active')
  const versionParPq = new Map((versions ?? []).map(v => [v.pq_id, v.id]))
  for (const pqId of pqIds) {
    if (!versionParPq.has(pqId)) throw new ErreurUsoap('Une PQ sélectionnée n\'appartient pas à l\'édition choisie.', 400, 'PQ_HORS_EDITION')
  }

  const { data: prep, error } = await client
    .from('usoap_preparations')
    .insert({
      cycle_cible_id: params.cycleCibleId || null,
      titre: params.titre.trim(),
      type_preparation: params.typePreparation || 'full_scope_blanc',
      statut: 'en_preparation',
      edition_id: editionId,
      perimetre: { ...(params.perimetre || {}), pq_ids: pqIds, nb_pq: pqIds.length },
      date_cible: params.dateCible || null,
      objectifs: params.objectifs || null,
      details: { origine: 'selection_explicite' },
      created_by: params.acteur.userId,
    })
    .select('*')
    .single()
  if (error || !prep) throw new ErreurUsoap(`Création de la préparation impossible : ${error?.message}`, 500)

  const lignes = pqIds.map(pqId => ({
    preparation_id: prep.id,
    pq_id: pqId,
    pq_version_id: versionParPq.get(pqId)!,
    incluse: true,
    priorite: 3,
  }))
  const { error: errPq } = await client.from('usoap_preparation_pq').insert(lignes)
  if (errPq) throw new ErreurUsoap(`Périmètre de préparation impossible : ${errPq.message}`, 500)

  await journaliserAudit(client, {
    acteur: params.acteur,
    action: 'creation_preparation',
    entiteType: 'preparation',
    entiteId: prep.id,
    apres: { titre: params.titre, type: prep.type_preparation, nb_pq: pqIds.length },
  })
  await emettreEvenement(client, {
    cycleId: params.cycleCibleId || null,
    typeEvenement: 'preparation_creee',
    entiteType: 'preparation',
    entiteId: prep.id,
    payload: { titre: params.titre, nb_pq: pqIds.length },
    acteur: params.acteur,
  })
  return { ...prep, nb_pq: pqIds.length }
}

export async function chargerPreparation(client: SupabaseClient, preparationId: string) {
  const { data: prep, error } = await client.from('usoap_preparations').select('*').eq('id', preparationId).maybeSingle()
  if (error) throw new ErreurUsoap(`Lecture de la préparation impossible : ${error.message}`, 500)
  if (!prep) throw new ErreurUsoap('Préparation introuvable.', 404, 'PREPARATION_INTROUVABLE')
  const { data: lignes } = await client
    .from('usoap_preparation_pq')
    .select('*, pq_version:usoap_pq_versions(id, numero_affiche, ec_code, question_texte, directives_texte, ppq, references_oaci)')
    .eq('preparation_id', preparationId)
  const pqIds = (lignes ?? []).map(l => l.pq_id)
  const cycleId = prep.cycle_cible_id || null
  const [evals, preuves, alertes] = await Promise.all([
    cycleId && pqIds.length > 0
      ? client.from('usoap_evaluations').select('*').eq('cycle_id', cycleId).in('pq_id', pqIds)
      : Promise.resolve({ data: [] as any[] }),
    pqIds.length > 0
      ? client.from('usoap_pq_preuves').select('pq_id, preuve_id, rubrique_id, statut_lien, preuve:usoap_preuves(id, etat_validation, nature, pertinence)').in('pq_id', pqIds).eq('statut_lien', 'actif')
      : Promise.resolve({ data: [] as any[] }),
    cycleId
      ? client.from('usoap_alertes').select('*').eq('cycle_id', cycleId).in('statut', ['nouvelle', 'en_revue']).limit(200)
      : Promise.resolve({ data: [] as any[] }),
  ])
  return { prep, lignes: lignes ?? [], evals: evals.data ?? [], liensPreuves: preuves.data ?? [], alertes: alertes.data ?? [] }
}

export async function tableauBordPreparation(client: SupabaseClient, preparationId: string, options?: { enregistrer?: boolean }) {
  const { prep, lignes, evals, liensPreuves, alertes } = await chargerPreparation(client, preparationId)
  const evalParPq = new Map(evals.map(e => [e.pq_id, e]))
  const nbPq = lignes.length
  const evalValidees = lignes.filter(l => {
    const e = evalParPq.get(l.pq_id)
    return e && ['valide', 'a_reviser'].includes(e.etat_cycle_vie) && !!e.statut_interne_valide
  }).length
  const satisfaisantes = lignes.filter(l => {
    const e = evalParPq.get(l.pq_id)
    return e && ['valide', 'a_reviser'].includes(e.etat_cycle_vie) && e.statut_interne_valide === 'satisfaisant'
  }).length
  const nonSatisfaisantes = lignes.filter(l => {
    const e = evalParPq.get(l.pq_id)
    return e && ['valide', 'a_reviser'].includes(e.etat_cycle_vie) && e.statut_interne_valide === 'non_satisfaisant'
  }).length
  const na = lignes.filter(l => {
    const e = evalParPq.get(l.pq_id)
    return e && ['valide', 'a_reviser'].includes(e.etat_cycle_vie) && e.statut_interne_valide === 'na'
  }).length
  const applicables = nbPq - na
  const evalPq = new Set(evalValidees ? lignes.filter(l => {
    const e = evalParPq.get(l.pq_id)
    return e && ['valide', 'a_reviser'].includes(e.etat_cycle_vie) && !!e.statut_interne_valide
  }).map(l => l.pq_id) : [])

  const preuvesValidees = new Set<string>()
  const preuvesNonValidees = new Set<string>()
  for (const lien of liensPreuves) {
    if (!lien.preuve) continue
    if (lien.preuve.etat_validation === 'validee') preuvesValidees.add(lien.preuve_id)
    else preuvesNonValidees.add(lien.preuve_id)
  }
  const couvertureRubriques = new Map<string, number>()
  for (const lien of liensPreuves) {
    if (lien.preuve?.etat_validation !== 'validee') continue
    couvertureRubriques.set(lien.rubrique_id, (couvertureRubriques.get(lien.rubrique_id) || 0) + 1)
  }

  const parPq = lignes.map(l => {
    const e = evalParPq.get(l.pq_id)
    const liens = liensPreuves.filter(x => x.pq_id === l.pq_id)
    const valides = new Set(liens.filter(x => x.preuve?.etat_validation === 'validee').map(x => x.preuve_id)).size
    const enAttente = new Set(liens.filter(x => x.preuve && x.preuve.etat_validation !== 'validee').map(x => x.preuve_id)).size
    return {
      pq_id: l.pq_id,
      numero_affiche: l.pq_version?.numero_affiche ?? null,
      ec_code: l.pq_version?.ec_code ?? null,
      ppq: !!l.pq_version?.ppq,
      statut_interne: e?.statut_interne ?? null,
      statut_interne_valide: e?.statut_interne_valide ?? null,
      etat_evaluation: e?.etat_cycle_vie ?? 'non_evaluee',
      preuves_validees: valides,
      preuves_en_attente: enAttente,
      nb_rubriques_couvertes: new Set(liens.filter(x => x.preuve?.etat_validation === 'validee').map(x => x.rubrique_id)).size,
    }
  })

  const indicateurs = {
    etiquette: 'Indicateur interne de préparation AERORISQ — non officiel OACI',
    nb_pq: nbPq,
    nb_evaluations_validees: evalValidees,
    nb_satisfaisantes: satisfaisantes,
    nb_non_satisfaisantes: nonSatisfaisantes,
    nb_na: na,
    nb_applicables: applicables,
    taux_couverture_evaluations: applicables > 0 ? Math.round((evalValidees / applicables) * 10000) / 100 : null,
    taux_satisfaction_interne: applicables > 0 ? Math.round((satisfaisantes / applicables) * 10000) / 100 : null,
    preuves_validees: preuvesValidees.size,
    preuves_non_validees: preuvesNonValidees.size,
    rubriques_couvertes: couvertureRubriques.size,
    alertes_ouvertes: alertes.length,
    eval_non_evaluees: nbPq - evalPq.size,
  }

  if (options?.enregistrer !== false) {
    await client.from('usoap_preparation_indicateurs').insert({
      preparation_id: preparationId,
      donnees: indicateurs,
    })
  }
  return { prep, indicateurs, par_pq: parPq, alertes }
}

export async function simulerMission(
  client: SupabaseClient,
  params: {
    preparationId: string
    modele?: string | null
    sourcesSupplementaires?: unknown[]
    acteur: ActeurUsoap
  },
) {
  const bord = await tableauBordPreparation(client, params.preparationId, { enregistrer: true })
  const { prep, par_pq, indicateurs, alertes } = bord
  const sources: Array<Record<string, unknown>> = []
  const constats: Array<Record<string, unknown>> = []

  for (const pq of par_pq) {
    sources.push({ type: 'pq', id: pq.pq_id, reference: pq.numero_affiche, ec_code: pq.ec_code })
    const problemes: string[] = []
    if (pq.etat_evaluation === 'non_evaluee') problemes.push('Aucune évaluation interne validée : l\'auditeur constatera une absence de préparation documentée.')
    if (pq.statut_interne_valide === 'non_satisfaisant') problemes.push('Évaluation interne non satisfaisante à ce stade : écart probable aux référentiels OACI.')
    if (pq.nb_rubriques_couvertes === 0) problemes.push('Aucune preuve validée liée à cette PQ : risque de constat pour preuve insuffisante.')
    else if (pq.nb_rubriques_couvertes < 3) problemes.push(`Couverture probante faible (${pq.nb_rubriques_couvertes}/10 rubriques).`)
    if (pq.preuves_en_attente > 0) problemes.push(`${pq.preuves_en_attente} preuve(s) en attente de validation.`)
    if (problemes.length > 0) {
      constats.push({
        pq_id: pq.pq_id,
        reference: pq.numero_affiche,
        ec_code: pq.ec_code,
        priorite: pq.statut_interne_valide === 'non_satisfaisant' || pq.etat_evaluation === 'non_evaluee' ? 'haute' : 'moyenne',
        constats: problemes,
        sources: [
          { type: 'pq', id: pq.pq_id, reference: pq.numero_affiche },
          ...(pq.preuves_validees > 0 ? [{ type: 'preuves', count: pq.preuves_validees }] : []),
        ],
      })
    }
  }

  const scoreGlobal = indicateurs.taux_satisfaction_interne
  const resultat = {
    etiquette: 'Simulation pédagogique AERORISQ — ne constitue pas un résultat officiel OACI',
    mode: 'deterministe',
    modele: params.modele || 'moteur_deterministe_sans_llm',
    preparation: { id: prep.id, titre: prep.titre, type: prep.type_preparation },
    indicateurs,
    constats,
    alertes_connexes: alertes.slice(0, 20).map(a => ({ id: a.id, titre: a.titre, gravite: a.gravite, type_alerte: a.type_alerte })),
    score_interne_indicatif: scoreGlobal,
    sources: [...sources, ...(params.sourcesSupplementaires ?? [])],
    avertissements: [
      'Simulation non officielle',
      'Aucune écriture dans les résultats officiels, évaluations validées ou EI',
    ],
  }
  const { data, error } = await client
    .from('usoap_simulations')
    .insert({
      preparation_id: params.preparationId,
      type_simulation: 'auditeur_oaci',
      perimetre: prep.perimetre ?? {},
      resultat,
      sources: resultat.sources,
      modele: resultat.modele,
      created_by: params.acteur.userId,
    })
    .select('*')
    .single()
  if (error) throw new ErreurUsoap(`Enregistrement de la simulation impossible : ${error.message}`, 500)
  await journaliserAudit(client, {
    acteur: params.acteur,
    action: 'simulation_auditeur',
    entiteType: 'simulation',
    entiteId: data.id,
    apres: { preparation_id: params.preparationId, nb_constats: constats.length, sources: sources.length },
  })
  await emettreEvenement(client, {
    cycleId: prep.cycle_cible_id || null,
    typeEvenement: 'simulation_effectuee',
    entiteType: 'simulation',
    entiteId: data.id,
    payload: { preparation_id: params.preparationId, nb_constats: constats.length },
    acteur: params.acteur,
  })
  return data
}

export async function listerSimulations(client: SupabaseClient, preparationId?: string | null) {
  let q = client.from('usoap_simulations').select('*').order('created_at', { ascending: false }).limit(50)
  if (preparationId) q = q.eq('preparation_id', preparationId)
  const { data, error } = await q
  if (error) throw new ErreurUsoap(`Lecture des simulations impossible : ${error.message}`, 500)
  return data ?? []
}

export function libelleStatutInterne(statut?: string | null): string {
  if (!statut) return 'Non évalué'
  return STATUTS_INTERNES_LIBELLES[statut as StatutInterne] ?? statut
}
