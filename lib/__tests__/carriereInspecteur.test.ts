// lib/__tests__/carriereInspecteur.test.ts
// Tests du référentiel et du moteur du parcours de carrière des inspecteurs.

import {
  DEFAULT_CARRIERE_INSPECTEUR,
  appliquerCarriereInspecteur,
  evaluerParcoursCarriere,
  lireCarriereInspecteur,
  motsClesDepuisTexte,
  normaliserCarriereInspecteur,
  validerCarriereInspecteur,
  type ReglesCarriereInspecteur,
} from '@/lib/parametres/carriereInspecteur'
import {
  domaineDepuisCompetences,
  domaineDepuisSpecialites,
  libelleDomaineInspecteur,
  normaliserDomaineInspecteur,
} from '@/lib/domainesInspecteur'

const NOW = new Date('2026-12-19T12:00:00.000Z')

function formation(titre: string, overrides: Record<string, unknown> = {}) {
  return {
    id: `f-${titre}`,
    reference: 'FMT-2026-0001',
    titre,
    type: 'initiale',
    domaines: [],
    date: '2026-01-15',
    duree_heures: 16,
    lieu: 'Dakar',
    formateur: 'ANACIM',
    participants: ['i1'],
    objectifs: '',
    statut: 'terminee',
    evaluation: { i1: 5 },
    created_at: '2026-01-01T00:00:00.000Z',
    created_by: 'u1',
    ...overrides,
  } as any
}

function inspecteur(overrides: Record<string, unknown> = {}) {
  return {
    id: 'i1',
    matricule: 'INS001',
    prenom: 'Amadou',
    nom: 'Diop',
    email: 'amadou.diop@anacim.sn',
    type: 'cadre_technique',
    service: 'normes_aerodromes',
    domaine_principal: 'exploitation',
    statut: 'en_service',
    competences: [],
    formations: [],
    created_at: '2025-01-01T00:00:00.000Z',
    ...overrides,
  } as any
}

const FORMATIONS_INITIALES = [
  "Familiarisation en entreprise",
  "Familiarisation dans le domaine inspecteur d'aérodromes",
  "Cours d'inspecteur aérodrome (AGA)",
  "Procédures de vérification et mise en application de la réglementation",
  'Cours SSP/SMS',
  "Techniques d'audit réglementaire",
]

describe('carriereInspecteur — référentiel', () => {
  it('expose les 4 grades dans l’ordre et les valeurs ANACIM par défaut', () => {
    expect(DEFAULT_CARRIERE_INSPECTEUR.grades.map(g => g.id)).toEqual([
      'cadre_technique',
      'inspecteur_stagiaire',
      'inspecteur_titulaire',
      'inspecteur_principal',
    ])
    const stagiaire = DEFAULT_CARRIERE_INSPECTEUR.grades[1]
    expect(stagiaire.conditions.exigences).toHaveLength(6)
    expect(stagiaire.conditions.visaDG).toBe(true)

    const titulaire = DEFAULT_CARRIERE_INSPECTEUR.grades[2]
    expect(titulaire.conditions.exigences.some(e => e.type === 'pratique')).toBe(true)
    expect(titulaire.conditions.commission).toBe(true)
    expect(titulaire.conditions.serment).toBe(true)

    const principal = DEFAULT_CARRIERE_INSPECTEUR.grades[3]
    expect(principal.conditions.ancienneteMinAnnees).toBe(5)
  })

  it('normalise une configuration vide vers les défauts et conserve une config personnalisée', () => {
    const defauts = normaliserCarriereInspecteur({})
    expect(defauts.grades.map(g => g.id)).toEqual(DEFAULT_CARRIERE_INSPECTEUR.grades.map(g => g.id))
    expect(validerCarriereInspecteur(defauts)).toEqual([])

    const perso = normaliserCarriereInspecteur({
      grades: [
        { id: 'cadre_technique' },
        { id: 'inspecteur_stagiaire', conditions: { exigences: [{ id: 'e1', libelle: 'Module X', type: 'theorique', motsCles: ['module x'], evaluationMin: 3, validiteAnnees: 2, actif: true }] } },
        { id: 'inspecteur_titulaire', conditions: { ancienneteMinAnnees: 1 } },
        { id: 'inspecteur_principal', conditions: { ancienneteMinAnnees: 7, missionsMin: 12 } },
      ],
      maintien: { actif: false, bloquerNomination: false, exigences: [] },
    })
    expect(perso.grades[1].conditions.exigences).toHaveLength(1)
    expect(perso.grades[1].conditions.exigences[0].evaluationMin).toBe(3)
    expect(perso.grades[3].conditions.missionsMin).toBe(12)
    expect(perso.maintien.actif).toBe(false)
    expect(validerCarriereInspecteur(perso)).toEqual([])
  })

  it('signale les exigences invalides saisies dans le formulaire', () => {
    const regles = normaliserCarriereInspecteur({})
    const stagiaire = regles.grades[1]
    stagiaire.conditions.ancienneteMinAnnees = 99
    stagiaire.conditions.exigences = [{
      id: 'e1', libelle: '', type: 'theorique', motsCles: [], domaines: [],
      evaluationMin: 9, validiteAnnees: 99, actif: true,
    }]
    const erreurs = validerCarriereInspecteur(regles)
    expect(erreurs.length).toBeGreaterThan(0)
    expect(erreurs.some(e => e.includes('ancienneté'))).toBe(true)
    expect(erreurs.some(e => e.includes('note minimale'))).toBe(true)
  })

  it('borne les valeurs hors limites lors de la normalisation', () => {
    const regles = normaliserCarriereInspecteur({
      grades: [
        { id: 'cadre_technique' },
        {
          id: 'inspecteur_stagiaire',
          conditions: {
            ancienneteMinAnnees: 99,
            exigences: [{ id: 'e1', libelle: 'X', type: 'theorique', motsCles: ['x'], evaluationMin: 9, validiteAnnees: 99, actif: true }],
          },
        },
        { id: 'inspecteur_titulaire' },
        { id: 'inspecteur_principal' },
      ],
      maintien: { actif: false, exigences: [] },
    })
    expect(regles.grades[1].conditions.ancienneteMinAnnees).toBe(50)
    expect(regles.grades[1].conditions.exigences[0].evaluationMin).toBe(5)
    expect(regles.grades[1].conditions.exigences[0].validiteAnnees).toBe(30)
  })

  it('parse les mots-clés séparés par des virgules', () => {
    expect(motsClesDepuisTexte('fce, ojt ,  stage pratique ')).toEqual(['fce', 'ojt', 'stage pratique'])
    expect(motsClesDepuisTexte('')).toEqual([])
  })

  it('applique et lit le cache sans casser hors-ligne', () => {
    const avant = lireCarriereInspecteur()
    const perso = appliquerCarriereInspecteur({ maintien: { actif: false } })
    expect(lireCarriereInspecteur().maintien.actif).toBe(false)
    // Restaure l'état par défaut pour les autres tests.
    appliquerCarriereInspecteur(avant)
    expect(perso.maintien.actif).toBe(false)
  })
})

describe('carriereInspecteur — évaluation du parcours', () => {
  const reglesDefaut: ReglesCarriereInspecteur = normaliserCarriereInspecteur(DEFAULT_CARRIERE_INSPECTEUR)

  it('un cadre technique sans formation est en préparation pour Inspecteur stagiaire', () => {
    const parcours = evaluerParcoursCarriere(inspecteur(), [], [], reglesDefaut, NOW)
    expect(parcours.gradeActuel).toBe('cadre_technique')
    expect(parcours.eligibleProchainGrade).toBe(false)
    expect(parcours.prochaineEtape?.grade).toBe('inspecteur_stagiaire')
    expect(parcours.prochaineEtape?.statut).toBe('en_preparation')
    expect(parcours.prochaineEtape?.exigences).toHaveLength(6)
    expect(parcours.prochaineEtape?.exigences.every(e => e.statut === 'manquante')).toBe(true)
    // Grades supérieurs verrouillés
    expect(parcours.etapes.find(e => e.grade === 'inspecteur_titulaire')?.statut).toBe('a_venir')
  })

  it('devient éligible à Inspecteur stagiaire avec toutes les formations initiales validées', () => {
    const formations = FORMATIONS_INITIALES.map(t => formation(t))
    const parcours = evaluerParcoursCarriere(inspecteur(), formations, [], reglesDefaut, NOW)
    expect(parcours.eligibleProchainGrade).toBe(true)
    expect(parcours.prochaineEtape?.statut).toBe('eligible')
    expect(parcours.prochaineEtape?.progression.validees).toBe(6)
    expect(parcours.prochaineEtape?.progression.total).toBe(6)
  })

  it('refuse une formation non terminée ou avec une note insuffisante', () => {
    const formations = FORMATIONS_INITIALES.map(t => formation(t, { evaluation: { i1: 3 } }))
    const parcours = evaluerParcoursCarriere(inspecteur(), formations, [], reglesDefaut, NOW)
    // Les 2 modules de familiarisation n'exigent pas de note ; les 4 autres échouent
    const validees = parcours.prochaineEtape?.exigences.filter(e => e.statut === 'validee') || []
    expect(validees).toHaveLength(2)
    expect(parcours.eligibleProchainGrade).toBe(false)

    const planifiee = FORMATIONS_INITIALES.map(t => formation(t, { statut: 'planifiee' }))
    const parcours2 = evaluerParcoursCarriere(inspecteur(), planifiee, [], reglesDefaut, NOW)
    expect(parcours2.prochaineEtape?.exigences.every(e => e.statut === 'manquante')).toBe(true)
  })

  it('un inspecteur stagiaire devient éligible à titulaire avec le FCE/OJT', () => {
    const ins = inspecteur({ type: 'inspecteur_stagiaire', created_at: '2026-06-01T00:00:00.000Z' })
    const sansFce = evaluerParcoursCarriere(ins, [], [], reglesDefaut, NOW)
    expect(sansFce.prochaineEtape?.grade).toBe('inspecteur_titulaire')
    expect(sansFce.eligibleProchainGrade).toBe(false)

    const fce = formation('FCE — Stage pratique inspecteur (OJT)', { date: '2026-11-30' })
    const avecFce = evaluerParcoursCarriere(ins, [fce], [], reglesDefaut, NOW)
    expect(avecFce.eligibleProchainGrade).toBe(true)
    const actes = avecFce.prochaineEtape?.conditions.filter(c => !c.bloquant) || []
    expect(actes.find(c => c.id === 'commission')?.ok).toBeNull()
    expect(actes.find(c => c.id === 'serment')?.ok).toBeNull()
  })

  it('exige 5 ans dans le grade titulaire pour devenir inspecteur principal', () => {
    const recent = inspecteur({ type: 'inspecteur_titulaire', date_nomination_grade: '2024-01-01' })
    const p1 = evaluerParcoursCarriere(recent, [], [], reglesDefaut, NOW)
    expect(p1.eligibleProchainGrade).toBe(false)
    expect(p1.prochaineEtape?.conditions.find(c => c.id === 'anciennete')?.ok).toBe(false)

    const ancien = inspecteur({ type: 'inspecteur_titulaire', date_nomination_grade: '2018-01-01' })
    const p2 = evaluerParcoursCarriere(ancien, [], [], reglesDefaut, NOW)
    expect(p2.eligibleProchainGrade).toBe(true)
    expect(p2.ancienneteEstimee).toBe(false)
  })

  it('estime l’ancienneté depuis la création de la fiche si la date de nomination manque', () => {
    const ins = inspecteur({ type: 'inspecteur_titulaire', created_at: '2019-01-01T00:00:00.000Z' })
    const parcours = evaluerParcoursCarriere(ins, [], [], reglesDefaut, NOW)
    expect(parcours.ancienneteEstimee).toBe(true)
    expect(parcours.eligibleProchainGrade).toBe(true)
  })

  it('ne valide une exigence ciblée que dans le domaine fixe de l’inspecteur', () => {
    const regles: ReglesCarriereInspecteur = {
      ...reglesDefaut,
      grades: reglesDefaut.grades.map(g => g.id === 'inspecteur_stagiaire'
        ? {
            ...g,
            conditions: {
              ...g.conditions,
              exigences: [{
                id: 'gc-only', libelle: 'Module GC', type: 'theorique', motsCles: ['module gc'],
                domaines: ['genie_civil'], evaluationMin: 4, validiteAnnees: 0, actif: true,
              }],
            },
          }
        : g),
    }
    const ins = inspecteur({ domaine_principal: 'exploitation' })
    const autreDomaine = formation('Module GC', { domaines: ['exploitation'] })
    const p1 = evaluerParcoursCarriere(ins, [autreDomaine], [], regles, NOW)
    // Une exigence propre au Génie civil ne concerne pas un inspecteur Exploitation
    expect(p1.prochaineEtape?.exigences).toHaveLength(0)
    expect(p1.eligibleProchainGrade).toBe(true)

    const insGc = inspecteur({ domaine_principal: 'genie_civil' })
    const p2 = evaluerParcoursCarriere(insGc, [autreDomaine], [], regles, NOW)
    expect(p2.prochaineEtape?.exigences).toHaveLength(1)
    expect(p2.eligibleProchainGrade).toBe(false)

    const bonDomaine = formation('Module GC', { domaines: ['genie_civil'] })
    const p3 = evaluerParcoursCarriere(insGc, [bonDomaine], [], regles, NOW)
    expect(p3.eligibleProchainGrade).toBe(true)
  })

  it('signale les recyclages expirés et bloque la nomination si configuré', () => {
    const ins = inspecteur({ type: 'inspecteur_titulaire', date_nomination_grade: '2018-01-01' })
    const coursAncien = formation("Cours d'inspecteur aérodrome (AGA)", { date: '2020-01-01' })
    const reglesBloquant: ReglesCarriereInspecteur = {
      ...reglesDefaut,
      maintien: { ...reglesDefaut.maintien, bloquerNomination: true },
    }
    const parcours = evaluerParcoursCarriere(ins, [coursAncien], [], reglesBloquant, NOW)
    expect(parcours.maintien.statut).toBe('a_renouveler')
    expect(parcours.eligibleProchainGrade).toBe(false)

    const reglesNonBloquant: ReglesCarriereInspecteur = {
      ...reglesDefaut,
      maintien: { ...reglesDefaut.maintien, bloquerNomination: false },
    }
    const parcours2 = evaluerParcoursCarriere(ins, [coursAncien], [], reglesNonBloquant, NOW)
    expect(parcours2.maintien.statut).toBe('a_renouveler')
    expect(parcours2.eligibleProchainGrade).toBe(true)
  })

  it('rattache l’ancien domaine risque animalier à SLI-RA et ne retient que les recyclages du domaine', () => {
    expect(normaliserDomaineInspecteur('risque_animalier')).toBe('sli')
    expect(libelleDomaineInspecteur('sli')).toBe('SLI-RA')
    expect(libelleDomaineInspecteur('risque_animalier')).toBe('SLI-RA')
    expect(normaliserDomaineInspecteur('GC')).toBe('genie_civil')
    expect(domaineDepuisSpecialites(['SLI_RA'])).toBe('sli')
    expect(domaineDepuisSpecialites(['GC'])).toBe('genie_civil')
    expect(domaineDepuisSpecialites(['GE'])).toBe('genie_electrique')
    expect(domaineDepuisSpecialites(['EXPL'])).toBe('exploitation')
    expect(domaineDepuisCompetences([{ domaine: 'SGS' }])).toBe('exploitation')
    expect(domaineDepuisCompetences([{ domaine: 'OTH' }])).toBeUndefined()

    const insExpl = inspecteur({ domaine_principal: 'exploitation' })
    const parcours = evaluerParcoursCarriere(insExpl, [], [], reglesDefaut, NOW)
    // 4 modules de base (tronc commun) + 6 modules spécialisés Exploitation
    expect(parcours.maintien.exigences).toHaveLength(10)
    expect(parcours.maintien.exigences.some(e => e.exigenceId.startsWith('spec-'))).toBe(true)
    expect(parcours.maintien.exigences.some(e => e.exigenceId === 'spec-energie-balisage')).toBe(false)

    const insSli = inspecteur({ domaine_principal: 'risque_animalier' })
    const parcoursSli = evaluerParcoursCarriere(insSli, [], [], reglesDefaut, NOW)
    expect(parcoursSli.domainePrincipal).toBe('sli')
    // 4 modules de base + 5 modules spécialisés SLI-RA
    expect(parcoursSli.maintien.exigences).toHaveLength(9)
  })

  it('suit le maintien des compétences pour les titulaires et les principaux', () => {
    for (const type of ['inspecteur_titulaire', 'inspecteur_principal'] as const) {
      const ins = inspecteur({
        type,
        domaine_principal: 'genie_civil',
        date_nomination_grade: '2010-01-01',
      })
      const parcours = evaluerParcoursCarriere(ins, [], [], reglesDefaut, NOW)
      expect(parcours.maintien.statut).toBe('incomplet')
      // 4 modules de base (tronc commun) + 6 modules spécialisés Génie civil
      expect(parcours.maintien.exigences).toHaveLength(10)
      expect(parcours.maintien.exigences.some(e => e.exigenceId === 'base-aga')).toBe(true)
      expect(parcours.maintien.exigences.some(e => e.exigenceId === 'spec-chaussees')).toBe(true)
    }
  })

  it('gère l’absence de données et les formations supprimées', () => {
    const ins = inspecteur()
    const corrompue = formation("Cours d'inspecteur aérodrome (AGA)", { domaines: undefined, participants: undefined })
    const supprimee = formation("Cours d'inspecteur aérodrome (AGA)", { deleted_at: '2026-02-01' })
    const parcours = evaluerParcoursCarriere(ins, [corrompue, supprimee], [], reglesDefaut, NOW)
    expect(parcours.prochaineEtape?.exigences.every(e => e.statut === 'manquante')).toBe(true)
  })
})
