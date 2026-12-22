// scripts/seed-usoap-oaci.mjs
// Alimente l'application avec les données réelles extraites des rapports OACI
// USOAP CMA Sénégal (Full Scope 2019 et ICVM 2024) et du PAC ICVM 2026.
//
// Usage :
//   node scripts/seed-usoap-oaci.mjs
//   node scripts/seed-usoap-oaci.mjs --source-dir "C:\chemin\vers\PAC OACI ICVM"
//
// Prérequis : parties SQL 30 à 38 exécutées dans Supabase, variables
// NEXT_PUBLIC_SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY dans .env.local.
// Script idempotent : il peut être relancé sans dupliquer les données.

import fs from 'fs'
import path from 'path'
import crypto from 'crypto'
import { fileURLToPath } from 'url'
import { createClient } from '@supabase/supabase-js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const RACINE = path.resolve(__dirname, '..')

function chargerEnv() {
  const env = { ...process.env }
  const fichier = path.join(RACINE, '.env.local')
  if (fs.existsSync(fichier)) {
    for (const ligne of fs.readFileSync(fichier, 'utf8').split(/\r?\n/)) {
      const m = ligne.match(/^([A-Z0-9_]+)=(.*)$/)
      if (m && !env[m[1]]) env[m[1]] = m[2].trim().replace(/^"|"$/g, '')
    }
  }
  return env
}

const env = chargerEnv()
if (!env.NEXT_PUBLIC_SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
  console.error('NEXT_PUBLIC_SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY sont requis (.env.local).')
  process.exit(1)
}

const args = process.argv.slice(2)
const idxSource = args.indexOf('--source-dir')
const sourceDir = idxSource >= 0 && args[idxSource + 1]
  ? args[idxSource + 1]
  : 'C:\\Users\\mouhamadou.ba\\OneDrive - ANACIM\\Bureau\\DOC ANACIM 2026\\PAC OACI ICVM'

const DATA_PATH = path.join(__dirname, 'data', 'usoap-oaci-aga-reports.json')
if (!fs.existsSync(DATA_PATH)) {
  console.error(`Données introuvables : ${DATA_PATH}`)
  process.exit(1)
}
const dataset = JSON.parse(fs.readFileSync(DATA_PATH, 'utf8'))
const sb = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
})

function sha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex')
}

function dateFrVersIso(valeur) {
  if (!valeur) return null
  const m = String(valeur).trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/)
  if (!m) return null
  return `${m[3]}-${m[2]}-${m[1]}`
}

function statutActionDepuisAvancement(avancement) {
  const a = String(avancement || '').toLowerCase()
  if (a.includes('achev') || a.includes('termin')) return 'realisee'
  if (a.includes('non d') || a.includes('début') || a.includes('debut')) return 'planifiee'
  if (a.includes('%')) return 'en_cours'
  return 'planifiee'
}

function nomSecurise(nom) {
  return String(nom || 'document').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'document'
}

function mimeDe(nom) {
  const ext = path.extname(nom).toLowerCase()
  if (ext === '.pdf') return 'application/pdf'
  if (ext === '.docx') return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  if (ext === '.xlsx') return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  return 'application/octet-stream'
}

async function chargerAdminId() {
  const { data } = await sb.from('utilisateurs').select('id, email, role').eq('role', 'admin').limit(1).maybeSingle()
  return data?.id || null
}

async function assurerDocument(adminId, sourceDoc) {
  const chemin = path.join(sourceDir, sourceDoc.fichier)
  if (!fs.existsSync(chemin)) {
    console.warn(`! Fichier source absent : ${chemin}`)
    return null
  }
  const buffer = fs.readFileSync(chemin)
  const empreinte = sha256(buffer)
  const { data: existant } = await sb.from('usoap_documents').select('*').eq('empreinte_sha256', empreinte).maybeSingle()
  if (existant) {
    console.log(`= Document déjà importé : ${sourceDoc.fichier}`)
    return existant
  }
  const docId = crypto.randomUUID()
  const objetPath = `documents/${docId}/v1-${crypto.randomUUID()}-${nomSecurise(sourceDoc.fichier)}`
  const mime = mimeDe(sourceDoc.fichier)
  const { error: errUpload } = await sb.storage.from('usoap-evidence').upload(objetPath, buffer, {
    contentType: mime,
    upsert: false,
  })
  if (errUpload) {
    console.warn(`! Upload impossible pour ${sourceDoc.fichier} : ${errUpload.message}`)
    return null
  }
  const { data: doc, error: errDoc } = await sb.from('usoap_documents').insert({
    id: docId,
    titre: sourceDoc.libelle,
    type_document: sourceDoc.fichier.endsWith('.pdf') ? 'rapport' : 'procedure',
    emetteur: sourceDoc.fichier.includes('ICVM') || sourceDoc.fichier.includes('CMA') ? 'OACI' : 'ANACIM',
    reference: sourceDoc.fichier,
    version_libelle: 'Import initial',
    langue: 'fr',
    statut_cycle_vie: 'actif',
    origine: 'televerse',
    fichier_nom: sourceDoc.fichier,
    fichier_mime: mime,
    fichier_taille: buffer.length,
    empreinte_sha256: empreinte,
    description: 'Document source officiel OACI / ANACIM — import USOAP CMA AGA.',
    metadata: { import_oaci: true, fichier_source: sourceDoc.fichier },
    created_by: adminId,
  }).select('*').single()
  if (errDoc || !doc) throw new Error(`Création document impossible : ${errDoc?.message}`)
  const { data: version, error: errVersion } = await sb.from('usoap_document_versions').insert({
    document_id: docId,
    numero_version: 1,
    fichier_path: objetPath,
    fichier_nom: sourceDoc.fichier,
    fichier_mime: mime,
    fichier_taille: buffer.length,
    sha256: empreinte,
    motif: 'Import rapport OACI / PAC ICVM',
    depose_par: adminId,
    statut: 'active',
  }).select('*').single()
  if (errVersion || !version) throw new Error(`Version document impossible : ${errVersion?.message}`)
  await sb.from('usoap_documents').update({ version_courante_id: version.id }).eq('id', docId)
  console.log(`+ Document importé : ${sourceDoc.fichier}`)
  return doc
}

async function assurerEditionHistorique(adminId) {
  const h = dataset.history.edition
  const { data: existante } = await sb.from('usoap_editions')
    .select('*')
    .eq('domaine_code', 'AGA')
    .eq('code_edition', h.code_edition)
    .eq('revision', h.revision)
    .maybeSingle()
  if (existante) {
    const { data: maj } = await sb.from('usoap_editions').update({
      libelle: h.libelle,
      metadata: {
        historique: true,
        import_oaci: true,
        perimetre_import: 'AGA',
        source_documents: dataset.meta.source_documents,
        note: dataset.meta.note_referentiel,
      },
    }).eq('id', existante.id).select('*').single()
    console.log(`= Édition historique existante : ${h.code_edition}`)
    return maj || existante
  }
  const { data, error } = await sb.from('usoap_editions').insert({
    domaine_code: 'AGA',
    code_edition: h.code_edition,
    libelle: h.libelle,
    revision: h.revision,
    langue: 'fr',
    date_edition: h.date_edition,
    date_reception: h.date_edition,
    statut: 'archivee',
    nb_pq_attendu: null,
    nb_pq_importees: 0,
    metadata: {
      historique: true,
      import_oaci: true,
      source_documents: dataset.meta.source_documents,
      note: dataset.meta.note_referentiel,
    },
    importe_par: adminId,
    valide_par: adminId,
    valide_le: new Date().toISOString(),
  }).select('*').single()
  if (error || !data) throw new Error(`Édition historique impossible : ${error?.message}`)
  console.log(`+ Édition historique créée : ${h.code_edition}`)
  return data
}

async function assurerCycleHistorique(adminId, editionId) {
  const c = dataset.history.cycle
  const { data: existant } = await sb.from('usoap_cycles').select('*').eq('code', c.code).maybeSingle()
  if (existant) {
    const { data: maj } = await sb.from('usoap_cycles').update({ libelle: c.libelle }).eq('id', existant.id).select('*').single()
    console.log(`= Cycle historique existant : ${c.code}`)
    return maj || existant
  }
  const { data, error } = await sb.from('usoap_cycles').insert({
    domaine_code: 'AGA',
    code: c.code,
    libelle: c.libelle,
    statut: 'cloture',
    date_ouverture: c.date_ouverture,
    date_cloture: c.date_cloture,
    edition_id: editionId,
    created_by: adminId,
    valide_par: adminId,
    valide_le: new Date().toISOString(),
  }).select('*').single()
  if (error || !data) throw new Error(`Cycle historique impossible : ${error?.message}`)
  console.log(`+ Cycle historique créé : ${c.code}`)
  return data
}

async function assurerMission(adminId, cycle, editionId, mission, docParFichier) {
  const sourceFichier = mission.perimetre?.source_fichier
  const documentRapportId = sourceFichier ? (docParFichier.get(sourceFichier)?.id || null) : null
  const { data: existante } = await sb.from('usoap_missions').select('*').eq('code_oaci', mission.code_oaci).maybeSingle()
  if (existante) {
    const { data: maj } = await sb.from('usoap_missions').update({
      titre: mission.titre,
      date_debut: mission.date_debut,
      date_fin: mission.date_fin,
      date_confirmation_oaci: mission.date_confirmation_oaci,
      statut: mission.statut,
      perimetre_type: mission.perimetre_type,
      perimetre: mission.perimetre,
      document_rapport_id: documentRapportId || existante.document_rapport_id,
      reference_oaci: mission.reference_oaci,
      observations: mission.observations,
    }).eq('id', existante.id).select('*').single()
    console.log(`= Mission existante mise à jour (volet AGA) : ${mission.code_oaci}`)
    return maj || existante
  }
  const { data, error } = await sb.from('usoap_missions').insert({
    cycle_id: cycle.id,
    type_mission: mission.type_mission,
    code_oaci: mission.code_oaci,
    titre: mission.titre,
    ordre_sequence: mission.ordre_sequence,
    date_debut: mission.date_debut,
    date_fin: mission.date_fin,
    date_confirmation_oaci: mission.date_confirmation_oaci,
    statut: mission.statut,
    edition_id: editionId,
    perimetre_type: mission.perimetre_type,
    perimetre: mission.perimetre,
    document_rapport_id: documentRapportId,
    reference_oaci: mission.reference_oaci,
    observations: mission.observations,
    cree_par: adminId,
    valide_par: adminId,
    valide_le: mission.calcule_le,
  }).select('*').single()
  if (error || !data) throw new Error(`Mission impossible : ${error?.message}`)
  console.log(`+ Mission créée : ${mission.titre}`)
  return data
}

async function snapshotExiste(missionId, cleImport) {
  const { data } = await sb.from('usoap_ei_snapshots')
    .select('id, details')
    .eq('mission_id', missionId)
    .contains('details', { cle_import: cleImport })
    .limit(1)
  return (data ?? []).length > 0
}

async function assurerSnapshotsMission(adminId, cycle, editionId, mission, missionDb) {
  // Attention : les rapports OACI couvrent TOUS les domaines d'audit.
  // L'application étant limitée au domaine AGA, on n'importe comme snapshot
  // officiel que la valeur du domaine AGA. Les valeurs globales et par EC
  // (tous domaines) restent dans details.contexte_tous_domaines pour mémoire.
  const ei = mission.ei
  const cle = `oaci-${mission.key}-aga-${ei.domaine_aga_apres}`
  if (await snapshotExiste(missionDb.id, cle)) {
    console.log(`= Snapshot AGA déjà présent pour ${mission.code_oaci}`)
    return 0
  }
  const details = {
    cle_import: cle,
    import_oaci: true,
    agregat_officiel: true,
    perimetre_audit: 'AGA',
    domaine_code: 'AGA',
    portee_libelle: 'Domaine AGA — volet AGA du rapport OACI multi-domaines',
    source_fichier: mission.perimetre?.source_fichier || null,
    source_libelle: mission.reference_oaci,
    source_reference: mission.reference_oaci,
    valeur_avant: ei.domaine_aga_avant,
    valeur_apres: ei.domaine_aga_apres,
    contexte_tous_domaines: {
      ei_global_avant: ei.global_tous_domaines_avant,
      ei_global_apres: ei.global_tous_domaines_apres,
      par_ec_avant: ei.par_ec_tous_domaines_avant,
      par_ec_apres: ei.par_ec_tous_domaines_apres,
      par_domaine_avant: ei.par_domaine_tous_domaines_avant,
      par_domaine_apres: ei.par_domaine_tous_domaines_apres,
      note: 'Valeurs OACI tous domaines d’audit (LEG, ORG, PEL, OPS, AIR, AIG, ANS, AGA) conservées pour mémoire ; non utilisées pour l’EI AGA.',
    },
    perimetre: mission.perimetre,
    note: 'EI du domaine AGA publié dans le rapport officiel OACI (rapport multi-domaines). Aucun résultat par PQ dans le rapport PDF source.',
  }
  const { error } = await sb.from('usoap_ei_snapshots').insert({
    cycle_id: cycle.id,
    edition_id: editionId,
    mission_id: missionDb.id,
    type_ei: 'officiel',
    portee: 'domaine',
    ec_code: null,
    ppq_only: false,
    portee_calcul: 'mission',
    nb_satisfaisantes: 0,
    nb_non_satisfaisantes: 0,
    nb_non_applicables: 0,
    nb_non_evaluees: 0,
    nb_applicables: 0,
    valeur: ei.domaine_aga_apres,
    taux_couverture: null,
    formule_version: 'USOAP-EI-v1',
    declencheur: 'recalcul_manuel',
    calcule_le: mission.calcule_le,
    calcule_par: adminId,
    details,
  })
  if (error) throw new Error(`Snapshot EI AGA impossible pour ${mission.code_oaci} : ${error.message}`)
  console.log(`+ Snapshot EI officiel agrégé AGA créé pour ${mission.code_oaci} : ${ei.domaine_aga_avant} % -> ${ei.domaine_aga_apres} % (global tous domaines : ${ei.global_tous_domaines_avant} % -> ${ei.global_tous_domaines_apres} %)`)
  return 1
}

async function assurerDonneesAga2024(adminId) {
  const resume = { questions: 0, pacs: 0, contributions: 0, skip: null }
  const { error: errProbeContrib } = await sb.from('usoap_contributions').select('id').limit(1)
  const contributionsDisponibles = !errProbeContrib
  if (!contributionsDisponibles) {
    console.warn('! Table usoap_contributions absente : exécutez la partie 38_usoap_contributions.sql puis relancez le script pour créer les 17 demandes de preuves.')
  }
  const { data: editionActive } = await sb.from('usoap_editions')
    .select('*').eq('domaine_code', 'AGA').eq('statut', 'active').maybeSingle()
  if (!editionActive) {
    console.warn('! Aucune édition AGA active : les 17 constats AGA du PAC ICVM ne peuvent pas être reliés aux PQ 2024. Les demandes de preuves seront créées sans cible PQ (à relier après import du référentiel 2024).')
  }
  const pqParNumero = new Map()
  if (editionActive) {
    const { data: versions } = await sb.from('usoap_pq_versions')
      .select('id, pq_id, numero_affiche, ec_code, question_texte, ppq')
      .eq('edition_id', editionActive.id)
      .eq('statut_ligne', 'active')
    for (const v of versions ?? []) pqParNumero.set(v.numero_affiche, v)
  }

  let cycle = null
  if (editionActive) {
    const { data: cycleEnCours } = await sb.from('usoap_cycles').select('*').eq('domaine_code', 'AGA').eq('statut', 'en_cours').maybeSingle()
    if (cycleEnCours) {
      cycle = cycleEnCours
    } else {
      const { data: cree, error } = await sb.from('usoap_cycles').insert({
        domaine_code: 'AGA',
        code: 'USOAP-AGA-2026',
        libelle: 'Cycle USOAP CMA AGA — mise en œuvre du PAC issu de l’ICVM 2024',
        statut: 'en_cours',
        date_ouverture: new Date().toISOString().slice(0, 10),
        edition_id: editionActive.id,
        created_by: adminId,
      }).select('*').single()
      if (error || !cree) throw new Error(`Cycle courant impossible : ${error?.message}`)
      cycle = cree
      console.log('+ Cycle courant créé : USOAP-AGA-2026')
    }
  }

  let { data: structureDnaa } = await sb.from('usoap_structures').select('*').eq('code', 'DNAA').maybeSingle()
  if (!structureDnaa) {
    const { data: cree } = await sb.from('usoap_structures').insert({
      nom: 'Direction de la Navigation Aérienne et des Aérodromes',
      code: 'DNAA',
      type: 'direction',
    }).select('*').maybeSingle()
    structureDnaa = cree || null
  }
  const structuresParCode = new Map()
  const structurePourBureau = async (bureau) => {
    const brut = String(bureau || '').split(/[\/,;]/)[0].trim()
    if (!brut) return structureDnaa?.id || null
    const code = brut.toUpperCase().replace(/[^A-Z0-9_-]+/g, '-').slice(0, 30)
    if (structuresParCode.has(code)) return structuresParCode.get(code)
    const { data: existante } = await sb.from('usoap_structures').select('*').eq('code', code).maybeSingle()
    if (existante) {
      structuresParCode.set(code, existante.id)
      return existante.id
    }
    const { data: cree } = await sb.from('usoap_structures').insert({
      nom: brut,
      code,
      type: 'service',
      parent_id: structureDnaa?.id || null,
    }).select('*').maybeSingle()
    const id = cree?.id || structureDnaa?.id || null
    structuresParCode.set(code, id)
    return id
  }
  const insererActionsPac = async (pacId, f) => {
    const actions = Array.isArray(f.actions_cap) ? f.actions_cap : []
    if (actions.length === 0) return 0
    const { data: deja } = await sb.from('usoap_pac_actions').select('id').eq('pac_id', pacId).limit(1)
    if ((deja ?? []).length > 0) return 0
    const lignes = []
    for (let i = 0; i < actions.length; i += 1) {
      const a = actions[i]
      const datePrevue = dateFrVersIso(a.date_prevue)
      const dateRevisee = dateFrVersIso(a.date_revisee)
      const dateAchevement = dateFrVersIso(a.date_achevement)
      lignes.push({
        pac_id: pacId,
        ordre: Number(a.etape) || i + 1,
        libelle: (a.action || `Action correctrice ${i + 1}`).slice(0, 1000),
        description: [
          a.bureau ? `Bureau responsable : ${a.bureau}` : '',
          a.references_preuves ? `Références des preuves : ${a.references_preuves}` : '',
          a.avancement ? `Niveau d’avancement déclaré : ${a.avancement}` : '',
          dateAchevement ? `Date d’achèvement déclarée : ${a.date_achevement}` : '',
        ].filter(Boolean).join(' | ').slice(0, 4000) || null,
        structure_id: await structurePourBureau(a.bureau),
        date_debut_prevue: datePrevue,
        date_fin_prevue: dateRevisee || datePrevue,
        date_fin_reelle: String(a.avancement || '').toLowerCase().includes('achev') ? dateAchevement : null,
        statut: statutActionDepuisAvancement(a.avancement),
      })
    }
    const { error } = await sb.from('usoap_pac_actions').insert(lignes)
    if (error) throw new Error(`Actions PAC impossibles ${f.numero} : ${error.message}`)
    return lignes.length
  }

  for (const f of dataset.aga_findings) {
    const pq = pqParNumero.get(f.numero) || null
    const cibleLibelle = `PQ ${f.numero} — ${f.question}`.slice(0, 500)
    const cleExterne = `oaci-icvm-2024-pac-${f.numero}`
    const sourceRef = 'Preuves à collecter pour la mise en œuvre du PAC issu de l’audit ICVM (2026)'

    // 1. Contribution / demande de preuves (même sans PQ liée)
    if (contributionsDisponibles) {
    const { data: contribExist } = await sb.from('usoap_contributions').select('*').eq('cle_externe', cleExterne).maybeSingle()
    if (!contribExist) {
      const { data: contrib, error: errC } = await sb.from('usoap_contributions').insert({
        cycle_id: cycle?.id || null,
        cible_type: 'pq',
        cible_id: pq?.pq_id || null,
        cible_libelle: cibleLibelle,
        type_demande: 'demande_preuve',
        titre: `Preuves à collecter — PQ ${f.numero}`,
        motif: `Constats ICVM 2024 (${f.etat_oaci}) : ${f.constatation}`.slice(0, 7000),
        proposition: {
          preuves_attendues: f.preuves_a_collecter || [],
          actions_cap: f.actions_cap || [],
          pq_numero: f.numero,
          ec_code: f.ec_code,
          reference_oaci: f.reference_oaci,
          question_pq: f.question,
          progress_documentes: f.progres_documentes,
          directives: f.directives,
          pac_reference: `PAC-ICVM2024-${f.numero}`,
        },
        priorite: 'haute',
        statut: 'ouverte',
        origine: 'import_oaci',
        source_reference: sourceRef,
        cle_externe: cleExterne,
        demandeur_id: null,
        demandeur_role: 'oaci',
      }).select('*').single()
      if (errC || !contrib) throw new Error(`Contribution impossible ${f.numero} : ${errC?.message}`)
      await sb.from('usoap_contribution_evenements').insert({
        contribution_id: contrib.id,
        type_evenement: 'import_oaci',
        acteur_id: adminId,
        acteur_role: 'admin',
        apres: { statut: 'ouverte', source: sourceRef, cle_externe: cleExterne },
        message: `Importée depuis « ${sourceRef} » — ${f.preuves_a_collecter.length} preuve(s) attendue(s).`,
      })
      resume.contributions += 1
    } else {
      const propExistante = contribExist.proposition && typeof contribExist.proposition === 'object' ? contribExist.proposition : {}
      const majProp = {
        ...propExistante,
        preuves_attendues: f.preuves_a_collecter || propExistante.preuves_attendues || [],
        actions_cap: f.actions_cap || propExistante.actions_cap || [],
        pac_reference: propExistante.pac_reference || `PAC-ICVM2024-${f.numero}`,
        ...(pq?.pq_id && !contribExist.cible_id ? { cible_id: pq.pq_id } : {}),
      }
      const majContribution = {}
      if (!propExistante.actions_cap && (f.actions_cap || []).length > 0) majContribution.proposition = majProp
      if (cycle?.id && !contribExist.cycle_id) majContribution.cycle_id = cycle.id
      if (pq?.pq_id && !contribExist.cible_id) majContribution.cible_id = pq.pq_id
      if (Object.keys(majContribution).length > 0) {
        await sb.from('usoap_contributions').update(majContribution).eq('id', contribExist.id)
      }
    }
    }

    if (!editionActive || !cycle || !pq) continue

    // 2. Déficience (une par PQ AGA non satisfaisante)
    const codeOfficiel = `OACI-ICVM2024-AGA-${f.numero}`
    let deficience = null
    const { data: defExist } = await sb.from('usoap_deficiences').select('*').eq('cycle_id', cycle.id).eq('code_officiel', codeOfficiel).maybeSingle()
    if (defExist) {
      deficience = defExist
    } else {
      const { data: defCree, error: errDef } = await sb.from('usoap_deficiences').insert({
        cycle_id: cycle.id,
        mission_origine_id: null,
        pq_id: pq.pq_id,
        pq_version_id: pq.id,
        ec_code: f.ec_code,
        code_officiel: codeOfficiel,
        libelle: `PQ ${f.numero} — ${f.question}`,
        description: `${f.constatation}\n\nProgrès documentés (ICVM 2024) : ${f.progres_documentes}`.slice(0, 20000),
        reference_oaci: f.reference_oaci,
        date_identification: '2024-04-24',
        statut_interne: 'ouverte',
        statut_officiel: 'ouverte',
        saisi_par: adminId,
      }).select('*').single()
      if (errDef || !defCree) throw new Error(`Déficience impossible ${f.numero} : ${errDef?.message}`)
      deficience = defCree
    }

    // 3. PAC (plan d'actions correctives à compléter par les structures)
    const referencePac = `PAC-ICVM2024-${f.numero}`
    const { data: pacExist } = await sb.from('usoap_pac').select('*').eq('reference', referencePac).maybeSingle()
    const datesActions = (f.actions_cap || [])
      .flatMap(a => [dateFrVersIso(a.date_achevement), dateFrVersIso(a.date_revisee), dateFrVersIso(a.date_prevue)])
      .filter(Boolean)
      .sort()
    const echeanceCible = datesActions.length > 0 ? datesActions[datesActions.length - 1] : null
    if (!pacExist) {
      const { data: pac, error: errPac } = await sb.from('usoap_pac').insert({
        cycle_id: cycle.id,
        reference: referencePac,
        titre: `PAC ICVM 2024 — PQ ${f.numero}`,
        description: [
          `Constatation OACI (ICVM avril 2024) : ${f.constatation}`,
          `Progrès documentés : ${f.progres_documentes}`,
          (f.actions_cap || []).length > 0 ? `Actions correctrices importées du PAC AGA 2026 : ${f.actions_cap.length} action(s).` : '',
        ].filter(Boolean).join('\n\n').slice(0, 20000),
        origine: 'mission_icvm',
        statut_soumission_oaci: 'non_soumis',
        statut_mise_en_oeuvre: 'planifie',
        etape_courante: 'planifiee',
        ec_principal: f.ec_code,
        echeance_cible: echeanceCible,
        responsable_structure_id: structureDnaa?.id || null,
        created_by: adminId,
      }).select('*').single()
      if (errPac || !pac) throw new Error(`PAC impossible ${f.numero} : ${errPac?.message}`)
      await sb.from('usoap_pac_pq').insert({ pac_id: pac.id, pq_id: pq.pq_id, pq_version_id: pq.id })
      await sb.from('usoap_pac_deficiences').insert({ pac_id: pac.id, deficience_id: deficience.id, role: 'principale' })
      if (structureDnaa?.id) {
        await sb.from('usoap_pac_structures').insert({ pac_id: pac.id, structure_id: structureDnaa.id, role: 'responsable' })
      }
      await sb.from('usoap_deficiences').update({ pac_principal_id: pac.id }).eq('id', deficience.id).is('pac_principal_id', null)
      const etapes = [
        ['planifiee', 1], ['en_cours', 2], ['declaree_realisee', 3],
        ['mise_en_oeuvre_demontree', 4], ['efficacite_verifiee', 5], ['deficience_resolue', 6],
      ]
      await sb.from('usoap_pac_etapes').insert(etapes.map(([etape, ordre]) => ({
        pac_id: pac.id,
        etape,
        ordre,
        statut: ordre === 1 && adminId ? 'atteinte' : 'a_faire',
        date_atteinte: ordre === 1 && adminId ? new Date().toISOString().slice(0, 10) : null,
        validee_par: ordre === 1 && adminId ? adminId : null,
        validee_le: ordre === 1 && adminId ? new Date().toISOString() : null,
        niveau_validation: 'interne',
        commentaire: ordre === 1 ? 'PAC importé du PAC ICVM 2024 (à compléter).' : null,
      })))
      await insererActionsPac(pac.id, f)
      await sb.from('usoap_pac_evenements').insert({
        pac_id: pac.id,
        type_evenement: 'import_oaci',
        acteur_id: adminId,
        acteur_role: 'admin',
        apres: { reference: referencePac, pq: f.numero, ec_code: f.ec_code, nb_actions: (f.actions_cap || []).length },
        motif: 'Import du PAC AGA 2026 (SenegalAGACAP20260710000000000.docx) et du rapport ICVM 2024.',
      })
      resume.pacs += 1
    } else {
      const nbActions = await insererActionsPac(pacExist.id, f)
      if (nbActions > 0) resume.pacs += 1
      if (echeanceCible && !pacExist.echeance_cible) {
        await sb.from('usoap_pac').update({ echeance_cible: echeanceCible }).eq('id', pacExist.id)
      }
    }
    resume.questions += 1
  }
  return resume
}

async function assurerRepriseEiAgaCycleCourant(adminId) {
  const { data: edition } = await sb.from('usoap_editions')
    .select('*').eq('domaine_code', 'AGA').eq('statut', 'active').maybeSingle()
  const { data: cycle } = await sb.from('usoap_cycles')
    .select('*').eq('domaine_code', 'AGA').eq('statut', 'en_cours').maybeSingle()
  if (!edition || !cycle) {
    console.log('= Pas de cycle/édition active : reprise EI AGA dans le cycle courant ignorée.')
    return 0
  }
  const mission = dataset.history.missions.find(m => m.key === 'icvm_2024')
  const ei = mission.ei
  const cle = `oaci-reprise-aga-${ei.domaine_aga_apres}`
  const { data: deja } = await sb.from('usoap_ei_snapshots')
    .select('id')
    .eq('cycle_id', cycle.id)
    .contains('details', { cle_import: cle })
    .limit(1)
  if ((deja ?? []).length > 0) {
    console.log(`= Reprise EI AGA déjà présente dans le cycle courant (${ei.domaine_aga_apres} %)`)
    return 0
  }
  const details = {
    cle_import: cle,
    import_oaci: true,
    agregat_officiel: true,
    reprise_historique: true,
    perimetre_audit: 'AGA',
    domaine_code: 'AGA',
    portee_libelle: 'Domaine AGA — dernier EI officiel OACI connu (ICVM 2024, référentiel antérieur)',
    source_fichier: mission.perimetre?.source_fichier || 'SEN_ICVM_Final_Report_FR_Sept+2024.pdf',
    source_libelle: mission.reference_oaci,
    source_reference: mission.reference_oaci,
    valeur_avant: ei.domaine_aga_avant,
    valeur_apres: ei.domaine_aga_apres,
    reference_mission_historique: mission.code_oaci,
    contexte_tous_domaines: {
      ei_global_avant: ei.global_tous_domaines_avant,
      ei_global_apres: ei.global_tous_domaines_apres,
      par_ec_avant: ei.par_ec_tous_domaines_avant,
      par_ec_apres: ei.par_ec_tous_domaines_apres,
      par_domaine_avant: ei.par_domaine_tous_domaines_avant,
      par_domaine_apres: ei.par_domaine_tous_domaines_apres,
      note: 'Valeurs OACI tous domaines d’audit conservées pour mémoire ; non utilisées pour l’EI AGA.',
    },
    note: 'Reprise du dernier EI officiel OACI connu pour le volet AGA (ICVM avril 2024, référentiel antérieur) dans le cycle courant. Aucun détail par PQ 2024 dans le rapport source ; à actualiser après les évaluations/missions sur l’édition AGA 2024.',
  }
  const { error } = await sb.from('usoap_ei_snapshots').insert({
    cycle_id: cycle.id,
    edition_id: edition.id,
    mission_id: null,
    type_ei: 'officiel',
    portee: 'domaine',
    ec_code: null,
    ppq_only: false,
    portee_calcul: 'mission',
    nb_satisfaisantes: 0,
    nb_non_satisfaisantes: 0,
    nb_non_applicables: 0,
    nb_non_evaluees: 0,
    nb_applicables: 0,
    valeur: ei.domaine_aga_apres,
    taux_couverture: null,
    formule_version: 'USOAP-EI-v1',
    declencheur: 'recalcul_manuel',
    calcule_le: mission.calcule_le,
    calcule_par: adminId,
    details,
  })
  if (error) throw new Error(`Reprise EI AGA cycle courant impossible : ${error.message}`)
  console.log(`+ Reprise EI officiel AGA dans le cycle courant : ${ei.domaine_aga_avant} % -> ${ei.domaine_aga_apres} %`)
  return 1
}

async function journaliserImport(adminId, resume, cycleHistoriqueId) {
  const cle = 'seed-usoap-oaci-2019-2024'
  const { data: deja } = await sb.from('usoap_audit_log').select('id').eq('action', 'import_donnees_oaci').contains('apres', { cle_import: cle }).limit(1)
  if ((deja ?? []).length > 0) return
  await sb.from('usoap_audit_log').insert({
    acteur_id: adminId,
    acteur_role: adminId ? 'admin' : 'systeme',
    action: 'import_donnees_oaci',
    entite_type: 'cycle',
    entite_id: cycleHistoriqueId,
    apres: { cle_import: cle, ...resume },
  })
  await sb.from('usoap_evenements').insert({
    cycle_id: cycleHistoriqueId,
    type_evenement: 'import_oaci',
    entite_type: 'cycle',
    entite_id: cycleHistoriqueId,
    payload: { cle_import: cle, ...resume },
    acteur_id: adminId,
    acteur_role: adminId ? 'admin' : 'systeme',
  })
}

async function main() {
  console.log('=== Import données réelles OACI USOAP CMA AGA (Sénégal) ===')
  console.log('Source :', sourceDir)
  const adminId = await chargerAdminId()
  const docParFichier = new Map()
  for (const sourceDoc of dataset.meta.source_documents) {
    const doc = await assurerDocument(adminId, sourceDoc)
    if (doc) docParFichier.set(sourceDoc.fichier, doc)
  }
  const edition = await assurerEditionHistorique(adminId)
  const cycle = await assurerCycleHistorique(adminId, edition.id)
  let nbSnapshots = 0
  for (const mission of dataset.history.missions) {
    const missionDb = await assurerMission(adminId, cycle, edition.id, mission, docParFichier)
    nbSnapshots += await assurerSnapshotsMission(adminId, cycle, edition.id, mission, missionDb)
  }
  const resumeAga = await assurerDonneesAga2024(adminId)
  const repriseEi = await assurerRepriseEiAgaCycleCourant(adminId)
  await journaliserImport(adminId, {
    documents: docParFichier.size,
    edition_historique: edition.code_edition,
    cycle_historique: cycle.code,
    missions: dataset.history.missions.length,
    snapshots_ei: nbSnapshots,
    reprise_ei_aga_cycle_courant: repriseEi,
    ...resumeAga,
  }, cycle.id)

  console.log('=== Terminé ===')
  console.log(JSON.stringify({
    documents: docParFichier.size,
    edition_historique: edition.code_edition,
    cycle_historique: cycle.code,
    missions: dataset.history.missions.length,
    snapshots_ei_crees: nbSnapshots,
    reprise_ei_aga_cycle_courant: repriseEi,
    ...resumeAga,
  }, null, 2))
}

main().catch(err => {
  console.error('Erreur import OACI :', err)
  process.exit(1)
})
