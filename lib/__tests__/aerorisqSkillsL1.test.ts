// lib/__tests__/aerorisqSkillsL1.test.ts
// Administration L1 des Skills AERORISQ : cycle de vie complet, validations
// distinctes, activation/restauration, audit, cache et agrégation d'usage.

import {
  ErreurSkillsAdmin,
  activerOuRestaurerVersionAdmin,
  chargerUtilisationSkills,
  creerSkillAdmin,
  creerVersionBrouillonAdmin,
  desactiverSkillAdmin,
  detailSkillAdmin,
  enregistrerRevueMetierAdmin,
  listerSkillsAdmin,
  modifierBrouillonAdmin,
  modifierIdentiteSkillAdmin,
  validerTechniquementVersionAdmin,
} from '../ia/skills/adminStore'
import { generationCacheSkills } from '../ia/skills/storeServeur'
import { controlerActivation, controlerValidationTechnique } from '../ia/skills/cycleVie'
import type { ContenuSkill } from '../ia/skills/types'

type Ligne = Record<string, any>

interface OptionsAdminMemoire {
  donnees?: Record<string, Ligne[]>
  erreurTable?: Record<string, { code?: string; message?: string }>
}

function creerAdminMemoire(options: OptionsAdminMemoire = {}) {
  const tables: Record<string, Ligne[]> = {
    ia_skills: [],
    ia_skill_versions: [],
    ia_skill_audit: [],
    ia_gateway_logs: [],
    ...(options.donnees ?? {}),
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
    if (type === 'in') return Array.isArray(valeur) && valeur.includes(actuelle)
    if (type === 'not') {
      // not('metadata->skills', 'is', null)
      return actuelle !== null && actuelle !== undefined
    }
    return true
  }

  function defauts(table: string, ligne: Ligne): Ligne {
    const copie = { ...ligne }
    if (table === 'ia_skills') {
      copie.statut ??= 'brouillon'
      copie.version_active ??= null
      copie.created_at ??= maintenant()
      copie.updated_at ??= maintenant()
      copie.priorite ??= 0
    }
    if (table === 'ia_skill_versions') {
      copie.id ??= `version-${++sequence}`
      copie.statut ??= 'brouillon'
      copie.created_at ??= maintenant()
      copie.empreinte ??= ''
      copie.methodologie_revue_statut ??= 'non_revue'
      copie.references_revue_statut ??= 'non_revue'
      copie.valide_par ??= null
      copie.valide_le ??= null
    }
    if (table === 'ia_skill_audit') {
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
        if (etat.table === 'ia_skills' && table.some(l => l.id === ligne.id)) {
          return { data: null, error: { code: '23505', message: 'duplicate key' } }
        }
        if (etat.table === 'ia_skill_versions'
          && table.some(l => l.skill_id === ligne.skill_id && l.version === ligne.version)) {
          return { data: null, error: { code: '23505', message: 'duplicate key' } }
        }
        table.push(ligne)
      }
      return { data: null, error: null }
    }

    let cibles = table.filter(ligne => etat.filtres.every(f => correspond(ligne, f)))

    if (etat.mode === 'update') {
      for (const ligne of cibles) {
        if (etat.table === 'ia_skill_versions' && ligne.statut !== 'brouillon') {
          const contenuModifie = [
            'instructions', 'methodologie', 'references_reglementaires', 'regles_decision',
            'format_restitution', 'declencheurs', 'documents_methodologiques', 'empreinte',
          ].some(cle => etat.patch && cle in etat.patch && etat.patch[cle] !== ligne[cle])
          if (contenuModifie) {
            return { data: null, error: { code: 'P0001', message: 'Version de Skill validée : contenu immuable' } }
          }
        }
        Object.assign(ligne, etat.patch)
        if (etat.table === 'ia_skills') ligne.updated_at = maintenant()
      }
      return { data: null, error: null }
    }

    if (etat.mode === 'delete') {
      for (const ligne of cibles) {
        if (etat.table === 'ia_skill_versions' && ligne.statut !== 'brouillon') {
          return { data: null, error: { code: 'P0001', message: 'Version non supprimable' } }
        }
      }
      const ids = new Set(cibles.map(l => l.id))
      tables[etat.table] = table.filter(l => !ids.has(l.id))
      if (etat.table === 'ia_skills') {
        tables.ia_skill_versions = (tables.ia_skill_versions ?? []).filter(l => !ids.has(l.skill_id))
      }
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
      builder.in = (colonne: string, valeurs: unknown[]) => {
        etat.filtres.push(['in', colonne, valeurs])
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
      builder.then = (
        resolve: (v: { data: unknown; error: unknown }) => unknown,
        reject: (e: unknown) => unknown,
      ) => Promise.resolve(executer(etat)).then(resolve, reject)
      return builder
    },
  }
  return { admin: admin as any, tables }
}

const contenuComplet: ContenuSkill = {
  instructions: 'Analyse la conformité à partir des sources fournies sans inventer de référence.',
  methodologie: [
    { ordre: 1, libelle: 'Cadrer', consigne: 'Identifier le périmètre exact et les exigences.' },
    { ordre: 2, libelle: 'Analyser', consigne: 'Comparer les preuves aux exigences applicables.' },
  ],
  referencesReglementaires: ['RAS 14'],
  reglesDecision: [{ condition: 'preuve absente', action: 'classer non évaluable' }],
  formatRestitution: '## Synthèse\n- Constats\n## Réserves\n- ...',
  declencheurs: ['analyse de conformité', 'annexe 14'],
  documentsMethodologiques: [],
}

const identite = {
  id: 'analyse_conformite',
  nom: 'Analyse de conformité',
  description: 'Modèle de test',
  domaine: 'aga',
  tacheGateway: 'analyse_risque',
  confidentialiteMin: 'interne',
  priorite: 10,
}

const acteur = { userId: 'user-admin', role: 'admin' }

async function creerSkill(admin: any, surcharge: Partial<ContenuSkill> = {}) {
  return creerSkillAdmin(admin, acteur, {
    identite,
    contenu: { ...contenuComplet, ...surcharge },
  })
}

beforeEach(() => {
  delete process.env.IA_SKILLS_VALIDATION_DUAL
})

afterEach(() => {
  delete process.env.IA_SKILLS_VALIDATION_DUAL
})

describe('Skills L1 — création et édition', () => {
  test('crée un Skill brouillon (version 1), l’audite et le liste', async () => {
    const { admin, tables } = creerAdminMemoire()
    const detail = await creerSkill(admin)
    expect(detail.skill.statut).toBe('brouillon')
    expect(detail.skill.versionActive).toBeNull()
    expect(detail.versions).toHaveLength(1)
    expect(detail.versions[0]).toMatchObject({ version: 1, statut: 'brouillon' })
    expect(detail.versions[0].empreinte).toMatch(/^[0-9a-f]{64}$/)
    expect(tables.ia_skill_audit[0].action).toBe('creation')
    expect(JSON.stringify(tables.ia_skill_audit[0].metadata)).not.toContain('Cadrer')

    const liste = await listerSkillsAdmin(admin)
    expect(liste).toHaveLength(1)
    expect(liste[0].versions[0].version).toBe(1)
    expect((liste[0] as unknown as { instructions?: string }).instructions).toBeUndefined()
  })

  test('refuse un identifiant dupliqué, une confidentialité incompatible et une identité invalide', async () => {
    const { admin } = creerAdminMemoire()
    await creerSkill(admin)
    await expect(creerSkill(admin)).rejects.toMatchObject({ code: 'SKILL_EXISTANT', status: 409 })

    const { admin: admin2 } = creerAdminMemoire()
    await expect(creerSkillAdmin(admin2, acteur, {
      identite: { ...identite, id: 'skill_public', confidentialiteMin: 'interne', tacheGateway: 'assistant_public' },
      contenu: contenuComplet,
    })).rejects.toMatchObject({ code: 'CONFIDENTIALITE_INCOMPATIBLE', status: 422 })

    await expect(creerSkillAdmin(admin2, acteur, {
      identite: { ...identite, id: 'ID INVALIDE' },
      contenu: contenuComplet,
    })).rejects.toMatchObject({ code: 'VALIDATION_ECHOUEE', status: 422 })
  })

  test('modifie l’identité et le brouillon, puis refuse d’éditer une version validée', async () => {
    const { admin } = creerAdminMemoire()
    await creerSkill(admin)
    const detail = await modifierIdentiteSkillAdmin(admin, acteur, identite.id, {
      nom: 'Analyse de conformité AGA',
      priorite: 20,
    })
    expect(detail.skill.nom).toBe('Analyse de conformité AGA')
    expect(detail.skill.priorite).toBe(20)

    const empreinteAvant = detail.versions[0].empreinte
    const modifie = await modifierBrouillonAdmin(admin, acteur, identite.id, 1, {
      ...contenuComplet,
      instructions: 'Analyse la conformité en distinguant strictement les faits des interprétations.',
    })
    expect(modifie.versions[0].empreinte).not.toBe(empreinteAvant)

    await validerTechniquementVersionAdmin(admin, acteur, identite.id, 1)
    await expect(modifierBrouillonAdmin(admin, acteur, identite.id, 1, contenuComplet))
      .rejects.toMatchObject({ code: 'VERSION_IMMUABLE', status: 409 })
  })

  test('erreur de table absente → SKILLS_DB_ABSENTE (503)', async () => {
    const { admin } = creerAdminMemoire({
      erreurTable: { ia_skills: { code: '42P01', message: 'relation "ia_skills" does not exist' } },
    })
    await expect(listerSkillsAdmin(admin)).rejects.toBeInstanceOf(ErreurSkillsAdmin)
    await expect(listerSkillsAdmin(admin)).rejects.toMatchObject({ code: 'SKILLS_DB_ABSENTE', status: 503 })
  })
})

describe('Skills L1 — validation technique distincte de la revue métier', () => {
  test('refuse une méthode incomplète puis valide la version complète', async () => {
    const { admin, tables } = creerAdminMemoire()
    await creerSkill(admin, { methodologie: [], declencheurs: [] })
    await expect(validerTechniquementVersionAdmin(admin, acteur, identite.id, 1))
      .rejects.toMatchObject({ code: 'VALIDATION_ECHOUEE', status: 422 })

    await modifierBrouillonAdmin(admin, acteur, identite.id, 1, contenuComplet)
    const detail = await validerTechniquementVersionAdmin(admin, acteur, identite.id, 1)
    expect(detail.versions[0].statut).toBe('valide')
    expect(detail.versions[0].validePar).toBe('user-admin')
    expect(detail.versions[0].valideLe).toBeTruthy()
    expect(detail.skill.statut).toBe('valide')
    expect(tables.ia_skill_audit.some(a => a.action === 'validation_technique')).toBe(true)
    // La validation technique n'active jamais le Skill.
    expect(detail.skill.versionActive).toBeNull()
  })

  test('contrôles purs : plancher de confidentialité incompatible avec la tâche', () => {
    const res = controlerValidationTechnique(
      { tacheGateway: 'assistant_public', confidentialiteMin: 'interne' },
      contenuComplet,
    )
    expect(res.ok).toBe(false)
    expect(res.erreurs.join(' ')).toContain('incompatible')
  })

  test('validation duale : activation bloquée sans les deux revues, puis autorisée', async () => {
    process.env.IA_SKILLS_VALIDATION_DUAL = 'true'
    const { admin, tables } = creerAdminMemoire()
    await creerSkill(admin)
    await validerTechniquementVersionAdmin(admin, acteur, identite.id, 1)

    await expect(activerOuRestaurerVersionAdmin(admin, acteur, identite.id, 1))
      .rejects.toMatchObject({ code: 'TRANSITION_INVALIDE' })

    const apresMethodo = await enregistrerRevueMetierAdmin(admin, acteur, identite.id, 1, {
      type: 'methodologie',
      decision: 'validee',
      commentaire: 'Méthode conforme au guide interne.',
    })
    expect(apresMethodo.versions[0].methodologieRevueStatut).toBe('validee')
    expect(apresMethodo.versions[0].methodologieRevueCommentaire).toContain('guide interne')

    await expect(activerOuRestaurerVersionAdmin(admin, acteur, identite.id, 1))
      .rejects.toMatchObject({ code: 'TRANSITION_INVALIDE' })

    await enregistrerRevueMetierAdmin(admin, acteur, identite.id, 1, {
      type: 'references',
      decision: 'validee',
    })
    const active = await activerOuRestaurerVersionAdmin(admin, acteur, identite.id, 1)
    expect(active.skill.statut).toBe('actif')
    expect(active.skill.versionActive).toBe(1)
    expect(active.versions[0].statut).toBe('actif')
    expect(tables.ia_skill_audit.some(a => a.action === 'revue_methodologie')).toBe(true)
    expect(tables.ia_skill_audit.some(a => a.action === 'revue_references')).toBe(true)
    expect(tables.ia_skill_audit.some(a => a.action === 'activation')).toBe(true)
  })

  test('revue métier refusée sur un brouillon non validé techniquement', async () => {
    const { admin } = creerAdminMemoire()
    await creerSkill(admin)
    await expect(enregistrerRevueMetierAdmin(admin, acteur, identite.id, 1, {
      type: 'methodologie',
      decision: 'validee',
    })).rejects.toMatchObject({ code: 'TRANSITION_INVALIDE' })
  })
})

describe('Skills L1 — cycle de vie, restauration et invalidation du cache', () => {
  test('activation, nouvelle version, bascule, restauration et désactivation', async () => {
    const { admin, tables } = creerAdminMemoire()
    const generationAvant = generationCacheSkills()
    await creerSkill(admin)
    await validerTechniquementVersionAdmin(admin, acteur, identite.id, 1)
    await activerOuRestaurerVersionAdmin(admin, acteur, identite.id, 1)

    const v2 = await creerVersionBrouillonAdmin(admin, acteur, identite.id)
    expect(v2.versions.map(v => v.version)).toEqual([2, 1])
    expect(v2.versions[0].statut).toBe('brouillon')

    await modifierBrouillonAdmin(admin, acteur, identite.id, 2, {
      ...contenuComplet,
      instructions: 'Deuxième méthode de travail, plus détaillée et structurée pour la conformité.',
    })
    await validerTechniquementVersionAdmin(admin, acteur, identite.id, 2)
    const bascule = await activerOuRestaurerVersionAdmin(admin, acteur, identite.id, 2)
    expect(bascule.skill.versionActive).toBe(2)
    expect(bascule.versions.find(v => v.version === 1)?.statut).toBe('desactive')
    expect(bascule.versions.find(v => v.version === 2)?.statut).toBe('actif')

    const restauree = await activerOuRestaurerVersionAdmin(admin, acteur, identite.id, 1)
    expect(restauree.skill.versionActive).toBe(1)
    expect(restauree.versions.find(v => v.version === 1)?.statut).toBe('actif')
    expect(restauree.versions.find(v => v.version === 2)?.statut).toBe('desactive')

    const desactive = await desactiverSkillAdmin(admin, acteur, identite.id)
    expect(desactive.skill.statut).toBe('desactive')
    expect(desactive.skill.versionActive).toBeNull()
    expect(desactive.versions.every(v => v.statut !== 'actif')).toBe(true)

    const actions = tables.ia_skill_audit.map(a => a.action)
    expect(actions).toEqual(expect.arrayContaining([
      'creation', 'validation_technique', 'creation_version',
      'activation', 'restauration', 'desactivation',
    ]))
    expect(generationCacheSkills()).toBeGreaterThan(generationAvant + 5)
  })

  test('refuse d’activer une version jamais validée techniquement', async () => {
    const { admin } = creerAdminMemoire()
    await creerSkill(admin)
    await expect(activerOuRestaurerVersionAdmin(admin, acteur, identite.id, 1))
      .rejects.toMatchObject({ code: 'TRANSITION_INVALIDE' })
    const controle = controlerActivation({
      statut: 'brouillon',
      validePar: null,
      valideLe: null,
      methodologieRevueStatut: 'non_revue',
      referencesRevueStatut: 'non_revue',
    }, { validationDuale: false })
    expect(controle.ok).toBe(false)
  })

  test('détail : audit sans contenu et agrégation d’utilisation depuis le Gateway', async () => {
    const { admin, tables } = creerAdminMemoire()
    await creerSkill(admin)
    tables.ia_gateway_logs.push(
      {
        metadata: { skills: [{ id: identite.id, version: 1, empreinte: 'abc' }], skills_mode: 'runtime' },
        created_at: '2026-12-20T10:00:00.000Z',
      },
      {
        metadata: { skills: [{ id: identite.id, version: 1, empreinte: 'abc' }], skills_mode: 'test_admin' },
        created_at: '2026-12-20T11:00:00.000Z',
      },
      { metadata: { skills: [{ id: 'autre', version: 1, empreinte: 'def' }] }, created_at: '2026-12-20T12:00:00.000Z' },
      { metadata: { orchestrateur: true }, created_at: '2026-12-20T13:00:00.000Z' },
    )
    const utilisation = await chargerUtilisationSkills(admin)
    expect(utilisation[identite.id]).toEqual({
      skillId: identite.id,
      total: 2,
      runtime: 1,
      testAdmin: 1,
      dernierUsage: '2026-12-20T11:00:00.000Z',
    })
    const detail = await detailSkillAdmin(admin, identite.id)
    expect(detail.utilisation?.total).toBe(2)
    expect(JSON.stringify(detail.audit)).not.toContain('Analyse la conformité à partir')
  })
})
