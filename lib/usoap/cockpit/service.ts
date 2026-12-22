// lib/usoap/cockpit/service.ts
// Service du cockpit PAC : charge les données réelles du cycle, agrège les
// indicateurs via cockpit/pac.ts (pur) et expose le drill-down par EC.
// Aucun indicateur n'est saisi ni stocké ici : tout est dérivé.

import type { SupabaseClient } from '@supabase/supabase-js'
import { calculerEtatEi, listerSnapshotsEi } from '@/lib/usoap/ei/service'
import {
  calculerIndicateursPac,
  construireGraphiquesPac,
  ordreEtapeAtteinteMax,
  estPacEnRetard,
  type PacCockpit,
  type DeficienceCockpit,
} from '@/lib/usoap/cockpit/pac'
import { ErreurUsoap, type CycleUsoap } from '@/lib/usoap/types'
import { EC_CODES } from '@/lib/usoap/constantes'

export interface CycleSituation {
  id: string
  code: string
  libelle: string
  statut: string
  date_ouverture: string | null
  date_cloture: string | null
  edition_id: string | null
  code_edition: string | null
  revision: string | null
  edition_libelle?: string | null
  nb_icvm_realisees?: number
  date_derniere_icvm?: string | null
  date_dernier_full_scope?: string | null
  reference_dernier_full_scope?: string | null
  date_prochaine_mission_confirmee?: string | null
  libelle_prochaine_mission_confirmee?: string | null
  reference_prochaine_mission_confirmee?: string | null
  [cle: string]: unknown
}

export async function resoudreCycleSituation(
  client: SupabaseClient,
  cycleId?: string | null,
): Promise<CycleSituation | null> {
  if (cycleId) {
    const { data, error } = await client
      .from('v_usoap_cycles_situation')
      .select('*')
      .eq('id', cycleId)
      .maybeSingle()
    if (error) throw new ErreurUsoap(`Lecture du cycle impossible : ${error.message}`, 500)
    return (data as CycleSituation | null) ?? null
  }
  const { data: enCours, error } = await client
    .from('v_usoap_cycles_situation')
    .select('*')
    .eq('statut', 'en_cours')
    .order('date_ouverture', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error) throw new ErreurUsoap(`Lecture du cycle en cours impossible : ${error.message}`, 500)
  if (enCours) return enCours as CycleSituation
  const { data: dernier } = await client
    .from('v_usoap_cycles_situation')
    .select('*')
    .order('date_ouverture', { ascending: false })
    .limit(1)
    .maybeSingle()
  return (dernier as CycleSituation | null) ?? null
}

export async function chargerPacsCockpit(
  client: SupabaseClient,
  cycleId: string,
): Promise<PacCockpit[]> {
  const { data: pacs, error } = await client
    .from('usoap_pac')
    .select('*')
    .eq('cycle_id', cycleId)
    .is('deleted_at', null)
    .order('created_at', { ascending: true })
  if (error) throw new ErreurUsoap(`Lecture des PAC impossible : ${error.message}`, 500)
  const liste = pacs ?? []
  if (liste.length === 0) return []
  const ids = liste.map(p => p.id)
  const [etapes, defs, structs, structures] = await Promise.all([
    client.from('usoap_pac_etapes').select('*').in('pac_id', ids).order('ordre'),
    client.from('usoap_pac_deficiences').select('pac_id, deficience_id, role').in('pac_id', ids),
    client.from('usoap_pac_structures').select('pac_id, structure_id, role').in('pac_id', ids),
    client.from('usoap_structures').select('id, nom'),
  ])
  const nomStructure = new Map((structures.data ?? []).map(s => [s.id, s as { id: string; nom: string }]))
  const defIds = Array.from(new Set((defs.data ?? []).map(d => d.deficience_id).filter(Boolean)))
  const defsEc = defIds.length > 0
    ? await client.from('usoap_deficiences').select('id, ec_code').in('id', defIds)
    : { data: [] as Array<{ id: string; ec_code: string }> }
  const ecParDef = new Map((defsEc.data ?? []).map(d => [d.id, d.ec_code]))
  return liste.map(p => {
    const liensDef = (defs.data ?? []).filter(d => d.pac_id === p.id)
    const ecLies = Array.from(new Set(liensDef.map(d => ecParDef.get(d.deficience_id)).filter(Boolean))) as string[]
    return {
      ...p,
      etapes: (etapes.data ?? []).filter(e => e.pac_id === p.id),
      liens_deficiences: liensDef,
      liens_structures: (structs.data ?? []).filter(s => s.pac_id === p.id),
      ec_lies: ecLies,
      structure: p.responsable_structure_id ? (nomStructure.get(p.responsable_structure_id) ?? null) : null,
    }
  }) as PacCockpit[]
}

export async function chargerDeficiencesCockpit(client: SupabaseClient, cycleId: string) {
  const { data, error } = await client
    .from('usoap_deficiences')
    .select('*')
    .eq('cycle_id', cycleId)
    .order('created_at', { ascending: true })
  if (error) throw new ErreurUsoap(`Lecture des déficiences impossible : ${error.message}`, 500)
  return (data ?? []) as Array<DeficienceCockpit & Record<string, unknown>>
}

export async function chargerStructures(client: SupabaseClient) {
  const { data, error } = await client
    .from('usoap_structures')
    .select('*')
    .eq('actif', true)
    .order('nom')
  if (error) throw new ErreurUsoap(`Lecture des structures impossible : ${error.message}`, 500)
  return data ?? []
}

export async function chargerAlertesCycle(client: SupabaseClient, cycleId: string) {
  const { data, error } = await client
    .from('usoap_alertes')
    .select('*')
    .eq('cycle_id', cycleId)
    .order('created_at', { ascending: false })
  if (error) throw new ErreurUsoap(`Lecture des alertes impossible : ${error.message}`, 500)
  return data ?? []
}

export async function chargerCockpitPac(
  client: SupabaseClient,
  params: { cycleId?: string | null },
) {
  const cycle = await resoudreCycleSituation(client, params.cycleId)
  if (!cycle) {
    return {
      cycle: null,
      date_reference: new Date().toISOString().slice(0, 10),
      compteurs: null,
      taux: null,
      graphiques: null,
      ei: { officiel: null, interne: null },
      alertes: [],
      missions: [],
      deficiences: [],
      pacs: [],
    }
  }
  const aujourdHui = new Date().toISOString().slice(0, 10)
  const [pacs, deficiences, structures, alertes, ei, missions] = await Promise.all([
    chargerPacsCockpit(client, cycle.id),
    chargerDeficiencesCockpit(client, cycle.id),
    chargerStructures(client),
    chargerAlertesCycle(client, cycle.id),
    calculerEtatEi(client, { cycleId: cycle.id, editionId: String(cycle.edition_id) }).catch(() => ({ officiel: null, interne: null } as any)),
    client.from('usoap_missions').select('*').eq('cycle_id', cycle.id).order('ordre_sequence'),
  ])
  const indicateurs = calculerIndicateursPac(pacs, deficiences, aujourdHui)
  const graphiques = construireGraphiquesPac({
    pacs: pacs,
    deficiences,
    structures: (structures ?? []).map(s => ({ id: s.id, nom: s.nom })),
    aujourdHui,
  })
  return {
    cycle,
    date_reference: aujourdHui,
    compteurs: indicateurs.compteurs,
    taux: indicateurs.taux,
    graphiques,
    ei,
    alertes,
    missions: missions.data ?? [],
    deficiences,
    pacs,
  }
}

export async function chargerDetailEc(
  client: SupabaseClient,
  params: { cycleId?: string | null; ec: string },
) {
  const ec = params.ec.toUpperCase()
  if (!(EC_CODES as readonly string[]).includes(ec)) {
    throw new ErreurUsoap('Élément critique inconnu (EC-1 à EC-8 attendu).', 400, 'EC_INCONNU')
  }
  const cycle = await resoudreCycleSituation(client, params.cycleId)
  if (!cycle) throw new ErreurUsoap('Aucun cycle USOAP n\'est enregistré.', 404, 'CYCLE_INTROUVABLE')
  const editionId = String(cycle.edition_id)
  const [versionsRes, deficiences, pacs, structures, alertes, ei, synthese] = await Promise.all([
    client
      .from('usoap_pq_versions')
      .select('*, pq:usoap_pq(id, code_canonique)')
      .eq('edition_id', editionId)
      .eq('ec_code', ec)
      .eq('statut_ligne', 'active')
      .order('ordre'),
    chargerDeficiencesCockpit(client, cycle.id),
    chargerPacsCockpit(client, cycle.id),
    chargerStructures(client),
    chargerAlertesCycle(client, cycle.id),
    calculerEtatEi(client, { cycleId: cycle.id, editionId }).catch(() => ({ officiel: null, interne: null } as any)),
    client.from('v_usoap_ec_synthese').select('*').eq('cycle_id', cycle.id).eq('ec_code', ec).maybeSingle(),
  ])
  const versions = versionsRes.data ?? []
  const pqIds = versions.map(v => v.pq_id)
  const [evals, resultats] = await Promise.all([
    pqIds.length > 0
      ? client.from('usoap_evaluations').select('*').eq('cycle_id', cycle.id).in('pq_id', pqIds)
      : Promise.resolve({ data: [] as any[] }),
    pqIds.length > 0
      ? client.from('usoap_resultats_officiels').select('*').eq('cycle_id', cycle.id).eq('actif', true).in('pq_id', pqIds).order('date_resultat', { ascending: false })
      : Promise.resolve({ data: [] as any[] }),
  ])
  const evalParPq = new Map((evals.data ?? []).map(e => [e.pq_id, e]))
  const resParPq = new Map<string, any>()
  for (const r of resultats.data ?? []) if (!resParPq.has(r.pq_id)) resParPq.set(r.pq_id, r)
  const pacsEc = pacs.filter(p => p.ec_principal === ec)
  const defsEc = deficiences.filter(d => d.ec_code === ec)

  const preuveIds = new Set<string>()
  if (pqIds.length > 0) {
    const { data: liens } = await client
      .from('usoap_pq_preuves')
      .select('preuve_id')
      .in('pq_id', pqIds)
      .eq('statut_lien', 'actif')
    for (const l of liens ?? []) preuveIds.add(l.preuve_id)
  }
  for (const p of pacsEc) {
    const { data: liens } = await client
      .from('usoap_pac_preuves')
      .select('preuve_id')
      .eq('pac_id', p.id)
    for (const l of liens ?? []) preuveIds.add(l.preuve_id)
  }
  let preuves: any[] = []
  if (preuveIds.size > 0) {
    const { data } = await client.from('usoap_preuves').select('*').in('id', Array.from(preuveIds)).is('deleted_at', null)
    preuves = data ?? []
  }

  return {
    cycle,
    ec_code: ec,
    synthese: synthese.data ?? null,
    ei: {
      officiel: ei.officiel?.par_ec?.[ec] ?? null,
      interne: ei.interne?.par_ec?.[ec] ?? null,
    },
    pq: versions.map(v => ({
      ...v,
      evaluation: evalParPq.get(v.pq_id) ?? null,
      resultat_officiel: resParPq.get(v.pq_id) ?? null,
    })),
    deficiences: defsEc,
    pacs: pacsEc.map(p => ({
      ...p,
      en_retard: estPacEnRetard(p, new Date().toISOString().slice(0, 10)),
      etape_atteinte: ordreEtapeAtteinteMax(p),
    })),
    structures: structures.map(s => ({
      id: s.id,
      nom: s.nom,
      pacs: pacsEc.filter(p => p.responsable_structure_id === s.id).map(p => p.id),
      pacs_en_retard: pacsEc.filter(p => p.responsable_structure_id === s.id && estPacEnRetard(p, new Date().toISOString().slice(0, 10))).length,
    })).filter(s => s.pacs.length > 0),
    preuves,
    alertes: alertes.filter(a => a.ec_code === ec),
  }
}

export async function chargerSeriesEi(
  client: SupabaseClient,
  params: { cycleId?: string | null; type?: string | null; portee?: string | null; ec?: string | null },
) {
  const cycle = await resoudreCycleSituation(client, params.cycleId)
  if (!cycle) return { cycle: null, series: [] }
  const series = await listerSnapshotsEi(client, {
    cycleId: cycle.id,
    type: params.type,
    portee: params.portee,
    ec: params.ec,
    limite: 1000,
  })
  return { cycle, series }
}

export async function chargerSituationCycle(client: SupabaseClient, cycleId?: string | null) {
  const cycle = await resoudreCycleSituation(client, cycleId)
  if (!cycle) return { cycle: null, missions: [], edition: null }
  const [missions, edition] = await Promise.all([
    client.from('usoap_missions').select('*').eq('cycle_id', cycle.id).order('ordre_sequence'),
    client.from('usoap_editions').select('*').eq('id', cycle.edition_id).maybeSingle(),
  ])
  return { cycle, missions: missions.data ?? [], edition: edition.data ?? null }
}

export type CycleUsoapComplet = CycleUsoap
