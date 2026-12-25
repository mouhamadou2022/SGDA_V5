// components/modules/certification/CertificationModule.tsx
'use client';


import { AerorisqMark } from '@/components/ui/AerorisqMark'
import React, { useState, useMemo, useEffect } from 'react';
import {
  createPortal } from 'react-dom';
import { FormShell } from '@/components/ui/FormShell';
import {
  Shield,
  ShieldCheck,
  ClipboardList,
  Eye,
  PenSquare,
  Trash2,
  Lock,
  FileText,
  Calendar,
  Globe,
  Download,
  XCircle,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Clock,
  User,
  Users,
  Paperclip,
  Loader2,
  Upload,
  BarChart3,
  Filter,
  Search,
  ChevronRight,
  Archive,
} from 'lucide-react'

import { useOptimizedStore, useGlobalTransition } from '@/lib/performance/globalOptimizer';
import { useAppStore, Aerodrome, Certification, CertificationPhaseData, Planning } from '@/lib/store';
import { confirmDialog } from '@/lib/confirmDialog';
import type { CertificationAnalysisResult } from '@/lib/ia/agents/certificationAgent';
import { useRouter } from 'next/navigation';
import { ModuleHeader } from '@/components/layout/ModuleHeader';
import { Card } from '@/components/ui/card';
import { AccordionSection, AccordionGroup } from '@/components/ui/AccordionSection';
import { certificationAgent } from '@/lib/ia/agents/certificationAgent';
import { checkExpiringCertifications, getPhaseStats } from '@/lib/certificationUtils';
import { CertificationDocumentUpload } from './CertificationDocumentUpload';
import { SignatureSection } from '../signatures/SignatureSection';
import { LettreTransmissionUpload } from '@/components/ui/LettreTransmissionUpload';
import { CertExpiryAlert } from './CertExpiryAlert';
import { ExemptionManager } from '../exemptions/ExemptionManager';
import { PhaseDocsModal } from './PhaseDocsModal';
import { AssignationInstruction, peutInstruire } from './AssignationInstruction';
import { lireInstruction } from '@/lib/instructionHabilitation';
import { ExpertsExternesPhase3 } from './ExpertsExternesPhase3';
import { GroupesVerificationPhase3 } from './GroupesVerificationPhase3';
import { normaliserExpertsExternes, type ExpertExterne } from '@/lib/certification/expertsExternes';
import {
  normaliserGroupes,
  validerGroupes,
  construireDelegationsDepuisGroupes,
  membresInternesDesGroupes,
  synchroniserExpertsDansGroupes,
} from '@/lib/certification/groupesVerification';
import {
  activerAccesTemporairesExperts,
  construireDescriptionAccesExpert,
} from '@/lib/certification/accesTemporaireExperts';
import { equipeDepuisPhases } from '@/lib/certification/equipeCertification';
import { dateFinPhase3 } from '@/lib/certification/phaseDetails';
import { PhaseDetailsModal } from './PhaseDetailsModal';
import { prioriteDossier, estDossierBloque } from '@/lib/processusTri';
import { doitProposer, notifierChefProposition, notifierProposant, retransmettreDecision } from '@/lib/instructionValidation';
import { peutInstruireRole } from '@/lib/config';
import { verifierConditionsDecision } from '@/lib/workflow/decisionGate';
import { ecartCouvertParExemptionAcceptee, estExemptionAcceptee } from '@/lib/exemptions';
import { ArchiveAccordion } from '../archive/ArchiveAccordion';

const focusClass = "focus:outline-none focus:shadow-[0_0_0_2px_var(--s-accent)] focus:border-transparent transition-all";
const selectStyle = {
  backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='14' viewBox='0 0 24 24' fill='none' stroke='%2394a3b8' stroke-width='2'%3E%3Cpolyline points='6 9 12 15 18 9'/%3E%3C/svg%3E")`,
  backgroundPosition: 'right 0.75rem center',
  backgroundRepeat: 'no-repeat'
};

interface CertificationModuleProps {
  userRole?: string;
  user?: { role?: string; id?: string; prenom?: string; nom?: string };
}

// Types pour les phases
interface PhaseInfo {
  phase: 1 | 2 | 3 | 4 | 5;
  title: string;
  icon: React.ElementType;
  description: string;
}

const PHASES: PhaseInfo[] = [
  { phase: 1, title: "Expression d'Intérêt", icon: FileText, description: "Dépôt de la demande initiale" },
  { phase: 2, title: "Demande Formelle", icon: ClipboardList, description: "Analyse du dossier technique" },
  { phase: 3, title: "Vérification sur Site", icon: Eye, description: "Visite de vérification sur site" },
  { phase: 4, title: "Délivrance du Certificat", icon: Shield, description: "Émission du certificat" },
  { phase: 5, title: "Publication Statut", icon: Globe, description: "Publication officielle" },
];

// Composant PhaseCard
interface PhaseCardProps {
  phase: number;
  title: string;
  icon: React.ElementType;
  description: string;
  isActive: boolean;
  isCompleted: boolean;
  isLocked: boolean;
  data?: CertificationPhaseData & { responsable_nom?: string };
  onView: () => void;
  onEdit: () => void;
  onDelete?: () => void;
  onNotify?: () => void;
  onManageExemptions?: () => void;
  lastActivity: string | null;
  daysInactive: number;
  surveillanceBadge?: React.ReactNode;
}

function PhaseCard({
  phase,
  title,
  icon: Icon,
  description,
  isActive,
  isCompleted,
  isLocked,
  data,
  onView,
  onEdit,
  onDelete,
  onNotify,
  onManageExemptions,
  lastActivity,
  daysInactive,
  surveillanceBadge
}: PhaseCardProps) {
  const getProgressValue = () => {
    if (isCompleted) return 100;
    const statut = data?.statut;
    // Décision rendue sur une phase 1-2 : le traitement est terminé côté inspecteur.
    if (statut === 'favorable' || statut === 'defavorable') return 100;
    if (isActive) {
      if (data?.completude) return data.completude;
      if (!data?.date_reception) return 75;
      return 50;
    }
    return 0;
  };

  const getStatusBadge = () => {
    if (surveillanceBadge) return surveillanceBadge;
    const statut = data?.statut;
    if (statut === 'favorable') return <span className="badge success">Favorable</span>;
    if (statut === 'defavorable') return <span className="badge danger">Défavorable</span>;
    if (statut === 'a_reviser') return <span className="badge warning">À réviser</span>;
    if (isCompleted) return <span className="badge success">Complété</span>;
    if (isActive && statut === 'accuse') return <span className="badge primary">Accusé réception</span>;
    if (isActive && statut === 'en_attente') return <span className="badge warning">En attente</span>;
    if (isActive && phase === 5 && data?.statut_officiel) {
      return <span className="badge success">{data.statut_officiel === 'certifie' ? 'Certifié' : data.statut_officiel === 'certifie_restrictions' ? 'Certifié avec restrictions' : 'Non certifié'}</span>;
    }
    if (isActive && !data?.date_reception && phase > 1) return <span className="badge warning">En attente exploitant</span>;
    if (isActive) return <span className="badge primary pulse">En cours</span>;
    if (isLocked) return <span className="badge neutral">Verrouillé</span>;
    if (daysInactive > 60) return <span className="badge danger pulse">Bloqué</span>;
    if (daysInactive > 30) return <span className="badge warning">Inactif</span>;
    return <span className="badge neutral">À venir</span>;
  };

  const getBlockedAlert = () => {
    if (isActive && daysInactive > 60) {
      return (
        <div className="flex items-center gap-1 text-xs text-danger mt-2">
          <AlertCircle className="h-3 w-3" />
          <span>+{daysInactive} jours sans activité</span>
        </div>
      );
    }
    if (isActive && daysInactive > 30) {
      return (
        <div className="flex items-center gap-1 text-xs text-warning mt-2">
          <Clock className="h-3 w-3" />
          <span>{daysInactive} jours sans mise à jour</span>
        </div>
      );
    }
    return null;
  };

  const getDocumentsCount = () => {
    if (!data?.documents) return { total: 0, uploaded: 0 };
    const total = Object.keys(data.documents).length;
    const uploaded = Object.values(data.documents).filter(Boolean).length;
    return { total, uploaded };
  };

  const docs = getDocumentsCount();
  const progress = getProgressValue();

  return (
    <Card variant={isActive ? "role" : "default"} size="sm">
      <div className="flex items-start justify-between">
        <div className="flex items-start gap-3 flex-1">
          <div className={`kpi-icon !w-10 !h-10 ${isActive ? 'bg-brand-soft' : isCompleted ? 'bg-success/10' : 'bg-muted/30'}`}>
            <Icon className={`h-5 w-5 ${isActive ? 'text-brand' : isCompleted ? 'text-success' : 'text-muted'}`} />
          </div>
          <div className="flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h4 className="font-medium text-foreground">
                Phase {phase} : {title}
              </h4>
              {isLocked && <Lock className="h-3 w-3 text-muted" />}
            </div>
            <p className="text-small text-muted">{description}</p>

            <div className="flex flex-wrap gap-4 mt-2 text-xs">
              {data?.date_reception && (
                <div className="flex items-center gap-1 text-muted">
                  <Calendar className="h-3 w-3" />
                  <span>Début: {new Date(data.date_reception).toLocaleDateString('fr-FR')}</span>
                </div>
              )}
              {isCompleted && data?.cloture_le && (
                <div className="flex items-center gap-1 text-success">
                  <CheckCircle2 className="h-3 w-3" />
                  <span>Clôturé: {new Date(data.cloture_le).toLocaleDateString('fr-FR')}</span>
                </div>
              )}
              {data?.responsable_nom && (
                <div className="flex items-center gap-1 text-muted">
                  <User className="h-3 w-3" />
                  <span>{data.responsable_nom}</span>
                </div>
              )}
            </div>

            <div className="mt-3">
              <div className="flex items-center justify-between text-xs mb-1">
                <span className="text-muted">Progression</span>
                <span className="text-foreground">{progress}%</span>
              </div>
              <div className="progress h-1.5">
                <div
                  className={`progress-bar ${progress === 100 ? 'progress-faible' : progress >= 70 ? 'progress-moyen' : progress >= 40 ? 'progress-eleve' : 'progress-critique'}`}
                  style={{ width: `${progress}%` }}
                />
              </div>
            </div>

            {docs.total > 0 && (
              <div className="flex items-center gap-1 mt-2">
                <Paperclip className="h-3 w-3 text-muted" />
                <span className="text-xs text-muted">
                  {docs.uploaded}/{docs.total} documents
                </span>
                {docs.uploaded < docs.total && (
                  <span className="text-xs text-warning ml-1">({docs.total - docs.uploaded} manquant(s))</span>
                )}
              </div>
            )}

            {getBlockedAlert()}

            {lastActivity && (
              <div className="flex items-center gap-1 mt-1 text-xs text-muted">
                <Clock className="h-3 w-3" />
                <span>Dernière activité: {lastActivity}</span>
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-col items-end gap-3">
          {getStatusBadge()}

          <div className="flex items-center gap-1.5">
            {!isLocked && !isCompleted && (
              <>
                <button className="action-button" onClick={onView} aria-label="Voir les détails" title="Voir les détails">
                  <Eye className="h-4 w-4" />
                </button>
                {(phase === 4 || phase === 3) && onManageExemptions && (
                  <button className="action-button text-brand" onClick={onManageExemptions} aria-label="Gérer les exemptions" title="Gérer les exemptions">
                    <Shield className="h-4 w-4" />
                  </button>
                )}
                {!(phase === 1 || phase === 2) && (
                  <button className="action-button" onClick={onEdit} aria-label="Modifier" title="Modifier">
                    <PenSquare className="h-4 w-4" />
                  </button>
                )}
                {!(phase === 1 || phase === 2) && onDelete && (
                  <button className="action-button hover:text-danger" onClick={onDelete} aria-label="Réinitialiser la phase" title="Réinitialiser la phase">
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
                {onNotify && daysInactive > 30 && (
                  <button className="action-button hover:text-warning" onClick={onNotify} aria-label="Signaler un blocage" title="Signaler un blocage">
                    <AlertCircle className="h-4 w-4" />
                  </button>
                )}
              </>
            )}
            {isCompleted && (
              <button className="action-button" onClick={onView} aria-label="Voir les détails" title="Voir les détails">
                <Eye className="h-4 w-4" />
              </button>
            )}
            {isLocked && !isCompleted && (
              <div className="text-xs text-muted italic">Phase verrouillée</div>
            )}
          </div>
        </div>
      </div>
    </Card>
  );
}

// Modal de phase
interface PhaseModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  phase: number;
  aerodrome: Aerodrome;
  certification?: Certification;
  onSave: (phaseData: CertificationPhaseData, advancePhase?: boolean) => void;
  userRole: string;
}

function PhaseModal({
  open,
  onOpenChange,
  phase,
  aerodrome,
  certification,
  onSave,
  userRole
}: PhaseModalProps) {
  const addPlanning = useAppStore(s => s.addPlanning);
  const addSurveillance = useAppStore(s => s.addSurveillance);
  const addNotification = useAppStore(s => s.addNotification);
  const utilisateurs = useAppStore(s => s.utilisateurs);
  const utilisateurCourant = useAppStore(s => s.user);
  const surveillances = useAppStore(s => s.surveillances);
  const ecarts = useAppStore(s => s.ecarts);
  const exemptions = useAppStore(s => s.exemptions);
  const profilsRisque = useAppStore(s => s.profilsRisque);
  const checklistItemsMap = useAppStore(s => s.checklistItems);
  const setActiveModule = useAppStore(s => s.setActiveModule);
  const router = useRouter();
  const [showTypeChoice, setShowTypeChoice] = useState<'standard' | 'sgs' | null>(null);
  const [phaseData, setPhaseData] = useState<CertificationPhaseData>(
    (certification?.phases_data as Record<string, CertificationPhaseData | undefined>)?.[`phase${phase}`] || {}
  );
  const [activeTab, setActiveTab] = useState('informations');
  const [mounted, setMounted] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [inspecteurFichiers, setInspecteurFichiers] = useState<{ nom: string; url: string }[]>(
    phaseData.inspecteur_fichiers || []
  );
  const [isDeciding, setIsDeciding] = useState(false);
  const [commentaireRetour, setCommentaireRetour] = useState('');
  const today = new Date().toISOString().split('T')[0];
  // La vérification a lieu à la date réelle de la visite (parfois passée).
  const dateError = phaseData.date_fin && phaseData.date_debut && phaseData.date_fin < phaseData.date_debut
    ? 'La date de fin doit être postérieure ou égale à la date de début'
    : null;

  useEffect(() => {
    setMounted(true);
    if (open && certification) {
      const base = {
        ...((certification?.phases_data as Record<string, CertificationPhaseData | undefined>)?.[`phase${phase}`] || {}),
      } as CertificationPhaseData & { experts_externes?: ExpertExterne[]; groupes?: unknown }
      if (phase === 3) {
        const equipe = equipeDepuisPhases(certification.phases_data)
        if (equipe.experts.length > 0) {
          base.experts_externes = equipe.experts
        } else if (base.experts_externes === undefined) {
          const instruction = lireInstruction(certification.phases_data as Record<string, never> | undefined)
          base.experts_externes = normaliserExpertsExternes(instruction.externes || [])
        }
        if (equipe.chef_id) base.chef_id = equipe.chef_id
        if (equipe.equipe_ids.length > 0) base.equipe_ids = equipe.equipe_ids
        if (base.groupes === undefined) base.groupes = []
        // Date de fin alignée sur la fin réelle de la phase 3 : clôture si
        // terminée, sinon fin de surveillance, sinon date du jour.
        const survLiee = (certification.phases_data as any)?.phase3?.surveillance_id
          ? (surveillances || []).find(s => s.id === (certification.phases_data as any).phase3.surveillance_id)
          : undefined
        const fin = dateFinPhase3(base as Record<string, unknown>, survLiee as unknown as Record<string, unknown>)
        base.date_fin = (fin.date || base.cloture_le || new Date().toISOString()).slice(0, 10)
      }
      setPhaseData(base)
    }
  }, [open, certification, phase]);

  const equipeCertification = useMemo(() => equipeDepuisPhases(certification?.phases_data), [certification?.phases_data]);
  const expertsEffectifsPhase3 = useMemo(() => {
    const depuisEquipe = equipeCertification.experts
    if (depuisEquipe.length > 0) return depuisEquipe
    return normaliserExpertsExternes((phaseData as Record<string, unknown>).experts_externes)
  }, [equipeCertification.experts, phaseData]);
  const chefEffectifPhase3 = equipeCertification.chef_id || phaseData.chef_id || '';

  const isLocked = phase > (certification?.phase_active || 1);
  const isCompleted = phase < (certification?.phase_active || 1);
  // Étape 2 : équipe désignée UNE FOIS par dossier (clé partagée, repli étape 1).
  // Hors équipe = lecture seule (admin toujours admis).
  const assignationPhase = (phase === 1 || phase === 2)
    ? lireInstruction(certification?.phases_data as Record<string, never> | undefined)
    : {}
  const droitInstruire = (phase === 1 || phase === 2)
    ? peutInstruire(assignationPhase, utilisateurCourant?.id, userRole)
    : true;
  // Fichiers/documents : phases 1-2 = admin seul ; phases 4-5 = chef ou admin ;
  // phase 3 = règles surveillance (inchangées). Les autres = lecture seule.
  const estAdminLocal = userRole === 'admin';
  const phase3Data = certification?.phases_data?.phase3 as Record<string, any> | undefined;
  const phase2Instruction = lireInstruction(certification?.phases_data as Record<string, never> | undefined);
  const surveillancePhase3 = phase3Data?.surveillance_id
    ? surveillances.find(s => s.id === phase3Data.surveillance_id)
    : undefined;
  const chefDossierId = phase2Instruction.chef_id || phase3Data?.chef_id || surveillancePhase3?.chef_id;
  const estChefDossier = !!chefDossierId && utilisateurCourant?.id === chefDossierId;
  const peutChargerFichiers = phase === 1 || phase === 2
    ? estAdminLocal
    : phase === 4 || phase === 5
      ? (estAdminLocal || estChefDossier)
      : true;
  // Étape 3 : le chef (ou l'admin) valide les avis proposés.
  const propositionEnAttente = (phaseData as Record<string, unknown>).proposition_avis as string | undefined;
  const estChefValidateur = (phase === 1 || phase === 2) &&
    !!propositionEnAttente &&
    (!!assignationPhase.chef_id || userRole === 'admin') &&
    (utilisateurCourant?.id === assignationPhase.chef_id || userRole === 'admin');

  // Phase 4 : mêmes contrôles préalables que l'homologation (conformité +
  // risque acceptable) avant d'émettre le certificat.
  const surveillanceVerificationId = phase3Data?.surveillance_id || null;
  const controleDecision = useMemo(() => verifierConditionsDecision({
    surveillanceId: surveillanceVerificationId,
    surveillance: surveillances.find(s => s.id === surveillanceVerificationId) || null,
    ecarts,
    exemptions,
    parentId: certification?.id || null,
    profilRisque: profilsRisque?.[aerodrome?.id] || null,
  }), [surveillanceVerificationId, surveillances, ecarts, exemptions, certification?.id, profilsRisque, aerodrome?.id]);

  const canAdvance = useMemo(() => {
    if (phase === 1) return !!phaseData.date_reception && !!phaseData.coordonnees?.nom && !!phaseData.coordonnees?.email
    if (phase === 2) return !!phaseData.date_reception && !!phaseData.numero_dossier && !!phaseData.responsable_id
    if (phase === 3) {
      const surv = surveillances.find(s => s.id === phaseData.surveillance_id);
      const isTransmise = surv?.statut === 'transmise';
      const related = ecarts.filter(e => e.surveillance_id === phaseData.surveillance_id);
      const certExemps = exemptions.filter(e => e.parent_id === certification?.id);
      const allPacAccepted = related.length === 0 || related.every(e =>
        e.statut === 'pac_accepte'
        || e.statut === 'cloture'
        || ecartCouvertParExemptionAcceptee(e.id, certExemps, { parentId: certification?.id }),
      );
      const allExemptionsEval = certExemps.length === 0 || certExemps.every(e => estExemptionAcceptee(e));
      const groupesPhase3 = normaliserGroupes((phaseData as Record<string, unknown>).groupes)
      const groupesValides = validerGroupes(groupesPhase3).length === 0;
      return !!(phaseData.date_debut || phaseData.date_verification) && !!phaseData.date_fin && !dateError && !!chefEffectifPhase3 && isTransmise && allPacAccepted && allExemptionsEval && groupesValides && (phaseData.conclusion === 'favorable' || phaseData.conclusion === 'favorable_conditions');
    }
    if (phase === 4) return !!phaseData.numero_certificat && !!phaseData.date_delivrance && !!phaseData.date_expiration && new Date(phaseData.date_expiration) > new Date(phaseData.date_delivrance) && controleDecision.ok
    if (phase === 5) return false
    return false
  }, [phase, phaseData, surveillances, ecarts, exemptions, certification, controleDecision, chefEffectifPhase3]);

  // Progression affichée dans l'en-tête du modal : cohérente avec la carte de phase.
  const phaseProgress = useMemo(() => {
    if (isCompleted) return 100
    if (isLocked) return 0
    const statut = phaseData.statut
    if (statut === 'favorable' || statut === 'defavorable') return 100
    if (phaseData.completude) return Math.round(phaseData.completude)
    if (!phaseData.date_reception) return 75
    return 50
  }, [isCompleted, isLocked, phaseData]);

  const handleSave = async (advancePhase?: boolean | React.MouseEvent) => {
    setIsSubmitting(true);
    try {
      const shouldAdvance = typeof advancePhase === 'boolean' ? advancePhase : false;
      // La date de début affichée peut provenir de date_verification :
      // on la matérialise avant persistance. En phase 3, la date de fin
      // coïncide toujours avec la fin réelle de la phase (date de clôture).
      const payload: CertificationPhaseData = {
        ...phaseData,
        date_debut: phaseData.date_debut || phaseData.date_verification,
        ...(phase === 3 ? {
          chef_id: chefEffectifPhase3,
          equipe_ids: equipeCertification.equipe_ids.length > 0 ? equipeCertification.equipe_ids : (phaseData.equipe_ids || []),
          experts_externes: expertsEffectifsPhase3,
          date_fin: shouldAdvance ? new Date().toISOString().slice(0, 10) : phaseData.date_fin,
        } : {}),
      } as CertificationPhaseData;
      await onSave(payload, shouldAdvance);
      onOpenChange(false);
    } catch (error) {
      console.error('Erreur sauvegarde phase certification:', error)
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleAccuseReception = async () => {
    // Accusé de réception réservé à l'admin (demandes de certification).
    if (userRole !== 'admin') return;
    const now = new Date().toISOString();
    const updated = { ...phaseData, statut: 'accuse' as const, date_accuse_reception: now };
    setPhaseData(updated);
    setIsSubmitting(true);
    try {
      await onSave(updated, false);
      onOpenChange(false);
    } catch (error) {
      console.error('Erreur accusé réception certification:', error)
    } finally {
      setIsSubmitting(false);
    }
  };

  // Étape 3 : membre (chef désigné, non chef) → PROPOSITION au chef ;
  // chef/admin/équipe sans chef → décision directe + retransmission exploitant.
  const handleDecision = async (decision: 'favorable' | 'a_reviser' | 'defavorable') => {
    setIsDeciding(true);
    try {
      const now = new Date().toISOString();
      const auteurNom = utilisateurCourant
        ? `${utilisateurCourant.prenom || ''} ${utilisateurCourant.nom || ''}`.trim() || 'Inspecteur'
        : 'Inspecteur';
      if (doitProposer(assignationPhase.chef_id, utilisateurCourant?.id, userRole)) {
        const updatedData = {
          ...phaseData,
          statut: 'en_cours' as const,
          proposition_avis: decision,
          propose_par: utilisateurCourant?.id,
          propose_le: now,
          inspecteur_fichiers: inspecteurFichiers,
        };
        await onSave(updatedData, false);
        notifierChefProposition(
          assignationPhase.chef_id!, certification?.reference || '',
          aerodrome?.code_oaci || '', phase, decision, auteurNom,
        );
        addNotification({
          user_id: utilisateurCourant?.id || '', type: 'info',
          title: 'Avis soumis au chef',
          message: `Votre avis « ${decision} » attend validation du chef d’équipe.`,
          canal: 'in_app',
        });
        onOpenChange(false);
        return;
      }
      const updatedData = {
        ...phaseData,
        statut: decision,
        inspecteur_fichiers: inspecteurFichiers,
        date_decision: now,
        proposition_avis: undefined,
        propose_par: undefined,
        propose_le: undefined,
        valide_par: utilisateurCourant?.id,
        valide_le: now,
        transmis_exploitant_le: retransmettreDecision({
          aerodrome_id: certification?.aerodrome_id || '',
          reference: certification?.reference || '',
          type: 'certification',
          phase,
          decision,
        }),
      };
      const shouldAdvance = phase === 2 && decision === 'favorable';
      await onSave(updatedData, shouldAdvance);
      onOpenChange(false);
    } catch (error) {
      console.error('Erreur décision phase certification:', error)
    } finally {
      setIsDeciding(false);
    }
  };

  // Étape 3 : le chef valide l'avis proposé (ou le retourne).
  const handleValidationChef = async (valide: boolean, commentaire?: string) => {
    setIsDeciding(true);
    try {
      const now = new Date().toISOString();
      const proposition = (phaseData as Record<string, unknown>).proposition_avis as 'favorable' | 'a_reviser' | 'defavorable' | undefined;
      if (!proposition) return;
      const proposePar = (phaseData as Record<string, unknown>).propose_par as string | undefined;
      if (valide) {
        const updatedData = {
          ...phaseData,
          statut: proposition,
          inspecteur_fichiers: inspecteurFichiers,
          date_decision: now,
          valide_par: utilisateurCourant?.id,
          valide_le: now,
          transmis_exploitant_le: retransmettreDecision({
            aerodrome_id: certification?.aerodrome_id || '',
            reference: certification?.reference || '',
            type: 'certification',
            phase,
            decision: proposition,
          }),
        };
        const shouldAdvance = phase === 2 && proposition === 'favorable';
        await onSave(updatedData, shouldAdvance);
        notifierProposant(proposePar, certification?.reference || '', true);
      } else {
        await onSave({
          ...phaseData,
          statut: 'en_cours' as const,
          proposition_avis: undefined,
          propose_par: undefined,
          propose_le: undefined,
        }, false);
        notifierProposant(proposePar, certification?.reference || '', false, commentaire);
      }
      onOpenChange(false);
    } catch (error) {
      console.error('Erreur validation chef certification:', error)
    } finally {
      setIsDeciding(false);
    }
  };

  const handleInspectorFileUpload = async () => {
    // Défense en profondeur : seuls les rôles autorisés chargent (boutons déjà masqués).
    if (!peutChargerFichiers) {
      addNotification({
        user_id: utilisateurCourant?.id || '', type: 'warning',
        title: 'Action réservée',
        message: 'Seul l’administrateur (phases 1-2) ou le chef d’équipe (phases 4-5) peut charger des fichiers.',
        canal: 'in_app',
      });
      return;
    }
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.pdf,.doc,.docx,.png,.jpg,.jpeg';
    input.onchange = async (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) return;
      try {
        const { uploadFile } = await import('@/lib/datastore');
        const path = `certifications/${aerodrome.id}/${Date.now()}_${file.name}`;
        const result = await uploadFile('documents', path, file);
        if (result.error) throw new Error(result.error);
        if (result.data) {
          setInspecteurFichiers(prev => [...prev, { nom: file.name, url: result.data!.url }]);
        }
      } catch (err) {
        console.error('Erreur upload fichier inspecteur:', err);
      }
    };
    input.click();
  };

  const removeInspectorFile = (index: number) => {
    setInspecteurFichiers(prev => prev.filter((_, i) => i !== index));
  };

  const getStatusBadge = (s: string) => {
    switch (s) {
      case 'en_attente': return 'warning';
      case 'accuse': return 'primary';
      case 'en_cours': return 'primary';
      case 'favorable': return 'success';
      case 'a_reviser': return 'warning';
      case 'defavorable': return 'danger';
      default: return 'neutral';
    }
  };

  const getStatusLabel = (s: string) => {
    switch (s) {
      case 'en_attente': return 'En attente';
      case 'accuse': return 'Accusé réception';
      case 'en_cours': return 'En cours';
      case 'favorable': return 'Favorable';
      case 'a_reviser': return 'À réviser';
      case 'defavorable': return 'Défavorable';
      default: return s;
    }
  };

  const DOCUMENT_LABELS: Record<string, string> = {
    lettre_demande_formelle: 'Lettre de demande formelle',
    formulaire_demande_formelle: 'Formulaire de demande formelle',
    plan_masse: 'Plan de masse',
    plan_situation: 'Plan de situation',
    manuel_aerodrome: "Manuel d'aérodrome",
    manuel_sgs: 'Manuel SGS',
    plan_urgence: "Plan d'urgence",
    plan_enlevement: "Plan d'enlèvement",
  };

  const handleCreateSurveillance = async () => {
    if (!aerodrome) return;
    const now = new Date().toISOString();
    const today = now.split('T')[0];

    const planningId = crypto.randomUUID();
    const porteeComplete = ['SGS', 'SLI', 'PHY', 'OLS', 'RA', 'ELEC', 'MFP', 'COP', 'OPS'];
    const planning: Planning = {
      id: planningId,
      aerodrome_id: aerodrome.id,
      type: 'certification',
      date_debut: today,
      date_fin: today,
      portee: porteeComplete,
      equipe_ids: [],
      chef_id: null as any,
      statut: 'planifiee',
      priorite: 'haute',
      declencheur: 'automatique',
      objectifs: `Surveillance certification — ${aerodrome.nom} (${aerodrome.code_oaci})`,
      est_proposition: false,
      annee_cible: new Date().getFullYear(),
      created_at: now,
      updated_at: now,
    };
    const created = await addPlanning(planning);
    // Supabase génère l'id : utiliser celui réellement persisté, sinon le
    // lien phase ↔ planning pointe vers un id inexistant.
    const persistedPlanningId = created?.id || planningId;
    const instruction = lireInstruction(certification?.phases_data as Record<string, never> | undefined)

    setPhaseData(prev => ({
      ...prev,
      planning_id: persistedPlanningId,
      date_verification: today,
      experts_externes: normaliserExpertsExternes(
        (prev as Record<string, unknown>).experts_externes ?? instruction.externes ?? [],
      ),
      groupes: normaliserGroupes((prev as Record<string, unknown>).groupes),
    } as CertificationPhaseData));

    const operators = utilisateurs.filter(u =>
      u.aerodrome_id === aerodrome.id &&
      ['focal_operator', 'dg_operator', 'staff_operator'].includes(u.role ?? '')
    );
    operators.forEach(u => {
      addNotification({
        user_id: u.id,
        type: 'warning',
        title: 'Surveillance planifiée',
        message: `Une surveillance de certification est planifiée sur ${aerodrome.nom} (${aerodrome.code_oaci}). Préparez-vous via le portail exploitant.`,
        canal: 'in_app',
      });
    });
  };

  const getPhaseTitle = () => {
    const p = PHASES.find(p => p.phase === phase);
    return p ? p.title : '';
  };

  const renderPhaseContent = () => {
    switch (phase) {
      case 1: {
        const phase1Status = phaseData.statut;

        if (!phase1Status) {
          return (
            <div className="text-center py-10 text-muted-foreground">
              <FileText className="w-10 h-10 mx-auto mb-3 opacity-40" />
              <p className="text-sm">Aucune demande exploitant reçue pour cet aérodrome.</p>
              <p className="text-xs mt-1">Les demandes sont soumises depuis le portail exploitant.</p>
            </div>
          );
        }

        return (
          <div className="space-y-5">
            {/* Carte demandeur */}
            <div className={`p-4 rounded-xl border ${
              phase1Status === 'favorable' ? 'border-success/40 bg-success/5' :
              phase1Status === 'defavorable' ? 'border-danger/40 bg-danger/5' :
              phase1Status === 'a_reviser' ? 'border-warning/40 bg-warning/5' :
              'border-border bg-card'
            }`}>
              <div className="flex items-start justify-between mb-3">
                <div>
                  <p className="text-xs text-muted-foreground">Demandeur</p>
                  <p className="font-semibold text-foreground">{phaseData.coordonnees?.nom || '-'}</p>
                </div>
                <span className={`badge ${getStatusBadge(phase1Status)}`}>{getStatusLabel(phase1Status)}</span>
              </div>
              <div className="grid grid-cols-2 gap-2 text-sm">
                <p><span className="text-muted">Email:</span> {phaseData.coordonnees?.email || '-'}</p>
                <p><span className="text-muted">Téléphone:</span> {phaseData.coordonnees?.telephone || '-'}</p>
                <p><span className="text-muted">Date demande:</span> {phaseData.date_reception || '-'}</p>
                <p><span className="text-muted">Poste:</span> {phaseData.coordonnees?.poste || '-'}</p>
              </div>
              {phaseData.description && (
                <div className="mt-3">
                  <p className="text-xs text-muted-foreground mb-1">Description</p>
                  <p className="text-sm text-foreground whitespace-pre-wrap">{phaseData.description}</p>
                </div>
              )}
              {phaseData.lettre_intent_url || phaseData.inspecteur_fichiers?.length ? (
                <div className="mt-4 pt-4 border-t border-border">
                  <p className="text-xs text-muted-foreground mb-2 font-medium">Documents</p>
                  <div className="space-y-2">
                    {phaseData.lettre_intent_url && (
                      <div className="flex items-center justify-between p-2 bg-background rounded-lg border border-border">
                        <div className="flex items-center gap-2 min-w-0">
                          <FileText className="w-4 h-4 text-brand shrink-0" />
                          <span className="text-sm truncate">{phaseData.lettre_intent_name || phaseData.lettre_intent_url.split('/').pop()?.replace(/^\d+_/, '') || 'Dossier de demande'}</span>
                        </div>
                        <a href={phaseData.lettre_intent_url} target="_blank" rel="noopener noreferrer" className="action-button shrink-0" title="Voir">
                          <Eye className="w-4 h-4" />
                        </a>
                        <a href={phaseData.lettre_intent_url} download target="_blank" rel="noopener noreferrer" className="action-button shrink-0" title="Télécharger">
                          <Download className="w-4 h-4" />
                        </a>
                      </div>
                    )}
                    {phaseData.inspecteur_fichiers?.map((f, i) => (
                      <div key={i} className="flex items-center justify-between p-2 bg-background rounded-lg border border-border">
                        <div className="flex items-center gap-2 min-w-0">
                          <FileText className="w-4 h-4 text-muted-foreground shrink-0" />
                          <span className="text-sm truncate">{f.nom || `Fichier ${i + 1}`}</span>
                        </div>
                        <a href={f.url} target="_blank" rel="noopener noreferrer" className="action-button shrink-0" title="Voir">
                          <Eye className="w-4 h-4" />
                        </a>
                        <a href={f.url} download target="_blank" rel="noopener noreferrer" className="action-button shrink-0" title="Télécharger">
                          <Download className="w-4 h-4" />
                        </a>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
              {phaseData.date_accuse_reception && (
                <p className="text-xs text-muted mt-2">Accusé réception: {new Date(phaseData.date_accuse_reception).toLocaleDateString('fr-FR')}</p>
              )}
            </div>

            {/* Étape 1 : assignation de l'instruction (admin) / lecture seule hors équipe */}
            {certification && (
              <AssignationInstruction
                type="certification"
                dossierId={certification.id}
                phase={1}
                current={assignationPhase}
                userRole={userRole}
                currentUserId={utilisateurCourant?.id}
              />
            )}
            {!droitInstruire && !isLocked && !isCompleted && (
              <div className="p-3 rounded-xl border border-warning/40 bg-warning/10 text-xs text-foreground">
                Instruction assignée à un autre inspecteur — vous êtes en lecture seule sur cette phase.
              </div>
            )}

            {/* Étape 3 : avis en attente de validation du chef */}
            {propositionEnAttente && !estChefValidateur && (phase1Status === 'en_cours' || phase1Status === 'accuse') && (
              <div className="p-3 rounded-xl border border-brand/30 bg-brand/5 text-xs text-foreground">
                Avis « {propositionEnAttente} » transmis au chef — en attente de validation.
              </div>
            )}

            {/* Phase 1 workflow */}
            {phase1Status === 'en_attente' && !isLocked && !isCompleted && droitInstruire && (
              <div className="p-4 bg-brand-soft/5 border border-brand/20 rounded-xl text-center">
                <p className="text-sm text-foreground mb-4">Demande en attente de traitement — accuser réception pour débuter l'instruction</p>
                {estAdminLocal ? (
                  <button type="button" onClick={handleAccuseReception} className="btn btn-primary gap-2">
                    <CheckCircle2 className="w-4 h-4" />Accuser réception
                  </button>
                ) : (
                  <p className="text-sm text-muted-foreground">En attente d'accusé de réception par l'administrateur.</p>
                )}
              </div>
            )}

            {(phase1Status === 'accuse' || phase1Status === 'en_cours') && !isLocked && !isCompleted && droitInstruire && (
              <div className="space-y-5 border-t border-border pt-4">
                <h4 className="text-sm font-semibold text-foreground">Instruction de la demande</h4>

                {/* Commentaires — zone d'évaluation principale */}
                <div className="form-field">
                  <label className="filter-label"><AlertCircle className="h-3.5 w-3.5 mr-1 inline" />Avis de l'inspecteur</label>
                  <textarea aria-label="Évaluez la demande : conformité, complétude, observations..."
                    className={`form-textarea ${focusClass}`}
                    value={phaseData.inspecteur_commentaires || ''}
                    onChange={(e) => setPhaseData({ ...phaseData, inspecteur_commentaires: e.target.value })}
                    rows={4}
                    placeholder="Évaluez la demande : conformité, complétude, observations..."
                  />
                </div>

                {/* 3 décisions — action principale */}
                <div className="flex flex-wrap gap-3">
                  <button type="button" onClick={() => handleDecision('favorable')} disabled={isDeciding} className="btn btn-success gap-2">
                    {isDeciding ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}Favorable
                  </button>
                  <button type="button" onClick={() => handleDecision('a_reviser')} disabled={isDeciding} className="btn btn-warning gap-2">
                    {isDeciding ? <Loader2 className="w-4 h-4 animate-spin" /> : <AlertCircle className="w-4 h-4" />}À réviser
                  </button>
                  <button type="button" onClick={() => handleDecision('defavorable')} disabled={isDeciding} className="btn btn-danger gap-2">
                    {isDeciding ? <Loader2 className="w-4 h-4 animate-spin" /> : <XCircle className="w-4 h-4" />}Défavorable
                  </button>
                </div>

                {/* Étape 3 : validation chef d'un avis proposé */}
                {estChefValidateur && (
                  <div className="p-3 rounded-xl border-2 border-warning bg-warning/5 space-y-2">
                    <p className="text-sm font-semibold text-foreground">
                      ✋ Avis proposé : « {propositionEnAttente} » — validation du chef requise
                    </p>
                    <input aria-label="Motif du retour (si refus de l’avis)…"
                      value={commentaireRetour}
                      onChange={e => setCommentaireRetour(e.target.value)}
                      placeholder="Motif du retour (si refus de l’avis)…"
                      className="form-input w-full text-xs"
                    />
                    <div className="flex flex-wrap gap-2">
                      <button type="button" onClick={() => handleValidationChef(true)} disabled={isDeciding} className="btn btn-sm btn-success gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Valider et retransmettre
                      </button>
                      <button type="button" onClick={() => handleValidationChef(false, commentaireRetour)} disabled={isDeciding} className="btn btn-sm btn-secondary gap-1.5">
                        Retourner pour reprise
                      </button>
                    </div>
                  </div>
                )}

                {/* Fichiers d'évaluation — optionnel */}
                <details className="text-xs text-muted-foreground">
                  <summary className="cursor-pointer hover:text-foreground select-none">Ajouter des fichiers d'évaluation (optionnel)</summary>
                  <div className="space-y-2 mt-3">
                    {inspecteurFichiers.map((f, i) => (
                      <div key={i} className="flex items-center justify-between p-2.5 bg-success/5 border border-success/30 rounded-xl">
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          <FileText className="w-4 h-4 text-success shrink-0" />
                          <span className="text-sm text-foreground truncate">{f.nom}</span>
                        </div>
                        <div className="flex items-center gap-1">
                          <a href={f.url} target="_blank" rel="noopener noreferrer" className="action-button" title="Voir"><Eye className="w-4 h-4" /></a>
                          <a href={f.url} download target="_blank" rel="noopener noreferrer" className="action-button" title="Télécharger"><Download className="w-4 h-4" /></a>
                          {peutChargerFichiers && (
                            <button type="button" className="action-button hover:text-danger" onClick={() => removeInspectorFile(i)}><Trash2 className="w-4 h-4" /></button>
                          )}
                        </div>
                      </div>
                    ))}
                    {peutChargerFichiers ? (
                      <button type="button" onClick={handleInspectorFileUpload} className="btn btn-secondary w-full gap-2 py-4 border-dashed">
                        <Upload className="w-5 h-5" />
                        <span>Ajouter un fichier</span>
                      </button>
                    ) : (
                      <p className="text-[11px] text-muted-foreground">Chargement réservé à l’administrateur — lecture seule.</p>
                    )}
                  </div>
                </details>
              </div>
            )}

            {/* Messages de résultat */}
            {phase1Status === 'favorable' && (
              <div className="alert alert-success">
                <CheckCircle2 className="alert-icon" />
                <div className="alert-content">Avis favorable — L'exploitant peut soumettre sa demande formelle (Phase 2).</div>
              </div>
            )}
            {phase1Status === 'a_reviser' && (
              <div className="alert alert-warning">
                <AlertCircle className="alert-icon" />
                <div className="alert-content">Demande à réviser — L'exploitant doit reprendre sa demande selon les commentaires.</div>
              </div>
            )}
            {phase1Status === 'defavorable' && (
              <div className="alert alert-danger">
                <XCircle className="alert-icon" />
                <div className="alert-content">Demande rejetée.</div>
              </div>
            )}

            {phaseData.inspecteur_commentaires && (
              <div className="p-4 bg-card border border-border rounded-xl">
                <p className="text-xs text-muted-foreground mb-1">Commentaires de l'inspecteur</p>
                <p className="text-sm text-foreground whitespace-pre-wrap">{phaseData.inspecteur_commentaires}</p>
              </div>
            )}
          </div>
        );
      }

      case 2: {
        const phase2Status = phaseData.statut;

        if (!phase2Status) {
          return (
            <div className="text-center py-10 text-muted-foreground">
              <ClipboardList className="w-10 h-10 mx-auto mb-3 opacity-40" />
              <p className="text-sm">Aucune demande formelle reçue pour cet aérodrome.</p>
              <p className="text-xs mt-1">La Phase 2 sera accessible après avis favorable de la Phase 1 — l'exploitant soumet depuis le portail exploitant.</p>
            </div>
          );
        }

        // Demande exploitant — workflow
        return (
          <div className="space-y-5">
            <div className={`p-4 rounded-xl border ${
              phase2Status === 'favorable' ? 'border-success/40 bg-success/5' :
              phase2Status === 'defavorable' ? 'border-danger/40 bg-danger/5' :
              phase2Status === 'a_reviser' ? 'border-warning/40 bg-warning/5' :
              'border-border bg-card'
            }`}>
              <div className="flex items-start justify-between mb-3">
                <div>
                  <p className="text-xs text-muted-foreground">Demandeur</p>
                  <p className="font-semibold text-foreground">{phaseData.coordonnees?.nom || certification?.phases_data?.phase1?.coordonnees?.nom || '-'}</p>
                </div>
                <span className={`badge ${getStatusBadge(phase2Status)}`}>{getStatusLabel(phase2Status)}</span>
              </div>
              <div className="space-y-2 text-sm">
                <p><span className="text-muted">Date soumission:</span> {phaseData.date_reception || '-'}</p>
                {phaseData.completude !== undefined && (
                  <p><span className="text-muted">Complétude:</span> {Math.round(phaseData.completude)}%</p>
                )}
              </div>
              {phaseData.date_accuse_reception && (
                <p className="text-xs text-muted mt-2">Accusé réception: {new Date(phaseData.date_accuse_reception).toLocaleDateString('fr-FR')}</p>
              )}
            </div>

            {/* Documents soumis par l'exploitant */}
            {phaseData.documents && Object.keys(phaseData.documents).length > 0 && (
              <div className="p-4 bg-card border border-border rounded-xl">
                <p className="text-xs text-muted-foreground mb-2 font-medium">Documents soumis par l'exploitant</p>
                <div className="space-y-2">
                  {Object.entries(phaseData.documents).filter(([, val]) => val).map(([key, val]) => {
                    const url = typeof val === 'string' ? val : undefined;
                    return (
                      <div key={key} className="flex items-center justify-between p-2 bg-background rounded-lg border border-border">
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          <FileText className="w-4 h-4 text-brand shrink-0" />
                          <span className="text-sm truncate">{DOCUMENT_LABELS[key] || key}</span>
                        </div>
                        {url && (
                          <div className="flex items-center gap-1 shrink-0">
                            <a href={url} target="_blank" rel="noopener noreferrer" className="action-button" title="Voir">
                              <Eye className="w-4 h-4" />
                            </a>
                            <a href={url} download target="_blank" rel="noopener noreferrer" className="action-button" title="Télécharger">
                              <Download className="w-4 h-4" />
                            </a>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Fichiers joints (rapport évaluation, lettre transmission) */}
            {(phaseData.rapport_evaluation_url || phaseData.lettre_transmission_url || phaseData.inspecteur_fichiers?.length) && (
              <div className="p-4 bg-card border border-border rounded-xl">
                <p className="text-xs text-muted-foreground mb-2 font-medium">Fichiers</p>
                <div className="space-y-2">
                  {phaseData.rapport_evaluation_url && (
                    <div className="flex items-center justify-between p-2 bg-background rounded-lg border border-border">
                      <div className="flex items-center gap-2 min-w-0">
                        <FileText className="w-4 h-4 text-brand shrink-0" />
                        <span className="text-sm truncate">Rapport d'évaluation</span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <a href={phaseData.rapport_evaluation_url} target="_blank" rel="noopener noreferrer" className="action-button" title="Voir">
                          <Eye className="w-4 h-4" />
                        </a>
                        <a href={phaseData.rapport_evaluation_url} download target="_blank" rel="noopener noreferrer" className="action-button" title="Télécharger">
                          <Download className="w-4 h-4" />
                        </a>
                      </div>
                    </div>
                  )}
                  {phaseData.lettre_transmission_url && (
                    <div className="flex items-center justify-between p-2 bg-background rounded-lg border border-border">
                      <div className="flex items-center gap-2 min-w-0">
                        <FileText className="w-4 h-4 text-brand shrink-0" />
                        <span className="text-sm truncate">Lettre de transmission</span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <a href={phaseData.lettre_transmission_url} target="_blank" rel="noopener noreferrer" className="action-button" title="Voir">
                          <Eye className="w-4 h-4" />
                        </a>
                        <a href={phaseData.lettre_transmission_url} download target="_blank" rel="noopener noreferrer" className="action-button" title="Télécharger">
                          <Download className="w-4 h-4" />
                        </a>
                      </div>
                    </div>
                  )}
                  {phaseData.inspecteur_fichiers?.map((f, i) => (
                    <div key={i} className="flex items-center justify-between p-2 bg-background rounded-lg border border-border">
                      <div className="flex items-center gap-2 min-w-0">
                        <FileText className="w-4 h-4 text-muted-foreground shrink-0" />
                        <span className="text-sm truncate">{f.nom || `Fichier ${i + 1}`}</span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <a href={f.url} target="_blank" rel="noopener noreferrer" className="action-button" title="Voir"><Eye className="w-4 h-4" /></a>
                        <a href={f.url} download target="_blank" rel="noopener noreferrer" className="action-button" title="Télécharger"><Download className="w-4 h-4" /></a>
                        {!isLocked && !isCompleted && peutChargerFichiers && (
                          <button type="button" className="action-button hover:text-danger" onClick={() => removeInspectorFile(i)}><Trash2 className="w-4 h-4" /></button>
                        )}
                      </div>
                    </div>
                  ))}
                  {!isLocked && !isCompleted && peutChargerFichiers && (
                    <button type="button" onClick={handleInspectorFileUpload} className="btn btn-secondary w-full gap-2 py-2 border-dashed text-xs">
                      <Upload className="w-4 h-4" />
                      <span>Ajouter un fichier</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Étape 1 : assignation de l'instruction (admin) / lecture seule hors équipe */}
            {certification && (
              <AssignationInstruction
                type="certification"
                dossierId={certification.id}
                phase={2}
                current={assignationPhase}
                userRole={userRole}
                currentUserId={utilisateurCourant?.id}
              />
            )}
            {!droitInstruire && !isLocked && !isCompleted && (
              <div className="p-3 rounded-xl border border-warning/40 bg-warning/10 text-xs text-foreground">
                Instruction assignée à un autre inspecteur — vous êtes en lecture seule sur cette phase.
              </div>
            )}

            {/* Étape 3 : avis en attente de validation du chef */}
            {propositionEnAttente && !estChefValidateur && (phase2Status === 'en_cours' || phase2Status === 'accuse') && (
              <div className="p-3 rounded-xl border border-brand/30 bg-brand/5 text-xs text-foreground">
                Avis « {propositionEnAttente} » transmis au chef — en attente de validation.
              </div>
            )}

            {phase2Status === 'en_attente' && !isLocked && !isCompleted && droitInstruire && (
              <div className="text-center py-4">
                {estAdminLocal ? (
                  <button type="button" onClick={handleAccuseReception} className="btn btn-primary gap-2">
                    <CheckCircle2 className="w-4 h-4" />Accuser réception
                  </button>
                ) : (
                  <p className="text-sm text-muted-foreground">En attente d'accusé de réception par l'administrateur.</p>
                )}
              </div>
            )}

            {(phase2Status === 'accuse' || phase2Status === 'en_cours') && !isLocked && !isCompleted && droitInstruire && (
              <div className="space-y-5 border-t border-border pt-4">
                <h4 className="text-sm font-semibold text-foreground">Instruction de la demande formelle</h4>

                <div className="form-field">
                  <label className="filter-label"><AlertCircle className="h-3.5 w-3.5 mr-1 inline" />Avis de l'inspecteur</label>
                  <textarea aria-label="Évaluez la demande : conformité du dossier, complétude, observations..."
                    className={`form-textarea ${focusClass}`}
                    value={phaseData.inspecteur_commentaires || ''}
                    onChange={(e) => setPhaseData({ ...phaseData, inspecteur_commentaires: e.target.value })}
                    rows={4}
                    placeholder="Évaluez la demande : conformité du dossier, complétude, observations..."
                  />
                </div>

                <div className="flex flex-wrap gap-3">
                  <button type="button" onClick={() => handleDecision('favorable')} disabled={isDeciding} className="btn btn-success gap-2">
                    {isDeciding ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}Favorable
                  </button>
                  <button type="button" onClick={() => handleDecision('a_reviser')} disabled={isDeciding} className="btn btn-warning gap-2">
                    {isDeciding ? <Loader2 className="w-4 h-4 animate-spin" /> : <AlertCircle className="w-4 h-4" />}À réviser
                  </button>
                  <button type="button" onClick={() => handleDecision('defavorable')} disabled={isDeciding} className="btn btn-danger gap-2">
                    {isDeciding ? <Loader2 className="w-4 h-4 animate-spin" /> : <XCircle className="w-4 h-4" />}Défavorable
                  </button>
                </div>

                {/* Étape 3 : validation chef d'un avis proposé */}
                {estChefValidateur && (
                  <div className="p-3 rounded-xl border-2 border-warning bg-warning/5 space-y-2">
                    <p className="text-sm font-semibold text-foreground">
                      ✋ Avis proposé : « {propositionEnAttente} » — validation du chef requise
                    </p>
                    <input aria-label="Motif du retour (si refus de l’avis)…"
                      value={commentaireRetour}
                      onChange={e => setCommentaireRetour(e.target.value)}
                      placeholder="Motif du retour (si refus de l’avis)…"
                      className="form-input w-full text-xs"
                    />
                    <div className="flex flex-wrap gap-2">
                      <button type="button" onClick={() => handleValidationChef(true)} disabled={isDeciding} className="btn btn-sm btn-success gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Valider et retransmettre
                      </button>
                      <button type="button" onClick={() => handleValidationChef(false, commentaireRetour)} disabled={isDeciding} className="btn btn-sm btn-secondary gap-1.5">
                        Retourner pour reprise
                      </button>
                    </div>
                  </div>
                )}

                {!isLocked && !isCompleted && peutChargerFichiers && (
                  <div className="mt-4">
                    <button type="button" onClick={handleInspectorFileUpload} className="btn btn-secondary gap-2 text-xs">
                      <Upload className="w-4 h-4" />Ajouter un fichier d'évaluation
                    </button>
                  </div>
                )}
              </div>
            )}

            {phase2Status === 'favorable' && (
              <div className="alert alert-success">
                <CheckCircle2 className="alert-icon" />
                <div className="alert-content">Avis favorable — Passage à la phase suivante.</div>
              </div>
            )}
            {phase2Status === 'a_reviser' && (
              <div className="alert alert-warning">
                <AlertCircle className="alert-icon" />
                <div className="alert-content">Demande à réviser — L'exploitant doit compléter son dossier.</div>
              </div>
            )}
            {phase2Status === 'defavorable' && (
              <div className="alert alert-danger">
                <XCircle className="alert-icon" />
                <div className="alert-content">Demande rejetée.</div>
              </div>
            )}

            {phaseData.inspecteur_commentaires && (
              <div className="p-4 bg-card border border-border rounded-xl">
                <p className="text-xs text-muted-foreground mb-1">Commentaires de l'inspecteur</p>
                <p className="text-sm text-foreground whitespace-pre-wrap">{phaseData.inspecteur_commentaires}</p>
              </div>
            )}
          </div>
        );
      }

      case 3: {
        const surv = surveillances.find(s => s.id === phaseData.surveillance_id);
        const isTransmise = surv?.statut === 'transmise';
        const checklistItems = checklistItemsMap?.[phaseData.surveillance_id || ''] || [];
        const saCount = checklistItems.filter(i => i.resultat === 'SA').length;
        const nvCount = checklistItems.filter(i => i.resultat === 'NV').length;
        const nsCount = checklistItems.filter(i => i.resultat === 'NS').length;
        const denominator = saCount + nvCount + nsCount;
        const tcScore = denominator > 0 ? Math.round((saCount / denominator) * 100) : surv?.score_global ?? 0;
        const relatedEcarts = ecarts.filter(e => e.surveillance_id === phaseData.surveillance_id);
        const certExemptions = exemptions.filter(e => e.parent_id === certification?.id);
        const pacAcceptes = relatedEcarts.filter(e => e.statut === 'pac_accepte' || e.statut === 'cloture').length;
        const ecartsCouvertsExemption = relatedEcarts.filter(e =>
          e.statut !== 'pac_accepte'
          && e.statut !== 'cloture'
          && ecartCouvertParExemptionAcceptee(e.id, certExemptions, { parentId: certification?.id }),
        ).length;
        const allPacAccepted = relatedEcarts.length === 0 || relatedEcarts.every(e =>
          e.statut === 'pac_accepte'
          || e.statut === 'cloture'
          || ecartCouvertParExemptionAcceptee(e.id, certExemptions, { parentId: certification?.id }),
        );
        const allExemptionsEval = certExemptions.length === 0 || certExemptions.every(e => estExemptionAcceptee(e));
        const conclusionUnlocked = isTransmise && allPacAccepted && allExemptionsEval;

        return (
          <div className="space-y-5 animate-fade-up">
            <div className="p-5 bg-gradient-to-br from-brand-soft/10 to-transparent border border-brand/20 rounded-2xl">
              <div className="flex items-center gap-3 mb-4">
                <div className="kpi-icon !w-10 !h-10 bg-brand-soft">
                  <Eye className="h-5 w-5 text-brand" />
                </div>
                <div>
                  <h4 className="text-sm font-semibold text-foreground">Vérification sur Site</h4>
                  <p className="text-xs text-muted-foreground">Phase 3 — Évaluation terrain</p>
                </div>
              </div>
              {!phaseData.surveillance_id && !phaseData.planning_id && (
                <div className="alert alert-info">
                  <AlertCircle className="alert-icon" />
                  <div className="alert-content">
                    <div className="alert-title">Surveillance requise</div>
                    <div className="alert-description mb-3">
                      Créez un planning de surveillance. Rendez-vous ensuite dans le module <strong>Planning</strong> pour lancer la surveillance.
                    </div>
                    <button type="button" onClick={handleCreateSurveillance} className="btn btn-primary gap-2">
                      <Calendar className="h-4 w-4" />Créer le planning
                    </button>
                  </div>
                </div>
              )}
              {phaseData.planning_id && !phaseData.surveillance_id && (
                <div className="alert alert-warning">
                  <Clock className="alert-icon" />
                  <div className="alert-content">
                    <div className="alert-title">Planning créé</div>
                    <div className="alert-description mb-3">
                      Le planning a été créé. Lancez la surveillance depuis le module <strong>Planning</strong>.
                    </div>
                    <div className="flex gap-2">
                      <button type="button" onClick={async () => {
                        // Persister le planning_id AVANT de quitter la modale :
                        // sinon le lien phase ↔ planning est perdu au rechargement.
                        await onSave(phaseData, false);
                        setActiveModule('planning');
                      }} className="btn btn-primary gap-2">
                        <Calendar className="h-4 w-4" />Aller au module Planning
                      </button>
                      <button type="button" onClick={async () => {
                        await onSave(phaseData, false);
                        const planningPortee = ['SGS', 'SLI', 'PHY', 'OLS', 'RA', 'ELEC', 'MFP', 'COP', 'OPS'];
                        const hasSGS = planningPortee.includes('SGS');
                        if (hasSGS) {
                          setShowTypeChoice('standard');
                        } else {
                          router.push(`/preparation-checklist/${phaseData.planning_id}?type=standard`);
                        }
                      }} className="btn btn-outline gap-2">
                        <ClipboardList className="h-4 w-4" />Préparer la checklist
                      </button>
                    </div>
                  </div>
                </div>
              )}
              {phaseData.surveillance_id && (
                <div className="alert alert-success">
                  <CheckCircle2 className="alert-icon" />
                  <div className="alert-content">
                    <div className="alert-title">Surveillance créée</div>
                    <span className="text-sm">Statut: <strong>{surv?.statut === 'transmise' ? 'Transmise à l\'exploitant' : surv?.statut ? surv.statut.replace(/_/g, ' ') : '—'}</strong></span>
                    <div className="mt-2 flex gap-2">
                      <button type="button" onClick={() => {
                        const survPortee = surv?.portee || [];
                        const hasSGS = survPortee.includes('SGS');
                        const isSgsOnly = survPortee.length === 1 && survPortee[0] === 'SGS';
                        if (hasSGS && !isSgsOnly) {
                          setShowTypeChoice('standard');
                        } else if (isSgsOnly) {
                          router.push(`/surveillance/${phaseData.surveillance_id}/checklist?type=sgs`);
                        } else {
                          router.push(`/surveillance/${phaseData.surveillance_id}/checklist?type=standard`);
                        }
                      }} className="btn btn-sm btn-primary gap-1 mt-1">
                        <ClipboardList className="h-3.5 w-3.5" />Ouvrir la checklist
                      </button>
                      <button type="button" onClick={() => router.push(`/surveillance/${phaseData.surveillance_id}`)} className="btn btn-sm btn-outline gap-1 mt-1">
                        <Eye className="h-3.5 w-3.5" />Détails surveillance
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="form-field">
                <label className="filter-label"><Calendar className="h-3.5 w-3.5 mr-1 inline" />Date début *</label>
                <input aria-label="Date début" type="date" className={`form-input ${focusClass}`} max={phaseData.date_fin || undefined} value={phaseData.date_debut || phaseData.date_verification || ''} onChange={(e) => setPhaseData({ ...phaseData, date_debut: e.target.value })} disabled={isLocked || isCompleted} />
              </div>
              <div className="form-field">
                <label className="filter-label"><Calendar className="h-3.5 w-3.5 mr-1 inline" />Date de fin de la phase 3 *</label>
                <input
                  aria-label="Date de fin de la phase 3"
                  type="date"
                  className={`form-input bg-muted/30 cursor-not-allowed ${focusClass}`}
                  value={(phaseData.cloture_le ? String(phaseData.cloture_le).slice(0, 10) : phaseData.date_fin) || dateFinPhase3(phaseData as Record<string, unknown>, surv as unknown as Record<string, unknown>).date.slice(0, 10)}
                  readOnly
                  title="Alignée automatiquement sur la fin réelle de la phase 3 (date de clôture)"
                />
                <p className="text-[11px] text-muted-foreground mt-1">
                  Alignée sur la fin réelle de la phase 3 : elle est fixée à la date de clôture lors de la validation.
                </p>
              </div>
            </div>

            {dateError && !isLocked && !isCompleted && (
              <div className="alert alert-warning p-2 text-xs">
                <AlertCircle className="alert-icon w-3.5 h-3.5" />
                <span>{dateError}</span>
              </div>
            )}

            {/* Équipe de certification : fixée en phase 1, modifiable en cas de besoin */}
            <div className="p-4 bg-card border border-border rounded-xl">
              <label className="filter-label mb-3"><Users className="h-3.5 w-3.5 mr-1 inline" />Équipe de certification (fixée en phase 1)</label>
              <div className="space-y-2 text-xs text-foreground">
                <p>
                  <span className="text-muted-foreground">Chef d'équipe :</span>{' '}
                  <span className="font-medium">
                    {(() => {
                      const u = utilisateurs.find(x => x.id === chefEffectifPhase3)
                      return u ? `${u.prenom || ''} ${u.nom || ''}`.trim() : (chefEffectifPhase3 || 'Non désigné')
                    })()}
                  </span>
                </p>
                <div>
                  <span className="text-muted-foreground">Équipe interne :</span>{' '}
                  <span className="font-medium">
                    {(() => {
                      const ids = equipeCertification.equipe_ids.length > 0 ? equipeCertification.equipe_ids : (phaseData.equipe_ids || [])
                      if (ids.length === 0) return 'Aucun membre'
                      return ids.map((id: string) => {
                        const u = utilisateurs.find(x => x.id === id)
                        return u ? `${u.prenom || ''} ${u.nom || ''}`.trim() : id
                      }).join(', ')
                    })()}
                  </span>
                </div>
              </div>
              <p className="mt-2 text-[11px] text-muted-foreground">
                Cette équipe est fixe pour tout le dossier. Elle reste modifiable en cas de besoin depuis la phase 1 ou 2 (bouton Voir → Modifier la phase → Équipe d'instruction).
              </p>
            </div>

            <ExpertsExternesPhase3
              experts={expertsEffectifsPhase3}
              onChange={() => {}}
              readOnly
            />

            <GroupesVerificationPhase3
              groupes={normaliserGroupes((phaseData as Record<string, unknown>).groupes)}
              experts={expertsEffectifsPhase3}
              inspecteurs={utilisateurs.filter(u => !u.deleted_at && peutInstruireRole(u.role))}
              domaines={['SGS', 'SLI', 'PHY', 'OLS', 'RA', 'ELEC', 'MFP', 'COP', 'OPS']}
              onChange={(groupes) => setPhaseData({ ...phaseData, groupes } as CertificationPhaseData)}
              readOnly={isLocked || isCompleted}
            />

            <div className="grid grid-cols-2 gap-4">
              <div className="form-field">
                <label className="filter-label"><BarChart3 className="h-3.5 w-3.5 mr-1 inline" />Score conformité</label>
                <div className="p-4 bg-background rounded-xl border border-border">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-sm text-muted-foreground">TC = SA / (SA + NV + NS)</span>
                    <span className={`text-2xl font-bold ${tcScore >= 80 ? 'text-success' : tcScore >= 60 ? 'text-warning' : 'text-danger'}`}>
                      {tcScore}%
                    </span>
                  </div>
                  <div className="progress h-2">
                    <div className={`progress-bar ${tcScore >= 80 ? 'progress-eleve' : tcScore >= 60 ? 'progress-moyen' : 'progress-faible'}`} style={{ width: `${tcScore}%` }} />
                  </div>
                  <div className="flex justify-between text-xs text-muted-foreground mt-2">
                    <span>SA: {saCount}</span>
                    <span>NV: {nvCount}</span>
                    <span>NS: {nsCount}</span>
                    <span>NA: {checklistItems.filter(i => i.resultat === 'NA').length}</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Prérequis avant conclusion */}
            <div className="p-4 bg-card border border-border rounded-xl">
              <label className="filter-label mb-3"><CheckCircle2 className="h-3.5 w-3.5 mr-1 inline" />Prérequis avant conclusion</label>
              <div className="space-y-3">
                <div className="flex items-center gap-3">
                  {isTransmise ? <CheckCircle2 className="w-5 h-5 text-success shrink-0" /> : <Clock className="w-5 h-5 text-warning shrink-0" />}
                  <div className="flex-1">
                    <p className="text-sm font-medium">Surveillance transmise à l'exploitant</p>
                    <p className="text-xs text-muted-foreground">{isTransmise ? 'Rapport transmis' : 'En attente de transmission du rapport'}</p>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  {allPacAccepted ? <CheckCircle2 className="w-5 h-5 text-success shrink-0" /> : <Clock className="w-5 h-5 text-warning shrink-0" />}
                  <div className="flex-1">
                    <p className="text-sm font-medium">Plans d'actions acceptés</p>
                    <p className="text-xs text-muted-foreground">{allPacAccepted
                      ? `${pacAcceptes} PAC accepté(s)${ecartsCouvertsExemption > 0 ? ` + ${ecartsCouvertsExemption} écart(s) couvert(s) par exemption` : ''}`
                      : `${relatedEcarts.filter(e => e.evaluation_pac?.decision === 'accepte' || e.evaluation_pac?.decision === 'reserve' || e.statut === 'pac_accepte').length}/${relatedEcarts.length} PAC accepté(s)`}</p>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  {allExemptionsEval ? <CheckCircle2 className="w-5 h-5 text-success shrink-0" /> : <Clock className="w-5 h-5 text-warning shrink-0" />}
                  <div className="flex-1">
                    <p className="text-sm font-medium">{certExemptions.length > 0 ? 'Exemptions évaluées et acceptées' : 'Exemptions'}</p>
                    <p className="text-xs text-muted-foreground">{allExemptionsEval ? (certExemptions.length > 0 ? `${certExemptions.length} exemption(s) acceptée(s)` : 'Aucune exemption requise') : `${certExemptions.filter(e => estExemptionAcceptee(e as any)).length}/${certExemptions.length} acceptée(s)`}</p>
                  </div>
                </div>
              </div>
            </div>

            {/* Conclusion */}
            <div className={`p-5 rounded-2xl border-2 transition-all duration-300 ${
              !conclusionUnlocked ? 'border-muted/30 bg-muted/10 opacity-70' :
              phaseData.conclusion === 'favorable' ? 'border-success/40 bg-gradient-to-br from-success/5 to-transparent' :
              phaseData.conclusion === 'favorable_conditions' ? 'border-warning/40 bg-gradient-to-br from-warning/5 to-transparent' :
              phaseData.conclusion === 'defavorable' ? 'border-danger/40 bg-gradient-to-br from-danger/5 to-transparent' :
              'border-border bg-card'
            }`}>
              <label className="filter-label mb-3">
                <CheckCircle2 className="h-3.5 w-3.5 mr-1 inline" />
                Conclusion *
                {phaseData.conclusion && (
                  <span className={`ml-2 badge ${
                    phaseData.conclusion === 'favorable' ? 'success' :
                    phaseData.conclusion === 'favorable_conditions' ? 'warning' : 'danger'
                  }`}>
                    {phaseData.conclusion === 'favorable' ? 'Favorable' :
                     phaseData.conclusion === 'favorable_conditions' ? 'Sous conditions' : 'Défavorable'}
                  </span>
                )}
              </label>
              {conclusionUnlocked ? (
                <div className="flex gap-3 flex-wrap">
                  {[
                    { value: 'favorable', label: 'Favorable', icon: CheckCircle2, variant: 'success' },
                    { value: 'favorable_conditions', label: 'Favorable sous conditions', icon: AlertCircle, variant: 'warning' },
                    { value: 'defavorable', label: 'Défavorable', icon: XCircle, variant: 'danger' },
                  ].map(opt => (
                    <button key={opt.value} type="button"
                      onClick={() => setPhaseData({ ...phaseData, conclusion: opt.value as any })}
                      disabled={isLocked || isCompleted}
                      className={`flex items-center gap-2 px-4 py-3 rounded-xl border-2 font-medium text-sm transition-all duration-200 ${
                        phaseData.conclusion === opt.value
                          ? `border-${opt.variant}/50 bg-${opt.variant}/10 text-${opt.variant} shadow-${opt.variant}-glow`
                          : 'border-border bg-card text-muted-foreground hover:border-foreground/20'
                      }`}
                    >
                      <opt.icon className="w-4 h-4" />
                      {opt.label}
                    </button>
                  ))}
                </div>
              ) : (
                <div className="alert alert-warning">
                  <Lock className="alert-icon" />
                  <div className="alert-content">
                    La conclusion est verrouillée. Complétez tous les prérequis ci-dessus pour la déverrouiller.
                  </div>
                </div>
              )}
              {!canAdvance && phaseData.conclusion === 'defavorable' && (
                <div className="mt-3 alert alert-danger">
                  <AlertCircle className="alert-icon" />
                  <div className="alert-content">Conclusion défavorable — la phase ne peut pas être clôturée.</div>
                </div>
              )}
              {!canAdvance && !phaseData.conclusion && conclusionUnlocked && (
                <div className="mt-3 flex items-center gap-2 text-xs text-warning">
                  <Clock className="w-3 h-3 animate-pulse" />
                  <span>Sélectionnez une conclusion pour pouvoir valider et clôturer la phase</span>
                </div>
              )}
            </div>
          </div>
        );
      }

      case 4:
        return (
          <div className="space-y-5 animate-fade-up">
            {!peutChargerFichiers && (
              <div className="p-3 rounded-xl border border-warning/40 bg-warning/10 text-xs text-foreground">
                Délivrance réservée au chef d’équipe ou à l’administrateur — lecture seule.
              </div>
            )}
            <div className="p-5 bg-gradient-to-br from-success/5 to-transparent border border-success/20 rounded-2xl">
              <div className="flex items-center gap-3 mb-4">
                <div className="kpi-icon !w-10 !h-10 bg-success/20">
                  <Shield className="h-5 w-5 text-success" />
                </div>
                <div>
                  <h4 className="text-sm font-semibold text-foreground">Délivrance du Certificat</h4>
                  <p className="text-xs text-muted-foreground">Phase 4 — Émission du certificat OACI</p>
                </div>
              </div>
            </div>

            {/* Contrôles préalables : conformité de l'aérodrome + risque
                acceptable avant d'émettre le certificat. */}
            <div className="p-4 bg-card border border-border rounded-xl">
              <div className="flex items-center justify-between mb-2">
                <h4 className="text-sm font-semibold text-foreground">Contrôles préalables à la délivrance</h4>
                <span className={`badge ${controleDecision.ok ? 'success' : 'warning'}`}>
                  {controleDecision.ok ? 'Conditions réunies' : 'Conditions non réunies'}
                </span>
              </div>
              <ul className="space-y-1.5">
                {controleDecision.points.map(point => (
                  <li key={point.id} className="flex items-start gap-2 text-xs">
                    {point.ok ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-success shrink-0 mt-0.5" />
                    ) : point.bloquant ? (
                      <AlertCircle className="w-3.5 h-3.5 text-danger shrink-0 mt-0.5" />
                    ) : (
                      <Clock className="w-3.5 h-3.5 text-warning shrink-0 mt-0.5" />
                    )}
                    <span className="text-foreground">
                      <span className="font-medium">{point.label}</span>
                      {point.detail ? <span className="text-muted-foreground"> — {point.detail}</span> : null}
                    </span>
                  </li>
                ))}
              </ul>
              {!controleDecision.ok && (
                <p className="mt-2 text-xs text-danger">
                  La délivrance est bloquée tant que ces points ne sont pas levés. Les écarts et PAC restent suivis
                  en surveillance continue, et les mesures d'atténuation tout au long de l'exemption.
                </p>
              )}
            </div>

            <div className="grid grid-cols-3 gap-4">
              <div className="form-field">
                <label className="filter-label"><FileText className="h-3.5 w-3.5 mr-1 inline" />N° certificat *</label>
                <input aria-label="ANACIM/CERT/AAAA/NNN" className={`form-input ${focusClass}`} value={phaseData.numero_certificat || ''} onChange={(e) => setPhaseData({ ...phaseData, numero_certificat: e.target.value })} disabled={isLocked || isCompleted || !peutChargerFichiers} placeholder="ANACIM/CERT/AAAA/NNN" />
              </div>
              <div className="form-field">
                <label className="filter-label"><Calendar className="h-3.5 w-3.5 mr-1 inline" />Date délivrance *</label>
                <input aria-label="Date délivrance" type="date" className={`form-input ${focusClass}`} value={phaseData.date_delivrance || ''} onChange={(e) => setPhaseData({ ...phaseData, date_delivrance: e.target.value })} disabled={isLocked || isCompleted || !peutChargerFichiers} />
              </div>
              <div className="form-field">
                <label className="filter-label"><Calendar className="h-3.5 w-3.5 mr-1 inline" />Date expiration *</label>
                <input aria-label="Date expiration" type="date" className={`form-input ${focusClass}`} value={phaseData.date_expiration || ''} onChange={(e) => setPhaseData({ ...phaseData, date_expiration: e.target.value })} disabled={isLocked || isCompleted || !peutChargerFichiers} />
              </div>
            </div>

            <div className="p-4 bg-card border border-border rounded-xl">
              <LettreTransmissionUpload
                label="Certificat signé (PDF)"
                currentUrl={typeof phaseData.certificat_url === 'string' ? phaseData.certificat_url : undefined}
                currentDate={typeof phaseData.date_signature === 'string' ? phaseData.date_signature : undefined}
                onUpload={(url, _fileName, date) => setPhaseData({ ...phaseData, certificat_url: url, date_signature: date })}
                onRemove={() => setPhaseData({ ...phaseData, certificat_url: undefined, date_signature: undefined })}
                disabled={isLocked || isCompleted || !peutChargerFichiers}
                accept=".pdf"
                storagePrefix={`certificats/${certification?.id || 'new'}`}
              />
            </div>

            {!canAdvance && (
              <div className="flex items-center gap-2 text-xs text-warning p-3 bg-warning/5 border border-warning/20 rounded-xl">
                <Clock className="w-3 h-3 animate-pulse" />
                <span>
                  Remplissez le N° certificat, les dates de délivrance et d'expiration — et levez les contrôles
                  préalables — pour pouvoir valider et clôturer la phase
                </span>
              </div>
            )}
          </div>
        );

      case 5:
        return (
          <div className="space-y-5 animate-fade-up">
            {!peutChargerFichiers && (
              <div className="p-3 rounded-xl border border-warning/40 bg-warning/10 text-xs text-foreground">
                Publication réservée au chef d’équipe ou à l’administrateur — lecture seule.
              </div>
            )}
            <div className="p-5 bg-gradient-to-br from-brand-soft/10 to-transparent border border-brand/20 rounded-2xl">
              <div className="flex items-center gap-3 mb-4">
                <div className="kpi-icon !w-10 !h-10 bg-brand-soft">
                  <Globe className="h-5 w-5 text-brand" />
                </div>
                <div>
                  <h4 className="text-sm font-semibold text-foreground">Publication Statut</h4>
                  <p className="text-xs text-muted-foreground">Phase 5 — Publication officielle AIP</p>
                </div>
              </div>
            </div>
            <div className="p-4 bg-card border border-border rounded-xl">
              <div className="form-field">
                <label className="filter-label"><Globe className="h-3.5 w-3.5 mr-1 inline" />Statut officiel *</label>
                <select aria-label="Statut officiel" className={`form-select ${focusClass}`} style={selectStyle} value={phaseData.statut_officiel || ''} onChange={(e) => setPhaseData({ ...phaseData, statut_officiel: e.target.value as any })} disabled={isLocked || isCompleted || !peutChargerFichiers}>
                  <option value="">Sélectionner</option>
                  <option value="certifie">Certifié</option>
                  <option value="certifie_restrictions">Certifié avec restrictions</option>
                  <option value="non_certifie">Non certifié</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="form-field">
                <label className="filter-label"><Calendar className="h-3.5 w-3.5 mr-1 inline" />Date publication AIP *</label>
                <input aria-label="Date publication AIP" type="date" className={`form-input ${focusClass}`} value={phaseData.date_publication_aip || ''} onChange={(e) => setPhaseData({ ...phaseData, date_publication_aip: e.target.value })} disabled={isLocked || isCompleted || !peutChargerFichiers} />
              </div>
              <div className="form-field">
                <label className="filter-label"><FileText className="h-3.5 w-3.5 mr-1 inline" />Référence AIP</label>
                <input aria-label="AIP/AAAA/NNN" className={`form-input ${focusClass}`} value={phaseData.reference_aip || ''} onChange={(e) => setPhaseData({ ...phaseData, reference_aip: e.target.value })} disabled={isLocked || isCompleted || !peutChargerFichiers} placeholder="AIP/AAAA/NNN" />
              </div>
            </div>
          </div>
        );

      default:
        return null;
    }
  };

  if (!mounted || !open) return null;

  // Phases 1 et 2 : workflow exploitant → inspecteur (statut requis pour agir)
  const hasWorkflow = !!(phaseData.statut && (phase === 1 || phase === 2))

  return (
    <>
    <FormShell
      open={mounted && open}
      onClose={() => onOpenChange(false)}
      title={`Phase ${phase} — ${getPhaseTitle()}`}
      icon={Shield}
      size="3xl"
      dataRole={userRole}
      progress={phaseProgress}
      tabs={
        hasWorkflow
          ? [{ id: 'informations', label: 'Informations' }]
          : phase === 3
            ? [{ id: 'informations', label: 'Informations' }]
            : phase >= 4
              ? [
                  { id: 'informations', label: 'Informations' },
                  { id: 'documents', label: 'Documents & Signature' },
                ]
              : [{ id: 'informations', label: 'Informations' }]
      }
      activeTab={activeTab}
      onTabChange={setActiveTab}
      footer={
        hasWorkflow ? undefined : (
          <div className="flex justify-end gap-3">
            <button className="btn btn-secondary" onClick={() => onOpenChange(false)}>
              <XCircle className="w-4 h-4" /> Fermer
            </button>
            {phase >= 3 && (
              <>
                <button
                  className="btn btn-secondary gap-2"
                  onClick={handleSave}
                  disabled={isLocked || isCompleted || isSubmitting}
                >
                  {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileText className="w-4 h-4" />}
                  {isSubmitting ? 'Enregistrement...' : 'Enregistrer'}
                </button>
                {phase < 5 && canAdvance && (
                  <button
                    className="btn btn-primary gap-2"
                    onClick={() => handleSave(true)}
                    disabled={isLocked || isCompleted || isSubmitting}
                  >
                    {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                    {isSubmitting ? 'Validation...' : 'Valider et clôturer'}
                  </button>
                )}
              </>
            )}
          </div>
        )
      }
    >
      <div>
            <p className="text-muted text-sm mb-4">
              Aérodrome: {aerodrome?.nom} ({aerodrome?.code_oaci})
            </p>

            {activeTab === 'informations' && (
              <div className="space-y-4">
                {renderPhaseContent()}
              </div>
            )}

            {activeTab === 'documents' && (
              <div className="space-y-4">
                <CertificationDocumentUpload
                documents={(phaseData.documents || {})}
                  onDocumentChange={(key, uploaded) => {
                    const newDocs = { ...phaseData.documents, [key]: uploaded };
                    const total = Object.keys(newDocs).length;
                    const uploadedCount = Object.values(newDocs).filter(Boolean).length;
                    const newCompletude = total > 0 ? Math.round((uploadedCount / total) * 100) : 0;
                    setPhaseData({ ...phaseData, documents: newDocs, completude: newCompletude });
                  }}
                  disabled={isLocked || isCompleted}
                  type="certification"
                  userRole={userRole}
                />
                {(phase === 1 || phase === 2) && (
                  <div className="mt-4 p-4 border border-border rounded-xl">
                    <label className="filter-label mb-2 block">Lettre de transmission DG</label>
                    <LettreTransmissionUpload
                      currentUrl={phaseData.lettre_transmission_url}
                      currentDate={phaseData.lettre_transmission_date as string | undefined}
                      onUpload={(url, _fileName, date) => setPhaseData({ ...phaseData, lettre_transmission_url: url, lettre_transmission_date: date })}
                      onRemove={() => setPhaseData({ ...phaseData, lettre_transmission_url: '', lettre_transmission_date: undefined })}
                      disabled={isLocked || isCompleted}
                    />
                  </div>
                )}
                {phase === 4 && (
                  <div className="mt-4 p-4 border border-border rounded-xl">
                    <label className="filter-label mb-2 block">Certificat signé</label>
                    <SignatureSection
                      documentType="certificat"
                      documentId={certification?.id || 'new'}
                      signataireNom="DG ANACIM"
                dateSignature={phaseData.date_signature as string | undefined}
                      onSigned={(url) => setPhaseData({ ...phaseData, certificat_url: url, date_signature: new Date().toISOString() })}
                      disabled={isLocked || isCompleted}
                    />
                  </div>
                )}
              </div>
            )}
      </div>
    </FormShell>

    {typeof window !== 'undefined' && showTypeChoice && createPortal(
      <div className="modal-overlay" data-role={userRole} onClick={() => setShowTypeChoice(null)}>
        <div role="dialog" aria-modal="true" aria-label="Fenêtre de dialogue" className="modal-content max-w-md" onClick={e => e.stopPropagation()}>
          <div className="bg-background rounded-2xl overflow-hidden border-t-4 border-t-brand">
            <div className="modal-header border-b border-border bg-gradient-to-r from-brand/10 to-transparent p-5">
              <div className="modal-title flex items-center gap-2"><ClipboardList className="w-5 h-5 text-brand" />Choisir le type de checklist</div>
              <button className="modal-close" onClick={() => setShowTypeChoice(null)}><XCircle className="w-4 h-4" /></button>
            </div>
            <div className="modal-body py-5 px-5 space-y-4">
              <p className="text-sm text-muted-foreground">Cette surveillance inclut le domaine SGS. Sélectionnez le format à consulter :</p>
              <button type="button" className="w-full flex items-center gap-4 p-4 rounded-xl border border-border hover:bg-brand-soft/30 transition-all text-left" onClick={() => {
                setShowTypeChoice(null);
                const id = phaseData.surveillance_id || phaseData.planning_id;
                const prefix = phaseData.surveillance_id ? `/surveillance/${id}` : `/preparation-checklist/${id}`;
                router.push(`${prefix}?type=standard`);
              }}>
                <div className="w-10 h-10 rounded-xl bg-brand-soft flex items-center justify-center shrink-0"><ClipboardList className="w-5 h-5 text-brand" /></div>
                <div className="flex-1 min-w-0"><p className="text-sm font-semibold text-foreground">Checklist Standard</p><p className="text-xs text-muted-foreground">Items standards RAS-14</p></div>
                <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
              </button>
              <button type="button" className="w-full flex items-center gap-4 p-4 rounded-xl border border-border hover:bg-brand-soft/30 transition-all text-left" onClick={() => {
                setShowTypeChoice(null);
                const id = phaseData.surveillance_id || phaseData.planning_id;
                const prefix = phaseData.surveillance_id ? `/surveillance/${id}` : `/preparation-checklist/${id}`;
                router.push(`${prefix}?type=sgs`);
              }}>
                <div className="w-10 h-10 rounded-xl bg-brand-soft flex items-center justify-center shrink-0"><Shield className="w-5 h-5 text-brand" /></div>
                <div className="flex-1 min-w-0"><p className="text-sm font-semibold text-foreground">Checklist SGS</p><p className="text-xs text-muted-foreground">Évaluation SGS (PAOE - Annexe 19 OACI)</p></div>
                <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
              </button>
            </div>
          </div>
        </div>
      </div>,
      document.body
    )}
    </>
  );
}

// Composant principal
export default function CertificationModule({ userRole: userRoleProp, user: userProp }: CertificationModuleProps) {
  const { startTransition } = useGlobalTransition();
  const aerodromes = useOptimizedStore(s => s.aerodromes)
  const certifications = useOptimizedStore(s => s.certifications)
  const updateCertification = useAppStore(s => s.updateCertification)
  const archiverCertification = useAppStore(s => s.archiverCertification)
  const addCertification = useAppStore(s => s.addCertification)
  const updateAerodrome = useAppStore(s => s.updateAerodrome)
  const addNotification = useAppStore(s => s.addNotification)
  const setActiveModule = useAppStore(s => s.setActiveModule)
  const storeUser = useOptimizedStore(s => s.user);
  const surveillances = useAppStore(s => s.surveillances);
  const ecarts = useAppStore(s => s.ecarts);
  const exemptions = useAppStore(s => s.exemptions);
  const profilsRisque = useAppStore(s => s.profilsRisque);
  const user = storeUser ?? userProp;
  const userRole = userRoleProp ?? userProp?.role ?? storeUser?.role ?? 'inspector';

  const [selectedPhase, setSelectedPhase] = useState<{ aerodrome: Aerodrome; phase: number } | null>(null);
  const [phaseModalOpen, setPhaseModalOpen] = useState(false);
  const [phaseViewModalOpen, setPhaseViewModalOpen] = useState(false);
  const [filterStatut, setFilterStatut] = useState<string>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [filterAerodrome, setFilterAerodrome] = useState<string>('all');
  const [filterPhase, setFilterPhase] = useState<number>(0);
  const [exemptionManagerOpen, setExemptionManagerOpen] = useState(false);
  const [currentCertificationForExemption, setCurrentCertificationForExemption] = useState<Certification | null>(null);
  const [phaseDocsAerodrome, setPhaseDocsAerodrome] = useState<Aerodrome | null>(null);
  const [phaseDocsModalOpen, setPhaseDocsModalOpen] = useState(false);

  // IA states
  const [isIaAnalyzing, setIsIaAnalyzing] = useState(false);
  const [iaAnalysis, setIaAnalysis] = useState<CertificationAnalysisResult | null>(null);
  const [showIaAnalysis, setShowIaAnalysis] = useState(false);

  const [exportLoading, setExportLoading] = useState(false);
  const handleExport = async () => {
    if (exportLoading) return;
    setExportLoading(true);
    try {
      const { genererRapportCertification } = await import('@/lib/services/exportCertification');
      await genererRapportCertification();
      addNotification({
        user_id: user?.id || '',
        type: 'success',
        title: 'Rapport PDF généré',
        message: 'Le rapport national de certification a été exporté au format PDF.',
        canal: 'in_app',
      });
    } catch (error) {
      console.error('Erreur export certification:', error);
      addNotification({
        user_id: user?.id || '',
        type: 'danger',
        title: 'Erreur',
        message: "Impossible d'exporter le rapport PDF. Veuillez réessayer.",
        canal: 'in_app',
      });
    } finally {
      setExportLoading(false);
    }
  };

  const allCertifications = certifications || [];
  // Certifications archivées (retirées du circuit actif, consultables)
  const archivedCertifications = useMemo(
    () => allCertifications
      .filter(c => c.statut_global === 'archive')
      .map(c => ({
        ...c,
        reference: c.reference || c.numero_cert || c.id,
        updated_at: c.updated_at || c.created_at,
      })),
    [allCertifications],
  );
  const internationalAerodromes = useMemo(() => {
    return aerodromes.filter(a => a.type === 'international');
  }, [aerodromes]);

  // Défini avant filteredAerodromes pour éviter la TDZ (const n'est pas hoistée)
  const getCertification = (aerodromeId: string) => {
    return allCertifications.find(c => c.aerodrome_id === aerodromeId);
  };

  const filteredAerodromes = useMemo(() => {
    let list = internationalAerodromes;

    if (searchTerm) {
      const q = searchTerm.toLowerCase();
      list = list.filter(a => a.nom.toLowerCase().includes(q) || a.code_oaci.toLowerCase().includes(q));
    }

    if (filterAerodrome !== 'all') {
      list = list.filter(a => a.id === filterAerodrome);
    }

    if (filterPhase > 0) {
      list = list.filter(a => {
        const cert = getCertification(a.id);
        return cert ? cert.phase_active === filterPhase : filterPhase === 1;
      });
    }

    if (filterStatut !== 'all') {
      list = list.filter(a => {
        const cert = getCertification(a.id);
        // Même priorité que le badge : dossier > champ legacy.
        const statut = cert?.statut_global
          ?? (a.statut_certification === 'certifie' ? 'certifie' : 'non_certifie');
        return statut === filterStatut;
      });
    }

    // Rangement unique : bloqués → en retard → en cours → non démarrés → terminés.
    return [...list].sort((a, b) =>
      prioriteDossier(getCertification(a.id) ?? null) - prioriteDossier(getCertification(b.id) ?? null));
  }, [internationalAerodromes, searchTerm, filterAerodrome, filterPhase, filterStatut, certifications]);

  const stats = useMemo(() => {
    const total = internationalAerodromes.length;
    // Une certification préexistante (champ legacy `statut_certification`,
    // sans dossier) reste une certification valide : sans elle, les cartes
    // affichaient « Certifié » alors que le KPI restait à 0.
    const certifiesLegacy = internationalAerodromes.filter(
      a => a.statut_certification === 'certifie' && !getCertification(a.id)
    ).length;
    const enCours = allCertifications.filter(c => c.statut_global === 'en_cours').length;
    const certifies = allCertifications.filter(c => c.statut_global === 'certifie').length + certifiesLegacy;
    const { expiringSoon, expired } = checkExpiringCertifications(allCertifications);

    const blockedPhases = allCertifications.reduce((acc, cert) => {
      const phaseStats = getPhaseStats(cert);
      return acc + phaseStats.blocked;
    }, 0);

    const inactivePhases = allCertifications.reduce((acc, cert) => {
      const phaseStats = getPhaseStats(cert);
      return acc + phaseStats.inactive;
    }, 0);

    return {
      total,
      enCours,
      certifies,
      expiringSoon: expiringSoon.length,
      expired: expired.length,
      blockedPhases,
      inactivePhases
    };
  }, [internationalAerodromes, allCertifications]);

  const isPhaseAccessible = (certification: Certification | undefined, aerodrome: Aerodrome, phase: number) => {
    if (aerodrome.statut_certification === 'certifie' && !certification) return true;
    if (!certification) return phase === 1;
    const currentPhase = certification.phase_active;
    return phase <= currentPhase;
  };

  const isPhaseCompleted = (certification: Certification | undefined, aerodrome: Aerodrome, phase: number) => {
    if (aerodrome.statut_certification === 'certifie' && !certification) return false;
    if (!certification) return false;
    return phase < certification.phase_active;
  };

  const handlePhaseClick = async (aerodrome: Aerodrome, phase: number, action: 'view' | 'edit' | 'notify' | 'delete' | 'exemptions') => {
    // Aérodrome déjà certifié mais sans dossier → ouvrir PhaseDocsModal
    if (aerodrome.statut_certification === 'certifie' && !getCertification(aerodrome.id)) {
      setPhaseDocsAerodrome(aerodrome);
      startTransition(() => setPhaseDocsModalOpen(true));
      return;
    }

    if (action === 'notify') {
      addNotification({
        user_id: user?.id || '',
        type: 'warning',
        title: `Phase ${phase} bloquée`,
        message: `La phase ${phase} du dossier ${aerodrome.code_oaci} est sans activité depuis plus de 30 jours.`,
        canal: 'in_app',
      });
      return;
    }

    if (action === 'delete') {
      const certification = getCertification(aerodrome.id);
      if (certification && await confirmDialog({
        title: `Réinitialiser la phase ${phase}`,
        message: `Êtes-vous sûr de vouloir réinitialiser la phase ${phase} ? Les données saisies dans cette phase seront perdues.`,
        confirmLabel: 'Réinitialiser',
        variant: 'warning',
      })) {
        const updatedPhasesData = {
          ...certification.phases_data,
          [`phase${phase}`]: {}
        };

        updateCertification(certification.id, {
          phases_data: updatedPhasesData,
          updated_at: new Date().toISOString()
        });

        addNotification({
          user_id: user?.id || '',
          type: 'warning',
          title: 'Phase réinitialisée',
          message: `Phase ${phase} du dossier ${certification.reference} a été réinitialisée.`,
          canal: 'in_app',
        });
      }
      return;
    }

    if (action === 'exemptions') {
      setCurrentCertificationForExemption(getCertification(aerodrome.id) ?? null);
      startTransition(() => setExemptionManagerOpen(true));
      return;
    }

    setSelectedPhase({ aerodrome, phase });
    if (action === 'view') {
      startTransition(() => setPhaseViewModalOpen(true));
    } else {
      startTransition(() => setPhaseModalOpen(true));
    }
  };

  const handleSavePhase = async (phaseData: CertificationPhaseData, advancePhase = true) => {
    if (!selectedPhase) return;
    try {
      const certification = getCertification(selectedPhase.aerodrome.id);
      const now = new Date().toISOString();

      // Garde-fou : la phase 4 (délivrance du certificat) exige les mêmes
      // contrôles préalables que l'homologation (surveillance transmise, écarts
      // soldés, exemptions évaluées/acceptées, risque acceptable).
      if (selectedPhase.phase === 4 && advancePhase && phaseData.numero_certificat && phaseData.date_delivrance) {
        const survId = (certification?.phases_data?.phase3 as Record<string, any> | undefined)?.surveillance_id || null;
        const controle = verifierConditionsDecision({
          surveillanceId: survId,
          surveillance: surveillances.find(s => s.id === survId) || null,
          ecarts,
          exemptions,
          parentId: certification?.id || null,
          profilRisque: profilsRisque?.[selectedPhase.aerodrome.id] || null,
        });
        if (!controle.ok) {
          const bloquants = controle.points.filter(p => p.bloquant && !p.ok).map(p => p.label).join(' ; ');
          addNotification({
            user_id: user?.id || '',
            type: 'danger',
            title: 'Délivrance bloquée',
            message: `Certificat impossible pour ${selectedPhase.aerodrome.code_oaci} : ${bloquants}.`,
            canal: 'in_app',
          });
          return;
        }
      }

      const updatedPhasesData = {
        ...(certification?.phases_data || {}),
        [`phase${selectedPhase.phase}`]: {
          ...phaseData,
          // Phase 3 : la date de fin coïncide avec la fin réelle de la phase
          // (date de clôture) dès qu'on la valide.
          ...(selectedPhase.phase === 3 && advancePhase ? { date_fin: now.slice(0, 10) } : {}),
          last_activity: now,
          ...(advancePhase ? { cloture_le: now } : {}),
        } as any
      };

      const newPhaseActive = !advancePhase
        ? (certification?.phase_active || 1)
        : selectedPhase.phase >= 5 ? 5 : (selectedPhase.phase + 1) as 1 | 2 | 3 | 4 | 5;

      // Phase 5 : la publication officialise le statut du dossier et de
      // l'aérodrome (sinon la certification restait « En cours » à vie).
      const statutPublie = selectedPhase.phase === 5 ? (phaseData.statut_officiel as string | undefined) : undefined;
      const certificationAccordee = statutPublie === 'certifie' || statutPublie === 'certifie_restrictions';
      const numCertificat = (phaseData.numero_certificat as string | undefined)
        || ((certification?.phases_data?.phase4 as Record<string, any> | undefined)?.numero_certificat as string | undefined);
      const dateDelivrance = (phaseData.date_delivrance as string | undefined)
        || ((certification?.phases_data?.phase4 as Record<string, any> | undefined)?.date_delivrance as string | undefined);

      // Phase 3 : synchroniser les groupes de vérification avec le planning
      // (délégations des domaines aux chefs de groupe + équipe de surveillance).
      if (selectedPhase.phase === 3) {
        const p3 = updatedPhasesData.phase3 as Record<string, any> | undefined
        // Surveillance déjà lancée : ouvrir un accès temporaire aux experts
        // externes ajoutés après le lancement (idempotent pour les autres).
        const surveillanceId = p3?.surveillance_id as string | undefined
        if (p3 && surveillanceId) {
          const expertsInit = normaliserExpertsExternes(p3.experts_externes)
          if (expertsInit.length > 0) {
            const storeState = useAppStore.getState()
            const { experts: expertsMaj, nouveaux } = activerAccesTemporairesExperts(expertsInit, {
              surveillanceId,
              certificationId: certification?.id,
              debutLe: now,
              codeOaci: selectedPhase.aerodrome.code_oaci || 'XXXX',
              codesExistants: (storeState.codesAcces || []).map(c => c.code),
            })
            if (nouveaux.length > 0) {
              const expiresAt = new Date(Date.now() + 365 * 86400000).toISOString()
              for (const acces of nouveaux) {
                const description = construireDescriptionAccesExpert(
                  { id: acces.expert_id, nom: acces.nom },
                  { surveillanceId, certificationId: certification?.id },
                )
                storeState.genererCode(
                  selectedPhase.aerodrome.id,
                  description,
                  expiresAt,
                  acces.code,
                  'EX',
                  '', '', '', '', '', '', '',
                  acces.email,
                )
              }
              p3.experts_externes = expertsMaj
              p3.groupes = synchroniserExpertsDansGroupes(normaliserGroupes(p3.groupes), expertsMaj)
            }
          }
        }
        const planningId = p3?.planning_id as string | undefined
        if (planningId) {
          const groupes = normaliserGroupes(p3?.groupes)
          const delegationsGroupes = construireDelegationsDepuisGroupes(groupes)
          const membresGroupes = membresInternesDesGroupes(groupes)
          const equipe = [...new Set([
            ...(Array.isArray(p3?.equipe_ids) ? p3.equipe_ids : []),
            ...(p3?.chef_id ? [p3.chef_id] : []),
            ...membresGroupes,
          ].filter(Boolean))]
          const patchPlanning: Record<string, unknown> = {}
          if (Object.keys(delegationsGroupes).length > 0) patchPlanning.delegations = delegationsGroupes
          if (equipe.length > 0) patchPlanning.equipe_ids = equipe
          if (p3?.chef_id) patchPlanning.chef_id = p3.chef_id
          if (Object.keys(patchPlanning).length > 0) {
            await useAppStore.getState().updatePlanning(planningId, patchPlanning as never)
          }
        }
      }

      if (certification) {
        const phase4Data = updatedPhasesData.phase4 as Record<string, any> | undefined
        const numCertificatFinal = numCertificat || (phase4Data?.numero_certificat as string | undefined)
        const dateDelivranceFinale = dateDelivrance || (phase4Data?.date_delivrance as string | undefined)
        const dateExpirationFinale = (phaseData.date_expiration as string | undefined) || (phase4Data?.date_expiration as string | undefined)
        await updateCertification(certification.id, {
          phases_data: updatedPhasesData,
          phase_active: newPhaseActive,
          updated_at: now,
          ...(statutPublie
            ? { statut_global: certificationAccordee ? 'certifie' : statutPublie === 'non_certifie' ? 'en_cours' : 'certifie' }
            : {}),
          ...(selectedPhase.phase >= 4 && (numCertificatFinal || dateDelivranceFinale || dateExpirationFinale)
            ? {
                ...(numCertificatFinal ? { numero_cert: numCertificatFinal } : {}),
                ...(dateDelivranceFinale ? { date_delivrance: dateDelivranceFinale } : {}),
                ...(dateExpirationFinale ? { date_expiration: dateExpirationFinale } : {}),
              }
            : {}),
        } as any);
        if (statutPublie) {
          await updateAerodrome(selectedPhase.aerodrome.id, {
            statut_certification: certificationAccordee ? 'certifie' : 'non_certifie',
            ...(certificationAccordee
              ? { certifie_le: dateDelivrance, numero_certificat: numCertificat }
              : {}),
          }).catch(() => {});
        }
      } else if (advancePhase) {
        const year = new Date().getFullYear()
        await addCertification({
          id: crypto.randomUUID(),
          aerodrome_id: selectedPhase.aerodrome.id,
          reference: `CERT-${selectedPhase.aerodrome.code_oaci}-${year}`,
          phase_active: newPhaseActive,
          phases_data: updatedPhasesData,
          statut_global: 'en_cours',
          created_at: now,
          updated_at: now,
        });
      }

      addNotification({
        user_id: user?.id || '',
        type: 'success',
        title: 'Phase mise à jour',
        message: `Phase ${selectedPhase.phase} du dossier ${selectedPhase.aerodrome.code_oaci} enregistrée.${advancePhase ? ` Phase ${newPhaseActive} débloquée.` : ''}`,
        canal: 'in_app',
      });
    } catch (error) {
      console.error('Erreur sauvegarde phase certification:', error)
      addNotification({
        user_id: user?.id || '',
        type: 'danger',
        title: 'Erreur',
        message: 'Impossible de sauvegarder la phase. Veuillez réessayer.',
        canal: 'in_app',
      })
    }
  };

  const handleRestoreFromArchive = async (item: Certification) => {
    try {
      await updateCertification(item.id, { statut_global: 'en_cours', archived_at: null });
      addNotification({
        user_id: user?.id || '',
        type: 'success',
        title: 'Dossier restauré',
        message: `Le dossier ${item.reference} a été restauré depuis les archives.`,
        canal: 'in_app',
      });
    } catch (error) {
      console.error('Erreur restauration certification:', error)
    }
  };

  /**
   * Archivage d'une certification délivrée : la retire du circuit actif,
   * la rend consultable dans les archives (ANACIM + exploitant) et conserve
   * l'entrée du registre officiel (idempotente par source_id).
   */
  const handleArchiverCertification = async (cert: Certification) => {
    const ok = await confirmDialog({
      title: 'Archiver la certification',
      message: `Archiver définitivement la certification ${cert.numero_cert || cert.reference} ?\n\nLe dossier restera consultable dans les archives et au registre officiel.`,
      confirmLabel: 'Archiver',
      variant: 'warning',
    });
    if (!ok) return;
    archiverCertification(cert.id);
    addNotification({
      user_id: user?.id || '',
      type: 'success',
      title: 'Certification archivée',
      message: `Le dossier ${cert.numero_cert || cert.reference} est archivé et inscrit au registre.`,
      canal: 'in_app',
    });
  };

  const handleIaAnalyze = async (certification: Certification | undefined) => {
    if (!certification) return;
    setIsIaAnalyzing(true);
    try {
      const result = await certificationAgent.analyzeProcess({
        processId: certification.id,
        type: 'certification',
        options: {
          includePredictions: true,
          includeBlockageDetection: true,
          includeInspectorSuggestions: true,
        },
      });
      setIaAnalysis(result);
      startTransition(() => setShowIaAnalysis(true));
      addNotification({
        user_id: user?.id || '',
        type: 'success',
        title: 'Analyse IA terminée',
        message: `${result.suggestions.actionsPrioritaires.length} action(s) prioritaire(s) identifiée(s)`,
        canal: 'in_app',
      });
    } catch (error) {
      addNotification({
        user_id: user?.id || '',
        type: 'danger',
        title: 'Erreur IA',
        message: error instanceof Error ? error.message : 'Analyse impossible',
        canal: 'in_app',
      });
    } finally {
      setIsIaAnalyzing(false);
    }
  };


  const getPhaseLastActivity = (certification: Certification | undefined, phase: number): string | null => {
    const phaseData = (certification?.phases_data as Record<string, CertificationPhaseData | undefined>)?.[`phase${phase}`];
    if (!phaseData) return null;

    const dates = [
      phaseData.last_activity,
      phaseData.date_reception,
      phaseData.date_verification,
      phaseData.date_delivrance,
      phaseData.cloture_le
    ].filter((d): d is string => Boolean(d));

    if (dates.length === 0) return null;

    const timestamps = dates.map(d => {
      const t = new Date(d).getTime();
      return isNaN(t) ? 0 : t;
    }).filter(t => t > 0);

    if (timestamps.length === 0) return null;

    const latest = new Date(Math.max(...timestamps));
    const daysDiff = Math.floor((new Date().getTime() - latest.getTime()) / (1000 * 60 * 60 * 24));

    if (daysDiff === 0) return "Aujourd'hui";
    if (daysDiff === 1) return "Hier";
    return `Il y a ${daysDiff} jours`;
  };

  const getDaysInactive = (certification: Certification | undefined, phase: number): number => {
    const phaseData = (certification?.phases_data as Record<string, CertificationPhaseData | undefined>)?.[`phase${phase}`];
    if (!phaseData) return 0;

    const dates = [
      phaseData.last_activity,
      phaseData.date_reception,
      phaseData.date_verification,
      phaseData.date_delivrance
    ].filter((d): d is string => Boolean(d));

    if (dates.length === 0) return 0;

    const timestamps = dates.map(d => {
      const t = new Date(d).getTime();
      return isNaN(t) ? 0 : t;
    }).filter(t => t > 0);

    if (timestamps.length === 0) return 0;

    const latest = new Date(Math.max(...timestamps));
    return Math.floor((new Date().getTime() - latest.getTime()) / (1000 * 60 * 60 * 24));
  };

  return (
    <div className="space-y-6 animate-fade-up" data-role={userRole} data-module="certification">

      {/* En-tête */}
      <ModuleHeader
        icon={<ShieldCheck className="h-6 w-6" />}
        title="Certification"
        description="Gestion des certifications des aérodromes internationaux"
        actions={<button className="btn btn-secondary gap-2 flex items-center" onClick={handleExport} disabled={exportLoading}>
          {exportLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
          {exportLoading ? 'Export en cours…' : 'Exporter'}
        </button>}
      />

      {/* KPIs */}
      <div className="kpi-grid">
        <div className="kpi-card"><div className="kpi-icon bg-brand-soft"><BarChart3 className="w-5 h-5 text-brand" /></div><div className="kpi-content"><div className="kpi-label">Total</div><div className="kpi-value">{stats.total}</div></div></div>
        <div className="kpi-card"><div className="kpi-icon bg-warning-soft"><Clock className="w-5 h-5 text-warning" /></div><div className="kpi-content"><div className="kpi-label">En cours</div><div className="kpi-value text-warning">{stats.enCours}</div></div></div>
        <div className="kpi-card"><div className="kpi-icon bg-success-soft"><ShieldCheck className="w-5 h-5 text-success" /></div><div className="kpi-content"><div className="kpi-label">Certifiés</div><div className="kpi-value text-success">{stats.certifies}</div></div></div>
        <div className="kpi-card"><div className="kpi-icon bg-warning-soft"><AlertTriangle className="w-5 h-5 text-warning" /></div><div className="kpi-content"><div className="kpi-label">Exp. ≤ 30j</div><div className="kpi-value text-warning">{stats.expiringSoon}</div></div></div>
        <div className="kpi-card"><div className="kpi-icon bg-danger-soft"><AlertCircle className="w-5 h-5 text-danger" /></div><div className="kpi-content"><div className="kpi-label">Expirés</div><div className="kpi-value text-danger">{stats.expired}</div></div></div>
        <div className="kpi-card"><div className="kpi-icon bg-danger-soft"><Lock className="w-5 h-5 text-danger" /></div><div className="kpi-content"><div className="kpi-label">Blocages</div><div className="kpi-value text-danger">{stats.blockedPhases}</div></div></div>
      </div>

      {/* Filtres & recherche */}
      <Card className="border-brand/20 bg-brand-soft/30" icon={<Filter className="w-4 h-4 text-brand" />} title="Filtres & recherche">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex-1 min-w-[200px] relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <input aria-label="Rechercher un aérodrome..."
              type="text"
              placeholder="Rechercher un aérodrome..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className={`w-full h-10 pl-9 pr-3 rounded-xl border border-border bg-background text-foreground placeholder:text-muted-foreground ${focusClass}`}
            />
          </div>

          <select aria-label="Filtrer par aérodrome"
            value={filterAerodrome}
            onChange={(e) => setFilterAerodrome(e.target.value)}
            className={`h-10 px-3 pr-8 rounded-xl border border-border bg-background text-foreground text-sm cursor-pointer appearance-none ${focusClass}`}
            style={selectStyle}
          >
            <option value="all">Tous aérodromes</option>
            {internationalAerodromes.map(a => (
              <option key={a.id} value={a.id}>{a.code_oaci} — {a.nom}</option>
            ))}
          </select>

          <select aria-label="Filtrer par phase"
            value={filterPhase}
            onChange={(e) => setFilterPhase(Number(e.target.value))}
            className={`h-10 px-3 pr-8 rounded-xl border border-border bg-background text-foreground text-sm cursor-pointer appearance-none ${focusClass}`}
            style={selectStyle}
          >
            <option value={0}>Toutes phases</option>
            <option value={1}>Phase 1</option>
            <option value={2}>Phase 2</option>
            <option value={3}>Phase 3</option>
            <option value={4}>Phase 4</option>
            <option value={5}>Phase 5</option>
          </select>

          <select aria-label="Filtrer par statut"
            value={filterStatut}
            onChange={(e) => setFilterStatut(e.target.value)}
            className={`h-10 px-3 pr-8 rounded-xl border border-border bg-background text-foreground text-sm cursor-pointer appearance-none ${focusClass}`}
            style={selectStyle}
          >
            <option value="all">Tous statuts</option>
            <option value="en_cours">En cours</option>
            <option value="certifie">Certifié</option>
            <option value="non_certifie">Non certifié</option>
            <option value="expire">Expiré</option>
          </select>
        </div>
      </Card>

      {/* Liste des certifications */}
      <AccordionGroup spacing="sm">
        {filteredAerodromes.map((aerodrome) => {
          const certification = getCertification(aerodrome.id);
          const phaseActive = certification?.phase_active || 1;

          // Le dossier de certification prime sur le champ legacy
          // `aerodromes.statut_certification` : un dossier actif (phase 1/5)
          // ne doit pas s'afficher « Certifié ». Le champ legacy ne sert que
          // de repli pour les certifications préexistantes (sans dossier).
          const statutBadge = certification?.statut_global === 'certifie' ? 'success' :
            certification?.statut_global === 'expire' ? 'danger' :
            certification?.statut_global === 'suspendu' ? 'warning' :
            certification ? (certification.statut_global === 'archive' ? 'neutral' : 'primary') :
            aerodrome.statut_certification === 'certifie' ? 'success' : 'neutral';
          const statutLabel = certification?.statut_global === 'certifie' ? 'Certifié' :
            certification?.statut_global === 'expire' ? 'Expiré' :
            certification?.statut_global === 'suspendu' ? 'Suspendu' :
            certification ? (certification.statut_global === 'archive' ? 'Archivé' : 'En cours') :
            aerodrome.statut_certification === 'certifie' ? 'Certifié' : 'Non certifié';

          const bloque = estDossierBloque(certification ?? null);
          return (
            <AccordionSection
              key={aerodrome.id}
              icon={certification?.statut_global === 'certifie' ? <ShieldCheck className="w-4 h-4 text-white" /> : <Shield className="w-4 h-4 text-white" />}
              title={<><span className="code-oaci-badge mr-2">{aerodrome.code_oaci}</span>{aerodrome.nom}</>}
              badges={
                <>
                  <span className={`badge ${statutBadge}`}>{statutLabel}</span>
                  {bloque && <span className="badge danger">Bloqué</span>}
                  {certification?.date_expiration && (
                    <span className={`badge ${
                      new Date(certification.date_expiration) < new Date() ? 'danger' :
                      new Date(certification.date_expiration).getTime() - Date.now() < 60 * 24 * 3600 * 1000 ? 'warning' : 'neutral'
                    }`}>
                      Expire: {new Date(certification.date_expiration).toLocaleDateString('fr-FR')}
                    </span>
                  )}
                  {certification && <span className="badge outline">Phase {phaseActive}/5</span>}
                  {!certification && aerodrome.statut_certification === 'certifie' && (
                    <span className="badge outline">Préexistante</span>
                  )}
                </>
              }
              actions={
                <>
                  {certification?.statut_global === 'certifie' && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        handleArchiverCertification(certification);
                      }}
                      className="action-button text-brand"
                      aria-label="Archiver la certification délivrée" title="Archiver la certification délivrée"
                    >
                      <Archive className="w-4 h-4" />
                    </button>
                  )}
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handleIaAnalyze(certification);
                    }}
                    disabled={isIaAnalyzing}
                    className="action-button text-brand"
                    title="Analyser avec IA"
                  >
                    {isIaAnalyzing ? <Loader2 className="w-4 h-4 animate-spin" /> : <AerorisqMark className="w-4 h-4" />}
                  </button>
                </>
              }
            >
              {certification && (
                <CertExpiryAlert
                  certification={certification}
                  onRenouvellement={() => {
                    addNotification({
                      user_id: user?.id || '',
                      type: 'info',
                      title: 'Renouvellement',
                      message: `Préparation du renouvellement pour ${aerodrome.code_oaci}`,
                      canal: 'in_app',
                    });
                  }}
                />
              )}

              {!certification && aerodrome.statut_certification === 'certifie' ? (
                <div className="p-4 bg-gradient-to-r from-brand-soft/10 to-transparent border border-brand/20 rounded-xl flex items-center justify-between flex-wrap gap-3">
                  <div className="flex items-center gap-3">
                    <div className="kpi-icon !w-10 !h-10 bg-brand-soft">
                      <FileText className="h-5 w-5 text-brand" />
                    </div>
                    <div>
                      <h4 className="text-sm font-semibold text-foreground">Certification préexistante</h4>
                      <p className="text-xs text-muted-foreground">Ajoutez les preuves par phase et finalisez dans le registre</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handlePhaseClick(aerodrome, 1, 'view')}
                    className="btn btn-primary gap-2"
                  >
                    <Upload className="w-4 h-4" /> Ajouter les preuves par phase
                  </button>
                </div>
              ) : !certification ? (
                <div className="p-6 bg-card border border-border rounded-xl text-center">
                  <Shield className="h-12 w-12 text-muted mx-auto mb-4" />
                  <p className="font-semibold text-foreground">Aérodrome non certifié</p>
                  <p className="text-sm text-muted-foreground mt-2 max-w-md mx-auto">
                    L'exploitant doit être invité à soumettre une expression d'intérêt de certification depuis son portail point focal.
                  </p>
                </div>
              ) : (
                PHASES.map(({ phase, title, icon, description }) => {
                  const phaseData = certification?.phases_data?.[`phase${phase}`] as CertificationPhaseData | undefined;
                  const isSurveillancePhase = phase === 3;
                  const surv = isSurveillancePhase && phaseData?.surveillance_id
                    ? surveillances.find(s => s.id === phaseData.surveillance_id) : undefined;
                  const relatedEcarts = surv ? ecarts.filter(e => e.surveillance_id === surv.id) : [];
                  const allPacAccepted = relatedEcarts.length === 0 || relatedEcarts.every(e => e.statut === 'pac_accepte' || e.statut === 'cloture');
                  const isSurvTransmise = surv?.statut === 'transmise';
                  const surveillanceBadge = isSurveillancePhase && phaseActive === phase ? (
                    surv ? (
                      isSurvTransmise ? (
                        allPacAccepted ? <span className="badge success">PAC validés</span>
                        : <span className="badge warning">Attente de PAC</span>
                      ) : <span className="badge primary pulse">Surveillance en cours</span>
                    ) : <span className="badge warning">En attente vérification sur site</span>
                  ) : undefined;
                  return (
                  <PhaseCard
                    key={phase}
                    phase={phase}
                    title={title}
                    icon={icon}
                    description={description}
                    isActive={phaseActive === phase}
                    isCompleted={isPhaseCompleted(certification, aerodrome, phase)}
                    isLocked={!isPhaseAccessible(certification, aerodrome, phase)}
                    data={phaseData}
                    lastActivity={getPhaseLastActivity(certification, phase)}
                    daysInactive={getDaysInactive(certification, phase)}
                    onView={() => handlePhaseClick(aerodrome, phase, 'view')}
                    onEdit={() => handlePhaseClick(aerodrome, phase, 'edit')}
                    onNotify={() => handlePhaseClick(aerodrome, phase, 'notify')}
                    onDelete={() => handlePhaseClick(aerodrome, phase, 'delete')}
                    onManageExemptions={() => handlePhaseClick(aerodrome, phase, 'exemptions')}
                    surveillanceBadge={surveillanceBadge}
                  />
                  );
                })
              )}
            </AccordionSection>
          );
        })}

        {filteredAerodromes.length === 0 && (
          <Card className="[&>div:last-child]:!py-12 [&>div:last-child]:!text-center">
            <Shield className="h-12 w-12 text-muted mx-auto mb-4" />
            <p className="text-muted">Aucun aérodrome international trouvé</p>
          </Card>
        )}
      </AccordionGroup>

      {/* Archives : dossiers certifiés puis archivés */}
      {archivedCertifications.length > 0 && (
        <div className="mt-6">
          <ArchiveAccordion
            items={archivedCertifications}
            type="certification"
            onRestore={handleRestoreFromArchive}
          />
        </div>
      )}

      {/* Modal de consultation détaillée (bouton Voir) */}
      {selectedPhase && (
        <PhaseDetailsModal
          open={phaseViewModalOpen}
          onOpenChange={setPhaseViewModalOpen}
          phase={selectedPhase.phase}
          aerodrome={selectedPhase.aerodrome}
          certification={getCertification(selectedPhase.aerodrome.id)}
          userRole={userRole}
          onEdit={() => startTransition(() => setPhaseModalOpen(true))}
        />
      )}

      {/* Modal de phase (édition) */}
      {selectedPhase && (
        <PhaseModal
          open={phaseModalOpen}
          onOpenChange={setPhaseModalOpen}
          phase={selectedPhase.phase}
          aerodrome={selectedPhase.aerodrome}
          certification={getCertification(selectedPhase.aerodrome.id)}
          onSave={handleSavePhase}
          userRole={userRole}
        />
      )}

      {/* Modal de gestion des exemptions */}
      {exemptionManagerOpen && currentCertificationForExemption && (
        <ExemptionManager
          open={exemptionManagerOpen}
          onOpenChange={setExemptionManagerOpen}
          parentId={currentCertificationForExemption.id}
          parentType="certification"
          parentReference={currentCertificationForExemption.reference}
          aerodromeId={currentCertificationForExemption.aerodrome_id}
          userRole={userRole}
        />
      )}

      {/* PhaseDocsModal pour aérodromes déjà certifiés */}
      {phaseDocsModalOpen && phaseDocsAerodrome && (
        <PhaseDocsModal
          open={phaseDocsModalOpen}
          onOpenChange={setPhaseDocsModalOpen}
          aerodrome={phaseDocsAerodrome}
          type="certification"
        />
      )}
    </div>
  );
}