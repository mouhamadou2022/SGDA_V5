// lib/__tests__/checklistAffichageStructurel.test.ts
import type { ChecklistItem } from '@/types/checklist'
import { detecterSousDomaines } from '../auditChecklistConformite'
import { construireAffichageStructurel } from '../checklistAffichageStructurel'

function item(numero: string, point: string, extra: Partial<ChecklistItem> = {}): ChecklistItem {
  return {
    id: `id-${numero}`,
    numero,
    point_verification: point,
    reference_reglementaire: '',
    directive_preuve: '',
    ...extra,
  } as ChecklistItem
}

describe('construireAffichageStructurel', () => {
  test('masque le niveau domaine, place les sous-domaines avant leur tableau et conserve les index d’origine', () => {
    const items = [
      item('SOP4', 'Evaluation de la compétence et qualification du personnel'),
      item('SOP4.1', 'Métiers techniques'),
      item('SOP4.1.1', 'Etudes et travaux'),
      item('SOP4.1.1.01', 'Première question ?', { directive_sa: 'OK' }),
      item('SOP4.1.1.02', 'Deuxième question ?', { directive_sa: 'OK' }),
      item('SOP4.2', 'Métiers d’exploitation'),
      item('SOP4.2.01', 'Troisième question ?', { directive_sa: 'OK' }),
    ]
    const hierarchie = [{
      id: 'dom-cop',
      nom: 'COP',
      items,
    }] as any
    const headers = detecterSousDomaines(hierarchie)

    const arbre = construireAffichageStructurel(items, headers, 'COP')

    // Aucun item direct : SOP4 (niveau domaine) est masqué.
    expect(arbre.items).toEqual([])
    expect(arbre.sousGroupes.map(g => g.entete?.numero)).toEqual(['SOP4.1', 'SOP4.2'])

    const sd1 = arbre.sousGroupes[0]
    expect(sd1.entete).toMatchObject({ niveau: 1, numero: 'SOP4.1', titre: 'Métiers techniques' })
    expect(sd1.items).toEqual([])
    expect(sd1.sousGroupes).toHaveLength(1)

    const ssd1 = sd1.sousGroupes[0]
    expect(ssd1.entete).toMatchObject({ niveau: 2, numero: 'SOP4.1.1', titre: 'Etudes et travaux' })
    expect(ssd1.items.map(f => f.item.numero)).toEqual(['SOP4.1.1.01', 'SOP4.1.1.02'])
    // Index d'origine conservés pour ajout / split.
    expect(ssd1.items.map(f => f.index)).toEqual([3, 4])

    const sd2 = arbre.sousGroupes[1]
    expect(sd2.items.map(f => ({ n: f.item.numero, i: f.index }))).toEqual([
      { n: 'SOP4.2.01', i: 6 },
    ])
  })

  test('un en-tête marqué enTeteStructurel reste structurel après modification de son titre', () => {
    const items = [
      item('SOP4.1', 'Un titre de sous-domaine modifié qui dépasse largement la limite et contient ?', { enTeteStructurel: true } as any),
      item('SOP4.1.1', 'Etudes et travaux', { enTeteStructurel: true } as any),
      item('SOP4.1.1.01', 'Question A ?', { directive_sa: 'OK' }),
      item('SOP4.2', 'Métiers d’exploitation', { enTeteStructurel: true } as any),
      item('SOP4.2.01', 'Question B ?', { directive_sa: 'OK' }),
    ]
    const headers = detecterSousDomaines([{ id: 'dom-cop', nom: 'COP', items }] as any)
    expect(headers.has('id-SOP4.1')).toBe(true)
    expect(headers.has('id-SOP4.1.1')).toBe(true)
    expect(headers.has('id-SOP4.2')).toBe(true)

    const arbre = construireAffichageStructurel(items, headers, 'COP')
    expect(arbre.sousGroupes.map(g => g.entete?.numero)).toEqual(['SOP4.1', 'SOP4.2'])
    expect(arbre.sousGroupes[0].sousGroupes[0].entete?.numero).toBe('SOP4.1.1')
    expect(arbre.sousGroupes[1].items.map(f => f.item.numero)).toEqual(['SOP4.2.01'])
  })

  test('sans en-têtes détectés, tous les items restent plats', () => {
    const items = [
      item('SOP5.1.1', 'Question A ?', { directive_sa: 'OK' }),
      item('SOP5.1.2', 'Question B ?', { directive_sa: 'OK' }),
    ]
    const arbre = construireAffichageStructurel(items, new Map(), 'COP')
    expect(arbre.sousGroupes).toEqual([])
    expect(arbre.items.map(f => f.index)).toEqual([0, 1])
  })
})
