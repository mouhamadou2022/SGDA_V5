// components/modules/exemptions/ExemptionManager.tsx
'use client';

import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Shield, X, Plus, Trash2, Edit3, Eye, CheckCircle2, AlertCircle, Clock, FileText, Save, TrendingUp, AlertTriangle, RefreshCw, Upload, XCircle, Loader2, Search, List, UserCheck } from 'lucide-react'
import { useAppStore } from '@/lib/store';
import { canManageRole, peutInstruireRole } from '@/lib/config';
import { verifierEquipeInstruction, type ExpertExterne } from '@/lib/instructionHabilitation';
import { confirmDialog } from '@/lib/confirmDialog';
import {
  CONTRAINTES_EXEMPTION,
  MESURES_ATTENUATION_MIN,
  libelleContrainteExemption,
  mesuresAttenuationValides,
  normaliserContraintesExemption,
} from '@/lib/exemptions';
import { getNombreMaxDemandesExemption } from '@/lib/parametres/reglesMetier';

const focusClass = "focus:outline-none focus:shadow-[0_0_0_2px_var(--s-accent)] focus:border-transparent transition-all"
const selectStyle = {
  backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='14' viewBox='0 0 24 24' fill='none' stroke='%2394a3b8' stroke-width='2'%3E%3Cpolyline points='6 9 12 15 18 9'/%3E%3C/svg%3E")`,
  backgroundPosition: 'right 0.75rem center',
  backgroundRepeat: 'no-repeat'
}

interface ExemptionManagerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  parentId: string;
  parentType: 'certification' | 'homologation';
  parentReference: string;
  aerodromeId: string;
  userRole: string;
}

interface Mesure {
  id: string;
  description: string;
  responsable: string;
  date_debut: string;
  date_fin_prevue: string;
  date_fin_reelle?: string;
  statut: 'a_venir' | 'en_cours' | 'realisee' | 'en_retard' | 'abandonnee';
  commentaires?: string;
  preuves?: { id: string; nom: string; url: string; date: string }[];
  declencher_inspection_si_retard: boolean;
  inspection_declenchee?: boolean;
  inspection_id?: string;
  // Pour apprentissage
  efficacite_suggeree?: number;
  efficacite_validee?: number;
  dernier_evenement_surveillance_id?: string;
  dernier_resultat_mise_oeuvre?: 'SA' | 'NS' | 'NV';
}

interface Exemption {
  id: string;
  reference: string;
  parent_id: string;
  parent_type: string;
  aerodrome_id: string;
  ecart_id?: string;
  contraintes?: string[];
  date_demande: string;
  description: string;
  etude_securite_url?: string;
  mesures: Mesure[];
  decision: 'acceptee' | 'refusee';
  numero_arrete?: string;
  date_arrete?: string;
  duree_mois: number;
  date_debut: string;
  date_fin: string;
  date_fin_prevue?: string;
  statut: 'active' | 'expiree' | 'cloturee' | 'revoquee';
  domaines_concerne?: string[];
  created_at: string;
  updated_at: string;
  // Équipe d'instruction (miroir du store).
  responsable_id?: string;
  equipe_ids?: string[];
  chef_id?: string;
  externes?: ExpertExterne[];
  assigne_le?: string;
  assigne_par?: string;
  valide_par?: string;
  transmis_exploitant_le?: string;
  avis_final?: 'favorable' | 'a_reviser' | 'defavorable';
  workflow_statut?: string;
  inspecteur_commentaires?: string;
  inspecteur_fichiers?: { nom: string; url: string }[];
  date_decision?: string;
}

/**
 * Panneau d'assignation de l'équipe d'instruction d'une exemption (admin) :
 * responsable + chef (titulaire/principal exigé) + équipe + experts externes.
 */
function AssignationEquipeExemption(props: {
  exemptionId: string
  current: {
    responsable_id?: string; equipe_ids?: string[]; chef_id?: string
    externes?: ExpertExterne[]; assigne_le?: string; assigne_par?: string
  }
  responsables: string
  setResponsable: (v: string) => void
  chef: string
  setChef: (v: string) => void
  equipe: string[]
  setEquipe: (v: string[]) => void
  externes: ExpertExterne[]
  setExternes: (v: ExpertExterne[]) => void
  nomExterne: string
  setNomExterne: (v: string) => void
  utilisateurs: Array<{ id: string; prenom?: string; nom?: string; role: string; type_inspecteur?: string; specialites?: string[] }>
}) {
  const assignerEquipeExemption = useAppStore(s => s.assignerEquipeExemption);
  const {
    exemptionId, current, responsables, setResponsable, chef, setChef,
    equipe, setEquipe, externes, setExternes, nomExterne, setNomExterne, utilisateurs,
  } = props;
  const inspecteurs = (utilisateurs || []).filter(u => peutInstruireRole(u.role));
  const nomDe = (id?: string) => {
    const u = inspecteurs.find(x => x.id === id);
    return u ? `${u.prenom || ''} ${u.nom || ''}`.trim() || (id || '—') : '—';
  };
  const membresSel = inspecteurs.filter(u => u.id === responsables || u.id === chef || equipe.includes(u.id));
  const verif = verifierEquipeInstruction(membresSel as never[], chef || undefined, externes.length);
  const assignee = !!(current.responsable_id || (current.equipe_ids || []).length > 0 || current.chef_id);
  const peutAssigner = verif.blocages.length === 0 &&
    (responsables !== '' || chef !== '' || equipe.length > 0 || externes.length > 0);

  return (
    <div className="p-2.5 rounded-lg border border-border bg-card space-y-2">
      <p className="text-xs font-semibold uppercase text-muted-foreground flex items-center gap-1.5">
        <UserCheck className="w-3.5 h-3.5" /> Équipe d’instruction
        {assignee
          ? <span className="badge success text-[11px] ml-auto">Désignée</span>
          : <span className="badge warning text-[11px] ml-auto">À désigner</span>}
      </p>
      <div className="grid grid-cols-2 gap-2">
        <label className="block">
          <span className="text-xs text-muted-foreground">Responsable</span>
          <select value={responsables} onChange={e => setResponsable(e.target.value)}
            className="mt-0.5 w-full rounded-lg border border-border bg-card px-2 py-1.5 text-xs text-foreground">
            <option value="">—</option>
            {inspecteurs.map(u => <option key={u.id} value={u.id}>{nomDe(u.id)}</option>)}
          </select>
        </label>
        <label className="block">
          <span className="text-xs text-muted-foreground">Chef (titulaire/principal)</span>
          <select value={chef} onChange={e => setChef(e.target.value)}
            className="mt-0.5 w-full rounded-lg border border-border bg-card px-2 py-1.5 text-xs text-foreground">
            <option value="">—</option>
            {inspecteurs.map(u => <option key={u.id} value={u.id}>{nomDe(u.id)}</option>)}
          </select>
        </label>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {inspecteurs.map(u => (
          <button key={u.id} type="button"
            onClick={() => setEquipe(equipe.includes(u.id) ? equipe.filter(x => x !== u.id) : [...equipe, u.id])}
            className={`px-2 py-1 rounded-full border text-[11px] ${equipe.includes(u.id) ? 'bg-brand text-brand-foreground border-brand' : 'border-border text-foreground/70'}`}>
            {nomDe(u.id)}
          </button>
        ))}
      </div>
      <div className="flex gap-1.5">
        <input aria-label="Expert externe — nom + Entrée" value={nomExterne} onChange={e => setNomExterne(e.target.value)}
          onKeyDown={e => {
            if (e.key !== 'Enter' || !nomExterne.trim()) return;
            e.preventDefault();
            setExternes([...externes, { id: `ext-${Date.now().toString(36)}`, nom: nomExterne.trim() }]);
            setNomExterne('');
          }}
          placeholder="Expert externe — nom + Entrée"
          className="flex-1 rounded-lg border border-border bg-card px-2 py-1.5 text-xs text-foreground" />
      </div>
      {externes.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {externes.map(x => (
            <span key={x.id} className="inline-flex items-center gap-1 px-2 py-1 rounded-full border border-warning/40 bg-warning/10 text-[11px]">
              {x.nom}
              <button type="button" onClick={() => setExternes(externes.filter(e => e.id !== x.id))} className="hover:text-danger">✕</button>
            </span>
          ))}
        </div>
      )}
      {verif.blocages.length > 0 && (
        <div className="rounded-lg border border-danger/40 bg-danger/10 p-1.5 text-xs text-foreground">
          {verif.blocages.map((b, i) => <p key={i}>⛔ {b}</p>)}
        </div>
      )}
      {verif.avertissements.length > 0 && (
        <div className="rounded-lg border border-warning/30 bg-warning/5 p-1.5 text-xs text-foreground">
          {verif.avertissements.map((b, i) => <p key={i}>⚠ {b}</p>)}
        </div>
      )}
      <button type="button" disabled={!peutAssigner}
        onClick={() => assignerEquipeExemption(exemptionId, {
          responsable_id: responsables || undefined,
          equipe_ids: equipe, chef_id: chef || undefined, externes,
        })}
        title={verif.blocages[0] || 'Désigner ou modifier l’équipe'}
        className="btn btn-sm btn-primary gap-1 disabled:opacity-50">
        <UserCheck className="w-3.5 h-3.5" /> {assignee ? 'Modifier l’équipe' : 'Désigner l’équipe'}
      </button>
    </div>
  );
}

export function ExemptionManager({ open, onOpenChange, parentId, parentType, parentReference, aerodromeId, userRole }: ExemptionManagerProps) {
  const aerodromes = useAppStore(s => s.aerodromes)
  const ecarts = useAppStore(s => s.ecarts)
  const certifications = useAppStore(s => s.certifications)
  const homologations = useAppStore(s => s.homologations)
  const addExemption = useAppStore(s => s.addExemption)
  const updateExemption = useAppStore(s => s.updateExemption)
  const deleteExemption = useAppStore(s => s.deleteExemption)
  const addNotification = useAppStore(s => s.addNotification)
  const user = useAppStore(s => s.user)
  const getExemptionsByAerodrome = useAppStore(s => s.getExemptionsByAerodrome)
  const updateMesureAtténuation = useAppStore(s => s.updateMesureAtténuation);

  const [exemptions, setExemptions] = useState<Exemption[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [editingExemption, setEditingExemption] = useState<Exemption | null>(null);
  const [mounted, setMounted] = useState(false);
  const [selectedTab, setSelectedTab] = useState<'list' | 'form'>('list');
  const [loading, setLoading] = useState(true);

  // Formulaire
  const [formData, setFormData] = useState({
    reference: '',
    ecart_id: '',
    contraintes: [] as string[],
    description: '',
    etude_securite_url: '',
    duree_mois: 6,
    date_debut: new Date().toISOString().slice(0, 10),
    date_fin: new Date(new Date().setMonth(new Date().getMonth() + 6)).toISOString().slice(0, 10),
    numero_arrete: '',
    date_arrete: new Date().toISOString().slice(0, 10),
    decision: 'acceptee' as 'acceptee' | 'refusee',
    domaines_concerne: [] as string[],
  });

  const [mesures, setMesures] = useState<Mesure[]>([]);
  const [currentMesure, setCurrentMesure] = useState<Partial<Mesure>>({});
  const [showMesureForm, setShowMesureForm] = useState(false);
  const [efficaciteSliderOpen, setEfficaciteSliderOpen] = useState<string | null>(null);
  const [efficaciteTemp, setEfficaciteTemp] = useState<number>(70);

  useEffect(() => setMounted(true), []);

  // Charger les exemptions depuis le store
  useEffect(() => {
    if (open && getExemptionsByAerodrome) {
      setLoading(true);
      try {
        const allExemptions = getExemptionsByAerodrome(aerodromeId) || [];
        const filtered = allExemptions.filter((e: any) => e.parent_id === parentId && e.parent_type === parentType);
        setExemptions(filtered as Exemption[]);
      } catch (e) {
        console.error('Erreur chargement exemptions', e);
      } finally {
        setLoading(false);
      }
    }
  }, [open, aerodromeId, parentId, parentType, getExemptionsByAerodrome]);

  const aerodrome = aerodromes?.find(a => a.id === aerodromeId);
  // Écarts éligibles : ceux identifiés durant la phase de vérification sur
  // site du dossier (surveillance phase 3 certification / phase 2 homologation).
  const dossierCourant: any = parentType === 'homologation'
    ? (homologations || []).find((h: any) => h.id === parentId)
    : (certifications || []).find((c: any) => c.id === parentId);
  const phaseSurveillance = parentType === 'homologation'
    ? (dossierCourant?.phases_data as any)?.phase2?.surveillance_id
    : (dossierCourant?.phases_data as any)?.phase3?.surveillance_id;
  const ecartsDisponibles = (ecarts || []).filter((e: any) =>
    !!phaseSurveillance
    && e.aerodrome_id === aerodromeId
    && e.surveillance_id === phaseSurveillance
    && e.statut !== 'cloture'
    && e.statut !== 'pac_accepte'
    && !e.deleted_at
  );
  const ecartSelectionne = (ecarts || []).find((e: any) => e.id === formData.ecart_id);

  const resetForm = () => {
    setFormData({
      reference: '',
      ecart_id: '',
      contraintes: [],
      description: '',
      etude_securite_url: '',
      duree_mois: 6,
      date_debut: new Date().toISOString().slice(0, 10),
      date_fin: new Date(new Date().setMonth(new Date().getMonth() + 6)).toISOString().slice(0, 10),
      numero_arrete: '',
      date_arrete: new Date().toISOString().slice(0, 10),
      decision: 'acceptee',
      domaines_concerne: [],
    });
    setMesures([]);
    setCurrentMesure({});
    setShowMesureForm(false);
  };

  const handleAddMesure = () => {
    if (!currentMesure.description) return;
    const newMesure: Mesure = {
      id: `mesure_${Date.now()}`,
      description: currentMesure.description,
      responsable: currentMesure.responsable || 'Non assigné',
      date_debut: currentMesure.date_debut || new Date().toISOString().slice(0, 10),
      date_fin_prevue: currentMesure.date_fin_prevue || new Date().toISOString().slice(0, 10),
      statut: 'a_venir',
      commentaires: currentMesure.commentaires || '',
      preuves: [],
      declencher_inspection_si_retard: currentMesure.declencher_inspection_si_retard || false,
      efficacite_suggeree: 70,
    };
    setMesures([...mesures, newMesure]);
    setCurrentMesure({});
    setShowMesureForm(false);
  };

  const handleRemoveMesure = (id: string) => {
    setMesures(mesures.filter(m => m.id !== id));
  };

  const handleUpdateMesureStatut = (mesureId: string, newStatut: Mesure['statut']) => {
    setMesures(mesures.map(m =>
      m.id === mesureId ? { ...m, statut: newStatut } : m
    ));
  };

  const handleUpdateMesureEfficacite = (mesureId: string, efficacite: number) => {
    setMesures(mesures.map(m =>
      m.id === mesureId ? { ...m, efficacite_validee: efficacite } : m
    ));
    setEfficaciteSliderOpen(null);
    addNotification({
      user_id: user?.id || '',
      type: 'success',
      title: 'Efficacité mise à jour',
      message: `Efficacité de la mesure mise à jour: ${efficacite}%`,
      canal: 'in_app',
    });
  };

  const handleSubmitExemption = () => {
    if (!editingExemption) {
      const maxDemandes = getNombreMaxDemandesExemption();
      const toutes = getExemptionsByAerodrome?.(aerodromeId) || [];
      const demandesDossier = toutes.filter((e: any) =>
        e.parent_id === parentId && e.parent_type === parentType && !e.deleted_at
      ).length;
      if (demandesDossier >= maxDemandes) {
        addNotification({
          user_id: user?.id || '',
          type: 'warning',
          title: 'Plafond atteint',
          message: `Le nombre maximal de demandes d'exemption pour ce dossier (${maxDemandes}) est atteint.`,
          canal: 'in_app',
        });
        return;
      }
    }
    if (!formData.description) {
      addNotification({
        user_id: user?.id || '',
        type: 'warning',
        title: 'Champ requis',
        message: 'La description de l\'exemption est requise',
        canal: 'in_app',
      });
      return;
    }
    if (!formData.ecart_id) {
      addNotification({
        user_id: user?.id || '',
        type: 'warning',
        title: 'Écart requis',
        message: 'L\'exemption doit être rattachée à un écart que l\'exploitant ne peut corriger dans les délais requis.',
        canal: 'in_app',
      });
      return;
    }
    if (formData.contraintes.length === 0) {
      addNotification({
        user_id: user?.id || '',
        type: 'warning',
        title: 'Contrainte requise',
        message: 'Sélectionnez au moins une contrainte justifiant l\'exemption (financière, topographique, environnementale, etc.).',
        canal: 'in_app',
      });
      return;
    }
    if (!mesuresAttenuationValides(mesures)) {
      addNotification({
        user_id: user?.id || '',
        type: 'warning',
        title: 'Mesures d\'atténuation requises',
        message: `Ajoutez au moins ${MESURES_ATTENUATION_MIN} mesures d'atténuation complètes (description et responsable) : elles seront suivies dans les checklists de surveillance continue.`,
        canal: 'in_app',
      });
      return;
    }

    const domaineEcart = String(ecartSelectionne?.domaine || '').trim();
    const domainesConcerne = Array.from(new Set([
      ...formData.domaines_concerne,
      ...(domaineEcart ? [domaineEcart] : []),
    ]));

    const newExemption: Exemption = {
      id: editingExemption?.id || `ex_${Date.now()}`,
      // Création directe admin = décision admin tracée (pas un contournement anonyme).
      valide_par: user?.id,
      date_decision: new Date().toISOString(),
      reference: formData.reference || `EX-${new Date().getFullYear()}-${exemptions.length + 1}`,
      parent_id: parentId,
      parent_type: parentType,
      aerodrome_id: aerodromeId,
      ecart_id: formData.ecart_id,
      contraintes: normaliserContraintesExemption(formData.contraintes),
      date_demande: new Date().toISOString().slice(0, 10),
      description: formData.description,
      etude_securite_url: formData.etude_securite_url,
      mesures: mesures,
      decision: formData.decision,
      numero_arrete: formData.numero_arrete,
      date_arrete: formData.date_arrete,
      duree_mois: formData.duree_mois,
      date_debut: formData.date_debut,
      date_fin: formData.date_fin,
      date_fin_prevue: formData.date_fin,
      statut: 'active',
      domaines_concerne: domainesConcerne,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    if (editingExemption) {
      updateExemption(newExemption.id, newExemption as any);
      addNotification({
        user_id: user?.id || '',
        type: 'success',
        title: 'Exemption mise à jour',
        message: `L'exemption ${newExemption.reference} a été mise à jour.`,
        canal: 'in_app',
      });
    } else {
      addExemption(newExemption as any);
      addNotification({
        user_id: user?.id || '',
        type: 'success',
        title: 'Exemption créée',
        message: `L'exemption ${newExemption.reference} a été créée avec succès.`,
        canal: 'in_app',
      });
    }

    // Rafraîchir la liste
    const allExemptions = getExemptionsByAerodrome?.(aerodromeId) || [];
    const filtered = allExemptions.filter((e: any) => e.parent_id === parentId && e.parent_type === parentType);
    setExemptions(filtered as unknown as Exemption[]);

    resetForm();
    setShowForm(false);
    setEditingExemption(null);
    setSelectedTab('list');
  };

  const handleEditExemption = (exemption: Exemption) => {
    setEditingExemption(exemption);
    setFormData({
      reference: exemption.reference,
      ecart_id: exemption.ecart_id || '',
      contraintes: normaliserContraintesExemption(exemption.contraintes),
      description: exemption.description,
      etude_securite_url: exemption.etude_securite_url || '',
      duree_mois: exemption.duree_mois,
      date_debut: exemption.date_debut,
      date_fin: exemption.date_fin,
      numero_arrete: exemption.numero_arrete || '',
      date_arrete: exemption.date_arrete || '',
      decision: exemption.decision,
      domaines_concerne: exemption.domaines_concerne || [],
    });
    setMesures(exemption.mesures || []);
    setShowForm(true);
    setSelectedTab('form');
  };

  const handleDeleteExemption = async (id: string) => {
    if (await confirmDialog({
      title: 'Supprimer l’exemption',
      message: 'Êtes-vous sûr de vouloir supprimer cette exemption ? Cette action est irréversible.',
      confirmLabel: 'Supprimer',
    })) {
      deleteExemption(id);
      setExemptions(exemptions.filter(e => e.id !== id));
      addNotification({
        user_id: user?.id || '',
        type: 'warning',
        title: 'Exemption supprimée',
        message: `L'exemption a été supprimée.`,
        canal: 'in_app',
      });
    }
  };

  const getStatutBadge = (statut: string) => {
    switch (statut) {
      case 'active': return <span className="badge warning">Active</span>;
      case 'expiree': return <span className="badge danger">Expirée</span>;
      case 'cloturee': return <span className="badge danger">Clôturée</span>;
      case 'revoquee': return <span className="badge danger">Révoquée</span>;
      default: return <span className="badge neutral">{statut}</span>;
    }
  };

  const getWorkflowBadge = (ws?: string) => {
    switch (ws) {
      case 'en_attente': return <span className="badge warning pulse">En attente</span>;
      case 'accuse': return <span className="badge primary">Accusé réception</span>;
      case 'en_cours': return <span className="badge primary pulse">En instruction</span>;
      default: return null;
    }
  };

  const getAvisBadge = (avis?: string) => {
    switch (avis) {
      case 'favorable': return <span className="badge success">Favorable</span>;
      case 'a_reviser': return <span className="badge warning">À réviser</span>;
      case 'defavorable': return <span className="badge danger">Défavorable</span>;
      default: return null;
    }
  };

  const [expandedExemption, setExpandedExemption] = useState<string | null>(null);
  const [instructComment, setInstructComment] = useState('');
  const [instructFiles, setInstructFiles] = useState<{ nom: string; url: string }[]>([]);
  const [isDeciding, setIsDeciding] = useState(false);
  // Assignation équipe (admin) — réinitialisée à chaque expansion.
  const [assignResponsable, setAssignResponsable] = useState('');
  const [assignChef, setAssignChef] = useState('');
  const [assignEquipe, setAssignEquipe] = useState<string[]>([]);
  const [assignExternes, setAssignExternes] = useState<ExpertExterne[]>([]);
  const [nomExterne, setNomExterne] = useState('');
  const utilisateurs = useAppStore(s => s.utilisateurs);
  const assignerEquipeExemption = useAppStore(s => s.assignerEquipeExemption);
  const deciderExemption = useAppStore(s => s.deciderExemption);
  const estAdmin = canManageRole(userRole);

  // Chef du dossier (phase de vérification/décision) : à défaut d'assignation
  // explicite sur l'exemption, c'est lui qui instruit et décide — l'exemption
  // est demandée par l'exploitant puis évaluée par l'inspecteur du dossier.
  const chefDossier = (() => {
    const dossier: any = parentType === 'homologation'
      ? homologations.find((h: any) => h.id === parentId)
      : certifications.find((c: any) => c.id === parentId);
    const pd = dossier?.phases_data || {};
    return pd.phase3?.chef_id || pd.phase2?.chef_id || pd.phase4?.chef_id || pd.instruction?.chef_id || null;
  })();

  const ouvrirInstruction = (ex: any) => {
    setExpandedExemption(ex.id);
    setInstructComment(ex.inspecteur_commentaires || '');
    setInstructFiles(ex.inspecteur_fichiers || []);
    setAssignResponsable(ex.responsable_id || '');
    setAssignChef(ex.chef_id || '');
    setAssignEquipe(ex.equipe_ids || []);
    setAssignExternes(ex.externes || []);
  };

  /** Équipe assignée ? Sinon dossier ouvert à l'instruction. */
  const equipeDesignee = (ex: any) =>
    !!(ex.responsable_id || (ex.equipe_ids || []).length > 0 || ex.chef_id);
  const dansEquipe = (ex: any) =>
    estAdmin || !equipeDesignee(ex) ||
    [ex.responsable_id, ...(ex.equipe_ids || []), ex.chef_id].includes(user?.id);
  const peutDecider = (ex: any) => {
    if (estAdmin) return true;
    if (ex.chef_id) return ex.chef_id === user?.id;
    if (equipeDesignee(ex)) return false; // assignée à un autre inspecteur
    if (chefDossier) return chefDossier === user?.id;
    return true; // dossier sans chef désigné : ouvert à l'inspection
  };

  /** Décision centralisée : store (persisté + retransmis) + miroir local. */
  const decider = (ex: any, avis: 'favorable' | 'a_reviser' | 'defavorable') => {
    setIsDeciding(true);
    const now = new Date().toISOString();
    deciderExemption(ex.id, avis, { commentaires: instructComment, fichiers: instructFiles });
    setExemptions(prev => prev.map(e => e.id === ex.id ? {
      ...e,
      avis_final: avis,
      inspecteur_commentaires: instructComment,
      inspecteur_fichiers: instructFiles,
      workflow_statut: avis,
      statut: avis === 'favorable' ? 'active' : avis === 'defavorable' ? 'cloturee' : e.statut,
      decision: avis === 'favorable' ? 'acceptee' : avis === 'defavorable' ? 'refusee' : (e as any).decision,
      date_decision: now,
      valide_par: user?.id,
      transmis_exploitant_le: now,
    } as any : e));
    setExpandedExemption(null);
    setIsDeciding(false);
  };

  const getMesureStatutBadge = (statut: string) => {
    switch (statut) {
      case 'realisee': return <span className="badge success">Réalisée</span>;
      case 'en_cours': return <span className="badge primary pulse">En cours</span>;
      case 'en_retard': return <span className="badge danger pulse">En retard</span>;
      case 'abandonnee': return <span className="badge danger">Abandonnée</span>;
      default: return <span className="badge neutral">À venir</span>;
    }
  };

  const getMesureStatutIcon = (statut: string) => {
    switch (statut) {
      case 'realisee': return <CheckCircle2 className="h-4 w-4 text-success" />;
      case 'en_cours': return <Clock className="h-4 w-4 text-brand" />;
      case 'en_retard': return <AlertCircle className="h-4 w-4 text-danger" />;
      default: return <Clock className="h-4 w-4 text-muted" />;
    }
  };

  const getProgressionPourcentage = (mesure: Mesure): number => {
    switch (mesure.statut) {
      case 'realisee': return 100;
      case 'en_cours': return 50;
      case 'en_retard': return 25;
      case 'abandonnee': return 0;
      default: return 0;
    }
  };

  const formatDate = (dateStr?: string) => {
    if (!dateStr) return '—';
    return new Date(dateStr).toLocaleDateString('fr-FR');
  };

  // Domaines d'exemption disponibles
  const domainesOptions = [
    { value: 'SGS', label: 'SGS - Système de Gestion de la Sécurité' },
    { value: 'PHY', label: 'PHY - Caractéristiques physiques' },
    { value: 'OPS', label: 'OPS - Procédures opérationnelles' },
    { value: 'SLI', label: 'SLI - Sauvetage et Lutte Incendie' },
    { value: 'AGA', label: 'AGA - Aérodrome' },
    { value: 'ELEC', label: 'ELEC - Réseaux électriques' },
  ];

  if (!mounted || !open) return null;

  return createPortal(
    <div className="modal-overlay" data-role={userRole} onClick={() => onOpenChange(false)}>
      <div role="dialog" aria-modal="true" aria-label="Fenêtre de dialogue" className="modal-content max-w-6xl max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <div className="border-t-4 border-t-brand rounded-2xl overflow-hidden">

          {/* Header */}
          <div className="modal-header bg-gradient-to-r from-brand/10 to-transparent">
            <div className="modal-title flex items-center gap-2">
              <Shield className="h-5 w-5 text-brand" />
              Gestion des exemptions - {parentReference}
            </div>
            <button className="modal-close" onClick={() => onOpenChange(false)}>
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="modal-body">
            <p className="text-muted text-sm mb-4">
              Aérodrome: {aerodrome?.nom} ({aerodrome?.code_oaci})
            </p>

            {/* Tabs */}
            <div className="tabs mb-4">
              <button
                className={`tab gap-2 ${selectedTab === 'list' ? 'active' : ''}`}
                onClick={() => {
                  setSelectedTab('list');
                  setShowForm(false);
                  setEditingExemption(null);
                  resetForm();
                }}
              >
                <List className="w-4 h-4" />Liste des exemptions
              </button>
              {/* L'exemption est demandée par l'exploitant puis évaluée par
                  l'inspecteur : la création directe reste réservée à l'admin
                  (correction back-office tracée). */}
              {estAdmin && (
                <button
                  className={`tab gap-2 ${selectedTab === 'form' ? 'active' : ''}`}
                  onClick={() => {
                    setSelectedTab('form');
                    setShowForm(true);
                  }}
                >
                  {editingExemption ? <Edit3 className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                  {editingExemption ? "Modifier l'exemption" : 'Nouvelle exemption'}
                </button>
              )}
            </div>

            {/* Liste des exemptions */}
            {selectedTab === 'list' && !showForm && (
              <div className="space-y-4">
                {loading && (
                  <div className="text-center py-8 text-muted-foreground">
                    <RefreshCw className="h-8 w-8 mx-auto mb-3 animate-spin opacity-50" />
                    <p>Chargement des exemptions...</p>
                  </div>
                )}

                {!loading && exemptions.length === 0 && (
                  <div className="text-center py-8 text-muted-foreground">
                    <Shield className="h-12 w-12 mx-auto mb-3 opacity-30" />
                    <p>Aucune exemption pour ce dossier</p>
                    {estAdmin ? (
                      <button
                        onClick={() => {
                          setEditingExemption(null);
                          resetForm();
                          setShowForm(true);
                          setSelectedTab('form');
                        }}
                        className="btn btn-primary mt-4 gap-2"
                      >
                        <Plus className="h-4 w-4" />
                        Créer une exemption
                      </button>
                    ) : (
                      <p className="text-xs mt-2">L'exploitant peut déposer une demande d'exemption depuis son portail.</p>
                    )}
                  </div>
                )}

                {!loading && exemptions.map(ex => (
                  <div key={ex.id} className="card border-border">
                    <div className="card-header flex items-center justify-between flex-wrap gap-2">
                      <div className="flex items-center gap-2">
                        <Shield className="h-4 w-4 text-brand" />
                        <span className="font-mono font-semibold">{ex.reference}</span>
                        {getStatutBadge(ex.statut)}
                        {ex.domaines_concerne && ex.domaines_concerne.length > 0 && (
                          <span className="badge neutral text-[11px]">
                            {ex.domaines_concerne.join(', ')}
                          </span>
                        )}
                      </div>
                      <div className="flex gap-2">
                        <button className="action-button" onClick={() => handleEditExemption(ex)} aria-label="Modifier (mesures d'atténuation)" title="Modifier (mesures d'atténuation)">
                          <Edit3 className="h-4 w-4" />
                        </button>
                        {estAdmin && (
                          <button className="action-button hover:text-danger" onClick={() => handleDeleteExemption(ex.id)} aria-label="Supprimer" title="Supprimer">
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="card-content space-y-3">
                      {ex.ecart_id && (() => {
                        const ec = (ecarts || []).find((e: any) => e.id === ex.ecart_id);
                        return (
                          <div className="p-3 rounded-lg border border-brand/20 bg-brand-soft/10 space-y-1">
                            <p className="text-xs font-semibold text-brand">Écart concerné</p>
                            <p className="text-sm text-foreground">
                              <span className="font-mono text-xs mr-1.5">{ec?.reference || ex.ecart_id}</span>
                              {String(ec?.libelle || 'Écart rattaché à l\'aérodrome').replace(/<[^>]*>/g, '')}
                            </p>
                            {ec && (
                              <div className="flex flex-wrap gap-3 text-[11px] text-muted-foreground">
                                <span>Domaine : {ec.domaine || '-'}</span>
                                <span>Statut : {String(ec.statut || '-').replace(/_/g, ' ')}</span>
                                {ec.delai_pac && <span>Délai PAC : {formatDate(ec.delai_pac)}</span>}
                                {ec.delai_regularisation && <span>Régularisation : {formatDate(ec.delai_regularisation)}</span>}
                              </div>
                            )}
                            {ex.contraintes && ex.contraintes.length > 0 && (
                              <div className="flex flex-wrap gap-1.5 pt-1">
                                {ex.contraintes.map(c => (
                                  <span key={c} className="badge warning text-[11px]">{libelleContrainteExemption(c)}</span>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })()}
                      {(!ex.ecart_id || !ex.contraintes?.length) && (
                        <p className="text-sm">{ex.description}</p>
                      )}

                      {ex.contraintes && ex.contraintes.length > 0 && ex.ecart_id && (
                        <p className="text-sm text-foreground whitespace-pre-wrap">{ex.description}</p>
                      )}

                      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-sm">
                        <div>
                          <p className="text-xs text-muted-foreground">Date demande</p>
                          <p>{formatDate(ex.date_demande)}</p>
                        </div>
                        <div>
                          <p className="text-xs text-muted-foreground">Date début</p>
                          <p>{formatDate(ex.date_debut)}</p>
                        </div>
                        <div>
                          <p className="text-xs text-muted-foreground">Date fin</p>
                          <p>{formatDate(ex.date_fin)}</p>
                        </div>
                        <div>
                          <p className="text-xs text-muted-foreground">Durée</p>
                          <p>{ex.duree_mois} mois</p>
                        </div>
                      </div>

                      {ex.numero_arrete && (
                        <div className="flex items-center gap-2 text-sm">
                          <FileText className="h-3 w-3 text-muted-foreground" />
                          <span className="text-muted-foreground">Arrêté:</span>
                          <span className="font-mono text-xs">{ex.numero_arrete}</span>
                          <span className="text-muted-foreground">du {formatDate(ex.date_arrete)}</span>
                        </div>
                      )}

                      {ex.etude_securite_url && (
                        <a href={ex.etude_securite_url} target="_blank" rel="noopener noreferrer" className="text-brand text-sm hover:underline flex items-center gap-1">
                          <FileText className="h-3 w-3" />
                          Étude de sécurité jointe
                        </a>
                      )}

                      {/* Mesures d'atténuation */}
                      {ex.mesures.length > 0 && (
                        <div className="mt-3 pt-3 border-t border-border">
                          <p className="text-sm font-semibold mb-2">Mesures d'atténuation</p>
                          <div className="space-y-2">
                            {ex.mesures.map(mesure => {
                              const progression = getProgressionPourcentage(mesure);
                              return (
                                <div key={mesure.id} className={`border rounded-lg p-3 ${mesure.statut === 'en_retard' ? 'border-danger bg-danger-soft/10' : 'border-border'}`}>
                                  <div className="flex items-start justify-between flex-wrap gap-2">
                                    <div className="flex-1">
                                      <div className="flex items-center gap-2 mb-2">
                                        {getMesureStatutIcon(mesure.statut)}
                                        <span className="font-medium text-sm">{mesure.description}</span>
                                      </div>
                                      <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
                                        <span>Responsable: {mesure.responsable}</span>
                                        <span>Début: {formatDate(mesure.date_debut)}</span>
                                        <span>Fin prévue: {formatDate(mesure.date_fin_prevue)}</span>
                                        {mesure.date_fin_reelle && (
                                          <span className="text-success">Réalisée le {formatDate(mesure.date_fin_reelle)}</span>
                                        )}
                                      </div>

                                      {/* Barre de progression */}
                                      <div className="mt-2">
                                        <div className="flex items-center justify-between text-xs mb-1">
                                          <span className="text-muted-foreground">Progression</span>
                                          <span className="text-foreground">{progression}%</span>
                                        </div>
                                        <div className="progress h-1.5">
                                          <div className={`progress-bar ${progression === 100 ? 'progress-moyen' : progression >= 50 ? 'progress-eleve' : 'progress-critique'}`} style={{ width: `${progression}%` }} />
                                        </div>
                                      </div>

                                      {/* Efficacité validée */}
                                      {mesure.efficacite_validee !== undefined && (
                                        <div className="mt-2 flex items-center gap-2 text-xs">
                                          <TrendingUp className="w-3 h-3 text-success" />
                                          <span className="text-success">Efficacité validée: {mesure.efficacite_validee}%</span>
                                        </div>
                                      )}

                                      {/* Alerte si en retard */}
                                      {mesure.statut === 'en_retard' && mesure.declencher_inspection_si_retard && !mesure.inspection_declenchee && (
                                        <div className="mt-2 flex items-center gap-2 text-xs text-danger">
                                          <AlertTriangle className="w-3 h-3" />
                                          <span>Une surveillance devrait être déclenchée</span>
                                        </div>
                                      )}
                                    </div>
                                    {getMesureStatutBadge(mesure.statut)}
                                  </div>

                                  {/* Actions sur la mesure (si en mode édition) */}
                                  {editingExemption && (
                                    <div className="mt-3 flex gap-2">
                                      <select
                                        aria-label="Statut de la mesure"
                                        value={mesure.statut}
                                        onChange={(e) => handleUpdateMesureStatut(mesure.id, e.target.value as Mesure['statut'])}
                                        className="form-select text-xs h-8 px-2 py-0"
                                        style={selectStyle}
                                      >
                                        <option value="a_venir">À venir</option>
                                        <option value="en_cours">En cours</option>
                                        <option value="realisee">Réalisée</option>
                                        <option value="en_retard">En retard</option>
                                        <option value="abandonnee">Abandonnée</option>
                                      </select>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setEfficaciteSliderOpen(mesure.id);
                                          setEfficaciteTemp(mesure.efficacite_validee || mesure.efficacite_suggeree || 70);
                                        }}
                                        className="action-button"
                                        aria-label="Évaluer l'efficacité" title="Évaluer l'efficacité"
                                      >
                                        <TrendingUp className="h-4 w-4" />
                                      </button>
                                      <button
                                        type="button"
                                        className="action-button hover:text-danger"
                                        onClick={() => handleRemoveMesure(mesure.id)}
                                        aria-label="Supprimer" title="Supprimer"
                                      >
                                        <Trash2 className="h-4 w-4" />
                                      </button>
                                    </div>
                                  )}

                                  {/* Slider d'efficacité */}
                                  {efficaciteSliderOpen === mesure.id && (
                                    <div className="mt-3 p-3 bg-brand-soft rounded-lg border border-brand">
                                      <p className="text-xs font-medium mb-2">Évaluer l'efficacité de la mesure</p>
                                      <div className="flex items-center gap-3">
                                        <input
                                          aria-label="Efficacité de la mesure en pourcentage"
                                          type="range"
                                          min="0"
                                          max="100"
                                          step="5"
                                          value={efficaciteTemp}
                                          onChange={(e) => setEfficaciteTemp(parseInt(e.target.value))}
                                          className="flex-1 accent-brand"
                                        />
                                        <span className="text-sm font-semibold w-12 text-center">{efficaciteTemp}%</span>
                                      </div>
                                      <div className="flex justify-end gap-2 mt-2">
                                        <button
                                          type="button"
                                          className="btn btn-secondary btn-sm gap-1"
                                          onClick={() => setEfficaciteSliderOpen(null)}
                                        >
                                          <X className="w-3 h-3" />Annuler
                                        </button>
                                        <button
                                          type="button"
                                          className="btn btn-primary btn-sm gap-1"
                                          onClick={() => handleUpdateMesureEfficacite(mesure.id, efficaciteTemp)}
                                        >
                                          <CheckCircle2 className="w-3 h-3" />Valider
                                        </button>
                                      </div>
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>

                      {/* Workflow instructeur */}
                      {(ex as any).workflow_statut && (
                        <div className="mt-4 pt-4 border-t border-border space-y-3">
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-semibold">Instruction ANACIM</span>
                              {getWorkflowBadge((ex as any).workflow_statut)}
                              {getAvisBadge((ex as any).avis_final)}
                            </div>
                            {(ex as any).workflow_statut === 'en_attente' && (
                              <button type="button" onClick={() => {
                                const now = new Date().toISOString();
                                updateExemption(ex.id, {
                                  ...ex,
                                  workflow_statut: 'accuse',
                                  date_accuse_reception: now,
                                } as any);
                                setExemptions(prev => prev.map(e => e.id === ex.id ? { ...e, workflow_statut: 'accuse' as any, date_accuse_reception: now } : e));
                              }} className="btn btn-primary gap-2 text-xs">
                                <CheckCircle2 className="w-3.5 h-3.5" />Accuser réception
                              </button>
                            )}
                          </div>

                          {((ex as any).workflow_statut === 'accuse' || (ex as any).workflow_statut === 'en_cours') && !(ex as any).avis_final && (
                            <div className="space-y-3 p-4 bg-brand-soft/10 rounded-xl border border-brand/20">
                              <p className="text-xs text-muted-foreground">Instruction du dossier d'exemption</p>

                              {/* Assignation équipe (admin) — une fois par dossier, modifiable */}
                              {estAdmin && (
                                <AssignationEquipeExemption
                                  exemptionId={ex.id}
                                  current={{
                                    responsable_id: ex.responsable_id,
                                    equipe_ids: ex.equipe_ids,
                                    chef_id: ex.chef_id,
                                    externes: ex.externes,
                                    assigne_le: ex.assigne_le,
                                    assigne_par: ex.assigne_par,
                                  }}
                                  responsables={assignResponsable}
                                  setResponsable={setAssignResponsable}
                                  chef={assignChef}
                                  setChef={setAssignChef}
                                  equipe={assignEquipe}
                                  setEquipe={setAssignEquipe}
                                  externes={assignExternes}
                                  setExternes={setAssignExternes}
                                  nomExterne={nomExterne}
                                  setNomExterne={setNomExterne}
                                  utilisateurs={utilisateurs}
                                />
                              )}
                              {!dansEquipe(ex) && (
                                <div className="p-2 rounded-lg border border-warning/40 bg-warning/10 text-xs text-foreground">
                                  Dossier assigné à un autre inspecteur — lecture seule.
                                </div>
                              )}
                              {expandedExemption !== ex.id ? (
                                <button type="button" onClick={() => {
                                  ouvrirInstruction(ex);
                                  updateExemption(ex.id, { ...ex, workflow_statut: 'en_cours' } as any);
                                  setExemptions(prev => prev.map(e => e.id === ex.id ? { ...e, workflow_statut: 'en_cours' as any } : e));
                                }} className="btn btn-secondary gap-2 text-xs">
                                  <Eye className="w-3.5 h-3.5" />Instruire le dossier
                                </button>
                              ) : (
                                <div className="space-y-3">
                                  <div className="form-field">
                                    <label className="filter-label text-xs">Commentaires</label>
                                    <textarea aria-label="Avis, observations, demandes de compléments..." className={`form-textarea text-sm ${focusClass}`} value={instructComment} onChange={e => setInstructComment(e.target.value)} rows={3} placeholder="Avis, observations, demandes de compléments..." />
                                  </div>
                                  <div className="form-field">
                                    <label className="filter-label text-xs">Fichiers d'instruction</label>
                                    <div className="space-y-1">
                                      {instructFiles.map((f, i) => (
                                        <div key={i} className="flex items-center justify-between p-2 bg-success/5 border border-success/30 rounded-lg">
                                          <div className="flex items-center gap-2 min-w-0 flex-1">
                                            <FileText className="w-3.5 h-3.5 text-success shrink-0" />
                                            <span className="text-xs text-foreground truncate">{f.nom}</span>
                                          </div>
                                          <div className="flex items-center gap-1">
                                            <button type="button" className="action-button" onClick={() => window.open(f.url, '_blank')}><Eye className="w-3 h-3" /></button>
                                            <button type="button" className="action-button hover:text-danger" onClick={() => setInstructFiles(prev => prev.filter((_, j) => j !== i))}><Trash2 className="w-3 h-3" /></button>
                                          </div>
                                        </div>
                                      ))}
                                      <button type="button" onClick={() => {
                                        const input = document.createElement('input');
                                        input.type = 'file';
                                        input.accept = '.pdf,.doc,.docx,.png,.jpg,.jpeg';
                                        input.onchange = (e) => {
                                          const file = (e.target as HTMLInputElement).files?.[0];
                                          if (!file) return;
                                          setInstructFiles(prev => [...prev, { nom: file.name, url: URL.createObjectURL(file) }]);
                                        };
                                        input.click();
                                      }} className="btn btn-secondary w-full gap-1 py-3 border-dashed text-xs">
                                        <Upload className="w-3.5 h-3.5" />Ajouter un fichier
                                      </button>
                                    </div>
                                  </div>
                                  {!peutDecider(ex) && (
                                    <p className="text-xs text-muted-foreground">
                                      Décision réservée au chef d’équipe ou à l’administrateur.
                                    </p>
                                  )}
                                  <div className="flex flex-wrap gap-2 pt-2">
                                    <button type="button" disabled={isDeciding || !peutDecider(ex)}
                                      title={peutDecider(ex) ? undefined : 'Décision réservée au chef d’équipe ou à l’administrateur'}
                                      onClick={() => decider(ex, 'favorable')} className="btn btn-success gap-2 text-xs disabled:opacity-50">
                                      {isDeciding ? <Loader2 className="w-3 h-3 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}Favorable
                                    </button>
                                    <button type="button" disabled={isDeciding || !peutDecider(ex)}
                                      title={peutDecider(ex) ? undefined : 'Décision réservée au chef d’équipe ou à l’administrateur'}
                                      onClick={() => decider(ex, 'a_reviser')} className="btn btn-warning gap-2 text-xs disabled:opacity-50">
                                      {isDeciding ? <Loader2 className="w-3 h-3 animate-spin" /> : <AlertCircle className="w-3.5 h-3.5" />}À réviser
                                    </button>
                                    <button type="button" disabled={isDeciding || !peutDecider(ex)}
                                      title={peutDecider(ex) ? undefined : 'Décision réservée au chef d’équipe ou à l’administrateur'}
                                      onClick={() => decider(ex, 'defavorable')} className="btn btn-danger gap-2 text-xs disabled:opacity-50">
                                      {isDeciding ? <Loader2 className="w-3 h-3 animate-spin" /> : <XCircle className="w-3.5 h-3.5" />}Défavorable
                                    </button>
                                  </div>
                                </div>
                              )}
                            </div>
                          )}

                          {(ex as any).avis_final === 'favorable' && (
                            <div className="alert alert-success">
                              <CheckCircle2 className="alert-icon" />
                              <div className="alert-content">Exemption acceptée — mesures d'atténuation en vigueur.</div>
                            </div>
                          )}
                          {(ex as any).avis_final === 'a_reviser' && (
                            <div className="alert alert-warning">
                              <AlertCircle className="alert-icon" />
                              <div className="alert-content">Exemption à réviser — l'exploitant doit fournir des compléments.</div>
                            </div>
                          )}
                          {(ex as any).avis_final === 'defavorable' && (
                            <div className="alert alert-danger">
                              <XCircle className="alert-icon" />
                              <div className="alert-content">Exemption refusée.</div>
                            </div>
                          )}

                          {(ex as any).inspecteur_commentaires && (
                            <div className="p-3 bg-card border border-border rounded-lg">
                              <p className="text-xs text-muted-foreground mb-1">Commentaires de l'inspecteur</p>
                              <p className="text-sm text-foreground whitespace-pre-wrap">{(ex as any).inspecteur_commentaires}</p>
                            </div>
                          )}
                          {(ex as any).inspecteur_fichiers && (ex as any).inspecteur_fichiers.length > 0 && (
                            <div className="space-y-1">
                              <p className="text-xs text-muted-foreground">Fichiers d'instruction</p>
                              {(ex as any).inspecteur_fichiers.map((f: any, i: number) => (
                                <button key={i} type="button" className="btn btn-secondary gap-2 text-xs py-1.5 w-full justify-start" onClick={() => window.open(f.url, '_blank')}>
                                  <FileText className="w-3 h-3" />{f.nom}
                                </button>
                              ))}
                            </div>
                          )}
                          {(ex as any).date_decision && (
                            <p className="text-xs text-muted-foreground">Décision le {new Date((ex as any).date_decision).toLocaleDateString('fr-FR')}</p>
                          )}
                        </div>
                      )}

                  </div>
                ))}
              </div>
            )}

            {/* Formulaire d'exemption */}
            {selectedTab === 'form' && (
              <div className="space-y-5">
                {/* Écart concerné : une exemption porte sur un écart que
                    l'exploitant ne peut corriger dans les délais requis. */}
                <div className="form-field">
                  <label className="filter-label" htmlFor="exemption-ecart">Écart concerné *</label>
                  <select
                    id="exemption-ecart"
                    aria-label="Écart concerné"
                    className={`form-input ${focusClass}`}
                    value={formData.ecart_id}
                    onChange={(e) => {
                      const ecartId = e.target.value;
                      const ec = (ecarts || []).find((x: any) => x.id === ecartId);
                      const domaine = String(ec?.domaine || '').trim();
                      setFormData({
                        ...formData,
                        ecart_id: ecartId,
                        domaines_concerne: domaine
                          ? Array.from(new Set([...formData.domaines_concerne, domaine]))
                          : formData.domaines_concerne,
                      });
                    }}
                  >
                    <option value="">Sélectionner un écart identifié lors de la vérification sur site...</option>
                    {ecartsDisponibles.map((ec: any) => (
                      <option key={ec.id} value={ec.id}>
                        {ec.reference} — {String(ec.libelle || '').replace(/<[^>]*>/g, '').slice(0, 80)} ({String(ec.statut || '').replace(/_/g, ' ')})
                      </option>
                    ))}
                    {editingExemption?.ecart_id && !ecartsDisponibles.some((ec: any) => ec.id === editingExemption.ecart_id) && (
                      <option value={editingExemption.ecart_id}>Écart lié (clôturé ou archivé)</option>
                    )}
                  </select>
                  <p className="field-description">
                    L'exemption porte sur un écart identifié durant la phase de vérification sur site que l'exploitant ne peut corriger dans les délais requis.
                  </p>
                  {ecartSelectionne && (
                    <div className="mt-2 p-3 rounded-lg border border-brand/20 bg-brand-soft/10 text-xs space-y-1">
                      <p className="font-semibold text-foreground">
                        <span className="font-mono mr-1.5">{ecartSelectionne.reference}</span>
                        {String(ecartSelectionne.libelle || '').replace(/<[^>]*>/g, '')}
                      </p>
                      <div className="flex flex-wrap gap-3 text-muted-foreground">
                        <span>Domaine : {ecartSelectionne.domaine || '-'}</span>
                        <span>Niveau : {String(ecartSelectionne.niveau_risque || '-').replace(/_/g, ' ')}</span>
                        {ecartSelectionne.delai_pac && <span>Délai PAC : {formatDate(ecartSelectionne.delai_pac)}</span>}
                        {ecartSelectionne.delai_regularisation && <span>Régularisation : {formatDate(ecartSelectionne.delai_regularisation)}</span>}
                      </div>
                    </div>
                  )}
                </div>

                {/* Contraintes empêchant la correction dans les délais */}
                <div className="form-field">
                  <label className="filter-label">Contraintes justifiant l'exemption *</label>
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-2 border border-border rounded-lg p-3">
                    {CONTRAINTES_EXEMPTION.map(c => (
                      <label key={c.value} className="form-checkbox cursor-pointer text-sm">
                        <input
                          type="checkbox"
                          checked={formData.contraintes.includes(c.value)}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setFormData({ ...formData, contraintes: [...formData.contraintes, c.value] });
                            } else {
                              setFormData({ ...formData, contraintes: formData.contraintes.filter(x => x !== c.value) });
                            }
                          }}
                        />
                        <span>{c.label}</span>
                      </label>
                    ))}
                  </div>
                  <p className="field-description">
                    Pourquoi l'écart ne peut pas être corrigé dans les délais requis (financière, topographique, environnementale, etc.).
                  </p>
                </div>

                <div className="form-field">
                  <label className="filter-label">Description de l'exemption *</label>
                  <textarea aria-label="Décrire la demande d'exemption et sa justification..."
                    className={`form-textarea ${focusClass}`}
                    value={formData.description}
                    onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                    rows={3}
                    placeholder="Décrire la demande d'exemption et sa justification..."
                  />
                </div>

                {/* Domaines concernés */}
                <div className="form-field">
                  <label className="filter-label">Domaines concernés</label>
                  <div className="border border-border rounded-lg p-3 space-y-1 max-h-32 overflow-y-auto">
                    {domainesOptions.map(dom => (
                      <label key={dom.value} className="form-checkbox cursor-pointer text-sm">
                        <input
                          type="checkbox"
                          checked={formData.domaines_concerne.includes(dom.value)}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setFormData({ ...formData, domaines_concerne: [...formData.domaines_concerne, dom.value] });
                            } else {
                              setFormData({ ...formData, domaines_concerne: formData.domaines_concerne.filter(d => d !== dom.value) });
                            }
                          }}
                        />
                        <span>{dom.label}</span>
                      </label>
                    ))}
                  </div>
                  <p className="field-description">Renseignés depuis l'écart, ajustables si nécessaire.</p>
                </div>

                <div className="form-field">
                  <label className="filter-label">Étude de sécurité (PDF)</label>
                  <input aria-label="045/DG/ANACIM/2025"
                    type="file"
                    accept=".pdf"
                    className="block w-full text-small text-muted-foreground file:mr-4 file:py-2 file:px-4 file:rounded-lg file:border-0 file:bg-brand-soft file:text-brand hover:file:bg-brand"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) {
                        // Simuler l'upload
                        const url = URL.createObjectURL(file);
                        setFormData({ ...formData, etude_securite_url: url });
                      }
                    }}
                  />
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div className="form-field">
                    <label className="filter-label">Date début exemption</label>
                    <input aria-label="Date début exemption"
                      type="date"
                      className={`form-input ${focusClass}`}
                      value={formData.date_debut}
                      onChange={(e) => {
                        const newDebut = e.target.value;
                        const newFin = new Date(new Date(newDebut).setMonth(new Date(newDebut).getMonth() + formData.duree_mois)).toISOString().slice(0, 10);
                        setFormData({ ...formData, date_debut: newDebut, date_fin: newFin });
                      }}
                    />
                  </div>
                  <div className="form-field">
                    <label className="filter-label">Durée (mois)</label>
                    <input aria-label="Durée en mois"
                      type="number"
                      min="1"
                      max="36"
                      className={`form-input ${focusClass}`}
                      value={formData.duree_mois}
                      onChange={(e) => {
                        const newDuree = parseInt(e.target.value);
                        const newFin = new Date(new Date(formData.date_debut).setMonth(new Date(formData.date_debut).getMonth() + newDuree)).toISOString().slice(0, 10);
                        setFormData({ ...formData, duree_mois: newDuree, date_fin: newFin });
                      }}
                    />
                  </div>
                </div>

                <div className="form-field">
                  <label className="filter-label">Date fin exemption</label>
                  <input aria-label="Date fin exemption"
                    type="date"
                    className={`form-input ${focusClass} bg-muted/20`}
                    value={formData.date_fin}
                    disabled
                  />
                  <p className="field-description">Calculée automatiquement</p>
                </div>

                <div className="form-field">
                  <label className="filter-label">Décision</label>
                  <div className="flex gap-4">
                    <label className="form-radio cursor-pointer">
                      <input
                        type="radio"
                        name="decision"
                        value="acceptee"
                        checked={formData.decision === 'acceptee'}
                        onChange={() => setFormData({ ...formData, decision: 'acceptee' })}
                      />
                      <span className="text-small">Acceptée</span>
                    </label>
                    <label className="form-radio cursor-pointer">
                      <input
                        type="radio"
                        name="decision"
                        value="refusee"
                        checked={formData.decision === 'refusee'}
                        onChange={() => setFormData({ ...formData, decision: 'refusee' })}
                      />
                      <span className="text-small">Refusée</span>
                    </label>
                  </div>
                </div>

                {formData.decision === 'acceptee' && (
                  <>
                    <div className="grid grid-cols-2 gap-4">
                      <div className="form-field">
                        <label className="filter-label">N° arrêté</label>
                        <input aria-label="Numéro de l'arrêté"
                          className={`form-input ${focusClass}`}
                          value={formData.numero_arrete}
                          onChange={(e) => setFormData({ ...formData, numero_arrete: e.target.value })}
                          placeholder="045/DG/ANACIM/2025"
                        />
                      </div>
                      <div className="form-field">
                        <label className="filter-label">Date arrêté</label>
                        <input aria-label="Date de l'arrêté"
                          type="date"
                          className={`form-input ${focusClass}`}
                          value={formData.date_arrete}
                          onChange={(e) => setFormData({ ...formData, date_arrete: e.target.value })}
                        />
                      </div>
                    </div>

                    {/* Mesures d'atténuation */}
                    <div className="border-t border-border pt-4">
                      <div className="flex items-center justify-between mb-3">
                        <label className="filter-label">Mesures d'atténuation * (minimum {MESURES_ATTENUATION_MIN})</label>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm gap-1"
                          onClick={() => setShowMesureForm(!showMesureForm)}
                        >
                          <Plus className="h-3 w-3" />
                          Ajouter une mesure
                        </button>
                      </div>
                      <p className="field-description mb-2">
                        Obligatoires : au moins {MESURES_ATTENUATION_MIN} mesures complètes. Elles seront intégrées aux checklists de surveillance continue.
                      </p>

                      {showMesureForm && (
                        <div className="p-4 bg-brand-soft rounded-xl mb-3 space-y-3">
                          <input aria-label="Description de la mesure"
                            className={`form-input ${focusClass}`}
                            placeholder="Description de la mesure"
                            value={currentMesure.description || ''}
                            onChange={(e) => setCurrentMesure({ ...currentMesure, description: e.target.value })}
                          />
                          <div className="grid grid-cols-3 gap-3">
                            <input aria-label="Responsable de la mesure"
                              className={`form-input ${focusClass}`}
                              placeholder="Responsable"
                              value={currentMesure.responsable || ''}
                              onChange={(e) => setCurrentMesure({ ...currentMesure, responsable: e.target.value })}
                            />
                            <input aria-label="Date de début de la mesure"
                              type="date"
                              className={`form-input ${focusClass}`}
                              value={currentMesure.date_debut || ''}
                              onChange={(e) => setCurrentMesure({ ...currentMesure, date_debut: e.target.value })}
                            />
                            <input aria-label="Date de fin prévue de la mesure"
                              type="date"
                              className={`form-input ${focusClass}`}
                              value={currentMesure.date_fin_prevue || ''}
                              onChange={(e) => setCurrentMesure({ ...currentMesure, date_fin_prevue: e.target.value })}
                            />
                          </div>
                          <div className="flex items-center gap-3">
                            <label className="form-checkbox cursor-pointer text-sm">
                              <input
                                type="checkbox"
                                checked={currentMesure.declencher_inspection_si_retard || false}
                                onChange={(e) => setCurrentMesure({ ...currentMesure, declencher_inspection_si_retard: e.target.checked })}
                              />
                              <span>Déclencher une surveillance en cas de retard</span>
                            </label>
                          </div>
                          <div className="flex justify-end gap-2">
                            <button className="btn btn-secondary btn-sm" onClick={() => setShowMesureForm(false)}>
                              <XCircle className="h-4 w-4" />
                              Annuler
                            </button>
                            <button className="btn btn-primary btn-sm" onClick={handleAddMesure}>
                              <Plus className="h-4 w-4" />
                              Ajouter
                            </button>
                          </div>
                        </div>
                      )}

                      {mesures.length > 0 && (
                        <div className="space-y-2">
                          {mesures.map(mesure => (
                            <div key={mesure.id} className="flex items-center justify-between p-3 bg-muted/30 rounded-lg">
                              <div className="flex-1">
                                <p className="text-sm font-medium">{mesure.description}</p>
                                <div className="flex gap-3 mt-1 text-xs text-muted-foreground">
                                  <span>Responsable: {mesure.responsable}</span>
                                  <span>Début: {formatDate(mesure.date_debut)}</span>
                                  <span>Fin: {formatDate(mesure.date_fin_prevue)}</span>
                                  {mesure.declencher_inspection_si_retard && (
                                    <span className="text-warning flex items-center gap-1"><Search className="h-3 w-3" /> Inspection auto</span>
                                  )}
                                </div>
                              </div>
                              <button className="action-button hover:text-danger" onClick={() => handleRemoveMesure(mesure.id)}>
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </>
                )}

                <div className="flex justify-end gap-3 pt-4 border-t border-border">
                  <button className="btn btn-secondary" onClick={() => {
                    setSelectedTab('list');
                    setShowForm(false);
                    setEditingExemption(null);
                    resetForm();
                  }}>
                    <XCircle className="h-4 w-4" />
                    Annuler
                  </button>
                  <button className="btn btn-primary" onClick={handleSubmitExemption}>
                    <Save className="h-4 w-4 mr-2" />
                    {editingExemption ? 'Mettre à jour' : 'Enregistrer l\'exemption'}
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="modal-footer">
            <button className="btn btn-secondary" onClick={() => onOpenChange(false)}>
              <X className="h-4 w-4" />
              Fermer
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}

export default ExemptionManager;