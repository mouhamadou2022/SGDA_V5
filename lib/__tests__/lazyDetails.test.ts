// lib/__tests__/lazyDetails.test.ts
// Hydratation à la demande des champs lourds exclus du chargement initial
// (surveillance : checklist_hierarchy + rapport_html ; kit : contenu_complet).

import { createStore } from 'zustand/vanilla'
import type { StateCreator } from 'zustand'
import { createSurveillancesSlice, type SurveillanceSlice } from '../store/surveillancesSlice'
import { createKitDocumentsSlice, type KitSlice } from '../store/kitDocumentsSlice'

jest.mock('../datastore', () => ({
  fetchSurveillancesDetails: jest.fn(async (ids: string[]) => ({
    data: ids.map(id => ({
      id,
      rapport_html: `<p>rapport ${id}</p>`,
      checklist_hierarchy: [{ id: `d-${id}`, nom: 'OPS', items: [] }],
    })),
    error: null,
  })),
  fetchKitDocumentsContenus: jest.fn(async (ids: string[]) => ({
    data: ids.map(id => ({ id, contenu_complet: `contenu ${id}` })),
    error: null,
  })),
}))

import * as datastore from '../datastore'

function isolated<T>(creator: unknown) {
  return createStore<T>()(creator as StateCreator<T, [], [], T>)
}

describe('ensureSurveillanceDetails', () => {
  test('hydrate rapport_html + checklist_hierarchy puis ne refait pas la requête', async () => {
    const s = isolated<SurveillanceSlice>(createSurveillancesSlice)
    s.setState({
      surveillances: [
        { id: 's1', aerodrome_id: 'a1', statut: 'en_cours', type: 'periodique', portee: [], equipe_ids: [], chef_id: 'c', date_debut: '', date_fin: '', created_at: '', updated_at: '' },
        { id: 's2', aerodrome_id: 'a1', statut: 'en_cours', type: 'periodique', portee: [], equipe_ids: [], chef_id: 'c', date_debut: '', date_fin: '', created_at: '', updated_at: '' },
      ],
    } as unknown as Partial<SurveillanceSlice>)

    await s.getState().ensureSurveillanceDetails('s1')
    expect(datastore.fetchSurveillancesDetails).toHaveBeenCalledTimes(1)
    expect(datastore.fetchSurveillancesDetails).toHaveBeenCalledWith(['s1'])
    const s1 = s.getState().surveillances.find(x => x.id === 's1')!
    expect(s1.rapport_html).toBe('<p>rapport s1</p>')
    expect(s1.checklist_hierarchy).toEqual([{ id: 'd-s1', nom: 'OPS', items: [] }])
    // La surveillance non demandée reste allégée
    const s2 = s.getState().surveillances.find(x => x.id === 's2')!
    expect(s2.rapport_html).toBeUndefined()

    // Rejouer l'hydratation ne relance pas de requête
    await s.getState().ensureSurveillanceDetails('s1')
    expect(datastore.fetchSurveillancesDetails).toHaveBeenCalledTimes(1)
  })

  test('sans argument : n hydrate que les surveillances incomplètes', async () => {
    const s = isolated<SurveillanceSlice>(createSurveillancesSlice)
    s.setState({
      surveillances: [
        { id: 'complete', aerodrome_id: 'a1', statut: 'en_cours', type: 'periodique', portee: [], equipe_ids: [], chef_id: 'c', date_debut: '', date_fin: '', created_at: '', updated_at: '', rapport_html: '', checklist_hierarchy: [] },
        { id: 'allegee', aerodrome_id: 'a1', statut: 'en_cours', type: 'periodique', portee: [], equipe_ids: [], chef_id: 'c', date_debut: '', date_fin: '', created_at: '', updated_at: '' },
      ],
    } as unknown as Partial<SurveillanceSlice>)
    ;(datastore.fetchSurveillancesDetails as jest.Mock).mockClear()
    await s.getState().ensureSurveillanceDetails()
    expect(datastore.fetchSurveillancesDetails).toHaveBeenCalledWith(['allegee'])
  })
})

describe('ensureKitDocumentContents', () => {
  test('hydrate le texte intégral une seule fois par document', async () => {
    const s = isolated<KitSlice>(createKitDocumentsSlice)
    s.setState({
      kitDocuments: [
        { id: 'k1', nom: 'RAS 14', etat: 'a_jour', domaines: ['PHY'], extraits: [{ reference: 'RAS 14 §1' }] },
        { id: 'k2', nom: 'Doc 9859', etat: 'a_jour', domaines: ['SGS'], extraits: [] },
      ],
    } as unknown as Partial<KitSlice>)

    await s.getState().ensureKitDocumentContents('k1')
    expect(datastore.fetchKitDocumentsContenus).toHaveBeenCalledTimes(1)
    expect(datastore.fetchKitDocumentsContenus).toHaveBeenCalledWith(['k1'])
    expect(s.getState().kitDocuments.find(k => k.id === 'k1')!.contenu_complet).toBe('contenu k1')
    expect(s.getState().kitDocuments.find(k => k.id === 'k2')!.contenu_complet).toBeUndefined()

    await s.getState().ensureKitDocumentContents('k1')
    expect(datastore.fetchKitDocumentsContenus).toHaveBeenCalledTimes(1)
  })
})
