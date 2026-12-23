// lib/usoap/alertes/service.ts
// Surveillance continue déterministe : règles sur les données réelles
// (PAC en retard/non acceptés, déficiences persistantes, EC sous seuil,
// PPQ non satisfaisantes, preuves d'efficacité manquantes, baisse d'EI).
// Les alertes stratégiques (niveau_strategique=true) sont consommées par le DG.

import type { SupabaseClient } from '@supabase/supabase-js'
import { journaliserAudit, emettreEvenement } from '@/lib/usoap/audit'
import { ErreurUsoap, type ActeurUsoap } from '@/lib/usoap/types'
import { chargerPacsCockpit, chargerDeficiencesCockpit, resoudreCycleSituation, chargerStructures } from '@/lib/usoap/cockpit/service'
import { ordreEtapeAtteinteMax, estPacEnRetard } from '@/lib/usoap/cockpit/pac'

export interface SeuilsAlertes {
  ei_ec_bas: number
  baisse_ei_points: number
  jours_retard: number
  couverture_min: number
}

const SEUILS_DEFAUT: SeuilsAlertes = { ei_ec_bas: 60, baisse_ei_points: 5, jours_retard: 0, couverture_min: 50 }

export async function obtenirSeuilsAlertes(client: SupabaseClient): Promise<SeuilsAlertes> {
  const { data } = await client.from('usoap_parametres').select('valeur').eq('cle', 'seuils_alertes').maybeSingle()
  const v = (data?.valeur ?? {}) as Partial<SeuilsAlertes>
  return {
    ei_ec_bas: Number.isFinite(Number(v.ei_ec_bas)) ? Number(v.ei_ec_bas) : SEUILS_DEFAUT.ei_ec_bas,
    baisse_ei_points: Number.isFinite(Number(v.baisse_ei_points)) ? Number(v.baisse_ei_points) : SEUILS_DEFAUT.baisse_ei_points,
    jours_retard: Number.isFinite(Number(v.jours_retard)) ? Number(v.jours_retard) : SEUILS_DEFAUT.jours_retard,
    couverture_min: Number.isFinite(Number(v.couverture_min)) ? Number(v.couverture_min) : SEUILS_DEFAUT.couverture_min,
  }
}

export async function enregistrerSeuilsAlertes(
  client: SupabaseClient,
  seuils: Partial<SeuilsAlertes>,
  acteur: ActeurUsoap,
) {
  const actuels = await obtenirSeuilsAlertes(client)
  const valeur = {
    ...actuels,
    ...(seuils.ei_ec_bas !== undefined ? { ei_ec_bas: Number(seuils.ei_ec_bas) } : {}),
    ...(seuils.baisse_ei_points !== undefined ? { baisse_ei_points: Number(seuils.baisse_ei_points) } : {}),
    ...(seuils.jours_retard !== undefined ? { jours_retard: Number(seuils.jours_retard) } : {}),
    ...(seuils.couverture_min !== undefined ? { couverture_min: Number(seuils.couverture_min) } : {}),
  }
  const { data, error } = await client
    .from('usoap_parametres')
    .upsert({
      cle: 'seuils_alertes',
      valeur,
      description: 'Seuils stratégiques USOAP (EI par EC bas, baisse EI, jours de retard, couverture minimale)',
      updated_by: acteur.userId,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'cle' })
    .select('*')
    .single()
  if (error) throw new ErreurUsoap(`Enregistrement des seuils impossible : ${error.message}`, 500)
  await journaliserAudit(client, {
    acteur,
    action: 'maj_seuils_alertes',
    entiteType: 'parametre',
    entiteId: null,
    avant: actuels,
    apres: valeur,
  })
  return data
}

export async function listerAlertes(
  client: SupabaseClient,
  params?: { cycleId?: string | null; statut?: string | null; strategiques?: boolean; gravite?: string | null; ec?: string | null },
) {
  let requete = client.from('usoap_alertes').select('*').order('created_at', { ascending: false }).limit(500)
  if (params?.cycleId) requete = requete.eq('cycle_id', params.cycleId)
  if (params?.statut) requete = requete.eq('statut', params.statut)
  if (params?.strategiques) requete = requete.eq('niveau_strategique', true)
  if (params?.gravite) requete = requete.eq('gravite', params.gravite)
  if (params?.ec) requete = requete.eq('ec_code', params.ec)
  const { data, error } = await requete
  if (error) throw new ErreurUsoap(`Lecture des alertes impossible : ${error.message}`, 500)
  return data ?? []
}

export async function traiterAlerte(
  client: SupabaseClient,
  alerteId: string,
  params: { statut: 'nouvelle' | 'en_revue' | 'resolue' | 'ignoree'; decision?: string | null; commentaire?: string | null; acteur: ActeurUsoap },
) {
  const { data: avant } = await client.from('usoap_alertes').select('*').eq('id', alerteId).maybeSingle()
  if (!avant) throw new ErreurUsoap('Alerte introuvable.', 404, 'ALERTE_INTROUVABLE')
  const { data, error } = await client
    .from('usoap_alertes')
    .update({
      statut: params.statut,
      traite_par: params.acteur.userId,
      traite_le: new Date().toISOString(),
      decision: params.decision ?? null,
      commentaire: params.commentaire ?? null,
    })
    .eq('id', alerteId)
    .select('*')
    .single()
  if (error) throw new ErreurUsoap(`Traitement de l'alerte impossible : ${error.message}`, 500)
  await journaliserAudit(client, {
    acteur: params.acteur,
    action: 'traitement_alerte',
    entiteType: 'alerte',
    entiteId: alerteId,
    avant: { statut: avant.statut },
    apres: { statut: params.statut, decision: params.decision ?? null },
    motif: params.commentaire ?? null,
  })
  await emettreEvenement(client, {
    cycleId: avant.cycle_id,
    typeEvenement: 'alerte_traitee',
    entiteType: 'alerte',
    entiteId: alerteId,
    payload: { statut: params.statut, type_alerte: avant.type_alerte },
    acteur: params.acteur,
  })
  return data
}

export async function creerAlerteManuelle(
  client: SupabaseClient,
  params: {
    cycleId: string
    typeAlerte?: string
    gravite?: string
    niveauStrategique?: boolean
    titre: string
    detail?: string | null
    ecCode?: string | null
    pqId?: string | null
    acteur: ActeurUsoap
  },
) {
  const { data, error } = await client
    .from('usoap_alertes')
    .insert({
      cycle_id: params.cycleId,
      pq_id: params.pqId || null,
      ec_code: params.ecCode || null,
      type_alerte: params.typeAlerte || 'autre',
      gravite: params.gravite || 'avertissement',
      niveau_strategique: !!params.niveauStrategique,
      titre: params.titre.trim(),
      detail: params.detail || null,
      source_type: 'humain',
      origine: 'humain',
      statut: 'nouvelle',
    })
    .select('*')
    .single()
  if (error) throw new ErreurUsoap(`Création de l'alerte impossible : ${error.message}`, 500)
  await journaliserAudit(client, {
    acteur: params.acteur,
    action: 'creation_alerte_manuelle',
    entiteType: 'alerte',
    entiteId: data.id,
    apres: { titre: params.titre, gravite: params.gravite || 'avertissement' },
  })
  return data
}

/**
 * Clé d'identité stable d'une alerte déterministe : elle ne dépend jamais d'un
 * identifiant éphémère (snapshot recalculé) afin qu'une condition durable ne
 * recrée pas une alerte à chaque recalcul, et qu'une condition levée puisse
 * être résolue automatiquement.
 */
export function cleAlerte(params: {
  type: string
  source_id?: string | null
  ec_code?: string | null
  pq_id?: string | null
  titre?: string | null
}): string {
  if (params.source_id) return `${params.type}:source:${params.source_id}`
  if (params.ec_code) return `${params.type}:ec:${params.ec_code}`
  if (params.pq_id) return `${params.type}:pq:${params.pq_id}`
  return `${params.type}:titre:${params.titre ?? ''}`
}

async function alerteDejaActive(
  client: SupabaseClient,
  params: {
    cycleId: string
    typeAlerte: string
    sourceId?: string | null
    ecCode?: string | null
    pqId?: string | null
    titre?: string | null
  },
): Promise<boolean> {
  let q = client
    .from('usoap_alertes')
    .select('id')
    .eq('cycle_id', params.cycleId)
    .eq('type_alerte', params.typeAlerte)
    .in('statut', ['nouvelle', 'en_revue'])
    .limit(1)
  if (params.sourceId) q = q.eq('source_id', params.sourceId)
  else if (params.ecCode) q = q.eq('ec_code', params.ecCode)
  else if (params.pqId) q = q.eq('pq_id', params.pqId)
  else if (params.titre) q = q.eq('titre', params.titre)
  const { data } = await q
  return (data ?? []).length > 0
}

export interface ResultatEvaluationAlertes {
  cycle_id: string
  nb_creees: number
  nb_resolues: number
  nb_ignorees_doublons: number
  par_type: Record<string, number>
}

export async function evaluerAlertes(
  client: SupabaseClient,
  params: { cycleId?: string | null; acteur?: ActeurUsoap | null },
): Promise<ResultatEvaluationAlertes> {
  const cycle = await resoudreCycleSituation(client, params.cycleId)
  if (!cycle) throw new ErreurUsoap('Aucun cycle USOAP disponible.', 404, 'CYCLE_INTROUVABLE')
  const seuils = await obtenirSeuilsAlertes(client)
  const aujourdHui = new Date().toISOString().slice(0, 10)
  const [pacs, deficiences, structures, ceSynthese, eiSeries] = await Promise.all([
    chargerPacsCockpit(client, cycle.id),
    chargerDeficiencesCockpit(client, cycle.id),
    chargerStructures(client),
    client.from('v_usoap_ec_synthese').select('*').eq('cycle_id', cycle.id),
    client
      .from('v_usoap_ei_series')
      .select('*')
      .eq('cycle_id', cycle.id)
      .eq('portee', 'domaine')
      .not('valeur', 'is', null)
      .order('calcule_le', { ascending: false })
      .limit(200),
  ])

  interface Candidat {
    type: string
    gravite: string
    strategique: boolean
    titre: string
    detail: string
    ec_code?: string | null
    pq_id?: string | null
    source_type?: string
    source_id?: string | null
  }
  const candidats: Candidat[] = []

  for (const pac of pacs) {
    if (pac.statut_mise_en_oeuvre === 'annule') continue
    const enRetard = estPacEnRetard(pac, aujourdHui)
    if (enRetard) {
      candidats.push({
        type: 'pac_retard',
        gravite: 'majeure',
        strategique: true,
        titre: `PAC en retard : ${pac.reference || pac.titre}`,
        detail: `Échéance cible ${pac.echeance_cible || 'non définie'} — étape atteinte ${ordreEtapeAtteinteMax(pac)}/6.`,
        ec_code: pac.ec_principal,
        source_type: 'pac',
        source_id: pac.id,
      })
    }
    if (pac.statut_soumission_oaci !== 'accepte' && pac.statut_soumission_oaci !== 'non_soumis') {
      candidats.push({
        type: 'pac_non_accepte',
        gravite: 'avertissement',
        strategique: true,
        titre: `PAC non accepté par l'OACI : ${pac.reference || pac.titre}`,
        detail: `Statut de soumission OACI : ${pac.statut_soumission_oaci}.`,
        ec_code: pac.ec_principal,
        source_type: 'pac',
        source_id: pac.id,
      })
    }
    if (pac.statut_soumission_oaci === 'accepte' && ordreEtapeAtteinteMax(pac) < 5) {
      candidats.push({
        type: 'preuve_efficacite_manquante',
        gravite: 'avertissement',
        strategique: true,
        titre: `Preuve d'efficacité manquante : ${pac.reference || pac.titre}`,
        detail: `Le PAC est accepté mais l'efficacité (étape 5) n'est pas encore vérifiée.`,
        ec_code: pac.ec_principal,
        source_type: 'pac',
        source_id: pac.id,
      })
    }
  }

  for (const d of deficiences) {
    if (d.statut_interne !== 'resolue_interne' && d.statut_officiel !== 'resolue_oaci') {
      candidats.push({
        type: 'deficience_persistante',
        gravite: 'majeure',
        strategique: true,
        titre: `Déficience persistante : ${d.libelle}`,
        detail: `EC ${d.ec_code} — identifiée le ${d.date_identification || 'date inconnue'}.`,
        ec_code: d.ec_code,
        pq_id: d.pq_id,
        source_type: 'deficience',
        source_id: d.id,
      })
    }
  }

  // PPQ non satisfaisantes (dernier résultat officiel ou évaluation interne validée).
  const { data: ppqVersions } = await client
    .from('usoap_pq_versions')
    .select('pq_id, numero_affiche, ec_code')
    .eq('edition_id', String(cycle.edition_id))
    .eq('ppq', true)
    .eq('statut_ligne', 'active')
  const ppqIds = (ppqVersions ?? []).map(p => p.pq_id)
  if (ppqIds.length > 0) {
    const [resOff, evals] = await Promise.all([
      client.from('usoap_resultats_officiels').select('pq_id, statut_officiel, date_resultat, created_at').eq('cycle_id', cycle.id).in('pq_id', ppqIds).eq('actif', true).eq('statut_enregistrement', 'valide'),
      client.from('usoap_evaluations').select('pq_id, statut_interne, statut_interne_valide, etat_cycle_vie, updated_at').eq('cycle_id', cycle.id).in('pq_id', ppqIds),
    ])
    const dernier = new Map<string, any>()
    for (const r of resOff.data ?? []) {
      const ex = dernier.get(r.pq_id)
      if (!ex || (r.date_resultat || r.created_at) > (ex.date_resultat || ex.created_at)) dernier.set(r.pq_id, r)
    }
    for (const v of ppqVersions ?? []) {
      const r = dernier.get(v.pq_id)
      const e = (evals.data ?? []).find(x => x.pq_id === v.pq_id)
      const nonSat = r?.statut_officiel === 'non_satisfaisant' ||
        (e && ['valide', 'a_reviser'].includes(e.etat_cycle_vie) && e.statut_interne_valide === 'non_satisfaisant')
      if (nonSat) {
        candidats.push({
          type: 'ppq_non_satisfaisante',
          gravite: 'majeure',
          strategique: true,
          titre: `PPQ non satisfaisante : ${v.numero_affiche}`,
          detail: `EC ${v.ec_code} — source : ${r ? 'résultat officiel OACI' : 'évaluation interne'}.`,
          ec_code: v.ec_code,
          pq_id: v.pq_id,
          source_type: 'pq',
          source_id: v.pq_id,
        })
      }
    }
  }

  // EC en difficulté à partir des dernières valeurs EI (officiel prioritaire, sinon interne).
  const dernierOfficiel = new Map<string, any>()
  const dernierInterne = new Map<string, any>()
  for (const s of eiSeries.data ?? []) {
    const cle = `${s.type_ei}:${s.portee}:${s.ec_code ?? ''}`
    const map = s.type_ei === 'officiel' ? dernierOfficiel : dernierInterne
    if (!map.has(cle)) map.set(cle, s)
  }
  const { data: dernieresValeurs } = await client
    .from('v_usoap_ei_courant')
    .select('*')
    .eq('cycle_id', cycle.id)
    .eq('portee', 'ec')
    .eq('portee_calcul', 'cumul_cycle')
  for (const s of dernieresValeurs ?? []) {
    if (s.valeur !== null && Number(s.valeur) < seuils.ei_ec_bas) {
      const officiel = s.type_ei === 'officiel'
      candidats.push({
        type: 'ec_difficulte',
        gravite: s.valeur < seuils.ei_ec_bas - 15 ? 'critique' : 'majeure',
        strategique: true,
        titre: `${s.ec_code} sous le seuil (${Number(s.valeur).toFixed(1)} %)`,
        detail: `EI ${officiel ? 'officiel OACI' : 'interne indicatif'} ${Number(s.valeur).toFixed(1)} % < seuil ${seuils.ei_ec_bas} %.`,
        ec_code: s.ec_code,
        // Pas de source_id : l'id du snapshot change à chaque recalcul.
        source_type: 'ei_snapshot',
        source_id: null,
      })
    }
  }

  // Évolution défavorable de l'EI domaine (officiel et interne séparément).
  const seriesDomaine = (eiSeries.data ?? []).filter(s => {
    const d = (s as any).details || {}
    if (d.import_oaci === true && d.agregat_officiel === true && d.perimetre_audit !== 'AGA') return false
    return true
  })
  for (const type of ['officiel', 'interne']) {
    const serie = seriesDomaine
      .filter(s => s.type_ei === type && s.portee === 'domaine' && s.portee_calcul === 'cumul_cycle' && s.valeur !== null)
    const dernier = serie[0]
    const precedent = serie[1]
    if (dernier && precedent && (Number(precedent.valeur) - Number(dernier.valeur)) >= seuils.baisse_ei_points) {
      candidats.push({
        type: 'evolution_ei_defavorable',
        gravite: 'majeure',
        strategique: true,
        titre: `Baisse de l'EI ${type === 'officiel' ? 'officiel' : 'interne indicatif'} de ${(Number(precedent.valeur) - Number(dernier.valeur)).toFixed(1)} points`,
        detail: `Passage de ${Number(precedent.valeur).toFixed(1)} % à ${Number(dernier.valeur).toFixed(1)} %.`,
        source_type: 'ei_snapshot',
        source_id: null,
      })
    }
  }

  // Couverture EI insuffisante.
  for (const type of ['officiel', 'interne']) {
    const s = (dernieresValeurs ?? []).find(x => x.type_ei === type && x.portee === 'domaine' && x.portee_calcul === 'cumul_cycle') ||
      (dernierOfficiel.get(`${type}:domaine:`) ?? null)
    if (s && s.valeur !== null && s.valeur !== undefined && s.taux_couverture !== null && Number(s.taux_couverture) < seuils.couverture_min) {
      candidats.push({
        type: 'couverture_insuffisante',
        gravite: 'avertissement',
        strategique: true,
        titre: `Couverture EI ${type === 'officiel' ? 'officiel' : 'interne'} insuffisante (${Number(s.taux_couverture).toFixed(1)} %)`,
        detail: `Moins de ${seuils.couverture_min} % des PQ applicables sont évaluées.`,
        source_type: 'ei_snapshot',
        source_id: null,
      })
    }
  }

  // Évaluations à réviser.
  const { data: aRevoir } = await client
    .from('usoap_evaluations')
    .select('id, pq_id, motif_a_reviser')
    .eq('cycle_id', cycle.id)
    .eq('a_reviser', true)
  for (const e of aRevoir ?? []) {
    candidats.push({
      type: 'evaluation_a_revoir',
      gravite: 'avertissement',
      strategique: false,
      titre: 'Évaluation interne à réviser',
      detail: e.motif_a_reviser || 'Une source liée a changé.',
      source_type: 'evaluation',
      source_id: e.id,
    })
  }

  void structures
  void ceSynthese

  let creees = 0
  let doublons = 0
  const parType: Record<string, number> = {}
  const clesCandidats = new Set(candidats.map(c => cleAlerte({
    type: c.type,
    source_id: c.source_id ?? null,
    ec_code: c.ec_code ?? null,
    pq_id: c.pq_id ?? null,
    titre: c.titre,
  })))
  for (const c of candidats) {
    const existe = await alerteDejaActive(client, {
      cycleId: cycle.id,
      typeAlerte: c.type,
      sourceId: c.source_id ?? null,
      ecCode: c.ec_code ?? null,
      pqId: c.pq_id ?? null,
      titre: c.titre,
    })
    if (existe) { doublons += 1; continue }
    const { error } = await client.from('usoap_alertes').insert({
      cycle_id: cycle.id,
      pq_id: c.pq_id ?? null,
      ec_code: c.ec_code ?? null,
      type_alerte: c.type,
      gravite: c.gravite,
      niveau_strategique: c.strategique,
      titre: c.titre,
      detail: c.detail,
      source_type: c.source_type ?? 'systeme',
      source_id: c.source_id ?? null,
      origine: 'systeme',
      statut: 'nouvelle',
    })
    if (!error) {
      creees += 1
      parType[c.type] = (parType[c.type] ?? 0) + 1
    }
  }

  // Résolution automatique : une alerte système encore « nouvelle » dont la
  // condition a disparu (PAC résolu, déficience soldée, seuil rétabli…) est
  // clôturée. Les alertes déjà prises en main par un humain (en_revue, ignoree,
  // resolue) ne sont jamais modifiées automatiquement.
  let resolues = 0
  try {
    const { data: actives } = await client
      .from('usoap_alertes')
      .select('id, type_alerte, source_id, ec_code, pq_id, titre')
      .eq('cycle_id', cycle.id)
      .eq('origine', 'systeme')
      .eq('statut', 'nouvelle')
    const maintenant = new Date().toISOString()
    for (const alerte of actives ?? []) {
      const cle = cleAlerte({
        type: alerte.type_alerte,
        source_id: alerte.source_id,
        ec_code: alerte.ec_code,
        pq_id: alerte.pq_id,
        titre: alerte.titre,
      })
      if (clesCandidats.has(cle)) continue
      const { error } = await client
        .from('usoap_alertes')
        .update({
          statut: 'resolue',
          decision: 'Résolution automatique : condition levée',
          traite_le: maintenant,
        })
        .eq('id', alerte.id)
      if (!error) resolues += 1
    }
  } catch (e) {
    console.error('[usoap/alertes] résolution automatique impossible', e)
  }

  await journaliserAudit(client, {
    acteur: params.acteur ?? null,
    action: 'evaluation_alertes',
    entiteType: 'cycle',
    entiteId: cycle.id,
    apres: { nb_creees: creees, nb_resolues: resolues, nb_doublons: doublons, par_type: parType },
  })
  if (creees > 0 || resolues > 0) {
    await emettreEvenement(client, {
      cycleId: cycle.id,
      typeEvenement: 'alertes_evaluees',
      entiteType: 'cycle',
      entiteId: cycle.id,
      payload: { nb_creees: creees, nb_resolues: resolues, par_type: parType },
      acteur: params.acteur ?? null,
    })
  }
  return {
    cycle_id: cycle.id,
    nb_creees: creees,
    nb_resolues: resolues,
    nb_ignorees_doublons: doublons,
    par_type: parType,
  }
}
