// lib/usoap/supervision/service.ts
// Vues de pilotage interne AERORISQ :
// - admin : supervision, file d'attente de validation, qualité, activité, audit ;
// - inspecteur : « Mon travail USOAP » (mes contributions et soumissions).
// Aucun indicateur officiel n'est modifié ici : lecture et agrégation seulement.

import type { SupabaseClient } from '@supabase/supabase-js'
import { resoudreCycleSituation } from '@/lib/usoap/cockpit/service'
import { ETAPES_PAC_VALIDATION_ADMIN, exigerAdminUsoap, exigerProducteurUsoap } from '@/lib/usoap/roles'
import { journaliserAudit, emettreEvenement } from '@/lib/usoap/audit'
import { ErreurUsoap, type ActeurUsoap } from '@/lib/usoap/types'
import type { CibleContribution, TypeDemandeContribution } from '@/lib/usoap/constantes'
import {
  creerContribution,
  listerContributions,
  listerLecons,
  type ContributionUsoap,
} from '@/lib/usoap/contributions/service'

interface ContexteCycle {
  cycle: Awaited<ReturnType<typeof resoudreCycleSituation>>
  pqParId: Map<string, { numero_affiche: string; ec_code: string; question_texte?: string; ppq?: boolean }>
}

async function chargerContexte(client: SupabaseClient, cycleId?: string | null): Promise<ContexteCycle> {
  const cycle = await resoudreCycleSituation(client, cycleId)
  const pqParId = new Map<string, { numero_affiche: string; ec_code: string; question_texte?: string; ppq?: boolean }>()
  if (cycle?.edition_id) {
    const { data } = await client
      .from('usoap_pq_versions')
      .select('pq_id, numero_affiche, ec_code, question_texte, ppq')
      .eq('edition_id', cycle.edition_id)
      .eq('statut_ligne', 'active')
    for (const p of data ?? []) pqParId.set(p.pq_id, p as any)
  }
  return { cycle, pqParId }
}

async function chargerUtilisateurs(client: SupabaseClient) {
  const { data } = await client.from('utilisateurs').select('id, nom, prenom, email, role')
  const map = new Map<string, { nom: string; email: string; role: string }>()
  for (const u of data ?? []) {
    map.set(u.id, {
      nom: `${u.prenom || ''} ${u.nom || ''}`.trim() || u.email || u.id,
      email: u.email || '',
      role: u.role || '',
    })
  }
  return map
}

export async function tableauBordSupervision(
  client: SupabaseClient,
  params: { cycleId?: string | null; acteur: ActeurUsoap },
) {
  exigerAdminUsoap(params.acteur)
  const { cycle, pqParId } = await chargerContexte(client, params.cycleId)
  if (!cycle) {
    return {
      cycle: null,
      date_reference: new Date().toISOString().slice(0, 10),
      compteurs: null,
      evaluations: [],
      preuves: [],
      resultats: [],
      pacs: [],
      etapes_pac: [],
      contributions: [],
      imports: [],
      jobs_echec: [],
      activite_inspecteurs: [],
      audit_recent: [],
      lecons: [],
      suggestions: [],
      contributions_ouvertes: 0,
    }
  }

  const [evalsRes, preuvesRes, docsRes, resultatsRes, pacsRes, importsRes, jobsRes, auditRes, suggestionsRes, utilisateurs, contributions, lecons] = await Promise.all([
    client.from('usoap_evaluations').select('*').eq('cycle_id', cycle.id).order('updated_at', { ascending: false }).limit(1000),
    client.from('usoap_preuves').select('*').is('deleted_at', null).order('created_at', { ascending: false }).limit(1000),
    client.from('usoap_documents').select('id, titre, statut_cycle_vie, created_by, created_at').is('deleted_at', null).order('created_at', { ascending: false }).limit(1000),
    client.from('usoap_resultats_officiels').select('*').eq('cycle_id', cycle.id).order('created_at', { ascending: false }).limit(1000),
    client.from('usoap_pac').select('*').eq('cycle_id', cycle.id).is('deleted_at', null).order('created_at', { ascending: false }),
    client.from('usoap_referentiel_imports').select('*').order('created_at', { ascending: false }).limit(100),
    client.from('usoap_jobs').select('*').order('created_at', { ascending: false }).limit(100),
    client.from('usoap_audit_log').select('*').order('created_at', { ascending: false }).limit(100),
    client.from('usoap_suggestions_ia').select('*').eq('statut', 'proposee').order('created_at', { ascending: false }).limit(100),
    chargerUtilisateurs(client),
    listerContributions(client, { limite: 200, avecEvenements: false }),
    listerLecons(client, { limite: 100 }),
  ])

  const evaluations = (evalsRes.data ?? []) as any[]
  const preuves = (preuvesRes.data ?? []) as any[]
  const documents = (docsRes.data ?? []) as any[]
  const resultats = (resultatsRes.data ?? []) as any[]
  const pacs = (pacsRes.data ?? []) as any[]
  const imports = (importsRes.data ?? []) as any[]
  const jobs = (jobsRes.data ?? []) as any[]
  const audit = (auditRes.data ?? []) as any[]
  const suggestions = (suggestionsRes.data ?? []) as any[]

  const pacIds = pacs.map(p => p.id)
  const etapesRes = pacIds.length > 0
    ? await client.from('usoap_pac_etapes').select('*').in('pac_id', pacIds).order('ordre')
    : { data: [] as any[] }
  const etapes = (etapesRes.data ?? []) as any[]

  const nom = (id?: string | null) => (id ? utilisateurs.get(id)?.nom || null : null)
  const docParId = new Map(documents.map((d: any) => [d.id, d]))
  const pqInfo = (pqId?: string | null) => {
    if (!pqId) return { numero: null as string | null, ec: null as string | null }
    const p = pqParId.get(pqId)
    return { numero: p?.numero_affiche || null, ec: p?.ec_code || null }
  }

  const evaluationsEnAttente = evaluations
    .filter(e => ['en_attente_validation', 'a_reviser'].includes(e.etat_cycle_vie))
    .map(e => ({
      ...e,
      pq_numero: pqInfo(e.pq_id).numero,
      ec_code: pqInfo(e.pq_id).ec,
      auteur_nom: nom(e.propose_par),
    }))

  const preuvesFile = preuves
    .filter(p => ['brouillon', 'proposee_ia', 'en_attente', 'rejetee'].includes(p.etat_validation))
    .slice(0, 200)
    .map(p => ({ ...p, document: docParId.get(p.document_id) || null, auteur_nom: nom(p.created_by) }))

  const resultatsFile = resultats
    .filter(r => r.actif && r.statut_enregistrement === 'saisi')
    .map(r => ({
      ...r,
      pq_numero: pqInfo(r.pq_id).numero,
      ec_code: pqInfo(r.pq_id).ec,
      auteur_nom: nom(r.saisi_par),
    }))

  const pacsFile = pacs
    .filter(p => ['non_soumis', 'retourne_complement', 'soumis_en_attente'].includes(p.statut_soumission_oaci))
    .map(p => ({ ...p, auteur_nom: nom(p.created_by) }))

  const pacParId = new Map(pacs.map(p => [p.id, p]))
  const etapesAdmin = etapes
    .filter(e => (ETAPES_PAC_VALIDATION_ADMIN as readonly string[]).includes(e.etape) && ['en_cours', 'atteinte'].includes(e.statut))
    .map(e => {
      const p = pacParId.get(e.pac_id)
      return {
        ...e,
        pac_reference: p?.reference || null,
        pac_titre: p?.titre || null,
        ec_principal: p?.ec_principal || null,
        auteur_nom: nom(e.validee_par || e.declaree_par),
      }
    })

  const contributionsOuvertes = contributions.filter(c => ['ouverte', 'en_revue'].includes(c.statut))

  const importsAValider = imports.filter(i => ['en_attente', 'analyse', 'a_valider'].includes(i.statut))
  const jobsEchec = jobs.filter(j => j.statut === 'echec')

  // Activité par contributeur (inspecteurs et admin).
  const activite = new Map<string, { id: string; nom: string; role: string; email: string; evaluations: number; preuves: number; documents: number; pacs: number; resultats: number; contributions: number; derniere_activite: string | null }>()
  const ajouterActivite = (userId: string | null | undefined, champ: 'evaluations' | 'preuves' | 'documents' | 'pacs' | 'resultats' | 'contributions', date?: string | null) => {
    if (!userId) return
    const u = utilisateurs.get(userId)
    if (!activite.has(userId)) {
      activite.set(userId, {
        id: userId,
        nom: u?.nom || userId,
        role: u?.role || '',
        email: u?.email || '',
        evaluations: 0, preuves: 0, documents: 0, pacs: 0, resultats: 0, contributions: 0,
        derniere_activite: null,
      })
    }
    const item = activite.get(userId)!
    item[champ] += 1
    if (date && (!item.derniere_activite || date > item.derniere_activite)) item.derniere_activite = date
  }
  for (const e of evaluations) ajouterActivite(e.propose_par, 'evaluations', e.updated_at || e.created_at)
  for (const p of preuves) ajouterActivite(p.created_by, 'preuves', p.created_at)
  for (const d of documents) ajouterActivite(d.created_by, 'documents', d.created_at)
  for (const p of pacs) ajouterActivite(p.created_by, 'pacs', p.created_at)
  for (const r of resultats) ajouterActivite(r.saisi_par, 'resultats', r.created_at)
  for (const c of contributions) ajouterActivite(c.demandeur_id, 'contributions', c.created_at)
  const activiteInspecteurs = Array.from(activite.values())
    .filter(a => a.role === 'inspector' || a.role === 'admin')
    .sort((a, b) => {
      if (a.role !== b.role) return a.role === 'inspector' ? -1 : 1
      const da = a.derniere_activite || ''
      const db = b.derniere_activite || ''
      return db.localeCompare(da)
    })

  const auditRecent = audit.map(a => ({
    ...a,
    acteur_nom: nom(a.acteur_id),
  }))

  return {
    cycle,
    date_reference: new Date().toISOString().slice(0, 10),
    compteurs: {
      evaluations_en_attente: evaluationsEnAttente.length,
      evaluations_validees: evaluations.filter(e => e.etat_cycle_vie === 'valide').length,
      preuves_a_valider: preuvesFile.length,
      preuves_validees: preuves.filter(p => p.etat_validation === 'validee').length,
      resultats_a_valider: resultatsFile.length,
      pacs_a_soumettre: pacs.filter(p => ['non_soumis', 'retourne_complement'].includes(p.statut_soumission_oaci)).length,
      pacs_en_attente_oaci: pacs.filter(p => p.statut_soumission_oaci === 'soumis_en_attente').length,
      etapes_pac_a_controler: etapesAdmin.length,
      contributions_ouvertes: contributionsOuvertes.length,
      imports_a_valider: importsAValider.length,
      jobs_echec: jobsEchec.length,
      lecons_apprises: lecons.length,
      suggestions_a_examiner: suggestions.length,
    },
    suggestions,
    evaluations: evaluationsEnAttente,
    preuves: preuvesFile,
    resultats: resultatsFile,
    pacs: pacsFile,
    etapes_pac: etapesAdmin,
    contributions: contributionsOuvertes.slice(0, 100),
    contributions_ouvertes: contributionsOuvertes.length,
    imports: importsAValider,
    jobs_echec: jobsEchec,
    activite_inspecteurs: activiteInspecteurs,
    audit_recent: auditRecent,
    lecons,
  }
}

export async function monTravailUsoap(
  client: SupabaseClient,
  params: { cycleId?: string | null; acteur: ActeurUsoap },
) {
  exigerProducteurUsoap(params.acteur)
  const { cycle, pqParId } = await chargerContexte(client, params.cycleId)
  const utilisateurId = params.acteur.userId
  if (!cycle) {
    return {
      cycle: null,
      compteurs: null,
      evaluations: [],
      preuves: [],
      pacs: [],
      resultats: [],
      mes_contributions: [],
      demandes_ouvertes: [],
      lecons: [],
    }
  }
  const [evalsRes, preuvesRes, pacsRes, resultatsRes, contributions, lecons] = await Promise.all([
    client.from('usoap_evaluations').select('*').eq('cycle_id', cycle.id).eq('propose_par', utilisateurId).order('updated_at', { ascending: false }),
    client.from('usoap_preuves').select('*').is('deleted_at', null).eq('created_by', utilisateurId).order('created_at', { ascending: false }).limit(500),
    client.from('usoap_pac').select('*').eq('cycle_id', cycle.id).is('deleted_at', null).order('created_at', { ascending: false }),
    client.from('usoap_resultats_officiels').select('*').eq('cycle_id', cycle.id).eq('saisi_par', utilisateurId).order('created_at', { ascending: false }),
    listerContributions(client, { limite: 200, avecEvenements: false }),
    listerLecons(client, { cycleId: cycle.id, limite: 50 }),
  ])

  const pqInfo = (pqId?: string | null) => {
    if (!pqId) return { numero: null as string | null, ec: null as string | null }
    const p = pqParId.get(pqId)
    return { numero: p?.numero_affiche || null, ec: p?.ec_code || null }
  }
  const evaluations = ((evalsRes.data ?? []) as any[]).map(e => ({
    ...e,
    pq_numero: pqInfo(e.pq_id).numero,
    ec_code: pqInfo(e.pq_id).ec,
  }))
  const preuves = (preuvesRes.data ?? []) as any[]
  const pacs = ((pacsRes.data ?? []) as any[]).filter(p => p.created_by === utilisateurId || p.responsable_id === utilisateurId)
  const resultats = ((resultatsRes.data ?? []) as any[]).map(r => ({
    ...r,
    pq_numero: pqInfo(r.pq_id).numero,
    ec_code: pqInfo(r.pq_id).ec,
  }))
  const mesContributions = contributions.filter(c => c.demandeur_id === utilisateurId)
  const demandesOuvertes = contributions.filter(c => ['ouverte', 'en_revue'].includes(c.statut) && c.demandeur_id !== utilisateurId)

  return {
    cycle,
    compteurs: {
      evaluations_a_valider_admin: evaluations.filter(e => ['en_attente_validation', 'a_reviser'].includes(e.etat_cycle_vie)).length,
      evaluations_validees: evaluations.filter(e => e.etat_cycle_vie === 'valide').length,
      preuves_a_valider_admin: preuves.filter(p => ['brouillon', 'proposee_ia', 'en_attente', 'rejetee'].includes(p.etat_validation)).length,
      preuves_validees: preuves.filter(p => p.etat_validation === 'validee').length,
      pacs: pacs.length,
      resultats_a_valider_admin: resultats.filter(r => r.actif && r.statut_enregistrement === 'saisi').length,
      contributions_ouvertes: mesContributions.filter(c => ['ouverte', 'en_revue'].includes(c.statut)).length,
      demandes_a_traiter: demandesOuvertes.length,
    },
    evaluations,
    preuves,
    pacs,
    resultats,
    mes_contributions: mesContributions,
    demandes_ouvertes: demandesOuvertes.slice(0, 100),
    lecons,
  }
}

export async function creerDemandePreuveDepuisPq(
  client: SupabaseClient,
  params: {
    cycleId: string
    pqId?: string | null
    pqNumero: string
    pqLibelle: string
    preuvesAttendues: string[]
    sourceReference?: string | null
    cleExterne?: string | null
    acteur: ActeurUsoap
  },
): Promise<ContributionUsoap> {
  return creerContribution(client, {
    cycleId: params.cycleId,
    cibleType: 'pq' as CibleContribution,
    cibleId: params.pqId || null,
    cibleLibelle: `PQ ${params.pqNumero} — ${params.pqLibelle}`.slice(0, 500),
    typeDemande: 'demande_preuve' as TypeDemandeContribution,
    titre: `Preuves à collecter — PQ ${params.pqNumero}`,
    motif: 'Preuves attendues pour la mise en œuvre du PAC issu de l’audit ICVM OACI.',
    proposition: { preuves_attendues: params.preuvesAttendues, pq_numero: params.pqNumero },
    priorite: 'haute',
    origine: 'import_oaci',
    sourceReference: params.sourceReference || 'Preuves à collecter — PAC ICVM OACI',
    cleExterne: params.cleExterne || null,
    demandeurId: null,
    demandeurRole: 'systeme',
    acteur: params.acteur,
  })
}

export async function journaliserImportOaci(
  client: SupabaseClient,
  params: { cycleId?: string | null; resume: Record<string, unknown>; acteur: ActeurUsoap },
) {
  if (!params.resume || Object.keys(params.resume).length === 0) {
    throw new ErreurUsoap('Résumé d’import requis.', 400, 'RESUME_REQUIS')
  }
  await journaliserAudit(client, {
    acteur: params.acteur,
    action: 'import_donnees_oaci',
    entiteType: 'cycle',
    entiteId: params.cycleId || null,
    apres: params.resume,
  })
  await emettreEvenement(client, {
    cycleId: params.cycleId || null,
    typeEvenement: 'import_oaci',
    entiteType: 'cycle',
    entiteId: params.cycleId || null,
    payload: params.resume,
    acteur: params.acteur,
  })
}
