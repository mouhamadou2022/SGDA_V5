// app/preparation-checklist/[planningId]/page.tsx
// Contexte : Préparation (pré-visite) — PAS de signature de validation
// La signature d'approbation (SignaturePadWithColor) est UNIQUEMENT
// dans SurveillanceChecklistStandard (contexte Exécution).
//
// Modes supportés :
//   ?type=standard  → ChecklistFormContent (tous domaines, y compris SGS + bouton PAOE)
//   ?type=pac       → PACChecklistItem
//   ?type=suivi     → SuiviEcartChecklistItem
//   ?type=mixte     → onglets Standard / PAC / Suivi dans la même page
'use client';


import { AerorisqMark } from '@/components/ui/AerorisqMark'
import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import {
  createPortal } from 'react-dom';
import { useParams,
  useRouter,
  useSearchParams } from 'next/navigation';
import { useAppStore } from '@/lib/store';
import type { Ecart,
  FicheBriefing } from '@/lib/store';
import {
  ArrowLeft,
  Save,
  Wifi,
  WifiOff,
  ClipboardList,
  Sparkles,
  AlertTriangle,
  Shield,
  CheckCircle2,
  AlertCircle,
  ChevronDown,
  Activity,
  LayoutGrid,
  FileText,
  Eye,
  Trash2,
  Upload,
  X,
  Check,
  Loader2,
  Users,
  Target,
  Download,
  Lock,
} from 'lucide-react'
import { kitDocAgent } from '@/lib/ia/agents/kitDocAgent';
import { filtresTemplatesParType, peutPreparerSurveillance } from '@/lib/planning-lancement';
import { accesExpertPlanningAutorise } from '@/lib/certification/perimetreExpertTemporaire';
import { construireChecklistMaintienAuLancement } from '@/lib/surveillance/maintienChecklist';
import { inferTypeEntite } from '@/lib/types/helistation';
import { exporterFicheBriefing } from '@/lib/services/ficheBriefingPDF';
import type { DomaineChecklist, ChecklistItem, EvaluationSGS, PAOELevel, EvaluationAction } from '@/types/checklist';
import { computeEvaluationActionScore } from '@/types/checklist';
import { ChecklistStandardTable } from '@/components/modules/checklist/ChecklistStandardTable';
import { SGSEvaluationModal, SGSEvaluationContent } from '@/components/modules/surveillance/SGSEvaluation';
import { EcartEvaluationCard } from '@/components/modules/surveillance';
import type { EcartEvaluation, NiveauRisque } from '@/components/modules/surveillance';
import { getDomaineLabel, getDomaineCode } from '@/lib/domaines';
import { getCellColor, isSGSApplicable, classeBadgeRisqueAnimee } from '@/lib/risque';
import { EcartNiveauBadge } from '@/components/ui/EcartNiveauBadge';
import { libelleNiveauEcart } from '@/lib/ecarts/niveauEcart';
import { buildSGSTemplateFromMaster } from '@/lib/services/checklistParser';
import { calculerCiblageSgs, codeSgsPourMission } from '@/lib/sgs/ciblage';
import { useSeuilsSgs } from '@/lib/sgs/useSeuilsSgs';
import { ChatIALateral } from '@/components/checklist-editor/ChatIALateral';
import { ModuleSkeleton } from '@/components/ui/skeleton';
import { fusionnerDomainesIA } from '@/lib/checklistMerge';
import { assurerReferencesUniques, normaliserQuestionsEtReferences } from '@/lib/checklistNumerotation';
import { checklistAgent } from '@/lib/ia/agents/checklistAgent';
import { clavierActivation } from '@/lib/a11y';

// ─────────────────────────────────────────────────────────────
// Helper — normalisation des domaines chargés
// ChecklistFormContent utilise `domaine.isExpanded` pour
// expand/collapse. Si le champ est absent (undefined) après
// désérialisation, les items sont invisibles.
// ─────────────────────────────────────────────────────────────
function normalizeDomaines(domaines: DomaineChecklist[]): DomaineChecklist[] {
  const normalises = domaines.map(d => ({
    ...d,
    isExpanded: d.isExpanded !== false,
    items: d.items ?? [],
    sousDomaines: (d.sousDomaines ?? []).map(sd => ({
      ...sd,
      isExpanded: sd.isExpanded !== false,
      items: sd.items ?? [],
      sousSousDomaines: (sd.sousSousDomaines ?? []).map(ssd => ({
        ...ssd,
        isExpanded: ssd.isExpanded !== false,
        items: ssd.items ?? [],
      })),
    })),
  }));
  // Références de questions uniques (colonne « Réf ») : les doublons
  // (« 01 » répété dans chaque section, QSC08 en double) sont renumérotés et
  // les numéros d'items restés en tête de question sont déplacés dans la réf.
  return normaliserQuestionsEtReferences(normalises).domaines;
}

function excludeSGSDomaines(domaines: DomaineChecklist[], _portee: string[]): DomaineChecklist[] {
  return domaines.filter(d => (d.nom || d.id || '').toUpperCase() !== 'SGS');
}

/** Tous les ids d'items d'une hiérarchie (domaines, sous-domaines, sous-sous-domaines). */
function collectItemIds(domaines: unknown[]): Set<string> {
  const ids = new Set<string>();
  const walk = (d: any) => {
    (d.items || []).forEach((i: any) => { if (i?.id) ids.add(String(i.id)); });
    (d.sousDomaines || []).forEach(walk);
    (d.sousSousDomaines || []).forEach(walk);
  };
  domaines.forEach(walk);
  return ids;
}

// ─────────────────────────────────────────────────────────────
// IndexedDB Offline Sync
// ─────────────────────────────────────────────────────────────

const DB_NAME = 'sgda-offline';
const DB_VERSION = 1;
const STORE_NAME = 'checklists';

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function dbGet(key: string): Promise<any | null> {
  try {
    const db = await openDB();
    return new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(key);
      req.onsuccess = () => resolve(req.result?.data || null);
      req.onerror = () => resolve(null);
    });
  } catch { return null; }
}

async function dbPut(key: string, data: any): Promise<void> {
  try {
    const db = await openDB();
    return new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put({ id: key, data, ts: Date.now() });
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    try { localStorage.setItem(`sgda-offline-${key}`, JSON.stringify(data)); } catch {}
  }
}

async function dbDelete(key: string): Promise<void> {
  try {
    const db = await openDB();
    return new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    try { localStorage.removeItem(`sgda-offline-${key}`); } catch {}
  }
}

// ─────────────────────────────────────────────────────────────
// Item PAC
// ─────────────────────────────────────────────────────────────

interface PreuveItem {
  id: string;
  nom: string;
  url: string;
  dateUpload: string;
}

interface PACItem {
  id: string;
  ecart_id: string;
  reference: string;
  description: string;
  responsable: string;
  date_prevue: string;
  statut_origine: string;
  resultat?: 'SA' | 'NS' | 'NV';
  observation?: string;
  prediction?: 'SA' | 'NS' | 'NV';
  confiance?: number;
  justification?: string;
  prefilled?: boolean;
  alerte?: boolean;
  ordre: number;
  domaine?: string;
  livrables?: string[];
  preuves?: PreuveItem[];
  // Rappel écart source
  ecart_libelle?: string;
  ecart_niveau_risque?: string;
  ecart_niveau_maturite?: string;
  ecart_cellule_oaci?: string;
  // Risque résiduel évalué par l'inspecteur
  risque_residuel?: string;
  risque_residuel_oaci?: string;
  // Évaluation 6 critères (pré-remplissage)
  evaluation_action?: EvaluationAction;
}

function PreuveModal({ isOpen, onClose, itemRef, preuves, onAdd, onRemove }: {
  isOpen: boolean; onClose: () => void; itemRef: string;
  preuves: PreuveItem[]; onAdd: (p: PreuveItem) => void; onRemove: (id: string) => void;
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

function PACChecklistItem({ item, onUpdate }: { item: PACItem; onUpdate: (item: PACItem) => void }) {
  const [expanded, setExpanded] = useState(true);
  const [preuveOpen, setPreuveOpen] = useState(false);
  const [preuveWarning, setPreuveWarning] = useState<'SA' | 'NV' | null>(null);
  const [observation, setObservation] = useState(item.observation || '');
  const [selectedResultat, setSelectedResultat] = useState<'SA' | 'NS' | 'NV'>(item.resultat || 'NV');
  const [risqueResiduel, setRisqueResiduel] = useState(item.risque_residuel || '');
  const initialOACI = item.risque_residuel_oaci || item.ecart_cellule_oaci || '';
  const [risqueResiduelOACI, setRisqueResiduelOACI] = useState(/^[1-5][A-E]$/.test(initialOACI) ? initialOACI : '');
  const [oaciEditing, setOaciEditing] = useState(false);
  const [criteriaState, setCriteriaState] = useState<Omit<EvaluationAction, 'score' | 'decision'>>({
    realisation: item.evaluation_action?.realisation ?? null,
    conformitePAC: item.evaluation_action?.conformitePAC ?? null,
    efficacite: item.evaluation_action?.efficacite ?? null,
    perennite: item.evaluation_action?.perennite ?? null,
    preuves: item.evaluation_action?.preuves ?? null,
    effetsSecondaires: item.evaluation_action?.effetsSecondaires ?? null,
    observation: item.evaluation_action?.observation || '',
  });
  const criteriaScore = useMemo(() => computeEvaluationActionScore(criteriaState), [criteriaState]);

  // Auto-sauvegarde évaluation
  useEffect(() => {
    onUpdate({ ...item, evaluation_action: { ...criteriaState, ...criteriaScore } });
  }, [criteriaScore.score]);

  const handleCriteriaToggle = (key: keyof Omit<EvaluationAction, 'score' | 'decision'>, value: boolean) => {
    setCriteriaState(prev => ({ ...prev, [key]: prev[key] === value ? null : value }));
  };

  const handleResultatChange = (r: 'SA' | 'NS' | 'NV') => {
    if ((r === 'SA' || r === 'NV') && (!item.preuves || item.preuves.length === 0)) {
      setPreuveWarning(r);
      setPreuveOpen(true);
      return;
    }
    setPreuveWarning(null);
    setSelectedResultat(r);
    if (r === 'NS') {
      const reset = { conformitePAC: null as boolean | null, efficacite: null as boolean | null, perennite: null as boolean | null, preuves: null as boolean | null, effetsSecondaires: null as boolean | null };
      setCriteriaState(prev => ({ ...prev, realisation: false, ...reset, observation: '' }));
    } else if (r === 'SA') {
      setCriteriaState(prev => ({ ...prev, realisation: true }));
    }
    onUpdate({ ...item, resultat: r });
  };

  const handleRisqueResiduelChange = (niveau: string) => {
    setRisqueResiduel(niveau);
    onUpdate({ ...item, risque_residuel: niveau });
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

  const handleObservationChange = (obs: string) => {
    setObservation(obs);
    onUpdate({ ...item, observation: obs });
  };

  const isPrefilled = item.prefilled === true;
  const currentResultat = item.resultat || 'NV';
  const getEcheanceClass = () => {
    const echeance = new Date(item.date_prevue);
    const aujourdhui = new Date();
    const diffJours = Math.ceil((echeance.getTime() - aujourdhui.getTime()) / (1000 * 60 * 60 * 24));
    if (diffJours < 0) return 'text-danger';
    if (diffJours < 7) return 'text-warning';
    return 'text-muted-foreground';
  };

  return (
    <div className={`border border-border rounded-lg mb-3 overflow-hidden ${isPrefilled ? 'border-l-4 border-l-brand/40' : 'border-l-4 border-l-brand'} ${item.alerte ? 'border-l-danger' : ''}`}>
      {/* En-tête */}
      <div role="button" tabIndex={0} onKeyDown={clavierActivation} className="flex items-center justify-between px-3 py-2 bg-gradient-to-r from-brand/5 to-transparent cursor-pointer hover:bg-brand-soft transition-colors"
        onClick={() => setExpanded(!expanded)}>
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center justify-center w-7 h-6 rounded-md text-[11px] font-bold bg-brand text-brand-foreground">{getDomaineCode(item.domaine || 'SGS')}</span>
          <span className="text-[12px] font-medium text-foreground">{getDomaineLabel(getDomaineCode(item.domaine || 'SGS'))}</span>
          {item.reference && <span className="code-oaci-badge text-[12px]">{item.reference}</span>}
          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium ${currentResultat === 'SA' ? 'badge success' : currentResultat === 'NS' ? 'badge danger' : 'badge warning'}`}>
            {currentResultat}
          </span>
          {isPrefilled && <Sparkles className="w-3 h-3 text-brand" />}
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[12px] text-muted-foreground">Action {item.ordre + 1}</span>
          {item.evaluation_action && item.evaluation_action.decision !== 'non_evaluee' && (
            <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium border ${item.evaluation_action.decision === 'validee' ? 'bg-success/20 text-success border-success' : item.evaluation_action.decision === 'partielle' ? 'bg-warning/20 text-warning border-warning' : 'bg-danger/20 text-danger border-danger'}`}>
              {item.evaluation_action.score}%
            </span>
          )}
          <ChevronDown className="w-4 h-4 text-muted-foreground transition-transform" />
        </div>
      </div>

      {/* Rappel écart source */}
      {item.ecart_libelle && (() => {
        const estSgs = item.domaine === 'SGS'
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
              <span className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-bold ${getCellColor(item.ecart_cellule_oaci)}`}>
                {item.ecart_cellule_oaci}
              </span>
            )}
          </div>
        )
      })()}

      {expanded && (
        <div className="bg-gray-50/70">
          {/* Table 4 colonnes */}
          <div className="border border-brand/20 rounded-lg mx-3 my-2 overflow-x-auto">
            <table className="w-full" style={{ tableLayout: 'fixed', minWidth: '720px' }}>
              <colgroup>
                <col style={{ width: '32%' }} />
                <col style={{ width: '12%' }} />
                <col style={{ width: '27%' }} />
                <col style={{ width: '29%' }} />
              </colgroup>
              <thead>
                <tr className="bg-brand-soft border-b border-brand/20">
                  <th scope="col" className="p-1.5 text-left text-xs font-bold text-foreground border-r border-brand/20">Action corrective</th>
                  <th scope="col" className="p-1.5 text-center text-xs font-bold text-foreground border-r border-brand/20">Preuve</th>
                  <th scope="col" className="p-1.5 text-left text-xs font-bold text-foreground border-r border-brand/20">État</th>
                  <th scope="col" className="p-1.5 text-left text-xs font-bold text-foreground">Observation</th>
                </tr>
              </thead>
              <tbody>
                <tr className="border-b border-brand/20">
                  <td className="p-1.5 border-r border-brand/20 align-top min-w-0">
                    <div className="flex flex-col gap-1">
                      <span className="text-[12px] text-foreground font-medium">{item.description}</span>
                      <div className="flex flex-col gap-0.5 text-xs text-muted-foreground">
                        <span>Responsable : {item.responsable}</span>
                        <span className={getEcheanceClass()}>Échéance : {new Date(item.date_prevue).toLocaleDateString('fr-FR')}</span>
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
                        <span className="text-xs text-gray-400">Ajouter</span>
                      )}
                    </button>
                  </td>
                  <td className="p-1.5 border-r border-brand/20 align-top min-w-0">
                    <div className="flex flex-col gap-1">
                      <div className="flex flex-wrap gap-1">
                        {(['SA', 'NS', 'NV'] as const).map(r => (
                          <button key={r} type="button" onClick={() => handleResultatChange(r)}
                            className={`inline-flex items-center justify-center px-2 py-0.5 rounded text-xs font-bold border transition-all whitespace-nowrap ${selectedResultat === r ? (r === 'SA' ? 'bg-success text-success-foreground border-success' : r === 'NS' ? 'bg-danger text-danger-foreground border-danger' : 'bg-warning text-warning-foreground border-warning') : 'bg-gray-100 text-gray-500 border-gray-200 hover:bg-gray-200'}`}>{r === 'SA' ? 'Réalisée' : r === 'NS' ? 'Non réalisée' : 'En cours'}</button>
                        ))}
                      </div>
                      {preuveWarning && (
                        <p className="text-xs text-danger flex items-center gap-1">
                          <AlertTriangle className="w-3 h-3" /> Preuve requise
                        </p>
                      )}
                    </div>
                  </td>
                  <td className="p-1.5 align-top min-w-0 overflow-hidden">
                    <textarea aria-label="Observation terrain..." value={observation} onChange={e => handleObservationChange(e.target.value)}
                      placeholder="Observation terrain..." rows={2}
                      className="form-textarea w-full text-[13px] resize-none" />
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* Prédiction système */}
          {!item.resultat && item.prediction && item.confiance && (
            <div className="mx-3 mb-2 p-2 bg-brand/5 rounded-lg border border-brand/20">
              <div className="flex items-center gap-2 text-xs">
                <AerorisqMark className="w-3 h-3 text-brand" />
                <span className="font-medium text-brand">
                  Prédiction : {item.prediction === 'SA' ? 'Satisfaisant (SA)' : 'Non satisfaisant (NS)'}
                </span>
                <span className="text-xs text-brand font-medium">({item.confiance}%)</span>
                {item.justification && (
                  <span className="text-xs text-muted-foreground ml-1">{item.justification}</span>
                )}
              </div>
            </div>
          )}

          {/* Évaluation 6 critères */}
          <div className="mx-3 mb-2">
            <p className="text-[12px] font-semibold text-muted-foreground mb-1">Évaluation des critères</p>
            <div className="border border-brand/20 rounded-lg overflow-hidden">
              <div className="grid grid-cols-6">
                {([
                  { key: 'realisation' as const, label: 'Réalisation' },
                  { key: 'conformitePAC' as const, label: 'Conformité' },
                  { key: 'efficacite' as const, label: 'Efficacité' },
                  { key: 'perennite' as const, label: 'Pérennité' },
                  { key: 'preuves' as const, label: 'Preuves' },
                  { key: 'effetsSecondaires' as const, label: 'Effets second.' },
                ]).map(({ key, label }) => (
                  <div key={key} className="border-r border-brand/20 last:border-r-0">
                    <div className="p-1 text-xs font-semibold text-center text-muted-foreground bg-brand-soft/50 border-b border-brand/20">{label}</div>
                    <div className="flex gap-0.5 justify-center p-1">
                      <button type="button" onClick={() => handleCriteriaToggle(key, true)}
                        className={`px-1.5 py-0.5 rounded text-xs font-bold border transition-all ${criteriaState[key] === true ? 'bg-success text-success-foreground border-success' : 'bg-gray-100 text-gray-400 border-gray-200 hover:bg-gray-200'}`}>Oui</button>
                      <button type="button" onClick={() => handleCriteriaToggle(key, false)}
                        className={`px-1.5 py-0.5 rounded text-xs font-bold border transition-all ${criteriaState[key] === false ? 'bg-danger text-danger-foreground border-danger' : 'bg-gray-100 text-gray-400 border-gray-200 hover:bg-gray-200'}`}>Non</button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <div className="flex items-center justify-between mt-1">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold">Score: {criteriaScore.score}%</span>
                <span className={`inline-flex items-center px-1.5 py-0.5 rounded text-[11px] font-bold border ${criteriaScore.decision === 'validee' ? 'bg-success/20 text-success border-success' : criteriaScore.decision === 'partielle' ? 'bg-warning/20 text-warning border-warning' : criteriaScore.decision === 'non_validee' ? 'bg-danger/20 text-danger border-danger' : 'bg-gray-200 text-gray-500 border-gray-300'}`}>
                  {criteriaScore.decision === 'validee' ? 'Validée' : criteriaScore.decision === 'partielle' ? 'Partielle' : criteriaScore.decision === 'non_validee' ? 'Non validée' : 'Non évaluée'}
                </span>
              </div>
              {criteriaScore.decision !== 'non_evaluee' && (
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-muted-foreground">Conclusion :</span>
                  <span className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-bold border ${criteriaScore.score >= 75 ? 'bg-success text-success-foreground border-success' : 'bg-danger text-success-foreground border-danger'}`}>
                    {criteriaScore.score >= 75 ? 'SA' : 'NS'}
                  </span>
                  <span className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-bold border ${criteriaScore.score >= 75 ? 'bg-success/20 text-success border-success' : criteriaScore.score >= 25 ? 'bg-warning/20 text-warning border-warning' : 'bg-danger/20 text-danger border-danger'}`}>
                    {criteriaScore.score >= 75 ? '100%' : criteriaScore.score >= 25 ? '75%' : criteriaScore.score > 0 ? '25%' : '0%'}
                  </span>
                </div>
              )}
              {/* Risque résiduel */}
              <div className="flex items-center gap-2 mt-1.5">
                <span className="text-xs font-semibold text-muted-foreground">Risque résiduel :</span>
                <div className="flex gap-1">
                  {['faible', 'moyen', 'eleve', 'critique'].map(niveau => (
                    <button key={niveau} type="button"
                      onClick={() => handleRisqueResiduelChange(risqueResiduel === niveau ? '' : niveau)}
                      className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-bold border transition-all ${risqueResiduel === niveau
                        ? classeBadgeRisqueAnimee(niveau)
                        : 'bg-gray-100 text-gray-500 border-gray-200 hover:bg-gray-200'}`}>
                      {niveau === 'eleve' ? 'Élevé' : niveau.charAt(0).toUpperCase() + niveau.slice(1)}
                    </button>
                  ))}
                </div>
                {risqueResiduel && (
                  oaciEditing ? (
                    <input aria-label="Risque résiduel OACI" type="text" value={risqueResiduelOACI} onChange={e => handleRisqueResiduelOACIChange(e.target.value)}
                      onBlur={() => setOaciEditing(false)} autoFocus maxLength={2}
                      className="w-14 text-center text-xs font-bold border border-brand/20 rounded bg-white px-1 py-0.5" />
                  ) : (
                    <button type="button" onClick={() => setOaciEditing(true)}
                      className={`inline-flex items-center justify-center px-2 py-0.5 rounded text-[11px] font-bold border min-w-[2.5rem] ${!/^[1-5][A-E]$/.test(risqueResiduelOACI) ? 'bg-gray-100 text-gray-400 border-gray-200' : getCellColor(risqueResiduelOACI)}`}>
                      {/^[1-5][A-E]$/.test(risqueResiduelOACI) ? risqueResiduelOACI : '—'}
                    </button>
                  )
                )}
                {coherenceOk === false && (
                  <span className="inline-flex items-center gap-1 text-xs text-danger" title="Incohérent avec l'évaluation">
                    <AlertTriangle className="w-3 h-3" /> Incohérent
                  </span>
                )}
                {coherenceOk === true && risqueResiduel && (
                  <span className="inline-flex items-center gap-1 text-xs text-success">
                    <Check className="w-3 h-3" /> Cohérent
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal preuve */}
      <PreuveModal
        isOpen={preuveOpen}
        onClose={() => setPreuveOpen(false)}
        itemRef={item.reference}
        preuves={item.preuves || []}
        onAdd={(p) => onUpdate({ ...item, preuves: [...(item.preuves || []), p] })}
        onRemove={(id) => onUpdate({ ...item, preuves: (item.preuves || []).filter(x => x.id !== id) })}
      />
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// Helper : niveau de maturité PAOE pour un écart SGS
// ─────────────────────────────────────────────────────────────

function getNiveauMaturiteForEcart(ecart: Ecart, sgsEval?: EvaluationSGS | null): PAOELevel | undefined {
  if (ecart.domaine !== 'SGS') return undefined;
  if (sgsEval?.composantes) {
    const m = ecart.ref_reglementaire?.match(/Composante\s+(\d)/i);
    if (m) {
      const comp = sgsEval.composantes.find(c => c.id === parseInt(m[1]) as 1|2|3|4|5);
      if (comp) return comp.niveauGlobal;
    }
    for (const comp of sgsEval.composantes) {
      if (ecart.ref_reglementaire?.includes(comp.label)) return comp.niveauGlobal;
    }
  }
  const niveauxRisque: Record<string, PAOELevel> = { critique: 'absent', eleve: 'present', moyen: 'approprie', faible: 'operationnel' };
  return niveauxRisque[ecart.niveau_risque] || 'present';
}

// ─────────────────────────────────────────────────────────────
// Migration d'anciens SuiviEcartItem → EcartEvaluation
// ─────────────────────────────────────────────────────────────

function migrateSuiviItem(old: any, ecarts?: Ecart[], sgsEval?: EvaluationSGS | null): EcartEvaluation {
  if (old.criticite && old.risque_initial !== undefined) {
    const ecart = ecarts?.find(e => e.id === old.ecart_id);
    return { ...old, reference: ecart?.reference || old.reference || '' };
  }
  const ecartSrc = ecarts?.find(e => e.id === old.ecart_id);
  return {
    id: old.id,
    ecart_id: old.ecart_id,
    reference: ecartSrc?.reference || old.reference || '',
    libelle: old.libelle || 'Écart sans libellé',
    niveau_risque: (old.niveau_risque || 'moyen') as NiveauRisque,
    statut_mesure: old.statut_mesure || 'aucune',
    mesure_description: old.action_prevue || '',
    preuves: old.preuves || [],
    risque_initial: (old.risque_initial || old.niveau_risque || 'moyen') as NiveauRisque,
    niveau_maturite: old.niveau_maturite || (ecartSrc ? getNiveauMaturiteForEcart(ecartSrc, sgsEval) : undefined),
    niveau_maturite_residuel: old.niveau_maturite_residuel,
    criticite: {
      defenses_existantes: { valeur: null },
      facteurs_aggravants: { valeur: null },
      recurrence: { valeur: null },
      impact_operationnel: { valeur: null },
      delai_correction: { valeur: null },
      ...(old.criticite || {}),
    },
    commentaire: old.observation || old.commentaire,
    conclusion: (old.resultat || old.conclusion) as 'SA' | 'NS' | 'NV' | undefined,
    ordre: old.ordre ?? 0,
    isExpanded: true,
  };
}

// ─────────────────────────────────────────────────────────────
// Sous-composant : contenu standard (ChecklistFormContent + SGS)
// ─────────────────────────────────────────────────────────────
function StandardContent({
  domaines,
  onChangeDomaines,
  sgsEvaluation,
  onSaveSGS,
  planningId,
  aerodromeId,
  planningType,
  planningDateDebut,
  equipeIds,
  user,
  autoOpenSGS = false,
  readOnly = false,
}: {
  domaines: DomaineChecklist[];
  onChangeDomaines: (d: DomaineChecklist[]) => void;
  sgsEvaluation: EvaluationSGS | null;
  onSaveSGS: (e: EvaluationSGS) => void;
  planningId: string;
  aerodromeId: string;
  planningType: string;
  planningDateDebut: string;
  equipeIds: string[];
  user: any;
  /** Ouvre automatiquement l'évaluation SGS (PAOE) dès le montage */
  autoOpenSGS?: boolean;
  /** Force l'affichage en lecture seule (préparation close) */
  readOnly?: boolean;
}) {
  const [sgsOpen, setSgsOpen] = useState(autoOpenSGS);
  const aerodrome = useAppStore(s => s.aerodromes.find(a => a.id === aerodromeId));
  const planning = useAppStore(s => s.plannings.find(p => p.id === planningId));
  const masterChecklistsBruts = useAppStore(s => s.masterChecklists);
  const masterChecklistsPublies = useAppStore(s => s.masterChecklistsPublies);
  const masterChecklistsPubliesCharge = useAppStore(s => s.masterChecklistsPubliesCharge);
  const masterChecklists = masterChecklistsPubliesCharge
    ? masterChecklistsPublies
    : masterChecklistsBruts;

  const sgsApplicable = isSGSApplicable(aerodrome);
  const seuilsSgs = useSeuilsSgs();
  const ciblageSgs = useMemo(
    () => calculerCiblageSgs(aerodrome?.maturite_sgs_detaille as any, {
      sgsApplicable,
      typeAerodrome: aerodrome?.type_entite,
      seuils: seuilsSgs,
    }),
    [aerodrome, sgsApplicable, seuilsSgs],
  );
  const sgsTemplate = useMemo(() => {
    const code = codeSgsPourMission(planningType)
    const elementsCibles = code === 'SGS_CONTINUE' && ciblageSgs.sgsApplicable
      ? ciblageSgs.elementsCibles
      : null
    return buildSGSTemplateFromMaster(masterChecklists, aerodrome?.sgs_checklist_template as any, {
      codePreferer: code,
      elementsCibles,
    })
  }, [masterChecklists, aerodrome?.sgs_checklist_template, planningType, ciblageSgs]);

  const hasSGSDomain = (planning?.portee || []).some(p => p.toUpperCase() === 'SGS') && sgsApplicable;

  return (
    <>
      {/* Bouton PAOE SGS — uniquement si domaine SGS présent */}
      {hasSGSDomain && (
        <div className="card border-l-4 border-l-brand bg-gradient-to-r from-brand/5 to-transparent">
          <div className="card-content p-4">
            <div className="flex items-center justify-between flex-wrap gap-3">
              <div className="flex items-center gap-3">
                <AerorisqMark className="w-6 h-6 text-brand" />
                <div>
                  <p className="font-semibold text-sm">Évaluation de la maturité SGS</p>
                  <p className="text-xs text-muted-foreground">
                    {sgsEvaluation
                      ? `Évaluation enregistrée: ${sgsEvaluation.scoreGlobal}%`
                      : 'Évaluez les 5 composantes du SGS avec le modèle PAOE (OACI Annexe 19)'}
                  </p>
                </div>
              </div>
              <button type="button" onClick={() => setSgsOpen(true)} className="btn btn-sm px-4 py-2 btn-primary">
                <Shield className="w-4 h-4" />
                {sgsEvaluation ? "Modifier l'évaluation" : 'Évaluer le SGS'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Checklist standard — même design que l'exécution */}
      <ChecklistStandardTable
        domaines={domaines}
        onUpdateItem={(updated: ChecklistItem) => {
          const replaceItem = (items: ChecklistItem[]) =>
            items.map(i => i.id === updated.id ? updated : i);
          onChangeDomaines(domaines.map(d => ({
            ...d,
            items: replaceItem(d.items ?? []),
            sousDomaines: (d.sousDomaines ?? []).map(sd => ({
              ...sd,
              items: replaceItem(sd.items ?? []),
              sousSousDomaines: (sd.sousSousDomaines ?? []).map(ssd => ({
                ...ssd,
                items: replaceItem(ssd.items ?? []),
              })),
            })),
          })));
        }}
        onUpdateDomaines={onChangeDomaines}
        readOnly={readOnly}
      />
      {/* Note: modeSaisie géré par défaut ('clavier') — la préparation n'a pas de header sticky avec wifi */}

      {/* Modal SGS PAOE — UNIQUEMENT en préparation ici.
          En exécution, c'est SurveillanceChecklistStandard qui le gère. */}
      {hasSGSDomain && (
        <SGSEvaluationModal
          isOpen={sgsOpen}
          onClose={() => setSgsOpen(false)}
          aerodromeId={aerodromeId}
          surveillanceId={planningId}
          surveillanceType={planningType}
          surveillanceDate={planningDateDebut}
          equipeCount={equipeIds?.length}
          inspecteurId={user?.id || ''}
          inspecteurNom={`${user?.prenom || ''} ${user?.nom || ''}`}
          onSave={(evaluation) => { onSaveSGS(evaluation); setSgsOpen(false); }}
          existingEvaluation={sgsEvaluation}
          sgsTemplate={sgsTemplate as any}
          readOnly={readOnly}
        />
      )}
    </>
  );
}

// ─────────────────────────────────────────────────────────────
// Composant SGS direct — évaluation PAOE uniquement (pas de checklist standard)
// ─────────────────────────────────────────────────────────────

function SGSEvaluationDirect({
  sgsEvaluation, onSaveSGS, planningId, aerodromeId, aerodromeNom, planningType, planningDateDebut, equipeIds, user, sgsTemplate, readOnly = false,
}: {
  sgsEvaluation: EvaluationSGS | null;
  onSaveSGS: (e: EvaluationSGS) => void;
  planningId: string;
  aerodromeId: string;
  aerodromeNom?: string;
  planningType: string;
  planningDateDebut: string;
  equipeIds: string[];
  user: any;
  sgsTemplate?: Record<string, unknown>;
  readOnly?: boolean;
}) {
  return (
    <SGSEvaluationContent
      aerodromeId={aerodromeId}
      surveillanceId={planningId}
      aerodromeNom={aerodromeNom}
      surveillanceType={planningType}
      surveillanceDate={planningDateDebut}
      equipeCount={equipeIds?.length}
      inspecteurId={user?.id || ''}
      inspecteurNom={`${user?.prenom || ''} ${user?.nom || ''}`}
      onSave={onSaveSGS}
      existingEvaluation={sgsEvaluation}
      sgsTemplate={sgsTemplate}
      readOnly={readOnly}
      onBack={() => window.history.back()}
    />
  );
}

// ─────────────────────────────────────────────────────────────
// Page principale
// ─────────────────────────────────────────────────────────────

type ChecklistMode = 'standard' | 'pac' | 'suivi' | 'mixte' | 'sgs';
type MixteTab = 'standard' | 'pac' | 'suivi';

export default function PreparationChecklistPage() {
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const planningId = params.planningId as string;
  const checklistType = (searchParams.get('type') || 'standard') as ChecklistMode;
  const isMixte = checklistType === 'mixte';
  // ?type=sgs → mode standard + auto-ouverture évaluation PAOE
  const isSgsMode = checklistType === 'sgs';

  const plannings = useAppStore(s => s.plannings);
  const aerodromes = useAppStore(s => s.aerodromes);
  const profilsRisque = useAppStore(s => s.profilsRisque);
  const ecarts = useAppStore(s => s.ecarts);
  const user = useAppStore(s => s.user);
  const inspecteurs = useAppStore(s => s.inspecteurs);
  const updatePlanning = useAppStore(s => s.updatePlanning);
  const resoudreChecklist = useAppStore(s => s.resoudreChecklist);
  const masterChecklistsBruts = useAppStore(s => s.masterChecklists);
  const masterChecklistsPublies = useAppStore(s => s.masterChecklistsPublies);
  const masterChecklistsPubliesCharge = useAppStore(s => s.masterChecklistsPubliesCharge);
  const masterChecklists = masterChecklistsPubliesCharge
    ? masterChecklistsPublies
    : masterChecklistsBruts;

  const planning = plannings.find(p => p.id === planningId);
  // Surveillance déjà exécutée par le chef d'équipe → la préparation est close
  // (les inspecteurs sont sur le terrain) : la page passe en lecture seule.
  const isExecutee = !!planning?.surveillance_id || ['en_cours', 'realisee', 'annulee'].includes(planning?.statut || '');
  const aerodrome = aerodromes.find(a => a.id === planning?.aerodrome_id);
  const profil = profilsRisque?.[planning?.aerodrome_id || ''] || undefined;

  // Une checklist hélistation enregistrée avant la correction peut contenir le
  // template aérodrome. On la considère périmée si aucun item ne correspond au
  // template HELI_* attendu (et qu'un tel template existe) → régénération.
  const estChecklistHelistationValide = useCallback((domaines: DomaineChecklist[] | null | undefined): boolean => {
    if (!domaines || domaines.length === 0 || !aerodrome || !planning) return true;
    if (inferTypeEntite(aerodrome) !== 'helistation') return true;
    const resolution = resoudreChecklist(
      planning.portee || [],
      filtresTemplatesParType(planning.type),
      {
        type_entite: aerodrome.type_entite,
        helistation: aerodrome.helistation,
        piste_principale: aerodrome.piste_principale,
        statut_certification: planning.type === 'homologation' ? 'homologue' : aerodrome.statut_certification,
      },
    );
    if (!resolution || !resolution.id.includes('HELI_')) return true;
    const attendus = collectItemIds(resolution.checklist);
    if (attendus.size === 0) return true;
    for (const id of collectItemIds(domaines)) {
      if (attendus.has(id)) return true;
    }
    return false;
  }, [aerodrome, planning, resoudreChecklist]);

  // Template SGS résolu : Kit Inspecteur (source maîtresse) puis repli aérodrome.
  // Certification/homologation -> SGS_PAOE complet ; surveillance continue ->
  // SGS_CONTINUE ciblé sur les éléments SGS à faible maturité.
  const sgsApplicable = isSGSApplicable(aerodrome);
  const seuilsSgs = useSeuilsSgs();
  const ciblageSgs = useMemo(
    () => calculerCiblageSgs(aerodrome?.maturite_sgs_detaille as any, {
      sgsApplicable,
      typeAerodrome: aerodrome?.type_entite,
      seuils: seuilsSgs,
    }),
    [aerodrome, sgsApplicable, seuilsSgs],
  );
  const sgsTemplate = useMemo(() => {
    const code = codeSgsPourMission(planning?.type)
    const elementsCibles = code === 'SGS_CONTINUE' && ciblageSgs.sgsApplicable
      ? ciblageSgs.elementsCibles
      : null
    return buildSGSTemplateFromMaster(masterChecklists, aerodrome?.sgs_checklist_template as any, {
      codePreferer: code,
      elementsCibles,
    })
  }, [masterChecklists, aerodrome?.sgs_checklist_template, planning?.type, ciblageSgs]);

  // ── États ──────────────────────────────────────────────────
  const [standardDomaines, setStandardDomaines] = useState<DomaineChecklist[]>([]);
  const [pacItems, setPacItems] = useState<PACItem[]>([]);
  const [showAiAssistant, setShowAiAssistant] = useState(false);
  const [suiviItems, setSuiviItems] = useState<EcartEvaluation[]>([]);
  const [sgsEvaluation, setSgsEvaluation] = useState<EvaluationSGS | null>(null);

  const [isOffline, setIsOffline] = useState(false);
  const [lastSaved, setLastSaved] = useState<Date | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [iaPrefilledCount, setIaPrefilledCount] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [hasChanges, setHasChanges] = useState(false);
  // Domaines de la portée sans template au kit ( checklist vide expliquée, pas silencieuse).
  const [domainesManquants, setDomainesManquants] = useState<string[]>([]);
  const [iaBatchLoading, setIaBatchLoading] = useState(false);
  const [briefingOpen, setBriefingOpen] = useState(false);
  const [briefing, setBriefing] = useState<FicheBriefing | null | undefined>(() => planning?.briefing_fiche);
  const [briefingLoading, setBriefingLoading] = useState(false);

  // Onglet actif en mode mixte
  const [mixteTab, setMixteTab] = useState<MixteTab>('standard');

  // Délégations (domaine → inspecteur) — source de vérité : planning.delegations en base
  const [delegations, setDelegations] = useState<Record<string, string>>(() => planning?.delegations || {});
  useEffect(() => {
    const planningCourant = useAppStore.getState().plannings.find(p => p.id === planningId);
    setDelegations(planningCourant?.delegations || {});
  }, [planningId, plannings]);

  // Filtrer les domaines selon les délégations (inspecteur ne voit que ses domaines)
  const filteredDomaines = useMemo(() => {
    const hasDelegations = Object.keys(delegations).some(k => delegations[k])
    if (!hasDelegations || !user?.id) return standardDomaines
    const isChef = user?.role === 'admin' || user?.role === 'inspector' && (user as any).poste === 'chef_dnsa'
    if (isChef) return standardDomaines // Chef voit tout
    return standardDomaines.filter(d => {
      const code = d.id?.toUpperCase() || d.nom?.toUpperCase() || ''
      // Domaines délégués à l'utilisateur OU domaines non assignés (visibles par tous)
      const isDelegated = delegations[code] === user.id
      const isUnassigned = !delegations[code]
      return isDelegated || isUnassigned
    })
  }, [standardDomaines, delegations, user?.id, user?.role]);

  const dataRef = useRef({ standardDomaines, pacItems, suiviItems, sgsEvaluation });
  dataRef.current = { standardDomaines, pacItems, suiviItems, sgsEvaluation };

  // ── Online/offline ─────────────────────────────────────────
  useEffect(() => {
    const on = () => setIsOffline(false);
    const off = () => setIsOffline(true);
    setIsOffline(!navigator.onLine);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);

  // ── data-role sur body pour les variables CSS de rôle (btn-primary, bg-brand…) ──
  useEffect(() => {
    if (user?.role) {
      document.body.setAttribute('data-role', user.role);
      return () => { document.body.removeAttribute('data-role'); };
    }
  }, [user?.role]);

  // ── Rafraîchir les templates du Kit Inspecteur depuis Supabase ──
  // Comme le fait KitInspecteurModule au montage. Sans cela, masterChecklists
  // peut être vide (ou périmé), et buildSGSTemplateFromMaster retombe sur
  // aerodrome.sgs_checklist_template (ancienne version tronquée).
  useEffect(() => {
    import('@/lib/services/checklistTemplateService').then(({ loadTemplatesFromSupabase }) => {
      loadTemplatesFromSupabase().then(() => {}).catch(() => {})
    }).catch(() => {})
  }, []);

  // ── Chargement ─────────────────────────────────────────────
  useEffect(() => {
    if (!planning) return;
    const typeSurv: import('@/lib/checklistMemory').TypeInspection = (planning.type === 'inopinee' || planning.type === 'inopine') ? 'inopine'
      : planning.type === 'maintien' ? 'maintien'
      : planning.type === 'certification' ? 'certification'
      : planning.type === 'homologation' ? 'homologation'
      : planning.type === 'suivi_ecarts' ? 'suivi_ecarts'
      : planning.type === 'mise_oeuvre_pac' ? 'mise_oeuvre_pac'
      : 'periodique';
    // Détermine si on doit charger un type de données
    const needsStandard = checklistType === 'standard' || isMixte;
    const needsPAC = checklistType === 'pac' || isMixte;
    const needsSuivi = checklistType === 'suivi' || isMixte;
    // SGS mode : chargement de l'évaluation PAOE existante depuis le planning

    const load = async () => {
      try {
      // ── Standard ──
      if (needsStandard) {
        const key = `preparation-${planningId}-standard`;
        const offline = await dbGet(key);
        // Maintien : revérification ciblée des items SA de la dernière
        // inspection — jamais une nouvelle checklist QSC complète.
        const cibleMaintien = planning.type === 'maintien'
          ? construireChecklistMaintienAuLancement({
              surveillances: useAppStore.getState().surveillances,
              aerodromeId: planning.aerodrome_id,
              surveillanceId: planningId,
              portee: planning.portee || [],
              profil,
            })
          : null;
        if (offline?.domaines && estChecklistHelistationValide(offline.domaines as unknown as DomaineChecklist[])) {
          setStandardDomaines(normalizeDomaines(excludeSGSDomaines(offline.domaines, planning.portee || [])));
          setHasChanges(true);
        } else if (planning.checklist_hierarchy?.length && estChecklistHelistationValide(planning.checklist_hierarchy as unknown as DomaineChecklist[])) {
          setStandardDomaines(normalizeDomaines(excludeSGSDomaines(planning.checklist_hierarchy as unknown as DomaineChecklist[], planning.portee || [])));
          if (planning.sgs_evaluation_prepa) setSgsEvaluation(planning.sgs_evaluation_prepa as EvaluationSGS);
          let cnt = 0;
          const walk = (d: any) => { cnt += (d.items || []).filter((i: ChecklistItem) => i.prefilled).length; (d.sousDomaines || []).forEach(walk); (d.sousSousDomaines || []).forEach(walk); };
          planning.checklist_hierarchy.forEach(d => walk(d));
          setIaPrefilledCount(prev => prev + cnt);
        } else if (cibleMaintien && cibleMaintien.hierarchy.length > 0) {
          // Aucun pré-remplissage : les items revérifiés doivent rester à saisir.
          setStandardDomaines(normalizeDomaines(excludeSGSDomaines(cibleMaintien.hierarchy as unknown as DomaineChecklist[], planning.portee || [])));
          setDomainesManquants([]);
        } else {
          // Générer depuis le kit inspecteur (familles centralisées : voir filtresTemplatesParType)
          // Strict puis assemblage par domaine (données réelles uniquement).
          // Textes intégraux chargés à la demande pour résoudre la temporalité
          // réglementaire (versions applicables à la date de la surveillance).
          await useAppStore.getState().ensureKitDocumentContents?.().catch(() => {})
          const resolution = resoudreChecklist(
            planning.portee || [],
            filtresTemplatesParType(planning.type),
            aerodrome ? {
              type_entite: aerodrome.type_entite,
              helistation: aerodrome.helistation,
              piste_principale: aerodrome.piste_principale,
              statut_certification: planning.type === 'homologation' ? 'homologue' : aerodrome.statut_certification,
            } : (planning.type === 'homologation' ? { statut_certification: 'homologue' } : undefined),
            { date_reference: planning.date_debut },
          )
          const master = resolution
          if (master) {
            setDomainesManquants(master.manquants);
            if (master.manquants.length > 0) {
              console.warn(
                '[Preparation] Domaines sans template :',
                master.manquants.join(', '),
                '— importez un template les couvrant.',
              );
            }
            const snapshot = JSON.parse(JSON.stringify(master.checklist));
            const filtered = aerodrome ? kitDocAgent.filterChecklistByAerodrome(snapshot, aerodrome) : snapshot;
            const enriched = kitDocAgent.applyRiskProfileToChecklist(filtered, {
        entite_id: planning.aerodrome_id, type_entite: aerodrome ? inferTypeEntite(aerodrome) : 'aerodrome',
              type_surveillance: typeSurv, portee: planning.portee || [], profil_risque: profil,
            });
            setStandardDomaines(normalizeDomaines(excludeSGSDomaines(enriched as unknown as DomaineChecklist[], planning.portee || [])));
            let cnt = 0;
            const walk = (d: any) => { cnt += (d.items || []).filter((i: ChecklistItem) => i.prefilled).length; (d.sousDomaines || []).forEach(walk); (d.sousSousDomaines || []).forEach(walk); };
            enriched.forEach(d => walk(d));
            setIaPrefilledCount(prev => prev + cnt);
          } else {
            // PAS de génération IA ici (données réelles uniquement) : sans
            // template du kit couvrant la portée, la checklist reste vide et
            // l'import d'un template est requis (voir kit inspecteur).
            const manquants = (planning.portee || []).filter(p => p.toUpperCase() !== 'SGS');
            setDomainesManquants(manquants);
            console.error(
              '[Preparation] Aucun template du kit ne couvre la portée',
              planning.portee,
              '— importez un template dans le kit inspecteur.',
            );
          }
        }
      }

      // ── PAC ──
      if (needsPAC) {
        const key = `preparation-${planningId}-pac`;
        const offline = await dbGet(key);
        if (offline?.items) {
          setPacItems(offline.items);
          setHasChanges(true);
        } else if (planning.checklist_pac?.length) {
          setPacItems(planning.checklist_pac as PACItem[]);
          setIaPrefilledCount(prev => prev + planning.checklist_pac!.filter((i: PACItem) => i.prefilled).length);
        } else {
          const ecartsActifs = ecarts.filter(e => e.aerodrome_id === planning.aerodrome_id && e.statut !== 'cloture' && e.pac);
          const items: PACItem[] = [];
          ecartsActifs.forEach((ecart, idx) => {
            (ecart.pac?.actions || []).forEach((action: any, aIdx: number) => {
              items.push({
                id: `pac-${ecart.id}-${aIdx}`, ecart_id: ecart.id, reference: ecart.reference,
                description: action.description, responsable: action.responsable || 'Non assigné',
                date_prevue: action.date_prevue || ecart.delai_pac || '', statut_origine: action.status || 'planifie',
                prediction: (() => { const d = new Date(action.date_prevue || ecart.delai_pac || ''); return (!isNaN(d.getTime()) && d.getTime() < Date.now()) ? 'NS' : 'NV' })(),
                confiance: (() => { const d = new Date(action.date_prevue || ecart.delai_pac || ''); return !isNaN(d.getTime()) ? 85 : 40 })(),
                justification: "Basé sur l'historique des vérifications", ordre: idx * 100 + aIdx,
                domaine: ecart.domaine || (ecart as any).domaine,
                livrables: action.livrables || [],
                ecart_libelle: ecart.libelle,
                ecart_niveau_risque: ecart.niveau_risque,
                ecart_niveau_maturite: ecart.domaine === 'SGS'
                  ? (getNiveauMaturiteForEcart(ecart, planning.sgs_evaluation_prepa as EvaluationSGS | null | undefined) || undefined)
                  : undefined,
                ecart_cellule_oaci: ecart.cellule_risque_oaci,
              });
            });
          });
          items.sort((a, b) => a.ordre - b.ordre);
          setPacItems(items);
          setIaPrefilledCount(prev => prev + items.filter(i => i.prediction).length);
        }
      }

      // ── Suivi écarts ──
      if (needsSuivi) {
        const key = `preparation-${planningId}-suivi`;
        const offline = await dbGet(key);
        if (offline?.items) {
          setSuiviItems(offline.items.map((item: any) => migrateSuiviItem(item, ecarts, planning.sgs_evaluation_prepa as EvaluationSGS | null | undefined)));
          setHasChanges(true);
        } else if (planning.checklist_suivi_ecarts?.length) {
          setSuiviItems(planning.checklist_suivi_ecarts.map((item: any) => migrateSuiviItem(item, ecarts, planning.sgs_evaluation_prepa as EvaluationSGS | null | undefined)));
        } else {
          const items: EcartEvaluation[] = ecarts
            .filter(e => e.aerodrome_id === planning.aerodrome_id && e.statut !== 'cloture')
            .map((ecart, idx) => ({
              id: `eval-${ecart.id}-${Date.now()}`, ecart_id: ecart.id,
              reference: ecart.reference || ecart.ref_reglementaire || '',
              libelle: ecart.libelle || 'Écart sans libellé',
              niveau_risque: (ecart.niveau_risque || 'moyen') as NiveauRisque,
              statut_mesure: 'aucune' as const,
              preuves: [],
              risque_initial: (ecart.niveau_risque || 'moyen') as NiveauRisque,
              niveau_maturite: getNiveauMaturiteForEcart(ecart, planning.sgs_evaluation_prepa as EvaluationSGS | null | undefined),
              niveau_maturite_residuel: undefined,
              criticite: {
                defenses_existantes: { valeur: null },
                facteurs_aggravants: { valeur: null },
                recurrence: { valeur: null },
                impact_operationnel: { valeur: null },
                delai_correction: { valeur: null },
              },
              ordre: idx,
              isExpanded: true,
            }));
          setSuiviItems(items);
        }
      }

      // ── SGS (évaluation PAOE) — restauration depuis le planning ──
      if (isSgsMode) {
        const key = `preparation-${planningId}-sgs`;
        const offline = await dbGet(key);
        if (offline?.evaluation) {
          setSgsEvaluation(offline.evaluation);
        } else if (planning.sgs_evaluation_prepa) {
          setSgsEvaluation(planning.sgs_evaluation_prepa as EvaluationSGS);
        }
      }

      setIsLoading(false);
    } catch (e) {
      console.error('Erreur chargement préparation checklist:', e);
      setIsLoading(false);
    }
    };

    load();
  }, [planning, aerodrome, profil, planningId, checklistType, ecarts, resoudreChecklist, estChecklistHelistationValide]);

  // ── Re-résolution à l'arrivée des templates ─────────────────
  // Le chargement initial peut tourner AVANT que le kit (async) n'arrive :
  // sans cela, la checklist restait vide jusqu'au rechargement manuel.
  // Gardes : ne jamais écraser une saisie (offline, hiérarchie sauvée, édits).
  const clesTemplates = Object.keys(masterChecklists || {}).join(',');
  useEffect(() => {
    if (!planning) return;
    if (!(checklistType === 'standard' || checklistType === 'mixte')) return;
    if (dataRef.current.standardDomaines.length > 0 && estChecklistHelistationValide(dataRef.current.standardDomaines)) return;
    if ((planning.checklist_hierarchy || []).length > 0 && estChecklistHelistationValide(planning.checklist_hierarchy as unknown as DomaineChecklist[])) return;
    let annule = false;
    (async () => {
      const offline = await dbGet(`preparation-${planningId}-standard`).catch(() => null);
      if (annule || (offline?.domaines && estChecklistHelistationValide(offline.domaines as unknown as DomaineChecklist[]))) return;
      const typeSurv: import('@/lib/checklistMemory').TypeInspection =
        planning.type === 'inopine' ? 'inopine'
        : planning.type === 'maintien' ? 'maintien'
        : planning.type === 'certification' ? 'certification'
        : planning.type === 'homologation' ? 'homologation'
        : planning.type === 'suivi_ecarts' ? 'suivi_ecarts'
        : planning.type === 'mise_oeuvre_pac' ? 'mise_oeuvre_pac'
        : 'periodique';
      // Maintien : revérification ciblée des items SA, jamais la checklist
      // QSC complète (même règle que le lancement).
      if (planning.type === 'maintien') {
        const cible = construireChecklistMaintienAuLancement({
          surveillances: useAppStore.getState().surveillances,
          aerodromeId: planning.aerodrome_id,
          surveillanceId: planningId,
          portee: planning.portee || [],
          profil,
        });
        if (cible && cible.hierarchy.length > 0) {
          if (!annule) {
            setStandardDomaines(normalizeDomaines(excludeSGSDomaines(cible.hierarchy as unknown as DomaineChecklist[], planning.portee || [])));
            setDomainesManquants([]);
          }
          return;
        }
      }
      await useAppStore.getState().ensureKitDocumentContents?.().catch(() => {})
      const resolution = resoudreChecklist(
        planning.portee || [],
        filtresTemplatesParType(planning.type),
        aerodrome ? {
          type_entite: aerodrome.type_entite,
          helistation: aerodrome.helistation,
          piste_principale: aerodrome.piste_principale,
          statut_certification: planning.type === 'homologation' ? 'homologue' : aerodrome.statut_certification,
        } : (planning.type === 'homologation' ? { statut_certification: 'homologue' } : undefined),
        { date_reference: planning.date_debut },
      );
      if (annule || !resolution) return;
      setDomainesManquants(resolution.manquants);
      const snapshot = JSON.parse(JSON.stringify(resolution.checklist));
      const filtered = aerodrome ? kitDocAgent.filterChecklistByAerodrome(snapshot, aerodrome) : snapshot;
      const enriched = kitDocAgent.applyRiskProfileToChecklist(filtered, {
        entite_id: planning.aerodrome_id, type_entite: aerodrome?.type_entite ?? 'aerodrome',
        type_surveillance: typeSurv, portee: planning.portee || [], profil_risque: profil,
      });
      if (!annule) setStandardDomaines(normalizeDomaines(excludeSGSDomaines(enriched as unknown as DomaineChecklist[], planning.portee || [])));
    })().catch(() => {});
    return () => { annule = true };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clesTemplates, planningId]);

  // ── Save helper ────────────────────────────────────────────
  const saveAll = useCallback(async (data: typeof dataRef.current) => {
    const { standardDomaines: sdBrut, pacItems: pi, suiviItems: si, sgsEvaluation: sgsEval } = data;
    // Dernier verrou avant écriture : références toujours uniques.
    const sd = checklistType === 'standard' || isMixte
      ? assurerReferencesUniques(sdBrut).domaines
      : sdBrut;

    if (checklistType === 'standard' || isMixte) {
      const key = `preparation-${planningId}-standard`;
      await dbPut(key, { domaines: sd });
      if (!isOffline) {
        await updatePlanning(planningId, { checklist_hierarchy: sd as any, ...(sgsEval ? { sgs_evaluation_prepa: sgsEval } : {}) });
        await dbDelete(key);
      }
    }
    // SGS mode — sauvegarde de l'évaluation PAOE uniquement
    if (isSgsMode && sgsEval) {
      const key = `preparation-${planningId}-sgs`;
      await dbPut(key, { evaluation: sgsEval });
      if (!isOffline) {
        await updatePlanning(planningId, { sgs_evaluation_prepa: sgsEval } as any);
        await dbDelete(key);
      }
    }
    if (checklistType === 'pac' || isMixte) {
      const key = `preparation-${planningId}-pac`;
      await dbPut(key, { items: pi });
      if (!isOffline) { await updatePlanning(planningId, { checklist_pac: pi }); await dbDelete(key); }
    }
    if (checklistType === 'suivi' || isMixte) {
      const key = `preparation-${planningId}-suivi`;
      await dbPut(key, { items: si });
      if (!isOffline) { await updatePlanning(planningId, { checklist_suivi_ecarts: si }); await dbDelete(key); }
    }
  }, [planningId, checklistType, isMixte, isSgsMode, isOffline, updatePlanning]);

  // ── Auto-save ─────────────────────────────────────────────
  useEffect(() => {
    if (isLoading || !hasChanges) return;
    const interval = setInterval(async () => {
      setIsSaving(true);
      try { await saveAll(dataRef.current); setLastSaved(new Date()); setHasChanges(false); }
      catch (e) { console.error('[Auto-save]', e); }
      finally { setIsSaving(false); }
    }, 5000);
    return () => clearInterval(interval);
  }, [isLoading, hasChanges, saveAll]);

  // ── Sync on reconnect ─────────────────────────────────────
  useEffect(() => {
    if (!isOffline && hasChanges) {
      const sync = async () => {
        setIsSaving(true);
        try { await saveAll(dataRef.current); setLastSaved(new Date()); setHasChanges(false); }
        catch (e) { console.error('[Sync]', e); }
        finally { setIsSaving(false); }
      };
      sync();
    }
  }, [isOffline]);

  const handleSave = useCallback(async () => {
    if (isExecutee) return;
    setIsSaving(true);
    try { await saveAll(dataRef.current); setLastSaved(new Date()); setHasChanges(false); }
    catch (e) { console.error('[Save]', e); }
    finally { setIsSaving(false); }
  }, [saveAll, isExecutee]);

  // ── Handlers items ─────────────────────────────────────────
  const handleUpdatePACItem = useCallback((item: PACItem) => {
    if (isExecutee) return;
    setPacItems(prev => prev.map(i => i.id === item.id ? item : i));
    setHasChanges(true);
  }, [isExecutee]);

  const handleUpdateSuiviItem = useCallback((item: EcartEvaluation) => {
    if (isExecutee) return;
    setSuiviItems(prev => prev.map(i => i.id === item.id ? item : i));
    setHasChanges(true);
  }, [isExecutee]);

  // ── Enrichissement IA batch ─────────────────────────────────
  const walkItems = useCallback((domaines: DomaineChecklist[]): Array<{ id: string; numero: string; point_verification: string; domaine: string; sousDomaine: string; sousSousDomaine: string }> => {
    const items: any[] = [];
    const walk = (d: { items?: ChecklistItem[]; nom: string }, sdNom?: string, ssdNom?: string) => {
      (d.items || []).forEach(i => items.push({ id: i.id, numero: i.numero, point_verification: i.point_verification, domaine: d.nom, sousDomaine: sdNom || d.nom, sousSousDomaine: ssdNom || '' }));
    };
    domaines.forEach(d => {
      walk(d);
      (d.sousDomaines || []).forEach(sd => {
        walk(sd, sd.nom);
        (sd.sousSousDomaines || []).forEach(ssd => walk(ssd, sd.nom, ssd.nom));
      });
    });
    return items;
  }, []);

  const handleBatchPredict = useCallback(async () => {
    if (isExecutee) return;
    if (!aerodrome || !planning || iaBatchLoading) return;
    setIaBatchLoading(true);
    try {
      const flatItems = walkItems(standardDomaines);
      if (flatItems.length === 0) return;
      const ti: import('@/lib/checklistMemory').TypeInspection = (planning.type === 'inopinee' || planning.type === 'inopine') ? 'inopine'
        : planning.type === 'maintien' ? 'maintien'
        : planning.type === 'certification' ? 'certification'
        : planning.type === 'homologation' ? 'homologation'
        : planning.type === 'suivi_ecarts' ? 'suivi_ecarts'
        : planning.type === 'mise_oeuvre_pac' ? 'mise_oeuvre_pac'
        : 'periodique';
      const result = await checklistAgent.predictBatch({
        surveillanceId: planningId,
        aerodromeId: planning.aerodrome_id,
        type_inspection: ti,
        items: flatItems,
        profil: profil ?? undefined,
      }, {});
      // Appliquer les prédictions enrichies dans l'arbre
      const applyToTree = (d: DomaineChecklist): DomaineChecklist => ({
        ...d,
        items: (d.items || []).map(i => {
          const pred = result.predictions.get(i.id);
          if (!pred) return i;
          return { ...i, prediction: pred.prediction as any, confiance: pred.confidence, justification: pred.justification, prefilled: pred.confidence >= 70 } as any;
        }),
        sousDomaines: (d.sousDomaines || []).map(sd => ({
          ...sd,
          items: (sd.items || []).map(i => {
            const pred = result.predictions.get(i.id);
            if (!pred) return i;
            return { ...i, prediction: pred.prediction as any, confiance: pred.confidence, justification: pred.justification, prefilled: pred.confidence >= 70 } as any;
          }),
          sousSousDomaines: (sd.sousSousDomaines || []).map(ssd => ({
            ...ssd,
            items: (ssd.items || []).map(i => {
              const pred = result.predictions.get(i.id);
              if (!pred) return i;
              return { ...i, prediction: pred.prediction as any, confiance: pred.confidence, justification: pred.justification, prefilled: pred.confidence >= 70 } as any;
            }),
          })) as any,
        })) as any,
      });
      setStandardDomaines(prev => prev.map(d => applyToTree(d)));
      setIaPrefilledCount(result.stats.sa + result.stats.ns);
    } catch (e) { console.error('[BatchPredict]', e); }
    finally { setIaBatchLoading(false); }
  }, [standardDomaines, aerodrome, planning, planningId, profil, iaBatchLoading, walkItems, isExecutee]);

  // ── Merge sécurisé IA : préserve les items/domaines existants, ne supprime rien ──
  const mergeChecklistUpdate = useCallback((aiDomaines: DomaineChecklist[]) => {
    if (isExecutee) return;
    // Fusion SANS PERTE (partagée avec l'éditeur du Kit Inspecteur) : items
    // modifiés fusionnés champ par champ, items/domaines/sous-domaines absents
    // de la réponse conservés, nouveaux éléments ajoutés.
    setStandardDomaines(prev => normaliserQuestionsEtReferences(fusionnerDomainesIA(prev, aiDomaines)).domaines as DomaineChecklist[])
    setHasChanges(true)
  }, [isExecutee])

  // ── Stats ──────────────────────────────────────────────────
  const stats = React.useMemo(() => {
    const activeType = isMixte ? mixteTab : checklistType;
    if (activeType === 'standard') {
      let total = 0, sa = 0, ns = 0, nv = 0, na = 0;
      const collect = (items: ChecklistItem[] | undefined) => {
        if (!items) return;
        items.forEach(i => { total++; const r = i.resultat || i.prediction || 'NV'; if (r === 'SA') sa++; else if (r === 'NS') ns++; else if (r === 'NA') na++; else nv++; });
      };
      standardDomaines.forEach(d => { collect(d.items); d.sousDomaines?.forEach(sd => { collect(sd.items); sd.sousSousDomaines?.forEach(ssd => collect(ssd.items)); }); });
      return { total, sa, ns, nv, na, progression: total > 0 ? Math.round(((sa + ns + na) / total) * 100) : 0 };
    }
    if (activeType === 'pac') {
      const total = pacItems.length; const sa = pacItems.filter(i => i.resultat === 'SA').length;
      const ns = pacItems.filter(i => i.resultat === 'NS').length; const nv = pacItems.filter(i => !i.resultat || i.resultat === 'NV').length;
      return { total, sa, ns, nv, na: 0, progression: total > 0 ? Math.round(((sa + ns) / total) * 100) : 0 };
    }
    if (activeType === 'suivi') {
      const total = suiviItems.length; const sa = suiviItems.filter(i => i.conclusion === 'SA').length;
      const ns = suiviItems.filter(i => i.conclusion === 'NS').length; const nv = suiviItems.filter(i => !i.conclusion || i.conclusion === 'NV').length;
      return { total, sa, ns, nv, na: 0, progression: total > 0 ? Math.round(((sa + ns) / total) * 100) : 0 };
    }
    return { total: 0, sa: 0, ns: 0, nv: 0, na: 0, progression: 0 };
  }, [checklistType, isMixte, mixteTab, standardDomaines, pacItems, suiviItems]);

  if (!accesExpertPlanningAutorise(user, planningId, plannings)) {
    return (
      <div className="min-h-screen bg-background p-6 flex items-center justify-center">
        <div className="text-center max-w-md space-y-3">
          <Lock className="w-8 h-8 mx-auto text-danger" />
          <p className="font-semibold text-foreground text-lg">Accès limité à votre mission</p>
          <p className="text-sm text-muted-foreground">Votre accès temporaire d’expert externe ne couvre que la préparation de la surveillance de votre mission.</p>
        </div>
      </div>
    );
  }
  if (!planning) return (
    <div className="min-h-screen bg-background p-6 flex items-center justify-center">
      <p className="text-muted-foreground">Planning non trouvé</p>
    </div>
  );
  // La préparation est réservée à l'équipe de surveillance (chef + membres).
  // L'admin/gestionnaire hors équipe ne peut pas ouvrir la checklist de préparation.
  if (!isExecutee && !peutPreparerSurveillance(user, inspecteurs, planning)) {
    return (
      <div className="min-h-screen bg-background p-6 flex items-center justify-center">
        <div className="text-center max-w-md space-y-3">
          <Lock className="w-8 h-8 mx-auto text-brand" aria-hidden="true" />
          <p className="font-semibold text-foreground text-lg">Préparation réservée à l&apos;équipe de surveillance</p>
          <p className="text-sm text-muted-foreground">
            Seuls le chef d&apos;équipe désigné et les membres de l&apos;équipe peuvent préparer cette surveillance.
          </p>
          <button type="button" className="btn btn-secondary" onClick={() => router.push('/')}>
            Retour au module Planning
          </button>
        </div>
      </div>
    );
  }
  if (isLoading) return <ModuleSkeleton label="Génération de la checklist…" />;

  // Mode SGS — page entière dédiée (pas de layout standard)
  if (isSgsMode) {
    if (!sgsApplicable) {
      return (
        <div className="min-h-screen bg-background p-6 flex items-center justify-center">
          <div className="text-center max-w-md">
            <p className="font-semibold text-foreground text-lg mb-2">SGS non applicable</p>
            <p className="text-muted-foreground">Cet aérodrome ne dispose pas d'un SGS évaluable. L'évaluation PAOE n'est pas disponible.</p>
          </div>
        </div>
      );
    }
    return (
      <SGSEvaluationDirect
        sgsEvaluation={sgsEvaluation}
        onSaveSGS={(e) => { if (isExecutee) return; setSgsEvaluation(e); setHasChanges(true); }}
        planningId={planningId}
        aerodromeId={aerodrome?.id || planning.aerodrome_id}
        aerodromeNom={aerodrome?.nom}
        planningType={planning.type}
        planningDateDebut={planning.date_debut}
        equipeIds={planning.equipe_ids || []}
        user={user}
        sgsTemplate={sgsTemplate as any}
        readOnly={isExecutee}
      />
    );
  }

  // Label et icône du header
  const typeLabels: Record<ChecklistMode, string> = {
    standard: 'Checklist Standard', pac: 'Mise en œuvre PAC',
    suivi: 'Suivi des Écarts', mixte: 'Checklist Mixte', sgs: 'Évaluation SGS',
  };
  const typeIcons: Record<ChecklistMode, React.ReactNode> = {
    standard: <ClipboardList className="w-4 h-4 text-white" />,
    pac: <Shield className="w-4 h-4 text-white" />,
    suivi: <AlertTriangle className="w-4 h-4 text-white" />,
    mixte: <LayoutGrid className="w-4 h-4 text-white" />,
    sgs: <AerorisqMark className="w-4 h-4 text-white" />,
  };

  // Onglet actif à afficher
  // Pour 'sgs' : traiter comme 'standard' (même contenu + auto-ouverture PAOE)
  const activeContent = isMixte ? mixteTab : checklistType as MixteTab;

  // ── Couleurs score risque ───────────────────────────────────
  const scoreRisque = profil?.score_global;
  const niveauRisque = profil?.niveau;
  const maturiteSGS = aerodrome?.maturite_sgs;
  const scoreColor = scoreRisque == null ? 'text-muted-foreground'
    : scoreRisque >= 80 ? 'text-success' : scoreRisque >= 60 ? 'text-warning' : 'text-danger';
  const niveauBadgeClass = niveauRisque === 'faible' ? 'bg-success/20 text-success border-success'
    : niveauRisque === 'moyen' ? 'bg-warning/20 text-warning border-warning'
    : niveauRisque === 'eleve' ? 'bg-warning-soft text-warning border-warning/20'
    : 'bg-danger/20 text-danger border-danger';

  return (
    <div className="min-h-screen bg-background" data-module="preparation-checklist">
      {/* ── Header sticky premium ─────────────────────────────── */}
      <div className="sticky top-0 z-50 bg-background/95 backdrop-blur border-b border-border">
        <div className="max-w-6xl mx-auto px-4 py-3 space-y-2">

          {/* Ligne 1 : retour + icône + titre + actions */}
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-3">
              <button onClick={() => router.back()} className="btn btn-ghost p-2 shrink-0">
                <ArrowLeft className="w-5 h-5" />
              </button>
              {/* Icône type de checklist */}
              <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                checklistType === 'pac'   ? 'bg-gradient-to-br from-success to-success' :
                checklistType === 'suivi' ? 'bg-gradient-to-br from-warning to-warning' :
                checklistType === 'mixte' ? 'bg-gradient-to-br from-brand to-brand' :
                                            'bg-brand'
              }`}>
                {typeIcons[checklistType]}
              </div>
              <div>
                <h1 className="text-base font-bold text-foreground leading-tight">
                  {typeLabels[checklistType]}
                </h1>
                <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                  <span className="font-semibold text-brand text-xs">{aerodrome?.code_oaci}</span>
                  <span className="text-xs text-muted-foreground">{aerodrome?.nom}</span>
                  <span className="text-xs text-border">·</span>
                  <span className="text-xs text-muted-foreground capitalize">{planning.type.replace(/_/g, ' ')}</span>
                  <span className="text-xs text-border">·</span>
                  <span className="text-xs text-muted-foreground">{new Date(planning.date_debut).toLocaleDateString('fr-FR')}</span>
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {/* Statut réseau */}
              {isOffline
                ? <span className="badge warning badge-icon"><WifiOff className="w-3 h-3" /> Hors ligne</span>
                : <span className="badge success badge-icon"><Wifi className="w-3 h-3" /> En ligne</span>
              }
              {lastSaved && !isExecutee && (
                <span className="text-xs text-muted-foreground hidden sm:inline">
                  {isSaving ? 'Sauvegarde...' : `Sauvegardé ${lastSaved.toLocaleTimeString()}`}
                </span>
              )}
              {isExecutee ? (
                <span className="badge neutral badge-icon"><Lock className="w-3 h-3" /> Préparation close</span>
              ) : (
                <>
                  <button
                    onClick={() => setShowAiAssistant(!showAiAssistant)}
                    className={`btn btn-sm gap-1.5 ${showAiAssistant ? 'btn-primary' : 'btn-secondary'}`}
                  >
                    <AerorisqMark className="w-3.5 h-3.5" /> IA
                  </button>
                  <button onClick={handleSave} className="btn btn-sm btn-primary gap-1.5" disabled={isSaving}>
                    <Save className="w-3.5 h-3.5" /> Sauvegarder
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Bannière : surveillance exécutée → préparation close */}
          {isExecutee && (
            <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-warning/10 border border-warning/30">
              <AlertTriangle className="w-4 h-4 text-warning shrink-0" />
              <p className="text-xs text-foreground">
                Surveillance exécutée — la préparation est close&nbsp;: les inspecteurs sont sur le terrain.
                Cette page est en <strong>lecture seule</strong>.
              </p>
            </div>
          )}

          {/* Ligne 2 : score risque · maturité SGS · stats temps réel */}
          <div className="flex items-center gap-2 flex-wrap">
            {/* Score de risque */}
            {scoreRisque != null && (
              <span className="badge muted badge-icon">
                <Activity className="w-3 h-3" />
                Risque&nbsp;<strong className={scoreColor}>{scoreRisque}/100</strong>
                {niveauRisque && (
                  <span className={`badge ${niveauBadgeClass} text-[11px]`}>{niveauRisque}</span>
                )}
              </span>
            )}
            {/* Maturité SGS */}
            {maturiteSGS != null && (
              <span className="badge muted badge-icon">
                <Shield className="w-3 h-3" />
                SGS&nbsp;<strong className={maturiteSGS >= 4 ? 'text-success' : maturiteSGS >= 3 ? 'text-warning' : 'text-danger'}>{maturiteSGS}/5</strong>
              </span>
            )}
            {/* Séparateur + stats temps réel */}
            {stats.total > 0 && (
              <>
                <span className="text-border text-xs">|</span>
                <span className="badge muted text-xs">
                  <strong className="text-foreground">{stats.total}</strong>&nbsp;items
                </span>
                <span className="badge success">SA&nbsp;{stats.sa}</span>
                <span className="badge danger">NS&nbsp;{stats.ns}</span>
                <span className="badge warning">NV&nbsp;{stats.nv}</span>
                {/* Barre de progression sans inline style */}
                <div className="flex items-center gap-1.5">
                  <div className="progress w-24 h-1.5">
                    <div
                      className={`progress-bar progress-fill ${stats.progression >= 80 ? 'bg-success' : stats.progression >= 50 ? 'bg-warning' : 'bg-danger'}`}
                      style={{ '--pf': stats.progression } as React.CSSProperties}
                    />
                  </div>
                  <strong className="text-xs text-foreground">{stats.progression}%</strong>
                </div>
              </>
            )}
          </div>
        </div>

        {/* Onglets — uniquement en mode mixte */}
        {isMixte && (
          <div className="max-w-6xl mx-auto px-4 border-t border-border/50">
            <div className="tabs">
              <button onClick={() => setMixteTab('standard')}
                className={`tab py-2 px-4 flex items-center gap-2 ${mixteTab === 'standard' ? 'active' : ''}`}>
                <ClipboardList className="w-4 h-4" /> Checklist standard
              </button>
              <button onClick={() => setMixteTab('suivi')}
                className={`tab py-2 px-4 flex items-center gap-2 ${mixteTab === 'suivi' ? 'active' : ''}`}>
                <AlertTriangle className="w-4 h-4" /> Suivi des écarts
              </button>
              <button onClick={() => setMixteTab('pac')}
                className={`tab py-2 px-4 flex items-center gap-2 ${mixteTab === 'pac' ? 'active' : ''}`}>
                <CheckCircle2 className="w-4 h-4" /> Mise en œuvre PAC
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Content — pleine largeur */}
      <div className={`w-full ${showAiAssistant ? 'flex flex-row gap-3 px-2 py-4' : 'px-2 py-4 space-y-4'}`}>
        {showAiAssistant && (
          <div className="w-80 shrink-0 self-start sticky top-32 space-y-2">
            <ChatIALateral
              checklistJson={standardDomaines}
              onChecklistUpdate={mergeChecklistUpdate}
            />
          </div>
        )}
        <div className={showAiAssistant ? 'flex-1 space-y-4' : ''}>
        {/* Bandeau IA */}
        {iaPrefilledCount > 0 && (
          <div className="card border-l-4 border-l-brand bg-gradient-to-r from-brand-soft to-brand-soft dark:from-brand/30 dark:to-brand/30">
            <div className="card-content p-3">
              <div className="flex items-start gap-3">
                <div className="rounded-full bg-brand-soft dark:bg-brand/50 p-1.5 flex-shrink-0">
                  <AerorisqMark className="w-4 h-4 text-brand" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-brand dark:text-brand/80 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5" /> Pré-remplissage IA actif
                  </p>
                  <p className="text-xs text-brand dark:text-brand mt-0.5">
                    {iaPrefilledCount} item{iaPrefilledCount > 1 ? 's' : ''} pré-rempli{iaPrefilledCount > 1 ? 's' : ''} via profil de risque et historique.
                  </p>
                </div>
                <button onClick={handleBatchPredict} disabled={iaBatchLoading}
                  className="btn btn-sm btn-secondary gap-1.5 shrink-0">
                  {iaBatchLoading ? <Loader2 className="w-3 h-3 animate-spin" /> : <AerorisqMark className="w-3 h-3" />}
                  Enrichir
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Stats (basées sur l'onglet actif) */}
        <div className="card border-border">
          <div className="card-content p-4">
            <div className="flex items-center justify-between flex-wrap gap-2 mb-3">
              <div className="flex items-center gap-3 flex-wrap">
                <span className="text-small font-medium">Items: <strong>{stats.total}</strong></span>
                <div className="flex items-center gap-1.5">
                  <span className="badge success">SA&nbsp;{stats.sa}</span>
                  <span className="badge danger">NS&nbsp;{stats.ns}</span>
                  <span className="badge warning">NV&nbsp;{stats.nv}</span>
                </div>
              </div>
              <span className="text-small font-semibold">{stats.progression}%</span>
            </div>
            <div className="progress h-2">
              <div
                className={`progress-bar progress-fill ${stats.progression >= 80 ? 'bg-success' : stats.progression >= 50 ? 'bg-warning' : 'bg-danger'}`}
                style={{ '--pf': stats.progression } as React.CSSProperties}
              />
            </div>
          </div>
        </div>

        {/* Briefing de mission */}
        <div className="card border-border">
          <button
            type="button"
            onClick={() => setBriefingOpen(!briefingOpen)}
            className="w-full flex items-center justify-between gap-3 p-4 text-left"
          >
            <div className="flex items-center gap-2">
              <FileText className="w-4 h-4 text-brand" />
              <span className="text-sm font-semibold text-foreground">Briefing de mission</span>
              {briefing && (
                <span className="badge success text-[11px]">Généré {new Date(briefing.genere_le).toLocaleDateString('fr-FR')}</span>
              )}
            </div>
            <ChevronDown className={`w-4 h-4 text-muted-foreground transition-transform ${briefingOpen ? 'rotate-180' : ''}`} />
          </button>
          {briefingOpen && (
            <div className="card-content p-4 border-t border-border space-y-3">
              {briefingLoading ? (
                <div className="flex items-center justify-center py-8 text-muted-foreground gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" /> Génération de la fiche de briefing…
                </div>
              ) : briefing ? (
                <>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-2 text-xs">
                    <div>
                      <p className="text-muted-foreground">Référence</p>
                      <p className="font-medium text-foreground">{briefing.reference}</p>
                    </div>
                    <div>
                      <p className="text-muted-foreground">Type de mission</p>
                      <p className="font-medium text-foreground capitalize">{briefing.type_mission}</p>
                    </div>
                    <div>
                      <p className="text-muted-foreground">Période</p>
                      <p className="font-medium text-foreground">{briefing.periode}</p>
                    </div>
                  </div>
                  {briefing.objectifs.length > 0 && (
                    <div>
                      <p className="text-xs font-semibold text-foreground mb-1">Objectifs</p>
                      <ul className="space-y-1">
                        {briefing.objectifs.map((o, i) => (
                          <li key={i} className="text-xs text-foreground flex items-start gap-1.5">
                            <Target className="w-3 h-3 text-brand mt-0.5 shrink-0" /> {o}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {briefing.portee.length > 0 && (
                      <div>
                        <p className="text-xs font-semibold text-foreground mb-1">Portée</p>
                        <div className="flex flex-wrap gap-1.5">
                          {briefing.portee.map(d => (
                            <span key={d} className="badge outline text-[11px]">{d}</span>
                          ))}
                        </div>
                      </div>
                    )}
                    {briefing.equipe.length > 0 && (
                      <div>
                        <p className="text-xs font-semibold text-foreground mb-1">Équipe</p>
                        <div className="flex flex-wrap gap-1.5">
                          {briefing.equipe.map((n, i) => (
                            <span key={i} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-brand-soft text-[11px] font-medium text-foreground">
                              <Users className="w-3 h-3 text-brand" /> {n}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                  {briefing.points_attention.length > 0 && (
                    <div>
                      <p className="text-xs font-semibold text-warning mb-1 flex items-center gap-1"><AlertTriangle className="w-3 h-3" /> Points d&apos;attention</p>
                      <ul className="space-y-1">
                        {briefing.points_attention.map((p, i) => (
                          <li key={i} className="text-xs text-foreground flex items-start gap-1.5"><AlertCircle className="w-3 h-3 text-warning mt-0.5 shrink-0" /> {p}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {briefing.preuves_a_verifier.length > 0 && (
                    <div>
                      <p className="text-xs font-semibold text-foreground mb-1">Preuves à vérifier</p>
                      <ul className="space-y-1">
                        {briefing.preuves_a_verifier.map((p, i) => (
                          <li key={i} className="text-xs text-foreground flex items-start gap-1.5"><CheckCircle2 className="w-3 h-3 text-success mt-0.5 shrink-0" /> {p}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {briefing.recommandations.length > 0 && (
                    <div className="border-t border-border pt-2">
                      <p className="text-xs font-semibold text-foreground mb-1 flex items-center gap-1"><Sparkles className="w-3 h-3 text-brand" /> Recommandations IA</p>
                      <ul className="space-y-1">
                        {briefing.recommandations.map((r, i) => (
                          <li key={i} className="text-xs text-foreground flex items-start gap-1.5"><FileText className="w-3 h-3 text-brand mt-0.5 shrink-0" /> {r}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {briefing.synthese && (
                    <div className="border-t border-border pt-2">
                      <p className="text-xs font-semibold text-foreground mb-1 flex items-center gap-1"><Sparkles className="w-3 h-3 text-brand" /> Synthèse AERORISQ</p>
                      <p className="text-xs text-foreground leading-relaxed">{briefing.synthese}</p>
                    </div>
                  )}
                  {briefing.contexte_profil && (
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-2 border-t border-border pt-2">
                      <div>
                        <p className="text-muted-foreground text-xs">Score global</p>
                        <p className="font-semibold text-foreground text-sm">{briefing.contexte_profil.score_global}/100</p>
                      </div>
                      <div>
                        <p className="text-muted-foreground text-xs">Niveau</p>
                        <p className="font-medium text-foreground text-sm capitalize">{briefing.contexte_profil.niveau || '—'}</p>
                      </div>
                      <div>
                        <p className="text-muted-foreground text-xs">Tendance</p>
                        <p className="font-medium text-foreground text-sm capitalize">{briefing.contexte_profil.tendance || '—'}</p>
                      </div>
                      <div>
                        <p className="text-muted-foreground text-xs">C1-C5</p>
                        <p className="font-medium text-foreground text-sm">{briefing.contexte_profil.c1}/{briefing.contexte_profil.c2}/{briefing.contexte_profil.c3}/{briefing.contexte_profil.c4}/{briefing.contexte_profil.c5}</p>
                      </div>
                    </div>
                  )}
                  {briefing.contexte_historique && briefing.contexte_historique.length > 0 && (
                    <div className="border-t border-border pt-2">
                      <p className="text-xs font-semibold text-foreground mb-1">Historique des surveillances passées</p>
                      <div className="space-y-1">
                        {briefing.contexte_historique.map((s, i) => (
                          <div key={i} className="flex items-center justify-between text-xs gap-2">
                            <span className="text-foreground capitalize">{s.type.replace(/_/g, ' ')}</span>
                            <span className="text-muted-foreground">{s.date ? new Date(s.date).toLocaleDateString('fr-FR') : '—'} • {s.statut}{s.score_global != null ? ` • ${s.score_global}/100` : ''}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                  {briefing.contexte_ecarts && briefing.contexte_ecarts.length > 0 && (
                    <div className="border-t border-border pt-2">
                      <p className="text-xs font-semibold text-warning mb-1 flex items-center gap-1"><AlertTriangle className="w-3 h-3" /> Écarts actifs & PAC ({briefing.contexte_ecarts.length})</p>
                      <div className="space-y-1">
                        {briefing.contexte_ecarts.map((e, i) => (
                          <div key={i} className="flex items-center justify-between text-xs gap-2">
                            <span className="text-foreground">[{libelleNiveauEcart(e as any)}] {e.reference || e.libelle}</span>
                            <span className="text-muted-foreground">{e.libelle}{e.pac ? ' • PAC' : ''}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                  {briefing.contexte_evenements && briefing.contexte_evenements.length > 0 && (
                    <div className="border-t border-border pt-2">
                      <p className="text-xs font-semibold text-muted-foreground mb-1">Événements de sécurité récents</p>
                      <div className="space-y-1">
                        {briefing.contexte_evenements.map((ev, i) => (
                          <div key={i} className="flex items-center justify-between text-xs gap-2">
                            <span className="text-foreground capitalize">{ev.type.replace(/_/g, ' ')}</span>
                            <span className="text-muted-foreground">{ev.date ? new Date(ev.date).toLocaleDateString('fr-FR') : '—'} • {ev.gravite}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                  <div className="flex justify-end pt-1 gap-2">
                    <button
                      type="button"
                      onClick={() => briefing && exporterFicheBriefing({
                        fiche: briefing,
                        planning: {
                          date_debut: planning.date_debut,
                          date_fin: planning.date_fin,
                          annee_cible: planning.annee_cible,
                          priorite: planning.priorite,
                          statut: planning.statut,
                          declencheur: planning.declencheur,
                        },
                        aerodrome: aerodrome ? { code_oaci: aerodrome.code_oaci, nom: aerodrome.nom } : undefined,
                        redacteur: user ? `${user.prenom} ${user.nom}`.trim() : undefined,
                      })}
                      className="btn btn-sm btn-secondary gap-1.5"
                      title="Télécharger la fiche de briefing (PDF)"
                    >
                      <Download className="w-3 h-3" /> Télécharger PDF
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        setBriefingLoading(true);
                        try {
                          const fiche = await kitDocAgent.genererFicheBriefing({ planningId, aerodromeId: aerodrome?.id || planning.aerodrome_id });
                          setBriefing(fiche);
                          await updatePlanning(planningId, { briefing_fiche: fiche });
                        } catch { /* silencieux */ }
                        finally { setBriefingLoading(false); }
                      }}
                      className="btn btn-sm btn-secondary gap-1.5"
                      disabled={briefingLoading}
                    >
                      <AerorisqMark className="w-3 h-3" /> Régénérer
                    </button>
                  </div>
                </>
              ) : (
                <div className="py-4 text-center text-sm text-muted-foreground space-y-2">
                  <FileText className="w-8 h-8 mx-auto opacity-30" />
                  <p>Aucune fiche de briefing générée pour cette mission.</p>
                  <button
                    type="button"
                    onClick={async () => {
                      setBriefingLoading(true);
                      try {
                        const fiche = await kitDocAgent.genererFicheBriefing({ planningId, aerodromeId: aerodrome?.id || planning.aerodrome_id });
                        setBriefing(fiche);
                        await updatePlanning(planningId, { briefing_fiche: fiche });
                      } catch { /* silencieux */ }
                      finally { setBriefingLoading(false); }
                    }}
                    className="btn btn-sm btn-primary gap-1.5 mx-auto"
                    disabled={briefingLoading}
                  >
                    <Sparkles className="w-3 h-3" /> Générer la fiche de briefing
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* ── Contenu par type ── */}

        {/* Standard (mode standard, ou onglet standard en mixte) */}
        {activeContent === 'standard' && domainesManquants.length > 0 && standardDomaines.length === 0 && (
          <div className="mb-3 rounded-xl border border-warning/40 bg-warning/10 p-3">
            <p className="text-sm font-semibold text-foreground">Checklist incomplète : aucun template au kit pour {domainesManquants.join(', ')}</p>
            <p className="text-xs text-muted-foreground mt-1">
              Importez un template couvrant ces domaines dans le Kit Inspecteur, puis rechargez — la checklist se reconstruira automatiquement.
            </p>
          </div>
        )}
        {activeContent === 'standard' && standardDomaines.length > 0 && filteredDomaines.length === 0 && (
          <div className="mb-3 rounded-xl border border-brand/30 bg-brand/5 p-3">
            <p className="text-sm text-foreground">Tous les domaines sont assignés à d’autres inspecteurs — aucun ne vous est délégué sur cette mission.</p>
          </div>
        )}
        {activeContent === 'standard' && planning?.type === 'maintien' && (
          <div className="mb-3 rounded-xl border border-brand/30 bg-brand/5 p-3">
            <p className="text-sm font-semibold text-foreground">Maintien — revérification ciblée</p>
            <p className="text-xs text-foreground/80 mt-1">
              La checklist reprend les items conformes (SA) de la dernière inspection de l’aérodrome, sur la portée et les domaines à risque. Le SGS est évalué séparément (PAOE). Les écarts antérieurs ne sont pas à revérifier : ils sont suivis avec les écarts.
            </p>
          </div>
        )}
        {activeContent === 'standard' && (
          <StandardContent
                    domaines={filteredDomaines}
            onChangeDomaines={(d) => { if (isExecutee) return; setStandardDomaines(assurerReferencesUniques(d).domaines); setHasChanges(true); }}
            sgsEvaluation={sgsEvaluation}
            onSaveSGS={(e) => { if (isExecutee) return; setSgsEvaluation(e); setHasChanges(true); }}
            planningId={planningId}
            aerodromeId={aerodrome?.id || planning.aerodrome_id}
            planningType={planning.type}
            planningDateDebut={planning.date_debut}
            equipeIds={planning.equipe_ids || []}
            user={user}
            autoOpenSGS={false}
            readOnly={isExecutee}
          />
        )}

        {/* PAC */}
        {activeContent === 'pac' && (
          <div className="space-y-2">
            {pacItems.length === 0 ? (
              <div className="card border-border bg-muted/30">
                <div className="card-content p-8 text-center text-muted-foreground">
                  <Shield className="w-8 h-8 mx-auto mb-2 opacity-30" />
                  <p className="text-sm">Aucun item PAC — aucun écart actif avec plan d'action.</p>
                </div>
              </div>
            ) : isExecutee ? (
              pacItems.map(item => (
                <div key={item.id} className="card border-border bg-muted/30">
                  <div className="card-content p-4 space-y-1">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <p className="text-sm font-semibold text-foreground">{item.description || item.reference || 'Action PAC'}</p>
                      <span className={`badge text-[11px] ${item.resultat === 'SA' ? 'success' : item.resultat === 'NS' ? 'danger' : 'neutral'}`}>{item.resultat || 'NV'}</span>
                    </div>
                    {item.observation && <p className="text-xs text-muted-foreground">{item.observation}</p>}
                    <p className="text-xs text-muted-foreground">Risque résiduel&nbsp;: {item.risque_residuel || '—'}</p>
                  </div>
                </div>
              ))
            ) : (
              pacItems.map(item => <PACChecklistItem key={item.id} item={item} onUpdate={handleUpdatePACItem} />)
            )}
          </div>
        )}

        {/* Suivi écarts */}
        {activeContent === 'suivi' && (
          <div className="space-y-2">
            {suiviItems.length === 0 ? (
              <div className="card border-border bg-muted/30">
                <div className="card-content p-8 text-center text-muted-foreground">
                  <AlertTriangle className="w-8 h-8 mx-auto mb-2 opacity-30" />
                  <p className="text-sm">Aucun écart actif à suivre.</p>
                </div>
              </div>
            ) : (
              suiviItems.map(item => (
                <EcartEvaluationCard
                  key={item.id}
                  item={item}
                  readOnly={isExecutee}
                  onUpdate={handleUpdateSuiviItem}
                  onAddFile={() => {}}
                  onDeleteFile={() => {}}
                />
              ))
            )}
          </div>
        )}

        {/* Note de bas de page */}
        <div className="card border-border bg-muted/30">
          <div className="card-content p-4 text-center text-sm text-muted-foreground">
            <p>💡 Sauvegarde automatique toutes les 5 secondes. Fonctionne hors ligne.</p>
            <p className="mt-1">Revenez au planning pour exécuter la surveillance sur site.</p>
          </div>
        </div>
        </div>
      </div>
    </div>
  );
}
