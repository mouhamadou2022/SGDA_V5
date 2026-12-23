// scripts/check-souverainete.mjs
// Vérification statique du packaging souverain AERORISQ ANACIM :
// périmètre IA, absence de secrets en dur, journalisation sans prompt,
// connecteurs interop hashés, schéma SQL complet.
// Usage : npm run check:souverainete

import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const racine = path.resolve(__dirname, '..')
let echecs = 0
let verifications = 0

function lire(rel) {
  return fs.readFileSync(path.join(racine, rel), 'utf8')
}
function verifier(nom, condition) {
  verifications++
  if (condition) console.log(`  OK  ${nom}`)
  else { echecs++; console.error(`  KO  ${nom}`) }
}
function fichiersRoute(dossier) {
  const absolu = path.join(racine, dossier)
  if (!fs.existsSync(absolu)) return []
  const out = []
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const complet = path.join(d, e.name)
      if (e.isDirectory()) walk(complet)
      else if (e.name === 'route.ts') out.push(complet)
    }
  }
  walk(absolu)
  return out
}

console.log('Vérification souveraineté & packaging AERORISQ')
const roles = lire('lib/ia/roles.ts')
verifier('IA réservée à admin/inspector/dg_anacim', /ROLES_IA_ANACIM\s*=\s*\['admin',\s*'inspector',\s*'dg_anacim'\]/.test(roles))
verifier('Aucun rôle exploitant dans ROLES_IA_ANACIM', !/ROLES_IA_ANACIM[\s\S]{0,120}(focal_operator|dg_operator|staff_operator)/.test(roles))

let routesIa = [...fichiersRoute('app/api/ia'), ...fichiersRoute('app/api/ai')]
let routesSansRole = 0
for (const f of routesIa) {
  const contenu = fs.readFileSync(f, 'utf8')
  for (const ligne of contenu.split(/\r?\n/)) {
    if (!ligne.includes('requireAuth(')) continue
    if (!/requireAuth\([^)]*,[^)]*\)/.test(ligne) && !ligne.includes('requireAuth(request,') && !ligne.includes('requireAuth(req,')) {
      routesSansRole++
    }
  }
}
verifier(`Routes IA avec rôle explicite (${routesIa.length} routes)`, routesSansRole === 0)

const journal = lire('lib/ia/gateway/journal.ts')
verifier('Journal Gateway sans prompt (empreinte SHA-256 uniquement)', /empreinte_requete/.test(journal) && !/^\s*(prompt|messages|reponse)\s*:/m.test(journal))

const interop = lire('lib/interop/connecteurs.ts')
verifier('Jetons d’interop hashés SHA-256', /createHash\('sha256'\)/.test(interop))
verifier('Jeton jamais stocké en clair (pas de champ jeton_hash dans le payload de création)', !/jeton_hash:\s*jeton\b/.test(lire('lib/datastore/interopConnecteurs.ts')))

const fichiersSql = fs.readdirSync(path.join(racine, 'supabase/sql')).filter(f => /^\d+_.*\.sql$/.test(f))
verifier(`Schéma SQL consolidé présent (${fichiersSql.length} lots)`, fichiersSql.length === 8)
const sqlTous = fichiersSql
  .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
  .map(f => lire('supabase/sql/' + f))
  .join('\n')
verifier('Tables interop + audit présentes', sqlTous.includes('interop_connecteurs') && sqlTous.includes('interop_audit'))
verifier('Index de performance présents', /CREATE INDEX IF NOT EXISTS idx_ecarts_aerodrome_statut/.test(sqlTous) && /idx_surveillances_aerodrome_date/.test(sqlTous) && /idx_dossiers_aerodrome_statut/.test(sqlTous))

const pkg = JSON.parse(lire('package.json'))
verifier('Script check:souverainete déclaré', Boolean(pkg.scripts && pkg.scripts['check:souverainete']))

// Aucun secret probable en dur dans le code applicatif scanné
const dossiersScan = ['lib/ia', 'lib/interop', 'app/api/ia', 'lib/datastore']
let secretsSuspects = 0
const motifs = [/sk-[A-Za-z0-9]{20,}/, /gsk_[A-Za-z0-9]{20,}/, /AIza[0-9A-Za-z\-_]{30,}/]
for (const d of dossiersScan) {
  const abs = path.join(racine, d)
  if (!fs.existsSync(abs)) continue
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const complet = path.join(dir, e.name)
      if (e.isDirectory()) walk(complet)
      else if (/\.(ts|tsx|mjs|js)$/.test(e.name)) {
        const contenu = fs.readFileSync(complet, 'utf8')
        if (motifs.some(m => m.test(contenu))) secretsSuspects++
      }
    }
  }
  walk(abs)
}
verifier('Aucune clé API en dur dans les modules IA/interop', secretsSuspects === 0)

console.log(`\n${verifications - echecs}/${verifications} vérifications OK`)
if (echecs > 0) process.exit(1)
