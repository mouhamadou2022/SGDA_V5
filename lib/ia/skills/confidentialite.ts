// lib/ia/skills/confidentialite.ts
// Contrôle de confidentialité des références méthodologiques d'un Skill.
// Un document du Kit référencé par un Skill ne doit jamais être plus sensible
// que la tâche AI Gateway qui mobilise ce Skill : la référence est retirée si
// son niveau est incompatible (ou si son niveau n'est pas vérifiable).

import type { NiveauConfidentialite } from '@/lib/ia/gateway/types'
import { confidentialiteCompatible } from './constantes'
import type { DocumentMethodologiqueRef } from './types'

export interface FiltrageDocumentsMethodologiques {
  documents: DocumentMethodologiqueRef[]
  retires: number
}

export function filtrerDocumentsMethodologiques(
  documents: DocumentMethodologiqueRef[],
  confidentialiteTache: NiveauConfidentialite,
  niveauxDocuments: Map<string, NiveauConfidentialite>,
): FiltrageDocumentsMethodologiques {
  const retenus: DocumentMethodologiqueRef[] = []
  let retires = 0
  for (const doc of documents ?? []) {
    if (doc.type !== 'kit_document') {
      retenus.push(doc)
      continue
    }
    const niveau = niveauxDocuments.get(doc.documentId)
    if (!niveau || !confidentialiteCompatible(confidentialiteTache, niveau)) {
      retires += 1
      continue
    }
    retenus.push(doc)
  }
  return { documents: retenus, retires }
}
