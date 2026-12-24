// lib/__tests__/texteRiche.test.ts
// Conversion HTML riche -> blocs PDF/Word, remplacement sûr et statistiques.

import {
  htmlRicheVersBlocs,
  remplacerTexteHtml,
  statistiquesSectionsRapport,
  normaliserCouleurCss,
} from '../documents/socle/texteRiche'

describe('texteRiche - conversions', () => {
  test('normalise les couleurs CSS en hexadécimal', () => {
    expect(normaliserCouleurCss('#abc')).toBe('#aabbcc')
    expect(normaliserCouleurCss('rgb(189, 52, 52)')).toBe('#bd3434')
    expect(normaliserCouleurCss('rgba(13, 23, 38, 0.5)')).toBe('#0d1726')
    expect(normaliserCouleurCss('inherit')).toBeUndefined()
  })

  test('convertit titres, paragraphes riches, listes, tableaux et citations', () => {
    const blocs = htmlRicheVersBlocs(`
      <h3>Constat principal</h3>
      <p style="text-align: center">Texte <strong>important</strong> et <em>nuancé</em>
        <span style="color: #bd3434">rouge</span> <a href="https://sgda.anacim.sn">lien</a>
      </p>
      <ul>
        <li>Premier point</li>
        <li>Deuxième point
          <ul><li>Sous-point</li></ul>
        </li>
      </ul>
      <ol><li>Étape un</li><li>Étape deux</li></ol>
      <table>
        <thead><tr><th>Référence</th><th>Statut</th></tr></thead>
        <tbody><tr><td>ECA-1</td><td>Ouvert</td></tr></tbody>
      </table>
      <blockquote>Point de vigilance</blockquote>
    `)

    expect(blocs.map(b => b.type)).toEqual(['sousTitre', 'paragraphe', 'puces', 'puces', 'tableau', 'encadre'])
    const titre = blocs[0]
    expect(titre).toMatchObject({ type: 'sousTitre', texte: 'Constat principal' })

    const paragraphe = blocs[1]
    expect(paragraphe.type).toBe('paragraphe')
    if (paragraphe.type === 'paragraphe') {
      expect(paragraphe.texte).toContain('Texte important et nuancé rouge lien')
      expect(paragraphe.alignement).toBe('center')
      const fort = paragraphe.segments?.find(s => s.marques?.gras)
      expect(fort?.texte).toContain('important')
      const rouge = paragraphe.segments?.find(s => s.marques?.couleur === '#bd3434')
      expect(rouge?.texte).toContain('rouge')
      const lien = paragraphe.segments?.find(s => s.marques?.lien === 'https://sgda.anacim.sn')
      expect(lien?.texte).toBe('lien')
    }

    const premiereListe = blocs[2]
    expect(premiereListe.type).toBe('puces')
    if (premiereListe.type === 'puces') {
      expect(premiereListe.items).toEqual(['Premier point', 'Deuxième point', 'Sous-point'])
      expect(premiereListe.niveaux).toEqual([0, 0, 1])
      expect(premiereListe.ordonnee).toBe(false)
    }
    const deuxiemeListe = blocs[3]
    if (deuxiemeListe.type === 'puces') expect(deuxiemeListe.ordonnee).toBe(true)

    const tableau = blocs[4]
    expect(tableau).toMatchObject({
      type: 'tableau',
      entetes: ['Référence', 'Statut'],
      lignes: [['ECA-1', 'Ouvert']],
    })

    expect(blocs[5]).toMatchObject({ type: 'encadre', texte: 'Point de vigilance' })
  })

  test('conserve police, taille, interligne, espacements, indice et exposant', () => {
    const [bloc] = htmlRicheVersBlocs(
      '<p style="line-height: 1.5; margin-top: 4pt; margin-bottom: 12pt"><span style="font-family: Georgia; font-size: 14pt">Valeur <sub>2</sub> et <sup>3</sup></span></p>',
    )
    expect(bloc).toMatchObject({
      type: 'paragraphe',
      interligne: 1.5,
      espaceAvant: 4,
      espaceApres: 12,
    })
    if (bloc.type === 'paragraphe') {
      const seg = bloc.segments?.find(s => s.texte.includes('Valeur'))
      expect(seg?.marques).toMatchObject({ police: 'Georgia', taille: 14 })
      expect(bloc.segments?.some(s => s.texte === '2' && s.marques?.indice)).toBe(true)
      expect(bloc.segments?.some(s => s.texte === '3' && s.marques?.exposant)).toBe(true)
    }
  })

  test('gère le texte brut historique (sans balises) et les paragraphes séparés', () => {
    const blocs = htmlRicheVersBlocs('Premier paragraphe.\n\nDeuxième paragraphe.')
    expect(blocs).toHaveLength(2)
    expect(blocs[0]).toMatchObject({ type: 'paragraphe', texte: 'Premier paragraphe.' })
    expect(blocs[1]).toMatchObject({ type: 'paragraphe', texte: 'Deuxième paragraphe.' })
  })
})

describe('texteRiche - recherche / remplacement', () => {
  test('remplace uniquement dans les nœuds texte sans casser les balises', () => {
    const html = '<p class="span">Le <strong>texte</strong> à remplacer. texte.</p>'
    const remplace = remplacerTexteHtml(html, 'texte', 'mot', true)
    expect(remplace.remplacements).toBe(2)
    expect(remplace.html).toContain('class="span"')
    expect(remplace.html).toContain('<strong>mot</strong>')
    expect(remplace.html).toContain('à remplacer. mot.')

    const surBalise = remplacerTexteHtml(html, 'strong', 'x', true)
    expect(surBalise.remplacements).toBe(0)
    expect(surBalise.html).toContain('<strong>texte</strong>')
  })

  test('remplace la première occurrence seulement quand demandé', () => {
    const remplace = remplacerTexteHtml('<p>texte et texte</p>', 'TEXTE', 'mot', false)
    expect(remplace.remplacements).toBe(1)
    expect(remplace.html).toBe('<p>mot et texte</p>')
  })

  test('préserve les accents et la mise en forme', () => {
    const remplace = remplacerTexteHtml(
      '<p style="text-align: center">La surveillance <strong>périodique</strong> a confirmé.</p>',
      'périodique',
      'trimestrielle',
      true,
    )
    expect(remplace.remplacements).toBe(1)
    expect(remplace.html).toContain('La surveillance')
    expect(remplace.html).toContain('<strong>trimestrielle</strong>')
    expect(remplace.html).toContain('a confirmé.')
  })
})

describe('texteRiche - statistiques', () => {
  test('compte les mots et caractères des seules sections rédigées', () => {
    const stats = statistiquesSectionsRapport({
      resume: '<p>Premier résumé avec six mots ici.</p>',
      introduction: '<ul><li>Introduction rédigée</li></ul>',
      deroulement: { preparation: '<p>Préparation sur site.</p>' },
      annexes: '<p>Annexe générée non comptée</p>',
    })
    expect(stats.mots).toBeGreaterThan(8)
    expect(stats.paragraphes).toBeGreaterThanOrEqual(3)
    expect(stats.tempsLectureMin).toBeGreaterThanOrEqual(1)
  })

  test('inclut les sections personnalisées ajoutées par l’inspecteur', () => {
    const sansPerso = statistiquesSectionsRapport({
      resume: '<p>Résumé.</p>',
    })
    const avecPerso = statistiquesSectionsRapport({
      resume: '<p>Résumé.</p>',
      _sectionsPersonnalisees: [
        { id: 'abc', titre: 'Plan de sécurité', contenu: '<p>Contenu ajouté par l’inspecteur.</p>' },
      ],
    })
    expect(avecPerso.mots).toBeGreaterThan(sansPerso.mots)
    expect(avecPerso.paragraphes).toBe(sansPerso.paragraphes + 1)
  })
})
