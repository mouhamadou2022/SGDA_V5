// lib/services/exportHomologation.ts
// Rapport PDF national d'homologation des aérodromes nationaux :
// - Page de garde + KPIs
// - Synthèse décisionnelle AERORISQ (ou analyse déterministe en secours)
// - Fiche détaillée par aérodrome : statut, échéance, renouvellement, phases 1→3
// - Alertes : homologations expirant sous 30/90 j, expirées, suspendues, phases bloquées

'use client'

import type { Aerodrome, Homologation, ProfilRisque } from '@/lib/store'
import { useAppStore } from '@/lib/store'
import { PDF_COLORS } from '@/lib/services/pdfRapport'
import type { RGB } from '@/lib/services/pdfRapport'
import {
  compacterGraphiques,
  construireSectionAnalyseApprofondie,
  construireSectionGraphiques,
  graphiqueAnneau,
  graphiqueBarres,
  rendreRapportPdf,
  tonScoreMoteur,
  type BlocRapportIA,
  type RapportIANormalise,
  type TonRapport,
} from '@/lib/documents/rapports'
import { getPhaseStats, getHomologationProgress } from '@/lib/homologationUtils'
import {
  formatDateFR, joursRestants, classerEcheance, libelleEcheance,
  genererSyntheseAerorisq,
} from '@/lib/services/exportReglementaire'
import type { Echeance } from '@/lib/services/exportReglementaire'

export const PHASES_HOMOLOGATION = [
  { numero: 1, nom: 'Demande Formelle' },
  { numero: 2, nom: 'Vérification sur Site' },
  { numero: 3, nom: 'Délivrance Décision' },
]

export interface LignePhaseHomo {
  numero: number
  nom: string
  etat: 'terminee' | 'en_cours' | 'bloquee' | 'non_commencee'
  dateReception?: string
  cloture?: string
  decision?: string
}

export interface DetailAerodromeHomo {
  id: string
  code_oaci: string
  nom: string
  region?: string
  categorie?: string
  homologation?: Homologation
  profil?: ProfilRisque
  statutLabel: string
  statutCouleur: RGB
  phaseActive: number
  progression: number
  typeDemande: string
  dateDelivrance?: string
  dateExpiration?: string
  joursRestants: number | null
  echeance: Echeance
  phases: LignePhaseHomo[]
  alertes: Array<{ niveau: 'info' | 'warning' | 'critical'; message: string }>
}

export interface EtatHomologation {
  date: string
  totalAerodromes: number
  homologues: number
  enCours: number
  suspendus: number
  expires: number
  expirants30: number
  expirants90: number
  renouvellements: number
  phasesBloquees: number
  details: DetailAerodromeHomo[]
}

export const STATUT_COULEURS_HOMO: Record<string, RGB> = {
  homologue: PDF_COLORS.green,
  en_cours: PDF_COLORS.blue,
  suspendu: PDF_COLORS.amber,
  expire: PDF_COLORS.red,
  archive: PDF_COLORS.gray,
  non_homologue: PDF_COLORS.gray,
}

export function libelleStatutHomo(statut?: string): string {
  switch (statut) {
    case 'homologue': return 'Homologué'
    case 'en_cours': return 'En cours'
    case 'suspendu': return 'Suspendu'
    case 'expire': return 'Expiré'
    case 'archive': return 'Archivé'
    default: return 'Non homologué'
  }
}

function etatPhaseHomo(numero: number, phaseActive: number, dateReception?: string, cloture?: string): LignePhaseHomo['etat'] {
  if (cloture || numero < phaseActive) return 'terminee'
  if (numero > phaseActive) return 'non_commencee'
  if (!dateReception) return 'non_commencee'
  const days = Math.floor((Date.now() - new Date(dateReception).getTime()) / 86_400_000)
  return days > 60 ? 'bloquee' : 'en_cours'
}

function extrairePhasesHomo(h: Homologation): LignePhaseHomo[] {
  const d = h.phases_data as any
  const active = h.phase_active || 1
  return PHASES_HOMOLOGATION.map(({ numero, nom }) => {
    const p = d?.[`phase${numero}`] || {}
    let decision = '—'
    if (numero === 1 && p.observations) decision = p.observations
    if (numero === 2) decision = p.conclusion ? `${p.conclusion}${p.score_conformite != null ? ` · ${p.score_conformite}%` : ''}` : '—'
    if (numero === 3) decision = p.numero_decision ? `${p.numero_decision}${p.nature_decision ? ` · ${p.nature_decision}` : ''}` : '—'
    return {
      numero, nom,
      etat: etatPhaseHomo(numero, active, p.date_reception || p.date_verification, p.cloture_le),
      dateReception: p.date_reception || p.date_verification || p.date_delivrance,
      cloture: p.cloture_le,
      decision,
    }
  })
}

export function collecterEtatHomologation(): EtatHomologation {
  const store = useAppStore.getState()
  const aerodromes: Aerodrome[] = (store.aerodromes || []).filter(a => a.type === 'national')
  const homologations: Homologation[] = store.homologations || []

  const details: DetailAerodromeHomo[] = aerodromes
    .map((a) => {
      const h = homologations.find(x => x.aerodrome_id === a.id)
      const profil = store.profilsRisque?.[a.id]
      const dateExpiration = h?.date_expiration || h?.phases_data?.phase3?.date_expiration
      const jr = joursRestants(dateExpiration)
      const statutLabel = libelleStatutHomo(h?.statut_global)
      const alertes: DetailAerodromeHomo['alertes'] = []
      if (jr !== null) {
        if (jr < 0) alertes.push({ niveau: 'critical', message: `Homologation expirée depuis ${-jr} jours — renouvellement requis immédiatement.` })
        else if (jr < 30) alertes.push({ niveau: 'critical', message: `Homologation expire dans ${jr} jours — engager le renouvellement en urgence.` })
        else if (jr < 90) alertes.push({ niveau: 'warning', message: `Homologation expire dans ${jr} jours — prévoir le renouvellement.` })
      }
      if (h && getPhaseStats(h).blocked > 0) {
        alertes.push({ niveau: 'warning', message: `${getPhaseStats(h).blocked} phase(s) bloquée(s) sans activité depuis plus de 60 jours.` })
      }
      return {
        id: a.id,
        code_oaci: a.code_oaci,
        nom: a.nom,
        region: a.region,
        categorie: a.categorie_sslia,
        homologation: h,
        profil,
        statutLabel,
        statutCouleur: STATUT_COULEURS_HOMO[h?.statut_global || 'non_homologue'],
        phaseActive: h?.phase_active || 1,
        progression: h ? getHomologationProgress(h) : 0,
        typeDemande: h?.type_homologation === 'renouvellement' ? 'Renouvellement' : h ? 'Initiale' : '—',
        dateDelivrance: h?.date_delivrance || h?.phases_data?.phase3?.date_delivrance,
        dateExpiration,
        joursRestants: jr,
        echeance: classerEcheance(jr),
        phases: h ? extrairePhasesHomo(h) : PHASES_HOMOLOGATION.map(({ numero, nom }) => ({ numero, nom, etat: 'non_commencee' as const })),
        alertes,
      }
    })
    .sort((x, y) => {
      const ordre: Record<string, number> = { critique: 0, expire: 1, proche: 2, ok: 3, nulle: 4 }
      return (ordre[x.echeance] ?? 5) - (ordre[y.echeance] ?? 5) || x.code_oaci.localeCompare(y.code_oaci)
    })

  const homologues = details.filter(d => d.homologation?.statut_global === 'homologue').length
  const enCours = details.filter(d => d.homologation?.statut_global === 'en_cours').length
  const suspendus = details.filter(d => d.homologation?.statut_global === 'suspendu').length
  const expires = details.filter(d => d.homologation?.statut_global === 'expire').length
  const expirants30 = details.filter(d => d.joursRestants !== null && d.joursRestants >= 0 && d.joursRestants < 30).length
  const expirants90 = details.filter(d => d.joursRestants !== null && d.joursRestants >= 0 && d.joursRestants < 90).length
  const renouvellements = details.filter(d => d.homologation?.type_homologation === 'renouvellement').length
  const phasesBloquees = homologations.reduce((acc, h) => acc + getPhaseStats(h).blocked, 0)

  return {
    date: formatDateFR(new Date().toISOString()),
    totalAerodromes: details.length,
    homologues, enCours, suspendus, expires, expirants30, expirants90, renouvellements, phasesBloquees,
    details,
  }
}

function promptSyntheseAerorisq(d: EtatHomologation): string {
  const lignes = d.details.map(x => {
    const exp = x.dateExpiration ? ` expire ${formatDateFR(x.dateExpiration)}` : ''
    const jr = x.joursRestants !== null ? ` (${libelleEcheance(x.joursRestants)})` : ''
    const rsk = x.profil ? ` risque ${x.profil.score_global}/100 ${x.profil.niveau}` : ''
    return `${x.code_oaci} — ${x.nom} — ${x.statutLabel}${exp}${jr} — ${x.typeDemande}${rsk}${x.phaseActive && x.homologation ? ` — phase ${x.phaseActive}/3` : ''}`
  }).join('\n')

  return `Tu es un expert en homologation des aérodromes à l'ANACIM Sénégal (Annexe 14 OACI, Doc 9774 AN/969, RAS 14).
Rédige en français une SYNTHÈSE DÉCISIONNELLE (250 à 400 mots) pour le rapport national d'homologation, avec cette structure :
- Contexte général : taille du parc national, taux d'homologation, dossiers en cours.
- Priorités d'action : homologations expirant sous 30 jours (urgent) et 90 jours, homologations expirées, renouvellements en cours, phases bloquées.
- Points de vigilance par aérodrome (1 à 2 lignes chacun, uniquement pour les plus critiques).
- Recommandations concrètes et hiérarchisées (ordre d'urgence).

DONNÉES (${d.totalAerodromes} aérodromes nationaux) :
${lignes}

Réponds uniquement avec la synthèse en HTML simple (<p> pour les paragraphes, <ul>/<li> pour les listes). Pas de titre introductif ni de préambule.`
}

export function syntheseDeterministeHomo(d: EtatHomologation): string {
  const blocs: string[] = []
  blocs.push(`Le parc compte ${d.totalAerodromes} aérodromes nationaux : ${d.homologues} homologués, ${d.enCours} en cours d'homologation, ${d.suspendus} suspendus, ${d.expires} expirés.`)
  if (d.expirants30 > 0) blocs.push(`Urgence : ${d.expirants30} homologation(s) expire(nt) sous 30 jours.`)
  if (d.expirants90 > 0) blocs.push(`${d.expirants90} homologation(s) expire(nt) sous 90 jours — engager les renouvellements.`)
  if (d.renouvellements > 0) blocs.push(`${d.renouvellements} renouvellement(s) sont en cours de traitement.`)
  if (d.phasesBloquees > 0) blocs.push(`${d.phasesBloquees} phase(s) bloquée(s) sans activité depuis plus de 60 jours.`)
  const alertes = d.details.filter(x => x.echeance === 'expire' || x.echeance === 'critique')
  if (alertes.length > 0) {
    blocs.push('Aérodromes prioritaires :')
    for (const x of alertes) blocs.push(`• ${x.code_oaci} — ${x.nom} — ${x.statutLabel}${x.dateExpiration ? `, expiration ${formatDateFR(x.dateExpiration)} (${libelleEcheance(x.joursRestants)})` : ''}.`)
  }
  blocs.push('Recommandations : engager les renouvellements des homologations expirant sous 90 jours, relancer les dossiers à phases bloquées, et finaliser les homologations en cours avant toute échéance.')
  return blocs.join('\n')
}

function texteSansHtmlHomo(valeur: string): string {
  return String(valeur || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6])>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** Rapport normalisé d'homologation (source unique PDF + Word). */
export function construireRapportHomologation(d: EtatHomologation, synthese: string): RapportIANormalise {
  const dateJour = new Date().toISOString().slice(0, 10)
  const ref = `HOM-${dateJour.replace(/-/g, '')}-${String(d.totalAerodromes).padStart(2, '0')}A`
  const texte = texteSansHtmlHomo(synthese || syntheseDeterministeHomo(d))
  const tonKpi: TonRapport[] = ['success', 'info', 'danger', 'warning', 'warning', 'danger', 'info', 'danger']
  const kpis: Array<{ value: string; label: string }> = [
    { value: String(d.homologues), label: 'Homologués' },
    { value: String(d.enCours), label: 'En cours' },
    { value: String(d.expirants30), label: 'Expirations ≤ 30 j' },
    { value: String(d.expirants90), label: 'Expirations ≤ 90 j' },
    { value: String(d.suspendus), label: 'Suspendus' },
    { value: String(d.expires), label: 'Expirés' },
    { value: String(d.renouvellements), label: 'Renouvellements' },
    { value: String(d.phasesBloquees), label: 'Phases bloquées' },
  ]
  const resume: BlocRapportIA[] = [
    {
      type: 'paragraphe',
      texte: texte.length >= 120
        ? texte
        : `${texte} Cette synthèse présente la situation réglementaire des ${d.totalAerodromes} aérodromes nationaux au ${d.date} : ${d.homologues} homologué(s), ${d.enCours} en cours, ${d.suspendus} suspendu(s) et ${d.expires} expiré(s).`,
    },
    { type: 'kpis', items: kpis.map((k, i) => ({ valeur: k.value, libelle: k.label, ton: tonKpi[i % tonKpi.length] })) },
  ]
  if (d.expirants30 > 0 || d.phasesBloquees > 0) {
    resume.push({
      type: 'encadre',
      titre: "Points d'attention",
      texte: [
        d.expirants30 > 0 ? `${d.expirants30} homologation(s) expirent sous 30 jours.` : '',
        d.phasesBloquees > 0 ? `${d.phasesBloquees} phase(s) sont bloquées sans activité depuis plus de 60 jours.` : '',
      ].filter(Boolean).join(' '),
      ton: 'warning',
    })
  }
  const syntheseBlocs: BlocRapportIA[] = [
    { type: 'paragraphe', texte },
    {
      type: 'note',
      texte: synthese
        ? 'Source : AERORISQ (analyse décisionnelle automatique).'
        : "Source : analyse déterministe (AERORISQ indisponible au moment de l'export).",
    },
  ]
  const situationBlocs: BlocRapportIA[] = [
    {
      type: 'paragraphe',
      texte: `La situation détaillée couvre ${d.details.length} aérodrome(s) : ${d.homologues} homologué(s), ${d.enCours} en cours, ${d.suspendus} suspendu(s) et ${d.expires} expiré(s). Pour chaque site, la fiche précise le statut réglementaire, l'échéance, le score de risque et l'avancement des phases d'homologation.`,
    },
  ]
  const etatPhase = (etat: string) =>
    etat === 'terminee' ? 'Terminée' : etat === 'en_cours' ? 'En cours' : etat === 'bloquee' ? 'Bloquée' : 'Non commencée'
  for (const x of d.details) {
    situationBlocs.push({ type: 'sousTitre', texte: `${x.code_oaci} — ${x.nom}` })
    situationBlocs.push({
      type: 'tableau',
      titre: 'Fiche réglementaire',
      entetes: ['Rubrique', 'Valeur'],
      lignes: [
        ['Statut', x.statutLabel],
        ['Type de demande', x.typeDemande],
        ['Phase active', x.homologation ? `${x.phaseActive}/3` : '—'],
        ['Progression', x.homologation ? `${x.progression}%` : '—'],
        ['Catégorie SSLIA', x.categorie || '—'],
        ['Région', x.region || '—'],
        ['Date de délivrance', formatDateFR(x.dateDelivrance)],
        ["Date d'expiration", formatDateFR(x.dateExpiration)],
        ['Échéance', x.joursRestants !== null ? libelleEcheance(x.joursRestants) : '—'],
        ['Score de risque', x.profil ? `${x.profil.score_global}/100 (${x.profil.niveau})` : '—'],
      ],
    })
    for (const alerte of x.alertes) {
      situationBlocs.push({
        type: 'encadre',
        titre: alerte.niveau === 'critical' ? 'URGENT' : 'Attention',
        texte: alerte.message,
        ton: alerte.niveau === 'critical' ? 'danger' : 'warning',
      })
    }
    situationBlocs.push({
      type: 'tableau',
      titre: 'Phases',
      entetes: ['Phase', 'Intitulé', 'État', 'Date', 'Clôture', 'Décision / Référence'],
      lignes: x.phases.map(p => [
        String(p.numero),
        p.nom,
        etatPhase(p.etat),
        formatDateFR(p.dateReception),
        formatDateFR(p.cloture),
        p.decision || '—',
      ]),
    })
  }
  const autresHomo = Math.max(0, d.totalAerodromes - d.homologues - d.enCours - d.suspendus - d.expires)
  const statutsHomo = [
    { libelle: 'Homologué', valeur: d.homologues, ton: 'success' as const },
    { libelle: 'En cours', valeur: d.enCours, ton: 'info' as const },
    { libelle: 'Suspendu', valeur: d.suspendus, ton: 'warning' as const },
    { libelle: 'Expiré', valeur: d.expires, ton: 'danger' as const },
    { libelle: 'Non homologué / autre', valeur: autresHomo, ton: 'primary' as const },
  ].filter(x => x.valeur > 0)
  const avecHomo = d.details.filter(x => !!x.homologation)
  const progressionHomo = [...avecHomo]
    .sort((a, b) => a.progression - b.progression || a.code_oaci.localeCompare(b.code_oaci))
    .slice(0, 12)
  const profilsHomo = d.details
    .filter(x => x.profil && Number.isFinite(Number(x.profil.score_global)))
    .map(x => ({ x, score: Number(x.profil!.score_global) }))
    .sort((a, b) => a.score - b.score)
    .slice(0, 12)
  const graphiquesHomo = compacterGraphiques([
    statutsHomo.length > 0
      ? graphiqueAnneau(
          'Répartition des aérodromes par statut réglementaire',
          statutsHomo.map(s => ({
            libelle: s.libelle,
            valeur: s.valeur,
            affichage: `${s.valeur} (${Math.round((s.valeur / Math.max(1, d.totalAerodromes)) * 100)} %)`,
            ton: s.ton,
          })),
          {
            centre: { valeur: String(d.totalAerodromes), libelle: 'Aérodromes' },
            max: d.totalAerodromes,
            note: 'Source : homologations SGDA — aérodromes nationaux.',
          },
        )
      : null,
    progressionHomo.length > 0
      ? graphiqueBarres(
          'Progression des dossiers d’homologation',
          progressionHomo.map(x => ({
            libelle: x.code_oaci,
            valeur: x.progression,
            affichage: `${x.progression} % (phase ${x.phaseActive}/3) — ${x.statutLabel}`,
            ton: tonScoreMoteur(x.progression),
          })),
          { max: 100, note: 'Source : homologations SGDA — progression des dossiers, du plus faible au plus avancé.' },
        )
      : null,
    profilsHomo.length > 0
      ? graphiqueBarres(
          'Score de risque des aérodromes homologués ou en cours',
          profilsHomo.map(({ x, score }) => ({
            libelle: x.code_oaci,
            valeur: score,
            affichage: `${score}/100 (${x.profil?.niveau || '—'})`,
            ton: tonScoreMoteur(score),
          })),
          { max: 100, note: 'Source : profils de risque SGDA — score global par aérodrome.' },
        )
      : null,
  ], 4)
  const introGraphiquesHomo = `Cette section présente ${graphiquesHomo.length} graphique(s) construits à partir des données réelles d’homologation arrêtées au ${d.date} : répartition des ${d.totalAerodromes} aérodromes nationaux par statut réglementaire, progression des dossiers et, lorsqu’il est calculé, score de risque des sites. Chaque valeur est exacte et traçable ; aucune série n’est extrapolée.`
  const sectionGraphiquesHomo = construireSectionGraphiques(graphiquesHomo, introGraphiquesHomo)
  const plusProchesHomo = [...d.details]
    .filter(x => x.joursRestants !== null)
    .sort((a, b) => (a.joursRestants as number) - (b.joursRestants as number))
  const dossiersBloquesHomo = avecHomo.filter(x => x.phases.some(p => p.etat === 'bloquee'))
  const sectionAnalyseHomo = construireSectionAnalyseApprofondie({
    tendances: [
      `Au ${d.date}, le parc de ${d.totalAerodromes} aérodrome(s) national(aux) compte ${d.homologues} homologué(s), ${d.enCours} dossier(s) en cours, ${d.suspendus} suspendu(s) et ${d.expires} expiré(s) ; ${d.expirants30} homologation(s) expire(nt) sous 30 jours et ${d.expirants90} sous 90 jours, pour ${d.renouvellements} renouvellement(s).`,
      ...(avecHomo.length > 0
        ? [`La progression moyenne des ${avecHomo.length} dossier(s) d’homologation est de ${Math.round(avecHomo.reduce((s, x) => s + x.progression, 0) / avecHomo.length)} % (de ${Math.min(...avecHomo.map(x => x.progression))} % à ${Math.max(...avecHomo.map(x => x.progression))} %).`]
        : ['Aucun dossier d’homologation n’est enregistré dans les données actuelles.']),
      ...(plusProchesHomo[0] && plusProchesHomo[0].joursRestants !== null
        ? [`L’échéance la plus proche concerne ${plusProchesHomo[0].code_oaci} — ${plusProchesHomo[0].nom} : ${libelleEcheance(plusProchesHomo[0].joursRestants)}.`]
        : []),
    ],
    vigilances: [
      ...(d.expirants30 > 0 ? [`${d.expirants30} homologation(s) expirent sous 30 jours : engager le renouvellement en urgence.`] : []),
      ...(d.expires > 0 ? [`${d.expires} homologation(s) expirée(s) : vérifier l’exploitation et régulariser sans délai.`] : []),
      ...(d.suspendus > 0 ? [`${d.suspendus} homologation(s) suspendue(s) : suivre les mesures correctives et les conditions de levée.`] : []),
      ...(d.phasesBloquees > 0 ? [`${d.phasesBloquees} phase(s) bloquée(s) sans activité depuis plus de 60 jours${dossiersBloquesHomo.length > 0 ? ` (${dossiersBloquesHomo.map(x => x.code_oaci).join(', ')})` : ''} : relancer les dossiers.`] : []),
      'Les statuts et échéances proviennent des données saisies et peuvent évoluer après la date de génération.',
    ],
    orientations: [
      ...(plusProchesHomo.length > 0
        ? [`Traiter par ordre d’urgence les échéances les plus proches : ${plusProchesHomo.slice(0, 3).map(x => `${x.code_oaci} (${libelleEcheance(x.joursRestants)})`).join(', ')}.`]
        : []),
      ...(dossiersBloquesHomo.length > 0 ? ['Relancer les phases bloquées et fixer des jalons fermes de traitement.'] : []),
      'Actualiser les phases d’homologation et consolider les preuves avant chaque échéance réglementaire.',
    ],
  })

  return {
    meta: {
      titre: "RAPPORT NATIONAL D'HOMOLOGATION DES AÉRODROMES",
      sousTitre: 'État réglementaire des aérodromes nationaux — ANACIM Sénégal',
      reference: ref,
      date: new Date().toLocaleDateString('fr-FR'),
      module: 'Homologation',
      confidentialite: 'Document confidentiel — diffusion restreinte',
    },
    resume,
    sections: [
      { titre: 'Synthèse décisionnelle', blocs: syntheseBlocs },
      ...(sectionGraphiquesHomo ? [sectionGraphiquesHomo] : []),
      ...(sectionAnalyseHomo ? [sectionAnalyseHomo] : []),
      { titre: 'Situation par aérodrome', blocs: situationBlocs },
    ],
    annexes: [],
  }
}

export async function batirRapportHomologationPdf(d: EtatHomologation, synthese: string): Promise<Blob> {
  return rendreRapportPdf(construireRapportHomologation(d, synthese))
}

export function nomFichierHomologation(): string {
  const date = new Date().toISOString().split('T')[0]
  return `Rapport_Homologations_${date}.pdf`
}

export interface ResultatExportHomologation {
  fichier: string
  syntheseAerorisq: boolean
}

/**
 * Orchestration complète : collecte des données → synthèse AERORISQ (avec
 * repli déterministe) → génération PDF → téléchargement.
 */
export async function genererRapportHomologation(): Promise<ResultatExportHomologation> {
  const d = collecterEtatHomologation()
  const synthese = await genererSyntheseAerorisq(promptSyntheseAerorisq(d))
  const blob = await batirRapportHomologationPdf(d, synthese)
  const { downloadBlob } = await import('@/lib/pdfGenerator')
  const fichier = nomFichierHomologation()
  downloadBlob(blob, fichier)
  return { fichier, syntheseAerorisq: Boolean(synthese) }
}
