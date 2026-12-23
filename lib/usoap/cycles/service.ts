// lib/usoap/cycles/service.ts
// Cycles USOAP CMA, missions officielles OACI (Full Scope / ICVM), résultats
// officiels et déficiences. Les faits officiels ne sont jamais écrits par
// l'IA ni par les évaluations internes.

import type { SupabaseClient } from '@supabase/supabase-js'
import { USOAP_DOMAINE_DEFAUT, type EcCode } from '@/lib/usoap/constantes'
import { journaliserAudit, emettreEvenement } from '@/lib/usoap/audit'
import { recalculerEtStockerEi } from '@/lib/usoap/ei/service'
import { evaluerAlertes } from '@/lib/usoap/alertes/service'
import { enrichirCycleSituation } from '@/lib/usoap/cockpit/service'
import {
  ErreurUsoap,
  type ActeurUsoap,
  type CycleUsoap,
  type DeficienceUsoap,
  type MissionUsoap,
  type ResultatOfficielUsoap,
} from '@/lib/usoap/types'

export async function listerCycles(client: SupabaseClient, domaine = USOAP_DOMAINE_DEFAUT) {
  const { data, error } = await client
    .from('v_usoap_cycles_situation')
    .select('*')
    .eq('domaine_code', domaine)
    .order('date_ouverture', { ascending: false })
  if (error) throw new ErreurUsoap(`Lecture des cycles impossible : ${error.message}`, 500)
  const enrichis = await Promise.all((data ?? []).map(c => enrichirCycleSituation(client, c as any)))
  return (enrichis.filter(Boolean) as typeof data) ?? []
}

export async function obtenirCycle(client: SupabaseClient, cycleId: string): Promise<CycleUsoap> {
  const { data, error } = await client.from('usoap_cycles').select('*').eq('id', cycleId).maybeSingle()
  if (error) throw new ErreurUsoap(`Lecture du cycle impossible : ${error.message}`, 500)
  if (!data) throw new ErreurUsoap('Cycle USOAP introuvable.', 404, 'CYCLE_INTROUVABLE')
  return data as CycleUsoap
}

export async function creerCycle(
  client: SupabaseClient,
  params: {
    code: string
    libelle: string
    editionId?: string | null
    dateOuverture?: string | null
    acteur: ActeurUsoap
  },
): Promise<CycleUsoap> {
  let editionId = params.editionId || null
  if (!editionId) {
    const { data: active } = await client
      .from('usoap_editions')
      .select('id')
      .eq('domaine_code', USOAP_DOMAINE_DEFAUT)
      .eq('statut', 'active')
      .maybeSingle()
    if (!active) {
      throw new ErreurUsoap('Aucune édition active du référentiel : importez et activez une édition d\'abord.', 409, 'AUCUNE_EDITION_ACTIVE')
    }
    editionId = active.id
  } else {
    const { data: edition } = await client.from('usoap_editions').select('id, statut').eq('id', editionId).maybeSingle()
    if (!edition) throw new ErreurUsoap('Édition du référentiel introuvable.', 404, 'EDITION_INTROUVABLE')
  }
  const { data, error } = await client
    .from('usoap_cycles')
    .insert({
      domaine_code: USOAP_DOMAINE_DEFAUT,
      code: params.code.trim(),
      libelle: params.libelle.trim(),
      statut: 'en_cours',
      date_ouverture: params.dateOuverture || new Date().toISOString().slice(0, 10),
      edition_id: editionId,
      created_by: params.acteur.userId,
    })
    .select('*')
    .single()
  if (error || !data) {
    if (String(error?.message || '').includes('idx_usoap_cycles_en_cours_unique')) {
      throw new ErreurUsoap('Un cycle est déjà en cours pour ce domaine. Clôturez-le avant d\'en ouvrir un nouveau.', 409, 'CYCLE_DEJA_EN_COURS')
    }
    if (String(error?.message || '').includes('duplicate key')) {
      throw new ErreurUsoap('Ce code de cycle existe déjà.', 409, 'CODE_CYCLE_DOUBLE')
    }
    throw new ErreurUsoap(`Création du cycle impossible : ${error?.message}`, 500)
  }
  await journaliserAudit(client, {
    acteur: params.acteur,
    action: 'creation_cycle',
    entiteType: 'cycle',
    entiteId: data.id,
    apres: { code: params.code, edition_id: editionId },
  })
  await emettreEvenement(client, {
    cycleId: data.id,
    typeEvenement: 'cycle_ouvert',
    entiteType: 'cycle',
    entiteId: data.id,
    payload: { code: params.code, edition_id: editionId },
    acteur: params.acteur,
  })
  return data as CycleUsoap
}

export async function modifierCycle(
  client: SupabaseClient,
  cycleId: string,
  patch: { libelle?: string; code?: string; dateOuverture?: string | null; editionId?: string | null },
  acteur: ActeurUsoap,
) {
  const avant = await obtenirCycle(client, cycleId)
  const maj: Record<string, unknown> = { updated_at: new Date().toISOString() }
  if (patch.libelle !== undefined) maj.libelle = patch.libelle.trim()
  if (patch.code !== undefined) maj.code = patch.code.trim()
  if (patch.dateOuverture !== undefined) maj.date_ouverture = patch.dateOuverture
  if (patch.editionId !== undefined) {
    const { data: edition } = await client.from('usoap_editions').select('id').eq('id', patch.editionId).maybeSingle()
    if (!edition) throw new ErreurUsoap('Édition du référentiel introuvable.', 404, 'EDITION_INTROUVABLE')
    maj.edition_id = patch.editionId
  }
  const { data, error } = await client.from('usoap_cycles').update(maj).eq('id', cycleId).select('*').single()
  if (error) throw new ErreurUsoap(`Modification du cycle impossible : ${error.message}`, 500)
  await journaliserAudit(client, {
    acteur,
    action: 'modification_cycle',
    entiteType: 'cycle',
    entiteId: cycleId,
    avant: { code: avant.code, libelle: avant.libelle, edition_id: avant.edition_id },
    apres: maj,
  })
  return data as CycleUsoap
}

export async function cloturerCycle(
  client: SupabaseClient,
  cycleId: string,
  acteur: ActeurUsoap,
  motif?: string | null,
): Promise<CycleUsoap> {
  const cycle = await obtenirCycle(client, cycleId)
  if (cycle.statut !== 'en_cours') throw new ErreurUsoap('Ce cycle n\'est pas en cours.', 409, 'CYCLE_NON_ACTIF')
  const dateCloture = new Date().toISOString().slice(0, 10)
  const { data, error } = await client
    .from('usoap_cycles')
    .update({ statut: 'cloture', date_cloture: dateCloture, valide_par: acteur.userId, valide_le: new Date().toISOString() })
    .eq('id', cycleId)
    .select('*')
    .single()
  if (error || !data) throw new ErreurUsoap(`Clôture du cycle impossible : ${error?.message}`, 500)
  await journaliserAudit(client, {
    acteur,
    action: 'cloture_cycle',
    entiteType: 'cycle',
    entiteId: cycleId,
    avant: { statut: cycle.statut },
    apres: { statut: 'cloture', date_cloture: dateCloture },
    motif: motif || null,
  })
  await emettreEvenement(client, {
    cycleId,
    typeEvenement: 'cycle_cloture',
    entiteType: 'cycle',
    entiteId: cycleId,
    payload: { date_cloture: dateCloture },
    acteur,
  })
  return data as CycleUsoap
}

export async function listerMissions(client: SupabaseClient, cycleId: string) {
  const { data, error } = await client
    .from('usoap_missions')
    .select('*')
    .eq('cycle_id', cycleId)
    .order('ordre_sequence', { ascending: true })
  if (error) throw new ErreurUsoap(`Lecture des missions impossible : ${error.message}`, 500)
  const missions = (data ?? []) as MissionUsoap[]
  if (missions.length === 0) return []
  const ids = missions.map(m => m.id)
  const { data: perimetres } = await client
    .from('usoap_mission_pq')
    .select('mission_id, pq_id, incluse')
    .in('mission_id', ids)
  return missions.map(m => ({
    ...m,
    nb_pq_perimetre: (perimetres ?? []).filter(p => p.mission_id === m.id && p.incluse !== false).length,
  }))
}

export async function creerMission(
  client: SupabaseClient,
  params: {
    cycleId: string
    typeMission: 'full_scope' | 'icvm'
    titre: string
    codeOaci?: string | null
    dateDebut?: string | null
    dateFin?: string | null
    dateConfirmationOaci?: string | null
    referenceOaci?: string | null
    perimetreType?: 'complet' | 'partiel' | 'cible'
    perimetre?: Record<string, unknown>
    pqIds?: string[]
    observations?: string | null
    statut?: 'confirmee_oaci' | 'realisee'
    acteur: ActeurUsoap
  },
): Promise<MissionUsoap> {
  const cycle = await obtenirCycle(client, params.cycleId)
  if (cycle.statut !== 'en_cours') throw new ErreurUsoap('Impossible d\'ajouter une mission à un cycle clôturé.', 409, 'CYCLE_CLOTURE')
  const { data: existantes } = await client
    .from('usoap_missions')
    .select('id, type_mission, ordre_sequence, statut')
    .eq('cycle_id', params.cycleId)
  const actives = (existantes ?? []).filter(m => m.statut !== 'annulee')
  if (params.typeMission === 'full_scope' && actives.some(m => m.type_mission === 'full_scope')) {
    throw new ErreurUsoap('Un cycle ne comporte qu\'un seul Full Scope : un nouveau Full Scope ouvre un nouveau cycle.', 409, 'FULL_SCOPE_EXISTANT')
  }
  const ordre = params.typeMission === 'full_scope'
    ? 1
    : Math.max(0, ...actives.map(m => Number(m.ordre_sequence) || 0)) + 1
  const statut = params.statut || 'confirmee_oaci'
  if (statut === 'realisee' && !params.dateFin) {
    throw new ErreurUsoap('Une mission réalisée exige une date de fin.', 400, 'DATE_FIN_REQUISE')
  }
  if (statut === 'confirmee_oaci' && !params.dateConfirmationOaci && !params.dateDebut) {
    throw new ErreurUsoap('Une mission confirmée OACI exige une date de confirmation OACI (sinon elle n\'apparaît pas dans la frise).', 400, 'DATE_CONFIRMATION_REQUISE')
  }
  const { data, error } = await client
    .from('usoap_missions')
    .insert({
      cycle_id: params.cycleId,
      type_mission: params.typeMission,
      code_oaci: params.codeOaci || null,
      titre: params.titre.trim(),
      ordre_sequence: ordre,
      date_debut: params.dateDebut || null,
      date_fin: params.dateFin || null,
      date_confirmation_oaci: params.dateConfirmationOaci || null,
      statut,
      edition_id: cycle.edition_id,
      perimetre_type: params.perimetreType || (params.typeMission === 'full_scope' ? 'complet' : 'partiel'),
      perimetre: params.perimetre || {},
      reference_oaci: params.referenceOaci || null,
      observations: params.observations || null,
      cree_par: params.acteur.userId,
      valide_par: statut === 'realisee' ? params.acteur.userId : null,
      valide_le: statut === 'realisee' ? new Date().toISOString() : null,
    })
    .select('*')
    .single()
  if (error || !data) {
    if (String(error?.message || '').includes('idx_usoap_missions_un_full_scope')) {
      throw new ErreurUsoap('Un seul Full Scope actif par cycle.', 409, 'FULL_SCOPE_EXISTANT')
    }
    throw new ErreurUsoap(`Création de la mission impossible : ${error?.message}`, 500)
  }

  // Périmètre explicite des PQ.
  const { data: versions } = await client
    .from('usoap_pq_versions')
    .select('id, pq_id')
    .eq('edition_id', cycle.edition_id)
    .eq('statut_ligne', 'active')
  let cibles = versions ?? []
  const estComplet = params.perimetreType === 'complet' || params.typeMission === 'full_scope'
  if (!estComplet) {
    const pqIds = Array.from(new Set(params.pqIds ?? []))
    if (pqIds.length === 0) {
      throw new ErreurUsoap('Le périmètre d\'une ICVM partielle exige une sélection explicite de PQ.', 400, 'PERIMETRE_PQ_VIDE')
    }
    cibles = cibles.filter(v => pqIds.includes(v.pq_id))
  }
  if (cibles.length > 0) {
    const lignes = cibles.map(v => ({
      mission_id: data.id,
      pq_id: v.pq_id,
      pq_version_id: v.id,
      incluse: true,
    }))
    for (let i = 0; i < lignes.length; i += 100) {
      const { error: errPer } = await client.from('usoap_mission_pq').insert(lignes.slice(i, i + 100))
      if (errPer) throw new ErreurUsoap(`Périmètre de mission impossible : ${errPer.message}`, 500)
    }
  }

  await client
    .from('usoap_missions')
    .update({ perimetre: { ...(params.perimetre || {}), nb_pq: cibles.length, pq_ids: cibles.map(v => v.pq_id) } })
    .eq('id', data.id)

  await journaliserAudit(client, {
    acteur: params.acteur,
    action: 'creation_mission',
    entiteType: 'mission',
    entiteId: data.id,
    apres: { type: params.typeMission, titre: params.titre, nb_pq: cibles.length },
  })
  await emettreEvenement(client, {
    cycleId: params.cycleId,
    typeEvenement: params.typeMission === 'full_scope' ? 'full_scope_cree' : 'icvm_creee',
    entiteType: 'mission',
    entiteId: data.id,
    payload: { ordre, statut, nb_pq: cibles.length, reference_oaci: params.referenceOaci || null },
    acteur: params.acteur,
  })
  return { ...(data as MissionUsoap), perimetre: { ...(data.perimetre || {}), nb_pq: cibles.length } }
}

export async function confirmerMission(
  client: SupabaseClient,
  missionId: string,
  params: { dateConfirmation?: string | null; dateDebut?: string | null; referenceOaci?: string | null; acteur: ActeurUsoap },
) {
  const { data: mission } = await client.from('usoap_missions').select('*').eq('id', missionId).maybeSingle()
  if (!mission) throw new ErreurUsoap('Mission introuvable.', 404, 'MISSION_INTROUVABLE')
  const dateConfirmation = params.dateConfirmation || new Date().toISOString().slice(0, 10)
  const { data, error } = await client
    .from('usoap_missions')
    .update({
      statut: 'confirmee_oaci',
      date_confirmation_oaci: dateConfirmation,
      date_debut: params.dateDebut ?? mission.date_debut,
      reference_oaci: params.referenceOaci ?? mission.reference_oaci,
      valide_par: params.acteur.userId,
      valide_le: new Date().toISOString(),
    })
    .eq('id', missionId)
    .select('*')
    .single()
  if (error) throw new ErreurUsoap(`Confirmation de mission impossible : ${error.message}`, 500)
  await journaliserAudit(client, {
    acteur: params.acteur,
    action: 'confirmation_mission',
    entiteType: 'mission',
    entiteId: missionId,
    avant: { statut: mission.statut, date_confirmation_oaci: mission.date_confirmation_oaci },
    apres: { statut: 'confirmee_oaci', date_confirmation_oaci: dateConfirmation },
  })
  await emettreEvenement(client, {
    cycleId: mission.cycle_id,
    typeEvenement: 'mission_confirmee',
    entiteType: 'mission',
    entiteId: missionId,
    payload: { date_confirmation_oaci: dateConfirmation },
    acteur: params.acteur,
  })
  return data as MissionUsoap
}

export async function realiserMission(
  client: SupabaseClient,
  missionId: string,
  params: { dateFin?: string | null; referenceOaci?: string | null; observations?: string | null; acteur: ActeurUsoap },
) {
  const { data: mission } = await client.from('usoap_missions').select('*').eq('id', missionId).maybeSingle()
  if (!mission) throw new ErreurUsoap('Mission introuvable.', 404, 'MISSION_INTROUVABLE')
  const dateFin = params.dateFin || new Date().toISOString().slice(0, 10)
  const { data, error } = await client
    .from('usoap_missions')
    .update({
      statut: 'realisee',
      date_fin: dateFin,
      reference_oaci: params.referenceOaci ?? mission.reference_oaci,
      observations: params.observations ?? mission.observations,
      valide_par: params.acteur.userId,
      valide_le: new Date().toISOString(),
    })
    .eq('id', missionId)
    .select('*')
    .single()
  if (error) throw new ErreurUsoap(`Réalisation de mission impossible : ${error.message}`, 500)
  await journaliserAudit(client, {
    acteur: params.acteur,
    action: 'realisation_mission',
    entiteType: 'mission',
    entiteId: missionId,
    avant: { statut: mission.statut },
    apres: { statut: 'realisee', date_fin: dateFin },
  })
  await emettreEvenement(client, {
    cycleId: mission.cycle_id,
    typeEvenement: 'mission_realisee',
    entiteType: 'mission',
    entiteId: missionId,
    payload: { date_fin: dateFin },
    acteur: params.acteur,
  })
  await recalculerEtStockerEi(client, {
    cycleId: mission.cycle_id,
    editionId: mission.edition_id,
    missionId,
    type: 'officiel',
    declencheur: 'mission_officielle',
    acteur: params.acteur,
  })
  return data as MissionUsoap
}

export async function listerResultatsOfficiels(
  client: SupabaseClient,
  params: { missionId?: string | null; cycleId?: string | null; pqId?: string | null; actifs?: boolean },
) {
  let requete = client.from('usoap_resultats_officiels').select('*').order('created_at', { ascending: false })
  if (params.missionId) requete = requete.eq('mission_id', params.missionId)
  if (params.cycleId) requete = requete.eq('cycle_id', params.cycleId)
  if (params.pqId) requete = requete.eq('pq_id', params.pqId)
  if (params.actifs !== false) requete = requete.eq('actif', true)
  const { data, error } = await requete
  if (error) throw new ErreurUsoap(`Lecture des résultats officiels impossible : ${error.message}`, 500)
  return (data ?? []) as ResultatOfficielUsoap[]
}

export async function enregistrerResultatOfficiel(
  client: SupabaseClient,
  params: {
    missionId: string
    pqId: string
    statutOfficiel: 'satisfaisant' | 'non_satisfaisant' | 'non_applicable' | 'non_evalue'
    dateResultat?: string | null
    referenceOaci?: string | null
    sourceDocumentId?: string | null
    observation?: string | null
    acteur: ActeurUsoap
  },
) {
  const { data: mission } = await client.from('usoap_missions').select('*').eq('id', params.missionId).maybeSingle()
  if (!mission) throw new ErreurUsoap('Mission introuvable.', 404, 'MISSION_INTROUVABLE')
  const { data: version } = await client
    .from('usoap_pq_versions')
    .select('id, pq_id, ec_code')
    .eq('edition_id', mission.edition_id)
    .eq('pq_id', params.pqId)
    .maybeSingle()
  if (!version) {
    throw new ErreurUsoap('Cette PQ n\'appartient pas à l\'édition du référentiel de la mission.', 400, 'PQ_HORS_EDITION')
  }
  const { data: existant } = await client
    .from('usoap_resultats_officiels')
    .select('*')
    .eq('mission_id', params.missionId)
    .eq('pq_id', params.pqId)
    .eq('actif', true)
    .maybeSingle()

  let remplaceId: string | null = null
  if (existant) {
    remplaceId = existant.id
    await client
      .from('usoap_resultats_officiels')
      .update({ actif: false, statut_enregistrement: 'corrige' })
      .eq('id', existant.id)
  }

  const { data: insere, error } = await client
    .from('usoap_resultats_officiels')
    .insert({
      cycle_id: mission.cycle_id,
      mission_id: params.missionId,
      pq_id: params.pqId,
      pq_version_id: version.id,
      statut_officiel: params.statutOfficiel,
      date_resultat: params.dateResultat || new Date().toISOString().slice(0, 10),
      reference_oaci: params.referenceOaci || mission.reference_oaci || null,
      source_document_id: params.sourceDocumentId || null,
      observation: params.observation || null,
      actif: true,
      remplace_id: remplaceId,
      statut_enregistrement: 'saisi',
      saisi_par: params.acteur.userId,
    })
    .select('*')
    .single()
  if (error || !insere) throw new ErreurUsoap(`Enregistrement du résultat officiel impossible : ${error?.message}`, 500)

  await journaliserAudit(client, {
    acteur: params.acteur,
    action: remplaceId ? 'correction_resultat_officiel' : 'saisie_resultat_officiel',
    entiteType: 'resultat_officiel',
    entiteId: insere.id,
    avant: existant ? { id: existant.id, statut_officiel: existant.statut_officiel } : null,
    apres: { statut_officiel: params.statutOfficiel, remplace_id: remplaceId },
  })
  await emettreEvenement(client, {
    cycleId: mission.cycle_id,
    typeEvenement: 'resultat_officiel_saisi',
    entiteType: 'resultat_officiel',
    entiteId: insere.id,
    payload: { mission_id: params.missionId, pq_id: params.pqId, statut_officiel: params.statutOfficiel },
    acteur: params.acteur,
  })
  return insere as ResultatOfficielUsoap
}

export async function validerResultatOfficiel(
  client: SupabaseClient,
  resultatId: string,
  acteur: ActeurUsoap,
  options?: { referenceOaci?: string | null; dateResultat?: string | null },
) {
  const { data: resultat } = await client.from('usoap_resultats_officiels').select('*').eq('id', resultatId).maybeSingle()
  if (!resultat) throw new ErreurUsoap('Résultat officiel introuvable.', 404, 'RESULTAT_INTROUVABLE')
  if (resultat.statut_enregistrement === 'valide') return resultat as ResultatOfficielUsoap
  if (resultat.actif === false) {
    throw new ErreurUsoap('Ce résultat a été remplacé par une correction : validez le résultat actif.', 409, 'RESULTAT_REMPLACE')
  }
  const { data: mission } = await client.from('usoap_missions').select('*').eq('id', resultat.mission_id).maybeSingle()
  if (!mission) throw new ErreurUsoap('Mission introuvable.', 404, 'MISSION_INTROUVABLE')
  const { data: maj, error } = await client
    .from('usoap_resultats_officiels')
    .update({
      statut_enregistrement: 'valide',
      valide_par: acteur.userId,
      valide_le: new Date().toISOString(),
      reference_oaci: options?.referenceOaci ?? resultat.reference_oaci,
      date_resultat: options?.dateResultat ?? resultat.date_resultat,
    })
    .eq('id', resultatId)
    .select('*')
    .single()
  if (error || !maj) throw new ErreurUsoap(`Validation du résultat officiel impossible : ${error?.message}`, 500)

  await journaliserAudit(client, {
    acteur,
    action: 'validation_resultat_officiel',
    entiteType: 'resultat_officiel',
    entiteId: resultatId,
    avant: { statut_enregistrement: resultat.statut_enregistrement, statut_officiel: resultat.statut_officiel },
    apres: { statut_enregistrement: 'valide' },
  })
  await emettreEvenement(client, {
    cycleId: mission.cycle_id,
    typeEvenement: 'resultat_officiel_valide',
    entiteType: 'resultat_officiel',
    entiteId: resultatId,
    payload: { mission_id: mission.id, pq_id: resultat.pq_id, statut_officiel: resultat.statut_officiel },
    acteur,
  })
  await recalculerEtStockerEi(client, {
    cycleId: mission.cycle_id,
    editionId: mission.edition_id,
    missionId: mission.id,
    type: 'officiel',
    declencheur: resultat.remplace_id ? 'resultat_officiel_corrige' : 'resultat_officiel_valide',
    acteur,
    sourceEvenementId: resultatId,
  })
  try {
    await evaluerAlertes(client, { cycleId: mission.cycle_id, acteur })
  } catch (e) {
    console.error('[usoap/cycles] évaluation des alertes impossible', e)
  }
  return maj as ResultatOfficielUsoap
}

export async function listerDeficiences(
  client: SupabaseClient,
  params: { cycleId?: string | null; ec?: string | null; statut?: string | null },
) {
  let requete = client.from('usoap_deficiences').select('*').order('created_at', { ascending: false })
  if (params.cycleId) requete = requete.eq('cycle_id', params.cycleId)
  if (params.ec) requete = requete.eq('ec_code', params.ec)
  if (params.statut) requete = requete.eq('statut_interne', params.statut)
  const { data, error } = await requete
  if (error) throw new ErreurUsoap(`Lecture des déficiences impossible : ${error.message}`, 500)
  return (data ?? []) as DeficienceUsoap[]
}

export async function creerDeficience(
  client: SupabaseClient,
  params: {
    cycleId: string
    missionOrigineId?: string | null
    pqId: string
    libelle: string
    description?: string | null
    codeOfficiel?: string | null
    referenceOaci?: string | null
    sourceDocumentId?: string | null
    dateIdentification?: string | null
    acteur: ActeurUsoap
  },
) {
  const cycle = await obtenirCycle(client, params.cycleId)
  const { data: version } = await client
    .from('usoap_pq_versions')
    .select('id, ec_code')
    .eq('edition_id', cycle.edition_id)
    .eq('pq_id', params.pqId)
    .maybeSingle()
  if (!version) throw new ErreurUsoap('PQ introuvable dans l\'édition du cycle.', 404, 'PQ_INTROUVABLE')
  const { data, error } = await client
    .from('usoap_deficiences')
    .insert({
      cycle_id: params.cycleId,
      mission_origine_id: params.missionOrigineId || null,
      pq_id: params.pqId,
      pq_version_id: version.id,
      ec_code: version.ec_code as EcCode,
      code_officiel: params.codeOfficiel || null,
      libelle: params.libelle.trim(),
      description: params.description || null,
      reference_oaci: params.referenceOaci || null,
      source_document_id: params.sourceDocumentId || null,
      date_identification: params.dateIdentification || new Date().toISOString().slice(0, 10),
      statut_interne: 'ouverte',
      statut_officiel: 'ouverte',
      saisi_par: params.acteur.userId,
    })
    .select('*')
    .single()
  if (error || !data) throw new ErreurUsoap(`Création de la déficience impossible : ${error?.message}`, 500)
  await journaliserAudit(client, {
    acteur: params.acteur,
    action: 'creation_deficience',
    entiteType: 'deficience',
    entiteId: data.id,
    apres: { libelle: params.libelle, ec_code: version.ec_code },
  })
  await emettreEvenement(client, {
    cycleId: params.cycleId,
    typeEvenement: 'deficience_creee',
    entiteType: 'deficience',
    entiteId: data.id,
    payload: { pq_id: params.pqId, ec_code: version.ec_code },
    acteur: params.acteur,
  })
  return data as DeficienceUsoap
}

export async function mettreAJourDeficience(
  client: SupabaseClient,
  deficienceId: string,
  patch: {
    libelle?: string
    description?: string | null
    codeOfficiel?: string | null
    referenceOaci?: string | null
    statutOfficiel?: 'ouverte' | 'resolue_oaci'
    acteur: ActeurUsoap
  },
) {
  const { data: avant } = await client.from('usoap_deficiences').select('*').eq('id', deficienceId).maybeSingle()
  if (!avant) throw new ErreurUsoap('Déficience introuvable.', 404, 'DEFICIENCE_INTROUVABLE')
  const maj: Record<string, unknown> = { updated_at: new Date().toISOString() }
  if (patch.libelle !== undefined) maj.libelle = patch.libelle.trim()
  if (patch.description !== undefined) maj.description = patch.description
  if (patch.codeOfficiel !== undefined) maj.code_officiel = patch.codeOfficiel
  if (patch.referenceOaci !== undefined) maj.reference_oaci = patch.referenceOaci
  if (patch.statutOfficiel) {
    if (patch.statutOfficiel === 'resolue_oaci' && !String(patch.referenceOaci || avant.reference_oaci || '').trim()) {
      throw new ErreurUsoap('La résolution officielle OACI exige une référence OACI.', 400, 'REFERENCE_OACI_REQUISE')
    }
    maj.statut_officiel = patch.statutOfficiel
    maj.date_resolution_officielle = patch.statutOfficiel === 'resolue_oaci'
      ? new Date().toISOString().slice(0, 10)
      : null
    maj.valide_par = patch.acteur.userId
    maj.valide_le = new Date().toISOString()
  }
  const { data, error } = await client
    .from('usoap_deficiences')
    .update(maj)
    .eq('id', deficienceId)
    .select('*')
    .single()
  if (error || !data) throw new ErreurUsoap(`Mise à jour de la déficience impossible : ${error?.message}`, 500)
  await journaliserAudit(client, {
    acteur: patch.acteur,
    action: 'maj_deficience',
    entiteType: 'deficience',
    entiteId: deficienceId,
    avant: { statut_officiel: avant.statut_officiel, libelle: avant.libelle },
    apres: maj,
  })
  await emettreEvenement(client, {
    cycleId: avant.cycle_id,
    typeEvenement: 'deficience_maj',
    entiteType: 'deficience',
    entiteId: deficienceId,
    payload: { statut_officiel: data.statut_officiel },
    acteur: patch.acteur,
  })
  return data as DeficienceUsoap
}

export async function chronologieCycle(client: SupabaseClient, cycleId: string) {
  const cycle = await obtenirCycle(client, cycleId)
  const [missions, resultats, pacs, etapes, deficiences] = await Promise.all([
    listerMissions(client, cycleId),
    listerResultatsOfficiels(client, { cycleId, actifs: true }),
    client.from('usoap_pac').select('*').eq('cycle_id', cycleId).is('deleted_at', null),
    client.from('usoap_pac_etapes').select('*').eq('statut', 'atteinte'),
    listerDeficiences(client, { cycleId }),
  ])
  const evenements: Array<{ date: string; type: string; titre: string; detail?: string; entite_id?: string }> = []
  evenements.push({
    date: cycle.date_ouverture,
    type: 'cycle_ouverture',
    titre: `Ouverture du cycle ${cycle.code}`,
    detail: cycle.libelle,
    entite_id: cycle.id,
  })
  for (const m of missions) {
    if (m.statut === 'realisee' && m.date_fin) {
      evenements.push({
        date: m.date_fin,
        type: m.type_mission === 'full_scope' ? 'full_scope_realise' : 'icvm_realisee',
        titre: m.type_mission === 'full_scope' ? `Full Scope réalisé — ${m.titre}` : `ICVM réalisée — ${m.titre}`,
        detail: m.reference_oaci ? `Réf. ${m.reference_oaci}` : undefined,
        entite_id: m.id,
      })
    } else if (m.statut === 'confirmee_oaci' && m.date_confirmation_oaci) {
      evenements.push({
        date: m.date_confirmation_oaci,
        type: 'mission_confirmee',
        titre: `Mission confirmée OACI — ${m.titre}`,
        detail: m.reference_oaci ? `Réf. ${m.reference_oaci}` : undefined,
        entite_id: m.id,
      })
    }
  }
  const parDateResultats = new Map<string, number>()
  for (const r of resultats.filter(r => r.statut_enregistrement === 'valide')) {
    const date = r.date_resultat || r.valide_le?.slice(0, 10) || r.created_at.slice(0, 10)
    parDateResultats.set(date, (parDateResultats.get(date) || 0) + 1)
  }
  for (const [date, nb] of parDateResultats) {
    evenements.push({
      date,
      type: 'resultats_officiels',
      titre: `${nb} résultat(s) officiel(s) OACI validé(s)`,
    })
  }
  const pacsParId = new Map((pacs.data ?? []).map(p => [p.id, p]))
  for (const p of pacs.data ?? []) {
    if (p.date_soumission) {
      evenements.push({ date: p.date_soumission, type: 'pac_soumis', titre: `PAC soumis à l'OACI — ${p.reference}`, entite_id: p.id })
    }
    if (p.date_acceptation && p.statut_soumission_oaci === 'accepte') {
      evenements.push({ date: p.date_acceptation, type: 'pac_accepte', titre: `PAC accepté par l'OACI — ${p.reference}`, entite_id: p.id })
    }
  }
  for (const e of etapes.data ?? []) {
    const pac = pacsParId.get(e.pac_id)
    if (!pac || !e.date_atteinte) continue
    evenements.push({
      date: e.date_atteinte,
      type: 'pac_etape',
      titre: `PAC ${pac.reference} — étape « ${e.etape} » atteinte`,
      detail: e.niveau_validation === 'officielle_oaci' ? 'Validation officielle OACI' : 'Validation interne',
      entite_id: pac.id,
    })
  }
  for (const d of deficiences) {
    if (d.date_identification) {
      evenements.push({ date: d.date_identification, type: 'deficience', titre: `Déficience identifiée — ${d.libelle}`, entite_id: d.id })
    }
  }
  if (cycle.statut === 'cloture' && cycle.date_cloture) {
    evenements.push({ date: cycle.date_cloture, type: 'cycle_cloture', titre: `Clôture du cycle ${cycle.code}`, entite_id: cycle.id })
  }
  evenements.sort((a, b) => a.date.localeCompare(b.date))
  return { cycle, evenements }
}
