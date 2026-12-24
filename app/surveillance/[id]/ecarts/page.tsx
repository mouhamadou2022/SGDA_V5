'use client';

import React, { useEffect, useMemo } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '@/lib/store';
import { upsertEcartsRedaction, fetchEcartsRedactionBySurveillance } from '@/lib/datastore';
import { canEditSurveillanceContent } from '@/lib/config';
import { qualiteCompte } from '@/lib/domaines';
import { compterElementsSGSASuivre } from '@/lib/workflow/ecartsRequis';
import { getSurveillanceEquipeIds, getSurveillanceChefId } from '@/lib/surveillanceTeam';
import { groupesPourSurveillance, domainesGroupePourUtilisateur } from '@/lib/certification/groupesVerification';
import { accesExpertSurveillanceAutorise } from '@/lib/certification/perimetreExpertTemporaire';
import SurveillanceEcartsRedaction, { QuestionNSNV, EcartRedaction } from '@/components/modules/surveillance/SurveillanceEcartsRedaction';
import {
  ArrowLeft,
  AlertTriangle,
  Wifi,
  WifiOff,
  MapPin,
  Eye,
  Calendar,
  Users,
  Target,
  CheckCircle,
  XCircle,
  Clock,
  Shield,
  ChevronRight,
  FolderTree,
  Info,
} from 'lucide-react';

/** Niveaux PAOE par ordre de gravité décroissante (absent = pire) */
function getConformiteColor(taux: number): string {
  if (taux >= 80) return 'text-success';
  if (taux >= 60) return 'text-brand';
  if (taux >= 40) return 'text-warning';
  return 'text-danger';
}

function getProgressBarColor(taux: number): string {
  if (taux >= 80) return 'bg-success';
  if (taux >= 60) return 'bg-brand';
  if (taux >= 40) return 'bg-warning';
  return 'bg-danger';
}

export default function EcartsPage() {
  const params = useParams();
  const router = useRouter();
  const surveillanceId = params.id as string;

  const surveillances = useAppStore(s => s.surveillances)
  const aerodromes = useAppStore(s => s.aerodromes)
  const utilisateurs = useAppStore(s => s.utilisateurs)
  const plannings = useAppStore(s => s.plannings)
  const user = useAppStore(s => s.user)
  const getItemsNSNVFromHierarchy = useAppStore(s => s.getItemsNSNVFromHierarchy)
  const getChecklistItemsFromHierarchy = useAppStore(s => s.getChecklistItemsFromHierarchy)
  const getEcartsBySurveillance = useAppStore(s => s.getEcartsBySurveillance);
  const delegations = useAppStore(s => s.delegations);
  const certifications = useAppStore(s => s.certifications);
  const homologations = useAppStore(s => s.homologations);
  const ensureSurveillanceDetails = useAppStore(s => s.ensureSurveillanceDetails);

  // Délégué : il ne rédige/signe QUE les écarts de ses domaines délégués.
  // Sans ce filtre il voyait les 52 items NS/NV de toute la surveillance et ne
  // pouvait jamais signer (la porte exigeait que tout soit traité).
  // Les groupes de vérification (phase 3 certification) étendent ce périmètre
  // aux domaines du groupe de l'utilisateur.
  const mesDomainesDelegues = useMemo(() => {
    if (!user?.id) return [];
    const directs = delegations
      .filter(d => d.surveillance_id === surveillanceId && d.assigne_a === user.id && d.domaine.toUpperCase() !== 'SGS')
      .map(d => d.domaine.toUpperCase());
    const surv = surveillances.find(s => s.id === surveillanceId);
    const groupes = groupesPourSurveillance(surv, certifications, homologations, plannings);
    const viaGroupes = domainesGroupePourUtilisateur(groupes, user.id, user.email).filter(d => d !== 'SGS');
    return Array.from(new Set([...directs, ...viaGroupes]));
  }, [delegations, certifications, homologations, plannings, surveillances, surveillanceId, user?.id]);
  const estDelegataire = mesDomainesDelegues.length > 0;

  // ── data-role sur body pour les variables CSS de rôle (btn-primary, bg-brand…) ──
  useEffect(() => {
    if (user?.role) {
      document.body.setAttribute('data-role', user.role);
      return () => { document.body.removeAttribute('data-role'); };
    }
  }, [user?.role]);

  // Hydratation ciblée des champs lourds (checklist_hierarchy, rapport_html)
  useEffect(() => {
    if (surveillanceId) void ensureSurveillanceDetails(surveillanceId);
  }, [surveillanceId, ensureSurveillanceDetails]);

  const surveillance = surveillances.find(s => s.id === surveillanceId);
  const aerodrome = aerodromes.find(a => a.id === surveillance?.aerodrome_id);

  const equipe = useMemo(() => {
    if (!surveillance) return [];
    const ids = getSurveillanceEquipeIds(surveillance, plannings);
    return utilisateurs.filter(u => ids.includes(u.id));
  }, [surveillance, utilisateurs, plannings]);

  const chefDeMission = useMemo(() => {
    if (!surveillance) return null;
    const chefId = getSurveillanceChefId(surveillance, plannings);
    if (!chefId) return null;
    return utilisateurs.find(u => u.id === chefId) || null;
  }, [surveillance, utilisateurs, plannings]);

  // R2 — observateurs (stagiaires, cadres) : rédaction en lecture seule
  // (les écarts sont des actes ; la reprise se fait par un signataire).
  const stQualite = useAppStore.getState();
  const observateurRO = qualiteCompte(stQualite.inspecteurs || [], utilisateurs.find(u => u.id === user?.id)) === 'observateur';
  const redactionReadOnly = surveillance
    ? (['ecarts_signes', 'rapport_signe', 'lettre_signee', 'transmise', 'archivee'].includes(surveillance.statut)
      || !canEditSurveillanceContent(surveillance.chef_id, surveillance.equipe_ids || [], user?.id)
      || observateurRO)
    : true;

  const itemsNSNV = useMemo<QuestionNSNV[]>(() => {
    const raw = getItemsNSNVFromHierarchy(surveillanceId) as any[];
    return raw
      .filter(item => item.domaine !== 'SGS')
      .filter(item => !estDelegataire || mesDomainesDelegues.includes(String(item.domaine || '').toUpperCase()))
      .map(item => ({
        id: item.id,
        numero: item.numero || item.reference_ras14 || item.categorie || item.id,
        reference_reglementaire: item.reference_ras14 || '',
        description: item.description || '',
        domaine: item.domaine || '',
        sousDomaine: item.sousDomaine || '',
        sousSousDomaine: item.sousSousDomaine || '',
        resultat: item.resultat as 'NS' | 'NV',
        observation: item.observation || '',
      }));
  }, [surveillanceId, surveillance?.checklist_hierarchy, getItemsNSNVFromHierarchy, estDelegataire, mesDomainesDelegues]);

  const setEcartsRedaction = useAppStore(s => s.setEcartsRedaction);
  const allEcartsRedaction = useAppStore(s => s.ecartsRedaction);
  const addNotification = useAppStore(s => s.addNotification);

  /**
   * Écarts standard déjà saisis pour cette surveillance.
   * Sélecteur ciblé (useShallow) : la référence ne change que si les écarts DE CETTE
   * surveillance changent — pas quand un écart est modifié ailleurs dans l'app
   * (évite de redéclencher l'effet de synchronisation de l'enfant à chaque fois).
   */
  const surveillanceEcarts = useAppStore(
    useShallow(state =>
      (state.ecartsRedaction || [])
        .filter(e => e.surveillance_id === surveillanceId && (e as any).domaine !== 'SGS') as unknown as EcartRedaction[]
    )
  );
  // Écarts officiels (table ecarts) déjà rattachés à cette surveillance.
  const ecartsOfficielsCount = useAppStore(
    useShallow(state => (state.ecarts || []).filter(e => e.surveillance_id === surveillanceId).length)
  );

  const handleSaveEcarts = (ecarts: EcartRedaction[]) => {
    const otherEcarts = allEcartsRedaction.filter(e => e.surveillance_id !== surveillanceId);
    const enrichedEcarts = ecarts.map(e => ({
      ...e,
      surveillance_id: surveillanceId,
      aerodrome_id: surveillance?.aerodrome_id || '',
      created_by: e.created_by || user?.id || '',
      updated_by: user?.id || '',
    }));
    // Mise à jour store (instantanée)
    setEcartsRedaction([...otherEcarts, ...enrichedEcarts]);
    // Persistance Supabase — en arrière-plan pour survivre aux rechargements de page.
    // Échec remonté à l'utilisateur : le store local a déjà l'écart, mais sans
    // sauvegarde serveur il serait perdu au prochain rechargement / changement de page.
    upsertEcartsRedaction(enrichedEcarts).catch(err => {
      console.error('[EcartsPage] upsertEcartsRedaction failed:', err);
      addNotification({
        user_id: user?.id || '',
        type: 'danger',
        title: 'Échec de sauvegarde des écarts',
        message: 'Les écarts sont conservés localement mais n\'ont pas été enregistrés sur le serveur. Merci de réessayer avant de quitter la page.',
        canal: 'in_app',
      });
    });
  };

  // Recharger les écarts rédigés depuis Supabase au chargement de la page
  // (le store Zustand démarre vide à chaque session → les brouillons étaient perdus)
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const persisted = await fetchEcartsRedactionBySurveillance(surveillanceId);
        if (cancelled || persisted.length === 0) return;
        const domained = persisted.filter(e => (e as any).domaine !== 'SGS');
        if (domained.length === 0) return;
        const inStore = getEcartsBySurveillance(surveillanceId);
        const storeIds = new Set(inStore.map(e => e.id));
        const toAdd = domained.filter(e => !storeIds.has(e.id));
        if (toAdd.length > 0) {
          setEcartsRedaction([...inStore, ...toAdd]);
        }
      } catch (err) {
        console.error('[EcartsPage] chargement écarts persistant échoué:', err);
      }
    })();
    return () => { cancelled = true; };
  }, [surveillanceId, getEcartsBySurveillance, setEcartsRedaction]);

  const statsNS = useMemo(() => itemsNSNV.filter(i => i.resultat === 'NS').length, [itemsNSNV]);
  const statsNV = useMemo(() => itemsNSNV.filter(i => i.resultat === 'NV').length, [itemsNSNV]);

  // Items complets de la checklist standard (SA/NS/NA/NV) → KPIs Satisfaisant / Non Applicable / Taux de conformité
  const checklistItemsComplets = useMemo(() => {
    const raw = getChecklistItemsFromHierarchy(surveillanceId) as any[];
    return raw.filter(item => item.domaine !== 'SGS');
  }, [surveillanceId, surveillance?.checklist_hierarchy, getChecklistItemsFromHierarchy]);

  const statsSA = useMemo(() => checklistItemsComplets.filter(i => i.resultat === 'SA').length, [checklistItemsComplets]);
  const statsNA = useMemo(() => checklistItemsComplets.filter(i => i.resultat === 'NA').length, [checklistItemsComplets]);

  const tauxConformite = useMemo(() => {
    const sa = statsSA;
    const ns = checklistItemsComplets.filter(i => i.resultat === 'NS').length;
    const verifies = sa + ns;
    return verifies > 0 ? Math.round((sa / verifies) * 100) : 0;
  }, [statsSA, checklistItemsComplets]);

  // Conformité par domaine (source : items de la checklist standard, hors SGS)
  const parDomaineConformite = useMemo(() => {
    const map = new Map<string, { sa: number; ns: number; nv: number; na: number }>();
    for (const i of checklistItemsComplets) {
      const d = i.domaine || 'Autre';
      const cur = map.get(d) || { sa: 0, ns: 0, nv: 0, na: 0 };
      if (i.resultat === 'SA') cur.sa++;
      else if (i.resultat === 'NS') cur.ns++;
      else if (i.resultat === 'NV') cur.nv++;
      else if (i.resultat === 'NA') cur.na++;
      map.set(d, cur);
    }
    return Array.from(map.entries())
      .map(([domaine, s]) => {
        const verifies = s.sa + s.ns;
        return {
          domaine,
          ...s,
          total: s.sa + s.ns + s.nv + s.na,
          taux: verifies > 0 ? Math.round((s.sa / verifies) * 100) : 0,
        };
      })
      .sort((a, b) => b.taux - a.taux);
  }, [checklistItemsComplets]);

  const itemsRedigesCount = useMemo(() => {
    const idsDetectes = new Set(itemsNSNV.map(i => i.id));
    const processed = new Set(surveillanceEcarts.flatMap(e => e.item_ids));
    // Ne compter que les items réellement détectés (NS/NV) et dédupliqués.
    // Un item_ids référencé par un écart mais absent des items détectés (résultat
    // modifié, ancienne version, doublon) ne doit pas gonfler le compteur.
    return Array.from(processed).filter(id => idsDetectes.has(id)).length;
  }, [surveillanceEcarts, itemsNSNV]);
  const itemsRestants = itemsNSNV.length - itemsRedigesCount;
  const progression = itemsNSNV.length > 0 ? Math.round((itemsRedigesCount / itemsNSNV.length) * 100) : 100;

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
          <button onClick={() => router.push('/')} className="btn btn-primary">
            Retour à la liste
          </button>
        </div>
      </div>
    );
  }

  if (surveillance.checklist_hierarchy === undefined) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center" role="status" aria-live="polite">
        <div className="text-center space-y-3">
          <div className="w-10 h-10 mx-auto rounded-full border-2 border-brand border-t-transparent animate-spin" aria-hidden="true" />
          <p className="text-sm text-muted-foreground">Chargement des écarts…</p>
        </div>
      </div>
    );
  }

  const hasSGS = (surveillance.portee || []).includes('SGS');
  const isSgsOnly = (surveillance.portee || []).length === 1 && hasSGS;

  // Éléments SGS qui doivent réellement donner lieu à un écart (aucun si
  // l'évaluation PAOE est absente ou ne contient que des éléments non évalués).
  const itemsSGSASuivre = compterElementsSGSASuivre(surveillance.sgs_evaluation_prepa);
  // Étape écarts sans objet : checklist 100 % SA/NA, aucun brouillon ni écart
  // officiel, aucun élément SGS à traiter.
  const sansEcarts =
    !['suivi_ecarts', 'mise_oeuvre_pac'].includes(surveillance.type) &&
    itemsNSNV.length === 0 &&
    surveillanceEcarts.length === 0 &&
    ecartsOfficielsCount === 0 &&
    itemsSGSASuivre === 0;

  const handleEcartsSignes = () => {
    const st = useAppStore.getState();
    const full = st.surveillances.find(s => s.id === surveillanceId);
    // Le chef ne peut pas clôturer les écarts avant que TOUS les délégués
    // aient signé les leurs (sinon la surveillance passait à « écarts signés »
    // alors que des domaines délégués étaient encore en cours).
    const dels = st.getDelegationsBySurveillance(surveillanceId)
      .filter(d => d.domaine.toUpperCase() !== 'SGS');
    if (dels.length > 0) {
      const requis = new Set<string>(dels.map(d => d.assigne_a).filter(Boolean));
      if (full?.chef_id) requis.add(full.chef_id);
      const signes = new Set((full?.signatures_ecarts || []).map(s => s.signataire_id));
      const manquants = [...requis].filter(id => !signes.has(id));
      if (manquants.length > 0) {
        st.addNotification({
          user_id: user?.id || '',
          type: 'warning' as const,
          title: 'Délégués non signataires',
          message: `${manquants.length} membre(s) délégué(s) n'ont pas encore signé leurs écarts. La surveillance ne peut pas être clôturée.`,
          canal: 'in_app' as const,
        });
        return;
      }
    }
    // Pour une portée mixte SGS+autres, vérifier que les écarts SGS sont aussi
    // signés — uniquement si l'évaluation SGS a produit des éléments à traiter.
    if (hasSGS && !isSgsOnly && itemsSGSASuivre > 0) {
      if (!full?.sgs_ecarts_signes_le) {
        useAppStore.getState().addNotification({
          user_id: user?.id || '',
          type: 'warning' as const,
          title: 'Écarts SGS non signés',
          message: 'Vous devez d\'abord signer les écarts SGS avant de finaliser les écarts standard.',
          canal: 'in_app' as const,
        });
        return;
      }
    }
    useAppStore.getState().updateSurveillance(surveillanceId, { statut: 'ecarts_signes' });
    router.push(`/surveillance/${surveillanceId}`);
  };

  return (
    <div className="min-h-screen bg-gray-50" data-role={user?.role} data-module="ecarts-redaction">
      {/* Header sticky */}
      <div className="bg-white border-b border-border sticky top-0 z-10 shadow-sm">
        <div className="container mx-auto px-6 py-3">
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div className="flex items-center gap-3">
              <button
                onClick={() => router.push(`/surveillance/${surveillanceId}`)}
                className="btn btn-secondary btn-sm gap-2"
              >
                <ArrowLeft className="w-4 h-4" />
                Retour
              </button>
              <div className="flex items-center gap-2">
                <div className="w-9 h-9 rounded-xl bg-danger/10 flex items-center justify-center">
                  <AlertTriangle className="w-4 h-4 text-danger" />
                </div>
                <div>
                  <h1 className="text-lg font-bold text-foreground">
                    Rédaction des écarts — {aerodrome?.code_oaci} {aerodrome?.nom}
                  </h1>
                  <p className="text-xs text-muted-foreground">
                    {itemsNSNV.length} item(s) NS/NV détectés • {itemsRestants} restant(s)
                  </p>
                </div>
              </div>
            </div>
            <div className="flex items-center gap-3">
              {!navigator.onLine ? (
                <span className="badge warning flex items-center gap-1">
                  <WifiOff className="w-3 h-3" />
                  Hors ligne
                </span>
              ) : (
                <span className="badge success flex items-center gap-1">
                  <Wifi className="w-3 h-3" />
                  En ligne
                </span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Contenu */}
      <div className="container mx-auto px-6 py-5 space-y-5">
        {/* Cartes d'info surveillance */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-start">
          {/* Info Aérodrome */}
          <div className="card border-l-4 border-l-brand">
            <div className="card-content p-3">
              <div className="flex items-center gap-2 mb-1">
                <MapPin className="w-4 h-4 text-brand" />
                <p className="text-xs text-muted-foreground font-medium">Aérodrome</p>
              </div>
              <p className="font-bold text-sm">{aerodrome?.code_oaci} - {aerodrome?.nom}</p>
            </div>
          </div>

          {/* Info Surveillance */}
          <div className="card border-l-4 border-l-brand">
            <div className="card-content p-3">
              <div className="flex items-center gap-2 mb-1">
                <Eye className="w-4 h-4 text-brand" />
                <p className="text-xs text-muted-foreground font-medium">Type</p>
              </div>
              <p className="font-bold text-sm">{surveillance.type}</p>
              <div className="flex items-center gap-2 mt-1">
                <Calendar className="w-3 h-3 text-muted-foreground" />
                <span className="text-xs text-muted-foreground">
                  {new Date(surveillance.date_debut).toLocaleDateString('fr-FR')} →{' '}
                  {new Date(surveillance.date_fin).toLocaleDateString('fr-FR')}
                </span>
              </div>
            </div>
          </div>

          {/* Équipe */}
          <div className="card border-l-4 border-l-brand">
            <div className="card-content p-3">
              <div className="flex items-center gap-2 mb-1">
                <Users className="w-4 h-4 text-brand" />
                <p className="text-xs text-muted-foreground font-medium">Équipe</p>
              </div>
              {chefDeMission && (
                <p className="text-xs font-semibold text-foreground mb-1">
                  Chef : {chefDeMission.prenom} {chefDeMission.nom}
                </p>
              )}
              <div className="flex flex-wrap gap-1">
                {equipe.map(membre => (
                  <span key={membre.id} className="badge outline text-[11px]">
                    {membre.prenom} {membre.nom}
                  </span>
                ))}
              </div>
              {equipe.length === 0 && (
                <p className="text-xs text-muted-foreground">
                  {getSurveillanceEquipeIds(surveillance, plannings).length > 0
                    ? `${getSurveillanceEquipeIds(surveillance, plannings).length} inspecteur(s) (introuvable dans la liste utilisateurs)`
                    : 'Aucun inspecteur affecté'}
                </p>
              )}
            </div>
          </div>

          {/* Progression */}
          <div className="card border-l-4 border-l-danger">
            <div className="card-content p-3">
              <div className="flex items-center gap-2 mb-1">
                <Target className="w-4 h-4 text-danger" />
                <p className="text-xs text-muted-foreground font-medium">Progression écarts</p>
              </div>
              <div className="flex items-center justify-between mb-1">
                <span className={`text-sm font-bold ${getConformiteColor(progression)}`}>{progression}%</span>
                <Clock className="w-3 h-3 text-muted-foreground" />
              </div>
              <div className="progress h-1.5">
                <div className={`progress-bar ${getProgressBarColor(progression)}`} style={{ width: `${progression}%` }} />
              </div>
              <p className="text-[11px] text-muted-foreground mt-1">
                {itemsRedigesCount}/{itemsNSNV.length} items traités
              </p>
            </div>
          </div>
        </div>

        {/* Stats NS/NV + Écarts existants — masqué si écarts déjà signés/transmis */}
        {!['ecarts_signes', 'rapport_signe', 'lettre_signee', 'transmise', 'archivee'].includes(surveillance.statut) && (
          <>
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
            {/* Items NS */}
            <div className="card bg-danger/5 border-danger/30">
              <div className="card-content p-4 text-center">
                <XCircle className="w-8 h-8 text-danger mx-auto mb-2" />
                <p className="text-2xl font-bold text-danger">{statsNS}</p>
                <p className="text-xs text-muted-foreground mt-1">Non satisfaisant (NS)</p>
              </div>
            </div>

            {/* Items NV */}
            <div className="card bg-warning/5 border-warning/30">
              <div className="card-content p-4 text-center">
                <AlertTriangle className="w-8 h-8 text-warning mx-auto mb-2" />
                <p className="text-2xl font-bold text-warning">{statsNV}</p>
                <p className="text-xs text-muted-foreground mt-1">Non vérifié (NV)</p>
              </div>
            </div>

            {/* Items SA */}
            <div className="card bg-success/5 border-success/30">
              <div className="card-content p-4 text-center">
                <CheckCircle className="w-8 h-8 text-success mx-auto mb-2" />
                <p className="text-2xl font-bold text-success">{statsSA}</p>
                <p className="text-xs text-muted-foreground mt-1">Satisfaisant (SA)</p>
              </div>
            </div>

            {/* Items NA */}
            <div className="card bg-neutral/5 border-neutral/30">
              <div className="card-content p-4 text-center">
                <Shield className="w-8 h-8 text-muted-foreground mx-auto mb-2" />
                <p className="text-2xl font-bold text-foreground">{statsNA}</p>
                <p className="text-xs text-muted-foreground mt-1">Non applicable (NA)</p>
              </div>
            </div>

            {/* Taux de conformité */}
            <div className={`card border-l-4 text-center ${getConformiteColor(tauxConformite).replace('text-', 'border-')}`}>
              <div className="card-content p-4 text-center">
                <Target className={`w-8 h-8 ${getConformiteColor(tauxConformite)} mx-auto mb-2`} />
                <p className={`text-2xl font-bold ${getConformiteColor(tauxConformite)}`}>{tauxConformite}%</p>
                <p className="text-xs text-muted-foreground mt-1">Taux de conformité</p>
                <div className="progress h-1.5 mt-2">
                  <div className={`progress-bar ${getProgressBarColor(tauxConformite)}`} style={{ width: `${tauxConformite}%` }} />
                </div>
              </div>
            </div>
          </div>

          {/* Synthèse par domaine */}
          {parDomaineConformite.length > 0 && (
            <div className="card bg-success/5 border-success/30">
              <div className="card-content p-4">
                <div className="flex items-center gap-2 mb-3">
                  <CheckCircle className="w-5 h-5 text-success" />
                  <p className="text-sm font-semibold">Synthèse par domaine</p>
                  <span className="badge success text-[11px] ml-auto">{parDomaineConformite.length} domaine(s)</span>
                </div>
                <div className="space-y-2">
                  {parDomaineConformite.map((d) => (
                    <div
                      key={d.domaine}
                      className={`p-3 rounded-xl border ${d.taux >= 80 ? 'border-success/30 bg-success/5' : d.taux >= 60 ? 'border-brand/30 bg-brand/5' : d.taux >= 40 ? 'border-warning/30 bg-warning/5' : 'border-danger/30 bg-danger/5'}`}
                    >
                      <div className="flex items-center justify-between gap-3 flex-wrap">
                        <div className="flex items-center gap-2">
                          <FolderTree className="w-3.5 h-3.5 text-muted-foreground" />
                          <span className="font-semibold text-sm">{d.domaine}</span>
                        </div>
                        <div className="flex items-center gap-2 text-xs">
                          <span className={`font-bold ${getConformiteColor(d.taux)}`}>{d.taux}%</span>
                          <span className="text-muted-foreground">
                            {d.sa} SA · {d.ns} NS · {d.nv} NV · {d.na} NA
                          </span>
                        </div>
                      </div>
                      <div className="progress h-1.5 mt-2">
                        <div className={`progress-bar ${getProgressBarColor(d.taux)}`} style={{ width: `${d.taux}%` }} />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Bannière SGS pour surveillance mixte (SGS + autres domaines) */}
          {(surveillance.portee || []).includes('SGS') && (surveillance.portee || []).length > 1 && (
            <div className="alert alert-primary flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <Shield className="h-5 w-5 text-brand flex-shrink-0" />
                <div>
                  <p className="font-semibold text-sm">Surveillance mixte — Domaine SGS inclus</p>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Les écarts physiques (NS/NV) sont traités ci-dessous. Les écarts SGS (PAOE) se traitent sur une page dédiée.
                  </p>
                </div>
              </div>
              <button
                onClick={() => router.push(`/surveillance/${surveillanceId}/ecarts/sgs`)}
                className="btn btn-primary btn-sm gap-1.5 flex-shrink-0"
              >
                <Shield className="w-4 h-4" />
                Écarts SGS
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}
          </>
        )}

        {/* Délégué sans écart sur son périmètre : il signe quand même ses
            écarts (aucun à rédiger) pour pouvoir transmettre au chef. */}
        {estDelegataire && itemsNSNV.length === 0 && !redactionReadOnly && (
          <div className="alert alert-info">
            <Info className="alert-icon h-4 w-4" />
            <span>
              Aucun écart à rédiger sur votre périmètre délégué ({mesDomainesDelegues.join(', ')}).
              Signez les écarts ci-dessous pour pouvoir transmettre vos travaux au chef d'équipe.
            </span>
          </div>
        )}

        {/* Étape « écarts » sans objet : aucun item NS/NV → aucun écart à rédiger.
            Décision globale réservée au chef d'équipe (un délégué ne fait pas
            avancer toute la surveillance). */}
        {sansEcarts && !estDelegataire && !redactionReadOnly && surveillance.statut === 'checklist_signee' && (
          <div className="card border-l-4 border-l-success">
            <div className="card-content p-5 flex flex-col sm:flex-row sm:items-center gap-4 justify-between">
              <div className="flex items-start gap-3">
                <CheckCircle className="w-6 h-6 text-success flex-shrink-0" />
                <div>
                  <p className="font-semibold text-foreground">Aucun écart constaté</p>
                  <p className="text-sm text-muted-foreground mt-0.5">
                    La checklist ne comporte aucun item NS/NV : il n'y a rien à rédiger.
                    L'étape « écarts » est sans objet — passez directement au rapport.
                  </p>
                </div>
              </div>
              <button onClick={handleEcartsSignes} className="btn btn-success gap-2 flex-shrink-0">
                Passer au rapport
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
        {sansEcarts && ['ecarts_signes', 'rapport_signe', 'lettre_signee', 'transmise', 'archivee'].includes(surveillance.statut) && (
          <div className="alert alert-success">
            <CheckCircle className="alert-icon h-4 w-4" />
            <span>
              Aucun écart constaté sur cette surveillance — l'étape « écarts » a été franchie sans rédaction.
            </span>
          </div>
        )}

        {/* Composant de rédaction */}
        <SurveillanceEcartsRedaction
          surveillanceId={surveillanceId}
          aerodromeId={surveillance.aerodrome_id}
          itemsNSNV={itemsNSNV}
          ecartsExistants={surveillanceEcarts}
          onSave={handleSaveEcarts}
          onSigner={estDelegataire ? undefined : handleEcartsSignes}
          userRole={user?.role || 'inspector'}
          surveillanceType={surveillance?.type}
          aerodromeCode={aerodrome?.code_oaci}
          ecartPrefix="SDT"
          readOnly={redactionReadOnly}
        />
      </div>
    </div>
  );
}
