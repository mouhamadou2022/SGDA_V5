// components/modules/charge-travail/ChargeTravailModule.tsx
// ✅ CDC 5.19 - Charge de Travail
// ✅ Onglet "Ma Charge" basé sur l'inspecteur connecté
// ✅ Tâches groupées par : En retard / En cours / Terminé
// ✅ Filtres sur une seule ligne (style Planning)
// ✅ Design system premium - classes harmonisées

'use client';

import React, { useState, useMemo, useEffect } from 'react';
import {
  ListTodo,
  Clock,
  AlertCircle,
  CheckCircle2,
  TrendingUp,
  Calendar,
  User,
  Filter,
  Search,
  Download,
  Eye,
  ExternalLink,
  Activity,
  Flame,
  Briefcase,
  FileText,
  AlertTriangle,
  Gauge,
  X,
  Users,
  BarChart3,
  GitMerge,
} from 'lucide-react';
import { Card } from '@/components/ui/card';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { FormShell } from '@/components/ui/FormShell';
import { useAppStore } from '@/lib/store';
import { AccordionSection, AccordionGroup } from '@/components/ui/AccordionSection';
import { ModuleHeader } from '@/components/layout/ModuleHeader';
import {
  chargeUtils,
  Tache,
  normaliserStatutDisponibilite,
  LIBELLES_DISPONIBILITE,
  type StatutDisponibiliteInspecteur,
} from '@/lib/chargeUtils';
import { lierInspecteur } from '@/lib/workflow/continuiteSuivi';
import { AuthUser } from '@/lib/auth';
import { confirmDialog } from '@/lib/confirmDialog';
import { ConflictsView } from './ConflictsView';
import { RapportMensuel } from './RapportMensuel';

const focusClass = "focus:outline-none focus:shadow-[0_0_0_2px_var(--s-accent)] focus:border-transparent transition-all";
const selectStyle = {
  backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='14' viewBox='0 0 24 24' fill='none' stroke='%2394a3b8' stroke-width='2'%3E%3Cpolyline points='6 9 12 15 18 9'/%3E%3C/svg%3E")`,
  backgroundPosition: 'right 0.75rem center',
  backgroundRepeat: 'no-repeat',
};

interface ChargeTravailModuleProps {
  user: AuthUser;
}

type MainTab = 'ma_charge' | 'equipe' | 'conflits' | 'rapport' | 'stats';

type NiveauCarte = 'danger' | 'primary' | 'none' | 'success';

const STATUT_SECTIONS = [
  { key: 'en_retard', label: 'En retard', badgeClass: 'badge danger animate-pulse', levelColor: 'danger' as NiveauCarte, bgClass: 'bg-danger-soft', iconClass: 'text-danger', Icon: Flame },
  { key: 'en_cours',  label: 'En cours',  badgeClass: 'badge primary',              levelColor: 'primary' as NiveauCarte, bgClass: 'bg-brand-soft', iconClass: 'text-brand', Icon: Clock },
  { key: 'a_faire',   label: 'À faire',   badgeClass: 'badge neutral',              levelColor: 'none' as NiveauCarte, bgClass: 'bg-muted/20', iconClass: 'text-muted-foreground', Icon: ListTodo },
  { key: 'termine',   label: 'Terminé',   badgeClass: 'badge success',              levelColor: 'success' as NiveauCarte, bgClass: 'bg-success-soft', iconClass: 'text-success', Icon: CheckCircle2 },
] as const;

export default function ChargeTravailModule({ user }: ChargeTravailModuleProps) {
  const userRole = user.role;
  const userId   = user.id;

  const surveillances = useAppStore(s => s.surveillances)
  const ecarts = useAppStore(s => s.ecarts)
  const evenements = useAppStore(s => s.evenements)
  const dossiers = useAppStore(s => s.dossiers)
  const formations = useAppStore(s => s.formations)
  const aerodromes = useAppStore(s => s.aerodromes)
  const utilisateurs = useAppStore(s => s.utilisateurs);
  const inspecteurs = useAppStore(s => s.inspecteurs);

  const isAdminRole = ['admin', 'dg_anacim'].includes(userRole);

  const updateSurveillance = useAppStore(s => s.updateSurveillance);
  const updateEcart = useAppStore(s => s.updateEcart);
  const updateEvenement = useAppStore(s => s.updateEvenement);
  const updateAssignment = useAppStore(s => s.updateAssignment);
  const updateFormation = useAppStore(s => s.updateFormation);
  const addNotification = useAppStore(s => s.addNotification);
  const setActiveModule = useAppStore(s => s.setActiveModule);

  // Disponibilité des inspecteurs (fiche inspecteur : en service / congé /
  // mission / absent). Source unique : lierInspecteur (utilisateur → fiche).
  const fichesParUtilisateur = useMemo(() => {
    const map = new Map<string, { statut: StatutDisponibiliteInspecteur | 'inconnu'; disponible: boolean }>();
    for (const u of utilisateurs || []) {
      const fiche = lierInspecteur(u, inspecteurs || []);
      const statut = normaliserStatutDisponibilite(fiche?.statut);
      map.set(u.id, { statut, disponible: statut === 'en_service' || statut === 'inconnu' });
    }
    return map;
  }, [utilisateurs, inspecteurs]);

  const utilisateurConnecte = (utilisateurs || []).find(u =>
    u.id === userId || (!!user.email && u.email?.toLowerCase() === user.email.toLowerCase()),
  );
  const disponibiliteConnectee = fichesParUtilisateur.get(utilisateurConnecte?.id || userId) || { statut: 'inconnu' as const, disponible: true };

  const getDisponibilite = (utilisateurId: string) =>
    fichesParUtilisateur.get(utilisateurId) || { statut: 'inconnu' as const, disponible: true };

  const badgeDisponibilite = (statut: StatutDisponibiliteInspecteur | 'inconnu') => {
    switch (statut) {
      case 'en_service': return { label: LIBELLES_DISPONIBILITE.en_service, className: 'badge success' };
      case 'en_conge': return { label: LIBELLES_DISPONIBILITE.en_conge, className: 'badge warning' };
      case 'en_mission': return { label: LIBELLES_DISPONIBILITE.en_mission, className: 'badge primary' };
      case 'absent': return { label: LIBELLES_DISPONIBILITE.absent, className: 'badge danger' };
      default: return { label: LIBELLES_DISPONIBILITE.inconnu, className: 'badge neutral' };
    }
  };

  // Onglet principal
  const [mainTab, setMainTab] = useState<MainTab>(isAdminRole ? 'equipe' : 'ma_charge');

  // Filtres Ma Charge
  const [searchMC, setSearchMC]   = useState('');
  const [filtersMC, setFiltersMC] = useState({ type: 'tous', priorite: 'tous' });
  const [periodeMC, setPeriodeMC]  = useState(30);

  // Filtres Équipe
  const [searchEq, setSearchEq]   = useState('');
  const [filtersEq, setFiltersEq] = useState({ type: 'tous', priorite: 'tous', statut: 'tous', inspecteur: 'tous' });
  const [periode, setPeriode]      = useState(30);

  // Modal détail inspecteur
  const [selectedInspecteur, setSelectedInspecteur] = useState<string | null>(null);
  const [showDetails, setShowDetails]               = useState(false);
  const [detailTab, setDetailTab]                   = useState<'liste' | 'stats'>('liste');

  // ─── Génération de toutes les tâches ────────────────────────────────────────
  const toutesTaches = useMemo(() => {
    const taches: Tache[] = [];

    surveillances?.forEach(s => {
      if (s.equipe_ids?.length) {
        s.equipe_ids.forEach(inspId => {
          const t = chargeUtils.surveillanceVersTache(s, aerodromes);
          taches.push({ ...t, id: `${t.id}-${inspId}`, lien_id: inspId });
        });
      }
    });

    ecarts?.forEach(e => {
      if (e.inspecteur_ref_id) {
        taches.push({ ...chargeUtils.ecartVersTache(e, aerodromes), lien_id: e.inspecteur_ref_id });
      }
      // Tâches d'évaluation pour l'inspecteur
      const tachePAC = chargeUtils.ecartVersTacheEvaluationPAC(e, aerodromes)
      if (tachePAC && e.inspecteur_ref_id) {
        taches.push({ ...tachePAC, lien_id: e.inspecteur_ref_id })
      }
      const tachePreuves = chargeUtils.ecartVersTacheValidationPreuves(e, aerodromes)
      if (tachePreuves && e.inspecteur_ref_id) {
        taches.push({ ...tachePreuves, lien_id: e.inspecteur_ref_id })
      }
    });

    evenements?.forEach(e => {
      if (e.inspecteur_id) {
        taches.push({ ...chargeUtils.evenementVersTache(e, aerodromes), lien_id: e.inspecteur_id });
      }
    });

    dossiers?.forEach(d => {
      if (d.assignments?.length) {
        d.assignments.forEach(a => {
          taches.push(chargeUtils.dossierVersTache(d, aerodromes, a));
        });
      } else if (d.inspecteur_id) {
        taches.push(chargeUtils.dossierVersTache(d, aerodromes));
      }
    });

    formations?.forEach(f => {
      (f.participants || []).forEach(inspId => {
        if (f.statut === 'planifiee' || f.statut === 'en_cours') {
          taches.push({
            id: `fmt-${f.id}-${inspId}`,
            type: 'formation',
            titre: `Formation : ${f.titre}`,
            description: f.objectifs,
            priorite: 'moyenne',
            statut: f.statut === 'planifiee' ? 'a_faire' : 'en_cours',
            date_echeance: f.date,
            date_debut: f.date,
            temps_estime: f.duree_heures,
            temps_passe: 0,
            progression: 0,
            aerodrome_id: undefined,
            lien_id: inspId,
            source_id: f.id,
          });
        }
      });
    });

    return taches;
  }, [surveillances, ecarts, evenements, dossiers, formations, aerodromes]);

  // ─── Tâches "Ma Charge" (inspecteur connecté) ───────────────────────────────
  const tachesMaCharge = useMemo(() => {
    const now = new Date();
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() + periodeMC);
    return toutesTaches.filter(t => {
      if (t.lien_id !== userId) return false;
      if (filtersMC.type !== 'tous' && t.type !== filtersMC.type) return false;
      if (filtersMC.priorite !== 'tous' && t.priorite !== filtersMC.priorite) return false;
      if (searchMC) {
        const term = searchMC.toLowerCase();
        if (!t.titre.toLowerCase().includes(term) && !t.description.toLowerCase().includes(term)) return false;
      }
      const d = new Date(t.date_echeance);
      // Échéances passées INCLUSES : ce sont les tâches en souffrance (sinon
      // la section « En retard » et son KPI restaient structurellement vides).
      if (d > cutoff) return false;
      return true;
    });
  }, [toutesTaches, userId, filtersMC, searchMC, periodeMC]);

  // Grouper par statut pour "Ma Charge"
  const tachesParStatutMC = useMemo(() => {
    const grouped: Record<string, Tache[]> = { en_retard: [], en_cours: [], a_faire: [], termine: [] };
    tachesMaCharge.forEach(t => {
      if (grouped[t.statut]) grouped[t.statut].push(t);
      else grouped['a_faire'].push(t);
    });
    return grouped;
  }, [tachesMaCharge]);

  // KPIs Ma Charge
  const kpisMC = useMemo(() => ({
    total:    tachesMaCharge.length,
    en_cours: tachesParStatutMC.en_cours.length,
    en_retard: tachesParStatutMC.en_retard.length,
    termine:  tachesParStatutMC.termine.length,
    progression: tachesMaCharge.length > 0
      ? Math.round((tachesParStatutMC.termine.length / tachesMaCharge.length) * 100)
      : 0,
  }), [tachesMaCharge, tachesParStatutMC]);

  // ─── Tâches Équipe ──────────────────────────────────────────────────────────
  const tachesEquipe = useMemo(() => {
    const debut = new Date();
    const fin   = new Date();
    fin.setDate(fin.getDate() + periode);
    return toutesTaches.filter(t => {
      const d = new Date(t.date_echeance);
      // Idem Ma Charge : le passé = en souffrance, jamais exclu.
      if (d > fin) return false;
      if (filtersEq.inspecteur !== 'tous' && t.lien_id !== filtersEq.inspecteur) return false;
      if (filtersEq.type      !== 'tous' && t.type     !== filtersEq.type)      return false;
      if (filtersEq.priorite  !== 'tous' && t.priorite !== filtersEq.priorite)  return false;
      if (filtersEq.statut    !== 'tous' && t.statut   !== filtersEq.statut)    return false;
      if (searchEq) {
        const term = searchEq.toLowerCase();
        if (!t.titre.toLowerCase().includes(term) && !t.description.toLowerCase().includes(term)) return false;
      }
      return true;
    });
  }, [toutesTaches, filtersEq, searchEq, periode]);

  const tachesParInspecteur = useMemo(() => {
    const grouped: Record<string, Tache[]> = {};
    tachesEquipe.forEach(t => {
      if (!grouped[t.lien_id]) grouped[t.lien_id] = [];
      grouped[t.lien_id].push(t);
    });
    return grouped;
  }, [tachesEquipe]);

  const charges = useMemo(() => {
    const inspecteursList = utilisateurs?.filter(u => u.role === 'inspector' || u.role === 'admin') || [];
    return inspecteursList.map(ins => {
      const taches = tachesParInspecteur[ins.id] || [];
      const dispo = fichesParUtilisateur.get(ins.id);
      return chargeUtils.calculerChargeInspecteur(
        ins.id,
        `${ins.prenom} ${ins.nom}`,
        taches,
        periode,
        { statutDisponibilite: dispo?.statut },
      );
    }).filter(c => c.total_taches > 0);
  }, [tachesParInspecteur, utilisateurs, periode, fichesParUtilisateur]);

  const inspecteursIndisponibles = useMemo(
    () => charges.filter(c => c.disponible === false),
    [charges],
  );

  const statsGlobales = useMemo(() => chargeUtils.calculerStatistiquesGlobales(charges), [charges]);

  // Liste complète des inspecteurs pour le filtre (indépendante des filtres
  // appliqués, sinon le sélecteur se réduit à sa propre sélection).
  const inspecteursOptions = useMemo(
    () => (utilisateurs || []).filter(u => ['inspector', 'admin'].includes(u.role) && u.statut === 'actif'),
    [utilisateurs],
  );

  // ─── Helpers ────────────────────────────────────────────────────────────────
  const getPrioriteBadge = (priorite: string) => {
    const v: Record<string, { label: string; className: string }> = {
      critique: { label: 'Critique', className: 'badge danger animate-pulse' },
      haute:    { label: 'Haute',    className: 'badge warning' },
      moyenne:  { label: 'Moyenne',  className: 'badge teal' },
      basse:    { label: 'Basse',    className: 'badge neutral' },
    };
    return v[priorite] || v.moyenne;
  };

  const getStatutBadge = (statut: string) => {
    const v: Record<string, { label: string; className: string }> = {
      a_faire:   { label: 'À faire',   className: 'badge neutral' },
      en_cours:  { label: 'En cours',  className: 'badge primary' },
      termine:   { label: 'Terminé',   className: 'badge success' },
      en_retard: { label: 'En retard', className: 'badge danger animate-pulse' },
    };
    return v[statut] || v.a_faire;
  };

  const getChargeProgressClass = (charge: number) =>
    charge >= 80 ? 'progress-critique' : charge >= 60 ? 'progress-eleve' : 'progress-moyen';

  const getTypeIcon = (type: string) => {
    switch (type) {
      case 'surveillance': return <Eye className="w-4 h-4" />;
      case 'ecart':        return <AlertCircle className="w-4 h-4" />;
      case 'evenement':    return <AlertTriangle className="w-4 h-4" />;
      case 'dossier':      return <Briefcase className="w-4 h-4" />;
      case 'formation':    return <Activity className="w-4 h-4" />;
      default:             return <FileText className="w-4 h-4" />;
    }
  };

  const getInitials = (nom: string) => nom.split(' ').map(w => w[0] || '').join('').slice(0, 2).toUpperCase();

  const handleExport = () => {
    const csv = charges.map(c =>
      `${c.inspecteur_nom};${c.total_taches};${c.taches_par_statut.a_faire};${c.taches_par_statut.en_cours};${c.taches_par_statut.termine};${c.taches_par_statut.en_retard};${c.charge}%;${c.progression_globale}%`
    ).join('\n');
    const blob = new Blob([`Inspecteur;Total;À faire;En cours;Terminé;En retard;Charge;Progression\n${csv}`], { type: 'text/csv' });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement('a');
    a.href = url; a.download = `charge_travail_${new Date().toISOString().split('T')[0]}.csv`; a.click();
    URL.revokeObjectURL(url);
  };

  const moduleSourceTache = (tache: Tache): string => {
    switch (tache.type) {
      case 'surveillance': return 'surveillance';
      case 'ecart': return 'plans-actions';
      case 'evenement': return 'evenements';
      case 'dossier': return 'dossiers';
      case 'formation': return 'formation';
      default: return 'charge';
    }
  };

  const ouvrirSourceTache = (tache: Tache) => {
    setActiveModule(moduleSourceTache(tache));
  };

  // Les tâches d'évaluation PAC / validation de preuves suivent le workflow
  // métier : on ouvre le module source, on ne clôture jamais l'écart ici.
  const estTacheWorkflow = (tache: Tache) =>
    tache.id.startsWith('eval-pac-') || tache.id.startsWith('val-preuves-');

  const handleMarkTermine = async (tache: Tache) => {
    if (estTacheWorkflow(tache)) {
      ouvrirSourceTache(tache);
      return;
    }
    const confirme = await confirmDialog({
      title: 'Marquer la tâche terminée',
      message: `« ${tache.titre} » sera marquée comme terminée. Cette action met à jour le statut de l’élément d’origine (surveillance, écart, événement, dossier ou formation).`,
      confirmLabel: 'Marquer terminé',
      variant: 'warning',
    });
    if (!confirme) return;

    switch (tache.type) {
      case 'surveillance': {
        const id = tache.source_id || tache.id.replace(/^surv-/, '');
        if (!id) return;
        updateSurveillance(id, { statut: 'transmise', progression: 100 });
        break;
      }
      case 'ecart': {
        const id = tache.source_id || tache.lien_id;
        if (!id) return;
        updateEcart(id, { statut: 'cloture', cloture_le: new Date().toISOString(), motif_cloture: 'resolu_normal' });
        break;
      }
      case 'evenement': {
        const id = tache.source_id || tache.id.replace(/^evt-/, '');
        if (!id) return;
        updateEvenement(id, { statut: 'cloture' });
        break;
      }
      case 'dossier': {
        // Clôture uniquement l'assignation de cet inspecteur : la validation
        // et la clôture du dossier restent à l'admin.
        if (!tache.dossier_id || !tache.assignment_id) {
          addNotification({
            user_id: userId, type: 'warning', title: 'Action impossible',
            message: 'Ce dossier ne possède pas d\'assignation à clôturer.', canal: 'in_app',
          });
          return;
        }
        const dossier = useAppStore.getState().dossiers.find(d => d.id === tache.dossier_id);
        const assignment = dossier?.assignments.find(a => a.id === tache.assignment_id);
        if (!assignment) {
          addNotification({
            user_id: userId, type: 'warning', title: 'Action impossible',
            message: 'Assignation introuvable.', canal: 'in_app',
          });
          return;
        }
        updateAssignment(tache.dossier_id, tache.assignment_id, {
          progression: 100,
          statut: 'en_validation',
          historique: [...assignment.historique, {
            date: new Date().toISOString(),
            action: 'Travail marqué terminé depuis la charge de travail',
            details: '',
          }],
        });
        break;
      }
      case 'formation': {
        const id = tache.source_id;
        if (!id) return;
        updateFormation(id, { statut: 'terminee' });
        break;
      }
    }
    addNotification({
      user_id: userId, type: 'success', title: 'Tâche terminée',
      message: `${tache.titre} marquée comme terminée.`, canal: 'in_app', data: { module: 'charge' },
    });
  };

  const selectedCharge = charges.find(c => c.inspecteur_id === selectedInspecteur);
  const nomConnecte    = `${user.prenom} ${user.nom}`.trim();

  // ─── Tableau de performance ──────────────────────────────────────────────────
  interface PerfRow {
    id: string; nom: string; poste: string; surveillancesCount: number;
    traites: number; enRetard: number; formationsCount: number; perfScore: number;
  }
  const [perfPage, setPerfPage] = useState(1)
  const PERF_PAGE_SIZE = 20
  const perfData = useMemo(() => {
    return (utilisateurs || [])
      .filter(u => ['inspector', 'admin'].includes(u.role) && u.statut === 'actif')
      .map(ins => {
        const maintenant = new Date()
        const assignmentsIns = (dossiers || []).flatMap(d =>
          (d.assignments || [])
            .filter(a => a.inspecteur_id === ins.id)
            .map(a => ({ dossier: d, assignment: a }))
        )
        const legacyDossiers = (dossiers || []).filter(d => !d.assignments?.length && d.inspecteur_id === ins.id)
        const totalDossiers = assignmentsIns.length + legacyDossiers.length
        const traites = assignmentsIns.filter(({ assignment }) =>
          assignment.statut === 'termine' || assignment.statut === 'valide'
        ).length + legacyDossiers.filter(d => d.statut === 'termine').length
        const enRetard = assignmentsIns.filter(({ dossier, assignment }) =>
          assignment.statut !== 'termine' && assignment.statut !== 'valide' && new Date(dossier.date_limite) < maintenant
        ).length + legacyDossiers.filter(d => d.statut === 'en_cours' && new Date(d.date_limite) < maintenant).length
        const surveillancesIns = (surveillances || []).filter(s => (s.equipe_ids || []).includes(ins.id) && s.statut === 'transmise')
        const formationsIns = (formations || []).filter(f => (f.participants || []).includes(ins.id))
        const perfScore = totalDossiers > 0 ? Math.round((traites / (traites + enRetard || 1)) * 50 + Math.min(surveillancesIns.length * 10, 30) + Math.min(formationsIns.length * 5, 20)) : 50
        return { id: ins.id, nom: `${ins.prenom} ${ins.nom}`, poste: ins.poste || 'inspecteur', surveillancesCount: surveillancesIns.length, traites, enRetard, formationsCount: formationsIns.length, perfScore }
      })
  }, [utilisateurs, dossiers, surveillances, formations])
  const perfPaginated = useMemo(() => {
    const start = (perfPage - 1) * PERF_PAGE_SIZE
    return perfData.slice(start, start + PERF_PAGE_SIZE)
  }, [perfData, perfPage])
  useEffect(() => setPerfPage(1), [searchEq, filtersEq])
  const perfColumns: Column<PerfRow>[] = [
    { key: 'nom', header: 'Inspecteur', render: (r) => <span className="font-medium">{r.nom}</span> },
    { key: 'poste', header: 'Poste', render: (r) => <span className="text-xs capitalize">{r.poste}</span> },
    { key: 'surveillances', header: 'Surveillances', render: (r) => <span>{r.surveillancesCount}</span> },
    { key: 'traites', header: 'Dossiers traités', render: (r) => <span>{r.traites}</span> },
    { key: 'enRetard', header: 'En retard', render: (r) => <span className={r.enRetard > 0 ? 'badge danger' : 'badge success'}>{r.enRetard}</span> },
    { key: 'formations', header: 'Formations', render: (r) => <span>{r.formationsCount}</span> },
    { key: 'perfScore', header: 'Score', render: (r) => (
      <div className="flex items-center gap-2">
        <div className="progress w-16 h-1.5">
          <div className={`progress-bar ${r.perfScore >= 70 ? '' : r.perfScore >= 40 ? 'bg-warning' : 'bg-danger'}`} style={{ width: `${r.perfScore}%` }} />
        </div>
        <span className="text-xs">{r.perfScore}%</span>
      </div>
    )},
  ]

  // ─── Render ─────────────────────────────────────────────────────────────────
  return (
    <div className="space-y-6 animate-fade-in" data-role={userRole} data-module="charge-travail">

      {/* EN-TÊTE */}
      <ModuleHeader
        icon={<ListTodo />}
        title="Charge de Travail"
        description={
          mainTab === 'ma_charge'
            ? `Ma charge personnelle — ${nomConnecte} · ${LIBELLES_DISPONIBILITE[disponibiliteConnectee.statut]}`
            : mainTab === 'equipe'
              ? 'Suivi de la charge des inspecteurs et répartition des tâches'
              : mainTab === 'conflits'
                ? 'Chevauchements de missions dans le planning'
                : mainTab === 'rapport'
                  ? 'Récapitulatif mensuel d’activité par inspecteur'
                  : 'Statistiques et performance de l’équipe'
        }
        actions={
          <div className="flex items-center gap-3">
            <div className="view-toggle flex-wrap" role="group" aria-label="Vues du module Charge de travail">
              <button
                type="button"
                className={mainTab === 'ma_charge' ? 'active' : ''}
                aria-pressed={mainTab === 'ma_charge'}
                onClick={() => setMainTab('ma_charge')}
              >
                <User className="w-4 h-4" />
                <span>Ma Charge</span>
              </button>
              {isAdminRole && (
                <button
                  type="button"
                  className={mainTab === 'equipe' ? 'active' : ''}
                  aria-pressed={mainTab === 'equipe'}
                  onClick={() => setMainTab('equipe')}
                >
                  <Users className="w-4 h-4" />
                  <span>Équipe</span>
                </button>
              )}
              {isAdminRole && (
                <button
                  type="button"
                  className={mainTab === 'conflits' ? 'active' : ''}
                  aria-pressed={mainTab === 'conflits'}
                  onClick={() => setMainTab('conflits')}
                >
                  <GitMerge className="w-4 h-4" />
                  <span>Conflits</span>
                </button>
              )}
              {isAdminRole && (
                <button
                  type="button"
                  className={mainTab === 'rapport' ? 'active' : ''}
                  aria-pressed={mainTab === 'rapport'}
                  onClick={() => setMainTab('rapport')}
                >
                  <FileText className="w-4 h-4" />
                  <span>Rapport mensuel</span>
                </button>
              )}
              <button
                type="button"
                className={mainTab === 'stats' ? 'active' : ''}
                aria-pressed={mainTab === 'stats'}
                onClick={() => setMainTab('stats')}
              >
                <BarChart3 className="w-4 h-4" />
                <span>Stats</span>
              </button>
            </div>
          </div>
        }
      />

      {/* ══════════════════════════ MA CHARGE ══════════════════════════════════ */}
      {mainTab === 'ma_charge' && (
        <>
          {!disponibiliteConnectee.disponible && (
            <div role="status" aria-live="polite" className="flex items-start gap-2 rounded-xl border border-warning/30 bg-warning-soft px-4 py-3 text-sm text-foreground">
              <AlertTriangle className="w-4 h-4 text-warning mt-0.5 shrink-0" aria-hidden="true" />
              <span>
                Disponibilité déclarée : <strong>{LIBELLES_DISPONIBILITE[disponibiliteConnectee.statut]}</strong>.
                Votre capacité est considérée comme nulle sur la période — signalez vos tâches en cours pour réaffectation.
              </span>
            </div>
          )}

          {/* KPIs personnels */}
          <div className="kpi-grid">
            <div className="kpi-card animate-fade-up" style={{ animationDelay: '0.05s' }}>
              <div className="kpi-icon bg-brand-soft"><ListTodo className="w-5 h-5 text-brand" /></div>
              <div className="kpi-content">
                <div className="kpi-label">Total tâches</div>
                <div className="kpi-value">{kpisMC.total}</div>
              </div>
            </div>
            <div className="kpi-card animate-fade-up" style={{ animationDelay: '0.1s' }}>
              <div className="kpi-icon bg-danger-soft"><Flame className="w-5 h-5 text-danger" /></div>
              <div className="kpi-content">
                <div className="kpi-label text-danger">En retard</div>
                <div className="kpi-value text-danger">{kpisMC.en_retard}</div>
              </div>
            </div>
            <div className="kpi-card animate-fade-up" style={{ animationDelay: '0.15s' }}>
              <div className="kpi-icon bg-brand-soft"><Clock className="w-5 h-5 text-brand" /></div>
              <div className="kpi-content">
                <div className="kpi-label">En cours</div>
                <div className="kpi-value">{kpisMC.en_cours}</div>
              </div>
            </div>
            <div className="kpi-card animate-fade-up" style={{ animationDelay: '0.2s' }}>
              <div className="kpi-icon bg-success-soft"><CheckCircle2 className="w-5 h-5 text-success" /></div>
              <div className="kpi-content">
                <div className="kpi-label">Terminé</div>
                <div className="kpi-value">{kpisMC.termine}</div>
              </div>
            </div>
            <div className="kpi-card animate-fade-up" style={{ animationDelay: '0.25s' }}>
              <div className="kpi-icon bg-success-soft"><TrendingUp className="w-5 h-5 text-success" /></div>
              <div className="kpi-content">
                <div className="kpi-label">Progression</div>
                <div className="kpi-value">{kpisMC.progression}%</div>
                <div className="progress h-1.5 mt-2">
                  <div className="progress-bar progress-moyen" style={{ width: `${kpisMC.progression}%` }} />
                </div>
              </div>
            </div>
          </div>

          {/* Filtres — une seule ligne, style Planning */}
          <Card className="border-brand/20 bg-brand-soft/30 animate-fade-up" style={{ animationDelay: '0.3s' }} icon={<Filter className="w-4 h-4 text-brand" />} title="Filtres & recherche">
            <div className="flex flex-wrap items-center gap-3">
              {/* Période */}
              <select
                aria-label="Période analysée"
                className={`h-10 px-3 pr-8 rounded-xl border border-border bg-background text-foreground text-sm cursor-pointer appearance-none ${focusClass}`}
                style={selectStyle}
                value={periodeMC.toString()}
                onChange={e => setPeriodeMC(parseInt(e.target.value))}
              >
                <option value="7">7 jours</option>
                <option value="15">15 jours</option>
                <option value="30">30 jours</option>
                <option value="60">60 jours</option>
              </select>
              {/* Recherche */}
              <div className="flex-1 min-w-[200px] relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <input aria-label="Rechercher une tâche..."
                  type="text"
                  placeholder="Rechercher une tâche..."
                  value={searchMC}
                  onChange={e => setSearchMC(e.target.value)}
                  className={`w-full h-10 pl-9 pr-3 rounded-xl border border-border bg-background text-foreground placeholder:text-muted-foreground text-sm ${focusClass}`}
                />
              </div>
              {/* Type */}
              <select
                aria-label="Filtrer par type"
                className={`h-10 px-3 pr-8 rounded-xl border border-border bg-background text-foreground text-sm cursor-pointer appearance-none ${focusClass}`}
                style={selectStyle}
                value={filtersMC.type}
                onChange={e => setFiltersMC(f => ({ ...f, type: e.target.value }))}
              >
                <option value="tous">Tous types</option>
                <option value="surveillance">Surveillances</option>
                <option value="ecart">Écarts</option>
                <option value="evenement">Événements</option>
                <option value="dossier">Dossiers</option>
                <option value="formation">Formations</option>
              </select>
              {/* Priorité */}
              <select
                aria-label="Filtrer par priorité"
                className={`h-10 px-3 pr-8 rounded-xl border border-border bg-background text-foreground text-sm cursor-pointer appearance-none ${focusClass}`}
                style={selectStyle}
                value={filtersMC.priorite}
                onChange={e => setFiltersMC(f => ({ ...f, priorite: e.target.value }))}
              >
                <option value="tous">Toutes priorités</option>
                <option value="critique">Critique</option>
                <option value="haute">Haute</option>
                <option value="moyenne">Moyenne</option>
                <option value="basse">Basse</option>
              </select>
              {/* Reset */}
              {(searchMC || filtersMC.type !== 'tous' || filtersMC.priorite !== 'tous') && (
                <button
                  className="action-button hover:text-danger hover:bg-danger/10 transition-all duration-200"
                  onClick={() => { setSearchMC(''); setFiltersMC({ type: 'tous', priorite: 'tous' }); }}
                  aria-label="Réinitialiser les filtres" title="Réinitialiser les filtres"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </Card>

          {/* Sections par statut */}
          {tachesMaCharge.length === 0 ? (
            <div className="card animate-fade-up" style={{ animationDelay: '0.35s' }}>
              <div className="card-content py-16 text-center">
                <CheckCircle2 className="w-12 h-12 text-success mx-auto mb-4 opacity-50" />
                <p className="text-foreground font-medium">Aucune tâche pour cette période</p>
                <p className="text-muted text-sm mt-1">Les tâches qui vous sont assignées apparaîtront ici.</p>
              </div>
            </div>
          ) : (
            <div className="animate-fade-up" style={{ animationDelay: '0.35s' }}>
            <AccordionGroup spacing="md">
              {STATUT_SECTIONS.map(section => {
                const tachesSection = tachesParStatutMC[section.key as keyof typeof tachesParStatutMC] || [];
                if (tachesSection.length === 0) return null;
                const SectionIcon = section.Icon;
                return (
                  <AccordionSection
                    key={section.key}
                    icon={<div className={`p-2 rounded-lg ${section.bgClass}`}><SectionIcon className={`w-4 h-4 ${section.iconClass}`} /></div>}
                    title={section.label}
                    badges={<span className={section.badgeClass}>{tachesSection.length}</span>}
                  >
                    {tachesSection.map((tache, idx) => {
                      const priorite  = getPrioriteBadge(tache.priorite);
                      const statut    = getStatutBadge(tache.statut);
                      const aerodrome = aerodromes.find(a => a.id === tache.aerodrome_id);
                      return (
                        <Card
                          key={tache.id}
                          variant="level"
                          levelColor={section.levelColor}
                          size="sm"
                          className="animate-fade-up"
                          style={{ animationDelay: `${idx * 0.03}s` }}
                        >
                          <div className="flex items-start gap-3">
                            <div className={`p-2 rounded-lg ${section.bgClass} flex-shrink-0`}>
                              {getTypeIcon(tache.type)}
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2 mb-1 flex-wrap">
                                <span className="font-medium text-foreground">{tache.titre}</span>
                                <span className={priorite.className}>{priorite.label}</span>
                                <span className={statut.className}>{statut.label}</span>
                              </div>
                              <p className="text-xs text-muted-foreground mb-2">{tache.description}</p>
                              <div className="flex items-center gap-4 text-xs text-muted-foreground flex-wrap">
                                <span className="flex items-center gap-1"><Calendar className="w-3 h-3" aria-hidden="true" />Échéance : {tache.date_echeance ? new Date(tache.date_echeance).toLocaleDateString('fr-FR') : '-'}</span>
                                <span className="flex items-center gap-1"><Clock className="w-3 h-3" aria-hidden="true" />{chargeUtils.formatTemps(tache.temps_estime)}</span>
                                {aerodrome && <span className="code-oaci-badge">{aerodrome.code_oaci}</span>}
                              </div>
                              {tache.progression > 0 && (
                                <div className="mt-2 w-40">
                                  <div className="flex justify-between text-xs mb-1"><span className="text-muted-foreground">Progression</span><span className="font-medium">{tache.progression}%</span></div>
                                  <div className="progress h-1.5"><div className="progress-bar" style={{ width: `${tache.progression}%` }} /></div>
                                </div>
                              )}
                            </div>
                            <div className="flex items-center gap-1 flex-shrink-0">
                              <button
                                type="button"
                                className="action-button hover:text-brand hover:bg-brand/10 transition-all duration-200"
                                aria-label={`Ouvrir dans le module ${moduleSourceTache(tache)}`}
                                title="Ouvrir dans le module source"
                                onClick={() => ouvrirSourceTache(tache)}
                              >
                                <ExternalLink className="w-4 h-4" />
                              </button>
                              {tache.statut !== 'termine' && !estTacheWorkflow(tache) && (
                                <button
                                  type="button"
                                  className="action-button hover:text-success hover:bg-success/10 transition-all duration-200"
                                  aria-label="Marquer terminé"
                                  title="Marquer terminé"
                                  onClick={() => { void handleMarkTermine(tache); }}
                                >
                                  <CheckCircle2 className="w-4 h-4" />
                                </button>
                              )}
                            </div>
                          </div>
                        </Card>
                      );
                    })}
                  </AccordionSection>
                );
              })}
            </AccordionGroup>
            </div>
          )}
        </>
      )}

      {/* ══════════════════════════ ÉQUIPE ═════════════════════════════════════ */}
      {mainTab === 'equipe' && isAdminRole && (
        <>
          {/* KPIs globaux */}
          <div className="kpi-grid">
            <div className="kpi-card animate-fade-up" style={{ animationDelay: '0.05s' }}>
              <div className="kpi-icon"><ListTodo /></div>
              <div className="kpi-content"><div className="kpi-label">Total tâches</div><div className="kpi-value">{statsGlobales.total_taches}</div></div>
            </div>
            <div className="kpi-card animate-fade-up" style={{ animationDelay: '0.1s' }}>
              <div className="kpi-icon"><AlertCircle /></div>
              <div className="kpi-content"><div className="kpi-label text-danger">En retard</div><div className="kpi-value text-danger">{statsGlobales.total_en_retard}</div></div>
            </div>
            <div className="kpi-card animate-fade-up" style={{ animationDelay: '0.15s' }}>
              <div className="kpi-icon"><Gauge /></div>
              <div className="kpi-content">
                <div className="kpi-label">Charge moyenne</div>
                <div className="kpi-value">{statsGlobales.charge_moyenne}%</div>
                <div className="progress h-1.5 mt-2">
                  <div className={`progress-bar ${getChargeProgressClass(statsGlobales.charge_moyenne)}`} style={{ width: `${statsGlobales.charge_moyenne}%` }} />
                </div>
              </div>
            </div>
            <div className="kpi-card animate-fade-up" style={{ animationDelay: '0.2s' }}>
              <div className="kpi-icon"><CheckCircle2 /></div>
              <div className="kpi-content"><div className="kpi-label">Progression</div><div className="kpi-value">{statsGlobales.progression_moyenne}%</div></div>
            </div>
          </div>

          {/* Filtres équipe — une seule ligne, style Planning */}
          <Card className="border-brand/20 bg-brand-soft/30 animate-fade-up" style={{ animationDelay: '0.25s' }} icon={<Filter className="w-4 h-4 text-brand" />} title="Filtres & recherche">
            <div className="flex flex-wrap items-center gap-3">
              <select
                aria-label="Période analysée"
                className={`h-10 px-3 pr-8 rounded-xl border border-border bg-background text-foreground text-sm cursor-pointer appearance-none ${focusClass}`}
                style={selectStyle}
                value={periode.toString()}
                onChange={e => setPeriode(parseInt(e.target.value))}
              >
                <option value="7">7 jours</option>
                <option value="15">15 jours</option>
                <option value="30">30 jours</option>
                <option value="60">60 jours</option>
              </select>
              <button className="btn btn-secondary h-7 px-2.5 text-xs gap-1.5" onClick={handleExport} title="Exporter le rapport">
                <Download className="w-3.5 h-3.5 text-brand" />
                Rapport
              </button>
              <div className="w-px h-6 bg-border" />
              <div className="flex-1 min-w-[200px] relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <input aria-label="Rechercher une tâche..."
                  type="text"
                  placeholder="Rechercher une tâche..."
                  value={searchEq}
                  onChange={e => setSearchEq(e.target.value)}
                  className={`w-full h-10 pl-9 pr-3 rounded-xl border border-border bg-background text-foreground placeholder:text-muted-foreground text-sm ${focusClass}`}
                />
              </div>
              <select
                aria-label="Filtrer par type"
                className={`h-10 px-3 pr-8 rounded-xl border border-border bg-background text-foreground text-sm cursor-pointer appearance-none ${focusClass}`}
                style={selectStyle}
                value={filtersEq.type}
                onChange={e => setFiltersEq(f => ({ ...f, type: e.target.value }))}
              >
                <option value="tous">Tous types</option>
                <option value="surveillance">Surveillances</option>
                <option value="ecart">Écarts</option>
                <option value="evenement">Événements</option>
                <option value="dossier">Dossiers</option>
                <option value="formation">Formations</option>
              </select>
              <select
                aria-label="Filtrer par priorité"
                className={`h-10 px-3 pr-8 rounded-xl border border-border bg-background text-foreground text-sm cursor-pointer appearance-none ${focusClass}`}
                style={selectStyle}
                value={filtersEq.priorite}
                onChange={e => setFiltersEq(f => ({ ...f, priorite: e.target.value }))}
              >
                <option value="tous">Toutes priorités</option>
                <option value="critique">Critique</option>
                <option value="haute">Haute</option>
                <option value="moyenne">Moyenne</option>
                <option value="basse">Basse</option>
              </select>
              <select
                aria-label="Filtrer par statut"
                className={`h-10 px-3 pr-8 rounded-xl border border-border bg-background text-foreground text-sm cursor-pointer appearance-none ${focusClass}`}
                style={selectStyle}
                value={filtersEq.statut}
                onChange={e => setFiltersEq(f => ({ ...f, statut: e.target.value }))}
              >
                <option value="tous">Tous statuts</option>
                <option value="a_faire">À faire</option>
                <option value="en_cours">En cours</option>
                <option value="termine">Terminé</option>
                <option value="en_retard">En retard</option>
              </select>
              <select
                aria-label="Filtrer par inspecteur"
                className={`h-10 px-3 pr-8 rounded-xl border border-border bg-background text-foreground text-sm cursor-pointer appearance-none ${focusClass}`}
                style={selectStyle}
                value={filtersEq.inspecteur}
                onChange={e => setFiltersEq(f => ({ ...f, inspecteur: e.target.value }))}
              >
                <option value="tous">Tous les inspecteurs</option>
                {inspecteursOptions.map(u => (
                  <option key={u.id} value={u.id}>{u.prenom} {u.nom}</option>
                ))}
              </select>
              {(searchEq || filtersEq.type !== 'tous' || filtersEq.priorite !== 'tous' || filtersEq.statut !== 'tous' || filtersEq.inspecteur !== 'tous') && (
                <button
                  className="action-button hover:text-danger hover:bg-danger/10 transition-all duration-200"
                  onClick={() => { setSearchEq(''); setFiltersEq({ type: 'tous', priorite: 'tous', statut: 'tous', inspecteur: 'tous' }); }}
                  aria-label="Réinitialiser les filtres" title="Réinitialiser les filtres"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </Card>

          {/* Alerte disponibilité : inspecteurs absents/congé/mission avec tâches */}
          {inspecteursIndisponibles.length > 0 && (
            <div role="status" aria-live="polite" className="flex items-start gap-2 rounded-xl border border-warning/30 bg-warning-soft px-4 py-3 text-sm text-foreground">
              <AlertTriangle className="w-4 h-4 text-warning mt-0.5 shrink-0" aria-hidden="true" />
              <div>
                <p className="font-medium">
                  {inspecteursIndisponibles.length} inspecteur(s) indisponible(s) avec des tâches sur la période
                </p>
                <p className="text-xs text-foreground/75 mt-0.5">
                  {inspecteursIndisponibles.map(c => {
                    const b = badgeDisponibilite(getDisponibilite(c.inspecteur_id).statut);
                    return `${c.inspecteur_nom} (${b.label})`;
                  }).join(' · ')} — envisagez une réaffectation des tâches actives.
                </p>
              </div>
            </div>
          )}

          {/* Cartes inspecteurs */}
          <div className="space-y-4">
            {charges.map((charge, idx) => {
              const dispo = getDisponibilite(charge.inspecteur_id);
              const badgeDispo = badgeDisponibilite(dispo.statut);
              const estIndisponible = !dispo.disponible;
              const isOverloaded = charge.charge >= 80;
              const initials = getInitials(charge.inspecteur_nom);
              const niveauCarte: 'danger' | 'warning' | 'primary' =
                estIndisponible
                  ? (charge.charge >= 80 || charge.taches_par_statut.en_retard > 0 ? 'danger' : 'warning')
                  : (charge.charge >= 80 ? 'danger' : 'primary');
              return (
                <Card
                  key={charge.inspecteur_id}
                  variant="level"
                  levelColor={niveauCarte}
                  className="animate-fade-up"
                  style={{ animationDelay: `${0.3 + idx * 0.05}s` }}
                >
                  <div>
                    <div className="flex items-start justify-between gap-4">
                      <div className="flex items-center gap-4">
                        <span className="w-12 h-12 rounded-full bg-brand !text-brand-foreground flex items-center justify-center text-xs font-bold shrink-0">{initials}</span>
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <h3 className="font-semibold text-foreground text-lg">{charge.inspecteur_nom}</h3>
                            <span className={badgeDispo.className}>{badgeDispo.label}</span>
                          </div>
                          <div className="flex items-center gap-2 mt-1 flex-wrap">
                            <span className="badge outline">{charge.total_taches} tâches</span>
                            {estIndisponible && (
                              <span className="text-[11px] text-warning font-medium">Capacité 0 sur la période</span>
                            )}
                            {charge.taches_par_statut.en_cours > 0 && (
                              <span className="badge primary">{charge.taches_par_statut.en_cours} en cours</span>
                            )}
                            {charge.taches_par_statut.en_retard > 0 && (
                              <span className="badge danger animate-pulse flex items-center gap-1">
                                <Flame className="w-3 h-3" />{charge.taches_par_statut.en_retard} en retard
                              </span>
                            )}
                            {charge.taches_par_statut.termine > 0 && (
                              <span className="badge success">{charge.taches_par_statut.termine} terminé(s)</span>
                            )}
                            {charge.charge >= 80 && <span className="badge danger animate-pulse">Surcharge</span>}
                          </div>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="text-xs text-muted-foreground">Charge</div>
                        <div className={`text-2xl font-bold ${isOverloaded ? 'text-danger' : 'text-foreground'}`}>{charge.charge}%</div>
                      </div>
                    </div>
                    <div className="mt-4">
                      <div className="flex justify-between text-xs text-muted-foreground mb-1">
                        <span>
                          {estIndisponible
                            ? `Capacité 0 (${badgeDispo.label.toLowerCase()}) — ${charge.jours_disponibles} jours`
                            : `Charge sur ${charge.jours_disponibles} jours`}
                        </span>
                        <span>{chargeUtils.formatTemps(charge.temps_total_estime)} estimées</span>
                      </div>
                      <div className="progress h-2">
                        <div className={`progress-bar ${getChargeProgressClass(charge.charge)}`} style={{ width: `${charge.charge}%` }} />
                      </div>
                    </div>
                    <div className="grid grid-cols-4 gap-4 mt-4">
                      <div><p className="text-xs text-muted-foreground">À faire</p><p className="text-lg font-semibold">{charge.taches_par_statut.a_faire}</p></div>
                      <div><p className="text-xs text-muted-foreground">En cours</p><p className="text-lg font-semibold text-brand">{charge.taches_par_statut.en_cours}</p></div>
                      <div><p className="text-xs text-muted-foreground">Terminé</p><p className="text-lg font-semibold text-success">{charge.taches_par_statut.termine}</p></div>
                      <div><p className="text-xs text-muted-foreground">Progression</p><p className="text-lg font-semibold">{charge.progression_globale}%</p></div>
                    </div>
                    <div className="flex items-center justify-end gap-2 pt-3 mt-3 border-t border-border">
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm gap-1.5"
                        onClick={() => { setSelectedInspecteur(charge.inspecteur_id); setShowDetails(true); setDetailTab('liste'); }}
                      >
                        <Eye className="w-4 h-4" aria-hidden="true" />
                        Voir les tâches
                      </button>
                    </div>
                  </div>
                </Card>
              );
            })}
            {charges.length === 0 && (
              <Card className="py-16 text-center">
                <Users className="w-12 h-12 text-muted-foreground mx-auto mb-4 opacity-30" />
                <p className="text-muted-foreground">Aucune charge de travail pour la période sélectionnée</p>
              </Card>
            )}
          </div>
        </>
      )}

      {/* ══════════════════════════ CONFLITS (admin) ═══════════════════════════ */}
      {mainTab === 'conflits' && isAdminRole && (
        <div className="animate-fade-up">
          <ConflictsView userRole={userRole} />
        </div>
      )}

      {/* ══════════════════════════ RAPPORT MENSUEL (admin) ═══════════════════ */}
      {mainTab === 'rapport' && isAdminRole && (
        <div className="animate-fade-up">
          <RapportMensuel userRole={userRole} />
        </div>
      )}

      {/* ══════════════════════════ STATS ══════════════════════════════════════ */}
      {mainTab === 'stats' && (
        <div className="space-y-6 animate-fade-up">
          {/* Stats inspecteur connecté */}
          <Card
            variant="role"
            icon={<User className="w-4 h-4" aria-hidden="true" />}
            title={`${nomConnecte} — Ma répartition`}
          >
            <div className="space-y-3">
              {STATUT_SECTIONS.map(s => {
                const count = tachesParStatutMC[s.key as keyof typeof tachesParStatutMC]?.length || 0;
                return (
                  <div key={s.key}>
                    <div className="flex justify-between text-sm mb-1">
                      <div className="flex items-center gap-2">
                        <s.Icon className={`w-3.5 h-3.5 ${s.iconClass}`} aria-hidden="true" />
                        <span className="text-foreground/80">{s.label}</span>
                      </div>
                      <span className={s.badgeClass}>{count}</span>
                    </div>
                    <div className="progress h-2">
                      <div className="progress-bar" style={{ width: `${kpisMC.total > 0 ? (count / kpisMC.total) * 100 : 0}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>

          {/* Stats globales (admin seulement) */}
          {isAdminRole && charges.length > 0 && (
            <Card
              icon={<Users className="w-4 h-4" aria-hidden="true" />}
              title="Charge par inspecteur"
            >
              <div className="space-y-3">
                {charges.map(c => (
                  <div key={c.inspecteur_id}>
                    <div className="flex justify-between text-sm mb-1">
                      <span className="text-foreground/80">{c.inspecteur_nom}</span>
                      <span className={`font-medium ${c.charge >= 80 ? 'text-danger' : 'text-foreground'}`}>{c.charge}%</span>
                    </div>
                    <div className="progress h-2">
                      <div className={`progress-bar ${getChargeProgressClass(c.charge)}`} style={{ width: `${c.charge}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          )}

          {/* Performance des inspecteurs (admin seulement) */}
          {isAdminRole && (
            <DataTable
              data={perfPaginated}
              columns={perfColumns}
              keyExtractor={(r) => r.id}
              cardProps={{ icon: <BarChart3 className="w-4 h-4 text-brand" />, title: 'Performance des inspecteurs', className: 'border-l-4 border-l-brand' }}
              headerClassName="bg-brand-soft/40"
              pagination={{ total: perfData.length, current: perfPage, pageSize: PERF_PAGE_SIZE, onPageChange: setPerfPage }}
            />
          )}
        </div>
      )}

      {/* Modal Détails inspecteur (Équipe) */}
      <FormShell
        open={showDetails}
        onClose={() => setShowDetails(false)}
        title="Détail des tâches"
        icon={ListTodo}
        size="4xl"
        dataRole={userRole}
        tabs={[
          { id: 'liste', label: 'Liste des tâches' },
          { id: 'stats', label: 'Statistiques' },
        ]}
        activeTab={detailTab}
        onTabChange={id => setDetailTab(id as 'liste' | 'stats')}
      >
        {selectedInspecteur && (
          <div>
            {detailTab === 'liste' && (
              <div className="space-y-3">
                {STATUT_SECTIONS.map(section => {
                  const tachesSection = (tachesParInspecteur[selectedInspecteur] || [])
                    .filter(t => t.statut === section.key);
                  if (tachesSection.length === 0) return null;
                  return (
                    <div key={section.key} className="space-y-2">
                      <div className="flex items-center gap-2 px-1">
                        <section.Icon className={`w-4 h-4 ${section.iconClass}`} />
                        <span className="font-semibold text-foreground text-sm">{section.label}</span>
                        <span className={section.badgeClass}>{tachesSection.length}</span>
                      </div>
                      {tachesSection.map((tache, idx) => {
                        const priorite  = getPrioriteBadge(tache.priorite);
                        const statut    = getStatutBadge(tache.statut);
                        const aerodrome = aerodromes.find(a => a.id === tache.aerodrome_id);
                        return (
                          <Card
                            key={tache.id}
                            variant="level"
                            levelColor={section.levelColor}
                            size="sm"
                            className="animate-fade-up"
                            style={{ animationDelay: `${idx * 0.03}s` }}
                          >
                            <div className="flex items-start gap-3">
                              <div className={`p-2 rounded-lg ${section.bgClass} flex-shrink-0`}>{getTypeIcon(tache.type)}</div>
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center gap-2 mb-1 flex-wrap">
                                  <span className="font-medium text-foreground">{tache.titre}</span>
                                  <span className={priorite.className}>{priorite.label}</span>
                                  <span className={statut.className}>{statut.label}</span>
                                </div>
                                <p className="text-xs text-muted-foreground mb-2">{tache.description}</p>
                                <div className="flex items-center gap-4 text-xs text-muted-foreground flex-wrap">
                                  <div className="flex items-center gap-1"><Calendar className="w-3 h-3" aria-hidden="true" />Échéance : {tache.date_echeance ? new Date(tache.date_echeance).toLocaleDateString('fr-FR') : '-'}</div>
                                  <div className="flex items-center gap-1"><Clock className="w-3 h-3" aria-hidden="true" />{chargeUtils.formatTemps(tache.temps_estime)}</div>
                                  {aerodrome && <span className="code-oaci-badge">{aerodrome.code_oaci}</span>}
                                </div>
                                {tache.progression > 0 && (
                                  <div className="mt-2 w-40">
                                    <div className="flex justify-between text-xs mb-1"><span className="text-muted-foreground">Progression</span><span className="font-medium">{tache.progression}%</span></div>
                                    <div className="progress h-1.5"><div className="progress-bar" style={{ width: `${tache.progression}%` }} /></div>
                                  </div>
                                )}
                              </div>
                              <div className="flex items-center gap-1 flex-shrink-0">
                                <button
                                  type="button"
                                  className="action-button hover:text-brand hover:bg-brand/10 transition-all duration-200"
                                  aria-label={`Ouvrir dans le module ${moduleSourceTache(tache)}`}
                                  title="Ouvrir dans le module source"
                                  onClick={() => { setShowDetails(false); ouvrirSourceTache(tache); }}
                                >
                                  <ExternalLink className="w-4 h-4" />
                                </button>
                              </div>
                            </div>
                          </Card>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            )}

            {detailTab === 'stats' && selectedCharge && (
              <div className="space-y-6">
                <Card title="Répartition par statut">
                  <div className="space-y-3">
                    {STATUT_SECTIONS.map(s => {
                      const count = selectedCharge.taches_par_statut[s.key as keyof typeof selectedCharge.taches_par_statut] || 0;
                      return (
                        <div key={s.key}>
                          <div className="flex justify-between text-sm mb-1">
                            <div className="flex items-center gap-2">
                              <s.Icon className={`w-3.5 h-3.5 ${s.iconClass}`} aria-hidden="true" />
                              <span className="text-foreground/80">{s.label}</span>
                            </div>
                            <span className={s.badgeClass}>{count}</span>
                          </div>
                          <div className="progress h-2">
                            <div className="progress-bar" style={{ width: `${selectedCharge.total_taches > 0 ? (count / selectedCharge.total_taches) * 100 : 0}%` }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </Card>
                <Card title="Récapitulatif">
                  <dl className="grid grid-cols-2 gap-4">
                    <div><dt className="text-xs text-muted-foreground">Total tâches</dt><dd className="text-2xl font-bold">{selectedCharge.total_taches}</dd></div>
                    <div><dt className="text-xs text-muted-foreground">Charge</dt><dd className={`text-2xl font-bold ${selectedCharge.charge >= 80 ? 'text-danger' : ''}`}>{selectedCharge.charge}%</dd></div>
                    <div><dt className="text-xs text-muted-foreground">Temps estimé</dt><dd className="text-xl font-semibold">{chargeUtils.formatTemps(selectedCharge.temps_total_estime)}</dd></div>
                    <div><dt className="text-xs text-muted-foreground">Progression</dt><dd className="text-xl font-semibold text-success">{selectedCharge.progression_globale}%</dd></div>
                  </dl>
                </Card>
              </div>
            )}
          </div>
        )}
      </FormShell>
    </div>
  );
}
