// lib/usoap/pac/service.ts
// PAC OACI (plans d'actions correctives) : couverture multi-PQ, multi-
// déficiences et multi-structures, soumission OACI distincte de la mise en
// œuvre, 6 étapes ordonnées et validées humainement. Une étape PAC ne modifie
// jamais l'EI (officiel ou interne).

import type { SupabaseClient } from '@supabase/supabase-js'
import { ETAPES_PAC } from '@/lib/usoap/constantes'
import { journaliserAudit, emettreEvenement, journaliserPacEvenement } from '@/lib/usoap/audit'
import { ErreurUsoap, type ActeurUsoap, type CycleUsoap, type PacUsoap } from '@/lib/usoap/types'
import { evaluerAlertes } from '@/lib/usoap/alertes/service'

/** Rejoue les règles d'alerte après un changement d'état structurant du PAC. */
async function reevaluerAlertesPac(client: SupabaseClient, cycleId: string, acteur: ActeurUsoap) {
  try {
    await evaluerAlertes(client, { cycleId, acteur })
  } catch (e) {
    console.error('[usoap/pac] évaluation des alertes impossible', e)
  }
}

export const ORDRE_ETAPES: Array<{ etape: string; ordre: number }> = [
  { etape: 'planifiee', ordre: 1 },
  { etape: 'en_cours', ordre: 2 },
  { etape: 'declaree_realisee', ordre: 3 },
  { etape: 'mise_en_oeuvre_demontree', ordre: 4 },
  { etape: 'efficacite_verifiee', ordre: 5 },
  { etape: 'deficience_resolue', ordre: 6 },
]

function ordreDeEtape(etape: string): number {
  const trouve = ORDRE_ETAPES.find(e => e.etape === etape)
  if (!trouve) throw new ErreurUsoap(`Étape PAC inconnue : ${etape}`, 400, 'ETAPE_INCONNUE')
  return trouve.ordre
}

async function chargerCycle(client: SupabaseClient, cycleId: string): Promise<CycleUsoap> {
  const { data } = await client.from('usoap_cycles').select('*').eq('id', cycleId).maybeSingle()
  if (!data) throw new ErreurUsoap('Cycle USOAP introuvable.', 404, 'CYCLE_INTROUVABLE')
  return data as CycleUsoap
}

export async function chargerPac(client: SupabaseClient, pacId: string) {
  const { data } = await client.from('usoap_pac').select('*').eq('id', pacId).maybeSingle()
  if (!data) throw new ErreurUsoap('PAC introuvable.', 404, 'PAC_INTROUVABLE')
  return data as PacUsoap
}

export async function listerPac(
  client: SupabaseClient,
  params?: { cycleId?: string | null; ec?: string | null; statut?: string | null; structureId?: string | null },
) {
  let requete = client.from('usoap_pac').select('*').is('deleted_at', null).order('created_at', { ascending: false })
  if (params?.cycleId) requete = requete.eq('cycle_id', params.cycleId)
  if (params?.ec) requete = requete.eq('ec_principal', params.ec)
  if (params?.statut) requete = requete.eq('statut_mise_en_oeuvre', params.statut)
  if (params?.structureId) requete = requete.eq('responsable_structure_id', params.structureId)
  const { data, error } = await requete
  if (error) throw new ErreurUsoap(`Lecture des PAC impossible : ${error.message}`, 500)
  const pacs = data ?? []
  if (pacs.length === 0) return []
  const ids = pacs.map(p => p.id)
  const [etapes, liensPq, liensDef, liensStruct, preuves, structures, actions] = await Promise.all([
    client.from('usoap_pac_etapes').select('*').in('pac_id', ids).order('ordre'),
    client.from('usoap_pac_pq').select('*').in('pac_id', ids),
    client.from('usoap_pac_deficiences').select('*').in('pac_id', ids),
    client.from('usoap_pac_structures').select('*').in('pac_id', ids),
    client.from('usoap_pac_preuves').select('*').in('pac_id', ids),
    client.from('usoap_structures').select('*').eq('actif', true).order('nom'),
    client.from('usoap_pac_actions').select('*').in('pac_id', ids).order('ordre'),
  ])
  return pacs.map(p => ({
    ...p,
    etapes: (etapes.data ?? []).filter(e => e.pac_id === p.id),
    actions: (actions.data ?? []).filter(a => a.pac_id === p.id),
    pq_ids: (liensPq.data ?? []).filter(l => l.pac_id === p.id).map(l => l.pq_id),
    liens_pq: (liensPq.data ?? []).filter(l => l.pac_id === p.id),
    liens_deficiences: (liensDef.data ?? []).filter(l => l.pac_id === p.id),
    liens_structures: (liensStruct.data ?? []).filter(l => l.pac_id === p.id),
    preuves: (preuves.data ?? []).filter(pr => pr.pac_id === p.id),
    structure: (structures.data ?? []).find(s => s.id === p.responsable_structure_id) || null,
  }))
}

export async function listerStructures(client: SupabaseClient) {
  const { data, error } = await client.from('usoap_structures').select('*').eq('actif', true).order('nom')
  if (error) throw new ErreurUsoap(`Lecture des structures impossible : ${error.message}`, 500)
  return data ?? []
}

export async function creerPac(
  client: SupabaseClient,
  params: {
    cycleId: string
    reference?: string | null
    titre: string
    description?: string | null
    origine?: string
    ecPrincipal?: string | null
    echeanceCible?: string | null
    responsableId?: string | null
    responsableStructureId?: string | null
    pqIds?: string[]
    deficienceIds?: string[]
    structures?: Array<{ structureId: string; role?: string; commentaire?: string | null }>
    acteur: ActeurUsoap
  },
) {
  const cycle = await chargerCycle(client, params.cycleId)
  if (cycle.statut !== 'en_cours') throw new ErreurUsoap('Impossible de créer un PAC sur un cycle clôturé.', 409, 'CYCLE_CLOTURE')
  const pqIds = Array.from(new Set(params.pqIds ?? []))
  const deficienceIds = Array.from(new Set(params.deficienceIds ?? []))
  if (pqIds.length === 0 && deficienceIds.length === 0) {
    throw new ErreurUsoap('Un PAC doit couvrir au moins une PQ ou une déficience.', 400, 'PAC_SANS_CIBLE')
  }

  const { data: versions } = await client
    .from('usoap_pq_versions')
    .select('id, pq_id, ec_code')
    .eq('edition_id', cycle.edition_id)
  const versionParPq = new Map((versions ?? []).map(v => [v.pq_id, v]))
  for (const pqId of pqIds) {
    if (!versionParPq.has(pqId)) {
      throw new ErreurUsoap('Une PQ sélectionnée n\'appartient pas à l\'édition du cycle.', 400, 'PQ_HORS_EDITION')
    }
  }

  let deficiences: any[] = []
  if (deficienceIds.length > 0) {
    const { data } = await client.from('usoap_deficiences').select('*').in('id', deficienceIds)
    deficiences = data ?? []
    if (deficiences.length !== deficienceIds.length) {
      throw new ErreurUsoap('Une déficience sélectionnée est introuvable.', 404, 'DEFICIENCE_INTROUVABLE')
    }
    const horsCycle = deficiences.find(d => d.cycle_id !== params.cycleId)
    if (horsCycle) throw new ErreurUsoap('Une déficience sélectionnée appartient à un autre cycle.', 400, 'DEFICIENCE_AUTRE_CYCLE')
  }

  let ecPrincipal = params.ecPrincipal || null
  if (!ecPrincipal) {
    ecPrincipal = deficiences[0]?.ec_code
      || (pqIds[0] ? versionParPq.get(pqIds[0])?.ec_code : null)
      || null
  }
  if (!ecPrincipal || !/^EC-[1-8]$/.test(ecPrincipal)) {
    throw new ErreurUsoap('Élément critique principal (EC-1 à EC-8) requis.', 400, 'EC_REQUIS')
  }

  let reference = params.reference?.trim() || null
  if (!reference) {
    const { count } = await client
      .from('usoap_pac')
      .select('id', { count: 'exact', head: true })
      .eq('cycle_id', params.cycleId)
    const num = String((count || 0) + 1).padStart(3, '0')
    reference = `PAC-${cycle.code}-${num}`
  }

  const { data: pac, error } = await client
    .from('usoap_pac')
    .insert({
      cycle_id: params.cycleId,
      reference,
      titre: params.titre.trim(),
      description: params.description || null,
      origine: params.origine || (deficienceIds.length > 0 ? 'audit_oaci' : 'evaluation_interne'),
      statut_soumission_oaci: 'non_soumis',
      statut_mise_en_oeuvre: 'planifie',
      etape_courante: 'planifiee',
      ec_principal: ecPrincipal,
      echeance_cible: params.echeanceCible || null,
      responsable_id: params.responsableId || null,
      responsable_structure_id: params.responsableStructureId || null,
      created_by: params.acteur.userId,
    })
    .select('*')
    .single()
  if (error || !pac) {
    if (String(error?.message || '').includes('duplicate key')) {
      throw new ErreurUsoap('Cette référence de PAC existe déjà.', 409, 'REFERENCE_PAC_DOUBLE')
    }
    throw new ErreurUsoap(`Création du PAC impossible : ${error?.message}`, 500)
  }

  for (const pqId of pqIds) {
    const v = versionParPq.get(pqId)!
    await client.from('usoap_pac_pq').insert({ pac_id: pac.id, pq_id: pqId, pq_version_id: v.id })
  }
  for (const d of deficiences) {
    const role = d.id === deficiences[0].id ? 'principale' : 'complementaire'
    await client.from('usoap_pac_deficiences').insert({ pac_id: pac.id, deficience_id: d.id, role })
  }
  if (deficiences.length > 0) {
    await client
      .from('usoap_deficiences')
      .update({ pac_principal_id: pac.id })
      .in('id', deficiences.map(d => d.id))
      .is('pac_principal_id', null)
  }
  const structures = params.structures ?? []
  if (params.responsableStructureId && !structures.some(s => s.structureId === params.responsableStructureId)) {
    structures.unshift({ structureId: params.responsableStructureId, role: 'responsable' })
  }
  for (const s of structures) {
    await client.from('usoap_pac_structures').upsert(
      {
        pac_id: pac.id,
        structure_id: s.structureId,
        role: s.role || 'concernee',
        commentaire: s.commentaire || null,
      },
      { onConflict: 'pac_id,structure_id' },
    )
  }

  // 6 étapes ordonnées ; l'étape 1 « planifiée » est acquise à la création.
  const maintenant = new Date().toISOString()
  const lignesEtapes = ORDRE_ETAPES.map(e => ({
    pac_id: pac.id,
    etape: e.etape,
    ordre: e.ordre,
    statut: e.ordre === 1 ? 'atteinte' : 'a_faire',
    date_atteinte: e.ordre === 1 ? maintenant.slice(0, 10) : null,
    validee_par: e.ordre === 1 ? params.acteur.userId : null,
    validee_le: e.ordre === 1 ? maintenant : null,
    niveau_validation: 'interne',
    commentaire: e.ordre === 1 ? 'PAC créé et planifié.' : null,
  }))
  const { error: errEtapes } = await client.from('usoap_pac_etapes').insert(lignesEtapes)
  if (errEtapes) throw new ErreurUsoap(`Initialisation des étapes impossible : ${errEtapes.message}`, 500)

  await journaliserAudit(client, {
    acteur: params.acteur,
    action: 'creation_pac',
    entiteType: 'pac',
    entiteId: pac.id,
    apres: { reference, ec_principal: ecPrincipal, pq: pqIds.length, deficiences: deficiences.length },
  })
  await journaliserPacEvenement(client, {
    pacId: pac.id,
    typeEvenement: 'creation',
    acteur: params.acteur,
    apres: { reference, ec_principal: ecPrincipal, statut_mise_en_oeuvre: 'planifie' },
  })
  await emettreEvenement(client, {
    cycleId: params.cycleId,
    typeEvenement: 'pac_cree',
    entiteType: 'pac',
    entiteId: pac.id,
    payload: { reference, ec_principal: ecPrincipal },
    acteur: params.acteur,
  })
  return { ...(pac as PacUsoap), reference, statut_mise_en_oeuvre: 'planifie', etape_courante: 'planifiee' }
}

export async function modifierPac(
  client: SupabaseClient,
  pacId: string,
  patch: {
    titre?: string
    description?: string | null
    echeanceCible?: string | null
    responsableId?: string | null
    responsableStructureId?: string | null
    statutMiseEnOeuvreAnnule?: boolean
    acteur: ActeurUsoap
  },
) {
  const avant = await chargerPac(client, pacId)
  const maj: Record<string, unknown> = { updated_at: new Date().toISOString() }
  if (patch.titre !== undefined) maj.titre = patch.titre.trim()
  if (patch.description !== undefined) maj.description = patch.description
  if (patch.echeanceCible !== undefined) maj.echeance_cible = patch.echeanceCible
  if (patch.responsableId !== undefined) maj.responsable_id = patch.responsableId
  if (patch.responsableStructureId !== undefined) maj.responsable_structure_id = patch.responsableStructureId
  if (patch.statutMiseEnOeuvreAnnule) {
    maj.statut_mise_en_oeuvre = 'annule'
    maj.etape_courante = 'annule'
  }
  const { data, error } = await client.from('usoap_pac').update(maj).eq('id', pacId).select('*').single()
  if (error) throw new ErreurUsoap(`Modification du PAC impossible : ${error.message}`, 500)
  await journaliserAudit(client, {
    acteur: patch.acteur,
    action: 'modification_pac',
    entiteType: 'pac',
    entiteId: pacId,
    avant: { titre: avant.titre, echeance_cible: avant.echeance_cible },
    apres: maj,
  })
  await journaliserPacEvenement(client, {
    pacId,
    typeEvenement: 'modification',
    acteur: patch.acteur,
    avant: { titre: avant.titre, echeance_cible: avant.echeance_cible },
    apres: maj,
  })
  if (patch.statutMiseEnOeuvreAnnule) await reevaluerAlertesPac(client, avant.cycle_id, patch.acteur)
  return data as PacUsoap
}

export async function soumettrePac(
  client: SupabaseClient,
  pacId: string,
  params: { dateSoumission?: string | null; documentSoumissionId?: string | null; referenceOaci?: string | null; acteur: ActeurUsoap },
) {
  const pac = await chargerPac(client, pacId)
  if (pac.statut_mise_en_oeuvre === 'annule') throw new ErreurUsoap('PAC annulé.', 409, 'PAC_ANNULE')
  if (!['non_soumis', 'retourne_complement'].includes(pac.statut_soumission_oaci)) {
    throw new ErreurUsoap('Ce PAC a déjà été soumis ; utilisez la décision OACI.', 409, 'PAC_DEJA_SOUMIS')
  }
  const dateSoumission = params.dateSoumission || new Date().toISOString().slice(0, 10)
  const { data, error } = await client
    .from('usoap_pac')
    .update({
      statut_soumission_oaci: 'soumis_en_attente',
      date_soumission: dateSoumission,
      document_soumission_id: params.documentSoumissionId ?? pac.document_soumission_id,
      reference_oaci: params.referenceOaci ?? pac.reference_oaci,
      date_evaluation_oaci: null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', pacId)
    .select('*')
    .single()
  if (error) throw new ErreurUsoap(`Soumission du PAC impossible : ${error.message}`, 500)
  await journaliserAudit(client, {
    acteur: params.acteur,
    action: 'soumission_pac_oaci',
    entiteType: 'pac',
    entiteId: pacId,
    avant: { statut_soumission_oaci: pac.statut_soumission_oaci },
    apres: { statut_soumission_oaci: 'soumis_en_attente', date_soumission: dateSoumission },
  })
  await journaliserPacEvenement(client, {
    pacId,
    typeEvenement: 'soumission_oaci',
    acteur: params.acteur,
    avant: { statut_soumission_oaci: pac.statut_soumission_oaci },
    apres: { statut_soumission_oaci: 'soumis_en_attente', date_soumission: dateSoumission },
  })
  await emettreEvenement(client, {
    cycleId: pac.cycle_id,
    typeEvenement: 'pac_soumis',
    entiteType: 'pac',
    entiteId: pacId,
    payload: { reference: pac.reference, date_soumission: dateSoumission },
    acteur: params.acteur,
  })
  await reevaluerAlertesPac(client, pac.cycle_id, params.acteur)
  return data as PacUsoap
}

export async function decisionOaciPac(
  client: SupabaseClient,
  pacId: string,
  params: {
    decision: 'accepte' | 'retourne_complement' | 'rejete'
    dateEvaluation?: string | null
    referenceOaci?: string | null
    commentaire?: string | null
    acteur: ActeurUsoap
  },
) {
  const pac = await chargerPac(client, pacId)
  if (pac.statut_soumission_oaci === 'non_soumis') {
    throw new ErreurUsoap('Le PAC n\'a pas été soumis à l\'OACI.', 409, 'PAC_NON_SOUMIS')
  }
  const dateEvaluation = params.dateEvaluation || new Date().toISOString().slice(0, 10)
  if (params.decision === 'accepte' && !String(params.referenceOaci || pac.reference_oaci || '').trim()) {
    throw new ErreurUsoap('L\'acceptation OACI exige une référence OACI.', 400, 'REFERENCE_OACI_REQUISE')
  }
  const { data, error } = await client
    .from('usoap_pac')
    .update({
      statut_soumission_oaci: params.decision,
      date_evaluation_oaci: dateEvaluation,
      date_acceptation: params.decision === 'accepte' ? dateEvaluation : null,
      reference_oaci: params.referenceOaci ?? pac.reference_oaci,
      updated_at: new Date().toISOString(),
    })
    .eq('id', pacId)
    .select('*')
    .single()
  if (error) throw new ErreurUsoap(`Décision OACI impossible : ${error.message}`, 500)
  await journaliserAudit(client, {
    acteur: params.acteur,
    action: 'decision_oaci_pac',
    entiteType: 'pac',
    entiteId: pacId,
    avant: { statut_soumission_oaci: pac.statut_soumission_oaci },
    apres: { statut_soumission_oaci: params.decision, date_evaluation_oaci: dateEvaluation },
    motif: params.commentaire || null,
  })
  await journaliserPacEvenement(client, {
    pacId,
    typeEvenement: 'decision_oaci',
    acteur: params.acteur,
    avant: { statut_soumission_oaci: pac.statut_soumission_oaci },
    apres: { statut_soumission_oaci: params.decision, reference_oaci: params.referenceOaci ?? pac.reference_oaci },
    motif: params.commentaire || null,
  })
  await emettreEvenement(client, {
    cycleId: pac.cycle_id,
    typeEvenement: `pac_${params.decision}`,
    entiteType: 'pac',
    entiteId: pacId,
    payload: { reference: pac.reference, decision: params.decision },
    acteur: params.acteur,
  })
  await reevaluerAlertesPac(client, pac.cycle_id, params.acteur)
  return data as PacUsoap
}

export async function transitionnerEtapePac(
  client: SupabaseClient,
  params: {
    pacId: string
    etape: string
    statut: 'a_faire' | 'en_cours' | 'atteinte' | 'non_atteinte' | 'non_applicable'
    commentaire?: string | null
    dateAtteinte?: string | null
    datePrevue?: string | null
    referenceOaci?: string | null
    niveauValidation?: 'interne' | 'officielle_oaci'
    preuveIds?: string[]
    acteur: ActeurUsoap
  },
) {
  const pac = await chargerPac(client, params.pacId)
  if (pac.statut_mise_en_oeuvre === 'annule') throw new ErreurUsoap('PAC annulé.', 409, 'PAC_ANNULE')
  const ordre = ordreDeEtape(params.etape)
  const { data: etape } = await client
    .from('usoap_pac_etapes')
    .select('*')
    .eq('pac_id', params.pacId)
    .eq('etape', params.etape)
    .maybeSingle()
  if (!etape) throw new ErreurUsoap('Étape PAC introuvable.', 404, 'ETAPE_INTROUVABLE')
  if (etape.ordre > 1 && ['en_cours', 'atteinte'].includes(params.statut)) {
    const { data: precedente } = await client
      .from('usoap_pac_etapes')
      .select('statut, etape')
      .eq('pac_id', params.pacId)
      .eq('ordre', etape.ordre - 1)
      .maybeSingle()
    if (!precedente || !['atteinte', 'non_applicable'].includes(precedente.statut)) {
      throw new ErreurUsoap(`L'étape « ${params.etape} » exige d'abord l'étape précédente atteinte ou non applicable.`, 409, 'ETAPE_PRECEDENTE_REQUISE')
    }
  }
  if (params.statut === 'non_applicable' && !String(params.commentaire || '').trim()) {
    throw new ErreurUsoap('Le statut non applicable exige un motif.', 400, 'MOTIF_REQUIS')
  }
  const niveau = params.niveauValidation || 'interne'
  if (niveau === 'officielle_oaci' && !String(params.referenceOaci || '').trim()) {
    throw new ErreurUsoap('La validation officielle OACI exige une référence OACI.', 400, 'REFERENCE_OACI_REQUISE')
  }
  if (params.preuveIds && params.preuveIds.length > 0) {
    for (const preuveId of params.preuveIds) {
      const { data: preuve } = await client.from('usoap_preuves').select('id, etat_validation').eq('id', preuveId).maybeSingle()
      if (!preuve) throw new ErreurUsoap('Preuve liée introuvable.', 404, 'PREUVE_INTROUVABLE')
      await client.from('usoap_pac_preuves').upsert(
        {
          pac_id: params.pacId,
          etape: params.etape,
          preuve_id: preuveId,
          role: 'preuve_principale',
          ajoute_par: params.acteur.userId,
        },
        { onConflict: 'pac_id,etape,preuve_id' },
      )
    }
  }
  const estAtteinte = params.statut === 'atteinte'
  const maj: Record<string, unknown> = {
    statut: params.statut,
    commentaire: params.commentaire ?? etape.commentaire,
    updated_at: new Date().toISOString(),
  }
  if (params.datePrevue !== undefined) maj.date_prevue = params.datePrevue
  if (estAtteinte) {
    maj.date_atteinte = params.dateAtteinte || new Date().toISOString().slice(0, 10)
    maj.validee_par = params.acteur.userId
    maj.validee_le = new Date().toISOString()
    maj.declaree_par = params.acteur.userId
    maj.niveau_validation = niveau
    maj.reference_oaci = params.referenceOaci || etape.reference_oaci || null
    if (ordre === 3) maj.realisee_par = params.acteur.userId
  }
  if (params.statut !== 'atteinte' && params.statut !== 'non_applicable') {
    maj.date_atteinte = null
  }
  const { data, error } = await client
    .from('usoap_pac_etapes')
    .update(maj)
    .eq('id', etape.id)
    .select('*')
    .single()
  if (error) throw new ErreurUsoap(`Mise à jour de l'étape impossible : ${error.message}`, 500)

  // Mise à jour dérivée du PAC (le trigger SQL la réalise aussi).
  const { data: etapesMaj } = await client
    .from('usoap_pac_etapes')
    .select('etape, ordre, statut')
    .eq('pac_id', params.pacId)
    .order('ordre', { ascending: false })
  const derniereAtteinte = (etapesMaj ?? []).find(e => e.statut === 'atteinte')
  const statutMiseEnOeuvre = derniereAtteinte?.etape === 'deficience_resolue'
    ? 'deficience_resolue'
    : derniereAtteinte?.etape === 'efficacite_verifiee'
      ? 'efficacite_verifiee'
      : derniereAtteinte?.etape === 'mise_en_oeuvre_demontree'
        ? 'mise_en_oeuvre_demontree'
        : derniereAtteinte?.etape === 'declaree_realisee'
          ? 'declare_realise'
          : derniereAtteinte?.etape === 'en_cours'
            ? 'en_cours'
            : 'planifie'
  await client
    .from('usoap_pac')
    .update({
      statut_mise_en_oeuvre: statutMiseEnOeuvre,
      etape_courante: derniereAtteinte?.etape || 'planifiee',
      updated_at: new Date().toISOString(),
    })
    .eq('id', params.pacId)

  let deficiencesResolues: string[] = []
  if (estAtteinte && params.etape === 'deficience_resolue') {
    const { data: liens } = await client.from('usoap_pac_deficiences').select('deficience_id').eq('pac_id', params.pacId)
    const ids = (liens ?? []).map(l => l.deficience_id)
    deficiencesResolues = ids
    if (ids.length > 0) {
      const confirmationOfficielle = niveau === 'officielle_oaci' && !!params.referenceOaci
      const aujourdHui = new Date().toISOString().slice(0, 10)
      await client
        .from('usoap_deficiences')
        .update({
          statut_interne: 'resolue_interne',
          date_resolution_interne: aujourdHui,
          ...(confirmationOfficielle
            ? {
                statut_officiel: 'resolue_oaci',
                date_resolution_officielle: aujourdHui,
                reference_oaci: params.referenceOaci,
                valide_par: params.acteur.userId,
                valide_le: new Date().toISOString(),
              }
            : {}),
        })
        .in('id', ids)
    }
  }

  await journaliserAudit(client, {
    acteur: params.acteur,
    action: 'etape_pac',
    entiteType: 'pac',
    entiteId: params.pacId,
    avant: { etape: params.etape, statut: etape.statut },
    apres: {
      etape: params.etape,
      statut: params.statut,
      niveau_validation: niveau,
      reference_oaci: params.referenceOaci || null,
    },
    motif: params.commentaire || null,
  })
  await journaliserPacEvenement(client, {
    pacId: params.pacId,
    typeEvenement: `etape_${params.statut}`,
    acteur: params.acteur,
    avant: { etape: params.etape, statut: etape.statut },
    apres: { etape: params.etape, statut: params.statut, niveau_validation: niveau },
    motif: params.commentaire || null,
  })
  await emettreEvenement(client, {
    cycleId: pac.cycle_id,
    typeEvenement: 'pac_etape',
    entiteType: 'pac',
    entiteId: params.pacId,
    payload: { reference: pac.reference, etape: params.etape, statut: params.statut, statut_mise_en_oeuvre: statutMiseEnOeuvre },
    acteur: params.acteur,
  })
  await reevaluerAlertesPac(client, pac.cycle_id, params.acteur)
  return { etape: data, pac: { ...pac, statut_mise_en_oeuvre: statutMiseEnOeuvre }, deficiences_resolues: deficiencesResolues }
}

export async function ajouterPreuvePac(
  client: SupabaseClient,
  params: {
    pacId: string
    etape?: string | null
    preuveId: string
    role?: 'preuve_principale' | 'preuve_complementaire'
    commentaire?: string | null
    acteur: ActeurUsoap
  },
) {
  const pac = await chargerPac(client, params.pacId)
  const etape = params.etape || 'mise_en_oeuvre_demontree'
  ordreDeEtape(etape)
  const { data: preuve } = await client.from('usoap_preuves').select('*').eq('id', params.preuveId).maybeSingle()
  if (!preuve) throw new ErreurUsoap('Preuve introuvable.', 404, 'PREUVE_INTROUVABLE')
  const { data, error } = await client
    .from('usoap_pac_preuves')
    .upsert(
      {
        pac_id: params.pacId,
        etape,
        preuve_id: params.preuveId,
        role: params.role || 'preuve_principale',
        commentaire: params.commentaire || null,
        ajoute_par: params.acteur.userId,
      },
      { onConflict: 'pac_id,etape,preuve_id' },
    )
    .select('*')
    .single()
  if (error) throw new ErreurUsoap(`Liaison preuve/PAC impossible : ${error.message}`, 500)
  await journaliserPacEvenement(client, {
    pacId: params.pacId,
    typeEvenement: 'preuve_liee',
    acteur: params.acteur,
    apres: { etape, preuve_id: params.preuveId, etat_preuve: preuve.etat_validation },
  })
  await emettreEvenement(client, {
    cycleId: pac.cycle_id,
    typeEvenement: 'pac_preuve_liee',
    entiteType: 'pac',
    entiteId: params.pacId,
    payload: { etape, preuve_id: params.preuveId },
    acteur: params.acteur,
  })
  return data
}

export async function historiquePac(client: SupabaseClient, pacId: string) {
  const pac = await chargerPac(client, pacId)
  const { data, error } = await client
    .from('usoap_pac_evenements')
    .select('*')
    .eq('pac_id', pacId)
    .order('created_at', { ascending: false })
  if (error) throw new ErreurUsoap(`Lecture de l'historique du PAC impossible : ${error.message}`, 500)
  return { pac, evenements: data ?? [] }
}

export async function lierEcartPac(
  client: SupabaseClient,
  params: { pacId: string; ecartId: string; commentaire?: string | null; acteur: ActeurUsoap },
) {
  const pac = await chargerPac(client, params.pacId)
  const { data, error } = await client
    .from('usoap_pac_liens_ecarts')
    .upsert(
      { pac_id: params.pacId, ecart_id: params.ecartId, commentaire: params.commentaire || null },
      { onConflict: 'pac_id,ecart_id' },
    )
    .select('*')
    .single()
  if (error) throw new ErreurUsoap(`Lien PAC/écart impossible : ${error.message}`, 500)
  await journaliserAudit(client, {
    acteur: params.acteur,
    action: 'lien_pac_ecart',
    entiteType: 'pac',
    entiteId: pac.id,
    apres: { ecart_id: params.ecartId },
  })
  return data
}

const STATUTS_ACTION_PAC = ['planifiee', 'en_cours', 'realisee', 'verifiee'] as const

export async function ajouterActionPac(
  client: SupabaseClient,
  params: {
    pacId: string
    libelle: string
    description?: string | null
    structureId?: string | null
    dateDebutPrevue?: string | null
    dateFinPrevue?: string | null
    dateFinReelle?: string | null
    statut?: string | null
    acteur: ActeurUsoap
  },
) {
  const pac = await chargerPac(client, params.pacId)
  if (pac.statut_mise_en_oeuvre === 'annule') throw new ErreurUsoap('PAC annulé.', 409, 'PAC_ANNULE')
  const libelle = String(params.libelle || '').trim()
  if (!libelle) throw new ErreurUsoap('Le libellé de l’action est obligatoire.', 400, 'LIBELLE_REQUIS')
  const statut = String(params.statut || 'planifiee')
  if (!(STATUTS_ACTION_PAC as readonly string[]).includes(statut)) {
    throw new ErreurUsoap('Statut d’action invalide.', 400, 'STATUT_ACTION_INVALIDE')
  }
  const { data: existantes } = await client
    .from('usoap_pac_actions')
    .select('ordre')
    .eq('pac_id', params.pacId)
  const ordre = Math.max(0, ...(existantes ?? []).map(a => Number(a.ordre) || 0)) + 1
  const { data, error } = await client
    .from('usoap_pac_actions')
    .insert({
      pac_id: params.pacId,
      ordre,
      libelle: libelle.slice(0, 1000),
      description: params.description || null,
      structure_id: params.structureId || null,
      date_debut_prevue: params.dateDebutPrevue || null,
      date_fin_prevue: params.dateFinPrevue || null,
      date_fin_reelle: params.dateFinReelle || null,
      statut,
    })
    .select('*')
    .single()
  if (error || !data) throw new ErreurUsoap(`Ajout de l’action PAC impossible : ${error?.message}`, 500)
  await journaliserAudit(client, {
    acteur: params.acteur,
    action: 'ajout_action_pac',
    entiteType: 'pac',
    entiteId: params.pacId,
    apres: { action_id: data.id, ordre, libelle, statut },
  })
  await journaliserPacEvenement(client, {
    pacId: params.pacId,
    typeEvenement: 'action_ajoutee',
    acteur: params.acteur,
    apres: { action_id: data.id, ordre, libelle, statut },
  })
  await emettreEvenement(client, {
    cycleId: pac.cycle_id,
    typeEvenement: 'pac_action_ajoutee',
    entiteType: 'pac',
    entiteId: params.pacId,
    payload: { action_id: data.id, ordre, statut },
    acteur: params.acteur,
  })
  return data
}

export async function mettreAJourActionPac(
  client: SupabaseClient,
  params: {
    pacId: string
    actionId: string
    patch: {
      libelle?: string
      description?: string | null
      structureId?: string | null
      dateDebutPrevue?: string | null
      dateFinPrevue?: string | null
      dateFinReelle?: string | null
      statut?: string
    }
    acteur: ActeurUsoap
  },
) {
  const pac = await chargerPac(client, params.pacId)
  if (pac.statut_mise_en_oeuvre === 'annule') throw new ErreurUsoap('PAC annulé.', 409, 'PAC_ANNULE')
  const { data: avant } = await client
    .from('usoap_pac_actions')
    .select('*')
    .eq('id', params.actionId)
    .eq('pac_id', params.pacId)
    .maybeSingle()
  if (!avant) throw new ErreurUsoap('Action PAC introuvable.', 404, 'ACTION_PAC_INTROUVABLE')
  const maj: Record<string, unknown> = {}
  if (params.patch.libelle !== undefined) {
    const libelle = String(params.patch.libelle || '').trim()
    if (!libelle) throw new ErreurUsoap('Le libellé de l’action est obligatoire.', 400, 'LIBELLE_REQUIS')
    maj.libelle = libelle.slice(0, 1000)
  }
  if (params.patch.description !== undefined) maj.description = params.patch.description
  if (params.patch.structureId !== undefined) maj.structure_id = params.patch.structureId || null
  if (params.patch.dateDebutPrevue !== undefined) maj.date_debut_prevue = params.patch.dateDebutPrevue || null
  if (params.patch.dateFinPrevue !== undefined) maj.date_fin_prevue = params.patch.dateFinPrevue || null
  if (params.patch.dateFinReelle !== undefined) maj.date_fin_reelle = params.patch.dateFinReelle || null
  if (params.patch.statut !== undefined) {
    if (!(STATUTS_ACTION_PAC as readonly string[]).includes(params.patch.statut)) {
      throw new ErreurUsoap('Statut d’action invalide.', 400, 'STATUT_ACTION_INVALIDE')
    }
    maj.statut = params.patch.statut
    if (['realisee', 'verifiee'].includes(params.patch.statut) && params.patch.dateFinReelle === undefined && !avant.date_fin_reelle) {
      maj.date_fin_reelle = new Date().toISOString().slice(0, 10)
    }
  }
  if (Object.keys(maj).length === 0) return avant
  const { data, error } = await client
    .from('usoap_pac_actions')
    .update(maj)
    .eq('id', params.actionId)
    .eq('pac_id', params.pacId)
    .select('*')
    .single()
  if (error || !data) throw new ErreurUsoap(`Mise à jour de l’action PAC impossible : ${error?.message}`, 500)
  await journaliserAudit(client, {
    acteur: params.acteur,
    action: 'maj_action_pac',
    entiteType: 'pac',
    entiteId: params.pacId,
    avant: { action_id: params.actionId, statut: avant.statut, date_fin_reelle: avant.date_fin_reelle },
    apres: { action_id: params.actionId, ...maj },
  })
  await journaliserPacEvenement(client, {
    pacId: params.pacId,
    typeEvenement: 'action_maj',
    acteur: params.acteur,
    avant: { statut: avant.statut },
    apres: maj,
  })
  return data
}

export const ETAPES_PAC_ORDRE = ETAPES_PAC
