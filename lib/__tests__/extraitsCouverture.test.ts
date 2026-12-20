import { besoinRegenererExtraits } from '../ia/rag/reglementaireRag'

const doc = (contenu_complet: string, extraits: Array<{ reference: string; contenu_resume: string }>) => ({
  contenu_complet,
  extraits: extraits.map(e => ({
    ...e, titre: 't', statut: 'ACTIF' as const, domaines: ['AGA'],
    type_entite_cible: 'tous' as const, source_document_id: 'd1', detecte_le: '2026-01-01',
  })),
}) as any

describe('besoinRegenererExtraits', () => {
  test('gros document avec 1 seul extrait générique → doit être régénéré', () => {
    const d = doc('x'.repeat(795000), [{
      reference: 'RAS 14 I §[à préciser]',
      contenu_resume: 'Document RAS 14 Volume I couvrant le domaine AGA',
    }])
    expect(besoinRegenererExtraits(d)).toBe(true)
  })

  test('gros document avec 10 extraits → pas de régénération', () => {
    const extraits = Array.from({ length: 10 }, (_, i) => ({
      reference: `RAS 14 - Chapitre ${i + 1}`,
      contenu_resume: 'Contenu réel du chapitre réglementaire. '.repeat(10),
    }))
    expect(besoinRegenererExtraits(doc('x'.repeat(795000), extraits))).toBe(false)
  })

  test('extrait manuel unique non générique → préservé', () => {
    const d = doc('x'.repeat(795000), [{
      reference: 'RAS 14 I §3.2.1',
      contenu_resume: 'Exigence rédigée manuellement par l\'inspecteur sur les pistes.',
    }])
    expect(besoinRegenererExtraits(d)).toBe(false)
  })

  test('petit document : pas de régénération', () => {
    expect(besoinRegenererExtraits(doc('court', []))).toBe(false)
  })
})
