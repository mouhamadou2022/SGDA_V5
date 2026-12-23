// lib/usoap/dg/service.ts
// Lecture seule de l'espace « Pilotage stratégique USOAP CMA – AGA » du DG
// ANACIM. Mêmes tables/services que le module USOAP : aucune table parallèle,
// aucune écriture métier (hors journal d'audit de consultation détaillée).

import type { SupabaseClient } from '@supabase/supabase-js'
import { EC_CODES, EC_LIBELLES, type EcCode } from '@/lib/usoap/constantes'
import {
  resoudreCycleSituation,
  chargerCockpitPac,
  chargerDetailEc,
  chargerSeriesEi,
  chargerSituationCycle,
} from '@/lib/usoap/cockpit/service'
import { chronologieCycle } from '@/lib/usoap/cycles/service'
import { listerAlertes } from '@/lib/usoap/alertes/service'
import { comparerMissions } from '@/lib/usoap/historique/comparateur'
import { journaliserAudit } from '@/lib/usoap/audit'
import type { ActeurUsoap } from '@/lib/usoap/types'

export async function dgSituation(client: SupabaseClient, cycleId?: string | null) {
  const { cycle, missions, edition } = await chargerSituationCycle(client, cycleId)
  if (!cycle) return { cycle: null, missions: [], edition: null, situation: null }
  const { data: situation } = await client
    .from('v_usoap_cycles_situation')
    .select('*')
    .eq('id', cycle.id)
    .maybeSingle()
  return {
    cycle,
    situation: situation ? { ...situation, ...cycle } : cycle,
    edition,
    missions: missions.map((m: any) => ({
      id: m.id,
      type_mission: m.type_mission,
      titre: m.titre,
      code_oaci: m.code_oaci,
      statut: m.statut,
      date_debut: m.date_debut,
      date_fin: m.date_fin,
      date_confirmation_oaci: m.date_confirmation_oaci,
      reference_oaci: m.reference_oaci,
      ordre_sequence: m.ordre_sequence,
    })),
  }
}

export async function dgPac(client: SupabaseClient, cycleId?: string | null) {
  const cockpit = await chargerCockpitPac(client, { cycleId })
  if (!cockpit.cycle) return { cycle: null, compteurs: null, taux: null, synthese_ec: [] }
  const { data: synthese } = await client
    .from('v_usoap_ec_synthese')
    .select('*')
    .eq('cycle_id', cockpit.cycle.id)
    .order('ec_ordre')
  return {
    cycle: cockpit.cycle,
    date_reference: cockpit.date_reference,
    compteurs: cockpit.compteurs,
    taux: cockpit.taux,
    synthese_ec: synthese ?? [],
  }
}

export async function dgPacGraphiques(client: SupabaseClient, cycleId?: string | null) {
  const cockpit = await chargerCockpitPac(client, { cycleId })
  return {
    cycle: cockpit.cycle,
    date_reference: cockpit.date_reference,
    graphiques: cockpit.graphiques,
    compteurs: cockpit.compteurs,
    taux: cockpit.taux,
  }
}

export async function dgEi(client: SupabaseClient, cycleId?: string | null) {
  const cockpit = await chargerCockpitPac(client, { cycleId })
  if (!cockpit.cycle) return { cycle: null, officiel: null, interne: null }
  const officiel = cockpit.ei?.officiel
  const interne = cockpit.ei?.interne
  return {
    cycle: cockpit.cycle,
    etiquette_officiel: 'Officiel OACI',
    etiquette_interne: 'Estimation interne AERORISQ — non officielle OACI',
    formule: 'EI = (PQ satisfaisantes / PQ applicables) × 100',
    officiel: officiel ? {
      disponible: !!officiel.domaine?.disponible,
      valeur: officiel.domaine?.valeur ?? null,
      taux_couverture: officiel.domaine?.taux_couverture ?? null,
      composantes: officiel.domaine ?? null,
      par_ec: officiel.par_ec ?? {},
      ppq: officiel.ppq ?? null,
    } : { disponible: false, valeur: null, message: 'EI officiel non disponible : aucun résultat officiel OACI validé.' },
    interne: interne ? {
      valeur: interne.domaine?.valeur ?? null,
      taux_couverture: interne.domaine?.taux_couverture ?? null,
      composantes: interne.domaine ?? null,
      par_ec: interne.par_ec ?? {},
      ppq: interne.ppq ?? null,
    } : null,
    libelles_ec: EC_LIBELLES,
  }
}

export async function dgEiSeries(client: SupabaseClient, params: { cycleId?: string | null; type?: string | null; portee?: string | null; ec?: string | null }) {
  const r = await chargerSeriesEi(client, params)
  return {
    cycle: r.cycle,
    series: (r.series as any[]).map(s => ({
      ...s,
      etiquette: s.type_ei === 'officiel' ? 'Officiel OACI' : 'Estimation interne AERORISQ — non officielle OACI',
    })),
  }
}

export async function dgElementsCritiques(client: SupabaseClient, cycleId?: string | null) {
  const cockpit = await chargerCockpitPac(client, { cycleId })
  if (!cockpit.cycle) return { cycle: null, elements: [] }
  const { data: synthese } = await client
    .from('v_usoap_ec_synthese')
    .select('*')
    .eq('cycle_id', cockpit.cycle.id)
  const sParEc = new Map((synthese ?? []).map(s => [s.ec_code, s]))
  const elements = EC_CODES.map((ec: EcCode) => {
    const s = sParEc.get(ec) as any
    const off = cockpit.ei?.officiel?.par_ec?.[ec]
    const int = cockpit.ei?.interne?.par_ec?.[ec]
    return {
      ec_code: ec,
      libelle: EC_LIBELLES[ec],
      ei_officiel: off?.valeur ?? null,
      ei_interne: int?.valeur ?? null,
      ei_interne_couverture: int?.taux_couverture ?? null,
      nb_pq: s?.nb_pq ?? 0,
      nb_deficiences: s?.nb_deficiences ?? 0,
      nb_deficiences_resolues_internes: s?.nb_deficiences_resolues_internes ?? 0,
      nb_deficiences_resolues_officielles: s?.nb_deficiences_resolues_officielles ?? 0,
      nb_pac: s?.nb_pac ?? 0,
      nb_pac_resolues: s?.nb_pac_resolues ?? 0,
      nb_pac_non_acceptes: s?.nb_pac_non_acceptes ?? 0,
      nb_pac_en_retard: s?.nb_pac_en_retard ?? 0,
      nb_alertes_ouvertes: s?.nb_alertes_ouvertes ?? 0,
    }
  })
  return { cycle: cockpit.cycle, elements }
}

export async function dgEcDetail(
  client: SupabaseClient,
  params: { cycleId?: string | null; ec: string; acteur?: ActeurUsoap | null },
) {
  const detail = await chargerDetailEc(client, { cycleId: params.cycleId, ec: params.ec })
  await journaliserAudit(client, {
    acteur: params.acteur ?? null,
    action: 'consultation_detail_dg_ec',
    entiteType: 'ec',
    entiteId: null,
    apres: { ec: detail.ec_code, cycle_id: detail.cycle?.id ?? null, nb_pq: detail.pq.length, nb_pac: detail.pacs.length },
  })
  return {
    ...detail,
    lecture_seule: true,
    avertissement: 'Espace DG ANACIM en lecture seule — données issues des mêmes tables que le module USOAP.',
  }
}

export async function dgChronologie(client: SupabaseClient, cycleId?: string | null) {
  const cycle = await resoudreCycleSituation(client, cycleId)
  if (!cycle) return { cycle: null, evenements: [] }
  const chrono = await chronologieCycle(client, cycle.id)
  return { ...chrono, lecture_seule: true }
}

export async function dgAlertes(client: SupabaseClient, cycleId?: string | null) {
  const cycle = await resoudreCycleSituation(client, cycleId)
  if (!cycle) return { cycle: null, alertes: [] }
  const alertes = await listerAlertes(client, { cycleId: cycle.id, strategiques: true })
  return {
    cycle,
    alertes,
    resume: {
      total: alertes.length,
      nouvelles: alertes.filter(a => a.statut === 'nouvelle').length,
      critiques: alertes.filter(a => ['critique', 'majeure'].includes(a.gravite)).length,
    },
  }
}

export async function dgComparaison(
  client: SupabaseClient,
  params: { cycleId?: string | null; missionAId?: string | null; missionBId?: string | null },
) {
  const cycle = await resoudreCycleSituation(client, params.cycleId)
  if (!cycle) return { cycle: null, comparaison: null }
  let missionA = params.missionAId || null
  let missionB = params.missionBId || null
  if (!missionA || !missionB) {
    const { data: missions } = await client
      .from('usoap_missions')
      .select('id, type_mission, date_fin, ordre_sequence')
      .eq('cycle_id', cycle.id)
      .eq('statut', 'realisee')
      .order('ordre_sequence', { ascending: false })
    const liste = missions ?? []
    if (liste.length >= 2) {
      missionB = missionB || liste[0].id
      missionA = missionA || liste[1].id
    } else {
      return { cycle, comparaison: null, message: 'Au moins deux missions réalisées sont nécessaires pour comparer.' }
    }
  }
  const comparaison = await comparerMissions(client, { missionAId: missionA as string, missionBId: missionB as string, cycleId: cycle.id })
  return { cycle, comparaison }
}
