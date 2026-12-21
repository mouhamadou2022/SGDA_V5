// lib/ia/agentsL2/empreinte.ts
// Empreinte SHA-256 canonique du contenu d'une version d'Agent.
// Tracée dans les journaux sans jamais journaliser le contenu.

import { createHash } from 'crypto'
import type { ContenuAgent } from './types'

function canonique(valeur: unknown): unknown {
  if (Array.isArray(valeur)) return valeur.map(canonique)
  if (valeur && typeof valeur === 'object') {
    const source = valeur as Record<string, unknown>
    const trie: Record<string, unknown> = {}
    for (const cle of Object.keys(source).sort()) {
      trie[cle] = canonique(source[cle])
    }
    return trie
  }
  return valeur
}

function contenuCanonique(contenu: ContenuAgent): ContenuAgent {
  return {
    instructions: contenu.instructions ?? '',
    formatRestitution: contenu.formatRestitution ?? '',
    skills: [...(contenu.skills ?? [])].sort(),
    ragActif: contenu.ragActif === true,
    outilsMcp: [...(contenu.outilsMcp ?? [])].sort(),
  }
}

export function calculerEmpreinteAgent(contenu: ContenuAgent): string {
  return createHash('sha256')
    .update(JSON.stringify(canonique(contenuCanonique(contenu))))
    .digest('hex')
}
