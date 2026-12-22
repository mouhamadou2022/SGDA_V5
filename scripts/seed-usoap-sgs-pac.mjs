// scripts/seed-usoap-sgs-pac.mjs
// Crée (de façon idempotente) les 9 PAC SGS 2024, un PAC par PQ, avec leurs
// actions correctrices et leurs 6 étapes de suivi, à rattacher au cycle actif.
//
// Usage : node scripts/seed-usoap-sgs-pac.mjs

import fs from 'fs'
import path from 'path'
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
  console.error('NEXT_PUBLIC_SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY requis (.env.local).')
  process.exit(1)
}
const sb = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
})

const DATA_PATH = path.join(__dirname, 'data', 'usoap-sgs-pac-2024.json')
const dataset = JSON.parse(fs.readFileSync(DATA_PATH, 'utf8'))

async function main() {
  console.log('=== Création des PAC SGS 2024 (un PAC par PQ) ===')
  const { data: edition } = await sb.from('usoap_editions').select('*').eq('domaine_code', 'AGA').eq('statut', 'active').maybeSingle()
  if (!edition) throw new Error('Aucune édition AGA active. Importez et activez le référentiel 2024 d’abord.')
  const { data: cycle } = await sb.from('usoap_cycles').select('*').eq('domaine_code', 'AGA').eq('statut', 'en_cours').maybeSingle()
  if (!cycle) throw new Error('Aucun cycle AGA en cours. Créez ou relancez le cycle courant d’abord.')
  const { data: admin } = await sb.from('utilisateurs').select('id').eq('role', 'admin').limit(1).maybeSingle()
  const adminId = admin?.id || null

  let { data: dnaa } = await sb.from('usoap_structures').select('*').eq('code', 'DNAA').maybeSingle()
  if (!dnaa) {
    const { data } = await sb.from('usoap_structures').insert({ nom: 'Direction de la Navigation Aérienne et des Aérodromes', code: 'DNAA', type: 'direction' }).select('*').maybeSingle()
    dnaa = data
  }
  let { data: dnsa } = await sb.from('usoap_structures').select('*').eq('code', 'DNSA').maybeSingle()
  if (!dnsa) {
    const { data } = await sb.from('usoap_structures').insert({ nom: 'DNSA', code: 'DNSA', type: 'service', parent_id: dnaa?.id || null }).select('*').maybeSingle()
    dnsa = data
  }
  const structuresParCode = new Map([['DNSA', dnsa], ['DNAA', dnaa]].filter(([, v]) => v))
  async function structurePourCode(code) {
    const c = String(code || 'DNSA').toUpperCase()
    if (structuresParCode.has(c)) return structuresParCode.get(c).id
    const { data } = await sb.from('usoap_structures').select('*').eq('code', c).maybeSingle()
    if (data) { structuresParCode.set(c, data); return data.id }
    const { data: cree } = await sb.from('usoap_structures').insert({ nom: c, code: c, type: 'service', parent_id: dnaa?.id || null }).select('*').maybeSingle()
    if (cree) structuresParCode.set(c, cree)
    return cree?.id || dnsa?.id || dnaa?.id || null
  }

  const { data: versions } = await sb.from('usoap_pq_versions')
    .select('id, pq_id, numero_affiche, ec_code, question_texte')
    .eq('edition_id', edition.id).eq('statut_ligne', 'active')
  const pqParNumero = new Map((versions ?? []).map(v => [v.numero_affiche, v]))

  const resume = { pacs_crees: 0, pacs_existants: 0, actions_creees: 0, pqs_absentes: [], references: [] }
  const etapes = [['planifiee', 1], ['en_cours', 2], ['declaree_realisee', 3], ['mise_en_oeuvre_demontree', 4], ['efficacite_verifiee', 5], ['deficience_resolue', 6]]

  for (const def of dataset.pacs) {
    const pq = pqParNumero.get(def.pq_numero)
    if (!pq) {
      console.warn(`! PQ ${def.pq_numero} absente de l’édition active — PAC ${def.reference} ignoré.`)
      resume.pqs_absentes.push(def.pq_numero)
      continue
    }
    const { data: existant } = await sb.from('usoap_pac').select('*').eq('reference', def.reference).maybeSingle()
    let pac = existant
    if (!pac) {
      const { data: cree, error } = await sb.from('usoap_pac').insert({
        cycle_id: cycle.id,
        reference: def.reference,
        titre: def.titre,
        description: def.description,
        origine: 'evaluation_interne',
        statut_soumission_oaci: 'non_soumis',
        statut_mise_en_oeuvre: 'planifie',
        etape_courante: 'planifiee',
        ec_principal: def.ec_principal,
        echeance_cible: def.echeance_cible || null,
        responsable_structure_id: dnsa?.id || dnaa?.id || null,
        created_by: adminId,
      }).select('*').single()
      if (error || !cree) throw new Error(`Création PAC ${def.reference} impossible : ${error?.message}`)
      pac = cree
      resume.pacs_crees += 1

      // Un PAC = une seule PQ pour ces plans SGS 2024.
      await sb.from('usoap_pac_pq').insert({ pac_id: pac.id, pq_id: pq.pq_id, pq_version_id: pq.id })
      if (dnsa?.id) {
        await sb.from('usoap_pac_structures').insert({ pac_id: pac.id, structure_id: dnsa.id, role: 'responsable' }).select().maybeSingle()
      }
      const maintenant = new Date().toISOString()
      await sb.from('usoap_pac_etapes').insert(etapes.map(([etape, ordre]) => ({
        pac_id: pac.id,
        etape,
        ordre,
        statut: ordre === 1 && adminId ? 'atteinte' : 'a_faire',
        date_atteinte: ordre === 1 && adminId ? maintenant.slice(0, 10) : null,
        validee_par: ordre === 1 && adminId ? adminId : null,
        validee_le: ordre === 1 && adminId ? maintenant : null,
        niveau_validation: 'interne',
        commentaire: ordre === 1 ? 'PAC SGS 2024 créé — plan d’action initial.' : null,
      })))
      await sb.from('usoap_pac_evenements').insert({
        pac_id: pac.id,
        type_evenement: 'creation',
        acteur_id: adminId,
        acteur_role: 'admin',
        apres: { reference: def.reference, pq: def.pq_numero, ec_principal: def.ec_principal, actions: def.actions?.length || 0 },
        motif: 'Création du PAC SGS 2024 (une PQ par PAC).',
      })
      console.log(`+ PAC créé : ${def.reference} — PQ ${def.pq_numero} (${def.actions?.length || 0} action(s))`)
    } else {
      resume.pacs_existants += 1
      console.log(`= PAC existant : ${def.reference}`)
    }

    // Vérifie le lien unique PQ (sans dupliquer).
    const { data: liensPq } = await sb.from('usoap_pac_pq').select('id, pq_id').eq('pac_id', pac.id)
    if ((liensPq ?? []).length === 0) {
      await sb.from('usoap_pac_pq').insert({ pac_id: pac.id, pq_id: pq.pq_id, pq_version_id: pq.id })
    }

    // Actions correctrices : création si le PAC n'en a pas encore.
    const { data: actionsExistantes } = await sb.from('usoap_pac_actions').select('id').eq('pac_id', pac.id).limit(1)
    if ((actionsExistantes ?? []).length === 0) {
      const lignes = []
      for (const a of def.actions || []) {
        lignes.push({
          pac_id: pac.id,
          ordre: Number(a.ordre) || lignes.length + 1,
          libelle: a.libelle,
          description: a.description || null,
          structure_id: await structurePourCode(a.bureau_code || 'DNSA'),
          date_debut_prevue: a.date_debut_prevue || null,
          date_fin_prevue: a.date_fin_prevue || null,
          date_fin_reelle: null,
          statut: ['planifiee', 'en_cours', 'realisee', 'verifiee'].includes(a.statut) ? a.statut : 'planifiee',
        })
      }
      if (lignes.length > 0) {
        const { error } = await sb.from('usoap_pac_actions').insert(lignes)
        if (error) throw new Error(`Actions PAC ${def.reference} impossibles : ${error.message}`)
        resume.actions_creees += lignes.length
        console.log(`  + ${lignes.length} action(s) pour ${def.reference}`)
      }
    }
    resume.references.push(def.reference)
  }

  console.log('=== Terminé ===')
  console.log(JSON.stringify(resume, null, 2))
}

main().catch(err => {
  console.error('Erreur création PAC SGS :', err.message || err)
  process.exit(1)
})
