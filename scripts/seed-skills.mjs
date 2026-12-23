// scripts/seed-skills.mjs
// Import idempotent des Skills de départ (lib/ia/skills/seed/*.json) vers
// Supabase. Règles :
//  - tous les Skills importés restent au statut `brouillon` (version 1) ;
//  - aucune activation automatique ;
//  - aucune ligne existante n'est écrasée (ni Skill, ni version) ;
//  - clé service_role requise (jamais côté client).
//
// Usage : npm run skills:seed

import fs from 'fs'
import path from 'path'
import crypto from 'crypto'
import { fileURLToPath } from 'url'
import dotenv from 'dotenv'
import { createClient } from '@supabase/supabase-js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
dotenv.config({ path: path.resolve(__dirname, '..', '.env.local') })

const url = process.env.NEXT_PUBLIC_SUPABASE_URL
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
if (!url || !serviceKey) {
  console.error('NEXT_PUBLIC_SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY requis (.env.local).')
  process.exit(1)
}

const DOSSIER_SEED = path.resolve(__dirname, '..', 'lib', 'ia', 'skills', 'seed')
const STATUTS = new Set(['brouillon', 'valide', 'actif', 'desactive'])

function canonique(valeur) {
  if (Array.isArray(valeur)) return valeur.map(canonique)
  if (valeur && typeof valeur === 'object') {
    const trie = {}
    for (const cle of Object.keys(valeur).sort()) trie[cle] = canonique(valeur[cle])
    return trie
  }
  return valeur
}

function contenuCanonique(seed) {
  return {
    instructions: seed.instructions ?? '',
    methodologie: [...(seed.methodologie ?? [])]
      .map(e => ({ ordre: e.ordre, libelle: e.libelle, consigne: e.consigne }))
      .sort((a, b) => a.ordre - b.ordre),
    referencesReglementaires: [...(seed.referencesReglementaires ?? [])],
    reglesDecision: [...(seed.reglesDecision ?? [])].map(r => ({ condition: r.condition, action: r.action })),
    formatRestitution: seed.formatRestitution ?? '',
    declencheurs: [...(seed.declencheurs ?? [])].map(d => String(d).trim().toLowerCase()),
    documentsMethodologiques: [...(seed.documentsMethodologiques ?? [])],
  }
}

function empreinteSeed(seed) {
  const payload = JSON.stringify(canonique(contenuCanonique(seed)))
  return crypto.createHash('sha256').update(payload).digest('hex')
}

function validerSeed(seed, fichier) {
  const erreurs = []
  if (!/^[a-z0-9_]{3,64}$/.test(seed.id || '')) erreurs.push('id invalide')
  if (typeof seed.nom !== 'string' || seed.nom.trim().length < 3) erreurs.push('nom invalide')
  if (typeof seed.domaine !== 'string' || seed.domaine.trim().length < 2) erreurs.push('domaine invalide')
  if (typeof seed.tacheGateway !== 'string' || !seed.tacheGateway) erreurs.push('tacheGateway manquante')
  if (!STATUTS.has('brouillon')) erreurs.push('statut interne incohérent')
  if (!Array.isArray(seed.methodologie) || seed.methodologie.length === 0) erreurs.push('méthodologie requise')
  if (!Array.isArray(seed.declencheurs) || seed.declencheurs.length === 0) erreurs.push('déclencheurs requis')
  if (typeof seed.instructions !== 'string' || seed.instructions.trim().length < 20) erreurs.push('instructions requises')
  if (typeof seed.formatRestitution !== 'string' || seed.formatRestitution.trim().length < 10) erreurs.push('format de restitution requis')
  if (erreurs.length > 0) {
    throw new Error(`${fichier} : ${erreurs.join(' ; ')}`)
  }
}

async function principal() {
  const fichiers = fs.readdirSync(DOSSIER_SEED).filter(f => f.endsWith('.json')).sort()
  if (fichiers.length === 0) {
    console.error('Aucun seed trouvé dans lib/ia/skills/seed.')
    process.exit(1)
  }
  const seeds = fichiers.map((fichier) => {
    const seed = JSON.parse(fs.readFileSync(path.join(DOSSIER_SEED, fichier), 'utf8'))
    validerSeed(seed, fichier)
    return seed
  })
  const ids = new Set()
  for (const seed of seeds) {
    if (ids.has(seed.id)) throw new Error(`Identifiant de seed dupliqué : ${seed.id}`)
    ids.add(seed.id)
  }

  const sb = createClient(url, serviceKey, { auth: { persistSession: false } })
  let crees = 0
  let ignores = 0

  for (const seed of seeds) {
    const { data: existant, error: errLecture } = await sb
      .from('ia_skills')
      .select('id, statut')
      .eq('id', seed.id)
      .maybeSingle()
    if (errLecture) {
      const absente = errLecture.code === '42P01' || /ia_skills.*does not exist/i.test(errLecture.message || '')
      if (absente) {
        console.error('Table ia_skills absente : appliquez supabase/sql/06_aerorisq_exploitant.sql puis relancez.')
        process.exit(1)
      }
      console.error(`Erreur lecture ${seed.id} :`, errLecture.message)
      process.exit(1)
    }
    if (existant) {
      ignores += 1
      console.log(`- ${seed.id} : déjà présent (inchangé)`)
      continue
    }

    const { error: errSkill } = await sb.from('ia_skills').insert({
      id: seed.id,
      nom: seed.nom.trim(),
      description: (seed.description ?? '').trim(),
      domaine: seed.domaine.trim(),
      tache_gateway: seed.tacheGateway,
      confidentialite_min: seed.confidentialiteMin ?? 'interne',
      statut: 'brouillon',
      version_active: null,
      priorite: Number.isFinite(Number(seed.priorite)) ? Math.floor(Number(seed.priorite)) : 0,
      cree_par: null,
    })
    if (errSkill) {
      console.error(`Erreur création ${seed.id} :`, errSkill.message)
      process.exit(1)
    }

    const contenu = contenuCanonique(seed)
    const { error: errVersion } = await sb.from('ia_skill_versions').insert({
      skill_id: seed.id,
      version: 1,
      ...contenu,
      statut: 'brouillon',
      empreinte: empreinteSeed(seed),
      cree_par: null,
    })
    if (errVersion) {
      console.error(`Erreur création version 1 de ${seed.id} :`, errVersion.message)
      await sb.from('ia_skills').delete().eq('id', seed.id)
      process.exit(1)
    }
    crees += 1
    console.log(`- ${seed.id} : créé en brouillon (version 1, non activé)`)
  }

  console.log(`\nTerminé : ${crees} créé(s) en brouillon, ${ignores} inchangé(s). Aucun Skill activé.`)
}

principal().catch((err) => {
  console.error('Échec du seed Skills :', err.message)
  process.exit(1)
})
