// lib/__tests__/aerorisqAgentsL2.test.ts
// Administration L2 des Agents AERORISQ : cycle de vie complet, immuabilité
// hors brouillon, audit sans contenu, invalidation du cache et agrégation
// d'utilisation depuis les métadonnées du journal Gateway.

import {
  ErreurAgentsAdmin,
  activerOuRestaurerVersionAgentAdmin,
  chargerUtilisationAgents,
  creerAgentAdmin,
  creerVersionBrouillonAgentAdmin,
  desactiverAgentAdmin,
  detailAgentAdmin,
  listerAgentsAdmin,
  modifierBrouillonAgentAdmin,
  modifierIdentiteAgentAdmin,
  validerTechniquementVersionAgentAdmin,
} from '../ia/agentsL2/adminStore'
import { generationCacheAgents } from '../ia/agentsL2/storeServeur'
import type { ContenuAgent } from '../ia/agentsL2/types'

type Ligne = Record<string, any>

function creerAdminMemoire(options: { erreurTable?: Record<string, { code?: string; message?: string }> } = {}) {
  const tables: Record<string, Ligne[]> = {
    ia_agents: [],
    ia_agent_versions: [],
    ia_agent_audit: [],
    ia_gateway_logs: [],
  }
  let sequence = 0
  const maintenant = () => new Date().toISOString()

  function valeurColonne(ligne: Ligne, colonne: string): unknown {
    if (colonne.includes('->')) {
      return colonne.split('->').reduce<unknown>((valeur, cle) => {
        if (valeur && typeof valeur === 'object') return (valeur as Record<string, unknown>)[cle]
        return undefined
      }, ligne)
    }
    return ligne[colonne]
  }

  function correspond(ligne: Ligne, filtre: unknown[]): boolean {
    const [type, colonne, valeur] = filtre as [string, string, unknown]
    const actuelle = valeurColonne(ligne, colonne)
    if (type === 'eq') return actuelle === valeur
    if (type === 'neq') return actuelle !== valeur
    if (type === 'in') return Array.isArray(valeur) && valeur.includes(actuelle)
    if (type === 'is') return valeur === null ? (actuelle === null || actuelle === undefined) : actuelle === valeur
    if (type === 'not') return actuelle !== null && actuelle !== undefined
    return true
  }

  function defauts(table: string, ligne: Ligne): Ligne {
    const copie = { ...ligne }
    if (table === 'ia_agents') {
      copie.statut ??= 'brouillon'
      copie.version_active ??= null
      copie.created_at ??= maintenant()
      copie.updated_at ??= maintenant()
      copie.priorite ??= 0
    }
    if (table === 'ia_agent_versions') {
      copie.id ??= `version-${++sequence}`
      copie.statut ??= 'brouillon'
      copie.created_at ??= maintenant()
      copie.valide_par ??= null
      copie.valide_le ??= null
    }
    if (table === 'ia_agent_audit') {
      copie.id ??= `audit-${++sequence}`
      copie.created_at ??= maintenant()
    }
    if (table === 'ia_gateway_logs') {
      copie.id ??= `log-${++sequence}`
      copie.created_at ??= maintenant()
    }
    return copie
  }

  function executer(etat: {
    table: string
    mode: string
    filtres: unknown[][]
    lignesInsertion?: Ligne[]
    patch?: Ligne
    tri?: { colonne: string; ascendant: boolean }
    limite?: number
    unique?: boolean
  }): { data: unknown; error: unknown } {
    const erreurInjectee = options.erreurTable?.[etat.table]
    if (erreurInjectee) return { data: null, error: erreurInjectee }
    const table = tables[etat.table] ?? (tables[etat.table] = [])

    if (etat.mode === 'insert') {
      for (const brute of etat.lignesInsertion ?? []) {
        const ligne = defauts(etat.table, brute)
        if (etat.table === 'ia_agents' && table.some(l => l.id === ligne.id)) {
          return { data: null, error: { code: '23505', message: 'duplicate key' } }
        }
        if (etat.table === 'ia_agent_versions'
          && table.some(l => l.agent_id === ligne.agent_id && l.version === ligne.version)) {
          return { data: null, error: { code: '23505', message: 'duplicate key' } }
        }
        table.push(ligne)
      }
      return { data: null, error: null }
    }

    let cibles = table.filter(ligne => etat.filtres.every(f => correspond(ligne, f)))

    if (etat.mode === 'update') {
      for (const ligne of cibles) {
        if (etat.table === 'ia_agent_versions' && ligne.statut !== 'brouillon') {
          const contenuModifie = [
            'instructions', 'format_restitution', 'skills', 'rag_actif', 'outils_mcp', 'empreinte',
          ].some(cle => etat.patch && cle in etat.patch && etat.patch[cle] !== ligne[cle])
          if (contenuModifie) {
            return { data: null, error: { code: 'P0001', message: 'Version d’Agent validée : contenu immuable' } }
          }
        }
        Object.assign(ligne, etat.patch)
        if (etat.table === 'ia_agents') ligne.updated_at = maintenant()
      }
      return { data: null, error: null }
    }

    if (etat.mode === 'delete') {
      const ids = new Set(cibles.map(l => l.id))
      tables[etat.table] = table.filter(l => !ids.has(l.id))
      return { data: null, error: null }
    }

    if (etat.tri) {
      const { colonne, ascendant } = etat.tri
      cibles = [...cibles].sort((a, b) => {
        const va = a[colonne]
        const vb = b[colonne]
        if (va === vb) return 0
        const res = va < vb ? -1 : 1
        return ascendant ? res : -res
      })
    }
    if (typeof etat.limite === 'number') cibles = cibles.slice(0, etat.limite)
    return { data: etat.unique ? (cibles[0] ?? null) : cibles, error: null }
  }

  const admin = {
    from(table: string) {
      const etat: Parameters<typeof executer>[0] = {
        table,
        mode: 'select',
        filtres: [],
      }
      const builder: Record<string, unknown> = {}
      builder.select = () => builder
      builder.insert = (lignes: Ligne | Ligne[]) => {
        etat.mode = 'insert'
        etat.lignesInsertion = Array.isArray(lignes) ? lignes : [lignes]
        return builder
      }
      builder.update = (patch: Ligne) => {
        etat.mode = 'update'
        etat.patch = patch
        return builder
      }
      builder.delete = () => {
        etat.mode = 'delete'
        return builder
      }
      builder.eq = (colonne: string, valeur: unknown) => {
        etat.filtres.push(['eq', colonne, valeur])
        return builder
      }
      builder.neq = (colonne: string, valeur: unknown) => {
        etat.filtres.push(['neq', colonne, valeur])
        return builder
      }
      builder.in = (colonne: string, valeurs: unknown[]) => {
        etat.filtres.push(['in', colonne, valeurs])
        return builder
      }
      builder.is = (colonne: string, valeur: unknown) => {
        etat.filtres.push(['is', colonne, valeur])
        return builder
      }
      builder.not = (colonne: string, operateur: string, valeur: unknown) => {
        etat.filtres.push(['not', colonne, operateur, valeur])
        return builder
      }
      builder.order = (colonne: string, opts?: { ascending?: boolean }) => {
        etat.tri = { colonne, ascendant: opts?.ascending !== false }
        return builder
      }
      builder.limit = (n: number) => {
        etat.limite = n
        return builder
      }
      builder.maybeSingle = () => {
        etat.unique = true
        return builder
      }
      builder.single = () => {
        etat.unique = true
        return builder
      }
      builder.then = (
        resolve: (v: { data: unknown; error: unknown }) => unknown,
        reject: (e: unknown) => unknown,
      ) => Promise.resolve(executer(etat)).then(resolve, reject)
      return builder
    },
  }
  return { admin: admin as any, tables }
}

const contenuComplet: ContenuAgent = {
  instructions: 'Analyse le profil de risque à partir des sources fournies sans inventer de référence réglementaire.',
  formatRestitution: '## Synthèse\n- Points clés\n## Réserves\n- ...',
  skills: [],
  ragActif: false,
  outilsMcp: [],
}

const identite = {
  id: 'analyste_risque',
  nom: 'Analyste risque',
  description: 'Modèle de test',
  domaine: 'risque',
  tacheGateway: 'analyse_risque',
  confidentialiteMin: 'interne',
  priorite: 5,
}

const acteur = { userId: 'user-admin', role: 'admin' }

async function creerAgent(admin: any, surcharge: Partial<ContenuAgent> = {}) {
  return creerAgentAdmin(admin, acteur, {
    identite,
    contenu: { ...contenuComplet, ...surcharge },
  })
}

describe('Agents L2 — création, édition et validation', () => {
  test('crée un Agent brouillon (version 1), l’audite et le liste sans contenu', async () => {
    const { admin, tables } = creerAdminMemoire()
    const detail = await creerAgent(admin)
    expect(detail.agent.statut).toBe('brouillon')
    expect(detail.agent.versionActive).toBeNull()
    expect(detail.versions).toHaveLength(1)
    expect(detail.versions[0]).toMatchObject({ version: 1, statut: 'brouillon' })
    expect(detail.versions[0].empreinte).toMatch(/^[0-9a-f]{64}$/)
    expect(tables.ia_agent_audit[0].action).toBe('creation')
    expect(JSON.stringify(tables.ia_agent_audit[0].metadata)).not.toContain('Analyse le profil')

    const liste = await listerAgentsAdmin(admin)
    expect(liste).toHaveLength(1)
    expect(liste[0].versions[0].version).toBe(1)
    expect((liste[0] as unknown as { instructions?: string }).instructions).toBeUndefined()
  })

  test('refuse un identifiant dupliqué, une confidentialité incompatible et une identité invalide', async () => {
    const { admin } = creerAdminMemoire()
    await creerAgent(admin)
    await expect(creerAgent(admin)).rejects.toMatchObject({ code: 'AGENT_EXISTANT', status: 409 })

    const { admin: admin2 } = creerAdminMemoire()
    await expect(creerAgentAdmin(admin2, acteur, {
      identite: { ...identite, id: 'agent_public', confidentialiteMin: 'interne', tacheGateway: 'assistant_public' },
      contenu: contenuComplet,
    })).rejects.toMatchObject({ code: 'CONFIDENTIALITE_INCOMPATIBLE', status: 422 })

    await expect(creerAgentAdmin(admin2, acteur, {
      identite: { ...identite, id: 'ID INVALIDE' },
      contenu: contenuComplet,
    })).rejects.toMatchObject({ code: 'VALIDATION_ECHOUEE', status: 422 })
  })

  test('modifie identité et brouillon, puis refuse d’éditer une version validée', async () => {
    const { admin } = creerAdminMemoire()
    await creerAgent(admin)
    const detail = await modifierIdentiteAgentAdmin(admin, acteur, identite.id, {
      nom: 'Analyste risque AGA',
      priorite: 20,
    })
    expect(detail.agent.nom).toBe('Analyste risque AGA')
    expect(detail.agent.priorite).toBe(20)

    const empreinteAvant = detail.versions[0].empreinte
    const modifie = await modifierBrouillonAgentAdmin(admin, acteur, identite.id, 1, {
      ...contenuComplet,
      instructions: 'Analyse le profil de risque en distinguant strictement les faits des interprétations.',
    })
    expect(modifie.versions[0].empreinte).not.toBe(empreinteAvant)

    await validerTechniquementVersionAgentAdmin(admin, acteur, identite.id, 1)
    await expect(modifierBrouillonAgentAdmin(admin, acteur, identite.id, 1, contenuComplet))
      .rejects.toMatchObject({ code: 'VERSION_IMMUABLE', status: 409 })
  })

  test('refuse la validation technique d’un Agent incomplet', async () => {
    const { admin } = creerAdminMemoire()
    await creerAgent(admin, { instructions: '', formatRestitution: '' })
    await expect(validerTechniquementVersionAgentAdmin(admin, acteur, identite.id, 1))
      .rejects.toMatchObject({ code: 'VALIDATION_ECHOUEE', status: 422 })
  })

  test('erreur de table absente → AGENTS_DB_ABSENTE (503)', async () => {
    const { admin } = creerAdminMemoire({
      erreurTable: { ia_agents: { code: '42P01', message: 'relation "ia_agents" does not exist' } },
    })
    await expect(listerAgentsAdmin(admin)).rejects.toBeInstanceOf(ErreurAgentsAdmin)
    await expect(listerAgentsAdmin(admin)).rejects.toMatchObject({ code: 'AGENTS_DB_ABSENTE', status: 503 })
  })
})

describe('Agents L2 — cycle de vie, restauration et cache', () => {
  test('validation, activation, nouvelle version, bascule, restauration et désactivation', async () => {
    const { admin, tables } = creerAdminMemoire()
    const generationAvant = generationCacheAgents()
    await creerAgent(admin)
    await validerTechniquementVersionAgentAdmin(admin, acteur, identite.id, 1)
    const active1 = await activerOuRestaurerVersionAgentAdmin(admin, acteur, identite.id, 1)
    expect(active1.agent.statut).toBe('actif')
    expect(active1.agent.versionActive).toBe(1)

    const v2 = await creerVersionBrouillonAgentAdmin(admin, acteur, identite.id)
    expect(v2.versions.map(v => v.version)).toEqual([2, 1])
    expect(v2.versions[0].statut).toBe('brouillon')

    await modifierBrouillonAgentAdmin(admin, acteur, identite.id, 2, {
      ...contenuComplet,
      instructions: 'Deuxième version d’instructions, plus détaillée et structurée pour l’analyse de risque.',
    })
    await validerTechniquementVersionAgentAdmin(admin, acteur, identite.id, 2)
    const bascule = await activerOuRestaurerVersionAgentAdmin(admin, acteur, identite.id, 2)
    expect(bascule.agent.versionActive).toBe(2)
    expect(bascule.versions.find(v => v.version === 1)?.statut).toBe('desactive')
    expect(bascule.versions.find(v => v.version === 2)?.statut).toBe('actif')

    const restauree = await activerOuRestaurerVersionAgentAdmin(admin, acteur, identite.id, 1)
    expect(restauree.agent.versionActive).toBe(1)
    expect(restauree.versions.find(v => v.version === 1)?.statut).toBe('actif')
    expect(restauree.versions.find(v => v.version === 2)?.statut).toBe('desactive')

    const desactive = await desactiverAgentAdmin(admin, acteur, identite.id)
    expect(desactive.agent.statut).toBe('desactive')
    expect(desactive.agent.versionActive).toBeNull()
    expect(desactive.versions.every(v => v.statut !== 'actif')).toBe(true)

    const actions = tables.ia_agent_audit.map(a => a.action)
    expect(actions).toEqual(expect.arrayContaining([
      'creation', 'validation_technique', 'creation_version',
      'activation', 'restauration', 'desactivation',
    ]))
    expect(generationCacheAgents()).toBeGreaterThan(generationAvant + 5)
  })

  test('refuse d’activer une version jamais validée techniquement', async () => {
    const { admin } = creerAdminMemoire()
    await creerAgent(admin)
    await expect(activerOuRestaurerVersionAgentAdmin(admin, acteur, identite.id, 1))
      .rejects.toMatchObject({ code: 'TRANSITION_INVALIDE', status: 409 })
  })

  test('détail : audit sans contenu et agrégation d’utilisation depuis le Gateway', async () => {
    const { admin, tables } = creerAdminMemoire()
    await creerAgent(admin)
    tables.ia_gateway_logs.push(
      {
        metadata: { agents: [{ id: identite.id, version: 1, empreinte: 'abc' }], agents_mode: 'runtime' },
        created_at: '2026-12-20T10:00:00.000Z',
      },
      {
        metadata: { agents: [{ id: identite.id, version: 1, empreinte: 'abc' }], agents_mode: 'test_admin' },
        created_at: '2026-12-20T11:00:00.000Z',
      },
      { metadata: { agents: [{ id: 'autre', version: 1, empreinte: 'def' }] }, created_at: '2026-12-20T12:00:00.000Z' },
      { metadata: { orchestrateur: true }, created_at: '2026-12-20T13:00:00.000Z' },
    )
    const utilisation = await chargerUtilisationAgents(admin)
    expect(utilisation[identite.id]).toEqual({
      agentId: identite.id,
      total: 2,
      testAdmin: 1,
      dernierUsage: '2026-12-20T11:00:00.000Z',
    })
    const detail = await detailAgentAdmin(admin, identite.id)
    expect(detail.utilisation?.total).toBe(2)
    expect(JSON.stringify(detail.audit)).not.toContain('Analyse le profil')
  })
})
