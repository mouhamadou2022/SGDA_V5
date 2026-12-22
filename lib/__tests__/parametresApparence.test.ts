// lib/__tests__/parametresApparence.test.ts — Lot 2 Paramètres (pur).
import {
  DEFAULT_RISK_PARAMETERS,
  extraireParametresDepuisThresholds,
  normaliserParametresRisque,
  validerParametresRisque,
} from '../parametres/riskParameters'
import {
  ACCENT_PRESETS,
  DEFAULT_NOTIFICATION_SETTINGS,
  normaliserApparence,
  normaliserParametresNotifications,
} from '../preferences'
import {
  DEFAULT_REGLES_METIER,
  getDelaisNiveauxRisqueEcart,
  normaliserReglesMetier,
  validerReglesMetier,
} from '../parametres/reglesMetier'
import { modulesPourUtilisateur, libelleModule } from '../moduleCatalog'
import {
  DEFAULT_BRANDING_PDF,
  normaliserBranding,
  validerBranding,
} from '../parametres/branding'
import {
  interpolerModele,
  normaliserGabaritsMessages,
} from '../parametres/messageTemplates'
import {
  DEFAULT_REFERENTIEL,
  normaliserRegions,
  validerReferentiel,
} from '../parametres/referentiel'

describe('Apparence — accents complémentaires', () => {
  test('Bleu aviation et Or sont proposés', () => {
    expect(ACCENT_PRESETS.some(a => a.id === 'bleu-aviation')).toBe(true)
    expect(ACCENT_PRESETS.some(a => a.id === 'or')).toBe(true)
  })
  test('les identifiants inconnus retombent sur Ambre', () => {
    expect(normaliserApparence({ accent: 'inconnu', font: 'x' })).toEqual({ accent: 'ambre', font: 'default' })
  })
})

describe('Paramètres de risque', () => {
  test('valeurs par défaut conformes à AGENTS.md', () => {
    expect(DEFAULT_RISK_PARAMETERS.weights).toMatchObject({ c1: 20, c2: 25, c3: 20, c4: 20, c5: 15 })
  })
  test('les poids sont normalisés à 100', () => {
    const p = normaliserParametresRisque({ weights: { c1: 50, c2: 50, c3: 50, c4: 50, c5: 50 } })
    const somme = Object.values(p.weights).reduce((s, v) => s + v, 0)
    expect(somme).toBe(100)
    expect(p.weights.c1).toBe(20)
  })
  test('validation refuse une alerte immédiate >= correctif', () => {
    const p = normaliserParametresRisque({
      ...DEFAULT_RISK_PARAMETERS,
      thresholds: { ...DEFAULT_RISK_PARAMETERS.thresholds, scoreAlerteImmediate: 50, scoreAlerteCorrectif: 50 },
    })
    expect(validerParametresRisque(p).length).toBeGreaterThan(0)
  })
  test('validation accepte les valeurs par défaut', () => {
    expect(validerParametresRisque(DEFAULT_RISK_PARAMETERS)).toEqual([])
  })
  test('extraction depuis ia_thresholds (poids + seuils)', () => {
    const rows = [
      { parametre: 'weight_c1', valeur: 30, engine: 'recommendation' },
      { parametre: 'weight_c2', valeur: 20, engine: 'recommendation' },
      { parametre: 'weight_c3', valeur: 20, engine: 'recommendation' },
      { parametre: 'weight_c4', valeur: 15, engine: 'recommendation' },
      { parametre: 'weight_c5', valeur: 15, engine: 'recommendation' },
      { parametre: 'cSeuils.C4', valeur: 45, engine: 'riskProfile' },
      { parametre: 'scoreAlerteImmediate', valeur: 25, engine: 'recommendation' },
    ]
    const p = extraireParametresDepuisThresholds(rows)
    expect(p.weights).toMatchObject({ c1: 30, c2: 20, c3: 20, c4: 15, c5: 15 })
    expect(p.thresholds.cSeuils.C4).toBe(45)
    expect(p.thresholds.scoreAlerteImmediate).toBe(25)
  })
})

describe('Notifications — valeurs par défaut neutres', () => {
  test('aucun préfixe ni signature par défaut', () => {
    expect(DEFAULT_NOTIFICATION_SETTINGS).toMatchObject({
      emailActif: true,
      smsActif: true,
      prefixeSujet: '',
      signature: '',
      nomExpediteur: 'SGDA ANACIM',
    })
  })
  test('normalisation borne les textes et retombe sur les défauts', () => {
    const n = normaliserParametresNotifications({ emailActif: false, nomExpediteur: '  ', prefixeSujet: 'X'.repeat(100) })
    expect(n.emailActif).toBe(false)
    expect(n.smsActif).toBe(true)
    expect(n.nomExpediteur).toBe('SGDA ANACIM')
    expect(n.prefixeSujet.length).toBe(60)
  })
})

describe('Règles métier — valeurs par défaut == comportement historique', () => {
  test('charge, calibration et planning par défaut', () => {
    expect(DEFAULT_REGLES_METIER.charge).toEqual({
      heuresParJour: 7, joursOuvresParMois: 22, seuilAlerteCharge: 80, seuilSurchargeSurveillancesMois: 4,
    })
    expect(DEFAULT_REGLES_METIER.calibration).toEqual({ seuilMae: 10, seuilBiais: 5, couvertureMin: 85 })
    expect(DEFAULT_REGLES_METIER.planning).toEqual({
      anticipationRenouvellementCertificationJours: 120,
      dureeRenouvellementCertificationJours: 5,
      maxMissionsParAerodromeAn: 3,
      seuilPertinenceMin: 45,
      fenetreFusionJours: 45,
    })
  })
  test('délais écarts par défaut identiques à NIVEAUX_RISQUE_ECART', () => {
    const d = getDelaisNiveauxRisqueEcart()
    expect(d.critique).toEqual({ delai_pac: 3, delai_regularisation: 7, delai_evaluation_pac: 5, delai_evaluation_preuves: 5 })
    expect(d.faible.delai_regularisation).toBe(180)
  })
  test('normalisation borne les valeurs extrêmes', () => {
    const r = normaliserReglesMetier({ charge: { heuresParJour: 99, seuilAlerteCharge: 0 } })
    expect(r.charge.heuresParJour).toBe(12)
    expect(r.charge.seuilAlerteCharge).toBe(50)
  })
  test('validation accepte les défauts et refuse les valeurs hors bornes', () => {
    expect(validerReglesMetier(DEFAULT_REGLES_METIER)).toEqual([])
    const invalide = normaliserReglesMetier({})
    invalide.charge.heuresParJour = 20
    expect(validerReglesMetier(invalide).length).toBeGreaterThan(0)
  })
})

describe('Catalogue modules', () => {
  test('libellés lisibles pour les modules clés', () => {
    expect(libelleModule('planning')).toBe('Planning')
    expect(libelleModule('surveillance')).toBe('Surveillance')
    expect(libelleModule('plans-actions')).toBe('Écarts & PAC')
    expect(libelleModule('ml-monitoring')).toBe('ML Monitoring')
  })
  test('modules proposés selon le rôle (sans dépassement des permissions)', () => {
    const inspecteur = modulesPourUtilisateur('inspector').map(m => m.id)
    expect(inspecteur).toContain('planning')
    expect(inspecteur).toContain('surveillance')
    expect(inspecteur).toContain('parametres')
    expect(inspecteur).not.toContain('utilisateurs')
    const admin = modulesPourUtilisateur('admin').map(m => m.id)
    expect(admin).toContain('utilisateurs')
    expect(admin).toContain('parametres')
  })
})

describe('Marque PDF — branding', () => {
  test('valeurs par défaut identiques à l’en-tête historique', () => {
    const b = normaliserBranding({})
    expect(b.nomOrganisme).toBe('ANACIM')
    expect(b.ligneInstitutionnelle1).toBe('RÉPUBLIQUE DU SÉNÉGAL')
    expect(b.mentionConfidentialite).toContain('Document confidentiel')
    expect(b.logoDataUrl).toBe('')
    expect(validerBranding(DEFAULT_BRANDING_PDF)).toEqual([])
  })
  test('accepte un logo PNG data URL et rejette un format dangereux', () => {
    const png = 'data:image/png;base64,iVBORw0KGgo='
    expect(normaliserBranding({ logoDataUrl: png }).logoDataUrl).toBe(png)
    expect(normaliserBranding({ logoDataUrl: 'javascript:alert(1)' }).logoDataUrl).toBe('')
    expect(normaliserBranding({ logoDataUrl: 'data:image/svg+xml;base64,abc' }).logoDataUrl).toBe('')
  })
})

describe('Gabarits de messages métier', () => {
  test('interpolation des variables {{nom}} et valeurs manquantes', () => {
    expect(interpolerModele('Écart {{reference}} en retard de {{jours_retard}} j ({{inconnu}})', {
      reference: 'ECA-2026-001', jours_retard: 4,
    })).toBe('Écart ECA-2026-001 en retard de 4 j ()')
  })
  test('normalisation : événements inconnus ignorés, textes bornés, vides supprimés', () => {
    const g = normaliserGabaritsMessages({
      ecart_en_retard: { title: '  Alerte  ', message: 'x'.repeat(2000) },
      evenement_inconnu: { title: 'x' },
      pac_accepte: { title: '', message: '' },
    })
    expect(g.ecart_en_retard?.title).toBe('Alerte')
    expect(g.ecart_en_retard?.message?.length).toBe(1200)
    expect(g.pac_accepte).toBeUndefined()
    expect((g as Record<string, unknown>).evenement_inconnu).toBeUndefined()
  })
})

describe('Référentiel régions', () => {
  test('dédoublonne et nettoie, retombe sur les défauts si vide', () => {
    expect(normaliserRegions([' Dakar ', 'dakar', 'Thiès', ''])).toEqual(['Dakar', 'Thiès'])
    expect(normaliserRegions([])).toEqual(DEFAULT_REFERENTIEL.regions)
  })
  test('validation refuse une liste vide', () => {
    expect(validerReferentiel({ regions: [] }).length).toBeGreaterThan(0)
    expect(validerReferentiel(DEFAULT_REFERENTIEL)).toEqual([])
  })
})
