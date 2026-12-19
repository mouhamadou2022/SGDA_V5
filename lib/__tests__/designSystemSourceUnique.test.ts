// lib/__tests__/designSystemSourceUnique.test.ts
// Garde-fou : le design system CSS doit rester la source unique de vérité.
import { existsSync, readFileSync, readdirSync } from 'fs'
import { join } from 'path'

const root = process.cwd()
const entryPath = join(root, 'app', 'styles', 'design-system.css')
const partialsDir = join(root, 'app', 'styles', 'design-system')

describe('Design system CSS — source unique', () => {
  it('app/globals.css est supprimé et aucun CSS global concurrent ne vit dans app/', () => {
    expect(existsSync(join(root, 'app', 'globals.css'))).toBe(false)
    const cssAtAppRoot = readdirSync(join(root, 'app')).filter((f) => f.endsWith('.css'))
    expect(cssAtAppRoot).toEqual([])
  })

  it('app/layout.tsx importe uniquement design-system.css', () => {
    const layout = readFileSync(join(root, 'app', 'layout.tsx'), 'utf8')
    expect(layout).toContain("import './styles/design-system.css'")
    expect(layout).not.toContain('globals.css')
  })

  it('design-system.css est le point d’entrée Tailwind et importe tous les partials', () => {
    const entry = readFileSync(entryPath, 'utf8')
    expect(entry).toMatch(/@import\s+["']tailwindcss["'];/)
    expect(entry).toMatch(/@import\s+["']leaflet\/dist\/leaflet\.css["'];/)

    const importLines = [
      ...entry.matchAll(/@import\s+["']\.\/design-system\/([^"']+)["'];/g),
    ].map((m) => m[1])
    const files = readdirSync(partialsDir)
      .filter((f) => f.endsWith('.css'))
      .sort()

    expect(importLines.length).toBeGreaterThan(0)
    expect(importLines).toEqual(files)
    for (const file of files) {
      expect(readFileSync(join(partialsDir, file), 'utf8').trim().length).toBeGreaterThan(100)
    }
  })

  it('les directives Tailwind et les blocs clés sont présents dans les partials', () => {
    const readPartial = (name: string) => readFileSync(join(partialsDir, name), 'utf8')

    const tokens = readPartial('01-theme-tokens.css')
    expect(tokens).toContain('@theme')
    expect(tokens).toContain('@utility container')
    expect(tokens).toContain('--risk-critique')

    expect(readPartial('04-primitives.css')).toContain('.badge')

    const checklist = readPartial('08-checklist.css')
    expect(checklist).toContain('.checklist-table')

    const formShell = readPartial('09-form-shell-rapports.css')
    expect(formShell).toContain('.form-shell-content')

    const premiumTokens = readPartial('10-premium-tokens-chrome.css')
    expect(premiumTokens).toContain('--s-bg')
    expect(premiumTokens).toContain('.app-header')
  })
})
