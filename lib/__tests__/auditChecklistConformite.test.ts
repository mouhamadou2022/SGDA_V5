// lib/__tests__/auditChecklistConformite.test.ts
// Lot 4 — Audit de conformité des checklists (déterministe, générique).

import type { KitDocument } from '../store'
import type { DomaineChecklist } from '../store/checklistSlice'
import { viderCacheChunks } from '../ia/knowledge/chunking'
import { viderCacheIndexTemporalChecklist } from '../checklistTemporalite'
import {
  DOMAINES_FAMILLE_IT,
  DOMAINES_FAMILLE_SOP,
  POIDS_GRAVITE,
  appliquerPropositionsChecklist,
  auditerChecklists,
  collecterItemsChecklist,
  detecterSousDomaines,
  incrementerVersionTemplate,
  remplacerDispositionDansReference,
} from '../auditChecklistConformite'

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
  'CHAPITRE 7. NOUVEAUTES',
  '(Applicable à compter du 2 janvier 2030)',
  '7.1 Nouvelle exigence sans version antérieure.',
].join('\n')

const TEXTE_RAS19 = [
  '3.1.1 Exigence SGS stable.',
  '3.1.2 Autre exigence stable.',
].join('\n')

function documentsSynthetiques(): KitDocument[] {
  return [
    makeDoc({ id: 'ras14-vol1', nom: 'RAS 14 Vol I', reference_base: 'RAS 14, Vol. I', contenu_complet: TEXTE_RAS14, domaines: ['OPS', 'PHY'] }),
    makeDoc({
      id: 'ras19',
      nom: 'RAS 19',
      reference_base: 'RAS 19',
      type_document_oaci: 'RAS-19',
      contenu_complet: TEXTE_RAS19,
      domaines: ['SGS'],
    }),
  ]
}

const QUESTION_LONGUE = 'Vérifier que les dimensions déclarées correspondent aux données publiées et consigner les preuves.'

function item(id: string, numero: string, reference: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    surveillance_id: '',
    type_checklist: 'standard',
    categorie: '',
    reference_ras14: '',
    description: '',
    directive_preuve: '',
    domaine: '',
    ordre: 0,
    last_modified: '',
    modified_by: '',
    numero,
    point_verification: QUESTION_LONGUE,
    reference_reglementaire: reference,
    directive_sa: 'Satisfaisant : toutes les exigences sont respectées.',
    directive_ns: 'Non satisfaisant : au moins une exigence n’est pas respectée.',
    ...extra,
  }
}

function templateAvec(items: ReturnType<typeof item>[], domaine = 'OPS'): DomaineChecklist[] {
  return [
    {
      id: 'dom-1',
      nom: domaine,
      description: '',
      items,
      sousDomaines: [],
      isExpanded: true,
      progression: 0,
      ordre: 0,
    },
  ] as unknown as DomaineChecklist[]
}

describe('audit de conformité des checklists', () => {
  afterEach(() => {
    viderCacheChunks()
    viderCacheIndexTemporalChecklist()
  })

  test('propose le remplacement d’une référence périmée par sa version applicable', () => {
    const docs = documentsSynthetiques()
    const templates = {
      QSC_TEST: templateAvec([
        item('i1', '1', 'RAS 14 Volume I § 5.2.10.5'),
      ]),
    }
    const avant = JSON.stringify(templates)
    const audit = auditerChecklists(docs, templates, { date_reference: '2026-12-29' })

    expect(JSON.stringify(templates)).toBe(avant) // aucune mutation

    const prop = audit.propositions.find(p => p.templateId === 'QSC_TEST' && p.typeConstat === 'reference_perimee')
    expect(prop).toBeDefined()
    expect(prop!.type).toBe('remplacer_reference')
    expect(prop!.gravite).toBe('critique')
    expect(prop!.champ).toBe('reference_reglementaire')
    expect(prop!.avant).toBe('RAS 14 Volume I § 5.2.10.5')
    expect(prop!.apres).toContain('5.2.10.6')
    expect(prop!.apres).not.toContain('5.2.10.5')
    expect(prop!.source.document).toBe('ras:14:vol1')
    expect(prop!.source.date_fin).toBeTruthy()
    expect(prop!.origine).toBe('regle')
    expect(prop!.id).toMatch(/^prop_[0-9a-f]{16}$/)
    expect(prop!.empreinte).toMatch(/^[0-9a-f]{16}$/)

    // Stabilité des identifiants d'un audit à l'autre
    const audit2 = auditerChecklists(docs, templates, { date_reference: '2026-12-29' })
    const prop2 = audit2.propositions.find(p => p.id === prop!.id)
    expect(prop2).toBeDefined()
    expect(prop2!.empreinte).toBe(prop!.empreinte)
  })

  test('propose de revenir à la version applicable quand la référence cite une disposition à venir', () => {
    const docs = documentsSynthetiques()
    const templates = {
      QSC_AVENIR: templateAvec([
        item('i1', '1', 'RAS 14, Vol. I, Chapitre 4 BIS'),
      ]),
    }
    const audit = auditerChecklists(docs, templates, { date_reference: '2026-12-29' })
    const prop = audit.propositions.find(p => p.typeConstat === 'reference_a_venir')
    expect(prop).toBeDefined()
    expect(prop!.gravite).toBe('haute')
    expect(prop!.apres).toContain('Chapitre 4')
    expect(prop!.apres).not.toContain('4 BIS')
    expect(prop!.source.date_debut).toBe('2030-11-21')
  })

  test('signale une référence à venir sans version antérieure comme non applicable', () => {
    const docs = documentsSynthetiques()
    const templates = {
      QSC_NOUVEAU: templateAvec([
        item('i1', '1', 'RAS 14 Volume I § 7.1'),
      ]),
    }
    const audit = auditerChecklists(docs, templates, { date_reference: '2026-12-29' })
    const constat = audit.constats.find(c => c.type === 'reference_non_applicable')
    expect(constat).toBeDefined()
    expect(constat!.gravite).toBe('haute')
    expect(constat!.detail).toMatch(/applicable/i)
    expect(audit.propositions.some(p => p.typeConstat === 'reference_non_applicable')).toBe(false)
  })

  test('signale une échéance proche sans proposer de bascule prématurée', () => {
    const docs = documentsSynthetiques()
    const templates = {
      QSC_ECHEANCE: templateAvec([
        item('i1', '1', 'RAS 14 Volume I § 4.2.3'),
      ]),
    }
    const audit = auditerChecklists(docs, templates, { date_reference: '2030-08-01' })
    const constat = audit.constats.find(c => c.type === 'echeance_proche')
    expect(constat).toBeDefined()
    expect(constat!.gravite).toBe('moyenne')
    expect(audit.propositions.some(p => p.templateId === 'QSC_ECHEANCE')).toBe(false)
  })

  test('distingue disposition stable, disposition introuvable et document absent', () => {
    const docs = documentsSynthetiques()
    const templates = {
      QSC_COHERENCE: templateAvec(
        [
          item('i1', '1', 'RAS 19 § 3.1.1'),
          item('i2', '2', 'RAS 19 § 99.99'),
          item('i3', '3', 'RAS 14 Volume I § 3.1.1'),
        ],
        'SGS',
      ),
    }
    const audit = auditerChecklists(docs, templates, { date_reference: '2026-12-29' })
    // RAS 19 § 3.1.1 : présent dans le texte, sans fenêtre → stable, aucun constat
    const constatsI1 = [...audit.constats, ...audit.propositions].filter(x => x.itemId === 'i1')
    expect(constatsI1.filter(x => x.type === 'reference_introuvable' || x.type === 'reference_non_normalisee')).toHaveLength(0)
    // § 99.99 introuvable dans le texte
    const introuvable = audit.constats.find(c => c.itemId === 'i2' && c.type === 'reference_introuvable')
    expect(introuvable).toBeDefined()
    expect(introuvable!.gravite).toBe('haute')
    // Le document RAS 19 est dans le Kit mais la disposition 3.1.1 n'y figure pas pour RAS 14
    const absent = audit.constats.find(c => c.itemId === 'i3' && c.type === 'reference_introuvable')
    expect(absent).toBeDefined()
  })

  test('signale un document cité absent du Kit', () => {
    const docs = [documentsSynthetiques()[0]] // RAS 19 absent
    const templates = {
      SGS_TEST: templateAvec([item('i1', '1', 'RAS 19 § 3.1.1')], 'SGS'),
    }
    const audit = auditerChecklists(docs, templates, { date_reference: '2026-12-29' })
    expect(audit.constats.some(c => c.type === 'reference_document_absent')).toBe(true)
    expect(audit.constats.some(c => c.type === 'couverture_documentaire' && c.source.domaine === 'SGS')).toBe(true)
  })

  test('détecte référence absente, question vide/vague/doublon et directives incomplètes', () => {
    const docs = documentsSynthetiques()
    const templates = {
      QSC_QUALITE: templateAvec([
        item('i1', '1', '', { point_verification: '', directive_sa: '', directive_ns: '' }),
        item('i2', '2', 'RAS 19 § 3.1.1', { point_verification: 'Vérifier les marques.', directive_sa: 'Respecté.', directive_ns: 'Non respecté.' }),
        item('i3', '3', 'RAS 19 § 3.1.2', { point_verification: 'Vérifier les marques.', directive_sa: 'Respecté.', directive_ns: 'Respecté.' }),
        item('i4', '4', 'RAS 19 § 3.1.1', { directive_sa: 'Satisfaisant.', directive_ns: '' }),
      ], 'SGS'),
    }
    const audit = auditerChecklists(docs, templates, { date_reference: '2026-12-29' })

    expect(audit.constats.some(c => c.itemId === 'i1' && c.type === 'reference_absente')).toBe(true)
    // Template où certaines directives existent : i1 est compté dans le constat agrégé
    expect(audit.constats.some(c => c.type === 'directives_manquantes' && /1 item/.test(c.titre))).toBe(true)

    const qVide = audit.propositions.find(p => p.itemId === 'i1' && p.typeConstat === 'question_vide')
    expect(qVide).toBeDefined()
    expect(qVide!.gravite).toBe('haute')

    const qVague = audit.propositions.find(p => p.itemId === 'i2' && p.typeConstat === 'question_vague')
    expect(qVague).toBeDefined()
    expect(qVague!.apres).toContain('Vérifier les marques')

    const doublon = audit.constats.find(c => c.itemId === 'i3' && c.type === 'question_doublon')
    expect(doublon).toBeDefined()
    expect(doublon!.detail).toContain('item 2')

    const dirIncomplete = audit.propositions.find(p => p.itemId === 'i4' && p.typeConstat === 'directive_incomplete')
    expect(dirIncomplete).toBeDefined()
    expect(dirIncomplete!.champ).toBe('directive_ns')
    expect(dirIncomplete!.apres.length).toBeGreaterThan(20)

    const dirIdentique = audit.propositions.find(p => p.itemId === 'i3' && p.typeConstat === 'directive_identique')
    expect(dirIdentique).toBeDefined()
    expect(dirIdentique!.champ).toBe('directive_ns')
    expect(dirIdentique!.apres).not.toBe(dirIdentique!.avant)
  })

  test('agrège les directives absentes d’un template entier en un seul constat', () => {
    const docs = documentsSynthetiques()
    const templates = {
      IT_SANS_DIRECTIVES: templateAvec([
        item('i1', '1', 'RAS 19 § 3.1.1', { directive_sa: '', directive_ns: '' }),
        item('i2', '2', 'RAS 19 § 3.1.2', { directive_sa: '', directive_ns: '' }),
      ], 'SGS'),
    }
    const audit = auditerChecklists(docs, templates, { date_reference: '2026-12-29' })
    const agr = audit.constats.filter(c => c.type === 'directives_manquantes')
    expect(agr).toHaveLength(1)
    expect(agr[0].titre).toContain('2 items')
    expect(audit.propositions.some(p => p.type === 'completer_directive')).toBe(false)
  })

  test('score, synthèse par template et gravité sont cohérents', () => {
    const docs = documentsSynthetiques()
    const templates = {
      BON: templateAvec([item('i1', '1', 'RAS 19 § 3.1.1')], 'SGS'),
      MAUVAIS: templateAvec([item('i2', '2', 'RAS 14 Volume I § 5.2.10.5', { point_verification: '' })], 'SGS'),
    }
    const audit = auditerChecklists(docs, templates, { date_reference: '2026-12-29' })
    expect(audit.templatesAnalyses).toBe(2)
    expect(audit.totalItems).toBe(2)
    expect(audit.parTemplate.find(t => t.templateId === 'BON')!.score).toBe(100)
    const mauvais = audit.parTemplate.find(t => t.templateId === 'MAUVAIS')!
    expect(mauvais.score).toBeLessThan(100)
    expect(mauvais.parGravite.critique).toBe(1)
    expect(mauvais.parGravite.haute).toBe(1)
    expect(audit.parGravite.critique).toBe(1)
    expect(audit.parGravite.haute).toBe(1)
    expect(audit.parType.reference_perimee).toBe(1)
    expect(audit.parType.question_vide).toBe(1)
    expect(audit.scoreGlobal).toBe(Math.round((100 + mauvais.score) / 2))
  })

  test('applique les modifications sur une copie sans muter le template', () => {
    const docs = documentsSynthetiques()
    const templates = {
      QSC_APPLI: templateAvec([item('i1', '1', 'RAS 14 Volume I § 5.2.10.5')]),
    }
    const audit = auditerChecklists(docs, templates, { date_reference: '2026-12-29' })
    const prop = audit.propositions.find(p => p.typeConstat === 'reference_perimee')!
    const source = templates.QSC_APPLI
    const avant = JSON.stringify(source)

    const res = appliquerPropositionsChecklist(source, [{
      propositionId: prop.id,
      empreinte: prop.empreinte,
      templateId: prop.templateId,
      itemId: prop.itemId,
      champ: prop.champ,
      avant: prop.avant,
      apres: prop.apres,
      type: prop.type,
    }])

    expect(JSON.stringify(source)).toBe(avant)
    expect(res.appliquees).toBe(1)
    expect(res.ignorees).toHaveLength(0)
    expect(JSON.stringify(res.hierarchie)).toContain('5.2.10.6')
    expect(JSON.stringify(res.hierarchie)).not.toContain('5.2.10.5')
  })

  test('ignore proprement une modification devenue obsolète depuis l’audit', () => {
    const templates = {
      QSC_MODIF: templateAvec([item('i1', '1', 'RAS 19 § 3.1.1')]),
    }
    const res = appliquerPropositionsChecklist(templates.QSC_MODIF, [{
      propositionId: 'p1',
      templateId: 'QSC_MODIF',
      itemId: 'i1',
      champ: 'point_verification',
      avant: 'Ancienne question',
      apres: 'Nouvelle question',
    }])
    expect(res.appliquees).toBe(0)
    expect(res.ignorees[0].raison).toBe('valeur_modifiee_depuis_audit')
  })

  test('remplace correctement les identifiants et incrémente les versions', () => {
    expect(remplacerDispositionDansReference('RAS 14, Vol. I, § 5.2.10.5 à 5.2.10.6', '5.2.10.5', '5.2.10.6'))
      .toBe('RAS 14, Vol. I, § 5.2.10.6 à 5.2.10.6')
    expect(remplacerDispositionDansReference('RAS 14, Vol. I, § 19.A', '19.A', '19.B'))
      .toBe('RAS 14, Vol. I, § 19.B')
    expect(remplacerDispositionDansReference('RAS 14, Vol. I, § 19.1', '19.A', '19.B')).toBeNull()
    expect(incrementerVersionTemplate('1.0')).toBe('1.1')
    expect(incrementerVersionTemplate('2026.1')).toBe('2026.2')
    expect(incrementerVersionTemplate('v3')).toBe('v4')
    expect(incrementerVersionTemplate('')).toBe('audit.1')
  })

  test('correspondance documentaire : partie, volume et alias PANS', () => {
    const docs: KitDocument[] = [
      makeDoc({
        id: 'pans-aerodromes',
        nom: 'PANS-Aérodromes',
        reference_base: 'Doc 9981, Partie II',
        contenu_complet: [
          'PARTIE II - GESTION OPÉRATIONNELLE DES AÉRODROMES',
          'CHAPITRE 1. CERTIFICATION',
          '1.2.1 Certificat d’aérodrome.',
          'CHAPITRE 9. SGS',
          '9.2.1 Programme de sécurité.',
        ].join('\n'),
        domaines: ['AGA'],
      }),
    ]
    const templates = {
      PANS_TEST: templateAvec(
        [
          item('i1', '1', 'Doc 9981, Partie II, Chapitre 1, § 1.2.1'),
          item('i2', '2', 'PANS AGA § 9.2.1'),
        ],
        'AGA',
      ),
    }
    const audit = auditerChecklists(docs, templates, { date_reference: '2026-12-29' })
    expect(audit.constats.some(c => c.type === 'reference_document_absent')).toBe(false)
    expect(audit.constats.some(c => c.type === 'reference_introuvable')).toBe(false)
    expect(audit.constats.some(c => c.type === 'reference_non_normalisee')).toBe(false)
  })

  test('normalise le score par le nombre d’items (les grands templates ne tombent pas à 0)', () => {
    const docs = documentsSynthetiques()
    const items = Array.from({ length: 40 }, (_, i) =>
      item(`i${i}`, String(i + 1), '', {
        point_verification: `Vérifier le dispositif numéro ${i + 1} et consigner les preuves associées.`,
      }),
    )
    const templates = { GRAND: templateAvec(items, 'SGS') }
    const audit = auditerChecklists(docs, templates, { date_reference: '2026-12-29' })
    const synthese = audit.parTemplate.find(t => t.templateId === 'GRAND')!
    const deduction =
      synthese.parGravite.critique * POIDS_GRAVITE.critique
      + synthese.parGravite.haute * POIDS_GRAVITE.haute
      + synthese.parGravite.moyenne * POIDS_GRAVITE.moyenne
      + synthese.parGravite.basse * POIDS_GRAVITE.basse
    expect(synthese.nbItems).toBe(40)
    expect(synthese.score).toBe(
      Math.max(0, Math.min(100, Math.round(100 - (deduction / synthese.nbItems) * 15))),
    )
    expect(synthese.score).toBeGreaterThan(0)
  })

  test('reste silencieux sans template ni document', () => {
    const audit = auditerChecklists([], {}, { date_reference: '2026-12-29' })
    expect(audit.templatesAnalyses).toBe(0)
    expect(audit.scoreGlobal).toBe(100)
    expect(audit.propositions).toEqual([])
    expect(audit.constats).toEqual([])
    expect(audit.dateReference).toBe('2026-12-29')
  })

  test('détecte les sous-domaines structurels, les rattache et les exclut de l’audit', () => {
    const hierarchie = templateAvec([
      item('h1', 'IT1', '', { point_verification: 'Piste', directive_sa: '', directive_ns: '' }),
      item('h2', 'IT1.1', '', { point_verification: 'Bande de piste', directive_sa: '', directive_ns: '' }),
      item('i1', 'IT1.1.1', 'RAS 19 § 3.1.1'),
      item('i2', 'IT1.2', 'RAS 19 § 3.1.2'),
    ], 'PHY')

    const headers = detecterSousDomaines(hierarchie)
    // Deux niveaux acceptés : IT1 → IT1.1 → questions IT1.1.1 / IT1.2.
    expect([...headers.values()].map(h => h.numero).sort()).toEqual(['IT1', 'IT1.1'])
    expect(headers.get('h2')?.parentNumero).toBe('IT1')

    const localises = collecterItemsChecklist(hierarchie)
    const entete = localises.find(l => l.item.id === 'h1')
    expect(entete?.estSousDomaine).toBe(true)
    expect(localises.find(l => l.item.id === 'i1')?.sousDomaine).toBe('Bande de piste')
    expect(localises.find(l => l.item.id === 'i2')?.sousDomaine).toBe('Piste')

    const audit = auditerChecklists([], { IT_TEST: hierarchie }, { date_reference: '2026-12-29' })
    // Les en-têtes ne comptent pas comme items et ne génèrent aucun constat.
    expect(audit.totalItems).toBe(2)
    expect(audit.constats.some(c => c.itemId === 'h1' || c.itemId === 'h2')).toBe(false)
    expect(audit.propositions.some(p => p.itemId === 'h1' || p.itemId === 'h2')).toBe(false)
    expect(audit.parTemplate.find(t => t.templateId === 'IT_TEST')?.nbItems).toBe(2)
  })

  test('n’identifie pas une question ordinaire comme sous-domaine', () => {
    const hierarchie = templateAvec([
      item('i1', 'IT1', 'RAS 19 § 3.1.1'),
      item('i2', 'IT1.1', 'RAS 19 § 3.1.2'),
    ], 'PHY')
    const headers = detecterSousDomaines(hierarchie)
    // L'item IT1 porte un énoncé long et interrogatif avec SA/NS : ce n'est pas un en-tête.
    expect(headers.size).toBe(0)
  })

  test('périmètre IT / SOP : OPS et COP exclus de IT, SGS exclu de SOP', () => {
    expect(DOMAINES_FAMILLE_IT).not.toContain('OPS')
    expect(DOMAINES_FAMILLE_IT).not.toContain('COP')
    expect(DOMAINES_FAMILLE_IT).not.toContain('SGS')
    expect(DOMAINES_FAMILLE_SOP).toContain('OPS')
    expect(DOMAINES_FAMILLE_SOP).toContain('COP')
    expect(DOMAINES_FAMILLE_SOP).not.toContain('SGS')

    const items = [item('i1', '1', 'RAS 19 § 3.1.1')]
    const templates = {
      IT_FULL: [
        ...templateAvec(items, 'PHY'),
        ...templateAvec([], 'OPS'),
        ...templateAvec([], 'COP'),
      ],
      SOP_TEST: [
        ...templateAvec([], 'PHY'),
        ...templateAvec([], 'SGS'),
      ],
    }
    const audit = auditerChecklists([], templates, { date_reference: '2026-12-29' })
    const horsIt = audit.constats
      .filter(c => c.templateId === 'IT_FULL' && c.type === 'perimetre_famille')
      .map(c => c.source.domaine)
      .sort()
    expect(horsIt).toEqual(['COP', 'OPS'])
    const horsSop = audit.constats.filter(c => c.templateId === 'SOP_TEST' && c.type === 'perimetre_famille')
    expect(horsSop).toHaveLength(1)
    expect(horsSop[0].source.domaine).toBe('SGS')
  })

  test('couverture des familles IT / SOP agrégée sur tous les templates', () => {
    const items = [item('i1', '1', 'RAS 19 § 3.1.1')]
    const auditPartiel = auditerChecklists([], {
      IT_PARTIEL: templateAvec(items, 'PHY'),
    }, { date_reference: '2026-12-29' })
    const couvertureIt = auditPartiel.constats.find(
      c => c.templateId === 'FAMILLE_IT' && c.type === 'couverture_famille',
    )
    expect(couvertureIt).toBeDefined()
    // Tous les domaines techniques IT sauf PHY (déjà couvert) sont listés.
    const manquantsIt = DOMAINES_FAMILLE_IT.filter(c => c !== 'PHY')
    for (const code of manquantsIt) expect(couvertureIt!.detail).toContain(code)

    // SOP complète : tous les domaines SOP présents → aucun constat de couverture SOP.
    const domainesSop = DOMAINES_FAMILLE_SOP.map(code => ({
      id: `dom-${code}`,
      nom: code,
      description: '',
      items: code === 'PHY' ? items : [],
      sousDomaines: [],
      isExpanded: true,
      progression: 0,
      ordre: 0,
    })) as unknown as DomaineChecklist[]
    const auditComplet = auditerChecklists([], {
      SOP_COMPLET: domainesSop,
      IT_COMPLET: DOMAINES_FAMILLE_IT.map(code => ({
        id: `dom-it-${code}`,
        nom: code,
        description: '',
        items: code === 'PHY' ? items : [],
        sousDomaines: [],
        isExpanded: true,
        progression: 0,
        ordre: 0,
      })) as unknown as DomaineChecklist[],
    }, { date_reference: '2026-12-29' })
    expect(auditComplet.constats.some(c => c.type === 'couverture_famille')).toBe(false)
  })
})
