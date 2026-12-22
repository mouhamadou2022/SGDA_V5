// lib/usoap/historique/comparateur.ts
// Comparateur de missions successives : reclassements de PQ sur le périmètre
// de la mission B, déficiences résolues/persistantes/nouvelles, évolution des
// PAC à date et deltas d'EI (officiel séparé de l'interne indicatif).

import type { SupabaseClient } from '@supabase/supabase-js'
import { EC_CODES, type EcCode } from '@/lib/usoap/constantes'
import { calculerTousSnapshotsEi, type PqPopulation } from '@/lib/usoap/ei/moteur'
import { calculerEtatEi } from '@/lib/usoap/ei/service'
import { ErreurUsoap } from '@/lib/usoap/types'
import { chargerPacsCockpit, chargerDeficiencesCockpit } from '@/lib/usoap/cockpit/service'
import type { PacCockpit } from '@/lib/usoap/cockpit/pac'

function derniersParPq(lignes: any[]): Map<string, any> {
  const map = new Map<string, any>()
  for (const l of lignes) {
    const existant = map.get(l.pq_id)
    if (!existant) { map.set(l.pq_id, l); continue }
    const d1 = l.date_resultat || l.created_at || ''
    const d2 = existant.date_resultat || existant.created_at || ''
    if (d1 > d2 || (d1 === d2 && (l.created_at || '') > (existant.created_at || ''))) map.set(l.pq_id, l)
  }
  return map
}

function etapeAtteinteADate(pac: PacCockpit, etape: string, date: string | null): boolean {
  return (pac.etapes ?? []).some(e => e.etape === etape && e.statut === 'atteinte' && (!date || !e.date_atteinte || String(e.date_atteinte).slice(0, 10) <= date))
}

function etatPacADate(pac: PacCockpit, date: string | null): string {
  if (pac.statut_mise_en_oeuvre === 'annule') return 'annule'
  const ordre = ['planifiee', 'en_cours', 'declaree_realisee', 'mise_en_oeuvre_demontree', 'efficacite_verifiee', 'deficience_resolue']
  let max = 0
  for (let i = 0; i < ordre.length; i++) {
    if (etapeAtteinteADate(pac, ordre[i], date)) max = i + 1
  }
  return max >= 6 ? 'deficience_resolue'
    : max === 5 ? 'efficacite_verifiee'
    : max === 4 ? 'mise_en_oeuvre_demontree'
    : max === 3 ? 'declare_realise'
    : max === 2 ? 'en_cours'
    : 'planifie'
}

export type Classement = 'satisfaisante_maintenue' | 'degradee' | 'amelioree' | 'inchangee_non_satisfaisante' | 'non_evaluee' | 'apparue'

export async function comparerMissions(
  client: SupabaseClient,
  params: { missionAId: string; missionBId: string; cycleId?: string | null },
) {
  if (params.missionAId === params.missionBId) {
    throw new ErreurUsoap('Sélectionnez deux missions différentes.', 400, 'MEME_MISSION')
  }
  const { data: missions } = await client
    .from('usoap_missions')
    .select('*')
    .in('id', [params.missionAId, params.missionBId])
  const mA = (missions ?? []).find(m => m.id === params.missionAId)
  const mB = (missions ?? []).find(m => m.id === params.missionBId)
  if (!mA || !mB) throw new ErreurUsoap('Mission introuvable.', 404, 'MISSION_INTROUVABLE')
  if (mA.cycle_id !== mB.cycle_id) {
    throw new ErreurUsoap('Les deux missions doivent appartenir au même cycle (comparaison non comparable entre cycles).', 400, 'MISSIONS_CYCLES_DIFFERENTS')
  }
  const cycleId = params.cycleId || mB.cycle_id

  const [versionsRes, perimBRes, resA, resB, resCumul, deficits, pacs] = await Promise.all([
    client
      .from('usoap_pq_versions')
      .select('*, pq:usoap_pq(id, code_canonique)')
      .eq('edition_id', mB.edition_id)
      .eq('statut_ligne', 'active')
      .order('ordre'),
    client.from('usoap_mission_pq').select('pq_id, incluse').eq('mission_id', mB.id),
    client.from('usoap_resultats_officiels').select('*').eq('mission_id', mA.id).eq('actif', true).eq('statut_enregistrement', 'valide'),
    client.from('usoap_resultats_officiels').select('*').eq('mission_id', mB.id).eq('actif', true).eq('statut_enregistrement', 'valide'),
    client.from('usoap_resultats_officiels').select('*').eq('cycle_id', cycleId).eq('actif', true).eq('statut_enregistrement', 'valide'),
    chargerDeficiencesCockpit(client, cycleId),
    chargerPacsCockpit(client, cycleId),
  ])

  const versions = versionsRes.data ?? []
  const perimSet = new Set((perimBRes.data ?? []).filter(p => p.incluse !== false).map(p => p.pq_id))
  const population: PqPopulation[] = versions
    .filter(v => perimSet.size === 0 || perimSet.has(v.pq_id))
    .map(v => ({ pq_id: v.pq_id, numero: v.numero_affiche, ec_code: v.ec_code, ppq: !!v.ppq }))
  const versionParPq = new Map(versions.map(v => [v.pq_id, v]))
  const popParPq = new Map(population.map(p => [p.pq_id, p]))

  const mapA = derniersParPq(resA.data ?? [])
  const mapB = derniersParPq(resB.data ?? [])
  const mapCumul = derniersParPq(resCumul.data ?? [])

  const statut = (m: Map<string, any>, pqId: string) => m.get(pqId)?.statut_officiel ?? null
  const reclassements: Array<Record<string, unknown>> = []
  const compteurs: Record<string, number> = {
    satisfaisante_maintenue: 0, degradee: 0, amelioree: 0,
    inchangee_non_satisfaisante: 0, non_evaluee: 0, apparue: 0,
  }
  for (const pq of population) {
    const a = statut(mapA, pq.pq_id)
    const b = statut(mapB, pq.pq_id)
    let classement: Classement
    if (!b) classement = 'non_evaluee'
    else if (!a) classement = 'apparue'
    else if (a === 'satisfaisant' && b === 'satisfaisant') classement = 'satisfaisante_maintenue'
    else if (a === 'satisfaisant' && b !== 'satisfaisant') classement = 'degradee'
    else if (a !== 'satisfaisant' && b === 'satisfaisant') classement = 'amelioree'
    else classement = 'inchangee_non_satisfaisante'
    compteurs[classement] += 1
    const v = versionParPq.get(pq.pq_id)
    reclassements.push({
      pq_id: pq.pq_id,
      code_canonique: (v?.pq as { code_canonique?: string } | undefined)?.code_canonique || v?.numero_affiche || null,
      ec_code: pq.ec_code,
      statut_a: a,
      statut_b: b,
      classement,
    })
  }

  // Deltas EI officiel sur le périmètre de B et cumul cycle, plus interne indicatif.
  const snapsA = calculerTousSnapshotsEi({
    type: 'officiel', portee_calcul: 'mission', population,
    resultats_officiels: new Map(Array.from(mapA.entries()).map(([id, r]) => [id, r.statut_officiel])),
  })
  const snapsB = calculerTousSnapshotsEi({
    type: 'officiel', portee_calcul: 'mission', population,
    resultats_officiels: new Map(Array.from(mapB.entries()).map(([id, r]) => [id, r.statut_officiel])),
  })
  const snapsCumul = calculerTousSnapshotsEi({
    type: 'officiel', portee_calcul: 'cumul_cycle', population,
    resultats_officiels: new Map(Array.from(mapCumul.entries()).map(([id, r]) => [id, r.statut_officiel])),
  })
  const indexer = (snaps: ReturnType<typeof calculerTousSnapshotsEi>) => {
    const m = new Map<string, (typeof snaps)[number]>()
    for (const s of snaps) m.set(`${s.portee}:${s.ec_code ?? ''}:${s.ppq_only}`, s)
    return m
  }
  const idxA = indexer(snapsA)
  const idxB = indexer(snapsB)
  const idxC = indexer(snapsCumul)
  const delta = (cle: string) => {
    const a = idxA.get(cle)?.valeur ?? null
    const b = idxB.get(cle)?.valeur ?? null
    const c = idxC.get(cle)?.valeur ?? null
    return {
      mission_a: a,
      mission_b: b,
      delta_points: a !== null && b !== null ? Math.round((b - a) * 100) / 100 : null,
      cumul_cycle: c,
    }
  }
  const ei = {
    perimetre: 'mission',
    domaine: delta('domaine::false'),
    par_ec: Object.fromEntries(EC_CODES.map(ec => [ec, delta(`ec:${ec}:false`)])),
    ppq: delta('ppq::true'),
  }
  const eiInterne = await calculerEtatEi(client, { cycleId, editionId: mB.edition_id }).catch(() => null)

  // Déficiences : nouvelles si identifiées après la date de A et non liées à A.
  const dateA = mA.date_fin || mA.date_debut || mA.created_at?.slice(0, 10) || null
  const deficiences = {
    resolues: deficits.filter(d => d.statut_officiel === 'resolue_oaci' || d.statut_interne === 'resolue_interne').map(d => ({
      id: d.id, libelle: d.libelle, ec_code: d.ec_code, statut_interne: d.statut_interne, statut_officiel: d.statut_officiel,
      date_identification: d.date_identification, date_resolution_interne: d.date_resolution_interne,
      date_resolution_officielle: d.date_resolution_officielle,
    })),
    persistantes: deficits.filter(d => d.statut_interne !== 'resolue_interne' && d.statut_officiel !== 'resolue_oaci').map(d => ({
      id: d.id, libelle: d.libelle, ec_code: d.ec_code, date_identification: d.date_identification,
    })),
    nouvelles: deficits.filter(d => d.mission_origine_id === mB.id || (d.mission_origine_id && d.mission_origine_id !== mA.id) ||
      (dateA && d.date_identification && String(d.date_identification) > String(dateA) && d.mission_origine_id !== mA.id)).map(d => ({
      id: d.id, libelle: d.libelle, ec_code: d.ec_code, date_identification: d.date_identification,
    })),
  }

  // PAC : état daté à la fin de A vs fin de B.
  const dateB = mB.date_fin || mB.date_debut || mB.created_at?.slice(0, 10) || new Date().toISOString().slice(0, 10)
  const pacsComparaison = pacs.map(p => {
    const etatA = etatPacADate(p, dateA)
    const etatB = etatPacADate(p, dateB)
    return {
      id: p.id,
      reference: p.reference,
      titre: p.titre,
      ec_principal: p.ec_principal,
      etat_a: etatA,
      etat_b: etatB,
      progression: etatA !== etatB,
      statut_soumission_oaci: p.statut_soumission_oaci,
    }
  })
  const pacsProgresses = pacsComparaison.filter(p => p.progression).length

  return {
    cycle_id: cycleId,
    mission_a: mA,
    mission_b: mB,
    perimetre_b: { nb_pq: population.length, complet: perimSet.size === 0, edition_id: mB.edition_id },
    reclassements,
    compteurs_reclassement: compteurs,
    ei,
    ei_interne_indicatif: eiInterne ? {
      etiquette: 'Estimation interne AERORISQ — non officielle OACI',
      domaine: eiInterne.interne?.domaine ?? null,
      par_ec: eiInterne.interne?.par_ec ?? {},
    } : null,
    deficiences,
    pacs: { total: pacsComparaison.length, progresses: pacsProgresses, detail: pacsComparaison },
    ec_synthese: EC_CODES.map((ec: EcCode) => ({
      ec_code: ec,
      reclasses: reclassements.filter(r => r.ec_code === ec).length,
      degradees: reclassements.filter(r => r.ec_code === ec && r.classement === 'degradee').length,
      ameliorees: reclassements.filter(r => r.ec_code === ec && r.classement === 'amelioree').length,
      delta_ei_points: ei.par_ec[ec]?.delta_points ?? null,
    })),
  }
}
