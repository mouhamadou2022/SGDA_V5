// lib/__tests__/hydratation.test.ts — Fusions (lib/hydratation.ts).
// Le plus récent (updated_at) gagne ; sans dates des deux côtés, le local
// (brouillons hors-ligne) est conservé.

import {
  fusionnerParId,
  fusionnerEnquetes,
  fusionnerUtilisateurs,
  fusionnerInspecteurs,
  fusionnerSurveillancesLegere,
  allegerSurveillancePourPersistance,
  allegerKitDocumentPourPersistance,
  rehydraterChecklists,
} from '../hydratation'

describe('fusionnerParId', () => {
  test('sans dates : local conservé, distant complète sans doublons', () => {
    const locaux = [{ id: 'a', v: 1 }]
    const distants = [{ id: 'a', v: 2 }, { id: 'b', v: 2 }]
    expect(fusionnerParId(locaux, distants)).toEqual([
      { id: 'a', v: 1 }, { id: 'b', v: 2 },
    ])
    expect(fusionnerParId(undefined, undefined)).toEqual([])
  })
  test('le plus récent gagne (source unique inter-postes)', () => {
    const locaux = [{ id: 'a', v: 1, updated_at: '2026-01-01T00:00:00Z' }]
    const distants = [{ id: 'a', v: 2, updated_at: '2026-02-01T00:00:00Z' }]
    expect(fusionnerParId(locaux, distants)).toEqual([
      { id: 'a', v: 2, updated_at: '2026-02-01T00:00:00Z' },
    ])
    const inverses = fusionnerParId(distants, locaux)
    expect(inverses).toEqual([
      { id: 'a', v: 2, updated_at: '2026-02-01T00:00:00Z' },
    ])
  })
})

describe('fusionnerEnquetes', () => {
  test('à updated_at égal, le serveur gagne (état du workflow inter-postes)', () => {
    const locaux = [{ id: 'e1', statut: 'active', evaluation_statut: 'retournee', updated_at: '2026-12-10T09:51:33.033Z' }]
    const distants = [{ id: 'e1', statut: 'active', evaluation_statut: 'en_attente', updated_at: '2026-12-10T09:51:33.033Z' }]
    expect(fusionnerEnquetes(locaux, distants)[0].evaluation_statut).toBe('en_attente')
  })

  test('le plus récent gagne, dans les deux sens', () => {
    const locaux = [{ id: 'e1', v: 'local', updated_at: '2026-01-01T00:00:00Z' }]
    const distants = [{ id: 'e1', v: 'serveur', updated_at: '2026-02-01T00:00:00Z' }]
    expect(fusionnerEnquetes(locaux, distants)[0].v).toBe('serveur')
    expect(fusionnerEnquetes(distants, locaux)[0].v).toBe('serveur')
  })

  test('brouillon local sans équivalent serveur conservé', () => {
    const locaux = [{ id: 'brouillon', v: 1 }, { id: 'e1', v: 1, updated_at: '2026-01-01T00:00:00Z' }]
    const distants = [{ id: 'e1', v: 2, updated_at: '2026-02-01T00:00:00Z' }]
    const fusion = fusionnerEnquetes(locaux, distants)
    expect(fusion.map(e => e.id)).toEqual(['brouillon', 'e1'])
    expect(fusion.find(e => e.id === 'e1')!.v).toBe(2)
  })
})

describe('fusionnerUtilisateurs', () => {  test('dédup par id + email', () => {
    const locaux = [{ id: 'u1', email: 'a@x.fr' }]
    const distants = [
      { id: 'u1', email: 'a@x.fr' },
      { id: 'u2', email: 'a@x.fr' },
      { id: 'u3', email: 'b@x.fr' },
    ]
    expect(fusionnerUtilisateurs(locaux as never, distants as never).map(u => u.id))
      .toEqual(['u1', 'u3'])
  })
})

describe('fusionnerInspecteurs', () => {
  test('dédup par id + email + matricule', () => {
    const locaux = [{ id: 'i1', email: 'a@x.fr', matricule: 'M1' }]
    const distants = [
      { id: 'i1', email: 'x@y.fr', matricule: 'Mx' },
      { id: 'i2', email: 'a@x.fr', matricule: 'Mx' },
      { id: 'i3', email: 'x@y.fr', matricule: 'M1' },
      { id: 'i4', email: 'x@y.fr', matricule: 'Mx' },
    ]
    expect(fusionnerInspecteurs(locaux as never, distants as never).map(i => i.id))
      .toEqual(['i1', 'i4'])
  })
})

describe('rehydraterChecklists', () => {
  test('sans hiérarchie → vide, avec → clés par surveillance', () => {
    expect(rehydraterChecklists(undefined)).toEqual({ hierarchyFromDb: {}, itemsFromDb: {} })
    expect(rehydraterChecklists([{ id: 's1' }] as never).hierarchyFromDb).toEqual({})
  })
})

describe('chargement allégé (champs lourds à la demande)', () => {
  test('fusionnerSurveillancesLegere conserve les champs lourds du cache local', () => {
    const locales = [{ id: 's1', rapport_html: '<p>local</p>', checklist_hierarchy: [{ id: 'd1' }] }]
    const distantes = [{ id: 's1', statut: 'en_cours', observations: 'ok' }]
    const fusion = fusionnerSurveillancesLegere(distantes as never, locales as never) as unknown as Array<Record<string, unknown>>
    expect(fusion[0]).toMatchObject({
      id: 's1',
      statut: 'en_cours',
      rapport_html: '<p>local</p>',
      checklist_hierarchy: [{ id: 'd1' }],
    })
  })

  test('fusionnerSurveillancesLegere garde le distant quand il fournit le champ', () => {
    const locales = [{ id: 's1', rapport_html: '<p>ancien</p>' }]
    const distantes = [{ id: 's1', rapport_html: '<p>récent</p>' }]
    const fusion = fusionnerSurveillancesLegere(distantes as never, locales as never) as unknown as Array<Record<string, unknown>>
    expect(fusion[0].rapport_html).toBe('<p>récent</p>')
  })

  test('allègement persistance : rapport_html et contenu_complet retirés, le reste conservé', () => {
    const surv = allegerSurveillancePourPersistance({
      id: 's1', rapport_html: '<p>x</p>', checklist_hierarchy: [{ id: 'd1' }],
    } as never) as unknown as Record<string, unknown>
    expect(surv).not.toHaveProperty('rapport_html')
    expect(surv.checklist_hierarchy).toEqual([{ id: 'd1' }])

    const kit = allegerKitDocumentPourPersistance({
      id: 'k1', contenu_complet: 'long texte', extraits: [{ reference: 'RAS 14' }],
    } as never) as unknown as Record<string, unknown>
    expect(kit).not.toHaveProperty('contenu_complet')
    expect(kit.extraits).toEqual([{ reference: 'RAS 14' }])
  })
})
