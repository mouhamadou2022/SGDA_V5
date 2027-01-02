// lib/checklistAffichageStructurel.ts
// Mise en forme d'affichage des en-têtes structurels (domaine / sous-domaine /
// sous-sous-domaine) stockés comme items plats dans un nœud de checklist.
//
// Règles d'affichage :
//  - niveau 0 (ex. « SOP4 ») : c'est le domaine, déjà affiché par l'en-tête de
//    domaine → l'item n'est pas rendu dans le tableau ;
//  - niveau 1 (ex. « SOP4.1 ») : sous-domaine → titre de section avant son
//    tableau ;
//  - niveau 2 (ex. « SOP4.1.1 ») : sous-sous-domaine → sous-titre avant son
//    tableau.
//
// La structure stockée n'est jamais modifiée : on dérive uniquement un arbre
// d'affichage qui conserve l'index d'origine de chaque item pour que l'ajout,
// la suppression et le split continuent de viser la bonne position.

import {
  cleItemLocalise,
  type SousDomaineDetecte,
} from './auditChecklistConformite'

export interface FeuilleItemAffichee<T = any> {
  item: T
  index: number
}

export interface EnteteStructurelleAffichee<T = any> {
  item: T
  index: number
  /** 0 = domaine (masqué), 1 = sous-domaine, 2 = sous-sous-domaine. */
  niveau: number
  numero: string
  titre: string
}

export interface GroupeAffichageStructurel<T = any> {
  entete?: EnteteStructurelleAffichee<T>
  items: FeuilleItemAffichee<T>[]
  sousGroupes: GroupeAffichageStructurel<T>[]
}

function niveauEnTete(h: SousDomaineDetecte): number {
  return (String(h.numero || '').match(/\./g) || []).length
}

export function construireAffichageStructurel<T extends { id?: string; numero?: string }>(
  items: T[] | undefined | null,
  enTetes: Map<string, SousDomaineDetecte> | undefined | null,
  domaine: string,
): GroupeAffichageStructurel<T> {
  const racine: GroupeAffichageStructurel<T> = { items: [], sousGroupes: [] }
  const pile: Array<{ niveau: number; groupe: GroupeAffichageStructurel<T> }> = [
    { niveau: -1, groupe: racine },
  ]

  ;(items || []).forEach((item, index) => {
    const h = enTetes?.get(cleItemLocalise(item as any, domaine))
    if (!h) {
      pile[pile.length - 1].groupe.items.push({ item, index })
      return
    }
    const niveau = niveauEnTete(h)
    if (niveau === 0) return // domaine déjà porté par l'en-tête du domaine
    while (pile.length > 1 && pile[pile.length - 1].niveau >= niveau) pile.pop()
    const parent = pile[pile.length - 1].groupe
    const groupe: GroupeAffichageStructurel<T> = {
      entete: { item, index, niveau, numero: h.numero, titre: h.titre },
      items: [],
      sousGroupes: [],
    }
    parent.sousGroupes.push(groupe)
    pile.push({ niveau, groupe })
  })

  return racine
}
