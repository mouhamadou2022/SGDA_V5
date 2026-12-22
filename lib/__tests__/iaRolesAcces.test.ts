// lib/__tests__/iaRolesAcces.test.ts
// Garde-fou de périmètre : l'IA AERORISQ est réservée aux rôles ANACIM
// (admin, inspector, dg_anacim). Les exploitants ne doivent accéder à aucune
// route /api/ia/* ni /api/ai/* (ni par appel direct, ni via un endpoint sans
// contrôle de rôle).

import fs from 'fs'
import path from 'path'
import {
  ROLES_IA_ACTIONS,
  ROLES_IA_ANACIM,
  ROLES_IA_CORRECTIONS,
} from '../ia/roles'

const RACINE = path.resolve(__dirname, '..', '..')
const DOSSIERS_IA = ['app/api/ia', 'app/api/ai']
const ROLES_EXPLOITANT = ['dg_operator', 'focal_operator', 'staff_operator', 'guest']

function listerRoutes(dossier: string): string[] {
  const absolu = path.join(RACINE, dossier)
  if (!fs.existsSync(absolu)) return []
  const resultats: string[] = []
  const parcourir = (dir: string) => {
    for (const entree of fs.readdirSync(dir, { withFileTypes: true })) {
      const complet = path.join(dir, entree.name)
      if (entree.isDirectory()) parcourir(complet)
      else if (entree.name === 'route.ts') resultats.push(complet)
    }
  }
  parcourir(absolu)
  return resultats
}

describe('périmètre IA — rôles ANACIM uniquement', () => {
  test('les constantes n’incluent jamais un rôle exploitant ni guest', () => {
    expect([...ROLES_IA_ANACIM]).toEqual(['admin', 'inspector', 'dg_anacim'])
    expect([...ROLES_IA_CORRECTIONS]).toEqual(['admin', 'inspector'])
    expect([...ROLES_IA_ACTIONS]).toEqual(['admin', 'inspector'])
    for (const role of ROLES_EXPLOITANT) {
      expect(ROLES_IA_ANACIM as readonly string[]).not.toContain(role)
    }
  })

  test('toutes les routes IA exigent un rôle explicite et n’autorisent aucun exploitant', () => {
    const routes = DOSSIERS_IA.flatMap(listerRoutes)
    expect(routes.length).toBeGreaterThan(20)

    for (const fichier of routes) {
      const contenu = fs.readFileSync(fichier, 'utf8')
      const lignes = contenu.split(/\r?\n/)
      for (const ligne of lignes) {
        if (!ligne.includes('requireAuth(')) continue
        expect(ligne).toMatch(/requireAuth\([^)]*,[^)]*\)/)
        for (const role of ROLES_EXPLOITANT) {
          expect(ligne).not.toContain(`'${role}'`)
          expect(ligne).not.toContain(`"${role}"`)
        }
      }
    }
  })

  test('les routes génératrices clés utilisent bien ROLES_IA_ANACIM', () => {
    const cles = [
      'app/api/ia/analyze/route.ts',
      'app/api/ia/chat/route.ts',
      'app/api/ia/generate/route.ts',
      'app/api/ia/orchestrator/run/route.ts',
      'app/api/ia/corrections/route.ts',
      'app/api/ai/synthesis/route.ts',
      'app/api/ai/evenement-suggestion/route.ts',
    ]
    for (const rel of cles) {
      const contenu = fs.readFileSync(path.join(RACINE, rel), 'utf8')
      expect(contenu).toMatch(/requireAuth\([^)]*,\s*(ROLES_IA_|\[)/)
    }
  })
})
