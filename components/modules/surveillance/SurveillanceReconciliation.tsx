'use client';
import { formatDateCourte } from '@/lib/utils';

import React, { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAppStore } from '@/lib/store';
import { isEcartProcessusActif } from '@/lib/processus/isEcartProcessusActif';
import { calculerDelaisEcart } from '@/lib/flux';
import { ArrowLeft, AlertTriangle, CheckCircle2, MinusCircle, FileText, MapPin, Target, Sparkles, Merge, Archive, ArrowUp, ArrowDown, X, FileSignature, ClipboardList, StickyNote, Search } from 'lucide-react'
import { registreUtils } from '@/lib/registreUtils';
import EcartsEnCoursPanel from './EcartsEnCoursPanel'
import {
  actionsCoherentesChecklists,
  decisionInitialeDepuisChecklists,
  detecterDoublons,
  niveauEffectif,
  rangNiveau,
  resultatChecklistPourEcart,
  type EvaluationPacLike,
  type SuiviEcartLike,
} from '@/lib/ecarts/analyseEcarts'
import {
  ORDRE_MATURITE,
  LIBELLES_MATURITE_ECART,
  estEcartSgs,
  evaluationSgsEcart,
  maturiteEcart,
  rangMaturite,
} from '@/lib/ecarts/niveauEcart'
import type { PAOELevel } from '@/types/checklist'

const ACTION_OPTIONS: { value: string; label: string; icon: React.ElementType; color: string }[] = [
  { value: 'inchangé', label: 'Inchangé', icon: MinusCircle, color: 'text-muted-foreground' },
  { value: 'aggravé', label: 'Aggravé', icon: ArrowUp, color: 'text-danger' },
  { value: 'amélioré', label: 'Amélioré', icon: ArrowDown, color: 'text-success' },
  { value: 'résolu', label: 'Résolu (clôturer)', icon: CheckCircle2, color: 'text-success' },
  { value: 'obsolète', label: 'Obsolète', icon: Archive, color: 'text-neutral' },
  { value: 'fusionné', label: 'Fusionné', icon: Merge, color: 'text-brand' },
];

function getNiveauLabel(niveau: string): string {
  switch (niveau) {
    case 'critique': return 'Critique';
    case 'eleve': return 'Élevé';
    case 'moyen': return 'Moyen';
    case 'faible': return 'Faible';
    case 'tres_faible': return 'Très faible';
    default: return niveau;
  }
}

interface ReconciliationProps {
  surveillanceId: string;
  onBack?: () => void;
}

interface EcartAction {
  ecartId: string;
  action: string;
  nouveauNiveau?: string;
  fusionneVersId?: string;
  justification?: string;
}

export default function SurveillanceReconciliation({ surveillanceId, onBack }: ReconciliationProps) {
  const router = useRouter();
  const surveillances = useAppStore(s => s.surveillances);
  const aerodromes = useAppStore(s => s.aerodromes);
  const user = useAppStore(s => s.user);
  const ecarts = useAppStore(s => s.ecarts);
  const getItemsNSNVFromHierarchy = useAppStore(s => s.getItemsNSNVFromHierarchy);
  const updateSurveillance = useAppStore(s => s.updateSurveillance);
  const updateEcart = useAppStore(s => s.updateEcart);
  const addEcart = useAppStore(s => s.addEcart);
  const addNotification = useAppStore(s => s.addNotification);
  const addHistoriqueEntry = useAppStore(s => s.addHistoriqueEntry);
  const addRegistreEntry = useAppStore(s => s.addRegistreEntry);
  const registreEntries = useAppStore(s => s.registreEntries);
  const updatePlanning = useAppStore(s => s.updatePlanning);
  const certifications = useAppStore(s => s.certifications);
  const homologations = useAppStore(s => s.homologations);

  const surveillance = surveillances.find(s => s.id === surveillanceId);
  const aerodrome = aerodromes.find(a => a.id === surveillance?.aerodrome_id);
  const aerodromeId = surveillance?.aerodrome_id;

  // Tous les écarts de l'aérodrome (toutes sources confondues)
  // Exclut ceux issus de certification/homologation non terminée
  const aerodromeEcarts = useMemo(() => {
    if (!aerodromeId) return [];
    return ecarts
      .filter(e => e.aerodrome_id === aerodromeId)
      .filter(e => !isEcartProcessusActif(e.surveillance_id, aerodromeId, certifications, homologations))
      .sort((a, b) => new Date(b.created_at || '').getTime() - new Date(a.created_at || '').getTime());
  }, [ecarts, aerodromeId, certifications, homologations]);

  // Résultats NS/NV des checklists standard + SGS
  const itemsNSNV = useMemo(() => {
    const raw = getItemsNSNVFromHierarchy(surveillanceId) as any[];
    return raw.map(item => ({
      id: item.id,
      numero: item.numero || item.reference_ras14 || item.categorie || item.id,
      reference_reglementaire: item.reference_ras14 || '',
      description: item.description || '',
      domaine: item.domaine || '',
      sousDomaine: item.sousDomaine || '',
      resultat: item.resultat as 'NS' | 'NV',
      observation: item.observation || '',
    }));
  }, [surveillanceId, getItemsNSNVFromHierarchy]);

  // Évaluations saisies dans la checklist « suivi des écarts » (source des
  // propositions d'évolution des écarts antérieurs).
  const suiviEcarts = useMemo<SuiviEcartLike[]>(() => {
    const items = (surveillance?.checklist_suivi_ecarts as { items?: SuiviEcartLike[] } | undefined)?.items;
    return Array.isArray(items) ? items : [];
  }, [surveillance?.checklist_suivi_ecarts]);

  // Évaluations de la checklist « Mise en œuvre PAC » (conclusion SA/NS +
  // suite donnée au PAC), seconde source de vérité des suites de réconciliation.
  const evaluationsPac = useMemo<Record<string, EvaluationPacLike>>(() => {
    const brut = (surveillance?.checklist_pac as { evaluations_pac?: Record<string, EvaluationPacLike> } | undefined)?.evaluations_pac;
    return brut && typeof brut === 'object' ? brut : {};
  }, [surveillance?.checklist_pac]);

  // Recoupements probables entre les constats NS/NV en cours et les écarts antérieurs.
  const doublons = useMemo(
    () => detecterDoublons(aerodromeEcarts, itemsNSNV),
    [aerodromeEcarts, itemsNSNV],
  );
  const doublonParItem = useMemo(() => {
    const map = new Map<string, (typeof doublons)[number]>();
    for (const d of doublons) if (!map.has(d.itemId)) map.set(d.itemId, d);
    return map;
  }, [doublons]);

  // Écarts liés au suivi écarts / PAC de cette surveillance
  const surveillanceEcarts = useMemo(() => {
    return aerodromeEcarts.filter(e => e.surveillance_id === surveillanceId);
  }, [aerodromeEcarts, surveillanceId]);

  // Surveillance N (la plus récente transmise du même aérodrome) à archiver
  const previousSurveillance = useMemo(() => {
    if (!aerodromeId) return null;
    return surveillances
      .filter(s => s.aerodrome_id === aerodromeId && s.id !== surveillanceId)
      .filter(s => s.statut === 'transmise')
      .sort((a, b) => new Date(b.date_fin || b.created_at).getTime() - new Date(a.date_fin || a.created_at).getTime())
      [0] || null;
  }, [surveillances, aerodromeId, surveillanceId]);

  // Actions par écart
  const [ecartActions, setEcartActions] = useState<Record<string, EcartAction>>({});
  const [nouveauxEcarts, setNouveauxEcarts] = useState<string[]>([]);
  const [ignoresNSNV, setIgnoresNSNV] = useState<string[]>([]);
  const [validated, setValidated] = useState(false);
  const [showSynthesis, setShowSynthesis] = useState(false);

  // Cohérence : la suite donnée à un écart existant est initialisée depuis les
  // résultats des checklists « Suivi des écarts » (ECART) ou « Mise en œuvre
  // PAC » (SA → amélioré/résolu, NS → inchangé/aggravé, suite PAC → cohérente).
  // Un changement de niveau n'est pré-rempli que si le risque résiduel donne une
  // cible cohérente ; sinon l'inspecteur précise le niveau lui-même.
  useEffect(() => {
    if (suiviEcarts.length === 0 && Object.keys(evaluationsPac).length === 0) return;
    setEcartActions(prev => {
      let changed = false;
      const next = { ...prev };
      for (const ecart of aerodromeEcarts) {
        if (ecart.statut === 'cloture') continue;
        if (next[ecart.id]) continue;
        const decision = decisionInitialeDepuisChecklists(ecart, suiviEcarts, evaluationsPac);
        if (!decision) continue;
        next[ecart.id] = {
          ecartId: ecart.id,
          action: decision.action,
          ...(decision.nouveauNiveau ? { nouveauNiveau: decision.nouveauNiveau } : {}),
        };
        changed = true;
      }
      return changed ? next : prev;
    });
  }, [aerodromeEcarts, suiviEcarts, evaluationsPac]);

  // Ergonomie de la liste des constats NS/NV (surveillances à plusieurs dizaines d'items)
  const [rechercheItem, setRechercheItem] = useState('');
  const [resultatItem, setResultatItem] = useState<'tous' | 'NS' | 'NV'>('tous');
  const [domaineItem, setDomaineItem] = useState<string>('tous');
  const [limiteItems, setLimiteItems] = useState(25);

  const itemsAffiches = useMemo(() => {
    const q = rechercheItem.trim().toLowerCase();
    return itemsNSNV.filter(item => {
      if (resultatItem !== 'tous' && item.resultat !== resultatItem) return false;
      if (domaineItem !== 'tous' && (item.sousDomaine || item.domaine) !== domaineItem) return false;
      if (q) {
        const haystack = `${item.numero} ${item.description} ${item.observation || ''}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [itemsNSNV, rechercheItem, resultatItem, domaineItem]);

  const domainesItems = useMemo(
    () => [...new Set(itemsNSNV.map(i => i.sousDomaine || i.domaine || '—'))].sort(),
    [itemsNSNV],
  );

  // Stats de réconciliation
  const reconciliationStats = useMemo(() => {
    const actions = Object.values(ecartActions);
    return {
      resolus: actions.filter(a => a.action === 'résolu').length,
      obsoletes: actions.filter(a => a.action === 'obsolète').length,
      agreges: actions.filter(a => a.action === 'aggravé').length,
      resumes: actions.filter(a => a.action === 'amélioré').length,
      fusionnes: actions.filter(a => a.action === 'fusionné').length,
      inchanges: actions.filter(a => a.action === 'inchangé').length,
      nouveaux: nouveauxEcarts.length,
      totalActions: actions.length,
    };
  }, [ecartActions, nouveauxEcarts]);

  const setEcartAction = (ecartId: string, action: string) => {
    setEcartActions(prev => {
      const next = { ...prev };
      if (!action) {
        delete next[ecartId];
      } else {
        const precedent = prev[ecartId];
        next[ecartId] = { ecartId, action };
        // Ne conserver que les champs utiles à l'action choisie.
        if ((action === 'aggravé' || action === 'amélioré') && precedent?.nouveauNiveau) {
          next[ecartId].nouveauNiveau = precedent.nouveauNiveau;
        }
        if (action === 'fusionné' && precedent?.fusionneVersId) {
          next[ecartId].fusionneVersId = precedent.fusionneVersId;
        }
      }
      return next;
    });
  };

  const setEcartNouveauNiveau = (ecartId: string, niveau: string) => {
    setEcartActions(prev => {
      const ecart = ecarts.find(e => e.id === ecartId);
      const precedent = prev[ecartId]?.action;
      let action: string;
      if (ecart && estEcartSgs(ecart)) {
        // Maturité PAOE : un rang plus élevé = meilleure maturité.
        const courant = maturiteEcart(ecart, evaluationSgsEcart(ecart, surveillances as any)) || 'present';
        const avant = rangMaturite(courant);
        const apres = rangMaturite(niveau);
        action = apres < avant ? 'aggravé'
          : apres > avant ? 'amélioré'
          : precedent === 'amélioré' ? 'amélioré'
          : precedent === 'aggravé' ? 'aggravé'
          : 'aggravé';
      } else {
        // Le sens découle du niveau cible par rapport au niveau effectif de
        // l'écart (un choix « Amélioré » affiché depuis la proposition du suivi
        // ne doit pas basculer en « Aggravé » faute d'état préalable).
        const avant = rangNiveau(ecart ? niveauEffectif(ecart) : undefined);
        const apres = rangNiveau(niveau);
        action = apres > avant ? 'aggravé'
          : apres < avant ? 'amélioré'
          : precedent === 'amélioré' ? 'amélioré'
          : precedent === 'aggravé' ? 'aggravé'
          : 'aggravé';
      }
      return {
        ...prev,
        [ecartId]: { ...prev[ecartId], ecartId, action, nouveauNiveau: niveau },
      };
    });
  };

  const setEcartFusionVers = (ecartId: string, itemId: string) => {
    // Fusionner un écart antérieur vers un constat NS/NV implique de convertir
    // ce constat en nouvel écart : c'est la cible de la fusion (fusionne_vers_id).
    if (itemId) {
      setNouveauxEcarts(prev => prev.includes(itemId) ? prev : [...prev, itemId]);
      setIgnoresNSNV(prev => prev.filter(id => id !== itemId));
    }
    setEcartActions(prev => ({
      ...prev,
      [ecartId]: { ...prev[ecartId], ecartId, action: 'fusionné', fusionneVersId: itemId || undefined },
    }));
  };

  const toggleNouvelEcart = (itemId: string) => {
    setNouveauxEcarts(prev =>
      prev.includes(itemId) ? prev.filter(id => id !== itemId) : [...prev, itemId]
    );
  };

  const toggleIgnoreNSNV = (itemId: string) => {
    setIgnoresNSNV(prev =>
      prev.includes(itemId) ? prev.filter(id => id !== itemId) : [...prev, itemId]
    );
  };

  const handleValidate = async () => {
    const totalActions = Object.keys(ecartActions).length + nouveauxEcarts.length;
    if (totalActions === 0) {
      addNotification({
        user_id: user?.id || '', type: 'warning' as const,
        title: 'Aucune action', message: 'Veuillez définir au moins une action de réconciliation.',
        canal: 'in_app' as const,
      });
      return;
    }
    // Un changement de niveau (aggravé/amélioré) exige un niveau cible
    // explicite : sans cela, la réconciliation ne produirait aucun effet.
    const sansNiveau = Object.entries(ecartActions).find(([, a]) =>
      (a.action === 'aggravé' || a.action === 'amélioré') && !a.nouveauNiveau
    );
    if (sansNiveau) {
      const e = ecarts.find(x => x.id === sansNiveau[0]);
      addNotification({
        user_id: user?.id || '', type: 'warning' as const,
        title: 'Niveau cible requis',
        message: `Précisez le nouveau niveau de l'écart ${e?.reference || sansNiveau[0]} avant de valider la réconciliation.`,
        canal: 'in_app' as const,
      });
      return;
    }
    // Une fusion sans point de vérification cible serait un no-op silencieux :
    // on exige la cible comme pour un changement de niveau.
    const fusionSansCible = Object.entries(ecartActions).find(([, a]) =>
      a.action === 'fusionné' && !a.fusionneVersId
    );
    if (fusionSansCible) {
      const e = ecarts.find(x => x.id === fusionSansCible[0]);
      addNotification({
        user_id: user?.id || '', type: 'warning' as const,
        title: 'Point de vérification requis',
        message: `Choisissez le point de vérification NS/NV vers lequel fusionner l'écart ${e?.reference || fusionSansCible[0]} avant de valider la réconciliation.`,
        canal: 'in_app' as const,
      });
      return;
    }
    // Règle de cohérence : toute suite donnée (hors fusion, liée à un constat
    // NS/NV de la surveillance en cours) doit provenir d'un résultat de
    // checklist PAC ou Suivi des écarts et rester cohérente avec lui.
    const actionInvalide = Object.entries(ecartActions).find(([ecartId, actionData]) => {
      if (actionData.action === 'fusionné') return false;
      const ecart = ecarts.find(e => e.id === ecartId);
      if (!ecart) return false;
      const autorisees = actionsCoherentesChecklists(ecart, suiviEcarts, evaluationsPac);
      return !autorisees || !(autorisees as string[]).includes(actionData.action);
    });
    if (actionInvalide) {
      const e = ecarts.find(x => x.id === actionInvalide[0]);
      const resultat = e ? resultatChecklistPourEcart(e, suiviEcarts, evaluationsPac) : null;
      const autorisees = e ? actionsCoherentesChecklists(e, suiviEcarts, evaluationsPac) : null;
      addNotification({
        user_id: user?.id || '', type: 'warning' as const,
        title: resultat ? 'Suite donnée incohérente' : 'Suite donnée non liée à une checklist',
        message: resultat
          ? `La suite « ${actionInvalide[1].action} » n'est pas cohérente avec le résultat de la checklist ${resultat.source === 'pac' ? 'PAC' : 'Suivi des écarts'} pour l'écart ${e?.reference || actionInvalide[0]}. Suites cohérentes : ${autorisees?.join(', ') || 'aucune'}.`
          : `Aucun résultat de checklist PAC ou Suivi des écarts n'est lié à l'écart ${e?.reference || actionInvalide[0]}. Renseignez la checklist avant de statuer (ou fusionnez-le vers un constat NS/NV).`,
        canal: 'in_app' as const,
      });
      return;
    }

    const now = new Date().toISOString();
    const acteur = user?.id || 'system';
    const roleActeur = user?.role || 'system';
    let compteurResolus = 0;
    let compteurFusionnes = 0;
    let compteurObsoletes = 0;
    let compteurAggraves = 0;
    let compteurAmeliores = 0;
    let compteurNouveaux = 0;
    let compteurInchanges = 0;

    // Traçabilité : chaque suite donnée porte la référence du résultat de
    // checklist (PAC ou Suivi des écarts) qui l'a motivée.
    const sourceInfo = (ecart: Parameters<typeof resultatChecklistPourEcart>[0]) => {
      const resultat = resultatChecklistPourEcart(ecart, suiviEcarts, evaluationsPac);
      if (!resultat) return {};
      return {
        source_checklist: resultat.source === 'pac' ? 'checklist_pac' : 'checklist_suivi_ecarts',
        reference_ecart: ecart.reference,
        conclusion_checklist: resultat.conclusion || null,
        ...(resultat.suiteDonnee ? { suite_donnee_pac: resultat.suiteDonnee } : {}),
      };
    };

    try {
      // ── Traiter les actions sauf fusion ──
      for (const [ecartId, actionData] of Object.entries(ecartActions)) {
        const ecart = ecarts.find(e => e.id === ecartId);
        if (!ecart) continue;
        if (actionData.action === 'fusionné') continue;

        switch (actionData.action) {
          case 'inchangé':
            addHistoriqueEntry(ecartId, {
              type: 'reconciliation',
              date: now,
              acteur,
              role_acteur: roleActeur,
              description: 'Écart maintenu inchangé après le suivi des écarts',
              details: sourceInfo(ecart),
            });
            compteurInchanges++;
            break;

          case 'résolu':
            await updateEcart(ecartId, {
              statut: 'cloture',
              cloture_le: now,
              motif_cloture: 'resolu_reconciliation',
              updated_at: now,
            });
            addHistoriqueEntry(ecartId, {
              type: 'reconciliation',
              date: now,
              acteur,
              role_acteur: roleActeur,
              description: 'Écart résolu lors de la réconciliation',
              details: sourceInfo(ecart),
            });
            compteurResolus++;
            break;

          case 'obsolète':
            await updateEcart(ecartId, {
              statut: 'cloture',
              cloture_le: now,
              motif_cloture: 'obsolete',
              updated_at: now,
            });
            addHistoriqueEntry(ecartId, {
              type: 'reconciliation',
              date: now,
              acteur,
              role_acteur: roleActeur,
              description: 'Écart déclaré obsolète lors de la réconciliation',
              details: sourceInfo(ecart),
            });
            compteurObsoletes++;
            break;

          case 'aggravé':
            if (actionData.nouveauNiveau) {
              const estSgs = estEcartSgs(ecart);
              const label = estSgs
                ? (LIBELLES_MATURITE_ECART[actionData.nouveauNiveau as PAOELevel] || actionData.nouveauNiveau)
                : getNiveauLabel(actionData.nouveauNiveau);
              if (estSgs) {
                const maturitePrecedente = maturiteEcart(ecart, evaluationSgsEcart(ecart, surveillances as any));
                await updateEcart(ecartId, {
                  niveau_maturite: actionData.nouveauNiveau as PAOELevel,
                  updated_at: now,
                });
                addHistoriqueEntry(ecartId, {
                  type: 'reconciliation',
                  date: now,
                  acteur,
                  role_acteur: roleActeur,
                  description: `Maturité SGS dégradée → ${label}`,
                  details: { maturite_precedente: maturitePrecedente, nouvelle_maturite: actionData.nouveauNiveau, ...sourceInfo(ecart) },
                });
              } else {
                await updateEcart(ecartId, {
                  niveau_risque: actionData.nouveauNiveau as any,
                  updated_at: now,
                });
                addHistoriqueEntry(ecartId, {
                  type: 'reconciliation',
                  date: now,
                  acteur,
                  role_acteur: roleActeur,
                  description: `Niveau de risque aggravé → ${label}`,
                  details: { niveau_precedent: ecart.niveau_risque, nouveau_niveau: actionData.nouveauNiveau, ...sourceInfo(ecart) },
                });
              }
              compteurAggraves++;
            }
            break;

          case 'amélioré':
            if (actionData.nouveauNiveau) {
              const estSgs = estEcartSgs(ecart);
              const label = estSgs
                ? (LIBELLES_MATURITE_ECART[actionData.nouveauNiveau as PAOELevel] || actionData.nouveauNiveau)
                : getNiveauLabel(actionData.nouveauNiveau);
              if (estSgs) {
                const maturitePrecedente = maturiteEcart(ecart, evaluationSgsEcart(ecart, surveillances as any));
                await updateEcart(ecartId, {
                  niveau_maturite: actionData.nouveauNiveau as PAOELevel,
                  updated_at: now,
                });
                addHistoriqueEntry(ecartId, {
                  type: 'reconciliation',
                  date: now,
                  acteur,
                  role_acteur: roleActeur,
                  description: `Maturité SGS améliorée → ${label}`,
                  details: { maturite_precedente: maturitePrecedente, nouvelle_maturite: actionData.nouveauNiveau, ...sourceInfo(ecart) },
                });
              } else {
                await updateEcart(ecartId, {
                  niveau_risque: actionData.nouveauNiveau as any,
                  updated_at: now,
                });
                addHistoriqueEntry(ecartId, {
                  type: 'reconciliation',
                  date: now,
                  acteur,
                  role_acteur: roleActeur,
                  description: `Niveau de risque amélioré → ${label}`,
                  details: { niveau_precedent: ecart.niveau_risque, nouveau_niveau: actionData.nouveauNiveau, ...sourceInfo(ecart) },
                });
              }
              compteurAmeliores++;
            }
            break;
        }
      }

      // ── Créer les nouveaux écarts (fusion + simples) ──
      // Tout constat ciblé par une fusion est converti en nouvel écart : l'écart
      // antérieur est ensuite clôturé « fusionné » vers cet écart (et non vers
      // l'identifiant du point de vérification, qui n'est pas un UUID d'écart).
      const itemsCiblesFusion = Object.values(ecartActions)
        .filter(a => a.action === 'fusionné' && a.fusionneVersId)
        .map(a => a.fusionneVersId as string);
      const itemsACreer = [...new Set([...nouveauxEcarts, ...itemsCiblesFusion])];
      const fusionIdMap: Record<string, string> = {};
      const refsItemsCrees: Record<string, string> = {};
      for (const itemId of itemsACreer) {
        const item = itemsNSNV.find(i => i.id === itemId);
        if (!item) continue;
        const newRef = `REC-${surveillanceId.slice(0, 6)}-${Date.now().toString(36).toUpperCase()}-${Object.keys(refsItemsCrees).length + 1}`;
        const newId = crypto.randomUUID();
        const fusionDepuisId = Object.entries(ecartActions)
          .filter(([, a]) => a.action === 'fusionné' && a.fusionneVersId === itemId)
          .map(([id]) => id)[0];
        await addEcart({
          id: newId,
          aerodrome_id: aerodromeId || '',
          surveillance_id: surveillanceId,
          domaine: item.domaine || 'Général',
          reference: newRef,
          ref_reglementaire: '',
          libelle: item.description || `Non-conformité détectée : ${item.description}`,
          niveau_risque: item.resultat === 'NS' ? 'critique' : 'moyen',
          statut: 'pac_attendu',
          ...calculerDelaisEcart(item.resultat === 'NS' ? 'critique' : 'moyen'),
          inspecteur_ref_id: user?.id || '',
          fusion_depuis_id: fusionDepuisId || undefined,
          created_at: now,
          updated_at: now,
        } as any);
        fusionIdMap[itemId] = newId;
        refsItemsCrees[itemId] = newRef;
        compteurNouveaux++;
      }

      // ── Traiter les fusions (maintenant avec le bon ID du nouvel écart) ──
      for (const [ecartId, actionData] of Object.entries(ecartActions)) {
        if (actionData.action !== 'fusionné') continue;
        const targetId = actionData.fusionneVersId;
        if (!targetId) continue;
        const fusionneVersId = fusionIdMap[targetId];
        if (!fusionneVersId) continue;
        const ref = refsItemsCrees[targetId] || 'Nouvel écart issu des NS/NV';
        await updateEcart(ecartId, {
          statut: 'cloture',
          cloture_le: now,
          motif_cloture: 'fusionne',
          fusionne_vers_id: fusionneVersId,
          updated_at: now,
        });
        addHistoriqueEntry(ecartId, {
          type: 'reconciliation',
          date: now,
          acteur,
          role_acteur: roleActeur,
          description: `Écart fusionné → ${ref}`,
          details: {
            fusionne_vers_id: fusionneVersId,
            fusion_ne_ref: ref,
            source_checklist: 'constat_ns_nv',
            item_cible_id: targetId,
          },
        });
        compteurFusionnes++;
      }

      // ── Basculer tous les écarts actifs des anciennes surveillances vers N+1 ──
      // Principe : N+1 devient la référence unique. Tout écart actif d'une surveillance
      // antérieure est transféré (PAC, preuves, historique préservés).
      let archiveMessage = '';
      let compteurTransferes = 0;
      for (const ecart of aerodromeEcarts) {
        if (ecart.surveillance_id && ecart.surveillance_id !== surveillanceId && ecart.statut !== 'cloture') {
          const action = ecartActions[ecart.id];
          if (action && (action.action === 'résolu' || action.action === 'obsolète' || action.action === 'fusionné')) {
            continue;
          }
          await updateEcart(ecart.id, { surveillance_id: surveillanceId, updated_at: now });
          addHistoriqueEntry(ecart.id, {
            type: 'reconciliation', date: now, acteur, role_acteur: roleActeur,
            description: 'Écart transféré vers la nouvelle surveillance (bascule N→N+1)',
          });
          compteurTransferes++;
        }
      }

      // ── Archiver la surveillance N (la plus récente transmise du même aérodrome) ──
      if (previousSurveillance) {
        await updateSurveillance(previousSurveillance.id, { statut: 'archivee' } as any);

        // Créer l'entrée dans le registre (timeline complète du cycle de vie + archivage)
        const previousAerodrome = aerodromes.find(a => a.id === previousSurveillance.aerodrome_id);
        const entryData = registreUtils.toRegistreEntryFromSurveillance(previousSurveillance, previousAerodrome, registreEntries);
        addRegistreEntry({
          id: crypto.randomUUID(),
          ...entryData,
          timeline: [
            ...(entryData.timeline || []),
            {
              id: crypto.randomUUID(), etape: 'Archivée automatiquement',
              date: now, acteur: user?.prenom + ' ' + user?.nom || 'Système',
              acteur_role: 'inspecteur',
              details: 'Surveillance archivée lors de la réconciliation de la surveillance suivante',
            },
          ],
          created_at: now,
        });

        // Mettre à jour le planning lié
        if (previousSurveillance.planning_id) {
          updatePlanning(previousSurveillance.planning_id, { statut: 'realisee' } as any);
        }

        archiveMessage = `Surveillance ${previousSurveillance.type.replace(/_/g, ' ')} archivée`;
      }

      if (compteurTransferes > 0) {
        archiveMessage += `, ${compteurTransferes} écart(s) actif(s) basculé(s) vers N+1`;
      }

      // Marquer la surveillance comme réconciliée
      updateSurveillance(surveillanceId, { statut: 'ecarts_signes' } as any);

      // Notification de succès
      const parties: string[] = [];
      if (compteurResolus > 0) parties.push(`${compteurResolus} résolu(s)`);
      if (compteurFusionnes > 0) parties.push(`${compteurFusionnes} fusionné(s)`);
      if (compteurObsoletes > 0) parties.push(`${compteurObsoletes} obsolète(s)`);
      if (compteurAggraves > 0) parties.push(`${compteurAggraves} aggravé(s)`);
      if (compteurAmeliores > 0) parties.push(`${compteurAmeliores} amélioré(s)`);
      if (compteurInchanges > 0) parties.push(`${compteurInchanges} inchangé(s)`);
      if (compteurNouveaux > 0) parties.push(`${compteurNouveaux} nouveau(x) écart(s)`);

      const messageReconciliation = [
        parties.join(', '),
        archiveMessage,
        'Les exploitants sont notifiés',
      ].filter(Boolean).join('. ');
      addNotification({
        user_id: user?.id || '', type: 'success' as const,
        title: 'Réconciliation appliquée',
        message: `${messageReconciliation}.`,
        canal: 'in_app' as const,
      });

      setValidated(true);
      setTimeout(() => router.push(`/surveillance/${surveillanceId}`), 1500);
    } catch (err) {
      addNotification({
        user_id: user?.id || '', type: 'danger' as const,
        title: 'Erreur de réconciliation',
        message: `Une erreur est survenue : ${err instanceof Error ? err.message : String(err)}`,
        canal: 'in_app' as const,
      });
    }
  };

  if (!surveillance) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-center p-8">
          <div className="w-20 h-20 mx-auto mb-4 rounded-full bg-danger/10 flex items-center justify-center">
            <AlertTriangle className="w-10 h-10 text-danger" />
          </div>
          <p className="text-lg font-medium text-foreground mb-2">Surveillance non trouvée</p>
          <button onClick={() => router.push('/')} className="btn btn-primary">Retour à la liste</button>
        </div>
      </div>
    );
  }

  const hasSGS = (surveillance.portee || []).includes('SGS');
  const isSgsOnly = (surveillance.portee || []).length === 1 && hasSGS;

  return (
    <div className="min-h-screen bg-gray-50" data-role={user?.role} data-module="reconciliation">
      {/* Header sticky */}
      <div className="bg-white border-b border-border sticky top-0 z-10 shadow-sm">
        <div className="container mx-auto px-6 py-3">
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div className="flex items-center gap-3">
              <button onClick={() => onBack ? onBack() : router.push(`/surveillance/${surveillanceId}`)}
                className="btn btn-secondary btn-sm gap-2">
                <ArrowLeft className="w-4 h-4" /> Retour
              </button>
              <div className="flex items-center gap-2">
                <div className="w-9 h-9 rounded-xl bg-brand-soft flex items-center justify-center">
                  <Merge className="w-4 h-4 text-brand" />
                </div>
                <div>
                  <h1 className="text-lg font-bold text-foreground">
                    Réconciliation — {aerodrome?.code_oaci} {aerodrome?.nom}
                  </h1>
                  <p className="text-xs text-muted-foreground">
                    {surveillance.type} • {formatDateCourte(surveillance.date_debut)}
                  </p>
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span className="badge outline text-[11px]">{aerodromeEcarts.length} écart(s) aérodrome</span>
              <button onClick={() => setShowSynthesis(!showSynthesis)}
                className="btn btn-sm btn-primary gap-1.5">
                <Target className="w-3.5 h-3.5" /> Synthèse
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="container mx-auto px-6 py-5 space-y-5">
        {/* Cartes info */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div className="card border-l-4 border-l-brand">
            <div className="card-content p-3">
              <div className="flex items-center gap-2 mb-1">
                <MapPin className="w-4 h-4 text-brand" />
                <p className="text-xs text-muted-foreground font-medium">Aérodrome</p>
              </div>
              <p className="font-bold text-sm">{aerodrome?.code_oaci} — {aerodrome?.nom}</p>
            </div>
          </div>
          <div className="card border-l-4 border-l-brand">
            <div className="card-content p-3">
              <div className="flex items-center gap-2 mb-1">
                <ClipboardList className="w-4 h-4 text-brand" />
                <p className="text-xs text-muted-foreground font-medium">Items NS/NV</p>
              </div>
              <p className="font-bold text-sm">{itemsNSNV.length} détecté(s)</p>
              <p className="text-xs text-muted-foreground mt-0.5">Checklists standard{hasSGS ? ' + SGS' : ''}</p>
            </div>
          </div>
          <div className="card border-l-4 border-l-warning">
            <div className="card-content p-3">
              <div className="flex items-center gap-2 mb-1">
                <AlertTriangle className="w-4 h-4 text-warning" />
                <p className="text-xs text-muted-foreground font-medium">Écarts ouverts</p>
              </div>
              <p className="font-bold text-sm text-warning">
                {aerodromeEcarts.filter(e => e.statut !== 'cloture').length}
              </p>
              <p className="text-xs text-muted-foreground mt-0.5">Sur {aerodromeEcarts.length} total</p>
            </div>
          </div>
          <div className="card border-l-4 border-l-success">
            <div className="card-content p-3">
              <div className="flex items-center gap-2 mb-1">
                <CheckCircle2 className="w-4 h-4 text-success" />
                <p className="text-xs text-muted-foreground font-medium">Actions</p>
              </div>
              <p className="font-bold text-sm text-success">{reconciliationStats.totalActions + reconciliationStats.nouveaux}</p>
              <p className="text-xs text-muted-foreground mt-0.5">dont {reconciliationStats.nouveaux} nouveau(x)</p>
            </div>
          </div>
        </div>

        {/* Section 1 — Écarts antérieurs (lecture intégrale, groupée par domaine) */}
        <EcartsEnCoursPanel
          ecarts={aerodromeEcarts}
          itemsNSNV={itemsNSNV}
          suivi={suiviEcarts}
          evaluationsPac={evaluationsPac}
          ecartActions={ecartActions}
          doublons={doublons}
          onAction={setEcartAction}
          onNouveauNiveau={setEcartNouveauNiveau}
          onFusionnerVers={setEcartFusionVers}
          onRediger={() => router.push(`/surveillance/${surveillanceId}/ecarts`)}
          onOuvrirChecklist={(type) => router.push(`/surveillance/${surveillanceId}/checklist?type=${type}`)}
        />

        {/* Section 2 — Résultats des checklists */}
        <div>
          <div className="flex items-center gap-2 mb-3">
            <ClipboardList className="w-4 h-4 text-brand" />
            <h2 className="text-sm font-bold text-foreground">Résultats des checklists — Surveillance en cours</h2>
            <span className="badge outline text-[11px]">{itemsNSNV.length} NS/NV</span>
          </div>

          {doublons.length > 0 && (
            <div className="alert alert-info mb-3">
              <Sparkles className="alert-icon w-4 h-4" />
              <div className="alert-content">
                <div className="alert-title">Recoupements détectés</div>
                <div className="alert-description">
                  {doublons.length} constat(s) NS/NV recoupent un écart déjà suivi. Privilégiez la fusion
                  (« Fusionné » sur l’écart antérieur) plutôt que de créer un doublon.
                </div>
              </div>
            </div>
          )}

          {/* Barre de recherche / filtres des constats */}
          <div className="card p-3 mb-2 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[220px]">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <input aria-label="Rechercher un constat, une référence, une observation…"
                  type="search"
                  value={rechercheItem}
                  onChange={e => setRechercheItem(e.target.value)}
                  placeholder="Rechercher un constat, une référence, une observation…"
                  className="h-9 w-full rounded-lg border border-border bg-background pl-9 pr-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-brand/30"
                />
              </div>
              <div className="flex items-center gap-1">
                {(['tous', 'NS', 'NV'] as const).map(valeur => (
                  <button
                    key={valeur}
                    onClick={() => setResultatItem(valeur)}
                    className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                      resultatItem === valeur
                        ? 'border-brand bg-brand text-brand-foreground'
                        : 'border-border bg-background text-muted-foreground hover:bg-muted'
                    }`}
                  >
                    {valeur === 'tous' ? 'Tous' : valeur}
                  </button>
                ))}
              </div>
              {domainesItems.length > 1 && (
                <select
                  aria-label="Filtrer par domaine"
                  value={domaineItem}
                  onChange={e => setDomaineItem(e.target.value)}
                  className="h-9 rounded-lg border border-border bg-background px-2 text-xs text-foreground"
                >
                  <option value="tous">Tous les domaines</option>
                  {domainesItems.map(d => (
                    <option key={d} value={d}>{d}</option>
                  ))}
                </select>
              )}
              <span className="text-xs text-muted-foreground">
                {itemsAffiches.length} / {itemsNSNV.length} affiché(s)
              </span>
            </div>
          </div>

          {/* Carte : Items NS/NV */}
          {itemsNSNV.length === 0 ? (
            <div className="card p-6 text-center">
              <CheckCircle2 className="w-8 h-8 text-success mx-auto mb-2" />
              <p className="text-sm font-medium text-foreground">Aucun NS/NV détecté</p>
              <p className="text-xs text-muted-foreground">Tous les points de la checklist sont satisfaisants.</p>
            </div>
          ) : (
            <div className="space-y-2">
              {itemsAffiches.slice(0, limiteItems).map((item) => {
                const estNouveau = nouveauxEcarts.includes(item.id);
                const estIgnore = ignoresNSNV.includes(item.id);
                const doublon = doublonParItem.get(item.id);
                return (
                  <div
                    key={item.id}
                    className={`rounded-lg border border-border bg-background p-3 border-l-4 ${
                      estNouveau ? 'border-l-success' : estIgnore ? 'border-l-border opacity-60' : 'border-l-warning'
                    }`}
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-foreground">{item.numero}</span>
                      {item.reference_reglementaire && (
                        <span className="text-[11px] text-muted-foreground">{item.reference_reglementaire}</span>
                      )}
                      <span className="badge outline text-[11px]">{item.sousDomaine || item.domaine || '—'}</span>
                      {item.resultat === 'NS' ? (
                        <span className="badge danger text-[11px]">NS</span>
                      ) : (
                        <span className="badge warning text-[11px]">NV</span>
                      )}
                      {estNouveau && <span className="badge success text-[11px]">Écart prévu</span>}
                      {doublon && (
                        <span
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-brand"
                          title={`Recoupement probable avec l’écart ${doublon.ecartReference}`}
                        >
                          <Sparkles className="w-3 h-3" /> recoupe {doublon.ecartReference} ({Math.round(doublon.score * 100)} %)
                        </span>
                      )}
                      <div className="ml-auto flex items-center gap-1">
                        {estIgnore ? (
                          <span className="text-xs italic text-muted-foreground">Ignoré</span>
                        ) : (
                          <>
                            <button
                              onClick={() => toggleNouvelEcart(item.id)}
                              className={`btn btn-sm gap-1 text-xs ${estNouveau ? 'btn-success' : 'btn-secondary'}`}
                            >
                              <FileText className="w-3.5 h-3.5" />
                              {estNouveau ? 'Écart prévu' : 'Créer l’écart'}
                            </button>
                            <button
                              onClick={() => toggleIgnoreNSNV(item.id)}
                              className="btn btn-ghost btn-sm"
                              aria-label="Ignorer ce point de vérification" title="Ignorer ce point de vérification"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                    <p className="mt-1.5 text-sm leading-relaxed text-foreground">{item.description}</p>
                    {item.observation && (
                      <div className="mt-1.5 flex items-start gap-2 rounded-md border border-border bg-muted/40 px-2.5 py-1.5">
                        <StickyNote className="mt-0.5 w-3.5 h-3.5 shrink-0 text-brand" />
                        <p className="text-xs text-foreground">
                          <span className="font-semibold">Observation : </span>
                          {item.observation}
                        </p>
                      </div>
                    )}
                  </div>
                );
              })}
              {itemsAffiches.length > limiteItems && (
                <div className="pt-1 text-center">
                  <button
                    onClick={() => setLimiteItems(n => n + 25)}
                    className="btn btn-sm btn-secondary text-xs"
                  >
                    Afficher {Math.min(25, itemsAffiches.length - limiteItems)} constat(s) de plus
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Section 3 — Synthèse (panneau coulissant) */}
        {showSynthesis && (
          <div className="card bg-brand-soft border-2 border-brand/20 transition-all">
            <div className="card-content p-4">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <Target className="w-4 h-4 text-brand" />
                  <h3 className="text-sm font-bold text-foreground">Synthèse de la réconciliation</h3>
                </div>
                <button onClick={() => setShowSynthesis(false)} className="action-button">
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3 mb-4">
                <div className="card bg-success/10 border border-success/30 text-center p-2">
                  <CheckCircle2 className="w-5 h-5 text-success mx-auto mb-1" />
                  <p className="text-lg font-bold text-success">{reconciliationStats.resolus}</p>
                  <p className="text-[11px] text-muted-foreground">Résolus</p>
                </div>
                <div className="card bg-neutral/10 border border-neutral/30 text-center p-2">
                  <Archive className="w-5 h-5 text-neutral mx-auto mb-1" />
                  <p className="text-lg font-bold text-neutral">{reconciliationStats.obsoletes}</p>
                  <p className="text-[11px] text-muted-foreground">Obsolètes</p>
                </div>
                <div className="card bg-danger/10 border border-danger/30 text-center p-2">
                  <ArrowUp className="w-5 h-5 text-danger mx-auto mb-1" />
                  <p className="text-lg font-bold text-danger">{reconciliationStats.agreges}</p>
                  <p className="text-[11px] text-muted-foreground">Aggravés</p>
                </div>
                <div className="card bg-success/10 border border-success/30 text-center p-2">
                  <ArrowDown className="w-5 h-5 text-success mx-auto mb-1" />
                  <p className="text-lg font-bold text-success">{reconciliationStats.resumes}</p>
                  <p className="text-[11px] text-muted-foreground">Améliorés</p>
                </div>
                <div className="card bg-brand/10 border border-brand/30 text-center p-2">
                  <Merge className="w-5 h-5 text-brand mx-auto mb-1" />
                  <p className="text-lg font-bold text-brand">{reconciliationStats.fusionnes}</p>
                  <p className="text-[11px] text-muted-foreground">Fusionnés</p>
                </div>
                <div className="card bg-brand/10 border border-brand/30 text-center p-2">
                  <FileText className="w-5 h-5 text-brand mx-auto mb-1" />
                  <p className="text-lg font-bold text-brand">{reconciliationStats.nouveaux}</p>
                  <p className="text-[11px] text-muted-foreground">Nouveaux écarts</p>
                </div>
              </div>

              {/* Détail des actions */}
              <div className="space-y-1 text-xs">
                {Object.entries(ecartActions).map(([ecartId, act]) => {
                  const ecart = aerodromeEcarts.find(e => e.id === ecartId);
                  if (!ecart) return null;
                  const estSgs = estEcartSgs(ecart);
                  const niveauCible = estSgs
                    ? (LIBELLES_MATURITE_ECART[act.nouveauNiveau as PAOELevel] || act.nouveauNiveau)
                    : (act.nouveauNiveau ? getNiveauLabel(act.nouveauNiveau) : '');
                  return (
                    <div key={ecartId} className="flex items-center gap-2 py-1 px-2 rounded bg-background">
                      <span className="font-mono text-[11px] font-medium">{ecart.reference}</span>
                      <span className="text-muted-foreground">→</span>
                      <span className="font-medium">{ACTION_OPTIONS.find(o => o.value === act.action)?.label || act.action}</span>
                      {act.nouveauNiveau && (
                        <span className={`${act.action === 'amélioré' ? 'badge success' : 'badge danger'} text-[11px]`}>
                          {estSgs ? 'Maturité' : 'Niveau'} : {niveauCible}
                        </span>
                      )}
                    </div>
                  );
                })}
                {nouveauxEcarts.map(id => {
                  const item = itemsNSNV.find(i => i.id === id);
                  if (!item) return null;
                  return (
                    <div key={id} className="flex items-center gap-2 py-1 px-2 rounded bg-background">
                      <FileText className="w-3 h-3 text-success" />
                      <span className="font-mono text-[11px]">{item.numero}</span>
                      <span className="text-muted-foreground">→</span>
                      <span className="font-medium text-success">Nouvel écart à créer</span>
                      <span className="text-[11px] text-muted-foreground truncate max-w-[200px]">{item.description}</span>
                    </div>
                  );
                })}
                {(Object.keys(ecartActions).length === 0 && nouveauxEcarts.length === 0) && (
                  <p className="text-[11px] text-muted-foreground text-center py-2">
                    Aucune action définie pour le moment. Utilisez les tableaux ci-dessus pour réconcilier les écarts.
                  </p>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Footer */}
        <div className="flex items-center justify-between py-4 border-t border-border">
          <div className="flex items-center gap-2">
            <button onClick={() => onBack ? onBack() : router.push(`/surveillance/${surveillanceId}`)}
              className="btn btn-secondary gap-2">
              <ArrowLeft className="w-4 h-4" /> Annuler
            </button>
            <button onClick={() => router.push(`/surveillance/${surveillanceId}/ecarts`)}
              className="btn btn-secondary gap-1 text-xs">
              <FileSignature className="w-3 h-3" /> Passer à la rédaction directe
            </button>
          </div>
          <button aria-label="Valider" onClick={handleValidate}
            disabled={Object.keys(ecartActions).length === 0 && nouveauxEcarts.length === 0}
            className={`btn gap-2 ${validated ? 'btn-success' : 'btn-primary'}`}>
            {validated ? (
              <><CheckCircle2 className="w-4 h-4" /> Réconciliation validée</>
            ) : (
              <><CheckCircle2 className="w-4 h-4" /> Valider la réconciliation</>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
