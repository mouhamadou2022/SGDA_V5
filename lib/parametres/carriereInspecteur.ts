// lib/parametres/carriereInspecteur.ts
// Référentiel paramétrable du parcours de carrière des inspecteurs :
// grades, conditions de nomination et maintien des compétences.
//
// Valeurs par défaut issues des documents de référence ANACIM :
//  - « Conditions et modalités pratiques de sélection, de nomination, de
//    formation et d'emploi de l'Inspecteur de l'Aviation civile du Sénégal »
//    (2e édition, novembre 2018)
//  - « Programme de formation inspecteur AGA » (avril 2016, amendé janvier 2019)
//
// Les documents étant vivants, toute la structure est modifiable depuis
// Paramètres > Règles métier (stockée dans app_settings, clé
// `carriere_inspecteur`, avec cache localStorage).
// Aucune donnée existante n'est modifiée : le référentiel ne fait que
// calculer l'éligibilité indicative et le parcours affiché.

import type { Formation, Inspecteur, Surveillance } from '../store'
import { DOMAINES_INSPECTEUR, normaliserDomaineInspecteur } from '../domainesInspecteur'

export type GradeInspecteur =
  | 'cadre_technique'
  | 'inspecteur_stagiaire'
  | 'inspecteur_titulaire'
  | 'inspecteur_principal'

export const ORDRE_GRADES: GradeInspecteur[] = [
  'cadre_technique',
  'inspecteur_stagiaire',
  'inspecteur_titulaire',
  'inspecteur_principal',
]

export const LABELS_GRADES: Record<GradeInspecteur, string> = {
  cadre_technique: 'Cadre technique',
  inspecteur_stagiaire: 'Inspecteur stagiaire',
  inspecteur_titulaire: 'Inspecteur titulaire',
  inspecteur_principal: 'Inspecteur principal',
}

export const DOMAINES_INSPECTION = DOMAINES_INSPECTEUR.map(d => ({
  id: d.id,
  label: d.label,
}))

export type TypeExigence = 'theorique' | 'pratique'

export interface ExigenceFormationCarriere {
  id: string
  libelle: string
  type: TypeExigence
  /** Mots-clés recherchés dans le titre de la formation (accents/casse ignorés).
   *  Au moins un mot-clé doit être présent. Vide = toute formation du domaine. */
  motsCles: string[]
  /** Domaines d'inspection concernés. Vide = tronc commun (tous domaines). */
  domaines: string[]
  /** Note minimale sur 5 requise. 0 = aucune note exigée (attestation de suivi). */
  evaluationMin: number
  /** Durée de validité en années. 0 = acquise définitivement. */
  validiteAnnees: number
  actif: boolean
}

export interface EtapeCarriere {
  id: GradeInspecteur
  libelle: string
  rang: number
  description: string
  conditions: {
    ancienneteMinAnnees: number
    missionsMin: number
    exigences: ExigenceFormationCarriere[]
    /** Actes officiels de nomination (affichés, non déduits des données). */
    commission: boolean
    visaDG: boolean
    serment: boolean
  }
}

export interface MaintienCompetences {
  actif: boolean
  /** Si vrai, un maintien non à jour empêche le dossier de nomination d'être complet. */
  bloquerNomination: boolean
  exigences: ExigenceFormationCarriere[]
}

export interface ReglesCarriereInspecteur {
  version: 1
  reference: string
  grades: EtapeCarriere[]
  maintien: MaintienCompetences
}

export const CARRIERE_INSPECTEUR_SETTING_KEY = 'carriere_inspecteur'
export const CARRIERE_INSPECTEUR_STORAGE_KEY = 'sgda-carriere-inspecteur'

function exigence(
  id: string,
  libelle: string,
  type: TypeExigence,
  motsCles: string[],
  options: Partial<ExigenceFormationCarriere> = {},
): ExigenceFormationCarriere {
  return {
    id,
    libelle,
    type,
    motsCles,
    domaines: [],
    evaluationMin: type === 'theorique' ? 4 : 0,
    validiteAnnees: 0,
    actif: true,
    ...options,
  }
}

const FORMATIONS_BASE_3_ANS: ExigenceFormationCarriere[] = [
  exigence('base-aga', "Cours d'inspecteur aérodrome (AGA)", 'theorique',
    ["cours d'inspecteur aerodrome", 'cours inspecteur aga'], { validiteAnnees: 3 }),
  exigence('base-mise-en-application', 'Procédures de vérification et mise en application de la réglementation', 'theorique',
    ['procedures de verification', 'mise en application', 'conformite des dispositions'], { validiteAnnees: 3 }),
  exigence('base-ssp-sms', 'Cours SSP / SMS (gestion de la sécurité)', 'theorique',
    ['ssp', 'sms'], { validiteAnnees: 3 }),
  exigence('base-audit', "Techniques d'audit réglementaire", 'theorique',
    ["techniques d'audit", 'audit reglementaire'], { validiteAnnees: 3 }),
]

const FORMATIONS_SPECIALISEES_5_ANS: ExigenceFormationCarriere[] = [
  // AGA / Génie civil
  exigence('spec-base-aerienne', 'Base aérienne', 'theorique', ['base aerienne'], { domaines: ['genie_civil'], validiteAnnees: 5 }),
  exigence('spec-aires-aeronautiques', 'Conception des aires aéronautiques', 'theorique', ['conception des aires'], { domaines: ['genie_civil'], validiteAnnees: 5 }),
  exigence('spec-chaussees', 'Évaluation des chaussées aéronautiques', 'theorique', ['chaussees aeronautiques', 'evaluation des chaussees'], { domaines: ['genie_civil'], validiteAnnees: 5 }),
  exigence('spec-servitudes', 'Servitudes aéronautiques', 'theorique', ['servitudes aeronautiques'], { domaines: ['genie_civil'], validiteAnnees: 5 }),
  exigence('spec-conception-aerodrome', "Conception d'aérodrome", 'theorique', ["conception d'aerodrome"], { domaines: ['genie_civil'], validiteAnnees: 5 }),
  exigence('spec-maintenance-aerodrome', "Maintenance d'aérodrome", 'theorique', ["maintenance d'aerodrome", 'cours maintenance aerodrome'], { domaines: ['genie_civil'], validiteAnnees: 5 }),
  // AGA / Génie électrique
  exigence('spec-energie-balisage', 'Énergie et balisage des aérodromes', 'theorique', ['energie et balisage'], { domaines: ['genie_electrique'], validiteAnnees: 5 }),
  exigence('spec-entretien-balisage', 'Entretien des systèmes de balisage lumineux', 'theorique', ['balisage lumineux'], { domaines: ['genie_electrique'], validiteAnnees: 5 }),
  // AGA / SLI-RA
  exigence('spec-sslia', "Services de sécurité d'aérodromes : SSLIA", 'theorique', ['sslia', "services de securite d'aerodromes"], { domaines: ['sli'], validiteAnnees: 5 }),
  exigence('spec-risque-animalier', 'Prévention du risque animalier', 'theorique', ['prevention du risque animalier', 'prevention du peril animalier'], { domaines: ['sli'], validiteAnnees: 5 }),
  exigence('spec-environnement', 'Aviation et environnement', 'theorique', ['aviation et environnement'], { domaines: ['sli'], validiteAnnees: 5 }),
  exigence('spec-gestion-risque-animalier', 'Évaluation et gestion du risque animalier', 'theorique', ['evaluation et gestion du risque animalier', 'gestion du risque animalier'], { domaines: ['sli'], validiteAnnees: 5 }),
  exigence('spec-ornithologie', 'Ornithologie et oiseaux en milieu aéroportuaire', 'theorique', ['ornithologie', 'oiseaux en milieu aeroportuaire'], { domaines: ['sli'], validiteAnnees: 5 }),
  // AGA / Exploitation
  exigence('spec-dossiers-securite', 'Rédaction de dossiers de sécurité', 'theorique', ['redaction de dossiers de securite', 'redaction dossier de securite'], { domaines: ['exploitation'], validiteAnnees: 5 }),
  exigence('spec-aire-trafic', "Gestion et opérations d'aire de trafic", 'theorique', ['aire de trafic'], { domaines: ['exploitation'], validiteAnnees: 5 }),
  exigence('spec-helistations', 'Sécurité aéroportuaire : hélistations', 'theorique', ['helistation'], { domaines: ['exploitation'], validiteAnnees: 5 }),
  exigence('spec-infrastructure-exploitation', "Infrastructure et exploitation d'aérodromes", 'theorique', ['infrastructure et exploitation'], { domaines: ['exploitation'], validiteAnnees: 5 }),
  exigence('spec-conduite-automobile', 'Conduite automobile sur les aires aéronautiques', 'theorique', ['conduite automobile'], { domaines: ['exploitation'], validiteAnnees: 5 }),
  exigence('spec-gestion-crise', "Gestion de crise et plan d'urgence", 'theorique', ['gestion de crise', "plan d'urgence"], { domaines: ['exploitation'], validiteAnnees: 5 }),
]

export const DEFAULT_CARRIERE_INSPECTEUR: ReglesCarriereInspecteur = {
  version: 1,
  reference: 'Manuel ANACIM (nov. 2018) + Programme de formation inspecteur AGA (janv. 2019)',
  grades: [
    {
      id: 'cadre_technique',
      libelle: LABELS_GRADES.cadre_technique,
      rang: 0,
      description:
        "Point d'entrée : ingénieur ou technicien supérieur de l'aviation civile (ou équivalent) avec au moins 3 ans d'expérience dans un domaine de l'aviation civile.",
      conditions: {
        ancienneteMinAnnees: 0,
        missionsMin: 0,
        exigences: [],
        commission: false,
        visaDG: false,
        serment: false,
      },
    },
    {
      id: 'inspecteur_stagiaire',
      libelle: LABELS_GRADES.inspecteur_stagiaire,
      rang: 1,
      description:
        "Agent ayant rempli les critères de sélection et suivi avec succès tous les modules de la formation théorique initiale. Nommé par décision du Directeur général.",
      conditions: {
        ancienneteMinAnnees: 0,
        missionsMin: 0,
        exigences: [
          exigence('init-familiarisation-entreprise', 'Familiarisation en entreprise', 'theorique',
            ['familiarisation en entreprise'], { evaluationMin: 0 }),
          exigence('init-familiarisation-aga', "Familiarisation dans le domaine de l'inspection AGA", 'theorique',
            ['familiarisation dans le domaine', 'familiarisation inspecteur', 'familiarisation aerodrome'], { evaluationMin: 0 }),
          exigence('init-aga', "Cours d'inspecteur aérodrome (AGA)", 'theorique',
            ["cours d'inspecteur aerodrome", 'cours inspecteur aga']),
          exigence('init-mise-en-application', 'Procédures de vérification et mise en application de la réglementation', 'theorique',
            ['procedures de verification', 'mise en application', 'conformite des dispositions']),
          exigence('init-ssp-sms', 'Cours SSP / SMS', 'theorique', ['ssp', 'sms']),
          exigence('init-audit', "Formation sur les techniques d'audit réglementaire", 'theorique',
            ["techniques d'audit", 'audit reglementaire']),
        ],
        commission: false,
        visaDG: true,
        serment: false,
      },
    },
    {
      id: 'inspecteur_titulaire',
      libelle: LABELS_GRADES.inspecteur_titulaire,
      rang: 2,
      description:
        "Après le stage pratique d'inspecteur (FCE/OJT de 4 mois, niveaux I à III, encadré par un Inspecteur principal avec rapport et avis motivé), passage devant la commission de sélection et prestation de serment.",
      conditions: {
        ancienneteMinAnnees: 0,
        missionsMin: 0,
        exigences: [
          exigence('fce-ojt', "Formation en cours d'emploi (FCE / OJT - stage pratique d'inspecteur)", 'pratique',
            ['fce', 'ojt', 'formation en cours d\'emploi', 'stage pratique'], { evaluationMin: 0 }),
        ],
        commission: true,
        visaDG: true,
        serment: true,
      },
    },
    {
      id: 'inspecteur_principal',
      libelle: LABELS_GRADES.inspecteur_principal,
      rang: 3,
      description:
        "Inspecteur titulaire justifiant d'au moins 5 années d'expérience dans cette fonction et retenu par la commission de sélection des inspecteurs (décision du Directeur général).",
      conditions: {
        ancienneteMinAnnees: 5,
        missionsMin: 0,
        exigences: [],
        commission: true,
        visaDG: true,
        serment: false,
      },
    },
  ],
  maintien: {
    actif: true,
    bloquerNomination: false,
    exigences: [
      ...FORMATIONS_BASE_3_ANS,
      ...FORMATIONS_SPECIALISEES_5_ANS,
    ].map(e => ({ ...e, motsCles: [...e.motsCles], domaines: [...e.domaines] })),
  },
}

function asRecord(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw as Record<string, unknown>
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Record<string, unknown>
    } catch { /* valeurs par défaut */ }
  }
  return {}
}

function nombre(v: unknown, fallback: number): number {
  const n = typeof v === 'number' ? v : Number(v)
  return Number.isFinite(n) ? n : fallback
}

function borner(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v))
}

function entierBorne(v: unknown, fallback: number, min: number, max: number): number {
  return borner(Math.round(nombre(v, fallback)), min, max)
}

function nouveauId(prefix = 'ex'): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `${prefix}-${crypto.randomUUID()}`
    }
  } catch { /* fallback */ }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

export function motsClesDepuisTexte(texte: string): string[] {
  return (texte || '')
    .split(',')
    .map(m => m.trim())
    .filter(Boolean)
}

export function motsClesVersTexte(motsCles: string[] | undefined): string {
  return (motsCles || []).join(', ')
}

function normaliserDomaines(raw: unknown): string[] {
  const valeurs = Array.isArray(raw)
    ? raw
    : typeof raw === 'string'
      ? raw.split(',')
      : []
  return Array.from(new Set(
    valeurs
      .map(v => normaliserDomaineInspecteur(v))
      .filter((v): v is NonNullable<typeof v> => !!v),
  ))
}

function normaliserExigence(raw: unknown, defaut?: ExigenceFormationCarriere): ExigenceFormationCarriere {
  const r = asRecord(raw)
  const base = defaut || {
    id: nouveauId(),
    libelle: '',
    type: 'theorique' as TypeExigence,
    motsCles: [],
    domaines: [],
    evaluationMin: 0,
    validiteAnnees: 0,
    actif: true,
  }
  const motsClesRaw = r.motsCles
  const motsCles = Array.isArray(motsClesRaw)
    ? motsClesRaw.filter((m): m is string => typeof m === 'string').map(m => m.trim()).filter(Boolean)
    : typeof motsClesRaw === 'string'
      ? motsClesDepuisTexte(motsClesRaw)
      : base.motsCles
  const type: TypeExigence = r.type === 'pratique' || r.type === 'theorique' ? r.type : base.type
  return {
    id: typeof r.id === 'string' && r.id.trim() ? r.id.trim() : base.id,
    libelle: typeof r.libelle === 'string' ? r.libelle.trim() : base.libelle,
    type,
    motsCles,
    domaines: r.domaines !== undefined ? normaliserDomaines(r.domaines) : [...(base.domaines || [])],
    evaluationMin: entierBorne(r.evaluationMin, base.evaluationMin, 0, 5),
    validiteAnnees: entierBorne(r.validiteAnnees, base.validiteAnnees, 0, 30),
    actif: typeof r.actif === 'boolean' ? r.actif : base.actif,
  }
}

function normaliserExigences(raw: unknown, defauts: ExigenceFormationCarriere[]): ExigenceFormationCarriere[] {
  if (!Array.isArray(raw)) return defauts.map(e => normaliserExigence(e, e))
  const parId = new Map<string, ExigenceFormationCarriere>()
  for (const def of defauts) parId.set(def.id, def)
  return raw
    .map((item) => {
      const r = asRecord(item)
      const defaut = typeof r.id === 'string' ? parId.get(r.id) : undefined
      const normalized = normaliserExigence(item, defaut)
      return { ...normalized, id: normalized.id || nouveauId() }
    })
    .filter((e) => e.libelle.length > 0 || e.motsCles.length > 0)
}

export function normaliserCarriereInspecteur(raw: unknown): ReglesCarriereInspecteur {
  const r = asRecord(raw)
  const gradesRaw = Array.isArray(r.grades) ? r.grades : []
  const defauts = DEFAULT_CARRIERE_INSPECTEUR.grades

  const grades: EtapeCarriere[] = ORDRE_GRADES.map((id, index) => {
    const defaut = defauts[index]
    const rawGrade = gradesRaw
      .map(g => asRecord(g))
      .find(g => g.id === id) || asRecord(gradesRaw[index])
    const conditions = asRecord(rawGrade.conditions)
    const defCond = defaut.conditions
    return {
      id,
      libelle: defaut.libelle,
      rang: index,
      description: typeof rawGrade.description === 'string' && rawGrade.description.trim()
        ? rawGrade.description.trim()
        : defaut.description,
      conditions: {
        ancienneteMinAnnees: entierBorne(conditions.ancienneteMinAnnees, defCond.ancienneteMinAnnees, 0, 50),
        missionsMin: entierBorne(conditions.missionsMin, defCond.missionsMin, 0, 500),
        exigences: normaliserExigences(conditions.exigences, defCond.exigences),
        commission: typeof conditions.commission === 'boolean' ? conditions.commission : defCond.commission,
        visaDG: typeof conditions.visaDG === 'boolean' ? conditions.visaDG : defCond.visaDG,
        serment: typeof conditions.serment === 'boolean' ? conditions.serment : defCond.serment,
      },
    }
  })

  const maintienRaw = asRecord(r.maintien)
  const defMaintien = DEFAULT_CARRIERE_INSPECTEUR.maintien
  const maintien: MaintienCompetences = {
    actif: typeof maintienRaw.actif === 'boolean' ? maintienRaw.actif : defMaintien.actif,
    bloquerNomination: typeof maintienRaw.bloquerNomination === 'boolean'
      ? maintienRaw.bloquerNomination
      : defMaintien.bloquerNomination,
    exigences: normaliserExigences(maintienRaw.exigences, defMaintien.exigences),
  }

  return {
    version: 1,
    reference: typeof r.reference === 'string' && r.reference.trim()
      ? r.reference.trim()
      : DEFAULT_CARRIERE_INSPECTEUR.reference,
    grades,
    maintien,
  }
}

export function validerCarriereInspecteur(regles: ReglesCarriereInspecteur): string[] {
  const erreurs: string[] = []
  const validerExigences = (exigences: ExigenceFormationCarriere[], prefixe: string) => {
    const ids = new Set<string>()
    for (const e of exigences) {
      if (!e.libelle?.trim()) {
        erreurs.push(`${prefixe} : une exigence n'a pas de libellé.`)
      }
      if (ids.has(e.id)) {
        erreurs.push(`${prefixe} : identifiant dupliqué pour « ${e.libelle} ».`)
      }
      ids.add(e.id)
      if (!Number.isFinite(e.evaluationMin) || e.evaluationMin < 0 || e.evaluationMin > 5) {
        erreurs.push(`${prefixe} - « ${e.libelle} » : la note minimale doit être comprise entre 0 et 5.`)
      }
      if (!Number.isFinite(e.validiteAnnees) || e.validiteAnnees < 0 || e.validiteAnnees > 30) {
        erreurs.push(`${prefixe} - « ${e.libelle} » : la validité doit être comprise entre 0 et 30 ans.`)
      }
      if (e.actif && e.motsCles.length === 0 && e.domaines.length === 0) {
        erreurs.push(`${prefixe} - « ${e.libelle} » : indiquer au moins un mot-clé ou un domaine ciblé.`)
      }
    }
  }
  for (const grade of regles.grades) {
    if (grade.rang === 0) continue
    const c = grade.conditions
    if (!Number.isFinite(c.ancienneteMinAnnees) || c.ancienneteMinAnnees < 0 || c.ancienneteMinAnnees > 50) {
      erreurs.push(`Nomination ${grade.libelle} : ancienneté minimale entre 0 et 50 ans.`)
    }
    if (!Number.isFinite(c.missionsMin) || c.missionsMin < 0 || c.missionsMin > 500) {
      erreurs.push(`Nomination ${grade.libelle} : nombre de missions minimal entre 0 et 500.`)
    }
    validerExigences(c.exigences, `Nomination ${grade.libelle}`)
  }
  if (regles.maintien.actif) {
    validerExigences(regles.maintien.exigences, 'Maintien des compétences')
  }
  return erreurs
}

function copieDefauts(): ReglesCarriereInspecteur {
  return normaliserCarriereInspecteur(DEFAULT_CARRIERE_INSPECTEUR)
}

export function lireCarriereInspecteurCache(): ReglesCarriereInspecteur {
  if (typeof window === 'undefined') return copieDefauts()
  try {
    const raw = window.localStorage.getItem(CARRIERE_INSPECTEUR_STORAGE_KEY)
    if (!raw) return copieDefauts()
    return normaliserCarriereInspecteur(JSON.parse(raw))
  } catch {
    return copieDefauts()
  }
}

let courant: ReglesCarriereInspecteur = lireCarriereInspecteurCache()

function recompute(next: ReglesCarriereInspecteur) {
  courant = next
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(CARRIERE_INSPECTEUR_STORAGE_KEY, JSON.stringify(next))
    } catch { /* stockage indisponible */ }
  }
}

export function appliquerCarriereInspecteur(raw: unknown): ReglesCarriereInspecteur {
  const next = normaliserCarriereInspecteur(raw)
  recompute(next)
  return next
}

export function ecrireCarriereInspecteurCache(regles: ReglesCarriereInspecteur): void {
  recompute(normaliserCarriereInspecteur(regles))
}

export function lireCarriereInspecteur(): ReglesCarriereInspecteur {
  return courant
}

// ─────────────────────────────────────────────────────────────────────────────
// Moteur d'évaluation du parcours
// ─────────────────────────────────────────────────────────────────────────────

export interface EvaluationExigence {
  exigenceId: string
  libelle: string
  type: TypeExigence
  statut: 'validee' | 'expiree' | 'manquante'
  formationId?: string
  formationTitre?: string
  date?: string
  note?: number
  evaluationMin: number
  validiteAnnees: number
}

export interface ConditionParcours {
  id: 'anciennete' | 'missions' | 'commission' | 'visaDG' | 'serment'
  libelle: string
  /** true = condition vérifiable remplie ; false = non remplie.
   *  Pour les actes officiels, toujours `null` (non déductible des données). */
  ok: boolean | null
  bloquant: boolean
  detail: string
}

export interface EvaluationEtape {
  grade: GradeInspecteur
  libelle: string
  rang: number
  statut: 'atteint' | 'eligible' | 'en_preparation' | 'a_venir'
  exigences: EvaluationExigence[]
  conditions: ConditionParcours[]
  progression: { validees: number; total: number; pourcentage: number }
}

export interface ParcoursInspecteur {
  inspecteurId: string
  gradeActuel: GradeInspecteur
  rangActuel: number
  domainePrincipal: string
  ancienneteAnnees: number
  dateReferenceAnciennete: string
  ancienneteEstimee: boolean
  nombreMissions: number
  etapes: EvaluationEtape[]
  prochaineEtape?: EvaluationEtape
  eligibleProchainGrade: boolean
  maintien: {
    statut: 'inactif' | 'ok' | 'a_renouveler' | 'incomplet'
    exigences: EvaluationExigence[]
  }
}

export function normaliserTexte(valeur: string): string {
  return (valeur || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

function dateFormation(f: Formation): number {
  const brut = f.date || f.date_debut_reelle || f.created_at
  if (!brut) return 0
  const t = new Date(brut).getTime()
  return Number.isFinite(t) ? t : 0
}

function anneesDepuis(dateIso: string | undefined, now: Date): number {
  if (!dateIso) return 0
  const t = new Date(dateIso).getTime()
  if (!Number.isFinite(t)) return 0
  return Math.max(0, (now.getTime() - t) / 31557600000)
}

function trouverFormationValide(
  inspecteur: Inspecteur,
  formations: Formation[],
  exigence: ExigenceFormationCarriere,
  now: Date,
): EvaluationExigence {
  const motsCles = (exigence.motsCles || []).map(normaliserTexte).filter(Boolean)
  const domainesExiges = (exigence.domaines || [])
    .map(d => normaliserDomaineInspecteur(d))
    .filter((d): d is NonNullable<typeof d> => !!d)
  const domaineInspecteur = normaliserDomaineInspecteur(inspecteur.domaine_principal) || inspecteur.domaine_principal

  const candidats = (formations || [])
    .filter((f) => {
      if (!f || f.deleted_at) return false
      if (!Array.isArray(f.participants) || !f.participants.includes(inspecteur.id)) return false
      if (f.statut !== 'terminee') return false
      const domainesFormation = (f.domaines && f.domaines.length ? f.domaines : [domaineInspecteur])
        .map(d => normaliserDomaineInspecteur(d) || d)
      if (domainesExiges.length > 0 && !domainesExiges.some(d => domainesFormation.includes(d))) return false
      if (motsCles.length > 0) {
        const titre = normaliserTexte(f.titre || '')
        if (!motsCles.some(m => titre.includes(m))) return false
      }
      const note = f.evaluation?.[inspecteur.id]
      if (exigence.evaluationMin > 0) {
        if (typeof note !== 'number' || note < exigence.evaluationMin) return false
      }
      return true
    })
    .sort((a, b) => dateFormation(b) - dateFormation(a))

  const plusRecente = candidats[0]
  if (!plusRecente) {
    return {
      exigenceId: exigence.id,
      libelle: exigence.libelle,
      type: exigence.type,
      statut: 'manquante',
      evaluationMin: exigence.evaluationMin,
      validiteAnnees: exigence.validiteAnnees,
    }
  }

  const dateBrute = plusRecente.date || plusRecente.date_debut_reelle || plusRecente.created_at
  const note = plusRecente.evaluation?.[inspecteur.id]
  const expiree = exigence.validiteAnnees > 0
    && anneesDepuis(dateBrute, now) > exigence.validiteAnnees

  return {
    exigenceId: exigence.id,
    libelle: exigence.libelle,
    type: exigence.type,
    statut: expiree ? 'expiree' : 'validee',
    formationId: plusRecente.id,
    formationTitre: plusRecente.titre,
    date: dateBrute,
    note: typeof note === 'number' ? note : undefined,
    evaluationMin: exigence.evaluationMin,
    validiteAnnees: exigence.validiteAnnees,
  }
}

function compterMissions(inspecteur: Inspecteur, surveillances: Surveillance[]): number {
  return (surveillances || []).filter((s) => {
    const equipe = (s.equipe_ids || []) as string[]
    return equipe.includes(inspecteur.id)
      && s.statut !== 'planifiee'
      && (s.statut as string) !== 'annulee'
  }).length
}

/** Une exigence ciblée sur un ou plusieurs domaines ne concerne que les inspecteurs de ces domaines. */
export function exigenceConcerneDomaine(
  exigence: Pick<ExigenceFormationCarriere, 'domaines'>,
  domaineInspecteur: unknown,
): boolean {
  if (!exigence.domaines || exigence.domaines.length === 0) return true
  const domaine = normaliserDomaineInspecteur(domaineInspecteur)
  if (!domaine) return false
  return exigence.domaines.some(d => normaliserDomaineInspecteur(d) === domaine)
}

export function evaluerParcoursCarriere(
  inspecteur: Inspecteur,
  formations: Formation[],
  surveillances: Surveillance[],
  regles: ReglesCarriereInspecteur = lireCarriereInspecteur(),
  now: Date = new Date(),
): ParcoursInspecteur {
  const grades = regles.grades.length > 0 ? regles.grades : DEFAULT_CARRIERE_INSPECTEUR.grades
  const rangActuel = Math.max(0, grades.findIndex(g => g.id === inspecteur.type))
  const gradeActuel = grades[rangActuel]?.id || 'cadre_technique'
  const domaineNormalise = normaliserDomaineInspecteur(inspecteur.domaine_principal)
  const domaineReference = domaineNormalise || inspecteur.domaine_principal

  const dateReference = inspecteur.date_nomination_grade || inspecteur.created_at || now.toISOString()
  const ancienneteEstimee = !inspecteur.date_nomination_grade
  const ancienneteAnnees = anneesDepuis(dateReference, now)
  const nombreMissions = compterMissions(inspecteur, surveillances)

  // Maintien des compétences (veille périodique)
  const maintienActif = regles.maintien.actif
  const maintienExigences = maintienActif
    ? regles.maintien.exigences
        .filter(e => e.actif && exigenceConcerneDomaine(e, domaineReference))
        .map(e => trouverFormationValide(inspecteur, formations, e, now))
    : []
  let maintienStatut: ParcoursInspecteur['maintien']['statut'] = 'inactif'
  if (maintienActif) {
    const expirees = maintienExigences.filter(e => e.statut === 'expiree').length
    const manquantes = maintienExigences.filter(e => e.statut === 'manquante').length
    if (maintienExigences.length === 0) maintienStatut = 'ok'
    else if (expirees > 0) maintienStatut = 'a_renouveler'
    else if (manquantes > 0) maintienStatut = 'incomplet'
    else maintienStatut = 'ok'
  }
  const maintienBloque = maintienActif && regles.maintien.bloquerNomination && maintienStatut !== 'ok'

  const etapes: EvaluationEtape[] = grades.map((grade) => {
    const estAtteint = grade.rang <= rangActuel
    if (estAtteint) {
      return {
        grade: grade.id,
        libelle: grade.libelle,
        rang: grade.rang,
        statut: 'atteint' as const,
        exigences: [],
        conditions: [],
        progression: { validees: 1, total: 1, pourcentage: 100 },
      }
    }
    if (grade.rang > rangActuel + 1) {
      return {
        grade: grade.id,
        libelle: grade.libelle,
        rang: grade.rang,
        statut: 'a_venir' as const,
        exigences: [],
        conditions: [],
        progression: { validees: 0, total: 1, pourcentage: 0 },
      }
    }

    // Prochaine étape : évaluation détaillée du dossier de nomination
    const c = grade.conditions
    const conditions: ConditionParcours[] = []
    let validees = 0
    let total = 0

    if (c.ancienneteMinAnnees > 0) {
      const ok = ancienneteAnnees >= c.ancienneteMinAnnees
      total++
      if (ok) validees++
      conditions.push({
        id: 'anciennete',
        libelle: `Ancienneté dans le grade actuel (${c.ancienneteMinAnnees} an${c.ancienneteMinAnnees > 1 ? 's' : ''})`,
        ok,
        bloquant: true,
        detail: `${ancienneteAnnees.toFixed(1)} an${ancienneteAnnees >= 2 ? 's' : ''}${ancienneteEstimee ? ' (estimée depuis la création de la fiche)' : ''}`,
      })
    }
    if (c.missionsMin > 0) {
      const ok = nombreMissions >= c.missionsMin
      total++
      if (ok) validees++
      conditions.push({
        id: 'missions',
        libelle: `Missions réalisées (${c.missionsMin} minimum)`,
        ok,
        bloquant: true,
        detail: `${nombreMissions} mission${nombreMissions > 1 ? 's' : ''} réalisée${nombreMissions > 1 ? 's' : ''}`,
      })
    }

    const exigences = c.exigences
      .filter(e => e.actif && exigenceConcerneDomaine(e, domaineReference))
      .map((e) => {
        const evaluation = trouverFormationValide(inspecteur, formations, e, now)
        total++
        if (evaluation.statut === 'validee') validees++
        return evaluation
      })

    let dossierComplet = validees === total && !maintienBloque
    const statut: EvaluationEtape['statut'] = dossierComplet ? 'eligible' : 'en_preparation'

    conditions.push({
      id: 'commission',
      libelle: 'Passage devant la commission de sélection',
      ok: c.commission ? null : true,
      bloquant: false,
      detail: c.commission ? 'Acte officiel requis' : 'Non requis',
    })
    conditions.push({
      id: 'visaDG',
      libelle: 'Décision / visa du Directeur général',
      ok: c.visaDG ? null : true,
      bloquant: false,
      detail: c.visaDG ? 'Acte officiel requis' : 'Non requis',
    })
    conditions.push({
      id: 'serment',
      libelle: 'Prestation de serment',
      ok: c.serment ? null : true,
      bloquant: false,
      detail: c.serment ? 'Acte officiel requis' : 'Non requis',
    })

    return {
      grade: grade.id,
      libelle: grade.libelle,
      rang: grade.rang,
      statut,
      exigences,
      conditions,
      progression: {
        validees,
        total,
        pourcentage: total > 0 ? Math.round((validees / total) * 100) : 100,
      },
    }
  })

  const prochaineEtape = etapes.find(e => e.rang === rangActuel + 1)
  if (prochaineEtape && maintienBloque) {
    prochaineEtape.statut = 'en_preparation'
  }

  return {
    inspecteurId: inspecteur.id,
    gradeActuel,
    rangActuel,
    domainePrincipal: domaineReference,
    ancienneteAnnees,
    dateReferenceAnciennete: dateReference,
    ancienneteEstimee,
    nombreMissions,
    etapes,
    prochaineEtape,
    eligibleProchainGrade: prochaineEtape?.statut === 'eligible',
    maintien: {
      statut: maintienStatut,
      exigences: maintienExigences,
    },
  }
}
