// lib/__tests__/rapportMiseEnPage.test.ts
// Rapport de surveillance : édition autorisée pour l'admin, sommaire paginé
// cliquable, en-tête ANACIM sans titre redondant et pied de page paginé.

import fs from 'fs'
import path from 'path'

const racine = path.resolve(__dirname, '..', '..')
const lire = (rel: string) => fs.readFileSync(path.join(racine, rel), 'utf8')

describe('Rapport de surveillance — édition et mise en page', () => {
  const pageRapport = lire(path.join('app', 'surveillance', '[id]', 'rapport', 'page.tsx'))
  const composant = lire(path.join('components', 'modules', 'surveillance', 'SurveillanceRapport.tsx'))
  const css = lire(path.join('app', 'styles', 'design-system', '09-form-shell-rapports.css'))

  test('l’admin peut éditer un rapport non signé, les inspecteurs hors équipe restent en lecture seule', () => {
    expect(pageRapport).toContain("user?.role === 'admin'")
    expect(pageRapport).toContain('peutEditerRapport')
    expect(pageRapport).toContain('readOnly={isSigned || !peutEditerRapport}')
    expect(pageRapport).toContain('canEditSurveillanceContent(surveillance.chef_id')
    // La restriction d'origine pour les inspecteurs hors équipe est préservée.
    expect(pageRapport).not.toContain('canEditSurveillanceContent =')
  })

  test('sommaire : chaque entrée porte un numéro de page et un lien vers la page', () => {
    expect(composant).toContain('pageCle: string')
    expect(composant).toContain('pagesImprimables')
    expect(composant).toContain('numeroPageDe')
    expect(composant).toContain('scrollVersPage')
    expect(composant).toContain('className="sommaire-pointilles"')
    expect(composant).toContain('className="sommaire-page"')
    expect(composant).toContain('href={`#page-${h.pageCle}`}')
    expect(composant).toContain('id={cle ? `page-${cle}` : undefined}')
    expect(css).toContain('.rapport-a4 .rapport-content .sommaire-item')
    expect(css).toContain('.rapport-a4 .rapport-content .sommaire-page')
  })

  test('en-tête ANACIM sans titre de section redondant, logo et référence présents', () => {
    expect(composant).toContain('className="rapport-en-tete"')
    expect(composant).toContain('className="rapport-en-tete-logo"')
    expect(composant).toContain('ANACIM — Direction de la Navigation Aérienne et des Aérodromes')
    expect(composant).toContain('Réf. : {reference')
    // Les titres de section restent uniquement dans le contenu, pas dans l'en-tête.
    expect(composant).not.toContain('className="rapport-en-tete-titre"')
    expect(css).not.toContain('.rapport-en-tete-titre')
    expect(css).toContain('.rapport-en-tete-row2')
    expect(css).toContain('justify-content: flex-end')
  })

  test('pied de page : référence, mention confidentielle, pagination et co-branding AERORISQ', () => {
    expect(composant).toContain('className="rapport-pied-page"')
    expect(composant).toContain('className="rapport-pied-row1"')
    expect(composant).toContain('Document confidentiel')
    expect(composant).toContain('Page {numeroPage} / {totalPages}')
    expect(composant).toContain('Propulsé par <strong>AERORISQ IA</strong>')
    expect(css).toContain('.rapport-pied-page')
    expect(css).toContain('.rapport-pied-cobrand')
    // Chaque page de contenu reçoit le cadre (en-tête + pied), la garde non.
    expect(composant).toContain("const avecCadre = cle !== 'garde' && !horsImpression")
  })

  test('impression HTML : en-tête/pied paginés et sommaire numéroté', () => {
    expect(composant).toContain('const entetePrint = ()')
    expect(composant).toContain('const piedPrint = (page: number, total: number)')
    expect(composant).toContain('class="report-header"')
    expect(composant).toContain('class="report-footer"')
    expect(composant).toContain('class="print-page"')
    expect(composant).toContain('class="toc-page"')
    expect(composant).toContain('numeroPagePrint')
    expect(composant).not.toContain('class="doc-title"')
  })
})
