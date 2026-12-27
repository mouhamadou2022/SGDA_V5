// lib/services/exportCertification.ts
// Rapport PDF national de certification des aérodromes internationaux :
// - Page de garde + KPIs
// - Synthèse décisionnelle AERORISQ (ou analyse déterministe en secours)
// - Fiche détaillée par aérodrome : statut, échéance, renouvellement, phases 1→5
// - Alertes : certifications expirant sous 30/90 j, expirées, suspendues, phases bloquées

'use client'

import type { Aerodrome, Certification, ProfilRisque } from '@/lib/store'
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
import { getPhaseStats, getCertificationProgress } from '@/lib/certificationUtils'
import {
  formatDateFR, joursRestants, classerEcheance, libelleEcheance,
  genererSyntheseAerorisq,
} from '@/lib/services/exportReglementaire'
import type { Echeance } from '@/lib/services/exportReglementaire'

export const PHASES_CERTIFICATION = [
  { numero: 1, nom: "Expression d'Intérêt" },
  { numero: 2, nom: 'Demande Formelle' },
  { numero: 3, nom: 'Vérification sur Site' },
  { numero: 4, nom: 'Délivrance du Certificat' },
  { numero: 5, nom: 'Publication Statut' },
]

export interface LignePhaseCert {
  numero: number
  nom: string
  etat: 'terminee' | 'en_cours' | 'bloquee' | 'non_commencee'
  dateReception?: string
  cloture?: string
  decision?: string
}

export interface DetailAerodromeCert {
  id: string
  code_oaci: string
  nom: string
  region?: string
  categorie?: string
  certification?: Certification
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
  phases: LignePhaseCert[]
  alertes: Array<{ niveau: 'info' | 'warning' | 'critical'; message: string }>
}

export interface EtatCertification {
  date: string
  totalAerodromes: number
  certifies: number
  enCours: number
  suspendus: number
  expires: number
  expirants30: number
  expirants90: number
  renouvellements: number
  phasesBloquees: number
  details: DetailAerodromeCert[]
}

export const STATUT_COULEURS_CERT: Record<string, RGB> = {
  certifie: PDF_COLORS.green,
  en_cours: PDF_COLORS.blue,
  suspendu: PDF_COLORS.amber,
  expire: PDF_COLORS.red,
  archive: PDF_COLORS.gray,
  non_certifie: PDF_COLORS.gray,
}

export function libelleStatutCert(statut?: string): string {
  switch (statut) {
    case 'certifie': return 'Certifié'
    case 'en_cours': return 'En cours'
    case 'suspendu': return 'Suspendu'
    case 'expire': return 'Expiré'
    case 'archive': return 'Archivé'
    default: return 'Non certifié'
  }
}

function etatPhaseCert(numero: number, phaseActive: number, dateReception?: string, cloture?: string): LignePhaseCert['etat'] {
  if (cloture || numero < phaseActive) return 'terminee'
  if (numero > phaseActive) return 'non_commencee'
  if (!dateReception) return 'non_commencee'
  const days = Math.floor((Date.now() - new Date(dateReception).getTime()) / 86_400_000)
  return days > 60 ? 'bloquee' : 'en_cours'
}

function extrairePhasesCert(cert: Certification): LignePhaseCert[] {
  const d = cert.phases_data as any
  const active = cert.phase_active || 1
  return PHASES_CERTIFICATION.map(({ numero, nom }) => {
    const p = d?.[`phase${numero}`] || {}
    let decision = '—'
    if (numero === 1 && (p.nature_demande || p.description)) decision = p.nature_demande || p.description
    if (numero === 2 && p.avis) decision = `${p.avis}${p.numero_dossier ? ` · ${p.numero_dossier}` : ''}`
    if (numero === 3) decision = p.conclusion ? `${p.conclusion}${p.score_conformite != null ? ` · ${p.score_conformite}%` : ''}` : '—'
    if (numero === 4 && p.numero_certificat) decision = p.numero_certificat
    if (numero === 5 && p.statut_officiel) decision = p.statut_officiel
    return {
      numero, nom,
      etat: etatPhaseCert(numero, active, p.date_reception || p.date_verification, p.cloture_le),
      dateReception: p.date_reception || p.date_verification || p.date_delivrance,
      cloture: p.cloture_le,
      decision,
    }
  })
}

export function collecterEtatCertification(): EtatCertification {
  const store = useAppStore.getState()
  const aerodromes: Aerodrome[] = (store.aerodromes || []).filter(a => a.type === 'international')
  const certifications: Certification[] = store.certifications || []

  const details: DetailAerodromeCert[] = aerodromes
    .map((a) => {
      const cert = certifications.find(c => c.aerodrome_id === a.id)
      const profil = store.profilsRisque?.[a.id]
      const dateExpiration = cert?.date_expiration || cert?.phases_data?.phase4?.date_expiration
      const jr = joursRestants(dateExpiration)
      const statutLabel = libelleStatutCert(cert?.statut_global)
      const alertes: DetailAerodromeCert['alertes'] = []
      if (jr !== null) {
        if (jr < 0) alertes.push({ niveau: 'critical', message: `Certificat expiré depuis ${-jr} jours — renouvellement requis immédiatement.` })
        else if (jr < 30) alertes.push({ niveau: 'critical', message: `Certificat expire dans ${jr} jours — engager le renouvellement en urgence.` })
        else if (jr < 90) alertes.push({ niveau: 'warning', message: `Certificat expire dans ${jr} jours — prévoir le renouvellement.` })
      }
      if (cert && getPhaseStats(cert).blocked > 0) {
        alertes.push({ niveau: 'warning', message: `${getPhaseStats(cert).blocked} phase(s) bloquée(s) sans activité depuis plus de 60 jours.` })
      }
      return {
        id: a.id,
        code_oaci: a.code_oaci,
        nom: a.nom,
        region: a.region,
        categorie: a.categorie_sslia,
        certification: cert,
        profil,
        statutLabel,
        statutCouleur: STATUT_COULEURS_CERT[cert?.statut_global || 'non_certifie'],
        phaseActive: cert?.phase_active || 1,
        progression: cert ? getCertificationProgress(cert) : 0,
        typeDemande: cert?.type_certification === 'renouvellement' ? 'Renouvellement' : cert ? 'Initiale' : '—',
        dateDelivrance: cert?.date_delivrance || cert?.phases_data?.phase4?.date_delivrance,
        dateExpiration,
        joursRestants: jr,
        echeance: classerEcheance(jr),
        phases: cert ? extrairePhasesCert(cert) : PHASES_CERTIFICATION.map(({ numero, nom }) => ({ numero, nom, etat: 'non_commencee' as const })),
        alertes,
      }
    })
    .sort((x, y) => {
      const ordre: Record<string, number> = { critique: 0, expire: 1, proche: 2, ok: 3, nulle: 4 }
      return (ordre[x.echeance] ?? 5) - (ordre[y.echeance] ?? 5) || x.code_oaci.localeCompare(y.code_oaci)
    })

  const certifies = details.filter(d => d.certification?.statut_global === 'certifie').length
  const enCours = details.filter(d => d.certification?.statut_global === 'en_cours').length
  const suspendus = details.filter(d => d.certification?.statut_global === 'suspendu').length
  const expires = details.filter(d => d.certification?.statut_global === 'expire').length
  const expirants30 = details.filter(d => d.joursRestants !== null && d.joursRestants >= 0 && d.joursRestants < 30).length
  const expirants90 = details.filter(d => d.joursRestants !== null && d.joursRestants >= 0 && d.joursRestants < 90).length
  const renouvellements = details.filter(d => d.certification?.type_certification === 'renouvellement').length
  const phasesBloquees = certifications.reduce((acc, c) => acc + getPhaseStats(c).blocked, 0)

  return {
    date: formatDateFR(new Date().toISOString()),
    totalAerodromes: details.length,
    certifies, enCours, suspendus, expires, expirants30, expirants90, renouvellements, phasesBloquees,
    details,
  }
}

function promptSyntheseAerorisq(d: EtatCertification): string {
  const lignes = d.details.map(x => {
    const exp = x.dateExpiration ? ` expire ${formatDateFR(x.dateExpiration)}` : ''
    const jr = x.joursRestants !== null ? ` (${libelleEcheance(x.joursRestants)})` : ''
    const rsk = x.profil ? ` risque ${x.profil.score_global}/100 ${x.profil.niveau}` : ''
    return `${x.code_oaci} — ${x.nom} — ${x.statutLabel}${exp}${jr} — ${x.typeDemande}${rsk}${x.phaseActive && x.certification ? ` — phase ${x.phaseActive}/5` : ''}`
  }).join('\n')

  return `Tu es un expert en certification des aérodromes à l'ANACIM Sénégal (Annexe 14 OACI, Doc 9774 AN/969, RAS 14).
Rédige en français une SYNTHÈSE DÉCISIONNELLE (250 à 400 mots) pour le rapport national de certification, avec cette structure :
- Contexte général : taille du parc, taux de certification, dossiers en cours.
- Priorités d'action : certifications expirant sous 30 jours (urgent) et 90 jours, certificats expirés, renouvellements en cours, phases bloquées.
- Points de vigilance par aérodrome (1 à 2 lignes chacun, uniquement pour les plus critiques).
- Recommandations concrètes et hiérarchisées (ordre d'urgence).

DONNÉES (${d.totalAerodromes} aérodromes internationaux) :
${lignes}

Réponds uniquement avec la synthèse en HTML simple (<p> pour les paragraphes, <ul>/<li> pour les listes). Pas de titre introductif ni de préambule.`
}

export function syntheseDeterministeCert(d: EtatCertification): string {
  const blocs: string[] = []
  blocs.push(`Le parc compte ${d.totalAerodromes} aérodromes internationaux : ${d.certifies} certifiés, ${d.enCours} en cours de certification, ${d.suspendus} suspendus, ${d.expires} expirés.`)
  if (d.expirants30 > 0) blocs.push(`Urgence : ${d.expirants30} certificat(s) expire(nt) sous 30 jours.`)
  if (d.expirants90 > 0) blocs.push(`${d.expirants90} certificat(s) expire(nt) sous 90 jours — engager les renouvellements.`)
  if (d.renouvellements > 0) blocs.push(`${d.renouvellements} renouvellement(s) sont en cours de traitement.`)
  if (d.phasesBloquees > 0) blocs.push(`${d.phasesBloquees} phase(s) bloquée(s) sans activité depuis plus de 60 jours.`)
  const alertes = d.details.filter(x => x.echeance === 'expire' || x.echeance === 'critique')
  if (alertes.length > 0) {
    blocs.push('Aérodromes prioritaires :')
    for (const x of alertes) blocs.push(`• ${x.code_oaci} — ${x.nom} — ${x.statutLabel}${x.dateExpiration ? `, expiration ${formatDateFR(x.dateExpiration)} (${libelleEcheance(x.joursRestants)})` : ''}.`)
  }
  blocs.push('Recommandations : engager les renouvellements des certificats expirant sous 90 jours, relancer les dossiers à phases bloquées, et finaliser les certifications en cours avant toute échéance.')
  return blocs.join('\n')
}

function texteSansHtml(valeur: string): string {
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

/** Rapport normalisé de certification (source unique PDF + Word). */
export function construireRapportCertification(d: EtatCertification, synthese: string): RapportIANormalise {
  const dateJour = new Date().toISOString().slice(0, 10)
  const ref = `CERT-${dateJour.replace(/-/g, '')}-${String(d.totalAerodromes).padStart(2, '0')}A`
  const texte = texteSansHtml(synthese || syntheseDeterministeCert(d))
  const tonKpi: TonRapport[] = ['success', 'info', 'danger', 'warning', 'warning', 'danger', 'info', 'danger']
  const kpis: Array<{ value: string; label: string }> = [
    { value: String(d.certifies), label: 'Certifiés' },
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
        : `${texte} Cette synthèse présente la situation réglementaire des ${d.totalAerodromes} aérodromes internationaux au ${d.date} : ${d.certifies} certifié(s), ${d.enCours} en cours, ${d.suspendus} suspendu(s) et ${d.expires} expiré(s).`,
    },
    { type: 'kpis', items: kpis.map((k, i) => ({ valeur: k.value, libelle: k.label, ton: tonKpi[i % tonKpi.length] })) },
  ]
  if (d.expirants30 > 0 || d.phasesBloquees > 0) {
    resume.push({
      type: 'encadre',
      titre: "Points d'attention",
      texte: [
        d.expirants30 > 0 ? `${d.expirants30} certificat(s) expirent sous 30 jours.` : '',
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
      texte: `La situation détaillée couvre ${d.details.length} aérodrome(s) : ${d.certifies} certifié(s), ${d.enCours} en cours, ${d.suspendus} suspendu(s) et ${d.expires} expiré(s). Pour chaque site, la fiche précise le statut réglementaire, l'échéance, le score de risque et l'avancement des phases de certification.`,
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
        ['Phase active', x.certification ? `${x.phaseActive}/5` : '—'],
        ['Progression', x.certification ? `${x.progression}%` : '—'],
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

  const autres = Math.max(0, d.totalAerodromes - d.certifies - d.enCours - d.suspendus - d.expires)
  const statutsCert = [
    { libelle: 'Certifié', valeur: d.certifies, ton: 'success' as const },
    { libelle: 'En cours', valeur: d.enCours, ton: 'info' as const },
    { libelle: 'Suspendu', valeur: d.suspendus, ton: 'warning' as const },
    { libelle: 'Expiré', valeur: d.expires, ton: 'danger' as const },
    { libelle: 'Non certifié / autre', valeur: autres, ton: 'primary' as const },
  ].filter(x => x.valeur > 0)
  const avecCert = d.details.filter(x => !!x.certification)
  const progressionCert = [...avecCert]
    .sort((a, b) => a.progression - b.progression || a.code_oaci.localeCompare(b.code_oaci))
    .slice(0, 12)
  const profilsCert = d.details
    .filter(x => x.profil && Number.isFinite(Number(x.profil.score_global)))
    .map(x => ({ x, score: Number(x.profil!.score_global) }))
    .sort((a, b) => a.score - b.score)
    .slice(0, 12)
  const graphiquesCert = compacterGraphiques([
    statutsCert.length > 0
      ? graphiqueAnneau(
          'Répartition des aérodromes par statut réglementaire',
          statutsCert.map(s => ({
            libelle: s.libelle,
            valeur: s.valeur,
            affichage: `${s.valeur} (${Math.round((s.valeur / Math.max(1, d.totalAerodromes)) * 100)} %)`,
            ton: s.ton,
          })),
          {
            centre: { valeur: String(d.totalAerodromes), libelle: 'Aérodromes' },
            max: d.totalAerodromes,
            note: 'Source : certifications SGDA — aérodromes internationaux.',
          },
        )
      : null,
    progressionCert.length > 0
      ? graphiqueBarres(
          'Progression des dossiers de certification',
          progressionCert.map(x => ({
            libelle: x.code_oaci,
            valeur: x.progression,
            affichage: `${x.progression} % (phase ${x.phaseActive}/5) — ${x.statutLabel}`,
            ton: tonScoreMoteur(x.progression),
          })),
          { max: 100, note: 'Source : certifications SGDA — progression des dossiers, du plus faible au plus avancé.' },
        )
      : null,
    profilsCert.length > 0
      ? graphiqueBarres(
          'Score de risque des aérodromes certifiés ou en cours',
          profilsCert.map(({ x, score }) => ({
            libelle: x.code_oaci,
            valeur: score,
            affichage: `${score}/100 (${x.profil?.niveau || '—'})`,
            ton: tonScoreMoteur(score),
          })),
          { max: 100, note: 'Source : profils de risque SGDA — score global par aérodrome.' },
        )
      : null,
  ], 4)
  const introGraphiquesCert = `Cette section présente ${graphiquesCert.length} graphique(s) construits à partir des données réelles de certification arrêtées au ${d.date} : répartition des ${d.totalAerodromes} aérodromes internationaux par statut réglementaire, progression des dossiers et, lorsqu’il est calculé, score de risque des sites. Chaque valeur est exacte et traçable ; aucune série n’est extrapolée.`
  const sectionGraphiquesCert = construireSectionGraphiques(graphiquesCert, introGraphiquesCert)
  const plusProchesCert = [...d.details]
    .filter(x => x.joursRestants !== null)
    .sort((a, b) => (a.joursRestants as number) - (b.joursRestants as number))
  const dossiersBloquesCert = avecCert.filter(x => x.phases.some(p => p.etat === 'bloquee'))
  const sectionAnalyseCert = construireSectionAnalyseApprofondie({
    tendances: [
      `Au ${d.date}, le parc de ${d.totalAerodromes} aérodrome(s) international(aux) compte ${d.certifies} certifié(s), ${d.enCours} dossier(s) en cours, ${d.suspendus} suspendu(s) et ${d.expires} expiré(s) ; ${d.expirants30} certification(s) expire(nt) sous 30 jours et ${d.expirants90} sous 90 jours, pour ${d.renouvellements} renouvellement(s).`,
      ...(avecCert.length > 0
        ? [`La progression moyenne des ${avecCert.length} dossier(s) de certification est de ${Math.round(avecCert.reduce((s, x) => s + x.progression, 0) / avecCert.length)} % (de ${Math.min(...avecCert.map(x => x.progression))} % à ${Math.max(...avecCert.map(x => x.progression))} %).`]
        : ['Aucun dossier de certification n’est enregistré dans les données actuelles.']),
      ...(plusProchesCert[0] && plusProchesCert[0].joursRestants !== null
        ? [`L’échéance la plus proche concerne ${plusProchesCert[0].code_oaci} — ${plusProchesCert[0].nom} : ${libelleEcheance(plusProchesCert[0].joursRestants)}.`]
        : []),
    ],
    vigilances: [
      ...(d.expirants30 > 0 ? [`${d.expirants30} certificat(s) expirent sous 30 jours : engager le renouvellement en urgence.`] : []),
      ...(d.expires > 0 ? [`${d.expires} certification(s) expirée(s) : vérifier l’exploitation et régulariser sans délai.`] : []),
      ...(d.suspendus > 0 ? [`${d.suspendus} certification(s) suspendue(s) : suivre les mesures correctives et les conditions de levée.`] : []),
      ...(d.phasesBloquees > 0 ? [`${d.phasesBloquees} phase(s) bloquée(s) sans activité depuis plus de 60 jours${dossiersBloquesCert.length > 0 ? ` (${dossiersBloquesCert.map(x => x.code_oaci).join(', ')})` : ''} : relancer les dossiers.`] : []),
      'Les statuts et échéances proviennent des données saisies et peuvent évoluer après la date de génération.',
    ],
    orientations: [
      ...(plusProchesCert.length > 0
        ? [`Traiter par ordre d’urgence les échéances les plus proches : ${plusProchesCert.slice(0, 3).map(x => `${x.code_oaci} (${libelleEcheance(x.joursRestants)})`).join(', ')}.`]
        : []),
      ...(dossiersBloquesCert.length > 0 ? ['Relancer les phases bloquées et fixer des jalons fermes de traitement.'] : []),
      'Actualiser les phases de certification et consolider les preuves avant chaque échéance réglementaire.',
    ],
  })

  return {
    meta: {
      titre: 'RAPPORT NATIONAL DE CERTIFICATION DES AÉRODROMES',
      sousTitre: 'État réglementaire des aérodromes internationaux — ANACIM Sénégal',
      reference: ref,
      date: new Date().toLocaleDateString('fr-FR'),
      module: 'Certification',
      confidentialite: 'Document confidentiel — diffusion restreinte',
    },
    resume,
    sections: [
      { titre: 'Synthèse décisionnelle', blocs: syntheseBlocs },
      ...(sectionGraphiquesCert ? [sectionGraphiquesCert] : []),
      ...(sectionAnalyseCert ? [sectionAnalyseCert] : []),
      { titre: 'Situation par aérodrome', blocs: situationBlocs },
    ],
    annexes: [],
  }
}

export async function batirRapportCertificationPdf(d: EtatCertification, synthese: string): Promise<Blob> {
  return rendreRapportPdf(construireRapportCertification(d, synthese))
}

export function nomFichierCertification(): string {
  const date = new Date().toISOString().split('T')[0]
  return `Rapport_Certifications_${date}.pdf`
}

export interface ResultatExportCertification {
  fichier: string
  syntheseAerorisq: boolean
}

/**
 * Orchestration complète : collecte des données → synthèse AERORISQ (avec
 * repli déterministe) → génération PDF → téléchargement.
 */
export async function genererRapportCertification(): Promise<ResultatExportCertification> {
  const d = collecterEtatCertification()
  const synthese = await genererSyntheseAerorisq(promptSyntheseAerorisq(d))
  const blob = await batirRapportCertificationPdf(d, synthese)
  const { downloadBlob } = await import('@/lib/pdfGenerator')
  const fichier = nomFichierCertification()
  downloadBlob(blob, fichier)
  return { fichier, syntheseAerorisq: Boolean(synthese) }
}
