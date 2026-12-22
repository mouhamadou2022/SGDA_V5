// lib/ia/actions/catalogue.ts
// Catalogue serveur des actions d'écriture IA (SGDA) + validation stricte de
// la décision JSON renvoyée par le modèle. Pur et sans import client/store :
// utilisable par la route API, les tests et le client (types/formatage).

import type { ActionIaNom, DecisionActionIA } from './types'
import { ROLES_IA_ACTIONS } from '../roles'

export const ROLES_ACTIONS_IA = ROLES_IA_ACTIONS

export interface ChampActionIA {
  type: 'string'
  description: string
  enum?: string[]
}

export interface SchemaActionIA {
  properties: Record<string, ChampActionIA>
  required: string[]
}

export interface DefinitionActionIA {
  nom: ActionIaNom
  titre: string
  description: string
  ecriture: true
  rolesAutorises: readonly string[]
  schema: SchemaActionIA
}

const TYPES_SURVEILLANCE = ['periodique', 'inopine', 'certification', 'homologation', 'suivi_ecarts', 'mise_oeuvre_pac']
const DOMAINES_ECART = ['SGS', 'PHY', 'OLS', 'OPS', 'COP', 'ELEC', 'MFP', 'SLI', 'RA']
const NIVEAUX_RISQUE = ['critique', 'eleve', 'moyen', 'faible']
const TYPES_RAPPORT = ['briefing', 'checklist', 'certification', 'homologation']

export const ACTIONS_IA: DefinitionActionIA[] = [
  {
    nom: 'proposer_surveillance',
    titre: 'Proposer une surveillance',
    description: "PROPOSE une surveillance (brouillon à valider dans le module Planning, jamais d'action directe). À utiliser quand l'utilisateur demande de planifier/programmer une surveillance.",
    ecriture: true,
    rolesAutorises: ROLES_ACTIONS_IA,
    schema: {
      properties: {
        site: { type: 'string', description: 'Code OACI ou nom de l’aérodrome (ex. GOTT)' },
        type: { type: 'string', description: 'Type de surveillance', enum: TYPES_SURVEILLANCE },
        date_debut: { type: 'string', description: 'Date de début au format AAAA-MM-JJ' },
        portee: { type: 'string', description: 'Domaines séparés par des virgules (défaut AGA)' },
        motif: { type: 'string', description: 'Justification de la proposition' },
      },
      required: ['site', 'date_debut'],
    },
  },
  {
    nom: 'creer_ecart',
    titre: 'Créer un écart',
    description: "CRÉE un écart ouvert (brouillon à instruire dans le module Écarts). Référence et délais calculés automatiquement.",
    ecriture: true,
    rolesAutorises: ROLES_ACTIONS_IA,
    schema: {
      properties: {
        site: { type: 'string', description: 'Code OACI ou nom de l’aérodrome' },
        domaine: { type: 'string', description: 'Domaine technique de l’écart', enum: DOMAINES_ECART },
        libelle: { type: 'string', description: 'Constat précis et factuel' },
        niveau_risque: { type: 'string', description: 'Gravité de l’écart', enum: NIVEAUX_RISQUE },
        reference_reglementaire: { type: 'string', description: 'Référence OACI/ANACIM (optionnel)' },
      },
      required: ['site', 'domaine', 'libelle', 'niveau_risque'],
    },
  },
  {
    nom: 'preparer_checklist',
    titre: 'Préparer une checklist',
    description: "PRÉPARE une checklist (brouillon à valider) avec la portée recommandée depuis les écarts et le profil de risque du site.",
    ecriture: true,
    rolesAutorises: ROLES_ACTIONS_IA,
    schema: {
      properties: {
        site: { type: 'string', description: 'Code OACI ou nom de l’aérodrome' },
        type: { type: 'string', description: 'Type de surveillance', enum: TYPES_SURVEILLANCE },
        date_debut: { type: 'string', description: 'Date au format AAAA-MM-JJ' },
        motif: { type: 'string', description: 'Justification' },
      },
      required: ['site', 'date_debut'],
    },
  },
  {
    nom: 'generer_rapport_pdf',
    titre: 'Générer un rapport PDF',
    description: "GÉNÈRE et TÉLÉCHARGE un vrai rapport PDF ANACIM : briefing ou checklist par site, certification ou homologation national. Site requis pour briefing/checklist.",
    ecriture: true,
    rolesAutorises: ROLES_ACTIONS_IA,
    schema: {
      properties: {
        type: { type: 'string', description: 'Type de rapport', enum: TYPES_RAPPORT },
        site: { type: 'string', description: 'Code OACI ou nom (requis pour briefing/checklist)' },
      },
      required: ['type'],
    },
  },
  {
    nom: 'generer_rapport_word',
    titre: 'Générer un rapport Word normalisé',
    description: "GÉNÈRE et TÉLÉCHARGE un rapport Word ANACIM normalisé : briefing ou checklist par site, certification ou homologation national. Site requis pour briefing/checklist.",
    ecriture: true,
    rolesAutorises: ROLES_ACTIONS_IA,
    schema: {
      properties: {
        type: { type: 'string', description: 'Type de rapport', enum: TYPES_RAPPORT },
        site: { type: 'string', description: 'Code OACI ou nom (requis pour briefing/checklist)' },
      },
      required: ['type'],
    },
  },
  {
    nom: 'generer_rapport_ia',
    titre: 'Rédiger un rapport IA contextuel',
    description: "RÉDIGE et TÉLÉCHARGE un rapport professionnel complet adapté au contexte (page de garde, sommaire, résumé exécutif, en-tête ANACIM, pagination) à partir des données réelles : synthèse réseau, rapport de suivi PAC, rapport d’aérodrome, analyse de profil de risque, rapport de monitoring ML, etc. À privilégier pour tout rapport libre ; ne pas utiliser pour les 4 types normalisés briefing/checklist/certification/homologation.",
    ecriture: true,
    rolesAutorises: ROLES_ACTIONS_IA,
    schema: {
      properties: {
        format: { type: 'string', description: 'Format du fichier', enum: ['pdf', 'word'] },
        sujet: { type: 'string', description: 'Objet et consigne de rédaction (destinataire, points à souligner)' },
        module: { type: 'string', description: 'Module source des données', enum: ['aerodrome', 'profil_risque', 'ml_monitoring', 'surveillance', 'global'] },
        site: { type: 'string', description: 'Code OACI ou nom de l’aérodrome (optionnel)' },
      },
      required: ['format', 'sujet'],
    },
  },
]

const PAR_NOM: Record<string, DefinitionActionIA> = Object.fromEntries(
  ACTIONS_IA.map(a => [a.nom, a]),
)

export function definitionActionIA(nom: string): DefinitionActionIA | undefined {
  return PAR_NOM[nom]
}

export function estActionIaNom(valeur: unknown): valeur is ActionIaNom {
  return typeof valeur === 'string' && Object.prototype.hasOwnProperty.call(PAR_NOM, valeur)
}

/** Catalogue compact sérialisable pour le prompt du modèle. */
export function cataloguePourPrompt(): Array<Record<string, unknown>> {
  return ACTIONS_IA.map(a => ({
    outil: a.nom,
    titre: a.titre,
    description: a.description,
    parametres: Object.fromEntries(
      Object.entries(a.schema.properties).map(([cle, champ]) => [
        cle,
        {
          type: champ.type,
          description: champ.description,
          ...(champ.enum ? { valeurs: champ.enum } : {}),
        },
      ]),
    ),
    requis: a.schema.required,
  }))
}

export interface SiteConnu {
  code_oaci: string
  nom: string
  region?: string | null
}

function normaliser(texte: string): string {
  return String(texte ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

export function construirePromptDecisionAction(
  sites: SiteConnu[] = [],
  aujourdHui: string = new Date().toISOString().slice(0, 10),
): string {
  const sitesConnus = sites.length > 0
    ? sites.map(s => `- ${s.code_oaci} — ${s.nom}${s.region ? ` (${s.region})` : ''}`).join('\n')
    : '(liste non disponible : utilise le code OACI ou le nom indiqué par l’inspecteur)'
  return `Tu es AERORISQ, le copilote IA de l'ANACIM (aviation civile du Sénégal).
Tu dois choisir AU PLUS UNE action outil dans la liste ci-dessous pour répondre à la demande de l'inspecteur.
Une action outil est une écriture ou une génération de fichier ; elle ne sera exécutée qu'APRÈS confirmation explicite de l'inspecteur.

Date du jour : ${aujourdHui}

SITES CONNUS (codes OACI officiels) :
${sitesConnus}

ACTIONS AUTORISÉES (JSON) :
${JSON.stringify(cataloguePourPrompt(), null, 2)}

RÈGLES IMPÉRATIVES :
1. Réponds UNIQUEMENT par un objet JSON valide, sans texte avant/après, sans balises markdown :
   {"outil": "<nom d'outil ou aucune>", "parametres": { ... }, "message": "...", "justification": "..."}
2. Choisis exactement un outil de la liste si la demande correspond à une action claire. Sinon mets "outil": "aucune", "parametres": {}, et rédige dans "message" une réponse utile ou une question de précision.
3. N'invente JAMAIS un site, une date, une référence ou un chiffre. Si un paramètre obligatoire manque (site, date, domaine, libellé, niveau, type de rapport), choisis "outil": "aucune" et demande la précision manquante dans "message".
4. Utilise le code OACI exact de la liste des sites connus quand le site est identifié. Pour une date relative (« demain », « la semaine prochaine »), calcule-la à partir de la date du jour au format AAAA-MM-JJ.
5. respecte strictement les clés et valeurs autorisées de "parametres" (noms exacts, valeurs enum exactes, pas de clé supplémentaire).
6. Pour generer_rapport_pdf / generer_rapport_word : "type" vaut briefing, checklist, certification ou homologation ; "site" est obligatoire pour briefing et checklist, et absent pour certification et homologation.
7. "message" est une phrase courte en français (institutionnel, sans LaTeX) qui présente l'action proposée (ou la demande de précision si "aucune").
8. "justification" est une raison courte et factuelle.
9. Tu ne peux pas supprimer ni modifier des données existantes : aucune action destructive n'est autorisée.
10. Choix entre rapports : pour briefing, checklist, certification ou homologation (types normalisés), utilise generer_rapport_pdf ou generer_rapport_word. Pour tout autre rapport (suivi PAC, synthèse réseau, analyse de profil de risque, rapport d’aérodrome, monitoring ML, note de synthèse…), utilise generer_rapport_ia avec le module et le sujet adaptés.`
}

/** Extrait le premier objet JSON exploitable d'une réponse modèle (fences tolérées). */
export function extraireJsonObjet(texte: string): Record<string, unknown> | null {
  const brut = String(texte ?? '').trim()
  if (!brut) return null
  const sansFences = brut
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim()
  const essais = [sansFences]
  const debut = sansFences.indexOf('{')
  const fin = sansFences.lastIndexOf('}')
  if (debut >= 0 && fin > debut) essais.push(sansFences.slice(debut, fin + 1))
  for (const essai of essais) {
    try {
      const valeur = JSON.parse(essai)
      if (valeur && typeof valeur === 'object' && !Array.isArray(valeur)) {
        return valeur as Record<string, unknown>
      }
    } catch { /* essai suivant */ }
  }
  return null
}

const DATE_ISO = /^\d{4}-\d{2}-\d{2}$/
const LONGUEURS: Record<string, number> = {
  site: 160,
  type: 40,
  date_debut: 10,
  portee: 200,
  motif: 600,
  domaine: 20,
  libelle: 800,
  niveau_risque: 20,
  reference_reglementaire: 160,
  format: 10,
  sujet: 600,
  module: 40,
}

export type ResultatValidationAction =
  | { ok: true; decision: DecisionActionIA }
  | { ok: false; code: string; message: string }

function chaine(valeur: unknown): string {
  return typeof valeur === 'string' ? valeur.trim() : ''
}

export function validerDecisionAction(
  brut: unknown,
  options: { role?: string | null } = {},
): ResultatValidationAction {
  if (!brut || typeof brut !== 'object' || Array.isArray(brut)) {
    return { ok: false, code: 'DECISION_INVALIDE', message: 'Décision d’action illisible.' }
  }
  const obj = brut as Record<string, unknown>
  const outilBrut = chaine(obj.outil)
  const message = chaine(obj.message).slice(0, 1500)
  const justification = chaine(obj.justification).slice(0, 600) || undefined

  if (!outilBrut) {
    return { ok: false, code: 'DECISION_INVALIDE', message: 'Champ « outil » manquant.' }
  }
  if (outilBrut === 'aucune') {
    if (!message) {
      return { ok: false, code: 'MESSAGE_MANQUANT', message: 'Aucune action proposée sans message de précision.' }
    }
    return { ok: true, decision: { outil: 'aucune', parametres: {}, message, justification } }
  }
  if (!estActionIaNom(outilBrut)) {
    return { ok: false, code: 'OUTIL_INCONNU', message: `Outil d’action inconnu : ${outilBrut}.` }
  }
  const definition = PAR_NOM[outilBrut]
  const role = options.role || null
  if (role !== null && !definition.rolesAutorises.includes(role)) {
    return { ok: false, code: 'ROLE_NON_AUTORISE', message: `Rôle « ${role} » non autorisé pour l’action ${outilBrut}.` }
  }

  const bruts = obj.parametres
  if (bruts !== undefined && (bruts === null || typeof bruts !== 'object' || Array.isArray(bruts))) {
    return { ok: false, code: 'PARAMETRES_INVALIDES', message: 'Les paramètres doivent être un objet JSON.' }
  }
  const source = (bruts || {}) as Record<string, unknown>
  const parametres: Record<string, string> = {}

  for (const [cle, champ] of Object.entries(definition.schema.properties)) {
    const valeurBrute = source[cle]
    if (valeurBrute === undefined || valeurBrute === null) continue
    let valeur = ''
    if (typeof valeurBrute === 'string') valeur = valeurBrute.trim()
    else if (typeof valeurBrute === 'number' && Number.isFinite(valeurBrute)) valeur = String(valeurBrute)
    if (!valeur) continue
    const max = LONGUEURS[cle] ?? 200
    if (valeur.length > max) {
      return { ok: false, code: 'PARAMETRES_INVALIDES', message: `Paramètre « ${cle} » trop long.` }
    }
    if (champ.enum) {
      const trouve = champ.enum.find(v => v.toLowerCase() === valeur.toLowerCase())
      if (!trouve) {
        return { ok: false, code: 'PARAMETRES_INVALIDES', message: `Valeur invalide pour « ${cle} » : ${valeur}.` }
      }
      valeur = trouve
    }
    if (cle === 'date_debut' && !DATE_ISO.test(valeur)) {
      return { ok: false, code: 'PARAMETRES_INVALIDES', message: 'Date invalide (format AAAA-MM-JJ attendu).' }
    }
    parametres[cle] = valeur
  }

  for (const requis of definition.schema.required) {
    if (!parametres[requis]) {
      return { ok: false, code: 'PARAMETRES_MANQUANTS', message: `Paramètre obligatoire manquant : ${requis}.` }
    }
  }
  if (outilBrut === 'generer_rapport_pdf' || outilBrut === 'generer_rapport_word') {
    const type = parametres.type
    if (type === 'briefing' || type === 'checklist') {
      if (!parametres.site) {
        return { ok: false, code: 'PARAMETRES_MANQUANTS', message: `Le site est obligatoire pour un rapport de type ${type}.` }
      }
    } else if (type === 'certification' || type === 'homologation') {
      delete parametres.site
    }
  }

  return {
    ok: true,
    decision: {
      outil: outilBrut,
      parametres,
      ...(message ? { message } : {}),
      ...(justification ? { justification } : {}),
    },
  }
}

/** Résout un site saisi (nom partiel ou code) vers le code OACI connu le plus proche. */
export function resoudreSiteConnu(saisie: string, sites: SiteConnu[]): string {
  const brut = chaine(saisie)
  if (!brut) return brut
  const q = normaliser(brut)
  const parCode = sites.find(s => normaliser(s.code_oaci) === q)
  if (parCode) return parCode.code_oaci.trim().toUpperCase()
  const parNom = sites.find(s => {
    const nom = normaliser(s.nom)
    if (!nom) return false
    return nom === q || nom.includes(q) || q.includes(nom)
  })
  if (parNom) return parNom.code_oaci.trim().toUpperCase()
  const mots = q.split(' ').filter(m => m.length >= 4 && !['aeroport', 'aerodrome', 'international', 'national'].includes(m))
  if (mots.length > 0) {
    const parMot = sites.find(s => {
      const nom = normaliser(s.nom)
      return mots.some(m => nom.includes(m))
    })
    if (parMot) return parMot.code_oaci.trim().toUpperCase()
  }
  return brut
}
