// lib/__tests__/usoap.test.ts
// Tests déterministes du module USOAP CMA – AGA : parseur DOCX du référentiel,
// moteur EI (officiel/interne séparés), cockpit PAC, writers d'export et
// intégration additive des permissions/navigation.

import { zipSync, strToU8 } from 'fflate'
import {
  EC_CODES,
  EC_LIBELLES,
  ETAPES_PAC,
  normaliserCodeEc,
} from '@/lib/usoap/constantes'
import { parseReferentielDocx, analyserXmlReferentiel } from '@/lib/usoap/referentiel/parseDocx'
import {
  calculerEiOfficiel,
  calculerEiInterne,
  calculerTousSnapshotsEi,
  variationEi,
  type PqPopulation,
} from '@/lib/usoap/ei/moteur'
import {
  calculerIndicateursPac,
  construireGraphiquesPac,
  ordreEtapeAtteinteMax,
  estPacEnRetard,
  type PacCockpit,
  type DeficienceCockpit,
} from '@/lib/usoap/cockpit/pac'
import {
  construireXlsx,
  construireDocx,
  construirePdf,
  construireZip,
  sha256Bytes,
} from '@/lib/usoap/exports/service'
import { PERMISSIONS } from '@/lib/config'
import { MODULE_CATALOG, libelleModule } from '@/lib/moduleCatalog'
import { CIBLES_CONTRIBUTION, STATUTS_CONTRIBUTION, TYPES_DEMANDE_CONTRIBUTION } from '@/lib/usoap/constantes'
import { exigerAdminUsoap, exigerProducteurUsoap } from '@/lib/usoap/roles'
import { analyserCorpusPreuve, motsClesAnalyse, normaliserTexteAnalyse } from '@/lib/usoap/analyse/service'
import { cleAlerte } from '@/lib/usoap/alertes/service'
import { motsRecherche } from '@/lib/usoap/documents/service'
import datasetOaci from '../../scripts/data/usoap-oaci-aga-reports.json'
import datasetSgs from '../../scripts/data/usoap-sgs-pac-2024.json'

function cellule(texte: string): string {
  const t = texte
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
  return `<w:tc><w:p><w:r><w:t xml:space="preserve">${t}</w:t></w:r></w:p></w:tc>`
}

function ligne(cellules: string[]): string {
  return `<w:tr>${cellules.map(cellule).join('')}</w:tr>`
}

function tableau(lignes: string[][]): string {
  return `<w:tbl>${lignes.map(ligne).join('')}</w:tbl>`
}

function construireDocxReferentiel(): Uint8Array {
  const tableDomaines = tableau([
    ['Domaine', 'Code', 'Nombre de PQ'],
    ['', 'AGA', '2'],
    ['', 'LEG', '23'],
  ])
  const tableAmendements = tableau([
    ['N° de PQ ancien', 'N° de PQ nouveau', "Type d'amendement", 'Description'],
    ['8.001', '8.001', 'Aucune modification', 'Texte inchangé'],
  ])
  const tablePq = tableau([
    ["N° de PQ", 'Question de protocole', "Directives pour l'examen des preuves", 'Référence OACI', 'PPQ', 'EC'],
    ['8.001', 'Question verbatim 8.001 ?', 'Directives verbatim 8.001.', 'Annexe 14', 'Oui', 'EC-6'],
    ['8.941', 'Question verbatim 8.941 ?', 'Directives verbatim 8.941.', 'Annexe 14', 'Non', 'EC-6'],
  ])
  const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${tableDomaines}${tableAmendements}${tablePq}</w:body></w:document>`
  return zipSync({ 'word/document.xml': strToU8(xml) }) as Uint8Array
}

describe('USOAP AGA — terminologie et permissions', () => {
  test('les codes EC canoniques sont acceptés et CAP/CE refusés', () => {
    expect(normaliserCodeEc('EC-6')).toBe('EC-6')
    expect(normaliserCodeEc('ec6')).toBe('EC-6')
    expect(normaliserCodeEc('CE-6')).toBeNull()
    expect(normaliserCodeEc('EC-9')).toBeNull()
    expect(EC_CODES).toEqual(['EC-1', 'EC-2', 'EC-3', 'EC-4', 'EC-5', 'EC-6', 'EC-7', 'EC-8'])
    expect(EC_LIBELLES['EC-6']).toContain('Aérodromes')
  })

  test('contrôles de rôle : validation réservée admin, production admin/inspector', () => {
    const admin = { userId: 'u-admin', role: 'admin' }
    const inspecteur = { userId: 'u-inspecteur', role: 'inspector' }
    const dg = { userId: 'u-dg', role: 'dg_anacim' }
    expect(() => exigerAdminUsoap(admin)).not.toThrow()
    expect(() => exigerAdminUsoap(inspecteur)).toThrow(/administrateur ANACIM/)
    expect(() => exigerProducteurUsoap(inspecteur)).not.toThrow()
    expect(() => exigerProducteurUsoap(dg)).toThrow(/admin et inspector/)
    expect(CIBLES_CONTRIBUTION).toEqual(expect.arrayContaining(['pq', 'preuve', 'evaluation', 'pac', 'referentiel']))
    expect(TYPES_DEMANDE_CONTRIBUTION).toEqual(expect.arrayContaining(['correction', 'suggestion', 'demande_preuve']))
    expect(STATUTS_CONTRIBUTION).toEqual(expect.arrayContaining(['ouverte', 'en_revue', 'acceptee', 'refusee', 'appliquee']))
  })

  test('données réelles OACI extraites : 2 missions historiques et 17 constats AGA', () => {
    expect(datasetOaci.history.missions).toHaveLength(2)
    // Volet AGA retenu par l'application (distinct des EI globaux tous domaines)
    expect(datasetOaci.history.missions[0].ei.domaine_aga_avant).toBe(64.23)
    expect(datasetOaci.history.missions[0].ei.domaine_aga_apres).toBe(50.33)
    expect(datasetOaci.history.missions[0].ei.global_tous_domaines_apres).toBe(67)
    expect(datasetOaci.history.missions[0].perimetre.nb_pq).toBe(839)
    expect(datasetOaci.history.missions[1].type_mission).toBe('icvm')
    expect(datasetOaci.history.missions[1].ei.domaine_aga_avant).toBe(46.83)
    expect(datasetOaci.history.missions[1].ei.domaine_aga_apres).toBe(86.18)
    expect(datasetOaci.history.missions[1].ei.global_tous_domaines_avant).toBe(63.26)
    expect(datasetOaci.history.missions[1].ei.global_tous_domaines_apres).toBe(84.89)
    expect(datasetOaci.history.missions[1].perimetre.nb_pq_examinees).toBe(173)
    expect(datasetOaci.aga_findings).toHaveLength(17)
    expect(datasetOaci.aga_findings.map((f: any) => f.numero)).toEqual([
      '8.151', '8.163', '8.209', '8.221', '8.225', '8.235', '8.257', '8.259',
      '8.273', '8.297', '8.299', '8.309', '8.321', '8.333', '8.335', '8.341', '8.413',
    ])
    for (const f of datasetOaci.aga_findings) {
      expect(f.ec_code).toMatch(/^EC-[1-8]$/)
      expect(f.preuves_a_collecter.length).toBeGreaterThan(0)
      expect(Array.isArray((f as any).actions_cap)).toBe(true)
    }
    const totalActions = datasetOaci.aga_findings.reduce((n: number, f: any) => n + (f.actions_cap?.length || 0), 0)
    expect(totalActions).toBe(34)
  })

  test('intégration additive des modules et permissions', () => {
    expect(PERMISSIONS.inspector.modules).toContain('usoap-aga')
    expect(PERMISSIONS.dg_anacim.modules).toContain('dg-usoap-aga')
    const dg = MODULE_CATALOG.find(m => m.id === 'dg-usoap-aga')
    expect(dg).toBeDefined()
    expect(dg?.roles).toEqual(['dg_anacim'])
    expect(libelleModule('dg-usoap-aga')).toBe('Pilotage stratégique USOAP CMA – AGA')
    expect(libelleModule('usoap-aga')).toBe('USOAP CMA – AGA')
    // Les workflows verrouillés restent présents et inchangés.
    expect(PERMISSIONS.inspector.modules).toEqual(expect.arrayContaining(['planning', 'surveillance', 'plans-actions']))
  })
})

describe('USOAP AGA — parseur DOCX du référentiel', () => {
  test('lit les 3 tableaux et conserve les textes verbatim', () => {
    const buffer = construireDocxReferentiel()
    const resultat = parseReferentielDocx(buffer, { attendues: 2, editionCode: '2024', revision: 'Révision 2' })
    expect(resultat.rapport.tableaux_trouves).toBe(3)
    expect(resultat.pq).toHaveLength(2)
    expect(resultat.pq[0]).toMatchObject({
      numero: '8.001',
      question_texte: 'Question verbatim 8.001 ?',
      directives_texte: 'Directives verbatim 8.001.',
      references_oaci: 'Annexe 14',
      ppq: true,
      ec_code: 'EC-6',
    })
    expect(resultat.pq[1].ppq).toBe(false)
    expect(resultat.rapport.nb_pq_trouvees).toBe(2)
    expect(resultat.rapport.nb_pq_uniques).toBe(2)
    expect(resultat.rapport.nb_ppq).toBe(1)
    expect(resultat.rapport.repartition_ec['EC-6']).toBe(2)
    expect(resultat.rapport.doublons).toEqual([])
    expect(resultat.rapport.valide).toBe(true)
    expect(resultat.amendements).toHaveLength(1)
    expect(resultat.domaines.find(d => d.code === 'AGA')?.nombre).toBe(2)
  })

  test('détecte les doublons et les champs manquants', () => {
    const xml = `<w:document><w:body>${tableau([
      ["N° de PQ", 'Question de protocole', "Directives pour l'examen des preuves", 'Référence OACI', 'PPQ', 'EC'],
      ['8.001', 'Question', 'Directives', 'Annexe 14', 'Non', 'EC-6'],
      ['8.001', 'Question 2', '', 'Annexe 14', 'Non', 'XX'],
    ])}</w:body></w:document>`
    const r = analyserXmlReferentiel(xml, { attendues: 2 })
    expect(r.rapport.doublons).toEqual(['8.001'])
    expect(r.rapport.champs_manquants.length).toBeGreaterThanOrEqual(1)
    expect(r.rapport.ec_inconnues.length).toBe(1)
    expect(r.rapport.valide).toBe(false)
  })
})

describe('USOAP AGA — moteur EI', () => {
  const population: PqPopulation[] = [
    { pq_id: 'pq1', ec_code: 'EC-6', ppq: true },
    { pq_id: 'pq2', ec_code: 'EC-6', ppq: false },
    { pq_id: 'pq3', ec_code: 'EC-7', ppq: true },
    { pq_id: 'pq4', ec_code: 'EC-1', ppq: false },
  ]

  test('EI officiel : formule officielle, non applicables exclus du dénominateur', () => {
    const resultats = new Map<string, any>([
      ['pq1', { pq_id: 'pq1', statut_officiel: 'satisfaisant' }],
      ['pq2', { pq_id: 'pq2', statut_officiel: 'non_satisfaisant' }],
      ['pq3', { pq_id: 'pq3', statut_officiel: 'satisfaisant' }],
      ['pq4', { pq_id: 'pq4', statut_officiel: 'non_applicable' }],
    ])
    const r = calculerEiOfficiel(population, resultats)
    expect(r.nb_total).toBe(4)
    expect(r.nb_non_applicables).toBe(1)
    expect(r.nb_applicables).toBe(3)
    expect(r.nb_satisfaisantes).toBe(2)
    expect(r.nb_non_satisfaisantes).toBe(1)
    expect(r.valeur).toBe(66.67)
    expect(r.taux_couverture).toBe(100)
    expect(r.disponible).toBe(true)
  })

  test('EI officiel non disponible sans résultat officiel', () => {
    const r = calculerEiOfficiel(population, new Map())
    expect(r.disponible).toBe(false)
    expect(r.valeur).toBeNull()
    expect(r.nb_non_evaluees).toBe(4)
  })

  test('EI interne : seules les évaluations validées comptent, N/A motivé requis', () => {
    const evaluations = new Map<string, any>([
      ['pq1', { pq_id: 'pq1', statut_interne_valide: 'satisfaisant', etat_cycle_vie: 'valide' }],
      ['pq2', { pq_id: 'pq2', statut_interne_valide: 'non_satisfaisant', etat_cycle_vie: 'valide' }],
      ['pq3', { pq_id: 'pq3', statut_interne_valide: 'satisfaisant', etat_cycle_vie: 'a_reviser', a_reviser: true }],
      ['pq4', { pq_id: 'pq4', statut_interne_valide: 'na', etat_cycle_vie: 'valide', justification: 'Disposition non applicable' }],
    ])
    const r = calculerEiInterne(population, evaluations)
    expect(r.nb_applicables).toBe(3)
    expect(r.nb_satisfaisantes).toBe(2)
    expect(r.valeur).toBe(66.67)

    const sansJustification = new Map<string, any>([
      ['pq4', { pq_id: 'pq4', statut_interne_valide: 'na', etat_cycle_vie: 'valide', justification: '' }],
    ])
    const r2 = calculerEiInterne(population, sansJustification)
    expect(r2.nb_non_applicables).toBe(0)
    expect(r2.disponible).toBe(false)
    expect(r2.valeur).toBeNull()
  })

  test('un brouillon d’évaluation non validé n’influence pas l’EI interne', () => {
    const brouillons = new Map<string, any>([
      ['pq1', { pq_id: 'pq1', statut_interne: 'satisfaisant', etat_cycle_vie: 'en_attente_validation' }],
    ])
    const r = calculerEiInterne(population, brouillons)
    expect(r.disponible).toBe(false)
    expect(r.valeur).toBeNull()
  })

  test('snapshots : domaine, 8 EC et PPQ générés séparément', () => {
    const resultats = new Map<string, any>([
      ['pq1', { pq_id: 'pq1', statut_officiel: 'satisfaisant' }],
      ['pq3', { pq_id: 'pq3', statut_officiel: 'non_satisfaisant' }],
    ])
    const snaps = calculerTousSnapshotsEi({
      type: 'officiel',
      portee_calcul: 'cumul_cycle',
      population,
      resultats_officiels: resultats,
    })
    expect(snaps).toHaveLength(10)
    const domaine = snaps.find(s => s.portee === 'domaine')!
    expect(domaine.valeur).toBe(25) // 1 satisfaisante / 4 applicables
    const ppq = snaps.find(s => s.portee === 'ppq')!
    expect(ppq.valeur).toBe(50) // 1 / 2 PPQ
    const ec6 = snaps.find(s => s.portee === 'ec' && s.ec_code === 'EC-6')!
    expect(ec6.valeur).toBe(50) // pq1 satisfaisante, pq2 non évaluée : 1/2
    const ec8 = snaps.find(s => s.portee === 'ec' && s.ec_code === 'EC-8')!
    expect(ec8.valeur).toBeNull() // dénominateur nul → N/D
  })

  test('variation entre deux snapshots comparables', () => {
    expect(variationEi({ valeur: 50 }, { valeur: 62.5 })).toEqual({ points: 12.5, relative_pct: 25 })
    expect(variationEi({ valeur: null }, { valeur: 62.5 })).toEqual({ points: null, relative_pct: null })
    expect(variationEi({ valeur: 0 }, { valeur: 10 })).toEqual({ points: 10, relative_pct: null })
  })
})

describe('USOAP AGA — cockpit PAC', () => {
  const aujourdHui = '2026-12-22'
  function etapes(atteintes: string[]): PacCockpit['etapes'] {
    return ETAPES_PAC.map((etape, i) => ({
      etape,
      ordre: i + 1,
      statut: atteintes.includes(etape) ? 'atteinte' : 'a_faire',
      date_atteinte: atteintes.includes(etape) ? '2026-06-01' : null,
    }))
  }
  const pacs: PacCockpit[] = [
    {
      id: 'pac1', reference: 'PAC-1', ec_principal: 'EC-6', statut_soumission_oaci: 'accepte',
      statut_mise_en_oeuvre: 'declare_realise', echeance_cible: '2027-01-31',
      created_at: '2026-01-10', date_soumission: '2026-02-01', date_acceptation: '2026-03-01',
      etapes: etapes(['planifiee', 'en_cours', 'declaree_realisee']),
      liens_deficiences: [{ deficience_id: 'def1' }],
    },
    {
      id: 'pac2', reference: 'PAC-2', ec_principal: 'EC-6', statut_soumission_oaci: 'accepte',
      statut_mise_en_oeuvre: 'mise_en_oeuvre_demontree', echeance_cible: '2026-01-31',
      created_at: '2026-01-15', date_soumission: '2026-02-15', date_acceptation: '2026-03-15',
      etapes: etapes(['planifiee', 'en_cours', 'declaree_realisee', 'mise_en_oeuvre_demontree']),
      liens_deficiences: [{ deficience_id: 'def2' }],
      ec_lies: ['EC-6', 'EC-7'],
    },
    {
      id: 'pac3', reference: 'PAC-3', ec_principal: 'EC-7', statut_soumission_oaci: 'non_soumis',
      statut_mise_en_oeuvre: 'planifie', echeance_cible: '2027-05-01',
      created_at: '2026-05-01', etapes: etapes([]),
      liens_deficiences: [],
    },
  ]
  const deficiences: DeficienceCockpit[] = [
    { id: 'def1', ec_code: 'EC-6', statut_interne: 'resolue_interne', statut_officiel: 'resolue_oaci' },
    { id: 'def2', ec_code: 'EC-6', statut_interne: 'ouverte', statut_officiel: 'ouverte' },
  ]

  test('compteurs, retards et taux avec numérateur/dénominateur visibles', () => {
    expect(ordreEtapeAtteinteMax(pacs[0])).toBe(3)
    expect(estPacEnRetard(pacs[0], aujourdHui)).toBe(false)
    expect(estPacEnRetard(pacs[1], aujourdHui)).toBe(true)
    const r = calculerIndicateursPac(pacs, deficiences, aujourdHui)
    expect(r.compteurs.total_pac).toBe(3)
    expect(r.compteurs.acceptes).toBe(2)
    expect(r.compteurs.non_soumis).toBe(1)
    expect(r.compteurs.en_retard).toBe(1)
    expect(r.compteurs.pac_multi_ec).toBe(1)
    expect(r.taux.avancement_administratif.numerateur).toBe(2)
    expect(r.taux.avancement_administratif.denominateur).toBe(3)
    expect(r.taux.avancement_administratif.valeur).toBe(66.67)
    expect(r.taux.mise_en_oeuvre_demontree.numerateur).toBe(1)
    expect(r.taux.mise_en_oeuvre_demontree.denominateur).toBe(2)
    expect(r.taux.mise_en_oeuvre_demontree.valeur).toBe(50)
    expect(r.taux.resolution_effective.valeur).toBe(50)
    expect(r.taux.resolution_officielle.valeur).toBe(50)
  })

  test('les 6 graphiques sont alimentés par les données réelles', () => {
    const g = construireGraphiquesPac({
      pacs,
      deficiences,
      structures: [{ id: 's1', nom: 'DNAA' }],
      aujourdHui,
    })
    expect(g.barres_par_ec).toHaveLength(8)
    expect(g.repartition_soumission).toHaveLength(5)
    expect(g.repartition_mise_en_oeuvre).toHaveLength(6)
    expect(g.comparatif_ec).toHaveLength(8)
    expect(g.efficacite_a_demontrer).toHaveLength(8)
    expect(g.evolution_mensuelle.length).toBeGreaterThan(0)
    expect(g.retards_par_structure.length).toBeGreaterThan(0)
    const ec6 = g.barres_par_ec.find((r: any) => r.ec === 'EC-6') as any
    expect(ec6.total).toBe(2)
    const defEc6 = g.comparatif_ec.find((r: any) => r.ec === 'EC-6') as any
    expect(defEc6.total).toBe(2)
    expect(defEc6.resolues_officielles).toBe(1)
  })
})

describe('USOAP AGA — PAC SGS 2024 (un PAC par PQ)', () => {
  test('9 PAC SGS, 9 PQ distinctes et 27 actions correctrices', () => {
    expect(datasetSgs.pacs).toHaveLength(9)
    const numeros = datasetSgs.pacs.map((p: any) => p.pq_numero)
    expect(new Set(numeros).size).toBe(9)
    expect(numeros).toEqual(expect.arrayContaining(['8.901', '8.905', '8.909', '8.913', '8.917', '8.921', '8.929', '8.937', '8.941']))
    for (const pac of datasetSgs.pacs as any[]) {
      expect(pac.reference).toMatch(/^PAC-SGS2024-8\.\d+$/)
      expect(pac.reference).toContain(pac.pq_numero)
      expect(pac.actions.length).toBeGreaterThanOrEqual(3)
      expect(pac.ec_principal).toMatch(/^EC-[1-8]$/)
      for (const action of pac.actions) {
        expect(action.libelle.length).toBeGreaterThan(10)
        expect(['planifiee', 'en_cours', 'realisee', 'verifiee']).toContain(action.statut)
      }
    }
    const totalActions = datasetSgs.pacs.reduce((n: number, p: any) => n + p.actions.length, 0)
    expect(totalActions).toBe(27)
  })
})

describe('USOAP AGA — analyse déterministe des preuves importées', () => {
  const question = 'L’État veille-t-il à ce que les exploitants d’aérodrome indiquent les personnes et services à contacter et les moyens disponibles à l’aérodrome pour l’enlèvement des aéronefs immobilisés ?'
  const directives = 'Évaluer le mécanisme établi pour assurer la communication des coordonnées du personnel et des moyens disponibles pour enlever les aéronefs immobilisés. Examiner des preuves pour confirmer la mise en œuvre.'

  test('normalisation et extraction des mots-clés français', () => {
    expect(normaliserTexteAnalyse('Aérodrome — Exploitants')).toBe('aerodrome — exploitants')
    const mots = motsClesAnalyse('L’État veille à ce que les exploitants d’aérodrome indiquent les personnes à contacter')
    expect(mots).toEqual(expect.arrayContaining(['exploitants', 'aerodrome', 'indiquent', 'personnes', 'contacter']))
    expect(mots).not.toContain('les')
  })

  test('une preuve pertinente obtient un score élevé et couvre les preuves attendues', () => {
    const r = analyserCorpusPreuve({
      corpus: 'Plan d’enlèvement de l’aéroport de Cap Skirring approuvé. Protocole AIBD SA – Tramar. AIP GOGS AD 2.6 : coordonnées des personnes et services à contacter, moyens disponibles pour l’enlèvement des aéronefs immobilisés. Exploitants d’aérodrome informés.',
      question,
      directives,
      preuvesAttendues: ['Plan d’enlèvement Cap Skirring approuvé', 'Protocole AIBD – Tramar', 'AIP GOGS AD 2.6'],
      nomFichier: 'plan-enlevement-8.151.pdf',
    })
    expect(r.score_correspondance).toBeGreaterThan(50)
    expect(r.preuves_attendues_couvertes.length).toBe(3)
    expect(r.preuves_attendues_manquantes).toEqual([])
    expect(r.signaux).toContain('preuves_attendues_couvertes')
  })

  test('une preuve hors sujet est signalée et les preuves attendues manquantes listées', () => {
    const r = analyserCorpusPreuve({
      corpus: 'Budget prévisionnel de formation des personnels administratifs pour l’année prochaine.',
      question,
      directives,
      preuvesAttendues: ['Plan d’enlèvement Cap Skirring approuvé', 'Protocole AIBD – Tramar'],
      nomFichier: 'budget.pdf',
    })
    expect(r.score_correspondance).toBeLessThan(30)
    expect(r.preuves_attendues_couvertes).toEqual([])
    expect(r.preuves_attendues_manquantes.length).toBe(2)
    expect(r.signaux).toEqual(expect.arrayContaining(['faible_correspondance_pq', 'preuves_attendues_manquantes']))
  })
})

describe('USOAP AGA — surveillance continue (alertes, recherche, jobs)', () => {
  test('clé d’alerte stable : jamais basée sur un snapshot éphémère', () => {
    // Deux recalculs successifs produisent la même clé pour un EC sous seuil.
    const a = cleAlerte({ type: 'ec_difficulte', ec_code: 'EC-6', source_id: null, titre: `${'EC-6'} sous le seuil (55.0 %)` })
    const b = cleAlerte({ type: 'ec_difficulte', ec_code: 'EC-6', source_id: null, titre: `${'EC-6'} sous le seuil (52.0 %)` })
    expect(a).toBe('ec_difficulte:ec:EC-6')
    expect(a).toBe(b)
    // Une alerte liée à une entité réelle reste ancrée à son identifiant.
    expect(cleAlerte({ type: 'pac_retard', source_id: 'pac-1', ec_code: 'EC-6' })).toBe('pac_retard:source:pac-1')
    // Les alertes sans entité (domaine) sont distinguées par leur titre stable.
    expect(cleAlerte({ type: 'couverture_insuffisante', titre: 'Couverture EI officiel insuffisante (10.0 %)' }))
      .toContain('couverture_insuffisante:titre:Couverture EI officiel insuffisante')
  })

  test('recherche AERORISQ : une question naturelle devient des mots-clés interrogeables', () => {
    const mots = motsRecherche('Quelles preuves sont attendues pour la PQ 8.151 enlèvement des aéronefs immobilisés ?')
    expect(mots).toEqual(expect.arrayContaining(['preuves', 'attendues', '8.151', 'enlevement', 'aeronefs', 'immobilises']))
    expect(mots).not.toContain('les')
    expect(mots).not.toContain('pour')
    expect(mots).not.toContain('sont')
  })
})

describe('USOAP AGA — writers d’export sans dépendance externe', () => {
  test('XLSX, DOCX, PDF et ZIP sont générés avec leurs signatures', () => {
    const xlsx = construireXlsx([{ nom: 'EI', lignes: [['Portée', 'Valeur'], ['domaine', 66.67]] }])
    expect(xlsx.length).toBeGreaterThan(100)
    expect(xlsx[0]).toBe(0x50)
    expect(xlsx[1]).toBe(0x4b)

    const docx = construireDocx('Rapport USOAP', ['Ligne 1', 'Ligne 2'])
    expect(docx.length).toBeGreaterThan(100)
    expect(docx[0]).toBe(0x50)
    expect(docx[1]).toBe(0x4b)

    const pdf = construirePdf('Rapport USOAP', ['Ligne 1', 'Ligne 2'])
    expect(pdf.length).toBeGreaterThan(100)
    expect(Buffer.from(pdf.slice(0, 4)).toString('utf8')).toBe('%PDF')

    const zip = construireZip([{ nom: 'manifeste.json', contenu: strToU8('{"ok":true}') }])
    expect(zip[0]).toBe(0x50)
    expect(zip[1]).toBe(0x4b)

    expect(sha256Bytes(xlsx)).toHaveLength(64)
    expect(sha256Bytes(xlsx)).toBe(sha256Bytes(xlsx))
  })
})
