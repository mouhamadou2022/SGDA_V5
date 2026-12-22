// lib/__tests__/sqlModulaire.test.ts
// Garde-fou sur le découpage du schéma SQL :
//  - 38 parties numérotées dans supabase/sql/, chacune < 60 Ko ;
//  - l'agrégat SGDA_v5_FINAL_COMPLET.sql contient toutes les parties dans l'ordre ;
//  - les sections critiques (AI Gateway, Knowledge Layer) sont présentes.

import fs from 'fs'
import path from 'path'

const RACINE = path.resolve(__dirname, '..', '..')
const DOSSIER_SQL = path.join(RACINE, 'supabase', 'sql')
const AGREGAT = path.join(RACINE, 'SGDA_v5_FINAL_COMPLET.sql')
const TAILLE_MAX = 60 * 1024

function partiesSql(): string[] {
  return fs.readdirSync(DOSSIER_SQL)
    .filter(f => /^\d+_.*\.sql$/.test(f))
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
}

describe('schéma SQL modulaire (supabase/sql)', () => {
  test('38 parties ordonnées, non vides et sous la limite de taille', () => {
    const parties = partiesSql()
    expect(parties).toHaveLength(38)
    expect(parties[0]).toMatch(/^01_/)
    expect(parties[parties.length - 1]).toMatch(/^38_/)
    for (const fichier of parties) {
      const contenu = fs.readFileSync(path.join(DOSSIER_SQL, fichier), 'utf8')
      expect(contenu.trim().length).toBeGreaterThan(50)
      expect(Buffer.byteLength(contenu, 'utf8')).toBeLessThanOrEqual(TAILLE_MAX)
      expect(contenu).not.toContain('\uFFFD')
    }
  })

  test('l’agrégat généré contient toutes les parties dans l’ordre', () => {
    const agregat = fs.readFileSync(AGREGAT, 'utf8')
    let positionPrecedente = -1
    for (const fichier of partiesSql()) {
      const contenu = fs.readFileSync(path.join(DOSSIER_SQL, fichier), 'utf8').replace(/\s+$/, '')
      const position = agregat.indexOf(contenu)
      expect(position).toBeGreaterThan(positionPrecedente)
      positionPrecedente = position
    }
    expect(agregat).toContain('SECTION 34 — AI GATEWAY SOUVERAIN')
    expect(agregat).toContain('SECTION 35 — KNOWLEDGE LAYER')
    expect(agregat).toContain('SECTION 36 — AERORISQ SKILLS')
    expect(agregat).toContain('SECTION 37 — AERORISQ SKILLS ÉVALUATION')
    expect(agregat).toContain('SECTION 38 — AERORISQ AGENTS')
    expect(agregat).toContain('SECTION 39 — CORRECTIONS UTILISATEURS')
    expect(agregat).toContain('SECTION 40 — AUTO-ÉVALUATION & PRÉPARATION EXPLOITANT')
    expect(agregat).toContain("SECTION 41 — CAMPAGNES D'AUTO-ÉVALUATION PLANIFIÉES")
    expect(agregat).toContain('SECTION 42 — VEILLE RÉGLEMENTAIRE DIFFUSÉE AUX EXPLOITANTS')
    expect(agregat).toContain('SECTION 43 — INTEROPÉRABILITÉ ENCADRÉE & PERFORMANCE')
    expect(agregat).toContain('Partie 27 : Exemptions rattachées aux écarts (section 44)')
    expect(agregat).toContain('Groupes de vérification (section 45)')
    expect(agregat).toContain('Plan annuel — traçabilité de la pertinence et clôture (section 46)')
    // Module USOAP CMA – AGA (parties 30 à 37)
    expect(agregat).toContain('CREATE TABLE IF NOT EXISTS usoap_editions')
    expect(agregat).toContain('CREATE TABLE IF NOT EXISTS usoap_pac')
    expect(agregat).toContain('CREATE OR REPLACE VIEW v_usoap_ec_synthese')
    expect(agregat).toContain('CREATE OR REPLACE VIEW v_usoap_ei_series')
    expect(agregat).toContain('SECTION 49.1 — BUCKET PRIVÉ DÉDIÉ')
    expect(agregat).toContain("bucket_id = 'usoap-evidence'")
    // Contributions humaines, traçabilité et leçons apprises (partie 38)
    expect(agregat).toContain('CREATE TABLE IF NOT EXISTS usoap_contributions')
    expect(agregat).toContain('CREATE TABLE IF NOT EXISTS usoap_contribution_evenements')
    expect(agregat).toContain('CREATE TABLE IF NOT EXISTS usoap_lecons_apprises')
    expect(agregat).not.toContain('\uFFFD')
  })

  test('les scripts npm sql:build et sql:check sont déclarés', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(RACINE, 'package.json'), 'utf8'))
    expect(pkg.scripts['sql:build']).toContain('scripts/sql/build.mjs')
    expect(pkg.scripts['sql:check']).toContain('--check')
  })
})
