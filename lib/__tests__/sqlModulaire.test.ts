// lib/__tests__/sqlModulaire.test.ts
// Garde-fou sur le schéma SQL consolidé :
//  - 8 lots numérotés dans supabase/sql/, chacun < 60 Ko ;
//  - l'ancien agrégat SGDA_v5_FINAL_COMPLET.sql a été supprimé ;
//  - les sections critiques (AI Gateway, Knowledge Layer, USOAP…) sont présentes.

import fs from 'fs'
import path from 'path'

const RACINE = path.resolve(__dirname, '..', '..')
const DOSSIER_SQL = path.join(RACINE, 'supabase', 'sql')
const ANCIEN_AGREGAT = path.join(RACINE, 'SGDA_v5_FINAL_COMPLET.sql')
const TAILLE_MAX = 60 * 1024

function lotsSql(): string[] {
  return fs.readdirSync(DOSSIER_SQL)
    .filter(f => /^\d+_.*\.sql$/.test(f))
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
}

function sqlComplet(): string {
  return lotsSql()
    .map(fichier => fs.readFileSync(path.join(DOSSIER_SQL, fichier), 'utf8'))
    .join('\n')
}

describe('schéma SQL consolidé (supabase/sql)', () => {
  test('8 lots ordonnés, non vides et sous la limite de taille', () => {
    const lots = lotsSql()
    expect(lots).toHaveLength(8)
    expect(lots[0]).toMatch(/^01_/)
    expect(lots[lots.length - 1]).toMatch(/^08_/)
    for (const fichier of lots) {
      const contenu = fs.readFileSync(path.join(DOSSIER_SQL, fichier), 'utf8')
      expect(contenu.trim().length).toBeGreaterThan(50)
      expect(Buffer.byteLength(contenu, 'utf8')).toBeLessThanOrEqual(TAILLE_MAX)
      expect(contenu).not.toContain('\uFFFD')
    }
  })

  test('l’ancien agrégat racine a été supprimé', () => {
    expect(fs.existsSync(ANCIEN_AGREGAT)).toBe(false)
  })

  test('les sections critiques sont présentes dans les lots', () => {
    const sql = sqlComplet()
    expect(sql).toContain('SECTION 34 — AI GATEWAY SOUVERAIN')
    expect(sql).toContain('SECTION 35 — KNOWLEDGE LAYER')
    expect(sql).toContain('SECTION 36 — AERORISQ SKILLS')
    expect(sql).toContain('SECTION 37 — AERORISQ SKILLS ÉVALUATION')
    expect(sql).toContain('SECTION 38 — AERORISQ AGENTS')
    expect(sql).toContain('SECTION 39 — CORRECTIONS UTILISATEURS')
    expect(sql).toContain('SECTION 40 — AUTO-ÉVALUATION & PRÉPARATION EXPLOITANT')
    expect(sql).toContain("SECTION 41 — CAMPAGNES D'AUTO-ÉVALUATION PLANIFIÉES")
    expect(sql).toContain('SECTION 42 — VEILLE RÉGLEMENTAIRE DIFFUSÉE AUX EXPLOITANTS')
    expect(sql).toContain('SECTION 43 — INTEROPÉRABILITÉ ENCADRÉE & PERFORMANCE')
    expect(sql).toContain('Partie 27 : Exemptions rattachées aux écarts (section 44)')
    expect(sql).toContain('Groupes de vérification (section 45)')
    expect(sql).toContain('Plan annuel — traçabilité de la pertinence et clôture (section 46)')
    // Module USOAP CMA – AGA
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS usoap_editions')
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS usoap_pac')
    expect(sql).toContain('CREATE OR REPLACE VIEW v_usoap_ec_synthese')
    expect(sql).toContain('CREATE OR REPLACE VIEW v_usoap_ei_series')
    expect(sql).toContain('SECTION 49.1 — BUCKET PRIVÉ DÉDIÉ')
    expect(sql).toContain("bucket_id = 'usoap-evidence'")
    // Contributions humaines, traçabilité et leçons apprises
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS usoap_contributions')
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS usoap_contribution_evenements')
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS usoap_lecons_apprises')
    expect(sql).not.toContain('\uFFFD')
  })

  test('les scripts npm sql:build et sql:check sont déclarés', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(RACINE, 'package.json'), 'utf8'))
    expect(pkg.scripts['sql:build']).toContain('scripts/sql/build.mjs')
    expect(pkg.scripts['sql:check']).toContain('--check')
  })
})
