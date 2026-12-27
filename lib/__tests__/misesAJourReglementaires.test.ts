// lib/__tests__/misesAJourReglementaires.test.ts
// Veille réglementaire exploitant : parsing des parties amendées, filtrage
// par document/aérodrome, suivi et formations.

import {
  construirePartieJournal,
  extraireJournal,
  filtrerMisesAJourPourExploitant,
  joursRestantsEcheance,
  partiesAmendeesAffichees,
  parserPartiesAmendees,
  syntheseSuiviReglementaire,
  type MiseAJourReglementaire,
  type SuiviMiseAJourReglementaire,
} from '../reglementaire/misesAJour'
import { construireRapportPreuveEC2, nomFichierPreuveEC2 } from '../reglementaire/preuveEC2'
import { classerElementCritiqueDocument, normaliserElementCritiqueUsoap } from '../reglementaire/elementsCritiques'
import {
  construireMetaPreuveUsoap,
  construirePayloadPreuveUsoap,
} from '../reglementaire/collectePreuveUsoap'

const update = (patch: Partial<MiseAJourReglementaire> = {}): MiseAJourReglementaire => ({
  id: 'u1',
  document_id: 'doc-1',
  titre: 'Mise à jour RAS 14',
  impact: 'modere',
  resume: '',
  parties_amendees: [],
  date_publication: '2026-06-01T00:00:00.000Z',
  shared_aerodrome_ids: [],
  formation_requise: false,
  statut: 'publie',
  ...patch,
})

describe('parties amendées — parsing', () => {
  test('parse les blocs séparés par --- avec en-tête Référence | Titre | type', () => {
    const texte = `RAS 14 § 3.2.1 | Caractéristiques physiques | modification
Nouvelle exigence sur la largeur de bande.
---
RAS 14 § 3.2.9 | Nouvelle obligation | ajout
Contenu de l'ajout.`
    const parties = parserPartiesAmendees(texte)
    expect(parties).toHaveLength(2)
    expect(parties[0]).toMatchObject({
      reference: 'RAS 14 § 3.2.1',
      titre: 'Caractéristiques physiques',
      type: 'modification',
      contenu: 'Nouvelle exigence sur la largeur de bande.',
    })
    expect(parties[1]).toMatchObject({ type: 'ajout', titre: 'Nouvelle obligation' })
  })

  test('accepte le préfixe [ajout] et les blocs sans en-tête', () => {
    const parties = parserPartiesAmendees('[ajout] Nouvelle règle\nTexte de la règle\n---\nBloc simple sans titre')
    expect(parties[0].type).toBe('ajout')
    expect(parties[0].titre).toBe('Nouvelle règle')
    expect(parties[1].contenu).toBe('Bloc simple sans titre')
    expect(parserPartiesAmendees('   ')).toEqual([])
  })
})

describe('filtrage et synthèse des mises à jour', () => {
  test('ne montre que les mises à jour publiées, accessibles et ciblant l’aérodrome', () => {
    const updates = [
      update({ id: 'u1', impact: 'mineur' }),
      update({ id: 'u2', impact: 'majeur' }),
      update({ id: 'u3', shared_aerodrome_ids: ['aero-autre'] }),
      update({ id: 'u4', shared_aerodrome_ids: ['aero-1'] }),
      update({ id: 'u5', document_id: 'doc-inaccessible' }),
      update({ id: 'u6', statut: 'archive' }),
    ]
    const visibles = filtrerMisesAJourPourExploitant(updates, ['doc-1'], 'aero-1')
    expect(visibles.map(u => u.id)).toEqual(['u2', 'u4', 'u1'])
  })

  test('synthèse du suivi : à traiter, lus, appliqués, formations', () => {
    const updates = [
      update({ id: 'u1', formation_requise: true }),
      update({ id: 'u2' }),
      update({ id: 'u3', formation_requise: true }),
    ]
    const suivis: SuiviMiseAJourReglementaire[] = [
      { update_id: 'u1', aerodrome_id: 'aero-1', statut: 'amendements_appliques', formation_statut: 'realisee' },
      { update_id: 'u2', aerodrome_id: 'aero-1', statut: 'lu', formation_statut: 'non_requise' },
    ]
    expect(syntheseSuiviReglementaire(updates, suivis)).toEqual({
      total: 3,
      aTraiter: 1,
      lus: 1,
      appliques: 1,
      formationsAFaire: 1,
      formationsRealisees: 1,
    })
  })

  test('échéance en jours', () => {
    const now = Date.UTC(2026, 0, 10)
    expect(joursRestantsEcheance(new Date(Date.UTC(2026, 0, 15)).toISOString(), now)).toBe(5)
    expect(joursRestantsEcheance(null, now)).toBeNull()
  })
})

describe('journal des amendements documentaires (preuve EC 2)', () => {
  test('construit et extrait l’entrée de journal sans exposer de partie amendée', () => {
    const partie = construirePartieJournal({
      marqueur: 'journal_amendement_v1',
      motif: 'Intégration de l’amendement 14 de l’Annexe 14',
      origine: 'oaci_amendement',
      numero_amendement: '14',
      reference: 'Décision ANACIM',
      ccefod: true,
      document_nom: 'RAS 14',
    })
    const maj = update({ parties_amendees: [partie] })
    expect(extraireJournal(maj)).toMatchObject({
      marqueur: 'journal_amendement_v1',
      motif: 'Intégration de l’amendement 14 de l’Annexe 14',
      origine: 'oaci_amendement',
      numero_amendement: '14',
    })
    expect(partiesAmendeesAffichees(maj)).toHaveLength(0)
  })

  test('les anciennes entrées avec parties amendées restent lisibles', () => {
    const maj = update({
      parties_amendees: [{ reference: 'RAS 14 § 3', titre: 'Piste', type: 'modification', contenu: 'Texte' }],
    })
    expect(extraireJournal(maj)).toBeNull()
    expect(partiesAmendeesAffichees(maj)).toHaveLength(1)
  })

  test('classe les RAS en EC 2 et les guides/procédures/processus en EC 5', () => {
    expect(classerElementCritiqueDocument({ type_document: 'reglementation', nom: 'RAS 14' })).toBe('EC-2')
    expect(classerElementCritiqueDocument({ type_document: 'procedure', type_document_oaci: 'RAS-14', nom: 'RAS 14 Vol I' })).toBe('EC-2')
    expect(classerElementCritiqueDocument({ type_document: 'guide', nom: 'Guide SGS' })).toBe('EC-5')
    expect(classerElementCritiqueDocument({ type_document: 'procedure', nom: 'Procédure de certification' })).toBe('EC-5')
    expect(classerElementCritiqueDocument({ type_document: 'autre', nom: 'Processus ANACIM' })).toBe('EC-5')
    expect(normaliserElementCritiqueUsoap('EC2')).toBe('EC-2')
    expect(normaliserElementCritiqueUsoap('ec-5')).toBe('EC-5')
    expect(normaliserElementCritiqueUsoap('EC-6')).toBeNull()
  })

  test('construit un rapport normalisé (moteur PDF/Word partagé) avec signature, EC 2 / EC 5 et document complet', () => {
    const journalRas = construirePartieJournal({
      marqueur: 'journal_amendement_v1',
      motif: 'Mise à jour <sécurité>',
      origine: 'interne',
      element_critique: 'EC-2',
      numero_amendement: '3',
      auteur_nom: 'Awa Ndiaye',
      date_entree_vigueur: '2026-07-01',
      ccefod: true,
    })
    const journalGuide = construirePartieJournal({
      marqueur: 'journal_amendement_v1',
      motif: 'Nouvelle version du guide SGS',
      origine: 'interne',
      element_critique: 'EC-5',
    })
    const majRas = update({
      id: 'u-ec2',
      titre: 'Amendement — RAS 14',
      version_precedente: 'v1.0',
      version_nouvelle: 'v1.1',
      parties_amendees: [journalRas],
      shared_aerodrome_ids: ['aero-1'],
    })
    const majGuide = update({
      id: 'u-ec5',
      document_id: 'doc-2',
      titre: 'Amendement — Guide SGS',
      version_precedente: 'v2.0',
      version_nouvelle: 'v2.1',
      parties_amendees: [journalGuide],
      shared_aerodrome_ids: [],
    })
    const rapport = construireRapportPreuveEC2({
      misesAJour: [majRas, majGuide],
      documents: [
        { id: 'doc-1', nom: 'RAS 14', type_document: 'reglementation', fichier_nom: 'ras14-v1.1.pdf' },
        { id: 'doc-2', nom: 'Guide SGS', type_document: 'guide', fichier_nom: 'guide-sgs-v2.1.pdf' },
      ],
      suivis: [{ update_id: 'u-ec2', aerodrome_id: 'aero-1', statut: 'lu', formation_statut: 'non_requise' }],
      aerodromes: [{ id: 'aero-1', code_oaci: 'GOBD', nom: 'AIBD' }],
      utilisateurs: [{ id: 'u1', nom: 'Ndiaye', prenom: 'Awa' }],
      genereeLe: new Date('2026-06-15T10:00:00Z'),
    })
    expect(rapport.meta.titre).toContain('USOAP CMA')
    expect(rapport.meta.reference).toBe('USOAP-20260615')
    expect(rapport.meta.mandataire).toBe('Directeur général ANACIM')
    expect(rapport.sections).toHaveLength(4)
    expect(rapport.sections[0].titre).toBe('Graphiques et lecture visuelle')
    expect(rapport.sections[1].titre).toBe('Analyse approfondie')
    expect(rapport.sections[2].titre).toContain('[EC-2] RAS 14')
    expect(rapport.sections[3].titre).toContain('[EC-5] Guide SGS')
    expect(rapport.sections[0].blocs.filter(b => b.type === 'graphique').length).toBeGreaterThanOrEqual(2)

    const sectionRas = rapport.sections.find(s => s.titre.includes('[EC-2] RAS 14'))!
    const sectionGuide = rapport.sections.find(s => s.titre.includes('[EC-5] Guide SGS'))!
    const tableauRas = sectionRas.blocs.find(b => b.type === 'tableau') as { type: string; lignes: string[][] }
    expect(tableauRas.type).toBe('tableau')
    const contenuRas = JSON.stringify(tableauRas.lignes)
    expect(contenuRas).toContain('EC-2')
    expect(contenuRas).toContain('Règlements aéronautiques du Sénégal (RAS)')
    expect(contenuRas).toContain('R1 — Cadre légal et réglementaire')
    expect(contenuRas).toContain('<sécurité>')
    expect(contenuRas).toContain('ras14-v1.1.pdf')
    expect(contenuRas).toContain('GOBD — AIBD')
    expect(contenuRas).toContain('Proposition interne ANACIM')
    expect(contenuRas).not.toContain('Parties amendées (historique)')

    const tableauGuide = sectionGuide.blocs.find(b => b.type === 'tableau') as { type: string; lignes: string[][] }
    const contenuGuide = JSON.stringify(tableauGuide.lignes)
    expect(contenuGuide).toContain('EC-5')
    expect(contenuGuide).toContain('Guides, procédures et processus')
    expect(contenuGuide).toContain('R2 — Politiques, manuels et procédures')
    expect(contenuGuide).toContain('guide-sgs-v2.1.pdf')

    const signatures = rapport.annexes[0].blocs[0] as { type: string; items: Array<{ nom: string; fonction?: string }> }
    expect(signatures.type).toBe('signatures')
    expect(signatures.items).toEqual(expect.arrayContaining([
      expect.objectContaining({ nom: 'Awa Ndiaye' }),
      expect.objectContaining({ nom: 'Directeur général ANACIM' }),
    ]))
  })

  test('nom de fichier de preuve daté (PDF / Word / CSV)', () => {
    expect(nomFichierPreuveEC2('pdf', new Date(2026, 5, 15))).toBe('preuve-usoap-mises-a-jour-anacim-20260615.pdf')
    expect(nomFichierPreuveEC2('docx', new Date(2026, 5, 15))).toBe('preuve-usoap-mises-a-jour-anacim-20260615.docx')
    expect(nomFichierPreuveEC2('csv', new Date(2026, 5, 15))).toBe('preuve-usoap-mises-a-jour-anacim-20260615.csv')
  })

  test('construit la collecte automatique USOAP : document EC 2/R1 et preuve brouillon', () => {
    const meta = construireMetaPreuveUsoap({
      documentId: 'doc-ras',
      nomDocument: 'RAS 14 Volume I',
      typeDocument: 'reglementation',
      versionPrecedente: 'v1.0',
      versionNouvelle: 'v1.1',
      motif: 'Intégration amendement OACI 14',
      datePreuve: '2026-06-15',
      numeroAmendement: '14',
      referenceAmendement: 'Décision ANACIM',
      miseAJourId: 'maj-1',
      fichierNom: 'ras14-v1.1.pdf',
      auteurNom: 'Awa Ndiaye',
    })
    expect(meta.elementCritique).toBe('EC-2')
    expect(meta.rubrique).toEqual({ code: 'R1', libelle: 'Cadre légal et réglementaire' })
    expect(meta.titreDocument).toContain('Preuve USOAP CMA — RAS 14 Volume I (v1.0 → v1.1)')
    expect(meta.referenceDocument).toBe('KIT-EC-2-doc-ras')
    expect(meta.extraitTexte).toContain('EC-2')
    expect(meta.extraitTexte).toContain('Intégration amendement OACI 14')
    expect(meta.localisationJsonb).toMatchObject({
      source: 'kit_inspecteur',
      element_critique: 'EC-2',
      rubrique_suggeree: 'R1',
      document_kit_id: 'doc-ras',
      mise_a_jour_id: 'maj-1',
    })
    const payload = construirePayloadPreuveUsoap(meta, 'usoap-doc-1', 'version-1')
    expect(payload).toMatchObject({
      document_id: 'usoap-doc-1',
      version_id: 'version-1',
      date_preuve: '2026-06-15',
      nature: 'documentaire',
      pertinence: 'directe',
      source_creation: 'import',
    })
    expect(String(payload.extrait_texte)).toContain('Awa Ndiaye')
  })

  test('classe la collecte automatique d’un guide en EC 5 / R2', () => {
    const meta = construireMetaPreuveUsoap({
      documentId: 'doc-guide',
      nomDocument: 'Guide SGS',
      typeDocument: 'guide',
      typeDocumentOaci: 'Guides',
      versionPrecedente: 'v2.0',
      versionNouvelle: 'v2.1',
      motif: 'Mise à jour des procédures',
      datePreuve: '2026-06-15',
    })
    expect(meta.elementCritique).toBe('EC-5')
    expect(meta.rubrique).toEqual({ code: 'R2', libelle: 'Politiques, manuels et procédures' })
    expect(meta.referenceDocument).toBe('KIT-EC-5-doc-guide')
    expect(meta.extraitTexte).toContain('Guides, procédures et processus')
  })
})
