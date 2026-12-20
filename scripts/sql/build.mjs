// scripts/sql/build.mjs
// Construit ou vérifie l'agrégat SGDA_v5_FINAL_COMPLET.sql à partir des
// parties ordonnées de supabase/sql/.
//
// Usage :
//   node scripts/sql/build.mjs          -> régénère l'agrégat
//   node scripts/sql/build.mjs --check  -> vérifie que l'agrégat est à jour
//
// Règles :
//  - seuls les fichiers `NN_*.sql` de supabase/sql/ sont concaténés, dans
//    l'ordre lexical (01, 02, …) ;
//  - chaque partie doit rester < 60 Ko (limite confortable SQL Editor) ;
//  - aucune donnée n'est perdue : l'agrégat est la concaténation exacte
//    des parties (avec un séparateur de source entre chaque partie).

import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const RACINE = path.resolve(__dirname, '..', '..')
const DOSSIER_SQL = path.join(RACINE, 'supabase', 'sql')
const AGREGAT = path.join(RACINE, 'SGDA_v5_FINAL_COMPLET.sql')
const TAILLE_MAX_PARTIE = 60 * 1024

function listerParties() {
  if (!fs.existsSync(DOSSIER_SQL)) {
    throw new Error(`Dossier introuvable : ${DOSSIER_SQL}`)
  }
  const fichiers = fs.readdirSync(DOSSIER_SQL)
    .filter(f => /^\d+_.*\.sql$/.test(f))
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
  if (fichiers.length === 0) {
    throw new Error('Aucune partie SQL numérotée dans supabase/sql/')
  }
  return fichiers
}

export function construireAgregat() {
  const fichiers = listerParties()
  const morceaux = fichiers.map((fichier, index) => {
    const chemin = path.join(DOSSIER_SQL, fichier)
    const contenu = fs.readFileSync(chemin, 'utf8')
    const taille = Buffer.byteLength(contenu, 'utf8')
    if (taille > TAILLE_MAX_PARTIE) {
      throw new Error(`Partie trop volumineuse (${taille} octets > ${TAILLE_MAX_PARTIE}) : ${fichier}`)
    }
    const separateur = index === 0
      ? ''
      : [
          '-- ============================================================',
          `-- SOURCE: supabase/sql/${fichier}`,
          '-- ============================================================',
          '',
        ].join('\n')
    return separateur + contenu.replace(/\s+$/, '')
  })
  return {
    fichiers,
    contenu: `${morceaux.join('\n\n')}\n`,
  }
}

function principal() {
  const verifier = process.argv.includes('--check')
  const { fichiers, contenu } = construireAgregat()
  if (verifier) {
    const actuel = fs.existsSync(AGREGAT) ? fs.readFileSync(AGREGAT, 'utf8') : ''
    if (actuel !== contenu) {
      console.error(
        'SGDA_v5_FINAL_COMPLET.sql n’est pas à jour. '
        + 'Lancez `npm run sql:build` puis committez les deux.',
      )
      process.exit(1)
    }
    console.log(`OK — agrégat à jour (${fichiers.length} parties, ${Buffer.byteLength(contenu, 'utf8')} octets).`)
    return
  }
  fs.writeFileSync(AGREGAT, contenu, 'utf8')
  const plusGrosse = fichiers
    .map(f => ({ f, taille: Buffer.byteLength(fs.readFileSync(path.join(DOSSIER_SQL, f), 'utf8'), 'utf8') }))
    .sort((a, b) => b.taille - a.taille)[0]
  console.log(
    `Agrégat régénéré depuis ${fichiers.length} parties `
    + `(${Buffer.byteLength(contenu, 'utf8')} octets). `
    + `Plus grosse partie : ${plusGrosse.f} — ${plusGrosse.taille} octets.`,
  )
}

principal()
