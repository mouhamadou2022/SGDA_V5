// components/modules/surveillance/SurveillanceModule.tsx
'use client';
import { formatDateCourte } from '@/lib/utils';
import { confirmDialog } from '@/lib/confirmDialog';

import React, { useState, useMemo, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Eye, ClipboardList, CheckCircle, Clock, AlertCircle, FileText, PenLine, Send, Filter, X, Users, Calendar, AlertTriangle, Activity, Archive, Search, FolderArchive, HardDrive, FileSignature, Info, Shield, Mail, ChevronRight } from 'lucide-react'
import { createPortal } from 'react-dom';
import { FormShell } from '@/components/ui/FormShell';
import { Card } from '@/components/ui/card';

// Store
import { useOptimizedStore, useGlobalTransition } from '@/lib/performance/globalOptimizer';
import { useAppStore, type Aerodrome, type TypeEntiteAerodrome } from '@/lib/store';
import { ModuleHeader } from '@/components/layout/ModuleHeader';
import { getProcessusActifs } from '@/lib/processus';
import { canManageRole } from '@/lib/config';
import { AccordionSection, AccordionGroup } from '@/components/ui/AccordionSection';
import { Subsection } from '@/components/ui/Subsection';
import { prioriteSurveillance } from '@/lib/processusTri';
import { deciderChecklistsSurveillance } from '@/lib/workflow/decisionChecklists';

// Composants du module
import { SurveillanceCard } from '@/components/cards/SurveillanceCard';
import { SurveillanceForm } from '@/components/forms/SurveillanceForm';
import SurveillanceTransmission from './SurveillanceTransmission';
import SurveillanceLettre from './SurveillanceLettre';
import { getSurveillanceEquipeIds } from '@/lib/surveillanceTeam';
import { ActivityFilter, type ActiviteVisibilite } from '@/components/ui/activity-filter';
import { TermineActions } from '@/components/ui/termine-actions';
import { construireEntreeExplication, enregistrerFocusRegistre } from '@/lib/registreFocus';

// Types
import { Surveillance, SurveillanceStatut, SurveillanceType } from '@/types/surveillance';

const STATUTS_SURVEILLANCE_TERMINAUX = new Set(['transmise', 'archivee'])

function estSurveillanceTerminee(s: Pick<Surveillance, 'statut'>): boolean {
  return STATUTS_SURVEILLANCE_TERMINAUX.has(String(s.statut))
}

function estSurveillanceEnRetard(s: Pick<Surveillance, 'statut' | 'date_debut' | 'date_fin'>): boolean {
  if (estSurveillanceTerminee(s)) return false
  const reference = s.date_fin || s.date_debut
  if (!reference) return false
  const dateSeule = /^\d{4}-\d{2}-\d{2}$/.test(reference)
  const echeance = dateSeule
    ? new Date(`${reference}T23:59:59`).getTime()
    : new Date(reference).getTime()
  return Number.isFinite(echeance) && echeance < Date.now()
}

function correspondVisibiliteSurveillance(s: Pick<Surveillance, 'statut' | 'date_debut' | 'date_fin'>, filtre: ActiviteVisibilite): boolean {
  if (filtre === 'actifs') return !estSurveillanceTerminee(s)
  if (filtre === 'retards') return estSurveillanceEnRetard(s)
  if (filtre === 'termines') return estSurveillanceTerminee(s)
  return true
}

const focusClass = "focus:outline-none focus:shadow-[0_0_0_2px_var(--s-accent)] focus:border-transparent transition-all"

function typeEntiteBadge(typeEntite?: TypeEntiteAerodrome) {
  switch (typeEntite) {
    case 'helistation': return <span className="badge warning text-[11px]" title="RAS 14 II">🚁 Hélistation</span>
    case 'mixte':       return <span className="badge purple text-[11px]"  title="RAS 14 I+II">✈︎🚁 Mixte</span>
    default:            return <span className="badge neutral text-[11px]" title="RAS 14 I">✈ Aérodrome</span>
  }
}

const selectStyle = {
  backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='14' viewBox='0 0 24 24' fill='none' stroke='%2394a3b8' stroke-width='2'%3E%3Cpolyline points='6 9 12 15 18 9'/%3E%3C/svg%3E")`,
  backgroundPosition: 'right 0.75rem center',
  backgroundRepeat: 'no-repeat'
}

// Statistiques du module
const STATS_CONFIG = [
  { key: 'total', label: 'Total', icon: ClipboardList, variant: 'neutral' },
  { key: 'enCours', label: 'En cours', icon: Clock, variant: 'warning' },
  { key: 'terminees', label: 'Terminées', icon: CheckCircle, variant: 'success' },
  { key: 'ecartsOuverts', label: 'Écarts ouverts', icon: AlertCircle, variant: 'danger' },
  { key: 'checklistsSignees', label: 'Checklists signées', icon: PenLine, variant: 'primary' },
  { key: 'rapportsSignes', label: 'Rapports', icon: FileText, variant: 'primary' },
];

// Options de filtre
const TYPE_OPTIONS: { value: SurveillanceType | 'all'; label: string }[] = [
  { value: 'all', label: 'Tous' },
  { value: 'programmee', label: 'Programmée' },
  { value: 'inopinee', label: 'Inopinée' },
  { value: 'speciale', label: 'Spéciale' },
  { value: 'suivi_ecarts', label: 'Suivi écarts' },
  { value: 'mise_oeuvre_pac', label: 'Mise œuvre PAC' },
  { value: 'certification', label: 'Certification' },
  { value: 'homologation', label: 'Homologation' },
  { value: 'audit_complet', label: 'Audit complet' },
  { value: 'urgence', label: 'Urgence' },
  { value: 'periodique', label: 'Surveillance périodique' },
  { value: 'inopine', label: 'Surveillance inopinée' },
  { value: 'maintien', label: 'Maintien de la sécurité' },
];

const STATUT_OPTIONS: { value: SurveillanceStatut | 'all'; label: string }[] = [
  { value: 'all', label: 'Tous' },
  { value: 'planifiee', label: 'Planifiée' },
  { value: 'en_cours', label: 'En cours' },
  { value: 'checklist_signee', label: 'Checklist signée' },
  { value: 'ecarts_signes', label: 'Écarts signés' },
  { value: 'rapport_signe', label: 'Rapport signé' },
  { value: 'lettre_signee', label: 'Lettre signée DG' },
  { value: 'transmise', label: 'Transmise' },
  { value: 'archivee', label: 'Archivée' },
];

type OngletPrincipal = 'actives';
type ViewMode = 'list' | 'grid';

interface SurveillanceModuleProps {
  userRole: string;
}

// Composant ArchiveView (conservé tel quel)
function ArchiveView({
  surveillances,
  aerodromes,
  onViewSurveillance,
}: {
  surveillances: Surveillance[];
  aerodromes: any[];
  onViewSurveillance: (surveillance: Surveillance, type?: 'rapport' | 'checklist' | 'ecarts') => void;
}) {
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedYear, setSelectedYear] = useState<string>('all');
  const [selectedAerodrome, setSelectedAerodrome] = useState<string>('all');
  const [selectedType, setSelectedType] = useState<string>('all');
  const plannings = useAppStore(s => s.plannings);

  // Filtrer les surveillances terminées/archivées
  const archiveSurveillances = surveillances.filter(s =>
    s.statut === 'transmise' || s.statut === 'archivee'
  );

  const filteredSurveillances = archiveSurveillances.filter(s => {
    if (selectedAerodrome !== 'all' && s.aerodrome_id !== selectedAerodrome) return false;
    if (selectedType !== 'all' && s.type !== selectedType) return false;
    if (selectedYear !== 'all') {
      const year = new Date(s.date_debut).getFullYear().toString();
      if (year !== selectedYear) return false;
    }
    if (searchTerm) {
      const term = searchTerm.toLowerCase();
      const aerodrome = aerodromes.find(a => a.id === s.aerodrome_id);
      const matches = s.type.toLowerCase().includes(term) ||
        aerodrome?.code_oaci.toLowerCase().includes(term) ||
        aerodrome?.nom.toLowerCase().includes(term);
      if (!matches) return false;
    }
    return true;
  });

  // Grouper par année — même rangement : transmises d'abord, puis par date récente.
  const groupedByYear = (() => {
    const groups: Record<string, Surveillance[]> = {};
    filteredSurveillances.forEach(s => {
      const year = new Date(s.date_debut).getFullYear().toString();
      if (!groups[year]) groups[year] = [];
      groups[year].push(s);
    });
    for (const list of Object.values(groups)) {
      list.sort((a, b) =>
        prioriteSurveillance(a) - prioriteSurveillance(b) ||
        new Date(b.date_debut).getTime() - new Date(a.date_debut).getTime());
    }
    return Object.fromEntries(Object.entries(groups).sort((a, b) => parseInt(b[0]) - parseInt(a[0])));
  })();

  const getAvailableYears = () => {
    const years = new Set<string>();
    archiveSurveillances.forEach(s => {
      years.add(new Date(s.date_debut).getFullYear().toString());
    });
    return Array.from(years).sort((a, b) => parseInt(b) - parseInt(a));
  };

  const getTypeLabel = (type: string): string => {
    const labels: Record<string, string> = {
      programmee: 'Programmée',
      inopinee: 'Inopinée',
      speciale: 'Spéciale',
      suivi_ecarts: 'Suivi écarts',
      mise_oeuvre_pac: 'Mise œuvre PAC',
      certification: 'Certification',
      homologation: 'Homologation',
      audit_complet: 'Audit complet',
      urgence: 'Urgence',
    };
    return labels[type] || type;
  };

  const getStatutBadge = (statut: string) => {
    if (statut === 'transmise') return 'badge primary';
    return 'badge neutral';
  };

  const getStatutLabel = (statut: string) => {
    if (statut === 'transmise') return 'Transmise';
    return 'Archivée';
  };

  const resetFilters = () => {
    setSearchTerm('');
    setSelectedYear('all');
    setSelectedAerodrome('all');
    setSelectedType('all');
  };

  const stats = {
    total: archiveSurveillances.length,
    transmises: archiveSurveillances.filter(s => s.statut === 'transmise').length,
    archivees: archiveSurveillances.filter(s => s.statut === 'archivee').length,
  };

  return (
    <div className="space-y-6">
      {/* KPIs Archive */}
      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-icon bg-brand-soft">
            <HardDrive className="w-5 h-5 text-brand" />
          </div>
          <div className="kpi-label">Total archivées</div>
          <div className="kpi-value">{stats.total}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-icon bg-brand-soft">
            <Send className="w-5 h-5 text-brand" />
          </div>
          <div className="kpi-label">Transmises</div>
          <div className="kpi-value">{stats.transmises}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-icon bg-success-soft">
            <FolderArchive className="w-5 h-5 text-success" />
          </div>
          <div className="kpi-label">Archivées</div>
          <div className="kpi-value">{stats.archivees}</div>
        </div>
      </div>

      {/* Bilan d'activité : exécutées dans l'année */}
      {(() => {
        const annee = selectedYear === 'all' ? new Date().getFullYear().toString() : selectedYear;
        const deLAnnee = archiveSurveillances.filter(s => new Date(s.date_debut).getFullYear().toString() === annee);
        const transmises = deLAnnee.filter(s => s.statut === 'transmise').length;
        return (
          <p className="text-xs text-muted-foreground -mt-3">
            En {annee} : <strong className="text-foreground">{deLAnnee.length} surveillance(s) exécutée(s)</strong>
            {transmises > 0 ? `, dont ${transmises} transmise(s)` : ', aucune transmise pour le moment'}.
            Les missions en cours se pilotent depuis le Planning (triées : en retard, en cours, planifiées).
            Rappel : la préparation revient au chef d&apos;équipe et aux membres, l&apos;exécution au seul chef d&apos;équipe désigné.
          </p>
        );
      })()}

      {/* Filtres Archive */}
      <Card className="border-brand/20 bg-brand-soft/30" icon={<Filter className="w-4 h-4 text-brand" />} title="Filtres archive">
        <div className="flex flex-wrap items-center gap-3">
          {/* Recherche */}
          <div className="flex-1 min-w-[200px] relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <input aria-label="Aérodrome, code OACI, type..."
              type="text"
              placeholder="Aérodrome, code OACI, type..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className={`w-full h-10 pl-9 pr-3 rounded-xl border border-border bg-background text-foreground placeholder:text-muted-foreground text-sm ${focusClass}`}
            />
          </div>

          {/* Année */}
          <select
            aria-label="Filtrer par année"
            value={selectedYear}
            onChange={(e) => setSelectedYear(e.target.value)}
            className={`h-10 px-3 pr-8 rounded-xl border border-border bg-background text-foreground text-sm cursor-pointer appearance-none ${focusClass}`}
            style={selectStyle}
          >
            <option value="all">Toutes les années</option>
            {getAvailableYears().map(year => (
              <option key={year} value={year}>{year}</option>
            ))}
          </select>

          {/* Aérodrome */}
          <select
            aria-label="Filtrer par aérodrome"
            value={selectedAerodrome}
            onChange={(e) => setSelectedAerodrome(e.target.value)}
            className={`h-10 px-3 pr-8 rounded-xl border border-border bg-background text-foreground text-sm cursor-pointer appearance-none min-w-[180px] ${focusClass}`}
            style={selectStyle}
          >
            <option value="all">Tous les aérodromes</option>
            {aerodromes.map(a => (
              <option key={a.id} value={a.id}>{a.code_oaci} - {a.nom}</option>
            ))}
          </select>

          {/* Type */}
          <select
            aria-label="Filtrer par type de surveillance"
            value={selectedType}
            onChange={(e) => setSelectedType(e.target.value)}
            className={`h-10 px-3 pr-8 rounded-xl border border-border bg-background text-foreground text-sm cursor-pointer appearance-none ${focusClass}`}
            style={selectStyle}
          >
            {TYPE_OPTIONS.map(opt => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>

          {/* Réinitialiser */}
          <button onClick={resetFilters} className="action-button" aria-label="Réinitialiser" title="Réinitialiser">
            <X className="w-4 h-4" />
          </button>
        </div>
      </Card>

      {/* Résultats Archives */}
      {Object.keys(groupedByYear).length === 0 ? (
        <Card className="text-center text-muted-foreground">
            <Archive className="w-12 h-12 mx-auto mb-4 opacity-30" />
            <p className="text-body">Aucune surveillance archivée trouvée</p>
            <p className="text-small mt-2">Modifiez vos filtres pour élargir la recherche</p>
        </Card>
      ) : (
        <div className="space-y-4">
          {Object.entries(groupedByYear).map(([year, yearSurveillances]) => {

            // Grouper par aérodrome à l'intérieur de l'année
            const aerodromeGroups: Record<string, Surveillance[]> = {};
            yearSurveillances.forEach(s => {
              const key = s.aerodrome_id;
              if (!aerodromeGroups[key]) aerodromeGroups[key] = [];
              aerodromeGroups[key].push(s);
            });

            return (
              <AccordionSection
                key={year}
                icon={<Calendar className="w-5 h-5 text-white" />}
                title={`Année ${year}`}
                badges={<>
                  <span className="badge outline">{yearSurveillances.length} surveillance(s)</span>
                  <span className="badge primary text-[11px]">
                    {yearSurveillances.filter(s => s.statut === 'transmise').length} transmise(s)
                  </span>
                </>}
              >
                {Object.entries(aerodromeGroups).map(([aerodromeId, aeroSurveillances]) => {
                  const aerodrome = aerodromes.find(a => a.id === aerodromeId);

                  return (
                    <Subsection
                      key={aerodromeId}                      title={`${aerodrome?.code_oaci || aerodromeId} - ${aerodrome?.nom || 'Aérodrome'}`}
                      badges={<span className="badge outline">{aeroSurveillances.length} surveillance(s)</span>}
                    >
                      {aeroSurveillances.map(surveillance => (
                  <Card key={surveillance.id} className="mb-2">
                              <div className="flex items-start justify-between flex-wrap gap-3">
                                <div className="flex-1">
                                  <div className="flex items-center gap-2 flex-wrap mb-2">
                                    <span className="badge outline">{getTypeLabel(surveillance.type)}</span>
                                    <span className={getStatutBadge(surveillance.statut)}>
                                      {getStatutLabel(surveillance.statut)}
                                    </span>
                                    <span className="text-xs text-muted-foreground">
                                      {formatDateCourte(surveillance.date_debut)} → {formatDateCourte(surveillance.date_fin)}
                                    </span>
                                  </div>
                                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                                    <span className="flex items-center gap-1">
                                      <Users className="w-3 h-3" />
                                      {getSurveillanceEquipeIds(surveillance, plannings).length || 0} inspecteur(s)
                                    </span>
                                    {surveillance.transmitted_at && (
                                      <span className="flex items-center gap-1">
                                        <Send className="w-3 h-3" />
                                        Transmis le {formatDateCourte(surveillance.transmitted_at)}
                                      </span>
                                    )}
                                  </div>
                                </div>
                                <div className="flex items-center gap-2">
                                  <button
                                    onClick={() => onViewSurveillance(surveillance, 'rapport')}
                                    className="action-button"
                                    aria-label="Voir le rapport" title="Voir le rapport"
                                  >
                                    <FileText className="w-4 h-4" />
                                  </button>
                                  <button
                                    onClick={() => onViewSurveillance(surveillance, 'checklist')}
                                    className="action-button"
                                    aria-label="Voir la checklist" title="Voir la checklist"
                                  >
                                    <ClipboardList className="w-4 h-4" />
                                  </button>
                                  <button
                                    onClick={() => onViewSurveillance(surveillance, 'ecarts')}
                                    className="action-button"
                                    aria-label="Voir les écarts" title="Voir les écarts"
                                  >
                                    <FileSignature className="w-4 h-4" />
                                  </button>
                                </div>
                              </div>
                          </Card>
                              ))}
                            </Subsection>
                          );
                        })}
                      </AccordionSection>
                    );
                  })}
        </div>
      )}
    </div>
  );
}

export default function SurveillanceModule({ userRole }: SurveillanceModuleProps) {
  const router = useRouter();
  const { startTransition } = useGlobalTransition();
  const isManager = canManageRole(userRole);

  // Store
  const user = useOptimizedStore(s => s.user)
  const aerodromes = useOptimizedStore(s => s.aerodromes)
  const surveillances = useOptimizedStore(s => s.surveillances)
  const ecarts = useOptimizedStore(s => s.ecarts)
  const plannings = useAppStore(s => s.plannings)
  const profilsRisque = useAppStore(s => s.profilsRisque)
  const certifications = useAppStore(s => s.certifications)
  const homologations = useAppStore(s => s.homologations)
  const updateSurveillance = useAppStore(s => s.updateSurveillance)
  const deleteSurveillance = useAppStore(s => s.deleteSurveillance)
  const ensureSurveillanceDetails = useAppStore(s => s.ensureSurveillanceDetails)
  const verifierAvantTransmission = useAppStore(s => s.verifierAvantTransmission)
  const addNotification = useAppStore(s => s.addNotification)
  const setActiveModule = useAppStore(s => s.setActiveModule)

  const getExemptionsActives = useAppStore(s => s.getExemptionsActives)
  const getProchaineEtape = useAppStore(s => s.getProchaineEtape)

  // Portal mount state
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  // Rattrapage one-shot (bug Saint-Louis) : signatures SGS déjà posées dont
  // la maturité n'a jamais été reportée. Idempotent, une fois par session,
  // ET seulement quand les données sont hydratées (sinon 0 candidat à tort).
  const reparationSgsFaite = React.useRef(false);
  const nbSurveillancesChargees = surveillances.length;
  const nbAerodromesCharges = aerodromes.length;
  useEffect(() => {
    if (reparationSgsFaite.current || nbSurveillancesChargees === 0 || nbAerodromesCharges === 0) return;
    reparationSgsFaite.current = true;
    useAppStore.getState().reparerMaturiteSGSNonReportee()
      .then(n => {
        if (n > 0) {
          useAppStore.getState().addNotification({
            user_id: useAppStore.getState().user?.id || '',
            type: 'success',
            title: 'Maturité SGS resynchronisée',
            message: `${n} aérodrome(s) mis à jour depuis les évaluations SGS signées.`,
            canal: 'in_app',
          });
        }
      })
      .catch(() => {});
  }, [nbSurveillancesChargees, nbAerodromesCharges]);

  // États UI
  const [ongletPrincipal, setOngletPrincipal] = useState<OngletPrincipal>('actives');
  const [viewMode, setViewMode] = useState<ViewMode>('list');
  const [suppressionEnCours, setSuppressionEnCours] = useState<string | null>(null);
  const [visibilityFilter, setVisibilityFilter] = useState<ActiviteVisibilite>('actifs');
  const [filters, setFilters] = useState({
    aerodrome: 'all' as string,
    type: 'all' as SurveillanceType | 'all',
    statut: 'all' as SurveillanceStatut | 'all',
    type_entite: 'all' as TypeEntiteAerodrome | 'all',
    recherche: '',
  });
  const resetFilters = () => {
    setFilters({ aerodrome: 'all', type: 'all', statut: 'all', type_entite: 'all', recherche: '' });
    setVisibilityFilter('actifs');
  };

  const handleViewDetails = (surveillance: Surveillance) => {
    router.push(`/surveillance/${surveillance.id}`);
  };

  const handleViewSurveillance = (surveillance: Surveillance, view: 'rapport' | 'checklist' | 'ecarts') => {
    if (view === 'rapport') {
      router.push(`/surveillance/${surveillance.id}/rapport`);
    } else if (view === 'ecarts') {
      const portee = surveillance.portee || [];
      const hasSGS = portee.includes('SGS');
      if (hasSGS && portee.length > 1) {
        setEcartChoiceSurveillance(surveillance);
        setShowEcartChoice(true);
      } else if (hasSGS) {
        router.push(`/surveillance/${surveillance.id}/ecarts/sgs`);
      } else {
        router.push(`/surveillance/${surveillance.id}/reconciliation`);
      }
    } else {
      router.push(`/surveillance/${surveillance.id}`);
    }
  };

  const handleEditSurveillance = (surveillance: Surveillance) => {
    if (!isManager) return;
    setEditingSurveillance(surveillance);
    setFormOpen(true);
  };

  const handleDeleteSurveillance = async (id: string) => {
    if (!isManager) return;
    const surv = surveillances.find(s => s.id === id);
    if (!surv) return;
    // Une surveillance en cours ou terminée (transmise/archivée) est un
    // dossier officiel : elle ne peut jamais être supprimée, même par l'admin.
    if (surv.statut !== 'planifiee') {
      addNotification({
        user_id: user?.id || '', type: 'warning',
        title: 'Suppression impossible',
        message: 'Une surveillance en cours ou terminée ne peut pas être supprimée.',
        canal: 'in_app',
      });
      return;
    }
    const lieAUnProcessus = certifications.some(c =>
      c.aerodrome_id === surv.aerodrome_id && c.statut_global === 'en_cours' &&
      (c.phases_data as any)?.phase3?.surveillance_id === id
    ) || homologations.some((h: any) =>
      h.aerodrome_id === surv.aerodrome_id && h.statut_global === 'en_cours' &&
      (h.phases_data as any)?.phase2?.surveillance_id === id
    );
    if (lieAUnProcessus) {
      addNotification({
        user_id: user?.id || '', type: 'warning',
        title: 'Suppression impossible',
        message: 'Cette surveillance est liée à un processus de certification ou homologation actif. Clôturez d\'abord le processus.',
        canal: 'in_app',
      });
      return;
    }
    if (suppressionEnCours) return;
    if (await confirmDialog({
      title: 'Supprimer la surveillance',
      message: 'Êtes-vous sûr de vouloir supprimer cette surveillance ? Cette action est irréversible.',
      confirmLabel: 'Supprimer',
    })) {
      setSuppressionEnCours(id);
      try {
        await deleteSurveillance(id);
      } finally {
        setSuppressionEnCours(null);
      }
    }
  };

  const handleContinue = (surveillance: Surveillance) => {
    // « Continuer » navigue vers l'étape suivante du workflow (checklist, écarts, rapport, etc.).
    // La transition de statut (ex. en_cours → checklist_signee) se fait sur la page concernée
    // (signature de la checklist), pas depuis la carte.
    const prochaine = getProchaineEtape(surveillance);
    if (!prochaine) return;
    const portee = surveillance.portee || [];
    const hasSGS = portee.includes('SGS');
    const isSgsOnly = portee.length === 1 && portee[0] === 'SGS';
    switch (prochaine.type) {
      case 'checklist': {
        // Décision centralisée (mission, portée SGS, briques persistées).
        const decision = deciderChecklistsSurveillance({
          type: surveillance.type,
          portee: surveillance.portee,
          checklistsPersistees: {
            suivi_ecarts: (surveillance.checklist_suivi_ecarts?.items?.length ?? 0) > 0,
            pac: (surveillance.checklist_pac?.items?.length ?? 0) > 0,
          },
        });
        // Maintien / audit complet et missions dédiées : accès direct à leur
        // checklist (le module mixte contient les onglets suivi/PAC).
        if (decision.mode !== 'standard') {
          router.push(`/surveillance/${surveillance.id}/checklist?type=${decision.mode}`);
          return;
        }
        // Portée SGS mixte → la page détail propose le choix Standard/SGS
        if (hasSGS && !isSgsOnly) {
          router.push(`/surveillance/${surveillance.id}`);
          return;
        }
        const type = isSgsOnly ? 'sgs' : 'standard';
        router.push(`/surveillance/${surveillance.id}/checklist?type=${type}`);
        return;
      }
      case 'ecarts': {
        if (hasSGS && portee.length > 1) {
          setEcartChoiceSurveillance(surveillance);
          setShowEcartChoice(true);
        } else if (hasSGS) {
          router.push(`/surveillance/${surveillance.id}/ecarts/sgs`);
        } else {
          router.push(`/surveillance/${surveillance.id}/ecarts`);
        }
        return;
      }
      case 'rapport':
        router.push(`/surveillance/${surveillance.id}/rapport`);
        return;
      case 'lettre':
        openLettreModal(surveillance);
        return;
      case 'transmission':
        handleTransmit(surveillance);
        return;
      default:
        return;
    }
  };

  const handleTransmit = async (surveillance: Surveillance) => {
    await ensureSurveillanceDetails(surveillance.id);
    const fraiche = useAppStore.getState().surveillances.find(s => s.id === surveillance.id) || surveillance;
    const aerodrome = aerodromes.find(a => a.id === fraiche.aerodrome_id);
    setTransmissionData({
      open: true,
      surveillance: fraiche,
      aerodrome,
      ok: fraiche.statut === 'transmise' || fraiche.statut === 'archivee',
      checklistSignee: true,
      ecartsTraites: true,
      rapportSigne: true,
      lettreSigneeDG: true,
      manquants: [],
    });
  };

  const handleChecklistNavigation = (surveillance: Surveillance) => {
    router.push(`/surveillance/${surveillance.id}`);
  };

  const openLettreModal = (surveillance: Surveillance) => {
    setLettreSurveillance(surveillance);
    setLettreModalOpen(true);
  };

  const handleTransmissionComplete = () => {
    setTransmissionData(null);
  };

  // États modals
  const [formOpen, setFormOpen] = useState(false);

  const [transmissionOpen, setTransmissionOpen] = useState(false);

  const [currentSurveillance, setCurrentSurveillance] = useState<Surveillance | null>(null);
  const [editingSurveillance, setEditingSurveillance] = useState<Surveillance | null>(null);
  const [transmissionData, setTransmissionData] = useState<{
    open: boolean;
    surveillance: Surveillance;
    aerodrome?: Aerodrome;
    ok: boolean;
    checklistSignee: boolean;
    ecartsTraites: boolean;
    rapportSigne: boolean;
    lettreSigneeDG: boolean;
    manquants: string[];
  } | null>(null);
  const [lettreModalOpen, setLettreModalOpen] = useState(false);
  const [lettreSurveillance, setLettreSurveillance] = useState<Surveillance | null>(null);

  // État pour le choix Écarts SGS/Standard
  const [showEcartChoice, setShowEcartChoice] = useState(false);
  const [ecartChoiceSurveillance, setEcartChoiceSurveillance] = useState<Surveillance | null>(null);

  // Obtenir les exemptions actives par aérodrome (pour affichage)
  const exemptionsActivesParAerodrome = useMemo(() => {
    const map = new Map<string, any[]>();
    try {
      aerodromes.forEach(aero => {
        const actives = getExemptionsActives(aero.id);
        if (actives && actives.length > 0) {
          map.set(aero.id, actives);
        }
      });
    } catch (e) {
      // La fonction n'existe pas encore
    }
    return map;
  }, [aerodromes, getExemptionsActives]);

  const STATUT_PRIORITE: Record<string, number> = {
    planifiee: 0, en_cours: 1, checklist_signee: 2, ecarts_signes: 3,
    rapport_signe: 4, lettre_signee: 5, transmise: 6, archivee: 7,
  }

  const stats = useMemo(() => {
    const total = surveillances.length;
    const enCours = surveillances.filter(s => s.statut === 'en_cours').length;
    const terminees = surveillances.filter(s => s.statut === 'transmise' || s.statut === 'archivee').length;
    const ecartsOuverts = ecarts.filter(e => e.statut !== 'cloture').length;
    const checklistsSignees = surveillances.filter(s => (STATUT_PRIORITE[s.statut] ?? 0) >= 2).length;
    const rapportsSignes = surveillances.filter(s => (STATUT_PRIORITE[s.statut] ?? 0) >= 4).length;

    return { total, enCours, terminees, ecartsOuverts, checklistsSignees, rapportsSignes };
  }, [surveillances, ecarts]);

// Create aerodrome lookup map for O(1) access
   const aerodromesMap = useMemo(() => {
     const map = new Map<string, Aerodrome>();
     aerodromes.forEach(aero => {
       map.set(aero.id, aero);
     });
     return map;
    }, [aerodromes]);

   const processusActifs = useMemo(() =>
     getProcessusActifs(certifications, homologations, surveillances, ecarts, aerodromes),
   [certifications, homologations, surveillances, ecarts, aerodromes]);

    // Base commune (recherche + filtres) ; le filtre de visibilité
    // En cours / En retard / Terminées / Toutes est appliqué ensuite.
    const surveillancesBase = useMemo(() => {
      return surveillances.filter(s => {
        if (filters.aerodrome !== 'all' && s.aerodrome_id !== filters.aerodrome) return false;
        if (filters.statut !== 'all' && s.statut !== filters.statut) return false;
        if (filters.type !== 'all' && s.type !== filters.type) return false;
        if (filters.type_entite !== 'all') {
          const aero = aerodromesMap.get(s.aerodrome_id);
          if (aero?.type_entite !== filters.type_entite) return false;
        }
        // Exclure TOUTES les surveillances certification/homologation (affichées dans l'accordéon dédié)
        if (s.type === 'certification' || s.type === 'homologation') return false;
        if (filters.recherche) {
          const term = filters.recherche.toLowerCase();
          const aero = aerodromesMap.get(s.aerodrome_id);
          const matches = s.type.toLowerCase().includes(term) ||
            (aero?.code_oaci || '').toLowerCase().includes(term) ||
            (aero?.nom || '').toLowerCase().includes(term);
          if (!matches) return false;
        }
        return true;
      });
    }, [surveillances, filters, aerodromesMap]);

    const filteredSurveillances = useMemo(
      () => surveillancesBase.filter(s => correspondVisibiliteSurveillance(s, visibilityFilter)),
      [surveillancesBase, visibilityFilter],
    );

    const compteursVisibilite = useMemo(() => {
      const perimetre = [
        ...surveillancesBase,
        ...surveillances.filter(s => s.type === 'certification' || s.type === 'homologation'),
      ];
      return {
        actifs: perimetre.filter(s => correspondVisibiliteSurveillance(s, 'actifs')).length,
        retards: perimetre.filter(s => correspondVisibiliteSurveillance(s, 'retards')).length,
        termines: perimetre.filter(s => correspondVisibiliteSurveillance(s, 'termines')).length,
        tous: perimetre.length,
      };
    }, [surveillancesBase, surveillances]);

   // Surveillances certification/homologation (affichées dans l'accordéon dédié)
   const certHomologSurveillances = useMemo(() => {
      return surveillances
        .filter(s => s.type === 'certification' || s.type === 'homologation')
        .filter(s => correspondVisibiliteSurveillance(s, visibilityFilter))
    }, [surveillances, visibilityFilter])

   // Groupement par aérodrome (pour onglet actives seulement)
   const surveillancesByAerodrome = useMemo(() => {
     if (ongletPrincipal !== 'actives') return [];
     const grouped = new Map();
     filteredSurveillances.forEach(s => {
       const aero = aerodromesMap.get(s.aerodrome_id);
       if (!aero) return;

       if (!grouped.has(s.aerodrome_id)) {
         grouped.set(s.aerodrome_id, {
           aerodrome: aero,
           surveillances: [],
           hasExemptions: exemptionsActivesParAerodrome.has(s.aerodrome_id),
         });
       }
       grouped.get(s.aerodrome_id).surveillances.push(s);
     });
    return Array.from(grouped.values());
  }, [filteredSurveillances, aerodromesMap, exemptionsActivesParAerodrome, ongletPrincipal]);

  const aerodromeOptions = useMemo(() =>
    aerodromes.map(a => (
      <option key={a.id} value={a.id}>
        {a.code_oaci} - {a.nom}
        {exemptionsActivesParAerodrome.has(a.id) && ' ⚠️'}
      </option>
    )),
  [aerodromes, exemptionsActivesParAerodrome])

  const rendreActionsTermine = (s: Surveillance, aerodrome: any) => {
    if (visibilityFilter !== 'termines') return null
    const sAny = s as any
    const fichiers: Array<{ nom: string; url: string }> = []
    if (sAny.rapport_pdf_url || sAny.rapport_fichier_url) {
      fichiers.push({ nom: sAny.rapport_fichier_nom || 'rapport_signe.pdf', url: sAny.rapport_pdf_url || sAny.rapport_fichier_url })
    }
    if (sAny.checklist_pdf_url) fichiers.push({ nom: 'checklist_signee.pdf', url: sAny.checklist_pdf_url })
    const focus = {
      sourceType: 'surveillance' as const,
      sourceId: s.id,
      label: `${aerodrome?.code_oaci || ''} — ${s.type}`,
    }
    const entree = construireEntreeExplication({
      type: 'surveillance',
      sourceId: s.id,
      reference: focus.label,
      titre: `${s.type} — ${aerodrome?.code_oaci || ''} ${aerodrome?.nom || ''}`.trim(),
      description: `Surveillance du ${s.date_debut || '-'} au ${s.date_fin || '-'} ; statut final ${s.statut}. ${sAny.observations || ''}`.trim(),
      dateEntree: sAny.transmitted_at || sAny.date_fin || s.date_fin || s.date_debut,
      aerodromeId: s.aerodrome_id,
      fichiers,
      timeline: [
        { id: 'debut', etape: 'Début surveillance', date: s.date_debut || sAny.created_at || '', acteur: 'Système', acteur_role: 'automatique', details: `Type ${s.type}` },
        ...(s.date_fin ? [{ id: 'fin', etape: 'Fin de la surveillance', date: s.date_fin, acteur: 'Système', acteur_role: 'automatique', details: `Statut ${s.statut}` }] : []),
      ],
    })
    return (
      <TermineActions
        entry={entree}
        onOuvrirRegistre={() => {
          enregistrerFocusRegistre(focus)
          setActiveModule('registres')
        }}
      />
    )
  }

  return (
    <div className="space-y-6 animate-fade-up" data-role={userRole} data-module="surveillance">

      {/* Bandeau d'information si des exemptions existent */}
      {exemptionsActivesParAerodrome.size > 0 && ongletPrincipal === 'actives' && (
        <div className="alert alert-info">
          <Shield className="alert-icon" />
          <div className="alert-content">
            <div className="alert-title">Exemptions actives détectées</div>
            <div className="alert-description">
              Certains aérodromes bénéficient d'exemptions. Les mesures d'atténuation seront automatiquement ajoutées aux checklists.
            </div>
          </div>
        </div>
      )}

      {/* En-tête */}
      <ModuleHeader
        icon={<Eye className="h-6 w-6" />}
        title="Surveillance"
        description="Gestion des surveillances et checklists"
        actions={<div className="flex items-center gap-2">
          <div className="alert alert-info p-2 text-sm">
            <Info className="h-4 w-4" />
            <span>Les surveillances sont créées depuis le module Planning</span>
          </div>
        </div>}
      />

      {/* KPIs - 6 cartes */}
      <div className="kpi-grid">
        {STATS_CONFIG.map(({ key, label, icon: Icon, variant }) => (
          <div key={key} className="kpi-card">
            <div className={`kpi-icon bg-${variant}/20`}>
              <Icon className="h-5 w-5 text-brand" />
            </div>
            <div className="kpi-label">{label}</div>
            <div className="kpi-value">{stats[key as keyof typeof stats]}</div>
          </div>
        ))}
      </div>

      {/* Bilan d'activité de l'année : programmées, exécutées, en cours (miroir planning) */}
      {(() => {
        const annee = new Date().getFullYear();
        const deLAnnee = surveillances.filter(s => s.date_debut && new Date(s.date_debut).getFullYear() === annee);
        const executees = deLAnnee.filter(s => s.statut === 'transmise' || s.statut === 'archivee').length;
        const enCours = deLAnnee.filter(s => s.statut === 'en_cours').length;
        return (
          <div className="p-3 rounded-lg border border-brand/20 bg-brand-soft/20 flex items-start gap-2">
            <Calendar className="w-4 h-4 text-brand shrink-0 mt-0.5" />
            <p className="text-xs">
              <span className="font-semibold text-foreground">
                {annee} : {deLAnnee.length} surveillance(s) programmée(s), {executees} exécutée(s).
              </span>{' '}
              <span className="text-foreground">
                {enCours > 0 ? `${enCours} en cours d’exécution. ` : ''}
                La préparation revient au chef d&apos;équipe et aux membres, l&apos;exécution au seul chef d&apos;équipe désigné.
              </span>
            </p>
          </div>
        );
      })()}

      {/* Onglets principaux */}
      <div className="tabs border-b border-border">
        <button
          onClick={() => setOngletPrincipal('actives')}
          className={`tab py-2 px-4 ${ongletPrincipal === 'actives' ? 'active border-b-2 border-brand text-brand' : 'text-muted-foreground'}`}
        >
          <Activity className="w-4 h-4 inline mr-2" />
          En cours
        </button>
        <button
          onClick={() => setActiveModule('registres')}
          className="tab py-2 px-4 text-muted-foreground hover:text-brand transition-colors"
          title="Les archives sont consultables dans le module Registres"
        >
          <Archive className="w-4 h-4 inline mr-2" />
          Archives → Registres
        </button>
      </div>

      {/* Onglet Actives */}
      {ongletPrincipal === 'actives' && (
        <>
          {/* Filtres & recherche (une seule ligne, comme Dossiers) */}
          <Card className="border-brand/20 bg-brand-soft/30" icon={<Filter className="w-4 h-4 text-brand" />} title="Filtres & recherche">
            <div className="flex flex-wrap items-center gap-3">
              {/* Recherche plein texte (type, OACI, nom) */}
              <div className="flex-1 min-w-[240px] relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <input aria-label="Rechercher (type, OACI, nom)..."
                  type="text"
                  placeholder="Rechercher (type, OACI, nom)..."
                  value={filters.recherche}
                  onChange={(e) => setFilters(f => ({ ...f, recherche: e.target.value }))}
                  className="w-full h-10 pl-9 pr-3 rounded-xl border border-border bg-background text-foreground placeholder:text-muted-foreground focus:outline-none focus:shadow-[0_0_0_2px_var(--s-accent)] focus:border-transparent transition-all"
                />
              </div>
               {/* Filtre Aérodrome */}
               <select
                 aria-label="Filtrer par aérodrome"
                 value={filters.aerodrome}
                 onChange={(e) => setFilters(f => ({ ...f, aerodrome: e.target.value }))}
                 className={`h-10 px-3 pr-8 rounded-xl border border-border bg-background text-foreground text-sm cursor-pointer appearance-none ${focusClass}`}
                 style={selectStyle}
                >
                  <option value="all">Tous les aérodromes</option>
                  {aerodromeOptions}
               </select>

              {/* Filtre Type */}
              <select
                aria-label="Filtrer par type de surveillance"
                value={filters.type}
                onChange={(e) => setFilters(f => ({ ...f, type: e.target.value as any }))}
                className={`h-10 px-3 pr-8 rounded-xl border border-border bg-background text-foreground text-sm cursor-pointer appearance-none ${focusClass}`}
                style={selectStyle}
              >
                {TYPE_OPTIONS.map(opt => (
                  <option key={opt.value} value={opt.value}>{opt.label}</option>
                ))}
              </select>

              {/* Filtre Statut */}
              <select
                aria-label="Filtrer par statut"
                value={filters.statut}
                onChange={(e) => setFilters(f => ({ ...f, statut: e.target.value as any }))}
                className={`h-10 px-3 pr-8 rounded-xl border border-border bg-background text-foreground text-sm cursor-pointer appearance-none ${focusClass}`}
                style={selectStyle}
              >
                {STATUT_OPTIONS.filter(opt => opt.value !== 'transmise' && opt.value !== 'archivee').map(opt => (
                  <option key={opt.value} value={opt.value}>{opt.label}</option>
                ))}
              </select>

              {/* Filtre Nature d'infrastructure */}
              <select
                aria-label="Filtrer par nature d'infrastructure"
                value={filters.type_entite}
                onChange={(e) => setFilters(f => ({ ...f, type_entite: e.target.value as any }))}
                className={`h-10 px-3 pr-8 rounded-xl border border-border bg-background text-foreground text-sm cursor-pointer appearance-none ${focusClass}`}
                style={selectStyle}
              >
                <option value="all">Toutes les natures</option>
                <option value="aerodrome">✈ Aérodrome</option>
                <option value="helistation">🚁 Hélistation</option>
                <option value="mixte">✈︎🚁 Mixte</option>
              </select>

              {/* Réinitialiser */}
              <button
                className="btn btn-secondary gap-1"
                onClick={resetFilters}
              >
                <X className="h-4 w-4" />
                Réinitialiser
              </button>

              <div className="ml-auto view-toggle">
                <button
                  onClick={() => setViewMode('list')}
                  className={viewMode === 'list' ? 'active' : ''}
                  aria-label="Vue liste" title="Vue liste"
                >
                  <ClipboardList className="h-4 w-4" />
                </button>
                <button
                  onClick={() => setViewMode('grid')}
                  className={viewMode === 'grid' ? 'active' : ''}
                  aria-label="Vue grille" title="Vue grille"
                >
                  <Eye className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border pt-3">
              <span className="text-xs font-medium text-foreground/70">Afficher :</span>
              <ActivityFilter
                value={visibilityFilter}
                onChange={setVisibilityFilter}
                ariaLabel="Filtrer les surveillances par avancement"
                options={[
                  { id: 'actifs', label: 'En cours', count: compteursVisibilite.actifs },
                  { id: 'retards', label: 'En retard', count: compteursVisibilite.retards },
                  { id: 'termines', label: 'Terminées', count: compteursVisibilite.termines },
                  { id: 'tous', label: 'Toutes', count: compteursVisibilite.tous },
                ]}
              />
              <span className="text-[11px] text-foreground/55">
                « En cours » = préparations et exécutions non clôturées ; « Terminées » = transmises ou archivées.
              </span>
            </div>
          </Card>

          {/* Certifications & Homologations (regroupées séparément de la surveillance continue) */}
          {certHomologSurveillances.length > 0 && (
            <AccordionGroup spacing="sm">
              {['certification', 'homologation'].map(type => {
                const items = certHomologSurveillances.filter(s => s.type === type)
                if (items.length === 0) return null
                return (
                  <AccordionSection
                    key={type}
                    icon={<Shield className="w-4 h-4 !text-white" />}
                    title={
                      <span className="text-foreground font-medium">
                        {type === 'certification' ? 'Certifications' : 'Homologations'}
                      </span>
                    }
                    badges={<span className="badge outline">{items.length} surveillance(s)</span>}
                    defaultOpen={true}
                  >
                    {items.map(s => {
                      const aero = aerodromesMap.get(s.aerodrome_id) || aerodromes.find(a => a.id === s.aerodrome_id)
                      return (
                        <div key={s.id} className="space-y-1">
                          <SurveillanceCard
                            surveillance={s}
                            aerodrome={aero}
                            nbEcarts={ecarts.filter(e => e.surveillance_id === s.id).length}
                            profilScore={profilsRisque?.[s.aerodrome_id]?.score_global}
                            userRole={userRole}
                            onView={() => handleViewDetails(s)}
                            onEdit={() => handleEditSurveillance(s)}
                            onDelete={() => handleDeleteSurveillance(s.id)}
                            onContinue={() => handleContinue(s)}
                            onTransmit={() => handleTransmit(s)}
                            onViewChecklist={() => handleChecklistNavigation(s)}
                            onViewEcarts={() => {
                              const portee = s.portee || [];
                              const hasSGS = portee.includes('SGS');
                              if (hasSGS && portee.length > 1) {
                                setEcartChoiceSurveillance(s);
                                setShowEcartChoice(true);
                              } else if (hasSGS) {
                                router.push(`/surveillance/${s.id}/ecarts/sgs`);
                              } else {
                                router.push(`/surveillance/${s.id}/ecarts`);
                              }
                            }}
                            onViewRapport={() => handleViewSurveillance(s, 'rapport')}
                            onViewLettre={() => openLettreModal(s)}
                            onViewTransmission={() => handleTransmit(s)}
                          />
                        </div>
                      )
                    })}
                  </AccordionSection>
                )
              })}
            </AccordionGroup>
          )}

          {/* VUE LISTE - Groupée par aérodrome (accordéon) */}
          {viewMode === 'list' && (
            <AccordionGroup spacing="sm">
              {surveillancesByAerodrome.map(({ aerodrome, surveillances: aeroSurveillances, hasExemptions }) => (
                <AccordionSection
                  key={aerodrome.id}
                  icon={<FileText className="w-4 h-4 text-white" />}
                  title={<><span className="code-oaci-badge mr-2">{aerodrome.code_oaci}</span>{aerodrome.nom}</>}
                  badges={
                    <>
                      {typeEntiteBadge((aerodrome as Aerodrome).type_entite)}
                      <span className="badge outline">{aeroSurveillances.length} surveillance(s)</span>
                      {hasExemptions && (
                        <span className="badge warning flex items-center gap-1">
                          <Shield className="w-3 h-3" />
                          Exemption(s)
                        </span>
                      )}
                    </>
                  }
                  className={hasExemptions ? 'border-l-4 border-l-warning' : ''}
                >
                  {hasExemptions && (
                    <div className="alert alert-warning mb-3 p-2 text-sm">
                      <Shield className="w-4 h-4" />
                      <span>Cet aérodrome bénéficie d'exemption(s) active(s). Les mesures d'atténuation seront ajoutées aux checklists.</span>
                    </div>
                  )}
                  {aeroSurveillances.map((s: any) => (
                    <div key={s.id} className="space-y-1">
                      <SurveillanceCard
                        key={s.id}
                        surveillance={s}
                        aerodrome={aerodrome}
                        nbEcarts={ecarts.filter(e => e.surveillance_id === s.id).length}
                        profilScore={profilsRisque?.[s.aerodrome_id]?.score_global}
                        userRole={userRole}
                        onView={() => handleViewDetails(s)}
                      onEdit={() => handleEditSurveillance(s)}
                      onDelete={() => handleDeleteSurveillance(s.id)}
                      onContinue={() => handleContinue(s)}
                      onTransmit={() => handleTransmit(s)}
                      onViewChecklist={() => handleChecklistNavigation(s)}
                      onViewEcarts={() => {
                        const portee = s.portee || [];
                        const hasSGS = portee.includes('SGS');
                        if (hasSGS && portee.length > 1) {
                          setEcartChoiceSurveillance(s);
                          setShowEcartChoice(true);
                        } else if (hasSGS) {
                          router.push(`/surveillance/${s.id}/ecarts/sgs`);
                        } else {
                          router.push(`/surveillance/${s.id}/ecarts`);
                        }
                      }}
                      onViewRapport={() => handleViewSurveillance(s, 'rapport')}
                      onViewLettre={() => openLettreModal(s)}
                      onViewTransmission={() => handleTransmit(s)}
                    />
                    {rendreActionsTermine(s, aerodrome)}
                    </div>
                  ))}
                </AccordionSection>
              ))}

              {surveillancesByAerodrome.length === 0 && (
                <Card className="text-center">
                  <Eye className="h-12 w-12 text-muted-foreground mx-auto mb-4 opacity-30" />
                  <p className="text-body text-muted-foreground">Aucune surveillance active trouvée</p>
                </Card>
              )}
            </AccordionGroup>
          )}

          {/* VUE GRILLE */}
          {viewMode === 'grid' && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {filteredSurveillances.map(surveillance => {
                const aerodrome = aerodromes.find(a => a.id === surveillance.aerodrome_id);
                const hasExemptions = exemptionsActivesParAerodrome.has(surveillance.aerodrome_id);
                return (
                  <div key={surveillance.id} className={`space-y-1 ${hasExemptions ? 'border-l-4 border-l-warning' : ''}`}>
                    <SurveillanceCard
                      surveillance={surveillance}
                      aerodrome={aerodrome}
                      nbEcarts={ecarts.filter(e => e.surveillance_id === surveillance.id).length}
                      profilScore={profilsRisque?.[surveillance.aerodrome_id]?.score_global}
                      userRole={userRole}
                      onView={() => handleViewDetails(surveillance)}
                      onEdit={() => handleEditSurveillance(surveillance)}
                      onDelete={() => handleDeleteSurveillance(surveillance.id)}
                      onContinue={() => handleContinue(surveillance)}
                      onTransmit={() => handleTransmit(surveillance)}
                      onViewChecklist={() => handleChecklistNavigation(surveillance)}
                      onViewEcarts={() => {
                        const portee = surveillance.portee || [];
                        const hasSGS = portee.includes('SGS');
                        if (hasSGS && portee.length > 1) {
                          setEcartChoiceSurveillance(surveillance);
                          setShowEcartChoice(true);
                        } else if (hasSGS) {
                          router.push(`/surveillance/${surveillance.id}/ecarts/sgs`);
                        } else {
                          router.push(`/surveillance/${surveillance.id}/ecarts`);
                        }
                      }}
                      onViewRapport={() => handleViewSurveillance(surveillance, 'rapport')}
                      onViewLettre={() => openLettreModal(surveillance)}
                      onViewTransmission={() => handleTransmit(surveillance)}
                    />
                    {rendreActionsTermine(surveillance, aerodrome)}
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}


      {/* MODALS via createPortal */}

      {/* Formulaire (modification uniquement) */}
      <FormShell
        open={!!mounted && formOpen}
        onClose={() => setFormOpen(false)}
        title="Modifier la surveillance"
        icon={Eye}
        size="3xl"
        dataRole={userRole}
      >
        <SurveillanceForm
          surveillance={editingSurveillance}
          onClose={() => setFormOpen(false)}
          onSuccess={() => { setFormOpen(false); setEditingSurveillance(null); }}
          userRole={userRole}
        />
      </FormShell>

      {/* Lettre de transmission — modale */}
      {mounted && lettreModalOpen && lettreSurveillance && createPortal(
        <div
          className="modal-overlay"
          data-role={userRole}
          onClick={() => setLettreModalOpen(false)}
        >
          <div role="dialog" aria-modal="true" aria-label="Fenêtre de dialogue"
            className="modal-content max-w-2xl w-full max-h-[90vh] overflow-y-auto"
            onClick={e => e.stopPropagation()}
          >
            <div className="border-t-4 border-t-brand rounded-2xl overflow-hidden">
              <div className="modal-header bg-gradient-to-r from-brand/10 to-transparent">
                <div className="modal-title flex items-center gap-2">
                  <Mail className="w-5 h-5 text-brand" />
                  Lettre de transmission
                </div>
                <button
                  className="modal-close"
                  onClick={() => setLettreModalOpen(false)}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="modal-body p-6">
                <SurveillanceLettre
                  surveillanceId={lettreSurveillance.id}
                  aerodrome={aerodromes.find(a => a.id === lettreSurveillance.aerodrome_id)}
                  onLettreSignee={() => setLettreModalOpen(false)}
                  userRole={userRole}
                />
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}
      {/* Choix Écarts SGS/Standard */}
      {mounted && showEcartChoice && ecartChoiceSurveillance && createPortal(
        <div className="modal-overlay" data-role={userRole} onClick={() => setShowEcartChoice(false)}>
          <div role="dialog" aria-modal="true" aria-label="Fenêtre de dialogue" className="modal-content max-w-md" onClick={e => e.stopPropagation()}>
            <div className="border-t-4 border-t-brand rounded-2xl overflow-hidden">
              <div className="modal-header bg-gradient-to-r from-brand/10 to-transparent">
                <div className="modal-title flex items-center gap-2">
                  <AlertTriangle className="w-5 h-5 text-brand" />
                  Choisir le type d'écarts
                </div>
                <button className="modal-close" onClick={() => setShowEcartChoice(false)}>
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="modal-body p-5 space-y-3">
                <p className="text-sm text-muted-foreground">
                  Cette surveillance inclut le domaine SGS. Les écarts SGS ont leur propre format d'évaluation. Sélectionnez le type d'écarts à consulter :
                </p>
                <button
                  type="button"
                  className="w-full flex items-center gap-4 p-4 rounded-xl border border-border hover:bg-brand-soft/30 transition-all text-left"
                  onClick={() => {
                    setShowEcartChoice(false);
                    setEcartChoiceSurveillance(null);
                    router.push(`/surveillance/${ecartChoiceSurveillance.id}/reconciliation`);
                  }}
                >
                  <div className="w-10 h-10 rounded-xl bg-brand-soft flex items-center justify-center shrink-0">
                    <FileSignature className="w-5 h-5 text-brand" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-foreground">Écarts Standard</p>
                    <p className="text-xs text-muted-foreground">Écarts au format RAS-14 standard</p>
                  </div>
                  <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
                </button>
                <button
                  type="button"
                  className="w-full flex items-center gap-4 p-4 rounded-xl border border-border hover:bg-brand-soft/30 transition-all text-left"
                  onClick={() => {
                    setShowEcartChoice(false);
                    setEcartChoiceSurveillance(null);
                    router.push(`/surveillance/${ecartChoiceSurveillance.id}/ecarts/sgs`);
                  }}
                >
                  <div className="w-10 h-10 rounded-xl bg-brand-soft flex items-center justify-center shrink-0">
                    <Shield className="w-5 h-5 text-brand" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-foreground">Écarts SGS</p>
                    <p className="text-xs text-muted-foreground">Écarts SGS (PAOE - Annexe 19 OACI)</p>
                  </div>
                  <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}
      {/* Transmission */}
      {transmissionData && (
        <SurveillanceTransmission
          {...transmissionData}
          surveillanceId={transmissionData.surveillance.id}
          onClose={() => {
            setTransmissionOpen(false);
            setTransmissionData(null);
          }}
          onTransmettre={handleTransmissionComplete}
          userRole={userRole}
        />
      )}

    </div>
  );
}
