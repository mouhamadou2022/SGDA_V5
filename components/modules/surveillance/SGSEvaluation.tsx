'use client';
import { formatDateCourte } from '@/lib/utils';

import React, { useState, useMemo, useCallback, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { StylusCanvas } from '@/components/modules/checklist/StylusCanvas';
import { AutoResizeTextarea } from '@/components/ui/AutoResizeTextarea';
import { SignaturePadWithColor } from '@/components/modules/signatures/SignaturePadWithColor';
import {
  Shield, ChevronDown, ChevronRight, CheckCircle, Info, FileText,
  Save, X, TrendingUp, Brain, Upload, Eye, PenLine, Calendar, MapPin, Users,
  Plus, Trash2, Keyboard, Type, Loader2, Sparkles, ArrowLeft, Activity, CheckCircle2,
} from 'lucide-react';
import { Card } from '@/components/ui/card';
import { useAppStore } from '@/lib/store';
import { EquipeNoms } from './EquipeNoms';
import { SGSLearningPanel } from './SGSLearningPanel';
import { SignalementChef } from './SignalementChef';
import { uploadPreuveFile } from '@/lib/preuves';
import { veillerSGSQuestions, veillerCoherenceChecklist } from '@/lib/ia/watchdogEvaluation';
import {
  SGS_COMPOSANTES,
  PAOE_LABELS,
  PAOE_ORDER,
  type PAOELevel,
  type SGSQuestion,
  type EvaluationSGS,
  type SGSElementNotes,
  type SGSDirectives,
  type SGSGuideEtape,
  computeSGSElementScore,
  computeSGSComposanteScore,
  buildEvaluationSGS,
  getPAOENiveauFromScore,
} from '@/types/checklist';
import { clavierActivation } from '@/lib/a11y';

type ModeSaisie = 'clavier' | 'stylet' | 'mixte';

const focusClass = "focus:outline-none focus:shadow-[0_0_0_2px_var(--s-accent)] focus:border-transparent transition-all";

function getPAOEColor(level: PAOELevel): string {
  switch (level) {
    case 'efficace': return 'bg-success/20 text-success-800 border-success';
    case 'operationnel': return 'bg-brand/20 text-brand border-brand';
    case 'approprie': return 'bg-warning/20 text-warning-800 border-warning';
    case 'present': return 'bg-gray-200 text-gray-700 border-gray-300';
    case 'absent': return 'bg-danger/20 text-danger-800 border-danger';
  }
}

function getNiveauLabel(niveau: PAOELevel): string {
  switch (niveau) {
    case 'efficace': return 'N5';
    case 'operationnel': return 'N4';
    case 'approprie': return 'N3';
    case 'present': return 'N2';
    case 'absent': return 'N1';
  }
}

const NIVEAU_LABELS: Record<string, string> = { N0: 'N0 — Non évalué', N1: 'N1 — Absent', N2: 'N2 — Présent', N3: 'N3 — Approprié', N4: 'N4 — Opérationnel', N5: 'N5 — Efficace' }

// Seuils alignés sur la convention repo (lib/utils.ts getSgsMaturiteLabel) :
// ≥80 N5 · ≥60 N4 · ≥40 N3 · ≥20 N2 · sinon N1
function getNiveauN0N5(score: number): string {
  if (score >= 80) return 'N5';
  if (score >= 60) return 'N4';
  if (score >= 40) return 'N3';
  if (score >= 20) return 'N2';
  return 'N1';
}

function getNiveauN0N5Label(score: number): string {
  return NIVEAU_LABELS[getNiveauN0N5(score)] || 'N1';
}

function getNiveauN0N5BadgeClass(score: number): string {
  if (score >= 80) return 'badge success';   // N5 — vert
  if (score >= 60) return 'badge primary';   // N4 — bleu
  if (score >= 40) return 'badge primary';   // N3 — bleu
  if (score >= 20) return 'badge warning';   // N2 — orange
  return 'badge danger';                     // N1 — rouge
}

function getProgressColor(score: number): string {
  if (score >= 80) return 'bg-success';
  if (score >= 60) return 'bg-brand';
  if (score >= 40) return 'bg-warning';
  if (score >= 15) return 'bg-warning';
  return 'bg-danger';
}

/** Retourne la classe badge CSS standard selon le niveau PAOE */
function getPAOEBadgeClass(level: PAOELevel): string {
  switch (level) {
    case 'efficace':     return 'badge success';
    case 'operationnel': return 'badge primary';
    case 'approprie':    return 'badge warning';
    case 'present':      return 'badge muted';
    case 'absent':       return 'badge danger';
  }
}

// ── Preuve Modal (uses .modal-overlay, .modal-content, .modal-header, .modal-body, .modal-footer, .modal-title, .modal-close) ──
interface PreuveModalProps {
  isOpen: boolean;
  onClose: () => void;
  questionRef: string;
  preuves: { id: string; nom: string; url: string; dateUpload: string }[];
  onAddPreuve: (preuve: { id: string; nom: string; url: string; dateUpload: string }) => void;
  onRemovePreuve: (preuveId: string) => void;
  uploadFile?: (file: File) => Promise<string>;
}

function PreuveModal({ isOpen, onClose, questionRef, preuves, onAddPreuve, onRemovePreuve, uploadFile }: PreuveModalProps) {
  const [newPreuveNom, setNewPreuveNom] = useState('');
  const [newPreuveFile, setNewPreuveFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);

  if (!isOpen) return null;

  const handleAddPreuve = async () => {
    if (!newPreuveFile) return;
    setUploading(true);
    try {
      const url = uploadFile ? await uploadFile(newPreuveFile) : URL.createObjectURL(newPreuveFile);
      const nom = newPreuveNom.trim() || newPreuveFile.name;
      onAddPreuve({ id: `proof-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`, nom, url, dateUpload: new Date().toISOString() });
      setNewPreuveNom('');
      setNewPreuveFile(null);
    } catch (e) {
      console.error('[SGSPreuveModal] Erreur upload:', e);
    } finally {
      setUploading(false);
    }
  };

  return createPortal(
    <div className="modal-overlay" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Fenêtre de dialogue" className="modal-content max-w-lg" onClick={e => e.stopPropagation()}>
        <div className="border-t-4 border-t-brand rounded-2xl overflow-hidden">
          <div className="modal-header">
            <div className="modal-title flex items-center gap-2">
              <FileText className="w-4 h-4 text-brand" />
              <span>Preuves — Question <span className="font-mono font-bold text-brand">{questionRef}</span></span>
            </div>
            <button aria-label="Fermer" className="modal-close" onClick={onClose}><X className="w-4 h-4" /></button>
          </div>
          <div className="modal-body p-4">
            {/* Preuves existantes */}
            {preuves.length > 0 && (
              <div className="mb-4">
                <p className="text-xs font-semibold text-muted-foreground mb-2">{preuves.length} preuve(s) jointe(s)</p>
                <div className="space-y-1.5 max-h-48 overflow-y-auto">
                  {preuves.map(p => (
                    <div key={p.id} className="flex items-center gap-2 p-2">
                      <div className="w-7 h-7 rounded bg-brand flex items-center justify-center flex-shrink-0">
                        <FileText className="w-3.5 h-3.5 text-white" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-medium text-foreground truncate">{p.nom}</p>
                      </div>
                      <button onClick={() => window.open(p.url, '_blank')} className="btn btn-sm px-1.5 py-1 btn-ghost" aria-label="Aperçu" title="Aperçu"><Eye className="w-3 h-3" /></button>
                      <button onClick={() => onRemovePreuve(p.id)} className="btn btn-sm px-1.5 py-1 btn-ghost text-danger" aria-label="Supprimer" title="Supprimer"><Trash2 className="w-3 h-3" /></button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Ajouter une nouvelle preuve */}
            <div className="border border-border rounded-lg p-3 bg-gray-50">
              <p className="text-xs font-semibold text-foreground mb-2 flex items-center gap-1">
                <Upload className="w-3.5 h-3.5 text-brand" />
                Ajouter une preuve
              </p>
              <div className="space-y-2">
                <div>
                  <label className="text-[11px] font-medium text-muted-foreground mb-0.5 block">Nom de la preuve</label>
                  <input aria-label="Ex: Photo installation, Capture écran..."
                    type="text"
                    value={newPreuveNom}
                    onChange={(e) => setNewPreuveNom(e.target.value)}
                    placeholder="Ex: Photo installation, Capture écran..."
                    className={`form-input w-full text-xs ${focusClass}`}
                  />
                </div>
                <div>
                  <label className="text-[11px] font-medium text-muted-foreground mb-0.5 block">Fichier</label>
                  <input
                    aria-label="Importer un fichier de preuve"
                    type="file"
                    accept=".pdf,.jpg,.jpeg,.png"
                    onChange={(e) => {
                      const file = e.target.files?.[0] || null;
                      setNewPreuveFile(file);
                      if (file && !newPreuveNom) {
                        setNewPreuveNom(file.name);
                      }
                    }}
                    className={`form-input w-full text-xs ${focusClass}`}
                  />
                </div>
                <button aria-label="Enregistrer"
                  type="button"
                  onClick={handleAddPreuve}
                  disabled={!newPreuveFile || uploading}
                  className={`btn btn-sm w-full gap-1.5 ${!newPreuveFile || uploading ? 'opacity-50 cursor-not-allowed' : 'btn-primary'}`}
                >
                  {uploading ? <><span className="w-3 h-3 border-2 border-white/30 border-t-white rounded-full animate-spin" /> Upload...</> : <><Upload className="w-3 h-3" /> Ajouter la preuve</>}
                </button>
              </div>
            </div>
          </div>
          <div className="modal-footer">
            <button className="btn btn-sm px-3 py-1 btn-primary" onClick={onClose}>Fermer</button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}

// ── Element Table (uses .checklist-etat, .checklist-etat-btn, .checklist-header-obs-btn, .checklist-stylus-canvas) ──
interface ElementTableProps {
  elementDef: typeof SGS_COMPOSANTES[number]['elements'][number];
  composantePrefixe: string;
  questions: SGSQuestion[];
  modeSaisie: ModeSaisie;
  onModeSaisieChange: (mode: ModeSaisie) => void;
  onQuestionChange: (questionId: string, niveau: PAOELevel) => void;
  /** Ajoute une question (après afterQuestionId si fourni) */
  onAddQuestion: (question: SGSQuestion, afterQuestionId?: string) => void;
  onRemoveQuestion: (questionId: string) => void;
  onAddPreuve: (questionId: string, preuve: { id: string; nom: string; url: string; dateUpload: string }) => void;
  onRemovePreuve: (questionId: string, preuveId: string) => void;
  onObservationChange: (questionId: string, observation: string, stylusData?: string) => void;
  /** Met à jour un champ structurel d'une question (texte, ref, sourceReglementaire) */
  onUpdateQuestion?: (questionId: string, patch: Partial<SGSQuestion>) => void;
  /** Remonte les directives modifiées par l'inspecteur */
  onDirectivesChange?: (directives: SGSDirectives) => void;
  /** Remonte le guide modifié par l'inspecteur */
  onGuideChange?: (guide: SGSGuideEtape[]) => void;
  /** Valide une proposition IA (question mise en avant par le Chat) — retire la brillance */
  onValidateProposal?: (itemId: string) => void;
  /** readOnly = verrouillage évaluation (niveau PAOE, preuves, observations) */
  readOnly: boolean;
  /** structureReadOnly = verrouillage structure (questions, IA, sourceRégl) */
  structureReadOnly?: boolean;
  /** Données IA — directives et guide étapes générés par l'IA (remplacent les hardcodés) */
  iaDirectives?: SGSDirectives;
  iaGuideEtapes?: SGSGuideEtape[];
  onGenerateByIA?: () => void;
  isGeneratingIA?: boolean;
  hasGeneratedIA?: boolean;
  /** Suggère par IA les directives d'évaluation */
  onSuggestDirectives?: () => void;
  isSuggestingDirectives?: boolean;
  /** Suggère par IA le guide étape par étape */
  onSuggestGuide?: () => void;
  isSuggestingGuide?: boolean;
  // Notes inspecteur par colonne
  noteQuestions?: string;
  noteDirectives?: string;
  noteGuide?: string;
  onNoteChange?: (col: keyof SGSElementNotes, val: string) => void;
  surveillanceId?: string;
}

function ElementTable({ elementDef, composantePrefixe, questions, modeSaisie, onModeSaisieChange, onQuestionChange, onAddQuestion, onRemoveQuestion, onAddPreuve, onRemovePreuve, onObservationChange, onUpdateQuestion, onDirectivesChange, onGuideChange, onValidateProposal, readOnly, structureReadOnly = false, onGenerateByIA, isGeneratingIA, hasGeneratedIA, onSuggestDirectives, isSuggestingDirectives, onSuggestGuide, isSuggestingGuide, noteQuestions, noteDirectives, noteGuide, onNoteChange, surveillanceId }: ElementTableProps) {
  // Utiliser les directives/guide du template IA si fournis, sinon les hardcodés.
  // useState() ne lit sa valeur initiale qu'au tout premier rendu : si ce composant
  // se monte avant que iaDirectives/iaGuideEtapes ne soient disponibles (le temps que
  // sgsTemplate se calcule côté page), l'état restait figé sur la valeur vide et ne se
  // mettait jamais à jour ensuite. Les useEffect ci-dessous resynchronisent l'état local
  // dès que les données IA arrivent, tout en laissant les modifications manuelles de
  // l'inspecteur (setLocalDirectives/setLocalGuideEtapes) fonctionner normalement.
  const [localDirectives, setLocalDirectives] = useState<SGSDirectives>(
    ((elementDef as any).iaDirectives as SGSDirectives) || elementDef.directives
  );
  const [localGuideEtapes, setLocalGuideEtapes] = useState<SGSGuideEtape[]>(
    ((elementDef as any).iaGuideEtapes as SGSGuideEtape[]) || elementDef.guideEtapes
  );

  useEffect(() => {
    const incoming = (elementDef as any).iaDirectives as SGSDirectives | undefined;
    if (incoming) setLocalDirectives(incoming);
  }, [elementDef.id, (elementDef as any).iaDirectives]);

  useEffect(() => {
    const incoming = (elementDef as any).iaGuideEtapes as SGSGuideEtape[] | undefined;
    if (incoming) setLocalGuideEtapes(incoming);
  }, [elementDef.id, (elementDef as any).iaGuideEtapes]);
  const [preuveModalOpen, setPreuveModalOpen] = useState<string | null>(null);
  const [observationEdit, setObservationEdit] = useState<string | null>(null);
  const [observationTemp, setObservationTemp] = useState('');
  const [stylusTemp, setStylusTemp] = useState('');
  const [newQuestionText, setNewQuestionText] = useState('');
  const [showAddQuestion, setShowAddQuestion] = useState(false);
  const [editingRef, setEditingRef] = useState<string | null>(null);
  const [editingRefTemp, setEditingRefTemp] = useState('');
  const [editingQuestion, setEditingQuestion] = useState<string | null>(null);
  const [editingQuestionTemp, setEditingQuestionTemp] = useState('');
  const [editingDirective, setEditingDirective] = useState<{ level: string; index: number } | null>(null);
  const [editingDirectiveTemp, setEditingDirectiveTemp] = useState('');
  const [editingGuideAction, setEditingGuideAction] = useState<{ etapeIdx: number; actionIdx: number } | null>(null);
  const [editingGuideActionTemp, setEditingGuideActionTemp] = useState('');
  const [editingSourceReg, setEditingSourceReg] = useState<string | null>(null);
  const [editingSourceRegTemp, setEditingSourceRegTemp] = useState('');
  // Ouverture des zones de notes
  const [noteQuestionsOpen, setNoteQuestionsOpen] = useState(!!noteQuestions);
  const [noteDirectivesOpen, setNoteDirectivesOpen] = useState(!!noteDirectives);
  const [noteGuideOpen, setNoteGuideOpen] = useState(!!noteGuide);

  const { score, niveauGlobal } = useMemo(() => computeSGSElementScore(questions), [questions]);

  // Sélection libre — aucune restriction d'ordre séquentiel
  const handleLevelChange = (questionId: string, newLevel: PAOELevel) => {
    onQuestionChange(questionId, newLevel);
  };

  const handleAddQuestion = () => {
    if (!newQuestionText.trim()) return;
    const existingNums = questions.map(q => {
      const m = q.id.match(/q(\d+)$/);
      return m ? parseInt(m[1], 10) : 0;
    });
    const nextNum = Math.max(0, ...existingNums) + 1;
    const ref = `${composantePrefixe}-${elementDef.id}.${nextNum}`;
    onAddQuestion({
      id: `${elementDef.id}.q${nextNum}`,
      ref,
      texte: newQuestionText.trim(),
      niveau: 'absent',
    });
    setNewQuestionText('');
    setShowAddQuestion(false);
  };

  // Insère une question vierge juste après la question ciblée (bouton + par ligne)
  const handleInsertAfter = (afterQuestionId: string) => {
    const existingNums = questions.map(q => {
      const m = q.id.match(/q(\d+)$/);
      return m ? parseInt(m[1], 10) : 0;
    });
    const nextNum = Math.max(0, ...existingNums) + 1;
    const ref = `${composantePrefixe}-${elementDef.id}.${nextNum}`;
    onAddQuestion({
      id: `${elementDef.id}.q${nextNum}`,
      ref,
      texte: 'Nouvelle question',
      niveau: 'absent',
    }, afterQuestionId);
  };

  const currentPreuveQuestion = preuveModalOpen ? questions.find(q => q.id === preuveModalOpen) : null;
  const showStylus = modeSaisie === 'stylet' || modeSaisie === 'mixte';
  const showKeyboard = modeSaisie === 'clavier' || modeSaisie === 'mixte';

  return (
    <div className="ml-4 mb-4 bg-white border border-border">
       {/* Element header */}
      <div className="flex items-center justify-between p-2 bg-brand-soft border-b border-brand/20">
        <div className="flex items-center gap-2">
          <Shield className="w-4 h-4 text-brand" />
          <span className="text-sm font-medium text-gray-900">{composantePrefixe}-{elementDef.id}</span>
        </div>
        <div className="flex items-center gap-2">
          <span className={`${getPAOEBadgeClass(niveauGlobal)} text-[11px] font-semibold`}>
            {getNiveauLabel(niveauGlobal)} — {score}%
          </span>
          {onGenerateByIA && !structureReadOnly && (
            <button
              type="button"
              onClick={onGenerateByIA}
              disabled={isGeneratingIA}
              className={`btn btn-sm px-2 py-1 inline-flex items-center gap-1 ${isGeneratingIA ? 'btn-ghost opacity-50' : 'btn-ghost text-brand'}`}
              title={hasGeneratedIA ? 'Questions AERORISQ générées — cliquer pour en ajouter' : 'Générer des questions par AERORISQ'}
            >
              {isGeneratingIA ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <Sparkles className="w-3 h-3" />
              )}
              Suggérer par IA
            </button>
          )}
          {!structureReadOnly && (
            <button type="button" onClick={() => setShowAddQuestion(!showAddQuestion)} className="btn btn-sm px-2 py-1 btn-ghost text-brand" aria-label="Ajouter une question" title="Ajouter une question">
              <Plus className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {/* Add question form — structureLocked */}
      {showAddQuestion && !structureReadOnly && (
        <div className="p-3 bg-brand/5 border-b border-border">
          <div className="flex gap-2">
            <input aria-label="Nouvelle question d'évaluation..."
              type="text"
              value={newQuestionText}
              onChange={(e) => setNewQuestionText(e.target.value)}
              placeholder="Nouvelle question d'évaluation..."
              className={`form-input flex-1 text-sm ${focusClass}`}
              onKeyDown={(e) => e.key === 'Enter' && handleAddQuestion()}
            />
            <button type="button" onClick={handleAddQuestion} className="btn btn-sm px-3 py-1 btn-primary">Ajouter</button>
            <button type="button" onClick={() => setShowAddQuestion(false)} className="btn btn-sm px-2 py-1 btn-secondary">✕</button>
          </div>
        </div>
      )}

      <div className="p-0">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
               <tr className="bg-gray-50 border-b border-brand/20">
                <th scope="col" className="text-left p-2 text-sm font-bold text-foreground w-14 min-w-[3.5rem] max-w-[3.5rem] border-r border-brand/20">Réf</th>
                <th scope="col" className="text-left p-2 text-sm font-bold text-foreground w-28 min-w-[7rem] max-w-[7rem] border-r border-brand/20">Réf. réglementaire</th>
                <th scope="col" className="text-left p-2 text-sm font-bold text-foreground min-w-[14rem] max-w-[20rem] border-r border-brand/20">Question</th>
                <th scope="col" className="text-center p-2 text-sm font-bold text-foreground w-28 min-w-[7rem] max-w-[7rem] border-r border-brand/20">État</th>
                <th scope="col" className="text-center p-2 text-sm font-bold text-foreground w-28 min-w-[7rem] max-w-[8rem] border-r border-brand/20">Preuves</th>
                <th scope="col" className="text-left p-2 text-sm font-bold text-foreground min-w-[8rem] max-w-[12rem]">Observations</th>
                {!structureReadOnly && <th scope="col" className="w-8 min-w-[2rem] max-w-[2rem]"></th>}
              </tr>
            </thead>
            <tbody>
              {questions.map((q, qi) => {
                return (
                  <tr key={`${q.id}-${qi}`} className={`border-b border-brand/20 ${q.aiPropose ? 'ai-proposed-row' : ''}`}>
                    {/* ── Réf ── */}
                    <td className="p-2 border-r border-brand/20 bg-white min-w-[3.5rem] max-w-[3.5rem]">
                      {editingRef === q.id ? (
                        <input
                          aria-label="Modifier la référence de la question"
                          type="text"
                          value={editingRefTemp}
                          onChange={(e) => setEditingRefTemp(e.target.value)}
                          onBlur={() => { onUpdateQuestion?.(q.id, { ref: editingRefTemp }); setEditingRef(null); }}
                          onKeyDown={(e) => { if (e.key === 'Enter') { onUpdateQuestion?.(q.id, { ref: editingRefTemp }); setEditingRef(null); } }}
                          className="form-input w-full text-[11px] p-0.5 text-foreground border-brand/40"
                          autoFocus
                        />
                      ) : (
                        <span role="button" tabIndex={0} onKeyDown={clavierActivation} className="text-[11px] font-mono text-foreground cursor-pointer hover:bg-brand-soft px-1 py-0.5 rounded block" onClick={() => { setEditingRef(q.id); setEditingRefTemp(q.ref); }}>{q.ref}</span>
                      )}
                    </td>

                    {/* ── Référence réglementaire ── */}
                    <td className="p-2 border-r border-brand/20 bg-white min-w-[7rem] max-w-[7rem]">
                      {editingSourceReg === q.id ? (
                        <input aria-label="RAS 14.x.x"
                          type="text"
                          value={editingSourceRegTemp}
                          onChange={(e) => setEditingSourceRegTemp(e.target.value)}
                          onBlur={() => { onUpdateQuestion?.(q.id, { sourceReglementaire: editingSourceRegTemp }); setEditingSourceReg(null); }}
                          onKeyDown={(e) => { if (e.key === 'Enter') { onUpdateQuestion?.(q.id, { sourceReglementaire: editingSourceRegTemp }); setEditingSourceReg(null); } }}
                          className="form-input w-full text-[11px] p-0.5 text-foreground border-brand/40"
                          placeholder="RAS 14.x.x"
                          autoFocus
                        />
                      ) : (
                        <span role="button" tabIndex={0} onKeyDown={clavierActivation}
                          onClick={() => { if (!structureReadOnly) { setEditingSourceReg(q.id); setEditingSourceRegTemp(q.sourceReglementaire || ''); } }}
                          className={`block text-[11px] font-mono leading-tight px-1 py-0.5 rounded ${q.sourceReglementaire ? 'text-brand bg-brand-soft cursor-pointer hover:bg-brand-soft' : 'text-gray-300 cursor-pointer hover:bg-brand-soft'}`}
                          title={q.sourceReglementaire || 'Cliquer pour ajouter une référence'}
                        >
                          {q.sourceReglementaire || (structureReadOnly ? '—' : '+ Ajouter')}
                        </span>
                      )}
                    </td>

                    {/* ── Question ── */}
                    <td className="p-2 border-r border-brand/20 min-w-[14rem] max-w-[20rem]">
                      {editingQuestion === q.id ? (
                        <AutoResizeTextarea
                          aria-label="Modifier le texte de la question"
                          value={editingQuestionTemp}
                          onChange={(e) => setEditingQuestionTemp(e.target.value)}
                          onBlur={() => { onUpdateQuestion?.(q.id, { texte: editingQuestionTemp }); setEditingQuestion(null); }}
                          onKeyDown={(e) => { if (e.key === 'Enter' && e.ctrlKey) { onUpdateQuestion?.(q.id, { texte: editingQuestionTemp }); setEditingQuestion(null); } }}
                          className="form-input w-full text-sm text-foreground p-1 border-brand/40"
                          rows={2}
                          autoFocus
                        />
                      ) : (
                        <div className="flex items-start gap-1.5">
                          <span role="button" tabIndex={0} onKeyDown={clavierActivation} className={`${structureReadOnly ? '' : 'cursor-pointer hover:bg-brand-soft'} px-1 py-0.5 rounded flex-1 text-sm text-foreground leading-snug`} onClick={() => { if (!structureReadOnly) { setEditingQuestion(q.id); setEditingQuestionTemp(q.texte); } }}>{q.texte}</span>
                          <div className="flex flex-col gap-0.5 flex-shrink-0">
                            {q.generatedByIA && (
                              <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[11px] font-medium border ${
                                q.statutIA === 'nouvelle'
                                  ? 'bg-brand-soft text-brand border-brand/20'
                                  : q.statutIA === 'modifiee'
                                    ? 'bg-warning-soft text-warning border-warning/20'
                                    : 'bg-gray-100 text-gray-600 border-gray-200'
                              }`}>
                                <Sparkles className="w-2.5 h-2.5" />
                                {q.statutIA === 'nouvelle' ? 'AERORISQ' : q.statutIA === 'modifiee' ? 'AERORISQ*' : 'AERORISQ'}
                              </span>
                            )}
                            {q.prefilled && !q.generatedByIA && (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[11px] font-medium bg-brand-soft text-brand border border-brand/20">
                                <Brain className="w-2.5 h-2.5" />
                                Suggéré
                              </span>
                            )}
                            {q.aiPropose && (
                              <button
                                type="button"
                                onClick={() => onValidateProposal?.(q.sourceItemId || q.id)}
                                title="Valider la proposition AERORISQ — retirer la brillance"
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[11px] font-medium border border-warning/20 bg-warning-soft text-warning hover:bg-success-soft hover:text-success hover:border-success/20 transition-colors"
                              >
                                <CheckCircle2 className="w-2.5 h-2.5" /> Valider
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                    </td>
                    {/* ── États PAOE — style badges dégradés (5 colonnes) ── */}
<td className="p-1.5 border-r border-brand/20 min-w-[5rem] max-w-[6rem]">
  <div className="grid grid-cols-5 gap-1" onMouseDown={e => e.stopPropagation()}>
    {PAOE_ORDER.map(level => {
      const isSelected = q.niveau === level;
      const shortLabel = level === 'absent' ? '—' :
                        level === 'present' ? 'P' :
                        level === 'approprie' ? 'A' :
                        level === 'operationnel' ? 'O' : 'E';

      // Style sélectionné avec dégradé
      const selectedStyle = (() => {
        switch (level) {
          case 'absent':
            return 'bg-gradient-to-br from-danger to-danger text-danger-foreground border-danger/50 shadow-lg shadow-danger/25';
          case 'present':
            return 'bg-gradient-to-br from-danger/30 to-danger text-white border-danger/50 shadow-lg shadow-danger/25';
          case 'approprie':
            return 'bg-gradient-to-br from-warning to-warning text-warning-foreground border-warning/50 shadow-lg shadow-warning/25';
          case 'operationnel':
            return 'bg-gradient-to-br from-success/30 to-success text-white border-success/50 shadow-lg shadow-success/25';
          case 'efficace':
            return 'bg-gradient-to-br from-success to-success text-success-foreground border-success/50 shadow-lg shadow-success/25';
        }
      })();

      // Style non sélectionné
      const unselectedStyle = (() => {
        switch (level) {
          case 'absent':
            return 'bg-white text-danger border border-danger/20 hover:bg-danger-soft hover:border-danger/20';
          case 'present':
            return 'bg-white text-danger/80 border border-danger/20 hover:bg-danger-soft hover:border-danger/20';
          case 'approprie':
            return 'bg-white text-warning border border-warning/20 hover:bg-warning-soft hover:border-warning/20';
          case 'operationnel':
            return 'bg-white text-success border border-success/20 hover:bg-success-soft hover:border-success/20';
          case 'efficace':
            return 'bg-white text-success border border-success/20 hover:bg-success-soft hover:border-success/20';
        }
      })();

      return (
        <button
          key={level}
          type="button"
          disabled={readOnly}
          onClick={() => !readOnly && handleLevelChange(q.id, level)}
          title={getNiveauLabel(level)}
          className={`
            rounded-lg text-center py-1.5 text-[11px] font-bold transition-all duration-200 select-none
            ${readOnly ? 'cursor-default opacity-60' : 'cursor-pointer hover:scale-105 active:scale-95'}
            ${isSelected ? selectedStyle : unselectedStyle}
          `}
        >
          {shortLabel}
        </button>
      );
    })}
  </div>
</td>
                    <td className="p-2 text-center border-r border-brand/20 min-w-[8rem] max-w-[10rem]">
                      <button
                        type="button"
                        onClick={() => setPreuveModalOpen(q.id)}
                        className="inline-flex flex-col items-center gap-0.5 px-2 py-1 rounded text-xs text-muted-foreground hover:text-brand hover:bg-brand/5 w-full justify-center"
                      >
                        <FileText className="w-3 h-3" />
                        {q.preuves && q.preuves.length > 0 ? (
                          <div className="flex flex-col items-center gap-0.5 w-full">
                            <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-brand/10 text-[11px] font-bold text-brand">{q.preuves.length}</span>
                            <div className="flex flex-col items-center w-full">
                              {q.preuves.slice(0, 3).map((p, i) => (
                                <span key={p.id} className="text-[11px] text-brand truncate max-w-[100px] text-center">{p.nom}</span>
                              ))}
                              {q.preuves.length > 3 && (
                                <span className="text-[11px] text-muted-foreground">+{q.preuves.length - 3} autre(s)</span>
                              )}
                            </div>
                          </div>
                        ) : (
                          <span className="text-[11px] text-gray-400">Ajouter</span>
                        )}
                      </button>
                    </td>
                    <td className="p-2 min-w-[8rem] max-w-[12rem]">
                      {observationEdit === q.id ? (
                        <div className="space-y-1">
                          {showKeyboard && (
                            <AutoResizeTextarea aria-label="Observation..."
                              value={observationTemp}
                              onChange={(e) => setObservationTemp(e.target.value)}
                              placeholder="Observation..."
                              rows={2}
                              className={`form-textarea w-full text-[12px] text-foreground ${focusClass}`}
                            />
                          )}
                          {showStylus && (
                            <StylusCanvas value={stylusTemp} onChange={setStylusTemp} height={60} />
                          )}
                          <div className="flex gap-1">
                            <button type="button" onClick={() => { onObservationChange(q.id, observationTemp, stylusTemp || undefined); setObservationEdit(null); }} className="btn btn-sm px-2 py-1 btn-primary text-[11px]">OK</button>
                            <button type="button" onClick={() => setObservationEdit(null)} className="btn btn-sm px-2 py-1 btn-secondary text-[11px]">✕</button>
                          </div>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => { setObservationEdit(q.id); setObservationTemp(q.justification || ''); setStylusTemp((q as any).observation_stylus_data || ''); }}
                          className="inline-flex items-start gap-1 text-[11px] text-muted-foreground hover:text-brand w-full text-left"
                        >
                          <PenLine className="w-3 h-3 flex-shrink-0 mt-0.5" />
                          {q.justification || (q as any).observation_stylus_data ? (
                            <span className="leading-snug break-words whitespace-pre-wrap">
                              {q.justification && (q as any).observation_stylus_data ? '✍️ Stylet + texte' : (q as any).observation_stylus_data ? '✍️ Stylet' : q.justification}
                            </span>
                          ) : (
                            <span className="text-[11px] text-gray-400">Ajouter</span>
                          )}
                        </button>
                      )}
                    </td>
                    {!structureReadOnly && (
                      <td className="p-2 text-center">
                        <div className="flex items-center justify-center gap-0.5">
                          <button type="button" onClick={() => handleInsertAfter(q.id)} className="btn btn-sm px-1 py-1 btn-ghost text-brand" aria-label="Ajouter une question après celle-ci" title="Ajouter une question après celle-ci">
                            <Plus className="w-3 h-3" />
                          </button>
                          <button type="button" onClick={() => onRemoveQuestion(q.id)} className="btn btn-sm px-1 py-1 btn-ghost text-danger" aria-label="Supprimer" title="Supprimer">
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* ── Note inspecteur — Questions ── */}
      <div className="border-t border-brand/20 bg-white">
        {noteQuestionsOpen ? (
          <div className="px-3 py-2 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-brand flex items-center gap-1"><PenLine className="w-3 h-3" /> Note inspecteur — Questions</span>
              <button type="button" onClick={() => setNoteQuestionsOpen(false)} className="text-muted-foreground hover:text-foreground text-[11px]">▲ Réduire</button>
            </div>
            <AutoResizeTextarea aria-label="Ajouter une note sur les questions de cet élément (constats, contexte, remarques terrain…)"
              value={noteQuestions || ''}
              onChange={(e) => onNoteChange?.('questions', e.target.value)}
              placeholder="Ajouter une note sur les questions de cet élément (constats, contexte, remarques terrain…)"
              rows={2}
              readOnly={readOnly}
              className={`form-textarea w-full text-[12px] text-foreground bg-brand-soft/40 border-brand/20 placeholder:text-brand/80 ${focusClass}`}
            />
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setNoteQuestionsOpen(true)}
            className="w-full px-3 py-1.5 flex items-center gap-1.5 text-[11px] text-brand hover:text-brand hover:bg-brand-soft transition-colors text-left"
          >
            <PenLine className="w-3 h-3" />
            {noteQuestions ? <span className="italic break-words whitespace-pre-wrap text-left">{noteQuestions}</span> : <span>Note inspecteur sur les questions…</span>}
          </button>
        )}
      </div>

      {/* Mode selector (uses .checklist-header-obs-btn) */}
      {!readOnly && (
        <div className="p-2 bg-gray-50 border-t border-border flex items-center gap-2">
          <span className="text-sm text-black font-medium">Mode saisie:</span>
          <div className="flex gap-1">
            {([
              { mode: 'clavier' as ModeSaisie, icon: Keyboard, label: 'Clavier' },
              { mode: 'stylet' as ModeSaisie, icon: PenLine, label: 'Stylet' },
              { mode: 'mixte' as ModeSaisie, icon: Type, label: 'Mixte' },
            ]).map(({ mode, icon: Icon, label }) => (
              <button
                key={mode}
                type="button"
                onClick={() => onModeSaisieChange(mode)}
                className={`checklist-header-obs-btn ${modeSaisie === mode ? 'active' : ''}`}
              >
                <Icon className="w-4 h-4" />
                {label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Guide étape par étape — affiché AVANT les directives d'évaluation */}
      <div className="p-3 bg-brand-soft border-t border-brand/20">
        <div className="flex items-center justify-between mb-2">
          <p className="text-sm font-bold text-brand flex items-center gap-1"><TrendingUp className="w-4 h-4 text-brand" /> Guide d'évaluation — Étape par étape {!readOnly && <span className="text-xs font-normal text-muted-foreground ml-2">(cliquer sur une action pour modifier)</span>}</p>
          {onSuggestGuide && !structureReadOnly && (
            <button
              type="button"
              onClick={onSuggestGuide}
              disabled={isSuggestingGuide}
              className={`btn btn-sm px-2 py-1 inline-flex items-center gap-1 ${isSuggestingGuide ? 'btn-ghost opacity-50' : 'btn-ghost text-brand'}`}
              title="Générer le guide étape par étape par AERORISQ"
            >
              {isSuggestingGuide ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <Sparkles className="w-3 h-3" />
              )}
              Suggérer par IA
            </button>
          )}
        </div>
        <div className="space-y-2">
          {(localGuideEtapes as SGSGuideEtape[]).map((etape, etapeIdx) => (
            <div key={etape.etape} className="flex gap-2">
              <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-brand text-brand-foreground text-[13px] font-bold flex-shrink-0">{etape.etape}</span>
              <div className="flex-1">
                <p className="text-sm font-semibold text-brand">{etape.titre}</p>
                <ul className="text-[12px] text-brand space-y-0.5 mt-0.5">
                  {etape.actions.map((a, actionIdx) => (
                    <li key={actionIdx} className="flex items-start gap-1">
                      <span className="mt-0.5 text-brand">→</span>
                      {editingGuideAction?.etapeIdx === etapeIdx && editingGuideAction?.actionIdx === actionIdx ? (
                        <input
                          aria-label="Modifier l'action du guide SGS"
                          type="text"
                          value={editingGuideActionTemp}
                          onChange={(e) => setEditingGuideActionTemp(e.target.value)}
                          onBlur={() => {
                            const updated = [...localGuideEtapes] as SGSGuideEtape[];
                            updated[etapeIdx] = { ...updated[etapeIdx], actions: [...updated[etapeIdx].actions] };
                            updated[etapeIdx].actions[actionIdx] = editingGuideActionTemp;
                            setLocalGuideEtapes(updated);
                            onGuideChange?.(updated);
                            setEditingGuideAction(null);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              const updated = [...localGuideEtapes] as SGSGuideEtape[];
                              updated[etapeIdx] = { ...updated[etapeIdx], actions: [...updated[etapeIdx].actions] };
                              updated[etapeIdx].actions[actionIdx] = editingGuideActionTemp;
                              setLocalGuideEtapes(updated);
                              onGuideChange?.(updated);
                              setEditingGuideAction(null);
                            }
                          }}
                          className="form-input w-full text-xs p-0.5 text-foreground border-brand/40"
                          autoFocus
                        />
                      ) : (
                        <span role="button" tabIndex={0} onKeyDown={clavierActivation} className="flex-1 cursor-pointer hover:bg-brand-soft px-0.5 rounded text-[12px] text-brand" onClick={() => { setEditingGuideAction({ etapeIdx, actionIdx }); setEditingGuideActionTemp(a); }}>{a}</span>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* ── Note inspecteur — Guide ── */}
      <div className="px-3 pb-3 bg-brand-soft">
        {noteGuideOpen ? (
          <div className="space-y-1.5 pt-2 border-t border-brand/20">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-brand flex items-center gap-1"><PenLine className="w-3 h-3" /> Note inspecteur — Guide terrain</span>
              <button type="button" onClick={() => setNoteGuideOpen(false)} className="text-muted-foreground hover:text-brand text-[11px]">▲ Réduire</button>
            </div>
            <AutoResizeTextarea aria-label="Ajouter une note sur le déroulement terrain (difficultés, constats d'étapes, points de vigilance…)"
              value={noteGuide || ''}
              onChange={(e) => onNoteChange?.('guide', e.target.value)}
              placeholder="Ajouter une note sur le déroulement terrain (difficultés, constats d'étapes, points de vigilance…)"
              rows={2}
              readOnly={readOnly}
              className={`form-textarea w-full text-[12px] text-foreground bg-white border-brand/20 placeholder:text-brand/80 ${focusClass}`}
            />
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setNoteGuideOpen(true)}
            className="w-full pt-2 flex items-center gap-1.5 text-[11px] text-brand hover:text-brand transition-colors text-left border-t border-brand/20"
          >
            <PenLine className="w-3 h-3" />
            {noteGuide ? <span className="italic break-words whitespace-pre-wrap text-left">{noteGuide}</span> : <span>Note inspecteur sur le guide terrain…</span>}
          </button>
        )}
      </div>

      {/* Directives d'évaluation — affichées APRÈS le guide étape par étape */}
      <div className="p-3 bg-brand/5 border-t border-border">
        <div className="flex items-center justify-between mb-2">
          <p className="text-sm font-bold text-black flex items-center gap-1"><Info className="w-4 h-4" /> Directives d'évaluation {!readOnly && <span className="text-xs font-normal text-muted-foreground ml-2">(cliquer sur un item pour modifier)</span>}</p>
          {onSuggestDirectives && !structureReadOnly && (
            <button
              type="button"
              onClick={onSuggestDirectives}
              disabled={isSuggestingDirectives}
              className={`btn btn-sm px-2 py-1 inline-flex items-center gap-1 ${isSuggestingDirectives ? 'btn-ghost opacity-50' : 'btn-ghost text-brand'}`}
              title="Générer les directives d'évaluation par AERORISQ"
            >
              {isSuggestingDirectives ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <Sparkles className="w-3 h-3" />
              )}
              Suggérer par IA
            </button>
          )}
        </div>
        <div className="grid grid-cols-4 gap-2">
          {(['present', 'approprie', 'operationnel', 'efficace'] as const).map((level) => (
            <div key={level} className="p-2 bg-white rounded border">
              <p className="text-sm font-bold text-black mb-1">{PAOE_LABELS[level]}</p>
              <ul className="text-sm text-black space-y-0.5">
                {(localDirectives as SGSDirectives)[level].map((d, i) => (
                  <li key={i} className="flex items-start gap-1">
                    <span className="mt-1">•</span>
                    {editingDirective?.level === level && editingDirective?.index === i ? (
                      <input
                        aria-label="Modifier la directive PAOE"
                        type="text"
                        value={editingDirectiveTemp}
                        onChange={(e) => setEditingDirectiveTemp(e.target.value)}
                        onBlur={() => {
                          const updated = { ...localDirectives };
                          (updated as any)[level] = [...(updated as any)[level]];
                          (updated as any)[level][i] = editingDirectiveTemp;
                          setLocalDirectives(updated);
                          onDirectivesChange?.(updated);
                          setEditingDirective(null);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            const updated = { ...localDirectives };
                            (updated as any)[level] = [...(updated as any)[level]];
                            (updated as any)[level][i] = editingDirectiveTemp;
                            setLocalDirectives(updated);
                            onDirectivesChange?.(updated);
                            setEditingDirective(null);
                          }
                        }}
                        className="form-input w-full text-xs p-0.5 text-foreground border-brand/40"
                        autoFocus
                      />
                    ) : (
                      <span role="button" tabIndex={0} onKeyDown={clavierActivation} className="flex-1 cursor-pointer hover:bg-brand-soft px-0.5 rounded" onClick={() => { setEditingDirective({ level, index: i }); setEditingDirectiveTemp(d); }}>{d}</span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>

      {/* ── Note inspecteur — Directives ── */}
      <div className="px-3 pb-3 bg-brand/5">
        {noteDirectivesOpen ? (
          <div className="space-y-1.5 pt-2 border-t border-brand/20">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-brand flex items-center gap-1"><PenLine className="w-3 h-3" /> Note inspecteur — Directives</span>
              <button type="button" onClick={() => setNoteDirectivesOpen(false)} className="text-muted-foreground hover:text-foreground text-[11px]">▲ Réduire</button>
            </div>
            <AutoResizeTextarea aria-label="Ajouter une note sur les directives d'évaluation (écarts observés, difficultés d'application…)"
              value={noteDirectives || ''}
              onChange={(e) => onNoteChange?.('directives', e.target.value)}
              placeholder="Ajouter une note sur les directives d'évaluation (écarts observés, difficultés d'application…)"
              rows={2}
              readOnly={readOnly}
              className={`form-textarea w-full text-[12px] text-foreground bg-white border-brand/30 placeholder:text-muted-foreground/50 ${focusClass}`}
            />
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setNoteDirectivesOpen(true)}
            className="w-full pt-2 flex items-center gap-1.5 text-[11px] text-muted-foreground hover:text-brand transition-colors text-left border-t border-brand/20"
          >
            <PenLine className="w-3 h-3" />
            {noteDirectives ? <span className="italic break-words whitespace-pre-wrap text-left">{noteDirectives}</span> : <span>Note inspecteur sur les directives…</span>}
          </button>
        )}
      </div>

      {/* Preuve Modal */}
      {currentPreuveQuestion && (
        <PreuveModal
          isOpen={preuveModalOpen !== null}
          onClose={() => setPreuveModalOpen(null)}
          questionRef={currentPreuveQuestion.ref}
          preuves={currentPreuveQuestion.preuves || []}
          onAddPreuve={(preuve) => onAddPreuve(currentPreuveQuestion.id, preuve)}
          onRemovePreuve={(preuveId) => onRemovePreuve(currentPreuveQuestion.id, preuveId)}
          uploadFile={surveillanceId ? (file) => uploadPreuveFile(file, surveillanceId, `sgs-${currentPreuveQuestion.id}`) : undefined}
        />
      )}
    </div>
  );
}

// ── Main Modal ──
interface SGSEvaluationModalProps {
  isOpen: boolean;
  onClose: () => void;
  aerodromeId: string;
  surveillanceId: string;
  aerodromeNom?: string;
  surveillanceType?: string;
  surveillanceDate?: string;
  equipeCount?: number;
  inspecteurId: string;
  inspecteurNom: string;
  onSave: (evaluation: EvaluationSGS) => void;
  existingEvaluation?: EvaluationSGS | null;
  previousEvaluation?: EvaluationSGS | null;
  readOnly?: boolean;
  structureReadOnly?: boolean;
  riskTrend?: 'stable' | 'improving' | 'degrading';
  sgsTemplate?: Record<string, unknown>;
  onGenerateByIA?: (composanteId: number, elementId: string) => Promise<{
    questions: { ref: string; texte: string; sourceReglementaire: string }[]
    directives: { present: string[]; approprie: string[]; operationnel: string[]; efficace: string[] }
    guideEtapes: { etape: number; titre: string; actions: string[] }[]
  } | null>;
}

/**
 * Second regard AERORISQ : questions restantes + points à revoir (temps
 * réel). Partagé entre le Modal (préparation) et le Content (checklist
 * terrain) — même carte, même comportement : liste + saut direct à l'élément.
 */
function SGSEvaluationVigilance({
  questionsByElement,
  elementNotes,
  niveauRisqueSite,
  onAllerElement,
  onToutDeplier,
}: {
  questionsByElement: { [elementId: string]: SGSQuestion[] };
  elementNotes: Record<string, SGSElementNotes>;
  niveauRisqueSite?: string;
  onAllerElement: (elementId: string) => void;
  onToutDeplier: () => void;
}) {
  const restants: Array<{ elementId: string; label: string; refs: string[] }> = [];
  const problemes: Array<{ elementId: string; label: string; titre: string; detail: string }> = [];
  for (const compDef of SGS_COMPOSANTES) {
    for (const elemDef of compDef.elements) {
      const questions = questionsByElement[elemDef.id] || (elemDef as any).questions || [];
      const notes = elementNotes[elemDef.id];
      const v = veillerSGSQuestions(questions.map((q: any) => ({
        ref: q.ref, texte: q.texte, niveau: q.niveau,
        justification: q.justification || notes?.questions,
        observation: q.observation, preuves: q.preuves, statutIA: q.statutIA,
      })));
      if (v.restants.length > 0) {
        restants.push({ elementId: elemDef.id, label: (elemDef as any).label || elemDef.id, refs: v.restants });
      }
      for (const a of v.alertes) {
        problemes.push({ elementId: elemDef.id, label: (elemDef as any).label || elemDef.id, titre: a.titre, detail: a.detail });
      }
    }
  }
  const nbRestants = restants.reduce((s, r) => s + r.refs.length, 0);
  // Cohérence d'ensemble : copier-coller, jauge d'exigence, sans-énoncé.
  const coherenceItems: Array<{ id: string; ref?: string; texte?: string; evalue: boolean; observation?: string; directives?: string[] }> = [];
  for (const compDef of SGS_COMPOSANTES) {
    for (const elemDef of compDef.elements) {
      const questions = questionsByElement[elemDef.id] || (elemDef as any).questions || [];
      for (const q of questions as any[]) {
        coherenceItems.push({
          id: q.id || q.ref,
          ref: q.ref,
          texte: q.texte,
          evalue: !!q.niveau && q.niveau !== 'absent',
          observation: q.justification || q.observation,
          directives: [],
        });
      }
    }
  }
  const coherence = veillerCoherenceChecklist({ items: coherenceItems, niveauRisqueSite });
  if (nbRestants === 0 && problemes.length === 0 && coherence.alertes.length === 0 && coherence.nbEvalues === 0) return null;
  return (
    <div className="mb-4 grid grid-cols-1 md:grid-cols-2 gap-3">
      <details className="rounded-lg border border-warning/30 bg-warning/5 p-2">
        <summary className="text-xs font-semibold cursor-pointer">
          ⚠ Questions restantes ({nbRestants}) — cliquer pour aller à l’élément
        </summary>
        <div className="mt-1 space-y-0.5 max-h-48 overflow-y-auto">
          {restants.map(r => (
            <button key={r.elementId} type="button" onClick={() => onAllerElement(r.elementId)} title="Aller à l’élément"
              className="w-full flex items-center gap-1.5 rounded px-1 py-0.5 text-left hover:bg-muted/40">
              <strong className="text-[11px]">{r.elementId}</strong>
              <span className="text-[11px] text-foreground truncate flex-1">{r.label} — {r.refs.slice(0, 6).join(', ')}{r.refs.length > 6 ? ` (+${r.refs.length - 6})` : ''}</span>
              <span className="text-[11px] text-brand font-medium flex-shrink-0">→</span>
            </button>
          ))}
        </div>
        {nbRestants > 0 && (
          <button type="button" onClick={onToutDeplier} className="btn btn-sm btn-secondary mt-1.5">
            Tout déplier
          </button>
        )}
      </details>
      <details className="rounded-lg border border-brand/20 bg-brand/5 p-2">
        <summary className="text-xs font-semibold cursor-pointer">
          ✓ Points à revoir ({problemes.length})
        </summary>
        <div className="mt-1 space-y-0.5 max-h-48 overflow-y-auto">
          {problemes.slice(0, 20).map((p, i) => (
            <p key={i} className="text-[11px] text-foreground px-1">
              <strong>{p.titre}.</strong> [{p.elementId}] {p.detail.slice(0, 140)}
            </p>
          ))}
          {problemes.length === 0 && (
            <p className="text-[11px] text-muted-foreground px-1">Rien à signaler — évaluation saine.</p>
          )}
        </div>
      </details>
      {coherence.nbEvalues > 0 && (
        <div className="rounded-lg border border-border p-2 md:col-span-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold">Cohérence d’ensemble</span>
            <span className="text-muted-foreground">
              {coherence.nbEvalues} évaluée(s) • {coherence.tauxSansObservation}% sans justification
            </span>
          </div>
          {coherence.alertes.length > 0 && (
            <div className="mt-1 space-y-0.5">
              {coherence.alertes.map((a, i) => (
                <p key={i} className="text-[11px] text-foreground px-1">
                  <strong>{a.titre}.</strong> {a.detail.slice(0, 160)}
                </p>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function SGSEvaluationModal({
  isOpen, onClose, aerodromeId, surveillanceId, aerodromeNom, surveillanceType, surveillanceDate, equipeCount,
  inspecteurId, inspecteurNom, onSave, existingEvaluation, previousEvaluation, readOnly = false, structureReadOnly = false, riskTrend = 'stable',
  sgsTemplate,
  onGenerateByIA,
}: SGSEvaluationModalProps) {
  const [questionsByElement, setQuestionsByElement] = useState<{ [elementId: string]: SGSQuestion[] }>({});
  const [modeSaisieByElement, setModeSaisieByElement] = useState<{ [elementId: string]: ModeSaisie }>({});
  const [expandedComposantes, setExpandedComposantes] = useState<Set<number>>(() => new Set(SGS_COMPOSANTES.map(c => c.id)));
  const [expandedElements, setExpandedElements] = useState<Set<string>>(() => new Set(SGS_COMPOSANTES.flatMap(c => c.elements.map(e => e.id))));
  // Niveau du site pour la règle tout-SA suspect (cohérence d'ensemble).
  const niveauRisqueSiteModal = useAppStore(s => s.profilsRisque)?.[aerodromeId]?.niveau;
  const [observations, setObservations] = useState('');
  const [elementNotes, setElementNotes] = useState<Record<string, SGSElementNotes>>({});
  const [iaGenerating, setIaGenerating] = useState<string | null>(null);
  const [iaGeneratedElements, setIaGeneratedElements] = useState<Set<string>>(new Set());
  const [iaGeneratedDirectives, setIaGeneratedDirectives] = useState<Record<string, SGSDirectives>>({});
  const [iaGeneratedGuideEtapes, setIaGeneratedGuideEtapes] = useState<Record<string, SGSGuideEtape[]>>({});
  // Directives / guide modifiés par l'inspecteur — remontés via onDirectivesChange/onGuideChange
  const [editedDirectives, setEditedDirectives] = useState<Record<string, SGSDirectives>>({});
  const [editedGuideEtapes, setEditedGuideEtapes] = useState<Record<string, SGSGuideEtape[]>>({});

  // Données IA (directives + guide) extraites du template SGS si disponible
  const iaDataByElement = useMemo(() => {
    if (!sgsTemplate) return {};
    const map: Record<string, { directives: SGSDirectives; guideEtapes: SGSGuideEtape[] }> = {};
    for (const key of Object.keys(sgsTemplate)) {
      const val = sgsTemplate[key];
      if (val && typeof val === 'object' && !Array.isArray(val)) {
        const obj = val as Record<string, unknown>;
        if (obj.directives && obj.guideEtapes) {
          map[key] = { directives: obj.directives as SGSDirectives, guideEtapes: obj.guideEtapes as SGSGuideEtape[] };
        }
      }
    }
    return map;
  }, [sgsTemplate]);

  const handleElementNoteChange = useCallback((elementId: string, col: keyof SGSElementNotes, val: string) => {
    setElementNotes(prev => ({ ...prev, [elementId]: { ...prev[elementId], [col]: val } }));
  }, []);

  // Mise à jour d'un champ structurel d'une question (texte, ref, sourceReglementaire)
  const handleUpdateQuestion = useCallback((elementId: string, questionId: string, patch: Partial<SGSQuestion>) => {
    setQuestionsByElement(prev => {
      const questions = prev[elementId];
      if (!questions) return prev;
      return { ...prev, [elementId]: questions.map(q => q.id === questionId ? { ...q, ...patch } : q) };
    });
  }, []);

  const handleDirectivesChange = useCallback((elementId: string, directives: SGSDirectives) => {
    setEditedDirectives(prev => ({ ...prev, [elementId]: directives }));
  }, []);

  const handleGuideChange = useCallback((elementId: string, guide: SGSGuideEtape[]) => {
    setEditedGuideEtapes(prev => ({ ...prev, [elementId]: guide }));
  }, []);

  const handleGenerateByIA = useCallback(async (composanteId: number, elementId: string, target: 'questions' | 'directives' | 'guide' = 'questions') => {
    if (!onGenerateByIA || iaGenerating) return;
    const key = `${composanteId}-${elementId}`;
    setIaGenerating(target === 'questions' ? key : `${key}:${target}`);
    try {
      const result = await onGenerateByIA(composanteId, elementId);
      if (result) {
        if (target === 'questions') {
          setQuestionsByElement(prev => {
            const existing = prev[elementId] || [];
            const existingRefs = new Set(existing.map(q => q.ref));
            const newQuestions: SGSQuestion[] = result.questions
              .filter(q => !existingRefs.has(q.ref))
              .map(q => ({
                id: `${elementId}.${q.ref}`,
                ref: q.ref,
                texte: q.texte,
                niveau: 'absent' as PAOELevel,
                sourceReglementaire: q.sourceReglementaire,
                generatedByIA: true,
                statutIA: 'nouvelle' as const,
              }));
            return { ...prev, [elementId]: [...existing, ...newQuestions] };
          });
          setIaGeneratedElements(prev => new Set(prev).add(elementId));
        } else if (target === 'directives' && result.directives) {
          setIaGeneratedDirectives(prev => ({ ...prev, [elementId]: result.directives }));
        } else if (target === 'guide' && result.guideEtapes) {
          setIaGeneratedGuideEtapes(prev => ({ ...prev, [elementId]: result.guideEtapes }));
        }
      }
    } catch (err) {
      console.error('[SGSEvaluation] Erreur génération IA:', err);
    } finally {
      setIaGenerating(null);
    }
  }, [onGenerateByIA, iaGenerating]);

  React.useEffect(() => {
    if (existingEvaluation) {
      const byElem: { [elementId: string]: SGSQuestion[] } = {};
      existingEvaluation.composantes.forEach(comp => {
        comp.elements.forEach(elem => {
          byElem[elem.elementId] = elem.questions.map(q => ({ ...q }));
        });
      });
      setQuestionsByElement(byElem);
      setObservations(existingEvaluation.observations || '');
      setElementNotes(existingEvaluation.elementNotes || {});
    } else if (previousEvaluation) {
      const byElem: { [elementId: string]: SGSQuestion[] } = {};
      const modes: { [elementId: string]: ModeSaisie } = {};
      previousEvaluation.composantes.forEach(comp => {
        comp.elements.forEach(elem => {
          const adjustedQuestions = elem.questions.map(q => {
            let adjustedLevel = q.niveau;
            let raison = 'Évaluation précédente';
            if (riskTrend === 'degrading' && q.niveau !== 'absent') {
              const idx = PAOE_ORDER.indexOf(q.niveau);
              if (idx > 0) {
                adjustedLevel = PAOE_ORDER[idx - 1];
                raison = 'Risque en dégradation — suggestion ajustée';
              }
            } else if (riskTrend === 'improving' && q.niveau !== 'efficace') {
              const idx = PAOE_ORDER.indexOf(q.niveau);
              if (idx < PAOE_ORDER.length - 1) {
                adjustedLevel = PAOE_ORDER[idx + 1];
                raison = 'Risque en amélioration — suggestion ajustée';
              }
            }
            return {
              ...q,
              niveau: adjustedLevel,
              prefilled: true,
              suggestion: { previousLevel: q.niveau, adjustedLevel: adjustedLevel !== q.niveau ? adjustedLevel : undefined, raison },
            };
          });
          byElem[elem.elementId] = adjustedQuestions;
          modes[elem.elementId] = 'clavier';
        });
      });
      setQuestionsByElement(byElem);
      setModeSaisieByElement(modes);
      setObservations('');
    } else if (sgsTemplate) {
      const initial: { [elementId: string]: SGSQuestion[] } = {};
      const modes: { [elementId: string]: ModeSaisie } = {};
      SGS_COMPOSANTES.forEach(comp => {
        comp.elements.forEach(elem => {
          const val = sgsTemplate[elem.id];
          if (Array.isArray(val) && val.length > 0) {
            initial[elem.id] = (val as any[]).map((q, qi) => ({ ...q, id: `${elem.id}.q${qi + 1}`, niveau: 'absent' as PAOELevel }));
          } else if (val && typeof val === 'object' && !Array.isArray(val)) {
            const obj = val as Record<string, unknown>;
            if (Array.isArray(obj.questions) && obj.questions.length > 0) {
              initial[elem.id] = (obj.questions as any[]).map((q, qi) => ({ ...q, id: `${elem.id}.q${qi + 1}`, niveau: 'absent' as PAOELevel }));
            } else {
              initial[elem.id] = elem.questions.map(q => ({ ...q }));
            }
          } else {
            initial[elem.id] = elem.questions.map(q => ({ ...q }));
          }
          modes[elem.id] = 'clavier';
        });
      });
      setQuestionsByElement(initial);
      setModeSaisieByElement(modes);
      setObservations('');
    } else {
      const initial: { [elementId: string]: SGSQuestion[] } = {};
      const modes: { [elementId: string]: ModeSaisie } = {};
      SGS_COMPOSANTES.forEach(comp => {
        comp.elements.forEach(elem => {
          initial[elem.id] = elem.questions.map(q => ({ ...q }));
          modes[elem.id] = 'clavier';
        });
      });
      setQuestionsByElement(initial);
      setModeSaisieByElement(modes);
      setObservations('');
    }
  }, [existingEvaluation, previousEvaluation, sgsTemplate, isOpen, riskTrend]);

  const handleQuestionChange = useCallback((elementId: string, questionId: string, niveau: PAOELevel) => {
    if (!questionId) return;
    setQuestionsByElement(prev => {
      let questions = prev[elementId];
      if (!questions) {
        for (const comp of SGS_COMPOSANTES) {
          const elem = comp.elements.find(e => e.id === elementId);
          if (elem) { questions = elem.questions.map(q => ({ ...q })); break; }
        }
        if (!questions) return prev;
      }
      const oldQ = questions.find(q => q.id === questionId);
      if (oldQ && oldQ.niveau !== niveau && (oldQ.generatedByIA || oldQ.prefilled)) {
        import('@/lib/sgsMemory').then(m => m.recordSGSLevelCorrection(
          aerodromeId, surveillanceId, parseInt(elementId.split('.')[0], 10), elementId, questionId,
          oldQ.ref, oldQ.texte, oldQ.niveau, niveau
        ));
      }
      const updated = questions.map(q => q.id === questionId ? { ...q, niveau } : q);
      return { ...prev, [elementId]: updated };
    });
  }, [aerodromeId, surveillanceId]);

  const handleAddQuestion = useCallback((elementId: string, question: SGSQuestion, afterQuestionId?: string) => {
    setQuestionsByElement(prev => {
      const questions = prev[elementId];
      if (!questions) return prev;
      if (!afterQuestionId) return { ...prev, [elementId]: [...questions, question] };
      const idx = questions.findIndex(q => q.id === afterQuestionId);
      if (idx === -1) return { ...prev, [elementId]: [...questions, question] };
      const next = [...questions];
      next.splice(idx + 1, 0, question);
      return { ...prev, [elementId]: next };
    });
  }, []);

  const handleRemoveQuestion = useCallback((elementId: string, questionId: string) => {
    setQuestionsByElement(prev => {
      const questions = prev[elementId];
      if (!questions) return prev;
      return { ...prev, [elementId]: questions.filter(q => q.id !== questionId) };
    });
  }, []);

  const handleAddPreuve = useCallback((elementId: string, questionId: string, preuve: { id: string; nom: string; url: string; dateUpload: string }) => {
    setQuestionsByElement(prev => {
      const questions = prev[elementId];
      if (!questions) return prev;
      const updated = questions.map(q => q.id === questionId ? { ...q, preuves: [...(q.preuves || []), preuve] } : q);
      return { ...prev, [elementId]: updated };
    });
  }, []);

  const handleRemovePreuve = useCallback((elementId: string, questionId: string, preuveId: string) => {
    setQuestionsByElement(prev => {
      const questions = prev[elementId];
      if (!questions) return prev;
      const updated = questions.map(q => q.id === questionId ? { ...q, preuves: (q.preuves || []).filter(p => p.id !== preuveId) } : q);
      return { ...prev, [elementId]: updated };
    });
  }, []);

  const handleObservationChange = useCallback((elementId: string, questionId: string, observation: string, stylusData?: string) => {
    setQuestionsByElement(prev => {
      const questions = prev[elementId];
      if (!questions) return prev;
      const updated = questions.map(q => q.id === questionId ? { ...q, justification: observation, ...(stylusData ? { observation_stylus_data: stylusData } : {}) } : q);
      return { ...prev, [elementId]: updated };
    });
  }, []);

  const handleModeSaisieChange = useCallback((elementId: string, mode: ModeSaisie) => {
    setModeSaisieByElement(prev => ({ ...prev, [elementId]: mode }));
  }, []);

  const toggleComposante = useCallback((id: number) => {
    setExpandedComposantes(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const toggleElement = useCallback((id: string) => {
    setExpandedElements(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const evaluation = useMemo(() => {
    return buildEvaluationSGS(aerodromeId, surveillanceId, inspecteurId, inspecteurNom, questionsByElement);
  }, [questionsByElement, aerodromeId, surveillanceId, inspecteurId, inspecteurNom]);

  const totalQuestions = Object.values(questionsByElement).flat().length;
  const evaluatedQuestions = Object.values(questionsByElement).flat().filter(q => q.niveau !== 'absent').length;

  if (!isOpen) return null;

  return createPortal(
    <div className="modal-overlay" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Fenêtre de dialogue" className="modal-content max-w-6xl max-h-[95vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <div className="border-t-4 border-t-brand rounded-2xl overflow-hidden">
          <div className="modal-header bg-gradient-to-r from-brand/10 to-transparent sticky top-0 z-10">
            <div className="modal-title">
              <Brain className="w-5 h-5 text-brand" />
              Évaluation de la maturité SGS — Modèle PAOE (RAS 19 et RAS 14)
            </div>
            <button aria-label="Fermer" className="modal-close" onClick={onClose}><X className="w-4 h-4" /></button>
          </div>

          <div className="modal-body p-5">
            {/* En-tête surveillance */}
            <div className="mb-4 p-3 bg-gray-50 rounded-lg border border-border">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-sm">
                <div className="flex items-center gap-2"><MapPin className="w-4 h-4 text-brand" /><div><p className="text-[11px] text-muted-foreground">Aérodrome</p><p className="font-medium">{aerodromeNom || aerodromeId}</p></div></div>
                <div className="flex items-center gap-2"><Shield className="w-4 h-4 text-brand" /><div><p className="text-[11px] text-muted-foreground">Type</p><p className="font-medium">{surveillanceType || '—'}</p></div></div>
                <div className="flex items-center gap-2"><Calendar className="w-4 h-4 text-brand" /><div><p className="text-[11px] text-muted-foreground">Date</p><p className="font-medium">{surveillanceDate ? formatDateCourte(surveillanceDate) : '—'}</p></div></div>
                <div className="flex items-center gap-2"><Users className="w-4 h-4 text-brand" /><div><p className="text-[11px] text-muted-foreground">Équipe</p><EquipeNoms surveillanceId={surveillanceId} /></div></div>
              </div>
            </div>

            {/* Panneau apprentissage SGS */}
            <SGSLearningPanel aerodromeId={aerodromeId} />

            {/* Statistiques temps réel */}
            <div className="mb-4 p-3 bg-brand/5 rounded-lg border border-brand/20">
              <div className="flex items-center justify-between mb-2">
                <div>
                  <p className="text-xs text-muted-foreground">Progression</p>
                  <p className="text-sm font-semibold">{evaluatedQuestions}/{totalQuestions} questions évaluées ({totalQuestions > 0 ? Math.round((evaluatedQuestions / totalQuestions) * 100) : 0}%)</p>
                </div>
                <div className="text-right">
                  <p className="text-xs text-muted-foreground">Score maturité global</p>
                  <p className="text-2xl font-bold text-brand">{evaluation.scoreGlobal}%</p>
                </div>
              </div>
              <div className="progress h-2 mb-3">
                <div className="progress-bar progress-fill bg-brand" style={{ '--pf': totalQuestions > 0 ? Math.round((evaluatedQuestions / totalQuestions) * 100) : 0 } as React.CSSProperties} />
              </div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-sm font-semibold flex items-center gap-2">
                  Niveau PAOE · Maturité SGS :
                  <span className={`badge font-semibold ${
                    (() => {
                      const n = totalQuestions > 0 ? getPAOENiveauFromScore(evaluation.scoreGlobal) : 'absent';
                      if (n === 'efficace')     return 'success';
                      if (n === 'operationnel') return 'primary';
                      if (n === 'approprie')    return 'warning';
                      if (n === 'present')      return 'muted';
                      return 'danger';
                    })()
                  }`}>
                    {getNiveauLabel(totalQuestions > 0 ? getPAOENiveauFromScore(evaluation.scoreGlobal) : 'absent')}
                  </span>
                  <span className={`${getNiveauN0N5BadgeClass(evaluation.scoreGlobal)} font-bold`}>
                    {getNiveauN0N5Label(evaluation.scoreGlobal)}
                  </span>
                </span>
              </div>
              <div className="grid grid-cols-5 gap-2">
                {evaluation.composantes.map(comp => (
                  <div key={comp.id} className="text-center p-2 bg-white rounded border">
                    <p className="text-[11px] text-muted-foreground">C{comp.id}</p>
                    <p className="text-lg font-bold">{comp.score}%</p>
                    <p className={`text-[11px] font-medium ${getPAOEColor(comp.niveauGlobal).split(' ')[1]}`}>{getNiveauLabel(comp.niveauGlobal)}</p>
                    <div className="progress h-1 mt-1"><div className="progress-bar progress-fill bg-brand" style={{ '--pf': comp.score } as React.CSSProperties} /></div>
                  </div>
                ))}
              </div>
            </div>

            {/* Second regard AERORISQ : restants + cohérence (temps réel) */}
            <SGSEvaluationVigilance
              questionsByElement={questionsByElement}
              elementNotes={elementNotes}
              niveauRisqueSite={niveauRisqueSiteModal}
              onAllerElement={(elementId) => {
                setExpandedComposantes(new Set(SGS_COMPOSANTES.map(c => c.id)));
                setExpandedElements(prev => new Set(prev).add(elementId));
                document.getElementById(`sgs-elem-${elementId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
              }}
              onToutDeplier={() => {
                setExpandedComposantes(new Set(SGS_COMPOSANTES.map(c => c.id)));
                setExpandedElements(new Set(SGS_COMPOSANTES.flatMap(c => c.elements.map(e => e.id))));
              }}
            />

            {/* Composantes */}
            {SGS_COMPOSANTES.map(compDef => {
              const isExpanded = expandedComposantes.has(compDef.id);
              const elements = compDef.elements.map(elemDef => {
                const questions = questionsByElement[elemDef.id] || elemDef.questions;
                const { score, niveauGlobal } = computeSGSElementScore(questions);
                return { ...elemDef, questions, score, niveauGlobal };
              });
              const { score: compScore, niveauGlobal: compNiveau } = computeSGSComposanteScore(elements);

              return (
                <Card key={compDef.id} className="mb-4 overflow-hidden [&>div:last-child]:p-0">
                  <div role="button" tabIndex={0} onKeyDown={clavierActivation}
                    className={`flex items-center gap-3 px-7 py-5 border-b border-border cursor-pointer transition-colors ${isExpanded ? 'bg-brand/5' : 'bg-gray-50'} hover:bg-brand-soft`}
                    onClick={() => toggleComposante(compDef.id)}
                  >
                    <Shield className="w-5 h-5 text-brand shrink-0" />
                    <span className="inline-flex items-center justify-center w-7 h-7 rounded-md text-[13px] font-bold bg-brand text-brand-foreground shrink-0">{compDef.id}</span>
                    <div className="flex-1 min-w-0">
                      <p className="font-semibold text-sm">{compDef.label}</p>
                      <p className="text-xs text-muted-foreground">Poids: {Math.round(compDef.poids * 100)}% — {compDef.elements.length} éléments</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className={`${getPAOEBadgeClass(compNiveau)} font-semibold text-sm`}>{compScore}% — {getNiveauLabel(compNiveau)}</span>
                      {isExpanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="p-3 border-t border-border">
                      {compDef.elements.map(elemDef => {
                        const questions = questionsByElement[elemDef.id] || elemDef.questions;
                        const isElementExpanded = expandedElements.has(elemDef.id);
                        const { score: elemScore, niveauGlobal: elemNiveau } = computeSGSElementScore(questions);

                        return (
                          <div key={elemDef.id} className="mb-2">
                            <div role="button" tabIndex={0} onKeyDown={clavierActivation}
                              id={`sgs-elem-${elemDef.id}`}
                              className="flex items-center justify-between p-2 bg-gray-50 rounded cursor-pointer hover:bg-gray-100 scroll-mt-32"
                              onClick={() => toggleElement(elemDef.id)}
                            >
                              <div className="flex items-center gap-2">
                                <span className="code-oaci-badge text-[11px]">{compDef.prefixe}-{elemDef.id}</span>
                                <span className="text-sm font-medium">{elemDef.label}</span>
                              </div>
                              <div className="flex items-center gap-2">
                                <span className={`${getPAOEBadgeClass(elemNiveau)} text-[11px] font-semibold`}>{getNiveauLabel(elemNiveau)} — {elemScore}%</span>
                                {isElementExpanded ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
                              </div>
                            </div>
                            {isElementExpanded && (
                              <ElementTable
                                elementDef={{ ...elemDef, iaDirectives: editedDirectives[elemDef.id] || iaGeneratedDirectives[elemDef.id] || iaDataByElement[elemDef.id]?.directives, iaGuideEtapes: editedGuideEtapes[elemDef.id] || iaGeneratedGuideEtapes[elemDef.id] || iaDataByElement[elemDef.id]?.guideEtapes } as any}
                                composantePrefixe={compDef.prefixe}
                                questions={questions}
                                modeSaisie={modeSaisieByElement[elemDef.id] || 'clavier'}
                                onModeSaisieChange={(mode) => handleModeSaisieChange(elemDef.id, mode)}
                                onQuestionChange={(questionId, niveau) => handleQuestionChange(elemDef.id, questionId, niveau)}
                                onAddQuestion={(question, afterQuestionId) => handleAddQuestion(elemDef.id, question, afterQuestionId)}
                                onRemoveQuestion={(questionId) => handleRemoveQuestion(elemDef.id, questionId)}
                                onAddPreuve={(questionId, preuve) => handleAddPreuve(elemDef.id, questionId, preuve)}
                                onRemovePreuve={(questionId, preuveId) => handleRemovePreuve(elemDef.id, questionId, preuveId)}
                                onObservationChange={(questionId, obs, stylus) => handleObservationChange(elemDef.id, questionId, obs, stylus)}
                                onUpdateQuestion={(questionId, patch) => handleUpdateQuestion(elemDef.id, questionId, patch)}
                                onDirectivesChange={(directives) => handleDirectivesChange(elemDef.id, directives)}
                                onGuideChange={(guide) => handleGuideChange(elemDef.id, guide)}
                                readOnly={readOnly}
                                structureReadOnly={structureReadOnly}
                                onGenerateByIA={onGenerateByIA ? () => handleGenerateByIA(compDef.id, elemDef.id) : undefined}
                                isGeneratingIA={iaGenerating === `${compDef.id}-${elemDef.id}`}
                                hasGeneratedIA={iaGeneratedElements.has(elemDef.id)}
                                onSuggestDirectives={onGenerateByIA ? () => handleGenerateByIA(compDef.id, elemDef.id, 'directives') : undefined}
                                isSuggestingDirectives={iaGenerating === `${compDef.id}-${elemDef.id}:directives`}
                                onSuggestGuide={onGenerateByIA ? () => handleGenerateByIA(compDef.id, elemDef.id, 'guide') : undefined}
                                isSuggestingGuide={iaGenerating === `${compDef.id}-${elemDef.id}:guide`}
                                noteQuestions={elementNotes[elemDef.id]?.questions}
                                noteDirectives={elementNotes[elemDef.id]?.directives}
                                noteGuide={elementNotes[elemDef.id]?.guide}
                                onNoteChange={(col, val) => handleElementNoteChange(elemDef.id, col, val)}
                                surveillanceId={surveillanceId}
                              />
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </Card>
              );
            })}

            {!readOnly && (
              <div className="mt-4">
                <label className="text-xs text-muted-foreground mb-1 block">Observations générales</label>
                <AutoResizeTextarea aria-label="Observations sur la maturité globale du SGS..."
                  value={observations}
                  onChange={(e) => setObservations(e.target.value)}
                  placeholder="Observations sur la maturité globale du SGS..."
                  rows={3}
                  className={`form-textarea w-full text-sm ${focusClass}`}
                />
              </div>
            )}
          </div>

          <div className="modal-footer sticky bottom-0 bg-background border-t border-border">
            <button className="btn btn-sm px-3 py-1 btn-secondary" onClick={onClose}>{readOnly ? 'Fermer' : 'Annuler'}</button>
            {!readOnly && (
              <button className="btn btn-sm px-3 py-1 btn-primary" onClick={() => { onSave({ ...evaluation, observations, elementNotes }); onClose(); }}>
                <Save className="w-4 h-4" /> Enregistrer l'évaluation
              </button>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}

// ── Full-page version (no modal/portal) ──
interface SGSEvaluationContentProps {
  aerodromeId: string;
  surveillanceId: string;
  aerodromeNom?: string;
  surveillanceType?: string;
  surveillanceDate?: string;
  equipeCount?: number;
  inspecteurId: string;
  inspecteurNom: string;
  onSave: (evaluation: EvaluationSGS) => void;
  onComplete?: () => void;
  onSigner?: (signatureUrl: string) => void;
  onSaveSGSTemplate?: (template: Record<string, unknown[]>) => void;
  sgsTemplate?: Record<string, unknown>;
  existingEvaluation?: EvaluationSGS | null;
  previousEvaluation?: EvaluationSGS | null;
  readOnly?: boolean;
  structureReadOnly?: boolean;
  /** Masque les boutons « Enregistrer » (header + footer) quand la sauvegarde est gérée par la page parente */
  showSaveButton?: boolean;
  isSigned?: boolean;
  riskTrend?: 'stable' | 'improving' | 'degrading';
  onGenerateByIA?: (composanteId: number, elementId: string) => Promise<{
    questions: { ref: string; texte: string; sourceReglementaire: string }[]
    directives: { present: string[]; approprie: string[]; operationnel: string[]; efficace: string[] }
    guideEtapes: { etape: number; titre: string; actions: string[] }[]
  } | null>;
  /** Valide une proposition IA (item ajouté/modifié par le Chat) — retire la brillance */
  onValidateProposal?: (itemId: string) => void;
  /** Remonte les modifications de structure SGS (questions/directives/guide) vers la page parente
   * pour qu'elles soient persistées (ex. éditeur Kit Inspecteur). */
  onChange?: (template: Record<string, { questions?: SGSQuestion[]; directives?: SGSDirectives; guideEtapes?: SGSGuideEtape[] }>) => void;
  /** Remonte le score global PAOE (0-100) en temps réel, pour l'affichage du niveau de maturité
   * N1-N5 dans l'en-tête de la page parente pendant la saisie. */
  onScoreChange?: (scoreGlobal: number) => void;
  onBack?: () => void;
}

export function SGSEvaluationContent({
  aerodromeId, surveillanceId, aerodromeNom, surveillanceType, surveillanceDate, equipeCount,
  inspecteurId, inspecteurNom, onSave, onComplete, onSigner, onSaveSGSTemplate, sgsTemplate, existingEvaluation, previousEvaluation, readOnly = false, structureReadOnly = false, showSaveButton = true, isSigned = false, riskTrend = 'stable',
  onGenerateByIA, onValidateProposal, onChange, onBack, onScoreChange,
}: SGSEvaluationContentProps) {
  const [questionsByElement, setQuestionsByElement] = useState<{ [elementId: string]: SGSQuestion[] }>({});
  const [modeSaisieByElement, setModeSaisieByElement] = useState<{ [elementId: string]: ModeSaisie }>({});
  // Directives / guide modifiés par l'inspecteur dans le Kit — remontés via onDirectivesChange/onGuideChange
  const [editedDirectives, setEditedDirectives] = useState<Record<string, SGSDirectives>>({});
  const [editedGuideEtapes, setEditedGuideEtapes] = useState<Record<string, SGSGuideEtape[]>>({});
  const [expandedComposantes, setExpandedComposantes] = useState<Set<number>>(() => new Set(SGS_COMPOSANTES.map(c => c.id)));
  // Niveau du site pour la règle tout-SA suspect (cohérence d'ensemble).
  const niveauRisqueSiteContent = useAppStore(s => s.profilsRisque)?.[aerodromeId]?.niveau;
  const [expandedElements, setExpandedElements] = useState<Set<string>>(() => new Set(SGS_COMPOSANTES.flatMap(c => c.elements.map(e => e.id))));
  const [observations, setObservations] = useState('');
  const [elementNotes, setElementNotes] = useState<Record<string, SGSElementNotes>>({});
  const [iaGenerating, setIaGenerating] = useState<string | null>(null);
  const [iaGeneratedElements, setIaGeneratedElements] = useState<Set<string>>(new Set());
  const [iaGeneratedDirectives, setIaGeneratedDirectives] = useState<Record<string, SGSDirectives>>({});
  const [iaGeneratedGuideEtapes, setIaGeneratedGuideEtapes] = useState<Record<string, SGSGuideEtape[]>>({});
  const [signatureDialogOpen, setSignatureDialogOpen] = useState(false);
  const [alerteSignature, setAlerteSignature] = useState<string | null>(null);

  // Dernier template appliqué — évite de réinitialiser les edits de l'inspecteur
  // quand sgsTemplate change d'identité (retour des modifications via onChange)
  const templateInitializedRef = useRef<string | null>(null);
  // Nombre de questions du template appliqué — permet de ne jamais écraser une
  // version complète par une version tronquée (fallback périmé) arrivée en retard.
  const appliedTemplateTotalRef = useRef(0);

  // Données IA (directives + guide) extraites du template SGS si disponible
  const iaDataByElement = useMemo(() => {
    if (!sgsTemplate) return {};
    const map: Record<string, { directives: SGSDirectives; guideEtapes: SGSGuideEtape[] }> = {};
    for (const key of Object.keys(sgsTemplate)) {
      const val = sgsTemplate[key];
      if (val && typeof val === 'object' && !Array.isArray(val)) {
        const obj = val as Record<string, unknown>;
        if (obj.directives && obj.guideEtapes) {
          map[key] = { directives: obj.directives as SGSDirectives, guideEtapes: obj.guideEtapes as SGSGuideEtape[] };
        }
      }
    }
    return map;
  }, [sgsTemplate]);

  const handleElementNoteChange = useCallback((elementId: string, col: keyof SGSElementNotes, val: string) => {
    setElementNotes(prev => ({ ...prev, [elementId]: { ...prev[elementId], [col]: val } }));
  }, []);

  // Mise à jour d'un champ structurel d'une question (texte, ref, sourceReglementaire)
  const handleUpdateQuestion = useCallback((elementId: string, questionId: string, patch: Partial<SGSQuestion>) => {
    userEditedRef.current = true;
    setQuestionsByElement(prev => {
      const questions = prev[elementId];
      if (!questions) return prev;
      return { ...prev, [elementId]: questions.map(q => q.id === questionId ? { ...q, ...patch } : q) };
    });
  }, []);

  const handleDirectivesChange = useCallback((elementId: string, directives: SGSDirectives) => {
    userEditedRef.current = true;
    setEditedDirectives(prev => ({ ...prev, [elementId]: directives }));
  }, []);

  const handleGuideChange = useCallback((elementId: string, guide: SGSGuideEtape[]) => {
    userEditedRef.current = true;
    setEditedGuideEtapes(prev => ({ ...prev, [elementId]: guide }));
  }, []);

  // Ne remonter les modifications SGS qu'après une édition réelle de structure
  // (question/directive/guide), pas au simple chargement initial.
  const userEditedRef = useRef(false);

  // Remonte les modifications de structure SGS vers la page parente (persistance Kit Inspecteur)
  useEffect(() => {
    if (!onChange) return;
    if (!userEditedRef.current) return;
    const payload: Record<string, { questions?: SGSQuestion[]; directives?: SGSDirectives; guideEtapes?: SGSGuideEtape[] }> = {};
    SGS_COMPOSANTES.forEach(comp => {
      comp.elements.forEach(elem => {
        const entry: { questions?: SGSQuestion[]; directives?: SGSDirectives; guideEtapes?: SGSGuideEtape[] } = {};
        const questions = questionsByElement[elem.id];
        if (questions && questions.length > 0) entry.questions = questions;
        const directives = editedDirectives[elem.id] || iaGeneratedDirectives[elem.id] || iaDataByElement[elem.id]?.directives;
        if (directives) entry.directives = directives;
        const guide = editedGuideEtapes[elem.id] || iaGeneratedGuideEtapes[elem.id] || iaDataByElement[elem.id]?.guideEtapes;
        if (guide && guide.length > 0) entry.guideEtapes = guide;
        if (Object.keys(entry).length > 0) payload[elem.id] = entry;
      });
    });
    onChange(payload);
  }, [onChange, questionsByElement, editedDirectives, editedGuideEtapes, iaGeneratedDirectives, iaGeneratedGuideEtapes, iaDataByElement]);

  const handleGenerateByIA = useCallback(async (composanteId: number, elementId: string, target: 'questions' | 'directives' | 'guide' = 'questions') => {
    if (!onGenerateByIA || iaGenerating) return;
    const key = `${composanteId}-${elementId}`;
    setIaGenerating(target === 'questions' ? key : `${key}:${target}`);
    try {
      const result = await onGenerateByIA(composanteId, elementId);
      if (result) {
        userEditedRef.current = true;
        if (target === 'questions') {
          setQuestionsByElement(prev => {
            const existing = prev[elementId] || [];
            const existingRefs = new Set(existing.map(q => q.ref));
            const newQuestions: SGSQuestion[] = result.questions
              .filter(q => !existingRefs.has(q.ref))
              .map(q => ({
                id: `${elementId}.${q.ref}`,
                ref: q.ref,
                texte: q.texte,
                niveau: 'absent' as PAOELevel,
                sourceReglementaire: q.sourceReglementaire,
                generatedByIA: true,
                statutIA: 'nouvelle' as const,
              }));
            return { ...prev, [elementId]: [...existing, ...newQuestions] };
          });
          setIaGeneratedElements(prev => new Set(prev).add(elementId));
        } else if (target === 'directives' && result.directives) {
          setIaGeneratedDirectives(prev => ({ ...prev, [elementId]: result.directives }));
        } else if (target === 'guide' && result.guideEtapes) {
          setIaGeneratedGuideEtapes(prev => ({ ...prev, [elementId]: result.guideEtapes }));
        }
      }
    } catch (err) {
      console.error('[SGSEvaluationContent] Erreur génération IA:', err);
    } finally {
      setIaGenerating(null);
    }
  }, [onGenerateByIA, iaGenerating]);

  React.useEffect(() => {
    if (existingEvaluation) {
      const byElem: { [elementId: string]: SGSQuestion[] } = {};
      existingEvaluation.composantes.forEach(comp => {
        comp.elements.forEach(elem => {
          byElem[elem.elementId] = elem.questions.map(q => ({ ...q }));
        });
      });
      setQuestionsByElement(byElem);
      setObservations(existingEvaluation.observations || '');
      setElementNotes(existingEvaluation.elementNotes || {});
      templateInitializedRef.current = 'evaluation';
      return;
    }
    if (previousEvaluation) {
      const byElem: { [elementId: string]: SGSQuestion[] } = {};
      const modes: { [elementId: string]: ModeSaisie } = {};
      previousEvaluation.composantes.forEach(comp => {
        comp.elements.forEach(elem => {
          const adjustedQuestions = elem.questions.map(q => {
            let adjustedLevel = q.niveau;
            let raison = 'Évaluation précédente';
            if (riskTrend === 'degrading' && q.niveau !== 'absent') {
              const idx = PAOE_ORDER.indexOf(q.niveau);
              if (idx > 0) {
                adjustedLevel = PAOE_ORDER[idx - 1];
                raison = 'Risque en dégradation — suggestion ajustée';
              }
            } else if (riskTrend === 'improving' && q.niveau !== 'efficace') {
              const idx = PAOE_ORDER.indexOf(q.niveau);
              if (idx < PAOE_ORDER.length - 1) {
                adjustedLevel = PAOE_ORDER[idx + 1];
                raison = 'Risque en amélioration — suggestion ajustée';
              }
            }
            return {
              ...q,
              niveau: adjustedLevel,
              prefilled: true,
              suggestion: { previousLevel: q.niveau, adjustedLevel: adjustedLevel !== q.niveau ? adjustedLevel : undefined, raison },
            };
          });
          byElem[elem.elementId] = adjustedQuestions;
          modes[elem.elementId] = 'clavier';
        });
      });
      setQuestionsByElement(byElem);
      setModeSaisieByElement(modes);
      setObservations('');
      templateInitializedRef.current = 'evaluation';
      return;
    }

    if (sgsTemplate) {
      // Nombre total de questions du template — permet d'éviter d'écraser une
      // version complète par une version tronquée (fallback périmé) qui arrive
      // en retard (chargement asynchrone de masterChecklists depuis Supabase).
      const totalQuestions = () => {
        let total = 0;
        for (const key of Object.keys(sgsTemplate)) {
          const val = sgsTemplate[key];
          if (Array.isArray(val)) total += val.length;
          else if (val && typeof val === 'object') {
            const obj = val as Record<string, unknown>;
            if (Array.isArray(obj.questions)) total += obj.questions.length;
          }
        }
        return total;
      };
      const newTotal = totalQuestions();
      const previousTotal = templateInitializedRef.current === 'template' ? (appliedTemplateTotalRef.current ?? 0) : 0;
      // Première initialisation, ou template strictement plus riche → réinitialiser.
      if (templateInitializedRef.current !== 'template' || newTotal > previousTotal) {
        templateInitializedRef.current = 'template';
        appliedTemplateTotalRef.current = newTotal;
        const initial: { [elementId: string]: SGSQuestion[] } = {};
        const modes: { [elementId: string]: ModeSaisie } = {};
        SGS_COMPOSANTES.forEach(comp => {
          comp.elements.forEach(elem => {
            const val = sgsTemplate[elem.id];
            if (Array.isArray(val) && val.length > 0) {
              initial[elem.id] = (val as any[]).map((q, qi) => ({ ...q, id: `${elem.id}.q${qi + 1}`, niveau: 'absent' as PAOELevel }));
            } else if (val && typeof val === 'object' && !Array.isArray(val)) {
              const obj = val as Record<string, unknown>;
              if (Array.isArray(obj.questions) && obj.questions.length > 0) {
                initial[elem.id] = (obj.questions as any[]).map((q, qi) => ({ ...q, id: `${elem.id}.q${qi + 1}`, niveau: 'absent' as PAOELevel }));
              } else {
                initial[elem.id] = elem.questions.map(q => ({ ...q }));
              }
            } else {
              initial[elem.id] = elem.questions.map(q => ({ ...q }));
            }
            modes[elem.id] = 'clavier';
          });
        });
        setQuestionsByElement(initial);
        setModeSaisieByElement(modes);
        setObservations('');
      }
      return;
    }

    // Aucun template ni évaluation : questions par défaut (uniquement si rien n'a encore été initialisé)
    if (templateInitializedRef.current === null) {
      templateInitializedRef.current = 'default';
      const initial: { [elementId: string]: SGSQuestion[] } = {};
      const modes: { [elementId: string]: ModeSaisie } = {};
      SGS_COMPOSANTES.forEach(comp => {
        comp.elements.forEach(elem => {
          initial[elem.id] = elem.questions.map(q => ({ ...q }));
          modes[elem.id] = 'clavier';
        });
      });
      setQuestionsByElement(initial);
      setModeSaisieByElement(modes);
      setObservations('');
    }
  }, [existingEvaluation, previousEvaluation, sgsTemplate, riskTrend]);

  const handleQuestionChange = useCallback((elementId: string, questionId: string, niveau: PAOELevel) => {
    if (!questionId) return;
    setQuestionsByElement(prev => {
      let questions = prev[elementId];
      if (!questions) {
        for (const comp of SGS_COMPOSANTES) {
          const elem = comp.elements.find(e => e.id === elementId);
          if (elem) { questions = elem.questions.map(q => ({ ...q })); break; }
        }
        if (!questions) return prev;
      }
      const oldQ = questions.find(q => q.id === questionId);
      if (oldQ && oldQ.niveau !== niveau && (oldQ.generatedByIA || oldQ.prefilled)) {
        const composanteId = parseInt(elementId.split('.')[0], 10);
        import('@/lib/sgsMemory').then(m => m.recordSGSLevelCorrection(
          aerodromeId, surveillanceId, composanteId, elementId, questionId,
          oldQ.ref, oldQ.texte, oldQ.niveau, niveau
        ));
      }
      const updated = questions.map(q => q.id === questionId ? { ...q, niveau } : q);
      return { ...prev, [elementId]: updated };
    });
  }, [aerodromeId, surveillanceId]);

  const handleAddQuestion = useCallback((elementId: string, question: SGSQuestion, afterQuestionId?: string) => {
    userEditedRef.current = true;
    setQuestionsByElement(prev => {
      const questions = prev[elementId];
      if (!questions) return prev;
      if (!afterQuestionId) return { ...prev, [elementId]: [...questions, question] };
      const idx = questions.findIndex(q => q.id === afterQuestionId);
      if (idx === -1) return { ...prev, [elementId]: [...questions, question] };
      const next = [...questions];
      next.splice(idx + 1, 0, question);
      return { ...prev, [elementId]: next };
    });
  }, []);

  const handleRemoveQuestion = useCallback((elementId: string, questionId: string) => {
    userEditedRef.current = true;
    setQuestionsByElement(prev => {
      const questions = prev[elementId];
      if (!questions) return prev;
      return { ...prev, [elementId]: questions.filter(q => q.id !== questionId) };
    });
  }, []);

  const handleAddPreuve = useCallback((elementId: string, questionId: string, preuve: { id: string; nom: string; url: string; dateUpload: string }) => {
    setQuestionsByElement(prev => {
      const questions = prev[elementId];
      if (!questions) return prev;
      const updated = questions.map(q => q.id === questionId ? { ...q, preuves: [...(q.preuves || []), preuve] } : q);
      return { ...prev, [elementId]: updated };
    });
  }, []);

  const handleRemovePreuve = useCallback((elementId: string, questionId: string, preuveId: string) => {
    setQuestionsByElement(prev => {
      const questions = prev[elementId];
      if (!questions) return prev;
      const updated = questions.map(q => q.id === questionId ? { ...q, preuves: (q.preuves || []).filter(p => p.id !== preuveId) } : q);
      return { ...prev, [elementId]: updated };
    });
  }, []);

  const handleObservationChange = useCallback((elementId: string, questionId: string, observation: string, stylusData?: string) => {
    setQuestionsByElement(prev => {
      const questions = prev[elementId];
      if (!questions) return prev;
      const updated = questions.map(q => q.id === questionId ? { ...q, justification: observation, ...(stylusData ? { observation_stylus_data: stylusData } : {}) } : q);
      return { ...prev, [elementId]: updated };
    });
  }, []);

  const handleModeSaisieChange = useCallback((elementId: string, mode: ModeSaisie) => {
    setModeSaisieByElement(prev => ({ ...prev, [elementId]: mode }));
  }, []);

  const toggleComposante = useCallback((id: number) => {
    setExpandedComposantes(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const toggleElement = useCallback((id: string) => {
    setExpandedElements(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const evaluation = useMemo(() => {
    return buildEvaluationSGS(aerodromeId, surveillanceId, inspecteurId, inspecteurNom, questionsByElement);
  }, [questionsByElement, aerodromeId, surveillanceId, inspecteurId, inspecteurNom]);

  // Remonte le score global en temps réel (niveau de maturité N1-N5 de l'en-tête)
  useEffect(() => {
    if (onScoreChange) onScoreChange(evaluation.scoreGlobal ?? 0);
  }, [evaluation.scoreGlobal, onScoreChange]);

  const totalQuestions = Object.values(questionsByElement).flat().length;
  const evaluatedQuestions = Object.values(questionsByElement).flat().filter(q => q.niveau !== 'absent').length;

  // Suivi live de la délégation SGS du signataire : sans cela, le chef
  // d'équipe et l'inspecteur délégué voyaient figé « Assigné — 0 item · 0 % »
  // pendant toute l'évaluation PAOE (contrairement à la checklist standard).
  useEffect(() => {
    if (readOnly || !inspecteurId || totalQuestions === 0 || evaluatedQuestions === 0) return;
    const st = useAppStore.getState();
    const pct = Math.round((evaluatedQuestions / totalQuestions) * 100);
    const now = new Date().toISOString();
    for (const d of st.getDelegationsBySurveillance(surveillanceId)) {
      if (d.assigne_a !== inspecteurId || d.domaine.toUpperCase() !== 'SGS') continue;
      if (!['assigne', 'checklist_en_cours', 'en_cours'].includes(d.statut)) continue;
      const doitPasserEnCours = pct > 0 && d.statut === 'assigne';
      if ((d.progression ?? 0) === pct && (d.items_count ?? 0) === totalQuestions && !doitPasserEnCours) continue;
      st.updateDelegation(d.id, {
        progression: pct,
        items_count: totalQuestions,
        statut: doitPasserEnCours ? 'checklist_en_cours' : d.statut,
        derniere_activite: now,
        derniere_sync: now,
      });
    }
  }, [evaluatedQuestions, totalQuestions, inspecteurId, surveillanceId, readOnly]);

  const paoeStats = useMemo(() => {
    const allQ = Object.values(questionsByElement).flat();
    return {
      absent: allQ.filter(q => q.niveau === 'absent').length,
      present: allQ.filter(q => q.niveau === 'present').length,
      approprie: allQ.filter(q => q.niveau === 'approprie').length,
      operationnel: allQ.filter(q => q.niveau === 'operationnel').length,
      efficace: allQ.filter(q => q.niveau === 'efficace').length,
    };
  }, [questionsByElement]);

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Header */}
      <div className="bg-white border-b border-border sticky top-0 z-10 shadow-sm">
        <div className="container mx-auto px-6 py-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-4">
              {onBack && (
                <button aria-label="Retour" onClick={onBack} className="btn btn-ghost p-2">
                  <ArrowLeft className="w-5 h-5" />
                </button>
              )}
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-brand flex items-center justify-center">
                  <Brain className="w-5 h-5 text-white" />
                </div>
                <div>
                  <h1 className="text-lg font-bold text-foreground">Évaluation SGS — Modèle PAOE</h1>
                  <p className="text-xs text-muted-foreground">RAS 19 et RAS 14 — {aerodromeNom || aerodromeId}</p>
                </div>
              </div>
            </div>
            {!readOnly && (
              <div className="flex items-center gap-2 flex-wrap justify-end">
                <SignalementChef surveillanceId={surveillanceId} domaine="SGS" compact />
                {showSaveButton && (
                  <button className="btn btn-primary gap-2" onClick={() => onSave({ ...evaluation, observations, elementNotes })}>
                    <Save className="w-4 h-4" /> Enregistrer
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Content */}
      <div className="container mx-auto px-6 py-6 max-w-7xl">
        {/* En-tête surveillance */}
        <div className="mb-4 p-3 bg-white rounded-lg border border-border">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-sm">
            <div className="flex items-center gap-2"><MapPin className="w-4 h-4 text-brand" /><div><p className="text-[11px] text-muted-foreground">Aérodrome</p><p className="font-medium">{aerodromeNom || aerodromeId}</p></div></div>
            <div className="flex items-center gap-2"><Shield className="w-4 h-4 text-brand" /><div><p className="text-[11px] text-muted-foreground">Type</p><p className="font-medium">{surveillanceType || '—'}</p></div></div>
            <div className="flex items-center gap-2"><Calendar className="w-4 h-4 text-brand" /><div><p className="text-[11px] text-muted-foreground">Date</p><p className="font-medium">{surveillanceDate ? formatDateCourte(surveillanceDate) : '—'}</p></div></div>
            <div className="flex items-center gap-2"><Users className="w-4 h-4 text-brand" /><div><p className="text-[11px] text-muted-foreground">Équipe</p><EquipeNoms surveillanceId={surveillanceId} /></div></div>
          </div>
        </div>

        {/* Panneau apprentissage SGS */}
        <SGSLearningPanel aerodromeId={aerodromeId} />

        {/* Statistiques temps réel PAOE */}
        <div className="mb-4 bg-white rounded-lg border border-border overflow-hidden">
          <div className="p-3 border-b border-border bg-gray-50">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold flex items-center gap-2">
                <Activity className="w-4 h-4 text-brand" />
                Statistiques PAOE
              </span>
              <span className="text-xs text-muted-foreground">{evaluatedQuestions}/{totalQuestions} évaluées</span>
            </div>
            <div className="progress h-2 mt-2">
              <div className={`progress-bar progress-fill ${getProgressColor(evaluation.scoreGlobal)}`} style={{ '--pf': totalQuestions > 0 ? Math.round((evaluatedQuestions / totalQuestions) * 100) : 0 } as React.CSSProperties} />
            </div>
          </div>
          <div className="grid grid-cols-5 divide-x divide-brand/20">
            {[
              { label: 'Absent', key: 'absent' as const, short: '—', color: 'text-danger', bg: 'bg-danger/10' },
              { label: 'Présent', key: 'present' as const, short: 'P', color: 'text-gray-700', bg: 'bg-gray-100' },
              { label: 'Approprié', key: 'approprie' as const, short: 'A', color: 'text-warning', bg: 'bg-warning/10' },
              { label: 'Opérationnel', key: 'operationnel' as const, short: 'O', color: 'text-brand', bg: 'bg-brand/10' },
              { label: 'Efficace', key: 'efficace' as const, short: 'E', color: 'text-success', bg: 'bg-success/10' },
            ].map(s => (
              <div key={s.key} className="text-center p-3">
                <span className={`inline-flex items-center justify-center w-8 h-8 rounded-full text-sm font-bold ${s.bg} ${s.color}`}>
                  {s.short}
                </span>
                <p className={`text-2xl font-bold mt-1 ${s.color}`}>{paoeStats[s.key]}</p>
                <p className="text-[11px] text-muted-foreground">{s.label}</p>
              </div>
            ))}
          </div>
          <div className="p-3 border-t border-border bg-gray-50 flex items-center justify-between">
            <span className="text-sm font-semibold">Niveau PAOE · Maturité SGS</span>
            <div className="flex items-center gap-2">
              {/* Badge niveau PAOE (Absent / Présent / Approprié / Opérationnel / Efficace) */}
              <span className={`badge badge-icon font-semibold ${
                (() => {
                  const n = totalQuestions > 0 ? getPAOENiveauFromScore(evaluation.scoreGlobal) : 'absent';
                  if (n === 'efficace')    return 'success';
                  if (n === 'operationnel') return 'primary';
                  if (n === 'approprie')   return 'warning';
                  if (n === 'present')     return 'muted';
                  return 'danger';
                })()
              }`}>
                {getNiveauLabel(totalQuestions > 0 ? getPAOENiveauFromScore(evaluation.scoreGlobal) : 'absent')}
              </span>
              {/* Badge N0–N5 */}
              <span className={`${getNiveauN0N5BadgeClass(evaluation.scoreGlobal)} font-bold`}>
                {getNiveauN0N5Label(evaluation.scoreGlobal)}
              </span>
              <span className="text-xl font-bold text-brand">{evaluation.scoreGlobal}%</span>
            </div>
          </div>
        </div>

        {/* Second regard AERORISQ : restants + cohérence (temps réel) */}
        <SGSEvaluationVigilance
          questionsByElement={questionsByElement}
          elementNotes={elementNotes}
          niveauRisqueSite={niveauRisqueSiteContent}
          onAllerElement={(elementId) => {
            setExpandedComposantes(new Set(SGS_COMPOSANTES.map(c => c.id)));
            setExpandedElements(prev => new Set(prev).add(elementId));
            document.getElementById(`sgs-elem-${elementId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }}
          onToutDeplier={() => {
            setExpandedComposantes(new Set(SGS_COMPOSANTES.map(c => c.id)));
            setExpandedElements(new Set(SGS_COMPOSANTES.flatMap(c => c.elements.map(e => e.id))));
          }}
        />

        {/* Composantes */}
        {SGS_COMPOSANTES.map(compDef => {
          const isExpanded = expandedComposantes.has(compDef.id);
          const elements = compDef.elements.map(elemDef => {
            const questions = questionsByElement[elemDef.id] || elemDef.questions;
            const { score, niveauGlobal } = computeSGSElementScore(questions);
            return { ...elemDef, questions, score, niveauGlobal };
          });
          const { score: compScore, niveauGlobal: compNiveau } = computeSGSComposanteScore(elements);

          return (
            <div key={compDef.id} className="mb-3 border border-border rounded-lg overflow-hidden">
              {/* Composante header — fond bleu sombre, police blanche */}
              <div role="button" tabIndex={0} onKeyDown={clavierActivation}
                className="cursor-pointer bg-brand text-brand-foreground px-4 py-3 flex items-center justify-between"
                onClick={() => toggleComposante(compDef.id)}
              >
                <div className="flex items-center gap-3">
                  <Shield className="w-5 h-5 text-white" />
                  <span className="inline-flex items-center justify-center w-7 h-7 rounded-md text-[13px] font-bold bg-brand text-brand-foreground">{compDef.id}</span>
                  <div>
                    <p className="font-bold text-base text-white">{compDef.label}</p>
                    <p className="text-[11px] text-white/80">Poids: {Math.round(compDef.poids * 100)}% — {compDef.elements.length} éléments</p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className={`${getPAOEBadgeClass(compNiveau)} sgs-header-badge text-sm font-bold`}>{compScore}% — {getNiveauLabel(compNiveau)}</span>
                  {isExpanded ? <ChevronDown className="w-4 h-4 text-white" /> : <ChevronRight className="w-4 h-4 text-white" />}
                </div>
              </div>

              {isExpanded && (
                <div className="bg-white">
                  {compDef.elements.map(elemDef => {
                    const questions = questionsByElement[elemDef.id] || elemDef.questions;
                    const isElementExpanded = expandedElements.has(elemDef.id);
                    const { score: elemScore, niveauGlobal: elemNiveau } = computeSGSElementScore(questions);

                    return (
                      <div key={elemDef.id} className="border-t border-brand/20">
                        {/* Élément header — fond bleu léger, police blanche */}
                        <div role="button" tabIndex={0} onKeyDown={clavierActivation}
                          id={`sgs-elem-${elemDef.id}`}
                          className="flex items-center justify-between px-4 py-2 bg-brand text-brand-foreground cursor-pointer hover:bg-brand scroll-mt-32"
                          onClick={() => toggleElement(elemDef.id)}
                        >
           <div className="flex items-center gap-2">
             <span className="text-[11px] font-mono font-semibold text-white bg-white/20 px-1.5 py-0.5 rounded">{compDef.prefixe}-{elemDef.id}</span>
             <span className="text-[13px] font-semibold text-white">{elemDef.label}</span>
           </div>
                          <div className="flex items-center gap-2">
                            <span className={`${getPAOEBadgeClass(elemNiveau)} sgs-header-badge text-[11px] font-semibold`}>{getNiveauLabel(elemNiveau)} — {elemScore}%</span>
                            {isElementExpanded ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
                          </div>
                        </div>
                        {isElementExpanded && (
                          <ElementTable
                            elementDef={{ ...elemDef, iaDirectives: editedDirectives[elemDef.id] || iaGeneratedDirectives[elemDef.id] || iaDataByElement[elemDef.id]?.directives, iaGuideEtapes: editedGuideEtapes[elemDef.id] || iaGeneratedGuideEtapes[elemDef.id] || iaDataByElement[elemDef.id]?.guideEtapes } as any}
                            composantePrefixe={compDef.prefixe}
                            questions={questions}
                            modeSaisie={modeSaisieByElement[elemDef.id] || 'clavier'}
                            onModeSaisieChange={(mode) => handleModeSaisieChange(elemDef.id, mode)}
                            onQuestionChange={(questionId, niveau) => handleQuestionChange(elemDef.id, questionId, niveau)}
                            onAddQuestion={(question, afterQuestionId) => handleAddQuestion(elemDef.id, question, afterQuestionId)}
                            onRemoveQuestion={(questionId) => handleRemoveQuestion(elemDef.id, questionId)}
                            onAddPreuve={(questionId, preuve) => handleAddPreuve(elemDef.id, questionId, preuve)}
                            onRemovePreuve={(questionId, preuveId) => handleRemovePreuve(elemDef.id, questionId, preuveId)}
                            onObservationChange={(questionId, obs, stylus) => handleObservationChange(elemDef.id, questionId, obs, stylus)}
                            onUpdateQuestion={(questionId, patch) => handleUpdateQuestion(elemDef.id, questionId, patch)}
                            onDirectivesChange={(directives) => handleDirectivesChange(elemDef.id, directives)}
                            onGuideChange={(guide) => handleGuideChange(elemDef.id, guide)}
                            onValidateProposal={onValidateProposal}
                            readOnly={readOnly}
                            structureReadOnly={structureReadOnly}
                            onGenerateByIA={onGenerateByIA ? () => handleGenerateByIA(compDef.id, elemDef.id) : undefined}
                            isGeneratingIA={iaGenerating === `${compDef.id}-${elemDef.id}`}
                            hasGeneratedIA={iaGeneratedElements.has(elemDef.id)}
                            onSuggestDirectives={onGenerateByIA ? () => handleGenerateByIA(compDef.id, elemDef.id, 'directives') : undefined}
                            isSuggestingDirectives={iaGenerating === `${compDef.id}-${elemDef.id}:directives`}
                            onSuggestGuide={onGenerateByIA ? () => handleGenerateByIA(compDef.id, elemDef.id, 'guide') : undefined}
                            isSuggestingGuide={iaGenerating === `${compDef.id}-${elemDef.id}:guide`}
                            noteQuestions={elementNotes[elemDef.id]?.questions}
                            noteDirectives={elementNotes[elemDef.id]?.directives}
                            noteGuide={elementNotes[elemDef.id]?.guide}
                            onNoteChange={(col, val) => handleElementNoteChange(elemDef.id, col, val)}
                            surveillanceId={surveillanceId}
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}

        {!readOnly && (
          <div className="mt-4">
            <label className="text-xs text-muted-foreground mb-1 block">Observations générales</label>
            <AutoResizeTextarea aria-label="Observations sur la maturité globale du SGS..."
              value={observations}
              onChange={(e) => setObservations(e.target.value)}
              placeholder="Observations sur la maturité globale du SGS..."
              rows={3}
              className={`form-textarea w-full text-sm ${focusClass}`}
            />
          </div>
        )}

        {/* Footer actions */}
        <div className="mt-6 flex justify-end gap-3 pb-6">
          {onBack && (
            <button className="btn btn-secondary" onClick={onBack}>
              <ArrowLeft className="w-4 h-4 mr-1" /> Retour
            </button>
          )}
          {!readOnly && !isSigned && showSaveButton && (
            <>
              <button className="btn btn-secondary" onClick={() => { setAlerteSignature(null); onSave({ ...evaluation, observations, elementNotes }); }}>
                <Save className="w-4 h-4 mr-1" /> Enregistrer
              </button>
              {onSigner && (
                <button className="btn btn-primary" onClick={() => {
                  // Pas de signature avec des questions non évaluées (niveau absent).
                  let nonEvaluees = 0;
                  for (const compDef of SGS_COMPOSANTES) {
                    for (const elemDef of compDef.elements) {
                      const questions = questionsByElement[elemDef.id] || (elemDef as any).questions || [];
                      for (const q of questions as any[]) {
                        if (!q.niveau || q.niveau === 'absent') nonEvaluees++;
                      }
                    }
                  }
                  if (nonEvaluees > 0) {
                    setAlerteSignature(`${nonEvaluees} question(s) non évaluée(s) — évaluez chaque question avant de signer`);
                    return;
                  }
                  setAlerteSignature(null);
                  setSignatureDialogOpen(true);
                }}>
                  <PenLine className="w-4 h-4 mr-1" /> Terminer et signer
                </button>
              )}
            </>
          )}
          {alerteSignature && (
            <p className="text-xs text-warning mt-2 text-right">{alerteSignature}</p>
          )}
          {isSigned && (
            <span className="badge success text-sm">
              <CheckCircle className="w-4 h-4 mr-1" /> Évaluation signée
            </span>
          )}
        </div>
      </div>

      {signatureDialogOpen && typeof window !== 'undefined' && createPortal(
        <div className="modal-overlay" onClick={() => setSignatureDialogOpen(false)}>
          <div role="dialog" aria-modal="true" aria-label="Fenêtre de dialogue" className="modal-content max-w-2xl" onClick={e => e.stopPropagation()}>
            <div className="border-t-4 border-t-brand rounded-2xl overflow-hidden">
              <div className="modal-header bg-gradient-to-r from-brand/10 to-transparent">
                <div className="modal-title">Signature de l'évaluation SGS</div>
                <button className="modal-close" onClick={() => setSignatureDialogOpen(false)}><X className="w-4 h-4" /></button>
              </div>
              <div className="modal-body">
                <SignaturePadWithColor
                  onSave={(signatureUrl) => {
                    onSave({ ...evaluation, observations, elementNotes });
                    onSigner?.(signatureUrl);
                    // Sauvegarder le template SGS (structure sans les évaluations)
                    if (onSaveSGSTemplate) {
                      const template: Record<string, any[]> = {};
                      Object.entries(questionsByElement).forEach(([elemId, questions]) => {
                        template[elemId] = (questions as SGSQuestion[]).map(q => ({
                          id: q.id, ref: q.ref, texte: q.texte,
                          sourceReglementaire: q.sourceReglementaire,
                          generatedByIA: q.generatedByIA,
                          statutIA: q.statutIA,
                        }));
                      });
                      onSaveSGSTemplate(template);
                    }
                    setSignatureDialogOpen(false);
                    onComplete?.();
                  }}
                  onCancel={() => setSignatureDialogOpen(false)}
                  signataireNom={inspecteurNom}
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

export default SGSEvaluationModal;
