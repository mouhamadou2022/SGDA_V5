// lib/__tests__/equipeInspection.test.ts
// Liste « Équipe d'inspection » de la page de garde : format officiel
// (nom, grade, spécialité AGA, rôle chef), ordre et repli fiche inspecteur.

import {
  construireLignesEquipeInspection,
  formaterLigneEquipeInspection,
} from '../documents/rapports/equipeInspection'

describe('Équipe d’inspection — page de garde', () => {
  test('formate nom, grade, spécialité AGA et rôle Chef d’équipe', () => {
    expect(formaterLigneEquipeInspection({
      prenom: 'Alioune', nom: 'THIAM',
      type_inspecteur: 'inspecteur_principal',
      specialites: ['SLI_RA'],
    }, { estChef: true })).toBe("Alioune THIAM, Inspecteur principal AGA/SLI-RA, Chef d'équipe")

    expect(formaterLigneEquipeInspection({
      prenom: 'Awa', nom: 'DIABONG',
      type_inspecteur: 'cadre_technique',
      specialites: ['GC'],
    })).toBe('Awa DIABONG, Cadre technique AGA/Génie civil')

    expect(formaterLigneEquipeInspection({
      prenom: 'Khadim', nom: 'THIAM',
      type_inspecteur: 'inspecteur_stagiaire',
      specialites: ['EXPL', 'GE'],
    })).toBe('Khadim THIAM, Inspecteur stagiaire AGA/Exploitation · AGA/Génie électrique')
  })

  test('construit la liste : chef en premier, membres, puis experts externes', () => {
    const lignes = construireLignesEquipeInspection({
      surveillance: { chef_id: 'u-chef', equipe_ids: ['u-membre', 'u-chef'] },
      utilisateurs: [
        { id: 'u-membre', prenom: 'Daouda', nom: 'BA', type_inspecteur: 'inspecteur_titulaire', specialites: ['GC'] },
        { id: 'u-chef', prenom: 'Alioune', nom: 'THIAM', type_inspecteur: 'inspecteur_principal', specialites: ['SLI_RA'] },
      ],
      expertsExternes: [
        { nom: 'M. Paul DIOP', specialite: 'SSLIA', organisme: 'Bureau externe' },
      ],
    })
    expect(lignes).toEqual([
      "Alioune THIAM, Inspecteur principal AGA/SLI-RA, Chef d'équipe",
      'Daouda BA, Inspecteur titulaire AGA/Génie civil',
      'M. Paul DIOP, Expert externe — SSLIA — Bureau externe',
    ])
  })

  test('reprend grade et spécialités de la fiche inspecteur si le compte ne les porte pas', () => {
    const lignes = construireLignesEquipeInspection({
      surveillance: { chef_id: 'u-1', equipe_ids: ['u-2'] },
      utilisateurs: [
        { id: 'u-1', prenom: 'Thierno', nom: 'NDOYE' },
        { id: 'u-2', prenom: 'Mouhamadou', nom: 'BA', inspecteur_id: 'fiche-2' },
      ],
      inspecteurs: [
        { id: 'fiche-1', user_id: 'u-1', type: 'inspecteur_principal', specialites: ['SLI_RA'] },
        { id: 'fiche-2', user_id: 'u-2', type: 'inspecteur_titulaire', specialites: ['EXPL'] },
      ],
    })
    expect(lignes).toEqual([
      "Thierno NDOYE, Inspecteur principal AGA/SLI-RA, Chef d'équipe",
      'Mouhamadou BA, Inspecteur titulaire AGA/Exploitation',
    ])
  })

  test('retourne une liste vide sans surveillance ou équipe', () => {
    expect(construireLignesEquipeInspection({})).toEqual([])
    expect(construireLignesEquipeInspection({ surveillance: { chef_id: '', equipe_ids: [] }, utilisateurs: [] })).toEqual([])
  })
})
