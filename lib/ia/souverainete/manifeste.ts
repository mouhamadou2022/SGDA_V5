// lib/ia/souverainete/manifeste.ts
// Manifeste de souveraineté ANACIM : configuration active (sans secret),
// garanties de traitement local-first, et repères de conformité/rollback.
// Utilisable par l'API admin et par le script de vérification.

export interface ManifesteSouverainete {
  produit: string
  version: string
  genereLe: string
  modeleDeploiement: 'local-first'
  garanties: Array<{ code: string; libelle: string; actif: boolean; detail: string }>
  runtime: {
    flags: Record<string, boolean | string>
    fournisseursConfigures: string[]
    fournisseursActifs: string[]
    tacheParDefaut: string
  }
  donnees: {
    promptsJournalises: false
    embeddingsCloud: false
    iaRolesAutorises: string[]
    rolesExclus: string[]
  }
  observations: {
    appelsRecents: number
    appelsLocaux: number
    appelsCloud: number
    partLocale: number
  }
  procedures: Array<{ id: string; titre: string; declencheur: string; action: string }>
}

export interface EntreeManifeste {
  version?: string
  env?: Record<string, string | undefined>
  observations?: { appelsRecents?: number; appelsLocaux?: number; appelsCloud?: number }
}

function estActif(valeur: string | undefined, defaut: boolean): boolean {
  if (valeur === undefined || valeur === '') return defaut
  const v = valeur.trim().toLowerCase()
  if (['false', '0', 'non', 'off', 'no'].includes(v)) return false
  if (['true', '1', 'oui', 'on', 'yes'].includes(v)) return true
  return defaut
}

const FOURNISSEURS: Array<{ id: string; flag: string; cleEnv: string }> = [
  { id: 'ollama', flag: 'IA_ENABLE_OLLAMA', cleEnv: '' },
  { id: 'groq', flag: 'IA_ENABLE_GROQ', cleEnv: 'GROQ_API_KEY' },
  { id: 'openrouter', flag: 'IA_ENABLE_OPENROUTER', cleEnv: 'OPENROUTER_API_KEY' },
  { id: 'deepseek', flag: 'IA_ENABLE_DEEPSEEK', cleEnv: 'DEEPSEEK_API_KEY' },
  { id: 'mistral', flag: 'IA_ENABLE_MISTRAL', cleEnv: 'MISTRAL_API_KEY' },
  { id: 'google_ai', flag: 'IA_ENABLE_GOOGLE_AI', cleEnv: 'GOOGLE_AI_API_KEY' },
  { id: 'cloudflare', flag: 'IA_ENABLE_CLOUDFLARE', cleEnv: 'CLOUDFLARE_AI_KEY' },
  { id: 'huggingface', flag: 'IA_ENABLE_HUGGINGFACE', cleEnv: 'HF_API_KEY' },
]

export function construireManifesteSouverainete(entree: EntreeManifeste = {}): ManifesteSouverainete {
  const env = entree.env || {}
  const gatewayBloque = !estActif(env.IA_GATEWAY_ENABLED, true)
  const agentsActifs = estActif(env.IA_AGENTS_ENABLED, false)
  const mcpActif = estActif(env.IA_MCP_ENABLED, false)
  const skillsActifs = estActif(env.IA_SKILLS_ENABLED, false)
  const localFirst = estActif(env.SGDA_LOCAL_FIRST, true)
  const fournisseursConfigures = FOURNISSEURS
    .filter(f => f.id === 'ollama' ? true : Boolean(env[f.cleEnv]))
    .map(f => f.id)
  const fournisseursActifs = FOURNISSEURS
    .filter(f => estActif(env[f.flag], f.id === 'ollama'))
    .filter(f => f.id === 'ollama' || Boolean(env[f.cleEnv]))
    .map(f => f.id)

  const obs = entree.observations || {}
  const appelsRecents = obs.appelsRecents ?? 0
  const appelsLocaux = obs.appelsLocaux ?? 0
  const appelsCloud = obs.appelsCloud ?? 0
  const partLocale = appelsLocaux + appelsCloud > 0
    ? Math.round((appelsLocaux / (appelsLocaux + appelsCloud)) * 100)
    : 0

  return {
    produit: 'AERORISQ — SGDA ANACIM',
    version: entree.version || env.NEXT_PUBLIC_APP_VERSION || '5.0',
    genereLe: new Date().toISOString(),
    modeleDeploiement: 'local-first',
    garanties: [
      {
        code: 'IA_LOCAL_FIRST',
        libelle: 'Local-first par défaut',
        actif: localFirst && !gatewayBloque,
        detail: 'Ollama local prioritaire ; cloud uniquement selon la politique de la tâche.',
      },
      {
        code: 'AUCUN_PROMPT_EN_BASE',
        libelle: 'Aucun prompt en base',
        actif: true,
        detail: 'ia_gateway_logs ne stocke que des métadonnées, durées, tokens et empreintes.',
      },
      {
        code: 'EMBEDDINGS_LOCAUX',
        libelle: 'Embeddings locaux uniquement',
        actif: true,
        detail: 'Aucun service cloud d’embeddings ; cache ia_rag_embeddings local (Ollama).',
      },
      {
        code: 'IA_ROLES_ANACIM',
        libelle: 'IA réservée aux rôles ANACIM',
        actif: true,
        detail: 'admin, inspector, dg_anacim uniquement ; exploitants et invités exclus.',
      },
      {
        code: 'AGENTS_L2',
        libelle: 'Agents déclaratifs L2',
        actif: agentsActifs,
        detail: 'Composition Skills + RAG + outils MCP lecture seule, versionnée.',
      },
      {
        code: 'MCP_LECTURE_SEULE',
        libelle: 'MCP lecture seule',
        actif: mcpActif,
        detail: 'Aucun outil MCP n’écrit dans SGDA ; allowlist et audit.',
      },
      {
        code: 'SKILLS_GOUVERNES',
        libelle: 'Skills gouvernés et évalués',
        actif: skillsActifs,
        detail: 'Versions, évaluations et rollback via ia_skill_versions.',
      },
      {
        code: 'DONNEES_ANACIM',
        libelle: 'Données hors périmètre protégées',
        actif: true,
        detail: 'RLS par rôle/aérodrome ; aucun dossier détaillé pour le DG ni les exploitants.',
      },
    ],
    runtime: {
      flags: {
        IA_GATEWAY_ENABLED: !gatewayBloque,
        IA_AGENTS_ENABLED: agentsActifs,
        IA_MCP_ENABLED: mcpActif,
        IA_SKILLS_ENABLED: skillsActifs,
        SGDA_LOCAL_FIRST: localFirst,
        IA_GATEWAY_DISABLED: env.IA_GATEWAY_DISABLED || 'false',
      },
      fournisseursConfigures,
      fournisseursActifs,
      tacheParDefaut: env.IA_TACHE_DEFAUT || 'analyse_generique',
    },
    donnees: {
      promptsJournalises: false,
      embeddingsCloud: false,
      iaRolesAutorises: ['admin', 'inspector', 'dg_anacim'],
      rolesExclus: ['dg_operator', 'focal_operator', 'staff_operator', 'guest'],
    },
    observations: { appelsRecents, appelsLocaux, appelsCloud, partLocale },
    procedures: [
      {
        id: 'kill-switch-ia',
        titre: 'Arrêt d’urgence de l’IA',
        declencheur: 'Incident de confidentialité, panne provider ou décision ANACIM.',
        action: 'Positionner IA_GATEWAY_DISABLED=true (ou IA_GATEWAY_ENABLED=false) puis redéployer.',
      },
      {
        id: 'rollback-agent',
        titre: 'Rollback Agents / Skills',
        declencheur: 'Régression constatée après activation d’une version.',
        action: 'Réactiver la version précédente via Paramètres → AERORISQ Agents/MCP ou Skills.',
      },
      {
        id: 'rollback-documents',
        titre: 'Rollback documentaire',
        declencheur: 'Document du Kit erroné ou mise à jour réglementaire incorrecte.',
        action: 'Restaurer la version précédente depuis kit_document_versions puis republier.',
      },
      {
        id: 'rollback-code',
        titre: 'Rollback applicatif',
        declencheur: 'Incident de déploiement.',
        action: 'Redéployer le commit stable précédent (Vercel) ; migrations SQL idempotentes conservées.',
      },
    ],
  }
}
