// lib/__tests__/temporaliteSynthese.test.ts
// Lot 3 — Synthèse des échéances réglementaires et impact sur les templates.
// Scénarios génériques (aucun numéro d'amendement codé en dur).

import type { KitDocument } from '../store'
import type { DomaineChecklist } from '../store/checklistSlice'
import { viderCacheChunks } from '../ia/knowledge/chunking'
import { construireSyntheseTemporalite } from '../temporaliteSynthese'

function makeDoc(overrides: Partial<KitDocument> = {}): KitDocument {
  return {
    id: `doc_${Math.random().toString(36).slice(2, 8)}`,
    nom: 'RAS 14 Vol I',
    reference_base: 'RAS 14, Vol. I',
    type_document: 'reglementation',
    type_document_oaci: 'RAS-14',
    version: '2026.1',
    date_revision: '2026-11-26',
    etat: 'a_jour',
    domaines: ['OPS'],
    extraits: [],
    mots_cles: [],
    accessible_exploitant: false,
    telechargements: 0,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    created_by: 'test',
    fichier_url: '',
    fichier_nom: 'doc.pdf',
    fichier_taille: 0,
    ...overrides,
  }
}

const TEXTE_RAS14 = [
  'CHAPITRE 4. LIMITATION ET SUPPRESSION DES OBSTACLES',
  '(Applicable jusqu’au 20 novembre 2030)',
  '4.1 Surfaces de limitation d’objets',
  '4.1.1 Une surface est établie.',
  '4.2.3 La présence de nouveaux objets n’est pas autorisée.',
  'CHAPITRE 4 BIS. LIMITATION ET SUPPRESSION DES OBSTACLES',
  '(Applicable à compter du 21 novembre 2030)',
  '4.1 Surfaces de limitation d’objets',
  '4.1.1 Une surface est établie.',
  '4.2.3 Une nouvelle rédaction du paragraphe.',
  'CHAPITRE 5. MARQUES',
  '5.2.10.5 Jusqu’au 26 novembre 2026, les dimensions historiques s’appliquent.',
  'Suite des dimensions historiques.',
  '5.2.10.6 À compter du 26 novembre 2026, les dimensions nouvelles s’appliquent.',
  'Suite des dimensions nouvelles.',
].join('\n')

function documentsSynthetiques(): KitDocument[] {
  return [
    makeDoc({ id: 'ras14-vol1', nom: 'RAS 14 Vol I', reference_base: 'RAS 14, Vol. I', contenu_complet: TEXTE_RAS14 }),
  ]
}

const templates: Record<string, DomaineChecklist[]> = {
  TEMPLATE_A: [
    {
      id: 'dom-phy',
      nom: 'PHY',
      description: '',
      items: [
        { id: 'i1', numero: '1', point_verification: 'Obstacles', reference_reglementaire: 'RAS 14 Volume I § 4.2.3' },
        { id: 'i2', numero: '2', point_verification: 'Dimensions', reference_reglementaire: 'RAS 14 Volume I § 5.2.10.5' },
        { id: 'i3', numero: '3', point_verification: 'Sans référence', reference_reglementaire: '' },
      ],
    },
  ] as unknown as DomaineChecklist[],
  TEMPLATE_SANS_TEMPORALITE: [
    {
      id: 'dom-ops',
      nom: 'OPS',
      description: '',
      items: [
        { id: 'j1', numero: '1', point_verification: 'Général', reference_reglementaire: 'RAS 14 Volume I § 99.99' },
      ],
    },
  ] as unknown as DomaineChecklist[],
}

describe('synthèse de temporalité réglementaire', () => {
  afterEach(() => viderCacheChunks())

  test('regroupe les fenêtres adjacentes en bascule avec sortants et entrants', () => {
    const synthese = construireSyntheseTemporalite(documentsSynthetiques(), {
      date_reference: '2026-12-29',
    })

    const bascule = synthese.transitions.find(t => t.type === 'bascule' && t.date === '2030-11-21')
    expect(bascule).toBeDefined()
    expect(bascule!.statut).toBe('a_venir')
    expect(bascule!.dateFinSortante).toBe('2030-11-20')
    expect(bascule!.sortants.principaux.map(p => p.identifiant)).toEqual(expect.arrayContaining(['4']))
    expect(bascule!.sortants.paragraphes).toEqual(expect.arrayContaining(['4.1.1', '4.2.3']))
    expect(bascule!.entrants.principaux.map(p => p.identifiant)).toEqual(expect.arrayContaining(['4 BIS']))
    expect(bascule!.entrants.paragraphes).toEqual(expect.arrayContaining(['4.1.1', '4.2.3']))

    const basculeParagraphe = synthese.transitions.find(t => t.type === 'bascule' && t.date === '2026-11-26')
    expect(basculeParagraphe).toBeDefined()
    expect(basculeParagraphe!.statut).toBe('passee')
    expect(basculeParagraphe!.sortants.paragraphes).toContain('5.2.10.5')
    expect(basculeParagraphe!.entrants.paragraphes).toContain('5.2.10.6')
  })

  test('n’émet pas de bascule pour une fenêtre unique du même jour', () => {
    const texte = [
      'CHAPITRE 2. DISPOSITIONS',
      '(Applicable jusqu’au 31 décembre 2027)',
      '2.1 Exigence.',
    ].join('\n')
    const synthese = construireSyntheseTemporalite(
      [makeDoc({ id: 'doc-fin', contenu_complet: texte })],
      { date_reference: '2026-12-29' },
    )
    expect(synthese.transitions.filter(t => t.type === 'bascule')).toHaveLength(0)
    expect(synthese.transitions.some(t => t.type === 'fin' && t.date === '2027-12-31')).toBe(true)
  })

  test('expose la prochaine échéance et le drapeau d’échéance proche', () => {
    const synthese = construireSyntheseTemporalite(documentsSynthetiques(), {
      date_reference: '2026-12-29',
    })
    expect(synthese.prochaineEcheance?.date).toBe('2030-11-21')
    expect(synthese.prochaineEcheance?.echeanceProche).toBe(false)

    const proche = construireSyntheseTemporalite(documentsSynthetiques(), {
      date_reference: '2030-08-01',
    })
    const transition = proche.transitions.find(t => t.date === '2030-11-21')!
    expect(transition.echeanceProche).toBe(true)
    expect(transition.joursRestants).toBe(112)
  })

  test('mesure l’impact sur les templates sans les muter', () => {
    const avant = JSON.stringify(templates)
    const synthese = construireSyntheseTemporalite(documentsSynthetiques(), {
      date_reference: '2026-12-29',
      templates,
    })
    expect(JSON.stringify(templates)).toBe(avant)

    expect(synthese.templatesAnalyses).toBe(2)
    expect(synthese.templatesImpactes).toHaveLength(1)
    const impact = synthese.templatesImpactes[0]!
    expect(impact.templateId).toBe('TEMPLATE_A')
    expect(impact.totalItems).toBe(3)
    expect(impact.itemsAnnotes).toBe(2)
    expect(impact.itemsEnAlerte).toBe(1)
    expect(impact.alertesParType.version_alternative).toBe(1)
    expect(impact.exemplesAlertes[0]).toEqual(expect.objectContaining({
      itemId: 'i2',
      statut: 'perimee',
      alerte: 'version_alternative',
      referenceAlternative: '§ 5.2.10.6',
    }))
    expect(synthese.totalItemsAnnotes).toBe(2)
    expect(synthese.totalItemsEnAlerte).toBe(1)

    const proche = construireSyntheseTemporalite(documentsSynthetiques(), {
      date_reference: '2030-08-01',
      templates,
    })
    const impactProche = proche.templatesImpactes.find(t => t.templateId === 'TEMPLATE_A')!
    expect(impactProche.alertesParType.echeance_proche).toBe(1)
    expect(proche.alertesParType.echeance_proche).toBe(1)
  })

  test('reste vide et silencieux sans document ni template', () => {
    const synthese = construireSyntheseTemporalite([], { date_reference: '2026-12-29' })
    expect(synthese.documentsConcernes).toBe(0)
    expect(synthese.transitions).toEqual([])
    expect(synthese.prochaineEcheance).toBeUndefined()
    expect(synthese.templatesImpactes).toEqual([])
    expect(synthese.totalItemsEnAlerte).toBe(0)
    expect(synthese.dateReference).toBe('2026-12-29')
  })
})
