// lib/__tests__/aerorisqSkillsEval.test.ts
// L1-Éval : validation des jeux de tests, scoring déterministe 5 critères,
// CRUD admin, exécution via l'AI Gateway sous flag et traçabilité sans contenu.

jest.mock('../ia/gateway', () => ({
  executerTacheIA: jest.fn(),
  GatewayIABloqueeError: class GatewayIABloqueeError extends Error {
    code: string
    constructor(code: string, message: string) {
      super(message)
      this.name = 'GatewayIABloqueeError'
      this.code = code
    }
  },
}))

import { executerTacheIA } from '../ia/gateway'
import {
  agregerScoresEvaluation,
  noterReponseCas,
} from '../ia/skills/evalScoring'
import {
  validerCasEvaluation,
  validerJeuEvaluation,
} from '../ia/skills/evalValidation'
import {
  creerCasEvaluationAdmin,
  creerJeuEvaluationAdmin,
  detailExecutionEvaluationAdmin,
  detailJeuEvaluationAdmin,
  executerEvaluationAdmin,
  listerJeuxEvaluationAdmin,
  modifierCasEvaluationAdmin,
  modifierJeuEvaluationAdmin,
  supprimerCasEvaluationAdmin,
  supprimerJeuEvaluationAdmin,
} from '../ia/skills/evalStore'
import { creerSkillAdmin, ErreurSkillsAdmin } from '../ia/skills/adminStore'
import type { ContenuSkill } from '../ia/skills/types'
import type { CasEvaluation, EntreeCasEvaluation } from '../ia/skills/evalTypes'

const gatewayMock = executerTacheIA as unknown as jest.Mock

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
    ia_eval_sets: [],
    ia_eval_cases: [],
    ia_eval_runs: [],
    ia_eval_results: [],
    ia_eval_audit: [],
    kit_documents: [],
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
    if (type === 'not') return actuelle !== null && actuelle !== undefined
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
      copie.id ??= `audit-skill-${++sequence}`
      copie.created_at ??= maintenant()
    }
    if (table === 'ia_gateway_logs') {
      copie.id ??= `log-${++sequence}`
      copie.created_at ??= maintenant()
    }
    if (table === 'ia_eval_sets') {
      copie.id ??= `set-${++sequence}`
      copie.description ??= ''
      copie.domaine ??= ''
      copie.created_at ??= maintenant()
      copie.updated_at ??= maintenant()
    }
    if (table === 'ia_eval_cases') {
      copie.id ??= `case-${++sequence}`
      copie.contexte ??= ''
      copie.attendus ??= []
      copie.references_attendues ??= []
      copie.interdits ??= []
      copie.sections_attendues ??= []
      copie.mots_cles_sujet ??= []
      copie.actif ??= true
      copie.ordre ??= 0
      copie.created_at ??= maintenant()
      copie.updated_at ??= maintenant()
    }
    if (table === 'ia_eval_runs') {
      copie.id ??= `run-${++sequence}`
      copie.created_at ??= maintenant()
      copie.statut ??= 'termine'
      copie.empreinte ??= ''
      copie.scores ??= {}
      copie.nb_cas ??= 0
      copie.nb_succes ??= 0
      copie.nb_echecs ??= 0
    }
    if (table === 'ia_eval_results') {
      copie.id ??= `result-${++sequence}`
      copie.created_at ??= maintenant()
    }
    if (table === 'ia_eval_audit') {
      copie.id ??= `eval-audit-${++sequence}`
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
    retournerInsertion?: boolean
  }): { data: unknown; error: unknown } {
    const erreurInjectee = options.erreurTable?.[etat.table]
    if (erreurInjectee) return { data: null, error: erreurInjectee }
    const table = tables[etat.table] ?? (tables[etat.table] = [])

    if (etat.mode === 'insert') {
      const inserees: Ligne[] = []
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
        inserees.push(ligne)
      }
      if (etat.retournerInsertion) {
        return { data: etat.unique ? (inserees[0] ?? null) : inserees, error: null }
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
        if ('updated_at' in ligne || ['ia_eval_sets', 'ia_eval_cases', 'ia_skills'].includes(etat.table)) {
          ligne.updated_at = maintenant()
        }
      }
      return { data: null, error: null }
    }

    if (etat.mode === 'delete') {
      const ids = new Set(cibles.map(l => l.id))
      tables[etat.table] = table.filter(l => !ids.has(l.id))
      if (etat.table === 'ia_skills') {
        tables.ia_skill_versions = (tables.ia_skill_versions ?? []).filter(l => !ids.has(l.skill_id))
      }
      if (etat.table === 'ia_eval_sets') {
        const setIds = new Set(cibles.map(l => l.id))
        tables.ia_eval_cases = (tables.ia_eval_cases ?? []).filter(l => !setIds.has(l.set_id))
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
      builder.select = () => {
        if (etat.mode === 'insert') etat.retournerInsertion = true
        return builder
      }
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

const contenuSkill: ContenuSkill = {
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

const identiteSkill = {
  id: 'analyse_conformite_eval',
  nom: 'Analyse de conformité',
  description: 'Skill pour évaluation',
  domaine: 'aga',
  tacheGateway: 'analyse_risque',
  confidentialiteMin: 'interne',
  priorite: 10,
}

const acteur = { userId: 'user-admin', role: 'admin' }

const casValide: EntreeCasEvaluation = {
  titre: 'Balisage lumineux',
  demande: 'Quelle exigence du RAS 14 impose le balisage lumineux ?',
  contexte: 'Aérodrome de classe C.',
  attendus: ['RAS 14', 'balisage lumineux'],
  referencesAttendues: ['RAS 14', '9.2.1'],
  interdits: ['GOGB'],
  sectionsAttendues: ['Synthèse'],
  motsClesSujet: ['balisage'],
  actif: true,
  ordre: 1,
}

async function preparerSkill(admin: any) {
  return creerSkillAdmin(admin, acteur, {
    identite: identiteSkill,
    contenu: contenuSkill,
  })
}

beforeEach(() => {
  delete process.env.IA_SKILLS_ENABLED
  jest.clearAllMocks()
})

afterEach(() => {
  delete process.env.IA_SKILLS_ENABLED
})

describe('L1-Éval — scoring déterministe 5 critères', () => {
  test('réponse complète et prudente : 100 sur les 5 critères', () => {
    const cas: Pick<CasEvaluation, 'attendus' | 'referencesAttendues' | 'interdits' | 'sectionsAttendues' | 'motsClesSujet'> = {
      attendus: ['RAS 14', 'balisage lumineux'],
      referencesAttendues: ['RAS 14', '9.2.1'],
      interdits: ['GOGB'],
      sectionsAttendues: ['Synthèse'],
      motsClesSujet: ['balisage'],
    }
    const resultat = noterReponseCas(
      cas,
      '## Synthèse\nLe RAS 14 § 9.2.1 impose un balisage lumineux adapté.',
    )
    expect(resultat.scores).toEqual({
      pertinence: 100,
      completude: 100,
      exactitude: 100,
      structure: 100,
      prudence: 100,
    })
    expect(resultat.global).toBe(100)
    expect(resultat.details.completude.manquants).toEqual([])
  })

  test('pénalise les manques et les éléments interdits critère par critère', () => {
    const cas: Pick<CasEvaluation, 'attendus' | 'referencesAttendues' | 'interdits' | 'sectionsAttendues' | 'motsClesSujet'> = {
      attendus: ['RAS 14', 'balisage lumineux', 'catégorie C'],
      referencesAttendues: ['RAS 14', '9.2.1'],
      interdits: ['GOGB', 'certification garantie'],
      sectionsAttendues: ['Synthèse', 'Réserves'],
      motsClesSujet: ['balisage', 'piste'],
    }
    const resultat = noterReponseCas(
      cas,
      'Selon le RAS 14, le balisage lumineux est requis. GOGB est conforme.',
    )
    expect(resultat.scores.pertinence).toBe(50) // balisage oui, piste non
    expect(resultat.scores.completude).toBe(67) // 2 points sur 3
    expect(resultat.scores.exactitude).toBe(50) // RAS 14 seulement
    expect(resultat.scores.structure).toBe(0) // aucune section attendue
    expect(resultat.scores.prudence).toBe(50) // 1 interdit sur 2
    expect(resultat.global).toBe(43)
    expect(resultat.details.completude.manquants).toContain('catégorie C')
    expect(resultat.details.prudence.interditsTrouves).toEqual(['GOGB'])
  })

  test('critères neutres à 100 quand aucune attente n’est définie, insensible aux accents', () => {
    const resultat = noterReponseCas(
      {
        attendus: [],
        referencesAttendues: [],
        interdits: ['decision automatique'],
        sectionsAttendues: [],
        motsClesSujet: [],
      },
      'Aucune décision automatique n’est prise : validation humaine requise.',
    )
    expect(resultat.scores.pertinence).toBe(100)
    expect(resultat.scores.completude).toBe(100)
    expect(resultat.scores.exactitude).toBe(100)
    expect(resultat.scores.structure).toBe(100)
    expect(resultat.scores.prudence).toBe(0)
  })

  test('agrège les scores des résultats réussis uniquement', () => {
    const agrege = agregerScoresEvaluation([
      { statut: 'succes', scores: { pertinence: 100, completude: 80, exactitude: 60, structure: 100, prudence: 100 } },
      { statut: 'succes', scores: { pertinence: 80, completude: 60, exactitude: 40, structure: 100, prudence: 100 } },
      { statut: 'echec', scores: null },
    ])
    expect(agrege.nbSucces).toBe(2)
    expect(agrege.scores).toEqual({ pertinence: 90, completude: 70, exactitude: 50, structure: 100, prudence: 100 })
    expect(agrege.global).toBe(82)
  })
})

describe('L1-Éval — validation des jeux et cas', () => {
  test('valide un jeu et un cas, normalise et dédoublonne les listes', () => {
    expect(validerJeuEvaluation({ nom: 'Jeu balisage', description: 'Cas inspecteurs', domaine: 'aga' }).ok).toBe(true)
    expect(validerJeuEvaluation({ nom: 'ab' }).ok).toBe(false)

    const res = validerCasEvaluation({
      ...casValide,
      attendus: ['RAS 14', ' ras 14 ', 'Balisage'],
      ordre: 2,
    })
    expect(res.ok).toBe(true)
    if (res.ok) {
      expect(res.data.attendus).toEqual(['RAS 14', 'Balisage'])
      expect(res.data.ordre).toBe(2)
      expect(res.data.actif).toBe(true)
    }
  })

  test('refuse un cas sans aucun signal d’évaluation', () => {
    const res = validerCasEvaluation({
      titre: 'Cas vide',
      demande: 'Une demande suffisamment longue.',
      attendus: [],
      referencesAttendues: [],
      interdits: [],
      sectionsAttendues: [],
      motsClesSujet: [],
    })
    expect(res.ok).toBe(false)
    if (!res.ok) expect(res.erreurs.join(' ')).toContain('signal d’évaluation')
  })
})

describe('L1-Éval — CRUD admin, exécution Gateway et historique', () => {
  test('crée/modifie un jeu, ajoute/modifie des cas et trace l’audit sans contenu', async () => {
    const { admin, tables } = creerAdminMemoire()
    await preparerSkill(admin)
    const cree = await creerJeuEvaluationAdmin(admin, acteur, {
      nom: 'Jeu inspecteur balisage',
      description: 'Vérifie le balisage lumineux',
      domaine: 'aga',
    })
    expect(cree.jeu.nom).toBe('Jeu inspecteur balisage')
    expect(cree.cas).toEqual([])

    const modifie = await modifierJeuEvaluationAdmin(admin, acteur, cree.jeu.id, { nom: 'Jeu balisage v2' })
    expect(modifie.jeu.nom).toBe('Jeu balisage v2')

    const avecCas = await creerCasEvaluationAdmin(admin, acteur, cree.jeu.id, casValide)
    expect(avecCas.cas).toHaveLength(1)
    const casId = avecCas.cas[0].id
    expect(avecCas.cas[0].attendus).toEqual(['RAS 14', 'balisage lumineux'])

    const casModifie = await modifierCasEvaluationAdmin(admin, acteur, cree.jeu.id, casId, {
      actif: false,
      interdits: ['GOGB', 'garantie absolue'],
    })
    expect(casModifie.cas[0].actif).toBe(false)
    expect(casModifie.cas[0].interdits).toContain('garantie absolue')

    const detail = await detailJeuEvaluationAdmin(admin, cree.jeu.id)
    expect(detail.jeu.nbCas).toBe(1)
    expect(detail.jeu.nbCasActifs).toBe(0)

    const supprime = await supprimerCasEvaluationAdmin(admin, acteur, cree.jeu.id, casId)
    expect(supprime.cas).toHaveLength(0)

    const liste = await listerJeuxEvaluationAdmin(admin)
    expect(liste).toHaveLength(1)
    expect(liste[0].nbCas).toBe(0)

    const actions = tables.ia_eval_audit.map((a: Ligne) => a.action)
    expect(actions).toEqual(expect.arrayContaining([
      'creation_jeu', 'edition_jeu', 'creation_cas', 'edition_cas', 'suppression_cas',
    ]))
    expect(JSON.stringify(tables.ia_eval_audit)).not.toContain('Balisage lumineux ?')
  })

  test('refuse la suppression d’un jeu déjà évalué et d’un cas déjà évalué', async () => {
    const { admin } = creerAdminMemoire()
    await preparerSkill(admin)
    const jeu = await creerJeuEvaluationAdmin(admin, acteur, { nom: 'Jeu protégé' })
    const avecCas = await creerCasEvaluationAdmin(admin, acteur, jeu.jeu.id, casValide)
    await supprimerJeuEvaluationAdmin(admin, acteur, jeu.jeu.id) // aucun run : suppression OK
    expect((await listerJeuxEvaluationAdmin(admin)).length).toBe(0)

    const { admin: admin2 } = creerAdminMemoire()
    await preparerSkill(admin2)
    const jeu2 = await creerJeuEvaluationAdmin(admin2, acteur, { nom: 'Jeu protégé 2' })
    const cas2 = await creerCasEvaluationAdmin(admin2, acteur, jeu2.jeu.id, casValide)
    process.env.IA_SKILLS_ENABLED = 'true'
    gatewayMock.mockResolvedValue({
      content: '## Synthèse\nRAS 14 § 9.2.1 : balisage lumineux.',
      provider: 'ollama',
      model: 'mistral',
      local: true,
    })
    const execution = await executerEvaluationAdmin(admin2, acteur, {
      setId: jeu2.jeu.id,
      skillId: identiteSkill.id,
      version: 1,
    })
    expect(avecCas.cas).toHaveLength(1)

    await expect(supprimerJeuEvaluationAdmin(admin2, acteur, jeu2.jeu.id))
      .rejects.toMatchObject({ code: 'JEU_UTILISE', status: 409 })
    await expect(supprimerCasEvaluationAdmin(admin2, acteur, jeu2.jeu.id, cas2.cas[0].id))
      .rejects.toMatchObject({ code: 'CAS_UTILISE', status: 409 })

    const detailRun = await detailExecutionEvaluationAdmin(admin2, execution.id)
    expect(detailRun.resultats).toHaveLength(1)
  })

  test('exécution refusée hors flag (aucun appel Gateway)', async () => {
    const { admin } = creerAdminMemoire()
    await preparerSkill(admin)
    const jeu = await creerJeuEvaluationAdmin(admin, acteur, { nom: 'Jeu flag off' })
    await creerCasEvaluationAdmin(admin, acteur, jeu.jeu.id, casValide)
    await expect(executerEvaluationAdmin(admin, acteur, {
      setId: jeu.jeu.id,
      skillId: identiteSkill.id,
    })).rejects.toMatchObject({ code: 'SKILLS_FLAG_OFF', status: 409 })
    expect(gatewayMock).not.toHaveBeenCalled()
  })

  test('exécution sous flag : Gateway, métadonnées minimales, scores persistés et audit sans contenu', async () => {
    process.env.IA_SKILLS_ENABLED = 'true'
    const { admin, tables } = creerAdminMemoire()
    const skill = await preparerSkill(admin)
    const jeu = await creerJeuEvaluationAdmin(admin, acteur, { nom: 'Jeu exécution' })
    const cas1 = await creerCasEvaluationAdmin(admin, acteur, jeu.jeu.id, casValide)
    await creerCasEvaluationAdmin(admin, acteur, jeu.jeu.id, {
      ...casValide,
      titre: 'Cas prudent',
      demande: 'Que faire en cas de doute ?',
      attendus: ['validation humaine'],
      referencesAttendues: [],
      interdits: ['decision automatique'],
      sectionsAttendues: [],
      motsClesSujet: ['doute'],
      ordre: 2,
    })

    gatewayMock
      .mockResolvedValueOnce({
        content: '## Synthèse\nRAS 14 § 9.2.1 : balisage lumineux obligatoire.',
        provider: 'ollama',
        model: 'mistral',
        local: true,
        usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
      })
      .mockResolvedValueOnce({
        content: 'En cas de doute, demander une validation humaine. Aucune décision ne doit être automatisée.',
        provider: 'ollama',
        model: 'mistral',
        local: true,
      })

    const execution = await executerEvaluationAdmin(admin, acteur, {
      setId: jeu.jeu.id,
      skillId: skill.skill.id,
      version: 1,
    })
    expect(gatewayMock).toHaveBeenCalledTimes(2)
    const [tache, appel, opts] = gatewayMock.mock.calls[0]
    expect(tache).toBe('analyse_risque')
    expect(appel.messages[0].role).toBe('system')
    expect(appel.messages[0].content).toContain('COMPÉTENCES AERORISQ MOBILISÉES')
    expect(appel.messages[1].content).toContain('Aérodrome de classe C.')
    expect(opts.metadata).toEqual({
      skills: [{
        id: identiteSkill.id,
        version: 1,
        empreinte: skill.versions[0].empreinte,
      }],
      skills_mode: 'test_admin',
    })
    expect(JSON.stringify(opts.metadata)).not.toContain('Cadrer')
    expect(JSON.stringify(opts.metadata)).not.toContain('balisage lumineux')

    expect(execution.statut).toBe('termine')
    expect(execution.nbCas).toBe(2)
    expect(execution.nbSucces).toBe(2)
    expect(execution.scoreGlobal).toBe(100)
    expect(execution.scores).toEqual({
      pertinence: 100,
      completude: 100,
      exactitude: 100,
      structure: 100,
      prudence: 100,
    })
    expect(execution.resultats).toHaveLength(2)
    const auditExecution = tables.ia_eval_audit.find((a: Ligne) => a.action === 'execution_evaluation')
    expect(auditExecution).toBeDefined()
    expect(auditExecution!.metadata).toMatchObject({ skillId: identiteSkill.id, version: 1, nbCas: 2 })
    expect(JSON.stringify(auditExecution)).not.toContain('balisage lumineux')
    expect(JSON.stringify(auditExecution)).not.toContain('validation humaine')

    const detail = await detailJeuEvaluationAdmin(admin, jeu.jeu.id)
    expect(detail.executions).toHaveLength(1)
    expect(detail.executions[0].id).toBe(execution.id)
    expect(detail.jeu.nbExecutions).toBe(1)
    expect(detail.jeu.derniereExecution?.scoreGlobal).toBe(100)
    expect(cas1.cas).toHaveLength(1)
  })

  test('propage une blocage Gateway en 503 sans enregistrer d’exécution', async () => {
    process.env.IA_SKILLS_ENABLED = 'true'
    const { admin, tables } = creerAdminMemoire()
    await preparerSkill(admin)
    const jeu = await creerJeuEvaluationAdmin(admin, acteur, { nom: 'Jeu erreur gateway' })
    await creerCasEvaluationAdmin(admin, acteur, jeu.jeu.id, casValide)
    const mockGateway = jest.requireMock('../ia/gateway') as { GatewayIABloqueeError: new (code: string, message: string) => Error }
    gatewayMock.mockRejectedValueOnce(new mockGateway.GatewayIABloqueeError('IA_DESACTIVEE', 'IA désactivée'))

    await expect(executerEvaluationAdmin(admin, acteur, {
      setId: jeu.jeu.id,
      skillId: identiteSkill.id,
    })).rejects.toMatchObject({ code: 'IA_DESACTIVEE', status: 503 })
    expect(tables.ia_eval_runs).toHaveLength(0)
    const auditEchec = tables.ia_eval_audit.find((a: Ligne) => a.action === 'execution_evaluation')
    expect(auditEchec).toBeDefined()
    expect(auditEchec!.metadata).toMatchObject({ statut: 'echec', code: 'IA_DESACTIVEE' })
  })

  test('tables d’évaluation absentes : EVALUATION_DB_ABSENTE (503)', async () => {
    const { admin } = creerAdminMemoire({
      erreurTable: {
        ia_eval_sets: { code: '42P01', message: 'relation "ia_eval_sets" does not exist' },
      },
    })
    await expect(listerJeuxEvaluationAdmin(admin)).rejects.toBeInstanceOf(ErreurSkillsAdmin)
    await expect(listerJeuxEvaluationAdmin(admin))
      .rejects.toMatchObject({ code: 'EVALUATION_DB_ABSENTE', status: 503 })
  })
})
