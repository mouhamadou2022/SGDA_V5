// lib/__tests__/checklistTemporalite.test.ts
// Lot 2 — Intégration de la temporalité réglementaire dans les checklists :
// index document → fenêtres, résolution des références de checklist (versions
// applicables, échéances, alternatives) et annotation sans mutation des
// templates. Scénarios génériques (aucun numéro d'amendement codé en dur).

import { createStore } from 'zustand/vanilla'
import type { StateCreator } from 'zustand'
import type { KitDocument } from '../store'
import type { DomaineChecklist } from '../store/checklistSlice'
import {
  createMasterChecklistsSlice,
  type MasterChecklistSlice,
} from '../store/masterChecklistsSlice'
import { viderCacheChunks } from '../ia/knowledge/chunking'
import {
  analyserReferenceReglementaire,
  annoterChecklistTemporalite,
  annoterItemTemporal,
  construireIndexTemporalChecklist,
  resoudreTemporaliteReference,
} from '../checklistTemporalite'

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
    domaines: ['OPS', 'PHY'],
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
  'CHAPITRE 3. CARACTÉRISTIQUES PHYSIQUES',
  '3.12.8 Un paragraphe stable.',
  '3.12.9 Jusqu’au 20 novembre 2030, l’emplacement doit respecter la règle historique.',
  'Suite de la version historique.',
  '3.12.9 À compter du 21 novembre 2030, l’emplacement doit respecter la règle nouvelle.',
  'Suite de la version nouvelle.',
  'CHAPITRE 4. LIMITATION ET SUPPRESSION DES OBSTACLES',
  '(Applicable jusqu’au 20 novembre 2030)',
  '4.1 Surfaces de limitation d’objets',
  '4.1.1 Une surface est établie.',
  '4.2.3 La présence de nouveaux objets n’est pas autorisée.',
  '4.2.4 La présence d’un nouvel objet n’est pas autorisée.',
  '4.3.1 Une autre disposition historique.',
  'CHAPITRE 4 BIS. LIMITATION ET SUPPRESSION DES OBSTACLES',
  '(Applicable à compter du 21 novembre 2030)',
  '4.1 Surfaces de limitation d’objets',
  '4.1.1 Une surface est établie.',
  '4.2.3 Une nouvelle rédaction du paragraphe.',
  '4.2.4 Une autre rédaction.',
  '4.3.1 Une autre disposition nouvelle.',
  'CHAPITRE 5. MARQUES',
  '5.2.1.7 Jusqu’au 30 juin 2026, une marque historique est apposée.',
  'Suite de la marque historique.',
  '5.2.10.5 Jusqu’au 26 novembre 2026, les dimensions historiques s’appliquent.',
  'Suite des dimensions historiques.',
  '5.2.10.6 À compter du 26 novembre 2026, les dimensions nouvelles s’appliquent.',
  'Suite des dimensions nouvelles.',
  '19.A. Méthode ACN-PCN',
  '(Applicable jusqu’au 27 novembre 2024)',
  '19.1 Description de la méthode A',
  '19.B. Méthode alternative',
  '(Applicable à compter du 28 novembre 2024)',
  '19.1 Description de la méthode B',
  'CHAPITRE 9. SERVICES',
  '9.7 Assistance en escale',
  '(Applicable à compter du 26 novembre 2026)',
  '9.7.1 L’Autorité évalue l’assistance en escale.',
  '9.8 Utilisation des véhicules',
  '9.8.1 Les véhicules sont autorisés.',
].join('\n')

const TEXTE_VOL2 = [
  'CHAPITRE 2. HÉLISTATIONS',
  '(Applicable jusqu’au 31 décembre 2028)',
  '2.1 Domaine d’application',
  'CHAPITRE 3. HÉLISTATIONS — SUITE',
  '(Applicable jusqu’au 31 décembre 2028)',
  '3.1 Exigences générales',
].join('\n')

const TEXTE_RAS19 = [
  'APPENDICE 2. MÉTHODE DE CALCUL',
  '(Applicable jusqu’au 31 décembre 2027)',
  '4.1 Description générale',
  '4.1.1 Le calcul suit la méthode.',
].join('\n')

const TEXTE_DOC9137 = [
  'CHAPITRE 10. PROCÉDURES DE CIRCULATION',
  '(Applicable jusqu’au 30 juin 2029)',
  '10.5.2.1 Une procédure est décrite.',
].join('\n')

const TEXTE_PANS = [
  'SUPPLÉMENT C. MÉTHODE',
  '(Applicable jusqu’au 31 décembre 2027)',
  '6. Dispositions particulières',
  '6.1.1 La procédure est décrite.',
].join('\n')

function documentsSynthetiques(): KitDocument[] {
  return [
    makeDoc({ id: 'ras14-vol1', nom: 'RAS 14 Vol I', reference_base: 'RAS 14, Vol. I', contenu_complet: TEXTE_RAS14 }),
    makeDoc({ id: 'ras14-vol2', nom: 'RAS 14 Vol II', reference_base: 'RAS 14, Vol. II', contenu_complet: TEXTE_VOL2 }),
    makeDoc({ id: 'ras19', nom: 'RAS 19', reference_base: 'RAS 19', type_document_oaci: 'RAS-19', contenu_complet: TEXTE_RAS19 }),
    makeDoc({ id: 'doc9137', nom: 'Doc 9137 Partie 8', reference_base: 'Doc 9137, Partie 8', type_document_oaci: undefined, contenu_complet: TEXTE_DOC9137 }),
    makeDoc({ id: 'pans-aga', nom: 'PANS AGA', reference_base: 'PANS AGA', type_document_oaci: undefined, contenu_complet: TEXTE_PANS }),
  ]
}

function indexSynthetique() {
  return construireIndexTemporalChecklist(documentsSynthetiques())
}

describe('index temporel des checklists', () => {
  afterEach(() => viderCacheChunks())

  test('extrait les fenêtres de chapitre, clause, annexe et supplément', () => {
    const index = indexSynthetique()
    expect(index.documents).toEqual(expect.arrayContaining([
      'ras:14:vol1', 'ras:14:vol2', 'ras:19', 'doc:9137:part8', 'pans:aga',
    ]))
    const ids = index.entrees.filter(e => e.document === 'ras:14:vol1').map(e => e.identifiant)
    expect(ids).toEqual(expect.arrayContaining([
      '4', '4 BIS', '3.12.9', '5.2.10.5', '5.2.10.6', '19.A', '19.B', '9.7', '5.2.1.7',
    ]))
  })
})

describe('résolution des références de checklist', () => {
  afterEach(() => viderCacheChunks())

  test('choisit la version de chapitre applicable à la date de la surveillance', () => {
    const index = indexSynthetique()
    const avant = resoudreTemporaliteReference('RAS 14 Volume I § 4.2.3', index, '2026-12-29')
    expect(avant?.statut_temporal).toBe('en_vigueur')
    expect(avant?.applicable_au).toBe('2030-11-20')
    expect(avant?.identifiant_temporel).toBe('4.2.3')

    const apres = resoudreTemporaliteReference('RAS 14 Volume I § 4.2.3', index, '2031-01-15')
    expect(apres?.statut_temporal).toBe('en_vigueur')
    expect(apres?.applicable_du).toBe('2030-11-21')
    expect(apres?.applicable_au).toBeUndefined()
  })

  test('signale l’échéance proche et la version suivante', () => {
    const index = indexSynthetique()
    const proche = resoudreTemporaliteReference('RAS 14 Volume I § 4.3.1', index, '2030-08-01')
    expect(proche?.statut_temporal).toBe('en_vigueur')
    expect(proche?.alerte_temporalite).toBe('echeance_proche')
    expect(proche?.jours_avant_echeance).toBe(111)
    expect(proche?.message_temporalite).toContain('Échéance proche')
    expect(proche?.message_temporalite).toContain('20 novembre 2030')

    const lointain = resoudreTemporaliteReference('RAS 14 Volume I § 4.3.1', index, '2026-12-29')
    expect(lointain?.alerte_temporalite).toBe('aucune')
    expect(lointain?.jours_avant_echeance).toBe(1422)
  })

  test('bascule 4 → 4 BIS et propose la version alternative', () => {
    const index = indexSynthetique()
    const perimee = resoudreTemporaliteReference('RAS 14 I Chapitre 4', index, '2031-01-15')
    expect(perimee?.statut_temporal).toBe('perimee')
    expect(perimee?.alerte_temporalite).toBe('version_alternative')
    expect(perimee?.reference_alternative).toBe('Chapitre 4 BIS')
    expect(perimee?.message_temporalite).toContain('version applicable : Chapitre 4 BIS')

    const aVenir = resoudreTemporaliteReference('RAS 14 I Chapitre 4 BIS', index, '2026-12-29')
    expect(aVenir?.statut_temporal).toBe('a_venir')
    expect(aVenir?.alerte_temporalite).toBe('version_alternative')
    expect(aVenir?.reference_alternative).toBe('Chapitre 4')
  })

  test('gère deux fenêtres successives du même identifiant (clause de paragraphe)', () => {
    const index = indexSynthetique()
    const hist = resoudreTemporaliteReference('RAS 14 Volume I § 3.12.9', index, '2026-12-29')
    expect(hist?.statut_temporal).toBe('en_vigueur')
    expect(hist?.applicable_au).toBe('2030-11-20')
    expect(hist?.applicable_du).toBeUndefined()

    const proche = resoudreTemporaliteReference('RAS 14 Volume I § 3.12.9', index, '2030-08-01')
    expect(proche?.alerte_temporalite).toBe('echeance_proche')
    expect(proche?.reference_alternative).toContain('3.12.9')
    expect(proche?.reference_alternative).toContain('21 novembre 2030')

    const nouv = resoudreTemporaliteReference('RAS 14 Volume I § 3.12.9', index, '2031-01-15')
    expect(nouv?.statut_temporal).toBe('en_vigueur')
    expect(nouv?.applicable_du).toBe('2030-11-21')
    expect(nouv?.applicable_au).toBeUndefined()
  })

  test('signale les dispositions périmées / à venir et leur alternative', () => {
    const index = indexSynthetique()
    const ancienne = resoudreTemporaliteReference('RAS 14 Volume I § 5.2.10.5', index, '2026-12-29')
    expect(ancienne?.statut_temporal).toBe('perimee')
    expect(ancienne?.alerte_temporalite).toBe('version_alternative')
    expect(ancienne?.reference_alternative).toBe('§ 5.2.10.6')

    const nouvelleEnAvance = resoudreTemporaliteReference('RAS 14 Volume I § 5.2.10.6', index, '2024-01-01')
    expect(nouvelleEnAvance?.statut_temporal).toBe('a_venir')
    expect(nouvelleEnAvance?.reference_alternative).toBe('§ 5.2.10.5')

    const neuf = resoudreTemporaliteReference('RAS 14 Volume I § 9.7', index, '2024-01-01')
    expect(neuf?.statut_temporal).toBe('a_venir')
    expect(neuf?.alerte_temporalite).toBe('non_applicable')
    expect(neuf?.message_temporalite).toContain('non applicable')

    const neufApplicable = resoudreTemporaliteReference('RAS 14 Volume I § 9.7.5', index, '2026-12-29')
    expect(neufApplicable?.statut_temporal).toBe('en_vigueur')
    expect(neufApplicable?.applicable_du).toBe('2026-11-26')
  })

  test('gère les appendices 19.A / 19.B et leurs qualificatifs', () => {
    const index = indexSynthetique()
    const a = resoudreTemporaliteReference('RAS 14 I § 19.A', index, '2026-12-29')
    expect(a?.statut_temporal).toBe('perimee')
    expect(a?.reference_alternative).toBe('§ 19.B')

    const b = resoudreTemporaliteReference('RAS 14 I § 19.B', index, '2026-12-29')
    expect(b?.statut_temporal).toBe('en_vigueur')
    expect(b?.applicable_du).toBe('2024-11-28')

    const ras19 = resoudreTemporaliteReference('RAS 19, App 2, 4.1', index, '2026-12-29')
    expect(ras19?.statut_temporal).toBe('en_vigueur')
    expect(ras19?.applicable_au).toBe('2027-12-31')

    const ras19Apres = resoudreTemporaliteReference('RAS 19 Appendice 2 § 4.1', index, '2028-06-01')
    expect(ras19Apres?.statut_temporal).toBe('perimee')
    expect(ras19Apres?.alerte_temporalite).toBe('non_applicable')
  })

  test('tolère les variantes OCR, volumes et listes', () => {
    const index = indexSynthetique()
    const romain = resoudreTemporaliteReference('RAS A14 VOL. 1 §5.2.I.7', index, '2026-01-15')
    expect(romain?.statut_temporal).toBe('en_vigueur')
    expect(romain?.identifiant_temporel).toBe('5.2.1.7')
    expect(romain?.applicable_au).toBe('2026-06-30')

    const vol1 = resoudreTemporaliteReference('RAS 14 Volume I § 4.2.2 à 4.2.3', index, '2026-12-29')
    expect(vol1?.statut_temporal).toBe('en_vigueur')
    expect(['4.2.2', '4.2.3']).toContain(vol1?.identifiant_temporel)

    const liste = resoudreTemporaliteReference('RAS 14 Volume I § 4.2.3, 4.2.4 et 4.2.5', index, '2026-12-29')
    expect(liste?.statut_temporal).toBe('en_vigueur')
    expect(liste?.applicable_au).toBe('2030-11-20')

    const glisse = resoudreTemporaliteReference('RAS 14 Volume IIChapitre 2 et 3', index, '2026-12-29')
    expect(glisse?.statut_temporal).toBe('en_vigueur')
    expect(glisse?.applicable_au).toBe('2028-12-31')
    expect(glisse?.identifiant_temporel).toBe('2')
  })

  test('résout les références multi-documents et les suppléments PANS', () => {
    const index = indexSynthetique()
    const doc = resoudreTemporaliteReference('Doc 9137 part.8 Chapitre 10', index, '2026-12-29')
    expect(doc?.statut_temporal).toBe('en_vigueur')
    expect(doc?.applicable_au).toBe('2029-06-30')

    const multi = resoudreTemporaliteReference('Doc 9137 part.8 Chapitre 10 RAS 14 Volume I § 9.5', index, '2026-12-29')
    expect(multi?.statut_temporal).toBe('en_vigueur')

    const pans = resoudreTemporaliteReference('PANS AGA Supplément C au Chapitre 2 § 6 c)', index, '2026-12-29')
    expect(pans?.statut_temporal).toBe('en_vigueur')
    expect(pans?.applicable_au).toBe('2027-12-31')
  })

  test('retourne null sans fenêtre connue ou sans référence', () => {
    const index = indexSynthetique()
    expect(resoudreTemporaliteReference('RAS 14 Volume I § 99.99', index, '2026-12-29')).toBeNull()
    expect(resoudreTemporaliteReference('RAS 14 Volume I § 3.12.8', index, '2026-12-29')).toBeNull()
    expect(resoudreTemporaliteReference('', index, '2030-12-01')).toBeNull()
    expect(resoudreTemporaliteReference('RAS 14 Volume I § 4.2.3', { entrees: [], documents: [] }, '2030-12-01')).toBeNull()
  })
})

describe('annotation des checklists', () => {
  afterEach(() => viderCacheChunks())

  const template = [
    {
      id: 'dom-phy',
      nom: 'PHY',
      description: '',
      items: [
        { id: 'item-sans-ref', numero: '1', point_verification: 'Sans référence', reference_reglementaire: '' },
        { id: 'item-4', numero: '2', point_verification: 'Obstacles', reference_reglementaire: 'RAS 14 Volume I § 4.2.3' },
      ],
      sousDomaines: [
        {
          id: 'sd-1',
          nom: 'Marques',
          items: [
            { id: 'item-59105', numero: '3', point_verification: 'Dimensions', reference_reglementaire: 'RAS 14 Volume I § 5.2.10.5' },
          ],
          sousSousDomaines: [
            {
              id: 'ssd-1',
              nom: 'Assistance',
              ordre: 1,
              items: [
                { id: 'item-97', numero: '4', point_verification: 'Assistance', reference_reglementaire: 'RAS 14 Volume I § 9.7.5' },
              ],
            },
          ],
        },
      ],
    },
  ] as unknown as DomaineChecklist[]

  test('annote une copie sans muter le template maître', () => {
    const index = indexSynthetique()
    const avant = JSON.stringify(template)
    const annotee = annoterChecklistTemporalite(template, index, '2026-12-29')

    expect(JSON.stringify(template)).toBe(avant)
    expect(annoterItemTemporal({ reference_reglementaire: 'RAS 14 Volume I § 4.2.3', id: 'x' }, index, '2026-12-29'))
      .toEqual(expect.objectContaining({ id: 'x', applicable_au: '2030-11-20', statut_temporal: 'en_vigueur' }))

    const itemSansRef = annotee[0]!.items![0] as any
    expect(itemSansRef.statut_temporal).toBeUndefined()
    expect(itemSansRef.applicable_du).toBeUndefined()
    expect(itemSansRef.alerte_temporalite).toBeUndefined()

    const item4 = annotee[0]!.items![1] as any
    expect(item4.statut_temporal).toBe('en_vigueur')
    expect(item4.applicable_au).toBe('2030-11-20')
    expect(item4.date_reference_temporalite).toBe('2026-12-29')

    const item59105 = annotee[0]!.sousDomaines![0]!.items![0] as any
    expect(item59105.statut_temporal).toBe('perimee')
    expect(item59105.alerte_temporalite).toBe('version_alternative')
    expect(item59105.reference_alternative).toBe('§ 5.2.10.6')

    const item97 = annotee[0]!.sousDomaines![0]!.sousSousDomaines![0]!.items![0] as any
    expect(item97.statut_temporal).toBe('en_vigueur')
    expect(item97.applicable_du).toBe('2026-11-26')
  })

  test('efface les anciennes annotations lors d’une ré-annotation', () => {
    const index = indexSynthetique()
    const dejaAnnute = {
      id: 'x',
      reference_reglementaire: 'RAS 14 Volume I § 4.2.3',
      statut_temporal: 'perimee',
      alerte_temporalite: 'version_alternative',
      reference_alternative: 'Chapitre 4 BIS',
      jours_avant_echeance: 2,
    }
    const repris = annoterItemTemporal(dejaAnnute, index, '2031-01-15')
    expect(repris.statut_temporal).toBe('en_vigueur')
    expect((repris as any).alerte_temporalite).toBe('aucune')
    expect((repris as any).reference_alternative).toBeUndefined()
    expect((repris as any).applicable_du).toBe('2030-11-21')
  })
})

describe('intégration dans resoudreChecklist', () => {
  afterEach(() => viderCacheChunks())

  function makeStore() {
    return createStore<MasterChecklistSlice>()(
      createMasterChecklistsSlice as unknown as StateCreator<MasterChecklistSlice, [], [], MasterChecklistSlice>,
    )
  }

  function storeAvecTemplate() {
    const s = makeStore()
    s.getState().setMasterChecklist('QSC_QSC_CERT', [
      {
        nom: 'PHY',
        items: [
          { id: 'i1', numero: '1', reference_reglementaire: 'RAS 14 Volume I § 4.2.3', point_verification: 'Obstacles' },
          { id: 'i2', numero: '2', reference_reglementaire: 'RAS 14 Volume I § 5.2.10.5', point_verification: 'Dimensions' },
          { id: 'i3', numero: '3', reference_reglementaire: '', point_verification: 'Sans référence' },
        ],
      },
    ] as never)
    return s
  }

  test('sans date de référence : comportement strictement inchangé', () => {
    const s = storeAvecTemplate()
    const r = s.getState().resoudreChecklist(['PHY'], ['QSC'])
    expect((r?.checklist[0].items?.[0] as any).statut_temporal).toBeUndefined()
  })

  test('avec date : annote les items sans muter le template maître', () => {
    const s = storeAvecTemplate()
    const avant = JSON.stringify(s.getState().masterChecklists)
    const r = s.getState().resoudreChecklist(['PHY'], ['QSC'], undefined, {
      date_reference: '2026-12-29',
      documents_kit: documentsSynthetiques(),
    })
    expect(JSON.stringify(s.getState().masterChecklists)).toBe(avant)

    const items = r!.checklist[0].items as any[]
    expect(items[0].statut_temporal).toBe('en_vigueur')
    expect(items[0].applicable_au).toBe('2030-11-20')
    expect(items[1].statut_temporal).toBe('perimee')
    expect(items[1].alerte_temporalite).toBe('version_alternative')
    expect(items[1].reference_alternative).toBe('§ 5.2.10.6')
    expect(items[2].statut_temporal).toBeUndefined()
  })
})

describe('analyseReferenceReglementaire — localisations', () => {
  test('ne confond pas un mot-clé de localisation avec un identifiant', () => {
    const a = analyserReferenceReglementaire('Doc 9981 Appendice 1 au Chapitre 2, § 3')
    expect(a.localisations).toEqual([
      expect.objectContaining({ type: 'appendice', identifiant: '1' }),
      expect.objectContaining({ type: 'chapitre', identifiant: '2' }),
      expect.objectContaining({ type: 'paragraphe', identifiant: '3' }),
    ])
    const b = analyserReferenceReglementaire('Doc 9981, Partie II, Chapitre 8, § 9.2.1')
    expect(b.localisations.some(l => /chap|sect/i.test(l.identifiant))).toBe(false)
    expect(b.localisations).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: 'chapitre', identifiant: '8' }),
      expect.objectContaining({ type: 'paragraphe', identifiant: '9.2.1' }),
    ]))
  })
})
