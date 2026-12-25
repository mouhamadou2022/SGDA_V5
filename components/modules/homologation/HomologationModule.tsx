// components/modules/homologation/HomologationModule.tsx
'use client';


import { AerorisqMark } from '@/components/ui/AerorisqMark'
import React, { useState, useMemo, useEffect } from 'react';
import {
  createPortal } from 'react-dom';
import { useRouter } from 'next/navigation';
import { Scale,
  ShieldCheck,
  AlertCircle,
  ClipboardList,
  Eye,
  PenSquare,
  Trash2,
  Lock,
  CheckCircle2,
  Clock,
  FileText,
  Calendar,
  Users,
  MapPin,
  Download,
  Upload,
  XCircle,
  Search,
  User,
  Paperclip,
  AlertTriangle,
  Shield,
  Loader2,
  BarChart3,
  Filter,
  ChevronRight,
} from 'lucide-react'

import { useAppStore, Homologation, Aerodrome, Planning } from '@/lib/store';
import { confirmDialog } from '@/lib/confirmDialog';
import { ModuleHeader } from '@/components/layout/ModuleHeader';
import { Card } from '@/components/ui/card';
import { AccordionSection, AccordionGroup } from '@/components/ui/AccordionSection';
import { FormShell } from '@/components/ui/FormShell';
import { certificationAgent, CertificationAnalysisResult } from '@/lib/ia/agents/certificationAgent';
import { getPhaseStats as getHomoPhaseStats } from '@/lib/homologationUtils';
import { CertificationDocumentUpload } from '../certification/CertificationDocumentUpload';
import { AssignationInstruction, peutInstruire } from '../certification/AssignationInstruction';
import { peutInstruireRole } from '@/lib/config';
import { lireInstruction } from '@/lib/instructionHabilitation';
import { prioriteDossier, estDossierBloque } from '@/lib/processusTri';
import { verifierConditionsDecision } from '@/lib/workflow/decisionGate';
import { ecartCouvertParExemptionAcceptee, estExemptionAcceptee } from '@/lib/exemptions';
import { doitProposer, notifierChefProposition, notifierProposant, retransmettreDecision } from '@/lib/instructionValidation';
import { LettreTransmissionUpload } from '@/components/ui/LettreTransmissionUpload';
import { ExemptionManager } from '../exemptions/ExemptionManager';
import { PhaseDocsModal } from '../certification/PhaseDocsModal';
import { GroupesVerificationPhase3 } from '../certification/GroupesVerificationPhase3';
import { HomologationPhaseDetailsModal } from './HomologationPhaseDetailsModal';
import {
  normaliserGroupes,
  validerGroupes,
  construireDelegationsDepuisGroupes,
  membresInternesDesGroupes,
} from '@/lib/certification/groupesVerification';

const focusClass = "focus:outline-none focus:shadow-[0_0_0_2px_var(--s-accent)] focus:border-transparent transition-all";
const selectStyle = {
  backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='14' viewBox='0 0 24 24' fill='none' stroke='%2394a3b8' stroke-width='2'%3E%3Cpolyline points='6 9 12 15 18 9'/%3E%3C/svg%3E")`,
  backgroundPosition: 'right 0.75rem center',
  backgroundRepeat: 'no-repeat'
};

interface HomologationModuleProps {
  userRole?: string;
  user?: { role?: string; id?: string; prenom?: string; nom?: string };
}

// Types pour les phases
interface PhaseInfo {
  phase: 1 | 2 | 3;
  title: string;
  icon: React.ElementType;
  description: string;
}

interface PhaseCardProps {
  phase: 1 | 2 | 3;
  title: string;
  icon: React.ElementType;
  description: string;
  isActive: boolean;
  isCompleted: boolean;
  isLocked: boolean;
  data?: Homologation['phases_data']['phase1'];
  onView?: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
  onNotify?: () => void;
  onManageExemptions?: () => void;
  lastActivity: string | null;
  daysInactive: number;
  surveillanceBadge?: React.ReactNode;
}

type HomologationPhaseDataLocal =
  Partial<NonNullable<Homologation['phases_data']['phase1']>> &
  Partial<NonNullable<Homologation['phases_data']['phase2']>> &
  Partial<NonNullable<Homologation['phases_data']['phase3']>> &
  { [key: string]: any };

interface PhaseModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  phase: number;
  aerodrome: Aerodrome;
  homologation: Homologation | undefined;
  onSave: (phaseData: Partial<HomologationPhaseDataLocal>, advancePhase?: boolean) => void | Promise<void>;
  userRole: string;
}

const PHASES: PhaseInfo[] = [
  { phase: 1, title: "Demande Formelle", icon: ClipboardList, description: "Instruction du dossier d'homologation" },
  { phase: 2, title: "Vérification sur Site", icon: MapPin, description: "Visite de vérification terrain" },
  { phase: 3, title: "Délivrance Décision", icon: Scale, description: "Décision d'homologation" },
];

// Composant PhaseCard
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
      if (phase === 3) {
        // Phase 3 : progression = champs de décision renseignés.
        const d3 = data as unknown as Record<string, any> | undefined
        const champs = [d3?.numero_decision, d3?.date_delivrance, d3?.nature_decision, d3?.decision_url].filter(Boolean).length
        return Math.round((champs / 4) * 100);
      }
      if (!data?.date_reception && phase > 1) return 75;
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
    if (isActive && phase === 3) {
      // La phase 3 est une décision ANACIM : il n'y a pas d'attente côté
      // exploitant (aucune action exploitant n'existe pour cette phase).
      const d3 = data as unknown as Record<string, any> | undefined
      const champs = [d3?.numero_decision, d3?.date_delivrance, d3?.nature_decision, d3?.decision_url].filter(Boolean).length
      return <span className="badge primary">{champs > 0 ? 'Décision en cours' : 'En cours'}</span>;
    }
    if (isActive && phase === 2 && !data?.date_reception) return <span className="badge warning">En attente exploitant</span>;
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
              {!!(data as Record<string, unknown>)?.responsable_nom && (
                <div className="flex items-center gap-1 text-muted">
                  <User className="h-3 w-3" />
                  <span>{String((data as Record<string, unknown>).responsable_nom ?? '')}</span>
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
                {(phase !== 1) && (
                  <button className="action-button" onClick={onEdit} aria-label="Modifier" title="Modifier">
                    <PenSquare className="h-4 w-4" />
                  </button>
                )}
                {(phase === 2 || phase === 3) && onManageExemptions && (
                  <button className="action-button text-brand" onClick={onManageExemptions} aria-label="Gérer les exemptions" title="Gérer les exemptions">
                    <Shield className="h-4 w-4" />
                  </button>
                )}
                {(phase !== 1) && onDelete && (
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
function PhaseModal({
  open,
  onOpenChange,
  phase,
  aerodrome,
  homologation,
  onSave,
  userRole
}: PhaseModalProps) {
  const [phaseData, setPhaseData] = useState<HomologationPhaseDataLocal>(
    homologation?.phases_data?.[`phase${phase}` as keyof Homologation['phases_data']] || {}
  );
  const [activeTab, setActiveTab] = useState('informations');
  const [mounted, setMounted] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [inspecteurFichiers, setInspecteurFichiers] = useState<{ nom: string; url: string }[]>(
    phaseData.inspecteur_fichiers || []
  );
  const [isDeciding, setIsDeciding] = useState(false);
  const today = new Date().toISOString().split('T')[0];
  // La vérification a lieu à la date réelle de la visite : elle peut être
  // antérieure à aujourd'hui (dossier clôturé après coup). Seul l'ordre
  // début/fin est contraint.
  const dateError = phaseData.date_fin && phaseData.date_debut && phaseData.date_fin < phaseData.date_debut
    ? 'La date de fin doit être postérieure ou égale à la date de début'
    : null;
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

  useEffect(() => {
    setMounted(true);
    if (open && homologation) {
      const stored = homologation?.phases_data?.[`phase${phase}` as keyof Homologation['phases_data']] as HomologationPhaseDataLocal | undefined;
      setPhaseData(stored || {});
      setInspecteurFichiers((stored as { inspecteur_fichiers?: { nom: string; url: string }[] } | undefined)?.inspecteur_fichiers || []);
    }
  }, [open, homologation, phase]);

  const isLocked = false;
  const isCompleted = phase < (homologation?.phase_active ?? 1);
  // Progression affichée dans l'en-tête du modal : cohérente avec la carte de phase.
  const phaseProgress = useMemo(() => {
    if (isCompleted) return 100
    const statut = phaseData.statut
    if (statut === 'favorable' || statut === 'defavorable') return 100
    if (phaseData.completude) return Math.round(phaseData.completude)
    if (!phaseData.date_reception && phase > 1) return 75
    return 50
  }, [isCompleted, phase, phaseData])
  // Étape 2 : équipe désignée UNE FOIS par dossier (clé partagée, repli étape 1).
  // L'assignation sert aussi à identifier le chef de dossier en phase 3 :
  // elle ne doit donc pas être relue uniquement pour la phase 1 (sinon la
  // décision d'homologation restait réservée à l'admin, contrairement au
  // libellé affiché « chef d'équipe ou administrateur »).
  const assignationPhase = lireInstruction(homologation?.phases_data as Record<string, never> | undefined)
  const droitInstruire = phase === 1
    ? peutInstruire(assignationPhase, utilisateurCourant?.id, userRole)
    : true;
  // Fichiers/documents : phase 1 = admin seul ; phase 3 = chef ou admin ;
  // phase 2 = règles surveillance (inchangées). Les autres = lecture seule.
  const estAdminLocal = userRole === 'admin';
  const phase2Data = homologation?.phases_data?.phase2 as Record<string, any> | undefined
  const surveillancePhase2 = phase2Data?.surveillance_id
    ? surveillances.find(s => s.id === phase2Data.surveillance_id)
    : undefined
  const chefDossierId = assignationPhase.chef_id || phase2Data?.chef_id || surveillancePhase2?.chef_id
  const estChefDossier = !!chefDossierId && utilisateurCourant?.id === chefDossierId;
  const peutChargerFichiers = phase === 1
    ? estAdminLocal
    : phase === 3
      ? (estAdminLocal || estChefDossier)
      : true;
  // Étape 3 : le chef (ou l'admin) valide les avis proposés.
  const [commentaireRetour, setCommentaireRetour] = useState('');
  const propositionEnAttente = (phaseData as Record<string, unknown>).proposition_avis as string | undefined;
  const estChefValidateur = phase === 1 &&
    !!propositionEnAttente &&
    (!!assignationPhase.chef_id || userRole === 'admin') &&
    (utilisateurCourant?.id === assignationPhase.chef_id || userRole === 'admin');

  const handleAccuseReception = async () => {
    // Accusé de réception réservé à l'admin (demandes d'homologation).
    if (userRole !== 'admin') return;
    const now = new Date().toISOString();
    // Passer l'objet mis à jour directement : `handleSave()` lit `phaseData`
    // dans la closure courante et perdrait le statut « accusé ».
    const updated = { ...phaseData, statut: 'accuse' as const, date_accuse_reception: now };
    setPhaseData(updated);
    await onSave(updated, false);
    onOpenChange(false);
  };

  // Étape 3 : membre (chef désigné, non chef) → PROPOSITION ; sinon décision + retransmission.
  const handleDecision = async (decision: 'favorable' | 'a_reviser' | 'defavorable') => {
    setIsDeciding(true);
    try {
      const now = new Date().toISOString();
      const auteurNom = utilisateurCourant
        ? `${utilisateurCourant.prenom || ''} ${utilisateurCourant.nom || ''}`.trim() || 'Inspecteur'
        : 'Inspecteur';
      if (doitProposer(assignationPhase.chef_id, utilisateurCourant?.id, userRole)) {
        const proposition = {
          ...phaseData,
          statut: 'en_cours' as const,
          proposition_avis: decision,
          propose_par: utilisateurCourant?.id,
          propose_le: now,
          inspecteur_fichiers: inspecteurFichiers,
        };
        setPhaseData(prev => ({ ...prev, ...proposition }));
        await onSave(proposition, false);
        notifierChefProposition(
          assignationPhase.chef_id!, homologation?.reference || '',
          aerodrome?.code_oaci || '', phase, decision, auteurNom,
        );
        onOpenChange(false);
        return;
      }
      const decide = {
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
          aerodrome_id: homologation?.aerodrome_id || '',
          reference: homologation?.reference || '',
          type: 'homologation',
          phase,
          decision,
        }),
      };
      setPhaseData(prev => ({ ...prev, ...decide }));
      // Phase 1 = demande formelle : un avis favorable clôture la phase et
      // débloque la phase 2 (vérification sur site), contrairement à la
      // certification où l'exploitant doit d'abord soumettre sa demande formelle.
      const shouldAdvance = phase === 1 && decision === 'favorable';
      await onSave(decide, shouldAdvance);
      onOpenChange(false);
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
        const decide = {
          ...phaseData,
          statut: proposition,
          inspecteur_fichiers: inspecteurFichiers,
          date_decision: now,
          valide_par: utilisateurCourant?.id,
          valide_le: now,
          transmis_exploitant_le: retransmettreDecision({
            aerodrome_id: homologation?.aerodrome_id || '',
            reference: homologation?.reference || '',
            type: 'homologation',
            phase,
            decision: proposition,
          }),
        };
        setPhaseData(prev => ({ ...prev, ...decide }));
        const shouldAdvance = phase === 1 && proposition === 'favorable';
        await onSave(decide, shouldAdvance);
        notifierProposant(proposePar, homologation?.reference || '', true);
      } else {
        const retour = {
          ...phaseData,
          statut: 'en_cours' as const,
          proposition_avis: undefined,
          propose_par: undefined,
          propose_le: undefined,
        };
        setPhaseData(prev => ({ ...prev, ...retour }));
        await onSave(retour, false);
        notifierProposant(proposePar, homologation?.reference || '', false, commentaire);
      }
      onOpenChange(false);
    } finally {
      setIsDeciding(false);
    }
  };

  const handleInspectorFileUpload = () => {
    // Défense en profondeur : seuls les rôles autorisés chargent (boutons déjà masqués).
    if (!peutChargerFichiers) {
      addNotification({
        user_id: utilisateurCourant?.id || '', type: 'warning',
        title: 'Action réservée',
        message: 'Chargement réservé à l’administrateur (phase 1) ou au chef d’équipe (phase 3).',
        canal: 'in_app',
      });
      return;
    }
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.pdf,.doc,.docx,.png,.jpg,.jpeg';
    input.onchange = (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) return;
      const url = URL.createObjectURL(file);
      setInspecteurFichiers(prev => [...prev, { nom: file.name, url }]);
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

  const handleCreateSurveillance = async () => {
    if (!aerodrome) return;
    const now = new Date().toISOString();
    const today = now.split('T')[0];

    const planningId = crypto.randomUUID();
    const groupesInit = normaliserGroupes((phaseData as Record<string, unknown>).groupes);
    const membresGroupesInit = membresInternesDesGroupes(groupesInit);
    const delegationsInit = construireDelegationsDepuisGroupes(groupesInit);
    const equipeInit = [...new Set([
      ...(phaseData.equipe_ids || []),
      ...(phaseData.chef_id ? [phaseData.chef_id] : []),
      ...membresGroupesInit,
    ].filter(Boolean))];
    const planning: Planning = {
      id: planningId,
      aerodrome_id: aerodrome.id,
      type: 'homologation',
      date_debut: today,
      date_fin: today,
      portee: ['SGS', 'SLI', 'PHY', 'OLS', 'RA', 'ELEC', 'MFP', 'COP', 'OPS'],
      equipe_ids: equipeInit,
      chef_id: (phaseData.chef_id || null) as any,
      ...(Object.keys(delegationsInit).length > 0 ? { delegations: delegationsInit } : {}),
      statut: 'planifiee',
      priorite: 'haute',
      declencheur: 'automatique',
      objectifs: `Surveillance homologation — ${aerodrome.nom} (${aerodrome.code_oaci})`,
      est_proposition: false,
      annee_cible: new Date().getFullYear(),
      created_at: now,
      updated_at: now,
    };
    const created = await addPlanning(planning);
    // Supabase génère l'id : utiliser celui réellement persisté, sinon le
    // lien phase ↔ planning pointe vers un id inexistant.
    const persistedPlanningId = created?.id || planningId;

    setPhaseData(prev => ({
      ...prev,
      planning_id: persistedPlanningId,
      date_verification: today,
    }));

    const operators = utilisateurs.filter(u =>
      u.aerodrome_id === aerodrome.id &&
      ['focal_operator', 'dg_operator', 'staff_operator'].includes(u.role ?? '')
    );
    operators.forEach(u => {
      addNotification({
        user_id: u.id,
        type: 'warning',
        title: 'Surveillance planifiée',
        message: `Une surveillance d'homologation est planifiée sur ${aerodrome.nom} (${aerodrome.code_oaci}). Préparez-vous via le portail exploitant.`,
        canal: 'in_app',
      });
    });
  };

  const hasWorkflow = !!phaseData.statut && (phase === 1 || phase === 2);

  // Phase 3 : contrôle préalable à la délivrance. Une décision FAVORABLE
  // (accordée / avec conditions) exige une surveillance transmise, des écarts
  // soldés, des exemptions évaluées et acceptées, et un risque acceptable.
  // Un refus reste possible sans ces conditions (dossier non conforme).
  const surveillanceVerificationId = phase2Data?.surveillance_id || null;
  const controleDecision = useMemo(() => verifierConditionsDecision({
    surveillanceId: surveillanceVerificationId,
    surveillance: surveillances.find(s => s.id === surveillanceVerificationId) || null,
    ecarts,
    exemptions,
    parentId: homologation?.id || null,
    profilRisque: profilsRisque?.[aerodrome?.id] || null,
  }), [surveillanceVerificationId, surveillances, ecarts, exemptions, homologation?.id, profilsRisque, aerodrome?.id]);

  const decisionRefusee = phaseData.nature_decision === 'refusee';
  const decisionComplete = !!phaseData.numero_decision && !!phaseData.date_delivrance
    && !!phaseData.nature_decision && !!phaseData.decision_url;

  const canAdvance = useMemo(() => {
    if (phase === 2) {
      const surv = surveillances.find(s => s.id === phaseData.surveillance_id);
      const isTransmise = surv?.statut === 'transmise';
      const related = ecarts.filter(e => e.surveillance_id === phaseData.surveillance_id);
      const homoExemps = exemptions.filter(e => e.parent_id === homologation?.id);
      const allPacAccepted = related.length === 0 || related.every(e =>
        e.statut === 'pac_accepte'
        || e.statut === 'cloture'
        || ecartCouvertParExemptionAcceptee(e.id, homoExemps, { parentId: homologation?.id }),
      );
      const allExemptionsEval = homoExemps.length === 0 || homoExemps.every(e => estExemptionAcceptee(e));
      const groupesValides = validerGroupes(normaliserGroupes((phaseData as Record<string, unknown>).groupes)).length === 0;
      return !!(phaseData.date_debut || phaseData.date_verification) && !!phaseData.date_fin && !dateError && !!phaseData.chef_id && isTransmise && allPacAccepted && allExemptionsEval && groupesValides && (phaseData.conclusion === 'favorable' || phaseData.conclusion === 'favorable_conditions');
    }
    if (phase === 3) return decisionComplete && (decisionRefusee || controleDecision.ok);
    return true;
  }, [phase, phaseData, surveillances, ecarts, exemptions, homologation, decisionComplete, decisionRefusee, controleDecision, dateError]);

  const handleSave = async (advance?: boolean | React.MouseEvent) => {
    setIsSubmitting(true);
    try {
      const shouldAdvance = typeof advance === 'boolean' ? advance : false;
      // La date de début affichée peut provenir de date_verification (phase
      // créée avant la saisie) : on la matérialise pour que la validation et
      // les statistiques disposent d'une valeur persistée.
      const payload = {
        ...phaseData,
        date_debut: phaseData.date_debut || phaseData.date_verification,
      };
      await onSave(payload, shouldAdvance);
      onOpenChange(false);
    } finally {
      setIsSubmitting(false);
    }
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
            {homologation && (
              <AssignationInstruction
                type="homologation"
                dossierId={homologation.id}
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

            {phase1Status === 'en_attente' && !isLocked && !isCompleted && droitInstruire && (
              <div className="text-center py-4">
                {estAdminLocal ? (
                  <button type="button" onClick={handleAccuseReception} className="btn btn-primary gap-2">
                    <CheckCircle2 className="w-4 h-4" />Accuser réception
                  </button>
                ) : (
                  <p className="text-sm text-muted-foreground">Demande en attente d'accusé de réception par l'administrateur.</p>
                )}
              </div>
            )}

            {(phase1Status === 'accuse' || phase1Status === 'en_cours') && !isLocked && !isCompleted && droitInstruire && (
              <div className="space-y-4 border-t border-border pt-4">
                <h4 className="text-sm font-semibold text-foreground">Instruction de la demande</h4>

                <div className="form-field">
                  <label className="filter-label"><Upload className="h-3.5 w-3.5 mr-1 inline" />Fichiers d'évaluation</label>
                  <div className="space-y-2">
                    {inspecteurFichiers.map((f, i) => (
                      <div key={i} className="flex items-center justify-between p-2.5 bg-success/5 border border-success/30 rounded-xl">
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          <FileText className="w-4 h-4 text-success shrink-0" />
                          <span className="text-sm text-foreground truncate">{f.nom}</span>
                        </div>
                        <div className="flex items-center gap-1">
                          <button type="button" className="action-button" aria-label={`Voir le fichier ${f.nom || ''}`.trim()} title="Voir le fichier" onClick={() => window.open(f.url, '_blank')}><Eye className="w-4 h-4" aria-hidden="true" /></button>
                          {peutChargerFichiers && (
                            <button type="button" className="action-button hover:text-danger" aria-label={`Supprimer le fichier ${f.nom || ''}`.trim()} title="Supprimer le fichier" onClick={() => removeInspectorFile(i)}><Trash2 className="w-4 h-4" aria-hidden="true" /></button>
                          )}
                        </div>
                      </div>
                    ))}
                    {peutChargerFichiers ? (
                      <button type="button" onClick={handleInspectorFileUpload} className="btn btn-secondary w-full gap-2 py-6 border-dashed">
                        <Upload className="w-5 h-5" />
                        <span>Ajouter un fichier</span>
                      </button>
                    ) : (
                      <p className="text-xs text-muted-foreground">Chargement réservé à l’administrateur — lecture seule.</p>
                    )}
                  </div>
                </div>

                <div className="form-field">
                  <label className="filter-label"><AlertCircle className="h-3.5 w-3.5 mr-1 inline" />Commentaires</label>
                  <textarea aria-label="Avis, observations, demandes de compléments..."
                    className={`form-textarea ${focusClass}`}
                    value={phaseData.inspecteur_commentaires || ''}
                    onChange={(e) => setPhaseData({ ...phaseData, inspecteur_commentaires: e.target.value })}
                    rows={4}
                    placeholder="Avis, observations, demandes de compléments..."
                  />
                </div>

                <div className="flex flex-wrap gap-3 pt-2">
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
              </div>
            )}

            {phase1Status === 'favorable' && (
              <div className="alert alert-success">
                <CheckCircle2 className="alert-icon" />
                <div className="alert-content">Avis favorable — L'exploitant peut passer à la phase 2.</div>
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
              <div className="p-3 bg-muted/20 rounded-xl">
                <p className="text-xs text-muted-foreground mb-1">Commentaires de l'inspection</p>
                <p className="text-sm text-foreground whitespace-pre-wrap">{phaseData.inspecteur_commentaires}</p>
              </div>
            )}
          </div>
        );
      }

      case 2: {
        const surv = surveillances.find(s => s.id === phaseData.surveillance_id);
        const isTransmise = surv?.statut === 'transmise';
        const checklistItems = checklistItemsMap?.[phaseData.surveillance_id || ''] || [];
        const saCount = checklistItems.filter(i => i.resultat === 'SA').length;
        const nvCount = checklistItems.filter(i => i.resultat === 'NV').length;
        const nsCount = checklistItems.filter(i => i.resultat === 'NS').length;
        const denominator = saCount + nvCount + nsCount;
        const tcScore = denominator > 0 ? Math.round((saCount / denominator) * 100) : surv?.score_global ?? 0;
        const relatedEcarts = ecarts.filter(e => e.surveillance_id === phaseData.surveillance_id);
        const homoExemptions = exemptions.filter(e => e.parent_id === homologation?.id);
        const pacAcceptes = relatedEcarts.filter(e => e.statut === 'pac_accepte' || e.statut === 'cloture').length;
        const ecartsCouvertsExemption = relatedEcarts.filter(e =>
          e.statut !== 'pac_accepte'
          && e.statut !== 'cloture'
          && ecartCouvertParExemptionAcceptee(e.id, homoExemptions, { parentId: homologation?.id }),
        ).length;
        const allPacAccepted = relatedEcarts.length === 0 || relatedEcarts.every(e =>
          e.statut === 'pac_accepte'
          || e.statut === 'cloture'
          || ecartCouvertParExemptionAcceptee(e.id, homoExemptions, { parentId: homologation?.id }),
        );
        const allExemptionsEval = homoExemptions.length === 0 || homoExemptions.every(e => estExemptionAcceptee(e));
        const conclusionUnlocked = isTransmise && allPacAccepted && allExemptionsEval;

        return (
          <div className="space-y-5 animate-fade-up">
            <div className="p-5 bg-gradient-to-br from-brand-soft/10 to-transparent border border-brand/20 rounded-2xl">
              <div className="flex items-center gap-3 mb-4">
                <div className="kpi-icon !w-10 !h-10 bg-brand-soft">
                  <MapPin className="h-5 w-5 text-brand" />
                </div>
                <div>
                  <h4 className="text-sm font-semibold text-foreground">Vérification sur Site</h4>
                  <p className="text-xs text-muted-foreground">Phase 2 — Visite de vérification terrain</p>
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
                <label className="filter-label"><Calendar className="h-3.5 w-3.5 mr-1 inline" />Date fin *</label>
                <input aria-label="Date fin" type="date" className={`form-input ${focusClass}`} min={phaseData.date_debut || today} value={phaseData.date_fin || ''} onChange={(e) => setPhaseData({ ...phaseData, date_fin: e.target.value })} disabled={isLocked || isCompleted} />
              </div>
            </div>

            {dateError && !isLocked && !isCompleted && (
              <div className="alert alert-warning p-2 text-xs">
                <AlertCircle className="alert-icon w-3.5 h-3.5" />
                <span>{dateError}</span>
              </div>
            )}

            {/* Équipe de surveillance */}
            <div className="p-4 bg-card border border-border rounded-xl">
              <label className="filter-label mb-3"><Users className="h-3.5 w-3.5 mr-1 inline" />Équipe de surveillance</label>
              <div className="space-y-3">
                <div className="form-field">
                  <label className="text-xs text-muted-foreground">Chef d'équipe *</label>
                  <select aria-label="Chef d'équipe" className={`form-select ${focusClass}`} style={selectStyle} value={phaseData.chef_id || ''} onChange={(e) => setPhaseData({ ...phaseData, chef_id: e.target.value })} disabled={isLocked || isCompleted}>
                    <option value="">Sélectionner</option>
                    {utilisateurs.filter(u => peutInstruireRole(u.role)).map(u => (
                      <option key={u.id} value={u.id}>{u.prenom} {u.nom}</option>
                    ))}
                  </select>
                </div>
                <div className="flex flex-wrap gap-2">
                  {utilisateurs.filter(u => peutInstruireRole(u.role)).map(u => (
                    <button key={u.id} type="button"
                      onClick={() => { const current = phaseData.equipe_ids || []; const next = current.includes(u.id) ? current.filter((i: string) => i !== u.id) : [...current, u.id]; setPhaseData({ ...phaseData, equipe_ids: next }); }}
                      disabled={isLocked || isCompleted}
                      className={`px-3 py-1.5 rounded-full text-xs font-medium transition-all ${phaseData.equipe_ids?.includes(u.id) ? 'bg-brand text-brand-foreground' : 'btn btn-secondary'}`}>
                      {u.prenom} {u.nom}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Groupes de vérification : répartition par groupe, chef de groupe
                et domaines délégués (même principe que la certification). */}
            <GroupesVerificationPhase3
              groupes={normaliserGroupes((phaseData as Record<string, unknown>).groupes)}
              experts={((assignationPhase as Record<string, unknown>).externes || []) as any}
              inspecteurs={utilisateurs.filter(u => peutInstruireRole(u.role))}
              domaines={['SGS', 'SLI', 'PHY', 'OLS', 'RA', 'ELEC', 'MFP', 'COP', 'OPS']}
              onChange={(groupes) => setPhaseData({ ...phaseData, groupes } as HomologationPhaseDataLocal)}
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

            <div className="form-field">
              <label className="filter-label"><FileText className="h-3.5 w-3.5 mr-1 inline" />Conditions imposées</label>
              <textarea aria-label="Conditions particulières à respecter..." className={`form-textarea ${focusClass}`} value={phaseData.conditions || ''} onChange={(e) => setPhaseData({ ...phaseData, conditions: e.target.value })} disabled={isLocked || isCompleted} rows={3} placeholder="Conditions particulières à respecter..." />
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
                    <p className="text-sm font-medium">{homoExemptions.length > 0 ? 'Exemptions évaluées et acceptées' : 'Exemptions'}</p>
                    <p className="text-xs text-muted-foreground">{allExemptionsEval ? (homoExemptions.length > 0 ? `${homoExemptions.length} exemption(s) acceptée(s)` : 'Aucune exemption requise') : `${homoExemptions.filter(e => estExemptionAcceptee(e as any)).length}/${homoExemptions.length} acceptée(s)`}</p>
                  </div>
                </div>
              </div>
            </div>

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
                <>
                  <div className="flex gap-4 flex-wrap">
                    {[
                      { value: 'favorable', label: 'Favorable', icon: CheckCircle2, variant: 'success' },
                      { value: 'favorable_conditions', label: 'Favorable sous conditions', icon: AlertCircle, variant: 'warning' },
                      { value: 'defavorable', label: 'Défavorable', icon: XCircle, variant: 'danger' },
                    ].map((option) => (
                      <button key={option.value} type="button"
                        onClick={() => setPhaseData({ ...phaseData, conclusion: option.value as "favorable" | "favorable_conditions" | "defavorable" })}
                        disabled={isLocked || isCompleted}
                        className={`flex items-center gap-2 px-4 py-3 rounded-xl border-2 font-medium text-sm transition-all duration-200 ${
                          phaseData.conclusion === option.value
                            ? `border-${option.variant}/50 bg-${option.variant}/10 text-${option.variant} shadow-${option.variant}-glow`
                            : 'border-border bg-card text-muted-foreground hover:border-foreground/20'
                        }`}
                    >
                      <option.icon className="w-4 h-4" />
                      {option.label}
                    </button>
                  ))}
                </div>
                {!canAdvance && phaseData.conclusion === 'defavorable' && (
                  <div className="mt-3 alert alert-danger">
                    <AlertCircle className="alert-icon" />
                    <div className="alert-content">Conclusion défavorable — la phase ne peut pas être clôturée.</div>
                  </div>
                )}
                {!canAdvance && !phaseData.conclusion && (
                  <div className="mt-3 flex items-center gap-2 text-xs text-warning">
                    <Clock className="w-3 h-3 animate-pulse" />
                    <span>Sélectionnez une conclusion pour pouvoir valider et clôturer la phase</span>
                  </div>
                )}
              </>
              ) : (
                <div className="alert alert-warning">
                  <Lock className="alert-icon" />
                  <div className="alert-content">
                    La conclusion est verrouillée. Complétez tous les prérequis ci-dessus pour la déverrouiller.
                  </div>
                </div>
              )}
            </div>
          </div>
        );
      }

      case 3:
        return (
          <div className="space-y-5 animate-fade-up">
            {!peutChargerFichiers && (
              <div className="p-3 rounded-xl border border-warning/40 bg-warning/10 text-xs text-foreground">
                Décision réservée au chef d’équipe ou à l’administrateur — lecture seule.
              </div>
            )}
            <div className="p-5 bg-gradient-to-br from-success/5 to-transparent border border-success/20 rounded-2xl">
              <div className="flex items-center gap-3 mb-4">
                <div className="kpi-icon !w-10 !h-10 bg-success/20">
                  <Scale className="h-5 w-5 text-success" />
                </div>
                <div>
                  <h4 className="text-sm font-semibold text-foreground">Délivrance Décision</h4>
                  <p className="text-xs text-muted-foreground">Phase 3 — Décision d'homologation</p>
                </div>
              </div>
            </div>

            {/* Contrôles préalables : conformité de l'aérodrome + risque
                acceptable avant de délivrer une décision favorable. */}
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
              {decisionRefusee ? (
                <p className="mt-2 text-xs text-muted-foreground">
                  Décision de refus : les contrôles ci-dessus ne bloquent pas la délivrance.
                </p>
              ) : !controleDecision.ok ? (
                <p className="mt-2 text-xs text-danger">
                  Une décision favorable est bloquée tant que ces points ne sont pas levés. Les écarts et PAC
                  restent suivis en surveillance continue, et les mesures d'atténuation tout au long de l'exemption.
                </p>
              ) : null}
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="form-field">
                <label className="filter-label"><FileText className="h-3.5 w-3.5 mr-1 inline" />N° décision *</label>
                <input aria-label="ANACIM/HOMO/AAAA/NNN" className={`form-input ${focusClass}`} value={phaseData.numero_decision || ''} onChange={(e) => setPhaseData({ ...phaseData, numero_decision: e.target.value })} disabled={isLocked || isCompleted || !peutChargerFichiers} placeholder="ANACIM/HOMO/AAAA/NNN" />
              </div>
              <div className="form-field">
                <label className="filter-label"><Calendar className="h-3.5 w-3.5 mr-1 inline" />Date délivrance *</label>
                <input aria-label="Date délivrance" type="date" className={`form-input ${focusClass}`} value={phaseData.date_delivrance || ''} onChange={(e) => setPhaseData({ ...phaseData, date_delivrance: e.target.value })} disabled={isLocked || isCompleted || !peutChargerFichiers} />
              </div>
            </div>

            <div className="p-4 bg-card border border-border rounded-xl">
              <label className="filter-label"><Scale className="h-3.5 w-3.5 mr-1 inline" />Nature décision</label>
              <select aria-label="Nature décision" className={`form-select w-full mt-1 ${focusClass}`} style={selectStyle} value={phaseData.nature_decision || ''} onChange={(e) => setPhaseData({ ...phaseData, nature_decision: e.target.value as "accordee" | "conditions" | "refusee" })} disabled={isLocked || isCompleted || !peutChargerFichiers}>
                <option value="">Sélectionner</option>
                <option value="accordee">Accordée</option>
                <option value="conditions">Avec conditions</option>
                <option value="refusee">Refusée</option>
              </select>
            </div>

            <div className="form-field">
              <label className="filter-label"><FileText className="h-3.5 w-3.5 mr-1 inline" />Conditions exploitation</label>
              <textarea aria-label="Conditions d'exploitation le cas échéant..." className={`form-textarea ${focusClass}`} value={phaseData.conditions_exploitation || ''} onChange={(e) => setPhaseData({ ...phaseData, conditions_exploitation: e.target.value })} disabled={isLocked || isCompleted || !peutChargerFichiers} rows={3} placeholder="Conditions d'exploitation le cas échéant..." />
            </div>

            <div className="p-4 bg-card border border-border rounded-xl">
              {/* Décision signée : chargée directement (la signature au pad par
                  le DG sera implémentée ultérieurement). */}
              <LettreTransmissionUpload
                label="Décision d'homologation signée (PDF)"
                currentUrl={phaseData.decision_url}
                currentDate={phaseData.date_signature}
                onUpload={(url, _fileName, date) => setPhaseData({
                  ...phaseData,
                  decision_url: url,
                  date_signature: date,
                })}
                onRemove={() => setPhaseData({
                  ...phaseData,
                  decision_url: undefined,
                  date_signature: undefined,
                })}
                disabled={isLocked || isCompleted || !peutChargerFichiers}
                accept=".pdf"
                storagePrefix={`decisions/${homologation?.id || 'new'}`}
              />
            </div>

            <label className="form-checkbox cursor-pointer p-3 bg-muted/30 rounded-xl flex items-center gap-2 transition-all hover:bg-muted/50">
              <input type="checkbox" checked={phaseData.notification_envoyee || false} onChange={(e) => setPhaseData({ ...phaseData, notification_envoyee: e.target.checked })} disabled={isLocked || isCompleted || !peutChargerFichiers} />
              <span className="text-small text-foreground">Notification envoyée à l'exploitant</span>
            </label>
          </div>
        );

      default:
        return null;
    }
  };

  const phaseInfo = PHASES.find(p => p.phase === phase);
  const PhaseIcon = (phaseInfo?.icon || ClipboardList) as React.ComponentType<{ className?: string }>;

  return (
    <>
    <FormShell
      open={open}
      onClose={() => onOpenChange(false)}
      title={`Phase ${phase} — ${getPhaseTitle()}${isLocked ? ' (Verrouillée)' : isCompleted ? ' (Complétée)' : ''}`}
      icon={PhaseIcon}
      size="3xl"
      dataRole={userRole}
      progress={phaseProgress}
      tabs={hasWorkflow || phase === 2 ? [
        { id: 'informations', label: 'Informations' },
      ] : [
        { id: 'informations', label: 'Informations' },
        { id: 'documents', label: 'Documents & Signature' },
      ]}
      activeTab={activeTab}
      onTabChange={setActiveTab}
      footer={hasWorkflow ? undefined : (
        <div className="flex items-center gap-2 w-full justify-between">
          <button className="btn btn-secondary" onClick={() => onOpenChange(false)}>
            <XCircle className="w-4 h-4" />
            Annuler
          </button>
          <div className="flex items-center gap-2">
            <button
              className="btn btn-secondary gap-2"
              onClick={() => handleSave()}
              disabled={isLocked || isCompleted || isSubmitting}
            >
              {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileText className="w-4 h-4" />}
              {isSubmitting ? 'Enregistrement...' : 'Enregistrer'}
            </button>
            {phase < 3 && canAdvance && (
              <button
                className="btn btn-primary gap-2"
                onClick={() => handleSave(true)}
                disabled={isLocked || isCompleted || isSubmitting}
              >
                {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                {isSubmitting ? 'Validation...' : 'Valider et clôturer'}
              </button>
            )}
            {phase === 3 && (
              <button
                className="btn btn-primary gap-2"
                onClick={() => handleSave(true)}
                disabled={!canAdvance || isLocked || isCompleted || isSubmitting || !peutChargerFichiers}
                title={!peutChargerFichiers
                  ? 'Réservé au chef d’équipe ou à l’administrateur'
                  : !controleDecision.ok && !decisionRefusee
                    ? 'Conditions préalables non réunies'
                    : undefined}
              >
                {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                {isSubmitting ? 'Enregistrement...' : decisionRefusee ? 'Délivrer le refus' : 'Délivrer la décision'}
              </button>
            )}
          </div>
        </div>
      )}
    >
      <p className="text-muted text-sm mb-4">
        Aérodrome: {aerodrome?.nom} ({aerodrome?.code_oaci})
      </p>

      {activeTab === 'informations' && (
        <div className="space-y-4">
          {renderPhaseContent()}
        </div>
      )}

      {!hasWorkflow && activeTab === 'documents' && (
        <div className="space-y-4">
          <CertificationDocumentUpload
            documents={phaseData.documents || {}}
            onDocumentChange={(key, uploaded) => {
              const newDocs = { ...phaseData.documents, [key]: uploaded };
              const total = Object.keys(newDocs).length;
              const uploadedCount = Object.values(newDocs).filter(Boolean).length;
              const newCompletude = total > 0 ? Math.round((uploadedCount / total) * 100) : 0;
              setPhaseData({
                ...phaseData,
                documents: newDocs,
                completude: newCompletude
              });
            }}
            disabled={isLocked || isCompleted}
            type="homologation"
            userRole={userRole}
          />

          {phase === 1 && (
            <div className="mt-4 p-4 border border-border rounded-xl">
              <label className="filter-label mb-2 block">Lettre de transmission DG</label>
              <LettreTransmissionUpload
                currentUrl={phaseData.lettre_transmission_url}
                currentDate={phaseData.lettre_transmission_date}
                onUpload={(url, _fileName, date) => setPhaseData({
                  ...phaseData,
                  lettre_transmission_url: url,
                  lettre_transmission_date: date,
                })}
                onRemove={() => setPhaseData({
                  ...phaseData,
                  lettre_transmission_url: '',
                  lettre_transmission_date: undefined,
                })}
                disabled={isLocked || isCompleted}
              />
            </div>
          )}

          {phase === 3 && (
            <div className="mt-4 p-4 border border-border rounded-xl">
              <label className="filter-label mb-2 block">Décision d'homologation signée</label>
              <LettreTransmissionUpload
                label="Décision d'homologation signée (PDF)"
                currentUrl={phaseData.decision_url}
                currentDate={phaseData.date_signature}
                onUpload={(url, _fileName, date) => setPhaseData({
                  ...phaseData,
                  decision_url: url,
                  date_signature: date,
                })}
                onRemove={() => setPhaseData({
                  ...phaseData,
                  decision_url: undefined,
                  date_signature: undefined,
                })}
                disabled={isLocked || isCompleted || !peutChargerFichiers}
                accept=".pdf"
                storagePrefix={`decisions/${homologation?.id || 'new'}`}
              />
            </div>
          )}
        </div>
      )}
    </FormShell>

    {typeof window !== 'undefined' && showTypeChoice && createPortal(
      <div className="modal-overlay" data-role={userRole} onClick={() => setShowTypeChoice(null)}>
        <div role="dialog" aria-modal="true" aria-label="Fenêtre de dialogue" className="modal-content max-w-md" onClick={e => e.stopPropagation()}>
          <div className="bg-background rounded-2xl overflow-hidden border-t-4 border-t-brand">
            <div className="modal-header border-b border-border bg-gradient-to-r from-brand/10 to-transparent p-5">
              <div className="modal-title flex items-center gap-2"><ClipboardList className="w-5 h-5 text-brand" />Choisir le type de checklist</div>
              <button className="modal-close" aria-label="Fermer" title="Fermer" onClick={() => setShowTypeChoice(null)}><XCircle className="w-4 h-4" /></button>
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
export default function HomologationModule({ userRole: userRoleProp, user: userProp }: HomologationModuleProps) {
  const aerodromes = useAppStore(s => s.aerodromes)
  const homologations = useAppStore(s => s.homologations)
  const updateHomologation = useAppStore(s => s.updateHomologation)
  const updatePlanning = useAppStore(s => s.updatePlanning)
  const updateAerodrome = useAppStore(s => s.updateAerodrome)
  const addHomologation = useAppStore(s => s.addHomologation)
  const addNotification = useAppStore(s => s.addNotification)
  const setActiveModule = useAppStore(s => s.setActiveModule)
  const storeUser = useAppStore(s => s.user);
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
  const [currentHomologationForExemption, setCurrentHomologationForExemption] = useState<Homologation | null>(null);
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
      const { genererRapportHomologation } = await import('@/lib/services/exportHomologation');
      await genererRapportHomologation();
      addNotification({
        user_id: user?.id || '',
        type: 'success',
        title: 'Rapport PDF généré',
        message: "Le rapport national d'homologation a été exporté au format PDF.",
        canal: 'in_app',
      });
    } catch (error) {
      console.error('Erreur export homologation:', error);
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

  const allHomologations = homologations || [];
  const nationalAerodromes = useMemo(() => {
    return aerodromes.filter(a => a.type === 'national');
  }, [aerodromes]);

  // Défini avant filteredAerodromes pour éviter la TDZ (const n'est pas hoistée)
  const getHomologation = (aerodromeId: string) => {
    return allHomologations.find(h => h.aerodrome_id === aerodromeId);
  };

  const filteredAerodromes = useMemo(() => {
    let result = nationalAerodromes;

    if (filterAerodrome !== 'all') {
      result = result.filter(a => a.id === filterAerodrome);
    }

    if (filterPhase > 0) {
      result = result.filter(a => {
        const homo = getHomologation(a.id);
        return homo ? homo.phase_active === filterPhase : filterPhase === 1;
      });
    }

    if (filterStatut !== 'all') {
      result = result.filter(a => {
        const homo = getHomologation(a.id);
        return homo?.statut_global === filterStatut || (!homo && filterStatut === 'non_homologue');
      });
    }

    if (searchTerm) {
      const term = searchTerm.toLowerCase();
      result = result.filter(a =>
        a.code_oaci.toLowerCase().includes(term) ||
        a.nom.toLowerCase().includes(term)
      );
    }

    // Rangement unique : bloqués → en retard → en cours → non démarrés → terminés.
    return [...result].sort((a, b) =>
      prioriteDossier(getHomologation(a.id) ?? null) - prioriteDossier(getHomologation(b.id) ?? null));
  }, [nationalAerodromes, filterAerodrome, filterPhase, filterStatut, searchTerm, homologations]);

  const stats = useMemo(() => {
    const total = nationalAerodromes.length;
    const enCours = allHomologations.filter(h => h.statut_global === 'en_cours').length;
    const homologues = allHomologations.filter(h => h.statut_global === 'homologue' || h.statut_global === 'archive').length;
    const suspendus = allHomologations.filter(h => h.statut_global === 'suspendu').length;

    const blockedPhases = allHomologations.reduce((acc, homo) => {
      const phaseStats = getHomoPhaseStats(homo);
      return acc + phaseStats.blocked;
    }, 0);

    const inactivePhases = allHomologations.reduce((acc, homo) => {
      const phaseStats = getHomoPhaseStats(homo);
      return acc + phaseStats.inactive;
    }, 0);

    return {
      total,
      enCours,
      homologues,
      suspendus,
      blockedPhases,
      inactivePhases
    };
  }, [nationalAerodromes, allHomologations]);

  const isPhaseAccessible = (homologation: any, phase: number) => {
    if (!homologation) return phase === 1;
    const currentPhase = homologation.phase_active;
    return phase <= currentPhase;
  };

  const isPhaseCompleted = (homologation: any, phase: number) => {
    if (!homologation) return false;
    if (phase < homologation.phase_active) return true;
    // Phase 3 = dernière phase : elle est complétée par la décision rendue
    // (clôture), pas par un passage à une phase 4 inexistante.
    if (phase === 3) {
      const p3 = (homologation.phases_data as any)?.phase3
      return !!(p3?.cloture_le || homologation.statut_global === 'homologue' || homologation.statut_global === 'archive')
    }
    return false;
  };

  const handlePhaseClick = async (aerodrome: any, phase: number, action: 'view' | 'edit' | 'notify' | 'delete' | 'exemptions') => {
    // Aérodrome déjà homologué mais sans dossier → ouvrir PhaseDocsModal
    if (aerodrome.statut_certification === 'homologue' && !getHomologation(aerodrome.id)) {
      setPhaseDocsAerodrome(aerodrome);
      setPhaseDocsModalOpen(true);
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
      const homologation = getHomologation(aerodrome.id);
      if (homologation && await confirmDialog({
        title: `Réinitialiser la phase ${phase}`,
        message: `Êtes-vous sûr de vouloir réinitialiser la phase ${phase} ? Les données saisies dans cette phase seront perdues.`,
        confirmLabel: 'Réinitialiser',
        variant: 'warning',
      })) {
        const updatedPhasesData = {
          ...homologation.phases_data,
          [`phase${phase}`]: {}
        };

        updateHomologation(homologation.id, {
          phases_data: updatedPhasesData,
          updated_at: new Date().toISOString()
        });

        addNotification({
          user_id: user?.id || '',
          type: 'warning',
          title: 'Phase réinitialisée',
          message: `Phase ${phase} du dossier ${homologation.reference} a été réinitialisée.`,
          canal: 'in_app',
        });
      }
      return;
    }

    if (action === 'exemptions') {
      setCurrentHomologationForExemption(getHomologation(aerodrome.id) ?? null);
      setExemptionManagerOpen(true);
      return;
    }

    setSelectedPhase({ aerodrome, phase });
    if (action === 'view') {
      setPhaseViewModalOpen(true);
    } else {
      setPhaseModalOpen(true);
    }
  };

  const handleSavePhase = (phaseData: Partial<HomologationPhaseDataLocal>, advancePhase?: boolean) => {
    if (!selectedPhase) return;
    const homologation = getHomologation(selectedPhase.aerodrome.id);
    const now = new Date().toISOString();
    const shouldAdvance = advancePhase ?? true;

    // Phase 3 : la décision est complète quand le numéro, la date, la nature
    // et le document signé sont renseignés. Elle clôt alors la phase et
    // homologue l'aérodrome (sinon le dossier restait « En cours » à vie).
    const decisionComplete = selectedPhase.phase === 3
      && !!phaseData.numero_decision
      && !!phaseData.date_delivrance
      && !!phaseData.nature_decision
      && !!phaseData.decision_url;
    const decisionAccordee = phaseData.nature_decision === 'accordee' || phaseData.nature_decision === 'conditions';

    // Garde-fou : une décision favorable ne peut être délivrée que si les
    // contrôles préalables sont réunis (surveillance transmise, écarts soldés,
    // exemptions évaluées/acceptées, risque acceptable). Un refus reste permis.
    if (decisionComplete && decisionAccordee) {
      const surveillanceId = (homologation?.phases_data?.phase2 as Record<string, any> | undefined)?.surveillance_id || null;
      const controle = verifierConditionsDecision({
        surveillanceId,
        surveillance: surveillances.find(s => s.id === surveillanceId) || null,
        ecarts,
        exemptions,
        parentId: homologation?.id || null,
        profilRisque: profilsRisque?.[selectedPhase.aerodrome.id] || null,
      });
      if (!controle.ok) {
        const bloquants = controle.points.filter(p => p.bloquant && !p.ok).map(p => p.label).join(' ; ');
        addNotification({
          user_id: user?.id || '',
          type: 'danger',
          title: 'Décision bloquée',
          message: `Décision favorable impossible pour ${selectedPhase.aerodrome.code_oaci} : ${bloquants}.`,
          canal: 'in_app',
        });
        return;
      }
    }

    const updatedPhasesData = {
      ...(homologation?.phases_data || {}),
      [`phase${selectedPhase.phase}`]: {
        ...phaseData,
        last_activity: now,
        ...(shouldAdvance || decisionComplete ? { cloture_le: now } : {}),
        ...(decisionComplete
          ? { statut: decisionAccordee ? 'favorable' : 'defavorable' }
          : {}),
      }
    };

    const newPhaseActive = shouldAdvance
      ? (selectedPhase.phase >= 3 ? 3 : selectedPhase.phase + 1) as 1 | 2 | 3
      : selectedPhase.phase as 1 | 2 | 3;

    if (homologation) {
      updateHomologation(homologation.id, {
        phases_data: updatedPhasesData,
        phase_active: newPhaseActive,
        updated_at: now,
        ...(decisionComplete
          ? { statut_global: decisionAccordee ? 'homologue' : 'en_cours' as const }
          : {}),
      });
      // Phase 2 : propager le chef, l'équipe et les groupes de vérification au
      // planning lié (délégations des domaines aux chefs de groupe), sinon le
      // lancement de la surveillance resterait impossible.
      if (selectedPhase.phase === 2) {
        const p2 = updatedPhasesData.phase2 as Record<string, any> | undefined
        const planningId = p2?.planning_id
        const chefId = p2?.chef_id
        const equipeIds = p2?.equipe_ids
        const groupes = normaliserGroupes(p2?.groupes)
        const delegationsGroupes = construireDelegationsDepuisGroupes(groupes)
        const membresGroupes = membresInternesDesGroupes(groupes)
        if (planningId) {
          const equipe = [...new Set([
            ...(Array.isArray(equipeIds) ? equipeIds : []),
            ...(chefId ? [chefId] : []),
            ...membresGroupes,
          ].filter(Boolean))]
          const patchPlanning: Record<string, unknown> = {
            ...(chefId ? { chef_id: chefId } : {}),
            ...(equipe.length > 0 ? { equipe_ids: equipe } : {}),
            ...(Object.keys(delegationsGroupes).length > 0 ? { delegations: delegationsGroupes } : {}),
            updated_at: now,
          }
          if (Object.keys(patchPlanning).length > 1) {
            Promise.resolve(updatePlanning(planningId, patchPlanning)).catch(() => {})
          }
        }
      }
      // Décision accordée : l'aérodrome devient homologué (statut affiché dans
      // tous les modules et utilisé par le profil de risque).
      if (decisionComplete && decisionAccordee) {
        updateAerodrome(selectedPhase.aerodrome.id, {
          statut_certification: 'homologue',
          homologue_le: phaseData.date_delivrance,
          numero_homologation: phaseData.numero_decision,
        }).catch(() => {});
      }
    } else if (shouldAdvance) {
      // Première phase pour un nouvel aérodrome — créer l'homologation
      const year = new Date().getFullYear();
      addHomologation({
        id: crypto.randomUUID(),
        aerodrome_id: selectedPhase.aerodrome.id,
        reference: `HOMO-${selectedPhase.aerodrome.code_oaci}-${year}`,
        phase_active: newPhaseActive,
        phases_data: updatedPhasesData,
        statut_global: 'en_cours',
        created_at: now,
        updated_at: now,
      });
    }

    const msg = decisionComplete
      ? (decisionAccordee
          ? `Décision ${phaseData.numero_decision} enregistrée : ${selectedPhase.aerodrome.code_oaci} est homologué.`
          : `Décision ${phaseData.numero_decision} enregistrée (refus).`)
      : shouldAdvance
        ? `Phase ${selectedPhase.phase} du dossier ${selectedPhase.aerodrome.code_oaci} enregistrée. Phase ${newPhaseActive} débloquée.`
        : `Mise à jour effectuée sur la phase ${selectedPhase.phase} du dossier ${selectedPhase.aerodrome.code_oaci}.`;

    addNotification({
      user_id: user?.id || '',
      type: 'success',
      title: 'Phase mise à jour',
      message: msg,
      canal: 'in_app',
    });
  };

  const handleIaAnalyze = async (homologation: any) => {
    setIsIaAnalyzing(true);
    try {
      const result = await certificationAgent.analyzeProcess({
        processId: homologation.id,
        type: 'homologation',
        options: {
          includePredictions: true,
          includeBlockageDetection: true,
          includeInspectorSuggestions: true,
        },
      });
      setIaAnalysis(result);
      setShowIaAnalysis(true);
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

  const getPhaseLastActivity = (homologation: any, phase: number): string | null => {
    const phaseData = homologation?.phases_data?.[`phase${phase}`];
    if (!phaseData) return null;

    const dates = [
      phaseData.last_activity,
      phaseData.date_reception,
      phaseData.date_verification,
      phaseData.date_delivrance,
      phaseData.cloture_le
    ].filter((d: unknown): d is string => Boolean(d));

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

  const getDaysInactive = (homologation: any, phase: number): number => {
    const phaseData = homologation?.phases_data?.[`phase${phase}`];
    if (!phaseData) return 0;

    const dates = [
      phaseData.last_activity,
      phaseData.date_reception,
      phaseData.date_verification,
      phaseData.date_delivrance
    ].filter((d: unknown): d is string => Boolean(d));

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
    <div className="space-y-6 animate-fade-up" data-role={userRole} data-module="homologation">

      {/* En-tête */}
      <ModuleHeader
        icon={<Scale />}
        title="Homologation"
        description="Gestion des homologations des aérodromes nationaux (validité illimitée)"
        actions={<button className="btn btn-secondary gap-2 flex items-center" onClick={handleExport} disabled={exportLoading}>
          {exportLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
          {exportLoading ? 'Export en cours…' : 'Exporter'}
        </button>}
      />

      {/* KPIs */}
      <div className="kpi-grid">
        <div className="kpi-card"><div className="kpi-icon bg-brand-soft"><Scale className="w-5 h-5 text-brand" /></div><div className="kpi-content"><div className="kpi-label">Total</div><div className="kpi-value">{stats.total}</div></div></div>
        <div className="kpi-card"><div className="kpi-icon bg-warning-soft"><Clock className="w-5 h-5 text-warning" /></div><div className="kpi-content"><div className="kpi-label">En cours</div><div className="kpi-value text-warning">{stats.enCours}</div></div></div>
        <div className="kpi-card"><div className="kpi-icon bg-success-soft"><ShieldCheck className="w-5 h-5 text-success" /></div><div className="kpi-content"><div className="kpi-label">Homologués</div><div className="kpi-value text-success">{stats.homologues}</div></div></div>
        <div className="kpi-card"><div className="kpi-icon bg-warning-soft"><AlertTriangle className="w-5 h-5 text-warning" /></div><div className="kpi-content"><div className="kpi-label">Suspendus</div><div className="kpi-value text-warning">{stats.suspendus}</div></div></div>
        <div className="kpi-card"><div className="kpi-icon bg-danger-soft"><Lock className="w-5 h-5 text-danger" /></div><div className="kpi-content"><div className="kpi-label">Blocages</div><div className="kpi-value text-danger">{stats.blockedPhases}</div></div></div>
        <div className="kpi-card"><div className="kpi-icon bg-muted"><Clock className="w-5 h-5 text-muted-foreground" /></div><div className="kpi-content"><div className="kpi-label">Inactifs</div><div className="kpi-value text-muted-foreground">{stats.inactivePhases}</div></div></div>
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

          <select
            aria-label="Filtrer par aérodrome"
            value={filterAerodrome}
            onChange={(e) => setFilterAerodrome(e.target.value)}
            className={`h-10 px-3 pr-8 rounded-xl border border-border bg-background text-foreground text-sm cursor-pointer appearance-none ${focusClass}`}
            style={selectStyle}
          >
            <option value="all">Tous aérodromes</option>
            {nationalAerodromes.map(a => (
              <option key={a.id} value={a.id}>{a.code_oaci} — {a.nom}</option>
            ))}
          </select>

          <select
            aria-label="Filtrer par phase"
            value={filterPhase}
            onChange={(e) => setFilterPhase(Number(e.target.value))}
            className={`h-10 px-3 pr-8 rounded-xl border border-border bg-background text-foreground text-sm cursor-pointer appearance-none ${focusClass}`}
            style={selectStyle}
          >
            <option value={0}>Toutes phases</option>
            <option value={1}>Phase 1</option>
            <option value={2}>Phase 2</option>
            <option value={3}>Phase 3</option>
          </select>

          <select
            aria-label="Filtrer par statut"
            value={filterStatut}
            onChange={(e) => setFilterStatut(e.target.value)}
            className={`h-10 px-3 pr-8 rounded-xl border border-border bg-background text-foreground text-sm cursor-pointer appearance-none ${focusClass}`}
            style={selectStyle}
          >
            <option value="all">Tous statuts</option>
            <option value="en_cours">En cours</option>
            <option value="homologue">Homologué</option>
            <option value="non_homologue">Non homologué</option>
            <option value="suspendu">Suspendu</option>
          </select>
        </div>
      </Card>

      {/* Liste des homologations */}
      <AccordionGroup spacing="sm">
        {filteredAerodromes.map((aerodrome) => {
          const homologation = getHomologation(aerodrome.id);
          const phaseActive = homologation?.phase_active || 1;
          const bloque = estDossierBloque(homologation ?? null);

          const getStatutClass = () => {
            if (aerodrome.statut_certification === 'homologue' || homologation?.statut_global === 'homologue' || homologation?.statut_global === 'archive') return 'badge success';
            if (!homologation) return 'badge neutral';
            return 'badge primary';
          };
          const getStatutLabel = () => {
            if (aerodrome.statut_certification === 'homologue' || homologation?.statut_global === 'homologue' || homologation?.statut_global === 'archive') return 'Homologué';
            if (!homologation) return 'Non homologué';
            return 'En cours';
          };

          return (
            <AccordionSection
              key={aerodrome.id}
              icon={homologation?.statut_global === 'homologue' || homologation?.statut_global === 'archive' ? <ShieldCheck className="w-4 h-4 text-white" /> : <Scale className="w-4 h-4 text-white" />}
              title={<><span className="code-oaci-badge mr-2">{aerodrome.code_oaci}</span>{aerodrome.nom}</>}
              badges={
                <>
                  <span className={getStatutClass()}>{getStatutLabel()}</span>
                  {bloque && <span className="badge danger">Bloqué</span>}
                  {homologation && <span className="badge outline">Phase {phaseActive}/3</span>}
                  {!homologation && aerodrome.statut_certification === 'homologue' && (
                    <span className="badge outline">Préexistante</span>
                  )}
                </>
              }
              actions={
                <>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handleIaAnalyze(homologation);
                    }}
                    disabled={isIaAnalyzing}
                    className="action-button text-brand"
                    title="Analyser avec IA"
                    aria-label="Analyser l'homologation avec l'IA"
                  >
                    {isIaAnalyzing ? <Loader2 className="w-4 h-4 animate-spin" /> : <AerorisqMark className="w-4 h-4" />}
                  </button>
                </>
              }
            >
              {!homologation && aerodrome.statut_certification === 'homologue' ? (
                <div className="p-4 bg-gradient-to-r from-brand-soft/10 to-transparent border border-brand/20 rounded-xl flex items-center justify-between flex-wrap gap-3">
                  <div className="flex items-center gap-3">
                    <div className="kpi-icon !w-10 !h-10 bg-brand-soft">
                      <FileText className="h-5 w-5 text-brand" />
                    </div>
                    <div>
                      <h4 className="text-sm font-semibold text-foreground">Homologation préexistante</h4>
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
              ) : !homologation ? (
                <div className="p-6 bg-card border border-border rounded-xl text-center">
                  <Scale className="h-12 w-12 text-muted mx-auto mb-4" />
                  <p className="font-semibold text-foreground">Aérodrome non homologué</p>
                  <p className="text-sm text-muted-foreground mt-2 max-w-md mx-auto">
                    L'exploitant doit être invité à soumettre une expression d'intérêt d'homologation depuis son portail point focal.
                  </p>
                </div>
              ) : (
                PHASES.map(({ phase, title, icon, description }) => {
                  const phaseData = homologation?.phases_data?.[`phase${phase}` as keyof typeof homologation.phases_data] as Homologation['phases_data']['phase1'];
                  const isSurveillancePhase = phase === 2;
                  const surv = isSurveillancePhase && (phaseData as any)?.surveillance_id
                    ? surveillances.find(s => s.id === (phaseData as any).surveillance_id) : undefined;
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
                    isCompleted={isPhaseCompleted(homologation, phase)}
                    isLocked={!isPhaseAccessible(homologation, phase)}
                    data={phaseData}
                    lastActivity={getPhaseLastActivity(homologation, phase)}
                    daysInactive={getDaysInactive(homologation, phase)}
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
            <Scale className="h-12 w-12 text-muted mx-auto mb-4" />
            <p className="text-muted">Aucun aérodrome national trouvé</p>
          </Card>
        )}
      </AccordionGroup>

      {/* Modal de consultation détaillée (bouton Voir) */}
      {selectedPhase && (
        <HomologationPhaseDetailsModal
          open={phaseViewModalOpen}
          onOpenChange={setPhaseViewModalOpen}
          phase={selectedPhase.phase}
          aerodrome={selectedPhase.aerodrome}
          homologation={getHomologation(selectedPhase.aerodrome.id)}
          userRole={userRole}
          onEdit={() => setPhaseModalOpen(true)}
        />
      )}

      {/* Modal de phase (édition) */}
      {selectedPhase && (
        <PhaseModal
          open={phaseModalOpen}
          onOpenChange={setPhaseModalOpen}
          phase={selectedPhase.phase}
          aerodrome={selectedPhase.aerodrome}
          homologation={getHomologation(selectedPhase.aerodrome.id)}
          onSave={handleSavePhase}
          userRole={userRole}
        />
      )}

      {/* Modal de gestion des exemptions */}
      {exemptionManagerOpen && currentHomologationForExemption && (
        <ExemptionManager
          open={exemptionManagerOpen}
          onOpenChange={setExemptionManagerOpen}
          parentId={currentHomologationForExemption.id}
          parentType="homologation"
          parentReference={currentHomologationForExemption.reference}
          aerodromeId={currentHomologationForExemption.aerodrome_id}
          userRole={userRole}
        />
      )}

      {phaseDocsModalOpen && phaseDocsAerodrome && (
        <PhaseDocsModal
          open={phaseDocsModalOpen}
          onOpenChange={setPhaseDocsModalOpen}
          aerodrome={phaseDocsAerodrome}
          type="homologation"
        />
      )}
    </div>
  );
}