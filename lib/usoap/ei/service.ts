// lib/usoap/ei/service.ts
// Persistance et lecture des snapshots EI. Le calcul reste dans moteur.ts
// (fonctions pures). Aucune contamination officiel/interne.

import type { SupabaseClient } from '@supabase/supabase-js'
import {
  calculerTousSnapshotsEi,
  filtrerPopulation,
  type EvaluationInternePq,
  type PqPopulation,
  type ResultatOfficielPq,
  type SnapshotEiCalcule,
} from '@/lib/usoap/ei/moteur'
import { FORMULE_EI_VERSION, type EcCode } from '@/lib/usoap/constantes'
import { ErreurUsoap, type ActeurUsoap } from '@/lib/usoap/types'

export interface PopulationDetaillee {
  population: PqPopulation[]
  versionParPq: Map<string, string>
  numeroParPq: Map<string, string>
}

export async function chargerPopulation(client: SupabaseClient, editionId: string): Promise<PopulationDetaillee> {
  const { data, error } = await client
    .from('usoap_pq_versions')
    .select('id, pq_id, numero_affiche, ec_code, ppq')
    .eq('edition_id', editionId)
    .eq('statut_ligne', 'active')
    .order('ordre', { ascending: true })
  if (error) throw new ErreurUsoap(`Chargement du référentiel impossible : ${error.message}`, 500)
  const population: PqPopulation[] = []
  const versionParPq = new Map<string, string>()
  const numeroParPq = new Map<string, string>()
  for (const v of data ?? []) {
    population.push({ pq_id: v.pq_id, numero: v.numero_affiche, ec_code: v.ec_code, ppq: !!v.ppq })
    versionParPq.set(v.pq_id, v.id)
    numeroParPq.set(v.pq_id, v.numero_affiche)
  }
  return { population, versionParPq, numeroParPq }
}

type LigneResultat = {
  pq_id: string
  statut_officiel: string
  date_resultat?: string | null
  valide_le?: string | null
  created_at?: string | null
  mission_id?: string | null
}

function derniersParPq<T extends LigneResultat>(lignes: T[]): Map<string, T> {
  const map = new Map<string, T>()
  for (const ligne of lignes) {
    const existant = map.get(ligne.pq_id)
    if (!existant) {
      map.set(ligne.pq_id, ligne)
      continue
    }
    const dateNouvelle = ligne.date_resultat || ligne.valide_le || ligne.created_at || ''
    const dateExistante = existant.date_resultat || existant.valide_le || existant.created_at || ''
    if (dateNouvelle > dateExistante || (dateNouvelle === dateExistante && (ligne.created_at || '') > (existant.created_at || ''))) {
      map.set(ligne.pq_id, ligne)
    }
  }
  return map
}

async function chargerResultatsOfficiels(client: SupabaseClient, cycleId: string) {
  const { data, error } = await client
    .from('usoap_resultats_officiels')
    .select('*')
    .eq('cycle_id', cycleId)
    .eq('actif', true)
    .eq('statut_enregistrement', 'valide')
  if (error) throw new ErreurUsoap(`Résultats officiels illisibles : ${error.message}`, 500)
  return data ?? []
}

export async function chargerEvaluationsInternes(client: SupabaseClient, cycleId: string, editionId: string) {
  const { data, error } = await client
    .from('usoap_evaluations')
    .select('*')
    .eq('cycle_id', cycleId)
    .eq('edition_id', editionId)
  if (error) throw new ErreurUsoap(`Évaluations internes illisibles : ${error.message}`, 500)
  const map = new Map<string, EvaluationInternePq>()
  for (const e of data ?? []) {
    map.set(e.pq_id, {
      pq_id: e.pq_id,
      statut_interne: e.statut_interne,
      statut_interne_valide: e.statut_interne_valide,
      etat_cycle_vie: e.etat_cycle_vie,
      a_reviser: e.a_reviser,
      justification: e.justification,
    })
  }
  return map
}

export interface RecalculEiParams {
  cycleId: string
  editionId: string
  missionId?: string | null
  type?: 'officiel' | 'interne' | 'tous'
  declencheur:
    | 'mission_officielle'
    | 'resultat_officiel_valide'
    | 'resultat_officiel_corrige'
    | 'evaluation_interne_validee'
    | 'edition_activee'
    | 'recalcul_manuel'
  acteur?: ActeurUsoap | null
  sourceEvenementId?: string | null
  /** Pour les recalculs périodiques : ne pas empiler de snapshots identiques. */
  ignorerInchanges?: boolean
}

function preparerLignesSnapshot(
  snapshots: SnapshotEiCalcule[],
  params: {
    cycleId: string
    editionId: string
    missionId: string | null
    missionOnly: boolean
    declencheur: RecalculEiParams['declencheur']
    acteur?: ActeurUsoap | null
    sourceEvenementId?: string | null
  },
) {
  return snapshots.map(s => ({
    cycle_id: params.cycleId,
    edition_id: params.editionId,
    mission_id: params.missionOnly ? params.missionId : null,
    type_ei: s.type_ei,
    portee: s.portee,
    ec_code: s.ec_code,
    ppq_only: s.ppq_only,
    portee_calcul: params.missionOnly ? 'mission' : 'cumul_cycle',
    nb_satisfaisantes: s.nb_satisfaisantes,
    nb_non_satisfaisantes: s.nb_non_satisfaisantes,
    nb_non_applicables: s.nb_non_applicables,
    nb_non_evaluees: s.nb_non_evaluees,
    nb_applicables: s.nb_applicables,
    valeur: s.valeur,
    taux_couverture: s.taux_couverture,
    formule_version: FORMULE_EI_VERSION,
    declencheur: params.declencheur,
    source_evenement_id: params.sourceEvenementId ?? null,
    calcule_par: params.acteur?.userId ?? null,
    calcule_le: new Date().toISOString(),
    details: s.details,
  }))
}

export async function recalculerEtStockerEi(client: SupabaseClient, params: RecalculEiParams) {
  const { population } = await chargerPopulation(client, params.editionId)
  const resultats = await chargerResultatsOfficiels(client, params.cycleId)
  const evaluations = await chargerEvaluationsInternes(client, params.cycleId, params.editionId)

  const resultatsCumul = derniersParPq(resultats)
  const type = params.type || 'tous'
  const lignes: Record<string, unknown>[] = []

  if (type === 'officiel' || type === 'tous') {
    const snapshotsOfficiels = calculerTousSnapshotsEi({
      type: 'officiel',
      portee_calcul: 'cumul_cycle',
      population,
      resultats_officiels: new Map(
        Array.from(resultatsCumul.entries()).map(([pqId, r]) => [pqId, r.statut_officiel]),
      ),
    })
    lignes.push(...preparerLignesSnapshot(snapshotsOfficiels, {
      cycleId: params.cycleId,
      editionId: params.editionId,
      missionId: null,
      missionOnly: false,
      declencheur: params.declencheur,
      acteur: params.acteur,
      sourceEvenementId: params.sourceEvenementId,
    }))

    if (params.missionId) {
      const { data: perimetre } = await client
        .from('usoap_mission_pq')
        .select('pq_id, incluse, pq_version_id')
        .eq('mission_id', params.missionId)
      const popMission = perimetre && perimetre.length > 0
        ? population.filter(p => perimetre.some(m => m.pq_id === p.pq_id && m.incluse !== false))
        : filtrerPopulation(population, {})
      const resultatsMission = resultats.filter(r => r.mission_id === params.missionId)
      const mapMission = derniersParPq(resultatsMission)
      const snapshotsMission = calculerTousSnapshotsEi({
        type: 'officiel',
        portee_calcul: 'mission',
        population: popMission,
        resultats_officiels: new Map(Array.from(mapMission.entries()).map(([pqId, r]) => [pqId, r.statut_officiel])),
      })
      lignes.push(...preparerLignesSnapshot(snapshotsMission, {
        cycleId: params.cycleId,
        editionId: params.editionId,
        missionId: params.missionId,
        missionOnly: true,
        declencheur: params.declencheur,
        acteur: params.acteur,
        sourceEvenementId: params.sourceEvenementId,
      }))
    }
  }

  if (type === 'interne' || type === 'tous') {
    const snapshotsInternes = calculerTousSnapshotsEi({
      type: 'interne',
      portee_calcul: 'cumul_cycle',
      population,
      evaluations_internes: evaluations,
    })
    lignes.push(...preparerLignesSnapshot(snapshotsInternes, {
      cycleId: params.cycleId,
      editionId: params.editionId,
      missionId: null,
      missionOnly: false,
      declencheur: params.declencheur,
      acteur: params.acteur,
      sourceEvenementId: params.sourceEvenementId,
    }))
  }

  let aInserer = lignes
  let ignores = 0
  if (params.ignorerInchanges && lignes.length > 0) {
    const { data: derniers } = await client
      .from('v_usoap_ei_courant')
      .select('*')
      .eq('cycle_id', params.cycleId)
      .eq('edition_id', params.editionId)
    const cle = (r: any) => [
      r.type_ei, r.portee, r.ec_code ?? '', r.ppq_only ? '1' : '0', r.portee_calcul,
    ].join('|')
    const parCle = new Map((derniers ?? []).map((r: any) => [cle(r), r]))
    const norm = (v: unknown) => (v === null || v === undefined ? '' : String(Number(v)))
    aInserer = lignes.filter((ligne: any) => {
      const precedent: any = parCle.get(cle(ligne))
      if (!precedent) return true
      const identique = norm(precedent.valeur) === norm(ligne.valeur)
        && norm(precedent.taux_couverture) === norm(ligne.taux_couverture)
        && Number(precedent.nb_satisfaisantes || 0) === Number(ligne.nb_satisfaisantes || 0)
        && Number(precedent.nb_non_satisfaisantes || 0) === Number(ligne.nb_non_satisfaisantes || 0)
        && Number(precedent.nb_non_applicables || 0) === Number(ligne.nb_non_applicables || 0)
        && Number(precedent.nb_non_evaluees || 0) === Number(ligne.nb_non_evaluees || 0)
        && Number(precedent.nb_applicables || 0) === Number(ligne.nb_applicables || 0)
      if (identique) ignores += 1
      return !identique
    })
  }

  for (let i = 0; i < aInserer.length; i += 100) {
    const { error } = await client.from('usoap_ei_snapshots').insert(aInserer.slice(i, i + 100))
    if (error) throw new ErreurUsoap(`Enregistrement des snapshots EI impossible : ${error.message}`, 500)
  }
  return {
    nb_snapshots: aInserer.length,
    nb_ignores_inchanges: ignores,
    resultats_cumul: resultatsCumul.size,
    evaluations: evaluations.size,
  }
}

export interface EtatEi {
  officiel: {
    disponible: boolean
    domaine: SnapshotEiCalcule
    par_ec: Record<string, SnapshotEiCalcule>
    ppq: SnapshotEiCalcule
  } | null
  interne: {
    disponible: boolean
    domaine: SnapshotEiCalcule
    par_ec: Record<string, SnapshotEiCalcule>
    ppq: SnapshotEiCalcule
  }
}

function organiser(snapshots: SnapshotEiCalcule[]) {
  const domaine = snapshots.find(s => s.portee === 'domaine')!
  const ppq = snapshots.find(s => s.portee === 'ppq')!
  const par_ec: Record<string, SnapshotEiCalcule> = {}
  for (const s of snapshots.filter(x => x.portee === 'ec' && x.ec_code)) {
    par_ec[s.ec_code as EcCode] = s
  }
  return { disponible: domaine.disponible, domaine, par_ec, ppq }
}

/**
 * Fallback EI officiel agrégé : lorsque les rapports officiels OACI ne
 * fournissent que des EI par domaine/EC (sans résultat par PQ), on expose le
 * dernier snapshot officiel importé en le marquant clairement dans ses details
 * (`agregat_officiel = true`, source du rapport). Aucun résultat par PQ n'est
 * inventé.
 */
async function chargerEiOfficielAgrege(
  client: SupabaseClient,
  cycleId: string,
  editionId: string,
): Promise<EtatEi['officiel'] | null> {
  const { data, error } = await client
    .from('usoap_ei_snapshots')
    .select('*')
    .eq('cycle_id', cycleId)
    .eq('edition_id', editionId)
    .eq('type_ei', 'officiel')
    .eq('portee_calcul', 'mission')
    .order('calcule_le', { ascending: false })
    .limit(200)
  if (error || !data) return null
  const lignes = (data as any[]).filter(l =>
    l.details && l.details.agregat_officiel === true && l.details.perimetre_audit === 'AGA',
  )
  if (lignes.length === 0) return null
  const domaineLigne = lignes.find(l => l.portee === 'domaine' && l.valeur !== null && l.valeur !== undefined)
  if (!domaineLigne) return null
  const versSnapshot = (ligne: any, portee: 'domaine' | 'ec' | 'ppq', ec: EcCode | null): SnapshotEiCalcule => ({
    type_ei: 'officiel',
    portee,
    ec_code: ec,
    ppq_only: false,
    portee_calcul: 'mission',
    nb_satisfaisantes: Number(ligne.nb_satisfaisantes) || 0,
    nb_non_satisfaisantes: Number(ligne.nb_non_satisfaisantes) || 0,
    nb_non_applicables: Number(ligne.nb_non_applicables) || 0,
    nb_non_evaluees: Number(ligne.nb_non_evaluees) || 0,
    nb_applicables: Number(ligne.nb_applicables) || 0,
    valeur: ligne.valeur !== null && ligne.valeur !== undefined ? Number(ligne.valeur) : null,
    taux_couverture: ligne.taux_couverture !== null && ligne.taux_couverture !== undefined ? Number(ligne.taux_couverture) : null,
    formule_version: ligne.formule_version || FORMULE_EI_VERSION,
    disponible: true,
    details: {
      population: 0,
      pq_satisfaisantes: [],
      pq_non_satisfaisantes: [],
      pq_non_evaluees: [],
      pq_non_applicables: [],
      pq_ids: [],
      ...(ligne.details || {}),
    },
  })
  const par_ec: Record<string, SnapshotEiCalcule> = {}
  for (const ligne of lignes.filter(l => l.portee === 'ec' && l.ec_code && l.valeur !== null && l.valeur !== undefined)) {
    if (!par_ec[ligne.ec_code]) par_ec[ligne.ec_code] = versSnapshot(ligne, 'ec', ligne.ec_code as EcCode)
  }
  const domaine = versSnapshot(domaineLigne, 'domaine', null)
  const ppq: SnapshotEiCalcule = {
    ...domaine,
    portee: 'ppq',
    ppq_only: true,
    valeur: null,
    disponible: false,
    details: { ...domaine.details, note: 'Pas de valeur PPQ distincte dans le rapport OACI agrégé.' },
  }
  return { disponible: true, domaine, par_ec, ppq }
}

export async function calculerEtatEi(client: SupabaseClient, params: { cycleId: string; editionId: string }): Promise<EtatEi> {
  const { population } = await chargerPopulation(client, params.editionId)
  const resultats = await chargerResultatsOfficiels(client, params.cycleId)
  const evaluations = await chargerEvaluationsInternes(client, params.cycleId, params.editionId)
  const mapRes = derniersParPq(resultats)
  const officielSnapshots = calculerTousSnapshotsEi({
    type: 'officiel',
    portee_calcul: 'cumul_cycle',
    population,
    resultats_officiels: new Map(Array.from(mapRes.entries()).map(([pqId, r]) => [pqId, r.statut_officiel])),
  })
  const interneSnapshots = calculerTousSnapshotsEi({
    type: 'interne',
    portee_calcul: 'cumul_cycle',
    population,
    evaluations_internes: evaluations,
  })
  const officielOrganise = organiser(officielSnapshots)
  const interneOrganise = organiser(interneSnapshots)
  if (mapRes.size === 0) {
    const agrege = await chargerEiOfficielAgrege(client, params.cycleId, params.editionId).catch(() => null)
    if (agrege) return { officiel: agrege, interne: interneOrganise }
  }
  return {
    officiel: mapRes.size > 0 ? officielOrganise : null,
    interne: interneOrganise,
  }
}

export async function listerSnapshotsEi(
  client: SupabaseClient,
  params: { cycleId: string; type?: string | null; portee?: string | null; ec?: string | null; limite?: number },
) {
  let requete = client
    .from('v_usoap_ei_series')
    .select('*')
    .eq('cycle_id', params.cycleId)
    .order('calcule_le', { ascending: true })
  if (params.type) requete = requete.eq('type_ei', params.type)
  if (params.portee) requete = requete.eq('portee', params.portee)
  if (params.ec) requete = requete.eq('ec_code', params.ec)
  if (params.limite) requete = requete.limit(params.limite)
  const { data, error } = await requete
  if (error) throw new ErreurUsoap(`Lecture des séries EI impossible : ${error.message}`, 500)
  // Les anciens imports agrégés sans périmètre explicite (mélangeant tous les
  // domaines OACI) sont ignorés : seuls les snapshots de périmètre AGA font foi.
  // Les snapshots sans valeur (recalculs sans donnée) ne sont pas des points
  // de série : l'état courant est exposé séparément par calculerEtatEi.
  return ((data ?? []) as any[]).filter(r => {
    if (r.valeur === null || r.valeur === undefined) return false
    const d = r.details || {}
    if (d.import_oaci === true && d.agregat_officiel === true) return d.perimetre_audit === 'AGA'
    return true
  })
}
