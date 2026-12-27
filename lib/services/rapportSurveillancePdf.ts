// lib/services/rapportSurveillancePdf.ts
// Rapport de surveillance PDF — construit comme document normalisé et rendu par
// le MOTEUR PARTAGÉ des rapports ANACIM (source unique : page de garde,
// sommaire, résumé exécutif, en-tête ANACIM, logo, typographie 16/14/12 (Times New Roman) et
// pagination, identiques au PDF Word et aux rapports IA).

'use client'

import { infosNiveauEcart } from '@/lib/ecarts/niveauEcart'
import { libelleStatutEcart } from '@/lib/ecarts/statutEcart'
import {
  construireMetadonneesRapportSurveillance,
  lireSectionsPersonnalisees,
  lireTitresSections,
  REFERENTIEL_SURVEILLANCE_DEFAUT,
} from '@/lib/documents/socle'
import { htmlRicheVersBlocs } from '@/lib/documents/socle/texteRiche'
import { construireIndicateursRapportSurveillance } from '@/lib/documents/studio/indicateurs'
import {
  rendreRapportPdf,
  rendreRapportWord,
  type BlocRapportIA,
  type RapportIANormalise,
} from '@/lib/documents/rapports'
import {
  resoudreProfilDepuisSurveillance,
  titreRacineBase,
  type CleSectionRapport,
} from '@/lib/documents/rapports/profilSurveillance'
import { construireSyntheseDecision, syntheseDecisionVersTexte } from '@/lib/documents/rapports/decision'
import {
  construireHistoriqueSurveillanceAerodrome,
  type HistoriqueSurveillanceAerodrome,
} from '@/lib/documents/rapports/historiqueSurveillance'
import { construireGraphiquesResultats, type GraphiqueRapport } from '@/lib/documents/rapports/graphiquesResultats'
import { construireAnalyseApprofondie } from '@/lib/documents/rapports/analyseApprofondie'
import { construireLignesEquipeInspection } from '@/lib/documents/rapports/equipeInspection'
import { construireSynthesePac, formaterTauxPac } from '@/lib/pac/pacProgression'
import { construireTableauPac } from '@/lib/pac/pacRapport'
import { isSGSApplicable } from '@/lib/risque'

export interface RapportSurveillanceData {
  surveillance: any
  aerodrome?: any
  profil?: any
  /** checklistItems[surveillanceId] */
  items: any[]
  /** Écarts liés à la surveillance */
  ecarts: any[]
  utilisateurs: any[]
  /** Experts externes (phase 3 certification) : participent et signent le rapport. */
  expertsExternes?: Array<{ id: string; nom: string; specialite?: string; organisme?: string }>
  sections?: any
  pageGardeFields?: Record<string, string>
  dgNom?: string
  reference: string
  /** Historique de l'aérodrome (surveillances précédentes, profil, écarts). */
  historique?: HistoriqueSurveillanceAerodrome
}

export const REFERENTIEL_DEFAUT = REFERENTIEL_SURVEILLANCE_DEFAUT

const DEFAUT_SECTIONS = {
  resume: '',
  introduction: '',
  methodologie: '',
  equipe: '',
  deroulement: { preparation: '', reunionOuverture: '', verificationSite: '', reunionCloture: '' },
  preoccupations: '',
  recommandations: '',
  conclusion: '',
  resultsIntro: '',
  resultsAnalysis: '',
}

function blocsSection(html: unknown, repli?: string): BlocRapportIA[] {
  const blocs = htmlRicheVersBlocs(typeof html === 'string' ? html : '')
  if (blocs.length > 0) return blocs
  const texte = (repli || '').trim()
  return texte ? [{ type: 'paragraphe', texte }] : []
}

function libelleNiveauEcart(e: any, evaluationSgs: any): string {
  return infosNiveauEcart(e, { evaluation: evaluationSgs }).label
}

function blocGraphique(g: GraphiqueRapport): BlocRapportIA {
  return {
    type: 'graphique',
    titre: g.titre,
    variante: g.variante,
    ...(g.max ? { max: g.max } : {}),
    ...(g.ton ? { ton: g.ton } : {}),
    ...(g.centre ? { centre: g.centre } : {}),
    ...(g.categories && g.categories.length > 0 ? { categories: g.categories } : {}),
    ...(g.series && g.series.length > 0 ? { series: g.series.map(s => ({ ...s, valeurs: [...s.valeurs] })) } : {}),
    items: g.items.map(item => ({
      ...item,
      ...(item.segments ? { segments: item.segments.map(sg => ({ ...sg })) } : {}),
    })),
    note: [g.description, g.note].filter(Boolean).join(' '),
  }
}

/**
 * Retire un éventuel numéro de section saisi dans le titre éditable
 * (« 2. Introduction » -> « Introduction ») : le moteur PDF/Word ajoute
 * lui-même la numérotation séquentielle pour éviter toute duplication.
 */
function sansNumeroTitre(titre: string): string {
  const nettoye = titre.replace(/^\s*\d+(?:\.\d+)*[.)]?\s+/, '').trim()
  return nettoye || titre
}

/** Document normalisé du rapport de surveillance (source unique PDF/Word). */
export function construireRapportSurveillance(data: RapportSurveillanceData): RapportIANormalise {
  const { surveillance, aerodrome, profil, items, ecarts, utilisateurs, expertsExternes = [], dgNom, reference } = data
  const sections = {
    ...DEFAUT_SECTIONS,
    ...(data.sections || {}),
    deroulement: { ...DEFAUT_SECTIONS.deroulement, ...(data.sections?.deroulement || {}) },
  }
  const pageGardeFields = data.pageGardeFields || {}
  const evaluationSgs = surveillance?.sgs_evaluation_prepa ?? null
  const indicateurs = construireIndicateursRapportSurveillance({ profil, items, ecarts, evaluationSgs })
  const synthesePac = construireSynthesePac({
    checklistPac: (surveillance as any)?.checklist_pac,
    ecarts,
  })
  const sgsApplicable = isSGSApplicable(aerodrome || null)
  const metadonnees = construireMetadonneesRapportSurveillance({
    sections: sections as never,
    pageGardeFields,
    surveillance,
    aerodrome,
    reference,
    dgNom,
  })
  const codeAero = String(aerodrome?.code_oaci || metadonnees.codeOaci || 'SITE')
  const nomAero = String(aerodrome?.nom || '')
  const dateDebut = String(surveillance?.date_debut || '')
  const dateFin = String(surveillance?.date_fin || '')
  const profilRapport = resoudreProfilDepuisSurveillance(surveillance, Array.isArray(items) ? items.length : 0)
  const sectionActive = (cle: CleSectionRapport) => profilRapport.sections.includes(cle)
  const annexesMasquees: string[] = Array.isArray((sections as any)?._annexesMasquees)
    ? (sections as any)._annexesMasquees.filter((id: unknown): id is string => typeof id === 'string')
    : []
  const toutesAnnexesMasquees = ['A1', 'A2', 'A3'].every(id => annexesMasquees.includes(id))
  const annexesAutorisees = sectionActive('annexes') && !toutesAnnexesMasquees
  const historiqueSurveillance = data.historique || construireHistoriqueSurveillanceAerodrome({
    aerodromeId: aerodrome?.id || surveillance?.aerodrome_id || null,
    surveillanceCouranteId: surveillance?.id || null,
    surveillanceCourante: surveillance || null,
    itemsCourants: items,
    ecartsCourants: ecarts,
    profil,
  })
  const sgsEval = (surveillance as { sgs_evaluation_prepa?: any } | undefined)?.sgs_evaluation_prepa
  const sgsComposantes = Array.isArray(sgsEval?.composantes) ? sgsEval.composantes : []
  const graphiquesResultats = construireGraphiquesResultats({
    indicateurs,
    historique: historiqueSurveillance,
    profil: profilRapport,
    sgsComposantes,
  })
  const titresSections = lireTitresSections(sections)
  const titreSection = (cle: string, repli: string) => titresSections[cle]?.trim() || repli
  const titreRacine = (cle: CleSectionRapport) => sansNumeroTitre(titreSection(cle, titreRacineBase(profilRapport, cle)))

  const resume: BlocRapportIA[] = []
  const resumeDefaut = profilRapport.code === 'suivi_ecarts'
    ? `Le présent rapport rend compte du suivi des écarts de la surveillance réalisée sur l'aérodrome ${codeAero}${nomAero ? ` — ${nomAero}` : ''} du ${dateDebut || '—'} au ${dateFin || '—'}. ${indicateurs.ecarts.total} écart(s) sont suivis, dont ${indicateurs.ecarts.critiques} critique(s).`
    : profilRapport.code === 'mise_oeuvre_pac'
      ? `Le présent rapport rend compte de la mise en œuvre des plans d'actions correctives (PAC) de l'aérodrome ${codeAero}${nomAero ? ` — ${nomAero}` : ''} du ${dateDebut || '—'} au ${dateFin || '—'}. ${indicateurs.ecarts.total} écart(s) sont suivis, dont ${indicateurs.ecarts.critiques} critique(s).`
      : `Le présent rapport rend compte de la surveillance réalisée sur l'aérodrome ${codeAero}${nomAero ? ` — ${nomAero}` : ''} du ${dateDebut || '—'} au ${dateFin || '—'}. La checklist comporte ${indicateurs.checklist.total} point(s) pour un taux de conformité de ${indicateurs.checklist.taux} % et ${indicateurs.ecarts.total} écart(s) ont été identifiés.`
  resume.push(...blocsSection(sections.resume, resumeDefaut))
  resume.push({
    type: 'kpis',
    items: [
      { valeur: indicateurs.scoreGlobal != null ? `${indicateurs.scoreGlobal}/100` : '—', libelle: 'Score de risque', ton: 'primary' },
      ...(indicateurs.checklist.total > 0 ? [{ valeur: `${indicateurs.checklist.taux} %`, libelle: 'Taux de conformité', ton: 'success' as const }] : []),
      ...(synthesePac.actions.total > 0 ? [{ valeur: formaterTauxPac(synthesePac.actions.taux), libelle: 'Progression PAC', ton: 'info' as const }] : []),
      ...(synthesePac.mesures.total > 0 ? [{ valeur: formaterTauxPac(synthesePac.mesures.taux), libelle: 'Mesures d’atténuation', ton: 'warning' as const }] : []),
      { valeur: String(indicateurs.ecarts.total), libelle: profilRapport.code === 'suivi_ecarts' || profilRapport.code === 'mise_oeuvre_pac' ? 'Écarts suivis' : 'Écarts identifiés', ton: 'danger' as const },
      { valeur: String(indicateurs.ecarts.critiques), libelle: 'Écarts critiques', ton: 'warning' as const },
    ],
  })
  // Jauge du score global mise en avant dans la synthèse (lecture immédiate
  // du positionnement du site sur l'échelle de risque 0–100).
  const graphiqueJauge = graphiquesResultats.find(g => g.id === 'jauge-score-global')
  if (graphiqueJauge) resume.push(blocGraphique(graphiqueJauge))
  const syntheseDecision = construireSyntheseDecision({
    scoreGlobal: indicateurs.scoreGlobal,
    niveau: indicateurs.niveau,
    tendance: indicateurs.tendance,
    checklistTotal: indicateurs.checklist.total,
    tauxConformite: indicateurs.checklist.taux,
    ecarts,
    domainesChecklist: indicateurs.domainesChecklist,
    profil: profilRapport,
  })
  resume.push({
    type: 'encadre',
    titre: 'Aide à la décision — priorisation et maintien du niveau de sécurité',
    ton: syntheseDecision.niveauUrgence === 'critique' ? 'danger'
      : syntheseDecision.niveauUrgence === 'eleve' ? 'warning' : 'info',
    texte: syntheseDecisionVersTexte(syntheseDecision),
  })

  const out: RapportIANormalise['sections'] = []

  // Introduction et contexte
  const introDefaut = profilRapport.code === 'suivi_ecarts'
    ? `Le présent suivi des écarts porte sur l'aérodrome ${codeAero}${nomAero ? ` (${nomAero})` : ''} pour la période du ${dateDebut || '—'} au ${dateFin || '—'}. Il vise à vérifier le traitement des écarts et l'efficacité des actions correctives.`
    : profilRapport.code === 'mise_oeuvre_pac'
      ? `Le présent rapport porte sur la mise en œuvre des plans d'actions correctives de l'aérodrome ${codeAero}${nomAero ? ` (${nomAero})` : ''} pour la période du ${dateDebut || '—'} au ${dateFin || '—'}.`
      : `La surveillance ${surveillance?.type || ''} de l'aérodrome ${codeAero}${nomAero ? ` (${nomAero})` : ''} s'est déroulée du ${dateDebut || '—'} au ${dateFin || '—'}. Le référentiel appliqué est : ${metadonnees.referentiel}.`
  const introBlocs = blocsSection(sections.introduction, introDefaut)
  if (introBlocs.length === 0) introBlocs.push({ type: 'paragraphe', texte: `La surveillance de l'aérodrome ${codeAero} s'est déroulée du ${dateDebut || '—'} au ${dateFin || '—'}.` })
  out.push({ titre: titreRacine('introduction'), blocs: introBlocs })

  // Méthodologie et démarche (toujours présente, adaptée au type de surveillance)
  if (sectionActive('methodologie')) {
    const methodologieDefaut = profilRapport.code === 'suivi_ecarts'
      ? `La démarche de suivi des écarts a été conduite de manière structurée et traçable : examen des écarts issus des surveillances antérieures, vérification des plans d'actions correctives (PAC) et des preuves soumises, contrôle de la mise en œuvre des actions, appréciation de leur efficacité et de leur niveau de clôture, puis réévaluation du profil de risque et de la conformité. Les sources mobilisées comprennent la checklist, les écarts, les PAC, les preuves documentaires et le profil de risque du site, conformément au référentiel ${metadonnees.referentiel}.`
      : profilRapport.code === 'mise_oeuvre_pac'
        ? `La démarche a consisté à examiner l'avancement des plans d'actions correctives (PAC), vérifier les preuves de réalisation et d'efficacité fournies, apprécier le respect des échéances et identifier les actions en retard ou à ajuster. L'évaluation s'appuie sur les écarts, les PAC, les preuves et le profil de risque du site, conformément au référentiel ${metadonnees.referentiel}.`
        : profilRapport.code === 'inopine' || profilRapport.code === 'speciale'
          ? `L'inspection a été conduite de manière directe et factuelle : observation des conditions réelles d'exploitation, vérification ciblée des points sensibles de sécurité, entretiens avec les responsables et relevé immédiat des constats et non-conformités. La démarche privilégie la preuve factuelle et l'évaluation du risque immédiat, conformément au référentiel ${metadonnees.referentiel}.`
          : profilRapport.code === 'mixte'
            ? `La démarche a combiné deux axes complémentaires : l'évaluation de la conformité du site au moyen de la checklist standard (revue documentaire, entretiens, vérifications sur site et échantillonnage) et l'analyse du suivi des écarts et des plans d'actions correctives (PAC) avec appréciation des preuves et de leur efficacité. Les résultats sont confrontés au profil de risque C1-C5, conformément au référentiel ${metadonnees.referentiel}.`
            : `La surveillance a été conduite selon une démarche scientifique structurée et traçable : préparation et revue documentaire du référentiel, réunion d'ouverture, vérifications sur site et entretiens, évaluation de la checklist selon des critères prédéfinis, analyse des écarts et du profil de risque C1-C5, restitution des constats et consolidation des preuves. Les limites éventuelles et les sources examinées sont précisées dans le rapport, conformément au référentiel ${metadonnees.referentiel}.`
    out.push({
      titre: titreRacine('methodologie'),
      blocs: blocsSection(sections.methodologie, methodologieDefaut),
    })
  }

  // 4. Équipe d'inspection
  const membresIds = [...new Set([
    ...(surveillance?.chef_id ? [surveillance.chef_id] : []),
    ...(Array.isArray(surveillance?.equipe_ids) ? surveillance.equipe_ids : []),
  ])]
  const membres = (utilisateurs || []).filter((u: any) => membresIds.includes(u?.id) && u?.type_inspecteur !== 'expert_externe')
  if (sectionActive('equipe') && (membres.length > 0 || expertsExternes.length > 0)) {
    const lignesEquipe: string[][] = [
      ...membres.map((u: any) => [
        `${u.prenom || ''} ${u.nom || ''}`.trim(),
        String(u.fonction || u.poste || u.role || '—'),
        u.id === surveillance?.chef_id ? "Chef d'équipe" : 'Membre',
      ]),
      ...expertsExternes.map(e => [
        e.nom,
        [e.specialite, e.organisme].filter(Boolean).join(' — ') || 'Expert externe',
        'Expert externe',
      ]),
    ]
    out.push({
      titre: titreRacine('equipe'),
      blocs: [
        ...blocsSection(
          sections.equipe,
          `L'équipe d'inspection mobilisée pour cette mission comprend ${membres.length + expertsExternes.length} membre(s), dont ${expertsExternes.length} expert(s) externe(s). Le tableau ci-dessous précise les noms, fonctions et rôles dans la mission.`,
        ),
        {
          type: 'tableau',
          entetes: ['Nom', 'Fonction', 'Rôle dans la mission'],
          largeurs: [34, 40, 26],
          lignes: lignesEquipe,
        },
      ],
    })
  }

  // 5. Déroulement
  const phases: Array<[string, string]> = [
    [titreSection('preparation', 'Préparation'), sections.deroulement.preparation],
    [titreSection('reunionOuverture', "Réunion d'ouverture"), sections.deroulement.reunionOuverture],
    [titreSection('verificationSite', 'Vérification sur site'), sections.deroulement.verificationSite],
    [titreSection('reunionCloture', 'Réunion de clôture'), sections.deroulement.reunionCloture],
  ]
  const phasesRenseignees = phases
    .map(([titre, html]) => ({ titre, blocs: blocsSection(html) }))
    .filter(({ blocs }) => blocs.length > 0)
  if (sectionActive('deroulement') && phasesRenseignees.length > 0) {
    const blocs: BlocRapportIA[] = [
      { type: 'paragraphe', texte: `Le déroulement de la surveillance est retracé ci-dessous à travers ses différentes phases, de la préparation à la réunion de clôture.` },
    ]
    for (const { titre, blocs: blocsPhase } of phasesRenseignees) {
      blocs.push({ type: 'sousTitre', texte: titre })
      blocs.push(...blocsPhase)
    }
    out.push({ titre: titreRacine('deroulement'), blocs })
  }

  // Résultats de l'inspection / du suivi
  if (sectionActive('resultats')) {
    const resultatsBlocs: BlocRapportIA[] = []
    const defautResultsIntro = profilRapport.code === 'suivi_ecarts'
      ? `Les résultats présentent l'état de traitement des écarts : niveau de risque, statut, plans d'actions correctives et preuves soumises.`
      : profilRapport.code === 'mise_oeuvre_pac'
        ? `Les résultats présentent l'avancement de la mise en œuvre des plans d'actions correctives et les preuves de réalisation fournies.`
        : profilRapport.code === 'mixte'
          ? `Les résultats présentent à la fois la conformité constatée lors de la checklist et l'état de traitement des écarts et PAC.`
          : `Les résultats de l'inspection portent sur le profil de risque du site, la checklist de surveillance et les écarts constatés.`
    const blocsResultsIntro = blocsSection(sections.resultsIntro, defautResultsIntro)
    resultatsBlocs.push({ type: 'sousTitre', texte: titreSection('resultsIntro', 'Introduction') })
    resultatsBlocs.push(...blocsResultsIntro)
    resultatsBlocs.push({ type: 'sousTitre', texte: 'Profil de risque' })
    resultatsBlocs.push({
      type: 'paragraphe',
      texte: `Le profil de risque du site affiche un score global de ${indicateurs.scoreGlobal ?? '-'}/100 (niveau ${indicateurs.niveau || '-'}, tendance ${indicateurs.libelleTendance || 'stable'}). Les dimensions C1 à C5 ci-dessous en détaillent les composantes.`,
    })
    resultatsBlocs.push({
      type: 'tableau',
      entetes: ['Critère', 'Valeur /100'],
      largeurs: [72, 28],
      lignes: indicateurs.criteres.map(c => [c.label, c.libelle]),
      note: 'Source : profil de risque SGDA.',
    })
    if (indicateurs.checklist.total > 0) {
      resultatsBlocs.push({ type: 'sousTitre', texte: 'Répartition des points de checklist' })
      resultatsBlocs.push({
        type: 'paragraphe',
        texte: `La checklist comporte ${indicateurs.checklist.total} point(s) : ${indicateurs.checklist.sa} satisfaisant(s), ${indicateurs.checklist.ns} non satisfaisant(s), ${indicateurs.checklist.nv} non vérifié(s) et ${indicateurs.checklist.na} non applicable(s), soit un taux de conformité de ${indicateurs.checklist.taux} %.`,
      })
      if (indicateurs.domainesChecklist.length > 0) {
        resultatsBlocs.push({
          type: 'tableau',
          titre: 'Détail par domaine',
          entetes: ['Domaine', 'Total', 'SA', 'NS', 'NV', 'NA', 'Taux'],
          largeurs: [42, 9, 9, 9, 9, 9, 13],
          lignes: indicateurs.domainesChecklist.map(d => [
            d.domaine, String(d.total), String(d.sa), String(d.ns), String(d.nv), String(d.na), `${d.taux} %`,
          ]),
        })
      }
    }
    resultatsBlocs.push({ type: 'sousTitre', texte: profilRapport.code === 'suivi_ecarts' || profilRapport.code === 'mise_oeuvre_pac' || profilRapport.code === 'mixte' ? 'État des écarts et des PAC' : 'Écarts par niveau' })
    resultatsBlocs.push({
      type: 'paragraphe',
      texte: profilRapport.code === 'suivi_ecarts' || profilRapport.code === 'mise_oeuvre_pac' || profilRapport.code === 'mixte'
        ? `${indicateurs.ecarts.total} écart(s) sont suivis, dont ${indicateurs.ecarts.critiques} critique(s). Leur répartition par niveau et par statut permet d'apprécier l'avancement du traitement et les priorités restantes.`
        : `${indicateurs.ecarts.total} écart(s) ont été identifiés lors de la surveillance, dont ${indicateurs.ecarts.critiques} critique(s). Leur répartition par niveau et par statut ci-dessous permet de cibler les priorités de traitement.`,
    })
    if (synthesePac.present) {
      const a = synthesePac.actions
      const m = synthesePac.mesures
      resultatsBlocs.push({ type: 'sousTitre', texte: 'Mise en œuvre des PAC' })
      resultatsBlocs.push({
        type: 'paragraphe',
        texte: `Progression globale des actions correctives (PAC) : ${formaterTauxPac(a.taux)} (${a.realisees} réalisée(s), ${a.enCours} en cours, ${a.nonRealisees} non réalisée(s), ${a.nonEvaluees} non évaluée(s) sur ${a.total} action(s)).${m.total > 0 ? ` Les mesures d’atténuation sont calculées séparément (non incluses dans la progression globale) : ${formaterTauxPac(m.taux)} (${m.realisees} réalisée(s), ${m.enCours} en cours, ${m.nonRealisees} non réalisée(s), ${m.nonEvaluees} non évaluée(s) sur ${m.total} mesure(s)).` : ''}`,
      })
      if (synthesePac.parEcart.length > 0) {
        const tableauPac = construireTableauPac(synthesePac, sgsApplicable)
        resultatsBlocs.push({
          type: 'tableau',
          titre: 'Progression par écart et suite donnée au PAC',
          entetes: tableauPac.entetes,
          largeurs: [11.5, 17.5, 12, 10, 8, 10, 10, 11.5, 9.5],
          lignes: tableauPac.lignes,
          note: 'Taux pondéré : réalisé = 1 · en cours = 0,5 · non réalisé = 0.',
        })
      }
      if (synthesePac.parExemption.length > 0) {
        resultatsBlocs.push({
          type: 'tableau',
          titre: 'Mesures d’atténuation par exemption (calcul séparé)',
          entetes: ['Référence', 'Progression', 'Réalisées', 'En cours', 'Non réalisées', 'Non évaluées', 'Conclusions des mesures'],
          largeurs: [16, 10, 9, 8, 9, 9, 39],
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
    const graphiquesResultatsSection = graphiquesResultats.filter(g => g.id !== 'jauge-score-global')
    if (graphiquesResultatsSection.length > 0) {
      resultatsBlocs.push({ type: 'sousTitre', texte: 'Graphiques explicatifs et évolution' })
      for (const graphique of graphiquesResultatsSection) {
        resultatsBlocs.push(blocGraphique(graphique))
      }
    }
    const blocsResultsAnalysis = blocsSection(sections.resultsAnalysis)
    const defautAnalyseResultats = [
      `Analyse détaillée des résultats : le profil de risque du site est évalué à ${indicateurs.scoreGlobal ?? 'N/A'}/100 (niveau ${indicateurs.niveau || 'non renseigné'}, tendance ${indicateurs.libelleTendance}). Les critères C1 à C5 se lisent comme suit : ${indicateurs.criteres.map(c => `${c.code} ${c.label} = ${c.libelle}`).join(' ; ')}.`,
      indicateurs.checklist.total > 0
        ? `La conformité ressort à ${indicateurs.checklist.taux} % sur ${indicateurs.checklist.total} point(s) contrôlé(s) (${indicateurs.checklist.sa} SA, ${indicateurs.checklist.ns} NS, ${indicateurs.checklist.nv} NV, ${indicateurs.checklist.na} NA)${indicateurs.domainesChecklist.length > 0 ? ` ; les domaines les plus sensibles sont ${[...indicateurs.domainesChecklist].sort((a, b) => a.taux - b.taux).slice(0, 3).map(d => `${d.domaine} (${d.taux} %)`).join(', ')}` : ''}.`
        : '',
      `${indicateurs.ecarts.total} écart(s) sont identifiés, dont ${indicateurs.ecarts.critiques} critique(s). ${syntheseDecision.messageCentral}`,
      ...(synthesePac.present
        ? [`Progression de la mise en œuvre des PAC : ${formaterTauxPac(synthesePac.actions.taux)} pour les actions correctives${synthesePac.mesures.total > 0 ? ` et ${formaterTauxPac(synthesePac.mesures.taux)} pour les mesures d’atténuation (calcul séparé)` : ''}.`]
        : []),
      `Orientation performance et maintien du niveau de sécurité : ${syntheseDecision.orientations.join(' ')}`,
    ].filter(Boolean).join(' ')
    resultatsBlocs.push({ type: 'sousTitre', texte: titreSection('resultsAnalysis', 'Analyse approfondie') })
    if (blocsResultsAnalysis.length > 0) {
      resultatsBlocs.push(...blocsResultsAnalysis)
    } else {
      resultatsBlocs.push({ type: 'paragraphe', texte: defautAnalyseResultats })
    }
    resultatsBlocs.push(...construireAnalyseApprofondie({
      indicateurs,
      historique: historiqueSurveillance,
      syntheseDecision,
      synthesePac,
      sgsApplicable,
    }))
    out.push({ titre: titreRacine('resultats'), blocs: resultatsBlocs })
  }

  // Préoccupations de sécurité
  if (sectionActive('preoccupations')) {
    out.push({
      titre: titreRacine('preoccupations'),
      blocs: blocsSection(sections.preoccupations, 'Aucune préoccupation majeure de sécurité n’a été identifiée au-delà des écarts mentionnés.'),
    })
  }

  // Non-conformités identifiées
  if (sectionActive('nonConformites') && indicateurs.ecarts.total > 0) {
    const ncBlocs: BlocRapportIA[] = [
      {
        type: 'paragraphe',
        texte: `Les ${indicateurs.ecarts.total} écart(s) identifié(s) se répartissent selon leur niveau de risque, leur statut de traitement et leur domaine technique. Ces éléments constituent la base du plan d'actions correctives à mettre en œuvre par l'exploitant.`,
      },
    ]
    if (indicateurs.ecarts.parStatut.length > 0) {
      ncBlocs.push({
        type: 'tableau',
        titre: 'Répartition par statut',
        entetes: ['Statut', 'Nombre'],
        largeurs: [72, 28],
        lignes: indicateurs.ecarts.parStatut.map(r => [r.label, String(r.count)]),
      })
    }
    if (indicateurs.ecarts.parDomaine.length > 0) {
      ncBlocs.push({
        type: 'tableau',
        titre: 'Répartition par domaine',
        entetes: ['Domaine', 'Nombre'],
        largeurs: [72, 28],
        lignes: indicateurs.ecarts.parDomaine.map(r => [r.label, String(r.count)]),
      })
    }
    out.push({ titre: titreRacine('nonConformites'), blocs: ncBlocs })
  }

  // Recommandations
  if (sectionActive('recommandations')) {
    const defautRecommandations = profilRapport.code === 'suivi_ecarts' || profilRapport.code === 'mise_oeuvre_pac'
      ? `L'exploitant est invité à finaliser le traitement des écarts restant ouverts, à soumettre les preuves et plans d'actions attendus et à respecter les échéances prescrites.`
      : `L'exploitant est invité à traiter en priorité les écarts critiques, à soumettre les plans d'actions correctives et à fournir les preuves attendues dans les délais prescrits.`
    out.push({
      titre: titreRacine('recommandations'),
      blocs: blocsSection(sections.recommandations, defautRecommandations),
    })
  }

  // Conclusion
  if (sectionActive('conclusion')) {
    const defautConclusion = profilRapport.code === 'suivi_ecarts' || profilRapport.code === 'mise_oeuvre_pac'
      ? `Au regard de l'état de traitement des écarts et des PAC, l'exploitant doit poursuivre les actions engagées et clôturer les écarts dès que les preuves d'efficacité sont établies.`
      : `Au regard des résultats de la surveillance, l'exploitant doit maintenir ses efforts de conformité et mettre en œuvre les actions correctives nécessaires.`
    out.push({
      titre: titreRacine('conclusion'),
      blocs: blocsSection(sections.conclusion, defautConclusion),
    })
  }

  // Sections libres ajoutées par l'inspecteur (hors annexes générées)
  for (const personnalisee of lireSectionsPersonnalisees(sections)) {
    const blocs = blocsSection(personnalisee.contenu)
    if (blocs.length > 0) {
      out.push({
        titre: sansNumeroTitre(personnalisee.titre.trim() || 'Section'),
        blocs,
      })
    }
  }

  // Annexes / signatures (respecte le profil et les annexes retirées par l'inspecteur)
  const annexes: RapportIANormalise['annexes'] = []
  if (annexesAutorisees && ecarts.length > 0 && !annexesMasquees.includes('A2')) {
    annexes.push({
      titre: 'Écarts constatés',
      blocs: [
        {
          type: 'paragraphe',
          texte: `Le tableau ci-dessous récapitule les ${ecarts.length} écart(s) constaté(s) lors de la surveillance, avec leur référence, leur domaine, leur niveau de risque et leur statut de traitement.`,
        },
        {
          type: 'tableau',
          entetes: ['Référence', 'Domaine', 'Libellé', 'Niveau', 'Statut'],
          largeurs: [20, 12, 40, 12, 16],
          lignes: ecarts.map(e => [
            String(e.reference || '—'),
            String(e.domaine || '—'),
            String(e.libelle || '').replace(/\s+/g, ' ').slice(0, 180),
            libelleNiveauEcart(e, evaluationSgs),
            libelleStatutEcart(e.statut),
          ]),
        },
      ],
    })
  }
  if (annexesAutorisees && (membres.length > 0 || expertsExternes.length > 0)) {
    annexes.push({
      titre: 'Signatures des inspecteurs et experts externes',
      blocs: [
        {
          type: 'signatures',
          items: [
            ...membres.map((u: any) => ({
              nom: `${u.prenom || ''} ${u.nom || ''}`.trim(),
              fonction: String(u.fonction || u.poste || u.role || 'Inspecteur'),
            })),
            ...expertsExternes.map(e => ({
              nom: e.nom,
              fonction: [e.specialite, e.organisme].filter(Boolean).join(' — ') || 'Expert externe',
            })),
          ],
        },
      ],
    })
  }

  const dateRepereSurveillance = metadonnees.dateFin || metadonnees.dateDebut
  const dateRepereValide = dateRepereSurveillance && !Number.isNaN(new Date(dateRepereSurveillance).getTime())
    ? new Date(dateRepereSurveillance)
    : null
  const periodeBrute = dateRepereValide
    ? dateRepereValide.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })
    : ''
  const periodeSurveillance = periodeBrute
    ? periodeBrute.charAt(0).toUpperCase() + periodeBrute.slice(1)
    : ''
  const anneeSurveillance = String(dateRepereValide ? dateRepereValide.getFullYear() : new Date().getFullYear())
  const lignesEquipeInspection = construireLignesEquipeInspection({
    surveillance: {
      ...(surveillance || {}),
      equipe_ids: membresIds,
      chef_id: surveillance?.chef_id || '',
    },
    utilisateurs,
    expertsExternes: expertsExternes.map(e => ({
      nom: e.nom,
      specialite: e.specialite,
      organisme: e.organisme,
    })),
  })

  return {
    meta: {
      titre: metadonnees.titre,
      sousTitre: metadonnees.sousTitre,
      reference: metadonnees.reference,
      date: metadonnees.dateInspection,
      periode: periodeSurveillance,
      annee: anneeSurveillance,
      ...(lignesEquipeInspection.length > 0 ? { equipeInspection: lignesEquipeInspection } : {}),
      module: 'Surveillance',
      aerodrome: metadonnees.sousTitre,
      confidentialite: metadonnees.confidentialite,
      titreResume: sansNumeroTitre(titreSection('resume', titreRacineBase(profilRapport, 'resume'))),
      referentiel: metadonnees.referentiel,
      ...(metadonnees.ministere ? { ministere: metadonnees.ministere } : {}),
      ...(metadonnees.direction ? { direction: metadonnees.direction } : {}),
      ...(metadonnees.mandataire ? { mandataire: metadonnees.mandataire } : {}),
      ...(metadonnees.fonctionMandataire ? { fonctionMandataire: metadonnees.fonctionMandataire } : {}),
    },
    resume,
    sections: out,
    annexes,
  }
}

export async function batirRapportSurveillancePdf(data: RapportSurveillanceData): Promise<Blob> {
  return rendreRapportPdf(construireRapportSurveillance(data))
}

export async function batirRapportSurveillanceWord(data: RapportSurveillanceData): Promise<Blob> {
  return rendreRapportWord(construireRapportSurveillance(data))
}
