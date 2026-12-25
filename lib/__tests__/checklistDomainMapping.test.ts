// lib/__tests__/checklistDomainMapping.test.ts
// Classement déterministe des items de templates vers les domaines métier.

import { contexteDepuisTemplate, devinerDomaineItem } from '../checklistDomainMapping'

const item = (numero: string, question: string, extra: Record<string, unknown> = {}) => ({
  numero,
  point_verification: question,
  ...extra,
})

describe('devinerDomaineItem — HMG AD (aerodrome)', () => {
  const ctx = 'aerodrome_hmg' as const

  test('IT1 -> PHY, IT2 -> OLS, IT3 -> MFP/ELEC/OPS, IT4 -> SLI', () => {
    expect(devinerDomaineItem(item('IT1.1', 'Piste'), ctx)).toBe('PHY')
    expect(devinerDomaineItem(item('IT2.1', 'Plan de servitudes aéronautiques'), ctx)).toBe('OLS')
    expect(devinerDomaineItem(item('IT3.1', 'Marques et panneaux'), ctx)).toBe('MFP')
    expect(devinerDomaineItem(item('IT3.3', 'Réseaux électriques'), ctx)).toBe('ELEC')
    expect(devinerDomaineItem(item('IT3.4', 'Clôtures et barrières'), ctx)).toBe('OPS')
    expect(devinerDomaineItem(item('IT4.1', 'Service de sauvetage et lutte contre l’incendie'), ctx)).toBe('SLI')
  })

  test('SOP00/SOP2.x et numéros OCR sont bien ventilés', () => {
    expect(devinerDomaineItem(item('SOP001', 'Compétence organisationnelle du personnel'), ctx)).toBe('COP')
    expect(devinerDomaineItem(item('SOP2.4.2', 'Intervention du service SLI'), ctx)).toBe('SLI')
    expect(devinerDomaineItem(item('SOP2.7.2', 'Entretien des pistes et voies de circulation'), ctx)).toBe('PHY')
    expect(devinerDomaineItem(item('SOP2.12.1', 'Gestion du péril animalier'), ctx)).toBe('RA')
    expect(devinerDomaineItem(item('SOP2.13.1', 'Contrôle des obstacles'), ctx)).toBe('OLS')
    expect(devinerDomaineItem(item('IT05', 'L’aérodrome est-il doté de marques d’identification de piste ?'), ctx)).toBe('MFP')
    expect(devinerDomaineItem(item('IT06', 'Intervalle entre panne de la source principale d’énergie et rétablissement'), ctx)).toBe('ELEC')
    expect(devinerDomaineItem(item('IT10', 'Le personnel de sauvetage effectue-t-il des exercices ?'), ctx)).toBe('SLI')
  })
})

describe('devinerDomaineItem — héliplateforme / hélistation', () => {
  test('HMG héliplateforme : IT1 OPS, IT2 PHY, IT4 OLS, IT5 MFP, IT6 SLI', () => {
    const ctx = 'heli_hmg' as const
    expect(devinerDomaineItem(item('IT1', 'Renseignements sur les héliplateformes'), ctx)).toBe('OPS')
    expect(devinerDomaineItem(item('IT2.1', 'FATO et TLOF coïncidente'), ctx)).toBe('PHY')
    expect(devinerDomaineItem(item('IT4.1', 'Surfaces et secteurs de limitation d’obstacles'), ctx)).toBe('OLS')
    expect(devinerDomaineItem(item('IT5.2', 'Marque distinctive d’hélistation'), ctx)).toBe('MFP')
    expect(devinerDomaineItem(item('IT6.2', 'Matériel de sauvetage et de lutte contre l’incendie'), ctx)).toBe('SLI')
  })

  test('QSC hélistation : marques/aides lumineuses -> MFP, incendie -> SLI, obstacles -> OLS', () => {
    const ctx = 'heli_qsc' as const
    expect(devinerDomaineItem(item('IT1.3.1.1', 'Indicateur de direction du vent'), ctx)).toBe('MFP')
    expect(devinerDomaineItem(item('IT2.26', 'Exigences relatives aux surfaces de limitation et au contrôle des obstacles'), ctx)).toBe('OLS')
    expect(devinerDomaineItem(item('IT10', 'Matériel de lutte contre l’incendie'), ctx)).toBe('SLI')
    expect(devinerDomaineItem(item('IT03', 'Les dimensions de la FATO sont-elles conformes ?'), ctx)).toBe('PHY')
  })
})

describe('devinerDomaineItem — SOP procédures exploitation et COP', () => {
  test('chapitres SOP2 -> domaines métier', () => {
    const ctx = 'sop_exploitation' as const
    expect(devinerDomaineItem(item('SOP2.3.1.3', 'Plan d’urgence d’aérodrome'), ctx)).toBe('OPS')
    expect(devinerDomaineItem(item('SOP2.4.1.2', 'Niveau de protection SLI'), ctx)).toBe('SLI')
    expect(devinerDomaineItem(item('SOP2.5.2.1', 'Inspection des chaussées'), ctx)).toBe('PHY')
    expect(devinerDomaineItem(item('SOP2.5.3.1', 'Inspection des aides visuelles'), ctx)).toBe('MFP')
    expect(devinerDomaineItem(item('SOP2.7.4.2', 'Entretien des aires non revêtues'), ctx)).toBe('PHY')
    expect(devinerDomaineItem(item('SOP2.12.1', 'Évaluation du risque lié à la faune'), ctx)).toBe('RA')
    expect(devinerDomaineItem(item('SOP2.13.1', 'Procédure de contrôle des obstacles'), ctx)).toBe('OLS')
  })

  test('SOP4/SOP5 et QSC_CERT personnalisé', () => {
    expect(devinerDomaineItem(item('SOP4.1.1', 'Études et travaux'), 'cop')).toBe('COP')
    expect(devinerDomaineItem(item('SOP5.1', 'Compétence organisationnelle'), 'cop')).toBe('COP')
    expect(devinerDomaineItem(item('QSC10', 'Programme de formation'), 'qsc_cert')).toBe('COP')
    expect(devinerDomaineItem(item('QSC06', 'Nom et adresse de l’aérodrome'), 'qsc_cert')).toBe('OPS')
    expect(devinerDomaineItem(item('QSC01', 'Suivi des tâches déléguées', { domaine: 'OPS' }), 'qsc_cert')).toBe('OPS')
  })
})

describe('contexteDepuisTemplate', () => {
  test('reconnaît les familles et les documents IT', () => {
    expect(contexteDepuisTemplate({ code: 'QSC_HMG', type: 'QSC' })).toBe('aerodrome_hmg')
    expect(contexteDepuisTemplate({ code: 'QSC_CERT', type: 'QSC' })).toBe('qsc_cert')
    expect(contexteDepuisTemplate({ code: 'HMG_CHKLIST_HELI_PLATEFORME', type: 'HMG', typeEntite: 'helistation' })).toBe('heli_hmg')
    expect(contexteDepuisTemplate({ code: 'IT_CHKLIST_RA', type: 'IT' })).toBe('it_ra')
    expect(contexteDepuisTemplate({ code: 'IT_CHKLIST_RESEAUX_ELECTRIQUES', type: 'IT' })).toBe('it_reseaux')
    expect(contexteDepuisTemplate({ code: 'IT_CHKLIST_LIMITATION_OBSTACLES', type: 'IT' })).toBe('it_limitation')
    expect(contexteDepuisTemplate({ code: 'IT_CHKLIST_SLI', type: 'IT' })).toBe('it_sli')
    expect(contexteDepuisTemplate({ code: 'COP_CHKLIST_GENERAL', type: 'COP' })).toBe('cop')
  })
})
