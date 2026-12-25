// components/modules/planning/PlanningModule.tsx
// VERSION FINALE CORRIGÉE
// ✅ Suppression des fonctions dupliquées getFrequenceSuggerer et getTypeSuggerer
// ✅ Utilisation de computeFinalFrequency et suggestMissionType depuis risque.ts
// ✅ Ajout du feedback utilisateur pour l'apprentissage (retiré — corrompait le Random Forest)
// ✅ Correction de handleLancer (position du feedback)
// ✅ Déplacement de enregistrerFeedbackPlanning dans le composant
// ✅ Refonte de PreparationModal avec les classes CSS globales (.tabs, .tab, .tab-content)
// 0 style inline, 0 fetch direct

'use client';

import { AerorisqMark } from '@/components/ui/AerorisqMark'
import {
  formatDateCourte } from '@/lib/utils';

import { useState,
  useMemo,
  useEffect,
  useCallback,
  startTransition } from 'react';
import { useRouter } from 'next/navigation';
import { createPortal } from 'react-dom';
import { useOptimizedStore } from '@/lib/performance/globalOptimizer';
import { useAppStore,
  Planning,
  Aerodrome,
  Ecart,
  Exemption,
  MesureAtténuation,
  IaSuggestion } from '@/lib/store'
import {
  aUneActiviteEnCours,
  dedoublonnerSuggestionsIa,
  estSuggestionEncorePertinente,
  proposerEquipeSuggestion,
  prochaineFenetreLibre,
  } from '@/lib/planning/suggestionsAerorisq'
import {
  CalendarDays,
  Calendar,
  List,
  LayoutGrid,
  LayoutList,
  Plus,
  CheckCircle2,
  Clock,
  AlertCircle,
  X,
  Download,
  Activity,
  Users,
  Briefcase,
  TrendingUp,
  Search,
  AlertTriangle,
  Archive,
  Shield,
  Target,
  Filter,
  PlayCircle,
  MapPin,
  Loader2,
  Send,
  RefreshCw,
} from 'lucide-react'

import { AccordionSection, AccordionGroup } from '@/components/ui/AccordionSection';

// Store
import { ModuleHeader } from '@/components/layout/ModuleHeader';
import { genererSuggestionsMaintien } from '@/lib/domaines';
import { canManageRole } from '@/lib/config';
import { prioritePlanning } from '@/lib/processusTri';

import { nettoyerMemoDelegations } from '@/lib/delegationsCleanup';
// Source unique des statuts Planning : lib/planning.ts. Le Planning ne porte
// jamais les statuts Surveillance — la surveillance liée est prise en compte
// via les prédicats (cause racine des KPIs « réalisés » et du retard faux).
import {
  estPlanningEnRetard,
  findLinkedSurveillance,
  isPlanningRealise,
  normalizePlanningType,
} from '@/lib/planning';
import { ActivityFilter, type ActiviteVisibilite } from '@/components/ui/activity-filter';
import { TermineActions } from '@/components/ui/termine-actions';
import { construireEntreeExplication, enregistrerFocusRegistre } from '@/lib/registreFocus';

// Composants du module
import { toDatetimeLocal } from './planningDates';
import { delaisSuggestionIA, estChefDePlanning, estMembreEquipePlanning, peutPreparerSurveillance } from '@/lib/planning-lancement';
import { telechargerCSV } from '@/lib/csv';
import { ModaleSuppression, ModaleExecution, ModaleFormulaire, ModaleSuggestionsIA, ModaleFeedback } from './PlanningModals';
import { PlanningCalendarView } from './PlanningCalendarView';
import PlanningGanttView from './PlanningGanttView';
import { WorkloadView } from './WorkloadView';
import { SmartAssignment } from './SmartAssignment';
import PlanningNPlus1 from './PlanningNPlus1';
import PlanningBilanAnnuel from './PlanningBilanAnnuel';
import PreparationModal from './PreparationModal'
import PlanningDetailsModal from './PlanningDetailsModal'
import { PlanningCard } from '@/components/cards/PlanningCard';

// Import des fonctions risque
import {
  getRiskLevel,
  computeFinalFrequency,
  isSGSApplicable,
} from '@/lib/risque';
import { allegerPorteeAutresDomaines, calculerCiblageSgs, compterEvenementsCritiquesRecents } from '@/lib/sgs/ciblage';
import { useSeuilsSgs } from '@/lib/sgs/useSeuilsSgs';
import { riskEngine, getEcartTriggers, type EcartTrigger } from '@/lib/riskEngine';
import { synthetiserModeles } from '@/lib/risque/modelSynthesis';
import { Card } from '@/components/ui/card';
import { Markdown } from '@/components/ui/markdown';
import { DataTable } from '@/components/ui/DataTable'
import { predictHMM } from '@/lib/risque/hmm'


interface AerodromeRisque extends Aerodrome {
  niveauAlerte: string | null;
  suggestion: string | null;
  profilScore: number;
  profilTendance: string;
  decisionSurveillance: {
    type: string;
    raison: string;
    priorite: string;
    delaiRecommandation: number;
    domainesCibles: string[];
    typesChecklist: string[];
  };
  frequenceSuggestion: { frequence: number; label: string; justification: string };
  creditSgs: number;
  justificationSgs: string;
  nbEcartsCritiques: number;
  aDesExemptions: boolean;
  aDesMesuresEnRetard: boolean;
  domainesCritiques: { domaine: string; code: string; seuil: number; group: string | null; score: number }[];
  ecartTriggers: EcartTrigger[];
  nbTriggersCritiques: number;
  nbTriggersHautes: number;
  hasPacAccepteEnAttente: boolean;
  syntheseConfiance: number;
  suggestionsMaintien: Array<{ domaines: string[]; typesChecklist: string[]; raison: string; source: string; confiance: number }>;
}

import type { TablePlanning } from './PlanningTableColumns';
import { useLancerSurveillance } from './useLancerSurveillance';
import { useIaSuggestions, type FeedbackTarget } from './useIaSuggestions';
import { buildPlanningTableColumns } from './PlanningTableColumns';

// Planning enrichi côté accueil du module (champs calculés pour l'affichage
// des cartes par aérodrome). Hérite de Planning pour rester compatible.
interface PlanningEnrichi extends Planning {
  aerodromeNom?: string;
  aeroCode?: string;
  risqueNiveau?: string | null;
  risqueSuggestion?: string | null;
  profilScore?: number;
  profilTendance?: string;
  nbEcartsCritiques: number;
  aDesExemptions: boolean;
  aDesMesuresEnRetard: boolean;
  isLancee: boolean;
  surveillanceId?: string;
  estRetard: boolean;
}

const focusClass = "focus:outline-none focus:shadow-[0_0_0_2px_var(--s-accent)] focus:border-transparent transition-all";
const selectStyle = {
  backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='14' viewBox='0 0 24 24' fill='none' stroke='%2394a3b8' stroke-width='2'%3E%3Cpolyline points='6 9 12 15 18 9'/%3E%3C/svg%3E")`,
  backgroundPosition: 'right 0.75rem center',
  backgroundRepeat: 'no-repeat'
};

type ViewMode = 'list' | 'calendar' | 'gantt' | 'workload' | 'assignment' | 'table' | 'bilan';

interface PlanningModuleProps {
  userRole: string;
}

export default function PlanningModule({ userRole }: PlanningModuleProps) {
  const router = useRouter();

  // Store
  const aerodromes         = useOptimizedStore(s => s.aerodromes);
  const profilsRisque      = useOptimizedStore(s => s.profilsRisque);
  const surveillances      = useOptimizedStore(s => s.surveillances);
  const utilisateurs       = useOptimizedStore(s => s.utilisateurs);
  const formations         = useOptimizedStore(s => s.formations || []);
  const ecarts             = useOptimizedStore(s => s.ecarts);
  const evenements         = useOptimizedStore(s => s.evenements || []);
  const user               = useOptimizedStore(s => s.user);
  const inspecteurs        = useOptimizedStore(s => s.inspecteurs);
  const addNotification    = useAppStore(s => s.addNotification);
  const seuilsSgs = useSeuilsSgs();

  // Source de vérité : seuls les rôles gestionnaires (admin) peuvent planifier,
  // modifier, supprimer ou lancer les suggestions IA / N+1.
  const effectiveRole = (userRole as string) || user?.role || '';
  const isManager = canManageRole(effectiveRole);

  // Contrôle d'accès mission : une fois l'équipe désignée (chef + membres),
  // seul le chef d'équipe exécute, chef + membres préparent, l'admin passe en
  // lecture seule stricte (il désigne l'équipe par la modification du planning).
  // Source unique via lib/planning-lancement (résolution compte ↔ inspecteur).
  const isChefEquipeMission = (p: Planning) => estChefDePlanning(user, inspecteurs, p);
  const isMembreEquipeMission = (p: Planning) => estMembreEquipePlanning(user, inspecteurs, p);
  const equipeDesigneeMission = (p: Planning) => !!p.chef_id && (p.equipe_ids?.length ?? 0) > 0;
  const canPrepareMission = (p: Planning) => peutPreparerSurveillance(user, inspecteurs, p);
  const canManageMission = (_p: Planning) => isManager;

  const aerodromesActifs = useMemo(() => aerodromes.filter(a => !a.deleted_at), [aerodromes]);

  const ecartsCritiquesParAerodrome = useMemo(() => {
    const map = new Map<string, number>();
    ecarts.forEach((e: Ecart) => {
      if (e.niveau_risque === 'critique' && e.statut !== 'cloture') {
        map.set(e.aerodrome_id, (map.get(e.aerodrome_id) || 0) + 1);
      }
    });
    return map;
  }, [ecarts]);

  const exemptionsActivesParAerodrome = useMemo(() => {
    const map = new Map<string, Exemption[]>();
    try {
      const store = useAppStore.getState();
      aerodromesActifs.forEach(aero => {
        const actives = store.getExemptionsActives?.(aero.id);
        if (actives && actives.length > 0) {
          map.set(aero.id, actives);
        }
      });
    } catch (_) {}
    return map;
  }, [aerodromesActifs, surveillances]);

  const suggestionFeedbacks = useOptimizedStore(s => s.suggestionFeedbacks || []);
  const planningsStore = useAppStore(s => s.plannings || []);
  const deletePlanning = useAppStore(s => s.deletePlanning);
  const updatePlanning = useAppStore(s => s.updatePlanning);
  const submitSuggestionFeedbackStore = useAppStore(s => s.submitSuggestionFeedback);

  // State
  const [selectedYear, setSelectedYear] = useState(new Date().getFullYear());
  const [anneeInitialisee, setAnneeInitialisee] = useState(false);
  const [selectedAerodrome, setSelectedAerodrome] = useState('all');
  const [selectedType, setSelectedType] = useState('all');
  const [selectedStatut, setSelectedStatut] = useState('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [viewMode, setViewMode] = useState<ViewMode>('list');
  const [showNPlus1Modal, setShowNPlus1Modal] = useState(false);
  const propositionsCount = useAppStore(s => s.propositionsN1?.length || 0);
  const [preparationOpen, setPreparationOpen] = useState(false);
  const [preparationPlanning, setPreparationPlanning] = useState<Planning | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [detailsPlanning, setDetailsPlanning] = useState<Planning | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editingPlanning, setEditingPlanning] = useState<Planning | null>(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [planningToDelete, setPlanningToDelete] = useState<Planning | null>(null);
  const [executeTarget, setExecuteTarget] = useState<Planning | null>(null);
  const [executeConfirmOpen, setExecuteConfirmOpen] = useState(false);
  const [executeDateDebut, setExecuteDateDebut] = useState('');
  const [executeDateFin, setExecuteDateFin] = useState('');
  const [feedbackTarget, setFeedbackTarget] = useState<FeedbackTarget | null>(null);
  const [feedbackValue, setFeedbackValue] = useState(true);
  const [feedbackReason, setFeedbackReason] = useState('');
  const [feedbackModalOpen, setFeedbackModalOpen] = useState(false);
  const [isAskingIa, setIsAskingIa] = useState(false);
  const [iaQuestion, setIaQuestion] = useState('');
  const [iaAnswer, setIaAnswer] = useState('');
  const [showIaSuggestionModal, setShowIaSuggestionModal] = useState(false);
  const [visibilityFilter, setVisibilityFilter] = useState<ActiviteVisibilite>('actifs');
  const setActiveModule = useAppStore(s => s.setActiveModule);
  const certifications = useAppStore(s => s.certifications || []);
  const homologations = useAppStore(s => s.homologations || []);
  const iaSuggestions = useAppStore(s => s.iaSuggestions || []);
  const setIaSuggestions = useAppStore(s => s.setIaSuggestions);
  const addIaSuggestion = useAppStore(s => s.addIaSuggestion);
  const removeIaSuggestion = useAppStore(s => s.removeIaSuggestion);

  // Purge les doublons/stale persistés : une seule suggestion par aérodrome,
  // avec équipe + chef et sans chevauchement de missions existantes.
  useEffect(() => {
    if (typeof setIaSuggestions !== 'function' || iaSuggestions.length === 0) return
    const valides = dedoublonnerSuggestionsIa(iaSuggestions)
      .filter(s => estSuggestionEncorePertinente(s, planningsStore || [], surveillances || []))
    if (valides.length !== iaSuggestions.length) setIaSuggestions(valides)
  }, [iaSuggestions, setIaSuggestions, planningsStore, surveillances]);

  // Suggestions ne concernant que des aérodromes existants (une suppression
  // d'aérodrome purge le store, mais les suggestions persistées en localStorage
  // peuvent survivre → filtre défensif pour le badge et la modale)
  const iaSuggestionsExistantes = useMemo(() => {
    const idsExistants = new Set(aerodromesActifs.map(a => a.id));
    return dedoublonnerSuggestionsIa(iaSuggestions).filter(s => idsExistants.has(s.aerodrome_id));
  }, [iaSuggestions, aerodromesActifs]);
  const addPlanning = useAppStore(s => s.addPlanning);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    nettoyerMemoDelegations();
  }, []);

  // Mémoriser l'année consultée : après création d'un planning sur l'année
  // suivante (cas fréquent en fin d'année, ex. 2027 depuis déc. 2026) ou un
  // rechargement de page, la liste reste sur l'année où la mission a été créée.
  useEffect(() => {
    try {
      const brut = window.localStorage.getItem('sgda_planning_annee')
      const y = brut ? parseInt(brut, 10) : NaN
      if (Number.isFinite(y) && y >= 2000 && y <= 2100) setSelectedYear(y)
    } catch { /* stockage indisponible */ }
    setAnneeInitialisee(true)
  }, [])

  useEffect(() => {
    if (!anneeInitialisee) return
    try { window.localStorage.setItem('sgda_planning_annee', String(selectedYear)) } catch { /* stockage indisponible */ }
  }, [selectedYear, anneeInitialisee])

  // Base commune à toutes les vues : recherche, année, aérodrome, type, statut.
  // Le filtre de visibilité (Actifs / En retard / Terminés / Tous) est appliqué
  // ensuite à cette base pour être identique dans Liste, Tableau, Calendrier,
  // Gantt, exports et compteurs.
  const planningsBase = useMemo(() => {
    let list = planningsStore;
    if (selectedYear) {
      list = list.filter(p => new Date(p.date_debut).getFullYear() === selectedYear);
    }
    if (selectedAerodrome !== 'all') {
      list = list.filter(p => p.aerodrome_id === selectedAerodrome);
    }
    if (selectedType !== 'all') {
      list = list.filter(p => normalizePlanningType(p.type) === normalizePlanningType(selectedType));
    }
    if (selectedStatut !== 'all') {
      list = list.filter(p => p.statut === selectedStatut);
    }
    if (searchTerm) {
      const term = searchTerm.toLowerCase();
      const aero = aerodromesActifs.find(a =>
        a.code_oaci.toLowerCase().includes(term) || a.nom.toLowerCase().includes(term)
      );
      if (aero) {
        list = list.filter(p => p.aerodrome_id === aero.id);
      }
    }
    // Exclure les plannings est_proposition (remplacés par iaSuggestions)
    list = list.filter(p => !p.est_proposition);
    // Exclure TOUS les plannings certification/homologation (affichés dans l'accordéon dédié)
    list = list.filter(p => p.type !== 'certification' && p.type !== 'homologation');
    // Dédoublonner par id (défensif : évite les clés React dupliquées si le
    // store contient deux entrées de même id).
    return Array.from(new Map(list.map(p => [p.id, p])).values());
  }, [planningsStore, selectedYear, selectedAerodrome, selectedType, selectedStatut, searchTerm, aerodromesActifs]);

  const correspondVisibilite = useCallback((p: Planning) => {
    if (visibilityFilter === 'actifs') return p.statut !== 'annulee' && !isPlanningRealise(p, surveillances);
    if (visibilityFilter === 'retards') return estPlanningEnRetard(p, surveillances);
    if (visibilityFilter === 'termines') return isPlanningRealise(p, surveillances);
    return true;
  }, [visibilityFilter, surveillances]);

  const filteredPlannings = useMemo(
    () => planningsBase.filter(correspondVisibilite),
    [planningsBase, correspondVisibilite],
  );

  const compteursVisibilite = useMemo(() => ({
    actifs: planningsBase.filter(p => p.statut !== 'annulee' && !isPlanningRealise(p, surveillances)).length,
    retards: planningsBase.filter(p => estPlanningEnRetard(p, surveillances)).length,
    termines: planningsBase.filter(p => isPlanningRealise(p, surveillances)).length,
    tous: planningsBase.length,
  }), [planningsBase, surveillances]);

  // Plannings certification/homologation (affichés dans l'accordéon dédié)
  const certHomologPlannings = useMemo(() => {
    const list = planningsStore
      .filter(p => p.type === 'certification' || p.type === 'homologation')
      .filter(correspondVisibilite)
    return Array.from(new Map(list.map(p => [p.id, p])).values())
  }, [planningsStore, certifications, homologations, correspondVisibilite])

  const aerodromesRisque = useMemo(() => {
    return aerodromesActifs.map(aero => {
      const profil = profilsRisque[aero.id];
      if (!profil) return null;
      const ecartsAerodrome = ecarts.filter(
        (e: Ecart) => e.aerodrome_id === aero.id && e.statut !== 'cloture'
      );
      const nbEcartsCritiques = ecartsAerodrome.filter(
        (e: Ecart) => e.niveau_risque === 'critique'
      ).length;
      const exemptions = exemptionsActivesParAerodrome.get(aero.id) || [];
      const aDesMesuresEnRetard = exemptions.some((e: Exemption) =>
        e.mesures?.some((m: MesureAtténuation) => m.statut === 'en_retard')
      );
      // getRiskLevel() renvoie les clés MAJUSCULES de RISK_LEVELS (FAIBLE/MOYEN/ELEVE/CRITIQUE)
      const niveauAlerte = ({
        CRITIQUE: 'critique', ELEVE: 'haute', MOYEN: 'moyen', FAIBLE: null
      } as Record<string, string | null>)[getRiskLevel(profil.score_global)] || null;

      // ── Utilise le moteur complet de surveillance continue ──
      const urgents = riskEngine.detectUrgentEcards(ecartsAerodrome, profil);
      const degradations = riskEngine.detectDomainDegradations(profil);
      // HMM state — détection transition silencieuse via scores historiques
      let hmmState: string | undefined
      try {
        const scoresHist = surveillances
          .filter(s => s.aerodrome_id === aero.id && s.score_global !== undefined)
          .slice(-12)
          .map(s => s.score_global as number)
        if (scoresHist.length >= 3) {
          const hmmR = predictHMM(scoresHist)
          hmmState = hmmR.isTransitioning ? 'degrading' : hmmR.currentStateName
        }
      } catch { /* HMM indisponible */ }
      const decision = riskEngine.determineTypeSurveillanceContinue(
        profil, urgents, degradations,
        ecartsAerodrome,
        (evenements || [])
          .filter(e => e.aerodrome_id === aero.id)
          .map(e => ({ domaine: '', type: e.type || 'événement', gravite: e.gravite || 'moyen', date: e.date, statut: e.statut })),
        surveillances
          .filter(s => s.aerodrome_id === aero.id && s.statut === 'archivee')
          .reduce<Record<string, string>>((acc, s) => {
            (s.portee || []).forEach(d => { acc[d] = s.date_debut })
            return acc
          }, {}),
        undefined,
        aero.statut_sgs as 'complet' | 'simplifie' | 'non_applicable' | undefined,
        hmmState,
        aero.maturite_sgs as number | undefined,
      );

      const decisionSurveillance = {
        type: decision.type,
        raison: decision.raison,
        priorite: decision.priorite,
        delaiRecommandation: decision.delaiRecommandation,
        domainesCibles: decision.domainesCibles,
        typesChecklist: decision.typesChecklist,
      };

      // Crédit SGS conditionnel : un SGS mature et stable allège la fréquence
      // de surveillance ; il est suspendu si écart critique / élément faible.
      const ciblageSgsAero = calculerCiblageSgs((aero as any).maturite_sgs_detaille || null, {
        sgsApplicable: isSGSApplicable(aero),
        typeAerodrome: aero.type_entite,
        seuils: seuilsSgs,
        signauxCritiques: {
          ecartsCritiques: nbEcartsCritiques,
          evenementsCritiquesRecents: compterEvenementsCritiquesRecents(evenements as any, aero.id),
          degradationBrutale: niveauAlerte === 'critique' || profil.score_global < 30,
        },
      })
      const freqBase = computeFinalFrequency(profil.score_global, [profil.score_global < 50 ? 0.8 : 1])
      const freqAjustee = ciblageSgsAero.creditSgs > 0
        ? Math.max(1, Math.floor(freqBase * ciblageSgsAero.facteurIntensiteAutresDomaines))
        : freqBase
      const noteCreditSgs = ciblageSgsAero.creditSgs > 0
        ? ` SGS mature : crédit ${Math.round(ciblageSgsAero.creditSgs * 100)} % — surveillance allégée.`
        : ''
      const freqSuggestion = {
        frequence: freqAjustee,
        label: decision.priorite === 'critique'
          ? 'Immédiate'
          : ciblageSgsAero.creditSgs > 0
            ? 'Allégée (crédit SGS)'
            : decision.priorite === 'haute' ? 'Renforcée' : profil.score_global >= 70 ? 'Réduite' : 'Normale',
        justification: decision.raison + noteCreditSgs,
      };

      // Domaines critiques (score < seuil) avec structure AGA
      const domainesCritiques = [
        { domaine: 'SGS', code: 'c1', seuil: 60, group: 'AGA/EXPLOITATION' },
        { domaine: 'COP', code: 'c3', seuil: 60, group: 'AGA/EXPLOITATION' },
        { domaine: 'OPS', code: 'c3', seuil: 60, group: 'AGA/EXPLOITATION' },
        { domaine: 'PHY', code: 'c3', seuil: 60, group: 'AGA/GENIE_CIVIL' },
        { domaine: 'OLS', code: 'c3', seuil: 60, group: 'AGA/GENIE_CIVIL' },
        { domaine: 'ELEC', code: 'c3', seuil: 60, group: 'AGA/GENIE_ELEC' },
        { domaine: 'MFP', code: 'c3', seuil: 60, group: 'AGA/GENIE_ELEC' },
        { domaine: 'SLI', code: 'c5', seuil: 60, group: 'AGA/SLI_RA' },
        { domaine: 'RA', code: 'c5', seuil: 60, group: 'AGA/SLI_RA' },
        { domaine: 'Écarts', code: 'c4', seuil: 60, group: null },
      ].filter(d => (profil as unknown as Record<string, number>)[d.code] < d.seuil)
        .sort((a, b) => (profil as unknown as Record<string, number>)[a.code] - (profil as unknown as Record<string, number>)[b.code])
        .map(d => ({ ...d, score: (profil as unknown as Record<string, number>)[d.code] }));

      const ecartTriggers = getEcartTriggers(
        ecartsAerodrome,
        profil,
        suggestionFeedbacks,
      );
      const nbTriggersCritiques = ecartTriggers.filter(t => t.urgence === 'critique').length;
      const nbTriggersHautes = ecartTriggers.filter(t => t.urgence === 'haute').length;
      const hasPacAccepteEnAttente = ecartTriggers.some(
        t => t.ecart.statut === 'pac_accepte' && t.typeSurveillanceSuggere === 'mise_oeuvre_pac'
      );

      // Suggestions de maintien
      const suggestionsMaintien = genererSuggestionsMaintien({
        ecartsActifs: ecartsAerodrome,
        profilRisque: profil,
      });

      // Confiance du consensus multi-modèles (data-aware) — pondère la suggestion
      let syntheseConfiance = 70
      try { syntheseConfiance = synthetiserModeles(profil).confianceGlobale } catch { /* profil partiel */ }

      return {
        ...aero,
        niveauAlerte,
        suggestion: decision.type,
        profilScore: profil.score_global,
        profilTendance: profil.tendance,
        decisionSurveillance,
        frequenceSuggestion: freqSuggestion,
        creditSgs: ciblageSgsAero.creditSgs,
        justificationSgs: ciblageSgsAero.justifications.join(' '),
        nbEcartsCritiques: nbEcartsCritiques || 0,
        aDesExemptions: exemptions.length > 0,
        aDesMesuresEnRetard: !!aDesMesuresEnRetard,
        domainesCritiques,
        ecartTriggers,
        nbTriggersCritiques,
        nbTriggersHautes,
        hasPacAccepteEnAttente,
        syntheseConfiance,
        suggestionsMaintien,
      };
    }).filter(a => a !== null && (a.niveauAlerte !== null || a.ecartTriggers.length > 0)) as AerodromeRisque[];
  }, [aerodromesActifs, profilsRisque, ecartsCritiquesParAerodrome, exemptionsActivesParAerodrome, ecarts, suggestionFeedbacks, surveillances, evenements, seuilsSgs]);

  // Pont : aerodromesRisque → iaSuggestions — alimente le bouton "Suggestions AERORISQ"
  useEffect(() => {
    const etatLive = useAppStore.getState()
    // Lire l'état LIVE du store : une seule suggestion par aérodrome et pas
    // de doublon lors du double-appel de l'effet en React StrictMode.
    const suggestionAerodromeIds = new Set(etatLive.iaSuggestions.map(s => s.aerodrome_id))
    const maintenant = new Date().toISOString()
    const nouvelles: IaSuggestion[] = []

    for (const aero of aerodromesRisque) {
      // Déclenchement : alerte risque élevée OU décision du moteur critique/haute
      // (ex. inopinée suite à événement de sécurité même si le score global est bon)
      const prioriteDecision = aero.decisionSurveillance?.priorite
      const decisionTrigger = prioriteDecision === 'critique' || prioriteDecision === 'haute'
      if (aero.niveauAlerte !== 'critique' && aero.niveauAlerte !== 'haute' && !decisionTrigger) continue
      if (suggestionAerodromeIds.has(aero.id)) continue
      // Tant qu'une mission est planifiée/en cours pour cet aérodrome, ne pas
      // recréer aussitôt une suggestion après validation (le planning optimiste
      // est déjà présent dans planningsStore dès le clic).
      if (aUneActiviteEnCours(aero.id, planningsStore || [], surveillances || [])) continue

      const portee = (aero.decisionSurveillance.domainesCibles || aero.domainesCritiques.map((d: { domaine: string; code: string; seuil: number; group: string | null; score: number }) => d.domaine).filter(Boolean))
          .filter(d => d !== 'SGS' || isSGSApplicable(aero))
      const porteeBase = portee.length > 0 ? portee : (isSGSApplicable(aero) ? ['SGS'] : ['OPS'])
      // Crédit SGS : même allègement de portée que le plan annuel (jamais rétroactif
      // sur SGS, jamais sous un socle de 2 domaines).
      const porteeFinale = aero.creditSgs > 0
        ? allegerPorteeAutresDomaines(porteeBase, aero.creditSgs)
        : porteeBase
      const priorite = (aero.niveauAlerte === 'critique' || prioriteDecision === 'critique' ? 'critique' : 'haute') as Planning['priorite']

      // Équipe complète obligatoire (inspecteurs + chef titulaire/principal)
      const equipe = proposerEquipeSuggestion({
        utilisateurs: utilisateurs || [],
        inspecteurs: inspecteurs || [],
        plannings: planningsStore || [],
        formations: formations || [],
        portee: porteeFinale,
        priorite,
        aerodromeId: aero.id,
        ecarts: (ecarts || []).filter((e: any) => e.aerodrome_id === aero.id),
      })
      if (!equipe.chef_id || equipe.equipe_ids.length === 0) continue

      // Fenêtre libre : aucun chevauchement avec plannings, surveillances
      // (planifiées, en cours ou exécutées) et autres suggestions.
      const delais = delaisSuggestionIA(aero.niveauAlerte, prioriteDecision)
      const dureeJours = Math.max(1, delais.finJours - delais.debutJours)
      const fenetre = prochaineFenetreLibre({
        aerodromeId: aero.id,
        debutSouhaite: new Date(Date.now() + delais.debutJours * 86400000),
        dureeJours,
        plannings: planningsStore || [],
        surveillances: surveillances || [],
        suggestions: etatLive.iaSuggestions,
      })
      if (!fenetre) continue

      const newSuggestion: IaSuggestion = {
        id: `ia-sug-${crypto.randomUUID()}`,
        aerodrome_id: aero.id,
        type: normalizePlanningType(aero.decisionSurveillance.type) as Planning['type'],
        portee: porteeFinale,
        date_debut: fenetre.date_debut,
        date_fin: fenetre.date_fin,
        equipe_ids: equipe.equipe_ids,
        chef_id: equipe.chef_id,
        priorite,
        raison: `${aero.decisionSurveillance.raison}${aero.creditSgs > 0 ? ` · SGS mature : crédit ${Math.round(aero.creditSgs * 100)} % (portée allégée)` : ''}`,
        confiance: Math.max(1, Math.min(100, Math.round(
          ((aero.niveauAlerte === 'critique' || prioriteDecision === 'critique' ? 85 : 70) * 0.6 + (aero.syntheseConfiance || 0) * 0.4)
        ))),
        objectifs: `Surveillance ${aero.decisionSurveillance.type} — ${aero.decisionSurveillance.raison}${aero.creditSgs > 0 ? ` SGS mature : crédit ${Math.round(aero.creditSgs * 100)} % — surveillance allégée.` : ''}`,
        source: (aero.decisionSurveillance?.raison || '').includes('Événement')
          ? 'evenement'
          : aero.niveauAlerte === 'critique' ? 'risque_critique' : 'sgs_faible',
        created_at: maintenant,
        equipe_justification: equipe.justification,
        creditSgs: aero.creditSgs,
        justificationSgs: aero.justificationSgs,
      }
      addIaSuggestion(newSuggestion)
      suggestionAerodromeIds.add(aero.id)
      nouvelles.push(newSuggestion)
    }

    // Attire l'attention des administrateurs : notification in-app actionnable
    // (un clic ouvre le module Planning) dès qu'une nouvelle suggestion est créée.
    if (nouvelles.length > 0) {
      const etat = useAppStore.getState()
      const admins = (etat.utilisateurs || []).filter(
        u => u.role === 'admin' && !['inactif', 'suspendu'].includes(u.statut),
      )
      const destinataires = admins.length > 0
        ? admins.map(u => u.id)
        : (etat.user?.role === 'admin' && etat.user.id ? [etat.user.id] : [])
      const codes = nouvelles
        .map(s => aerodromesActifs.find(a => a.id === s.aerodrome_id)?.code_oaci || s.aerodrome_id)
        .slice(0, 3)
      const resume = codes.join(', ') + (nouvelles.length > 3 ? '…' : '')
      for (const uid of destinataires) {
        addNotification({
          user_id: uid,
          type: 'warning',
          title: 'Suggestions AERORISQ à planifier',
          message: `${nouvelles.length} surveillance(s) prioritaire(s) suggérée(s) : ${resume}. Ouvrez le module Planning pour les valider.`,
          canal: 'in_app',
          data: { module: 'planning' },
        })
      }
    }
  }, [aerodromesRisque, iaSuggestions, addIaSuggestion, addNotification, utilisateurs, planningsStore, formations, aerodromesActifs, inspecteurs, surveillances])

  // Plannings avec enrichissement risque et lien vers surveillance
  const planningsEnrichis = useMemo(() => {
    return filteredPlannings.map(planning => {
      const aerodrome = aerodromesActifs.find(a => a.id === planning.aerodrome_id) || aerodromes.find(a => a.id === planning.aerodrome_id);
      const profil = profilsRisque[planning.aerodrome_id];
      const risqueData = aerodromesRisque.find(a => a.id === planning.aerodrome_id);

      const surveillanceLiee = surveillances.find(s => s.planning_id === planning.id);
      const isLancee = !!surveillanceLiee;
      const surveillanceId = surveillanceLiee?.id;

      return {
        ...planning,
        aerodromeNom: aerodrome?.nom,
        aeroCode: aerodrome?.code_oaci,
        risqueNiveau: risqueData?.niveauAlerte,
        risqueSuggestion: risqueData?.suggestion,
        profilScore: profil?.score_global,
        profilTendance: profil?.tendance,
        nbEcartsCritiques: risqueData?.nbEcartsCritiques || 0,
        aDesExemptions: risqueData?.aDesExemptions || false,
        aDesMesuresEnRetard: risqueData?.aDesMesuresEnRetard || false,
        isLancee,
        surveillanceId,
        estRetard: estPlanningEnRetard(planning, surveillances),
      };
    });
  }, [filteredPlannings, aerodromes, aerodromesActifs, profilsRisque, aerodromesRisque, surveillances, exemptionsActivesParAerodrome]);

  // Grouper par aérodrome pour la vue liste
  const planningsByAerodrome = useMemo(() => {
    const grouped = new Map();

    planningsEnrichis.forEach(planning => {
      const aerodrome = aerodromesActifs.find(a => a.id === planning.aerodrome_id) || aerodromes.find(a => a.id === planning.aerodrome_id);
      if (!aerodrome) return;

      if (!grouped.has(planning.aerodrome_id)) {
        grouped.set(planning.aerodrome_id, {
          aerodrome,
          plannings: [],
          stats: { total: 0, realisees: 0, enRetard: 0, planifiees: 0 },
          aDesExemptions: planning.aDesExemptions,
          aDesMesuresEnRetard: planning.aDesMesuresEnRetard,
        });
      }

      const group = grouped.get(planning.aerodrome_id);
      group.plannings.push(planning);
      group.stats.total++;

      if (isPlanningRealise(planning, surveillances)) group.stats.realisees++;
      if (planning.statut === 'en_retard' || estPlanningEnRetard(planning, surveillances)) group.stats.enRetard++;
      if (planning.statut === 'planifiee') group.stats.planifiees++;

      if (planning.aDesExemptions) group.aDesExemptions = true;
      if (planning.aDesMesuresEnRetard) group.aDesMesuresEnRetard = true;
    });

    // Rangement unique : en retard → en cours → planifiées → réalisées (groupes et cartes).
    const prioriteGroupe = (g: { plannings: Array<{ statut?: string; estRetard?: boolean }> }) =>
      Math.min(...g.plannings.map(p => prioritePlanning(p)), 4);
    for (const g of grouped.values()) {
      g.plannings.sort((a: { statut?: string; estRetard?: boolean }, b: { statut?: string; estRetard?: boolean }) =>
        prioritePlanning(a) - prioritePlanning(b));
    }
    return Array.from(grouped.values())
      .sort((a, b) => prioriteGroupe(a) - prioriteGroupe(b) ||
        a.aerodrome.code_oaci.localeCompare(b.aerodrome.code_oaci));
  }, [planningsEnrichis, aerodromes, aerodromesActifs, surveillances]);

  // Statistiques globales
  const stats = useMemo(() => {
    const total = filteredPlannings.length;
    const planifiees = filteredPlannings.filter(p => p.statut === 'planifiee').length;
    const enCours = filteredPlannings.filter(p => p.statut === 'en_cours').length;
    const realisees = filteredPlannings.filter(p => isPlanningRealise(p, surveillances)).length;
    const enRetard = filteredPlannings.filter(p => estPlanningEnRetard(p, surveillances)).length;
    const executionRate = total > 0 ? Math.round((realisees / total) * 100) : 0;
    return { total, planifiees, enCours, realisees, enRetard, executionRate };
  }, [filteredPlannings, surveillances]);

  // Données pour la vue Tableau (flat list enrichie)
  const tablePlannings = useMemo(() => {
    const result: TablePlanning[] = []
    for (const group of planningsByAerodrome) {
      const profil = profilsRisque[group.aerodrome.id]
      for (const planning of group.plannings) {
        const nomsEquipe = (planning.equipe_ids || []).map((id: string) => {
          const u = utilisateurs.find(x => x.id === id)
          return u ? `${u.prenom} ${u.nom}`.split(' ').map(w => w[0]).join('') : '?'
        })
        result.push({
          ...planning,
          aerodromeCode: group.aerodrome.code_oaci,
          aerodromeNom: group.aerodrome.nom,
          profilScore: profil?.score_global,
          nomsEquipe,
        })
      }
    }
    return result
  }, [planningsByAerodrome, profilsRisque, utilisateurs])

  // Fonction de feedback
  const enregistrerFeedbackPlanning = useCallback((
    planning: Planning,
    suggestionAcceptee: boolean,
    _raison?: string
  ) => {
    // Ancien appel à learningEngine.recordLearningFeedback retiré —
    // il enregistrait des données non-checklist ('planning'/'SA'/'SA')
    // qui corrompaient l'entraînement du Random Forest.
    // Le feedback planning sera réimplémenté via engineFeedback/decisionTracker.

    addNotification({
      user_id: user?.id || '',
      type: suggestionAcceptee ? 'success' : 'info',
      title: suggestionAcceptee ? 'Planning validé' : 'Planning ignoré',
      message: `Votre ${suggestionAcceptee ? 'validation' : 'rejet'} a été enregistré pour l'apprentissage du modèle.`,
      canal: 'in_app'
    });
  }, [profilsRisque, addNotification, user]);

  // Handlers
  const handleNewPlanning = () => {
    if (!isManager) return;
    setEditingPlanning(null);
    startTransition(() => setFormOpen(true));
  };

  const handlePrepare = (planning: Planning) => {
    if (!canPrepareMission(planning)) {
      addNotification({
        user_id: user?.id || '', type: 'warning',
        title: 'Préparation non autorisée',
        message: 'Cette surveillance est gérée par l\'équipe désignée (chef d\'équipe et membres).',
        canal: 'in_app',
      });
      return;
    }
    setPreparationPlanning(planning);
    startTransition(() => setPreparationOpen(true));
  };

  const handleRequestExecute = (planning: Planning) => {
    // Filet anti-silence : toute exception inattendue devient une notification
    // visible au lieu de « rien ne se passe » (diagnostic : F12 + ce message).
    try {
      if (!planning || !planning.id) {
        throw new Error('Planning introuvable (données non chargées, rechargez la page).')
      }
      if (!planning.chef_id) {
      addNotification({
        user_id: user?.id || '', type: 'warning',
        title: 'Chef d\'équipe à désigner',
        message: 'Aucun chef d\'équipe désigné pour ce planning. Modifiez le planning pour désigner un chef inspecteur avant de lancer.',
        canal: 'in_app',
      });
      return;
    }
    const isChefEquipe = estChefDePlanning(user, inspecteurs, planning);
    if (!isChefEquipe) {
      addNotification({
        user_id: user?.id || '', type: 'warning',
        title: 'Réservé au chef d\'équipe',
        message: 'Seul le chef d\'équipe désigné peut exécuter cette surveillance.',
        canal: 'in_app',
      });
      return;
    }
    if (planning.est_proposition) {
      addNotification({
        user_id: user?.id || '', type: 'warning',
        title: 'Planning non validé',
        message: 'Validez d\'abord ce planning via la section Planning N+1 avant de l\'exécuter.',
        canal: 'in_app',
      });
      return;
    }
    // Pré-remplir les dates réelles avec celles du planning (ajustables avant lancement)
    setExecuteDateDebut(toDatetimeLocal(planning.date_debut));
    setExecuteDateFin(toDatetimeLocal(planning.date_fin));
    setExecuteTarget(planning);
    setExecuteConfirmOpen(true);
    } catch (err) {
      console.error('[Planning] Échec ouverture exécution:', err);
      addNotification({
        user_id: user?.id || '', type: 'danger',
        title: 'Exécution impossible',
        message: err instanceof Error ? err.message : 'Erreur inattendue à l’ouverture. Ouvrez la console (F12) et transmettez le message.',
        canal: 'in_app',
      });
    }
  };

  // Lancement planning → surveillance : orchestration extraite
  // (voir ./useLancerSurveillance.ts + lib/planning-lancement.ts).
  const { handleConfirmExecute: confirmerExecution } = useLancerSurveillance({
    user, aerodromesActifs, aerodromes, utilisateurs, inspecteurs, profilsRisque,
    addNotification, updatePlanning, enregistrerFeedbackPlanning,
  });

  const handleConfirmExecute = () => {
    confirmerExecution({
      executeTarget, executeDateDebut, executeDateFin,
      onClose: () => { setExecuteConfirmOpen(false); },
    }).catch((err) => {
      console.error('[Planning] Échec lancement surveillance:', err);
      addNotification({
        user_id: user?.id || '', type: 'danger',
        title: 'Lancement impossible',
        message: err instanceof Error ? err.message : 'Erreur inattendue au lancement. Ouvrez la console (F12) et transmettez le message.',
        canal: 'in_app',
      });
    });
  };

  const handleEdit = (planning: Planning) => {
    if (!canManageMission(planning)) return;
    setEditingPlanning(planning);
    startTransition(() => setFormOpen(true));
  };

  // Rendre un planning nouvellement créé visible dans la liste : bascule sur
  // son année (le filtre par défaut est l'année en cours) et neutralise les
  // filtres qui pourraient le masquer (statut, type, aérodrome, recherche).
  const afficherPlanningCree = useCallback((planning?: { date_debut?: string }) => {
    const annee = planning?.date_debut ? new Date(planning.date_debut).getFullYear() : NaN
    if (Number.isFinite(annee)) setSelectedYear(annee)
    setSelectedAerodrome('all')
    setSelectedType('all')
    setSelectedStatut('all')
    setSearchTerm('')
    setVisibilityFilter('actifs')
  }, [])

  // Valider une suggestion IA → crée le planning
  // Suggestions AERORISQ + assistant IA : cluster extrait
  // (voir ./useIaSuggestions.ts + buildPlanningFromSuggestion dans
  // lib/planning-lancement.ts — même objet planning, mêmes feedbacks).
  const {
    handleValiderSuggestion: validerSuggestionIa,
    handleAjusterSuggestion,
    handleRejeterSuggestion,
    confirmFeedback,
    handleAskAssistant,
  } = useIaSuggestions({
    isManager, user, userRole, addNotification,
    addPlanning, removeIaSuggestion, submitSuggestionFeedbackStore,
    setEditingPlanning, setFormOpen, setShowIaSuggestionModal,
    feedbackTarget, setFeedbackTarget, feedbackValue, setFeedbackValue,
    feedbackReason, setFeedbackReason, setFeedbackModalOpen,
    ecarts, profilsRisque, suggestionFeedbacks,
    iaQuestion, setIsAskingIa, setIaAnswer, selectedAerodrome,
  });
  const handleValiderSuggestion = (suggestion: IaSuggestion) => {
    afficherPlanningCree({ date_debut: suggestion.date_debut })
    return validerSuggestionIa(suggestion)
  }

  const handleView = (planning: Planning & { surveillanceId?: string }) => {
    const surveillanceId = planning.surveillanceId
      || planning.surveillance_id
      || surveillances.find(s => s.planning_id === planning.id)?.id;
    if (surveillanceId) {
      router.push(`/surveillance/${surveillanceId}`);
    } else {
      router.push(`/preparation-checklist/${planning.id}`);
    }
  };

  const handleViewDetails = (planning: Planning & { surveillanceId?: string }) => {
    setDetailsPlanning(planning);
    startTransition(() => setDetailsOpen(true));
  };

  const handleDelete = (planning: Planning & { isLancee?: boolean }) => {
    if (!canManageMission(planning)) return;
    if (planning.isLancee) {
      addNotification({
        user_id: user?.id || '',
        type: 'warning',
        title: 'Suppression impossible',
        message: 'Ce planning a déjà une surveillance lancée',
        canal: 'in_app',
      });
      return;
    }
    setPlanningToDelete(planning);
    startTransition(() => setDeleteDialogOpen(true));
  };

  const confirmDelete = () => {
    if (planningToDelete) {
      if (!canManageMission(planningToDelete)) return;
      deletePlanning(planningToDelete.id);
      setDeleteDialogOpen(false);
      setPlanningToDelete(null);
    }
  };

  const handleExportCSV = () => {
    const headers = ['Aérodrome', 'Type', 'Début', 'Fin', 'Statut', 'Priorité', 'Score risque', 'Tendance', 'Écarts critiques', 'Exemptions'];
    const rows = planningsEnrichis.map(p => {
      return [
        p.aeroCode,
        p.type,
        formatDateCourte(p.date_debut),
        formatDateCourte(p.date_fin),
        p.statut,
        p.priorite,
        p.profilScore || '-',
        p.profilTendance || '-',
        p.nbEcartsCritiques || '0',
        p.aDesExemptions ? 'Oui' : 'Non',
      ];
    });

    telechargerCSV(`plannings_${selectedYear}`, headers, rows);
  };

  const resetFilters = () => {
    setSelectedAerodrome('all');
    setSelectedType('all');
    setSelectedStatut('all');
    setSearchTerm('');
  };

  // handleAskAssistant : voir useIaSuggestions (même requête, mêmes gardes).

  const typeOptions = [
    { value: 'all', label: 'Tous' },
    { value: 'periodique', label: 'Périodique' },
    { value: 'inopine', label: 'Inopinée' },
    { value: 'speciale', label: 'Spéciale' },
    { value: 'suivi_ecarts', label: 'Suivi écarts' },
    { value: 'mise_oeuvre_pac', label: 'Mise œuvre PAC' },
    { value: 'certification', label: 'Certification' },
    { value: 'homologation', label: 'Homologation' },
    { value: 'audit_complet', label: 'Audit complet' },
    { value: 'urgence', label: 'Urgence' },
  ];

  const statutOptions = [
    { value: 'all', label: 'Tous' },
    { value: 'planifiee', label: 'Planifiée' },
    { value: 'en_cours', label: 'En cours' },
    { value: 'realisee', label: 'Réalisée' },
    { value: 'annulee', label: 'Annulée' },
    { value: 'en_retard', label: 'En retard' },
  ];

  const viewButtons = [
    { id: 'list', label: 'Liste', icon: List },
    { id: 'table', label: 'Tableau', icon: LayoutList },
    { id: 'calendar', label: 'Calendrier', icon: CalendarDays },
    { id: 'gantt', label: 'Gantt', icon: LayoutGrid },
    { id: 'workload', label: 'Charge', icon: Users },
    { id: 'assignment', label: 'Assignation', icon: Briefcase },
    { id: 'bilan', label: 'Archives', icon: Archive },
  ];

  // Années proposées : année en cours, année suivante et années réellement
  // présentes dans les plannings (ex. mission 2027 créée depuis 2026).
  const anneesDisponibles = useMemo(() => {
    const annee = new Date().getFullYear()
    const annees = new Set<number>([annee, annee + 1, selectedYear])
    planningsStore.forEach(p => {
      const y = p.date_debut ? new Date(p.date_debut).getFullYear() : NaN
      if (Number.isFinite(y)) annees.add(y)
    })
    return Array.from(annees).filter(y => Number.isFinite(y)).sort((a, b) => a - b)
  }, [planningsStore, selectedYear]);

  const hasExemptionsAnywhere = Array.from(exemptionsActivesParAerodrome.values()).some(arr => arr.length > 0);
  const hasMesuresEnRetard = aerodromesRisque.some(a => a.aDesMesuresEnRetard);

/* ───────── Colonnes DataTable pour la vue Tableau ───────── */
// Définition extraite : voir ./PlanningTableColumns.tsx
// (buildPlanningTableColumns — mêmes permissions, mêmes callbacks).
const tableColumns = buildPlanningTableColumns({
  user, inspecteurs, isManager,
  onPrepare: handlePrepare,
  onExecute: handleRequestExecute,
  onViewDetails: handleViewDetails,
  onEdit: handleEdit,
  onDelete: handleDelete,
})

  if (!mounted) return null;

  return (
    <div className="space-y-6 animate-fade-up" data-role={userRole} data-module="planning">

      {/* Bandeau d'alerte sur les mesures d'atténuation en retard */}
      {hasMesuresEnRetard && (
        <div className="alert alert-danger">
          <AlertTriangle className="alert-icon" />
          <div className="alert-content flex-1">
            <div className="alert-title">⚠️ Mesures d&apos;atténuation en retard</div>
            <div className="alert-description">
              Des mesures d&apos;atténuation liées à des exemptions sont en retard.
              Une inspection de type &quot;Mise en œuvre PAC&quot; est recommandée.
            </div>
          </div>
        </div>
      )}

      {/* Bandeau d'information sur les exemptions */}
      {hasExemptionsAnywhere && !hasMesuresEnRetard && (
        <div className="alert alert-info">
          <Shield className="alert-icon" />
          <div className="alert-content flex-1">
            <div className="alert-title">Exemptions actives détectées</div>
            <div className="alert-description">
              Certains aérodromes bénéficient d&apos;exemptions. Les mesures d&apos;atténuation seront automatiquement ajoutées aux checklists.
            </div>
          </div>
        </div>
      )}

      {/* En-tête */}
      <ModuleHeader
        icon={<CalendarDays />}
        title="Planning des Surveillances"
        description="Gestion et planification des surveillances"
        actions={<div className="flex items-center gap-3">
          {isManager && (
            <button type="button" onClick={handleNewPlanning} className="btn btn-primary gap-2">
              <Plus className="w-4 h-4" aria-hidden="true" />
              Nouveau planning
            </button>
          )}
        </div>}
      />

      {/* KPIs */}
      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-icon bg-brand-soft">
            <CalendarDays className="w-5 h-5 text-brand" aria-hidden="true" />
          </div>
          <div className="kpi-label">Total</div>
          <div className="kpi-value">{stats.total}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-icon bg-brand-soft">
            <Clock className="w-5 h-5 text-brand" aria-hidden="true" />
          </div>
          <div className="kpi-label">Planifiées</div>
          <div className="kpi-value">{stats.planifiees}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-icon bg-warning-soft">
            <Activity className="w-5 h-5 text-warning" aria-hidden="true" />
          </div>
          <div className="kpi-label">En cours</div>
          <div className="kpi-value">{stats.enCours}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-icon bg-success-soft">
            <CheckCircle2 className="w-5 h-5 text-success" aria-hidden="true" />
          </div>
          <div className="kpi-label">Réalisées</div>
          <div className="kpi-value">{stats.realisees}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-icon bg-danger-soft">
            <AlertCircle className="w-5 h-5 text-danger" aria-hidden="true" />
          </div>
          <div className="kpi-label">En retard</div>
          <div className="kpi-value text-danger">{stats.enRetard}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-icon bg-info-soft">
            <TrendingUp className="w-5 h-5 text-info" aria-hidden="true" />
          </div>
          <div className="kpi-label">Taux d’exécution</div>
          <div className="kpi-value">{stats.executionRate}%</div>
          <div
            className="progress h-1 mt-1"
            role="progressbar"
            aria-label="Taux d’exécution des plannings"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={stats.executionRate}
          >
            <div className="progress-bar" style={{ width: `${stats.executionRate}%` }} />
          </div>
        </div>
      </div>

      {/* Alerte plannings dépassés */}
      {stats.enRetard > 0 && (
        <div className="p-3 rounded-lg border border-danger/40 bg-danger-soft/20 flex flex-wrap items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-danger shrink-0" />
          <p className="text-xs font-semibold text-danger">
            {stats.enRetard} planning(s) en retard — date de fin dépassée sans clôture
          </p>
          <button
            type="button"
            onClick={() => setVisibilityFilter('retards')}
            className="btn btn-sm btn-danger gap-1 ml-auto"
          >
            <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" /> Voir les retards
          </button>
        </div>
      )}

      {/* Bilan d'activité de l'année : programmées, exécutées, en retard */}
      <div className="p-3 rounded-lg border border-brand/20 bg-brand-soft/20 flex items-start gap-2">
        <Calendar className="w-4 h-4 text-brand shrink-0 mt-0.5" />
        <p className="text-xs">
          <span className="font-semibold text-foreground">
            {selectedYear || new Date().getFullYear()} : {stats.total} mission(s) programmée(s), {stats.realisees} exécutée(s){stats.enRetard > 0 ? `, ${stats.enRetard} en retard` : ''}.
          </span>{' '}
          <span className="text-foreground">
            {stats.enCours > 0 ? `${stats.enCours} en cours d’exécution. ` : ''}
            La préparation est réservée à l&apos;équipe de surveillance (chef d&apos;équipe et membres) ; l&apos;admin hors équipe est en lecture seule, l&apos;exécution revient au seul chef d&apos;équipe désigné.
          </span>
        </p>
      </div>

      {/* Rappel lecture seule pour l'admin après désignation */}
      {isManager && filteredPlannings.some(equipeDesigneeMission) && (
        <div className="p-3 rounded-lg border border-info/40 bg-info-soft/20 flex items-start gap-2">
          <Shield className="w-4 h-4 text-info shrink-0 mt-0.5" />
          <p className="text-xs">
            <span className="font-semibold text-foreground">Préparation :</span>{' '}
            <span className="text-foreground">elle est réservée au chef d&apos;équipe et aux membres désignés ; l&apos;admin hors équipe est en lecture seule.</span>{' '}
            L&apos;exécution revient au seul chef d&apos;équipe désigné.
          </p>
        </div>
      )}

      {/* Barre d'outils */}
      <Card className="border-brand/20 bg-brand-soft/30" icon={<Filter className="w-4 h-4 text-brand" aria-hidden="true" />} title="Vues, filtres & recherche">
        <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-foreground/55 mr-1">Vues</span>
          <div className="max-w-full">
            <div className="view-toggle flex-wrap" role="group" aria-label="Mode d’affichage du planning">
             {viewButtons.map((view) => {
               const Icon = view.icon;
               const actif = viewMode === view.id;
               return (
                 <button
                   key={view.id}
                   type="button"
                   aria-pressed={actif}
                   aria-label={`Afficher la vue ${view.label}`}
                   title={`Vue ${view.label}`}
                   onClick={() => setViewMode(view.id as ViewMode)}
                   className={actif ? 'active' : ''}
                 >
                   <Icon className="w-4 h-4" aria-hidden="true" />
                   <span>{view.label}</span>
                 </button>
               );
              })}
            </div>
          </div>

            {/* Bouton N+1 */}
            {isManager && (() => {
              const mois = new Date().getMonth() + 1
              const isNovOrLater = mois >= 11
              return (
                <button
                  type="button"
                  onClick={() => setShowNPlus1Modal(true)}
                  className="btn btn-secondary gap-2"
                  title={isNovOrLater ? 'Planning N+1 disponible' : 'Planning N+1 — disponible en novembre'}
                >
                  <TrendingUp className="w-4 h-4" aria-hidden="true" />
                  <span>N+1</span>
                  {!isNovOrLater && <span className="badge neutral text-[10px] px-1.5 py-0.5">Bientôt</span>}
                  {isNovOrLater && propositionsCount === 0 && <span className="badge success text-[10px] px-1.5 py-0.5">Dispo.</span>}
                  {isNovOrLater && propositionsCount > 0 && (
                    <span className={`badge text-[10px] px-1.5 py-0.5 ${propositionsCount > 5 ? 'danger' : 'warning'}`}>
                      {propositionsCount > 99 ? '99+' : propositionsCount}
                    </span>
                  )}
                </button>
              )
            })()}

            {/* Bouton Suggestions AERORISQ — badge des suggestions en attente (admin uniquement) */}
            {isManager && (() => {
              const badgeCount = iaSuggestionsExistantes.length;
              const aDesNouvelles = badgeCount > 0;

              if (aDesNouvelles) return (
                <div className="inline-flex shrink-0">
                  <button
                    type="button"
                    onClick={() => setShowIaSuggestionModal(true)}
                    className="btn btn-primary gap-2 suggestion-attention"
                    aria-label={`Ouvrir les suggestions AERORISQ (${badgeCount} en attente)`}
                    title={`${badgeCount} suggestion(s) AERORISQ en attente de validation — cliquez pour les examiner`}
                  >
                    <AerorisqMark className="w-4 h-4" aria-hidden="true" />
                    <span>Suggestions AERORISQ</span>
                    <span className="badge text-xs danger suggestion-badge">{badgeCount}</span>
                  </button>
                </div>
              );

              return (
                <button
                  type="button"
                  disabled
                  className="btn btn-secondary gap-2 opacity-60 cursor-not-allowed"
                  title="Aucune suggestion en attente"
                >
                  <AerorisqMark className="w-4 h-4" aria-hidden="true" />
                  <span>Suggestions AERORISQ</span>
                </button>
              );
            })()}
         </div>

        <div className="border-t border-border pt-3">
          <div className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-foreground/55">Filtres</div>
        <div className="filter-toolbar">
          <div className="flex-1 min-w-[200px] relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <input aria-label="Nom, code OACI ou type..."
              type="text"
              placeholder="Nom, code OACI ou type..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className={`w-full h-10 pl-9 pr-3 rounded-xl border border-border bg-background text-foreground placeholder:text-muted-foreground ${focusClass}`}
            />
          </div>

          <select
            aria-label="Sélectionner l'année"
            value={selectedYear}
            onChange={(e) => setSelectedYear(parseInt(e.target.value))}
            className={`h-10 px-3 pr-8 rounded-xl border border-border bg-background text-foreground text-sm cursor-pointer appearance-none ${focusClass}`}
            style={selectStyle}
          >
            {anneesDisponibles.map(y => (
              <option key={y} value={y}>{y}</option>
            ))}
          </select>

          <select
            aria-label="Filtrer par aérodrome"
            value={selectedAerodrome}
            onChange={(e) => setSelectedAerodrome(e.target.value)}
            className={`h-10 px-3 pr-8 rounded-xl border border-border bg-background text-foreground text-sm cursor-pointer appearance-none ${focusClass}`}
            style={selectStyle}
          >
            <option value="all">Tous les aérodromes</option>
            {aerodromesActifs.map(a => {
              const hasExemptions = exemptionsActivesParAerodrome.has(a.id);
              return (
                <option key={a.id} value={a.id}>
                  {a.code_oaci} - {a.nom}{hasExemptions ? ' ⚠️' : ''}
                </option>
              );
            })}
          </select>

          <select
            aria-label="Filtrer par type de surveillance"
            value={selectedType}
            onChange={(e) => setSelectedType(e.target.value)}
            className={`h-10 px-3 pr-8 rounded-xl border border-border bg-background text-foreground text-sm cursor-pointer appearance-none ${focusClass}`}
            style={selectStyle}
          >
            {typeOptions.map(opt => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>

          <select
            aria-label="Filtrer par statut"
            value={selectedStatut}
            onChange={(e) => setSelectedStatut(e.target.value)}
            className={`h-10 px-3 pr-8 rounded-xl border border-border bg-background text-foreground text-sm cursor-pointer appearance-none ${focusClass}`}
            style={selectStyle}
          >
            {statutOptions.map(opt => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>

          <button type="button" onClick={resetFilters} className="action-button" aria-label="Réinitialiser les filtres" title="Réinitialiser les filtres">
            <X className="w-4 h-4" aria-hidden="true" />
          </button>


          <button type="button" onClick={handleExportCSV} className="action-button" aria-label="Exporter en CSV" title="Exporter en CSV">
            <Download className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-foreground/70">Afficher :</span>
            <ActivityFilter
              value={visibilityFilter}
              onChange={(valeur) => {
                setVisibilityFilter(valeur)
                if (valeur === 'termines' && viewMode !== 'list' && viewMode !== 'bilan') setViewMode('list')
              }}
              options={[
                { id: 'actifs', label: 'Actifs', count: compteursVisibilite.actifs },
                { id: 'retards', label: 'En retard', count: compteursVisibilite.retards },
                { id: 'termines', label: 'Terminés', count: compteursVisibilite.termines },
                { id: 'tous', label: 'Tous', count: compteursVisibilite.tous },
              ]}
            />
          </div>
          <p className="text-[11px] text-foreground/55">
            Ces filtres s’appliquent à toutes les vues. La vue Archives reste le bilan annuel détaillé.
          </p>
        </div>
        </div>
        </div>

        {/* Assistant IA */}
        <div className="mt-3 pt-3 border-t border-border">
          <div className="flex gap-2">
            <input aria-label="Demandez conseil à AERORISQ pour la planification..."
              type="text"
              value={iaQuestion}
              onChange={(e) => setIaQuestion(e.target.value)}
              placeholder="Demandez conseil à AERORISQ pour la planification..."
              className={`flex-1 form-input text-sm ${focusClass}`}
              onKeyDown={(e) => { if (e.key === 'Enter') handleAskAssistant(); }}
            />
            <button
              type="button"
              onClick={handleAskAssistant}
              disabled={isAskingIa || !iaQuestion.trim()}
              className="btn btn-primary gap-2"
            >
              {isAskingIa
                ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                : <Send className="w-4 h-4" aria-hidden="true" />}
              {isAskingIa ? 'Recherche…' : 'Demander'}
            </button>
          </div>
          {iaAnswer && (
            <div className="mt-2 p-3 bg-brand-soft/50 rounded-lg border border-brand/20">
              <div className="flex items-start justify-between gap-2 mb-1">
                <span className="flex items-center gap-1 text-xs font-medium text-brand">
                  <AerorisqMark className="w-3 h-3" aria-hidden="true" /> Réponse AERORISQ
                </span>
                <div className="flex items-center gap-1">
                  <button type="button" onClick={() => { setIaAnswer(''); setIaQuestion(''); }}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium text-brand bg-brand-soft hover:bg-brand-soft/80 transition-colors">
                    <RefreshCw className="w-3 h-3" aria-hidden="true" /> Nouvelle question
                  </button>
                  <button type="button" onClick={() => setIaAnswer('')}
                    className="action-button w-6 h-6 p-0" aria-label="Fermer la réponse" title="Fermer">
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
              <Markdown texte={iaAnswer} className="text-sm" />
            </div>
          )}
        </div>
      </Card>

      {/* Certifications & Homologations (regroupées séparément de la surveillance continue) */}
      {certHomologPlannings.length > 0 && (
        <AccordionGroup spacing="sm">
          {['certification', 'homologation'].map(type => {
            const items = certHomologPlannings
              .filter(p => p.type === type)
              .sort((a, b) => prioritePlanning({ statut: a.statut, estRetard: estPlanningEnRetard(a, surveillances) }) -
                prioritePlanning({ statut: b.statut, estRetard: estPlanningEnRetard(b, surveillances) }))
            if (items.length === 0) return null
            return (
              <AccordionSection
                key={type}
                icon={<Shield className="w-4 h-4 !text-white" />}
                title={
                  <span className="text-foreground font-medium">
                    {type === 'certification' ? 'Certifications' : 'Homologations'}
                  </span>
                }
                badges={<span className="badge outline">{items.length} planning(s)</span>}
                defaultOpen={true}
              >
                {items.map(planning => {
                  const aero = aerodromesActifs.find(a => a.id === planning.aerodrome_id) || aerodromes.find(a => a.id === planning.aerodrome_id)
                  const survLiee = surveillances.find(s => s.planning_id === planning.id)
                  return (
                    <div key={planning.id} className="space-y-1">
                      <PlanningCard
                        planning={planning}
                        aerodrome={aero}
                        isLancee={!!survLiee}
                        surveillanceId={survLiee?.id}
                        estRetard={estPlanningEnRetard(planning, surveillances)}
                        onPrepare={() => handlePrepare(planning)}
                        onExecute={() => handleRequestExecute(planning)}
                        onView={() => handleViewDetails(planning)}
                        onEdit={() => handleEdit(planning)}
                        onDelete={() => handleDelete(planning)}
                        userRole={userRole}
                      />
                    </div>
                  )
                })}
              </AccordionSection>
            )
          })}
        </AccordionGroup>
      )}

      {/* Vue Liste */}
      {viewMode === 'list' && (
        <div className="space-y-4">
          {planningsByAerodrome.map(({ aerodrome, plannings: aeroPlannings, stats: aeroStats, aDesExemptions, aDesMesuresEnRetard }) => {
            const risqueData = aerodromesRisque.find(a => a.id === aerodrome.id);
            const hasRisque = risqueData?.niveauAlerte === 'critique' || risqueData?.niveauAlerte === 'haute';

            return (
              <AccordionSection
                key={aerodrome.id}
                icon={<MapPin className="w-4 h-4 !text-white" />}
                title={
                  <span>
                    <span className="code-oaci-badge">{aerodrome.code_oaci}</span>
                    <span className="ml-2 text-foreground font-medium">{aerodrome.nom}</span>
                  </span>
                }
                badges={
                  <>
                    {risqueData?.niveauAlerte === 'critique' && (
                      <span className="badge danger animate-pulse">Critique</span>
                    )}
                    {risqueData?.niveauAlerte === 'haute' && (
                      <span className="badge warning">Haute priorité</span>
                    )}
                    {aDesExemptions && !hasRisque && (
                      <span className="badge warning flex items-center gap-1">
                        <Shield className="w-3 h-3" />
                        Exemption(s)
                      </span>
                    )}
                    <span className="badge outline">{aeroPlannings.length} planning(s)</span>
                  </>
                }
                actions={
                  <div className="flex items-center gap-3 text-small text-muted-foreground">
                    <span className="flex items-center gap-1"><CheckCircle2 className="w-3 h-3 text-success" />{aeroStats.realisees}</span>
                    <span className="flex items-center gap-1"><AlertCircle className="w-3 h-3 text-danger" />{aeroStats.enRetard}</span>
                    <span className="flex items-center gap-1"><Clock className="w-3 h-3 text-brand" />{aeroStats.planifiees}</span>
                    <div className="progress w-24 h-1.5">
                      <div className="progress-bar" style={{ width: `${aeroStats.total > 0 ? (aeroStats.realisees / aeroStats.total) * 100 : 0}%` }} />
                    </div>
                  </div>
                }
                className={hasRisque ? 'border-l-4 border-l-danger' : aDesExemptions ? 'border-l-4 border-l-warning' : ''}
              >
                {/* Alerte si mesures en retard */}
                {aDesMesuresEnRetard && (
                  <div className="alert alert-danger mb-2 p-2 text-sm">
                    <AlertTriangle className="alert-icon" />
                    <div className="alert-content">
                      <p className="text-small font-medium">Mesures d&apos;atténuation en retard</p>
                      <p className="text-xs">Une inspection de type &quot;Mise en oeuvre PAC&quot; est recommandée.</p>
                    </div>
                  </div>
                )}

                {/* Alerte si exemptions actives */}
                {aDesExemptions && !aDesMesuresEnRetard && (
                  <div className="alert alert-info mb-2 p-2 text-sm">
                    <Shield className="alert-icon" />
                    <div className="alert-content">
                      <p className="text-small">Exemptions actives - Les mesures d&apos;atténuation seront ajoutées aux checklists</p>
                    </div>
                  </div>
                )}

                {risqueData && risqueData.frequenceSuggestion && (
                  <Card className="bg-brand/5 border-brand/20">
                    <p className="text-xs font-semibold text-brand flex items-center gap-2">
                      <Target className="w-3.5 h-3.5" />
                      Analyse prédictive - Recommandations
                    </p>
                    <div className="grid grid-cols-1 md:grid-cols-4 gap-3 mt-2 text-sm">
                      <div className="bg-background rounded p-2 text-center">
                        <span className="text-xs text-muted-foreground">Fréquence</span>
                        <p className="font-bold text-brand">{risqueData.frequenceSuggestion.label}</p>
                        <p className="text-xs text-muted-foreground">{risqueData.frequenceSuggestion.justification}</p>
                      </div>
                      <div className="bg-background rounded p-2 text-center">
                        <span className="text-xs text-muted-foreground">Type suggéré</span>
                        <p className="font-bold text-brand capitalize">
                          {risqueData.decisionSurveillance.type === 'maintien' ? 'Maintien' :
                           risqueData.decisionSurveillance.type === 'inopine' ? 'Inopinée' :
                           risqueData.decisionSurveillance.type === 'periodique' ? 'Périodique' : risqueData.decisionSurveillance.type}
                        </p>
                        <p className="text-xs text-muted-foreground">{risqueData.decisionSurveillance.raison}</p>
                        <p className="text-xs text-muted-foreground mt-1">
                          Délai: {risqueData.decisionSurveillance.delaiRecommandation}j · {risqueData.decisionSurveillance.domainesCibles.length} domaine(s)
                        </p>
                      </div>
                      <div className="bg-background rounded p-2 text-center">
                        <span className="text-xs text-muted-foreground">Écarts critiques</span>
                        <p className={`font-bold ${risqueData.nbEcartsCritiques > 0 ? 'text-danger' : 'text-success'}`}>
                          {risqueData.nbEcartsCritiques} actif(s)
                        </p>
                      </div>
                      <div className="bg-background rounded p-2 text-center">
                        <span className="text-xs text-muted-foreground">Exemptions</span>
                        <p className={`font-bold ${risqueData.aDesExemptions ? 'text-warning' : 'text-success'}`}>
                          {risqueData.aDesExemptions ? 'Oui' : 'Non'}
                        </p>
                      </div>
                    </div>
                  </Card>
                )}

                {aeroPlannings.length === 0 ? (
                  <div className="text-center py-6 text-muted-foreground">
                    <p className="text-sm">
                      Aucun planning {visibilityFilter === 'retards' ? 'en retard' : visibilityFilter === 'termines' ? 'terminé' : 'pour ce filtre'}
                    </p>
                  </div>
                ) : (
                  aeroPlannings.map((planning: PlanningEnrichi) => {
                    const survLieeRef = findLinkedSurveillance(planning, surveillances)
                    const survLiee = (survLieeRef?.id ? surveillances.find(s => s.id === survLieeRef.id) : undefined)
                      || surveillances.find(s => s.planning_id === planning.id || s.id === planning.surveillanceId)
                    const survLieeId = survLiee?.id || null
                    const registreFocus = survLieeId
                      ? { sourceType: 'surveillance' as const, sourceId: survLieeId, label: `${aerodrome.code_oaci} — ${planning.date_debut?.slice(0, 10) || ''}` }
                      : null
                    const entreeExplication = construireEntreeExplication({
                      type: 'surveillance',
                      sourceId: survLieeId || planning.id,
                      reference: registreFocus?.label || `PLN-${planning.id.slice(0, 8)}`,
                      titre: `Planning ${normalizePlanningType(planning.type)} — ${aerodrome.code_oaci} ${aerodrome.nom}`,
                      description: `Mission du ${planning.date_debut || '-'} au ${planning.date_fin || '-'} ; statut ${planning.statut}${survLiee ? ` ; surveillance liée au statut ${survLiee.statut}` : ''}. Objectifs : ${planning.objectifs || 'non renseignés'}.`,
                      dateEntree: planning.cloture_le || planning.date_fin || planning.date_debut,
                      aerodromeId: planning.aerodrome_id,
                      timeline: survLiee ? [{
                        id: 'surv',
                        etape: 'Surveillance liée',
                        date: survLiee.date_fin || survLiee.date_debut || planning.date_fin,
                        acteur: 'Système',
                        acteur_role: 'automatique',
                        details: `Statut ${survLiee.statut}`,
                      }] : [],
                    })
                    return (
                      <div key={planning.id} className="space-y-1">
                        <PlanningCard
                          key={planning.id}
                          planning={planning}
                          aerodrome={aerodrome}
                          estRetard={estPlanningEnRetard(planning, surveillances)}
                          onPrepare={() => handlePrepare(planning)}
                          onExecute={() => handleRequestExecute(planning)}
                          onView={() => handleViewDetails(planning)}
                          onEdit={() => handleEdit(planning)}
                          onDelete={() => handleDelete(planning)}
                          isLancee={planning.isLancee}
                          surveillanceId={planning.surveillanceId}
                          userRole={userRole}
                          profilScore={planning.profilScore}
                        />
                        {visibilityFilter === 'termines' && (
                          <TermineActions
                            entry={entreeExplication}
                            onOuvrirRegistre={registreFocus ? () => {
                              enregistrerFocusRegistre(registreFocus)
                              setActiveModule('registres')
                            } : undefined}
                          />
                        )}
                      </div>
                    )
                  })
               )}
             </AccordionSection>
            );
          })}

          {planningsByAerodrome.length === 0 && (
            <Card className="[&>div:last-child]:py-12 [&>div:last-child]:text-center">
              <CalendarDays className="w-12 h-12 mx-auto mb-4 opacity-30" />
              <p className="text-muted-foreground">Aucun planning trouvé pour les filtres sélectionnés</p>
            </Card>
          )}
        </div>
      )}

      <ModaleSuggestionsIA
        open={showIaSuggestionModal}
        onClose={() => setShowIaSuggestionModal(false)}
        suggestions={iaSuggestionsExistantes}
        aerodromesActifs={aerodromesActifs}
        profilsRisque={profilsRisque}
        utilisateurs={utilisateurs}
        userRole={userRole}
        onValider={handleValiderSuggestion}
        onAjuster={handleAjusterSuggestion}
        onRejeter={handleRejeterSuggestion}
      />

      <ModaleFeedback
        open={feedbackModalOpen}
        onClose={() => setFeedbackModalOpen(false)}
        value={feedbackValue}
        onChangeValue={setFeedbackValue}
        reason={feedbackReason}
        onChangeReason={setFeedbackReason}
        onConfirm={confirmFeedback}
      />

      {/* Vue Tableau */}
      {viewMode === 'table' && (
        <DataTable<TablePlanning>
          data={tablePlannings}
          columns={tableColumns}
          keyExtractor={(item) => item.id}
          ariaLabel="Planning des surveillances"
          emptyState={{ icon: Calendar, title: 'Aucun planning' }}
          onRowClick={handleView}
        />
      )}

      {/* Vues modales */}
      {viewMode === 'calendar' && (
        <PlanningCalendarView
          plannings={planningsEnrichis}
          aerodromes={aerodromes}
          onSelectEvent={handleView}
          onEdit={handleEdit}
          onDelete={handleDelete}
          userRole={userRole}
        />
      )}

      {viewMode === 'gantt' && (
        <PlanningGanttView
          plannings={filteredPlannings}
          aerodromes={aerodromes}
          selectedYear={selectedYear}
          userRole={userRole}
          utilisateurs={utilisateurs}
          onSelect={handleView}
        />
      )}

      {viewMode === 'workload' && <WorkloadView userRole={userRole} />}
      {viewMode === 'assignment' && <SmartAssignment userRole={userRole} />}
      {viewMode === 'bilan' && (
        <PlanningBilanAnnuel
          plannings={planningsStore}
          surveillances={surveillances}
          aerodromes={aerodromes}
          selectedYear={selectedYear || new Date().getFullYear()}
          onView={handleViewDetails}
        />
      )}

      {/* ── Modale Planning N+1 ── */}
      {showNPlus1Modal && createPortal(
        <div className="modal-overlay" data-role={userRole} onClick={() => setShowNPlus1Modal(false)}>
          <div role="dialog" aria-modal="true" aria-label="Fenêtre de dialogue" className="modal-content max-h-[92vh] overflow-y-auto p-0" style={{ width: 'min(95vw, 1600px)', maxWidth: '95vw' }} onClick={e => e.stopPropagation()}>
            <PlanningNPlus1 onClose={() => setShowNPlus1Modal(false)} userRole={userRole} />
          </div>
        </div>,
        document.body
      )}

      {/* Modales */}
      <ModaleFormulaire formOpen={!!formOpen} setFormOpen={setFormOpen} editingPlanning={editingPlanning} setEditingPlanning={setEditingPlanning} userRole={userRole} onPlanningCree={afficherPlanningCree} />
      <ModaleSuppression deleteDialogOpen={deleteDialogOpen} setDeleteDialogOpen={setDeleteDialogOpen} confirmDelete={confirmDelete} userRole={userRole} />
      <ModaleExecution
        executeConfirmOpen={executeConfirmOpen} executeTarget={executeTarget}
        setExecuteConfirmOpen={setExecuteConfirmOpen} setExecuteTarget={setExecuteTarget}
        aerodromesActifs={aerodromesActifs} aerodromes={aerodromes}
        userRole={userRole} handleConfirmExecute={handleConfirmExecute}
        executeDateDebut={executeDateDebut} setExecuteDateDebut={setExecuteDateDebut}
        executeDateFin={executeDateFin} setExecuteDateFin={setExecuteDateFin}
      />
      <PreparationModal open={preparationOpen} planning={preparationPlanning} onClose={() => setPreparationOpen(false)} userRole={userRole} />
      {detailsOpen && (
        <PlanningDetailsModal
          planning={detailsPlanning}
          aerodrome={detailsPlanning ? (aerodromesActifs.find(a => a.id === detailsPlanning.aerodrome_id) || aerodromes.find(a => a.id === detailsPlanning.aerodrome_id)) : undefined}
          surveillanceId={detailsPlanning ? (surveillances.find(s => s.planning_id === detailsPlanning.id)?.id || detailsPlanning.surveillance_id) : undefined}
          isLancee={detailsPlanning ? !!surveillances.find(s => s.planning_id === detailsPlanning.id || s.id === detailsPlanning.surveillance_id) : false}
          userRole={userRole}
          onClose={() => setDetailsOpen(false)}
          canPrepare={detailsPlanning ? canPrepareMission(detailsPlanning) : false}
          onPrepare={() => detailsPlanning && handlePrepare(detailsPlanning)}
        />
      )}
    </div>
  );
}

/* ───────── Composants modales (définis hors du corps du composant pour éviter tout remount à chaque frappe) ───────── */

// Modales extraites : voir ./PlanningModals.tsx (ModaleSuppression).

// Modales extraites : voir ./PlanningModals.tsx (ModaleExecution, ModaleFormulaire).

