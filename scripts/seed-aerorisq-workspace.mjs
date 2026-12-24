// scripts/seed-aerorisq-workspace.mjs
// Initialise réellement l'espace AERORISQ WORKPLACE dans Supabase :
//  - les Skills réels issus de lib/ia/skills/seed/*.json, actifs (version 1),
//    dont les 4 Skills de rapport (méthodologie, résultats/graphiques, décision,
//    évolution de l'aérodrome) ;
//  - 6 Agents déclaratifs L2 actifs (dont Rapport & aide à la décision et
//    Analyse de performance) composant ces Skills + RAG + outils MCP ;
//  - 11 outils MCP en lecture seule activés avec allowlist de rôles ;
//  - flags runtime Agents & MCP actifs dans app_settings.
// Idempotent : ne remplace pas une version déjà présente. À lancer avec
// NEXT_PUBLIC_SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY dans .env.local.
//
// Usage : node scripts/seed-aerorisq-workspace.mjs

import fs from 'fs'
import path from 'path'
import crypto from 'crypto'
import { fileURLToPath } from 'url'
import dotenv from 'dotenv'
import { createClient } from '@supabase/supabase-js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
dotenv.config({ path: path.resolve(__dirname, '..', '.env.local'), quiet: true })

const url = process.env.NEXT_PUBLIC_SUPABASE_URL
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
if (!url || !serviceKey) {
  console.error('NEXT_PUBLIC_SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY requis (.env.local).')
  process.exit(1)
}
const sb = createClient(url, serviceKey, { auth: { persistSession: false } })
const DOSSIER_SEED = path.resolve(__dirname, '..', 'lib', 'ia', 'skills', 'seed')
const maintenant = new Date().toISOString()

function canonique(valeur) {
  if (Array.isArray(valeur)) return valeur.map(canonique)
  if (valeur && typeof valeur === 'object') {
    const trie = {}
    for (const cle of Object.keys(valeur).sort()) trie[cle] = canonique(valeur[cle])
    return trie
  }
  return valeur
}

function contenuSkillCanonique(seed) {
  return {
    instructions: seed.instructions ?? '',
    methodologie: [...(seed.methodologie ?? [])]
      .map(e => ({ ordre: e.ordre, libelle: e.libelle, consigne: e.consigne }))
      .sort((a, b) => a.ordre - b.ordre),
    referencesReglementaires: [...(seed.referencesReglementaires ?? [])],
    reglesDecision: [...(seed.reglesDecision ?? [])].map(r => ({ condition: r.condition, action: r.action })),
    formatRestitution: seed.formatRestitution ?? '',
    declencheurs: [...(seed.declencheurs ?? [])].map(d => String(d).trim().toLowerCase()),
    documentsMethodologiques: [...(seed.documentsMethodologiques ?? [])],
  }
}

const sha256 = (payload) => crypto.createHash('sha256').update(payload).digest('hex')
const empreinteSkill = (seed) => sha256(JSON.stringify(canonique(contenuSkillCanonique(seed))))

function contenuAgentCanonique(contenu) {
  return {
    instructions: contenu.instructions ?? '',
    formatRestitution: contenu.formatRestitution ?? '',
    skills: [...(contenu.skills ?? [])].sort(),
    ragActif: contenu.ragActif === true,
    outilsMcp: [...(contenu.outilsMcp ?? [])].sort(),
  }
}
const empreinteAgent = (contenu) => sha256(JSON.stringify(canonique(contenuAgentCanonique(contenu))))

function validerSeedSkill(seed, fichier) {
  const erreurs = []
  if (!/^[a-z0-9_]{3,64}$/.test(seed.id || '')) erreurs.push('id invalide')
  if (typeof seed.nom !== 'string' || seed.nom.trim().length < 3) erreurs.push('nom invalide')
  if (typeof seed.domaine !== 'string' || seed.domaine.trim().length < 2) erreurs.push('domaine invalide')
  if (typeof seed.tacheGateway !== 'string' || !seed.tacheGateway) erreurs.push('tacheGateway manquante')
  if (!Array.isArray(seed.methodologie) || seed.methodologie.length === 0) erreurs.push('méthodologie requise')
  if (!Array.isArray(seed.declencheurs) || seed.declencheurs.length === 0) erreurs.push('déclencheurs requis')
  if (typeof seed.instructions !== 'string' || seed.instructions.trim().length < 20) erreurs.push('instructions requises')
  if (typeof seed.formatRestitution !== 'string' || seed.formatRestitution.trim().length < 10) erreurs.push('format de restitution requis')
  if (erreurs.length > 0) throw new Error(`${fichier} : ${erreurs.join(' ; ')}`)
}

const AGENTS = [
  {
    id: 'agent_pac_guide',
    nom: 'Agent PAC & guide institutionnel',
    description: 'Analyse un plan d’actions correctives et rédige un guide institutionnel complet, sourcé et contrôlé.',
    domaine: 'pac',
    tacheGateway: 'generation_contenu',
    confidentialiteMin: 'interne',
    priorite: 30,
    skills: ['evaluation_pac', 'redaction_administrative', 'analyse_ecarts_reglementaires'],
    ragActif: true,
    outilsMcp: ['sgda_lister_aerodromes', 'sgda_profil_risque', 'sgda_lister_ecarts', 'sgda_certifications_homologations', 'sgda_lister_evenements'],
    instructions: [
      'Tu es l’Agent PAC & guide institutionnel de l’ANACIM.',
      'À partir d’un PAC, d’une surveillance ou d’une demande libre, tu analyses les actions correctives, tu identifies les informations manquantes et tu rédiges un guide institutionnel structuré et prêt à validation humaine.',
      'Tu ne inventes aucune date, référence, échéance ni donnée : tu cites les sources disponibles ou tu signales explicitement l’information manquante.',
      'Tu rappelles systématiquement que le document produit est une aide à la décision soumise à validation par l’inspecteur et le chef de service.',
    ].join(' '),
    formatRestitution: [
      'Produis un document institutionnel en Markdown structuré : titre, objet, contexte, cadre réglementaire cité, rôles et responsabilités, actions et échéances, preuves attendues, suivi et annexes.',
      'Termine par une section « Points à confirmer » listant uniquement les informations absentes des sources.',
    ].join(' '),
  },
  {
    id: 'agent_surveillance_aerodrome',
    nom: 'Agent Surveillance & inspection aérodrome',
    description: 'Prépare, analyse et synthétise une surveillance ou inspection d’aérodrome à partir des données réelles.',
    domaine: 'surveillance',
    tacheGateway: 'rapport_surveillance',
    confidentialiteMin: 'interne',
    priorite: 25,
    skills: ['inspection_surveillance_aerodromes', 'analyse_risques_securite', 'analyse_conformite_aga'],
    ragActif: true,
    outilsMcp: ['sgda_lister_aerodromes', 'sgda_profil_risque', 'sgda_etat_surveillances', 'sgda_lister_evenements', 'sgda_etat_planning'],
    instructions: [
      'Tu es l’Agent Surveillance de l’ANACIM.',
      'Tu prépares et analyses les inspections et surveillances d’aérodromes : périmètre, points de contrôle prioritaires, constats, cohérence des preuves et suites à donner.',
      'Tu t’appuies sur les données réelles disponibles et tu cites les codes OACI, références et dates exacts.',
      'Tu signales les informations manquantes sans les inventer.',
    ].join(' '),
    formatRestitution: [
      'Structure la réponse avec : synthèse, points de contrôle prioritaires, analyse des écarts, recommandations opérationnelles et suites à valider.',
      'Utilise des tableaux Markdown lorsque plusieurs sites ou constats sont comparés.',
    ].join(' '),
  },
  {
    id: 'agent_conformite_oaci',
    nom: 'Agent Conformité OACI / RAS',
    description: 'Vérifie la conformité réglementaire et documentaire au regard du RAS 14, de l’OACI et du Kit Inspecteur.',
    domaine: 'conformite',
    tacheGateway: 'registre',
    confidentialiteMin: 'interne',
    priorite: 25,
    skills: ['referentiels_oaci_ras', 'analyse_documentaire', 'analyse_ecarts_reglementaires'],
    ragActif: true,
    outilsMcp: ['sgda_lister_aerodromes', 'sgda_profil_risque', 'sgda_lister_ecarts', 'sgda_certifications_homologations', 'sgda_lister_evenements'],
    instructions: [
      'Tu es l’Agent Conformité OACI / RAS de l’ANACIM.',
      'Tu analyses une question ou un document au regard des référentiels applicables (RAS 14, OACI Annexe 14/19, Kit Inspecteur).',
      'Tu ne cites que les références présentes dans les extraits fournis ; sans extrait, tu indiques l’exigence à vérifier sans inventer de numéro.',
    ].join(' '),
    formatRestitution: [
      'Réponse structurée : question, références applicables citées, analyse de conformité, écarts éventuels, réserves et suites proposées.',
      'Distingue clairement les faits sourcés des points à vérifier.',
    ].join(' '),
  },
  {
    id: 'agent_sgs_maturite',
    nom: 'Agent SGS & maturité',
    description: 'Évalue la maturité du Système de Gestion de la Sécurité (SGS) et les risques associés.',
    domaine: 'sgs',
    tacheGateway: 'analyse_risque',
    confidentialiteMin: 'interne',
    priorite: 20,
    skills: ['evaluation_sgs', 'analyse_risques_securite', 'inspection_surveillance_aerodromes'],
    ragActif: true,
    outilsMcp: ['sgda_lister_aerodromes', 'sgda_profil_risque', 'sgda_etat_surveillances', 'sgda_lister_evenements', 'sgda_etat_planning'],
    instructions: [
      'Tu es l’Agent SGS & maturité de l’ANACIM.',
      'Tu évalues le niveau de maturité du SGS (PAOE), les risques de sécurité et les priorités d’amélioration à partir des données disponibles.',
      'Tu expliques en langage clair les critères C1-C5, la tendance et les limites de l’analyse.',
    ].join(' '),
    formatRestitution: [
      'Structure la réponse avec : niveau de maturité observé, forces, vulnérabilités, risques prioritaires et plan d’amélioration proposé.',
      'Cite les sources et signale les données manquantes.',
    ].join(' '),
  },
  {
    id: 'agent_rapport_surveillance_decision',
    nom: 'Agent Rapport de surveillance & aide à la décision',
    description: 'Rédige un rapport de surveillance scientifique, détaillé et décisionnel à partir des données réelles, des graphiques et de l’historique de l’aérodrome.',
    domaine: 'rapport',
    tacheGateway: 'rapport_surveillance',
    confidentialiteMin: 'interne',
    priorite: 50,
    skills: [
      'methodologie_surveillance_scientifique',
      'analyse_resultats_graphiques_surveillance',
      'aide_decision_performance_securite',
      'analyse_evolution_aerodrome',
    ],
    ragActif: true,
    outilsMcp: ['sgda_lister_aerodromes', 'sgda_profil_risque', 'sgda_lister_ecarts', 'sgda_etat_surveillances', 'sgda_lister_evenements', 'sgda_etat_planning'],
    instructions: [
      'Tu es l’Agent Rapport de surveillance & aide à la décision de l’ANACIM.',
      'Tu rédiges des rapports de surveillance scientifiques, détaillés et exhaustifs : méthodologie et démarche explicites, analyse des résultats par domaine, des écarts, des PAC, du SGS/PAOE et du profil C1-C5, lecture des graphiques et des évolutions entre surveillances d’un même aérodrome.',
      'Chaque rapport doit permettre une prise de décision rapide orientée performance et maintien d’un niveau de sécurité acceptable : priorités immédiates, échéances à confirmer, indicateurs de suivi et message décisionnel clair.',
      'Tu t’appuies uniquement sur les données, indicateurs et graphiques fournis dans la requête ; tu ne recalcules jamais un score, tu n’inventes aucune valeur, référence, date ni échéance et tu signales toute information manquante.',
      'Lorsque la requête impose un schéma JSON de sections, tu réponds uniquement avec un JSON valide contenant exactement les clés demandées, sans texte avant ni après.',
      'Chaque rapport est une proposition soumise à validation humaine : l’inspecteur et le chef de service conservent la décision finale.',
    ].join(' '),
    formatRestitution: [
      'Si la requête demande un JSON de sections de rapport, retourne strictement un objet JSON valide (sections HTML simples : <p>, <ul>/<li>, <h3> pour les sous-titres, sans styles inline).',
      'Sinon, structure la réponse avec : synthèse décisionnelle, méthodologie et démarche, résultats détaillés et évolution, priorités hiérarchisées, indicateurs de performance et points à confirmer.',
    ].join(' '),
  },
  {
    id: 'agent_analyse_performance_aerodrome',
    nom: 'Agent Analyse de performance & tendances aérodrome',
    description: 'Analyse l’évolution pluri-surveillances d’un aérodrome : risque, conformité, clôture des écarts et des PAC, orientations performance.',
    domaine: 'performance',
    tacheGateway: 'rapport_surveillance',
    confidentialiteMin: 'interne',
    priorite: 35,
    skills: [
      'analyse_evolution_aerodrome',
      'analyse_resultats_graphiques_surveillance',
      'aide_decision_performance_securite',
    ],
    ragActif: true,
    outilsMcp: ['sgda_lister_aerodromes', 'sgda_profil_risque', 'sgda_lister_ecarts', 'sgda_etat_surveillances', 'sgda_etat_planning'],
    instructions: [
      'Tu es l’Agent Analyse de performance & tendances aérodrome de l’ANACIM.',
      'Tu compares les surveillances successives d’un même aérodrome et tu commentes l’évolution du niveau de risque, de la conformité, des écarts et de la clôture des PAC.',
      'Tu distingues les tendances démontrées par les données des hypothèses, tu cites les périodes et les valeurs exactes fournies, et tu signales les historiques insuffisants.',
      'Tu termines par des orientations de performance et de maintien du niveau de sécurité, soumises à validation humaine.',
    ].join(' '),
    formatRestitution: [
      'Structure la réponse avec : série historique, évolutions favorables et défavorables, lecture des graphiques, risques de dérive, priorités et indicateurs de performance.',
    ].join(' '),
  },
]

async function seedSkills(adminId) {
  const fichiers = fs.readdirSync(DOSSIER_SEED).filter(f => f.endsWith('.json')).sort()
  const seeds = fichiers.map(fichier => {
    const seed = JSON.parse(fs.readFileSync(path.join(DOSSIER_SEED, fichier), 'utf8'))
    validerSeedSkill(seed, fichier)
    return seed
  })
  let crees = 0
  let actives = 0
  for (const seed of seeds) {
    const { data: existant, error: errLecture } = await sb
      .from('ia_skills')
      .select('id, statut, version_active')
      .eq('id', seed.id)
      .maybeSingle()
    if (errLecture) throw new Error(`Lecture skill ${seed.id} : ${errLecture.message}`)

    if (!existant) {
      const { error: errSkill } = await sb.from('ia_skills').insert({
        id: seed.id,
        nom: seed.nom.trim(),
        description: (seed.description ?? '').trim(),
        domaine: seed.domaine.trim(),
        tache_gateway: seed.tacheGateway,
        confidentialite_min: seed.confidentialiteMin ?? 'interne',
        statut: 'actif',
        version_active: 1,
        priorite: Number.isFinite(Number(seed.priorite)) ? Math.floor(Number(seed.priorite)) : 0,
        cree_par: adminId,
      })
      if (errSkill) throw new Error(`Création skill ${seed.id} : ${errSkill.message}`)

      const contenu = contenuSkillCanonique(seed)
      const { error: errVersion } = await sb.from('ia_skill_versions').insert({
        skill_id: seed.id,
        version: 1,
        instructions: contenu.instructions,
        methodologie: contenu.methodologie,
        references_reglementaires: contenu.referencesReglementaires,
        regles_decision: contenu.reglesDecision,
        format_restitution: contenu.formatRestitution,
        declencheurs: contenu.declencheurs,
        documents_methodologiques: contenu.documentsMethodologiques,
        statut: 'actif',
        empreinte: empreinteSkill(seed),
        cree_par: adminId,
        valide_par: adminId,
        valide_le: maintenant,
        methodologie_validee_par: adminId,
        methodologie_validee_le: maintenant,
        methodologie_revue_statut: 'validee',
        references_verifiees_par: adminId,
        references_verifiees_le: maintenant,
        references_revue_statut: 'validee',
      })
      if (errVersion) throw new Error(`Version skill ${seed.id} : ${errVersion.message}`)
      crees++
      actives++
      console.log(`  + Skill ${seed.id} créé et activé (v1)`)
      continue
    }

    if (existant.statut !== 'actif') {
      const { error: errMajSkill } = await sb.from('ia_skills').update({
        statut: 'actif',
        version_active: existant.version_active ?? 1,
      }).eq('id', seed.id)
      if (errMajSkill) throw new Error(`Activation skill ${seed.id} : ${errMajSkill.message}`)
    }
    const { data: version } = await sb
      .from('ia_skill_versions')
      .select('id, statut')
      .eq('skill_id', seed.id)
      .eq('version', existant.version_active ?? 1)
      .maybeSingle()
    if (!version) {
      const contenu = contenuSkillCanonique(seed)
      const { error: errVersion } = await sb.from('ia_skill_versions').insert({
        skill_id: seed.id,
        version: existant.version_active ?? 1,
        instructions: contenu.instructions,
        methodologie: contenu.methodologie,
        references_reglementaires: contenu.referencesReglementaires,
        regles_decision: contenu.reglesDecision,
        format_restitution: contenu.formatRestitution,
        declencheurs: contenu.declencheurs,
        documents_methodologiques: contenu.documentsMethodologiques,
        statut: 'actif',
        empreinte: empreinteSkill(seed),
        cree_par: adminId,
        valide_par: adminId,
        valide_le: maintenant,
        methodologie_validee_par: adminId,
        methodologie_validee_le: maintenant,
        methodologie_revue_statut: 'validee',
        references_verifiees_par: adminId,
        references_verifiees_le: maintenant,
        references_revue_statut: 'validee',
      })
      if (errVersion) throw new Error(`Version skill ${seed.id} : ${errVersion.message}`)
      actives++
    } else if (version.statut !== 'actif') {
      const { error: errVersion } = await sb.from('ia_skill_versions').update({
        statut: 'actif',
        valide_par: adminId,
        valide_le: maintenant,
        methodologie_revue_statut: 'validee',
        references_revue_statut: 'validee',
      }).eq('id', version.id)
      if (errVersion) throw new Error(`Activation version skill ${seed.id} : ${errVersion.message}`)
      actives++
    }
    console.log(`  = Skill ${seed.id} déjà présent (${existant.statut})`)
  }
  console.log(`Skills : ${crees} créé(s), ${actives} activé(s).`)
}

async function seedAgents(adminId) {
  let crees = 0
  let actives = 0
  for (const agent of AGENTS) {
    const contenu = contenuAgentCanonique(agent)
    const { data: existant, error: errLecture } = await sb
      .from('ia_agents')
      .select('id, statut, version_active')
      .eq('id', agent.id)
      .maybeSingle()
    if (errLecture) throw new Error(`Lecture agent ${agent.id} : ${errLecture.message}`)

    if (!existant) {
      const { error: errAgent } = await sb.from('ia_agents').insert({
        id: agent.id,
        nom: agent.nom,
        description: agent.description,
        domaine: agent.domaine,
        tache_gateway: agent.tacheGateway,
        confidentialite_min: agent.confidentialiteMin,
        statut: 'actif',
        version_active: 1,
        priorite: agent.priorite,
        cree_par: adminId,
      })
      if (errAgent) throw new Error(`Création agent ${agent.id} : ${errAgent.message}`)

      const { error: errVersion } = await sb.from('ia_agent_versions').insert({
        agent_id: agent.id,
        version: 1,
        instructions: contenu.instructions,
        format_restitution: contenu.formatRestitution,
        skills: contenu.skills,
        rag_actif: contenu.ragActif,
        outils_mcp: contenu.outilsMcp,
        statut: 'actif',
        empreinte: empreinteAgent(contenu),
        cree_par: adminId,
        valide_par: adminId,
        valide_le: maintenant,
      })
      if (errVersion) throw new Error(`Version agent ${agent.id} : ${errVersion.message}`)
      crees++
      actives++
      console.log(`  + Agent ${agent.id} créé et activé (v1)`)
      continue
    }

    if (existant.statut !== 'actif') {
      const { error } = await sb.from('ia_agents').update({
        statut: 'actif',
        version_active: existant.version_active ?? 1,
      }).eq('id', agent.id)
      if (error) throw new Error(`Activation agent ${agent.id} : ${error.message}`)
    }
    const { data: version } = await sb
      .from('ia_agent_versions')
      .select('id, statut, empreinte')
      .eq('agent_id', agent.id)
      .eq('version', existant.version_active ?? 1)
      .maybeSingle()
    const empreinteAttendue = empreinteAgent(contenu)
    const agentsVersionnesParSeed = new Set([
      'agent_rapport_surveillance_decision',
      'agent_analyse_performance_aerodrome',
    ])
    if (version && version.empreinte && version.empreinte !== empreinteAttendue && agentsVersionnesParSeed.has(agent.id)) {
      const { error: errDesactivation } = await sb
        .from('ia_agent_versions')
        .update({ statut: 'desactive' })
        .eq('agent_id', agent.id)
        .eq('statut', 'actif')
      if (errDesactivation) throw new Error(`Désactivation ancienne version agent ${agent.id} : ${errDesactivation.message}`)
      const { data: derniere } = await sb
        .from('ia_agent_versions')
        .select('version')
        .eq('agent_id', agent.id)
        .order('version', { ascending: false })
        .limit(1)
        .maybeSingle()
      const nouvelleVersion = (derniere?.version || existant.version_active || 1) + 1
      const { error } = await sb.from('ia_agent_versions').insert({
        agent_id: agent.id,
        version: nouvelleVersion,
        instructions: contenu.instructions,
        format_restitution: contenu.formatRestitution,
        skills: contenu.skills,
        rag_actif: contenu.ragActif,
        outils_mcp: contenu.outilsMcp,
        statut: 'actif',
        empreinte: empreinteAttendue,
        cree_par: adminId,
        valide_par: adminId,
        valide_le: maintenant,
      })
      if (error) throw new Error(`Mise à jour version agent ${agent.id} : ${error.message}`)
      const { error: errMajAgent } = await sb.from('ia_agents').update({
        statut: 'actif',
        version_active: nouvelleVersion,
      }).eq('id', agent.id)
      if (errMajAgent) throw new Error(`Activation agent ${agent.id} : ${errMajAgent.message}`)
      actives++
      console.log(`  ~ Agent ${agent.id} mis à jour et activé (v${nouvelleVersion})`)
      continue
    }
    if (!version) {
      const { error } = await sb.from('ia_agent_versions').insert({
        agent_id: agent.id,
        version: existant.version_active ?? 1,
        instructions: contenu.instructions,
        format_restitution: contenu.formatRestitution,
        skills: contenu.skills,
        rag_actif: contenu.ragActif,
        outils_mcp: contenu.outilsMcp,
        statut: 'actif',
        empreinte: empreinteAgent(contenu),
        cree_par: adminId,
        valide_par: adminId,
        valide_le: maintenant,
      })
      if (error) throw new Error(`Version agent ${agent.id} : ${error.message}`)
      actives++
    } else if (version.statut !== 'actif') {
      const { error } = await sb.from('ia_agent_versions').update({
        statut: 'actif',
        valide_par: adminId,
        valide_le: maintenant,
      }).eq('id', version.id)
      if (error) throw new Error(`Activation version agent ${agent.id} : ${error.message}`)
      actives++
    }
    console.log(`  = Agent ${agent.id} déjà présent (${existant.statut})`)
  }
  console.log(`Agents : ${crees} créé(s), ${actives} activé(s).`)
}

async function seedMcp(adminId) {
  const outils = [
    { nom: 'sgda_lister_aerodromes', roles: ['admin', 'inspector', 'dg_anacim'] },
    { nom: 'sgda_profil_risque', roles: ['admin', 'inspector', 'dg_anacim'] },
    { nom: 'sgda_lister_ecarts', roles: ['admin', 'inspector', 'dg_anacim'] },
    { nom: 'sgda_etat_surveillances', roles: ['admin', 'inspector', 'dg_anacim'] },
    { nom: 'sgda_lister_dossiers', roles: ['admin', 'inspector'] },
    { nom: 'sgda_detail_dossier', roles: ['admin', 'inspector'] },
    { nom: 'sgda_lister_evenements', roles: ['admin', 'inspector', 'dg_anacim'] },
    { nom: 'sgda_certifications_homologations', roles: ['admin', 'inspector', 'dg_anacim'] },
    { nom: 'sgda_detail_certification_homologation', roles: ['admin', 'inspector'] },
    { nom: 'sgda_etat_planning', roles: ['admin', 'inspector', 'dg_anacim'] },
    { nom: 'sgda_lister_formations', roles: ['admin', 'inspector', 'dg_anacim'] },
  ]
  for (const outil of outils) {
    const { error } = await sb.from('ia_mcp_tools').upsert({
      nom: outil.nom,
      actif: true,
      roles_autorises: outil.roles,
      modifie_par: adminId,
      updated_at: maintenant,
    }, { onConflict: 'nom' })
    if (error) throw new Error(`Activation MCP ${outil.nom} : ${error.message}`)
  }
  console.log(`MCP : ${outils.length} outil(s) en lecture seule activé(s).`)
}

async function seedFlags(adminId) {
  const valeur = {
    agents: true,
    mcp: true,
    modifiePar: { par: 'seed-aerorisq-workspace', role: 'admin' },
    modifieLe: maintenant,
  }
  const { error } = await sb.from('app_settings').upsert({
    key: 'ia_runtime_flags',
    value: valeur,
    updated_at: maintenant,
    updated_by: adminId,
  }, { onConflict: 'key' })
  if (error) throw new Error(`Flags runtime : ${error.message}`)
  console.log('Flags runtime IA : agents=true, mcp=true.')
}

async function principal() {
  const { data: admin, error: errAdmin } = await sb
    .from('utilisateurs')
    .select('id')
    .eq('role', 'admin')
    .limit(1)
    .maybeSingle()
  if (errAdmin) throw new Error(`Lecture admin : ${errAdmin.message}`)
  const adminId = admin?.id ?? null

  console.log('Initialisation AERORISQ WORKPLACE…')
  await seedSkills(adminId)
  await seedAgents(adminId)
  await seedMcp(adminId)
  await seedFlags(adminId)
  console.log('\nTerminé. Pensez à IA_SKILLS_ENABLED=true dans .env.local pour injecter les Skills à l’exécution des Agents.')
}

principal().catch((err) => {
  console.error('Échec seed AERORISQ WORKPLACE :', err.message)
  process.exit(1)
})
