// lib/__tests__/misesAJourReglementaires.test.ts
// Veille réglementaire exploitant : parsing des parties amendées, filtrage
// par document/aérodrome, suivi et formations.

import {
  filtrerMisesAJourPourExploitant,
  joursRestantsEcheance,
  parserPartiesAmendees,
  syntheseSuiviReglementaire,
  type MiseAJourReglementaire,
  type SuiviMiseAJourReglementaire,
} from '../reglementaire/misesAJour'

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
