'use client';

import { AerorisqMark } from '@/components/ui/AerorisqMark'
import {
  formatDateCourte } from '@/lib/utils';

import React,
  { useState,
  useEffect,
  useCallback,
  useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  Save,
  PenLine,
  Target,
  Sparkles,
  Shield,
  Zap,
  Check,
  ChevronDown,
  X,
  FileDown,
  FileSpreadsheet,
  AlertTriangle,
  CheckCircle2,
} from 'lucide-react'
import { Card } from '@/components/ui/card';
import { SignaturePadWithColor } from '@/components/modules/signatures/SignaturePadWithColor';
import { useOptimizedStore } from '@/lib/performance/globalOptimizer';
import { useAppStore } from '@/lib/store';
import { getSurveillanceEquipeIds } from '@/lib/surveillanceTeam';
import { ChecklistStandardTable } from '@/components/modules/checklist/ChecklistStandardTable';
import { EquipeNoms } from './EquipeNoms';
import { ExemptionsActivesBanner } from './ExemptionsActivesBanner';
import { ChecklistSurveillanceHeader } from './ChecklistSurveillanceHeader';
import { veillerItemStandard } from '@/lib/ia/watchdogEvaluation';
import { estResultatValide, estItemTermine } from '@/lib/domaines';
import { groupesPourSurveillance, domainesGroupePourUtilisateur } from '@/lib/certification/groupesVerification';
import { veillerCoherenceChecklist, veillerQuestionsChecklist } from '@/lib/ia/watchdogEvaluation';
import { ConfidenceIndicator } from '@/components/modules/checklist/ChecklistFormContent';
import {
  DomaineChecklist, ChecklistItem,
  ResultatChecklist,
  EvaluationSGS, MaturiteSGSDetaillee, buildEvaluationFromMaturiteDetaillee,
} from '@/types/checklist';
import { SGSEvaluationModal } from './SGSEvaluation';
import { ChecklistLearningPanel } from './ChecklistLearningPanel';
import { SignalementChef, type SignalementItem } from './SignalementChef';
import { kitDocAgent } from '@/lib/ia/agents/kitDocAgent';
import { filtresTemplatesParType } from '@/lib/planning-lancement';
import { inspecteurVirtuel } from '@/lib/ia/agents/inspecteurVirtuelAgent';
import { recordTextModification, type TextModification } from '@/lib/checklistMemory';
import { assurerReferencesUniques } from '@/lib/checklistNumerotation';
import { uploadPreuveFile } from '@/lib/preuves';
import { estChecklistSignee } from '@/lib/workflow/signaturesChecklists';
import { buildSGSTemplateFromMaster } from '@/lib/services/checklistParser';
import { calculerCiblageSgs, codeSgsPourMission } from '@/lib/sgs/ciblage';
import { useSeuilsSgs } from '@/lib/sgs/useSeuilsSgs';
import { isSGSApplicable } from '@/lib/risque';
import { inspecteurMonitoring } from '@/lib/ia/engines/inspecteurMonitoring';
import { canEditSurveillanceContent } from '@/lib/config';
import { construireChecklistMaintien, trouverInspectionPrecedente, type PointAttentionMaintien } from '@/lib/surveillance/maintienChecklist';
import { regrouperHierarchieParDomaine } from '@/lib/checklistRegroupement';


function getProgressBarColor(taux: number): string {
  if (taux >= 80) return 'bg-success';
  if (taux >= 60) return 'bg-brand';
  if (taux >= 40) return 'bg-warning';
  return 'bg-danger';
}


const DOMAINES_PREDEFINIS = [
  { id: 'sli', nom: 'SLI', description: 'Sauvetage et Lutte Incendie' },
  { id: 'phy', nom: 'PHY', description: 'Caractéristiques physiques' },
  { id: 'ols', nom: 'OLS', description: 'Surface de limitation d\'obstacles' },
  { id: 'ra', nom: 'RA', description: 'Risque Animalier' },
  { id: 'elec', nom: 'ELEC', description: 'Réseaux Électriques' },
  { id: 'mfp', nom: 'MFP', description: 'Marques, Feux et Panneaux' },
  { id: 'cop', nom: 'COP', description: 'Compétences Organisationnelles et Personnels' },
  { id: 'ops', nom: 'OPS', description: 'Procédures opérationnelles' },
];

function SuggestionsBanner({ suggestions, onAcceptAll, onIgnore }: {
  suggestions: { itemId: string; itemNumero: string; justification: string; confiance: number }[];
  onAcceptAll: () => void;
  onIgnore: () => void;
}) {
  const [expanded, setExpanded] = useState(true);
  const [accepted, setAccepted] = useState<string[]>([]);
  if (suggestions.length === 0) return null;
  const remaining = suggestions.filter(s => !accepted.includes(s.itemId));
  if (remaining.length === 0) return null;
  return (
    <Card variant="level" levelColor="primary" className="bg-brand/5 mb-4">
      <button className="w-full flex items-center justify-between" onClick={() => setExpanded(!expanded)}>
        <div className="flex items-center gap-2">
          <AerorisqMark className="w-5 h-5 text-brand" />
          <span className="font-semibold text-sm">Suggestions du système ({remaining.length})</span>
          <span className="badge muted text-[11px]">Intelligentes</span>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={(e) => { e.stopPropagation(); onAcceptAll(); }} className="btn btn-sm btn-primary gap-2"><Zap className="w-4 h-4" /> Accepter tout</button>
          <button onClick={(e) => { e.stopPropagation(); onIgnore(); }} className="btn btn-sm btn-secondary gap-2">Ignorer</button>
          <ChevronDown className={`w-4 h-4 transition-transform ${expanded ? 'rotate-180' : ''}`} />
        </div>
      </button>
      {expanded && (
        <div className="space-y-2">
          {remaining.map(s => (
            <div key={s.itemId} className="flex items-center justify-between p-2 bg-muted/30 rounded-lg border border-border">
              <div className="flex items-center gap-3">
                <span className="code-oaci-badge text-xs">{s.itemNumero}</span>
                <span className="text-sm text-muted-foreground">{s.justification}</span>
                <ConfidenceIndicator confiance={s.confiance} />
              </div>
              <button onClick={() => setAccepted(prev => [...prev, s.itemId])} className="btn btn-sm btn-primary gap-2"><Check className="w-3 h-3" /> Appliquer</button>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

function BatchValidationButton({ itemsSA, onValidateAll, tempsEstime }: {
  itemsSA: { id: string; prediction: ResultatChecklist; confiance: number }[];
  onValidateAll: () => void;
  tempsEstime: number;
}) {
  if (itemsSA.length === 0) return null;
  return (
    <div className="flex items-center gap-2">
      <button onClick={onValidateAll} className="btn btn-sm btn-primary gap-2" title={`Valider automatiquement les ${itemsSA.length} items SA avec haute confiance`}>
        <Zap className="w-3 h-3" /> Valider les {itemsSA.length} SA
      </button>
      <span className="text-[11px] text-brand">(~{tempsEstime} min gagné)</span>
    </div>
  );
}


export function SurveillanceChecklistStandard({
  surveillanceId, surveillance, onSave, onComplete, readOnly = false, userRole = 'inspector', autoOpenSGS = false, excludeDomaines = [],
  modeSaisie = 'clavier',
}: {
  surveillanceId: string;
  surveillance: { aerodrome_id?: string; aerodrome?: { code_oaci: string; nom: string }; type: import('@/lib/checklistMemory').TypeInspection; date_debut: string; equipe_ids: string[]; chef_id: string; statut?: string; planning_id?: string; };
  onSave?: (checklistState: any) => void;
  onComplete?: () => void;
  readOnly?: boolean;
  userRole?: string;
  /** Ouvre automatiquement l'évaluation SGS (PAOE) dès le montage — pour les surveillances SGS-only */
  autoOpenSGS?: boolean;
  /** Domaines supplémentaires à exclure (en plus de SGS, qui est toujours exclu) */
  excludeDomaines?: string[];
  /** Mode de saisie (piloté depuis le header de page) */
  modeSaisie?: import('@/types/checklist').ModeSaisie;
}) {
  const user = useOptimizedStore(s => s.user);
  const addNotification = useAppStore(s => s.addNotification);
  const profilsRisque = useOptimizedStore(s => s.profilsRisque);
  const plannings = useAppStore(s => s.plannings);
  const recordCorrection = useAppStore(s => s.recordCorrection);
  const upsertItemHistory = useAppStore(s => s.upsertItemHistory);
  const validateBatchItems = useAppStore(s => s.validateBatchItems);
  const getExemptionsActives = useAppStore(s => s.getExemptionsActives);
  const updateDelegation = useAppStore(s => s.updateDelegation);
  const delegations = useAppStore(s => s.delegations);

  const [domaines, setDomaines] = useState<DomaineChecklist[]>([]);
  const [iaPrefilledCount, setIaPrefilledCount] = useState(0);
  const [lastSaved, setLastSaved] = useState<Date | null>(null);
  const [isSigned, setIsSigned] = useState(false);
  const [signatureDialogOpen, setSignatureDialogOpen] = useState(false);
  const surveillanceStoreStandard = useAppStore(s => s.surveillances.find(x => x.id === surveillanceId));
  const dejaSigneStandard = !!surveillanceStoreStandard?.signatures_checklist?.some(
    sig => sig.signataire_id === user?.id && (sig.checklist || 'standard') === 'standard',
  );
  const [suggestions, setSuggestions] = useState<{ itemId: string; itemNumero: string; justification: string; confiance: number }[]>([]);
  const [sgsEvaluationOpen, setSgsEvaluationOpen] = useState(autoOpenSGS);
  const [sgsEvaluation, setSgsEvaluation] = useState<EvaluationSGS | null>(null);
  // Reprise d'une évaluation faite ailleurs (page checklist : persistée sur la
  // surveillance) — sans ceci, la signature ignorait la maturité (bug Saint-Louis).
  const prepaExistante = useAppStore(s => s.surveillances.find(x => x.id === surveillanceId)?.sgs_evaluation_prepa) as EvaluationSGS | null | undefined;
  useEffect(() => {
    if (prepaExistante && !sgsEvaluation) setSgsEvaluation(prepaExistante);
  }, [prepaExistante, sgsEvaluation]);

  // Restaure l'état « signée » de la checklist standard (par l'utilisateur
  // courant et/ou complète pour l'équipe) après rechargement : dans une
  // surveillance mixte, le statut reste `en_cours` tant que les autres
  // onglets ne sont pas signés.
  useEffect(() => {
    if (dejaSigneStandard) setIsSigned(true);
  }, [dejaSigneStandard]);
  const standardComplete = useMemo(() => {
    if (!surveillanceStoreStandard) return false;
    const st = useAppStore.getState();
    return estChecklistSignee(surveillanceStoreStandard, 'standard', {
      utilisateurs: st.utilisateurs,
      inspecteurs: st.inspecteurs,
      ecarts: st.ecarts,
      delegations: st.delegations,
    });
  }, [surveillanceStoreStandard]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [exportingDocx, setExportingDocx] = useState(false);
  // Maintien : la checklist standard est une RE-VÉRIFICATION ciblée des items
  // conformes de l'inspection précédente, pas une nouvelle inspection complète.
  const [maintien, setMaintien] = useState<{
    actif: boolean;
    nbItems: number;
    pointsAttention: PointAttentionMaintien[];
    source?: { date: string; type: string };
  } | null>(null);

  const effectiveExclude = useMemo(() => {
    const ex = [...excludeDomaines];
    if (!ex.some(e => e.toUpperCase() === 'SGS')) {
      ex.push('SGS');
    }
    return ex;
  }, [excludeDomaines]);

  // Identifiant RÉEL (id, jamais le code OACI) : les lectures comme les
  // écritures (updateAerodrome, recalcul) exigent l'id — le code rendait
  // chaque accès silencieux (bug Saint-Louis : maturité jamais persistée).
  const surveillanceTyped = surveillance as { aerodrome_id?: string };
  const parCode = surveillance.aerodrome?.code_oaci;
  const aerodrome = useAppStore(s =>
    (surveillanceTyped.aerodrome_id ? s.aerodromes.find(a => a.id === surveillanceTyped.aerodrome_id) : undefined) ||
    (parCode ? s.aerodromes.find(a => a.code_oaci === parCode) : undefined)
  );
  const aerodromeId = aerodrome?.id || '';
  const profil = aerodromeId ? profilsRisque?.[aerodromeId] || null : null;
  const exemptionsActives = aerodromeId ? getExemptionsActives(aerodromeId) : [];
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
    const code = codeSgsPourMission(surveillance.type)
    // En surveillance continue, le template est ciblé sur les éléments à
    // vérifier (SGS mature = échantillon allégé ; faible = éléments ciblés).
    const elementsCibles = code === 'SGS_CONTINUE' && ciblageSgs.sgsApplicable
      ? ciblageSgs.elementsCibles
      : null
    return buildSGSTemplateFromMaster(masterChecklists, aerodrome?.sgs_checklist_template as any, {
      codePreferer: code,
      elementsCibles,
    })
  }, [masterChecklists, aerodrome?.sgs_checklist_template, surveillance.type, ciblageSgs]);
  const previousSGSMaturite = aerodrome?.maturite_sgs_detaille || null;

  const previousEvaluation = useMemo(() => {
    if (!previousSGSMaturite || !user?.id) return null;
    try {
      return buildEvaluationFromMaturiteDetaillee(
        previousSGSMaturite as MaturiteSGSDetaillee,
        aerodromeId,
        surveillanceId,
        user.id,
        `${user.prenom || ''} ${user.nom || ''}`,
      );
    } catch {
      return null;
    }
  }, [previousSGSMaturite, aerodromeId, surveillanceId, user]);

  const riskTrend = useMemo(() => {
    if (!profil || !previousSGSMaturite) return 'stable';
    const previousScore = previousSGSMaturite.scoreGlobal ?? 0;
    const currentScore = profil.c1 ?? 50;
    const diff = currentScore - previousScore;
    if (diff > 10) return 'improving';
    if (diff < -10) return 'degrading';
    return 'stable';
  }, [profil, previousSGSMaturite]);


  // Merge saved flat item data into hierarchy (recovery for data saved via updateChecklistItem)
  const mergeItemsIntoHierarchy = (domaines: DomaineChecklist[], flatItems: any[]) => {
    if (!flatItems.length) return;
    const itemMap = new Map(flatItems.map(i => [i.id, i]));
    const walkItems = (items: ChecklistItem[] | undefined) => {
      if (!items) return;
      items.forEach(item => {
        const saved = itemMap.get(item.id);
        if (saved) {
          item.resultat = saved.resultat;
          item.observation = saved.observation;
          item.observation_stylus_data = saved.observation_stylus_data;
          item.fichiers = saved.fichiers;
          item.mode_saisie_obs = saved.mode_saisie_obs;
          if (item.resultat || item.observation) item.prefilled = false;
        }
      });
    };
    domaines.forEach(d => {
      walkItems(d.items);
      (d.sousDomaines || []).forEach(sd => {
        walkItems(sd.items);
        (sd.sousSousDomaines || []).forEach(ssd => walkItems(ssd.items));
      });
    });
  };

  useEffect(() => {
    const store = useAppStore.getState();
    const surveillanceObj = store.surveillances.find(s => s.id === surveillanceId);
    const flatItems = store.checklistItems?.[surveillanceId] || [];
    let timer: ReturnType<typeof setTimeout> | undefined;

    // ── MAINTIEN : la hiérarchie est construite au lancement du planning ──
    // (revérification ciblée des items SA — voir useLancerSurveillance).
    // Ici : lecture seule, uniquement pour le bandeau (provenance + points
    // d'attention). On ne réécrit JAMAIS la checklist à l'ouverture.
    if (surveillanceObj?.type === 'maintien') {
      const precedente = trouverInspectionPrecedente(
        store.surveillances,
        surveillanceObj.aerodrome_id,
        surveillanceId,
      );
      if (precedente) {
        const { pointsAttention } = construireChecklistMaintien({
          surveillanceId,
          portee: surveillanceObj.portee,
          previousHierarchy: precedente.checklist_hierarchy as unknown as DomaineChecklist[],
          currentHierarchy: null,
        });

        // Nombre d'items réellement à revérifier dans la checklist stockée.
        let nbItems = 0;
        const compter = (items?: ChecklistItem[]) => { nbItems += (items || []).length; };
        (surveillanceObj.checklist_hierarchy as unknown as DomaineChecklist[] | undefined)?.forEach(d => {
          if ((d.nom || '') === 'Hors périmètre') return;
          compter(d.items);
          (d.sousDomaines || []).forEach(sd => {
            compter(sd.items);
            (sd.sousSousDomaines || []).forEach(ssd => compter(ssd.items));
          });
        });

        setMaintien({
          actif: true,
          nbItems,
          pointsAttention,
          source: { date: precedente.date_debut || '', type: precedente.type || '' },
        });
      } else {
        // Aucun historique : la checklist complète a été chargée au lancement.
        setMaintien({ actif: true, nbItems: 0, pointsAttention: [] });
      }
    }

    if (surveillanceObj?.checklist_hierarchy && surveillanceObj.checklist_hierarchy.length > 0) {
      let hierarchy = (regrouperHierarchieParDomaine(
        surveillanceObj.checklist_hierarchy as unknown as DomaineChecklist[],
      ) || surveillanceObj.checklist_hierarchy) as unknown as DomaineChecklist[];
      if (effectiveExclude.length > 0) {
        const excludeUpper = effectiveExclude.map(e => e.toUpperCase());
        hierarchy = hierarchy.filter(d => !excludeUpper.some(e => (d.nom || d.id || '').toUpperCase().includes(e)));
      }
      mergeItemsIntoHierarchy(hierarchy, flatItems);
      // Références toujours uniques, y compris pour d'anciennes données.
      hierarchy = assurerReferencesUniques(hierarchy).domaines;
      // Filtrer par délégation (store) pour les inspecteurs (pas le chef)
      const storeDel = useAppStore.getState()
      const delegs = storeDel.getDelegationsBySurveillance(surveillanceId)
      if (delegs.length > 0) {
        const isChef = user?.id === (surveillanceObj as any).chef_id || user?.role === 'admin'
        if (!isChef && user?.id) {
          const mesDomaines = new Set(delegs.filter(d => d.assigne_a === user?.id).map(d => d.domaine.toUpperCase()))
          // Groupes de vérification (phase 3 certification) : un membre du
          // groupe voit aussi les domaines attribués à son groupe.
          const groupes = groupesPourSurveillance(surveillanceObj as never, storeDel.certifications || [], storeDel.homologations || [], storeDel.plannings || [])
          const mesDomainesGroupe = new Set(domainesGroupePourUtilisateur(groupes, user.id, user.email))
          const tousDomainesDelegues = new Set(delegs.map(d => d.domaine.toUpperCase()))
          hierarchy = hierarchy.filter(d => {
            const code = (d.nom || d.id || '').toUpperCase()
            // Garder si c'est mon domaine, un domaine de mon groupe, ou non délégué
            return mesDomaines.has(code) || mesDomainesGroupe.has(code) || !tousDomainesDelegues.has(code)
          })
        }
      }
      setDomaines(hierarchy);
      let count = 0;
      const countItems = (d: DomaineChecklist) => {
        count += (d.items || []).filter(i => i.prefilled).length;
        (d.sousDomaines || []).forEach(sd => {
          count += (sd.items || []).filter(i => i.prefilled).length;
          (sd.sousSousDomaines || []).forEach(ssd => count += (ssd.items || []).filter(i => i.prefilled).length);
        });
      };
      hierarchy.forEach(d => countItems(d));
      setIaPrefilledCount(count);
      return;
    }
    const prefilledHierarchy = store.checklistHierarchy?.[surveillanceId];
    if (prefilledHierarchy && prefilledHierarchy.length > 0) {
      let hierarchy = (regrouperHierarchieParDomaine(
        prefilledHierarchy as unknown as DomaineChecklist[],
      ) || prefilledHierarchy) as unknown as DomaineChecklist[];
      if (effectiveExclude.length > 0) {
        const excludeUpper = effectiveExclude.map(e => e.toUpperCase());
        hierarchy = hierarchy.filter(d => !excludeUpper.some(e => (d.nom || d.id || '').toUpperCase().includes(e)));
      }
      mergeItemsIntoHierarchy(hierarchy, flatItems);
      setDomaines(assurerReferencesUniques(hierarchy).domaines);
      let count = 0;
      const countItems = (d: any) => {
        count += (d.items || []).filter((i: ChecklistItem) => i.prefilled).length;
        (d.sousDomaines || []).forEach((sd: any) => {
          count += (sd.items || []).filter((i: ChecklistItem) => i.prefilled).length;
          (sd.sousSousDomaines || []).forEach((ssd: any) => count += (ssd.items || []).filter((i: ChecklistItem) => i.prefilled).length);
        });
      };
      hierarchy.forEach(d => countItems(d));
      setIaPrefilledCount(count);
      return;
    }
    const initialDomaines: DomaineChecklist[] = DOMAINES_PREDEFINIS
      .filter(d => !effectiveExclude.map(e => e.toUpperCase()).some(ee => (d.nom || d.id || '').toUpperCase().includes(ee)))
      .map((d, idx) => ({
        id: d.id, nom: d.nom, description: d.description, items: [], sousDomaines: [],
        isExpanded: true, progression: 0, ordre: idx,
      }));
    setDomaines(initialDomaines);
    // Générer la checklist via IA si aucune hiérarchie existante
    setIsGenerating(true);
    // `timer` est déclaré plus haut (portée du useEffect), assigné UNE seule
    // fois ici et lu par le cleanup : le correcteur automatique de prefer-const
    // refuse la portée croisée, et un refactor serait plus risqué que le gain
    // sur un workflow verrouillé.
    // eslint-disable-next-line prefer-const
    timer = setTimeout(async () => {
      try {
        const store = useAppStore.getState();
        const surv = store.surveillances.find(s => s.id === surveillanceId);
        const portee = surv?.portee || [];
        const aerodromeStore = store.aerodromes.find(a => surv && a.id === surv.aerodrome_id);
        const profil = store.profilsRisque?.[surv?.aerodrome_id || ''] || undefined;
        const typeSurv: import('@/lib/checklistMemory').TypeInspection =
          surv?.type === 'inopine' || surv?.type === 'inopinee' ? 'inopine' :
          surv?.type === 'maintien' ? 'maintien' :
          surv?.type === 'certification' ? 'certification' :
          surv?.type === 'homologation' ? 'homologation' :
          surv?.type === 'suivi_ecarts' ? 'suivi_ecarts' :
          surv?.type === 'mise_oeuvre_pac' ? 'mise_oeuvre_pac' : 'periodique';
        let generated: DomaineChecklist[];
        // Source maîtresse : Kit Inspecteur (master) — puis template sauvegardé
        // (apprentissage IA). PAS de génération IA (données réelles uniquement).
        // Familles centralisées (COP ∈ certification, HMG ∈ homologation).
        // Strict puis assemblage par domaine (données réelles uniquement).
        const templateTypes = filtresTemplatesParType(surv?.type || 'periodique')
        await store.ensureKitDocumentContents?.().catch(() => {})
        const master = store.resoudreChecklist(portee, templateTypes, aerodromeStore ? {
          type_entite: aerodromeStore.type_entite,
          helistation: aerodromeStore.helistation,
          piste_principale: aerodromeStore.piste_principale,
          statut_certification: surv?.type === 'homologation' ? 'homologue' : aerodromeStore.statut_certification,
        } : (surv?.type === 'homologation' ? { statut_certification: 'homologue' } : undefined), {
          date_reference: surv?.date_debut,
        });
        if (master) {
          if (master.manquants.length > 0) {
            console.warn(
              '[SurveillanceChecklistStandard] Domaines sans template :',
              master.manquants.join(', '),
            );
          }
          const snapshot = JSON.parse(JSON.stringify(master.checklist));
          const filtered = aerodromeStore ? kitDocAgent.filterChecklistByAerodrome(snapshot, aerodromeStore) : snapshot;
          const enriched = kitDocAgent.applyRiskProfileToChecklist(filtered, {
            entite_id: surv?.aerodrome_id || '', type_entite: aerodromeStore?.type_entite ?? 'aerodrome',
            type_surveillance: typeSurv, portee, profil_risque: profil,
          });
          generated = enriched as unknown as DomaineChecklist[];
        } else {
          const template = aerodromeStore?.checklist_template;
          if (template && Array.isArray(template) && template.length > 0) {
            const snapshot = JSON.parse(JSON.stringify(template));
            const enriched = kitDocAgent.applyRiskProfileToChecklist(snapshot, {
              entite_id: surv?.aerodrome_id || '', type_entite: aerodromeStore?.type_entite ?? 'aerodrome',
              type_surveillance: typeSurv, portee, profil_risque: profil,
            });
            generated = enriched as unknown as DomaineChecklist[];
          } else {
            // PAS de génération IA ici (données réelles uniquement) : sans
            // template du kit ni template sauvegardé, la checklist reste
            // vide — importez un template dans le kit inspecteur.
            console.error(
              '[SurveillanceChecklistStandard] Aucun template du kit ne couvre la portée',
              portee,
              '— checklist non générée.',
            );
            generated = [];
          }
        }
        if (effectiveExclude.length > 0) {
          const excludeUpper = effectiveExclude.map(e => e.toUpperCase());
          generated = generated.filter(d => !excludeUpper.some(e => (d.nom || d.id || '').toUpperCase().includes(e)));
        }
        let count = 0;
        const walk = (d: any) => { count += (d.items || []).filter((i: any) => i.prefilled).length; (d.sousDomaines || []).forEach(walk); (d.sousSousDomaines || []).forEach(walk); };
        generated.forEach(d => walk(d));
        setDomaines(assurerReferencesUniques(generated).domaines);
        setIaPrefilledCount(count);
      } catch (err) {
        console.error('[SurveillanceChecklistStandard] Erreur génération IA checklist:', err);
      }
      setIsGenerating(false);
    }, 100);
    return () => clearTimeout(timer);
  }, [surveillanceId]);


  // R2 — validité des résultats (brouillons observateurs exclus des comptes).
  const fichesInspecteursStd = useOptimizedStore(s => s.inspecteurs);
  const utilisateursStd = useOptimizedStore(s => s.utilisateurs);
  const profilRisqueStd = useOptimizedStore(s => s.profilsRisque)?.[aerodromeId];
  const estValideStd = useCallback((item: ChecklistItem) =>
    estResultatValide(item, fichesInspecteursStd, utilisateursStd),
  [fichesInspecteursStd, utilisateursStd]);

  const stats = useMemo(() => {
    let total = 0, sa = 0, ns = 0, nv = 0, na = 0, termines = 0;
    const collect = (items: ChecklistItem[] | undefined) => {
      if (!items) return;
      items.forEach(item => {
        total++;
        // Terminé = résultat valide (signataire) OU NV motivé. Seul le
        // résultat POSÉ compte (jamais la prédiction IA). Brouillon ou NV
        // muet = travail restant.
        if (estItemTermine(item, fichesInspecteursStd, utilisateursStd)) termines++;
        const r = estResultatValide(item, fichesInspecteursStd, utilisateursStd)
          ? (item.resultat || 'NV')
          : 'NV';
        if (r === 'SA') sa++; else if (r === 'NS') ns++; else if (r === 'NA') na++; else nv++;
      });
    };
    domaines.forEach(d => {
      collect(d.items ?? []);
      (d.sousDomaines ?? []).forEach(sd => {
        collect(sd.items ?? []);
        (sd.sousSousDomaines ?? []).forEach(ssd => collect(ssd.items ?? []));
      });
    });
    const progression = total > 0 ? Math.round((termines / total) * 100) : 0;
    const tauxConformiteReel = total > 0 ? Math.round((sa / (sa + ns + nv)) * 100) : 0;
    const itemsSA: { id: string; prediction: ResultatChecklist; confiance: number }[] = [];
    const collectSA = (items: ChecklistItem[] | undefined) => {
      if (!items) return;
      items.forEach(item => {
        if ((item.resultat === 'SA' || item.prediction === 'SA') && (item.confiance || 0) >= 70) {
          itemsSA.push({ id: item.id, prediction: 'SA', confiance: item.confiance || 0 });
        }
      });
    };
    domaines.forEach(d => {
      collectSA(d.items ?? []);
      (d.sousDomaines ?? []).forEach(sd => {
        collectSA(sd.items ?? []);
        (sd.sousSousDomaines ?? []).forEach(ssd => collectSA(ssd.items ?? []));
      });
    });
    return { total, sa, ns, nv, na, progression, tauxConformiteReel, itemsSA };
  }, [domaines, fichesInspecteursStd, utilisateursStd]);

  // ── Périmètre signable du délégataire ─────────────────────────────────────
  // Un délégué ne signe QUE son domaine. Si la porte de signature utilisait la
  // progression globale (ses items + ceux du chef), il ne pourrait jamais
  // atteindre 100 % → délégation bloquée à « checklist_en_cours », étape
  // « écarts » inaccessible. On calcule donc sa propre progression.
  // Un inspecteur peut porter PLUSIEURS domaines délégués (ex. SLI + RA).
  // On agrège toutes ses délégations : sinon seule la première était signable
  // et la seconde restait bloquée à « assigné » pour toujours.
  const mesDelegations = useMemo(
    () => delegations.filter(d =>
      d.surveillance_id === surveillanceId &&
      d.assigne_a === user?.id &&
      d.domaine.toUpperCase() !== 'SGS'),
    [delegations, surveillanceId, user?.id],
  );

  /** Progression calculée par délégation (affichage chef exact par domaine). */
  const perimetresDelegation = useMemo(() => {
    if (mesDelegations.length === 0) return [];
    const buckets = new Map<string, { total: number; done: number }>();
    for (const d of mesDelegations) {
      for (const id of d.items_ids || []) buckets.set(id, { total: 0, done: 0 });
    }
    const scan = (items?: ChecklistItem[]) => (items || []).forEach(i => {
      const bucket = buckets.get(i.id);
      if (!bucket) return;
      bucket.total++;
      if (estItemTermine(i, fichesInspecteursStd, utilisateursStd)) bucket.done++;
    });
    domaines.forEach(d => {
      scan(d.items);
      (d.sousDomaines || []).forEach(sd => {
        scan(sd.items);
        (sd.sousSousDomaines || []).forEach(ssd => scan(ssd.items));
      });
    });
    return mesDelegations.map(d => {
      const parts = (d.items_ids || []).map(id => buckets.get(id)).filter(Boolean) as Array<{ total: number; done: number }>;
      const total = parts.reduce((n, b) => n + b.total, 0);
      const done = parts.reduce((n, b) => n + b.done, 0);
      return {
        id: d.id,
        domaine: d.domaine,
        statut: d.statut,
        progressionEnregistree: d.progression ?? 0,
        total,
        done,
        progression: total > 0 ? Math.round((done / total) * 100) : 0,
      };
    });
  }, [mesDelegations, domaines, fichesInspecteursStd, utilisateursStd]);

  const perimetreSignature = useMemo(() => {
    const domainesDelegues = mesDelegations.map(d => d.domaine).join(' + ');
    const total = perimetresDelegation.reduce((n, p) => n + p.total, 0);
    // Un délégué dont le domaine n'a aucun point de vérification dans la
    // checklist transmise (ex. ELEC sans section template) a un périmètre vide
    // mais reste signataire requis : son périmètre est considéré complet.
    if (total === 0) {
      if (mesDelegations.length === 0) return null;
      return { total: 0, done: 0, progression: 100, domaine: domainesDelegues };
    }
    const done = perimetresDelegation.reduce((n, p) => n + p.done, 0);
    return {
      total,
      done,
      progression: Math.round((done / total) * 100),
      domaine: domainesDelegues,
    };
  }, [perimetresDelegation, mesDelegations]);

  const progressionSignature = perimetreSignature?.progression ?? stats.progression;

  // Signalement temps réel au chef : items NS du périmètre délégué du membre
  // (calculé sur l'état local de la checklist pour être immédiat, sans attendre
  // la sauvegarde ni la rédaction des écarts).
  const signalementItemsNs = useMemo<SignalementItem[]>(() => {
    const domainesDelegues = new Set(
      mesDelegations.map((d) => String(d.domaine || '').toUpperCase()),
    );
    if (domainesDelegues.size === 0) return [];
    const out: SignalementItem[] = [];
    const scan = (items: ChecklistItem[] | undefined, domaine: string) => {
      if (!items || !domainesDelegues.has(domaine.toUpperCase())) return;
      for (const item of items) {
        if (String(item.resultat || '').toUpperCase() === 'NS') {
          out.push({
            id: item.id,
            numero: item.numero,
            description: item.point_verification || '',
            domaine,
          });
        }
      }
    };
    for (const d of domaines) {
      // `nom` porte le code domaine affiché (SLI, PHY…) ; `id` peut être un id
      // interne ou une clé legacy. On privilégie le code si reconnu.
      const nom = String(d.nom || '').toUpperCase();
      const id = String(d.id || '').toUpperCase();
      const code = domainesDelegues.has(nom) ? nom : id;
      scan(d.items, code);
      for (const sd of d.sousDomaines || []) {
        scan(sd.items, code);
        for (const ssd of sd.sousSousDomaines || []) scan(ssd.items, code);
      }
    }
    return out;
  }, [domaines, mesDelegations]);

  // ── Suivi live de la délégation du signataire ────────────────────────────
  // Sans ça, le chef d'équipe voyait « Assigné — checklist à démarrer » et une
  // « dernière activité » figée jusqu'à la signature → fausses relances.
  // On met à jour la progression réelle sur SES items + le statut en cours.
  useEffect(() => {
    if (readOnly || !user?.id || perimetresDelegation.length === 0) return;
    const now = new Date().toISOString();
    for (const p of perimetresDelegation) {
      // On ne pilote la progression que pendant la phase checklist.
      if (!['assigne', 'checklist_en_cours', 'en_cours'].includes(p.statut)) continue;
      const doitPasserEnCours = p.progression > 0 && p.statut === 'assigne';
      if (p.progression === p.progressionEnregistree && !doitPasserEnCours) continue;
      updateDelegation(p.id, {
        progression: p.progression,
        statut: doitPasserEnCours ? 'checklist_en_cours' : p.statut,
        derniere_activite: now,
        derniere_sync: now,
      });
    }
  }, [perimetresDelegation, readOnly, user?.id, updateDelegation]);

  // Second regard AERORISQ : points à revoir + restants NV (saut direct).
  const vigilance = useMemo(() => {
    const problemes: Array<{ id: string; ref: string; texte: string; titre: string; detail: string; niveau: string }> = [];
    const restants: Array<{ id: string; ref: string; texte: string; domaine: string; brouillon: boolean; aMotiver: boolean }> = [];
    // Texte COMPLET (jamais coupé) : l'inspecteur doit voir la question entière.
    const texteDe = (item: ChecklistItem) =>
      item.point_verification || (item as any).description || '';
    const visiter = (items: ChecklistItem[] | undefined, domaine: string) => {
      if (!items) return;
      for (const item of items) {
        const r = (item.resultat || '').toUpperCase();
        const ref = item.numero || item.reference_reglementaire || item.id.slice(0, 8);
        // Restant = non terminé. Brouillon (posé par observateur) ou NV
        // muet à motiver ; NV motivé = traité (hors liste).
        if (!estItemTermine(item, fichesInspecteursStd, utilisateursStd)) {
          const estNvMuet = r === 'NV';
          restants.push({
            id: item.id, ref, texte: texteDe(item), domaine,
            brouillon: !estNvMuet && !!item.resultat && !estValideStd(item),
            aMotiver: estNvMuet && !!item.resultat,
          });
        } else {
          for (const a of veillerItemStandard({
            resultat: r,
            observation: item.observation,
            preuves: [],
            fichiers: item.fichiers || [],
            libelle: texteDe(item),
          })) {
            problemes.push({ id: item.id, ref, texte: texteDe(item), titre: a.titre, detail: a.detail, niveau: a.niveau });
          }
        }
      }
    };
    domaines.forEach(d => {
      visiter(d.items ?? [], d.nom);
      (d.sousDomaines ?? []).forEach(sd => {
        visiter(sd.items ?? [], sd.nom);
        (sd.sousSousDomaines ?? []).forEach(ssd => visiter(ssd.items ?? [], ssd.nom));
      });
    });
    // Cohérence d'ensemble : contradictions, tout-SA, copier-coller, technique.
    const plats: Array<{ id: string; ref?: string; texte?: string; resultat?: string; evalue: boolean; observation?: string; directives?: string[] }> = [];
    const aplatir = (items: ChecklistItem[] | undefined) => {
      for (const item of items || []) {
        plats.push({
          id: item.id,
          ref: item.reference_reglementaire || item.numero,
          texte: texteDe(item),
          resultat: item.resultat,
          evalue: estValideStd(item),
          observation: item.observation,
          directives: [item.directive_sa, item.directive_ns, item.directive_nv, item.directive_na, item.directive_preuve].filter(Boolean) as string[],
        });
      }
    };
    domaines.forEach(d => {
      aplatir(d.items ?? []);
      (d.sousDomaines ?? []).forEach(sd => {
        aplatir(sd.items ?? []);
        (sd.sousSousDomaines ?? []).forEach(ssd => aplatir(ssd.items ?? []));
      });
    });
    const coherence = veillerCoherenceChecklist({
      items: plats,
      niveauRisqueSite: profilRisqueStd?.niveau,
    });
    // Qualité des questions (doublons, sans réf, vagues) — mêmes items.
    coherence.alertes.push(...veillerQuestionsChecklist(plats));
    return { problemes, restants, coherence };
  }, [domaines, estValideStd, profilRisqueStd]);

  const allerAItem = (id: string) => {
    document.getElementById(`std-item-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  useEffect(() => {
    const newSuggestions: { itemId: string; itemNumero: string; justification: string; confiance: number }[] = [];
    domaines.forEach(d => {
      const process = (items: ChecklistItem[]) => {
        items.forEach(item => {
          if (item.alerte === true && !item.resultat) {
            newSuggestions.push({ itemId: item.id, itemNumero: item.numero, justification: item.justification || 'Vérification recommandée', confiance: item.confiance || 0 });
          }
        });
      };
      process(d.items ?? []);
      (d.sousDomaines ?? []).forEach(sd => {
        process(sd.items ?? []);
        (sd.sousSousDomaines ?? []).forEach(ssd => process(ssd.items ?? []));
      });
    });
    setSuggestions(newSuggestions);
  }, [domaines]);

  useEffect(() => {
    const interval = setInterval(() => {
      if (domaines.length > 0 && !readOnly && !isSigned) { setLastSaved(new Date()); onSave?.(domaines); }
    }, 2000);
    return () => clearInterval(interval);
  }, [domaines, readOnly, isSigned, onSave]);

  const handleBatchValidate = () => {
    const batchResult = validateBatchItems(stats.itemsSA, true);
    const applyBatch = (items: ChecklistItem[]) => items.map(item =>
      batchResult.items_valides.includes(item.id) ? { ...item, resultat: 'SA' as ResultatChecklist, prefilled: true } : item);
    setDomaines(prev => prev.map(d => ({
      ...d, items: applyBatch(d.items),
      sousDomaines: d.sousDomaines.map(sd => ({ ...sd, items: applyBatch(sd.items), sousSousDomaines: sd.sousSousDomaines.map(ssd => ({ ...ssd, items: applyBatch(ssd.items) })) })),
    })));
    addNotification({ user_id: user?.id || '', type: 'success', title: 'Validation batch', message: `${batchResult.items_valides.length} points de vérification SA validés automatiquement`, canal: 'in_app' });
  };

  const handleAcceptAllSuggestions = () => {
    const apply = (items: ChecklistItem[]) => items.map(item => item.alerte && !item.resultat ? { ...item, resultat: item.prediction, prefilled: true, alerte: false } : item);
    setDomaines(prev => prev.map(d => ({
      ...d, items: apply(d.items),
      sousDomaines: d.sousDomaines.map(sd => ({ ...sd, items: apply(sd.items), sousSousDomaines: sd.sousSousDomaines.map(ssd => ({ ...ssd, items: apply(ssd.items) })) })),
    })));
    for (const s of suggestions) {
      inspecteurMonitoring.enregistrer({ capacite: 'checklist', action: 'acceptee', aerodromeId, surveillanceId, confiance: s.confiance, inspecteurId: user?.id })
    }
    setSuggestions([]);
    addNotification({ user_id: user?.id || '', type: 'success', title: 'Suggestions appliquées', message: 'Toutes les suggestions ont été appliquées', canal: 'in_app' });
  };

  const handleIgnoreSuggestions = () => {
    for (const s of suggestions) {
      inspecteurMonitoring.enregistrer({ capacite: 'checklist', action: 'rejetee', aerodromeId, surveillanceId, confiance: s.confiance, inspecteurId: user?.id })
    }
    setSuggestions([]);
  };

  const handleExportPDF = useCallback(async () => {
    setExportingPdf(true)
    try {
      const { exportChecklistPDF } = await import('@/lib/services/exportChecklist')
      await exportChecklistPDF(domaines, {
        titre: `Surveillance - ${surveillance.aerodrome?.code_oaci || ''}`,
        code: surveillanceId?.slice(0, 12) || 'checklist',
        portee: domaines.map(d => d.nom),
      })
    } finally {
      setExportingPdf(false)
    }
  }, [domaines, surveillanceId, surveillance])

  const handleExportDOCX = useCallback(async () => {
    setExportingDocx(true)
    try {
      const { exportChecklistDOCX } = await import('@/lib/services/documentTemplater')
      await exportChecklistDOCX(domaines, {
        titre: `Surveillance - ${surveillance.aerodrome?.code_oaci || ''}`,
        code: surveillanceId?.slice(0, 12) || 'checklist',
        portee: domaines.map(d => d.nom),
        aerodrome: surveillance.aerodrome?.nom || '',
      })
    } finally {
      setExportingDocx(false)
    }
  }, [domaines, surveillanceId, surveillance])

  const updateItem = useCallback((updated: ChecklistItem) => {
    // L'updater doit rester PUR (React l'exécute parfois pendant le rendu :
    // aucun setState/store dedans). Les effets (historique, corrections,
    // monitoring) partent APRÈS, avec le contexte capturé ici.
    let ctx: {
      oldItem: ChecklistItem | undefined; dNom: string; sdNom: string; ssdNom: string; numeroFinal?: string;
    } = { oldItem: undefined, dNom: '', sdNom: '', ssdNom: '' };
    setDomaines(prev => {
      // Find old item & context for history tracking
      let oldItem: ChecklistItem | undefined;
      let dNom = '', sdNom = '', ssdNom = '';

      outer: for (const d of prev) {
        for (const i of (d.items || [])) {
          if (i.id === updated.id) { oldItem = i; dNom = d.nom; break outer; }
        }
        for (const sd of d.sousDomaines) {
          for (const i of (sd.items || [])) {
            if (i.id === updated.id) { oldItem = i; dNom = d.nom; sdNom = sd.nom; break outer; }
          }
          for (const ssd of sd.sousSousDomaines) {
            for (const i of (ssd.items || [])) {
              if (i.id === updated.id) { oldItem = i; dNom = d.nom; sdNom = sd.nom; ssdNom = ssd.nom; break outer; }
            }
          }
        }
      }
      ctx = { oldItem, dNom, sdNom, ssdNom };

      // R2 — auteur du résultat : seul un changement de résultat restampe
      // (une observation d'observateur ne doit pas invalider un résultat
      // de titulaire). Sans auteur = brouillon observateur jusqu'à reprise.
      const auteurResultat = oldItem && oldItem.resultat === updated.resultat
        ? (updated.modified_by || oldItem.modified_by || '')
        : (user?.id || updated.modified_by || '');
      const stamped: ChecklistItem = { ...updated, modified_by: auteurResultat, last_modified: new Date().toISOString() };
      const replaceItem = (items: ChecklistItem[]) => items.map(i => i.id === updated.id ? stamped : i);
      const next = assurerReferencesUniques(prev.map(d => ({
        ...d,
        items: replaceItem(d.items || []),
        sousDomaines: d.sousDomaines.map(sd => ({
          ...sd,
          items: replaceItem(sd.items || []),
          sousSousDomaines: sd.sousSousDomaines.map(ssd => ({
            ...ssd,
            items: replaceItem(ssd.items || []),
          })),
        })),
      }))).domaines;
      // Référence réellement retenue après auto-ajustement (doublon renuméroté).
      let numeroFinal: string | undefined;
      for (const d of next as DomaineChecklist[]) {
        for (const it of d.items || []) if (it.id === updated.id) numeroFinal = it.numero;
        for (const sd of d.sousDomaines || []) {
          for (const it of sd.items || []) if (it.id === updated.id) numeroFinal = it.numero;
          for (const ssd of sd.sousSousDomaines || []) {
            for (const it of ssd.items || []) if (it.id === updated.id) numeroFinal = it.numero;
          }
        }
      }
      ctx = { ...ctx, numeroFinal };
      return next;
    });

    // Effets hors updater (store + monitoring) : rien pendant le rendu.
    const { oldItem, dNom, sdNom, ssdNom, numeroFinal } = ctx;
    const saved = numeroFinal !== undefined ? { ...updated, numero: numeroFinal } : updated;
    if (oldItem && (oldItem.resultat !== updated.resultat || oldItem.observation !== updated.observation)) {
      upsertItemHistory(aerodromeId, surveillance.type, dNom, sdNom, ssdNom, {
        id: saved.id, numero: saved.numero || '', point_verification: saved.point_verification || '',
        resultat: saved.resultat, observation: saved.observation, fichiers: saved.fichiers,
      }, surveillanceId);
      if (oldItem.prediction && oldItem.prediction !== 'NV' && oldItem.prediction !== updated.resultat) {
        recordCorrection(aerodromeId, surveillance.type, dNom, sdNom, ssdNom, updated.id, oldItem.prediction, updated.resultat ?? '', updated.observation);
        inspecteurMonitoring.enregistrer({
          capacite: 'checklist', action: 'corrigee', aerodromeId, surveillanceId,
          confiance: oldItem.confiance || undefined, inspecteurId: user?.id,
        })
      }
    }

    // Tracker les modifications de texte sur les items IA
    if (oldItem?.prefilled) {
      const textFields: [keyof Pick<ChecklistItem, 'point_verification' | 'reference_reglementaire' | 'directive_preuve' | 'directive_sa' | 'directive_ns' | 'directive_nv' | 'directive_na'>, TextModification['field']][] = [
        ['point_verification', 'point_verification'],
        ['reference_reglementaire', 'reference_reglementaire'],
        ['directive_preuve', 'directive_preuve'],
        ['directive_sa', 'directive_sa'],
        ['directive_ns', 'directive_ns'],
        ['directive_nv', 'directive_nv'],
        ['directive_na', 'directive_na'],
      ];
      for (const [key, field] of textFields) {
        const ancien = oldItem[key] || '';
        const nouveau = updated[key] || '';
        if (ancien !== nouveau) {
          recordTextModification(aerodromeId, surveillance.type, dNom, sdNom, ssdNom,
            { id: saved.id, numero: saved.numero || '', point_verification: saved.point_verification || '' },
            field, ancien, nouveau, surveillanceId);
        }
      }
    }
  }, [aerodromeId, surveillance.type, surveillanceId, upsertItemHistory, recordCorrection, user?.id]);

  // Ajout / suppression / split / édition structurelle : références uniques.
  const handleUpdateDomaines = useCallback((d: DomaineChecklist[]) => {
    setDomaines(assurerReferencesUniques(d).domaines);
  }, []);

  const handleSaveSGSEvaluation = (evaluation: EvaluationSGS) => {
    setSgsEvaluation(evaluation);
    addNotification({
      user_id: user?.id || '',
      type: 'success',
      title: 'Évaluation SGS enregistrée',
      message: `Maturité SGS: ${evaluation.scoreGlobal}% — sera appliquée à la signature`,
      canal: 'in_app',
    });
  };

  const handleGenerateSGSByIA = useCallback(async (composanteId: number, elementId: string) => {
    const aerodrome = useAppStore.getState().aerodromes.find(a => a.id === aerodromeId || a.code_oaci === aerodromeId);
    const docsActifs = (useAppStore.getState().kitDocuments || []).filter(d => d.etat === 'a_jour' && d.domaines.includes('SGS'));
    try {
      const result = await inspecteurVirtuel.generateSGSEvaluation({
        aerodromeType: aerodrome?.type || 'national',
        maturiteInitiale: aerodrome?.maturite_sgs,
        composanteId: composanteId as 1 | 2 | 3 | 4 | 5,
        elementId,
        elementLabel: elementId,
        documentsActifs: docsActifs,
      });
      return result;
    } catch (err) {
      console.error('[SurveillanceChecklistStandard] Erreur génération SGS IA:', err);
      return null;
    }
  }, [aerodromeId]);

  const computeSurveillanceScore = useCallback((): number => {
    const { sa, ns, total, progression } = stats;
    if (total === 0 || progression === 0) return 70;
    // Garde anti-NaN : sans SA/NS évalué (ex. vue déléguée sans item évalué),
    // la conformité vaut 0 au lieu de 0/0.
    const tauxConformite = sa + ns > 0 ? Math.round((sa / (sa + ns)) * 100) : 0;
    return Math.round(tauxConformite * 0.7 + progression * 0.3);
  }, [stats]);

  const onSignatureSave = async (signatureUrl: string) => {
    setSignatureDialogOpen(false);

    const scoreGlobal = computeSurveillanceScore();
    const store = useAppStore.getState();

    // L'évaluation SGS (si faite ici) est d'abord persistée sur la surveillance,
    // puis la signature marquée SGS déclenche le report maturité → aérodrome
    // DANS l'action centrale (source unique, vrai id, recalcul C1 via bus).
    if (sgsEvaluation) {
      await store.updateSurveillance(surveillanceId, { sgs_evaluation_prepa: sgsEvaluation as never });
    }

    // Persiste la hiérarchie AVANT la signature : la décision d'avancement
    // (étape écarts sans objet ou non) lit les résultats de la checklist.
    // L'autosave 2 s ne garantit pas que le dernier clic soit déjà écrit.
    onSave?.(domaines);

    // Action centrale du store : fusion des signatures, avancement des
    // délégations du signataire, décision d'avancement du statut selon portée.
    const resSignature = await store.signerChecklistSurveillance(surveillanceId, {
      signataire_id: user?.id || '',
      signataire_nom: `${user?.prenom || ''} ${user?.nom || ''}`,
      signature_url: signatureUrl,
      score_global: scoreGlobal,
      checklist: 'standard',
      ...(sgsEvaluation ? { marque_sgs: true as const } : {}),
    });
    if (!resSignature.ok) {
      addNotification({
        user_id: user?.id || '',
        type: 'danger',
        title: 'Signature refusée',
        message: resSignature.raison || 'La signature de la checklist standard a échoué.',
        canal: 'in_app',
      });
      return;
    }
    setIsSigned(true);

    if (sgsEvaluation && aerodromeId) {
      addNotification({
        user_id: user?.id || '',
        type: 'success',
        title: 'Maturité SGS mise à jour',
        message: `Niveau appliqué à l'aérodrome et profil de risque recalculé.`,
        canal: 'in_app',
      });
    }
    if (aerodromeId) {
      await store.recalculerProfilRisque(aerodromeId);
    }

    // Sauvegarder la structure comme template pour l'apprentissage IA
    try {
      const { updateAerodrome } = useAppStore.getState();
      const stripResults = (items: ChecklistItem[]) =>
        items.map(i => ({ ...i, resultat: undefined, observation: undefined, fichiers: undefined, observation_stylus_data: undefined, mode_saisie_obs: undefined, prefilled: false }));
      const template = domaines.map(d => ({
        ...d,
        items: stripResults(d.items || []),
        sousDomaines: (d.sousDomaines || []).map(sd => ({
          ...sd,
          items: stripResults(sd.items || []),
          sousSousDomaines: (sd.sousSousDomaines || []).map(ssd => ({ ...ssd, items: stripResults(ssd.items || []) })),
        })),
      }));
      await updateAerodrome(aerodromeId, { checklist_template: template as any });
    } catch { /* silencieux */ }

    onComplete?.();
  };

  const handleSignChecklist = () => {
    if (progressionSignature < 100) {
      const manquants = perimetreSignature
        ? `${perimetreSignature.total - perimetreSignature.done} point(s) de vérification de votre domaine ${perimetreSignature.domaine} restent à renseigner`
        : `${100 - stats.progression}% des points de vérification non renseignés`;
      addNotification({ user_id: user?.id || '', type: 'warning', title: 'Checklist incomplète', message: manquants, canal: 'in_app' });
      return;
    }
    setSignatureDialogOpen(true);
  };



  // Droit d'édition : dès qu'une équipe est désignée (chef_id + membres), seuls
  // le chef et les membres éditent — les autres inspecteurs (admin inclus) sont
  // en lecture seule. Si aucune équipe n'est désignée, chacun peut éditer.
  const canEditChecklist = canEditSurveillanceContent(surveillance.chef_id, surveillance.equipe_ids || [], user?.id);
  const actualReadOnly = readOnly || isSigned || standardComplete || !canEditChecklist;
  // structureReadOnly active dès que la surveillance n'est plus en préparation (statut !== 'planifiee')
  // → la structure de la checklist est figée, seuls les résultats/observations restent modifiables
  const structureReadOnly = actualReadOnly || (!!surveillance.statut && surveillance.statut !== 'planifiee');

  if (isGenerating) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="text-center space-y-4">
          <div className="w-12 h-12 border-4 border-brand/30 border-t-brand rounded-full animate-spin mx-auto" />
          <p className="text-sm text-muted-foreground animate-pulse">Génération de la checklist par AERORISQ...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6" data-role={userRole} data-module="checklist-standard">
      {/* En-tête moderne de surveillance (harmonisé PAC / Suivi / SGS) */}
      <ChecklistSurveillanceHeader
        sousTitre="Vérification terrain des points de conformité"
        aerodromeNom={`${surveillance.aerodrome?.code_oaci || ''}${surveillance.aerodrome?.code_oaci ? ' — ' : ''}${surveillance.aerodrome?.nom || ''}`}
        dateVerification={formatDateCourte(surveillance.date_debut) || new Date().toLocaleDateString('fr-FR')}
        dateSurveillance={surveillance.date_debut}
        typeSurveillance={surveillance.type}
        codeSurveillance={surveillance.aerodrome?.code_oaci}
        equipe={<EquipeNoms equipeIds={getSurveillanceEquipeIds(surveillance, plannings)} chefId={surveillance.chef_id} />}
      >
        <div>
          <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wide mb-2 flex items-center gap-2"><Target className="w-3 h-3" /> Domaines à inspecter (portée)</p>
          <div className="flex flex-wrap gap-2">
            {(() => {
              // Dédupliqués par nom (fusions template/IA) : la portée ne répète jamais.
              const vus = new Set<string>();
              const uniques = domaines.filter(d => {
                const cle = (d.nom || d.id || '').toUpperCase();
                if (!cle || vus.has(cle)) return false;
                vus.add(cle);
                return true;
              });
              return uniques.map(d => (
                <span key={d.id ?? d.nom} className="inline-flex items-center px-2.5 py-1 rounded-md text-xs font-medium bg-muted text-foreground border border-border">{d.nom}</span>
              ));
            })()}
          </div>
        </div>
        {exemptionsActives.length > 0 && (
          <ExemptionsActivesBanner exemptions={exemptionsActives} />
        )}
      </ChecklistSurveillanceHeader>

      {/* Bandeau compact collant : statistiques temps réel + actions */}
      <div className="sticky top-[92px] z-30">
        <Card size="sm" className="shadow-sm" contentClassName="ck-stats-body">
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="ck-stat-total">Total <strong>{stats.total}</strong></span>
                <span className="ck-stat-pill success">SA : {stats.sa}</span>
                <span className="ck-stat-pill danger">NS : {stats.ns}</span>
                <span className="ck-stat-pill warning">NV : {stats.nv}</span>
                <span className="ck-stat-pill neutral">NA : {stats.na}</span>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="ck-save-state">
                  <span className="dot" aria-hidden="true" />
                  {lastSaved ? `Sauvegardé à ${lastSaved.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}` : 'Enregistrement automatique'}
                </span>
                {!actualReadOnly && mesDelegations.length > 0 && (
                  <SignalementChef
                    surveillanceId={surveillanceId}
                    domaine={mesDelegations.map((d) => d.domaine).join(' + ')}
                    itemsNs={signalementItemsNs}
                    compact
                  />
                )}
                {!actualReadOnly && !maintien?.actif && <BatchValidationButton itemsSA={stats.itemsSA} onValidateAll={handleBatchValidate} tempsEstime={Math.round(stats.itemsSA.length * 0.5)} />}
                <button type="button" onClick={handleExportPDF} disabled={exportingPdf || domaines.length === 0}
                  className="btn btn-sm btn-secondary gap-1.5 disabled:opacity-50" title="Exporter en PDF">
                  {exportingPdf ? <span className="w-3 h-3 border-2 border-current border-t-transparent rounded-full animate-spin" /> : <FileDown className="w-3.5 h-3.5" />}
                  PDF
                </button>
                <button type="button" onClick={handleExportDOCX} disabled={exportingDocx || domaines.length === 0}
                  className="btn btn-sm btn-secondary gap-1.5 disabled:opacity-50" title="Exporter en Word">
                  {exportingDocx ? <span className="w-3 h-3 border-2 border-current border-t-transparent rounded-full animate-spin" /> : <FileSpreadsheet className="w-3.5 h-3.5" />}
                  Word
                </button>
                {!actualReadOnly && (
                  <button type="button" onClick={() => onSave?.(domaines)} className="btn btn-sm btn-primary gap-2">
                    <Save className="w-4 h-4" /> Sauvegarder
                  </button>
                )}
              </div>
            </div>
            <div className="ck-stats-bars">
              <div className="ck-progress-line">
                <span className="ck-progress-label">Conformité</span>
                <div className="progress h-1.5 flex-1">
                  <div className={`progress-bar ${getProgressBarColor(stats.tauxConformiteReel)} progress-fill`} style={{ '--pf': stats.tauxConformiteReel } as React.CSSProperties} />
                </div>
                <strong>{stats.tauxConformiteReel}%</strong>
                <span className="ck-progress-detail">SA / (SA + NS + NV)</span>
              </div>
              <div className="ck-progress-line">
                <span className="ck-progress-label">Progression</span>
                <div className="progress h-1.5 flex-1">
                  <div className={`progress-bar ${getProgressBarColor(stats.progression)} progress-fill`} style={{ '--pf': stats.progression } as React.CSSProperties} />
                </div>
                <strong>{stats.progression}%</strong>
                <span className="ck-progress-detail">{stats.total - stats.nv} / {stats.total} item(s) renseigné(s)</span>
              </div>
            </div>
          </div>
        </Card>
      </div>

      {/* Bouton Évaluation SGS (PAOE) — visible dès que le SGS est applicable à la surveillance */}
      {(surveillanceStoreStandard?.portee || []).some(p => p.toUpperCase() === 'SGS') && sgsApplicable && !actualReadOnly && (
        <Card variant="role">
            <div className="flex items-center justify-between flex-wrap gap-3">
              <div className="flex items-center gap-3">
                <AerorisqMark className="w-6 h-6 text-brand" />
                <div>
                  <p className="font-semibold text-sm">Évaluation de la maturité SGS</p>
                  <p className="text-xs text-muted-foreground">
                    {sgsEvaluation
                      ? `Évaluation enregistrée: ${sgsEvaluation.scoreGlobal}%`
                      : previousEvaluation
                        ? `Évaluation précédente: ${previousEvaluation.scoreGlobal}% — Pré-remplie avec suggestions`
                        : ciblageSgs.sgsApplicable
                          ? `PAOE ciblé : ${ciblageSgs.elementsCibles.length} élément(s) — priorité ${ciblageSgs.niveauPriorite}`
                          : 'Évaluez les 5 composantes du SGS avec le modèle PAOE (OACI Annexe 19)'}
                  </p>
                  {previousEvaluation && riskTrend !== 'stable' && (
                    <p className={`text-[11px] font-medium mt-0.5 ${riskTrend === 'improving' ? 'text-success' : 'text-danger'}`}>
                      {riskTrend === 'improving' ? '↑ Tendance: risque en amélioration' : '↓ Tendance: risque en dégradation'}
                    </p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSgsEvaluationOpen(true)}
                className="btn btn-sm btn-primary gap-2"
              >
                <Shield className="w-4 h-4" />
                {sgsEvaluation ? 'Modifier l\'évaluation' : previousEvaluation ? 'Voir et ajuster les suggestions' : 'Évaluer le SGS'}
              </button>
            </div>
        </Card>
      )}

      {/* Maintien — revérification ciblée (pas de 4e onglet) */}
      {maintien?.actif && (
        <Card variant="level" levelColor="primary" className="mb-4">
          <div className="flex items-start gap-3">
            <div className="rounded-full bg-brand/10 p-1.5 flex-shrink-0">
              <Target className="w-4 h-4 text-brand" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold text-foreground">Surveillance de maintien — revérification ciblée</p>
              {maintien.source ? (
                <p className="text-[12px] text-foreground/80 mt-0.5">
                  {maintien.nbItems} item{maintien.nbItems > 1 ? 's' : ''} déjà conforme{maintien.nbItems > 1 ? 's' : ''} (SA)
                  {' '}repris de l&apos;inspection du{' '}
                  <span className="font-medium">{formatDateCourte(maintien.source.date)}</span>
                  {' '}({maintien.source.type}) — domaines de la portée et domaines à risque. Le SGS reste évalué séparément (PAOE).
                </p>
              ) : (
                <p className="text-[12px] text-foreground/80 mt-0.5">
                  Aucune inspection antérieure exploitable pour cet aérodrome : la checklist complète est affichée.
                </p>
              )}

              {maintien.pointsAttention.length > 0 && (
                <details className="mt-2 rounded-lg border border-warning/30 bg-warning/5 p-2">
                  <summary className="text-xs font-semibold cursor-pointer text-foreground">
                    <AlertTriangle className="w-3.5 h-3.5 inline mr-1 text-warning" />
                    Points d&apos;attention — écarts de l&apos;inspection précédente ({maintien.pointsAttention.length}), non revérifiés
                  </summary>
                  <div className="mt-1 space-y-0.5 max-h-48 overflow-y-auto">
                    {maintien.pointsAttention.slice(0, 50).map(p => (
                      <div key={p.id} className="flex items-center gap-2 rounded px-2 py-1 text-xs">
                        <span className={`badge text-[11px] flex-shrink-0 ${p.resultat === 'NS' ? 'bg-danger-soft text-danger border-danger/20' : 'bg-warning-soft text-warning border-warning/20'}`}>{p.resultat}</span>
                        <span className="font-mono font-medium flex-shrink-0">{p.reference}</span>
                        <span className="text-foreground/80 truncate flex-1" title={p.texte}>{p.texte}</span>
                        <span className="text-brand font-medium flex-shrink-0">{p.domaine}</span>
                      </div>
                    ))}
                  </div>
                </details>
              )}
            </div>
          </div>
        </Card>
      )}

      <SuggestionsBanner suggestions={suggestions} onAcceptAll={handleAcceptAllSuggestions} onIgnore={handleIgnoreSuggestions} />

      {iaPrefilledCount > 0 && (
        <Card variant="level" className="border-l-brand bg-muted/30">
            <div className="flex items-start gap-3">
              <div className="rounded-full bg-brand-soft p-1.5 flex-shrink-0"><AerorisqMark className="w-4 h-4 text-brand" /></div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-foreground flex items-center gap-1.5"><Sparkles className="w-3.5 h-3.5" /> Pré-remplissage AERORISQ actif — Kit Inspecteur</p>
                <p className="text-[12px] text-muted-foreground mt-0.5">{iaPrefilledCount} item{iaPrefilledCount > 1 ? 's' : ''} pré-rempli{iaPrefilledCount > 1 ? 's' : ''} à partir des documents réglementaires analysés. Vous restez maître de chaque évaluation — acceptez, corrigez ou ignorez les propositions.</p>
              </div>
              <span className="badge muted text-[12px] flex-shrink-0">Suggestions AERORISQ</span>
            </div>
        </Card>
      )}

      {/* Panneau apprentissage IA */}
      <ChecklistLearningPanel aerodromeId={aerodromeId} />

      {/* Statistiques temps réel modernisées (déplacées dans le bandeau collant ci-dessus) */}

      {/* Second regard AERORISQ : évalués / restants + points à revoir */}
      {(vigilance.problemes.length > 0 || vigilance.restants.length > 0) && (
        <Card className="overflow-hidden">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <details className="rounded-lg border border-warning/30 bg-warning/5 p-2">
              <summary className="text-xs font-semibold cursor-pointer">
                ⚠ Restants à renseigner ({vigilance.restants.length}) — cliquer pour aller à l’item
              </summary>
              <div className="mt-1 space-y-0.5 max-h-56 overflow-y-auto">
                {vigilance.restants.slice(0, 50).map(r => (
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
                    <span className="text-brand font-medium flex-shrink-0">{r.domaine} →</span>
                  </button>
                ))}
                {vigilance.restants.length > 50 && (
                  <p className="text-[11px] text-muted-foreground px-2">+{vigilance.restants.length - 50} autres…</p>
                )}
                {vigilance.restants.length === 0 && (
                  <p className="text-xs text-muted-foreground px-2 py-1">Aucun — tout est renseigné.</p>
                )}
              </div>
            </details>
            <details className="rounded-lg border border-brand/20 bg-brand/5 p-2">
              <summary className="text-xs font-semibold cursor-pointer">
                ✓ Points à revoir ({vigilance.problemes.length})
              </summary>
              <div className="mt-1 space-y-0.5 max-h-56 overflow-y-auto">
                {vigilance.problemes.slice(0, 20).map((p, i) => (
                  <button key={`${p.id}-${i}`} onClick={() => allerAItem(p.id)} title="Aller au point de vérification"
                    className="w-full flex items-start gap-1.5 rounded px-2 py-1 text-left text-xs hover:bg-muted/40">
                    <AlertTriangle className={`w-3 h-3 mt-0.5 flex-shrink-0 ${p.niveau === 'danger' ? 'text-danger' : p.niveau === 'warning' ? 'text-warning' : 'text-brand'}`} />
                    <span className="break-words"><strong>{p.titre}.</strong> <span className="font-mono">{p.ref}</span> — {p.texte}</span>
                  </button>
                ))}
                {vigilance.problemes.length === 0 && (
                  <p className="text-xs text-muted-foreground px-2 py-1 flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5 text-success" /> Rien à signaler — saisie saine.
                  </p>
                )}
              </div>
            </details>
          </div>
          {/* Cohérence d'ensemble : jauge d'exigence + contradictions + copier-coller */}
          {vigilance.coherence.nbEvalues > 0 && (
            <div className="mt-2 rounded-lg border border-border p-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold">Cohérence d’ensemble</span>
                <span className="text-muted-foreground">
                  {vigilance.coherence.nbEvalues} évalué(s) • {vigilance.coherence.tauxSansObservation}% sans observation
                </span>
              </div>
              {vigilance.coherence.alertes.length > 0 && (
                <div className="mt-1 space-y-0.5">
                  {vigilance.coherence.alertes.map((a, i) => (
                    <div key={i} className="flex items-start gap-1.5 rounded px-2 py-1 text-left text-xs">
                      <AlertTriangle className={`w-3 h-3 mt-0.5 flex-shrink-0 ${a.niveau === 'danger' ? 'text-danger' : a.niveau === 'warning' ? 'text-warning' : 'text-brand'}`} />
                      <span><strong>{a.titre}.</strong> {a.detail}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </Card>
      )}


      {/* Checklist SGS-style table — rendu partagé */}
      <ChecklistStandardTable
        domaines={domaines}
        onUpdateItem={updateItem}
        onUpdateDomaines={actualReadOnly ? undefined : handleUpdateDomaines}
        modeSaisie={modeSaisie}
        readOnly={actualReadOnly}
        structureReadOnly={structureReadOnly}
        onUploadPreuve={surveillanceId ? (file, itemId) => uploadPreuveFile(file, surveillanceId, itemId) : undefined}
        aerodromeId={aerodromeId}
      />

      {(isSigned || standardComplete) && !readOnly && (
        <Card className="border-2 border-success/40 bg-success/5 text-center" role="status">
          <div className="flex flex-col items-center gap-1 py-2">
            <CheckCircle2 className="h-8 w-8 text-success" />
            <p className="text-sm font-semibold text-foreground">Checklist standard signée</p>
            {(() => {
              const sig = surveillanceStoreStandard?.signatures_checklist
                ?.filter(s => (s.checklist || 'standard') === 'standard')
                .slice().reverse()[0]
              return sig ? (
                <p className="text-xs text-muted-foreground">
                  Par {sig.signataire_nom} le {new Date(sig.date_signature).toLocaleString('fr-FR')}
                </p>
              ) : null
            })()}
          </div>
        </Card>
      )}

      {/* Signature */}
      {!actualReadOnly && !isSigned && (
        <Card className={`border-2 border-dashed text-center ${progressionSignature === 100 ? 'border-success bg-success/10' : 'border-border bg-muted/20'}`}>
            <PenLine className={`h-12 w-12 mx-auto mb-4 ${progressionSignature === 100 ? 'text-success' : 'text-muted-foreground'}`} />
            <h3 className="text-lg font-medium mb-2">Signature des inspecteurs</h3>
            {progressionSignature === 100 ? (
              <>
                <p className="text-small text-muted-foreground mb-4">
                  ✅ {perimetreSignature
                    ? `Votre périmètre délégué ${perimetreSignature.domaine} est complet (${perimetreSignature.done}/${perimetreSignature.total} points de vérification)`
                    : `Tous les points de vérification sont renseignés (${stats.progression}%)`}
                </p>
                <button type="button" onClick={handleSignChecklist} className="btn btn-sm btn-primary gap-2">Signer la checklist</button>
              </>
            ) : perimetreSignature ? (
              <p className="text-small text-muted-foreground">
                ⏳ Votre périmètre délégué {perimetreSignature.domaine} : {perimetreSignature.done}/{perimetreSignature.total} items renseignés ({progressionSignature}%)
                {' — '}les autres domaines restent à la charge du chef d'équipe.
              </p>
            ) : (
              <p className="text-small text-muted-foreground">⏳ Progression: {stats.progression}% - {stats.nv} item(s) non vérifiés</p>
            )}
        </Card>
      )}

      {/* Modal évaluation SGS */}
      <SGSEvaluationModal
        isOpen={sgsEvaluationOpen}
        onClose={() => setSgsEvaluationOpen(false)}
        aerodromeId={aerodromeId}
        surveillanceId={surveillanceId}
        aerodromeNom={surveillance.aerodrome?.nom}
        surveillanceType={surveillance.type}
        surveillanceDate={surveillance.date_debut}
        equipeCount={getSurveillanceEquipeIds(surveillance, plannings).length}
        inspecteurId={user?.id || ''}
        inspecteurNom={`${user?.prenom || ''} ${user?.nom || ''}`}
        onSave={handleSaveSGSEvaluation}
        existingEvaluation={sgsEvaluation}
        previousEvaluation={previousEvaluation}
        riskTrend={riskTrend}
        onGenerateByIA={handleGenerateSGSByIA}
        sgsTemplate={sgsTemplate as any}
        readOnly={actualReadOnly}
        structureReadOnly={structureReadOnly}
      />

      {signatureDialogOpen && typeof window !== 'undefined' && createPortal(
        <div className="modal-overlay" onClick={() => setSignatureDialogOpen(false)}>
          <div role="dialog" aria-modal="true" aria-label="Fenêtre de dialogue" className="modal-content max-w-2xl" onClick={e => e.stopPropagation()}>
            <div className="border-t-4 border-t-brand rounded-2xl overflow-hidden">
              <div className="modal-header bg-gradient-to-r from-brand/10 to-transparent">
                <div className="modal-title">Signature de la checklist</div>
                <button className="modal-close" onClick={() => setSignatureDialogOpen(false)}><X className="w-4 h-4" /></button>
              </div>
              <div className="modal-body">
                <SignaturePadWithColor onSave={onSignatureSave} onCancel={() => setSignatureDialogOpen(false)}
                  signataireNom={`${user?.prenom || ''} ${user?.nom || ''}`} />
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}

export default SurveillanceChecklistStandard;
