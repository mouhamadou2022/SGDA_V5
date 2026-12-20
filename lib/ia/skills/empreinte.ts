// lib/ia/skills/empreinte.ts
// Empreinte SHA-256 canonique du contenu d'une version de Skill.
// Sert à tracer la version utilisée sans jamais journaliser son contenu.

import { createHash } from 'crypto'
import type { ContenuSkill } from './types'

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

function contenuCanonique(contenu: ContenuSkill): ContenuSkill {
  return {
    instructions: contenu.instructions ?? '',
    methodologie: [...(contenu.methodologie ?? [])]
      .map(e => ({ ordre: e.ordre, libelle: e.libelle, consigne: e.consigne }))
      .sort((a, b) => a.ordre - b.ordre),
    referencesReglementaires: [...(contenu.referencesReglementaires ?? [])],
    reglesDecision: [...(contenu.reglesDecision ?? [])]
      .map(r => ({ condition: r.condition, action: r.action })),
    formatRestitution: contenu.formatRestitution ?? '',
    declencheurs: [...(contenu.declencheurs ?? [])].map(d => d.trim().toLowerCase()),
    documentsMethodologiques: [...(contenu.documentsMethodologiques ?? [])],
  }
}

export function calculerEmpreinteSkill(contenu: ContenuSkill): string {
  const payload = JSON.stringify(canonique(contenuCanonique(contenu)))
  return createHash('sha256').update(payload).digest('hex')
}
