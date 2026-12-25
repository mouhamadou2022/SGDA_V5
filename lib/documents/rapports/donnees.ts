// lib/documents/rapportIA/donnees.ts
// Collecte déterministe des données réelles AVANT rédaction IA : l'IA reçoit
// un paquet de faits, d'indicateurs et de tableaux calculés par le code
// (aucun chiffre inventé). Pur : l'état applicatif est passé en paramètre.

import { getSgsMaturiteLabel } from '@/lib/utils'
import { libelleNiveauRisqueEcart } from '@/lib/ecarts/niveauEcart'
import { libelleStatutEcart } from '@/lib/ecarts/statutEcart'
import { construireIndicateursRapportSurveillance } from '@/lib/documents/studio/indicateurs'
import { engineFeedback } from '@/lib/ia/engines/engineFeedback'
import { inspecteurMonitoring } from '@/lib/ia/engines/inspecteurMonitoring'
import { DOMAINES_SURVEILLANCE, getDomaineLabel } from '@/lib/domaines'
import { construireSynthesePac, formaterTauxPac } from '@/lib/pac/pacProgression'
import { construireTableauPac } from '@/lib/pac/pacRapport'
import { isSGSApplicable } from '@/lib/risque'

export type ModuleRapportIA = 'aerodrome' | 'profil_risque' | 'ml_monitoring' | 'surveillance' | 'global'

export interface DemandePaquetRapport {
  module: ModuleRapportIA
  aerodromeId?: string
  surveillanceId?: string
  instruction?: string
  date?: string
}

export interface MetaSuggereeRapport {
  titre: string
  sousTitre?: string
  reference?: string
  aerodrome?: string
}

export interface PaquetDonneesRapport {
  module: ModuleRapportIA
  moduleLibelle: string
  objet: string
  dateDonnees: string
  instruction?: string
  metaSuggeree: MetaSuggereeRapport
  indicateursCles: Array<{ libelle: string; valeur: string }>
  tableaux: Array<{ titre: string; entetes: string[]; lignes: string[][]; note?: string }>
  faits: string[]
  /** Points de lecture calculés à partir des données pour expliquer les chiffres. */
  analyses: string[]
  /** Signification des sigles et domaines (à respecter dans la rédaction). */
  glossaire: Array<{ sigle: string; signification: string }>
  sources: string[]
  limites: string[]
}

export interface EtatDonneesRapport {
  aerodromes?: any[]
  profilsRisque?: Record<string, any>
  ecarts?: any[]
  surveillances?: any[]
  plannings?: any[]
  certifications?: any[]
  homologations?: any[]
  evenements?: any[]
  utilisateurs?: any[]
  checklistItems?: Record<string, any[]>
  getChecklistItemsFromHierarchy?: (surveillanceId: string) => any[]
  learningFeedbacks?: any[]
  recalibrationAlerts?: any[]
  benchmarkOutcome?: any
  activeModelName?: string | null
  activeModelTrainedAt?: string | null
  currentModel?: any
  rfModelInfo?: any
  graphModelInfo?: any
  rfSamplesCount?: number
  modelMetrics?: any
  calculatePerformance?: () => any
  getDetailedLearningStats?: () => any
  getLearningStatsPAC?: () => any
  getMLRiskCorrelation?: () => any
  user?: any
}

export const LIBELLES_MODULES_RAPPORT: Record<ModuleRapportIA, string> = {
  aerodrome: 'Aérodromes',
  profil_risque: 'Profil de risque',
  ml_monitoring: 'Monitoring ML',
  surveillance: 'Surveillance',
  global: 'Synthèse réseau',
}

const LIBELLE_NIVEAU: Record<string, string> = {
  critique: 'Critique',
  eleve: 'Élevé',
  moyen: 'Moyen',
  faible: 'Faible',
  tres_faible: 'Très faible',
}

const GLOSSAIRE_RAPPORT: Array<{ sigle: string; signification: string }> = (() => {
  const map = new Map<string, string>()
  for (const d of DOMAINES_SURVEILLANCE) map.set(d.code, d.label)
  const ajouts: Array<[string, string]> = [
    ['ANACIM', "Agence nationale de l'aviation civile et de la météorologie"],
    ['DNAA', 'Direction de la Navigation Aérienne et des Aérodromes'],
    ['OACI', "Organisation de l'aviation civile internationale"],
    ['RAS 14', 'Règlement aéronautique du Sénégal n° 14 — Aérodromes'],
    ['PAC', "Plan d'actions correctives"],
    ['SMS', 'Système de management de la sécurité (SGS en français)'],
    ['SSLI', "Service de sauvetage et de lutte contre l'incendie"],
    ['NOTAM', 'Avis aux navigants'],
    ['FOD', "Débris d'objets étrangers (Foreign Object Debris)"],
    ['ML', 'Machine Learning (apprentissage automatique)'],
    ['AIBD', 'Aéroport international Blaise DIAGNE'],
  ]
  for (const [sigle, signification] of ajouts) {
    if (!map.has(sigle)) map.set(sigle, signification)
  }
  return [...map.entries()].map(([sigle, signification]) => ({ sigle, signification }))
})()

function domaineLisible(code: unknown): string {
  const c = String(code || '').trim().toUpperCase()
  if (!c) return 'Non précisé'
  const label = getDomaineLabel(c)
  return label && label !== c ? `${c} — ${label}` : c
}

const LIBELLE_STATUT_SURV: Record<string, string> = {
  planifiee: 'Planifiée',
  en_cours: 'En cours',
  checklist_signee: 'Checklist signée',
  ecarts_signes: 'Écarts signés',
  rapport_signe: 'Rapport signé',
  lettre_signee: 'Lettre signée',
  transmise: 'Transmise',
  archivee: 'Archivée',
}

function libelleStatutSurveillance(statut: unknown): string {
  const s = String(statut || '').trim()
  return LIBELLE_STATUT_SURV[s.toLowerCase()] || s || '—'
}

const LIBELLE_TYPE_SURV: Record<string, string> = {
  periodique: 'Surveillance périodique',
  inopine: 'Surveillance inopinée',
  inopinee: 'Surveillance inopinée',
  maintien: 'Surveillance de maintien',
  certification: 'Certification',
  homologation: 'Homologation',
  suivi_ecarts: "Suivi des écarts",
  mise_oeuvre_pac: 'Mise en œuvre PAC',
  programmee: 'Surveillance programmée',
  speciale: 'Surveillance spéciale',
  surveillance: 'Surveillance',
  evenement: 'Suivi d’événement',
  audit_complet: 'Audit complet',
  urgence: 'Inspection d’urgence',
  ecart: 'Suivi d’écart',
}

export function formatDateRapport(valeur: unknown): string {
  if (!valeur) return '—'
  const s = String(valeur)
  const d = /^\d{4}-\d{2}-\d{2}/.test(s) ? new Date(s.length === 10 ? `${s}T12:00:00` : s) : new Date(s)
  if (Number.isNaN(d.getTime())) return s
  return d.toLocaleDateString('fr-FR')
}

export function formatDateHeureRapport(valeur: unknown): string {
  if (!valeur) return '—'
  const d = new Date(String(valeur))
  if (Number.isNaN(d.getTime())) return String(valeur)
  return d.toLocaleDateString('fr-FR')
}

function arrondir(valeur: unknown): number | null {
  const n = Number(valeur)
  return Number.isFinite(n) ? Math.round(n) : null
}

function pourcent(numerateur: number, denominateur: number): string {
  if (!denominateur) return '0 %'
  return `${Math.round((numerateur / denominateur) * 100)} %`
}

function nomAerodrome(aero: any): string {
  const code = String(aero?.code_oaci || '').trim()
  const nom = String(aero?.nom || '').trim()
  return `${code || '—'} — ${nom || 'Aérodrome'}`
}

function normTexte(valeur: unknown): string {
  return String(valeur ?? '').trim()
}

function tronquer(valeur: unknown, max = 140): string {
  const t = String(valeur ?? '').replace(/\s+/g, ' ').trim()
  return t.length > max ? `${t.slice(0, max - 1)}…` : t
}

function aerodromesActifs(etat: EtatDonneesRapport): any[] {
  return (etat.aerodromes || []).filter(a => a && !a.deleted_at)
}

function ecartsActifs(etat: EtatDonneesRapport): any[] {
  return (etat.ecarts || []).filter(e => e && !e.deleted_at)
}

function estOuvert(e: any): boolean {
  return e?.statut !== 'cloture'
}

function estEnRetard(e: any): boolean {
  if (!estOuvert(e)) return false
  const delai = e?.delai_pac || e?.delai_regularisation
  if (!delai) return false
  const d = new Date(delai)
  return !Number.isNaN(d.getTime()) && d.getTime() < Date.now()
}

function repartir(valeurs: string[]): Array<{ label: string; count: number }> {
  const map = new Map<string, number>()
  for (const v of valeurs) map.set(v, (map.get(v) || 0) + 1)
  return [...map.entries()].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count)
}

function profilLecture(p: any): string {
  if (!p) return 'non calculé'
  const score = arrondir(p.score_global)
  const niveau = LIBELLE_NIVEAU[String(p.niveau || '').toLowerCase()] || p.niveau || 'niveau non précisé'
  return `score ${score ?? '—'}/100 (${niveau}), tendance ${p.tendance || 'stable'}`
}

function scoreMoyen(profils: any[]): number | null {
  const valeurs = profils.map(p => Number(p?.score_global)).filter(Number.isFinite)
  if (valeurs.length === 0) return null
  return Math.round(valeurs.reduce((s, v) => s + v, 0) / valeurs.length)
}

function ligneProfil(aero: any, p: any): string[] {
  return [
    String(aero?.code_oaci || '—'),
    String(aero?.nom || '—'),
    String(aero?.region || '—'),
    p ? String(arrondir(p.score_global) ?? '—') : '—',
    p ? (LIBELLE_NIVEAU[String(p.niveau || '').toLowerCase()] || String(p.niveau || '—')) : '—',
    p ? String(p.tendance || 'stable') : '—',
    p ? String(arrondir(p.prediction_3m) ?? '—') : '—',
  ]
}

// ============================================================
// COLLECTES PAR MODULE
// ============================================================

function normaliserComparaison(texte: unknown): string {
  return String(texte ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

function trouverAerodromeCite(texte: string, aerodromes: any[]): any | null {
  const q = normaliserComparaison(texte)
  if (!q) return null
  for (const a of aerodromes) {
    const code = normaliserComparaison(a.code_oaci)
    if (code && code.length >= 3 && new RegExp(`(^|[^a-z0-9])${code.replace(/[^a-z0-9]/g, '')}([^a-z0-9]|$)`).test(q)) return a
    const nom = normaliserComparaison(a.nom)
    const mots = nom.split(' ').filter(m => m.length >= 5 && !['aeroport', 'aerodrome', 'international', 'national'].includes(m))
    if (mots.some(m => q.includes(m))) return a
  }
  return null
}

function collecterGlobal(etat: EtatDonneesRapport, demande: DemandePaquetRapport): PaquetDonneesRapport {
  const aerodromes = aerodromesActifs(etat)
  const profils = etat.profilsRisque || {}
  const ecarts = ecartsActifs(etat)
  const ouverts = ecarts.filter(estOuvert)
  const critiques = ouverts.filter(e => String(e.niveau_risque || '').toLowerCase() === 'critique')
  const surveillances = (etat.surveillances || []).filter(s => s && !s.deleted_at)
  const profilsListe = aerodromes.map(a => profils[a.id]).filter(Boolean)
  const moyen = scoreMoyen(profilsListe)
  const aujourdHui = new Date().toISOString().slice(0, 10)

  const parScore = [...aerodromes].sort((a, b) => {
    const sa = Number(profils[a.id]?.score_global ?? 999)
    const sb = Number(profils[b.id]?.score_global ?? 999)
    return sa - sb
  })
  const plusRisque = parScore[0]
  const plusSain = [...parScore].reverse()[0]
  const surveillancesParStatut = repartir(surveillances.map(s => libelleStatutSurveillance(s.statut)))
  const ecartsParNiveau = repartir(ouverts.map(e => LIBELLE_NIVEAU[String(e.niveau_risque || '').toLowerCase()] || String(e.niveau_risque || 'non précisé')))
  const ecartsParDomaine = repartir(ouverts.map(e => domaineLisible(e.domaine)))
  const cite = trouverAerodromeCite(demande.instruction || '', aerodromes)
  const faitCite = cite
    ? `Aérodrome mentionné dans la consigne : ${nomAerodrome(cite)} — ${profilLecture(profils[cite.id])} — bien référencé dans le réseau.`
    : ''
  const analyses: string[] = []
  if (ouverts.length > 0) {
    const enRetard = ouverts.filter(estEnRetard).length
    analyses.push(`Sur ${ouverts.length} écart(s) ouvert(s), ${critiques.length} sont critiques (${pourcent(critiques.length, ouverts.length)}) et ${enRetard} dépassent leur délai PAC (${pourcent(enRetard, ouverts.length)}).`)
    const topDomaine = ecartsParDomaine[0]
    if (topDomaine) analyses.push(`Le domaine ${topDomaine.label} concentre ${topDomaine.count} écart(s) ouvert(s) (${pourcent(topDomaine.count, ouverts.length)}), ce qui en fait le principal axe d'effort.`)
  }
  if (moyen != null && plusRisque && profils[plusRisque.id]) {
    const scorePlusRisque = arrondir(profils[plusRisque.id].score_global)
    if (scorePlusRisque != null && scorePlusRisque < moyen) {
      analyses.push(`${nomAerodrome(plusRisque)} se situe à ${scorePlusRisque}/100, soit ${moyen - scorePlusRisque} point(s) sous la moyenne du réseau (${moyen}/100).`)
    }
  }
  if (surveillances.length > 0) {
    analyses.push(`Surveillances : ${surveillancesParStatut.map(s => `${s.label} (${s.count})`).join(', ')}. Les statuts « Écarts signés » et « Rapport signé » correspondent à des constats déjà formalisés à instruire.`)
  }

  return {
    module: 'global',
    moduleLibelle: LIBELLES_MODULES_RAPPORT.global,
    objet: 'Réseau des aérodromes ANACIM',
    dateDonnees: aujourdHui,
    ...(demande.instruction ? { instruction: demande.instruction } : {}),
    metaSuggeree: {
      titre: 'RAPPORT DE SYNTHÈSE — RÉSEAU DES AÉRODROMES ANACIM',
      sousTitre: `Situation consolidée au ${formatDateRapport(aujourdHui)}`,
      reference: `ANACIM/DNAA/SYNTHESE/${aujourdHui.replace(/-/g, '')}`,
    },
    indicateursCles: [
      { libelle: 'Aérodromes suivis', valeur: String(aerodromes.length) },
      { libelle: 'Score moyen', valeur: moyen != null ? `${moyen}/100` : '—' },
      { libelle: 'Écarts ouverts', valeur: String(ouverts.length) },
      { libelle: 'Écarts critiques ouverts', valeur: String(critiques.length) },
      { libelle: 'Surveillances', valeur: String(surveillances.length) },
    ],
    tableaux: [
      {
        titre: 'Situation par aérodrome',
        entetes: ['OACI', 'Aérodrome', 'Région', 'Score', 'Niveau', 'Tendance', 'Prédiction 3 mois'],
        lignes: parScore.map(a => ligneProfil(a, profils[a.id])),
        note: 'Source : profils de risque SGDA ; tri du score le plus faible au plus élevé.',
      },
      {
        titre: 'Écarts ouverts par niveau de risque',
        entetes: ['Niveau', 'Nombre'],
        lignes: ecartsParNiveau.map(x => [x.label, String(x.count)]),
      },
      {
        titre: 'Écarts ouverts par domaine',
        entetes: ['Domaine', 'Nombre'],
        lignes: ecartsParDomaine.slice(0, 15).map(x => [x.label, String(x.count)]),
      },
      {
        titre: 'Surveillances par statut',
        entetes: ['Statut', 'Nombre'],
        lignes: surveillancesParStatut.map(x => [x.label, String(x.count)]),
      },
    ],
    faits: [
      ...(faitCite ? [faitCite] : []),
      `${aerodromes.length} aérodrome(s) suivi(s) dans le réseau ; score moyen ${moyen != null ? `${moyen}/100` : 'non disponible'}.`,
      `${ouverts.length} écart(s) ouvert(s), dont ${critiques.length} critique(s) ; ${ecarts.filter(estEnRetard).length} en retard sur leur délai PAC.`,
      plusRisque && profils[plusRisque.id]
        ? `Site le plus dégradé : ${nomAerodrome(plusRisque)} — ${profilLecture(profils[plusRisque.id])}.`
        : 'Aucun profil de risque calculé.',
      plusSain && profils[plusSain.id]
        ? `Site au score le plus élevé : ${nomAerodrome(plusSain)} — ${profilLecture(profils[plusSain.id])}.`
        : '',
      `${surveillances.length} surveillance(s) enregistrée(s) (${surveillancesParStatut.map(s => `${s.label} : ${s.count}`).join(', ') || 'aucune'}).`,
    ].filter(Boolean),
    analyses,
    glossaire: GLOSSAIRE_RAPPORT,
    sources: ['Aérodromes (SGDA)', 'Profils de risque (SGDA)', 'Écarts (SGDA)', 'Surveillances (SGDA)'],
    limites: ['Données issues de l’application au moment de la génération ; les profils non calculés sont signalés « — ».'],
  }
}

function collecterAerodrome(etat: EtatDonneesRapport, demande: DemandePaquetRapport): PaquetDonneesRapport {
  const aerodromes = aerodromesActifs(etat)
  const aero = aerodromes.find(a => a.id === demande.aerodromeId || a.code_oaci === demande.aerodromeId)
  if (!aero) {
    const global = collecterGlobal(etat, demande)
    return {
      ...global,
      objet: 'Réseau des aérodromes ANACIM',
      limites: [...global.limites, 'Aérodrome demandé introuvable : rapport consolidé du réseau produit.'],
    }
  }
  const profil = (etat.profilsRisque || {})[aero.id] || null
  const tousEcarts = ecartsActifs(etat).filter(e => e.aerodrome_id === aero.id)
  const ouverts = tousEcarts.filter(estOuvert)
  const critiques = ouverts.filter(e => String(e.niveau_risque || '').toLowerCase() === 'critique')
  const surv = (etat.surveillances || [])
    .filter(s => s && !s.deleted_at && s.aerodrome_id === aero.id)
    .sort((a, b) => new Date(b.date_debut || 0).getTime() - new Date(a.date_debut || 0).getTime())
  const evts = (etat.evenements || [])
    .filter(e => e && e.aerodrome_id === aero.id)
    .sort((a, b) => new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime())
  const certs = (etat.certifications || []).filter(c => c && c.aerodrome_id === aero.id)
  const homos = (etat.homologations || []).filter(h => h && h.aerodrome_id === aero.id)
  const aujourdHui = new Date().toISOString().slice(0, 10)
  const maturite = profil && profil.c1 != null
    ? getSgsMaturiteLabel(Number(profil.c1))
    : (aero.maturite_sgs != null ? String(aero.maturite_sgs) : '—')

  const fiche: string[][] = [
    ['Code OACI', String(aero.code_oaci || '—')],
    ['Nom', String(aero.nom || '—')],
    ['Type', String(aero.type || '—')],
    ['Type d’entité', String(aero.type_entite || '—')],
    ['Région', String(aero.region || '—')],
    ['Catégorie SSLIA', String(aero.categorie_sslia || '—')],
    ['Exploitant', String(aero.exploitant_nom || '—')],
    ['Statut', String(aero.statut || '—')],
    ['Statut SGS', aero.statut_sgs === 'non_applicable' ? 'Non applicable' : String(aero.statut_sgs || '—')],
    ['Maturité SGS', aero.statut_sgs === 'non_applicable' ? 'Non applicable' : maturite],
    ['Certification / homologation', String(aero.statut_certification || '—')],
    ['Horaires', String(aero.horaires || '—')],
    ['Aides visuelles', Array.isArray(aero.aides_visuelles) && aero.aides_visuelles.length ? aero.aides_visuelles.join(', ') : '—'],
    ['Coordonnées', Number.isFinite(Number(aero.lat)) && Number.isFinite(Number(aero.lon)) ? `${aero.lat}, ${aero.lon}` : '—'],
  ]
  if (aero.piste_principale) {
    const p = aero.piste_principale
    fiche.push([
      'Piste principale',
      `${p.longueur ?? '—'} m × ${p.largeur ?? '—'} m, orientation ${p.orientation || '—'}, revêtement ${p.revetement || '—'}, code ${p.code_reference || '—'}`,
    ])
  }

  const tableaux: PaquetDonneesRapport['tableaux'] = [
    {
      titre: 'Fiche signalétique de l’aérodrome',
      entetes: ['Rubrique', 'Valeur'],
      lignes: fiche,
      note: 'Source : référentiel des aérodromes SGDA.',
    },
    {
      titre: 'Profil de risque C1–C5',
      entetes: ['Critère', 'Valeur /100', 'Lecture'],
      lignes: profil
        ? [
            ['C1 — Maturité SGS', String(arrondir(profil.c1) ?? '—'), aero.statut_sgs === 'non_applicable' ? 'Non applicable' : getSgsMaturiteLabel(Number(profil.c1))],
            ['C2 — Efficacité PAC', String(arrondir(profil.c2) ?? '—'), ''],
            ['C3 — Conformité', String(arrondir(profil.c3) ?? '—'), ''],
            ['C4 — Charge critique', String(arrondir(profil.c4) ?? '—'), ''],
            ['C5 — Résilience', String(arrondir(profil.c5) ?? '—'), ''],
            ['Score global', String(arrondir(profil.score_global) ?? '—'), `${LIBELLE_NIVEAU[String(profil.niveau || '').toLowerCase()] || profil.niveau || '—'} — tendance ${profil.tendance || 'stable'}`],
            ['Prédiction 3 mois', String(arrondir(profil.prediction_3m) ?? '—'), ''],
            ['Prédiction 6 mois', String(arrondir(profil.prediction_6m) ?? '—'), ''],
          ]
        : [],
      note: 'Source : profil de risque calculé par SGDA.',
    },
  ]

  if (ouverts.length > 0) {
    tableaux.push({
      titre: `Écarts ouverts (${ouverts.length})`,
      entetes: ['Référence', 'Domaine', 'Constat', 'Niveau', 'Statut', 'Délai PAC'],
      lignes: [...ouverts]
        .sort((a, b) => ['critique', 'eleve', 'moyen', 'faible', 'tres_faible'].indexOf(String(a.niveau_risque)) - ['critique', 'eleve', 'moyen', 'faible', 'tres_faible'].indexOf(String(b.niveau_risque)))
        .slice(0, 20)
        .map(e => [
          String(e.reference || '—'),
          String(e.domaine || '—'),
          tronquer(e.libelle, 140),
          libelleNiveauRisqueEcart(e),
          libelleStatutEcart(e.statut),
          formatDateRapport(e.delai_pac || e.delai_regularisation),
        ]),
      note: 'Source : module Écarts SGDA ; les constats sont tronqués à 140 caractères.',
    })
  }
  if (surv.length > 0) {
    tableaux.push({
      titre: 'Surveillances récentes',
      entetes: ['Début', 'Fin', 'Type', 'Portée', 'Statut', 'Score'],
      lignes: surv.slice(0, 10).map(s => [
        formatDateRapport(s.date_debut),
        formatDateRapport(s.date_fin),
        LIBELLE_TYPE_SURV[String(s.type || '').toLowerCase()] || String(s.type || '—'),
        Array.isArray(s.portee) && s.portee.length ? s.portee.join(', ') : '—',
        libelleStatutSurveillance(s.statut),
        s.score_global != null ? `${arrondir(s.score_global)}/100` : '—',
      ]),
    })
  }
  if (evts.length > 0) {
    tableaux.push({
      titre: 'Événements de sécurité récents',
      entetes: ['Date', 'Titre', 'Gravité', 'Statut'],
      lignes: evts.slice(0, 10).map(e => [
        formatDateRapport(e.date),
        tronquer(e.titre || e.description || '—', 120),
        String(e.gravite || '—'),
        String(e.statut || '—'),
      ]),
    })
  }
  if (certs.length > 0 || homos.length > 0) {
    const lignes = [
      ...certs.map(c => ['Certification', String(c.statut_global || c.statut || '—'), formatDateRapport(c.date_expiration)]),
      ...homos.map(h => ['Homologation', String(h.statut_global || h.statut || '—'), formatDateRapport(h.date_expiration)]),
    ]
    tableaux.push({ titre: 'Dossiers réglementaires', entetes: ['Dossier', 'Statut', 'Expiration'], lignes })
  }

  const analyses: string[] = []
  if (profil) {
    const criteres: Array<[string, number | null]> = [
      ['C1 — Maturité SGS', arrondir(profil.c1)],
      ['C2 — Efficacité PAC', arrondir(profil.c2)],
      ['C3 — Conformité', arrondir(profil.c3)],
      ['C4 — Charge critique', arrondir(profil.c4)],
      ['C5 — Résilience', arrondir(profil.c5)],
    ]
    const applicables = aero.statut_sgs === 'non_applicable' ? criteres.filter(c => !c[0].startsWith('C1')) : criteres
    const plusFaible = [...applicables].filter(c => c[1] != null).sort((a, b) => (a[1] as number) - (b[1] as number))[0]
    if (plusFaible) {
      analyses.push(`Le critère le plus faible du profil est ${plusFaible[0]} (${plusFaible[1]}/100), qui pèse sur le score global (${arrondir(profil.score_global)}/100).`)
    }
    const pred = arrondir(profil.prediction_3m)
    const actuel = arrondir(profil.score_global)
    if (pred != null && actuel != null) {
      const delta = pred - actuel
      analyses.push(delta < 0
        ? `La prédiction à 3 mois (${pred}/100) est inférieure de ${Math.abs(delta)} point(s) au score actuel, signalant une dégradation attendue si aucune mesure n'est prise.`
        : delta > 0
          ? `La prédiction à 3 mois (${pred}/100) est supérieure de ${delta} point(s) au score actuel, suggérant une amélioration attendue.`
          : `La prédiction à 3 mois est stable à ${pred}/100.`)
    }
  }
  if (ouverts.length > 0) {
    const enRetard = ouverts.filter(estEnRetard).length
    analyses.push(`${ouverts.length} écart(s) ouvert(s) dont ${critiques.length} critique(s) ; ${enRetard} dépassent leur délai PAC.`)
    const topDomaine = repartir(ouverts.map(e => domaineLisible(e.domaine)))[0]
    if (topDomaine) analyses.push(`Le domaine ${topDomaine.label} concentre ${topDomaine.count} écart(s) ouvert(s) sur ce site.`)
  }
  if (critiques.length > 0) {
    analyses.push(`Écarts critiques ouverts à traiter en priorité : ${critiques.slice(0, 6).map(e => e.reference || tronquer(e.libelle, 40)).join(' ; ')}.`)
  }
  if (evts.length > 0) {
    const graves = evts.filter(e => ['critique', 'eleve'].includes(String(e.gravite || '').toLowerCase())).length
    if (graves > 0) analyses.push(`${graves} événement(s) de sécurité de gravité critique ou élevée sont enregistrés pour ce site.`)
  }
  if (surv.length === 0) analyses.push('Aucune surveillance n’est enregistrée pour ce site dans les données actuelles.')

  return {
    module: 'aerodrome',
    moduleLibelle: LIBELLES_MODULES_RAPPORT.aerodrome,
    objet: nomAerodrome(aero),
    dateDonnees: aujourdHui,
    ...(demande.instruction ? { instruction: demande.instruction } : {}),
    metaSuggeree: {
      titre: `RAPPORT SUR L’AÉRODROME ${String(aero.code_oaci || '')} — ${String(aero.nom || '')}`.toUpperCase(),
      sousTitre: `Situation opérationnelle, profil de risque et écarts — ${String(aero.region || '')}`,
      reference: `ANACIM/DNAA/AERO/${String(aero.code_oaci || 'SITE')}/${aujourdHui.replace(/-/g, '')}`,
      aerodrome: `${aero.code_oaci || ''} — ${aero.nom || ''}`.trim(),
    },
    indicateursCles: [
      { libelle: 'Score global de risque', valeur: profil ? `${arrondir(profil.score_global) ?? '—'}/100` : 'Non calculé' },
      { libelle: 'Niveau de risque', valeur: profil ? (LIBELLE_NIVEAU[String(profil.niveau || '').toLowerCase()] || String(profil.niveau || '—')) : '—' },
      { libelle: 'Écarts ouverts', valeur: String(ouverts.length) },
      { libelle: 'Écarts critiques ouverts', valeur: String(critiques.length) },
      { libelle: 'Surveillances', valeur: String(surv.length) },
    ],
    tableaux,
    faits: [
      `${nomAerodrome(aero)} — région ${aero.region || 'non précisée'}, type ${aero.type || 'non précisé'}, statut ${aero.statut || 'non précisé'}.`,
      `Profil de risque : ${profilLecture(profil)} ; C1 (maturité SGS) ${arrondir(profil?.c1) ?? '—'}/100.`,
      `${ouverts.length} écart(s) ouvert(s) dont ${critiques.length} critique(s) ; ${tousEcarts.length} écart(s) au total ; ${ouverts.filter(estEnRetard).length} en retard de délai PAC.`,
      `${surv.length} surveillance(s) enregistrée(s) pour ce site${surv[0] ? `, dernière le ${formatDateRapport(surv[0].date_debut)} (${LIBELLE_TYPE_SURV[String(surv[0].type || '').toLowerCase()] || surv[0].type || '—'})` : ''}.`,
      evts.length ? `${evts.length} événement(s) de sécurité enregistré(s) pour ce site.` : '',
    ].filter(Boolean),
    analyses,
    glossaire: GLOSSAIRE_RAPPORT,
    sources: [
      'Aérodromes (SGDA)',
      'Profils de risque (SGDA)',
      'Écarts (SGDA)',
      'Surveillances (SGDA)',
      ...(evts.length ? ['Événements de sécurité (SGDA)'] : []),
    ],
    limites: [
      ...(!profil ? ['Profil de risque non calculé pour ce site.'] : []),
      'Les délais et statuts reflètent les données enregistrées au moment de la génération.',
    ],
  }
}

function collecterProfilRisque(etat: EtatDonneesRapport, demande: DemandePaquetRapport): PaquetDonneesRapport {
  const aerodromes = aerodromesActifs(etat)
  const profils = etat.profilsRisque || {}
  const aero = demande.aerodromeId
    ? aerodromes.find(a => a.id === demande.aerodromeId || a.code_oaci === demande.aerodromeId)
    : null

  if (!aero) {
    const avecProfil = aerodromes.map(a => ({ a, p: profils[a.id] })).filter(x => x.p)
    const moyen = scoreMoyen(avecProfil.map(x => x.p))
    const critiques = avecProfil.filter(x => Number(x.p.score_global) < 30).length
    const excellents = avecProfil.filter(x => Number(x.p.score_global) >= 80).length
    const degradations = avecProfil.filter(x => x.p.tendance === 'baisse').length
    const aujourdHui = new Date().toISOString().slice(0, 10)
    const analyses: string[] = []
    if (avecProfil.length > 0) {
      const tries = [...avecProfil].sort((x, y) => Number(x.p.score_global) - Number(y.p.score_global))
      const pire = tries[0]
      const scorePire = arrondir(pire.p.score_global)
      if (moyen != null && scorePire != null && scorePire < moyen) {
        analyses.push(`${nomAerodrome(pire.a)} présente le score le plus faible (${scorePire}/100), soit ${moyen - scorePire} point(s) sous la moyenne du réseau (${moyen}/100).`)
      }
      analyses.push(`${degradations} site(s) sur ${avecProfil.length} sont en tendance baissière ; ${critiques} site(s) sont sous 30/100 et ${excellents} à 80/100 ou plus.`)
      const dimensions: Array<[string, string]> = [
        ['C1 — Maturité SGS', 'c1'], ['C2 — Efficacité PAC', 'c2'], ['C3 — Conformité', 'c3'],
        ['C4 — Charge critique', 'c4'], ['C5 — Résilience', 'c5'],
      ]
      const moyennes = dimensions.map(([label, cle]) => {
        const vals = avecProfil.map(x => Number((x.p as any)[cle])).filter(Number.isFinite)
        return { label, moyenne: vals.length ? Math.round(vals.reduce((s, v) => s + v, 0) / vals.length) : null }
      }).filter(x => x.moyenne != null).sort((a, b) => (a.moyenne as number) - (b.moyenne as number))
      if (moyennes.length > 1) {
        analyses.push(`À l'échelle du réseau, la dimension la plus faible est ${moyennes[0].label} (moyenne ${moyennes[0].moyenne}/100) et la plus solide est ${moyennes[moyennes.length - 1].label} (${moyennes[moyennes.length - 1].moyenne}/100).`)
      }
    }
    return {
      module: 'profil_risque',
      moduleLibelle: LIBELLES_MODULES_RAPPORT.profil_risque,
      objet: 'Vue d’ensemble des profils de risque',
      dateDonnees: aujourdHui,
      ...(demande.instruction ? { instruction: demande.instruction } : {}),
      metaSuggeree: {
        titre: 'RAPPORT D’ANALYSE DES PROFILS DE RISQUE — RÉSEAU ANACIM',
        sousTitre: 'Scores multicritères C1–C5, tendances et prédictions',
        reference: `ANACIM/DNAA/RISQUE/${aujourdHui.replace(/-/g, '')}`,
      },
      indicateursCles: [
        { libelle: 'Profils calculés', valeur: String(avecProfil.length) },
        { libelle: 'Score moyen', valeur: moyen != null ? `${moyen}/100` : '—' },
        { libelle: 'Sites critiques (< 30)', valeur: String(critiques) },
        { libelle: 'Sites excellents (≥ 80)', valeur: String(excellents) },
        { libelle: 'En dégradation', valeur: String(degradations) },
      ],
      tableaux: [
        {
          titre: 'Profils de risque par aérodrome',
          entetes: ['OACI', 'Aérodrome', 'Score', 'Niveau', 'C1', 'C2', 'C3', 'C4', 'C5', 'Tendance', 'Prédiction 3 mois'],
          lignes: [...avecProfil]
            .sort((x, y) => Number(x.p.score_global) - Number(y.p.score_global))
            .map(({ a, p }) => [
              String(a.code_oaci || '—'),
              String(a.nom || '—'),
              String(arrondir(p.score_global) ?? '—'),
              LIBELLE_NIVEAU[String(p.niveau || '').toLowerCase()] || String(p.niveau || '—'),
              String(arrondir(p.c1) ?? '—'),
              String(arrondir(p.c2) ?? '—'),
              String(arrondir(p.c3) ?? '—'),
              String(arrondir(p.c4) ?? '—'),
              String(arrondir(p.c5) ?? '—'),
              String(p.tendance || 'stable'),
              String(arrondir(p.prediction_3m) ?? '—'),
            ]),
          note: 'Source : profils de risque SGDA, tri du score le plus faible au plus élevé.',
        },
      ],
      faits: [
        `${avecProfil.length} profil(s) de risque calculé(s) ; score moyen ${moyen != null ? `${moyen}/100` : '—'}.`,
        `${critiques} site(s) sous 30/100, ${excellents} site(s) à 80/100 ou plus, ${degradations} en tendance baissière.`,
        avecProfil.length > 0
          ? `Site le plus dégradé : ${nomAerodrome([...avecProfil].sort((x, y) => Number(x.p.score_global) - Number(y.p.score_global))[0].a)}.`
          : '',
      ].filter(Boolean),
      analyses,
      glossaire: GLOSSAIRE_RAPPORT,
      sources: ['Aérodromes (SGDA)', 'Profils de risque (SGDA)'],
      limites: avecProfil.length === 0 ? ['Aucun profil de risque calculé dans l’application.'] : [],
    }
  }

  const p = profils[aero.id] || null
  const aujourdHui = new Date().toISOString().slice(0, 10)
  const ecarts = ecartsActifs(etat).filter(e => e.aerodrome_id === aero.id)
  const ouverts = ecarts.filter(estOuvert)
  const criteres = p
    ? [
        ['C1 — Maturité SGS', arrondir(p.c1), aero.statut_sgs === 'non_applicable' ? 'Non applicable' : getSgsMaturiteLabel(Number(p.c1))],
        ['C2 — Efficacité PAC', arrondir(p.c2), ''],
        ['C3 — Conformité', arrondir(p.c3), ''],
        ['C4 — Charge critique', arrondir(p.c4), ''],
        ['C5 — Résilience', arrondir(p.c5), ''],
      ] as Array<[string, number | null, string]>
    : []
  const plusFaible = criteres.length > 0
    ? [...criteres].filter(c => c[2] !== 'Non applicable').sort((a, b) => (a[1] ?? 999) - (b[1] ?? 999))[0]
    : null
  const analyses: string[] = []
  if (p) {
    if (plusFaible) {
      analyses.push(`Le critère le plus faible est ${plusFaible[0]} (${plusFaible[1] ?? '—'}/100) ; il constitue le principal levier d'amélioration du score global (${arrondir(p.score_global) ?? '—'}/100).`)
    }
    const pred3 = arrondir(p.prediction_3m)
    const actuel = arrondir(p.score_global)
    if (pred3 != null && actuel != null) {
      const delta = pred3 - actuel
      analyses.push(delta < 0
        ? `La prédiction à 3 mois (${pred3}/100) est inférieure de ${Math.abs(delta)} point(s) au score actuel, signalant une dégradation attendue si aucune action n'est engagée.`
        : delta > 0
          ? `La prédiction à 3 mois (${pred3}/100) est supérieure de ${delta} point(s) au score actuel, suggérant une amélioration attendue.`
          : `La prédiction à 3 mois est stable à ${pred3}/100.`)
    }
    const sous40 = criteres.filter(c => c[2] !== 'Non applicable' && c[1] != null && (c[1] as number) < 40).map(c => `${c[0]} (${c[1]}/100)`)
    if (sous40.length > 0) analyses.push(`Critères sous 40/100 : ${sous40.join(', ')} — zones de fragilité à traiter en priorité.`)
    if (p.qualityScore != null && Number.isFinite(Number(p.qualityScore))) {
      analyses.push(`Qualité des données du profil : ${Math.round(Number(p.qualityScore))}/100${Number(p.qualityScore) < 60 ? ' — fiabilité limitée, à confirmer par des vérifications de terrain.' : ' — données jugées fiables.'}`)
    }
  }
  if (ouverts.length > 0) {
    const enRetard = ouverts.filter(estEnRetard).length
    const critiquesSite = ouverts.filter(e => String(e.niveau_risque || '').toLowerCase() === 'critique').length
    analyses.push(`${ouverts.length} écart(s) ouvert(s) sur le site dont ${critiquesSite} critique(s) ; ${enRetard} dépassent leur délai PAC.`)
    const topDomaine = repartir(ouverts.map(e => domaineLisible(e.domaine)))[0]
    if (topDomaine) analyses.push(`Le domaine ${topDomaine.label} concentre ${topDomaine.count} écart(s) ouvert(s) sur ce site.`)
  } else {
    analyses.push('Aucun écart ouvert enregistré pour ce site dans les données actuelles.')
  }

  return {
    module: 'profil_risque',
    moduleLibelle: LIBELLES_MODULES_RAPPORT.profil_risque,
    objet: nomAerodrome(aero),
    dateDonnees: aujourdHui,
    ...(demande.instruction ? { instruction: demande.instruction } : {}),
    metaSuggeree: {
      titre: `RAPPORT DE PROFIL DE RISQUE — ${String(aero.code_oaci || '')} ${String(aero.nom || '')}`.toUpperCase(),
      sousTitre: 'Analyse multicritère C1–C5, tendance et perspectives',
      reference: `ANACIM/DNAA/RISQUE/${String(aero.code_oaci || 'SITE')}/${aujourdHui.replace(/-/g, '')}`,
      aerodrome: `${aero.code_oaci || ''} — ${aero.nom || ''}`.trim(),
    },
    indicateursCles: p
      ? [
          { libelle: 'Score global', valeur: `${arrondir(p.score_global) ?? '—'}/100` },
          { libelle: 'Niveau de risque', valeur: LIBELLE_NIVEAU[String(p.niveau || '').toLowerCase()] || String(p.niveau || '—') },
          { libelle: 'Tendance', valeur: String(p.tendance || 'stable') },
          { libelle: 'Prédiction 3 mois', valeur: `${arrondir(p.prediction_3m) ?? '—'}/100` },
          { libelle: 'Écarts ouverts', valeur: String(ouverts.length) },
        ]
      : [{ libelle: 'Profil de risque', valeur: 'Non calculé' }, { libelle: 'Écarts ouverts', valeur: String(ouverts.length) }],
    tableaux: [
      ...(p
        ? [{
            titre: 'Détail des critères C1–C5',
            entetes: ['Critère', 'Valeur /100', 'Lecture'],
            lignes: criteres.map(c => [c[0], c[1] != null ? String(c[1]) : '—', c[2]]),
            note: 'Source : profil de risque SGDA.',
          }]
        : []),
      ...(ouverts.length > 0
        ? [{
            titre: `Écarts ouverts (${ouverts.length})`,
            entetes: ['Référence', 'Domaine', 'Constat', 'Niveau', 'Statut', 'Délai PAC'],
            lignes: ouverts.slice(0, 20).map(e => [
              String(e.reference || '—'),
              String(e.domaine || '—'),
              tronquer(e.libelle, 140),
              libelleNiveauRisqueEcart(e),
              libelleStatutEcart(e.statut),
              formatDateRapport(e.delai_pac || e.delai_regularisation),
            ]),
          }]
        : []),
      ...(ouverts.length > 0
        ? [{
            titre: 'Répartition des écarts ouverts par niveau',
            entetes: ['Niveau', 'Nombre'],
            lignes: repartir(ouverts.map(e => LIBELLE_NIVEAU[String(e.niveau_risque || '').toLowerCase()] || String(e.niveau_risque || '—'))).map(x => [x.label, String(x.count)]),
          }]
        : []),
    ],
    faits: [
      `${nomAerodrome(aero)} — profil ${profilLecture(p)}.`,
      plusFaible && p ? `Dimension la plus faible : ${plusFaible[0]} (${plusFaible[1] ?? '—'}/100).` : '',
      p ? `Prédictions : 3 mois ${arrondir(p.prediction_3m) ?? '—'}/100, 6 mois ${arrondir(p.prediction_6m) ?? '—'}/100.` : 'Profil de risque non calculé.',
      `${ouverts.length} écart(s) ouvert(s) sur le site, dont ${ouverts.filter(e => String(e.niveau_risque || '').toLowerCase() === 'critique').length} critique(s).`,
    ].filter(Boolean),
    analyses,
    glossaire: GLOSSAIRE_RAPPORT,
    sources: ['Aérodromes (SGDA)', 'Profils de risque (SGDA)', 'Écarts (SGDA)'],
    limites: !p ? ['Profil de risque non calculé pour ce site.'] : [],
  }
}

function aplatirHierarchie(domaines: any[]): any[] {
  const items: any[] = []
  const parcourir = (liste: any[]) => {
    for (const d of liste || []) {
      for (const it of d?.items || []) items.push(it)
    }
  }
  for (const d of domaines || []) {
    parcourir([d])
    for (const sd of d?.sousDomaines || []) {
      parcourir([sd])
      for (const ssd of sd?.sousSousDomaines || []) parcourir([ssd])
    }
  }
  return items
}

function collecterSurveillance(etat: EtatDonneesRapport, demande: DemandePaquetRapport): PaquetDonneesRapport {
  const surveillances = (etat.surveillances || []).filter(s => s && !s.deleted_at)
  const surveillance = demande.surveillanceId
    ? surveillances.find(s => s.id === demande.surveillanceId)
    : null
  if (!surveillance) {
    const global = collecterGlobal(etat, demande)
    // Pack orienté surveillance : récentes missions en tableau.
    const recentes = [...surveillances]
      .sort((a, b) => new Date(b.date_debut || 0).getTime() - new Date(a.date_debut || 0).getTime())
      .slice(0, 15)
    return {
      ...global,
      module: 'surveillance',
      moduleLibelle: LIBELLES_MODULES_RAPPORT.surveillance,
      objet: 'Surveillances ANACIM',
      metaSuggeree: {
        titre: 'RAPPORT DE SYNTHÈSE DES SURVEILLANCES ANACIM',
        sousTitre: `Situation au ${formatDateRapport(global.dateDonnees)}`,
        reference: `ANACIM/DNAA/SURV/${global.dateDonnees.replace(/-/g, '')}`,
      },
      tableaux: [
        {
          titre: 'Surveillances récentes',
          entetes: ['Date début', 'Aérodrome', 'Type', 'Statut', 'Score'],
          lignes: recentes.map(s => {
            const aero = aerodromesActifs(etat).find(a => a.id === s.aerodrome_id)
            return [
              formatDateRapport(s.date_debut),
              aero ? nomAerodrome(aero) : '—',
              LIBELLE_TYPE_SURV[String(s.type || '').toLowerCase()] || String(s.type || '—'),
              libelleStatutSurveillance(s.statut),
              s.score_global != null ? `${arrondir(s.score_global)}/100` : '—',
            ]
          }),
        },
        ...global.tableaux,
      ],
      limites: [...global.limites, 'Surveillance demandée introuvable : synthèse des surveillances du réseau produite.'],
    }
  }

  const aero = aerodromesActifs(etat).find(a => a.id === surveillance.aerodrome_id)
  const profil = aero ? (etat.profilsRisque || {})[aero.id] : null
  const tousEcarts = ecartsActifs(etat)
  let ecartsLies = tousEcarts.filter(e => e.surveillance_id === surveillance.id)
  let noteEcarts = ''
  if (ecartsLies.length === 0 && aero) {
    ecartsLies = tousEcarts.filter(e => e.aerodrome_id === aero.id)
    noteEcarts = 'Écarts rattachés au site (aucun écart lié directement à cette surveillance).'
  }
  let items: any[] = []
  if (etat.checklistItems?.[surveillance.id]) {
    items = etat.checklistItems[surveillance.id]
  } else if (typeof etat.getChecklistItemsFromHierarchy === 'function') {
    try { items = etat.getChecklistItemsFromHierarchy(surveillance.id) || [] } catch { items = [] }
  }
  if (items.length === 0 && Array.isArray(surveillance.checklist_hierarchy)) {
    items = aplatirHierarchie(surveillance.checklist_hierarchy)
  }
  const indicateurs = construireIndicateursRapportSurveillance({
    profil,
    items,
    ecarts: ecartsLies,
    evaluationSgs: surveillance.sgs_evaluation_prepa,
  })
  const utilisateurs = etat.utilisateurs || []
  const membres = [...new Set([
    ...(surveillance.chef_id ? [surveillance.chef_id] : []),
    ...(Array.isArray(surveillance.equipe_ids) ? surveillance.equipe_ids : []),
  ])]
  const equipe = membres.map(id => utilisateurs.find(u => u.id === id)).filter(Boolean)
  const aujourdHui = new Date().toISOString().slice(0, 10)
  const typeLabel = LIBELLE_TYPE_SURV[String(surveillance.type || '').toLowerCase()] || String(surveillance.type || 'Surveillance')
  const code = String(aero?.code_oaci || 'SITE')
  const annee = String(surveillance.date_debut || aujourdHui).slice(0, 4)

  const tableaux: PaquetDonneesRapport['tableaux'] = []
  if (equipe.length > 0) {
    tableaux.push({
      titre: 'Équipe d’inspection',
      entetes: ['Nom', 'Fonction', 'Rôle dans la mission'],
      lignes: equipe.map(u => [
        `${u.prenom || ''} ${u.nom || ''}`.trim(),
        String(u.fonction || u.poste || u.role || '—'),
        u.id === surveillance.chef_id ? "Chef d'équipe" : 'Membre',
      ]),
    })
  }
  tableaux.push({
    titre: 'Synthèse de la checklist',
    entetes: ['Domaine', 'Total', 'Satisfaisant', 'Non satisfaisant', 'Non vérifié', 'Non applicable', 'Taux'],
    lignes: indicateurs.domainesChecklist.map(d => [
      d.domaine, String(d.total), String(d.sa), String(d.ns), String(d.nv), String(d.na), `${d.taux} %`,
    ]),
    note: `Taux global de conformité : ${indicateurs.checklist.taux} % (SA : ${indicateurs.checklist.sa}, NS : ${indicateurs.checklist.ns}, NV : ${indicateurs.checklist.nv}, NA : ${indicateurs.checklist.na}, total ${indicateurs.checklist.total} points).`,
  })
  if (ecartsLies.length > 0) {
    tableaux.push({
      titre: `Écarts (${ecartsLies.length})`,
      entetes: ['Référence', 'Domaine', 'Constat', 'Niveau', 'Statut', 'Délai PAC'],
      lignes: ecartsLies.slice(0, 25).map(e => [
        String(e.reference || '—'),
        String(e.domaine || '—'),
        tronquer(e.libelle, 140),
        libelleNiveauRisqueEcart(e),
        libelleStatutEcart(e.statut),
        formatDateRapport(e.delai_pac || e.delai_regularisation),
      ]),
      ...(noteEcarts ? { note: noteEcarts } : {}),
    })
  }
  if (profil) {
    tableaux.push({
      titre: 'Profil de risque du site',
      entetes: ['Indicateur', 'Valeur'],
      lignes: [
        ['Score global', `${arrondir(profil.score_global) ?? '—'}/100`],
        ['Niveau', LIBELLE_NIVEAU[String(profil.niveau || '').toLowerCase()] || String(profil.niveau || '—')],
        ['Tendance', String(profil.tendance || 'stable')],
        ['C1 — Maturité SGS', `${arrondir(profil.c1) ?? '—'}/100${aero?.statut_sgs === 'non_applicable' ? ' (non applicable)' : ''}`],
        ['C2 — Efficacité PAC', `${arrondir(profil.c2) ?? '—'}/100`],
        ['C3 — Conformité', `${arrondir(profil.c3) ?? '—'}/100`],
        ['C4 — Charge critique', `${arrondir(profil.c4) ?? '—'}/100`],
        ['C5 — Résilience', `${arrondir(profil.c5) ?? '—'}/100`],
      ],
    })
  }
  const synthesePac = construireSynthesePac({
    checklistPac: (surveillance as any)?.checklist_pac,
    ecarts: tousEcarts,
  })
  if (synthesePac.present) {
    if (synthesePac.parEcart.length > 0) {
      const tableauPac = construireTableauPac(synthesePac, isSGSApplicable(aero || null))
      tableaux.push({
        titre: `Mise en œuvre des PAC — progression par écart (${formaterTauxPac(synthesePac.actions.taux)} global)`,
        entetes: tableauPac.entetes,
        lignes: tableauPac.lignes,
        note: 'Taux pondéré : réalisé = 1 · en cours = 0,5 · non réalisé = 0. Mesures d’atténuation calculées séparément.',
      })
    }
    if (synthesePac.parExemption.length > 0) {
      tableaux.push({
        titre: `Mesures d’atténuation par exemption — calcul séparé (${formaterTauxPac(synthesePac.mesures.taux)} global)`,
        entetes: ['Référence', 'Progression', 'Réalisées', 'En cours', 'Non réalisées', 'Non évaluées', 'Conclusions des mesures'],
        lignes: synthesePac.parExemption.map(g => [
          g.reference,
          formaterTauxPac(g.progression.taux),
          String(g.progression.realisees),
          String(g.progression.enCours),
          String(g.progression.nonRealisees),
          String(g.progression.nonEvaluees),
          `${g.conclusions.sa} SA / ${g.conclusions.ns} NS${g.conclusions.nonRenseignees > 0 ? ` / ${g.conclusions.nonRenseignees} sans conclusion` : ''}`,
        ]),
      })
    }
  }
  const pacActions = ecartsLies.reduce((n, e) => n + (Array.isArray(e?.pac?.actions) ? e.pac.actions.length : 0), 0)

  const analyses: string[] = []
  if (items.length > 0) {
    const evalues = indicateurs.checklist.sa + indicateurs.checklist.ns
    analyses.push(`La checklist comporte ${indicateurs.checklist.total} point(s) : ${indicateurs.checklist.sa} satisfaisant(s) (${pourcent(indicateurs.checklist.sa, evalues)} des points évalués), ${indicateurs.checklist.ns} non satisfaisant(s), ${indicateurs.checklist.nv} non vérifié(s) et ${indicateurs.checklist.na} non applicable(s) ; le taux de conformité s'établit à ${indicateurs.checklist.taux} %.`)
    const faibles = indicateurs.domainesChecklist.filter(d => d.total > 0 && d.taux < 70).sort((a, b) => a.taux - b.taux)
    if (faibles.length > 0) {
      analyses.push(`Domaines les plus fragiles (taux de conformité inférieur à 70 %) : ${faibles.slice(0, 4).map(d => `${domaineLisible(d.domaine)} (${d.taux} %)`).join(', ')}.`)
    }
  } else {
    analyses.push('Aucun point de checklist exploitable n’est disponible pour cette surveillance : l’appréciation de conformité doit être complétée.')
  }
  if (ecartsLies.length > 0) {
    const critiquesSurv = ecartsLies.filter(e => String(e.niveau_risque || '').toLowerCase() === 'critique').length
    const enRetardSurv = ecartsLies.filter(estEnRetard).length
    analyses.push(`${ecartsLies.length} écart(s) identifié(s)${critiquesSurv ? ` dont ${critiquesSurv} critique(s)` : ''} ; ${enRetardSurv} ont dépassé leur délai PAC${pacActions ? ` ; ${pacActions} action(s) PAC déclarée(s)` : ''}.`)
    const topDomaine = repartir(ecartsLies.map(e => domaineLisible(e.domaine)))[0]
    if (topDomaine) analyses.push(`Le domaine ${topDomaine.label} concentre ${topDomaine.count} écart(s) de cette surveillance.`)
  } else {
    analyses.push('Aucun écart n’est rattaché à cette surveillance dans les données actuelles.')
  }
  if (profil) {
    analyses.push(`Le profil de risque du site affiche ${arrondir(profil.score_global) ?? '—'}/100 (niveau ${LIBELLE_NIVEAU[String(profil.niveau || '').toLowerCase()] || profil.niveau || '—'}, tendance ${profil.tendance || 'stable'}).`)
  }
  if (synthesePac.present) {
    const a = synthesePac.actions
    const m = synthesePac.mesures
    analyses.push(`Progression de la mise en œuvre des PAC : ${formaterTauxPac(a.taux)} pour les actions correctives (${a.realisees} réalisée(s), ${a.enCours} en cours, ${a.nonRealisees} non réalisée(s), ${a.nonEvaluees} non évaluée(s) sur ${a.total} action(s))${m.total > 0 ? ` ; mesures d’atténuation calculées séparément : ${formaterTauxPac(m.taux)} (${m.realisees} réalisée(s), ${m.enCours} en cours, ${m.nonRealisees} non réalisée(s), ${m.nonEvaluees} non évaluée(s) sur ${m.total} mesure(s))` : ''}.`)
  }

  return {
    module: 'surveillance',
    moduleLibelle: LIBELLES_MODULES_RAPPORT.surveillance,
    objet: `${typeLabel} — ${aero ? nomAerodrome(aero) : 'site inconnu'}`,
    dateDonnees: aujourdHui,
    ...(demande.instruction ? { instruction: demande.instruction } : {}),
    metaSuggeree: {
      titre: `RAPPORT DE SURVEILLANCE — ${aero ? `${aero.code_oaci || ''} ${aero.nom || ''}`.trim() : 'SITE'}`.toUpperCase(),
      sousTitre: `${typeLabel} • ${formatDateRapport(surveillance.date_debut)} au ${formatDateRapport(surveillance.date_fin)}${Array.isArray(surveillance.portee) && surveillance.portee.length ? ` • Portée : ${surveillance.portee.join(', ')}` : ''}`,
      reference: `ANACIM/DNAA/${code}/SC/${annee}/${String(surveillance.id || '').slice(0, 6).toUpperCase()}`,
      aerodrome: aero ? `${aero.code_oaci || ''} — ${aero.nom || ''}`.trim() : undefined,
    },
    indicateursCles: [
      { libelle: 'Taux de conformité checklist', valeur: `${indicateurs.checklist.taux} %` },
      { libelle: 'Points vérifiés', valeur: `${indicateurs.checklist.sa + indicateurs.checklist.ns}/${indicateurs.checklist.total}` },
      ...(synthesePac.actions.total > 0 ? [{ libelle: 'Progression PAC', valeur: formaterTauxPac(synthesePac.actions.taux) }] : []),
      ...(synthesePac.mesures.total > 0 ? [{ libelle: 'Mesures d’atténuation', valeur: formaterTauxPac(synthesePac.mesures.taux) }] : []),
      { libelle: 'Écarts relevés', valeur: String(ecartsLies.length) },
      { libelle: 'Écarts critiques', valeur: String(ecartsLies.filter(e => String(e.niveau_risque || '').toLowerCase() === 'critique').length) },
      { libelle: 'Score de risque du site', valeur: profil ? `${arrondir(profil.score_global) ?? '—'}/100` : '—' },
    ],
    tableaux,
    faits: [
      `${typeLabel} sur ${aero ? nomAerodrome(aero) : 'un site'} du ${formatDateRapport(surveillance.date_debut)} au ${formatDateRapport(surveillance.date_fin)} ; statut ${libelleStatutSurveillance(surveillance.statut)}.`,
      `Checklist : ${indicateurs.checklist.total} point(s), ${indicateurs.checklist.sa} satisfaisant(s), ${indicateurs.checklist.ns} non satisfaisant(s), ${indicateurs.checklist.nv} non vérifié(s), ${indicateurs.checklist.na} non applicable(s) — taux de conformité ${indicateurs.checklist.taux} %.`,
      `${ecartsLies.length} écart(s) dont ${ecartsLies.filter(e => String(e.niveau_risque || '').toLowerCase() === 'critique').length} critique(s) ; ${pacActions} action(s) PAC déclarée(s).`,
      ...(synthesePac.present
        ? [`Progression PAC : ${formaterTauxPac(synthesePac.actions.taux)} (actions correctives)${synthesePac.mesures.total > 0 ? ` ; mesures d’atténuation ${formaterTauxPac(synthesePac.mesures.taux)} (calcul séparé)` : ''}.`]
        : []),
      profil ? `Profil de risque du site : ${profilLecture(profil)}.` : 'Profil de risque du site non calculé.',
      equipe.length > 0 ? `${equipe.length} membre(s) d’équipe identifié(s) pour la mission.` : '',
    ].filter(Boolean),
    analyses,
    glossaire: GLOSSAIRE_RAPPORT,
    sources: [
      'Surveillances (SGDA)',
      'Checklist de surveillance (SGDA)',
      'Écarts (SGDA)',
      ...(profil ? ['Profils de risque (SGDA)'] : []),
      ...(equipe.length ? ['Utilisateurs (SGDA)'] : []),
    ],
    limites: [
      ...(items.length === 0 ? ['Aucun point de checklist exploitable pour cette surveillance.'] : []),
      ...(noteEcarts ? [noteEcarts] : []),
      'Les constats sont tronqués dans les tableaux ; le détail complet reste dans les modules source.',
    ],
  }
}

function collecterMl(etat: EtatDonneesRapport, demande: DemandePaquetRapport): PaquetDonneesRapport {
  const aujourdHui = new Date().toISOString().slice(0, 10)
  let perf: any = null
  let detailed: any = null
  let pacStats: any = null
  let correlation: any = null
  let engineStats: any = null
  let inspecteurStats: any = null
  try { perf = typeof etat.calculatePerformance === 'function' ? etat.calculatePerformance() : null } catch { perf = null }
  try { detailed = typeof etat.getDetailedLearningStats === 'function' ? etat.getDetailedLearningStats() : null } catch { detailed = null }
  try { pacStats = typeof etat.getLearningStatsPAC === 'function' ? etat.getLearningStatsPAC() : null } catch { pacStats = null }
  try { correlation = typeof etat.getMLRiskCorrelation === 'function' ? etat.getMLRiskCorrelation() : null } catch { correlation = null }
  try { engineStats = engineFeedback.getStats() } catch { engineStats = null }
  try { inspecteurStats = inspecteurMonitoring.getStats() } catch { inspecteurStats = null }

  const feedbacks = Array.isArray(etat.learningFeedbacks) ? etat.learningFeedbacks : []
  const alertes = (Array.isArray(etat.recalibrationAlerts) ? etat.recalibrationAlerts : []).filter((a: any) => !a?.traitee)
  const benchmark = etat.benchmarkOutcome
  const profils = Object.values(etat.profilsRisque || {}) as any[]
  const profilsCalcules = profils.filter(p => p && Number.isFinite(Number(p.score_global)))
  const moyen = scoreMoyen(profilsCalcules)
  const confianceMoyenne = Array.isArray(feedbacks) && feedbacks.length > 0
    ? Math.round(feedbacks.reduce((s, f: any) => {
        const v = String(f?.userFeedback || f?.feedback || f?.vote || '').toLowerCase()
        return s + (['utile', 'pertinent', 'accepte', 'acceptee', 'up'].includes(v) ? 1 : 0)
      }, 0) / feedbacks.length * 100)
    : null
  const aujourdHuiFichier = aujourdHui.replace(/-/g, '')
  const modeleActif = etat.activeModelName || (etat.currentModel?.nom ? String(etat.currentModel.nom) : null)
  const kpis: Array<{ libelle: string; valeur: string }> = []
  if (detailed && Number.isFinite(Number(detailed.taux_justesse))) kpis.push({ libelle: 'Précision apprentissage', valeur: `${Number(detailed.taux_justesse).toFixed(1)} %` })
  if (modeleActif) kpis.push({ libelle: 'Modèle actif', valeur: modeleActif })
  if (inspecteurStats && Number.isFinite(Number(inspecteurStats.maturiteGlobale))) kpis.push({ libelle: 'Maturité inspecteur', valeur: `${Math.round(Number(inspecteurStats.maturiteGlobale))}/100` })
  if (engineStats && Number.isFinite(Number(engineStats.pertinenceRate))) kpis.push({ libelle: 'Pertinence AERORISQ', valeur: `${Math.round(Number(engineStats.pertinenceRate) * 100)} %` })
  if (correlation && Number.isFinite(Number(correlation.convergenceScore))) kpis.push({ libelle: 'Corrélation ML / risque', valeur: `${correlation.convergenceScore} %` })
  kpis.push({ libelle: 'Feedbacks enregistrés', valeur: String(feedbacks.length) })
  kpis.push({ libelle: 'Alertes de recalibrage', valeur: String(alertes.length) })
  if (etat.rfSamplesCount != null) kpis.push({ libelle: 'Échantillons d’entraînement', valeur: String(etat.rfSamplesCount) })

  const tableaux: PaquetDonneesRapport['tableaux'] = []
  if (benchmark && Array.isArray(benchmark.ranked) && benchmark.ranked.length > 0) {
    tableaux.push({
      titre: 'Benchmark des modèles ML',
      entetes: ['Rang', 'Modèle', 'Score', 'Accuracy', 'F1', 'ROC-AUC'],
      lignes: benchmark.ranked.map((r: any, i: number) => [
        String(i + 1),
        String(r.nom || r.modelId || '—'),
        r.score != null ? Number(r.score).toFixed(1) : '—',
        r.accuracy != null ? `${(Number(r.accuracy) * 100).toFixed(1)} %` : '—',
        r.f1Score != null ? `${(Number(r.f1Score) * 100).toFixed(1)} %` : '—',
        r.rocAuc != null ? `${(Number(r.rocAuc) * 100).toFixed(1)} %` : '—',
      ]),
      note: benchmark.executedAt ? `Benchmark exécuté le ${formatDateHeureRapport(benchmark.executedAt)} (dataset ${benchmark.datasetSize ?? '—'}).` : undefined,
    })
  }
  if (detailed && detailed.precision_par_domaine && Object.keys(detailed.precision_par_domaine).length > 0) {
    tableaux.push({
      titre: 'Précision par domaine',
      entetes: ['Domaine', 'Précision'],
      lignes: Object.entries(detailed.precision_par_domaine).map(([d, v]) => [d, `${Number(v).toFixed(1)} %`]),
    })
  }
  if (alertes.length > 0) {
    tableaux.push({
      titre: 'Alertes de recalibrage en attente',
      entetes: ['Niveau', 'Message', 'Date'],
      lignes: alertes.slice(0, 12).map((a: any) => [
        String(a.niveau || '—'),
        tronquer(a.message || '—', 180),
        formatDateRapport(a.date || a.created_at),
      ]),
    })
  }
  if (profilsCalcules.length > 0) {
    tableaux.push({
      titre: 'Répartition des profils de risque suivis',
      entetes: ['Niveau', 'Nombre de sites'],
      lignes: repartir(profilsCalcules.map(p => LIBELLE_NIVEAU[String(p.niveau || '').toLowerCase()] || String(p.niveau || '—'))).map(x => [x.label, String(x.count)]),
      note: `Score moyen des profils : ${moyen != null ? `${moyen}/100` : '—'}.`,
    })
  }

  const analyses: string[] = []
  if (benchmark && Array.isArray(benchmark.ranked) && benchmark.ranked.length > 0) {
    const meilleur = benchmark.ranked[0]
    const nomMeilleur = String(meilleur.nom || meilleur.modelId || '—')
    if (modeleActif) {
      analyses.push(nomMeilleur.toLowerCase() === String(modeleActif).toLowerCase()
        ? `Le modèle actif (${modeleActif}) est aussi le mieux classé au benchmark (score ${Number(meilleur.score).toFixed(1)}).`
        : `Le modèle actif (${modeleActif}) n'est pas le mieux classé au benchmark : ${nomMeilleur} obtient le meilleur score (${Number(meilleur.score).toFixed(1)}). Un réexamen du modèle actif est recommandé.`)
    } else {
      analyses.push(`Le benchmark place ${nomMeilleur} en tête (score ${Number(meilleur.score).toFixed(1)}), mais aucun modèle n'est sélectionné comme actif.`)
    }
    if (benchmark.datasetSize != null && Number(benchmark.datasetSize) < 10) {
      analyses.push(`Le jeu de données du benchmark est faible (${benchmark.datasetSize} échantillon(s) pour un minimum recommandé de 10) : les résultats sont indicatifs.`)
    }
  } else {
    analyses.push('Aucun benchmark n’a été exécuté : la comparaison chiffrée des modèles n’est pas disponible.')
  }
  if (feedbacks.length < 10) {
    analyses.push(`Le volume de feedbacks d’apprentissage est limité (${feedbacks.length}) : les taux de précision et de pertinence doivent être interprétés avec prudence.`)
  }
  if (etat.rfSamplesCount != null && Number(etat.rfSamplesCount) < 10) {
    analyses.push(`Le nombre d’échantillons d’entraînement (${etat.rfSamplesCount}) est inférieur au seuil minimal de 10 : l’entraînement du modèle reste peu fiable.`)
  }
  if (alertes.length > 0) {
    analyses.push(`${alertes.length} alerte(s) de recalibrage restent en attente de traitement : elles signalent une dérive potentielle des performances à vérifier.`)
  }
  if (detailed && Number.isFinite(Number(detailed.taux_justesse))) {
    analyses.push(`La précision d’apprentissage de ${Number(detailed.taux_justesse).toFixed(1)} % reflète l’accord entre les suggestions AERORISQ et les décisions des inspecteurs.`)
  }
  if (correlation && Number.isFinite(Number(correlation.convergenceScore))) {
    analyses.push(`La corrélation entre les modèles ML et les profils de risque est de ${correlation.convergenceScore} % : ${Number(correlation.convergenceScore) >= 60 ? 'les deux approches convergent globalement.' : 'un écart persiste entre les deux approches, à analyser.'}`)
  }

  return {
    module: 'ml_monitoring',
    moduleLibelle: LIBELLES_MODULES_RAPPORT.ml_monitoring,
    objet: 'Monitoring des modèles ML et de l’apprentissage AERORISQ',
    dateDonnees: aujourdHui,
    ...(demande.instruction ? { instruction: demande.instruction } : {}),
    metaSuggeree: {
      titre: 'RAPPORT DE MONITORING DES MODÈLES D’INTELLIGENCE ARTIFICIELLE',
      sousTitre: 'Performance, apprentissage et fiabilité des modèles et agents AERORISQ',
      reference: `ANACIM/DNAA/ML/${aujourdHuiFichier}`,
    },
    indicateursCles: kpis,
    tableaux,
    faits: [
      modeleActif ? `Modèle actif : ${modeleActif}${etat.activeModelTrainedAt ? ` (dernier entraînement ${formatDateHeureRapport(etat.activeModelTrainedAt)})` : ''}.` : 'Aucun modèle actif sélectionné.',
      detailed && Number.isFinite(Number(detailed.taux_justesse))
        ? `Précision d’apprentissage : ${Number(detailed.taux_justesse).toFixed(1)} % sur ${feedbacks.length} feedback(s).`
        : `${feedbacks.length} feedback(s) d’apprentissage enregistré(s).`,
      correlation && Number.isFinite(Number(correlation.convergenceScore)) ? `Corrélation ML / profil de risque : ${correlation.convergenceScore} %.` : '',
      `${alertes.length} alerte(s) de recalibrage en attente ; ${profilsCalcules.length} profil(s) de risque suivi(s)${moyen != null ? ` (score moyen ${moyen}/100)` : ''}.`,
      benchmark && Array.isArray(benchmark.ranked) && benchmark.ranked.length > 0
        ? `Meilleur modèle au benchmark : ${benchmark.ranked[0].nom || benchmark.ranked[0].modelId} (score ${Number(benchmark.ranked[0].score).toFixed(1)}).`
        : 'Aucun benchmark de modèles exécuté.',
      pacStats && Number.isFinite(Number(pacStats.apprentissage?.total ?? pacStats.total))
        ? `Apprentissage PAC : ${Number(pacStats.apprentissage?.total ?? pacStats.total)} retour(s).`
        : '',
    ].filter(Boolean),
    analyses,
    glossaire: GLOSSAIRE_RAPPORT,
    sources: ['Monitoring ML (SGDA)', 'Apprentissage AERORISQ', 'Profils de risque (SGDA)'],
    limites: [
      ...(feedbacks.length === 0 ? ['Aucun feedback d’apprentissage enregistré : les indicateurs de fiabilité sont partiels.'] : []),
      'Les métriques proviennent des modèles et feedbacks disponibles sur le poste / l’application au moment de la génération.',
    ],
  }
}

// ============================================================
// POINT D'ENTRÉE
// ============================================================

export function collecterPaquetRapport(
  demande: DemandePaquetRapport,
  etat: EtatDonneesRapport,
): PaquetDonneesRapport {
  const module = demande.module || 'global'
  let paquet: PaquetDonneesRapport
  switch (module) {
    case 'aerodrome':
      paquet = collecterAerodrome(etat, demande)
      break
    case 'profil_risque':
      paquet = collecterProfilRisque(etat, demande)
      break
    case 'surveillance':
      paquet = collecterSurveillance(etat, demande)
      break
    case 'ml_monitoring':
      paquet = collecterMl(etat, demande)
      break
    default:
      paquet = collecterGlobal(etat, demande)
  }
  return { ...paquet, ...(demande.date ? { dateDonnees: demande.date } : {}) }
}

export async function collecterPaquetRapportDepuisStore(
  demande: DemandePaquetRapport,
): Promise<PaquetDonneesRapport> {
  const { useAppStore } = await import('@/lib/store')
  const etat = useAppStore.getState() as unknown as EtatDonneesRapport
  return collecterPaquetRapport(demande, etat)
}
