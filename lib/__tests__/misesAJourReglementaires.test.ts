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
import { construirePreuveEC2HTML, nomFichierPreuveEC2 } from '../reglementaire/preuveEC2'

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

  test('génère une preuve EC 2 HTML échappée avec le document complet et la diffusion', () => {
    const journal = construirePartieJournal({
      marqueur: 'journal_amendement_v1',
      motif: 'Mise à jour <sécurité>',
      origine: 'interne',
      numero_amendement: '3',
      auteur_nom: 'Awa Ndiaye',
      date_entree_vigueur: '2026-07-01',
      ccefod: true,
    })
    const maj = update({
      id: 'u-ec2',
      titre: 'Amendement — RAS 14',
      version_precedente: 'v1.0',
      version_nouvelle: 'v1.1',
      parties_amendees: [journal],
      shared_aerodrome_ids: ['aero-1'],
    })
    const html = construirePreuveEC2HTML({
      misesAJour: [maj],
      documents: [{ id: 'doc-1', nom: 'RAS 14', fichier_nom: 'ras14-v1.1.pdf' }],
      suivis: [{ update_id: 'u-ec2', aerodrome_id: 'aero-1', statut: 'lu', formation_statut: 'non_requise' }],
      aerodromes: [{ id: 'aero-1', code_oaci: 'GOBD', nom: 'AIBD' }],
      utilisateurs: [{ id: 'u1', nom: 'Ndiaye', prenom: 'Awa' }],
      genereeLe: new Date('2026-06-15T10:00:00Z'),
    })
    expect(html).toContain('Preuve de mise à jour documentaire (EC 2 OACI)')
    expect(html).toContain('Mise à jour &lt;sécurité&gt;')
    expect(html).toContain('ras14-v1.1.pdf')
    expect(html).toContain('GOBD — AIBD')
    expect(html).toContain('Proposition interne ANACIM')
    expect(html).not.toContain('Parties amendées (historique)')
  })

  test('nom de fichier de preuve daté', () => {
    expect(nomFichierPreuveEC2(new Date(2026, 5, 15))).toBe('preuve-ec2-mises-a-jour-anacim-20260615.html')
  })
})
