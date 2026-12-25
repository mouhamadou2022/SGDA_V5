// lib/__tests__/checklistTemplatesOrganisation.test.ts
// Organisation des templates du Kit : comptage, ventilation par domaine,
// classement par usage métier (sans duplication par domaine).

import {
  classerTemplateParUsage,
  compterItemsHierarchie,
  porteeCoherente,
  resumerDomainesChecklist,
  templatePartageHomologationSurveillance,
} from '../checklistTemplatesOrganisation'

const item = (id: string) => ({ id, numero: id, point_verification: `Question ${id}` })
const domaine = (nom: string, items: any[] = [], extra: Record<string, unknown> = {}) => ({
  id: `${nom}-${items.length}`,
  nom,
  description: '',
  items,
  sousDomaines: [],
  ...extra,
})

describe('resumerDomainesChecklist / compterItemsHierarchie', () => {
  test('additionne les sections portant le même domaine sans muter la hiérarchie', () => {
    const hierarchie = [
      domaine('OPS', [item('o1'), item('o2')]),
      domaine('PHY', [item('p1')]),
      domaine('OPS', [item('o3')]),
      domaine('OPS - Gestion des travaux', [item('o4')]),
    ]
    expect(resumerDomainesChecklist(hierarchie)).toEqual([
      { code: 'OPS', libelle: 'OPS', items: 4 },
      { code: 'PHY', libelle: 'PHY', items: 1 },
    ])
    expect(compterItemsHierarchie(hierarchie)).toBe(5)
    // La hiérarchie source reste intacte (4 sections).
    expect(hierarchie).toHaveLength(4)
  })

  test('compte les sous-domaines et sous-sous-domaines', () => {
    const hierarchie = [{
      ...domaine('OPS', [item('a')]),
      sousDomaines: [{
        id: 'sd1', nom: 'Sous-domaine', items: [item('b')],
        sousSousDomaines: [{ id: 'ssd1', nom: 'Sous-sous-domaine', items: [item('c'), item('d')] }],
      }],
    }]
    expect(compterItemsHierarchie(hierarchie)).toBe(4)
    expect(resumerDomainesChecklist(hierarchie)[0].items).toBe(4)
  })

  test('additionne les sections non reconnues portant le même libellé', () => {
    const hierarchie = [
      domaine('Hors périmètre', [item('h1')]),
      domaine('Hors périmètre', [item('h2')]),
    ]
    expect(resumerDomainesChecklist(hierarchie)).toHaveLength(1)
    expect(resumerDomainesChecklist(hierarchie)[0].items).toBe(2)
  })
})

describe('porteeCoherente', () => {
  test('détecte une portée déclarée différente des domaines réels', () => {
    const hierarchie = [domaine('PHY', [item('p')]), domaine('SGS', [item('s')])]
    expect(porteeCoherente(['PHY', 'SGS'], hierarchie).coherente).toBe(true)
    expect(porteeCoherente(['PHY', 'SLI', 'OPS'], hierarchie)).toMatchObject({
      coherente: false,
      declaree: ['OPS', 'PHY', 'SLI'],
      reelle: ['PHY', 'SGS'],
    })
  })

  test('portée vide et hiérarchie vide sont cohérentes', () => {
    expect(porteeCoherente([], []).coherente).toBe(true)
  })
})

describe('classerTemplateParUsage', () => {
  test('QSC_CERT (certifié) uniquement en surveillance aérodrome certifié', () => {
    const placements = classerTemplateParUsage({
      key: 'QSC_QSC_CERT', type: 'QSC', code: 'QSC_CERT', nom: 'CHCKLIT SC CSK 102025',
      type_entite_cible: 'aerodrome',
    })
    expect(placements).toEqual(['surveillance_aerodrome_certifie'])
  })

  test('checklist HMG aérodrome utilisée en homologation ET surveillance continue', () => {
    const placements = classerTemplateParUsage({
      key: 'QSC_QSC_HMG', type: 'QSC', code: 'QSC_HMG', nom: 'Checklist HMG AD V042026',
      type_entite_cible: 'aerodrome',
    })
    expect(placements).toEqual(['homologation_aerodrome', 'surveillance_aerodrome_homologue'])
    expect(templatePartageHomologationSurveillance(placements)).toBe(true)
  })

  test('checklist HMG hélistation utilisée dans les deux usages hélistation', () => {
    const placements = classerTemplateParUsage({
      key: 'HMG_HMG_CHKLIST_GENERAL', type: 'HMG', code: 'HMG_CHKLIST_GENERAL',
      nom: 'AGA CHKL_Inspection Technique_ Héliplateforme', type_entite_cible: 'helistation',
    })
    expect(placements).toEqual(['homologation_helistation', 'surveillance_helistation'])
  })

  test('SGS, IT, SOP et COP restent en certification (checklists dédiées)', () => {
    for (const type of ['SGS', 'IT', 'SOP', 'COP']) {
      expect(classerTemplateParUsage({ key: `${type}_X`, type })).toEqual(['certification'])
    }
  })

  test('SGS_CONTINUE est classé en surveillance continue (certifié + homologué)', () => {
    expect(classerTemplateParUsage({
      key: 'SGS_SGS_CONTINUE', type: 'SGS', code: 'SGS_CONTINUE',
      categorie: 'surveillance_continue', nom: 'SGS — Surveillance continue',
    })).toEqual(['surveillance_aerodrome_certifie', 'surveillance_aerodrome_homologue'])
  })

  test('QSC hélistation et validation de site sont bien classés', () => {
    expect(classerTemplateParUsage({
      key: 'QSC_QSC_HELI_SURFACE', type: 'QSC', type_entite_cible: 'helistation',
    })).toEqual(['surveillance_helistation'])
    expect(classerTemplateParUsage({
      key: 'VALIDATION_SITE_VS_CHKLIST_HELI_SURFACE', type: 'VALIDATION_SITE',
      type_entite_cible: 'helistation',
    })).toEqual(['validation_site'])
  })

  test('QSC générique sans régime apparaît dans les deux régimes (aucun masquage)', () => {
    expect(classerTemplateParUsage({ key: 'QSC_GENERIQUE', type: 'QSC', type_entite_cible: 'aerodrome' }))
      .toEqual(['surveillance_aerodrome_certifie', 'surveillance_aerodrome_homologue'])
  })
})
