// components/modules/surveillance/SurveillanceChecklistSuiviEcarts.tsx
'use client';


import { AerorisqMark } from '@/components/ui/AerorisqMark'
import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  createPortal } from 'react-dom';
import { Card } from '@/components/ui/card';
import {
  Save,
  FileText,
  CheckCircle,
  XCircle,
  AlertCircle,
  PenLine,
  Eye,
  Trash2,
  Edit3,
  Check,
  X,
  ChevronDown,
  AlertTriangle,
  Zap,
  Info,
  Shield,
  Upload,
  BookOpen,
} from 'lucide-react'
import { SignaturePadWithColor } from '@/components/modules/signatures/SignaturePadWithColor';
import { useOptimizedStore } from '@/lib/performance/globalOptimizer';
import { useAppStore } from '@/lib/store';
import { DomaineCode, releveChecklistEcarts, PRIORITE_RISQUE, campEnSuivi, estResultatValide, estItemTermine } from '@/lib/domaines';
import { EquipeNoms } from './EquipeNoms';
import { ExemptionsActivesBanner } from './ExemptionsActivesBanner';
import { estExemptionActive } from '@/lib/exemptions';
import { veillerCoherenceChecklist, veillerQuestionsChecklist } from '@/lib/ia/watchdogEvaluation';
import { nomActeur } from '@/lib/acteurs';
import { uploadPreuveFile } from '@/lib/preuves';
import type { PAOELevel, EvaluationSGS, ModeSaisie } from '@/types/checklist';
import { ChampObservationMixte } from '@/components/modules/checklist/ChampObservationMixte';
import { AutoResizeTextarea } from '@/components/ui/AutoResizeTextarea';
import { IndiceRisqueOaci } from '@/components/ui/IndiceRisqueOaci';
import { isEcartProcessusActif } from '@/lib/processus/isEcartProcessusActif';
import { inspecteurMonitoring } from '@/lib/ia/engines/inspecteurMonitoring';
import { veillerItemSuivi } from '@/lib/ia/watchdogEvaluation';
import { classeBadgeRisque, classeTexteRisque, classeBordureRisque, libelleNiveauRisque, getOACICoherent, getCellColor } from '@/lib/risque';
import { diagnostiquerItemSuivi, proposerCellulePourNiveau } from '@/lib/checklists/reglesEvaluation';
import { GuideEvaluationModal } from './GuideEvaluationModal';
import { AvisIAEvaluation } from './AvisIAEvaluation';
import { ChecklistSurveillanceHeader } from './ChecklistSurveillanceHeader';
import {
  estChecklistSignee,
  resoudreSignataireChecklist,
  signatureAutorisee,
  signaturesChecklist,
  type ContexteSignaturesChecklist,
} from '@/lib/workflow/signaturesChecklists';

const focusClass = "focus:outline-none focus:shadow-[0_0_0_2px_var(--s-accent)] focus:border-transparent transition-all";

// Types
export type ResultatSuivi = 'SA' | 'NS' | 'NV';
export type StatutMesure = 'aucune' | 'prevue' | 'en_cours' | 'realisee';
export type NiveauRisque = 'faible' | 'moyen' | 'eleve' | 'critique';
export type { PAOELevel };

export interface Preuve {
  id: string;
  nom: string;
  url: string;
  dateUpload: string;
}

export interface CritereCriticite {
  valeur: boolean | null;
  justification?: string;
  /** Note manuscrite du commentaire (saisie stylet/mixte). */
  justification_stylus_data?: string;
}

export interface CriticiteEvaluation {
  defenses_existantes: CritereCriticite;
  facteurs_aggravants: CritereCriticite;
  recurrence: CritereCriticite;
  impact_operationnel: CritereCriticite;
  delai_correction: CritereCriticite;
}

export interface EcartEvaluation {
  id: string;
  ecart_id: string;
  reference: string;
  libelle: string;
  domaine?: DomaineCode;
  niveau_risque: NiveauRisque;
  /** Indice de risque OACI (ex. 1A, 2C, 3C) affiché à côté du niveau. */
  cellule_risque_oaci?: string;

  /** Statut de l'écart source (badge « camp » + tri) — revalué à chaque session. */
  statut_ecart?: string;
  retard_inspecteur?: boolean;

  statut_mesure: StatutMesure;
  mesure_description?: string;
  mesure_description_stylus_data?: string;
  mesure_incidence?: string;
  mesure_incidence_stylus_data?: string;
  preuves: Preuve[];

  risque_initial: NiveauRisque;
  risque_residuel?: NiveauRisque;
  /** Indice OACI du risque résiduel (proposé au choix du niveau, ajustable). */
  cellule_risque_residuelle?: string;
  niveau_maturite?: PAOELevel;
  niveau_maturite_residuel?: PAOELevel;
  criticite: CriticiteEvaluation;

  commentaire?: string;
  /** Note manuscrite (PNG dataURL) — saisie stylet, jamais transcrite auto. */
  commentaire_stylus_data?: string;
  conclusion?: ResultatSuivi;
  // R2 — auteur de la conclusion (brouillon observateur jusqu'à reprise).
  modified_by?: string;

  ordre: number;
  isExpanded: boolean;
}

export const RESULTAT_LABELS = {
  SA: { label: 'Satisfaisant', variant: 'success', icon: CheckCircle, color: 'bg-success/20 text-success-800 border-success', short: 'SA' },
  NS: { label: 'Non satisfaisant', variant: 'danger', icon: XCircle, color: 'bg-danger/20 text-danger-800 border-danger', short: 'NS' },
  NV: { label: 'À vérifier', variant: 'warning', icon: AlertCircle, color: 'bg-warning/20 text-warning-800 border-warning', short: 'NV' },
};

const RISQUE_CONFIG = {
  critique: { label: libelleNiveauRisque('critique'), color: classeTexteRisque('critique'), badge: classeBadgeRisque('critique'), gradient: 'from-danger/10 to-transparent', border: classeBordureRisque('critique'), icon: AlertTriangle, bg: 'bg-danger/5' },
  eleve: { label: libelleNiveauRisque('eleve'), color: classeTexteRisque('eleve'), badge: classeBadgeRisque('eleve'), gradient: 'from-warning/10 to-transparent', border: classeBordureRisque('eleve'), icon: AlertTriangle, bg: 'bg-eleve/5' },
  moyen: { label: libelleNiveauRisque('moyen'), color: classeTexteRisque('moyen'), badge: classeBadgeRisque('moyen'), gradient: 'from-warning/10 to-transparent', border: classeBordureRisque('moyen'), icon: Shield, bg: 'bg-moyen/5' },
  faible: { label: libelleNiveauRisque('faible'), color: classeTexteRisque('faible'), badge: classeBadgeRisque('faible'), gradient: 'from-success/10 to-transparent', border: classeBordureRisque('faible'), icon: Shield, bg: 'bg-success/5' },
};

const MATURITE_CONFIG: Record<PAOELevel, { label: string; color: string; badge: string; gradient: string; border: string; icon: React.ComponentType<{ className?: string }>; bg: string }> = {
  absent: { label: 'N1', color: 'text-danger', badge: 'badge danger', gradient: 'from-danger/10 to-transparent', border: 'border-l-danger', icon: AlertTriangle, bg: 'bg-danger/5' },
  present: { label: 'N2', color: 'text-warning', badge: 'badge warning', gradient: 'from-warning/10 to-transparent', border: 'border-l-warning', icon: AlertTriangle, bg: 'bg-warning/5' },
  approprie: { label: 'N3', color: 'text-warning', badge: 'bg-warning-soft text-warning', gradient: 'from-warning/10 to-transparent', border: 'border-l-warning', icon: Shield, bg: 'bg-warning-soft/50' },
  operationnel: { label: 'N4', color: 'text-success', badge: 'badge success', gradient: 'from-success/10 to-transparent', border: 'border-l-success', icon: Shield, bg: 'bg-success/5' },
  efficace: { label: 'N5', color: 'text-success', badge: 'bg-success-soft text-success', gradient: 'from-success/10 to-transparent', border: 'border-l-success', icon: Shield, bg: 'bg-success-soft/50' },
};

function getCoherence(initial: NiveauRisque, residuel?: NiveauRisque): { badge: string; label: string; message: string; requireJustification: boolean } {
  if (!residuel) return { badge: 'badge neutral', label: 'Non évalué', message: '', requireJustification: false };
  const levels = ['faible', 'moyen', 'eleve', 'critique'];
  const diff = levels.indexOf(residuel) - levels.indexOf(initial);
  if (diff <= 0) {
    if (diff === 0) return { badge: 'badge success', label: 'Stable ✓', message: 'Le niveau de risque n\'a pas évolué', requireJustification: false };
    if (diff === -1) return { badge: 'badge success', label: 'Amélioration ✓', message: `Risque passé de ${RISQUE_CONFIG[initial].label} à ${RISQUE_CONFIG[residuel].label}`, requireJustification: false };
    return { badge: 'badge warning', label: 'Amélioration marquée ⚠', message: `Baisse de ${Math.abs(diff)} niveau(x) — vérifier la cohérence`, requireJustification: true };
  }
  return { badge: 'badge danger', label: 'Aggravation 🔴', message: `Le risque a augmenté — justifiez impérativement`, requireJustification: true };
}

const MATURITE_ORDER: PAOELevel[] = ['absent', 'present', 'approprie', 'operationnel', 'efficace'];

function getMaturiteCoherence(initial?: PAOELevel, residuel?: PAOELevel): { badge: string; label: string; message: string; requireJustification: boolean } {
  if (!initial || !residuel) return { badge: 'badge neutral', label: 'Non évalué', message: '', requireJustification: false };
  const diff = MATURITE_ORDER.indexOf(residuel) - MATURITE_ORDER.indexOf(initial);
  if (diff >= 0) {
    if (diff === 0) return { badge: 'badge success', label: 'Stable ✓', message: 'Le niveau de maturité n\'a pas évolué', requireJustification: false };
    if (diff === 1) return { badge: 'badge success', label: 'Progression ✓', message: `Maturité passée de ${MATURITE_CONFIG[initial].label} à ${MATURITE_CONFIG[residuel].label}`, requireJustification: false };
    return { badge: 'badge warning', label: 'Progression marquée ⚠', message: `Hausse de ${diff} niveau(x) — vérifier la cohérence`, requireJustification: true };
  }
  return { badge: 'badge danger', label: 'Régression 🔴', message: `La maturité a baissé — justifiez impérativement`, requireJustification: true };
}

const NIVEAU_RISQUE_TO_MATURITE: Record<string, PAOELevel> = { critique: 'absent', eleve: 'present', moyen: 'approprie', faible: 'operationnel' };

function getNiveauMaturiteForEcartInline(ec: any, sgsEval?: EvaluationSGS | null): PAOELevel | undefined {
  if (ec.domaine !== 'SGS') return undefined;
  if (sgsEval?.composantes) {
    const m = ec.ref_reglementaire?.match(/Composante\s+(\d)/i);
    if (m) {
      const comp = sgsEval.composantes.find(c => c.id === parseInt(m[1]) as 1|2|3|4|5);
      if (comp) return comp.niveauGlobal;
    }
    for (const comp of sgsEval.composantes) {
      if (ec.ref_reglementaire?.includes(comp.label)) return comp.niveauGlobal;
    }
  }
  return NIVEAU_RISQUE_TO_MATURITE[ec.niveau_risque] || 'present';
}

function ConfidenceIndicator({ confiance }: { confiance: number }) {
  let color = 'bg-gray-200';
  if (confiance >= 85) color = 'bg-success';
  else if (confiance >= 70) color = 'bg-brand';
  else if (confiance >= 50) color = 'bg-warning';
  else if (confiance >= 30) color = 'bg-warning/30';
  else color = 'bg-danger';
  return (
    <div className="flex items-center gap-1" title={`Confiance: ${confiance}%`}>
      <div className="w-12 h-1.5 bg-gray-200 rounded-full overflow-hidden">
        <div className={`progress-fill ${color}`} style={{ '--pf': confiance } as React.CSSProperties} />
      </div>
      <span className="text-[11px] text-muted-foreground">{confiance}%</span>
    </div>
  );
}

function SuggestionInfoButton({ justification, confiance }: { justification: string; confiance: number }) {
  const [showPopup, setShowPopup] = useState(false);
  const popupRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (popupRef.current && !popupRef.current.contains(e.target as Node)) setShowPopup(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);
  return (
    <div className="relative inline-block" ref={popupRef}>
      <button type="button" onClick={() => setShowPopup(!showPopup)} className="btn btn-sm btn-ghost p-0 h-5 w-5 text-brand" aria-label="Pourquoi cette suggestion ?" title="Pourquoi cette suggestion ?">
        <Info className="w-3 h-3" />
      </button>
      {showPopup && (
        <div className="absolute bottom-full left-0 mb-2 z-50 w-72 bg-background border border-border rounded-lg shadow-lg p-3">
          <div className="flex items-center gap-2 mb-2">
            <AerorisqMark className="w-4 h-4 text-brand" />
            <span className="text-xs font-semibold">Pourquoi cette suggestion ?</span>
          </div>
          <p className="text-xs text-muted-foreground mb-2">{justification}</p>
          <div className="text-[11px] text-muted-foreground pt-1 border-t border-border">Confiance: {confiance}%</div>
        </div>
      )}
    </div>
  );
}

const CRITERES_CRITICITE = [
  { key: 'defenses_existantes' as const, label: 'Défenses existantes', question: 'Des mesures compensatoires sont-elles en place ?' },
  { key: 'facteurs_aggravants' as const, label: 'Facteurs aggravants', question: 'Des éléments aggravent-ils la situation ?' },
  { key: 'recurrence' as const, label: 'Récurrence', question: 'Cet écart est-il récurrent ?' },
  { key: 'impact_operationnel' as const, label: 'Impact opérationnel', question: 'L\'écart impacte-t-il les opérations ?' },
  { key: 'delai_correction' as const, label: 'Délai de correction', question: 'Le délai de correction est-il dépassé ou urgent ?' },
];

// ─── PreuveModal ──────────────────────────────────────────────────────────────

function PreuveModal({ isOpen, onClose, itemRef, preuves, onAdd, onRemove, uploadFile }: {
  isOpen: boolean; onClose: () => void; itemRef: string;
  preuves: Preuve[]; onAdd: (p: Preuve) => void; onRemove: (id: string) => void;
  uploadFile?: (file: File) => Promise<string>;
}) {
  const [nom, setNom] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [envoiEnCours, setEnvoiEnCours] = useState(false);
  if (!isOpen) return null;

  const handleAdd = async () => {
    if (!file || envoiEnCours) return;
    setEnvoiEnCours(true);
    try {
      const url = uploadFile ? await uploadFile(file) : URL.createObjectURL(file);
      onAdd({ id: `pf-${Date.now()}`, nom: nom.trim() || file.name, url, dateUpload: new Date().toISOString() });
      setNom(''); setFile(null);
    } catch (err) {
      console.error('[PreuveModal] Upload échoué:', err);
    } finally {
      setEnvoiEnCours(false);
    }
  };

  return createPortal(
    <div className="modal-overlay" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Fenêtre de dialogue" className="modal-content max-w-lg" onClick={e => e.stopPropagation()}>
        <div className="border-t-4 border-t-brand rounded-2xl overflow-hidden">
          <div className="modal-header">
            <div className="modal-title flex items-center gap-2">
              <FileText className="w-4 h-4 text-brand" />
              Preuves — <span className="font-mono font-bold text-brand">{itemRef}</span>
            </div>
            <button aria-label="Fermer" className="modal-close" onClick={onClose}><X className="w-4 h-4" /></button>
          </div>
          <div className="modal-body p-4 space-y-3">
            {preuves.length > 0 && (
              <div className="mb-3">
                <p className="text-[12px] font-semibold text-muted-foreground mb-1.5">{preuves.length} preuve(s)</p>
                <div className="space-y-1.5 max-h-48 overflow-y-auto">
                  {preuves.map(p => (
                    <div key={p.id} className="flex items-center gap-2 p-2 bg-gray-50 rounded-lg border border-border">
                      <div className="w-7 h-7 rounded bg-brand flex items-center justify-center flex-shrink-0">
                        <FileText className="w-3.5 h-3.5 text-white" />
                      </div>
                      <p className="flex-1 text-[12px] font-medium truncate">{p.nom}</p>
                      <button onClick={() => window.open(p.url, '_blank')} className="btn btn-sm px-1.5 py-1 btn-ghost"><Eye className="w-3 h-3" /></button>
                      <button onClick={() => onRemove(p.id)} className="btn btn-sm px-1.5 py-1 btn-ghost text-danger"><Trash2 className="w-3 h-3" /></button>
                    </div>
                  ))}
                </div>
              </div>
            )}
            <div className="border border-border rounded-lg p-3 bg-gray-50 space-y-2">
              <p className="text-[12px] font-semibold flex items-center gap-1"><Upload className="w-3.5 h-3.5 text-brand" /> Ajouter une preuve</p>
              <input aria-label="Nom de la preuve…" type="text" value={nom} onChange={e => setNom(e.target.value)} placeholder="Nom de la preuve…" className="form-input w-full text-xs" />
              <input aria-label="Importer un fichier de preuve" type="file" accept=".pdf,.jpg,.jpeg,.png" onChange={e => { const f = e.target.files?.[0] || null; setFile(f); if (f && !nom) setNom(f.name); }} className="form-input w-full text-xs" />
              <button type="button" onClick={handleAdd} disabled={!file || envoiEnCours}
                className={`btn btn-sm w-full gap-1.5 ${(!file || envoiEnCours) ? 'opacity-50 cursor-not-allowed' : 'btn-primary'}`}>
                <Upload className="w-3 h-3" /> {envoiEnCours ? 'Envoi…' : 'Ajouter'}
              </button>
            </div>
          </div>
          <div className="modal-footer">
            <button className="btn btn-sm btn-primary px-4" onClick={onClose}>Fermer</button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}

export function EcartEvaluationCard({
  item,
  readOnly,
  onUpdate,
  onAddFile,
  onDeleteFile,
  uploadPreuve,
  modeSaisie = 'clavier',
}: {
  item: EcartEvaluation;
  readOnly: boolean;
  onUpdate: (item: EcartEvaluation) => void;
  onAddFile: (itemId: string, file: Preuve) => void;
  onDeleteFile: (itemId: string, fileId: string) => void;
  uploadPreuve?: (file: File) => Promise<string>;
  /** Mode de saisie des observations — piloté depuis la page checklist. */
  modeSaisie?: ModeSaisie;
}) {
  const [preuveOpen, setPreuveOpen] = useState(false);
  // R2 — brouillon observateur : visible, à reprendre par un signataire.
  const utilisateursCard = useOptimizedStore(s => s.utilisateurs);
  const fichesCard = useOptimizedStore(s => s.inspecteurs);
  const estBrouillon = !!item.conclusion && !estResultatValide(item, fichesCard, utilisateursCard);
  const isSGS = item.domaine === 'SGS';
  const risqueConfig = isSGS && item.niveau_maturite ? MATURITE_CONFIG[item.niveau_maturite] : RISQUE_CONFIG[item.niveau_risque];
  const RisqueIcon = risqueConfig.icon;
  const coherence = isSGS
    ? getMaturiteCoherence(item.niveau_maturite, item.niveau_maturite_residuel)
    : getCoherence(item.risque_initial, item.risque_residuel);
  const aUneMesure = item.statut_mesure !== 'aucune';
  const diagnosticSuivi = diagnostiquerItemSuivi(item);
  const criticitePourPrompt = Object.fromEntries(
    Object.entries(item.criticite || {}).map(([cle, valeur]) => [
      cle,
      { valeur: valeur?.valeur, justification: valeur?.justification },
    ]),
  );
  const promptIAEvaluationSuivi = `Checklist Suivi des écarts. Écart : ${item.reference} — ${item.libelle}. Domaine : ${item.domaine || 'non précisé'}. Niveau initial : ${item.risque_initial} (${item.cellule_risque_oaci || '—'}). Mesure de réduction : ${item.statut_mesure}. Conclusion saisie : ${item.conclusion || 'aucune'}. Preuves : ${(item.preuves || []).map(p => p.nom).join(', ') || 'aucune'}. Observation : ${item.commentaire || 'vide'}. Critères de criticité : ${JSON.stringify(criticitePourPrompt)}. Risque résiduel saisi : ${item.risque_residuel || 'non renseigné'} (${item.cellule_risque_residuelle || '—'}). Vérifie la cohérence de l'évaluation et donne ton avis.`;
  const choisirRisqueResiduel = (niveau: NiveauRisque) => {
    if (readOnly) return;
    const suivant = item.risque_residuel === niveau ? undefined : niveau;
    let cellule = suivant ? item.cellule_risque_residuelle : undefined;
    if (suivant) {
      const coherent = !!cellule && /^[1-5][A-E]$/.test(cellule)
        && getOACICoherent({ niveau_risque: suivant, cellule_risque_oaci: cellule }).coherent;
      if (!coherent) cellule = proposerCellulePourNiveau(suivant) || undefined;
    }
    onUpdate({ ...item, risque_residuel: suivant, cellule_risque_residuelle: cellule });
  };
  const statutMesureBtns = [
    { s: 'prevue' as StatutMesure, label: 'Prévue', cls: 'bg-brand-soft text-brand border-border' },
    { s: 'en_cours' as StatutMesure, label: 'En cours', cls: 'bg-warning-soft text-warning border-warning/20' },
    { s: 'realisee' as StatutMesure, label: 'Réalisée', cls: 'bg-success-soft text-success border-success/20' },
  ];

  const handleCritereToggle = (critereKey: keyof CriticiteEvaluation, value: boolean) => {
    const current = item.criticite[critereKey];
    const updated = current.valeur === value
      ? { valeur: null, justification: undefined, justification_stylus_data: undefined }
      : { valeur: value, justification: current.justification, justification_stylus_data: current.justification_stylus_data };
    onUpdate({ ...item, criticite: { ...item.criticite, [critereKey]: updated } });
  };

  const handleCritereJustification = (critereKey: keyof CriticiteEvaluation, justification: string, stylusData?: string) => {
    onUpdate({
      ...item,
      criticite: {
        ...item.criticite,
        [critereKey]: {
          ...item.criticite[critereKey],
          justification,
          justification_stylus_data: stylusData || undefined,
        },
      },
    });
  };

  const coherenceIndiceInitial = getOACICoherent({
    domaine: item.domaine,
    niveau_risque: item.risque_initial,
    cellule_risque_oaci: item.cellule_risque_oaci,
  });
  const indiceInitial = isSGS
    ? (item.niveau_maturite ? MATURITE_CONFIG[item.niveau_maturite]?.label || '—' : '—')
    : (coherenceIndiceInitial.cellule || item.cellule_risque_oaci || '—');
  const indiceResiduel = isSGS
    ? (item.niveau_maturite_residuel ? MATURITE_CONFIG[item.niveau_maturite_residuel]?.label || '—' : '—')
    : (item.risque_residuel
        ? (/^[1-5][A-E]$/.test(item.cellule_risque_residuelle || '')
            ? item.cellule_risque_residuelle
            : proposerCellulePourNiveau(item.risque_residuel) || '—')
        : '—');
  const aEvolutionIndice = item.risque_residuel || item.niveau_maturite_residuel;

  return (
    <div id={`suivi-item-${item.id}`} className={`card border-border mb-3 overflow-hidden ${risqueConfig.border} border-l-4`}>
      {/* Header */}
      <div className="flex items-center justify-between gap-3 px-3 py-2 bg-gradient-to-r from-muted/25 to-transparent">
        <div className="flex items-center gap-2 flex-wrap min-w-0">
          <span className="inline-flex items-center justify-center min-w-[2rem] h-6 px-1.5 rounded-md text-[11px] font-bold bg-brand text-brand-foreground">{item.domaine || 'SGS'}</span>
          <span className="code-oaci-badge text-[12px]">{item.reference}</span>
          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium ${risqueConfig.badge}`}>
            <RisqueIcon className="w-3 h-3" />
            {risqueConfig.label}
          </span>
          <span
            className={`ck-index-progress ${aEvolutionIndice ? '' : 'pending'}`}
            title={isSGS
              ? `Maturité : ${indiceInitial} → ${indiceResiduel}`
              : `Indice de risque OACI : ${indiceInitial} → ${indiceResiduel} (risque résiduel)`}
          >
            <span className="initial">{indiceInitial}</span>
            <span className="arrow" aria-hidden="true">→</span>
            <span className="residual">{indiceResiduel}</span>
          </span>
          {(() => {
            const camp = campEnSuivi({ statut: item.statut_ecart, retard_inspecteur: item.retard_inspecteur })
            // La mention « En retard » n'est pas pertinente dans la checklist :
            // on n'affiche que l'attente d'action de l'inspecteur.
            if (camp !== 'inspecteur') return null
            return (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border bg-danger-soft text-danger border-danger/20">
                Attente inspecteur
              </span>
            )
          })()}
        </div>
        <div className="flex items-center gap-2 flex-shrink-0">
          {estBrouillon && (
            <span className="inline-flex items-center px-2 py-1 rounded-full text-[11px] font-semibold bg-warning-soft text-warning"
              title={`Brouillon de ${nomActeur(item.modified_by, [...utilisateursCard, ...fichesCard])} — à reprendre par un titulaire ou principal`}>
              Brouillon
            </span>
          )}
          <span className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-[11px] font-medium ${item.conclusion ? 'bg-muted text-foreground border border-border' : 'bg-gray-100 text-gray-500'}`}>
            {item.conclusion ? RESULTAT_LABELS[item.conclusion].short : 'NV'}
          </span>
        </div>
      </div>

      {/* Libellé */}
      <div className="px-3 py-1.5 text-[13px] text-foreground border-b border-border">
        {item.libelle}
      </div>

      {/* Row 1: Mesure de réduction des risques */}
      <div className="bg-muted/20 px-3 py-1.5 border-b border-border">
        <div className="flex items-center gap-3">
          <span className="ck-section-label text-[12px] font-semibold text-foreground whitespace-nowrap">Mesure de réduction des risques :</span>
          {!readOnly ? (
            <div className="flex gap-1">
              <button type="button" onClick={() => onUpdate({ ...item, statut_mesure: 'prevue' })}
                className={`inline-flex items-center justify-center px-2.5 py-0.5 rounded text-[11px] font-bold border transition-all ${aUneMesure ? 'bg-success-soft text-success border-success/40' : 'bg-gray-100 text-gray-500 border-gray-200 hover:bg-gray-200'}`}>Oui</button>
              <button type="button" onClick={() => { onUpdate({ ...item, statut_mesure: 'aucune', risque_residuel: undefined, mesure_description: undefined, mesure_description_stylus_data: undefined, mesure_incidence: undefined, mesure_incidence_stylus_data: undefined, preuves: [], commentaire: undefined, commentaire_stylus_data: undefined }); }}
                className={`inline-flex items-center justify-center px-2.5 py-0.5 rounded text-[11px] font-bold border transition-all ${!aUneMesure ? 'bg-gray-400 text-white border-gray-400' : 'bg-gray-100 text-gray-500 border-gray-200 hover:bg-gray-200'}`}>Non</button>
            </div>
          ) : (
            <span className={`inline-flex items-center justify-center px-2.5 py-0.5 rounded text-[11px] font-bold border ${aUneMesure ? 'bg-success-soft text-success border-success/40' : 'bg-muted text-muted-foreground border-border'}`}>
              {aUneMesure ? 'Oui' : 'Non'}
            </span>
          )}
        </div>
        {aUneMesure && (
          <div className="mt-2 border border-border rounded-lg overflow-hidden">
            <table className="w-full" style={{ tableLayout: 'fixed' }}>
              <thead>
                <tr className="bg-muted/30 border-b border-border">
                  <th scope="col" className="p-1.5 text-left text-[11px] font-bold text-foreground border-r border-border w-[15%]">Mesure prévue ou mise en œuvre</th>
                  <th scope="col" className="p-1.5 text-left text-[11px] font-bold text-foreground border-r border-border w-[30%]">Description</th>
                  <th scope="col" className="p-1.5 text-left text-[11px] font-bold text-foreground border-r border-border w-[20%]">Incidence sur l'écart</th>
                  <th scope="col" className="p-1.5 text-left text-[11px] font-bold text-foreground border-r border-border w-[15%]">Preuves</th>
                  <th scope="col" className="p-1.5 text-left text-[11px] font-bold text-foreground w-[20%]">Observations</th>
                </tr>
              </thead>
              <tbody>
                <tr className="border-b border-border">
                  <td className="p-1 border-r border-border align-top">
                    <div className="flex flex-col gap-1">
                      {statutMesureBtns.map(({ s, label, cls }) => (
                        <button key={s} type="button" onClick={() => onUpdate({ ...item, statut_mesure: s })} disabled={readOnly}
                          className={`text-[11px] px-1.5 py-0.5 rounded border text-left transition-all ${item.statut_mesure === s ? cls : 'bg-white text-gray-500 border-gray-200 hover:bg-gray-50'}`}>
                          {label}
                        </button>
                      ))}
                    </div>
                  </td>
                  <td className="p-1 border-r border-border align-top">
                    <ChampObservationMixte
                      texte={item.mesure_description || ''}
                      stylusData={item.mesure_description_stylus_data}
                      onChange={(mesure_description, mesure_description_stylus_data) => onUpdate({ ...item, mesure_description, mesure_description_stylus_data })}
                      mode={modeSaisie}
                      readOnly={readOnly}
                      placeholder="Décrivez la mesure..."
                      transcriptionLabel={`Mesure ${item.reference || ''}`.trim()}
                      rows={2}
                      textClassName="form-textarea w-full text-[13px]"
                      stylusHeight={48}
                    />
                  </td>
                  <td className="p-1 border-r border-border align-top">
                    <ChampObservationMixte
                      texte={item.mesure_incidence || ''}
                      stylusData={item.mesure_incidence_stylus_data}
                      onChange={(mesure_incidence, mesure_incidence_stylus_data) => onUpdate({ ...item, mesure_incidence, mesure_incidence_stylus_data })}
                      mode={modeSaisie}
                      readOnly={readOnly}
                      placeholder="Impact de la mesure..."
                      transcriptionLabel={`Incidence ${item.reference || ''}`.trim()}
                      rows={2}
                      textClassName="form-textarea w-full text-[13px]"
                      stylusHeight={48}
                    />
                  </td>
                  <td className="p-1.5 text-center border-r border-border w-32 min-w-[7rem] max-w-[9rem] align-middle">
                    <button type="button" onClick={() => setPreuveOpen(true)}
                      className="inline-flex flex-col items-center gap-0.5 px-2 py-1 rounded text-muted-foreground hover:text-brand hover:bg-brand/5 w-full justify-center">
                      <FileText className="w-3.5 h-3.5" />
                      {item.preuves.length > 0 ? (
                        <div className="flex flex-col items-center gap-0.5 w-full">
                          <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-brand/10 text-[11px] font-bold text-brand">{item.preuves.length}</span>
                          {item.preuves.slice(0, 2).map(p => (
                            <span key={p.id} className="text-[11px] text-brand truncate max-w-[90px] text-center">{p.nom}</span>
                          ))}
                          {item.preuves.length > 2 && <span className="text-[11px] text-muted-foreground">+{item.preuves.length - 2}</span>}
                        </div>
                      ) : (
                        <span className="text-[11px] text-gray-400">Ajouter</span>
                      )}
                    </button>
                  </td>
                  <td className="p-1 align-top">
                    <ChampObservationMixte
                      texte={item.commentaire || ''}
                      stylusData={item.commentaire_stylus_data}
                      onChange={(commentaire, commentaire_stylus_data) => onUpdate({ ...item, commentaire, commentaire_stylus_data })}
                      mode={modeSaisie}
                      readOnly={readOnly}
                      placeholder="Observations terrain..."
                      transcriptionLabel={`Suivi ecart ${item.reference || ''}`.trim()}
                    />
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Row 2: Évolution de la criticité */}
      <div className="bg-muted/20 px-3 py-1.5 border-b border-border">
        <p className="ck-section-label text-[12px] font-semibold text-foreground mb-1.5">Évolution de la criticité</p>
        <div className="border border-border rounded-lg overflow-hidden">
          <div className="grid grid-cols-5">
            {CRITERES_CRITICITE.map(({ key, label, question }) => {
              const critere = item.criticite[key] || { valeur: null };
              return (
                <div key={key} className="ck-criterion-cell p-1.5 border-r border-border last:border-r-0 border-b border-border">
                  <div className="ck-criterion-row flex items-center justify-between gap-1.5 mb-1">
                    <span className="ck-criterion-label text-[11px] font-bold text-foreground leading-tight" title={question}>{label}</span>
                    {!readOnly ? (
                      <div className="flex gap-0.5 flex-shrink-0">
                        <button type="button" onClick={() => handleCritereToggle(key, true)} aria-pressed={critere.valeur === true}
                          className={`ck-criterion-toggle inline-flex items-center justify-center px-1.5 py-0.5 rounded text-[11px] font-bold border transition-all ${critere.valeur === true ? 'bg-success-soft text-success border-success/40' : 'bg-muted/50 text-muted-foreground border-border hover:bg-muted'}`}>Oui</button>
                        <button type="button" onClick={() => handleCritereToggle(key, false)} aria-pressed={critere.valeur === false}
                          className={`ck-criterion-toggle inline-flex items-center justify-center px-1.5 py-0.5 rounded text-[11px] font-bold border transition-all ${critere.valeur === false ? 'bg-danger-soft text-danger border-danger/40' : 'bg-muted/50 text-muted-foreground border-border hover:bg-muted'}`}>Non</button>
                      </div>
                    ) : (
                      <span className={`ck-criterion-toggle inline-flex items-center justify-center px-1.5 py-0.5 rounded text-[11px] font-bold border flex-shrink-0 ${critere.valeur === true ? 'bg-success-soft text-success border-success/40' : critere.valeur === false ? 'bg-danger-soft text-danger border-danger/40' : 'bg-muted/50 text-muted-foreground border-border'}`}>
                        {critere.valeur === true ? 'Oui' : critere.valeur === false ? 'Non' : '—'}
                      </span>
                    )}
                  </div>
                  {critere.valeur === true && (
                    <ChampObservationMixte
                      texte={critere.justification || ''}
                      stylusData={critere.justification_stylus_data}
                      onChange={(justification, justification_stylus_data) => handleCritereJustification(key, justification, justification_stylus_data)}
                      mode={modeSaisie}
                      readOnly={readOnly}
                      placeholder="Commentaire..."
                      transcriptionLabel={`Criticité ${item.reference || ''} — ${label}`.trim()}
                      rows={2}
                      textClassName="form-textarea w-full text-[11px]"
                      stylusHeight={44}
                    />
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Row 3: Risque résiduel / Maturité résiduelle + Conclusion */}
      <div className="px-3 py-1.5">
        <div className="flex items-center gap-3 flex-wrap">
          <span className="text-[12px] font-semibold text-muted-foreground whitespace-nowrap">
            {isSGS ? 'Maturité initiale' : 'Risque initial'} :
          </span>
          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium ${risqueConfig.badge}`}>
            <RisqueIcon className="w-3 h-3" />
            {risqueConfig.label}
          </span>
          {!isSGS && (
            <IndiceRisqueOaci cellule={item.cellule_risque_oaci} niveau={item.risque_initial} />
          )}
          <span className="text-brand/80 text-[13px]">→</span>
          <span className="text-[12px] font-semibold text-muted-foreground whitespace-nowrap">
            {isSGS ? 'Maturité résiduelle' : 'Risque résiduel'} :
          </span>
          {!readOnly ? (
            <div className="flex gap-1 flex-wrap">
              {isSGS ? (
                (Object.entries(MATURITE_CONFIG) as [PAOELevel, typeof MATURITE_CONFIG[PAOELevel]][]).map(([niveau, config]) => (
                  <button key={niveau} type="button" onClick={() => onUpdate({ ...item, niveau_maturite_residuel: item.niveau_maturite_residuel === niveau ? undefined : niveau })}
                    className={`text-[11px] px-2 py-0.5 rounded font-medium border transition-all ${item.niveau_maturite_residuel === niveau ? `${config.bg} ${config.color} border-current` : 'bg-white text-gray-500 border-gray-200 hover:bg-gray-50'}`}>
                    {config.label}
                  </button>
                ))
              ) : (
                (Object.entries(RISQUE_CONFIG) as [NiveauRisque, typeof RISQUE_CONFIG[NiveauRisque]][]).map(([niveau, config]) => (
                  <button key={niveau} type="button" onClick={() => choisirRisqueResiduel(niveau)}
                    className={`text-[11px] px-2 py-0.5 rounded font-medium border transition-all ${item.risque_residuel === niveau ? `${config.bg} ${config.color} border-current` : 'bg-white text-gray-500 border-gray-200 hover:bg-gray-50'}`}>
                    {config.label}
                  </button>
                ))
              )}
            </div>
          ) : (
            <span className={`text-[13px] font-bold ${isSGS ? (item.niveau_maturite_residuel ? MATURITE_CONFIG[item.niveau_maturite_residuel].color : 'text-gray-400') : (item.risque_residuel ? RISQUE_CONFIG[item.risque_residuel].color : 'text-gray-400')}`}>
              {isSGS
                ? (item.niveau_maturite_residuel ? MATURITE_CONFIG[item.niveau_maturite_residuel].label : 'Non défini')
                : (item.risque_residuel ? RISQUE_CONFIG[item.risque_residuel].label : 'Non défini')}
            </span>
          )}
          {isSGS ? (item.niveau_maturite_residuel && (
            <span className={`inline-flex items-center px-1.5 py-0.5 rounded-full text-[11px] font-medium border ${coherence.badge}`}>{coherence.label}</span>
          )) : (item.risque_residuel && (
            <span className={`inline-flex items-center px-1.5 py-0.5 rounded-full text-[11px] font-medium border ${coherence.badge}`}>{coherence.label}</span>
          ))}
          {!isSGS && item.risque_residuel && (
            <span className="inline-flex items-center gap-1">
              <span className="text-[11px] text-muted-foreground">Indice OACI :</span>
              {!readOnly ? (
                <input
                  aria-label="Indice OACI du risque résiduel (ajustable)"
                  type="text"
                  maxLength={2}
                  value={item.cellule_risque_residuelle || ''}
                  placeholder={proposerCellulePourNiveau(item.risque_residuel) || '—'}
                  onChange={e => {
                    const code = e.target.value.toUpperCase().replace(/[^1-5A-E]/g, '').slice(0, 2);
                    onUpdate({ ...item, cellule_risque_residuelle: code || undefined });
                  }}
                  className={`w-12 text-center text-[11px] font-bold rounded border px-1 py-0.5 ${/^[1-5][A-E]$/.test(item.cellule_risque_residuelle || '') ? getCellColor(item.cellule_risque_residuelle!) : 'bg-gray-100 text-muted-foreground border-gray-200'}`}
                />
              ) : (
                <IndiceRisqueOaci
                  cellule={item.cellule_risque_residuelle || proposerCellulePourNiveau(item.risque_residuel)}
                  niveau={item.risque_residuel}
                />
              )}
            </span>
          )}
          <span className="text-brand/80 text-[13px]">|</span>
          <span className="text-[12px] font-semibold text-muted-foreground whitespace-nowrap">Conclusion :</span>
          <div className="checklist-etat checklist-etat-3 !gap-1">
            {(['SA', 'NS', 'NV'] as ResultatSuivi[]).map((resultat) => {
              const config = RESULTAT_LABELS[resultat];
              const Icon = config.icon;
              return (
                <button key={resultat} type="button" onClick={() => onUpdate({ ...item, conclusion: item.conclusion === resultat ? undefined : resultat })}
                  className={`checklist-etat-btn ${item.conclusion === resultat ? `active-${resultat.toLowerCase()}` : ''}`} disabled={readOnly}>
                  <Icon className="w-3 h-3" /><span>{config.short}</span>
                </button>
              );
            })}
          </div>
        </div>
        {(isSGS ? item.niveau_maturite_residuel : item.risque_residuel) && (
          <p className="text-[11px] text-muted-foreground mt-1">{coherence.message}</p>
        )}
        {!readOnly && (
          <div className="mt-2">
            <AvisIAEvaluation prompt={promptIAEvaluationSuivi} />
          </div>
        )}
      </div>

      <PreuveModal isOpen={preuveOpen} onClose={() => setPreuveOpen(false)} itemRef={item.reference}
        preuves={item.preuves}
        uploadFile={uploadPreuve}
        onAdd={p => onAddFile(item.id, p)}
        onRemove={id => onDeleteFile(item.id, id)} />
    </div>
  );
}

function SuggestionsBanner({
  suggestions,
  onAcceptAll,
  onIgnore,
}: {
  suggestions: { itemId: string; itemNumero: string; justification: string; confiance: number }[];
  onAcceptAll: () => void;
  onIgnore: () => void;
}) {
  const [expanded, setExpanded] = useState(true);
  const [accepted, setAccepted] = useState<string[]>([]);
  if (suggestions.length === 0) return null;
  const remainingSuggestions = suggestions.filter(s => !accepted.includes(s.itemId));
  if (remainingSuggestions.length === 0) return null;
  return (
    <Card variant="role" className="bg-muted/20 mb-4">
      <button className="w-full flex items-center justify-between p-4" onClick={() => setExpanded(!expanded)}>
        <div className="flex items-center gap-2">
          <AerorisqMark className="w-5 h-5 text-brand" />
          <span className="font-semibold text-sm">Suggestions intelligentes ({remainingSuggestions.length})</span>
          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium badge neutral">Basées sur historique</span>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={(e) => { e.stopPropagation(); onAcceptAll(); }} className="btn btn-sm px-3 py-1 btn-primary"><Zap className="w-3 h-3" /> Accepter tout</button>
          <button onClick={(e) => { e.stopPropagation(); onIgnore(); }} className="btn btn-sm px-3 py-1 btn-secondary">Ignorer</button>
          <ChevronDown className={`w-4 h-4 transition-transform ${expanded ? 'rotate-180' : ''}`} />
        </div>
      </button>
      {expanded && (
        <div className="p-4 pt-0 space-y-2">
          {remainingSuggestions.map(suggestion => (
            <div key={suggestion.itemId} className="flex items-center justify-between p-3 bg-gray-50 rounded-lg">
              <div className="flex items-center gap-3 flex-1">
                <span className="code-oaci-badge text-xs">{suggestion.itemNumero}</span>
                <span className="text-sm text-muted-foreground flex-1">{suggestion.justification}</span>
                <ConfidenceIndicator confiance={suggestion.confiance} />
              </div>
              <button onClick={() => setAccepted(prev => [...prev, suggestion.itemId])} className="btn btn-sm px-3 py-1 btn-primary"><Check className="w-3 h-3" /> Appliquer SA</button>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

function GeneralObservationsModal({
  isOpen,
  onClose,
  observations,
  onSave,
  readOnly,
}: {
  isOpen: boolean;
  onClose: () => void;
  observations: string;
  onSave: (observations: string) => void;
  readOnly: boolean;
}) {
  const [tempObservations, setTempObservations] = useState(observations);
  useEffect(() => { setTempObservations(observations); }, [observations]);
  if (!isOpen) return null;
  return createPortal(
    <div className="modal-overlay" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Fenêtre de dialogue" className="modal-content max-w-2xl" onClick={e => e.stopPropagation()}>
        <div className="border-t-4 border-t-brand rounded-2xl overflow-hidden">
          <div className="modal-header bg-gradient-to-r from-brand/10 to-transparent">
            <div className="modal-title"><FileText className="w-5 h-5 text-brand" /> Observations générales</div>
            <button aria-label="Fermer" className="modal-close" onClick={onClose}><X className="w-4 h-4" /></button>
          </div>
          <div className="modal-body p-5">
            <AutoResizeTextarea aria-label="Observations générales sur le suivi des écarts..." value={tempObservations} onChange={(e) => setTempObservations(e.target.value)} placeholder="Observations générales sur le suivi des écarts..." rows={6} className={`form-textarea w-full ${focusClass}`} disabled={readOnly} />
          </div>
          <div className="modal-footer">
            <button className="btn btn-sm px-3 py-1 btn-secondary" onClick={onClose}>Annuler</button>
            <button className="btn btn-sm px-3 py-1 btn-primary" onClick={() => { onSave(tempObservations); onClose(); }} disabled={readOnly}>Sauvegarder</button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}

export function SurveillanceChecklistSuiviEcarts({
  surveillanceId,
  aerodromeId,
  onSave,
  onComplete,
  readOnly = false,
  userRole = 'inspector',
  modeSaisie = 'clavier',
}: {
  surveillanceId: string;
  aerodromeId: string;
  onSave?: (data: { items: EcartEvaluation[]; observations_generales?: string }) => void;
  onComplete?: () => void;
  readOnly?: boolean;
  userRole?: string;
  /** Mode de saisie des observations — piloté depuis la page checklist. */
  modeSaisie?: ModeSaisie;
}) {
  const user = useOptimizedStore(s => s.user);
  const addNotification = useAppStore(s => s.addNotification);
  const updateSurveillance = useAppStore(s => s.updateSurveillance);
  const ecarts = useOptimizedStore(s => s.ecarts);
  const aerodromesSuivi = useOptimizedStore(s => s.aerodromes);
  const surveillances = useAppStore(s => s.surveillances);
  const certifications = useAppStore(s => s.certifications);
  const homologations = useAppStore(s => s.homologations);
  const surveillance = useMemo(() => surveillances.find(s => s.id === surveillanceId), [surveillances, surveillanceId]);
  const aerodromeSuivi = useMemo(
    () => (aerodromesSuivi || []).find(a => a.id === (surveillance?.aerodrome_id || aerodromeId)),
    [aerodromesSuivi, surveillance?.aerodrome_id, aerodromeId],
  );
  const aerodromeNomSuivi = aerodromeSuivi ? `${aerodromeSuivi.code_oaci} — ${aerodromeSuivi.nom}` : 'Aérodrome';
  const fichesInspecteursSuivi = useOptimizedStore(s => s.inspecteurs);
  const utilisateursSuivi = useOptimizedStore(s => s.utilisateurs);
  const delegationsSuivi = useAppStore(s => s.delegations);
  const exemptionsStore = useOptimizedStore(s => s.exemptions);
  const exemptionsActives = useMemo(() => {
    const now = new Date();
    return (exemptionsStore || []).filter(e =>
      e.aerodrome_id === aerodromeId &&
      e.statut === 'active' &&
      estExemptionActive(e, now)
    );
  }, [exemptionsStore, aerodromeId]);

  const [evaluations, setEvaluations] = useState<EcartEvaluation[]>([]);
  const [lastSaved, setLastSaved] = useState<Date | null>(null);
  const [isSigned, setIsSigned] = useState(false);
  const [signatureDialogOpen, setSignatureDialogOpen] = useState(false);
  const [isOffline, setIsOffline] = useState(false);
  const [showGuide, setShowGuide] = useState(false);
  const [observationsModalOpen, setObservationsModalOpen] = useState(false);
  const [observationsGenerales, setObservationsGenerales] = useState('');
  const [suggestions, setSuggestions] = useState<{ itemId: string; itemNumero: string; justification: string; confiance: number }[]>([]);

  const contexteSignaturesSuivi = useMemo<ContexteSignaturesChecklist>(() => ({
    utilisateurs: utilisateursSuivi,
    inspecteurs: fichesInspecteursSuivi,
    ecarts,
    delegations: delegationsSuivi,
  }), [utilisateursSuivi, fichesInspecteursSuivi, ecarts, delegationsSuivi]);
  const attenduSuivi = useMemo(
    () => surveillance ? resoudreSignataireChecklist(surveillance, 'suivi_ecarts', contexteSignaturesSuivi) : null,
    [surveillance, contexteSignaturesSuivi],
  );
  const suiviComplet = useMemo(
    () => surveillance ? estChecklistSignee(surveillance, 'suivi_ecarts', contexteSignaturesSuivi) : false,
    [surveillance, contexteSignaturesSuivi],
  );
  const effectifSigned = isSigned || suiviComplet;
  const signatureSuivi = surveillance
    ? signaturesChecklist(surveillance, 'suivi_ecarts').slice().reverse()[0]
    : undefined;
  const peutSignerSuivi = !!attenduSuivi && signatureAutorisee(attenduSuivi, user?.id);
  const raisonSignatureReservee = attenduSuivi
    ? `Signature réservée à : ${attenduSuivi.libelle}`
    : 'Signataire non autorisé pour cette checklist';

  useEffect(() => {
    if (suiviComplet) setIsSigned(true);
  }, [suiviComplet]);

  useEffect(() => {
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    setIsOffline(!navigator.onLine);
    return () => { window.removeEventListener('online', handleOnline); window.removeEventListener('offline', handleOffline); };
  }, []);

  useEffect(() => {
    // Règle canonique releveChecklistEcarts : pas de PAC accepté (absence,
    // attente, refus) ou retard sans acceptation. Puis tri : le retard prime,
    // le risque tranche, puis l'échéance d'envoi du PAC.
    const ecartsASuivre = ecarts.filter(e => {
      if (e.aerodrome_id !== aerodromeId) return false;
      if (!releveChecklistEcarts(e)) return false;
      // Exclure les écarts issus de certification/homologation non terminée
      if (isEcartProcessusActif(e.surveillance_id, aerodromeId, certifications, homologations)) return false;
      return true;
    });
    ecartsASuivre.sort((a, b) =>
      (Number(b.statut === 'en_retard') - Number(a.statut === 'en_retard')) ||
      ((PRIORITE_RISQUE[b.niveau_risque || ''] ?? 0) - (PRIORITE_RISQUE[a.niveau_risque || ''] ?? 0)) ||
      ((new Date(a.delai_pac || '').getTime() || Number.POSITIVE_INFINITY) - (new Date(b.delai_pac || '').getTime() || Number.POSITIVE_INFINITY)))

    if (ecartsASuivre.length === 0) {
      setEvaluations([]);
      return;
    }

    // Restaure les évaluations persistées (checklist_suivi_ecarts) et préserve la saisie
    // courante (existing) quand les écarts changent pendant la session.
    setEvaluations(prev => {
      const prevMap = new Map(prev.map(e => [e.ecart_id, e]));
      const saved = surveillance?.checklist_suivi_ecarts;
      const savedMap = new Map((saved?.items || []).map((e: any) => [e.ecart_id, e]));

      return ecartsASuivre.map((ec, idx) => {
        const existing = prevMap.get(ec.id);
        const prevSaved = savedMap.get(ec.id);
        const domaine = (ec as any).domaine as DomaineCode | undefined;
        const ref = ec.ref_reglementaire || ec.reference;
        // Récidive : antécédent clôturé même site + même domaine → la case
        // récurrence est pré-cochée (signal positif uniquement, jamais de
        // faux négatif ; l'inspecteur peut décocher).
        const aUnAntecedent = ecarts.some(autre =>
          autre.id !== ec.id &&
          autre.aerodrome_id === ec.aerodrome_id &&
          (autre as { domaine?: string }).domaine === (ec as { domaine?: string }).domaine &&
          autre.statut === 'cloture')
        const criticite = existing?.criticite ?? prevSaved?.criticite ?? {
          defenses_existantes: { valeur: null },
          facteurs_aggravants: { valeur: null },
          recurrence: aUnAntecedent
            ? { valeur: true, justification: 'Antécédent clôturé même site et domaine — récidive probable à confirmer' }
            : { valeur: null },
          impact_operationnel: { valeur: null },
          delai_correction: { valeur: null },
        };
        const coherenceOaci = getOACICoherent(ec as any);
        const niveauEffectif = (coherenceOaci.niveau || ec.niveau_risque || 'moyen') as NiveauRisque;
        return {
          id: existing?.id ?? prevSaved?.id ?? `eval-${ec.id}-${Date.now()}`,
          ecart_id: ec.id,
          reference: ref,
          libelle: ec.libelle || 'Écart sans libellé',
          domaine,
          statut_ecart: ec.statut,
          retard_inspecteur: (ec as { retard_inspecteur?: boolean }).retard_inspecteur,
          niveau_risque: niveauEffectif,
          cellule_risque_oaci: coherenceOaci.cellule || undefined,
          statut_mesure: existing?.statut_mesure ?? prevSaved?.statut_mesure ?? 'aucune',
          mesure_description: existing?.mesure_description ?? prevSaved?.mesure_description,
          mesure_description_stylus_data: existing?.mesure_description_stylus_data ?? prevSaved?.mesure_description_stylus_data,
          mesure_incidence: existing?.mesure_incidence ?? prevSaved?.mesure_incidence,
          mesure_incidence_stylus_data: existing?.mesure_incidence_stylus_data ?? prevSaved?.mesure_incidence_stylus_data,
          preuves: existing?.preuves ?? prevSaved?.preuves ?? [],
          risque_initial: niveauEffectif,
          risque_residuel: existing?.risque_residuel ?? prevSaved?.risque_residuel,
          cellule_risque_residuelle: existing?.cellule_risque_residuelle ?? prevSaved?.cellule_risque_residuelle,
          niveau_maturite: existing?.niveau_maturite ?? prevSaved?.niveau_maturite ?? getNiveauMaturiteForEcartInline(ec, surveillance?.sgs_evaluation_prepa as EvaluationSGS | null | undefined),
          niveau_maturite_residuel: existing?.niveau_maturite_residuel ?? prevSaved?.niveau_maturite_residuel,
          criticite,
          commentaire: existing?.commentaire ?? prevSaved?.commentaire,
          commentaire_stylus_data: existing?.commentaire_stylus_data ?? prevSaved?.commentaire_stylus_data,
          conclusion: existing?.conclusion ?? prevSaved?.conclusion,
          modified_by: existing?.modified_by ?? prevSaved?.modified_by,
          ordre: idx,
          isExpanded: existing?.isExpanded ?? prevSaved?.isExpanded ?? true,
        } as EcartEvaluation;
      });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aerodromeId, ecarts, surveillanceId, certifications, homologations]);

  useEffect(() => {
    if (evaluations.length > 0 && !readOnly && !effectifSigned) {
      const newSuggestions = evaluations
        .filter(item => !item.conclusion && item.niveau_risque === 'critique')
        .map(item => ({
          itemId: item.id,
          itemNumero: item.reference,
          justification: 'Écart critique nécessitant une évaluation prioritaire',
          confiance: 85,
        }));
      setSuggestions(newSuggestions);
    }
  }, [evaluations, readOnly, effectifSigned]);

  const handleAcceptAllSuggestions = () => {
    setEvaluations(prev => prev.map(item => {
      const suggestion = suggestions.find(s => s.itemId === item.id);
      if (suggestion && !item.conclusion) return { ...item, conclusion: 'SA' as const };
      return item;
    }));
    for (const s of suggestions) {
      inspecteurMonitoring.enregistrer({ capacite: 'ecart', action: 'acceptee', aerodromeId, surveillanceId, confiance: s.confiance, inspecteurId: user?.id })
    }
    setSuggestions([]);
    addNotification({ user_id: user?.id || '', type: 'success', title: 'Suggestions appliquées', message: `${suggestions.length} suggestion(s) appliquée(s)`, canal: 'in_app' });
  };

  const handleIgnoreSuggestions = () => {
    for (const s of suggestions) {
      inspecteurMonitoring.enregistrer({ capacite: 'ecart', action: 'rejetee', aerodromeId, surveillanceId, confiance: s.confiance, inspecteurId: user?.id })
    }
    setSuggestions([]);
  };

  const handleUpdateItem = useCallback((updatedItem: EcartEvaluation) => {
    setEvaluations(prev => prev.map(i => {
      if (i.id !== updatedItem.id) return i;
      // R2 — seul un changement de conclusion restampe l'auteur.
      const auteur = i.conclusion === updatedItem.conclusion
        ? (updatedItem.modified_by || i.modified_by || '')
        : (user?.id || updatedItem.modified_by || '');
      return { ...updatedItem, modified_by: auteur };
    }));
  }, [user?.id]);

  const handleAddFile = useCallback((itemId: string, file: Preuve) => {
    setEvaluations(prev => prev.map(i => i.id === itemId ? { ...i, preuves: [...i.preuves, file] } : i));
  }, []);

  const handleDeleteFile = useCallback((itemId: string, fileId: string) => {
    setEvaluations(prev => prev.map(i => i.id === itemId ? { ...i, preuves: i.preuves.filter(p => p.id !== fileId) } : i));
  }, []);

  const handleSaveObservations = useCallback((observations: string) => {
    setObservationsGenerales(observations);
    setLastSaved(new Date());
    addNotification({ user_id: user?.id || '', type: 'success', title: 'Observations sauvegardées', message: 'Les observations générales ont été sauvegardées', canal: 'in_app' });
  }, [user, addNotification]);

  useEffect(() => {
    const interval = setInterval(() => {
      if (evaluations.length > 0 && !readOnly && !effectifSigned) {
        setLastSaved(new Date());
        onSave?.({ items: evaluations, observations_generales: observationsGenerales });
      }
    }, 2000);
    return () => clearInterval(interval);
  }, [evaluations, readOnly, effectifSigned, onSave, observationsGenerales]);

  // R2 — validité des conclusions (brouillons observateurs exclus des comptes).
  const profilRisqueSuivi = useOptimizedStore(s => s.profilsRisque)?.[aerodromeId];
  const estValideSuivi = useCallback((item: EcartEvaluation) =>
    estResultatValide(item, fichesInspecteursSuivi, utilisateursSuivi),
  [fichesInspecteursSuivi, utilisateursSuivi]);

  const stats = useMemo(() => {
    const total = evaluations.length;
    const valides = evaluations.filter(i => estValideSuivi(i));
    const sa = valides.filter(i => i.conclusion === 'SA').length;
    const ns = valides.filter(i => i.conclusion === 'NS').length;
    // Terminés = valides OU NV motivés ; le reste = à conclure.
    const termines = evaluations.filter(i => estItemTermine(i, fichesInspecteursSuivi, utilisateursSuivi)).length;
    const nv = total - termines;
    const progression = total > 0 ? Math.round((termines / total) * 100) : 0;
    return { total, sa, ns, nv, progression };
  }, [evaluations, estValideSuivi, fichesInspecteursSuivi, utilisateursSuivi]);

  // Carte « traités / restants » (même pattern que la checklist standard) :
  // Restant = non terminé : ni valide, ni NV motivé.
  const restants = useMemo(() => evaluations
    .filter(i => !estItemTermine(i, fichesInspecteursSuivi, utilisateursSuivi))
    .map(i => {
      const estNvMuet = (i.conclusion || '').toUpperCase() === 'NV';
      return {
        id: i.id,
        ref: i.reference,
        texte: (i.libelle || ''),
        risque: i.niveau_risque,
        brouillon: !estNvMuet && !!i.conclusion,
        aMotiver: estNvMuet,
      };
    }), [evaluations, fichesInspecteursSuivi, utilisateursSuivi]);

  const alertesControlesAerorisq = evaluations.map(item => {
    const d = diagnostiquerItemSuivi(item);
    const watchdog = veillerItemSuivi({
      conclusion: item.conclusion,
      commentaire: item.commentaire,
      preuves: item.preuves,
      statut_mesure: item.statut_mesure,
      risque_initial: item.risque_initial,
      risque_residuel: item.risque_residuel,
    });
    return {
      id: item.id,
      ref: item.reference,
      messages: [...d.messages, ...watchdog.map(a => `${a.titre} : ${a.detail}`)],
    };
  }).filter(a => a.messages.length > 0);

  const allerAItem = useCallback((id: string) => {
    document.getElementById(`suivi-item-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, []);

  const handleSign = () => {
    if (!peutSignerSuivi) {
      addNotification({
        user_id: user?.id || '',
        type: 'warning',
        title: 'Signature non autorisée',
        message: raisonSignatureReservee,
        canal: 'in_app',
      });
      return;
    }
    if (stats.progression < 100) {
      addNotification({ user_id: user?.id || '', type: 'warning', title: 'Évaluation incomplète', message: `${100 - stats.progression}% des écarts non conclus`, canal: 'in_app' });
      return;
    }
    // Règles d'évaluation : observation obligatoire, preuve et critères selon
    // l'état de la mesure / la conclusion.
    const diagnostiques = evaluations
      .map(i => ({ ref: i.reference, d: diagnostiquerItemSuivi(i) }))
      .filter(x => x.d.messages.length > 0);
    if (diagnostiques.length > 0) {
      const premier = diagnostiques[0];
      addNotification({
        user_id: user?.id || '',
        type: 'warning',
        title: 'Évaluation incomplète',
        message: `${diagnostiques.length} écart(s) à compléter — ${premier.ref} : ${premier.d.messages.join(' ')}`,
        canal: 'in_app',
      });
      return;
    }
    setSignatureDialogOpen(true);
  };

  const onSignatureSave = async (signatureUrl: string) => {
    setSignatureDialogOpen(false);
    // Persister les conclusions avant la signature : la décision d'avancement
    // lit les checklists réellement utilisées sur la surveillance.
    await onSave?.({ items: evaluations, observations_generales: observationsGenerales });

    const scoreSuivi = stats.progression;
    // Action centrale du store (fusion signatures + avancement statut).
    const res = await useAppStore.getState().signerChecklistSurveillance(surveillanceId, {
      signataire_id: user?.id || '',
      signataire_nom: `${user?.prenom || ''} ${user?.nom || ''}`,
      signature_url: signatureUrl,
      score_global: scoreSuivi,
      checklist: 'suivi_ecarts',
    });
    if (!res.ok) {
      addNotification({
        user_id: user?.id || '',
        type: 'danger',
        title: 'Signature refusée',
        message: res.raison || 'La signature du suivi des écarts a échoué.',
        canal: 'in_app',
      });
      return;
    }
    setIsSigned(true);

    // Conclusion SA = écart clôturé.
    const stApres = useAppStore.getState();
    for (const evaluation of evaluations) {
      if (evaluation.conclusion !== 'SA') continue;
      const ecart = (stApres.ecarts || []).find(e => e.id === evaluation.ecart_id && e.statut !== 'cloture');
      if (!ecart) continue;
      const now = new Date().toISOString();
      await stApres.updateEcart(ecart.id, {
        statut: 'cloture',
        cloture_le: now,
        motif_cloture: 'resolu_normal',
      });
      stApres.addHistoriqueEntry(ecart.id, {
        type: 'cloture',
        date: now,
        acteur: user?.id || 'system',
        role_acteur: user?.role || 'system',
        description: 'Écart clôturé — conclusion satisfaisante (SA) du suivi des écarts',
      });
    }

    const { recalculerProfilRisque } = useAppStore.getState();
    await recalculerProfilRisque(aerodromeId);
    onComplete?.();
    addNotification({ user_id: user?.id || '', type: 'success', title: 'Suivi des écarts signé', message: 'La vérification des écarts a été signée', canal: 'in_app' });
  };

  if (!evaluations.length) {
    return (
      <div className="space-y-4" data-role={userRole} data-module="checklist-suivi-ecarts">
        <ExemptionsActivesBanner exemptions={exemptionsActives} />
        <Card className="text-center text-muted-foreground">
          <AlertCircle className="w-12 h-12 mx-auto mb-4 opacity-30" />
          <p className="text-body">Aucun écart à suivre pour cette surveillance</p>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-4 px-4 md:px-6" data-role={userRole} data-module="checklist-suivi-ecarts">
      <ExemptionsActivesBanner exemptions={exemptionsActives} />
      <ChecklistSurveillanceHeader
        sousTitre="Vérification terrain des écarts non résolus"
        aerodromeNom={aerodromeNomSuivi}
        dateVerification={new Date().toLocaleDateString('fr-FR')}
        dateSurveillance={surveillance?.date_debut}
        typeSurveillance={surveillance?.type}
        codeSurveillance={aerodromeSuivi?.code_oaci}
        equipe={<EquipeNoms surveillanceId={surveillanceId} />}
        onEditObservations={!readOnly && !effectifSigned ? () => setObservationsModalOpen(true) : undefined}
      />

      <div className="sticky top-[92px] z-30">
        <Card size="sm" className="shadow-sm" contentClassName="ck-stats-body">
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="ck-stat-total">Écarts <strong>{stats.total}</strong></span>
                <span className="ck-stat-pill success">SA : {stats.sa}</span>
                <span className="ck-stat-pill danger">NS : {stats.ns}</span>
                <span className="ck-stat-pill warning">À vérifier : {stats.nv}</span>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className={`ck-save-state ${isOffline ? 'offline' : ''}`}>
                  <span className="dot" aria-hidden="true" />
                  {isOffline ? 'Hors ligne' : lastSaved ? `Sauvegardé à ${lastSaved.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}` : 'Enregistrement automatique'}
                </span>
                <button
                  type="button"
                  onClick={() => setShowGuide(true)}
                  className="btn btn-sm px-2.5 py-1 btn-ghost"
                  title="Guide d’évaluation du suivi des écarts : règles, preuves, observations, critères et exemples"
                >
                  <BookOpen className="w-4 h-4" /> Guide d’évaluation
                </button>
                {!readOnly && !effectifSigned && (
                  <button type="button" onClick={() => onSave?.({ items: evaluations, observations_generales: observationsGenerales })} className="btn btn-sm px-3 py-1 btn-primary">
                    <Save className="w-4 h-4" /> Sauvegarder
                  </button>
                )}
              </div>
            </div>
            <div className="ck-progress-line" title={`${stats.total - stats.nv} / ${stats.total} écart(s) conclu(s)`}>
              <span className="ck-progress-label">Progression</span>
              <div className="progress h-1.5 flex-1">
                <div className="progress-bar progress-fill" style={{ '--pf': stats.progression } as React.CSSProperties} />
              </div>
              <strong>{stats.progression}%</strong>
              <span className="ck-progress-detail">{stats.total - stats.nv} / {stats.total} écart(s) conclu(s)</span>
            </div>
          </div>
        </Card>
      </div>

      {/* Bandeau unique des contrôles AERORISQ (règles métier + watchdog) */}
      {!readOnly && !effectifSigned && (
        <Card size="sm" className="border-l-4 border-l-brand/50">
          <div className="flex items-start gap-2">
            <AerorisqMark className="w-4 h-4 mt-0.5 flex-shrink-0 text-muted-foreground" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <p className="text-sm font-semibold">Contrôles AERORISQ</p>
                {alertesControlesAerorisq.length > 0 ? (
                  <span className="badge neutral text-[11px]">{alertesControlesAerorisq.length} écart(s) à vérifier</span>
                ) : (
                  <span className="text-[11px] text-muted-foreground">Aucune anomalie détectée</span>
                )}
              </div>
              {alertesControlesAerorisq.length > 0 && (
                <ul className="mt-1.5 space-y-0.5 max-h-40 overflow-y-auto">
                  {alertesControlesAerorisq.map(a => (
                    <li key={a.id} className="text-[11px] text-foreground">
                      <span className="font-mono font-medium">{a.ref}</span> — {a.messages.join(' ')}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </Card>
      )}

      {/* Traités / restants : saut direct à l'écart (pattern checklist standard) */}
      {restants.length > 0 && (
        <Card className="overflow-hidden">
          <details className="rounded-lg border border-border bg-muted/20 p-2">
            <summary className="text-xs font-semibold cursor-pointer">
              ⚠ Restants à conclure ({restants.length}) — cliquer pour aller à l’écart
            </summary>
            <div className="mt-1 space-y-0.5 max-h-56 overflow-y-auto">
              {restants.slice(0, 50).map(r => (
                <button key={r.id} onClick={() => allerAItem(r.id)} title={`${r.texte} — Aller à l’écart`}
                  className="w-full flex items-center gap-2 rounded px-2 py-1 text-left text-xs hover:bg-muted/40">
                  <span className="font-mono font-medium flex-shrink-0">{r.ref}</span>
                  <span className="text-muted-foreground truncate flex-1">{r.texte}</span>
                  {r.brouillon && (
                    <span className="text-[11px] font-semibold text-warning flex-shrink-0">Brouillon</span>
                  )}
                  {r.aMotiver && (
                    <span className="text-[11px] font-semibold text-warning flex-shrink-0">Motif requis</span>
                  )}
                  <span className="text-brand font-medium flex-shrink-0">{r.risque} →</span>
                </button>
              ))}
              {restants.length > 50 && (
                <p className="text-[11px] text-muted-foreground px-2">+{restants.length - 50} autres…</p>
              )}
            </div>
          </details>
        </Card>
      )}

      {/* Cohérence d'ensemble : jauge d'exigence + contradictions + copier-coller */}
      {(() => {
        if (evaluations.length === 0) return null;
        const itemsPlats = evaluations.map(i => ({
          id: i.id,
          ref: i.reference,
          texte: i.libelle,
          resultat: i.conclusion,
          evalue: estValideSuivi(i),
          observation: i.commentaire,
          directives: [],
        }));
        const coherence = veillerCoherenceChecklist({
          items: itemsPlats,
          niveauRisqueSite: profilRisqueSuivi?.niveau,
        });
        // Qualité des questions (doublons, sans réf, vagues) — mêmes items.
        coherence.alertes.push(...veillerQuestionsChecklist(itemsPlats));
        if (coherence.nbEvalues === 0 && coherence.alertes.length === 0) return null;
        return (
          <Card className="overflow-hidden">
            <div className="p-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold">Cohérence d’ensemble</span>
                <span className="text-muted-foreground">
                  {coherence.nbEvalues} conclu(s) • {coherence.tauxSansObservation}% sans commentaire
                </span>
              </div>
              {coherence.alertes.length > 0 && (
                <div className="mt-1 space-y-0.5">
                  {coherence.alertes.map((a, i) => (
                    <div key={i} className="flex items-start gap-1.5 rounded px-2 py-1 text-left text-xs">
                      <AlertCircle className="w-3 h-3 mt-0.5 flex-shrink-0 text-warning" />
                      <span><strong>{a.titre}.</strong> {a.detail}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </Card>
        );
      })()}

      {/* Suggestions */}
      <SuggestionsBanner
        suggestions={suggestions}
        onAcceptAll={handleAcceptAllSuggestions}
        onIgnore={handleIgnoreSuggestions}
      />

      {/* Liste des écarts */}
      <div className="space-y-4">
        {evaluations.map((item) => (
          <EcartEvaluationCard
            key={item.id}
            item={item}
            readOnly={readOnly || effectifSigned}
            onUpdate={handleUpdateItem}
            onAddFile={handleAddFile}
            onDeleteFile={handleDeleteFile}
            uploadPreuve={(f) => uploadPreuveFile(f, surveillanceId, item.id)}
            modeSaisie={modeSaisie}
          />
        ))}
      </div>

      {/* Observations générales */}
      <Card icon={<FileText className="w-4 h-4 text-brand" />} title="Observations générales">
        <div className="flex items-start gap-3">
          <div className="flex-1">
            <p className="text-sm text-muted-foreground">{observationsGenerales || 'Aucune observation générale'}</p>
          </div>
          {!readOnly && !effectifSigned && (
            <button onClick={() => setObservationsModalOpen(true)} className="action-button" aria-label="Modifier les observations" title="Modifier les observations">
              <Edit3 className="w-4 h-4" />
            </button>
          )}
        </div>
      </Card>

      {/* Signature */}
      {!readOnly && !effectifSigned && (
        <Card className="border-2 border-dashed border-border bg-muted/20 text-center">
          <PenLine className="h-12 w-12 mx-auto mb-3 text-muted-foreground" />
          <h3 className="text-lg font-medium mb-1">Signature des inspecteurs</h3>
          <p id="suivi-signataire-attendu" className="text-xs text-foreground mb-3">
            Signataire attendu : <strong>{attenduSuivi?.libelle || 'inspecteur qualifié'}</strong>
          </p>
          {stats.progression === 100 ? (
            <>
              <p className="text-small text-foreground/80 mb-3">✅ Tous les écarts sont évalués ({stats.progression}%)</p>
              <button
                type="button"
                onClick={handleSign}
                disabled={!peutSignerSuivi}
                aria-describedby="suivi-signataire-attendu"
                title={peutSignerSuivi ? 'Signer la checklist suivi des écarts' : raisonSignatureReservee}
                className="btn btn-sm px-3 py-1 btn-primary disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Signer le suivi des écarts
              </button>
              {!peutSignerSuivi && (
                <p role="status" className="text-xs text-warning mt-2">
                  {raisonSignatureReservee}
                </p>
              )}
            </>
          ) : (
            <p className="text-small text-muted-foreground">⏳ Progression: {stats.progression}% - {stats.nv} écart(s) non conclu(s)</p>
          )}
        </Card>
      )}

      {effectifSigned && (
        <Card className="border border-border bg-muted/20 text-center" role="status">
          <div className="flex flex-col items-center gap-1 py-2">
            <CheckCircle className="h-8 w-8 text-muted-foreground" />
            <p className="text-sm font-semibold text-foreground">Suivi des écarts signé</p>
            <p className="text-xs text-muted-foreground">
              {signatureSuivi
                ? `Par ${signatureSuivi.signataire_nom} le ${new Date(signatureSuivi.date_signature).toLocaleString('fr-FR')}`
                : 'Signature enregistrée'}
            </p>
          </div>
        </Card>
      )}

      <GuideEvaluationModal open={showGuide} onClose={() => setShowGuide(false)} type="ecarts" />

      <GeneralObservationsModal
        isOpen={observationsModalOpen}
        onClose={() => setObservationsModalOpen(false)}
        observations={observationsGenerales}
        onSave={handleSaveObservations}
        readOnly={readOnly || effectifSigned}
      />

      {signatureDialogOpen && typeof window !== 'undefined' && createPortal(
        <div className="modal-overlay" onClick={() => setSignatureDialogOpen(false)}>
          <div role="dialog" aria-modal="true" aria-label="Fenêtre de dialogue" className="modal-content max-w-2xl" onClick={e => e.stopPropagation()}>
            <div className="border-t-4 border-t-brand rounded-2xl overflow-hidden">
              <div className="modal-header bg-gradient-to-r from-brand/10 to-transparent">
                <div className="modal-title">Signature du suivi des écarts</div>
                <button className="modal-close" onClick={() => setSignatureDialogOpen(false)}><X className="w-4 h-4" /></button>
              </div>
              <div className="modal-body">
                <SignaturePadWithColor onSave={onSignatureSave} onCancel={() => setSignatureDialogOpen(false)} signataireNom={`${user?.prenom || ''} ${user?.nom || ''}`} />
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}

export default SurveillanceChecklistSuiviEcarts;
