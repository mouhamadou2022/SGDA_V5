// lib/__tests__/rapportIARendu.test.ts
// Vérifie que le rendu PDF et Word produit un vrai fichier avec les éléments
// obligatoires : page de garde, sommaire, résumé exécutif, en-tête ANACIM,
// numéros de page.

import { TextEncoder, TextDecoder } from 'util'
import fs from 'fs'
import path from 'path'
import JSZip from 'jszip'

if (typeof (globalThis as any).TextEncoder === 'undefined') (globalThis as any).TextEncoder = TextEncoder
if (typeof (globalThis as any).TextDecoder === 'undefined') (globalThis as any).TextDecoder = TextDecoder

import type { RapportIANormalise } from '../documents/rapports/modele'
import { construireSommaire } from '../documents/rapports/renduPdf'
import { rendreRapportIAPdf, TAILLE_CORPS_RAPPORT, TAILLE_SOUS_TITRE_RAPPORT, TAILLE_TITRE_RAPPORT } from '../documents/rapports/renduPdf'
import { rendreRapportIAWord } from '../documents/rapports/renduWord'
import { reinitialiserCacheLogoAnacim } from '../documents/rapports/logo'

const RAPPORT: RapportIANormalise = {
  meta: {
    titre: 'RAPPORT D’ANALYSE — AÉRODROME DE TAMBACOUNDA (GOTT)',
    sousTitre: 'Profil de risque, écarts et priorités',
    reference: 'ANACIM/DNAA/AERO/GOTT/20261221',
    date: '21/12/2026',
    module: 'Aérodromes',
    aerodrome: 'GOTT — Aéroport de Tambacounda',
    redacteur: 'Mouhamadou BA',
    confidentialite: 'Document confidentiel — diffusion restreinte',
  },
  resume: [
    { type: 'paragraphe', texte: 'Le site présente un score global de 60/100 et 39 écarts ouverts dont 3 critiques.' },
    { type: 'kpis', items: [{ valeur: '60/100', libelle: 'Score global', ton: 'warning' }] },
  ],
  sections: [
    {
      titre: 'Situation générale',
      blocs: [
        { type: 'paragraphe', texte: 'L’aérodrome de Tambacounda est suivi dans le réseau ANACIM.' },
        { type: 'puces', items: ['Piste principale suivie', 'SGS applicable'] },
      ],
    },
    {
      titre: 'Analyse et recommandations',
      blocs: [
        { type: 'sousTitre', texte: 'Indicateurs clés' },
        {
          type: 'tableau',
          titre: 'Écarts ouverts par niveau',
          entetes: ['Niveau', 'Nombre'],
          lignes: [['Critique', '3'], ['Élevé', '12']],
          note: 'Source : module Écarts SGDA.',
        },
        { type: 'graphique', titre: 'Répartition par domaine', items: [{ libelle: 'SGS', valeur: 20, affichage: '20' }, { libelle: 'PHY', valeur: 10, affichage: '10' }] },
        { type: 'encadre', titre: 'Point de vigilance', texte: 'Trois écarts critiques nécessitent un traitement sans délai.', ton: 'warning' },
        { type: 'note', texte: 'Données arrêtées au 21 décembre 2026.' },
        { type: 'signatures', items: [{ nom: 'Alioune THIAM', fonction: 'Chef d’équipe' }, { nom: 'Mouhamadou BA', fonction: 'Inspecteur' }] },
      ],
    },
  ],
  annexes: [
    { titre: 'Liste des écarts', blocs: [{ type: 'tableau', entetes: ['Référence'], lignes: [['ECA-1']] }] },
  ],
}

jest.setTimeout(30000)

function blobVersBuffer(blob: Blob): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const lecteur = new FileReader()
    lecteur.onload = () => resolve(lecteur.result as ArrayBuffer)
    lecteur.onerror = () => reject(lecteur.error)
    lecteur.readAsArrayBuffer(blob)
  })
}

describe('rendu des rapports IA (PDF et Word)', () => {
  beforeEach(() => { reinitialiserCacheLogoAnacim() })

  test('typographie imposée : titres 16, sous-titres 14, corps 12 (Times New Roman)', () => {
    expect(TAILLE_TITRE_RAPPORT).toBe(16)
    expect(TAILLE_SOUS_TITRE_RAPPORT).toBe(14)
    expect(TAILLE_CORPS_RAPPORT).toBe(12)
  })

  test('sommaire : résumé exécutif, sections numérotées, annexes', () => {
    expect(construireSommaire(RAPPORT).map(e => e.libelle)).toEqual([
      'Résumé exécutif',
      '1. Situation générale',
      '2. Analyse et recommandations',
      'Annexe A — Liste des écarts',
    ])
  })

  test('PDF : fichier valide, non vide, avec contenu et pagination', async () => {
    const blob = await rendreRapportIAPdf(RAPPORT)
    expect(blob).toBeInstanceOf(Blob)
    expect(blob.size).toBeGreaterThan(2000)
    const buffer = await blobVersBuffer(blob)
    const octets = new Uint8Array(buffer)
    const entete = String.fromCharCode(...octets.slice(0, 5))
    expect(entete).toContain('%PDF')
    const texte = Buffer.from(buffer).toString('latin1')
    expect(texte).toContain('ANACIM')
    expect(texte).toContain('Page ')
  })

  test('Word : .docx valide avec page de garde, sommaire, résumé, en-tête ANACIM et numéros de page', async () => {
    const blob = await rendreRapportIAWord(RAPPORT)
    expect(blob).toBeInstanceOf(Blob)
    expect(blob.size).toBeGreaterThan(4000)
    const bufferWord = await blobVersBuffer(blob)
    const octets = new Uint8Array(bufferWord)
    expect(String.fromCharCode(octets[0], octets[1])).toBe('PK')

    const zip = await JSZip.loadAsync(bufferWord)
    const documentXml = await zip.file('word/document.xml')!.async('string')
    const fichiers = Object.keys(zip.files)
    const headerXml = fichiers.filter(f => /^word\/header\d*\.xml$/.test(f))
      .map(async f => zip.file(f)!.async('string'))
    const footerXml = fichiers.filter(f => /^word\/footer\d*\.xml$/.test(f))
      .map(async f => zip.file(f)!.async('string'))
    const entetes = (await Promise.all(headerXml)).join('\n')
    const pieds = (await Promise.all(footerXml)).join('\n')

    expect(documentXml).toContain('RÉPUBLIQUE DU SÉNÉGAL')
    expect(documentXml).toContain('RAPPORT D’ANALYSE')
    expect(documentXml).toContain('SOMMAIRE')
    expect(documentXml).toContain('RÉSUMÉ EXÉCUTIF')
    expect(documentXml).toContain('1. Situation générale')
    expect(documentXml).toContain('2. Analyse et recommandations')
    expect(documentXml).toContain('ANNEXE A')
    // Typographie Word : titres 16 pt (32), sous-titres 14 pt (28), corps 12 pt (24).
    expect(documentXml).toContain('w:val="32"')
    expect(documentXml).toContain('w:val="28"')
    expect(documentXml).toContain('w:val="24"')
    const stylesXml = await zip.file('word/styles.xml')!.async('string')
    expect(stylesXml).toContain('Times New Roman')
    expect(documentXml).toContain('Rédigé avec AERORISQ IA')
    expect(documentXml).toContain('Intelligence des risques aéroportuaires · SGDA — ANACIM')
    // En-tête : titre de surveillance, référence et pagination « Page X sur Y ».
    expect(entetes).toContain('RAPPORT D’ANALYSE')
    expect(entetes).toContain('Réf. : ANACIM/DNAA/AERO/GOTT/20261221')
    expect(entetes).toContain('Page ')
    expect(entetes).toContain(' sur ')
    expect(entetes).toMatch(/PAGE|NUMPAGES/)
    expect(pieds).toContain('ANACIM')
    expect(pieds).toContain('Page')
    expect(pieds).toMatch(/PAGE|NUMPAGES/)
    // Co-branding discret AERORISQ en pied de page (sans remplacer ANACIM).
    expect(pieds).toContain('Propulsé par AERORISQ IA')
    expect(pieds).toContain('Intelligence des risques aéroportuaires')
  })

  test('graphiques : courbe d’évolution et barres rendues en PDF et Word', async () => {
    const rapportGraphiques: RapportIANormalise = {
      ...RAPPORT,
      sections: [{
        titre: 'Résultats et évolution',
        blocs: [
          {
            type: 'graphique',
            titre: 'Évolution de la clôture des PAC',
            variante: 'ligne',
            max: 100,
            ton: 'success',
            items: [
              { libelle: '01/03/2026', valeur: 33, affichage: '33 % (1/3)', ton: 'warning' },
              { libelle: '01/07/2026', valeur: 67, affichage: '67 % (2/3)', ton: 'primary' },
              { libelle: '01/11/2026', valeur: 90, affichage: '90 % (9/10)', ton: 'success' },
            ],
            note: 'Source : écarts et PAC.',
          },
          {
            type: 'graphique',
            titre: 'Écarts constatés par niveau',
            variante: 'barres',
            max: 10,
            items: [
              { libelle: 'Critique', valeur: 2, affichage: '2 (20 %)', ton: 'danger' },
              { libelle: 'Élevé', valeur: 5, affichage: '5 (50 %)', ton: 'warning' },
            ],
          },
        ],
      }],
    }
    const pdf = await rendreRapportIAPdf(rapportGraphiques)
    expect(pdf.size).toBeGreaterThan(2000)
    const word = await rendreRapportIAWord(rapportGraphiques)
    const zip = await JSZip.loadAsync(await blobVersBuffer(word))
    const xml = await zip.file('word/document.xml')!.async('string')
    expect(xml).toContain('Évolution de la clôture des PAC')
    expect(xml).toContain('90 % (9/10)')
    expect(xml).toContain('Progression')
  })

  test('mise en forme riche (gras, couleur, liste numérotée) conservée dans le rendu', async () => {
    const originalFetch = global.fetch
    const bufferLogo = fs.readFileSync(path.resolve(process.cwd(), 'public/logo-anacim.png'))
    const bufferAerorisq = fs.readFileSync(path.resolve(process.cwd(), 'public/icon-192.png'))
    ;(global as any).fetch = jest.fn(async (url: string) => {
      const buffer = String(url).includes('icon-192') ? bufferAerorisq : bufferLogo
      return { ok: true, arrayBuffer: async () => buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) }
    })
    reinitialiserCacheLogoAnacim()
    const riche: RapportIANormalise = {
      ...RAPPORT,
      resume: [{
        type: 'paragraphe',
        texte: 'Texte important en rouge',
        segments: [
          { texte: 'Texte ' },
          { texte: 'important', marques: { gras: true, couleur: '#bd3434' } },
          { texte: ' en ' },
          { texte: 'rouge', marques: { couleur: '#bd3434', souligne: true } },
          { texte: '2', marques: { indice: true, police: 'Georgia', taille: 10 } },
        ],
      }],
      sections: [{
        titre: 'Liste numérotée',
        blocs: [{
          type: 'puces',
          items: ['Premier point', 'Deuxième point'],
          itemsSegments: [
            [{ texte: 'Premier ', marques: { gras: true } }, { texte: 'point' }],
            [{ texte: 'Deuxième point', marques: { italique: true } }],
          ],
          ordonnee: true,
          niveaux: [0, 0],
        }],
      }],
      annexes: [],
    }
    try {
      const pdf = await rendreRapportIAPdf(riche)
      expect(pdf.size).toBeGreaterThan(2000)
      const word = await rendreRapportIAWord(riche)
      const zip = await JSZip.loadAsync(await blobVersBuffer(word))
      const documentXml = await zip.file('word/document.xml')!.async('string')
      expect(documentXml).toContain('important')
      expect(documentXml).toContain('rouge')
      expect(documentXml).toContain('<w:b/>')
      expect(documentXml.toUpperCase()).toContain('BD3434')
      expect(documentXml).toContain('Georgia')
      expect(documentXml).toContain('subscript')
      expect(documentXml).toContain('>1. </w:t>')
    } finally {
      ;(global as any).fetch = originalFetch
      reinitialiserCacheLogoAnacim()
    }
  })

  test('logo ANACIM : intégré au PDF et au Word (page de garde + en-tête)', async () => {
    const originalFetch = global.fetch
    const bufferLogo = fs.readFileSync(path.resolve(process.cwd(), 'public/logo-anacim.png'))
    const arrayBufferLogo = bufferLogo.buffer.slice(bufferLogo.byteOffset, bufferLogo.byteOffset + bufferLogo.byteLength)
    ;(global as any).fetch = jest.fn(async () => ({
      ok: true,
      arrayBuffer: async () => arrayBufferLogo,
    }))
    reinitialiserCacheLogoAnacim()
    try {
      const pdf = await rendreRapportIAPdf(RAPPORT)
      expect(pdf.size).toBeGreaterThan(2000)
      const textePdf = Buffer.from(await blobVersBuffer(pdf)).toString('latin1')
      expect(textePdf).toContain('/Image')

      const word = await rendreRapportIAWord(RAPPORT)
      const zip = await JSZip.loadAsync(await blobVersBuffer(word))
      const medias = Object.keys(zip.files).filter(f => f.startsWith('word/media/'))
      expect(medias.length).toBeGreaterThan(0)
      const entetes = await Promise.all(
        Object.keys(zip.files)
          .filter(f => /^word\/header\d*\.xml$/.test(f))
          .map(f => zip.file(f)!.async('string')),
      )
      expect(entetes.join('\n')).toContain('drawing')
      const docXml = await zip.file('word/document.xml')!.async('string')
      expect(docXml).toContain('Rédigé avec AERORISQ IA')
      const piedsXml = await Promise.all(
        Object.keys(zip.files)
          .filter(f => /^word\/footer\d*\.xml$/.test(f))
          .map(f => zip.file(f)!.async('string')),
      )
      expect(piedsXml.join('\n')).toContain('drawing')
      expect(piedsXml.join('\n')).toContain('Propulsé par AERORISQ IA')
    } finally {
      ;(global as any).fetch = originalFetch
      reinitialiserCacheLogoAnacim()
    }
  })
})
