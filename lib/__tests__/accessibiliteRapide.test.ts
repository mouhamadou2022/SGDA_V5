// lib/__tests__/accessibiliteRapide.test.ts
// Garde-fous accessibilité issus de l'audit des modules : zoom autorisé,
// boutons d'action iconographiques nommés explicitement.

import fs from 'fs'
import path from 'path'

const lire = (rel: string) => fs.readFileSync(path.resolve(__dirname, '..', '..', rel), 'utf8')

describe('Accessibilité — garde-fous audit modules', () => {
  test('le viewport autorise le zoom utilisateur (pas de maximumScale bloquant)', () => {
    const layout = lire('app/layout.tsx')
    expect(layout).not.toContain('maximumScale: 1')
    expect(layout).toContain("width: 'device-width'")
  })

  test('les actions iconographiques d’Aérodromes sont nommées', () => {
    const source = lire('components/modules/aerodromes/AerodromesModule.tsx')
    expect(source).toContain('aria-label={`Voir la fiche de ${a.nom}`}')
    expect(source).toContain('aria-label={`Modifier ${a.nom}`}')
    expect(source).toContain('aria-label={`Supprimer ${a.nom}`}')
    expect(source).toContain('aria-label={`Modifier ${aerodrome.nom}`}')
  })

  test('les actions iconographiques d’Enquêtes sont nommées', () => {
    const source = lire('components/modules/enquetes/EnquetesModule.tsx')
    expect(source).toContain('aria-label={`Modifier l’enquête ${enquete.titre}`}')
    expect(source).toContain('aria-label={`Voir les statistiques de l’enquête ${enquete.titre}`}')
    expect(source).toContain('aria-label={`Exporter les résultats de l’enquête ${enquete.titre}`}')
  })
})
