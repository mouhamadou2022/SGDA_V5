'use client';

import React, { useState, Component, useEffect } from 'react';
import { createPortal } from 'react-dom';
import SurveillanceLettre from '@/components/modules/surveillance/SurveillanceLettre';
import SurveillanceTransmission from '@/components/modules/surveillance/SurveillanceTransmission';
import { ChargerRedigerRapportModal } from '@/components/modules/surveillance/ChargerRedigerRapportModal';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { useAppStore, flattenHierarchyItems } from '@/lib/store';
import { confirmDialog } from '@/lib/confirmDialog';
import { canEditSurveillanceContent } from '@/lib/config';
import { compterElementsSGSASuivre, partieSgsEngagee } from '@/lib/workflow/ecartsRequis';
import { estChecklistSignee, type ContexteSignaturesChecklist } from '@/lib/workflow/signaturesChecklists';
import { ecartsStandardSignes } from '@/lib/workflow/signaturesEcarts';
import { deciderChecklistsSurveillance } from '@/lib/workflow/decisionChecklists';
import { getDomaineCode, expandDomaines, peutRecevoirDelegation, DOMAINES_SURVEILLANCE, type DomaineCode } from '@/lib/domaines';

// Extrait le code domaine depuis un élément de checklist_hierarchy.
// Les id sont de la forme `kit_<surveillance>_<CODE>` ; le nom peut être le label
// (ex. "Système de Gestion de la Sécurité") ou directement le code.
function extractDomaineCode(d: any): string {
  const fromId = String(d?.id || '').split('_').pop() || '';
  const code = getDomaineCode(d?.nom || '') || getDomaineCode(fromId);
  return code.toUpperCase();
}
import { SurveillanceStepper } from '@/components/modules/surveillance/SurveillanceStepper';
import { ChefDashboard } from '@/components/modules/surveillance/ChefDashboard';
import { InspecteurDelegationPanel } from '@/components/modules/surveillance/InspecteurDelegationPanel';
import { DelegationZone, type InspecteurDisponible } from '@/components/modules/surveillance/DelegationZone'
import { GroupesVerificationPanel } from '@/components/modules/surveillance/GroupesVerificationPanel'
import { DocumentsTechniquesModal } from '@/components/modules/surveillance/DocumentsTechniquesModal'
import PreparationModal from '@/components/modules/planning/PreparationModal'
import {
  estExpertTemporaire,
  accesExpertSurveillanceAutorise,
} from '@/lib/certification/perimetreExpertTemporaire'
import {
  ArrowLeft, MapPin, Calendar, Users, Eye, AlertTriangle,
  FileText, ClipboardList, ChevronRight, Shield, Mail, X, Send, Wrench, CheckCircle2, Download, Archive, FolderOpen
} from 'lucide-react';

class ErrorBoundary extends Component<{ children: React.ReactNode }, { hasError: boolean; error: Error | null }> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, error: null };
  }
  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error };
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="fixed inset-0 z-[2000] flex items-center justify-center bg-black/50">
          <div className="bg-white rounded-2xl p-6 max-w-md text-center">
            <AlertTriangle className="w-10 h-10 text-danger mx-auto mb-3" />
            <p className="font-semibold text-danger mb-1">Erreur modale</p>
            <p className="text-sm text-muted-foreground">{this.state.error?.message}</p>
            <button className="btn btn-secondary mt-4" onClick={() => this.setState({ hasError: false, error: null })}>Fermer</button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function SurveillanceDetailPage() {
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const surveillanceId = params.id as string;

  const surveillances = useAppStore(s => s.surveillances)
  const aerodromes = useAppStore(s => s.aerodromes)
  const user = useAppStore(s => s.user)
  const utilisateurs = useAppStore(s => s.utilisateurs)
  const plannings = useAppStore(s => s.plannings || [])
  const delegations = useAppStore(s => s.delegations || [])
  const ecarts = useAppStore(s => s.ecarts)
  const getExemptionsActives = useAppStore(s => s.getExemptionsActives);
  const passerEtapeSuivante = useAppStore(s => s.passerEtapeSuivante);
  const reparerEcartsManquants = useAppStore(s => s.reparerEcartsManquants);
  const ecartsRedaction = useAppStore(s => s.ecartsRedaction);
  const addNotification = useAppStore(s => s.addNotification);
  const ensureSurveillanceDetails = useAppStore(s => s.ensureSurveillanceDetails);
  const [stepperAction, setStepperAction] = useState<string | null>(null);
  const [showLettreModal, setShowLettreModal] = useState(false);
  const [showRapportModal, setShowRapportModal] = useState(false);
  const [showTransmissionModal, setShowTransmissionModal] = useState(false);
  const [isRepairing, setIsRepairing] = useState(false);
  const [repairResult, setRepairResult] = useState<{ repaired: number; message: string } | null>(null);
  const [showSgsChoice, setShowSgsChoice] = useState<'checklist' | 'ecarts' | null>(null);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [exportingDocx, setExportingDocx] = useState(false);
  const [showDelegationZone, setShowDelegationZone] = useState(false);
  const [showPreparationModal, setShowPreparationModal] = useState(false);
  const [showDocumentsTechniques, setShowDocumentsTechniques] = useState(false);

  // ── data-role sur body pour les variables CSS de rôle (btn-primary, bg-brand…) ──
  useEffect(() => {
    if (user?.role) {
      document.body.setAttribute('data-role', user.role);
      return () => { document.body.removeAttribute('data-role'); };
    }
  }, [user?.role]);

  // Auto-ouvrir la modale rapport si paramètre `ouvrirRapport=1` dans l'URL
  useEffect(() => {
    if (searchParams.get('ouvrirRapport') === '1') {
      setShowRapportModal(true);
    }
  }, [searchParams]);

  // Hydratation ciblée des champs lourds (checklist_hierarchy, rapport_html)
  useEffect(() => {
    if (surveillanceId) void ensureSurveillanceDetails(surveillanceId);
  }, [surveillanceId, ensureSurveillanceDetails]);

  const surveillance = surveillances.find(s => s.id === surveillanceId);
  const aerodrome = aerodromes.find(a => a.id === surveillance?.aerodrome_id);
  const expertTemporaire = estExpertTemporaire(user);
  const accesExpertAutorise = accesExpertSurveillanceAutorise(user, surveillanceId);
  const planningLie = plannings.find(p => p.id === surveillance?.planning_id || p.surveillance_id === surveillanceId);
  const exemptionsActives = surveillance ? getExemptionsActives(surveillance.aerodrome_id) : [];
  // Lecture seule stricte : dès qu'une équipe est désignée, seuls le chef et les
  // membres éditent (l'admin ANACIM et les autres inspecteurs consultent).
  const equipeReadOnly = !canEditSurveillanceContent(surveillance?.chef_id, surveillance?.equipe_ids || [], user?.id);

  // Étape « écarts » sans objet : aucun item NS/NV, aucun écart (brouillon ou
  // officiel) et aucun élément SGS à traiter. Le stepper affiche alors l'étape
  // comme franchie sans rédaction.
  const itemsNSNVCount = React.useMemo(() => {
    if (!surveillance) return 0;
    const items = flattenHierarchyItems((surveillance.checklist_hierarchy || []) as never);
    return items.filter(i => i.resultat === 'NS' || i.resultat === 'NV').length;
  }, [surveillance]);
  const ecartsLiesCount = React.useMemo(
    () =>
      ecarts.filter(e => e.surveillance_id === surveillanceId).length +
      ecartsRedaction.filter(e => e.surveillance_id === surveillanceId).length,
    [ecarts, ecartsRedaction, surveillanceId],
  );
  const sansEcarts = React.useMemo(
    () =>
      !!surveillance &&
      !['suivi_ecarts', 'mise_oeuvre_pac'].includes(surveillance.type) &&
      itemsNSNVCount === 0 &&
      ecartsLiesCount === 0 &&
      compterElementsSGSASuivre(surveillance.sgs_evaluation_prepa) === 0,
    [surveillance, itemsNSNVCount, ecartsLiesCount],
  );

  // Inspecteurs délégables (membres de l'équipe, titulaires/principaux
  // uniquement — observateurs exclus, règle peutRecevoirDelegation).
  const fichesInspecteurs = useAppStore(s => s.inspecteurs);
  const inspecteursDisponibles: InspecteurDisponible[] = React.useMemo(() => {
    const equipeIds = new Set(surveillance?.equipe_ids || []);
    return utilisateurs
      .filter(u => equipeIds.has(u.id) && peutRecevoirDelegation(fichesInspecteurs, u))
      .map(u => {
        const comps = new Set<string>();
        (u.competences || []).forEach((c: { domaine?: string } | string) => {
          const d = typeof c === 'string' ? c : c?.domaine;
          if (!d) return;
          const expanded: Record<string, string[]> = {
            'AGA/EXPLOIT': ['SGS', 'COP', 'OPS'],
            'AGA/GENIE_CIV': ['PHY', 'OLS'],
            'AGA/GENIE_ELEC': ['ELEC', 'MFP'],
            'AGA/SLI_RA': ['SLI', 'RA'],
          };
          if (expanded[d]) expanded[d].forEach(e => comps.add(e));
          else comps.add(d);
        });
        (u.specialites || []).forEach(s => comps.add(s));
        return {
          id: u.id,
          prenom: u.prenom,
          nom: u.nom,
          competences: [...comps],
          chargeActuelle: 0,
          estChef: u.id === (surveillance?.chef_id ?? ''),
          estDisponible: u.statut === 'actif' || !u.statut,
          derniereActivite: u.last_login,
        };
      });
  }, [utilisateurs, fichesInspecteurs, surveillance?.chef_id, surveillance?.equipe_ids]);

  // Codes de la portée de la surveillance (étendue si AGA/AGA-xxx) pour filtrer
  // les domaines proposés dans la zone de délégation.
  const porteeCodes: Set<string> = React.useMemo(() => {
    return new Set(expandDomaines(surveillance?.portee || []).map(c => c.toUpperCase()));
  }, [surveillance?.portee]);

  // Domaines délégables : on agrège les sections de `checklist_hierarchy` par
  // code domaine (un maintien contient plusieurs sections pour un même code :
  // OPS/SGS…). Sans agrégation, le chef voyait 19 cartes dupliquées « OPS ».
  const domainesDelegables = React.useMemo(() => {
    const parCode = new Map<string, {
      id: string; nom: string; domaine: DomaineCode;
      itemsCount: number; itemsIds: string[]; priorite: 'moyenne';
    }>();
    // Tous les domaines de la portée sont délégables, même si le template du
    // Kit Inspecteur ne contient pas (encore) de section pour ce domaine
    // (ex. SGS porté par l'évaluation PAOE, ELEC/COP sans section QSC) :
    // le chef d'équipe doit pouvoir répartir chaque domaine de la mission.
    const ordre = DOMAINES_SURVEILLANCE.map(d => String(d.code).toUpperCase());
    const codesPortee = [...porteeCodes].sort((a, b) => {
      const ia = ordre.indexOf(a); const ib = ordre.indexOf(b);
      return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib) || a.localeCompare(b);
    });
    for (const code of codesPortee) {
      parCode.set(code, {
        id: code,
        nom: code,
        domaine: code as DomaineCode,
        itemsCount: 0,
        itemsIds: [],
        priorite: 'moyenne',
      });
    }
    for (const d of (surveillance?.checklist_hierarchy || [])) {
      const code = extractDomaineCode(d);
      if (!porteeCodes.has(code)) continue;
      const ids: string[] = [
        ...((d.items || []).map((i: any) => i?.id)),
        ...((d.sousDomaines || []).flatMap((sd: any) => [
          ...((sd.items || []).map((i: any) => i?.id)),
          ...((sd.sousSousDomaines || []).flatMap((ssd: any) => (ssd.items || []).map((i: any) => i?.id))),
        ])),
      ].filter((id): id is string => Boolean(id));
      const existant = parCode.get(code);
      if (existant) {
        existant.itemsIds.push(...ids);
        existant.itemsCount = existant.itemsIds.length;
      } else {
        parCode.set(code, {
          id: code,
          nom: code,
          domaine: code as DomaineCode,
          itemsCount: ids.length,
          itemsIds: ids,
          priorite: 'moyenne',
        });
      }
    }
    // Dédoublonne les items (une même section peut apparaître dans 2 blocs).
    return [...parCode.values()].map(d => {
      const uniques = [...new Set(d.itemsIds)];
      return { ...d, itemsIds: uniques, itemsCount: uniques.length };
    });
  }, [surveillance?.checklist_hierarchy, porteeCodes]);

  // ── Prérequis transmission ──────────────────────────────────────────────────
  const STATUT_ORDER_MAP: Record<string, number> = {
    planifiee: 0, en_cours: 1, checklist_signee: 2,
    ecarts_signes: 3, rapport_signe: 4, lettre_signee: 5,
    transmise: 6, archivee: 6,
  };
  const currentStatutOrder = STATUT_ORDER_MAP[surveillance?.statut ?? ''] ?? 0;
  const checklistSignee  = currentStatutOrder >= 2;
  const ecartsTraites    = currentStatutOrder >= 3;
  const rapportSigne     = currentStatutOrder >= 4;
  const lettreSigneeDG   = !!surveillance?.lettre_signee_url;

  const handleTransmettre = async (data: { dateLimitePAC: string; messagePersonnalise: string; dateTransmission: string }): Promise<boolean> => {
    if (!surveillance) return false;
    // passerEtapeSuivante convertit ecartsRedaction → écarts officiels (avec fallback Supabase),
    // passe à 'transmise', pose transmitted_at + date_fin et lance la publication PDF en
    // arrière-plan. En cas de blocage, on affiche la raison et on n'envoie pas.
    const res = await passerEtapeSuivante(surveillanceId);
    if (!res.ok) {
      addNotification({
        user_id: user?.id || '',
        type: 'danger',
        title: 'Transmission impossible',
        message: res.raison || 'Les conditions de transmission ne sont pas réunies',
        canal: 'in_app',
      });
      return false;
    }
    addNotification({
      user_id: user?.id || '',
      type: 'success',
      title: 'Dossier transmis',
      message: `Le dossier de ${aerodrome?.code_oaci ?? 'l\'aérodrome'} a été transmis au portail exploitant.`,
      canal: 'in_app',
    });
    setShowTransmissionModal(false);
    return true;
  };

  // Navigation checklist avec logique SGS
  const navigateToChecklist = (type: 'standard' | 'sgs' | 'suivi' | 'pac' | 'mixte' | 'aucune') => {
    router.push(`/surveillance/${surveillanceId}/checklist?type=${type}`);
  };

  const handleChecklistAction = () => {
    if (!surveillance) return;
    // Décision centralisée (mission, portée SGS, briques déjà renseignées).
    // Maintien / audit complet → module mixte ; missions dédiées → checklist
    // unique ; SGS seul → évaluation PAOE ; sinon standard.
    const decision = deciderChecklistsSurveillance({
      type: surveillance.type,
      portee: surveillance.portee,
      ecartsActifs: ecarts.filter(
        e => e.aerodrome_id === surveillance.aerodrome_id && e.statut !== 'cloture',
      ),
      checklistsPersistees: {
        suivi_ecarts: (surveillance.checklist_suivi_ecarts?.items?.length ?? 0) > 0,
        pac: (surveillance.checklist_pac?.items?.length ?? 0) > 0,
      },
    });
    if (decision.mode === 'mixte') {
      navigateToChecklist('mixte');
      return;
    }
    if (decision.mode === 'suivi') {
      navigateToChecklist('suivi');
      return;
    }
    if (decision.mode === 'pac') {
      navigateToChecklist('pac');
      return;
    }
    if (decision.mode === 'aucune') {
      navigateToChecklist('aucune');
      return;
    }
    if (decision.mode === 'sgs') {
      navigateToChecklist('sgs');
      return;
    }

    // Checklist standard : sur une portée SGS mixte, proposer le choix
    // Standard/SGS (sauf si une seule partie reste à signer).
    const portee = surveillance.portee || [];
    const sgsPresent = portee.includes('SGS');
    if (sgsPresent) {
      const st = useAppStore.getState();
      const ctx: ContexteSignaturesChecklist = {
        utilisateurs: st.utilisateurs,
        inspecteurs: st.inspecteurs,
        ecarts: st.ecarts,
        delegations: st.delegations,
      };
      const standardSignee = estChecklistSignee(surveillance, 'standard', ctx);
      const sgsSignee = !!surveillance.sgs_evaluation_signee_le;
      if (standardSignee && !sgsSignee) {
        navigateToChecklist('sgs');
        return;
      }
      if (sgsSignee && !standardSignee) {
        navigateToChecklist('standard');
        return;
      }
      setShowSgsChoice('checklist');
      return;
    }
    navigateToChecklist('standard');
  };

  if (!accesExpertAutorise) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-center p-8">
          <div className="w-20 h-20 mx-auto mb-4 rounded-full bg-danger/10 flex items-center justify-center">
            <Shield className="w-10 h-10 text-danger" />
          </div>
          <p className="text-lg font-medium text-foreground mb-2">Accès limité à votre mission</p>
          <p className="text-sm text-muted-foreground mb-4">Votre accès temporaire d’expert externe ne couvre que la surveillance de votre mission en cours.</p>
          <button onClick={() => router.push('/')} className="btn btn-primary">Retour à l’espace mission</button>
        </div>
      </div>
    );
  }

  if (!surveillance) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-center p-8">
          <div className="w-20 h-20 mx-auto mb-4 rounded-full bg-danger/10 flex items-center justify-center">
            <AlertTriangle className="w-10 h-10 text-danger" />
          </div>
          <p className="text-lg font-medium text-foreground mb-2">Surveillance non trouvée</p>
          <button onClick={() => router.push('/')} className="btn btn-primary">
            Retour à la liste
          </button>
        </div>
      </div>
    );
  }

  // Hiérarchie en cours de chargement (chargement initial allégé)
  if (surveillance.checklist_hierarchy === undefined) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center" role="status" aria-live="polite">
        <div className="text-center space-y-3">
          <div className="w-10 h-10 mx-auto rounded-full border-2 border-brand border-t-transparent animate-spin" aria-hidden="true" />
          <p className="text-sm text-muted-foreground">Chargement de la surveillance…</p>
        </div>
      </div>
    );
  }

  // Pour la portée SGS-only, les écarts sont sur la page dédiée /ecarts/sgs
  const isSgsOnly = (surveillance.portee || []).length === 1 && surveillance.portee?.[0] === 'SGS';
  const hasSGS = (surveillance.portee || []).includes('SGS');
  const ecartsRoute = isSgsOnly
    ? `/surveillance/${surveillanceId}/ecarts/sgs`
    : `/surveillance/${surveillanceId}/ecarts`;

  // Ouvre les écarts d'une portée mixte en redirigeant vers la partie restante
  // (ou vers le module de choix si les deux parties restent à traiter / à consulter).
  const openEcarts = () => {
    // La partie SGS n'est « active » que si une évaluation PAOE a produit des
    // éléments à suivre (ou si les écarts SGS ont déjà été signés). Sinon une
    // portée incluant SGS sans évaluation PAOE ne doit pas bloquer l'accès aux
    // écarts standard par une redirection vers /ecarts/sgs.
    if (hasSGS && !isSgsOnly && partieSgsEngagee(surveillance)) {
      // Signature standard complète exigée (tous les délégués qualifiés + chef) :
      // une signature partielle ne doit pas rediriger vers les écarts SGS.
      const standardSignee = ecartsStandardSignes(surveillance, {
        utilisateurs,
        inspecteurs: fichesInspecteurs,
        delegations,
        plannings,
      });
      const sgsSignee = !!surveillance.sgs_ecarts_signes_le;
      if (standardSignee && !sgsSignee) {
        router.push(`/surveillance/${surveillanceId}/ecarts/sgs`);
        return;
      }
      if (sgsSignee && !standardSignee) {
        router.push(`/surveillance/${surveillanceId}/ecarts`);
        return;
      }
      setShowSgsChoice('ecarts');
    } else {
      router.push(ecartsRoute);
    }
  };

  const handleEcartClick = () => {
    openEcarts();
  };

  const etapeRoutes: Record<string, string> = {
    planifiee: `/surveillance/${surveillanceId}/checklist`,
    en_cours: `/surveillance/${surveillanceId}/checklist`,
    checklist_signee: ecartsRoute,
    ecarts_signes: '__rapport__',
    rapport_signe: '__lettre__',
    lettre_signee: '__transmission__',
    transmise: '__transmission__',
  };

  const STATUTS_RAPPORT_FINALISE = ['rapport_signe', 'lettre_signee', 'transmise', 'archivee'];

  /** Archive une surveillance transmise : uniquement quand tous ses écarts sont clôturés. */
  const handleArchiverSurveillance = async () => {
    if (!surveillance) return;
    const ouverts = ecarts.filter(e => e.surveillance_id === surveillanceId && e.statut !== 'cloture');
    if (ouverts.length > 0) {
      addNotification({
        user_id: user?.id || '',
        type: 'warning',
        title: 'Archivage impossible',
        message: `${ouverts.length} écart(s) de cette surveillance ne sont pas clôturés.`,
        canal: 'in_app',
      });
      return;
    }
    const ok = await confirmDialog({
      title: 'Archiver la surveillance',
      message: `Archiver la surveillance ${surveillance.id} ?\n\nElle restera consultable dans les archives et au registre officiel.`,
      confirmLabel: 'Archiver',
      variant: 'warning',
    });
    if (!ok) return;
    const res = await passerEtapeSuivante(surveillanceId);
    if (res?.ok) {
      addNotification({
        user_id: user?.id || '',
        type: 'success',
        title: 'Surveillance archivée',
        message: 'La surveillance est archivée et reste consultable par l\'exploitant.',
        canal: 'in_app',
      });
    }
  };

  const handleEtapeClick = (etape: string) => {
    // Clic sur "Rapport signé" avant que le rapport soit finalisé → modal de création
    if (etape === 'rapport_signe' && !STATUTS_RAPPORT_FINALISE.includes(surveillance.statut)) {
      if (equipeReadOnly) { router.push(`/surveillance/${surveillanceId}/rapport`); return; }
      setShowRapportModal(true);
      return;
    }
    // Clic sur "Lettre signée" depuis le stepper → ouvre la lettre
    if (etape === 'lettre_signee' && surveillance.statut === 'rapport_signe') {
      if (equipeReadOnly) { router.push(`/surveillance/${surveillanceId}/rapport`); return; }
      setShowLettreModal(true);
      return;
    }
    const route = etapeRoutes[etape];
    if (!route) return;
    if (route === '__lettre__') { if (equipeReadOnly) { router.push(`/surveillance/${surveillanceId}/rapport`); return; } setShowLettreModal(true); return; }
    if (route === '__rapport__') { if (equipeReadOnly) { router.push(`/surveillance/${surveillanceId}/rapport`); return; } setShowRapportModal(true); return; }
    if (route === '__transmission__') { if (equipeReadOnly) { router.push(`/surveillance/${surveillanceId}/rapport`); return; } setShowTransmissionModal(true); return; }
    // Écarts avec SGS mixte → redirection intelligente vers la partie restante
    if (route === ecartsRoute && hasSGS && !isSgsOnly) {
      openEcarts();
      return;
    }
    router.push(route);
  };

  const handleExportChecklistPDF = async () => {
    if (!surveillance?.checklist_hierarchy?.length) return
    setExportingPdf(true)
    try {
      const oaci = aerodrome?.code_oaci || ''
      const { exportChecklistPDF } = await import('@/lib/services/exportChecklist')
      await exportChecklistPDF(surveillance.checklist_hierarchy as any[], {
        titre: `Checklist - ${oaci}`,
        code: surveillanceId?.slice(0, 12) || 'checklist',
        portee: (surveillance.portee || []),
      })
    } finally {
      setExportingPdf(false)
    }
  }

  const handleExportChecklistDOCX = async () => {
    if (!surveillance?.checklist_hierarchy?.length) return
    setExportingDocx(true)
    try {
      const oaci = aerodrome?.code_oaci || ''
      const { exportChecklistDOCX } = await import('@/lib/services/documentTemplater')
      await exportChecklistDOCX(surveillance.checklist_hierarchy as any[], {
        titre: `Checklist - ${oaci}`,
        code: surveillanceId?.slice(0, 12) || 'checklist',
        portee: (surveillance.portee || []),
        aerodrome: aerodrome?.nom || '',
      })
    } finally {
      setExportingDocx(false)
    }
  }

  const getStatutBadge = (statut: string) => {
    const map: Record<string, string> = {
      planifiee: 'badge neutral',
      en_cours: 'badge warning',
      checklist_signee: 'badge primary',
      ecarts_signes: 'badge primary',
      rapport_signe: 'badge success',
      lettre_signee: 'badge success',
      transmise: 'badge success',
      archivee: 'badge neutral',
    };
    return map[statut] || 'badge neutral';
  };

  const getStatutLabel = (statut: string) => {
    const map: Record<string, string> = {
      planifiee: 'Planifiée',
      en_cours: 'En cours',
      checklist_signee: 'Checklist signée',
      ecarts_signes: 'Écarts signés',
      rapport_signe: 'Rapport signé',
      lettre_signee: 'Lettre signée',
      transmise: 'Transmise',
      archivee: 'Archivée',
    };
    return map[statut] || statut;
  };

  const equipeNoms = (surveillance.equipe_ids || [])
    .filter(id => {
      const u = utilisateurs.find(x => x.id === id)
      return u?.type_inspecteur !== 'expert_externe'
    })
    .map(id => {
      const u = utilisateurs.find(x => x.id === id);
      return `${u?.prenom || ''} ${u?.nom || ''}`.trim() || id;
    });

  const chefNom = surveillance.chef_id ? (() => {
    const chef = useAppStore.getState().utilisateurs.find(u => u.id === surveillance.chef_id);
    return `${chef?.prenom || ''} ${chef?.nom || ''}`.trim() || surveillance.chef_id;
  })() : 'Non assigné';

  return (
    <div className="min-h-screen bg-gray-50" data-role={user?.role} data-module="surveillance-detail">
      {/* Header */}
      <div className="bg-white border-b border-border sticky top-0 z-10 shadow-sm">
        <div className="container mx-auto px-6 py-4">
          <div className="flex items-center justify-between flex-wrap gap-4">
            <div className="flex items-center gap-4">
              <button
                onClick={() => router.push('/')}
                className="btn btn-secondary btn-sm gap-2"
              >
                <ArrowLeft className="w-4 h-4" />
                Retour
              </button>
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-brand-soft flex items-center justify-center">
                  <Eye className="w-5 h-5 text-brand" />
                </div>
                <div>
                  <h1 className="text-xl font-bold text-foreground">
                    {aerodrome?.code_oaci} — {aerodrome?.nom}
                  </h1>
                  <div className="flex items-center gap-3 mt-0.5 flex-wrap">
                    <span className="badge outline text-xs">
                      {surveillance.type.replace(/_/g, ' ')}
                    </span>
                    <span className={getStatutBadge(surveillance.statut)}>
                      {getStatutLabel(surveillance.statut)}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Contenu */}
      <div className="container mx-auto px-6 py-6">
        {/* Infos g?n?rales */}
        <div className="card border-border mb-6">
          <div className="card-content p-5">
            <h2 className="text-base font-semibold text-foreground mb-4 flex items-center gap-2">
              <MapPin className="w-4 h-4 text-brand" />
              Informations
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="flex items-center gap-3">
                <MapPin className="w-4 h-4 text-muted-foreground" />
                <div>
                  <p className="text-xs text-muted-foreground">Aérodrome</p>
                  <p className="text-sm font-medium">{aerodrome?.code_oaci} — {aerodrome?.nom}</p>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <Eye className="w-4 h-4 text-muted-foreground" />
                <div>
                  <p className="text-xs text-muted-foreground">Type</p>
                  <p className="text-sm font-medium">{surveillance.type.replace(/_/g, ' ')}</p>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <Calendar className="w-4 h-4 text-muted-foreground" />
                <div>
                  <p className="text-xs text-muted-foreground">Date</p>
                  <p className="text-sm font-medium">
                    {new Date(surveillance.date_debut).toLocaleDateString('fr-FR')}
                    {surveillance.date_fin && ` → ${new Date(surveillance.date_fin).toLocaleDateString('fr-FR')}`}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <Users className="w-4 h-4 text-muted-foreground" />
                <div>
                  <p className="text-xs text-muted-foreground">Chef d'équipe</p>
                  <p className="text-sm font-medium">{chefNom}</p>
                </div>
              </div>
            </div>

            {equipeNoms.length > 0 && (
              <div className="mt-4 pt-4 border-t border-border">
                <p className="text-xs text-muted-foreground mb-2">Équipe d'inspection</p>
                <div className="flex flex-wrap gap-2">
                  {equipeNoms.map((nom, i) => (
                    <span key={i} className="badge outline text-xs">{nom}</span>
                  ))}
                </div>
              </div>
            )}

            {exemptionsActives.length > 0 && (
              <div className="mt-4 pt-4 border-t border-border">
                <div className="flex items-center gap-2 mb-2">
                  <Shield className="w-4 h-4 text-warning" />
                  <p className="text-xs font-semibold text-foreground">Exemptions actives</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {exemptionsActives.map(e => (
                    <span key={e.id} className="badge warning text-xs">{e.reference}</span>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Colonne gauche: Stepper */}
          <div className="lg:col-span-1">
            {/* Le `sticky` doit rester sur un wrapper : `.card` force
                `position: relative` et `top-24` décalait alors la carte de 96 px. */}
            <div className="sticky top-24">
              <div className="card border-border">
                <div className="card-content p-5">
                  <SurveillanceStepper
                    surveillance={surveillance}
                    onEtapeClick={handleEtapeClick}
                    sansEcarts={sansEcarts}
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Colonne droite: Actions */}
          <div className="lg:col-span-2 space-y-6">
            {/* Actions rapides */}
            <div className="card border-border">
              <div className="card-content p-5">
                <h2 className="text-base font-semibold text-foreground mb-4 flex items-center gap-2">
                  <ChevronRight className="w-4 h-4 text-brand" />
                  Actions
                </h2>
                <div className="flex flex-col gap-3">

                  {/* ── Espace expert externe temporaire : accès limité aux seuls besoins de la mission ── */}
                  {expertTemporaire && (
                    <div className="rounded-xl border border-brand/25 bg-brand-soft/10 p-3 space-y-2">
                      <p className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                        <Shield className="w-3.5 h-3.5 text-brand" />
                        Espace expert — accès temporaire de mission
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        Accès limité au périmètre requis : préparation, checklist, documents techniques, rédaction des écarts et rapport final.
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => setShowPreparationModal(true)}
                          disabled={!planningLie}
                          className="btn btn-sm btn-secondary justify-start gap-2 disabled:opacity-50"
                        >
                          <ClipboardList className="w-4 h-4" /> Préparation
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowDocumentsTechniques(true)}
                          className="btn btn-sm btn-secondary justify-start gap-2"
                        >
                          <FolderOpen className="w-4 h-4" /> Documents techniques
                        </button>
                        <button
                          type="button"
                          onClick={handleChecklistAction}
                          className="btn btn-sm btn-secondary justify-start gap-2"
                        >
                          <ClipboardList className="w-4 h-4" /> Checklist
                        </button>
                        <button
                          type="button"
                          onClick={handleEcartClick}
                          className="btn btn-sm btn-secondary justify-start gap-2"
                        >
                          <AlertTriangle className="w-4 h-4" /> Rédaction des écarts
                        </button>
                        <button
                          type="button"
                          onClick={() => router.push(`/surveillance/${surveillanceId}/rapport`)}
                          className="btn btn-sm btn-primary justify-start gap-2 sm:col-span-2"
                        >
                          <FileText className="w-4 h-4" /> Rapport final
                        </button>
                      </div>
                    </div>
                  )}

                  {!expertTemporaire && (<>

                  {/* ── planifiee / en_cours ── */}
                  {(surveillance.statut === 'planifiee' || surveillance.statut === 'en_cours') && (
                    <button
                      onClick={handleChecklistAction}
                      className="btn btn-primary w-full justify-start gap-3"
                    >
                      <ClipboardList className="w-5 h-5 flex-shrink-0" />
                      <span>Ouvrir la checklist</span>
                    </button>
                  )}

                  {/* ── checklist_signee ── */}
                  {surveillance.statut === 'checklist_signee' && (
                    <>
                      <button
                        onClick={handleEcartClick}
                        className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl transition-all duration-200 cursor-pointer ${
                          equipeReadOnly
                            ? 'border-2 border-border bg-muted hover:bg-brand/10 hover:border-brand/40 hover:text-brand text-foreground font-semibold text-sm'
                            : 'btn btn-primary justify-start gap-3'
                        }`}
                      >
                        <AlertTriangle className="w-5 h-5 flex-shrink-0" />
                        <span>{equipeReadOnly ? 'Voir les écarts' : 'Rédiger les écarts'}</span>
                      </button>
                      <div className="flex gap-2">
                        <button onClick={handleExportChecklistPDF} disabled={exportingPdf}
                          className="btn btn-secondary flex-1 gap-2 text-sm disabled:opacity-50">
                          {exportingPdf ? <span className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" /> : <Download className="w-4 h-4" />}
                          PDF
                        </button>
                        <button onClick={handleExportChecklistDOCX} disabled={exportingDocx}
                          className="btn btn-secondary flex-1 gap-2 text-sm disabled:opacity-50">
                          {exportingDocx ? <span className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" /> : <FileText className="w-4 h-4" />}
                          Word
                        </button>
                      </div>
                      <button
                        onClick={handleChecklistAction}
                        className="btn btn-secondary w-full justify-start gap-3"
                      >
                        <ClipboardList className="w-5 h-5 flex-shrink-0" />
                        <span>Voir la checklist</span>
                      </button>
                    </>
                  )}

                  {/* ── ecarts_signes ── */}
                  {surveillance.statut === 'ecarts_signes' && (
                    <>
                      {!equipeReadOnly && (
                      <button
                        onClick={() => setShowRapportModal(true)}
                        className="btn btn-primary w-full justify-start gap-3"
                      >
                        <FileText className="w-5 h-5 flex-shrink-0" />
                        <span>Rédiger le rapport</span>
                      </button>
                      )}
                      <button
                        onClick={() => router.push(`/surveillance/${surveillanceId}/rapport`)}
                        className="btn btn-secondary w-full justify-start gap-3"
                      >
                        <FileText className="w-5 h-5 flex-shrink-0" />
                        <span>Voir le rapport</span>
                      </button>
                      <div className="flex gap-2">
                        <button onClick={handleExportChecklistPDF} disabled={exportingPdf}
                          className="btn btn-secondary flex-1 gap-2 text-sm disabled:opacity-50">
                          {exportingPdf ? <span className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" /> : <Download className="w-4 h-4" />} PDF
                        </button>
                        <button onClick={handleExportChecklistDOCX} disabled={exportingDocx}
                          className="btn btn-secondary flex-1 gap-2 text-sm disabled:opacity-50">
                          {exportingDocx ? <span className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" /> : <FileText className="w-4 h-4" />} Word
                        </button>
                      </div>
                      <button
                        onClick={handleEcartClick}
                        className="btn btn-secondary w-full justify-start gap-3"
                      >
                        <AlertTriangle className="w-5 h-5 flex-shrink-0" />
                        <span>Voir les écarts</span>
                      </button>
                      <button
                        onClick={handleChecklistAction}
                        className="btn btn-secondary w-full justify-start gap-3"
                      >
                        <ClipboardList className="w-5 h-5 flex-shrink-0" />
                        <span>Voir la checklist</span>
                      </button>
                    </>
                  )}

                  {/* ── écarts_signes avec rapport (écarts_signes déjà traité plus haut) ── */}

                  {/* ── rapport_signe ── */}
                  {surveillance.statut === 'rapport_signe' && (
                    <>
                      {!equipeReadOnly && (
                      <button
                        onClick={() => setShowLettreModal(true)}
                        className="btn btn-primary w-full justify-start gap-3"
                      >
                        <Mail className="w-5 h-5 flex-shrink-0" />
                        <span>Lettre de transmission</span>
                      </button>
                      )}
                      <button
                        onClick={() => router.push(`/surveillance/${surveillanceId}/rapport`)}
                        className="btn btn-secondary w-full justify-start gap-3"
                      >
                        <FileText className="w-5 h-5 flex-shrink-0" />
                        <span>Voir le rapport</span>
                      </button>
                      <button
                        onClick={handleEcartClick}
                        className="btn btn-secondary w-full justify-start gap-3"
                      >
                        <AlertTriangle className="w-5 h-5 flex-shrink-0" />
                        <span>Voir les écarts</span>
                      </button>
                      <div className="flex gap-2">
                        <button onClick={handleExportChecklistPDF} disabled={exportingPdf}
                          className="btn btn-secondary flex-1 gap-2 text-sm disabled:opacity-50">
                          {exportingPdf ? <span className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" /> : <Download className="w-4 h-4" />} PDF
                        </button>
                        <button onClick={handleExportChecklistDOCX} disabled={exportingDocx}
                          className="btn btn-secondary flex-1 gap-2 text-sm disabled:opacity-50">
                          {exportingDocx ? <span className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" /> : <FileText className="w-4 h-4" />} Word
                        </button>
                      </div>
                      <button
                        onClick={handleChecklistAction}
                        className="btn btn-secondary w-full justify-start gap-3"
                      >
                        <ClipboardList className="w-5 h-5 flex-shrink-0" />
                        <span>Voir la checklist</span>
                      </button>
                    </>
                  )}

                  {/* ── lettre_signee → transmission ── */}
                  {surveillance.statut === 'lettre_signee' && (
                    <>
                      {!equipeReadOnly && (
                      <button
                        onClick={() => setShowTransmissionModal(true)}
                        className="btn btn-primary w-full justify-start gap-3"
                      >
                        <Send className="w-5 h-5 flex-shrink-0" />
                        <span>Transmettre au portail exploitant</span>
                      </button>
                      )}
                      <button
                        onClick={() => setShowLettreModal(true)}
                        className="btn btn-secondary w-full justify-start gap-3"
                      >
                        <Mail className="w-5 h-5 flex-shrink-0" />
                        <span>Voir la lettre de transmission</span>
                      </button>
                      <button
                        onClick={() => router.push(`/surveillance/${surveillanceId}/rapport`)}
                        className="btn btn-secondary w-full justify-start gap-3"
                      >
                        <FileText className="w-5 h-5 flex-shrink-0" />
                        <span>Voir le rapport</span>
                      </button>
                      <button
                        onClick={handleEcartClick}
                        className="btn btn-secondary w-full justify-start gap-3"
                      >
                        <AlertTriangle className="w-5 h-5 flex-shrink-0" />
                        <span>Voir les écarts</span>
                      </button>
                      <div className="flex gap-2">
                        <button onClick={handleExportChecklistPDF} disabled={exportingPdf}
                          className="btn btn-secondary flex-1 gap-2 text-sm disabled:opacity-50">
                          {exportingPdf ? <span className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" /> : <Download className="w-4 h-4" />} PDF
                        </button>
                        <button onClick={handleExportChecklistDOCX} disabled={exportingDocx}
                          className="btn btn-secondary flex-1 gap-2 text-sm disabled:opacity-50">
                          {exportingDocx ? <span className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" /> : <FileText className="w-4 h-4" />} Word
                        </button>
                      </div>
                      <button
                        onClick={handleChecklistAction}
                        className="btn btn-secondary w-full justify-start gap-3"
                      >
                        <ClipboardList className="w-5 h-5 flex-shrink-0" />
                        <span>Voir la checklist</span>
                      </button>
                    </>
                  )}

                  {/* ── transmise / archivee ── lecture seule ── */}
                  {(surveillance.statut === 'transmise' || surveillance.statut === 'archivee') && (
                    <>
                      <button
                        onClick={() => router.push(`/surveillance/${surveillanceId}/rapport`)}
                        className="btn btn-secondary w-full justify-start gap-3"
                      >
                        <FileText className="w-5 h-5 flex-shrink-0" />
                        <span>Voir le rapport</span>
                      </button>
                      <button
                        onClick={handleEcartClick}
                        className="btn btn-secondary w-full justify-start gap-3"
                      >
                        <AlertTriangle className="w-5 h-5 flex-shrink-0" />
                        <span>Voir les écarts</span>
                      </button>
                      <button
                        onClick={handleChecklistAction}
                        className="btn btn-secondary w-full justify-start gap-3"
                      >
                        <ClipboardList className="w-5 h-5 flex-shrink-0" />
                        <span>Voir la checklist</span>
                      </button>

                      {/* Archivage explicite : chef ou admin, une fois tous les écarts clôturés */}
                      {surveillance.statut === 'transmise' && !equipeReadOnly &&
                       (user?.id === surveillance.chef_id || user?.role === 'admin') && (() => {
                        const ouverts = ecarts.filter(
                          e => e.surveillance_id === surveillanceId && e.statut !== 'cloture',
                        ).length;
                        return (
                          <button
                            onClick={handleArchiverSurveillance}
                            disabled={ouverts > 0}
                            title={ouverts > 0
                              ? `Archivage impossible : ${ouverts} écart(s) non clôturé(s)`
                              : 'Archiver définitivement cette surveillance'}
                            className="btn btn-primary w-full justify-start gap-3 disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            <Archive className="w-5 h-5 flex-shrink-0" />
                            <span>Archiver la surveillance</span>
                          </button>
                        );
                      })()}

                      {/* ── Bouton réparation — visible si écarts officiels absents mais brouillons disponibles ── */}
                      {!equipeReadOnly && ecarts.filter(e => e.surveillance_id === surveillanceId).length === 0 &&
                       ecartsRedaction.filter((e: any) => e.surveillance_id === surveillanceId).length > 0 && (
                        <div className="space-y-2">
                          <button
                            onClick={async () => {
                              setIsRepairing(true);
                              setRepairResult(null);
                              const result = await reparerEcartsManquants(surveillanceId);
                              setRepairResult(result);
                              setIsRepairing(false);
                            }}
                            disabled={isRepairing}
                            className="w-full flex items-center gap-3 px-4 py-3 rounded-xl border-2 border-warning/50 bg-warning/10 hover:bg-warning/20 text-warning font-semibold text-sm transition-all duration-200"
                          >
                            <Wrench className={`w-5 h-5 flex-shrink-0 ${isRepairing ? 'animate-spin' : ''}`} />
                            <span>{isRepairing ? 'Réparation en cours…' : 'Réparer les écarts manquants'}</span>
                          </button>
                          {repairResult && (
                            <div className={`flex items-start gap-2 px-3 py-2 rounded-lg text-xs ${
                              repairResult.repaired > 0 ? 'bg-success/10 text-success border border-success/20' : 'bg-danger/10 text-danger border border-danger/20'
                            }`}>
                              <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                              <span>{repairResult.message}</span>
                            </div>
                          )}
                        </div>
                      )}
                    </>
                  )}

                  <div className="border-t border-border pt-3 mt-1 space-y-2">
                    {!equipeReadOnly && user?.role !== 'admin' && (
                      <button
                        onClick={() => router.push(`/surveillance/${surveillanceId}/presence`)}
                        className="btn btn-secondary btn-sm gap-2 w-full justify-start"
                      >
                        <Users className="w-4 h-4" />
                        Feuille de présence
                      </button>
                    )}
                    {user?.id === surveillance?.chef_id && (
                      <button
                        onClick={() => setShowDelegationZone(!showDelegationZone)}
                        className="btn btn-secondary btn-sm gap-2 w-full justify-start"
                      >
                        <Users className="w-4 h-4" />
                        {showDelegationZone ? 'Masquer' : 'Gérer'} les délégations
                      </button>
                    )}
                  </div>
                  </>)}

                </div>
              </div>
            </div>

            {/* ── Groupes de vérification (certification phase 3) ── */}
            <GroupesVerificationPanel surveillanceId={surveillanceId} />

            {/* ── Tableau de bord délégations (chef d'équipe, optionnel) ── */}
            {!expertTemporaire && user?.id === surveillance.chef_id && (
              <ChefDashboard
                surveillanceId={surveillanceId}
                onToutRecu={() => setShowRapportModal(true)}
              />
            )}

            {/* ── Panel inspecteur délégué (membres de l'équipe uniquement) ── */}
            {!expertTemporaire && user?.id !== surveillance.chef_id && (surveillance.equipe_ids || []).includes(user?.id || '') && (
              <InspecteurDelegationPanel
                surveillanceId={surveillanceId}
                portee={surveillance.portee}
              />
            )}

            {/* ── Zone de délégation avancée (chef) ── */}
            {!expertTemporaire && showDelegationZone && user?.id === surveillance?.chef_id && surveillance && (
              <DelegationZone
                surveillanceId={surveillanceId}
                typeSurveillance={(surveillance.type === 'periodique' || surveillance.type === 'inopine' || surveillance.type === 'inopinee' || surveillance.type === 'maintien' ? surveillance.type : 'periodique') as any}
                domaines={domainesDelegables}
                inspecteurs={inspecteursDisponibles}
                readOnly={false}
              />
            )}

          </div>
        </div>
      </div>

      {showPreparationModal && planningLie && (
        <PreparationModal
          open={showPreparationModal}
          planning={planningLie}
          onClose={() => setShowPreparationModal(false)}
          userRole={user?.role || 'inspector'}
          readOnly
        />
      )}

      <DocumentsTechniquesModal
        open={showDocumentsTechniques}
        onClose={() => setShowDocumentsTechniques(false)}
        surveillanceId={surveillanceId}
      />

      {/* Modale — Lettre de transmission */}
      {showLettreModal && createPortal(
        <div
          className="modal-overlay"
          data-role={user?.role}
          onClick={() => setShowLettreModal(false)}
        >
          <div role="dialog" aria-modal="true" aria-label="Fenêtre de dialogue"
            className="modal-content max-w-2xl w-full max-h-[90vh] overflow-y-auto"
            onClick={e => e.stopPropagation()}
          >
            <div className="border-t-4 border-t-brand rounded-2xl overflow-hidden">
              <div className="modal-header bg-gradient-to-r from-brand/10 to-transparent">
                <div className="modal-title flex items-center gap-2">
                  <Mail className="w-5 h-5 text-brand" />
                  Lettre de transmission
                </div>
                <button
                  className="modal-close"
                  onClick={() => setShowLettreModal(false)}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="modal-body p-6">
                <SurveillanceLettre
                  surveillanceId={surveillanceId}
                  aerodrome={aerodrome}
                  onLettreSignee={() => {
                    setShowLettreModal(false);
                    // Ouvrir directement la transmission après validation de la lettre
                    setShowTransmissionModal(true);
                  }}
                  readOnly={equipeReadOnly}
                  userRole={user?.role}
                />
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Modale — Choix SGS/Standard pour checklist ou écarts */}
      {showSgsChoice && createPortal(
        <div className="modal-overlay" data-role={user?.role} onClick={() => setShowSgsChoice(null)}>
          <div role="dialog" aria-modal="true" aria-label="Fenêtre de dialogue" className="modal-content max-w-md" onClick={e => e.stopPropagation()}>
            <div className="border-t-4 border-t-brand rounded-2xl overflow-hidden">
              <div className="modal-header bg-gradient-to-r from-brand/10 to-transparent">
                <div className="modal-title flex items-center gap-2">
                  <AlertTriangle className="w-5 h-5 text-brand" />
                  {showSgsChoice === 'checklist' ? 'Choisir le type de checklist' : 'Choisir le type d\'écarts'}
                </div>
                <button className="modal-close" onClick={() => setShowSgsChoice(null)}>
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="modal-body p-5 space-y-3">
                <p className="text-sm text-muted-foreground">
                  Cette surveillance inclut le domaine SGS. Sélectionnez le format à consulter :
                </p>
                <button
                  type="button"
                  className="w-full flex items-center gap-4 p-4 rounded-xl border border-border hover:bg-brand-soft/30 transition-all text-left"
                  onClick={() => {
                    const type = showSgsChoice;
                    setShowSgsChoice(null);
                    if (type === 'checklist') {
                      // Maintien/audit complet : la checklist standard fait partie
                      // du module mixte (standard + suivi des écarts + PAC). Ouvrir
                      // `standard` seul rendrait les onglets suivi/PAC inaccessibles.
                      const maintien = surveillance?.type === 'maintien' || (surveillance?.type as string) === 'audit_complet';
                      navigateToChecklist(maintien ? 'mixte' : 'standard');
                    } else {
                      router.push(`/surveillance/${surveillanceId}/ecarts`);
                    }
                  }}
                >
                  <div className="w-10 h-10 rounded-xl bg-brand-soft flex items-center justify-center shrink-0">
                    <ClipboardList className="w-5 h-5 text-brand" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-foreground">
                      {showSgsChoice === 'checklist' ? 'Checklist Standard' : 'Écarts Standard'}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {showSgsChoice === 'checklist' ? 'Points de vérification standards RAS-14' : 'Écarts au format RAS-14 standard'}
                    </p>
                  </div>
                  <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
                </button>
                <button
                  type="button"
                  className="w-full flex items-center gap-4 p-4 rounded-xl border border-border hover:bg-brand-soft/30 transition-all text-left"
                  onClick={() => {
                    const type = showSgsChoice;
                    setShowSgsChoice(null);
                    if (type === 'checklist') {
                      navigateToChecklist('sgs');
                    } else {
                      router.push(`/surveillance/${surveillanceId}/ecarts/sgs`);
                    }
                  }}
                >
                  <div className="w-10 h-10 rounded-xl bg-brand-soft flex items-center justify-center shrink-0">
                    <Shield className="w-5 h-5 text-brand" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-foreground">
                      {showSgsChoice === 'checklist' ? 'Checklist SGS' : 'Écarts SGS'}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {showSgsChoice === 'checklist' ? 'Évaluation SGS (PAOE - Annexe 19 OACI)' : 'Écarts SGS (PAOE - Annexe 19 OACI)'}
                    </p>
                  </div>
                  <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}

      {showRapportModal && createPortal(
        <ErrorBoundary>
          <ChargerRedigerRapportModal
            surveillanceId={surveillanceId}
            onClose={() => setShowRapportModal(false)}
          />
        </ErrorBoundary>,
        document.body
      )}

      {/* Modale — Transmission au portail exploitant */}
      <SurveillanceTransmission
        open={showTransmissionModal}
        surveillanceId={surveillanceId}
        aerodrome={aerodrome}
        checklistSignee={checklistSignee}
        ecartsTraites={ecartsTraites}
        rapportSigne={rapportSigne}
        lettreSigneeDG={lettreSigneeDG}
        onTransmettre={handleTransmettre}
        onClose={() => setShowTransmissionModal(false)}
        userRole={user?.role}
      />

    </div>
  );
}
