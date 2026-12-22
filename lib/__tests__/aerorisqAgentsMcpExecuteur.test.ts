// lib/__tests__/aerorisqAgentsMcpExecuteur.test.ts
// Exécution L2 : composition d'Agent (Skills filtrés, RAG, outils MCP),
// aperçu hors flag, exécution Gateway sous flag, métadonnées sans contenu,
// et exécuteur MCP en lecture seule (flag, activation, rôle, audit).

jest.mock('../ia/gateway', () => ({
  executerTacheIA: jest.fn(),
  GatewayIABloqueeError: class GatewayIABloqueeError extends Error {
    code: string
    constructor(code: string, message: string) {
      super(message)
      this.code = code
    }
  },
}))

jest.mock('../ia/knowledge/rechercheHybride', () => ({
  rechercherConnaissancesHybrides: jest.fn(async () => ({
    extraits: [],
    contexte: '## RÉFÉRENCES RÉGLEMENTAIRES DU KIT INSPECTEUR\nContexte RAG simulé.',
    moteur: 'hybride-local',
    stats: { documents: 1, candidats: 0, embeddingsUtilises: 0, modeleEmbeddings: null, dureeMs: 1 },
  })),
}))

import { executerTacheIA } from '../ia/gateway'
import { rechercherConnaissancesHybrides } from '../ia/knowledge/rechercheHybride'
import { creerAgentAdmin, validerTechniquementVersionAgentAdmin, activerOuRestaurerVersionAgentAdmin } from '../ia/agentsL2/adminStore'
import { executerAgentActif, executerAgentAdmin } from '../ia/agentsL2/executeur'
import { executerOutilMcp, ErreurMcp } from '../ia/mcp/executeur'
import type { ContenuAgent } from '../ia/agentsL2/types'

const gatewayMock = executerTacheIA as unknown as jest.Mock
const ragMock = rechercherConnaissancesHybrides as unknown as jest.Mock

type Ligne = Record<string, any>

function creerAdminMemoire() {
  const tables: Record<string, Ligne[]> = {
    ia_agents: [],
    ia_agent_versions: [],
    ia_agent_audit: [],
    ia_skills: [],
    ia_skill_versions: [],
    ia_mcp_tools: [],
    ia_mcp_audit: [],
    kit_documents: [],
    aerodromes: [],
    profils_risque: [],
    ecarts: [],
    surveillances: [],
    dossiers: [],
    evenements_securite: [],
    certifications: [],
    homologations: [],
    plannings: [],
    formations: [],
    ia_gateway_logs: [],
  }
  let sequence = 0
  const maintenant = () => new Date().toISOString()

  function valeurColonne(ligne: Ligne, colonne: string): unknown {
    if (colonne.includes('->')) {
      return colonne.split('->').reduce<unknown>((v, c) => (v && typeof v === 'object' ? (v as Ligne)[c] : undefined), ligne)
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
    if (table === 'ia_mcp_audit') {
      copie.id ??= `mcp-audit-${++sequence}`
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
    const table = tables[etat.table] ?? (tables[etat.table] = [])
    if (etat.mode === 'insert') {
      for (const brute of etat.lignesInsertion ?? []) {
        table.push(defauts(etat.table, brute))
      }
      return { data: null, error: null }
    }
    let cibles = table.filter(ligne => etat.filtres.every(f => correspond(ligne, f)))
    if (etat.mode === 'update') {
      for (const ligne of cibles) Object.assign(ligne, etat.patch)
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
      const etat: Parameters<typeof executer>[0] = { table, mode: 'select', filtres: [] }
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
      builder.eq = (c: string, v: unknown) => { etat.filtres.push(['eq', c, v]); return builder }
      builder.neq = (c: string, v: unknown) => { etat.filtres.push(['neq', c, v]); return builder }
      builder.in = (c: string, v: unknown[]) => { etat.filtres.push(['in', c, v]); return builder }
      builder.is = (c: string, v: unknown) => { etat.filtres.push(['is', c, v]); return builder }
      builder.not = (c: string, o: string, v: unknown) => { etat.filtres.push(['not', c, o, v]); return builder }
      builder.order = (c: string, o?: { ascending?: boolean }) => {
        etat.tri = { colonne: c, ascendant: o?.ascending !== false }
        return builder
      }
      builder.limit = (n: number) => { etat.limite = n; return builder }
      builder.maybeSingle = () => { etat.unique = true; return builder }
      builder.single = () => { etat.unique = true; return builder }
      builder.then = (
        resolve: (v: { data: unknown; error: unknown }) => unknown,
        reject: (e: unknown) => unknown,
      ) => Promise.resolve(executer(etat)).then(resolve, reject)
      return builder
    },
  }
  return { admin: admin as any, tables }
}

function seedSkill(tables: Record<string, Ligne[]>) {
  tables.ia_skills.push({
    id: 'skill_ok',
    nom: 'Méthode OK',
    domaine: 'risque',
    tache_gateway: 'analyse_risque',
    confidentialite_min: 'interne',
    statut: 'actif',
    version_active: 1,
    priorite: 0,
  })
  tables.ia_skill_versions.push({
    id: 'sv-1',
    skill_id: 'skill_ok',
    version: 1,
    instructions: 'Méthode de test détaillée pour la composition Agent.',
    methodologie: [{ ordre: 1, libelle: 'Cadrer', consigne: 'Définir le périmètre.' }],
    references_reglementaires: ['RAS 14'],
    regles_decision: [],
    format_restitution: '## Synthèse',
    declencheurs: ['risque'],
    documents_methodologiques: [
      { type: 'kit_document', documentId: 'doc-public', titre: 'Guide public' },
      { type: 'kit_document', documentId: 'doc-secret', titre: 'Guide secret' },
    ],
    empreinte: 'emp-skill',
    statut: 'actif',
  })
  tables.kit_documents.push(
    { id: 'doc-public', confidentialite: 'public', nom: 'Guide public', titre: 'Guide public', contenu: 'Contenu public OACI.', domaine: 'aga', actif: true },
    { id: 'doc-secret', confidentialite: 'confidentiel', nom: 'Guide secret', titre: 'Guide secret', contenu: 'Contenu confidentiel.', domaine: 'aga', actif: true },
  )
}

const acteurAdmin = { userId: 'user-admin', role: 'admin' }
const contenuAgent: ContenuAgent = {
  instructions: 'Analyse le profil de risque en t’appuyant sur les méthodes et sources fournies.',
  formatRestitution: '## Synthèse\n- Points clés\n## Réserves',
  skills: ['skill_ok'],
  ragActif: true,
  outilsMcp: ['sgda_lister_aerodromes'],
}

async function preparerAgent(admin: any, tables: Record<string, Ligne[]>) {
  await creerAgentAdmin(admin, acteurAdmin, {
    identite: {
      id: 'analyste_risque',
      nom: 'Analyste risque',
      description: 'Test',
      domaine: 'risque',
      tacheGateway: 'analyse_risque',
      confidentialiteMin: 'interne',
      priorite: 5,
    },
    contenu: contenuAgent,
  })
  tables.ia_mcp_tools.push({
    nom: 'sgda_lister_aerodromes',
    actif: true,
    roles_autorises: ['admin', 'inspector'],
  })
}

beforeEach(() => {
  delete process.env.IA_AGENTS_ENABLED
  delete process.env.IA_SKILLS_ENABLED
  delete process.env.IA_MCP_ENABLED
  jest.clearAllMocks()
})

afterEach(() => {
  delete process.env.IA_AGENTS_ENABLED
  delete process.env.IA_SKILLS_ENABLED
  delete process.env.IA_MCP_ENABLED
})

describe('Agents L2 — composition et exécution', () => {
  test('aperçu hors flags : Skills filtrés par confidentialité, RAG, MCP non mobilisable sur brouillon', async () => {
    const { admin, tables } = creerAdminMemoire()
    seedSkill(tables)
    await preparerAgent(admin, tables)

    const res = await executerAgentAdmin(admin, acteurAdmin, {
      agentId: 'analyste_risque',
      requete: 'Analyse le risque du site',
      executer: false,
    })
    expect(res.mode).toBe('apercu')
    expect(res.flags.agentsRuntimeActives).toBe(false)
    expect(res.composition.skillsRetenus).toEqual([
      { id: 'skill_ok', nom: 'Méthode OK', version: 1, empreinte: 'emp-skill' },
    ])
    expect(res.composition.documentsRetires).toBe(2)
    expect(res.prompt).toContain('Guide public')
    expect(res.prompt).not.toContain('Guide secret')
    expect(res.prompt).toContain('Contexte RAG simulé')
    expect(res.prompt).toContain('INSTRUCTIONS DE L’AGENT')
    expect(res.composition.outils[0]).toMatchObject({
      nom: 'sgda_lister_aerodromes',
      actif: true,
      utilisable: false,
    })
    expect(res.composition.outils[0].raison).toContain('non active')
    expect(gatewayMock).not.toHaveBeenCalled()
    expect(ragMock).toHaveBeenCalledTimes(1)
    const docsPasses = ragMock.mock.calls[0][0] as Array<{ id: string }>
    expect(docsPasses.map(d => d.id)).toEqual(['doc-public'])
  })

  test('exécution refusée hors IA_AGENTS_ENABLED', async () => {
    const { admin, tables } = creerAdminMemoire()
    seedSkill(tables)
    await preparerAgent(admin, tables)
    await expect(executerAgentAdmin(admin, acteurAdmin, {
      agentId: 'analyste_risque',
      requete: 'Analyse le risque du site',
      executer: true,
    })).rejects.toMatchObject({ code: 'AGENTS_FLAG_OFF', status: 409 })
    expect(gatewayMock).not.toHaveBeenCalled()
  })

  test('exécution sous flag : Gateway, métadonnées sans contenu, audit, outils MCP si actif', async () => {
    process.env.IA_AGENTS_ENABLED = 'true'
    process.env.IA_MCP_ENABLED = 'true'
    process.env.IA_SKILLS_ENABLED = 'true'
    const { admin, tables } = creerAdminMemoire()
    seedSkill(tables)
    await preparerAgent(admin, tables)
    await validerTechniquementVersionAgentAdmin(admin, acteurAdmin, 'analyste_risque', 1)
    await activerOuRestaurerVersionAgentAdmin(admin, acteurAdmin, 'analyste_risque', 1)
    gatewayMock.mockResolvedValue({
      content: 'Réponse Agent de test.',
      provider: 'ollama',
      model: 'mistral',
      local: true,
      usage: { prompt_tokens: 12, completion_tokens: 6, total_tokens: 18 },
    })

    const res = await executerAgentAdmin(admin, acteurAdmin, {
      agentId: 'analyste_risque',
      requete: 'Analyse le risque du site',
      executer: true,
    })
    expect(res.mode).toBe('execution')
    expect(res.reponse).toBe('Réponse Agent de test.')
    expect(res.composition.outils[0].utilisable).toBe(true)
    expect(res.prompt).toContain('OUTILS MCP AUTORISÉS')
    expect(res.prompt).toContain('sgda_lister_aerodromes')
    expect(gatewayMock).toHaveBeenCalledTimes(1)
    const [tache, , options] = gatewayMock.mock.calls[0]
    expect(tache).toBe('analyse_risque')
    expect(options.metadata.agents).toEqual([
      { id: 'analyste_risque', version: 1, empreinte: expect.stringMatching(/^[0-9a-f]{64}$/) },
    ])
    expect(options.metadata.agents_mode).toBe('test_admin')
    expect(options.metadata.skills).toEqual([
      { id: 'skill_ok', nom: 'Méthode OK', version: 1, empreinte: 'emp-skill' },
    ])
    expect(JSON.stringify(options.metadata)).not.toContain('Analyse le profil')
    expect(JSON.stringify(options.metadata)).not.toContain('Réponse Agent')
    expect(tables.ia_agent_audit.some(a => a.action === 'test_execute')).toBe(true)
    const auditTest = tables.ia_agent_audit.find(a => a.action === 'test_execute')
    expect(JSON.stringify(auditTest?.metadata)).not.toContain('Analyse le profil')
  })

  test('outils MCP non mobilisables si le rôle n’est pas dans l’allowlist', async () => {
    process.env.IA_MCP_ENABLED = 'true'
    const { admin, tables } = creerAdminMemoire()
    seedSkill(tables)
    await preparerAgent(admin, tables)
    tables.ia_mcp_tools[0].roles_autorises = ['inspector']
    const res = await executerAgentAdmin(admin, acteurAdmin, {
      agentId: 'analyste_risque',
      requete: 'Analyse le risque du site',
      executer: false,
    })
    expect(res.composition.outils[0].roleAutorise).toBe(false)
    expect(res.composition.outils[0].utilisable).toBe(false)
  })

  test('runtime : n’exécute jamais un Agent inactif et exécute un Agent actif via la Gateway', async () => {
    process.env.IA_AGENTS_ENABLED = 'true'
    const { admin, tables } = creerAdminMemoire()
    seedSkill(tables)
    await preparerAgent(admin, tables)
    await expect(executerAgentActif(admin, acteurAdmin, {
      agentId: 'analyste_risque',
      requete: 'Analyse le risque du site',
    })).rejects.toMatchObject({ code: 'AGENT_INACTIF', status: 404 })

    await validerTechniquementVersionAgentAdmin(admin, acteurAdmin, 'analyste_risque', 1)
    await activerOuRestaurerVersionAgentAdmin(admin, acteurAdmin, 'analyste_risque', 1)
    gatewayMock.mockResolvedValue({
      content: 'Réponse runtime.',
      provider: 'ollama',
      model: 'mistral',
      local: true,
    })
    const res = await executerAgentActif(admin, acteurAdmin, {
      agentId: 'analyste_risque',
      requete: 'Analyse le risque du site',
    })
    expect(res.reponse).toBe('Réponse runtime.')
    expect(res.validationHumaineRequise).toBe(true)
    expect(tables.ia_agent_audit.some(a => a.action === 'execution')).toBe(true)
    const [, , options] = gatewayMock.mock.calls[0]
    expect(options.metadata.agents_mode).toBe('runtime')
  })
})

describe('MCP L2 — exécuteur lecture seule et audits', () => {
  function seedOutil(tables: Record<string, Ligne[]>, overrides: Partial<Ligne> = {}) {
    tables.ia_mcp_tools.push({
      nom: 'sgda_lister_aerodromes',
      actif: true,
      roles_autorises: ['admin', 'inspector'],
      ...overrides,
    })
  }

  test('refuse hors flag IA_MCP_ENABLED et journalise un échec sans arguments', async () => {
    const { admin, tables } = creerAdminMemoire()
    seedOutil(tables)
    await expect(executerOutilMcp(
      { admin, acteur: acteurAdmin },
      'sgda_lister_aerodromes',
      { limite: 5 },
    )).rejects.toMatchObject({ code: 'MCP_FLAG_OFF', status: 409 })
    expect(tables.ia_mcp_audit).toHaveLength(1)
    expect(tables.ia_mcp_audit[0]).toMatchObject({ action: 'appel_outil', statut: 'echec', code_erreur: 'MCP_FLAG_OFF' })
    expect(JSON.stringify(tables.ia_mcp_audit[0])).not.toContain('limite')
  })

  test('refuse un outil inactif ou un rôle non autorisé', async () => {
    process.env.IA_MCP_ENABLED = 'true'
    const { admin, tables } = creerAdminMemoire()
    seedOutil(tables, { actif: false })
    await expect(executerOutilMcp(
      { admin, acteur: acteurAdmin },
      'sgda_lister_aerodromes',
      {},
    )).rejects.toMatchObject({ code: 'OUTIL_INACTIF', status: 403 })

    tables.ia_mcp_tools[0].actif = true
    await expect(executerOutilMcp(
      { admin, acteur: { userId: 'u2', role: 'guest' } },
      'sgda_lister_aerodromes',
      {},
    )).rejects.toBeInstanceOf(ErreurMcp)
  })

  test('outil dossiers jamais ouvert à dg_anacim même si la base le tente', async () => {
    process.env.IA_MCP_ENABLED = 'true'
    const { admin, tables } = creerAdminMemoire()
    tables.ia_mcp_tools.push({
      nom: 'sgda_lister_dossiers',
      actif: true,
      roles_autorises: ['dg_anacim'],
    })
    await expect(executerOutilMcp(
      { admin, acteur: { userId: 'u-dg', role: 'dg_anacim' } },
      'sgda_lister_dossiers',
      {},
    )).rejects.toMatchObject({ code: 'ROLE_NON_AUTORISE', status: 403 })
  })

  test('exécute sgda_lister_aerodromes et audite sans résultat', async () => {
    process.env.IA_MCP_ENABLED = 'true'
    const { admin, tables } = creerAdminMemoire()
    seedOutil(tables)
    tables.aerodromes.push(
      { id: 'aero-1', code_oaci: 'GOOY', nom: 'Dakar-Yoff', type: 'international', region: 'Dakar', departement: 'DNSA', statut: 'actif', maturite_sgs: 72, deleted_at: null },
      { id: 'aero-2', code_oaci: 'GOSS', nom: 'Saint-Louis', type: 'national', region: 'Saint-Louis', departement: 'DNA', statut: 'actif', maturite_sgs: 40, deleted_at: null },
    )
    tables.profils_risque.push({ aerodrome_id: 'aero-1', score_global: 64.26, niveau: 'ELEVE', tendance: 'stable', c1: 55.5 })
    const resultat = await executerOutilMcp(
      { admin, acteur: acteurAdmin },
      'sgda_lister_aerodromes',
      { limite: 10 },
    ) as { aerodromes: Array<Record<string, unknown>>; total_filtre: number }
    expect(resultat.total_filtre).toBe(2)
    expect(resultat.aerodromes.find(a => a.code_oaci === 'GOOY')).toMatchObject({
      score_global: 64.3,
      niveau: 'ELEVE',
    })
    const audit = tables.ia_mcp_audit.find(a => a.statut === 'succes')
    expect(audit).toMatchObject({ action: 'appel_outil', outil: 'sgda_lister_aerodromes' })
    expect(audit?.metadata ?? null).toBeNull()
    expect(JSON.stringify(audit)).not.toContain('GOOY')
  })

  test('valide les arguments et refuse un paramètre inattendu', async () => {
    process.env.IA_MCP_ENABLED = 'true'
    const { admin, tables } = creerAdminMemoire()
    seedOutil(tables)
    await expect(executerOutilMcp(
      { admin, acteur: acteurAdmin },
      'sgda_lister_aerodromes',
      { sql: 'drop table x' },
    )).rejects.toMatchObject({ code: 'ARGUMENTS_INVALIDES', status: 422 })
    await expect(executerOutilMcp(
      { admin, acteur: acteurAdmin },
      'sgda_tool_inconnu',
      {},
    )).rejects.toMatchObject({ code: 'OUTIL_INCONNU', status: 404 })
  })

  test('outils étendus : événements, certification/homologation, planning et formations', async () => {
    process.env.IA_MCP_ENABLED = 'true'
    const { admin, tables } = creerAdminMemoire()
    tables.aerodromes.push(
      { id: 'aero-gott', code_oaci: 'GOTT', nom: 'Aéroport de Tambacounda', deleted_at: null },
    )
    tables.ia_mcp_tools.push(
      { nom: 'sgda_lister_evenements', actif: true, roles_autorises: ['admin', 'inspector', 'dg_anacim'] },
      { nom: 'sgda_certifications_homologations', actif: true, roles_autorises: ['admin', 'inspector', 'dg_anacim'] },
      { nom: 'sgda_etat_planning', actif: true, roles_autorises: ['admin', 'inspector', 'dg_anacim'] },
      { nom: 'sgda_lister_formations', actif: true, roles_autorises: ['admin', 'inspector', 'dg_anacim'] },
    )
    tables.evenements_securite.push(
      { id: 'ev1', aerodrome_id: 'aero-gott', reference: 'EVT-2026-01', type: 'incursion', gravite: 'critique', date: '2026-12-01', heure: '10:00', localisation: 'Piste 06/24', description: 'Incursion constatée', statut: 'analyse' },
      { id: 'ev2', aerodrome_id: 'aero-gott', reference: 'EVT-2026-02', type: 'fod', gravite: 'faible', date: '2026-11-15', heure: '09:00', localisation: 'Aire de trafic', description: 'FOD', statut: 'cloture' },
    )
    tables.certifications.push(
      { id: 'cert1', aerodrome_id: 'aero-gott', reference: 'CERT-GOTT-2026', phase_active: 3, statut_global: 'en_cours', numero_cert: null, date_expiration: '2027-06-30', updated_at: '2026-12-10T00:00:00Z' },
    )
    tables.homologations.push(
      { id: 'homo1', aerodrome_id: 'aero-gott', reference: 'HOMO-GOTT-2026', phase_active: 2, statut_global: 'en_cours', numero_decision: null, date_expiration: null, updated_at: '2026-12-09T00:00:00Z' },
    )
    tables.plannings.push(
      { id: 'p1', aerodrome_id: 'aero-gott', type: 'periodique', statut: 'planifiee', priorite: 'haute', date_debut: '2027-01-15T00:00:00Z', date_fin: '2027-01-17T00:00:00Z', annee_cible: 2027, est_proposition: false, deleted_at: null },
    )
    tables.formations.push(
      { id: 'f1', reference: 'FORM-2026-01', titre: 'SSLIA', type: 'continue', domaines: ['SLI'], date: '2026-11-02', duree_heures: 14, lieu: 'Dakar', formateur: 'ANACIM', participants: ['u1', 'u2'], statut: 'terminee', deleted_at: null },
    )

    const evts = await executerOutilMcp(
      { admin, acteur: { userId: 'u1', role: 'inspector' } },
      'sgda_lister_evenements',
      { site: 'GOTT', gravite: 'critique' },
    ) as { total: number; evenements: Array<Record<string, unknown>>; repartition_gravite: Record<string, number> }
    expect(evts.total).toBe(1)
    expect(evts.evenements[0]).toMatchObject({ site: 'GOTT', reference: 'EVT-2026-01', gravite: 'critique' })
    expect(evts.repartition_gravite).toEqual({ critique: 1 })

    const certs = await executerOutilMcp(
      { admin, acteur: { userId: 'u1', role: 'inspector' } },
      'sgda_certifications_homologations',
      { site: 'GOTT' },
    ) as { total_certifications: number; total_homologations: number; certifications: Array<Record<string, unknown>> }
    expect(certs.total_certifications).toBe(1)
    expect(certs.total_homologations).toBe(1)
    expect(certs.certifications[0]).toMatchObject({ site: 'GOTT', reference: 'CERT-GOTT-2026', phase_active: 3 })

    const planning = await executerOutilMcp(
      { admin, acteur: { userId: 'u1', role: 'inspector' } },
      'sgda_etat_planning',
      { annee: 2027 },
    ) as { total: number; plannings: Array<Record<string, unknown>> }
    expect(planning.total).toBe(1)
    expect(planning.plannings[0]).toMatchObject({ site: 'GOTT', annee_cible: 2027, est_proposition: false })

    const formations = await executerOutilMcp(
      { admin, acteur: { userId: 'u1', role: 'inspector' } },
      'sgda_lister_formations',
      { statut: 'terminee' },
    ) as { total: number; formations: Array<Record<string, unknown>> }
    expect(formations.total).toBe(1)
    expect(formations.formations[0]).toMatchObject({ reference: 'FORM-2026-01', nb_participants: 2 })
  })

  test('détail dossier et détail certification/homologation : lecture seule et rôles stricts', async () => {
    process.env.IA_MCP_ENABLED = 'true'
    const { admin, tables } = creerAdminMemoire()
    tables.aerodromes.push({ id: 'aero-gott', code_oaci: 'GOTT', nom: 'Aéroport de Tambacounda', deleted_at: null })
    tables.ia_mcp_tools.push(
      { nom: 'sgda_lister_dossiers', actif: true, roles_autorises: ['admin', 'inspector', 'dg_anacim'] },
      { nom: 'sgda_detail_dossier', actif: true, roles_autorises: ['admin', 'inspector', 'dg_anacim'] },
      { nom: 'sgda_detail_certification_homologation', actif: true, roles_autorises: ['admin', 'inspector', 'dg_anacim'] },
    )
    tables.dossiers.push({
      id: 'dos-1',
      reference: 'DOS-GOTT-2026-01',
      titre: 'Instruction demande de certification',
      categorie: 'reglementaire',
      statut: 'en_cours',
      progression: 60,
      date_instruction: '2026-10-01',
      date_limite: '2026-12-31',
      instructions: 'Vérifier les documents réglementaires.',
      aerodrome_id: 'aero-gott',
      fichiers: [{ nom: 'demande.pdf', type: 'application/pdf', taille: 1200, date_upload: '2026-10-01', ocr_extracted: true }],
      assignments: [{ inspecteur_nom: 'Inspecteur A', statut: 'en_cours', progression: 60, date_attribution: '2026-10-02' }],
      checklist_traitement: [{ id: 'i1', numero: '01', reference_reglementaire: 'RAS 14', point_verification: 'Vérifier la piste', prediction: 'SA', resultat: 'SA', confiance: 88 }],
      analyses_ia: { 'demande.pdf': { nom_fichier: 'demande.pdf', score_global: 78, confiance: 82, references_reglementaires: ['RAS 14'], reserves: [], recommandations: ['Compléter le plan'], analyse_le: '2026-10-03' } },
      historique: [{ date: '2026-10-01', action: 'creation', utilisateur: 'Admin', commentaire: 'Création' }],
      updated_at: '2026-12-01T00:00:00Z',
      created_at: '2026-10-01T00:00:00Z',
    })
    tables.certifications.push({
      id: 'cert1', aerodrome_id: 'aero-gott', reference: 'CERT-GOTT-2026', phase_active: 2,
      statut_global: 'en_cours', phases_data: {
        phase1: { statut: 'favorable', inspecteur_commentaires: 'Dossier recevable' },
        phase2: { statut: 'en_cours', completude: 55, documents: { formulaire_demande_formelle: true, plan_manuel: false } },
      },
    })

    // Liste avec recherche par référence.
    const liste = await executerOutilMcp(
      { admin, acteur: { userId: 'u1', role: 'inspector' } },
      'sgda_lister_dossiers',
      { recherche: 'GOTT-2026' },
    ) as { total: number }
    expect(liste.total).toBe(1)

    const detail = await executerOutilMcp(
      { admin, acteur: { userId: 'u1', role: 'inspector' } },
      'sgda_detail_dossier',
      { dossier: 'DOS-GOTT-2026-01' },
    ) as { dossier: Record<string, any> }
    expect(detail.dossier).toMatchObject({ reference: 'DOS-GOTT-2026-01', site: 'GOTT', progression: 60 })
    expect(detail.dossier.checklist.items[0]).toMatchObject({ numero: '01', resultat: 'SA' })
    expect(detail.dossier.analyses_ia[0]).toMatchObject({ fichier: 'demande.pdf', score_global: 78 })

    const detailCert = await executerOutilMcp(
      { admin, acteur: { userId: 'u1', role: 'inspector' } },
      'sgda_detail_certification_homologation',
      { type: 'certification', dossier: 'CERT-GOTT-2026' },
    ) as { dossier: Record<string, any> }
    expect(detailCert.dossier.phases.phase1).toMatchObject({ statut: 'favorable' })
    expect(detailCert.dossier.documents_non_fournis).toEqual(['plan_manuel'])

    // Le DG ne doit jamais accéder aux dossiers détaillés même si la base tente de l'ouvrir.
    await expect(executerOutilMcp(
      { admin, acteur: { userId: 'u-dg', role: 'dg_anacim' } },
      'sgda_detail_dossier',
      { dossier: 'DOS-GOTT-2026-01' },
    )).rejects.toMatchObject({ code: 'ROLE_NON_AUTORISE', status: 403 })
    await expect(executerOutilMcp(
      { admin, acteur: { userId: 'u-dg', role: 'dg_anacim' } },
      'sgda_detail_certification_homologation',
      { type: 'certification', dossier: 'CERT-GOTT-2026' },
    )).rejects.toMatchObject({ code: 'ROLE_NON_AUTORISE', status: 403 })
  })
})
