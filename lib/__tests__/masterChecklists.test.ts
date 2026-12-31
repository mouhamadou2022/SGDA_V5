// Contrat du slice checklists maîtres : résolution strict + assemblage.
// Testé ISOLÉ via zustand/vanilla (aucune dépendance Supabase/IDB).

import { createStore } from 'zustand/vanilla'
import type { StateCreator } from 'zustand'
import {
  createMasterChecklistsSlice,
  type MasterChecklistSlice,
} from '../store/masterChecklistsSlice'

function makeStore() {
  return createStore<MasterChecklistSlice>()(
    createMasterChecklistsSlice as unknown as StateCreator<MasterChecklistSlice, [], [], MasterChecklistSlice>,
  )
}

const domaine = (nom: string, items: string[]) => ({
  nom,
  items: items.map(id => ({ id, numero: id, point_verification: `Vérifier ${id}` })),
})

describe('resoudreChecklist', () => {
  test('strict : un template couvrant tout, SGS retiré', () => {
    const s = makeStore()
    s.getState().setMasterChecklist('QSC_ALL', [
      domaine('PHY', ['p1']), domaine('OPS', ['o1']), domaine('SGS', ['s1']),
    ] as never)
    const r = s.getState().resoudreChecklist(['SGS', 'PHY', 'OPS'], ['QSC'])
    expect(r?.assemble).toBe(false)
    expect(r?.manquants).toEqual([])
    expect((r?.checklist || []).map(d => d.nom).sort()).toEqual(['OPS', 'PHY'])
  })

  test('assemblage : un template par domaine, manquants signalés', () => {
    const s = makeStore()
    s.getState().setMasterChecklist('HMG_H', [domaine('PHY', ['p1'])] as never)
    s.getState().setMasterChecklist('SOP_S', [domaine('OPS', ['o1'])] as never)
    const r = s.getState().resoudreChecklist(['SGS', 'PHY', 'OPS', 'COP'], ['HMG', 'SOP'])
    expect(r?.assemble).toBe(true)
    expect((r?.checklist || []).map(d => d.nom).sort()).toEqual(['OPS', 'PHY'])
    expect(r?.manquants).toEqual(['COP'])
  })

  test('rien couvert → null ; portée SGS seule → null', () => {
    const s = makeStore()
    expect(s.getState().resoudreChecklist(['PHY'], ['QSC'])).toBeNull()
    s.getState().setMasterChecklist('QSC_ALL', [domaine('PHY', ['p1'])] as never)
    expect(s.getState().resoudreChecklist(['SGS'], ['QSC'])).toBeNull()
  })
})

describe('résolution selon le type d\'entité (aérodrome / hélistation)', () => {  function storeAvecAeroEtHeli() {
    const s = makeStore()
    s.getState().setMasterChecklist('QSC_QSC_CERT', [domaine('PHY', ['a1']), domaine('OPS', ['a2'])] as never)
    s.getState().setMasterChecklist('QSC_QSC_HELI_MER', [domaine('PHY', ['h1']), domaine('OPS', ['h2'])] as never)
    s.getState().setMasterChecklist('QSC_QSC_HELI_SURFACE', [domaine('PHY', ['s1']), domaine('OPS', ['s2'])] as never)
    return s
  }

  test('hélistation en mer → template HELI_MER, jamais le template aérodrome', () => {
    const s = storeAvecAeroEtHeli()
    const r = s.getState().resoudreChecklist(['PHY', 'OPS'], ['QSC'], {
      type_entite: 'helistation',
      helistation: { type_installation: 'plateforme_fixe' },
    })
    expect(r?.id).toBe('QSC_QSC_HELI_MER')
  })

  test('hélistation terrestre → template HELI_SURFACE', () => {
    const s = storeAvecAeroEtHeli()
    const r = s.getState().resoudreChecklist(['PHY', 'OPS'], ['QSC'], {
      type_entite: 'helistation',
      helistation: { type_installation: 'terrestre' },
    })
    expect(r?.id).toBe('QSC_QSC_HELI_SURFACE')
  })

  test('hélistation sans type d\'installation → préfère un template HELI_*', () => {
    const s = storeAvecAeroEtHeli()
    const r = s.getState().resoudreChecklist(['PHY', 'OPS'], ['QSC'], { type_entite: 'helistation' })
    expect(r?.id.startsWith('QSC_QSC_HELI_')).toBe(true)
  })

  test('aérodrome → template aérodrome, jamais un template HELI_*', () => {
    const s = storeAvecAeroEtHeli()
    const r = s.getState().resoudreChecklist(['PHY', 'OPS'], ['QSC'], { type_entite: 'aerodrome' })
    expect(r?.id).toBe('QSC_QSC_CERT')
  })

  test('type_entite absent en base mais données hélistation → template HELI_*', () => {
    const s = storeAvecAeroEtHeli()
    const r = s.getState().resoudreChecklist(['PHY', 'OPS'], ['QSC'], {
      type_entite: null,
      helistation: { type_installation: 'terrestre' },
    })
    expect(r?.id).toBe('QSC_QSC_HELI_SURFACE')
  })

  test('type_entite saisi « aerodrome » mais aucune piste → hélistation', () => {
    const s = storeAvecAeroEtHeli()
    const r = s.getState().resoudreChecklist(['PHY', 'OPS'], ['QSC'], {
      type_entite: 'aerodrome',
      helistation: { type_installation: 'terrestre' },
    })
    expect(r?.id).toBe('QSC_QSC_HELI_SURFACE')
  })

  test('aérodrome (piste) même avec données hélistation → template aérodrome', () => {
    const s = storeAvecAeroEtHeli()
    const r = s.getState().resoudreChecklist(['PHY', 'OPS'], ['QSC'], {
      type_entite: 'aerodrome',
      helistation: { type_installation: 'terrestre' },
      piste_principale: { longueur: 2400 },
    })
    expect(r?.id).toBe('QSC_QSC_CERT')
  })

  test('hélistation sans template dédié → jamais le template aérodrome', () => {
    const s = makeStore()
    s.getState().setMasterChecklist('QSC_QSC_CERT', [domaine('PHY', ['a1'])] as never)
    const r = s.getState().resoudreChecklist(['PHY'], ['QSC'], { type_entite: 'helistation' })
    expect(r).toBeNull()
  })
})

describe('checklist partagée homologation / surveillance continue', () => {
  function storePartage() {
    const s = makeStore()
    s.getState().setMasterChecklist('QSC_QSC_CERT', [domaine('PHY', ['a1']), domaine('OPS', ['a2'])] as never)
    s.getState().setMasterChecklist('QSC_QSC_HMG', [domaine('PHY', ['h1']), domaine('OPS', ['h2'])] as never)
    return s
  }

  test('aérodrome certifié -> QSC_CERT ; aérodrome homologué -> QSC_HMG', () => {
    const s = storePartage()
    const cert = s.getState().resoudreChecklist(['PHY', 'OPS'], ['QSC', 'HMG'], {
      type_entite: 'aerodrome', statut_certification: 'certifie',
    })
    const hmg = s.getState().resoudreChecklist(['PHY', 'OPS'], ['QSC', 'HMG'], {
      type_entite: 'aerodrome', statut_certification: 'homologue',
    })
    expect(cert?.id).toBe('QSC_QSC_CERT')
    expect(hmg?.id).toBe('QSC_QSC_HMG')
  })

  test('homologation et surveillance continue homologuée retiennent la même checklist QSC_HMG', () => {
    const s = storePartage()
    const homo = s.getState().resoudreChecklist(['PHY', 'OPS'], ['HMG', 'QSC', 'IT', 'SOP', 'SGS'], {
      type_entite: 'aerodrome', statut_certification: 'homologue',
    })
    const surv = s.getState().resoudreChecklist(['PHY', 'OPS'], ['QSC', 'HMG', 'SGS'], {
      type_entite: 'aerodrome', statut_certification: 'homologue',
    })
    expect(homo?.id).toBe('QSC_QSC_HMG')
    expect(surv?.id).toBe('QSC_QSC_HMG')
  })

  test('un template HMG_ est prioritaire pour un aérodrome homologué', () => {
    const s = storePartage()
    s.getState().setMasterChecklist('HMG_HMG_CHKLIST_AERO', [domaine('PHY', ['x1']), domaine('OPS', ['x2'])] as never)
    const homo = s.getState().resoudreChecklist(['PHY', 'OPS'], ['HMG', 'QSC'], {
      type_entite: 'aerodrome', statut_certification: 'homologue',
    })
    const surv = s.getState().resoudreChecklist(['PHY', 'OPS'], ['QSC', 'HMG'], {
      type_entite: 'aerodrome', statut_certification: 'homologue',
    })
    expect(homo?.id).toBe('HMG_HMG_CHKLIST_AERO')
    expect(surv?.id).toBe('HMG_HMG_CHKLIST_AERO')
  })
})

describe('séparation versions publiées / brouillons', () => {
  test('le pool publié remplace masterChecklists pour la résolution', () => {
    const s = makeStore()
    s.getState().setMasterChecklist('IT_IT_TEST', [domaine('PHY', ['brouillon'])] as never)
    s.getState().remplacerMasterChecklistsPublies({
      IT_IT_TEST: [domaine('PHY', ['publie'])] as never,
    })
    const r = s.getState().resoudreChecklist(['PHY'], ['IT'])
    const ids = (r?.checklist || []).flatMap(d => (d.items || []).map(i => i.id))
    expect(ids).toEqual(['publie'])
  })

  test('un thème sans version publiée n’expose jamais son brouillon', () => {
    const s = makeStore()
    s.getState().setMasterChecklist('QSC_QSC_DRAFT', [domaine('PHY', ['brouillon'])] as never)
    s.getState().setMasterChecklist('QSC_QSC_PUB', [domaine('PHY', ['publie'])] as never)
    s.getState().remplacerMasterChecklistsPublies({
      QSC_QSC_PUB: [domaine('PHY', ['publie'])] as never,
    })
    const r = s.getState().findMasterChecklistForPortee(['PHY'], ['QSC'])
    expect(r?.id).toBe('QSC_QSC_PUB')
    const ids = (r?.checklist || []).flatMap(d => (d.items || []).map(i => i.id))
    expect(ids).toEqual(['publie'])
  })

  test('avant chargement Supabase (flag false), repli sur masterChecklists', () => {
    const s = makeStore()
    s.getState().setMasterChecklist('QSC_QSC_LOCAL', [domaine('PHY', ['local'])] as never)
    expect(s.getState().masterChecklistsPubliesCharge).toBe(false)
    const r = s.getState().resoudreChecklist(['PHY'], ['QSC'])
    expect(r?.id).toBe('QSC_QSC_LOCAL')
  })

  test('setMasterChecklistPublie marque le pool publié comme chargé', () => {
    const s = makeStore()
    s.getState().setMasterChecklistPublie('IT_IT_PUB', [domaine('PHY', ['p1'])] as never)
    expect(s.getState().masterChecklistsPubliesCharge).toBe(true)
    expect(s.getState().masterChecklistsPublies.IT_IT_PUB).toBeDefined()
  })
})

describe('normalisation des templates du Kit Inspecteur', () => {
  test('setMasterChecklist rend les ids d’items uniques sans en supprimer', () => {
    const s = makeStore()
    s.getState().setMasterChecklist('HMG_HMG_CHKLIST_GENERAL', [
      domaine('PHY', ['IT6', 'IT6']),
      domaine('OPS', ['IT6']),
    ] as never)

    const checklist = s.getState().masterChecklists.HMG_HMG_CHKLIST_GENERAL as any[]
    const ids = checklist.flatMap(d => d.items.map((i: any) => i.id))
    expect(ids).toHaveLength(3)
    expect(new Set(ids).size).toBe(3)
  })
})
