// app/surveillance/[id]/checklist/page.tsx
'use client';

import React, { useState, useEffect } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { useAppStore, useDecisionChecklist } from '@/lib/store';
import { getSurveillanceEquipeIds } from '@/lib/surveillanceTeam';
import { SurveillanceChecklistStandard } from '@/components/modules/surveillance';
import { SurveillanceChecklistSuiviEcarts } from '@/components/modules/surveillance';
import { SurveillanceChecklistPAC } from '@/components/modules/surveillance';
import { SGSEvaluationContent } from '@/components/modules/surveillance/SGSEvaluation';
import type { DomaineChecklist, EvaluationSGS, ModeSaisie } from '@/types/checklist';
import type { TypeChecklist } from '@/lib/domaines';
import { qualiteCompte, estItemTermine } from '@/lib/domaines';
import { ArrowLeft, Wifi, WifiOff, ClipboardList, AlertTriangle, CheckCircle2, LayoutGrid, FileText, Shield, Users, Keyboard, PenLine, Type } from 'lucide-react';
import { buildSGSTemplateFromMaster } from '@/lib/services/checklistParser';
import { assurerReferencesUniques } from '@/lib/checklistNumerotation';
import { calculerCiblageSgs, codeSgsPourMission } from '@/lib/sgs/ciblage';
import { useSeuilsSgs } from '@/lib/sgs/useSeuilsSgs';
import { isSGSApplicable } from '@/lib/risque';
import { canEditSurveillanceContent } from '@/lib/config';
import { accesExpertSurveillanceAutorise } from '@/lib/certification/perimetreExpertTemporaire';
import { getSgsMaturiteLabel } from '@/lib/utils';
import {
  checklistsUtilisees,
  estChecklistSignee,
  LIBELLES_CHECKLISTS_SIGNATURE,
  signaturesChecklist,
  type ChecklistSignatureKind,
  type ContexteSignaturesChecklist,
} from '@/lib/workflow/signaturesChecklists';
import {
  deciderChecklistsSurveillance,
  resoudreVueChecklist,
  typesChecklistImposesParMission,
} from '@/lib/workflow/decisionChecklists';

type ChecklistKind = 'standard' | 'suivi' | 'pac';

// Statuts pour lesquels la (les) checklist(s) ont été signées : la sous-navigation
// n'a plus lieu d'être (consultation en lecture seule).
const STATUTS_CHECKLISTS_SIGNEES = [
  'checklist_signee', 'ecarts_signes', 'rapport_signe',
  'lettre_signee', 'transmise', 'archivee',
];

// Composant pour la version MIXTE (checklists pertinentes dans des onglets)
function ChecklistMixte({
  surveillanceId,
  aerodromeId,
  onSave,
  onSaveSuivi,
  onSavePAC,
  onComplete,
  userRole,
  initialTab,
  readOnly,
  modeSaisie = 'clavier',
  types,
}: {
  surveillanceId: string;
  aerodromeId: string;
  onSave?: (domaines: DomaineChecklist[]) => void;
  onSaveSuivi?: (data: { items: any[]; observations_generales?: string }) => void;
  onSavePAC?: (data: any) => void;
  onComplete: () => void;
  userRole: string;
  initialTab?: 'standard' | 'suivi' | 'pac';
  readOnly?: boolean;
  /** Mode de saisie des observations — transmis aux 3 onglets. */
  modeSaisie?: ModeSaisie;
  /** Checklists pertinentes pour cette surveillance (recommandation du moteur).
   *  Absent = les trois (repli). */
  types?: TypeChecklist[];
}) {
  const [activeTab, setActiveTab] = useState<ChecklistKind>(initialTab || 'standard');
  const surveillances = useAppStore(s => s.surveillances);
  const aerodromes = useAppStore(s => s.aerodromes);
  const ecartsStore = useAppStore(s => s.ecarts);
  const utilisateursStore = useAppStore(s => s.utilisateurs);
  const inspecteursStore = useAppStore(s => s.inspecteurs);
  const delegationsStore = useAppStore(s => s.delegations);
  const addNotification = useAppStore(s => s.addNotification);
  const surveillance = surveillances.find(s => s.id === surveillanceId);
  const aerodrome = aerodromes.find(a => a.id === aerodromeId);

  const contexteChecklists = React.useMemo<ContexteSignaturesChecklist>(() => ({
    utilisateurs: utilisateursStore,
    inspecteurs: inspecteursStore,
    ecarts: ecartsStore,
    delegations: delegationsStore,
  }), [utilisateursStore, inspecteursStore, ecartsStore, delegationsStore]);

  const ongletSigne = (kind: ChecklistSignatureKind): boolean =>
    !!surveillance && estChecklistSignee(surveillance, kind, contexteChecklists);

  const kindVersOnglet = (kind: ChecklistSignatureKind): ChecklistKind =>
    kind === 'suivi_ecarts' ? 'suivi' : kind === 'pac' ? 'pac' : 'standard';

  const portee = surveillance?.portee || [];
  const isMixedWithSGS = portee.includes('SGS') && portee.length > 1;

  useEffect(() => {
    if (initialTab) setActiveTab(initialTab);
  }, [initialTab]);

  // Onglets affichés : uniquement les checklists pertinentes. La checklist
  // standard reste le socle ; on conserve aussi un onglet qui contient déjà
  // des données (travail en cours) pour ne jamais le rendre inaccessible.
  const onglets = React.useMemo(() => {
    const tous: { key: ChecklistKind; label: string; icon: typeof ClipboardList }[] = [
      { key: 'standard', label: 'Checklist standard', icon: ClipboardList },
      { key: 'suivi', label: 'Suivi des écarts', icon: AlertTriangle },
      { key: 'pac', label: 'Mise en œuvre PAC', icon: CheckCircle2 },
    ];
    if (!types || types.length === 0) return tous;

    const pertinents = new Set<ChecklistKind>();
    if (types.includes('standard')) pertinents.add('standard');
    if (types.includes('suivi_ecarts') || (surveillance?.checklist_suivi_ecarts?.items?.length ?? 0) > 0) {
      pertinents.add('suivi');
    }
    if (types.includes('pac') || (surveillance?.checklist_pac?.items?.length ?? 0) > 0) {
      pertinents.add('pac');
    }
    if (pertinents.size === 0) pertinents.add('standard');
    return tous.filter(t => pertinents.has(t.key));
  }, [types, surveillance?.checklist_suivi_ecarts, surveillance?.checklist_pac]);

  const ongletActif: ChecklistKind = onglets.some(t => t.key === activeTab)
    ? activeTab
    : (onglets[0]?.key ?? 'standard');

  if (!surveillance) return null;

  const checklistsSignees = STATUTS_CHECKLISTS_SIGNEES.includes(surveillance.statut);
  const afficherNav = !checklistsSignees && onglets.length > 1;

  // Après signature d'un onglet : ne quitter la page que lorsque toutes les
  // checklists utilisées sont signées. Sinon on bascule sur l'onglet suivant
  // à signer (ergonomie + évite de laisser l'inspecteur bloqué).
  const handleEnfantComplete = (kind: ChecklistSignatureKind) => {
    const st = useAppStore.getState();
    const fresh = st.surveillances.find(s => s.id === surveillanceId);
    if (!fresh) return;
    const ctx: ContexteSignaturesChecklist = {
      utilisateurs: st.utilisateurs,
      inspecteurs: st.inspecteurs,
      ecarts: st.ecarts,
      delegations: st.delegations,
    };
    const checklists = checklistsUtilisees(fresh, st.ecarts);
    const restantes = checklists.filter(k => !estChecklistSignee(fresh, k, ctx));
    const statutAvance = ['checklist_signee', 'ecarts_signes', 'rapport_signe', 'lettre_signee', 'transmise', 'archivee']
      .includes(fresh.statut);

    if (restantes.length === 0 && statutAvance) {
      onComplete?.();
      return;
    }

    const couranteComplete = estChecklistSignee(fresh, kind, ctx);
    const prochaine = restantes.find(k => kindVersOnglet(k) !== kindVersOnglet(kind)) || restantes[0];
    if (prochaine && couranteComplete) {
      setActiveTab(kindVersOnglet(prochaine));
    }

    const signature = signaturesChecklist(fresh, kind).slice().reverse()[0];
    if (restantes.length > 0) {
      const nomsRestants = restantes.map(k => `« ${LIBELLES_CHECKLISTS_SIGNATURE[k]} »`).join(', ');
      addNotification({
        user_id: st.user?.id || '',
        type: 'info',
        title: `« ${LIBELLES_CHECKLISTS_SIGNATURE[kind]} » signée${signature ? ` par ${signature.signataire_nom}` : ''}`,
        message: prochaine && couranteComplete
          ? `Il reste à signer : ${nomsRestants}. Ouverture du prochain onglet.`
          : `Checklist enregistrée. Il reste à signer : ${nomsRestants} (en attente des signataires requis).`,
        canal: 'in_app',
      });
    } else {
      addNotification({
        user_id: st.user?.id || '',
        type: 'info',
        title: `« ${LIBELLES_CHECKLISTS_SIGNATURE[kind]} » signée`,
        message: 'Toutes les checklists utilisées sont signées. En attente des autres signatures requises (SGS / délégations) pour finaliser l’étape.',
        canal: 'in_app',
      });
    }
  };

  return (
    <div className="space-y-4">
      {afficherNav && (
        <nav className="flex items-center gap-1 border-b border-border" aria-label="Checklists de la surveillance">
          {onglets.map(({ key, label, icon: Icon }) => {
            const kind: ChecklistSignatureKind = key === 'suivi' ? 'suivi_ecarts' : key
            const signee = ongletSigne(kind)
            return (
              <button
                key={key}
                type="button"
                onClick={() => setActiveTab(key)}
                aria-current={ongletActif === key ? 'page' : undefined}
                aria-label={`${label} — ${signee ? 'signée' : 'à signer'}`}
                title={signee ? 'Checklist signée' : 'Checklist à signer'}
                className={`inline-flex items-center gap-1.5 px-3 py-2 -mb-px text-xs font-medium border-b-2 transition-colors ${
                  ongletActif === key
                    ? 'border-brand text-brand'
                    : 'border-transparent text-muted-foreground hover:text-foreground hover:border-border'
                }`}
              >
                <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                {label}
                {signee ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-success" aria-hidden="true" />
                ) : (
                  <span className="w-1.5 h-1.5 rounded-full bg-warning" aria-hidden="true" />
                )}
                <span className={`badge ${signee ? 'success' : 'outline'} text-[10px] hidden sm:inline-flex`}>
                  {signee ? 'Signée' : 'À signer'}
                </span>
              </button>
            )
          })}
        </nav>
      )}

      {checklistsSignees && (
        <p className="text-[11px] text-muted-foreground flex items-center gap-1.5">
          <CheckCircle2 className="w-3.5 h-3.5" />
          Checklists signées — consultation en lecture seule
        </p>
      )}

      <div className="tab-content">
        {ongletActif === 'standard' && (
          <SurveillanceChecklistStandard
            surveillanceId={surveillanceId}
            surveillance={{
              aerodrome_id: surveillance?.aerodrome_id || '',
              aerodrome: { code_oaci: aerodrome?.code_oaci || '', nom: aerodrome?.nom || '' },
              type: surveillance.type,
              date_debut: surveillance.date_debut,
              equipe_ids: surveillance.equipe_ids || [],
              chef_id: surveillance.chef_id || '',
              statut: surveillance.statut || '',
              planning_id: surveillance.planning_id || '',
            }}
            onSave={onSave}
            onComplete={() => handleEnfantComplete('standard')}
            userRole={userRole}
            readOnly={readOnly}
            excludeDomaines={isMixedWithSGS ? ['SGS'] : []}
            modeSaisie={modeSaisie}
          />
        )}
        {ongletActif === 'suivi' && (
          <SurveillanceChecklistSuiviEcarts
            surveillanceId={surveillanceId}
            aerodromeId={aerodromeId}
            onSave={onSaveSuivi}
            onComplete={() => handleEnfantComplete('suivi_ecarts')}
            userRole={userRole}
            readOnly={readOnly}
            modeSaisie={modeSaisie}
          />
        )}
        {ongletActif === 'pac' && (
          <SurveillanceChecklistPAC
            surveillanceId={surveillanceId}
            aerodromeId={aerodromeId}
            onSave={onSavePAC}
            onComplete={() => handleEnfantComplete('pac')}
            userRole={userRole}
            readOnly={readOnly}
            modeSaisie={modeSaisie}
          />
        )}
      </div>
    </div>
  );
}

export default function ChecklistPage() {
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const surveillanceId = params.id as string;
  const typeParam = searchParams.get('type'); // 'standard' | 'suivi' | 'pac' | 'mixte'

  const surveillances = useAppStore(s => s.surveillances)
  const aerodromes = useAppStore(s => s.aerodromes)
  const user = useAppStore(s => s.user)
  const ecarts = useAppStore(s => s.ecarts)
  const addNotification = useAppStore(s => s.addNotification)
  const setChecklistHierarchy = useAppStore(s => s.setChecklistHierarchy)
  const setChecklistItems = useAppStore(s => s.setChecklistItems)
  const updateSurveillance = useAppStore(s => s.updateSurveillance)
  const profilsRisque = useAppStore(s => s.profilsRisque)
  const checklistItems = useAppStore(s => s.checklistItems)
  const masterChecklistsBruts = useAppStore(s => s.masterChecklists)
  const masterChecklistsPublies = useAppStore(s => s.masterChecklistsPublies)
  const masterChecklistsPubliesCharge = useAppStore(s => s.masterChecklistsPubliesCharge)
  const masterChecklists = masterChecklistsPubliesCharge
    ? masterChecklistsPublies
    : masterChecklistsBruts
  const plannings = useAppStore(s => s.plannings)
  const ensureSurveillanceDetails = useAppStore(s => s.ensureSurveillanceDetails)

  const { determineChecklistType } = useDecisionChecklist();

  const [isOffline, setIsOffline] = useState(false);
  // Recommandation du moteur de risque (profil + écarts) pour cette
  // surveillance. Le choix final (mission, SGS, briques persistées, reco) est
  // délégué au moteur unique `lib/workflow/decisionChecklists`.
  const [recommandation, setRecommandation] = useState<{
    surveillanceId: string;
    types: TypeChecklist[];
  } | null>(null);
  const [modeSaisie, setModeSaisie] = useState<'clavier' | 'stylet' | 'mixte'>('clavier');
  // Score PAOE temps réel remonté par SGSEvaluationContent (0-100) — niveau de maturité N1-N5 de l'en-tête
  const [liveSGSScore, setLiveSGSScore] = useState<number | null>(null);

  const surveillance = surveillances.find(s => s.id === surveillanceId);
  const aerodrome = aerodromes.find(a => a.id === surveillance?.aerodrome_id);

  // Décision unique des checklists pour cette surveillance : type de mission,
  // portée SGS, briques déjà renseignées en base, écarts actifs (PAC / Suivi)
  // et recommandation du profil.
  const ecartsActifsSurveillance = React.useMemo(
    () => (ecarts || []).filter(
      e => e.aerodrome_id === surveillance?.aerodrome_id && e.statut !== 'cloture',
    ),
    [ecarts, surveillance?.aerodrome_id],
  );
  const recoSurveillance = recommandation?.surveillanceId === surveillanceId
    ? recommandation.types
    : null;
  const decisionChecklists = React.useMemo(
    () => deciderChecklistsSurveillance({
      type: surveillance?.type,
      portee: surveillance?.portee,
      recommandation: recoSurveillance,
      ecartsActifs: ecartsActifsSurveillance,
      checklistsPersistees: {
        suivi_ecarts: (surveillance?.checklist_suivi_ecarts?.items?.length ?? 0) > 0,
        pac: (surveillance?.checklist_pac?.items?.length ?? 0) > 0,
      },
    }),
    [surveillance, recoSurveillance, ecartsActifsSurveillance],
  );
  const vueChecklist = React.useMemo(
    () => resoudreVueChecklist(decisionChecklists, typeParam),
    [decisionChecklists, typeParam],
  );
  const initialTabEffectif = React.useMemo(() => {
    if (!decisionChecklists.types.includes('standard')) return vueChecklist.initialTab;
    // Délégataire (hors SGS) : il vient pour SA checklist standard, pas pour
    // l'onglet PAC dérivé du profil (souvent vide et hors de sa tâche).
    const delegs = useAppStore.getState().getDelegationsBySurveillance(surveillanceId);
    const estDelegataire = delegs.some(x => x.assigne_a === user?.id && x.domaine.toUpperCase() !== 'SGS');
    return estDelegataire ? 'standard' : vueChecklist.initialTab;
  }, [decisionChecklists.types, vueChecklist.initialTab, surveillanceId, user?.id]);

  // Template SGS résolu : Kit Inspecteur (source maîtresse) puis repli aérodrome.
  // En surveillance continue, on utilise SGS_CONTINUE (13 items historiques +
  // indicateurs PAOE ciblés) et on filtre sur les éléments à faible maturité.
  const seuilsSgs = useSeuilsSgs();
  const ciblageSgs = React.useMemo(
    () => calculerCiblageSgs(aerodrome?.maturite_sgs_detaille as any, {
      sgsApplicable: isSGSApplicable(aerodrome),
      typeAerodrome: aerodrome?.type_entite,
      seuils: seuilsSgs,
    }),
    [aerodrome, seuilsSgs],
  );
  const sgsTemplate = React.useMemo(() => {
    const code = codeSgsPourMission(surveillance?.type)
    // Surveillance continue : PAOE ciblé sur les éléments à vérifier. La
    // fusion partielle de la maturité continue conserve les éléments non
    // testés, donc filtrer ici ne fausse plus le score global.
    const elementsCibles = code === 'SGS_CONTINUE' && ciblageSgs.sgsApplicable
      ? ciblageSgs.elementsCibles
      : null
    return buildSGSTemplateFromMaster(masterChecklists, aerodrome?.sgs_checklist_template as any, {
      codePreferer: code,
      elementsCibles,
    })
  }, [masterChecklists, aerodrome?.sgs_checklist_template, surveillance?.type, ciblageSgs]);

  const STATUT_ORDER = ['planifiee', 'en_cours', 'checklist_signee', 'ecarts_signes', 'rapport_signe', 'lettre_signee', 'transmise', 'archivee'];
  // Lecture seule : statut avancé OU utilisateur hors équipe désignée (admin inclus)
  const equipeReadOnly = !canEditSurveillanceContent(surveillance?.chef_id, surveillance?.equipe_ids, user?.id);
  const checklistReadOnly = STATUT_ORDER.indexOf(surveillance?.statut ?? '') >= 2 || equipeReadOnly;
  // R2 — observateurs (stagiaires, cadres) : lecture seule sur l'évaluation
  // SGS (acte de maturité, pas de brouillon). Sur standard/suivi/PAC ils
  // peuvent saisir en brouillon (tampon auteur, reprise signataire).
  const stQualite = useAppStore.getState();
  const observateurReadOnly = qualiteCompte(stQualite.inspecteurs || [], stQualite.utilisateurs.find(u => u.id === user?.id)) === 'observateur';
  // Évaluation SGS : son verrou est SA propre signature, pas le statut global.
  // Sur une portée mixte, la checklist standard peut être signée avant l'éval
  // SGS (statut → checklist_signee) : avec l'ancien `checklistReadOnly`, l'éval
  // SGS devenait alors définitivement non saisissable → sgs_ecarts_signes_le
  // jamais posé → signature des écarts impossible (impasse de workflow).
  // On ne reverrouille qu'une fois les écarts signés (statut ≥ ecarts_signes).
  const sgsEvaluationReadOnly =
    equipeReadOnly ||
    observateurReadOnly ||
    !!surveillance?.sgs_evaluation_signee_le ||
    STATUT_ORDER.indexOf(surveillance?.statut ?? '') >= 3;

  // Sauvegarde de l'évaluation SGS dans le store surveillance
  const handleSaveSGSEvaluation = React.useCallback((evaluation: EvaluationSGS) => {
    updateSurveillance(surveillanceId, { sgs_evaluation_prepa: evaluation });
    addNotification({
      user_id: user?.id || '',
      type: 'success',
      title: 'Évaluation SGS sauvegardée',
      message: 'Les données de l\'évaluation SGS ont été enregistrées',
      canal: 'in_app',
    });
  }, [surveillanceId, updateSurveillance, addNotification, user?.id]);

  // Sauvegarde du template SGS (apprentissage IA)
  const handleSaveSGSTemplate = React.useCallback((template: Record<string, any[]>) => {
    const aerodromeId = surveillance?.aerodrome_id;
    if (!aerodromeId) return;
    const { updateAerodrome } = useAppStore.getState();
    updateAerodrome(aerodromeId, { sgs_checklist_template: template as any });
  }, [surveillance?.aerodrome_id]);

  // Signature de l'évaluation SGS — déléguée à l'action centrale du store
  const handleSignSGSEvaluation = React.useCallback(async (signatureUrl: string) => {
    const res = await useAppStore.getState().signerChecklistSurveillance(surveillanceId, {
      signataire_id: user?.id || '',
      signataire_nom: `${user?.prenom || ''} ${user?.nom || ''}`.trim(),
      signature_url: signatureUrl,
      marque_sgs: true,
    });

    addNotification({
      user_id: user?.id || '',
      type: res.avancee ? 'success' : 'warning',
      title: 'Évaluation SGS signée',
      message: res.raison
        ? `Signature enregistrée. ${res.raison}.`
        : "L'évaluation SGS a été signée avec succès",
      canal: 'in_app',
    });
  }, [surveillanceId, addNotification, user]);

  // Save full hierarchy + flat items to persisted store
  const handleSaveChecklist = React.useCallback((domaines: DomaineChecklist[]) => {
    // Les domaines non visibles pour l'utilisateur (délégués à d'autres
    // inspecteurs) sont ABSENTS de `domaines`. Les écrire seuls effaçait leur
    // travail en base : on réinjecte les domaines persistés absents de la vue.
    const store = useAppStore.getState()
    const existants = ((store.surveillances.find(s => s.id === surveillanceId)?.checklist_hierarchy || []) as DomaineChecklist[])
    const cleDomaine = (d: DomaineChecklist) => String(d.id || d.nom || '').toUpperCase()
    const fournis = new Map(domaines.map(d => [cleDomaine(d), d]))
    const fusionnes: DomaineChecklist[] = []
    const vus = new Set<string>()
    for (const d of existants) {
      const k = cleDomaine(d)
      if (vus.has(k)) continue
      fusionnes.push(fournis.get(k) ?? d)
      vus.add(k)
    }
    for (const d of domaines) {
      const k = cleDomaine(d)
      if (vus.has(k)) continue
      fusionnes.push(d)
      vus.add(k)
    }

    // Références uniques sur la hiérarchie fusionnée (vue + domaines masqués).
    const uniques = assurerReferencesUniques(fusionnes).domaines;

    // Flatten all items from hierarchy into checklistItems
    const flatItems: any[] = [];
    const walk = (d: DomaineChecklist) => {
      (d.items || []).forEach(item => flatItems.push({ ...item }));
      (d.sousDomaines || []).forEach(sd => {
        (sd.items || []).forEach(item => flatItems.push({ ...item }));
        (sd.sousSousDomaines || []).forEach(ssd =>
          (ssd.items || []).forEach(item => flatItems.push({ ...item }))
        );
      });
    };
    uniques.forEach(d => walk(d));
    // Même précaution pour la liste plate : conserver les items persistés
    // qui ne sont pas dans la vue (domaines délégués masqués).
    const itemsExistants = store.checklistItems?.[surveillanceId] || []
    const parId = new Map(flatItems.map(i => [i.id, i]))
    const itemsVus = new Set(itemsExistants.map(i => i.id))
    const fusionnesFlat = [
      ...itemsExistants.map(i => parId.get(i.id) ?? i),
      ...flatItems.filter(i => !itemsVus.has(i.id)),
    ]
    setChecklistHierarchy(surveillanceId, uniques as any);
    setChecklistItems(surveillanceId, fusionnesFlat as any);
    // Progression recalculée sur la hiérarchie FUSIONNÉE (une seule écriture).
    const items = uniques.flatMap(d => [
      ...(d.items || []),
      ...(d.sousDomaines || []).flatMap(sd => [
        ...(sd.items || []),
        ...(sd.sousSousDomaines || []).flatMap(ssd => ssd.items || []),
      ]),
    ])
    const termines = items.filter(i =>
      estItemTermine(i, store.inspecteurs || [], store.utilisateurs || [])).length
    const progression = items.length > 0 ? Math.round((termines / items.length) * 100) : 0
    updateSurveillance(surveillanceId, { checklist_hierarchy: uniques as any, progression });
  }, [surveillanceId, setChecklistHierarchy, setChecklistItems, updateSurveillance]);

  // Sauvegarde dédiée « suivi des écarts » — ne touche PAS checklist_hierarchy
  // (la forme { items, observations_generales } n'est pas une hiérarchie de checklist)
  const handleSaveSuivi = React.useCallback(async (data: { items: any[]; observations_generales?: string }) => {
    await updateSurveillance(surveillanceId, { checklist_suivi_ecarts: data });
  }, [surveillanceId, updateSurveillance]);

  // Sauvegarde dédiée « mise en œuvre PAC » — idem, stockage séparé de la hiérarchie.
  // Retourne la promesse : les composants l'attendent avant de signer.
  const handleSavePAC = React.useCallback(async (data: any) => {
    await updateSurveillance(surveillanceId, { checklist_pac: data });
  }, [surveillanceId, updateSurveillance]);

  // Composant affiché : décision du moteur unique + accès URL explicite.
  // Maintien / audit complet : le module mixte est la seule porte d'entrée
  // (standard + suivi des écarts + PAC).
  const getComponentByType = () => {
    const mode = vueChecklist.mode;
    const typesChecklists = decisionChecklists.types;

    if (mode === 'aucune') {
      return {
        component: (
          <div className="card p-8 text-center space-y-3">
            <ClipboardList className="w-10 h-10 mx-auto text-muted-foreground" aria-hidden="true" />
            <h2 className="text-lg font-semibold text-foreground">Aucune checklist à réaliser</h2>
            <p className="text-sm text-muted-foreground max-w-xl mx-auto">
              Il n’y a actuellement aucun écart ouvert ni aucune action corrective (PAC) active à suivre pour cette surveillance.
              Les checklists « Suivi des écarts » et « Mise en œuvre PAC » ne sont pas activées.
            </p>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => router.push(`/surveillance/${surveillanceId}`)}
            >
              Retour à la surveillance
            </button>
          </div>
        ),
        title: 'Checklist sans objet',
        icon: ClipboardList,
      };
    }

    if (mode === 'mixte') {
      return {
        component: (
          <ChecklistMixte
            surveillanceId={surveillanceId}
            aerodromeId={surveillance?.aerodrome_id || ''}
            initialTab={initialTabEffectif}
            readOnly={checklistReadOnly}
            modeSaisie={modeSaisie}
            types={typesChecklists}
            onSave={handleSaveChecklist}
            onSaveSuivi={handleSaveSuivi}
            onSavePAC={handleSavePAC}
            onComplete={() => {
              addNotification({
                user_id: user?.id || '',
                type: 'success',
                title: 'Checklist complétée',
                message: 'Toutes les checklists ont été complétées avec succès',
                canal: 'in_app',
              });
              router.push(`/surveillance/${surveillanceId}`);
            }}
            userRole={user?.role || 'inspector'}
          />
        ),
        title: 'Checklist mixte',
        icon: LayoutGrid,
      };
    }

    if (mode === 'suivi') {
      return {
        component: (
          <SurveillanceChecklistSuiviEcarts
            surveillanceId={surveillanceId}
            aerodromeId={surveillance?.aerodrome_id || ''}
            onSave={handleSaveSuivi}
            onComplete={() => {
              router.push(`/surveillance/${surveillanceId}`);
            }}
            readOnly={checklistReadOnly}
            userRole={user?.role || 'inspector'}
            modeSaisie={modeSaisie}
          />
        ),
        title: 'Suivi des écarts',
        icon: AlertTriangle,
      };
    }

    if (mode === 'pac') {
      return {
        component: (
          <SurveillanceChecklistPAC
            surveillanceId={surveillanceId}
            aerodromeId={surveillance?.aerodrome_id || ''}
            onSave={handleSavePAC}
            onComplete={() => {
              router.push(`/surveillance/${surveillanceId}`);
            }}
            readOnly={checklistReadOnly}
            userRole={user?.role || 'inspector'}
            modeSaisie={modeSaisie}
          />
        ),
        title: 'Mise en œuvre PAC',
        icon: CheckCircle2,
      };
    }

    if (mode === 'sgs') {
      const sgsStatut = surveillance?.statut || '';
      const sgsStructureReadOnly = !!sgsStatut && sgsStatut !== 'planifiee';
      return {
        component: (
          <SGSEvaluationContent
            aerodromeId={aerodrome?.id || surveillance?.aerodrome_id || ''}
            surveillanceId={surveillanceId}
            aerodromeNom={aerodrome?.nom}
            surveillanceType={surveillance?.type}
            surveillanceDate={surveillance?.date_debut}
            equipeCount={surveillance?.equipe_ids?.length}
            inspecteurId={user?.id || ''}
            inspecteurNom={`${user?.prenom || ''} ${user?.nom || ''}`.trim()}
            existingEvaluation={(surveillance?.sgs_evaluation_prepa as EvaluationSGS) ?? null}
            onSave={handleSaveSGSEvaluation}
            onSigner={handleSignSGSEvaluation}
            onSaveSGSTemplate={handleSaveSGSTemplate}
            sgsTemplate={sgsTemplate as any}
            readOnly={sgsEvaluationReadOnly}
            structureReadOnly={sgsStructureReadOnly || observateurReadOnly}
            onComplete={() => {
              const portee = surveillance?.portee || [];
              const isMixed = portee.includes('SGS') && !(portee.length === 1 && portee[0] === 'SGS');
              if (isMixed) {
                const surv = useAppStore.getState().surveillances.find(s => s.id === surveillanceId);
                const stdSigned = !!surv && signaturesChecklist(surv, 'standard').length > 0;
                if (!stdSigned) {
                  router.push(`/surveillance/${surveillanceId}/checklist?type=standard`);
                  return;
                }
                if (surv?.['sgs_ecarts_signes_le' as keyof typeof surv]) {
                  router.push(`/surveillance/${surveillanceId}`);
                  return;
                }
                router.push(`/surveillance/${surveillanceId}/ecarts/sgs`);
                return;
              }
              router.push(`/surveillance/${surveillanceId}`);
            }}
            isSigned={!!surveillance?.sgs_evaluation_signee_le}
            onScoreChange={setLiveSGSScore}
            onBack={() => router.push(`/surveillance/${surveillanceId}`)}
          />
        ),
        title: 'Évaluation SGS',
        icon: Shield,
      };
    }

    const portee = surveillance?.portee || [];
    const isMixedWithSGS = portee.includes('SGS') && !(portee.length === 1 && portee[0] === 'SGS');
    return {
      component: (
        <SurveillanceChecklistStandard
          surveillanceId={surveillanceId}
          surveillance={{
            aerodrome_id: surveillance?.aerodrome_id || '',
            aerodrome: { code_oaci: aerodrome?.code_oaci || '', nom: aerodrome?.nom || '' },
            type: surveillance?.type || 'programmee',
            date_debut: surveillance?.date_debut || '',
            equipe_ids: surveillance?.equipe_ids || [],
            chef_id: surveillance?.chef_id || '',
            planning_id: surveillance?.planning_id || '',
          }}
          onSave={handleSaveChecklist}
          onComplete={() => {
            const aSGS = portee.includes('SGS') && !(portee.length === 1 && portee[0] === 'SGS');
            if (aSGS) {
              const surv = useAppStore.getState().surveillances.find(s => s.id === surveillanceId);
              if (!surv?.sgs_evaluation_signee_le) {
                router.push(`/surveillance/${surveillanceId}/checklist?type=sgs`);
                return;
              }
              if (surv?.['sgs_ecarts_signes_le' as keyof typeof surv]) {
                router.push(`/surveillance/${surveillanceId}`);
                return;
              }
              router.push(`/surveillance/${surveillanceId}/ecarts/sgs`);
              return;
            }
            router.push(`/surveillance/${surveillanceId}`);
          }}
          userRole={user?.role || 'inspector'}
          readOnly={checklistReadOnly}
          excludeDomaines={isMixedWithSGS ? ['SGS'] : []}
          modeSaisie={modeSaisie}
        />
      ),
      title: 'Checklist standard',
      icon: ClipboardList,
    };
  };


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

  // ── data-role sur body pour les variables CSS de rôle (btn-primary, bg-brand…) ──
  useEffect(() => {
    if (user?.role) {
      document.body.setAttribute('data-role', user.role);
      return () => { document.body.removeAttribute('data-role'); };
    }
  }, [user?.role]);

  // Hydratation ciblée de la hiérarchie de checklist et du rapport
  useEffect(() => {
    if (surveillanceId) void ensureSurveillanceDetails(surveillanceId);
  }, [surveillanceId, ensureSurveillanceDetails]);

  // Recommandation du profil (moteur de risque) pour les missions génériques.
  // Le choix final reste centralisé dans `deciderChecklistsSurveillance`.
  useEffect(() => {
    if (!surveillance || !aerodrome) return;
    // Mission explicite ou portée SGS seule : le moteur unique tranche déjà,
    // inutile de solliciter le profil.
    if (typesChecklistImposesParMission(surveillance.type)) return;
    if ((surveillance.portee || []).length === 1 && surveillance.portee?.[0] === 'SGS') return;

    const profil = profilsRisque?.[surveillance.aerodrome_id];
    if (!profil) return;

    const ecartsActifs = ecarts?.filter(e => e.aerodrome_id === surveillance.aerodrome_id && e.statut !== 'cloture') || [];
    const typePlanning = surveillance.type || 'programmee';
    let annule = false;

    determineChecklistType(profil, ecartsActifs, typePlanning)
      .then(d => {
        if (annule || !d?.typesChecklist?.length) return;
        setRecommandation({ surveillanceId, types: d.typesChecklist });
      })
      .catch(() => { /* fallback : décision mission par défaut */ });

    return () => { annule = true; };
  }, [surveillance, aerodrome, profilsRisque, ecarts, determineChecklistType, surveillanceId]);

  // ── Stats temps réel depuis checklistItems — AVANT le guard ──
  // (les hooks doivent toujours être appelés dans le même ordre)
  const liveItems = checklistItems[surveillanceId] || [];
  const liveStats = React.useMemo(() => {
    const total = liveItems.length;
    const sa = liveItems.filter(i => i.resultat === 'SA').length;
    const ns = liveItems.filter(i => i.resultat === 'NS').length;
    const nv = liveItems.filter(i => i.resultat === 'NV' || !i.resultat).length;
    const na = liveItems.filter(i => i.resultat === 'NA').length;
    const progression = total > 0 ? Math.round(((sa + ns + na) / total) * 100) : 0;
    return { total, sa, ns, nv, na, progression };
  }, [liveItems]);

  // ── Profil risque & maturité SGS ───────────────────────────
  const profil = profilsRisque?.[surveillance?.aerodrome_id || ''];
  const scoreRisque = profil?.score_global;
  const niveauRisque = profil?.niveau;
  const maturiteSGS = aerodrome?.maturite_sgs;

  // Score SGS effectif (0-100) : temps réel PAOE → évaluation sauvegardée → valeur aérodrome (N1-5 converti ou %)
  const sgsScore100 = liveSGSScore
    ?? (surveillance?.sgs_evaluation_prepa as EvaluationSGS | null | undefined)?.scoreGlobal
    ?? (typeof maturiteSGS === 'number' && !isNaN(maturiteSGS) ? (maturiteSGS <= 5 ? (maturiteSGS - 1) * 25 : maturiteSGS) : null);
  const sgsNiveauLabel = sgsScore100 != null ? getSgsMaturiteLabel(sgsScore100) : null;

  const scoreColor = scoreRisque == null ? 'text-muted-foreground'
    : scoreRisque >= 80 ? 'text-success' : scoreRisque >= 60 ? 'text-warning' : 'text-danger';
  const niveauBadgeClass = niveauRisque === 'faible' ? 'bg-success/20 text-success border-success'
    : niveauRisque === 'moyen' ? 'bg-warning/20 text-warning border-warning'
    : niveauRisque === 'eleve' ? 'bg-warning-soft text-warning border-warning/20'
    : 'bg-danger/20 text-danger border-danger';

  if (!accesExpertSurveillanceAutorise(user, surveillanceId)) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center p-6">
        <div className="text-center max-w-md">
          <AlertTriangle className="w-10 h-10 text-danger mx-auto mb-3" />
          <p className="text-lg font-medium text-foreground mb-2">Accès limité à votre mission</p>
          <p className="text-sm text-muted-foreground mb-4">Votre accès temporaire d’expert externe ne couvre que la surveillance de votre mission.</p>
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
          <p className="text-sm text-muted-foreground mb-6">La surveillance que vous cherchez n'existe pas ou a été supprimée.</p>
          <button onClick={() => router.push('/')} className="btn btn-primary">
            Retour à la liste
          </button>
        </div>
      </div>
    );
  }

  // Hiérarchie en cours de chargement (chargement initial allégé) : attendre
  // avant de monter la checklist pour ne pas l'initialiser sans les items.
  if (surveillance.checklist_hierarchy === undefined) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center" role="status" aria-live="polite">
        <div className="text-center space-y-3">
          <div className="w-10 h-10 mx-auto rounded-full border-2 border-brand border-t-transparent animate-spin" aria-hidden="true" />
          <p className="text-sm text-muted-foreground">Chargement de la checklist…</p>
        </div>
      </div>
    );
  }

  const { component: ChecklistComponent, title, icon: Icon } = getComponentByType();

  // ── Portée pour affichage conditionnel ─────────────────────
  const surveillancePortee = surveillance?.portee || [];
  const isSgsOnlyPage = surveillancePortee.length === 1 && surveillancePortee[0] === 'SGS';
  const isMixedWithSGSPage = surveillancePortee.includes('SGS') && !isSgsOnlyPage;

  return (
    <div className="min-h-screen bg-background" data-role={user?.role} data-module="checklist">
      {/* ── Header sticky premium ────────────────────────────── */}
      <div className="sticky top-0 z-10 bg-background/95 backdrop-blur border-b border-border">
        <div className="max-w-7xl mx-auto px-4 py-3 space-y-2">

          {/* Ligne 1 : navigation + titre + état réseau */}
          <div className="flex items-center justify-between gap-4 flex-wrap">
            <div className="flex items-center gap-3">
              <button
                onClick={() => router.push(`/surveillance/${surveillanceId}`)}
                className="btn btn-ghost p-2 shrink-0"
                aria-label="Retour à la surveillance"
                title="Retour à la surveillance"
              >
                <ArrowLeft className="w-5 h-5" aria-hidden="true" />
              </button>
              {/* Icône type */}
              <div className="w-9 h-9 rounded-xl bg-brand-soft flex items-center justify-center shrink-0">
                {Icon && <Icon className="w-4 h-4 text-brand" />}
              </div>
              <div>
                <h1 className="text-base font-bold leading-tight text-foreground">
                  <span className="text-brand">{aerodrome?.code_oaci}</span>&nbsp;— {aerodrome?.nom}
                </h1>
                <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                  <span className="badge muted badge-icon">
                    <ClipboardList className="w-2.5 h-2.5" />
                    <span className="capitalize">{surveillance.type?.replace(/_/g, ' ')}</span>
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {new Date(surveillance.date_debut).toLocaleDateString('fr-FR')}
                    {surveillance.date_fin && ` → ${new Date(surveillance.date_fin).toLocaleDateString('fr-FR')}`}
                  </span>
                  {getSurveillanceEquipeIds(surveillance, plannings).length > 0 && (
                    <span className="badge muted badge-icon">
                      <Users className="w-2.5 h-2.5" />
                      {getSurveillanceEquipeIds(surveillance, plannings).length} inspecteur{getSurveillanceEquipeIds(surveillance, plannings).length > 1 ? 's' : ''}
                    </span>
                  )}
                  <span className="badge muted badge-icon">
                    {Icon && <Icon className="w-2.5 h-2.5" />} {title}
                    {typeParam === 'mixte' && <><LayoutGrid className="w-2.5 h-2.5 ml-1" /></>}
                  </span>
                </div>
              </div>
            </div>

            {/* Bouton évaluation SGS pour portée mixte */}
            {isMixedWithSGSPage && !equipeReadOnly && (
              <button
                onClick={() => router.push(`/surveillance/${surveillanceId}/checklist?type=sgs`)}
                className="btn btn-sm btn-primary gap-1.5 shrink-0"
              >
                <Shield className="w-3.5 h-3.5" />
                Évaluation SGS
              </button>
            )}

            {/* Statut réseau + Mode de saisie */}
            <div className="flex flex-col items-end gap-1.5 shrink-0">
              {/* Wifi */}
              {isOffline ? (
                <span className="badge warning badge-icon">
                  <WifiOff className="w-3 h-3" /> Hors ligne
                </span>
              ) : (
                <span className="badge success badge-icon">
                  <Wifi className="w-3 h-3" /> En ligne
                </span>
              )}
              {/* Mode de saisie — en dessous du wifi */}
              {!checklistReadOnly && (
              <div className="flex items-center gap-1">
                {([
                  { mode: 'clavier' as const, icon: Keyboard, label: 'Clavier' },
                  { mode: 'stylet'  as const, icon: PenLine,  label: 'Stylet'  },
                  { mode: 'mixte'   as const, icon: Type,     label: 'Mixte'   },
                ]).map(({ mode, icon: Icon, label }) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setModeSaisie(mode)}
                    title={label}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium border transition-colors ${
                      modeSaisie === mode
                        ? 'bg-brand text-brand-foreground border-brand'
                        : 'bg-background text-muted-foreground border-border hover:border-brand hover:text-brand'
                    }`}
                  >
                    <Icon className="w-3 h-3" />
                    {label}
                  </button>
                ))}
              </div>
              )}
            </div>
          </div>

          {/* Ligne 2 : score risque · maturité SGS · stats temps réel */}
          <div className="flex items-center gap-2 flex-wrap">
            {/* Score de risque */}
            {scoreRisque != null && (
              <span className="badge muted badge-icon">
                <FileText className="w-3 h-3" />
                Risque&nbsp;<strong className={scoreColor}>{scoreRisque}/100</strong>
                {niveauRisque && (
                  <span className={`badge ${niveauBadgeClass} text-[11px]`}>{niveauRisque}</span>
                )}
              </span>
            )}
            {/* Maturité SGS — calculée en temps réel (score PAOE) */}
            {sgsNiveauLabel && (
              <span className="badge muted badge-icon">
                <ClipboardList className="w-3 h-3" />
                SGS&nbsp;<strong className={(sgsScore100 ?? 0) >= 80 ? 'text-success' : (sgsScore100 ?? 0) >= 40 ? 'text-warning' : 'text-danger'}>{sgsNiveauLabel}</strong>
              </span>
            )}
            {/* Séparateur + stats temps réel — masquées pour l'évaluation SGS (PAOE)
                et pour les checklists suivi/PAC (leurs items ne sont pas dans checklistItems standard). */}
            {liveStats.total > 0 && !isSgsOnlyPage && (vueChecklist.mode === 'standard' || vueChecklist.mode === 'mixte') && (
              <>
                <span className="text-border text-xs">|</span>
                <span className="badge muted text-xs">
                  <strong className="text-foreground">{liveStats.total}</strong>&nbsp;items
                </span>
                <span className="badge success">SA&nbsp;{liveStats.sa}</span>
                <span className="badge danger">NS&nbsp;{liveStats.ns}</span>
                <span className="badge warning">NV&nbsp;{liveStats.nv}</span>
                {/* Barre de progression sans inline style */}
                <div className="flex items-center gap-1.5">
                  <div className="progress w-24 h-1.5">
                    <div
                      className={`progress-bar progress-fill ${liveStats.progression >= 80 ? 'bg-success' : liveStats.progression >= 50 ? 'bg-warning' : 'bg-danger'}`}
                      style={{ '--pf': liveStats.progression } as React.CSSProperties}
                    />
                  </div>
                  <strong className="text-xs text-foreground">{liveStats.progression}%</strong>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Contenu principal - pleine largeur */}
      <div className="w-full px-2 py-4 checklist-content">
        {ChecklistComponent}
      </div>
    </div>
  );
}
