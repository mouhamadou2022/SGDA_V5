// lib/riskEngine.ts
// Moteur de risque avancé pour la surveillance continue
// Version enrichie avec gestion des types périodique/inopiné/maintien
// Intègre le ML agent pour les prédictions de type de surveillance

import type { ProfilRisque, Ecart, SuggestionFeedback } from './store';
import { normaliserScoreSgs } from './utils';
import { TypeSurveillanceContinue, DomaineCode, TypeChecklist, SuggestionMaintien, genererSuggestionsMaintien, getDomainesIndividuelsCodes, getDomaineInfo, aPACAccepte, releveChecklistPAC, releveChecklistEcarts } from './domaines';
import {
  normaliserTypesChecklist,
  typesChecklistImposesParMission,
  modeChecklistDepuisTypes,
} from './workflow/decisionChecklists';
import { suggestionMLAgent, type SurveillanceType, type EnsemblePrediction } from '@/lib/ia/agents/suggestionMLAgent';
import { anomalyDetector } from '@/lib/ia/models/randomForest';

// ============================================================
// TYPES EXISTANTS (conservés)
// ============================================================

export interface DecisionChecklist {
  type: 'standard' | 'suivi_ecarts' | 'pac' | 'mixte' | 'audit_complet' | 'programmee';
  raison: string;
  priorite: 'basse' | 'moyenne' | 'haute' | 'critique';
  delaiRecommandation: number; // en jours
  domainesCibles: DomaineCode[];
  typesChecklist: TypeChecklist[];
}

export interface DomainDegradation {
  domaine: string;
  degradation: number; // points perdus
  niveauOriginal: number;
  niveauActuel: number;
}

export interface EcartUrgent {
  id: string;
  reference: string;
  niveau: string;
  joursRestants: number;
  actionRequise: string;
  domaine?: string;
}

export interface EcartTrigger {
  ecart: Ecart;
  urgence: 'critique' | 'haute' | 'moyenne' | 'basse';
  celluleOACI: string;
  delaiDepasse: boolean;
  joursRetard: number;
  joursAvantEcheance: number;
  typeSurveillanceSuggere: 'mise_oeuvre_pac' | 'suivi_ecarts' | 'audit_complet';
  justification: string;
  badgeLabel: string;
  predictionResultat: 'SA' | 'NS' | 'NV';
  predictionConfiance: number;
  mlPrediction?: EnsemblePrediction;
}

// ============================================================
// NOUVEAUX TYPES POUR EXEMPTIONS ET MESURES (AJOUT)
// ============================================================

export interface MesureAtténuationAlerte {
  mesureId: string;
  exemptionId: string;
  exemptionReference: string;
  description: string;
  responsable: string;
  dateFinPrevue: string;
  joursRetard: number;
  priorite: 'haute' | 'moyenne' | 'basse';
}

export interface ExemptionActive {
  id: string;
  reference: string;
  aerodromeId: string;
  domainesConcerne: string[];
  dateDebut: string;
  dateFinPrevue: string;
  dureeMois: number;
  statut: 'active' | 'expiree' | 'revoquee';
  mesures: Array<{
    id: string;
    statut: string;
    dateFinPrevue: string;
    efficaciteValidee?: number;
  }>;
}

export interface InspectionRecommandation {
  doitDeclencher: boolean;
  type: 'mise_oeuvre_pac' | 'suivi_ecarts' | 'audit_complet';
  exemptionId?: string;
  mesureId?: string;
  message: string;
  priorite: 'haute' | 'moyenne' | 'basse';
  delaiSuggererJours: number;
}

// ============================================================
// FONCTIONS EXISTANTES (conservées)
// ============================================================

export function detectUrgentEcards(ecarts: Ecart[], profil: ProfilRisque): EcartUrgent[] {
  const maintenant = new Date();
  const seuilJours = profil?.score_global !== undefined && profil.score_global < 40 ? 14 : 7;
  
  return ecarts
    .filter(ecart => {
      if (ecart.statut === 'cloture') return false;
      const delai = new Date(ecart.delai_regularisation);
      const joursRestants = Math.ceil((delai.getTime() - maintenant.getTime()) / (1000 * 60 * 60 * 24));
      return joursRestants <= seuilJours || ecart.niveau_risque === 'critique';
    })
    .map(ecart => {
      const delai = new Date(ecart.delai_regularisation);
      const joursRestants = Math.ceil((delai.getTime() - maintenant.getTime()) / (1000 * 60 * 60 * 24));
      let actionRequise = 'À traiter';
      if (joursRestants <= 0) actionRequise = 'DÉPASSÉ - Action immédiate';
      else if (joursRestants <= 3) actionRequise = 'URGENT - Action dans 48h';
      else if (joursRestants <= 7) actionRequise = 'À traiter sous 7 jours';
      
      return {
        id: ecart.id,
        reference: ecart.reference,
        niveau: ecart.niveau_risque,
        joursRestants,
        actionRequise,
      };
    })
    .sort((a, b) => a.joursRestants - b.joursRestants);
}

export function detectDomainDegradations(
  profilActuel: ProfilRisque,
  profilPrecedent?: ProfilRisque
): DomainDegradation[] {
  if (!profilPrecedent) return [];
  
  const degradations: DomainDegradation[] = [];
  const domaines = [
    { key: 'c1', nom: 'SGS' },
    { key: 'c2', nom: 'PAC' },
    { key: 'c3', nom: 'Conformité technique' },
    { key: 'c4', nom: 'Charge critique' },
    { key: 'c5', nom: 'Résilience' },
  ];
  
  for (const domaine of domaines) {
    const ancien = profilPrecedent[domaine.key as keyof ProfilRisque] as number;
    const nouveau = profilActuel[domaine.key as keyof ProfilRisque] as number;
    const degradation = ancien - nouveau;
    
    if (degradation > 5) {
      degradations.push({
        domaine: domaine.nom,
        degradation,
        niveauOriginal: ancien,
        niveauActuel: nouveau,
      });
    }
  }
  
  return degradations.sort((a, b) => b.degradation - a.degradation);
}

// Décision de surveillance continue
export interface DecisionSurveillanceContinue {
  type: TypeSurveillanceContinue;
  raison: string;
  priorite: 'basse' | 'moyenne' | 'haute' | 'critique';
  delaiRecommandation: number;
  domainesCibles: DomaineCode[];
  typesChecklist: TypeChecklist[];
  suggestionsMaintien?: SuggestionMaintien[];
}

/**
 * Chaîne de preuves pédagogique ajoutée à la raison d'une décision :
 * profil (critères C1-C5 les plus faibles) → écarts → signaux des modèles ML.
 * Rend la justification traçable pour l'inspecteur (« pourquoi cette surveillance ? »).
 */
function batirEvidence(
  profil: ProfilRisque,
  degradations: DomainDegradation[],
  ecartsActifs?: Ecart[],
  hmmState?: string
): string {
  const parts: string[] = []
  const nbCritiques = (ecartsActifs || []).filter((e) => e.niveau_risque === 'critique').length
  const nbOuverts = (ecartsActifs || []).filter((e) => e.statut !== 'cloture').length
  const faibles = ([
    ['c1', 'C1 SGS'], ['c2', 'C2 PAC'], ['c3', 'C3 technique'], ['c4', 'C4 charge'], ['c5', 'C5 résilience'],
  ] as const)
    .map(([k, label]) => ({ label, valeur: ((profil as unknown as Record<string, number>)[k] ?? 50) }))
    .filter((f) => f.valeur < 60)
    .sort((a, b) => a.valeur - b.valeur)
    .slice(0, 2)
  if (faibles.length > 0) parts.push(`profil ${faibles.map((f) => `${f.label}=${f.valeur}`).join(', ')}`)
  if (nbCritiques > 0) parts.push(`${nbCritiques} écart(s) critique(s)`)
  else if (nbOuverts > 0) parts.push(`${nbOuverts} écart(s) ouvert(s)`)
  if (hmmState === 'critical') parts.push('HMM: état critique')
  else if (hmmState === 'degrading') parts.push('HMM: transition détectée')
  if (degradations.length > 0) parts.push(`dégradation ${degradations[0].domaine} (-${degradations[0].degradation} pts)`)
  if (profil.bayesian_black_swan) parts.push('cygne noir bayésien')
  return parts.length > 0 ? ` — ${parts.join(' · ')}` : ''
}

export function determineTypeSurveillanceContinue(
  profil: ProfilRisque,
  urgents: EcartUrgent[],
  degradations: DomainDegradation[],
  ecartsActifs?: Ecart[],
  evenementsSecurite?: Array<{ domaine?: string; type: string; gravite: string; date?: string; statut?: string }>,
  domainesDerniereInspection?: Record<string, string>,
  alertesLanceurs?: Array<{ domaine: string; description: string }>,
  statut_sgs?: 'complet' | 'simplifie' | 'non_applicable',
  hmmState?: string,  // 'stable' | 'degrading' | 'critical' — override la priorité si dégradé
  maturite_sgs?: number,
): DecisionSurveillanceContinue {
  // Échelle canonique 0-100 : normalise le legacy 1-5 (les seuils <30/<50
  // ci-dessous supposent du 0-100).
  if (maturite_sgs != null) maturite_sgs = normaliserScoreSgs(maturite_sgs, 50)
  const infra = profil.infrastructure
  const isHelistation = infra?.type_entite === 'helistation'
  const isJourOnly = infra?.horaires === 'jour'
  const aDesUrgents = urgents.some(u => u.joursRestants <= 3);
  const aDesCritiques = urgents.some(u => u.niveau === 'critique');
  const degradationsSeveres = degradations.filter(d => d.degradation > 15);
  const sgsApplicable = statut_sgs !== 'non_applicable' && !isHelistation

  // Chaîne de preuves (profil → écarts → ML) ajoutée aux raisons ci-dessous
  const evidence = batirEvidence(profil, degradations, ecartsActifs, hmmState)
  const evidenceSansHmm = batirEvidence(profil, degradations, ecartsActifs, undefined)

  // ── Signaux contextuels : événements, récurrences, SGS, lanceurs ──
  const now = Date.now()
  const estRecent = (dateStr?: string, seuilJours = 30): boolean => {
    if (!dateStr) return true
    const ecartJours = (now - new Date(dateStr).getTime()) / (1000 * 60 * 60 * 24)
    return ecartJours >= 0 && ecartJours <= seuilJours
  }
  // Événement de sécurité significatif récent (< 30 j, CRITIQUE/ORANGE, non clôturé)
  const evenementsSignificatifs = (evenementsSecurite || []).filter(e =>
    ['critique', 'eleve'].includes(e.gravite) && e.statut !== 'cloture' && estRecent(e.date)
  )
  const domainesEvenements = [...new Set(evenementsSignificatifs.map(e => e.domaine).filter((d): d is string => !!d))]

  // Problème récurrent : ≥2 écarts actifs sur le même domaine
  const ecartsParDomaine = new Map<string, number>()
  ;(ecartsActifs || []).forEach(e => {
    if (!getDomaineInfo(e.domaine || '')) return
    ecartsParDomaine.set(e.domaine!, (ecartsParDomaine.get(e.domaine!) || 0) + 1)
  })
  const domainesRecurrents = [...ecartsParDomaine.entries()].filter(([, n]) => n >= 2).map(([d]) => d as DomaineCode)

  // Récurrence d'événements : ≥2 événements du même type
  const compteurTypesEvenements = new Map<string, number>()
  ;(evenementsSecurite || []).forEach(e => {
    compteurTypesEvenements.set(e.type, (compteurTypesEvenements.get(e.type) || 0) + 1)
  })
  const aEvenementsRecurrents = [...compteurTypesEvenements.values()].some(n => n >= 2)

  // SGS critique / absent / simplifié insuffisant / jamais évalué
  const sgsEvalue = maturite_sgs != null || (domainesDerniereInspection?.SGS != null)
  const sgsCritique = sgsApplicable && (
    profil.c1 < 30 ||
    (maturite_sgs != null && maturite_sgs < 30) ||
    (statut_sgs === 'simplifie' && (maturite_sgs == null || maturite_sgs < 50)) ||
    (!sgsEvalue && profil.c1 < 50)
  )

  // ── Helpers infrastructure ──
  const domainesApplicables = (): DomaineCode[] => {
    let tous = getDomainesIndividuelsCodes()
    if (isHelistation) tous = tous.filter(d => d !== 'MFP')
    if (!sgsApplicable) tous = tous.filter(d => d !== 'SGS')
    return tous
  }

  const ajusterDelai = (base: number): number => {
    if (isHelistation) return Math.max(14, base - 15) // hélistation → délai réduit (moins de domaines)
    if (isJourOnly && base > 30) return base - 10 // jour → léger bonus
    return base
  }

  const ajusterChecklists = (types: TypeChecklist[]): TypeChecklist[] => {
    // Règle métier verrouillée : les écarts actifs imposent leurs checklists
    // dédiées (Suivi des écarts sans PAC accepté ; PAC accepté / preuves).
    const briquesContexte: TypeChecklist[] = []
    if ((ecartsActifs || []).some(e => releveChecklistEcarts(e))) briquesContexte.push('suivi_ecarts')
    if ((ecartsActifs || []).some(e => releveChecklistPAC(e))) briquesContexte.push('pac')
    const resultat = normaliserTypesChecklist([...types, ...briquesContexte])
    if (isHelistation && resultat.length === 1 && resultat[0] === 'standard') {
      return resultat
    }
    return resultat
  }

  // Cas 1 : Score critique → maintien complet
  if (profil.score_global < 30) {
    return {
      type: 'maintien',
      raison: `Score critique (${profil.score_global}/100) — vérification complète requise` + evidence,
      priorite: 'critique',
      delaiRecommandation: ajusterDelai(7),
      domainesCibles: domainesApplicables(),
      typesChecklist: ajusterChecklists(['standard', 'suivi_ecarts', 'pac']),
      suggestionsMaintien: genererSuggestionsMaintien({ ecartsActifs, evenementsSecurite, profilRisque: profil, domainesDerniereInspection, alertesLanceurs }),
    };
  }

  // Cas 2 : Écarts urgents/critiques → maintien ciblé
  if (aDesUrgents || aDesCritiques) {
    const domainesEcarts = urgents
      .filter(u => u.joursRestants <= 3 || u.niveau === 'critique')
      .map(u => u.domaine)
      .filter((d): d is DomaineCode => getDomainesIndividuelsCodes().includes(d as DomaineCode));

    return {
      type: 'maintien',
      raison: (aDesUrgents
        ? `${urgents.filter(u => u.joursRestants <= 3).length} écart(s) urgent(s) à traiter`
        : `${urgents.length} écart(s) critique(s) actif(s)`) + evidence,
      priorite: 'haute',
      delaiRecommandation: ajusterDelai(14),
      domainesCibles: [...new Set(domainesEcarts)],
      // Règle verrouillée : brick PAC seulement si ≥1 PAC ACCEPTÉ.
      typesChecklist: ajusterChecklists(['suivi_ecarts', ...(aPACAccepte(ecartsActifs) ? ['pac'] as const : [])]),
      suggestionsMaintien: genererSuggestionsMaintien({ ecartsActifs, evenementsSecurite, profilRisque: profil, domainesDerniereInspection, alertesLanceurs }),
    };
  }

  // Cas 3 : Événement de sécurité significatif récent → inspection inopinée
  if (evenementsSignificatifs.length > 0) {
    const detail = evenementsSignificatifs.map(e => `${e.type} (${e.gravite})`).join(', ')
    return {
      type: 'inopine',
      raison: `Événement(s) de sécurité significatif(s) récent(s) : ${detail}` + evidence,
      priorite: 'critique',
      delaiRecommandation: ajusterDelai(7),
      domainesCibles: domainesEvenements.length > 0 ? (domainesEvenements as DomaineCode[]) : domainesApplicables(),
      typesChecklist: ajusterChecklists(['standard']),
      suggestionsMaintien: genererSuggestionsMaintien({ ecartsActifs, evenementsSecurite, profilRisque: profil, domainesDerniereInspection, alertesLanceurs }),
    };
  }

  // Cas 4 : Dégradations sévères → maintien sur domaines dégradés
  if (degradationsSeveres.length > 0) {
    const domainesDeg: DomaineCode[] = [];
    degradationsSeveres.forEach(d => {
      if (d.domaine === 'SGS' && sgsApplicable) domainesDeg.push('SGS');
      if (d.domaine === 'Conformité technique') domainesDeg.push('PHY', 'OLS', 'ELEC', 'MFP');
      if (d.domaine === 'Résilience') domainesDeg.push('SLI', 'RA');
    });

    return {
      type: 'maintien',
      raison: `Dégradation sévère détectée sur ${degradationsSeveres.map(d => d.domaine).join(', ')}` + evidence,
      priorite: 'haute',
      delaiRecommandation: ajusterDelai(30),
      domainesCibles: [...new Set(domainesDeg)],
      typesChecklist: ajusterChecklists(['standard', 'suivi_ecarts']),
      suggestionsMaintien: genererSuggestionsMaintien({ ecartsActifs, evenementsSecurite, profilRisque: profil, domainesDerniereInspection, alertesLanceurs }),
    };
  }

  // Cas 5 : SGS critique / absent / simplifié insuffisant → maintien renforcé
  if (sgsCritique) {
    return {
      type: 'maintien',
      raison: `SGS critique ou absent (C1=${profil.c1}/100, maturité=${maturite_sgs ?? 'non évaluée'}, statut=${statut_sgs ?? 'inconnu'})` + evidence,
      priorite: 'haute',
      delaiRecommandation: ajusterDelai(30),
      domainesCibles: domainesApplicables(),
      typesChecklist: ajusterChecklists(['standard', 'suivi_ecarts', 'pac']),
      suggestionsMaintien: genererSuggestionsMaintien({ ecartsActifs, evenementsSecurite, profilRisque: profil, domainesDerniereInspection, alertesLanceurs }),
    };
  }

  // Cas 6 : Problème récurrent (≥2 écarts même domaine ou événements similaires) → inopinée ciblée
  if (domainesRecurrents.length > 0 || aEvenementsRecurrents) {
    const raison = (domainesRecurrents.length > 0
      ? `Problème récurrent détecté sur ${domainesRecurrents.join(', ')} (≥2 écarts actifs)`
      : 'Événements de sécurité récurrents du même type détectés') + evidence
    return {
      type: 'inopine',
      raison,
      priorite: 'haute',
      delaiRecommandation: ajusterDelai(30),
      domainesCibles: domainesRecurrents.length > 0 ? domainesRecurrents : domainesApplicables(),
      typesChecklist: ajusterChecklists(['standard', 'suivi_ecarts']),
      suggestionsMaintien: genererSuggestionsMaintien({ ecartsActifs, evenementsSecurite, profilRisque: profil, domainesDerniereInspection, alertesLanceurs }),
    };
  }

  // Cas 7 : Score faible + tendance baisse → périodique renforcé
  if (profil.score_global < 50 && profil.tendance === 'baisse') {
    return {
      type: 'periodique',
      raison: `Score faible (${profil.score_global}/100) avec tendance baissière` + evidence,
      priorite: 'haute',
      delaiRecommandation: ajusterDelai(45),
      domainesCibles: domainesApplicables(),
      typesChecklist: ajusterChecklists(['standard']),
      suggestionsMaintien: genererSuggestionsMaintien({ ecartsActifs, evenementsSecurite, profilRisque: profil, domainesDerniereInspection, alertesLanceurs }),
    };
  }

  // Cas 8 : Charge critique élevée → inopinée recommandée
  if (profil.c4 < 40) {
    return {
      type: 'inopine',
      raison: `Charge critique élevée (C4=${profil.c4}/100) — inspection inopinée recommandée` + evidence,
      priorite: 'moyenne',
      delaiRecommandation: ajusterDelai(60),
      domainesCibles: domainesApplicables().filter(d => d !== 'SGS' || sgsApplicable).slice(0, 3),
      typesChecklist: ajusterChecklists(['standard']),
      suggestionsMaintien: genererSuggestionsMaintien({ ecartsActifs, evenementsSecurite, profilRisque: profil, domainesDerniereInspection, alertesLanceurs }),
    };
  }

  // Cas 9 : Alertes de lanceurs d'alerte → inopinée ciblée
  if (alertesLanceurs && alertesLanceurs.length > 0) {
    const domainesAlertes = [...new Set(alertesLanceurs.map(a => a.domaine).filter(d => getDomaineInfo(d)))] as DomaineCode[]
    return {
      type: 'inopine',
      raison: `${alertesLanceurs.length} alerte(s) de lanceur(s) d'alerte à investiguer` + evidence,
      priorite: 'moyenne',
      delaiRecommandation: ajusterDelai(30),
      domainesCibles: domainesAlertes.length > 0 ? domainesAlertes : domainesApplicables(),
      typesChecklist: ajusterChecklists(['standard']),
      suggestionsMaintien: genererSuggestionsMaintien({ ecartsActifs, evenementsSecurite, profilRisque: profil, domainesDerniereInspection, alertesLanceurs }),
    };
  }

  // Cas par défaut : périodique de routine — application de l'override HMM
  let finalPriorite = 'moyenne' as 'basse' | 'moyenne' | 'haute' | 'critique'
  let finalDelai = ajusterDelai(90)
  let finalRaison = 'Surveillance périodique de routine'

  if (hmmState === 'critical') {
    finalPriorite = 'critique'
    finalDelai = ajusterDelai(7)
    finalRaison = '[HMM] État critique détecté — ' + finalRaison
  } else if (hmmState === 'degrading') {
    finalPriorite = 'haute'
    finalDelai = ajusterDelai(30)
    finalRaison = '[HMM] Transition détectée — ' + finalRaison
  }

  return {
    type: 'periodique',
    raison: finalRaison + (hmmState === 'critical' || hmmState === 'degrading' ? evidenceSansHmm : evidence),
    priorite: finalPriorite,
    delaiRecommandation: finalDelai,
    domainesCibles: domainesApplicables(),
    typesChecklist: ajusterChecklists(['standard']),
    suggestionsMaintien: genererSuggestionsMaintien({ ecartsActifs, evenementsSecurite, profilRisque: profil, domainesDerniereInspection, alertesLanceurs }),
  };
}

// Compatibilité : wrapper vers la nouvelle fonction
export function determineChecklistType(
  profil: ProfilRisque,
  urgents: EcartUrgent[],
  degradations: DomainDegradation[],
  typePlanning: string,
  ecartsActifs?: Ecart[]
): DecisionChecklist {
  const decision = determineTypeSurveillanceContinue(profil, urgents, degradations, ecartsActifs);

  // Le type de mission explicite (s'il est spécifique) écrase la recommandation
  // du profil. Règles centralisées dans le moteur unique de décision.
  const typesImposes = typesChecklistImposesParMission(typePlanning);
  const typesChecklist = normaliserTypesChecklist(
    typesImposes ?? decision.typesChecklist
  );
  const { mode } = modeChecklistDepuisTypes(typesChecklist);
  const type: DecisionChecklist['type'] =
    mode === 'mixte'
      ? 'mixte'
      : mode === 'suivi'
        ? 'suivi_ecarts'
        : mode === 'pac'
          ? 'pac'
          : 'standard';

  return {
    type,
    raison: decision.raison,
    priorite: decision.priorite,
    delaiRecommandation: decision.delaiRecommandation,
    domainesCibles: decision.domainesCibles,
    typesChecklist,
  };
}

export function needsFullDomainAudit(
  profil: ProfilRisque,
  degradations: DomainDegradation[],
  nbEcartsCritiques: number
): { necessaire: boolean; domaine: string; raison: string } {
  if (profil.score_global < 30) {
    return { necessaire: true, domaine: 'global', raison: 'Score critique - audit complet requis' };
  }
  
  if (nbEcartsCritiques > 2) {
    return { necessaire: true, domaine: 'Écarts', raison: `${nbEcartsCritiques} écarts critiques actifs` };
  }
  
  const degradationMax = degradations[0];
  if (degradationMax && degradationMax.degradation > 20) {
    return { 
      necessaire: true, 
      domaine: degradationMax.domaine, 
      raison: `Dégradation de ${degradationMax.degradation} points sur ${degradationMax.domaine}` 
    };
  }
  
  return { necessaire: false, domaine: '', raison: '' };
}

export function calculateGlobalPriority(profil: ProfilRisque): 'critique' | 'haute' | 'moyenne' | 'basse' {
  if (profil.score_global < 30) return 'critique';
  if (profil.score_global < 50) return 'haute';
  if (profil.score_global < 70) return 'moyenne';
  return 'basse';
}

export function calculateRecommendedDelay(profil: ProfilRisque, type: 'programmee' | 'suivi_ecarts' | 'mise_oeuvre_pac' | 'audit_complet'): number {
  if (type === 'audit_complet') return 7;
  if (type === 'suivi_ecarts') return 14;
  if (type === 'mise_oeuvre_pac') return 30;
  
  if (profil.score_global < 30) return 7;
  if (profil.score_global < 50) return 45;
  if (profil.score_global < 70) return 90;
  return 180;
}

// ============================================================
// NOUVELLES FONCTIONS POUR EXEMPTIONS (AJOUT)
// ============================================================

/**
 * Détecte les mesures d'atténuation en retard
 */
export function detecterMesuresEnRetard(
  exemptions: ExemptionActive[]
): MesureAtténuationAlerte[] {
  const maintenant = new Date();
  const alertes: MesureAtténuationAlerte[] = [];
  
  for (const exemption of exemptions) {
    for (const mesure of exemption.mesures) {
      if (mesure.statut === 'en_retard' || mesure.statut === 'a_venir') {
        const dateFin = new Date(mesure.dateFinPrevue);
        const joursRetard = Math.ceil((maintenant.getTime() - dateFin.getTime()) / (1000 * 60 * 60 * 24));
        
        if (joursRetard > 0) {
          let priorite: 'haute' | 'moyenne' | 'basse' = 'moyenne';
          if (joursRetard > 30) priorite = 'haute';
          else if (joursRetard > 15) priorite = 'moyenne';
          else priorite = 'basse';
          
          alertes.push({
            mesureId: mesure.id,
            exemptionId: exemption.id,
            exemptionReference: exemption.reference,
            description: `Mesure d'atténuation en retard de ${joursRetard} jours`,
            responsable: 'À vérifier',
            dateFinPrevue: mesure.dateFinPrevue,
            joursRetard,
            priorite,
          });
        }
      }
    }
  }
  
  return alertes.sort((a, b) => b.joursRetard - a.joursRetard);
}

/**
 * Vérifie si des inspections doivent être déclenchées à cause des mesures en retard
 */
export function verifierInspectionsPourExemptions(
  exemptions: ExemptionActive[],
  surveillancesExistantes: Array<{ type: string; objectifs?: string; statut: string; date_debut: string }>
): InspectionRecommandation[] {
  const recommandations: InspectionRecommandation[] = [];
  const maintenant = new Date();
  
  for (const exemption of exemptions) {
    for (const mesure of exemption.mesures) {
      if (mesure.statut === 'en_retard') {
        const dateFin = new Date(mesure.dateFinPrevue);
        const joursRetard = Math.ceil((maintenant.getTime() - dateFin.getTime()) / (1000 * 60 * 60 * 24));
        
        // Vérifier si une inspection est déjà programmée pour cette mesure
        const inspectionExistante = surveillancesExistantes.some(s => 
          (s.type === 'mise_oeuvre_pac' || s.type === 'suivi_ecarts') &&
          s.objectifs?.includes(mesure.id) &&
          s.statut !== 'terminee'
        );
        
        if (!inspectionExistante && joursRetard > 0) {
          let priorite: 'haute' | 'moyenne' | 'basse' = 'moyenne';
          let delaiSuggererJours = 30;
          
          if (joursRetard > 30) {
            priorite = 'haute';
            delaiSuggererJours = 7;
          } else if (joursRetard > 15) {
            priorite = 'haute';
            delaiSuggererJours = 14;
          } else {
            priorite = 'moyenne';
            delaiSuggererJours = 30;
          }
          
          recommandations.push({
            doitDeclencher: true,
            type: 'mise_oeuvre_pac',
            exemptionId: exemption.id,
            mesureId: mesure.id,
            message: `Mesure d'atténuation en retard pour l'exemption ${exemption.reference} (${joursRetard} jours)`,
            priorite,
            delaiSuggererJours,
          });
        }
      }
    }
  }
  
  return recommandations;
}

/**
 * Calcule l'impact des exemptions sur le score C3
 */
export function calculerImpactExemptionsSurC3(
  c3Brut: number,
  exemptions: ExemptionActive[]
): { c3Ajuste: number; bonusTotal: number; malusTotal: number; details: { exemptionId: string; bonus: number; malus: number }[] } {
  let bonusTotal = 0;
  let malusTotal = 0;
  const details: { exemptionId: string; bonus: number; malus: number }[] = [];
  
  for (const exemption of exemptions) {
    // Bonus selon nombre de domaines concernés (max 20 pts)
    const bonus = Math.min(20, exemption.domainesConcerne.length * 5);
    
    // Malus selon mesures en retard (max 15 pts)
    const mesuresEnRetard = exemption.mesures.filter(m => m.statut === 'en_retard').length;
    const malus = Math.min(15, mesuresEnRetard * 5);
    
    bonusTotal += bonus;
    malusTotal += malus;
    
    details.push({
      exemptionId: exemption.id,
      bonus,
      malus,
    });
  }
  
  const c3Ajuste = Math.min(100, Math.max(0, c3Brut + bonusTotal - malusTotal));
  
  return {
    c3Ajuste,
    bonusTotal,
    malusTotal,
    details,
  };
}

/**
 * Détermine si une surveillance mixte est nécessaire
 */
export function necessiteSurveillanceMixte(
  profil: ProfilRisque,
  exemptionsActives: ExemptionActive[],
  ecartsActifs: Ecart[]
): { necessaire: boolean; raison: string; priorite: 'haute' | 'moyenne' | 'basse' } {
  const aDesMesuresEnRetard = exemptionsActives.some(e => 
    e.mesures.some(m => m.statut === 'en_retard')
  );
  
  const aDesEcartsCritiques = ecartsActifs.some(e => e.niveau_risque === 'critique');
  
  if (aDesMesuresEnRetard && aDesEcartsCritiques) {
    return {
      necessaire: true,
      raison: 'Mesures d\'atténuation en retard + écarts critiques actifs',
      priorite: 'haute',
    };
  }
  
  if (aDesMesuresEnRetard) {
    return {
      necessaire: true,
      raison: `${exemptionsActives.filter(e => e.mesures.some(m => m.statut === 'en_retard')).length} exemption(s) avec mesures en retard`,
      priorite: 'haute',
    };
  }
  
  if (exemptionsActives.length > 0 && profil.tendance === 'baisse') {
    return {
      necessaire: true,
      raison: 'Exemptions actives + tendance à la dégradation',
      priorite: 'moyenne',
    };
  }
  
  if (exemptionsActives.length > 0 && profil.c4 < 50) {
    return {
      necessaire: true,
      raison: 'Exemptions actives + charge critique élevée',
      priorite: 'moyenne',
    };
  }
  
  return {
    necessaire: false,
    raison: '',
    priorite: 'basse',
  };
}

/**
 * Génère les items de checklist pour les mesures d'atténuation
 */
export function genererItemsPourMesures(
  exemptions: ExemptionActive[]
): Array<{
  id: string;
  type: 'mesure_atténuation';
  exemptionId: string;
  exemptionReference: string;
  description: string;
  responsable: string;
  date_prevue: string;
  statut_origine: string;
  efficacite_suggeree: number;
  impact_c3_suggere: number;
  justification: string;
}> {
  const items: Array<{
    id: string;
    type: 'mesure_atténuation';
    exemptionId: string;
    exemptionReference: string;
    description: string;
    responsable: string;
    date_prevue: string;
    statut_origine: string;
    efficacite_suggeree: number;
    impact_c3_suggere: number;
    justification: string;
  }> = [];
  
  for (const exemption of exemptions) {
    for (let i = 0; i < exemption.mesures.length; i++) {
      const mesure = exemption.mesures[i];
      if (mesure.statut !== 'realisee') {
        // Suggestion d'efficacité basée sur le type d'exemption
        let efficaciteSuggeree = 70;
        let impactC3Suggere = 20;
        let justification = 'Mesure corrective standard - impact estimé modéré';
        
        if (exemption.domainesConcerne.includes('PHY') || exemption.domainesConcerne.includes('OPS')) {
          efficaciteSuggeree = 85;
          impactC3Suggere = 25;
          justification = 'Mesure sur domaine critique (PHY/OPS) - impact élevé sur la conformité technique';
        } else if (exemption.domainesConcerne.includes('SGS')) {
          efficaciteSuggeree = 75;
          impactC3Suggere = 15;
          justification = 'Mesure sur système de gestion - impact modéré sur la maturité';
        } else if (exemption.domainesConcerne.includes('SLI')) {
          efficaciteSuggeree = 80;
          impactC3Suggere = 20;
          justification = 'Mesure sur sauvetage et lutte incendie - impact important sur la sécurité';
        }
        
        // Ajustement selon le statut
        if (mesure.statut === 'en_retard') {
          efficaciteSuggeree = Math.max(40, efficaciteSuggeree - 20);
          justification += ' - Attention : mesure en retard';
        }
        
        items.push({
          id: `mesure-${exemption.id}-${i}`,
          type: 'mesure_atténuation',
          exemptionId: exemption.id,
          exemptionReference: exemption.reference,
          description: `Mesure d'atténuation ${i + 1} : ${exemption.reference}`,
          responsable: 'À vérifier sur site',
          date_prevue: mesure.dateFinPrevue,
          statut_origine: mesure.statut,
          efficacite_suggeree: efficaciteSuggeree,
          impact_c3_suggere: impactC3Suggere,
          justification,
        });
      }
    }
  }
  
  return items;
}

// ============================================================
// EXPORT FINAL (conservé + ajouts)
// ============================================================

export const riskEngine = {
  detectUrgentEcards: detectUrgentEcards,
  detectDomainDegradations: detectDomainDegradations,
  determineChecklistType: determineChecklistType,
  determineTypeSurveillanceContinue,
  needsFullDomainAudit: needsFullDomainAudit,
  calculateGlobalPriority: calculateGlobalPriority,
  calculateRecommendedDelay: calculateRecommendedDelay,
  detecterMesuresEnRetard,
  verifierInspectionsPourExemptions,
  calculerImpactExemptionsSurC3,
  necessiteSurveillanceMixte,
  genererItemsPourMesures,
  computeEcartUrgency,
  getEcartTriggers,
};

// ============================================================
// NOUVELLES FONCTIONS — DÉCLENCHEMENT PAC/ÉCARTS
// ============================================================

// Délègue à la référence unique dans lib/risque/oaciReference.ts
import { OACI_URGENCY_MAP as _OACI_MAP } from './risque/oaciReference'
export const OACI_URGENCY_MAP = _OACI_MAP

function getCelluleOACI(ecart: Ecart): string {
  if (ecart.cellule_risque_oaci) return ecart.cellule_risque_oaci;
  if (ecart.probabilite_risque && ecart.gravite_risque) return `${ecart.probabilite_risque}${ecart.gravite_risque}`;
  // Fallback: mappe le niveau de risque déclaré par l'inspecteur vers une cellule OACI
  const niveauToCell: Record<string, string> = { critique: '4A', eleve: '3B', moyen: '2C', faible: '1D', tres_faible: '1E' };
  return niveauToCell[ecart.niveau_risque] || '2C';
}

export function computeEcartUrgency(ecart: Ecart, c2Score?: number): {
  urgence: 'critique' | 'haute' | 'moyenne' | 'basse';
  delaiDepasse: boolean;
  joursRetard: number;
  joursAvantEcheance: number;
  celluleOACI: string;
  badgeLabel: string;
} {
  const maintenant = new Date();
  const cellule = getCelluleOACI(ecart);
  const oaciInfo = OACI_URGENCY_MAP[cellule] || { label: 'Non classifié', delaiJours: 30, urgence: 'moyenne' as const };

  const delaiDate = new Date(ecart.delai_pac || ecart.delai_regularisation);
  const joursAvantEcheance = Math.ceil((delaiDate.getTime() - maintenant.getTime()) / (1000 * 60 * 60 * 24));
  const delaiDepasse = joursAvantEcheance < 0;
  const joursRetard = delaiDepasse ? Math.abs(joursAvantEcheance) : 0;

  let urgence = oaciInfo.urgence;

  if (ecart.statut === 'pac_attendu' && delaiDepasse) {
    const seuilRetard = cellule.startsWith('5') || cellule.startsWith('4') ? 1 : cellule.startsWith('3') ? 3 : 7;
    if (joursRetard >= seuilRetard) urgence = 'critique';
    else if (joursRetard >= 1) urgence = 'haute';
  }

  if (ecart.statut === 'pac_accepte' || ecart.statut === 'preuves_soumises') {
    urgence = urgence === 'critique' ? 'haute' : urgence === 'haute' ? 'moyenne' : urgence;
  }

  if (ecart.niveau_risque === 'critique' && urgence !== 'critique') {
    urgence = urgence === 'basse' || urgence === 'moyenne' ? 'haute' : urgence;
  }

  if (c2Score !== undefined && c2Score < 45 && ecart.statut === 'pac_accepte') {
    urgence = urgence === 'basse' ? 'moyenne' : urgence;
  }

  let badgeLabel = '';
  if (urgence === 'critique') badgeLabel = delaiDepasse ? `⚠️ RETARD ${joursRetard}j` : 'URGENT';
  else if (urgence === 'haute') badgeLabel = delaiDepasse ? `RETARD ${joursRetard}j` : 'À suivre';
  else if (urgence === 'moyenne') badgeLabel = delaiDepasse ? `${joursRetard}j retard` : `${joursAvantEcheance}j restants`;
  else badgeLabel = `${joursAvantEcheance}j`;

  return { urgence, delaiDepasse, joursRetard, joursAvantEcheance, celluleOACI: cellule, badgeLabel };
}

export function getEcartTriggers(
  ecarts: Ecart[],
  profil?: ProfilRisque,
  feedbacks?: SuggestionFeedback[],
): EcartTrigger[] {
  const now = new Date();
  const c2 = profil?.c2;

  return ecarts
    .filter(e => e.statut !== 'cloture')
    .map(ecart => {
      const urgency = computeEcartUrgency(ecart, c2);
      const { urgence, delaiDepasse, joursRetard, joursAvantEcheance, celluleOACI, badgeLabel } = urgency;

      let typeSurveillanceSuggere: EcartTrigger['typeSurveillanceSuggere'] = 'suivi_ecarts';
      let justification = '';
      let predictionResultat: EcartTrigger['predictionResultat'] = 'NV';
      let predictionConfiance = 50;

      if (ecart.statut === 'pac_attendu' && delaiDepasse) {
        typeSurveillanceSuggere = 'suivi_ecarts';
        justification = `PAC non soumis — délai dépassé de ${joursRetard}j (cellule ${celluleOACI})`;
        predictionResultat = 'NS';
        predictionConfiance = Math.min(95, Math.round(50 + Math.sqrt(joursRetard) * 8 + (c2 ? (100 - c2) / 5 : 0)));
      } else if (ecart.statut === 'pac_attendu') {
        typeSurveillanceSuggere = 'suivi_ecarts';
        justification = `PAC attendu — échéance dans ${joursAvantEcheance}j`;
        predictionConfiance = 30;
      } else if (ecart.statut === 'pac_soumis') {
        const estEnRetardInsp = ecart.evaluation_pac?.deadline && new Date(ecart.evaluation_pac.deadline) < new Date()
        typeSurveillanceSuggere = 'suivi_ecarts';
        justification = estEnRetardInsp
          ? `PAC soumis — EN ATTENTE INSPECTEUR (délai dépassé le ${new Date(ecart.evaluation_pac!.deadline!).toLocaleDateString('fr-FR')})`
          : 'PAC soumis — en attente d\'évaluation par l\'inspecteur';
        predictionResultat = 'NV';
        predictionConfiance = 50;
      } else if (ecart.statut === 'pac_refuse') {
        typeSurveillanceSuggere = 'suivi_ecarts';
        justification = 'PAC refusé — nouvelle soumission requise';
        predictionResultat = 'NS';
        predictionConfiance = 75;
      } else if (ecart.statut === 'pac_accepte') {
        typeSurveillanceSuggere = 'mise_oeuvre_pac';
        justification = 'PAC accepté — surveillance de vérification recommandée';
        if (ecart.pac) {
          const actionsTotal = ecart.pac.actions?.length || 0;
          const fichiersCount = ecart.pac.fichiers?.length || 0;
          if (fichiersCount === 0 && actionsTotal > 0) {
            predictionResultat = 'NS';
            predictionConfiance = c2 && c2 < 45 ? 70 : 55;
            justification += ' — aucune preuve soumise';
          } else if (fichiersCount > 0) {
            predictionResultat = c2 && c2 > 70 ? 'SA' : 'NV';
            predictionConfiance = c2 && c2 > 70 ? 70 : 50;
            justification += ` — ${fichiersCount} preuve(s) soumise(s)`;
          }
        }
      } else if (ecart.statut === 'preuves_soumises') {
        const estEnRetardInsp = ecart.validation_preuves?.deadline && new Date(ecart.validation_preuves.deadline) < new Date()
        typeSurveillanceSuggere = 'mise_oeuvre_pac';
        justification = estEnRetardInsp
          ? `Preuves soumises — EN ATTENTE INSPECTEUR (délai dépassé le ${new Date(ecart.validation_preuves!.deadline!).toLocaleDateString('fr-FR')})`
          : 'Preuves soumises — évaluation en cours';
        predictionResultat = c2 && c2 > 70 ? 'SA' : 'NV';
        predictionConfiance = c2 && c2 > 70 ? 70 : 50;
      } else if (ecart.statut === 'preuves_evaluees') {
        typeSurveillanceSuggere = 'mise_oeuvre_pac';
        justification = 'Preuves évaluées — clôture imminente';
        predictionResultat = 'SA';
        predictionConfiance = 90;
      } else if (ecart.statut === 'ouvert') {
        typeSurveillanceSuggere = 'suivi_ecarts';
        justification = `Écart ouvert — en attente de plan d'action`;
        predictionResultat = delaiDepasse ? 'NS' : 'NV';
        predictionConfiance = delaiDepasse ? Math.min(95, 70 + joursRetard * 2) : 40;
      }

      if (urgence === 'critique') {
        predictionConfiance = Math.max(predictionConfiance, 80);
      }

      const ruleType = typeSurveillanceSuggere as SurveillanceType;
      const ruleConfiance = predictionConfiance;
      const mlEnsemble = suggestionMLAgent.ensemblePredict(
        ecart, profil, ecarts, feedbacks,
        ruleType, ruleConfiance,
      );

      if (mlEnsemble.source === 'ensemble' || mlEnsemble.source === 'ml') {
        typeSurveillanceSuggere = mlEnsemble.type as EcartTrigger['typeSurveillanceSuggere'];
        predictionConfiance = mlEnsemble.confiance;
        justification += `\n🤖 ML: ${mlEnsemble.recommandation}`;
      }

      // Frontière dure verrouillée : l'acceptation du PAC décide suivi ↔
      // mise en œuvre. Le ML module confiance/justification et peut
      // escalader vers audit_complet — jamais franchir cette frontière.
      const frontierePAC = releveChecklistPAC(ecart);
      if (frontierePAC && typeSurveillanceSuggere === 'suivi_ecarts') {
        typeSurveillanceSuggere = 'mise_oeuvre_pac';
        justification += ' — ramené à la mise en œuvre PAC (PAC accepté, règle verrouillée)';
      } else if (!frontierePAC && typeSurveillanceSuggere === 'mise_oeuvre_pac') {
        typeSurveillanceSuggere = 'suivi_ecarts';
        justification += ' — ramené au suivi des écarts (aucun PAC accepté, règle verrouillée)';
      }

      // Détection d'anomalies (RF Isolation Forest)
      try {
        if (anomalyDetector && ecart.cellule_risque_oaci) {
          const features = [
            ecart.niveau_risque === 'critique' ? 4 : ecart.niveau_risque === 'eleve' ? 3 : ecart.niveau_risque === 'moyen' ? 2 : 1,
            parseInt(ecart.cellule_risque_oaci?.charAt(0) || '3'),
            profil?.score_global || 50,
            profil?.c2 || 50,
          ]
          const anomalyResult = anomalyDetector.detectAnomaly(features)
          if (anomalyResult.isAnomaly) {
            justification += `\n🔍 Anomalie détectée (score: ${Math.round(anomalyResult.score * 100)}%) — pattern suspect identifié par le modèle d'isolation`
            if (predictionConfiance < 70) predictionConfiance = Math.max(predictionConfiance, 70)
          }
        }
      } catch { console.warn('[getEcartTriggers] anomalyDetector indisponible') }

      return {
        ecart,
        urgence,
        celluleOACI,
        delaiDepasse,
        joursRetard,
        joursAvantEcheance,
        typeSurveillanceSuggere,
        justification,
        badgeLabel,
        predictionResultat,
        predictionConfiance: Math.round(predictionConfiance),
        mlPrediction: mlEnsemble,
      };
    })
    .sort((a, b) => {
      const order: Record<string, number> = { critique: 0, haute: 1, moyenne: 2, basse: 3 };
      return (order[a.urgence] ?? 4) - (order[b.urgence] ?? 4) || a.joursRetard - b.joursRetard;
    });
}
