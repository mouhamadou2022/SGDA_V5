// components/modules/surveillance/SurveillanceChecklistPAC.tsx
'use client';
import { formatDateCourte } from '@/lib/utils';

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Card } from '@/components/ui/card';
import { Save, FileText, CheckCircle, XCircle, AlertCircle, PenLine, Eye, Calendar, MapPin, Edit3, Check, X, ChevronDown, Trash2, Info, Brain, Wifi, WifiOff, ClipboardList, Shield, TrendingUp, AlertTriangle, Zap, Upload, Users, BookOpen } from 'lucide-react'
import { EquipeNoms } from './EquipeNoms';
import { FileUploader } from '@/components/ui/FileUploader';
import { SignaturePadWithColor } from '@/components/modules/signatures/SignaturePadWithColor';
import { useOptimizedStore } from '@/lib/performance/globalOptimizer';
import { useAppStore } from '@/lib/store';
import { DomaineCode, getDomaineInfo, getDomaineLabel, getDomaineCode, grouperParDomaine, DomaineItems, releveChecklistPAC, estEcheanceVerifiable, estResultatValide, estItemTermine, PRIORITE_RISQUE } from '@/lib/domaines';
import { veillerCoherenceChecklist, veillerQuestionsChecklist } from '@/lib/ia/watchdogEvaluation';
import { nomActeur } from '@/lib/acteurs';
import { EvaluationAction, computeEvaluationActionScore, EcartClosureStatus, computeEcartClosureStatus, type ModeSaisie } from '@/types/checklist';
import { ChampObservationMixte } from '@/components/modules/checklist/ChampObservationMixte';
import { getCellColor, getOACICoherent, classeBadgeRisqueAnimee } from '@/lib/risque';
import {
  construireSynthesePac,
  evaluationsPacManquantes,
  formaterTauxPac,
  OPTIONS_SUITE_PAC,
  type EvaluationPacSuivi,
  type ProgressionPac,
} from '@/lib/pac/pacProgression';
import { diagnostiquerItemPac, proposerCellulePourNiveau, proposerRisqueResiduelPac } from '@/lib/checklists/reglesEvaluation';
import { GuideEvaluationModal } from './GuideEvaluationModal';
import { AvisIAEvaluation } from './AvisIAEvaluation';
import { EcartNiveauBadge } from '@/components/ui/EcartNiveauBadge';
import { IndiceRisqueOaci } from '@/components/ui/IndiceRisqueOaci';
import { infosNiveauEcart, maturiteEcart, evaluationSgsEcart } from '@/lib/ecarts/niveauEcart';
import {
  estChecklistSignee,
  resoudreSignataireChecklist,
  signatureAutorisee,
  signaturesChecklist,
  type ContexteSignaturesChecklist,
} from '@/lib/workflow/signaturesChecklists';
import { isEcartProcessusActif } from '@/lib/processus/isEcartProcessusActif';
import { estExemptionActive, libelleContrainteExemption } from '@/lib/exemptions';
import { inspecteurMonitoring } from '@/lib/ia/engines/inspecteurMonitoring';
import { veillerItemPACAction } from '@/lib/ia/watchdogEvaluation';
import { clavierActivation } from '@/lib/a11y';

const focusClass = "focus:outline-none focus:shadow-[0_0_0_2px_var(--s-accent)] focus:border-transparent transition-all";

// Types unifiés
export type ResultatItem = 'SA' | 'NS' | 'NV';
export type ItemType = 'action_pac' | 'verification_preuve' | 'mesure_atténuation';

export interface Preuve {
  id: string;
  nom: string;
  url: string;
  dateUpload: string;
}

export interface ItemVerification {
  id: string;
  type: ItemType;
  domaine?: DomaineCode;

  // Données originales
  source_id: string;
  reference: string;
  description: string;
  statut_origine: string;
  responsable: string;
  date_prevue: string;
  livrables?: string[];
  exemption_id?: string;

  // Évaluation terrain
  resultat?: ResultatItem;
  observation?: string;
  /** Note manuscrite (PNG dataURL) — saisie stylet, jamais transcrite auto. */
  observation_stylus_data?: string;
  preuves?: Preuve[];
  ordre: number;
  // R2 — auteur du résultat (brouillon observateur jusqu'à reprise).
  modified_by?: string;

  // Pour PAC : prédiction SA/NS
  prediction?: 'SA' | 'NS' | 'NV';
  confiance?: number;
  justification?: string;
  prefill?: boolean;
  alerte?: boolean;

  // Pour mesure : suggestion d'efficacité
  efficacite_suggeree?: number;
  impact_c3_suggere?: number;
  efficacite_validee?: number;
  commentaire_feedback?: string;

  // Données écart source (rappel inspecteur)
  ecart_libelle?: string;
  ecart_niveau_risque?: string;
  /** Maturité PAOE pour les écarts SGS (remplace le niveau de risque). */
  ecart_niveau_maturite?: string;
  ecart_cellule_oaci?: string;

  // Risque résiduel évalué par l'inspecteur
  risque_residuel?: string;
  risque_residuel_oaci?: string;

  // Évaluation 6 critères terrain (PAC uniquement)
  evaluation_action?: EvaluationAction;
}

export interface ChecklistMixteData {
  id: string;
  aerodrome_id: string;
  aerodrome_nom: string;
  items: ItemVerification[];
  observations_generales: string;
  progression: number;
  isSigned: boolean;
  exemptions_actives?: { id: string; reference: string }[];
  ecart_concerne?: { id: string; reference: string; libelle: string; niveau: string; domaine?: string; niveau_maturite?: string; cellule_oaci?: string };
  /** Fin d'évaluation PAC par écart : conclusion SA/NS + suite donnée au PAC. */
  evaluations_pac?: Record<string, EvaluationPacSuivi>;
  /** Conclusion de l'évaluation des mesures d'atténuation par exemption. */
  evaluations_mesures?: Record<string, EvaluationPacSuivi>;
}

export const RESULTAT_LABELS = {
  SA: { label: 'Satisfaisant', variant: 'success', icon: CheckCircle, color: 'bg-success/20 text-success-800 border-success', short: 'SA' },
  NS: { label: 'Non satisfaisant', variant: 'danger', icon: XCircle, color: 'bg-danger/20 text-danger-800 border-danger', short: 'NS' },
  NV: { label: 'Non vérifié', variant: 'warning', icon: AlertCircle, color: 'bg-warning/20 text-warning-800 border-warning', short: 'NV' },
};

// Indicateur de confiance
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

// Bouton info pour suggestion
function SuggestionInfoButton({ justification, confiance, type }: { justification: string; confiance: number; type: ItemType }) {
  const [showPopup, setShowPopup] = useState(false);
  const popupRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (popupRef.current && !popupRef.current.contains(e.target as Node)) {
        setShowPopup(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const title = type === 'action_pac' ? 'Pourquoi cette prédiction ?' : 'Pourquoi cette efficacité ?';

  return (
    <div className="relative inline-block" ref={popupRef}>
      <button
        type="button"
        onClick={() => setShowPopup(!showPopup)}
        className="btn btn-sm px-3 py-1 btn-ghost p-0 h-5 w-5 text-brand"
        aria-label={title} title={title}
      >
        <Info className="w-3 h-3" />
      </button>
      {showPopup && (
        <div className="absolute bottom-full left-0 mb-2 z-50 w-72 bg-background border border-border rounded-lg shadow-lg p-3">
          <div className="flex items-center gap-2 mb-2">
            <Brain className="w-4 h-4 text-brand" />
            <span className="text-xs font-semibold">{title}</span>
          </div>
          <p className="text-xs text-muted-foreground mb-2">{justification}</p>
          <div className="text-[11px] text-muted-foreground pt-1 border-t border-border">
            Confiance: {confiance}%
          </div>
        </div>
      )}
    </div>
  );
}

// Curseur d'efficacité pour les mesures
function EfficaciteSlider({
  valeur,
  onChange,
  impactC3,
}: {
  valeur: number;
  onChange: (value: number) => void;
  impactC3?: number;
}) {
  const impactReel = Math.round((valeur / 100) * (impactC3 || 20));

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-xs text-muted-foreground">Efficacité estimée</span>
        <span className="text-sm font-semibold text-brand">{valeur}%</span>
      </div>
      <input
        aria-label="Régler l'efficacité estimée (en pourcentage)"
        type="range"
        min="0"
        max="100"
        step="5"
        value={valeur}
        onChange={(e) => onChange(parseInt(e.target.value))}
        className="w-full accent-brand"
      />
      <div className="flex justify-between text-[11px] text-muted-foreground">
        <span>Inefficace</span>
        <span>Peu efficace</span>
        <span>Modérément efficace</span>
        <span>Très efficace</span>
      </div>
      {impactC3 !== undefined && (
        <div className="flex items-center gap-2 mt-2 p-2 bg-brand-soft rounded-lg">
          <TrendingUp className="w-3 h-3 text-brand" />
          <span className="text-xs">
            Impact potentiel sur C3: <strong>+{impactReel} points</strong>
          </span>
        </div>
      )}
    </div>
  );
}

// Modal preuve (copie du design SuiviEcarts)
function PreuveModal({ isOpen, onClose, itemRef, preuves, onAdd, onRemove }: {
  isOpen: boolean; onClose: () => void; itemRef: string;
  preuves: Preuve[]; onAdd: (p: Preuve) => void; onRemove: (id: string) => void;
}) {
  const [nom, setNom] = useState('');
  const [file, setFile] = useState<File | null>(null);
  if (!isOpen) return null;

  const handleAdd = () => {
    if (!file) return;
    onAdd({ id: `pf-${Date.now()}`, nom: nom.trim() || file.name, url: URL.createObjectURL(file), dateUpload: new Date().toISOString() });
    setNom(''); setFile(null);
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
              <button type="button" onClick={handleAdd} disabled={!file}
                className={`btn btn-sm w-full gap-1.5 ${!file ? 'opacity-50 cursor-not-allowed' : 'btn-primary'}`}>
                <Upload className="w-3 h-3" /> Ajouter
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

// Carte d'item (PAC ou Mesure)
function ItemCard({
  item,
  index,
  readOnly,
  onUpdate,
  onAddFile,
  onDeleteFile,
  onValidateEfficacite,
  modeSaisie = 'clavier',
}: {
  item: ItemVerification;
  index: number;
  readOnly: boolean;
  onUpdate: (item: ItemVerification) => void;
  onAddFile: (itemId: string, file: Preuve) => void;
  onDeleteFile: (itemId: string, fileId: string) => void;
  onValidateEfficacite?: (itemId: string, efficacite: number) => void;
  /** Mode de saisie des observations — piloté depuis la page checklist. */
  modeSaisie?: ModeSaisie;
}) {
  const [isExpanded, setIsExpanded] = useState(true);
  const [observation, setObservation] = useState(item.observation || '');
  const [observationStylus, setObservationStylus] = useState(item.observation_stylus_data || '');
  const [selectedResultat, setSelectedResultat] = useState<ResultatItem>(item.resultat || 'NV');
  const [risqueResiduel, setRisqueResiduel] = useState(item.risque_residuel || '');
  const initialOACI = item.risque_residuel_oaci || '';
  const [risqueResiduelOACI, setRisqueResiduelOACI] = useState(/^[1-5][A-E]$/.test(initialOACI) ? initialOACI : '');
  const [oaciEditing, setOaciEditing] = useState(false);
  const [efficaciteTemp, setEfficaciteTemp] = useState(item.efficacite_validee || item.efficacite_suggeree || 70);
  const [showEfficaciteSlider, setShowEfficaciteSlider] = useState(false);
  const [preuveOpen, setPreuveOpen] = useState(false);
  const [preuveWarning, setPreuveWarning] = useState<'SA' | 'NV' | null>(null);
  const [criteriaState, setCriteriaState] = useState<Omit<EvaluationAction, 'score' | 'decision'>>({
    realisation: item.evaluation_action?.realisation ?? null,
    conformitePAC: item.evaluation_action?.conformitePAC ?? null,
    efficacite: item.evaluation_action?.efficacite ?? null,
    perennite: item.evaluation_action?.perennite ?? null,
    preuves: item.evaluation_action?.preuves ?? null,
    effetsSecondaires: item.evaluation_action?.effetsSecondaires ?? null,
    observation: item.evaluation_action?.observation || '',
  });

  const isPAC = item.type === 'action_pac';
  const isPreuve = item.type === 'verification_preuve';
  const isMesure = item.type === 'mesure_atténuation';
  const libellesEtat = isMesure
    ? { SA: 'Réalisé', NS: 'Non réalisé', NV: 'En cours' }
    : { SA: 'Réalisée', NS: 'Non réalisée', NV: 'En cours' };
  // R2 — brouillon observateur : visible, à reprendre par un signataire.
  const utilisateursItem = useOptimizedStore(s => s.utilisateurs);
  const fichesItem = useOptimizedStore(s => s.inspecteurs);
  const estBrouillon = !!item.resultat && !estResultatValide(item, fichesItem, utilisateursItem);
  const hasPrediction = isPAC && item.prediction && !item.resultat;
  const isPrefilled = item.prefill === true;
  const isAlerte = item.alerte === true;

  const criteriaScore = useMemo(() => computeEvaluationActionScore(criteriaState), [criteriaState]);
  const diagnostic = diagnostiquerItemPac({
    ...item,
    observation,
    observation_stylus_data: observationStylus,
    evaluation_action: { ...item.evaluation_action, ...criteriaState },
  });
  const propositionRisque = proposerRisqueResiduelPac({
    niveauInitial: item.ecart_niveau_risque,
    resultat: selectedResultat,
    scoreCriteres: criteriaScore.score,
  });
  const promptIAEvaluation = `Checklist Mise en œuvre PAC. Action : ${item.description}. Référence : ${item.reference}. État saisi : ${libellesEtat[selectedResultat]}. Preuves : ${(item.preuves || []).map(p => p.nom).join(', ') || 'aucune'}. Observation : ${observation || 'vide'}. Critères : ${JSON.stringify(criteriaState)}. Score critères : ${criteriaScore.score} %. Risque initial : ${item.ecart_niveau_risque || 'inconnu'} (${item.ecart_cellule_oaci || '—'}). Risque résiduel saisi : ${risqueResiduel || 'non renseigné'} (${risqueResiduelOACI || '—'}). Vérifie la cohérence de l'évaluation (preuve, observation, critères, risque résiduel) et donne ton avis.`;

  // Auto-sauvegarde évaluation dès qu'un critère change
  useEffect(() => {
    onUpdate({ ...item, evaluation_action: { ...criteriaState, ...criteriaScore } });
  }, [criteriaScore.score]);

  const handleCriteriaToggle = (key: keyof Omit<EvaluationAction, 'score' | 'decision'>, value: boolean) => {
    setCriteriaState(prev => ({ ...prev, [key]: prev[key] === value ? null : value }));
  };

  const getEcheanceClass = () => {
    const echeance = new Date(item.date_prevue);
    const aujourdhui = new Date();
    const diffJours = Math.ceil((echeance.getTime() - aujourdhui.getTime()) / (1000 * 60 * 60 * 24));
    if (diffJours < 0) return 'text-danger';
    if (diffJours < 7) return 'text-warning';
    return 'text-muted-foreground';
  };

  const handleResultatChange = (resultat: ResultatItem) => {
    if ((resultat === 'SA' || resultat === 'NV') && (!item.preuves || item.preuves.length === 0)) {
      setPreuveWarning(resultat);
      setPreuveOpen(true);
      return;
    }
    setPreuveWarning(null);
    setSelectedResultat(resultat);
    if (resultat === 'NS') {
      const reset = { conformitePAC: null as boolean | null, efficacite: null as boolean | null, perennite: null as boolean | null, preuves: null as boolean | null, effetsSecondaires: null as boolean | null };
      setCriteriaState(prev => ({ ...prev, realisation: false, ...reset, observation: '' }));
    } else if (resultat === 'SA') {
      setCriteriaState(prev => ({ ...prev, realisation: true }));
    }
    onUpdate({ ...item, resultat });
  };

  const handleRisqueResiduelChange = (niveau: string) => {
    const suivant = risqueResiduel === niveau ? '' : niveau;
    setRisqueResiduel(suivant);
    const codeActuel = risqueResiduelOACI || '';
    let prochainCode = '';
    if (suivant) {
      const coherent = /^[1-5][A-E]$/.test(codeActuel)
        && getOACICoherent({ niveau_risque: suivant, cellule_risque_oaci: codeActuel }).coherent;
      prochainCode = coherent ? codeActuel : (proposerCellulePourNiveau(suivant) || '');
    }
    setRisqueResiduelOACI(prochainCode);
    onUpdate({ ...item, risque_residuel: suivant, risque_residuel_oaci: prochainCode || undefined });
  };

  const handleAppliquerRisquePropose = () => {
    const prop = proposerRisqueResiduelPac({
      niveauInitial: item.ecart_niveau_risque,
      resultat: selectedResultat,
      scoreCriteres: criteriaScore.score,
    });
    setRisqueResiduel(prop.niveau);
    setRisqueResiduelOACI(prop.cellule);
    onUpdate({ ...item, risque_residuel: prop.niveau, risque_residuel_oaci: prop.cellule });
  };

  const handleRisqueResiduelOACIChange = (val: string) => {
    const upper = val.toUpperCase().replace(/[^A-E1-5]/g, '').slice(0, 2);
    setRisqueResiduelOACI(upper);
    onUpdate({ ...item, risque_residuel_oaci: upper });
  };

  const coherenceOk = criteriaScore.decision === 'non_evaluee' || !risqueResiduel ? null
    : (criteriaScore.score >= 75 && (risqueResiduel === 'eleve' || risqueResiduel === 'critique')) ? false
    : (criteriaScore.score < 75 && risqueResiduel === 'faible') ? false
    : true;

  const handleObservationChange = (obs: string, stylusData?: string) => {
    setObservation(obs);
    setObservationStylus(stylusData || '');
    onUpdate({ ...item, observation: obs, observation_stylus_data: stylusData });
  };

  const handleEfficaciteChange = (value: number) => {
    setEfficaciteTemp(value);
  };

  const handleValidateEfficacite = () => {
    if (onValidateEfficacite) {
      onValidateEfficacite(item.id, efficaciteTemp);
      onUpdate({ ...item, efficacite_validee: efficaciteTemp });
    }
    setShowEfficaciteSlider(false);
  };

  const currentResultat = item.resultat || 'NV';
  const resultatConfig = RESULTAT_LABELS[currentResultat];
  const ResultatIcon = resultatConfig.icon;

  return (
    <div id={`pac-item-${item.id}`} className={`card border-border mb-3 overflow-hidden ${isAlerte ? 'border-l-4 border-l-danger' : 'border-l-4 border-l-brand'}`}>
      {/* En-tête */}
      <div role="button" tabIndex={0} onKeyDown={clavierActivation}
        className="flex items-center justify-between px-3 py-2 bg-gradient-to-r from-brand/5 to-transparent cursor-pointer hover:bg-brand-soft transition-colors"
        onClick={() => setIsExpanded(!isExpanded)}
      >
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center justify-center w-7 h-6 rounded-md text-[11px] font-bold bg-brand text-brand-foreground">{getDomaineCode(item.domaine || 'SGS')}</span>
          <span className="text-[12px] font-medium text-foreground">{getDomaineLabel(getDomaineCode(item.domaine || 'SGS'))}</span>
          <span className="code-oaci-badge text-[12px]">{item.reference}</span>
          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium ${currentResultat === 'SA' ? 'badge success' : currentResultat === 'NS' ? 'badge danger' : 'badge warning'}`}>
            {currentResultat}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[12px] text-muted-foreground">{isPAC ? `Action ${index + 1}` : isPreuve ? `Preuve ${index + 1}` : `Mesure ${index + 1}`}</span>
          {estBrouillon && (
            <span className="text-[11px] font-semibold text-warning" title={`Brouillon de ${nomActeur(item.modified_by, [...utilisateursItem, ...fichesItem])} — à reprendre par un titulaire ou principal`}>
              Brouillon
            </span>
          )}
          {isPAC && item.evaluation_action && item.evaluation_action.decision !== 'non_evaluee' && (
            <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium border ${item.evaluation_action.decision === 'validee' ? 'bg-success/20 text-success border-success' : item.evaluation_action.decision === 'partielle' ? 'bg-warning/20 text-warning border-warning' : 'bg-danger/20 text-danger border-danger'}`}>
              {item.evaluation_action.score}%
            </span>
          )}
          <ChevronDown className={`w-4 h-4 text-muted-foreground transition-transform ${isExpanded ? 'rotate-180' : ''}`} />
        </div>
      </div>

      {/* Rappel écart source : libellé + niveau (risque ou maturité SGS) + OACI */}
      {(isPAC || isPreuve) && item.ecart_libelle && (() => {
        const infosEcart = infosNiveauEcart({
          domaine: item.domaine,
          niveau_risque: item.ecart_niveau_risque,
          niveau_maturite: item.ecart_niveau_maturite,
        })
        const estSgs = infosEcart.kind === 'maturite'
        const fond = estSgs
          ? 'from-brand-soft to-brand-soft border-brand/20'
          : item.ecart_niveau_risque === 'critique' ? 'from-danger-soft to-danger-soft border-danger/20'
          : item.ecart_niveau_risque === 'eleve' ? 'from-warning-soft to-warning-soft border-warning/20'
          : item.ecart_niveau_risque === 'moyen' ? 'from-brand-soft to-brand-soft border-brand/20'
          : 'from-success-soft to-success-soft border-success/20'
        const texte = estSgs ? 'text-brand'
          : item.ecart_niveau_risque === 'critique' ? 'text-danger'
          : item.ecart_niveau_risque === 'eleve' ? 'text-warning'
          : item.ecart_niveau_risque === 'moyen' ? 'text-brand'
          : 'text-success'
        return (
          <div className={`px-3 py-1.5 bg-gradient-to-r ${fond} border-b flex items-center gap-3 flex-wrap`}>
            <span className={`text-[12px] font-medium ${texte}`}>Écart : {item.ecart_libelle}</span>
            {item.ecart_niveau_risque && (
              <EcartNiveauBadge
                ecart={{
                  domaine: item.domaine,
                  niveau_risque: item.ecart_niveau_risque,
                  niveau_maturite: item.ecart_niveau_maturite,
                }}
                className="text-[11px] font-bold"
              />
            )}
            {!estSgs && item.ecart_cellule_oaci && (
              <IndiceRisqueOaci cellule={item.ecart_cellule_oaci} niveau={item.ecart_niveau_risque} className="text-[11px] font-bold" />
            )}
          </div>
        )
      })()}

      {/* Second regard AERORISQ sur la saisie (état local + item) */}
      {(() => {
        if (readOnly) return null
        const alertes = veillerItemPACAction({
          resultat: selectedResultat,
          observation,
          observation_stylus_data: observationStylus || undefined,
          preuves: item.preuves || [],
          efficacite: item.efficacite_validee ?? efficaciteTemp ?? null,
          datePrevue: item.date_prevue || null,
          niveauEcart: item.ecart_niveau_risque,
          risqueResiduel: risqueResiduel || null,
        })
        if (alertes.length === 0) return null
        return (
          <div className="px-3 py-1.5 space-y-1 bg-warning-soft/50 border-b border-border">
            {alertes.map((a, i) => (
              <div key={i} className="flex items-start gap-1.5">
                <AlertTriangle className={`w-3 h-3 mt-0.5 flex-shrink-0 ${a.niveau === 'danger' ? 'text-danger' : 'text-warning'}`} />
                <span className="text-[11px] text-foreground"><strong>{a.titre}.</strong> {a.detail}</span>
              </div>
            ))}
          </div>
        )
      })()}

      {isExpanded && (
        <div className="bg-gray-50/70">
          {/* Table 4 colonnes : Action corrective / Mesures d'atténuation | Preuve | État | Observation */}
          <div className="border border-brand/20 rounded-lg mx-3 my-2 overflow-x-auto">
            <table className="w-full" style={{ tableLayout: 'auto', minWidth: '720px' }}>
              <colgroup>
                <col style={{ width: 'auto' }} />
                <col style={{ width: '16%' }} />
                {/* Colonne État : largeur adaptée à son contenu (fit-content). */}
                <col style={{ width: '1%' }} />
                <col style={{ width: '29%' }} />
              </colgroup>
              <thead>
                <tr className="bg-brand-soft border-b border-brand/20">
                  <th scope="col" className="p-1.5 text-left text-[11px] font-bold text-foreground border-r border-brand/20">{isMesure ? 'Mesures d’atténuation' : 'Action corrective'}</th>
                  <th scope="col" className="p-1.5 text-center text-[11px] font-bold text-foreground border-r border-brand/20">Preuve</th>
                  <th scope="col" className="p-1.5 text-left text-[11px] font-bold text-foreground border-r border-brand/20">État</th>
                  <th scope="col" className="p-1.5 text-left text-[11px] font-bold text-foreground">Observation</th>
                </tr>
              </thead>
              <tbody>
                <tr className="border-b border-brand/20">
                  <td className="p-1.5 border-r border-brand/20 align-top min-w-0">
                    <div className="flex flex-col gap-1">
                      <span className="text-[12px] text-foreground font-medium">{item.description}</span>
                      <div className="flex flex-col gap-0.5 text-[11px] text-muted-foreground">
                        <span>Responsable : {item.responsable}</span>
                        <span className={getEcheanceClass()}>Échéance : {formatDateCourte(item.date_prevue)}</span>
                      </div>
                      {item.livrables && item.livrables.length > 0 && (
                        <div className="flex flex-wrap gap-1 mt-1">
                          {item.livrables.map((l, i) => (
                            <span key={i} className="text-[11px] px-1 py-0.5 rounded bg-gray-100 text-gray-600">{l}</span>
                          ))}
                        </div>
                      )}
                    </div>
                  </td>
                  <td className="p-1.5 text-center border-r border-brand/20 align-middle">
                    <button type="button" onClick={() => setPreuveOpen(true)}
                      className="inline-flex flex-col items-center gap-0.5 px-2 py-1 rounded text-muted-foreground hover:text-brand hover:bg-brand/5 w-full justify-center">
                      <FileText className="w-3.5 h-3.5" />
                      {item.preuves && item.preuves.length > 0 ? (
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
                  <td className="p-1.5 border-r border-brand/20 align-top min-w-0">
                    <div className="flex flex-col gap-1">
                      {!readOnly ? (
                        <div className="flex flex-wrap gap-1">
                          <button type="button" onClick={() => handleResultatChange('SA')}
                            className={`inline-flex items-center justify-center px-2 py-0.5 rounded text-[11px] font-bold border transition-all whitespace-nowrap ${selectedResultat === 'SA' ? 'bg-success text-success-foreground border-success' : 'bg-gray-100 text-gray-500 border-gray-200 hover:bg-gray-200'}`}>{libellesEtat.SA}</button>
                          <button type="button" onClick={() => handleResultatChange('NS')}
                            className={`inline-flex items-center justify-center px-2 py-0.5 rounded text-[11px] font-bold border transition-all whitespace-nowrap ${selectedResultat === 'NS' ? 'bg-danger text-danger-foreground border-danger' : 'bg-gray-100 text-gray-500 border-gray-200 hover:bg-gray-200'}`}>{libellesEtat.NS}</button>
                          <button type="button" onClick={() => handleResultatChange('NV')}
                            className={`inline-flex items-center justify-center px-2 py-0.5 rounded text-[11px] font-bold border transition-all whitespace-nowrap ${selectedResultat === 'NV' ? 'bg-warning text-warning-foreground border-warning' : 'bg-gray-100 text-gray-500 border-gray-200 hover:bg-gray-200'}`}>{libellesEtat.NV}</button>
                        </div>
                      ) : (
                        <span className={`inline-flex items-center justify-center px-2 py-0.5 rounded text-[11px] font-bold border whitespace-nowrap ${selectedResultat === 'SA' ? 'bg-success text-success-foreground border-success' : selectedResultat === 'NS' ? 'bg-danger text-danger-foreground border-danger' : 'bg-warning text-warning-foreground border-warning'}`}>
                          {libellesEtat[selectedResultat as 'SA' | 'NS' | 'NV'] ?? libellesEtat.NV}
                        </span>
                      )}
                      {preuveWarning && (
                        <p className="text-[11px] text-danger flex items-center gap-1 mt-1">
                          <AlertTriangle className="w-3 h-3" /> Preuve requise avant de passer en "{preuveWarning === 'SA' ? libellesEtat.SA : libellesEtat.NV}"
                        </p>
                      )}
                      {diagnostic.preuveManquante && (
                        <p className="text-[11px] text-danger flex items-center gap-1 mt-1">
                          <AlertTriangle className="w-3 h-3 flex-shrink-0" /> Preuve obligatoire (Réalisé / En cours)
                        </p>
                      )}
                    </div>
                  </td>
                  <td className="p-1.5 align-top min-w-0 overflow-hidden">
                    <ChampObservationMixte
                      texte={observation}
                      stylusData={observationStylus || undefined}
                      onChange={handleObservationChange}
                      mode={modeSaisie}
                      readOnly={readOnly}
                      placeholder="Observation terrain (obligatoire)..."
                      transcriptionLabel={`Observation PAC ${item.reference || item.description || ''}`.trim()}
                    />
                    {diagnostic.observationManquante && (
                      <p className="text-[11px] text-danger flex items-center gap-1 mt-1">
                        <AlertTriangle className="w-3 h-3 flex-shrink-0" /> Observation obligatoire
                      </p>
                    )}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* Prédiction système (compact) */}
          {!readOnly && !item.resultat && isPAC && item.prediction && (
            <div className="mx-3 mb-2 p-2 bg-brand/5 rounded-lg border border-brand/20">
              <div className="flex items-center gap-2 text-[11px]">
                <Brain className="w-3 h-3 text-brand" />
                <span className="font-medium text-brand">
                  Prédiction : {item.prediction === 'SA' ? 'Satisfaisant (SA)' : 'Non satisfaisant (NS)'}
                </span>
                <ConfidenceIndicator confiance={item.confiance || 0} />
                <SuggestionInfoButton
                  justification={item.justification || 'Basé sur l\'historique'}
                  confiance={item.confiance || 0}
                  type="action_pac"
                />
              </div>
            </div>
          )}

          {/* Évaluation 6 critères — mêmes critères pour les actions correctives
              et pour les mesures d'atténuation. */}
          {(isPAC || isMesure) && (
            <div className="mx-3 mb-2">
              <p className="text-[12px] font-semibold text-muted-foreground mb-1">Évaluation des critères</p>
              <div className="border border-brand/20 rounded-lg overflow-hidden">
                <div className="grid grid-cols-6">
                  {([
                    { key: 'realisation' as const, label: 'Réalisation', question: 'L\'action a-t-elle été physiquement mise en œuvre ?' },
                    { key: 'conformitePAC' as const, label: 'Conformité', question: 'Correspond-elle au PAC ?' },
                    { key: 'efficacite' as const, label: 'Efficacité', question: 'Le problème est-il résolu ?' },
                    { key: 'perennite' as const, label: 'Pérennité', question: 'Correctif durable ?' },
                    { key: 'preuves' as const, label: 'Preuves', question: 'Livrables vérifiables ?' },
                    { key: 'effetsSecondaires' as const, label: 'Effets second.', question: 'Aucun nouvel écart ?' },
                  ] as const).map(({ key, label, question }) => {
                    const value = criteriaState[key];
                    return (
                      <div key={key} className="p-1.5 border-r border-brand/20 last:border-r-0 border-b border-brand/20">
                        <div className="flex flex-col items-center gap-0.5">
                          <span className="text-[11px] font-bold text-foreground text-center truncate w-full" title={question}>{label}</span>
                          {!readOnly ? (
                            <div className="flex gap-0.5">
                              <button type="button" onClick={() => handleCriteriaToggle(key, true)}
                                className={`px-1.5 py-0.5 rounded text-[11px] font-bold border transition-all ${value === true ? 'bg-success text-success-foreground border-success' : 'bg-gray-100 text-gray-500 border-gray-200 hover:bg-gray-200'}`}>Oui</button>
                              <button type="button" onClick={() => handleCriteriaToggle(key, false)}
                                className={`px-1.5 py-0.5 rounded text-[11px] font-bold border transition-all ${value === false ? 'bg-danger text-danger-foreground border-danger' : 'bg-gray-100 text-gray-500 border-gray-200 hover:bg-gray-200'}`}>Non</button>
                            </div>
                          ) : (
                            <span className={`px-1.5 py-0.5 rounded text-[11px] font-bold border ${value === true ? 'bg-success text-success-foreground border-success' : value === false ? 'bg-danger text-success-foreground border-danger' : 'bg-gray-100 text-gray-500 border-gray-200'}`}>
                              {value === true ? 'Oui' : value === false ? 'Non' : 'Non évalué'}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
              {diagnostic.criteresManquants.length > 0 && (selectedResultat === 'SA' || selectedResultat === 'NV') && (
                <p className="text-[11px] text-danger font-medium mt-1" role="alert">
                  Critères obligatoires à évaluer (Oui/Non) pour un état {libellesEtat[selectedResultat]} : {diagnostic.criteresManquants.join(', ')}.
                </p>
              )}
              {/* Score + décision */}
              <div className="flex items-center gap-3 mt-1.5 p-2 bg-white rounded-lg border border-brand/20">
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-semibold text-muted-foreground">Score :</span>
                  <span className={`text-[13px] font-bold ${criteriaScore.decision === 'validee' ? 'text-success' : criteriaScore.decision === 'partielle' ? 'text-warning' : criteriaScore.decision === 'non_validee' ? 'text-danger' : 'text-gray-400'}`}>
                    {criteriaScore.score}%
                  </span>
                </div>
                <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium border ${criteriaScore.decision === 'validee' ? 'bg-success/20 text-success border-success' : criteriaScore.decision === 'partielle' ? 'bg-warning/20 text-warning border-warning' : criteriaScore.decision === 'non_validee' ? 'bg-danger/20 text-danger border-danger' : 'bg-gray-100 text-gray-500 border-gray-200'}`}>
                  {criteriaScore.decision === 'validee' ? 'Validée' : criteriaScore.decision === 'partielle' ? 'Partielle' : criteriaScore.decision === 'non_validee' ? 'Non validée' : 'Non évaluée'}
                </span>
                {/* Conclusion */}
                {criteriaScore.decision !== 'non_evaluee' && (
                  <div className="flex items-center gap-2 ml-auto">
                    <span className="text-[11px] font-semibold text-muted-foreground">Conclusion :</span>
                    <span className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-bold border ${criteriaScore.score >= 75 ? 'bg-success text-success-foreground border-success' : 'bg-danger text-success-foreground border-danger'}`}>
                      {criteriaScore.score >= 75 ? 'SA' : 'NS'}
                    </span>
                    <span className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-bold border ${criteriaScore.score >= 75 ? 'bg-success/20 text-success border-success' : criteriaScore.score >= 25 ? 'bg-warning/20 text-warning border-warning' : 'bg-danger/20 text-danger border-danger'}`}>
                      {criteriaScore.score >= 75 ? '100%' : criteriaScore.score >= 25 ? '75%' : criteriaScore.score > 0 ? '25%' : '0%'}
                    </span>
                  </div>
                )}
              </div>
              {/* Risque résiduel */}
              <div className="flex items-center gap-2 mt-1.5">
                <span className="text-[11px] font-semibold text-muted-foreground">Risque résiduel :</span>
                <div className="flex gap-1">
                  {['faible', 'moyen', 'eleve', 'critique'].map(niveau => (
                    <button key={niveau} type="button"
                      onClick={() => !readOnly && handleRisqueResiduelChange(risqueResiduel === niveau ? '' : niveau)}
                      className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-bold border transition-all ${risqueResiduel === niveau
                        ? classeBadgeRisqueAnimee(niveau)
                        : 'bg-gray-100 text-gray-500 border-gray-200 hover:bg-gray-200'}`}>
                      {niveau === 'eleve' ? 'Élevé' : niveau.charAt(0).toUpperCase() + niveau.slice(1)}
                    </button>
                  ))}
                </div>
                {risqueResiduel && (
                  oaciEditing ? (
                    <input aria-label="Saisir le code OACI du risque résiduel" type="text" value={risqueResiduelOACI} onChange={e => handleRisqueResiduelOACIChange(e.target.value)}
                      onBlur={() => setOaciEditing(false)} autoFocus maxLength={2} disabled={readOnly}
                      className="w-14 text-center text-[11px] font-bold border border-brand/20 rounded bg-white px-1 py-0.5" />
                  ) : (
                    <button type="button" onClick={() => !readOnly && setOaciEditing(true)}
                      className={`inline-flex items-center justify-center px-2 py-0.5 rounded text-[11px] font-bold border min-w-[2.5rem] ${!/^[1-5][A-E]$/.test(risqueResiduelOACI) ? 'bg-gray-100 text-gray-400 border-gray-200' : getCellColor(risqueResiduelOACI)}`}>
                      {/^[1-5][A-E]$/.test(risqueResiduelOACI) ? risqueResiduelOACI : '—'}
                    </button>
                  )
                )}
                {coherenceOk === false && (
                  <span className="inline-flex items-center gap-1 text-[11px] text-danger" title="Incohérent avec l'évaluation">
                    <AlertTriangle className="w-3 h-3" /> Incohérent
                  </span>
                )}
                {coherenceOk === true && risqueResiduel && (
                  <span className="inline-flex items-center gap-1 text-[11px] text-success">
                    <Check className="w-3 h-3" /> Cohérent
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2 mt-1.5 text-[11px] text-muted-foreground">
                <span>
                  Proposition AERORISQ : <strong className="text-foreground">{propositionRisque.niveau}</strong> ({propositionRisque.cellule}) — {propositionRisque.justification}
                </span>
                {!readOnly && (
                  <button type="button" onClick={handleAppliquerRisquePropose} className="btn btn-sm px-2 py-0.5 btn-secondary text-[11px]">
                    Appliquer
                  </button>
                )}
              </div>
              {risqueResiduel && (
                <div className="flex flex-wrap items-center gap-2 mt-1.5">
                  <span className="text-[11px] text-muted-foreground">
                    Indice OACI du risque résiduel proposé : ajustable
                  </span>
                  <IndiceRisqueOaci
                    cellule={risqueResiduelOACI || proposerCellulePourNiveau(risqueResiduel)}
                    niveau={risqueResiduel}
                  />
                </div>
              )}
              {!readOnly && (
                <div className="mt-2">
                  <AvisIAEvaluation prompt={promptIAEvaluation} />
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Modal preuve */}
      {!readOnly && (
        <PreuveModal
          isOpen={preuveOpen}
          onClose={() => setPreuveOpen(false)}
          itemRef={item.reference}
          preuves={item.preuves || []}
          onAdd={(p) => onAddFile(item.id, p)}
          onRemove={(id) => onDeleteFile(item.id, id)}
        />
      )}
    </div>
  );
}

// Bandeau de suggestions batch
function SuggestionsBanner({
  suggestions,
  onAcceptAll,
  onIgnore,
  type,
}: {
  suggestions: { itemId: string; description: string; justification: string; confiance: number }[];
  onAcceptAll: () => void;
  onIgnore: () => void;
  type: ItemType;
}) {
  const [expanded, setExpanded] = useState(true);
  const [accepted, setAccepted] = useState<string[]>([]);

  if (suggestions.length === 0) return null;

  const remainingSuggestions = suggestions.filter(s => !accepted.includes(s.itemId));

  if (remainingSuggestions.length === 0) return null;

  const title = type === 'action_pac' ? 'Prédictions intelligentes' : 'Suggestions d\'efficacité';

  return (
    <Card variant="role" className="bg-brand/5 mb-4">
      <button
        className="w-full flex items-center justify-between p-4"
        onClick={() => setExpanded(!expanded)}
      >
        <div className="flex items-center gap-2">
          <Brain className="w-5 h-5 text-brand" />
          <span className="font-semibold text-sm">{title} ({remainingSuggestions.length})</span>
          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-brand-soft text-brand border border-brand/20">Basées sur historique</span>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={(e) => { e.stopPropagation(); onAcceptAll(); }}
            className="btn btn-sm px-3 py-1 btn-primary"
          >
            <Zap className="w-3 h-3" />
            Accepter tout
          </button>
          <button
            onClick={(e) => { e.stopPropagation(); onIgnore(); }}
            className="btn btn-sm px-3 py-1 btn-secondary"
          >
            Ignorer
          </button>
          <ChevronDown className={`w-4 h-4 transition-transform ${expanded ? 'rotate-180' : ''}`} />
        </div>
      </button>

      {expanded && (
        <div className="p-4 pt-0 space-y-2">
          {remainingSuggestions.map(suggestion => (
            <div key={suggestion.itemId} className="flex items-center justify-between p-3 bg-gray-50 rounded-lg">
              <div className="flex items-center gap-3 flex-1">
                <span className="text-sm font-medium">{suggestion.description.substring(0, 60)}...</span>
                <ConfidenceIndicator confiance={suggestion.confiance} />
              </div>
              <button
                onClick={() => {
                  setAccepted(prev => [...prev, suggestion.itemId]);
                }}
                className="btn btn-sm px-3 py-1 btn-primary"
              >
                <Check className="w-3 h-3" />
                Appliquer
              </button>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

// Modal observations générales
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

  useEffect(() => {
    setTempObservations(observations);
  }, [observations]);

  if (!isOpen) return null;

  return createPortal(
    <div className="modal-overlay" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Fenêtre de dialogue" className="modal-content max-w-2xl" onClick={e => e.stopPropagation()}>
        <div className="border-t-4 border-t-brand rounded-2xl overflow-hidden">
          <div className="modal-header bg-gradient-to-r from-brand/10 to-transparent">
            <div className="modal-title">
              <FileText className="w-5 h-5 text-brand" />
              Observations générales
            </div>
            <button aria-label="Fermer" className="modal-close" onClick={onClose}>
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="modal-body p-5">
            <textarea aria-label="Observations générales sur la vérification..."
              value={tempObservations}
              onChange={(e) => setTempObservations(e.target.value)}
              placeholder="Observations générales sur la vérification..."
              rows={6}
              className={`form-textarea w-full ${focusClass}`}
              disabled={readOnly}
            />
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

// Modal d'évaluation 6 critères pour une action corrective
function EvaluationActionModal({
  isOpen,
  onClose,
  item,
  onSave,
  readOnly,
}: {
  isOpen: boolean;
  onClose: () => void;
  item: ItemVerification | null;
  onSave: (itemId: string, evaluation: EvaluationAction) => void;
  readOnly: boolean;
}) {
  const [criteria, setCriteria] = useState<Omit<EvaluationAction, 'score' | 'decision'>>({
    realisation: null,
    conformitePAC: null,
    efficacite: null,
    perennite: null,
    preuves: null,
    effetsSecondaires: null,
    observation: '',
  });

  useEffect(() => {
    if (item?.evaluation_action) {
      setCriteria({
        realisation: item.evaluation_action.realisation,
        conformitePAC: item.evaluation_action.conformitePAC,
        efficacite: item.evaluation_action.efficacite,
        perennite: item.evaluation_action.perennite,
        preuves: item.evaluation_action.preuves,
        effetsSecondaires: item.evaluation_action.effetsSecondaires,
        observation: item.evaluation_action.observation || '',
      });
    } else {
      setCriteria({
        realisation: null,
        conformitePAC: null,
        efficacite: null,
        perennite: null,
        preuves: null,
        effetsSecondaires: null,
        observation: '',
      });
    }
  }, [item]);

  if (!isOpen || !item) return null;

  const updateCriterion = (key: keyof Omit<EvaluationAction, 'score' | 'decision'>, value: boolean | null) => {
    setCriteria(prev => ({ ...prev, [key]: value }));
  };

  const computed = computeEvaluationActionScore(criteria);

  const criteriaList: { key: keyof Omit<EvaluationAction, 'score' | 'decision' | 'observation'>; label: string; question: string }[] = [
    { key: 'realisation', label: 'Réalisation', question: 'L\'action a-t-elle été physiquement mise en oeuvre ?' },
    { key: 'conformitePAC', label: 'Conformité au PAC', question: 'Correspond-elle à ce qui était planifié ?' },
    { key: 'efficacite', label: 'Efficacité', question: 'Le problème initial est-il résolu ?' },
    { key: 'perennite', label: 'Pérennité', question: 'Est-ce un correctif durable ?' },
    { key: 'preuves', label: 'Preuves', question: 'Les livrables sont-ils présents et vérifiables ?' },
    { key: 'effetsSecondaires', label: 'Absence d\'effets secondaires', question: 'Aucun nouvel écart créé ?' },
  ];

  const getDecisionBadge = () => {
    switch (computed.decision) {
      case 'validee': return { color: 'bg-success text-success-foreground border-success', label: '✅ Action validée', bg: 'bg-success/10' };
      case 'partielle': return { color: 'bg-warning text-warning-foreground border-warning', label: '🟠 Partiellement validée', bg: 'bg-warning/10' };
      case 'non_validee': return { color: 'bg-danger text-danger-foreground border-danger', label: '🔴 Non validée', bg: 'bg-danger/10' };
      default: return { color: 'bg-gray-200 text-gray-700 border-gray-300', label: '⚪ Non évaluée', bg: 'bg-gray-50' };
    }
  };

  const badge = getDecisionBadge();

  return createPortal(
    <div className="modal-overlay" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Fenêtre de dialogue" className="modal-content max-w-2xl" onClick={e => e.stopPropagation()}>
        <div className="border-t-4 border-t-brand rounded-2xl overflow-hidden">
          <div className="modal-header bg-gradient-to-r from-brand/10 to-transparent">
            <div className="modal-title">
              <Shield className="w-5 h-5 text-brand" />
              Évaluation terrain — Action corrective
            </div>
            <button aria-label="Fermer" className="modal-close" onClick={onClose}>
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="modal-body p-5">
            <div className="mb-4 p-3 bg-gray-50 rounded-lg">
              <p className="text-xs text-muted-foreground mb-1">Action à évaluer</p>
              <p className="text-sm font-medium">{item.description}</p>
              {item.responsable && <p className="text-xs text-muted-foreground mt-1">Responsable: {item.responsable}</p>}
            </div>

            <div className="space-y-3">
              {criteriaList.map(({ key, label, question }) => {
                const value = criteria[key];
                return (
                  <div key={key} className="p-3 border border-border rounded-lg">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex-1">
                        <p className="text-sm font-medium">{label}</p>
                        <p className="text-xs text-muted-foreground">{question}</p>
                      </div>
                      {!readOnly && (
                        <div className="flex gap-1">
                          <button
                            type="button"
                            onClick={() => updateCriterion(key, true)}
                            className={`px-3 py-1 rounded text-[12px] font-medium border transition-all ${value === true ? 'bg-success text-success-foreground border-success' : 'bg-gray-100 text-gray-600 border-gray-200 hover:bg-success/10'}`}
                          >
                            ✅ Oui
                          </button>
                          <button
                            type="button"
                            onClick={() => updateCriterion(key, false)}
                            className={`px-3 py-1 rounded text-[12px] font-medium border transition-all ${value === false ? 'bg-danger text-danger-foreground border-danger' : 'bg-gray-100 text-gray-600 border-gray-200 hover:bg-danger/10'}`}
                          >
                            ❌ Non
                          </button>
                        </div>
                      )}
                      {readOnly && (
                        <span className={`px-2 py-1 rounded text-[12px] font-medium border ${value === true ? 'bg-success/10 text-success border-success' : value === false ? 'bg-danger/10 text-danger border-danger' : 'bg-gray-100 text-gray-500 border-gray-200'}`}>
                          {value === true ? 'Oui' : value === false ? 'Non' : 'Non évalué'}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="mt-4">
              <label className="text-xs text-muted-foreground mb-1 block">Observation (optionnel)</label>
              <textarea aria-label="Précisez vos observations..."
                value={criteria.observation || ''}
                onChange={(e) => updateCriterion('observation', e.target.value as any)}
                placeholder="Précisez vos observations..."
                rows={2}
                className={`form-textarea w-full text-sm ${focusClass}`}
                disabled={readOnly}
              />
            </div>

            <div className={`mt-4 p-3 rounded-lg border ${badge.bg}`}>
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs text-muted-foreground">Score</p>
                  <p className="text-2xl font-bold">{computed.score}%</p>
                </div>
                <span className={`inline-flex items-center px-3 py-1.5 rounded-full text-sm font-semibold border ${badge.color}`}>
                  {badge.label}
                </span>
              </div>
            </div>
          </div>
          <div className="modal-footer">
            <button className="btn btn-sm px-3 py-1 btn-secondary" onClick={onClose}>Annuler</button>
            {!readOnly && (
              <button
                className="btn btn-sm px-3 py-1 btn-primary"
                onClick={() => {
                  const result = computeEvaluationActionScore(criteria);
                  onSave(item.id, { ...criteria, ...result });
                  onClose();
                }}
              >
                Enregistrer l'évaluation
              </button>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}

// Bloc compact de progression pondérée (actions correctives ou mesures).
function ProgressionMiseOeuvre({
  progression,
  libelle,
  compact = false,
}: {
  progression: ProgressionPac;
  libelle?: string;
  compact?: boolean;
}) {
  const pourcent = Math.max(0, Math.min(100, progression.taux));
  return (
    <div className={compact ? 'space-y-1.5' : 'space-y-2'}>
      {libelle && (
        <div className="flex items-center justify-between gap-2">
          <span className="text-[12px] font-semibold text-foreground">{libelle}</span>
          <span className="text-[13px] font-bold text-brand">{formaterTauxPac(progression.taux)}</span>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="badge success text-[11px]">
          {progression.realisees} réalisé{progression.realisees > 1 ? 's' : ''}
        </span>
        <span className="badge warning text-[11px]">
          {progression.enCours} en cours
        </span>
        <span className="badge danger text-[11px]">
          {progression.nonRealisees} non réalisé{progression.nonRealisees > 1 ? 's' : ''}
        </span>
        {progression.nonEvaluees > 0 && (
          <span className="badge muted text-[11px]">
            {progression.nonEvaluees} non évalué{progression.nonEvaluees > 1 ? 's' : ''}
          </span>
        )}
        {!compact && (
          <span className="text-[11px] text-muted-foreground">
            Taux pondéré : réalisé = 1 · en cours = 0,5 · non réalisé = 0
          </span>
        )}
      </div>
      <div className="flex items-center gap-3">
        <div className="progress h-2 flex-1">
          <div className="progress-bar progress-fill" style={{ '--pf': pourcent } as React.CSSProperties} />
        </div>
        {!libelle && (
          <span className="text-[13px] font-bold text-brand min-w-[52px] text-right">
            {formaterTauxPac(progression.taux)}
          </span>
        )}
      </div>
      {progression.total === 0 && (
        <p className="text-[11px] text-muted-foreground">Aucune action évaluée.</p>
      )}
    </div>
  );
}

// Composant principal
export function SurveillanceChecklistPAC({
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
  onSave?: (data: ChecklistMixteData) => void;
  onComplete?: () => void;
  readOnly?: boolean;
  userRole?: string;
  /** Mode de saisie des observations — piloté depuis la page checklist. */
  modeSaisie?: ModeSaisie;
}) {
  const user = useOptimizedStore(s => s.user);
  const addNotification = useAppStore(s => s.addNotification);
  const updateSurveillance = useAppStore(s => s.updateSurveillance);
  const updateMesureAtténuation = useAppStore(s => s.updateMesureAtténuation);
  const ecarts = useOptimizedStore(s => s.ecarts);
  const exemptions = useOptimizedStore(s => s.exemptions);
  const certifications = useAppStore(s => s.certifications);
  const homologations = useAppStore(s => s.homologations);
  const surveillances = useAppStore(s => s.surveillances);
  const aerodromesPAC = useOptimizedStore(s => s.aerodromes);
  const surveillance = useMemo(() => surveillances.find(s => s.id === surveillanceId), [surveillances, surveillanceId]);
  const aerodromePAC = useMemo(
    () => aerodromesPAC.find(a => a.id === (surveillance?.aerodrome_id || aerodromeId)),
    [aerodromesPAC, surveillance?.aerodrome_id, aerodromeId],
  );
  const aerodromeNomPAC = aerodromePAC ? `${aerodromePAC.code_oaci} — ${aerodromePAC.nom}` : 'Aérodrome';
  const fichesInspecteursPAC = useOptimizedStore(s => s.inspecteurs);
  const utilisateursPAC = useOptimizedStore(s => s.utilisateurs);
  const delegationsPAC = useAppStore(s => s.delegations);

  // État principal
  const [checklistData, setChecklistData] = useState<ChecklistMixteData | null>(null);
  const [lastSaved, setLastSaved] = useState<Date | null>(null);
  const [isSigned, setIsSigned] = useState(false);
  const [signatureDialogOpen, setSignatureDialogOpen] = useState(false);
  const [isOffline, setIsOffline] = useState(false);
  const [showGuide, setShowGuide] = useState(false);
  const [observationsModalOpen, setObservationsModalOpen] = useState(false);
  const [suggestionsPAC, setSuggestionsPAC] = useState<{ itemId: string; description: string; justification: string; confiance: number }[]>([]);
  const [suggestionsMesures, setSuggestionsMesures] = useState<{ itemId: string; description: string; justification: string; confiance: number }[]>([]);

  const contexteSignaturesPac = useMemo<ContexteSignaturesChecklist>(() => ({
    utilisateurs: utilisateursPAC,
    inspecteurs: fichesInspecteursPAC,
    ecarts,
    delegations: delegationsPAC,
  }), [utilisateursPAC, fichesInspecteursPAC, ecarts, delegationsPAC]);
  const attenduPac = useMemo(
    () => surveillance ? resoudreSignataireChecklist(surveillance, 'pac', contexteSignaturesPac) : null,
    [surveillance, contexteSignaturesPac],
  );
  const pacComplet = useMemo(
    () => surveillance ? estChecklistSignee(surveillance, 'pac', contexteSignaturesPac) : false,
    [surveillance, contexteSignaturesPac],
  );
  const effectifSigned = isSigned || pacComplet;
  const signaturePac = surveillance
    ? signaturesChecklist(surveillance, 'pac').slice().reverse()[0]
    : undefined;
  const peutSignerPac = !!attenduPac && signatureAutorisee(attenduPac, user?.id);
  const raisonSignatureReserveePac = attenduPac
    ? `Signature réservée à : ${attenduPac.libelle}`
    : 'Signataire non autorisé pour cette checklist';

  useEffect(() => {
    if (pacComplet) setIsSigned(true);
  }, [pacComplet]);


  // Détection offline
  useEffect(() => {
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    setIsOffline(!navigator.onLine);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Écarts à PAC accepté (retard-accepté inclus — règle canonique
  // releveChecklistPAC). Exclut les écarts de certification/homologation
  // non terminée.
  const ecartsPACAcceptes = useMemo(() => {
    return ecarts.filter(e =>
      e.aerodrome_id === aerodromeId &&
      releveChecklistPAC(e) &&
      !isEcartProcessusActif(e.surveillance_id, aerodromeId, certifications, homologations)
    )
  }, [ecarts, aerodromeId, certifications, homologations])

  // Exemptions accordées et actives (même règle que getExemptionsActives) :
  // seules les mesures des exemptions réellement accordées sont suivies.
  const exemptionsActives = useMemo(() => {
    const now = new Date();
    return (exemptions || []).filter(e =>
      e.aerodrome_id === aerodromeId &&
      e.statut === 'active' &&
      estExemptionActive(e, now)
    );
  }, [exemptions, aerodromeId]);

  // Index des écarts pour rappeler l'écart lié à chaque exemption.
  const ecartParId = useMemo(
    () => new Map((ecarts || []).map(e => [e.id, e])),
    [ecarts],
  );

  // Initialisation des items
  useEffect(() => {
    const items: ItemVerification[] = [];
    let itemCounter = 0

    // 1. Actions PAC à échéance vérifiable (échue ou dans la fenêtre
    // d'anticipation du risque — lib/domaines.ts, pas de 30 j en dur).
    for (const ec of ecartsPACAcceptes) {
      if (!ec.pac?.actions) continue
      ec.pac.actions.forEach((action: any, idx: number) => {
        if (!estEcheanceVerifiable(action.date_prevue, ec.niveau_risque)) return

        const coherenceAction = getOACICoherent(ec as any);
        items.push({
          id: `pac-${Date.now()}-${itemCounter}`,
          type: 'action_pac',
          domaine: (ec as any).domaine as DomaineCode | undefined,
          source_id: `action-${idx}`,
          reference: ec.reference,
          description: action.description,
          responsable: action.responsable,
          date_prevue: action.date_prevue,
          livrables: action.livrables || [],
          statut_origine: action.status || 'planifie',
          ordre: itemCounter++,
          ecart_libelle: ec.libelle,
          ecart_niveau_risque: coherenceAction.niveau || ec.niveau_risque,
          ecart_niveau_maturite: ec.domaine === 'SGS' ? (maturiteEcart(ec, evaluationSgsEcart(ec, surveillances as any)) || undefined) : undefined,
          ecart_cellule_oaci: coherenceAction.cellule || undefined,
          prediction: (() => { const d = new Date(action.date_prevue); return (!isNaN(d.getTime()) && d.getTime() < Date.now()) ? 'NS' : 'NV' })(),
          confiance: (() => { const d = new Date(action.date_prevue); return !isNaN(d.getTime()) ? 85 : 40 })(),
          justification: 'Basé sur l\'historique des vérifications précédentes',
        });
      });
    }

    // 1b. Preuves soumises en attente : à vérifier sur site en priorité
    // (le cas le plus important — l'exploitant affirme que c'est fait).
    for (const ec of ecartsPACAcceptes) {
      if (ec.statut !== 'preuves_soumises') continue
      const fichiers = ec.preuves?.fichiers || []
      const depotLe = ec.preuves?.soumis_le ? formatDateCourte(ec.preuves.soumis_le) : 'date inconnue'
      const coherencePreuve = getOACICoherent(ec as any);
      items.push({
        id: `preuve-${Date.now()}-${itemCounter}`,
        type: 'verification_preuve',
        domaine: (ec as any).domaine as DomaineCode | undefined,
        source_id: `preuves-${ec.id}`,
        reference: ec.reference,
        description: `Vérifier sur site les preuves déposées le ${depotLe} (${fichiers.length} fichier(s) : ${fichiers.slice(0, 3).map(f => f.nom).join(', ') || 'sans détail'})`,
        responsable: ec.preuves?.soumis_par || '',
        date_prevue: ec.validation_preuves?.deadline || ec.delai_regularisation,
        statut_origine: 'preuves_soumises',
        ordre: itemCounter++,
        ecart_libelle: ec.libelle,
        ecart_niveau_risque: coherencePreuve.niveau || ec.niveau_risque,
        ecart_niveau_maturite: ec.domaine === 'SGS' ? (maturiteEcart(ec, evaluationSgsEcart(ec, surveillances as any)) || undefined) : undefined,
        ecart_cellule_oaci: coherencePreuve.cellule || undefined,
        justification: 'Preuves en attente de validation — vérification terrain requise avant clôture',
        confiance: 90,
      });
    }

    // 2. Ajouter les mesures d'atténuation des exemptions actives
    let mesureIdx = 0;
    for (const exemption of exemptionsActives) {
      for (const mesure of exemption.mesures || []) {
        if (mesure.statut !== 'realisee') {
          const domainesExemption = (exemption.domaines_concerne || []) as DomaineCode[];
          const porteeSurveillance = surveillance?.portee || [];
          // Multi-domaines : privilégier un domaine couvert par la portée de
          // la surveillance, sinon le premier domaine de l'exemption.
          const dom = domainesExemption.find(d =>
            porteeSurveillance.length === 0 || porteeSurveillance.includes(d)
          ) ?? domainesExemption[0];
          items.push({
            id: `mesure-${exemption.id}-${mesureIdx}`,
            type: 'mesure_atténuation',
            domaine: dom,
            source_id: mesure.id,
            reference: exemption.reference,
            description: mesure.description,
            responsable: mesure.responsable,
            date_prevue: mesure.date_fin_prevue,
            statut_origine: mesure.statut,
            exemption_id: exemption.id,
            ordre: 100 + mesureIdx,
            efficacite_suggeree: 70,
            impact_c3_suggere: 20,
            justification: 'Mesure corrective standard - impact estimé modéré',
            confiance: 75,
          });
          mesureIdx++;
        }
      }
    }

    // Tri : le retard prime toujours, le risque tranche, puis l'échéance.
    // Les mesures d'exemptions (autre famille) restent après les items PAC.
    const estMesureExemption = (i: ItemVerification) => i.type === 'mesure_atténuation'
    const estEnRetardItem = (i: ItemVerification) => {
      const t = new Date(i.date_prevue || '').getTime()
      return !isNaN(t) && t < Date.now()
    }
    const echeanceOuInfini = (i: ItemVerification) => {
      const t = new Date(i.date_prevue || '').getTime()
      return isNaN(t) ? Number.POSITIVE_INFINITY : t
    }
    items.sort((a, b) => {
      if (estMesureExemption(a) !== estMesureExemption(b)) return estMesureExemption(a) ? 1 : -1
      const retard = Number(estEnRetardItem(b)) - Number(estEnRetardItem(a))
      if (retard !== 0) return retard
      const risque = (PRIORITE_RISQUE[b.ecart_niveau_risque || ''] ?? 0) - (PRIORITE_RISQUE[a.ecart_niveau_risque || ''] ?? 0)
      if (risque !== 0) return risque
      return echeanceOuInfini(a) - echeanceOuInfini(b)
    })
    items.forEach((item, idx) => { item.ordre = idx })

    setChecklistData(prev => {
      // Restaure les résultats persistés (surveillance.checklist_pac) et préserve la saisie courante.
      // Les items sont reconstruits depuis les écarts/exemptions : on les réassocie par identité stable
      // (source_id + reference) pour ne pas perdre les évaluations d'une session précédente.
      const saved = surveillance?.checklist_pac as any;
      const savedItems = Array.isArray(saved?.items) ? (saved.items as unknown as ItemVerification[]) : [];
      const itemKey = (i: ItemVerification) => `${i.source_id}::${i.reference}`;
      const savedMap = new Map(savedItems.map(i => [itemKey(i), i]));
      const prevMap = new Map((prev?.items || []).map(i => [itemKey(i), i]));

      const merged = items.map(i => {
        const prevItem = prevMap.get(itemKey(i)) || savedMap.get(itemKey(i));
        if (!prevItem) return i;
        return {
          ...i,
          id: prevItem.id ?? i.id,
          resultat: prevItem.resultat,
          observation: prevItem.observation,
          observation_stylus_data: prevItem.observation_stylus_data,
          preuves: prevItem.preuves,
          modified_by: (prevItem as ItemVerification).modified_by,
          evaluation_action: prevItem.evaluation_action,
          risque_residuel: prevItem.risque_residuel,
          risque_residuel_oaci: prevItem.risque_residuel_oaci,
          efficacite_validee: prevItem.efficacite_validee,
          commentaire_feedback: prevItem.commentaire_feedback,
          prediction: prevItem.prediction ?? i.prediction,
          confiance: prevItem.confiance ?? i.confiance,
          justification: prevItem.justification ?? i.justification,
          prefill: prevItem.prefill ?? i.prefill,
          alerte: prevItem.alerte ?? i.alerte,
        };
      });

      const totalItems = merged.length;
      // Terminés : valides OU NV motivés (lecture store directe : effet à closure figée).
      const stInit = useAppStore.getState();
      const itemsVerifies = merged.filter(i => estItemTermine(i, stInit.inspecteurs || [], stInit.utilisateurs || [])).length;
      const progression = totalItems > 0 ? Math.round((itemsVerifies / totalItems) * 100) : 0;

      return {
        ...prev,
        id: prev?.id ?? `checklist-${Date.now()}`,
        aerodrome_id: aerodromeId,
        aerodrome_nom: aerodromeNomPAC,
        items: merged,
        observations_generales: prev?.observations_generales ?? saved?.observations_generales ?? '',
        progression,
        isSigned: prev?.isSigned ?? false,
        evaluations_pac: prev?.evaluations_pac ?? saved?.evaluations_pac ?? {},
        evaluations_mesures: prev?.evaluations_mesures ?? saved?.evaluations_mesures ?? {},
        exemptions_actives: exemptionsActives.map(e => ({ id: e.id, reference: e.reference })),
        ecart_concerne: ecartsPACAcceptes.length > 0 ? (() => {
          const ec = ecartsPACAcceptes[0];
          const coherenceOaci = getOACICoherent(ec as any);
          return {
            id: ec.id,
            reference: ec.reference,
            libelle: ec.libelle,
            niveau: coherenceOaci.niveau || ec.niveau_risque,
            domaine: ec.domaine,
            niveau_maturite: ec.domaine === 'SGS'
              ? (maturiteEcart(ec, evaluationSgsEcart(ec, surveillances as any)) || undefined)
              : undefined,
            cellule_oaci: coherenceOaci.cellule || undefined,
          };
        })() : undefined,
      } as ChecklistMixteData;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ecartsPACAcceptes, exemptionsActives, aerodromeId, aerodromeNomPAC, surveillance?.portee]);

  // Générer les suggestions
  useEffect(() => {
    if (checklistData && !readOnly && !effectifSigned) {
      const pacSuggestions = checklistData.items
        .filter(item => item.type === 'action_pac' && !item.resultat && item.prediction === 'SA' && (item.confiance || 0) >= 70)
        .map(item => ({
          itemId: item.id,
          description: item.description,
          justification: item.justification || 'Conforme lors des vérifications précédentes',
          confiance: item.confiance || 0,
        }));
      setSuggestionsPAC(pacSuggestions);

      const mesuresSuggestions = checklistData.items
        .filter(item => item.type === 'mesure_atténuation' && !item.resultat && (item.efficacite_suggeree || 0) >= 70)
        .map(item => ({
          itemId: item.id,
          description: item.description,
          justification: item.justification || 'Mesure jugée efficace par le système',
          confiance: item.confiance || 70,
        }));
      setSuggestionsMesures(mesuresSuggestions);
    }
  }, [checklistData, readOnly, effectifSigned]);

  // Mettre à jour la progression
  // R2 — validité des résultats (brouillons observateurs exclus des comptes).
  const profilRisquePAC = useOptimizedStore(s => s.profilsRisque)?.[aerodromeId];
  const estValidePAC = useCallback((item: ItemVerification) =>
    estResultatValide(item, fichesInspecteursPAC, utilisateursPAC),
  [fichesInspecteursPAC, utilisateursPAC]);

  const updateProgression = useCallback((items: ItemVerification[]) => {
    const total = items.length;
    // Terminé = valide OU NV motivé. Brouillon et NV muet = travail restant.
    const verifies = items.filter(i => estItemTermine(i, fichesInspecteursPAC, utilisateursPAC)).length;
    const progression = total > 0 ? Math.round((verifies / total) * 100) : 0;
    setChecklistData(prev => prev ? { ...prev, items, progression } : null);
  }, [fichesInspecteursPAC, utilisateursPAC]);

  // Handlers
  const updateEvaluationPac = useCallback((reference: string, patch: Partial<EvaluationPacSuivi>) => {
    setChecklistData(prev => {
      if (!prev) return prev;
      const courant = prev.evaluations_pac?.[reference] || {};
      return {
        ...prev,
        evaluations_pac: {
          ...(prev.evaluations_pac || {}),
          [reference]: { ...courant, ...patch },
        },
      };
    });
  }, []);

  const updateEvaluationMesure = useCallback((reference: string, patch: Partial<EvaluationPacSuivi>) => {
    setChecklistData(prev => {
      if (!prev) return prev;
      const courant = prev.evaluations_mesures?.[reference] || {};
      return {
        ...prev,
        evaluations_mesures: {
          ...(prev.evaluations_mesures || {}),
          [reference]: { ...courant, ...patch },
        },
      };
    });
  }, []);

  const handleUpdateItem = useCallback((updatedItem: ItemVerification) => {
    setChecklistData(prev => {
      if (!prev) return prev;
      // R2 — seul un changement de résultat restampe l'auteur.
      const ancien = prev.items.find(i => i.id === updatedItem.id);
      const auteur = ancien && ancien.resultat === updatedItem.resultat
        ? (updatedItem.modified_by || ancien.modified_by || '')
        : (user?.id || updatedItem.modified_by || '');
      const stamped = { ...updatedItem, modified_by: auteur };
      const newItems = prev.items.map(i => i.id === updatedItem.id ? stamped : i);
      updateProgression(newItems);
      return { ...prev, items: newItems };
    });
    // Réévaluation d'une mesure d'atténuation en surveillance continue :
    // reporter le résultat et l'efficacité sur l'exemption pour recalcul du
    // risque (C3) et suivi des mesures (sans attendre la clôture).
    if (updatedItem.type === 'mesure_atténuation' && updatedItem.exemption_id && updatedItem.source_id) {
      const patch: Record<string, unknown> = {
        dernier_evenement_surveillance_id: surveillanceId,
      };
      if (updatedItem.resultat === 'SA' || updatedItem.resultat === 'NS' || updatedItem.resultat === 'NV') {
        patch.dernier_resultat_mise_oeuvre = updatedItem.resultat;
      }
      if (typeof updatedItem.efficacite_validee === 'number') {
        patch.efficacite_validee = updatedItem.efficacite_validee;
      }
      if (updatedItem.resultat === 'SA') {
        patch.statut = 'realisee';
        if (!updatedItem.efficacite_validee) patch.date_fin_reelle = new Date().toISOString().slice(0, 10);
      } else if (updatedItem.resultat === 'NS') {
        const echeance = updatedItem.date_prevue ? new Date(updatedItem.date_prevue).getTime() : NaN;
        patch.statut = !isNaN(echeance) && echeance < Date.now() ? 'en_retard' : 'en_cours';
      }
      updateMesureAtténuation(updatedItem.exemption_id, updatedItem.source_id, patch as any);
    }
  }, [updateProgression, user?.id, surveillanceId, updateMesureAtténuation]);

  const handleAddFile = useCallback((itemId: string, file: Preuve) => {
    setChecklistData(prev => {
      if (!prev) return prev;
      const newItems = prev.items.map(i =>
        i.id === itemId
          ? { ...i, preuves: [...(i.preuves || []), file] }
          : i
      );
      return { ...prev, items: newItems };
    });
  }, []);

  const handleDeleteFile = useCallback((itemId: string, fileId: string) => {
    setChecklistData(prev => {
      if (!prev) return prev;
      const newItems = prev.items.map(i =>
        i.id === itemId
          ? { ...i, preuves: i.preuves?.filter(p => p.id !== fileId) || [] }
          : i
      );
      return { ...prev, items: newItems };
    });
  }, []);

  const handleValidateEfficacite = useCallback((itemId: string, efficacite: number) => {
    addNotification({
      user_id: user?.id || '',
      type: 'success',
      title: 'Efficacité validée',
      message: `Efficacité de la mesure enregistrée: ${efficacite}%`,
      canal: 'in_app',
    });
  }, [user, addNotification]);

  const handleSaveObservations = useCallback((observations: string) => {
    setChecklistData(prev => prev ? { ...prev, observations_generales: observations } : null);
    setLastSaved(new Date());
    addNotification({
      user_id: user?.id || '',
      type: 'success',
      title: 'Observations sauvegardées',
      message: 'Les observations générales ont été sauvegardées',
      canal: 'in_app',
    });
  }, [user, addNotification]);

  // Auto-save
  useEffect(() => {
    const interval = setInterval(() => {
      if (checklistData && !readOnly && !effectifSigned) {
        setLastSaved(new Date());
        onSave?.(checklistData);
      }
    }, 2000);
    return () => clearInterval(interval);
  }, [checklistData, readOnly, effectifSigned, onSave]);

  // Accepter toutes les suggestions PAC
  const handleAcceptAllSuggestionsPAC = () => {
    setChecklistData(prev => {
      if (!prev) return prev;
      const newItems: ItemVerification[] = prev.items.map(item => {
        const suggestion = suggestionsPAC.find(s => s.itemId === item.id);
        if (suggestion && !item.resultat && item.type === 'action_pac') {
          return { ...item, resultat: 'SA' as const, prefill: true };
        }
        return item;
      });
      updateProgression(newItems);
      return { ...prev, items: newItems };
    });
    for (const s of suggestionsPAC) {
      inspecteurMonitoring.enregistrer({ capacite: 'ecart', action: 'acceptee', aerodromeId, surveillanceId, confiance: s.confiance, inspecteurId: user?.id })
    }
    setSuggestionsPAC([]);
    addNotification({
      user_id: user?.id || '',
      type: 'success',
      title: 'Prédictions appliquées',
      message: `${suggestionsPAC.length} prédiction(s) appliquée(s)`,
      canal: 'in_app',
    });
  };

  // Accepter toutes les suggestions mesures
  const handleAcceptAllSuggestionsMesures = () => {
    setChecklistData(prev => {
      if (!prev) return prev;
      const newItems: ItemVerification[] = prev.items.map(item => {
        const suggestion = suggestionsMesures.find(s => s.itemId === item.id);
        if (suggestion && !item.resultat && item.type === 'mesure_atténuation') {
          return { ...item, resultat: 'SA' as const, prefill: true };
        }
        return item;
      });
      updateProgression(newItems);
      return { ...prev, items: newItems };
    });
    for (const s of suggestionsMesures) {
      inspecteurMonitoring.enregistrer({ capacite: 'ecart', action: 'acceptee', aerodromeId, surveillanceId, confiance: s.confiance, inspecteurId: user?.id })
    }
    setSuggestionsMesures([]);
    addNotification({
      user_id: user?.id || '',
      type: 'success',
      title: 'Suggestions appliquées',
      message: `${suggestionsMesures.length} suggestion(s) d\'efficacité appliquée(s)`,
      canal: 'in_app',
    });
  };

  const handleIgnoreSuggestionsPAC = () => {
    for (const s of suggestionsPAC) {
      inspecteurMonitoring.enregistrer({ capacite: 'ecart', action: 'rejetee', aerodromeId, surveillanceId, confiance: s.confiance, inspecteurId: user?.id })
    }
    setSuggestionsPAC([]);
  };

  const handleIgnoreSuggestionsMesures = () => {
    for (const s of suggestionsMesures) {
      inspecteurMonitoring.enregistrer({ capacite: 'ecart', action: 'rejetee', aerodromeId, surveillanceId, confiance: s.confiance, inspecteurId: user?.id })
    }
    setSuggestionsMesures([]);
  };

  // Calcul du statut de clôture de l'écart (R2 : évaluations brouillons exclues).
  const ecartClosureStatus = useMemo((): EcartClosureStatus | null => {
    if (!checklistData) return null;
    const pacItems = checklistData.items.filter(i => i.type === 'action_pac' && estValidePAC(i));
    if (pacItems.length === 0) return null;
    const evaluations = pacItems.map(i => i.evaluation_action);
    return computeEcartClosureStatus(evaluations);
  }, [checklistData, estValidePAC]);

  // Signature — même principe partout : signable dès que TOUS les items sont
  // évalués (SA/NS ou NV motivé). Le statut de clôture de l'écart reste une
  // information métier, il ne bloque pas la signature de la vérification.
  const handleSign = () => {
    if (!peutSignerPac) {
      addNotification({
        user_id: user?.id || '',
        type: 'warning',
        title: 'Signature non autorisée',
        message: raisonSignatureReserveePac,
        canal: 'in_app',
      });
      return;
    }
    if (checklistData && checklistData.progression < 100) {
      addNotification({
        user_id: user?.id || '',
        type: 'warning',
        title: 'Vérification incomplète',
        message: `${100 - checklistData.progression}% des points de vérification non vérifiés`,
        canal: 'in_app',
      });
      return;
    }
    // NV sans motif : on ne signe pas sans savoir pourquoi ce n'est pas vérifié.
    if (checklistData) {
      const nonTermines = checklistData.items.filter(i =>
        !estItemTermine(i, fichesInspecteursPAC, utilisateursPAC));
      const nvSansMotif = checklistData.items.filter(i =>
        (i.resultat || '').toUpperCase() === 'NV' &&
        !(i.observation || '').trim() && !(i.observation_stylus_data || '').trim()).length;
      if (nonTermines.length > 0 && nvSansMotif === 0) {
        addNotification({
          user_id: user?.id || '',
          type: 'warning',
          title: 'Vérification incomplète',
          message: `${nonTermines.length} point(s) de vérification restent à évaluer avant de signer`,
          canal: 'in_app',
        });
        return;
      }
      if (nvSansMotif > 0) {
        addNotification({
          user_id: user?.id || '',
          type: 'warning',
          title: 'Motifs manquants',
          message: `${nvSansMotif} point(s) de vérification NV sans motif — dites pourquoi chaque point n'est pas vérifié avant de signer`,
          canal: 'in_app',
        });
        return;
      }

      // Règles d'évaluation PAC : observation dans tous les cas, preuve + tous
      // les critères pour Réalisé/En cours.
      const itemsIncomplets = checklistData.items
        .map(i => ({ ref: i.reference || i.description, d: diagnostiquerItemPac(i) }))
        .filter(x => x.d.messages.length > 0);
      if (itemsIncomplets.length > 0) {
        const premier = itemsIncomplets[0];
        addNotification({
          user_id: user?.id || '',
          type: 'warning',
          title: 'Évaluation incomplète',
          message: `${itemsIncomplets.length} item(s) à compléter — ${premier.ref} : ${premier.d.messages.join(' ')}`,
          canal: 'in_app',
        });
        return;
      }

      // Fin d'évaluation PAC obligatoire : conclusion SA/NS + suite donnée au PAC.
      const syntheseSign = construireSynthesePac({ checklistPac: checklistData, ecarts });
      const manquesSign = evaluationsPacManquantes(syntheseSign);
      const manquesMesuresSign = syntheseSign.parExemption.filter(g => g.progression.total > 0 && !g.evaluation?.conclusion);
      if (manquesMesuresSign.length > 0) {
        addNotification({
          user_id: user?.id || '',
          type: 'warning',
          title: 'Évaluation des mesures à compléter',
          message: `Renseignez la conclusion SA/NS des mesures d’atténuation avant de signer : ${manquesMesuresSign.map(g => g.reference).join(', ')}`,
          canal: 'in_app',
        });
        return;
      }
      if (manquesSign.length > 0) {
        const details = manquesSign.map(m => {
          const manques: string[] = [];
          if (m.manqueConclusion) manques.push('conclusion SA/NS');
          if (m.manqueSuite) manques.push('suite donnée');
          return `${m.reference} (${manques.join(', ')})`;
        }).join(' ; ');
        addNotification({
          user_id: user?.id || '',
          type: 'warning',
          title: 'Évaluation PAC à compléter',
          message: `Renseignez la conclusion et la suite donnée au PAC avant de signer : ${details}`,
          canal: 'in_app',
        });
        return;
      }
    }

    setSignatureDialogOpen(true);
  };

  const onSignatureSave = async (signatureUrl: string) => {
    setSignatureDialogOpen(false);
    // Persister la checklist avant signature (détection des checklists utilisées).
    if (checklistData) await onSave?.(checklistData);

    // R2 : évaluations brouillons exclues du score. Les mesures d'atténuation
    // sont évaluées avec les mêmes critères que les actions correctives.
    const stSign = useAppStore.getState();
    const pacItems = checklistData?.items.filter(
      i => (i.type === 'action_pac' || i.type === 'mesure_atténuation')
        && estResultatValide(i, stSign.inspecteurs || [], stSign.utilisateurs || [])
    ) || [];
    const evaluees = pacItems.filter(i => i.evaluation_action && i.evaluation_action.decision !== 'non_evaluee');
    const scorePAC = evaluees.length > 0
      ? Math.round(evaluees.reduce((sum, i) => sum + i.evaluation_action!.score, 0) / evaluees.length)
      : (checklistData?.progression || 0);

    // Action centrale du store (fusion signatures + avancement statut)
    const res = await useAppStore.getState().signerChecklistSurveillance(surveillanceId, {
      signataire_id: user?.id || '',
      signataire_nom: `${user?.prenom || ''} ${user?.nom || ''}`,
      signature_url: signatureUrl,
      score_global: scorePAC,
      checklist: 'pac',
    });
    if (!res.ok) {
      addNotification({
        user_id: user?.id || '',
        type: 'danger',
        title: 'Signature refusée',
        message: res.raison || 'La signature de la mise en œuvre PAC a échoué.',
        canal: 'in_app',
      });
      return;
    }
    setIsSigned(true);

    // Conclusion SA d'un PAC = écart clôturé (même règle que le suivi des écarts).
    if (checklistData) {
      const syntheseApres = construireSynthesePac({ checklistPac: checklistData, ecarts });
      const stApres = useAppStore.getState();
      for (const groupe of syntheseApres.parEcart) {
        const evaluationPac = syntheseApres.evaluations[groupe.reference] || groupe.evaluation || {};
        if (evaluationPac.conclusion !== 'SA') continue;
        const ecart = (stApres.ecarts || []).find(e => e.reference === groupe.reference && e.statut !== 'cloture');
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
          description: 'Écart clôturé — conclusion PAC satisfaisante (SA)',
        });
      }
    }

    const { recalculerProfilRisque } = useAppStore.getState();
    await recalculerProfilRisque(aerodromeId);

    onComplete?.();
    addNotification({
      user_id: user?.id || '',
      type: 'success',
      title: 'Vérification PAC signée',
      message: 'La checklist de mise en œuvre PAC a été signée et validée',
      canal: 'in_app',
    });
  };

  // Calcul des stats : terminés = valides OU NV motivés ; le reste = à vérifier.
  const stats = useMemo(() => {
    if (!checklistData) return { total: 0, sa: 0, ns: 0, nv: 0, progression: 0 };

    const total = checklistData.items.length;
    const valides = checklistData.items.filter(i => estValidePAC(i));
    const sa = valides.filter(i => i.resultat === 'SA').length;
    const ns = valides.filter(i => i.resultat === 'NS').length;
    const nv = checklistData.items.filter(i => !estItemTermine(i, fichesInspecteursPAC, utilisateursPAC)).length;

    return { total, sa, ns, nv, progression: checklistData.progression };
  }, [checklistData, estValidePAC, fichesInspecteursPAC, utilisateursPAC]);

  // Carte « traités / restants » (même pattern que la checklist standard) :
  // l'inspecteur voit ce qui reste et saute direct à l'item.
  const restants = useMemo(() => {
    if (!checklistData) return [];
    // Restant = non terminé : ni valide, ni NV motivé.
    return checklistData.items
      .filter(i => !estItemTermine(i, fichesInspecteursPAC, utilisateursPAC))
      .map(i => {
        const estNvMuet = (i.resultat || '').toUpperCase() === 'NV';
        return {
          id: i.id,
          ref: i.reference,
          texte: (i.description || ''),
          famille: i.type === 'action_pac' ? 'Action' : i.type === 'verification_preuve' ? 'Preuve' : 'Mesure',
          brouillon: !estNvMuet && !!i.resultat,
          aMotiver: estNvMuet,
        };
      });
  }, [checklistData, fichesInspecteursPAC, utilisateursPAC]);

  const allerAItem = useCallback((id: string) => {
    document.getElementById(`pac-item-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, []);

  if (!checklistData) {
    return (
      <Card className="text-center text-muted-foreground">
        <AlertCircle className="w-12 h-12 mx-auto mb-4 opacity-30" />
        <p className="text-body">Aucun élément à vérifier</p>
        <p className="text-xs text-muted-foreground mt-2">
          Aucun PAC actif ni exemption avec mesures actives
        </p>
      </Card>
    );
  }

  // Famille PAC : actions + vérifications de preuves (même mission terrain).
  const hasPACItems = checklistData.items.some(i => i.type === 'action_pac' || i.type === 'verification_preuve');
  const hasMesureItems = checklistData.items.some(i => i.type === 'mesure_atténuation');
  const synthesePac = construireSynthesePac({ checklistPac: checklistData, ecarts });
  const progressionActionsPac = synthesePac.actions;
  const progressionMesuresPac = synthesePac.mesures;
  const manquesEvaluationPac = evaluationsPacManquantes(synthesePac);
  const manquesEvaluationMesures = synthesePac.parExemption.filter(g => g.progression.total > 0 && !g.evaluation?.conclusion);

  return (
    <div className="space-y-6" data-role={userRole} data-module="checklist-pac">

      {/* En-tête */}
      <Card variant="level" levelColor="success">
        <div className="flex items-center justify-between flex-wrap gap-4 mb-4">
          <div className="flex items-center gap-2">
            <div className="p-2 bg-success-soft rounded-lg">
              <ClipboardList className="w-5 h-5 text-success" />
            </div>
            <div>
              <p className="text-xs text-muted-foreground">
                {hasPACItems && hasMesureItems
                  ? 'VÉRIFICATION MIXTE'
                  : hasPACItems
                    ? 'MISE EN ŒUVRE PAC'
                    : 'MESURES D\'ATTÉNUATION'}
              </p>
              <p className="font-bold text-small">
                {hasPACItems && hasMesureItems
                  ? 'Vérification des actions PAC et mesures d\'atténuation'
                  : hasPACItems
                    ? 'Vérification terrain des actions correctives'
                    : 'Suivi des mesures d\'atténuation des exemptions'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {isOffline ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-warning-soft text-warning border border-warning/20">
                <WifiOff className="w-3 h-3" />
                Hors ligne
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[12px] font-medium bg-success-soft text-success border border-success/20">
                <Wifi className="w-3 h-3" />
                En ligne
              </span>
            )}
            {lastSaved && (
              <span className="text-xs text-muted-foreground">
                Sauvegardé à {lastSaved.toLocaleTimeString()}
              </span>
            )}
          </div>
        </div>

        {/* Informations */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="flex items-center gap-2">
            <MapPin className="w-5 h-5 text-success" />
            <div>
              <p className="text-xs text-muted-foreground">Aérodrome</p>
              <p className="font-medium">{checklistData.aerodrome_nom}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Calendar className="w-5 h-5 text-success" />
            <div>
              <p className="text-xs text-muted-foreground">Date de vérification</p>
              <p className="font-medium">{new Date().toLocaleDateString('fr-FR')}</p>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2 mt-3">
          <Users className="w-5 h-5 text-success" />
          <div>
            <p className="text-xs text-muted-foreground">Équipe</p>
            <EquipeNoms surveillanceId={surveillanceId} />
          </div>
        </div>

      </Card>

      {/* Barre de progression */}
      <Card>
        <div className="space-y-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-4 flex-wrap">
              <span className="text-small font-medium">Total: {stats.total}</span>
              <div className="flex items-center gap-2">
                <span className="badge success text-[12px]">SA: {stats.sa}</span>
                <span className="badge danger text-[12px]">NS: {stats.ns}</span>
                <span className="badge warning text-[12px]">À vérifier: {stats.nv}</span>
              </div>
            </div>
            <div className="flex items-center gap-4">
              <span className="text-small">Progression: {stats.progression}%</span>
              <button
                type="button"
                onClick={() => setShowGuide(true)}
                className="btn btn-sm px-3 py-1 btn-ghost"
                title="Guide d’évaluation PAC : règles, preuves, observations, critères et exemples"
              >
                <BookOpen className="w-4 h-4" /> Guide d’évaluation
              </button>
              {!readOnly && !effectifSigned && (
                <button type="button" onClick={() => onSave?.(checklistData)} className="btn btn-sm px-3 py-1 btn-secondary">
                  <Save className="w-4 h-4" />
                  Sauvegarder
                </button>
              )}
            </div>
          </div>
          <div className="flex items-center gap-3">
            <div className="progress h-2 flex-1">
              <div className="progress-bar progress-fill" style={{ '--pf': stats.progression } as React.CSSProperties} />
            </div>
            <span className="text-small font-medium w-12">{stats.progression}%</span>
          </div>

          {/* Progression pondérée : actions correctives (global) et mesures
              d'atténuation calculées séparément. */}
          <div className="border-t border-border pt-3 grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="rounded-lg border border-brand/20 bg-brand-soft/30 p-3">
              <ProgressionMiseOeuvre
                progression={progressionActionsPac}
                libelle="Progression des actions correctives (PAC)"
              />
            </div>
            <div className="rounded-lg border border-warning/20 bg-warning-soft/30 p-3">
              <ProgressionMiseOeuvre
                progression={progressionMesuresPac}
                libelle="Progression des mesures d’atténuation (calculée à part)"
              />
            </div>
          </div>
        </div>
      </Card>

      {/* Traités / restants : saut direct à l'item (pattern checklist standard) */}
      {restants.length > 0 && (
        <Card className="overflow-hidden">
          <details className="rounded-lg border border-warning/30 bg-warning/5 p-2">
            <summary className="text-xs font-semibold cursor-pointer">
              ⚠ Restants à vérifier ({restants.length}) — cliquer pour aller à l’item
            </summary>
            <div className="mt-1 space-y-0.5 max-h-56 overflow-y-auto">
              {restants.slice(0, 50).map(r => (
                <button key={r.id} onClick={() => allerAItem(r.id)} title={`${r.texte} — Aller au point de vérification`}
                  className="w-full flex items-center gap-2 rounded px-2 py-1 text-left text-xs hover:bg-muted/40">
                  <span className="font-mono font-medium flex-shrink-0">{r.ref}</span>
                  <span className="text-muted-foreground truncate flex-1">{r.texte}</span>
                  {r.brouillon && (
                    <span className="text-[11px] font-semibold text-warning flex-shrink-0">Brouillon</span>
                  )}
                  {r.aMotiver && (
                    <span className="text-[11px] font-semibold text-warning flex-shrink-0">Motif requis</span>
                  )}
                  <span className="text-brand font-medium flex-shrink-0">{r.famille} →</span>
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
        if (!checklistData || checklistData.items.length === 0) return null;
        const itemsPlats = checklistData.items.map(i => ({
          id: i.id,
          ref: i.reference,
          texte: i.description,
          resultat: i.resultat,
          evalue: estValidePAC(i),
          observation: i.observation,
          directives: [],
        }));
        const coherence = veillerCoherenceChecklist({
          items: itemsPlats,
          niveauRisqueSite: profilRisquePAC?.niveau,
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
                  {coherence.nbEvalues} vérifié(s) • {coherence.tauxSansObservation}% sans observation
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

      {/* Statut de clôture de l'écart */}
      {ecartClosureStatus && ecartClosureStatus.totalActions > 0 && (
        <Card className={`border-2 ${ecartClosureStatus.decision === 'cloturable' ? 'border-success bg-success/5' : ecartClosureStatus.decision === 'non_cloturable' ? 'border-danger bg-danger/5' : ecartClosureStatus.decision === 'conditionnelle' ? 'border-warning bg-warning/5' : 'border-gray-300 bg-gray-50'}`}>
          <div className="flex items-center justify-between flex-wrap gap-3 mb-3">
            <div className="flex items-center gap-2">
              <Shield className={`w-5 h-5 ${ecartClosureStatus.decision === 'cloturable' ? 'text-success' : ecartClosureStatus.decision === 'non_cloturable' ? 'text-danger' : ecartClosureStatus.decision === 'conditionnelle' ? 'text-warning' : 'text-gray-400'}`} />
              <h3 className="font-semibold text-sm">Statut de clôture de l'écart</h3>
            </div>
            <span className={`inline-flex items-center px-3 py-1.5 rounded-full text-sm font-semibold border ${ecartClosureStatus.decision === 'cloturable' ? 'bg-success text-success-foreground border-success' : ecartClosureStatus.decision === 'non_cloturable' ? 'bg-danger text-danger-foreground border-danger' : ecartClosureStatus.decision === 'conditionnelle' ? 'bg-warning text-warning-foreground border-warning' : 'bg-gray-200 text-gray-700 border-gray-300'}`}>
              {ecartClosureStatus.decision === 'cloturable' ? '✅ ÉCART CLÔTURABLE' : ecartClosureStatus.decision === 'non_cloturable' ? '🔴 NON CLÔTURABLE' : ecartClosureStatus.decision === 'conditionnelle' ? '🟠 CLÔTURE CONDITIONNELLE' : '⚪ EN ATTENTE'}
            </span>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-3">
            <div className="text-center p-2 bg-white rounded-lg border">
              <p className="text-xs text-muted-foreground">Total actions</p>
              <p className="text-xl font-bold">{ecartClosureStatus.totalActions}</p>
            </div>
            <div className="text-center p-2 bg-success/10 rounded-lg border border-success/20">
              <p className="text-xs text-muted-foreground">Validées</p>
              <p className="text-xl font-bold text-success">{ecartClosureStatus.actionsValidees}</p>
            </div>
            <div className="text-center p-2 bg-warning/10 rounded-lg border border-warning/20">
              <p className="text-xs text-muted-foreground">Partielles</p>
              <p className="text-xl font-bold text-warning">{ecartClosureStatus.actionsPartielles}</p>
            </div>
            <div className="text-center p-2 bg-danger/10 rounded-lg border border-danger/20">
              <p className="text-xs text-muted-foreground">Non validées</p>
              <p className="text-xl font-bold text-danger">{ecartClosureStatus.actionsNonValidees}</p>
            </div>
            <div className="text-center p-2 bg-gray-100 rounded-lg border">
              <p className="text-xs text-muted-foreground">Non évaluées</p>
              <p className="text-xl font-bold">{ecartClosureStatus.actionsNonEvaluees}</p>
            </div>
          </div>

          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs text-muted-foreground">Score agrégé</p>
              <p className="text-2xl font-bold">{ecartClosureStatus.scoreAgrege}%</p>
            </div>
            <div className="flex items-center gap-3">
              {checklistData.ecart_concerne?.niveau && (
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] text-muted-foreground">
                    {checklistData.ecart_concerne.domaine === 'SGS' ? 'Maturité SGS :' : 'Risque résiduel :'}
                  </span>
                  <EcartNiveauBadge
                    ecart={{
                      domaine: checklistData.ecart_concerne.domaine,
                      niveau_risque: checklistData.ecart_concerne.niveau,
                      niveau_maturite: checklistData.ecart_concerne.niveau_maturite,
                    }}
                    className="text-[11px] font-bold"
                  />
                </div>
              )}
              <p className={`text-sm font-medium ${ecartClosureStatus.decision === 'non_cloturable' ? 'text-danger' : ecartClosureStatus.decision === 'conditionnelle' ? 'text-warning' : 'text-muted-foreground'}`}>
                {ecartClosureStatus.message}
              </p>
            </div>
          </div>
          {ecartClosureStatus.decision !== 'cloturable' && (
            <p className="text-xs text-muted-foreground mt-3 border-t border-border pt-2">
              Information métier : cette décision concerne la clôture de l’écart. La signature de la checklist
              reste possible dès que tous les items sont évalués ; la clôture suivra la procédure prévue.
            </p>
          )}
        </Card>
      )}

      {/* Suggestions PAC */}
      {suggestionsPAC.length > 0 && (
        <SuggestionsBanner
          suggestions={suggestionsPAC}
          onAcceptAll={handleAcceptAllSuggestionsPAC}
          onIgnore={handleIgnoreSuggestionsPAC}
          type="action_pac"
        />
      )}

      {/* Suggestions Mesures */}
      {suggestionsMesures.length > 0 && (
        <SuggestionsBanner
          suggestions={suggestionsMesures}
          onAcceptAll={handleAcceptAllSuggestionsMesures}
          onIgnore={handleIgnoreSuggestionsMesures}
          type="mesure_atténuation"
        />
      )}

      {/* Second regard AERORISQ : synthèse des points à revoir */}
      {(() => {
        if (!checklistData || readOnly) return null
        const concernes = checklistData.items.filter(item => veillerItemPACAction({
          resultat: item.resultat,
          observation: item.observation,
          preuves: item.preuves || [],
          efficacite: item.efficacite_validee ?? null,
          datePrevue: item.date_prevue || null,
          niveauEcart: (item as any).ecart_niveau_risque,
          risqueResiduel: item.risque_residuel || null,
        }).length > 0)
        if (concernes.length === 0) return null
        return (
          <div className="rounded-xl border border-warning/30 bg-warning/5 p-2.5 mb-4">
            <p className="text-xs font-semibold">
              Second regard AERORISQ : {concernes.length} item(s) à revoir —{' '}
              {concernes.slice(0, 8).map(i => i.reference).join(', ')}
              {concernes.length > 8 ? ` (+${concernes.length - 8})` : ''}
            </p>
            <p className="text-[11px] text-muted-foreground mt-0.5">Détails sous chaque carte concernée.</p>
          </div>
        )
      })()}

      {/* Deux parties distinctes dans la même checklist : actions correctives
          (évaluées par écart, avec progression et suite donnée au PAC) puis
          mesures d'atténuation (progression calculée à part). */}
      {(() => {
        const itemsActions = checklistData.items.filter(i => i.type !== 'mesure_atténuation');
        const itemsMesures = checklistData.items.filter(i => i.type === 'mesure_atténuation');
        const lectureSeule = readOnly || effectifSigned;
        const actionsParEcart = synthesePac.parEcart;

        const rendreEnteteSection = (
          titre: string,
          sousTitre: string,
          Icone: typeof ClipboardList,
          couleur: 'primary' | 'warning',
          compteur: number,
        ) => {
          const classesEntete = couleur === 'warning'
            ? 'bg-warning-soft/60 border-warning/20'
            : 'bg-brand-soft/60 border-brand/20';
          const classesIcone = couleur === 'warning' ? 'text-warning' : 'text-brand';
          return (
            <div className={`flex items-center justify-between gap-3 flex-wrap rounded-lg border px-3 py-2 ${classesEntete}`}>
              <div className="flex items-center gap-2 min-w-0">
                <Icone className={`w-4 h-4 flex-shrink-0 ${classesIcone}`} aria-hidden="true" />
                <div className="min-w-0">
                  <h2 className="ck-title font-semibold text-foreground">{titre}</h2>
                  <p className="ck-subtitle text-muted-foreground">{sousTitre}</p>
                </div>
              </div>
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-white text-foreground border border-border">
                {compteur} item(s)
              </span>
            </div>
          );
        };

        // ── Actions correctives : une évaluation PAC par écart ─────────────
        const rendreSectionActions = () => {
          if (actionsParEcart.length === 0) return null;
          return (
            <section className="space-y-3">
              {rendreEnteteSection(
                'Évaluation des actions correctives',
                'Vérification terrain des actions PAC et des preuves associées.',
                ClipboardList,
                'primary',
                itemsActions.length,
              )}
              {actionsParEcart.map((groupe, groupeIdx) => {
                const evaluation = synthesePac.evaluations[groupe.reference] || groupe.evaluation || {};
                const manque = manquesEvaluationPac.find(m => m.reference === groupe.reference);
                return (
                  <Card key={groupe.reference} className="overflow-hidden"
                    heading={<div className="flex items-center gap-2 flex-wrap">
                      <span className="inline-flex items-center justify-center w-8 h-7 rounded-md text-[13px] font-bold bg-brand text-brand-foreground">
                        {groupeIdx + 1}
                      </span>
                      <span className="code-oaci-badge text-[12px]">{groupe.reference}</span>
                      {groupe.domaine && (
                        <span className="badge outline text-[10px]">{groupe.domaine}</span>
                      )}
                      {(groupe.niveau_risque || groupe.niveau_maturite) && (
                        <EcartNiveauBadge
                          ecart={{
                            domaine: groupe.domaine,
                            niveau_risque: groupe.niveau_risque,
                            niveau_maturite: groupe.niveau_maturite,
                          }}
                          className="text-[11px] font-bold"
                        />
                      )}
                      {groupe.domaine !== 'SGS' && (
                        <IndiceRisqueOaci cellule={groupe.cellule_risque_oaci} niveau={groupe.niveau_risque} />
                      )}
                      <span className="ml-auto text-xs text-muted-foreground">
                        {groupe.progression.total} point(s)
                      </span>
                    </div>}
                  >
                    <div className="space-y-4">
                      <div className="space-y-2">
                        <p className="text-sm font-medium text-foreground">{groupe.libelle}</p>
                        <div className="rounded-lg border border-brand/20 bg-brand-soft/30 p-2.5">
                          <ProgressionMiseOeuvre
                            progression={groupe.progression}
                            libelle="Progression de la mise en œuvre — écart"
                            compact
                          />
                        </div>
                      </div>

                      <div className="space-y-4">
                        {groupe.items.map((item, idx) => (
                          <ItemCard
                            key={item.id}
                            item={item}
                            index={idx}
                            readOnly={lectureSeule}
                            onUpdate={handleUpdateItem}
                            onAddFile={handleAddFile}
                            onDeleteFile={handleDeleteFile}
                            onValidateEfficacite={handleValidateEfficacite}
                            modeSaisie={modeSaisie}
                          />
                        ))}
                      </div>

                      {/* Fin d'évaluation du PAC : conclusion SA/NS + suite donnée au PAC */}
                      <div className="border-t border-border pt-3 space-y-3">
                        <div>
                          <p className="text-sm font-semibold text-foreground mb-1.5">
                            Conclusion de l’évaluation PAC <span className="text-danger" aria-hidden="true">*</span>
                          </p>
                          <div className="flex flex-wrap gap-1.5" role="group" aria-label={`Conclusion de l’évaluation PAC — ${groupe.reference}`}>
                            {(['SA', 'NS'] as const).map(opt => {
                              const actif = evaluation.conclusion === opt;
                              const classesActif = opt === 'SA'
                                ? 'bg-success text-success-foreground border-success'
                                : 'bg-danger text-danger-foreground border-danger';
                              return (
                                <button
                                  key={opt}
                                  type="button"
                                  disabled={lectureSeule}
                                  aria-pressed={actif}
                                  onClick={() => !lectureSeule && updateEvaluationPac(groupe.reference, { conclusion: opt })}
                                  className={`px-3 py-1 rounded text-[12px] font-semibold border transition-colors disabled:cursor-default ${actif ? classesActif : 'bg-white text-foreground border-border hover:bg-muted/40'}`}
                                >
                                  {opt === 'SA' ? 'SA — Satisfaisant' : 'NS — Non satisfaisant'}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div>
                          <p className="text-sm font-semibold text-foreground mb-1.5">
                            Suite donnée au PAC <span className="text-danger" aria-hidden="true">*</span>
                          </p>
                          <div className="flex flex-wrap gap-1.5" role="group" aria-label={`Suite donnée au PAC — ${groupe.reference}`}>
                            {OPTIONS_SUITE_PAC.map(opt => {
                              const actif = evaluation.suite_donnee === opt.value;
                              return (
                                <button
                                  key={opt.value}
                                  type="button"
                                  disabled={lectureSeule}
                                  aria-pressed={actif}
                                  onClick={() => !lectureSeule && updateEvaluationPac(groupe.reference, { suite_donnee: opt.value })}
                                  className={`px-2.5 py-1 rounded text-[12px] font-semibold border transition-colors disabled:cursor-default ${actif ? 'bg-brand text-brand-foreground border-brand' : 'bg-white text-foreground border-border hover:bg-brand-soft'}`}
                                >
                                  {opt.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {!lectureSeule && manque && (
                          <p className="text-[11px] text-warning font-medium" role="status">
                            À compléter avant signature :{manque.manqueConclusion ? ' conclusion SA/NS' : ''}{manque.manqueConclusion && manque.manqueSuite ? ' ·' : ''}{manque.manqueSuite ? ' suite donnée au PAC' : ''}.
                          </p>
                        )}
                      </div>
                    </div>
                  </Card>
                );
              })}
            </section>
          );
        };

        // ── Mesures d'atténuation : section dédiée, progression séparée ─────
        const rendreSectionMesures = () => {
          if (itemsMesures.length === 0 && exemptionsActives.length === 0) return null;
          const groupes = grouperParDomaine(itemsMesures, 'SGS');
          return (
            <section className="space-y-3">
              {rendreEnteteSection(
                'Évaluation des mesures d’atténuation',
                'Mêmes critères d’évaluation que les actions correctives (réalisation, conformité, efficacité, pérennité, preuves, effets secondaires).',
                Shield,
                'warning',
                itemsMesures.length,
              )}

              {exemptionsActives.length > 0 && (
                <div className="space-y-2">
                  <div className="rounded-lg border border-warning/30 bg-warning-soft/40 px-3 py-2">
                    <ProgressionMiseOeuvre
                      progression={progressionMesuresPac}
                      libelle="Progression des mesures d’atténuation (calculée à part)"
                      compact
                    />
                  </div>
                  {exemptionsActives.map(ex => {
                    const ecart = ex.ecart_id ? ecartParId.get(ex.ecart_id) : undefined;
                    const coherenceEcart = ecart ? getOACICoherent(ecart as any) : null;
                    const echeance = ex.date_fin || ex.date_fin_prevue;
                    const mesuresAEvaluer = (ex.mesures || []).filter(m => m.statut !== 'realisee').length;
                    const progressionEx = synthesePac.parExemption.find(p => p.reference === ex.reference)?.progression;
                    const evaluationMesure = synthesePac.evaluationsMesures[ex.reference]
                      || synthesePac.parExemption.find(p => p.reference === ex.reference)?.evaluation
                      || {};
                    return (
                      <div key={ex.id} className="rounded-lg border border-warning/30 bg-warning-soft/40 px-3 py-2 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-semibold text-[12px] text-foreground">{ex.reference}</span>
                          {(ex.domaines_concerne || []).map(d => (
                            <span key={d} className="badge outline text-[10px]">{d}</span>
                          ))}
                          {echeance && (
                            <span className="text-[11px] text-muted-foreground">échéance : {formatDateCourte(echeance)}</span>
                          )}
                          <span className="text-[11px] text-muted-foreground">
                            {mesuresAEvaluer} mesure(s) à évaluer
                          </span>
                        </div>
                        {ecart && (
                          <div className="flex flex-wrap items-center gap-1.5 text-[12px] text-foreground">
                            <span className="font-semibold">Écart concerné :</span>
                            <span className="font-mono text-[11px]">{ecart.reference}</span>
                            <EcartNiveauBadge
                              ecart={{
                                domaine: ecart.domaine,
                                niveau_risque: coherenceEcart?.niveau || ecart.niveau_risque,
                                niveau_maturite: ecart.domaine === 'SGS'
                                  ? (maturiteEcart(ecart, evaluationSgsEcart(ecart, surveillances as any)) || undefined)
                                  : undefined,
                              }}
                              className="text-[11px] font-bold"
                            />
                            {ecart.domaine !== 'SGS' && (
                              <IndiceRisqueOaci cellule={coherenceEcart?.cellule} niveau={coherenceEcart?.niveau || ecart.niveau_risque} />
                            )}
                            <span>— {ecart.libelle}</span>
                          </div>
                        )}
                        {(ex.contraintes || []).length > 0 && (
                          <p className="text-[11px] text-muted-foreground">
                            Contraintes : {(ex.contraintes || []).map(c => libelleContrainteExemption(c)).join(', ')}
                          </p>
                        )}
                        {progressionEx && progressionEx.total > 0 && (
                          <>
                            <ProgressionMiseOeuvre
                              progression={progressionEx}
                              libelle="Progression des mesures de l’exemption"
                              compact
                            />
                            <div>
                              <p className="text-[12px] font-semibold text-foreground mb-1">
                                Conclusion de l’évaluation des mesures <span className="text-danger" aria-hidden="true">*</span>
                              </p>
                              <div className="flex flex-wrap gap-1.5" role="group" aria-label={`Conclusion des mesures d’atténuation — ${ex.reference}`}>
                                {(['SA', 'NS'] as const).map(opt => {
                                  const actif = evaluationMesure.conclusion === opt;
                                  const classesActif = opt === 'SA'
                                    ? 'bg-success text-success-foreground border-success'
                                    : 'bg-danger text-danger-foreground border-danger';
                                  return (
                                    <button
                                      key={opt}
                                      type="button"
                                      disabled={lectureSeule}
                                      aria-pressed={actif}
                                      onClick={() => !lectureSeule && updateEvaluationMesure(ex.reference, { conclusion: opt })}
                                      className={`px-3 py-1 rounded text-[12px] font-semibold border transition-colors disabled:cursor-default ${actif ? classesActif : 'bg-white text-foreground border-border hover:bg-muted/40'}`}
                                    >
                                      {opt === 'SA' ? 'SA — Satisfaisant' : 'NS — Non satisfaisant'}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          </>
                        )}
                        {mesuresAEvaluer === 0 && (
                          <p className="text-[11px] text-warning font-medium">
                            Aucune mesure d’atténuation saisie dans la fiche d’exemption.
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {groupes.map((groupe: DomaineItems<ItemVerification>) => (
                <Card key={groupe.domaine} className="overflow-hidden"
                  heading={<div className="flex items-center gap-2">
                    <span className="inline-flex items-center justify-center w-8 h-7 rounded-md text-[13px] font-bold bg-brand text-brand-foreground">{getDomaineCode(groupe.domaine)}</span>
                    <span className="text-sm font-medium">{getDomaineLabel(getDomaineCode(groupe.domaine))}</span>
                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-gray-100 text-gray-600 border border-gray-200">{groupe.items.length} item(s)</span>
                  </div>}
                >
                  <div className="space-y-4">
                    {groupe.items.map((item, idx) => (
                      <ItemCard
                        key={item.id}
                        item={item}
                        index={idx}
                        readOnly={lectureSeule}
                        onUpdate={handleUpdateItem}
                        onAddFile={handleAddFile}
                        onDeleteFile={handleDeleteFile}
                        onValidateEfficacite={handleValidateEfficacite}
                        modeSaisie={modeSaisie}
                      />
                    ))}
                  </div>
                </Card>
              ))}
            </section>
          );
        };

        return (
          <div className="space-y-6">
            {rendreSectionActions()}
            {rendreSectionMesures()}
          </div>
        );
      })()}

      {/* Observations générales */}
      <Card icon={<FileText className="w-4 h-4 text-brand" />} title="Observations générales">
        <div className="flex items-start gap-3">
          <div className="flex-1">
            <p className="text-sm text-muted-foreground">
              {checklistData.observations_generales || 'Aucune observation générale'}
            </p>
          </div>
          {!readOnly && !effectifSigned && (
            <button
              onClick={() => setObservationsModalOpen(true)}
              className="btn btn-sm px-3 py-1 btn-ghost"
              aria-label="Modifier les observations" title="Modifier les observations"
            >
              <Edit3 className="w-4 h-4" />
            </button>
          )}
        </div>
      </Card>

      {/* Signature */}
      {!readOnly && !effectifSigned && (
        <Card className={`border-2 border-dashed text-center ${stats.progression === 100 ? 'border-success bg-success/10' : 'border-border bg-muted/20'}`}>
          <PenLine className={`h-12 w-12 mx-auto mb-3 ${stats.progression === 100 ? 'text-success' : 'text-muted-foreground'}`} />
          <h3 className="text-lg font-medium mb-1">Signature des inspecteurs</h3>
          <p id="pac-signataire-attendu" className="text-xs text-foreground mb-3">
            Signataire attendu : <strong>{attenduPac?.libelle || 'inspecteur qualifié'}</strong>
          </p>
          {stats.progression === 100 ? (
            <>
              <p className="text-small text-foreground/80 mb-3">✅ Tous les items sont évalués ({stats.progression}%)</p>
              <button
                type="button"
                onClick={handleSign}
                disabled={!peutSignerPac || manquesEvaluationPac.length > 0 || manquesEvaluationMesures.length > 0}
                aria-describedby="pac-signataire-attendu"
                title={!peutSignerPac
                  ? raisonSignatureReserveePac
                  : (manquesEvaluationPac.length > 0 || manquesEvaluationMesures.length > 0)
                    ? 'Complétez les conclusions et suites données (et conclusions mesures) avant de signer'
                    : 'Signer la checklist de mise en œuvre PAC'}
                className="btn btn-sm px-3 py-1 btn-primary disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Signer la vérification
              </button>
              {!peutSignerPac && (
                <p role="status" className="text-xs text-warning mt-2">
                  {raisonSignatureReserveePac}
                </p>
              )}
              {manquesEvaluationPac.length > 0 && (
                <p role="status" className="text-xs text-warning mt-2">
                  À compléter avant signature : {manquesEvaluationPac.map(m => {
                    const manques: string[] = [];
                    if (m.manqueConclusion) manques.push('conclusion SA/NS');
                    if (m.manqueSuite) manques.push('suite donnée');
                    return `${m.reference} (${manques.join(', ')})`;
                  }).join(' ; ')}
                </p>
              )}
              {manquesEvaluationMesures.length > 0 && (
                <p role="status" className="text-xs text-warning mt-2">
                  Conclusion des mesures d’atténuation à compléter : {manquesEvaluationMesures.map(g => g.reference).join(', ')}
                </p>
              )}
            </>
          ) : (
            <p className="text-small text-muted-foreground">
              ⏳ Progression: {stats.progression}% - {stats.nv} item(s) non vérifié(s)
            </p>
          )}
        </Card>
      )}

      {effectifSigned && (
        <Card className="border-2 border-success/40 bg-success/5 text-center" role="status">
          <div className="flex flex-col items-center gap-1 py-2">
            <CheckCircle className="h-8 w-8 text-success" />
            <p className="text-sm font-semibold text-foreground">Mise en œuvre PAC signée</p>
            <p className="text-xs text-muted-foreground">
              {signaturePac
                ? `Par ${signaturePac.signataire_nom} le ${new Date(signaturePac.date_signature).toLocaleString('fr-FR')}`
                : 'Signature enregistrée'}
            </p>
          </div>
        </Card>
      )}

      {/* Modal observations générales */}
      <GuideEvaluationModal open={showGuide} onClose={() => setShowGuide(false)} type="pac" />

      <GeneralObservationsModal
        isOpen={observationsModalOpen}
        onClose={() => setObservationsModalOpen(false)}
        observations={checklistData.observations_generales || ''}
        onSave={handleSaveObservations}
        readOnly={readOnly || effectifSigned}
      />

      {/* Modal signature */}
      {signatureDialogOpen && typeof window !== 'undefined' && createPortal(
        <div className="modal-overlay" onClick={() => setSignatureDialogOpen(false)}>
          <div role="dialog" aria-modal="true" aria-label="Fenêtre de dialogue" className="modal-content max-w-2xl" onClick={e => e.stopPropagation()}>
            <div className="border-t-4 border-t-brand rounded-2xl overflow-hidden">
              <div className="modal-header bg-gradient-to-r from-brand/10 to-transparent">
                <div className="modal-title">Signature de la vérification</div>
                <button className="modal-close" onClick={() => setSignatureDialogOpen(false)}>
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="modal-body">
                <SignaturePadWithColor
                  onSave={onSignatureSave}
                  onCancel={() => setSignatureDialogOpen(false)}
                  signataireNom={`${user?.prenom || ''} ${user?.nom || ''}`}
                />
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}

export default SurveillanceChecklistPAC;