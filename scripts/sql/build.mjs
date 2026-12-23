// scripts/sql/build.mjs
// Valide le schéma SQL consolidé SGDA V5 dans supabase/sql/ :
//   - 8 lots ordonnés (01 → 08), non vides, < 60 Ko chacun ;
//   - aucun caractère de remplacement U+FFFD ;
//   - plus d'agrégat racine SGDA_v5_FINAL_COMPLET.sql.
//
// Usage :
//   node scripts/sql/build.mjs          -> affiche le plan des lots
//   node scripts/sql/build.mjs --check  -> vérifie le schéma (CI)
//
// Règle d'évolution : ajouter les nouvelles évolutions dans le lot du domaine
// concerné (dans l'ordre interne du lot) et garder chaque lot < 60 Ko.

import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const RACINE = path.resolve(__dirname, '..', '..')
const DOSSIER_SQL = path.join(RACINE, 'supabase', 'sql')
const ANCIEN_AGREGAT = path.join(RACINE, 'SGDA_v5_FINAL_COMPLET.sql')
const TAILLE_MAX_LOT = 60 * 1024
const NB_LOTS_ATTENDUS = 8

function listerLots() {
  if (!fs.existsSync(DOSSIER_SQL)) {
    throw new Error(`Dossier introuvable : ${DOSSIER_SQL}`)
  }
  return fs.readdirSync(DOSSIER_SQL)
    .filter(f => /^\d+_.*\.sql$/.test(f))
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
}

export function validerSchema() {
  const lots = listerLots()
  const erreurs = []
  if (lots.length !== NB_LOTS_ATTENDUS) {
    erreurs.push(`Attendu ${NB_LOTS_ATTENDUS} lots SQL, trouvé ${lots.length}`)
  }
  lots.forEach((fichier, index) => {
    const numeroAttendu = String(index + 1).padStart(2, '0') + '_'
    if (!fichier.startsWith(numeroAttendu)) {
      erreurs.push(`Lot ${index + 1} : préfixe attendu ${numeroAttendu}, trouvé ${fichier}`)
    }
    const contenu = fs.readFileSync(path.join(DOSSIER_SQL, fichier), 'utf8')
    const taille = Buffer.byteLength(contenu, 'utf8')
    if (taille > TAILLE_MAX_LOT) {
      erreurs.push(`Lot trop volumineux (${taille} octets > ${TAILLE_MAX_LOT}) : ${fichier}`)
    }
    if (contenu.trim().length < 50) {
      erreurs.push(`Lot vide ou trop court : ${fichier}`)
    }
    if (contenu.includes('\uFFFD')) {
      erreurs.push(`Caractère de remplacement U+FFFD détecté : ${fichier}`)
    }
  })
  if (fs.existsSync(ANCIEN_AGREGAT)) {
    erreurs.push('SGDA_v5_FINAL_COMPLET.sql ne doit plus exister (schéma consolidé en 8 lots)')
  }
  return { lots, erreurs }
}

function principal() {
  const verifier = process.argv.includes('--check')
  const { lots, erreurs } = validerSchema()
  if (erreurs.length > 0) {
    erreurs.forEach(e => console.error('ERREUR SQL — ' + e))
    process.exit(1)
  }
  if (verifier) {
    console.log(`OK — schéma SQL valide (${lots.length} lots, < 60 Ko chacun, aucun agrégat racine).`)
    return
  }
  console.log(`Plan SQL SGDA V5 (${lots.length} lots à exécuter dans l'ordre) :`)
  for (const lot of lots) {
    const taille = Buffer.byteLength(fs.readFileSync(path.join(DOSSIER_SQL, lot), 'utf8'), 'utf8')
    console.log(` - ${lot} (${taille} octets)`)
  }
}

principal()
