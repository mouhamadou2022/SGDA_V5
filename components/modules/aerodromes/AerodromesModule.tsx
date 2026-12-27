// components/modules/aerodromes/AerodromesModule.tsx
'use client';
import { formatDateCourte } from '@/lib/utils';

import React, { useState, useMemo, useEffect } from 'react';
import { createPortal } from 'react-dom';
import dynamic from 'next/dynamic';
import { Card } from '@/components/ui/card';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { FormShell } from '@/components/ui/FormShell';
import { useOptimizedStore } from '@/lib/performance/globalOptimizer';
import { useShallow } from 'zustand/react/shallow';
import {
  Plane, Search, Grid3x3, List, Map, Plus, Eye, PenSquare,
  Trash2, Download, Shield, Scale, AlertTriangle, Clock,
  MapPin, X, QrCode, Loader2, Filter, Building2, Sparkles,
} from 'lucide-react';
import { useAppStore, type Aerodrome } from '@/lib/store';
import { toast } from '@/lib/toast';
import { ModuleHeader } from '@/components/layout/ModuleHeader';
import { canWriteOperatorRole } from '@/lib/config';
import { lireRegions } from '@/lib/parametres/referentiel';
import AerodromeForm from '@/components/forms/AerodromeForm';
import AerodromeDetail from './AerodromeDetail';
import { QrCodeGenerator } from './QrCodeGenerator';
// Badges partagés (source unique — voir aerodromeBadges.tsx).
import {
  AerodromeStatutBadge,
  AerodromeTypeBadge,
  EntiteIcon,
} from './aerodromeBadges';
import { classePastilleRisque, classeProgressionRisque } from '@/lib/risque';
import { exporterListePDF, exporterFichePDF } from './aerodromesExport';
import { clavierActivation } from '@/lib/a11y';

const OPERATOR_ROLES = ['dg_operator', 'focal_operator', 'staff_operator'];

const AerodromeMap = dynamic(() => import('@/components/modules/aerodromes/AerodromeMap'), {
  ssr: false,
  loading: () => (
    <div className="h-[400px] bg-brand-soft rounded-xl flex items-center justify-center animate-pulse">
      <MapPin className="h-8 w-8 text-brand" />
    </div>
  ),
});

interface AerodromesModuleProps { userRole: string }

const selectStyle = {
  backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='14' viewBox='0 0 24 24' fill='none' stroke='%2394a3b8' stroke-width='2'%3E%3Cpolyline points='6 9 12 15 18 9'/%3E%3C/svg%3E")`,
  backgroundPosition: 'right 0.75rem center',
  backgroundRepeat: 'no-repeat',
};
const focusClass = 'focus:outline-none focus:shadow-[0_0_0_2px_var(--s-accent)] focus:border-transparent transition-all';

// ── Helpers d'affichage ──────────────────────────────────────────────────────
// getTypeBadge / getStatutBadge / EntiteIcon ont été unifiés dans
// ./aerodromeBadges.tsx ; les couleurs de risque viennent de lib/risque/couleurs.ts.

/** Titre du formulaire selon le contexte (création / édition × type d'entité) */
function getFormTitle(aerodrome?: Aerodrome | null): string {
  if (!aerodrome) return 'Nouvelle infrastructure';
  switch (aerodrome.type_entite) {
    case 'helistation': return "Modifier l'hélistation";
    case 'mixte':       return "Modifier le site mixte";
    default:            return "Modifier l'aérodrome";
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// COMPOSANT PRINCIPAL
// ═══════════════════════════════════════════════════════════════════════════
export default function AerodromesModule({ userRole }: AerodromesModuleProps) {
const { user, certifications, homologations, surveillances, ecarts, deleteAerodrome } = useAppStore(
  useShallow(state => ({
    user: state.user,
    certifications: state.certifications,
    homologations: state.homologations,
    surveillances: state.surveillances,
    ecarts: state.ecarts,
    deleteAerodrome: state.deleteAerodrome
  }))
);
const aerodromes = useOptimizedStore(s => s.aerodromes)
const profilsRisque = useOptimizedStore(s => s.profilsRisque)
const activeDepartement = useAppStore(s => s.activeDepartement)

  const currentUserRole = user?.role || userRole;
  const isOperator = OPERATOR_ROLES.includes(currentUserRole);
  const isManager = canWriteOperatorRole(currentUserRole);

  const [searchTerm,   setSearchTerm]   = useState('');
  const [filters,      setFilters]      = useState({
    region: 'tous', type: 'tous', type_entite: 'tous', statut: 'tous', niveauRisque: 'tous',
  });
  const [viewMode,          setViewMode]          = useState<'liste'|'grille'|'carte'>('liste');
  const [selectedAerodrome, setSelectedAerodrome] = useState<Aerodrome|null>(null);
  const [showDeleteDialog,  setShowDeleteDialog]  = useState(false);
  const [isDeleting,        setIsDeleting]        = useState(false);
  const [showDetailDialog,  setShowDetailDialog]  = useState(false);
  const [showFormDialog,    setShowFormDialog]    = useState(false);
  const [showQrDialog,      setShowQrDialog]      = useState(false);
  const [mapLoaded,         setMapLoaded]         = useState(false);

  const [showExportModal,   setShowExportModal]   = useState(false);
  const [exportSearch,      setExportSearch]      = useState('');
  const [exportIAFormat,    setExportIAFormat]    = useState<'pdf' | 'word' | 'csv'>('pdf');
  const [exportConsigne,    setExportConsigne]    = useState('');
  const [generatingIA,      setGeneratingIA]      = useState<string | null>(null);
  const [exportIAError,     setExportIAError]     = useState<string | null>(null);

  const [mounted,           setMounted]           = useState(false);

  const [currentPage, setCurrentPage] = useState(1)
  const PAGE_SIZE = 20

  useEffect(() => { setMounted(true); return () => setMounted(false); }, []);
  useEffect(() => {
  if (viewMode === 'carte' && !mapLoaded) {
    setMapLoaded(true);
  }
}, [viewMode, mapLoaded]);
useEffect(() => setCurrentPage(1), [filters, searchTerm])

  // ── Filtrage ──────────────────────────────────────────────────────────────
  const filteredAerodromes = useMemo(() => {
    let list = aerodromes.filter(a => !a.deleted_at && (a.departement ?? 'DNSA') === activeDepartement);
    if (isOperator && user?.aerodrome_id) list = list.filter(a => a.id === user.aerodrome_id);

    return list.filter(aero => {
      if (searchTerm) {
        const term = searchTerm.toLowerCase();
        if (!aero.nom.toLowerCase().includes(term) && !aero.code_oaci.toLowerCase().includes(term)) return false;
      }
      if (filters.region      !== 'tous' && aero.region          !== filters.region)      return false;
      if (filters.type        !== 'tous' && aero.type            !== filters.type)        return false;
      if (filters.type_entite !== 'tous' && aero.type_entite     !== filters.type_entite) return false;
      if (filters.statut      !== 'tous' && aero.statut          !== filters.statut)      return false;
      if (filters.niveauRisque !== 'tous') {
        const profil = profilsRisque[aero.id];
        if (!profil || profil.niveau !== filters.niveauRisque) return false;
      }
      return true;
    });
  }, [aerodromes, searchTerm, filters, profilsRisque, isOperator, user?.aerodrome_id, activeDepartement]);

  const paginatedAerodromes = useMemo(() => {
    const start = (currentPage - 1) * PAGE_SIZE
    return filteredAerodromes.slice(start, start + PAGE_SIZE)
  }, [filteredAerodromes, currentPage])

  // Liste pour la modale d'export (recherche dédiée, non bornée par les filtres)
  const exportList = useMemo(() => {
    const term = exportSearch.trim().toLowerCase();
    return aerodromes.filter(a => !a.deleted_at && (a.departement ?? 'DNSA') === activeDepartement)
      .filter(a => {
        if (!term) return true;
        return a.nom.toLowerCase().includes(term) || a.code_oaci.toLowerCase().includes(term);
      })
      .sort((x, y) => x.nom.localeCompare(y.nom, 'fr'));
  }, [aerodromes, exportSearch, activeDepartement]);

  // ── Statistiques ──────────────────────────────────────────────────────────
  const actifs = useMemo(() => {
    let list = aerodromes.filter(a => !a.deleted_at && (a.departement ?? 'DNSA') === activeDepartement)
    if (isOperator && user?.aerodrome_id) list = list.filter(a => a.id === user.aerodrome_id)
    return list
  }, [aerodromes, isOperator, user?.aerodrome_id, activeDepartement])
  const stats = useMemo(() => ({
    total:        actifs.length,
    aerodromes:   actifs.filter(a => a.type_entite === 'aerodrome' || !a.type_entite).length,
    helistations: actifs.filter(a => a.type_entite === 'helistation').length,
    mixtes:       actifs.filter(a => a.type_entite === 'mixte').length,
    certifies:    certifications?.filter(c => actifs.some(a => a.id === c.aerodrome_id) && c.statut_global === 'certifie').length  || 0,
    homologues:   homologations?.filter(h => actifs.some(a => a.id === h.aerodrome_id) && h.statut_global === 'homologue').length  || 0,
    enAlerte:     actifs.filter(a => { const p = profilsRisque[a.id]; return p?.niveau === 'critique' || p?.niveau === 'eleve'; }).length,
  }), [actifs, certifications, homologations, profilsRisque]);

  // ── Certification badge ───────────────────────────────────────────────────
  const getCertificationBadge = (aerodromeId: string) => {
    if (certifications?.find(c => c.aerodrome_id === aerodromeId && c.statut_global === 'certifie'))
      return <span className="badge success">Certifié</span>;
    if (homologations?.find(h => h.aerodrome_id === aerodromeId && h.statut_global === 'homologue'))
      return <span className="badge teal">Homologué</span>;
    return <span className="badge neutral">-</span>;
  };

  // ── Handlers ─────────────────────────────────────────────────────────────
  const handleDelete = (aerodrome: Aerodrome) => {
    if (!isManager) return;
    setSelectedAerodrome(aerodrome); setShowDeleteDialog(true);
  };
  const confirmDelete = async () => {
    if (!isManager) return;
    if (!selectedAerodrome) return
    setIsDeleting(true)
    try {
      await deleteAerodrome(selectedAerodrome.id)
      toast('success', 'Aérodrome supprimé', selectedAerodrome.code_oaci)
    } catch (error) {
      console.error('Erreur suppression aérodrome:', error)
      toast('error', 'Échec suppression', selectedAerodrome.code_oaci)
    } finally {
      setIsDeleting(false)
      setShowDeleteDialog(false)
      setSelectedAerodrome(null)
    }
  };
  const handleViewDetails  = (aerodrome: Aerodrome) => { setSelectedAerodrome(aerodrome); setShowDetailDialog(true); };
  const handleEdit = () => {
    if (!isManager) return;
    setShowDetailDialog(false);
    setShowFormDialog(true);
  };
  const handleDirectEdit = (aerodrome: Aerodrome) => {
    if (!isManager) return;
    setSelectedAerodrome(aerodrome);
    setShowDetailDialog(false);
    setShowFormDialog(true);
  };

  const closeForm = () => { setShowFormDialog(false); setSelectedAerodrome(null); };

  // ── Export PDF ────────────────────────────────────────────────────────────
  const [exportingPdf, setExportingPdf] = useState(false);

  // Exports PDF extraits : voir ./aerodromesExport.ts (mêmes données, mêmes toasts).
  const handleExportListePDF = () => exporterListePDF({
    aerodromes: filteredAerodromes, profilsRisque,
    setExporting: setExportingPdf, notify: toast,
  });

  const handleExportFichePDF = (aero: Aerodrome) => exporterFichePDF({
    aero,
    ctx: { profilsRisque, certifications, homologations, ecarts, surveillances },
    setExporting: setExportingPdf,
    closeExportModal: () => setShowExportModal(false),
    notify: toast,
  });

  // Rapport IA contextuel (PDF ou Word) : aérodrome précis ou synthèse réseau.
  const handleRapportIA = async (aero: Aerodrome | null) => {
    if (generatingIA || exportingPdf) return;
    setExportIAError(null);
    setGeneratingIA(aero ? aero.id : 'global');
    try {
      const { genererRapportIA } = await import('@/lib/documents/rapportIA');
      const redacteur = user ? `${user.prenom || ''} ${user.nom || ''}`.trim() : undefined;
      const res = await genererRapportIA({
        module: 'aerodrome',
        aerodromeId: aero?.id,
        instruction: exportConsigne.trim() || undefined,
        format: exportIAFormat,
        redacteur: redacteur || undefined,
      });
      if (!res.ok) {
        setExportIAError(res.error || 'Génération du rapport IA impossible.');
        return;
      }
      toast(
        'success',
        `${res.nomFichier || 'Rapport téléchargé'} — rapport ${res.format === 'word' ? 'Word' : res.format === 'csv' ? 'CSV' : 'PDF'} généré à partir des données réelles.`,
        'Rapport IA généré',
      );
      setShowExportModal(false);
      setExportConsigne('');
    } catch (err) {
      setExportIAError(err instanceof Error ? err.message : 'Génération du rapport IA impossible.');
    } finally {
      setGeneratingIA(null);
    }
  };

  // ── Vue Liste ─────────────────────────────────────────────────────────────
  const renderListView = () => {
    const columns: Column<Aerodrome>[] = [
      { key: 'code_oaci', header: 'Code OACI', render: (a) => <span className="code-oaci-badge">{a.code_oaci}</span> },
      { key: 'nom', header: 'Nom', render: (a) => <span className="font-medium">{a.nom}</span> },
      { key: 'region', header: 'Région', render: (a) => <span>{a.region}</span> },
      { key: 'type', header: 'Type', render: (a) => <AerodromeTypeBadge type={a.type} typeEntite={a.type_entite} /> },
      { key: 'statut', header: 'Statut', render: (a) => <AerodromeStatutBadge statut={a.statut} /> },
      { key: 'certification', header: 'Certification', render: (a) => getCertificationBadge(a.id) },
      {
        key: 'derniere_surv',
        header: 'Dernière surv.',
        render: (a) => {
          const derniereSurv = surveillances
            .filter(s => s.aerodrome_id === a.id && s.statut === 'transmise')
            .sort((a, b) => new Date(b.date_fin).getTime() - new Date(a.date_fin).getTime())[0];
          return derniereSurv ? (
            <div className="flex items-center gap-1">
              <Clock className="w-3 h-3 text-muted-foreground" />
              <span className="text-small">{formatDateCourte(derniereSurv.date_fin)}</span>
            </div>
          ) : <span className="text-muted-foreground">-</span>;
        },
      },
      {
        key: 'ecarts',
        header: 'Écarts',
        render: (a) => {
          const ecartsOuverts = ecarts.filter(e => e.aerodrome_id === a.id && e.statut !== 'cloture').length;
          const ecartsCritiques = ecarts.filter(e => e.aerodrome_id === a.id && e.niveau_risque === 'critique' && e.statut !== 'cloture').length;
          return ecartsOuverts > 0 ? (
            <div className="flex items-center gap-1">
              <span className={ecartsCritiques > 0 ? 'badge danger' : 'badge warning'}>{ecartsOuverts}</span>
              {ecartsCritiques > 0 && <span className="badge danger animate-pulse text-[11px] ml-1">{ecartsCritiques}c</span>}
            </div>
          ) : <span className="text-muted-foreground">0</span>;
        },
      },
      {
        key: 'score_risque',
        header: 'Score risque',
        render: (a) => {
          const profil = profilsRisque[a.id];
          return profil ? <span className={classePastilleRisque(profil.niveau)}>{profil.score_global}%</span> : <span className="text-muted-foreground">-</span>;
        },
      },
      {
        key: 'actions',
        header: '',
        className: 'text-right',
        render: (a) => (
          <div className="flex justify-end gap-2" onClick={(e) => e.stopPropagation()}>
            <button className="action-button" aria-label={`Voir la fiche de ${a.nom}`} title="Voir la fiche" onClick={() => handleViewDetails(a)}><Eye className="w-4 h-4" aria-hidden="true"/></button>
            {isManager && <>
              <button className="action-button" aria-label={`Modifier ${a.nom}`} title="Modifier" onClick={() => handleDirectEdit(a)}><PenSquare className="w-4 h-4" aria-hidden="true"/></button>
              <button className="action-button danger" aria-label={`Supprimer ${a.nom}`} title="Supprimer" onClick={() => handleDelete(a)}><Trash2 className="w-4 h-4" aria-hidden="true"/></button>
            </>}
          </div>
        ),
      },
    ];

    return (
      <DataTable
        data={paginatedAerodromes}
        columns={columns}
        keyExtractor={(a) => a.id}
        ariaLabel="Liste des aérodromes"
        onRowClick={(a) => handleViewDetails(a)}
        emptyState={{ icon: MapPin, title: 'Aucune infrastructure correspondant aux critères' }}
        pagination={{ total: filteredAerodromes.length, current: currentPage, pageSize: PAGE_SIZE, onPageChange: setCurrentPage }}
        headerClassName="bg-brand-soft/40"
      />
    );
  };

  // ── Vue Grille ────────────────────────────────────────────────────────────
  const renderGridView = () => (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
      {filteredAerodromes.length === 0 ? (
        <div className="col-span-3 text-center py-16 text-muted-foreground">
          <MapPin className="w-10 h-10 mx-auto mb-3 opacity-20" />
          Aucune infrastructure correspondant aux critères
        </div>
      ) : filteredAerodromes.map(aerodrome => {
        const profil = profilsRisque[aerodrome.id];
        const ecartsOuverts = ecarts.filter(e => e.aerodrome_id === aerodrome.id && e.statut !== 'cloture').length;
        const borderColor = profil?.niveau === 'critique' ? 'border-danger' : profil?.niveau === 'eleve' ? 'border-warning' : 'border-brand';

        return (
          <div role="button" tabIndex={0} onKeyDown={clavierActivation} key={aerodrome.id}
            className={`card cursor-pointer transition-all border-l-4 ${borderColor}`}
            onClick={() => handleViewDetails(aerodrome)}>
            <div className="card-header flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-brand-soft flex items-center justify-center">
                  <EntiteIcon typeEntite={aerodrome.type_entite} className="w-4 h-4 text-brand" />
                </div>
                <span className="code-oaci-badge">{aerodrome.code_oaci}</span>
              </div>
              <AerodromeTypeBadge type={aerodrome.type} typeEntite={aerodrome.type_entite} />
            </div>
            <div className="card-content">
              <h4 className="heading-4 font-semibold mb-2 truncate">{aerodrome.nom}</h4>
              <div className="flex items-center gap-1 text-small text-muted-foreground mb-3">
                <MapPin className="w-4 h-4 text-brand" />{aerodrome.region}
              </div>
              {profil && (
                <div className="mb-3">
                  <div className="flex items-center justify-between text-small mb-1">
                    <span className="text-muted-foreground">Risque</span>
                    <span className={classePastilleRisque(profil.niveau)}>{profil.score_global}%</span>
                  </div>
                  <div className={`progress h-1 ${classeProgressionRisque(profil.niveau)}`}>
                    <div className="progress-bar" style={{ width: `${profil.score_global}%` }} />
                  </div>
                </div>
              )}
              <div className="flex items-center justify-between text-small mt-2">
                {getCertificationBadge(aerodrome.id)}
                {ecartsOuverts > 0 && (
                  <span className="badge danger animate-pulse text-[11px]">{ecartsOuverts} écart{ecartsOuverts > 1 ? 's' : ''}</span>
                )}
              </div>
            </div>
            <div className="card-footer flex justify-between items-center">
              <span className="text-small text-brand hover:underline cursor-pointer">Voir fiche</span>
              <div className="flex gap-1">
                <button className="action-button" onClick={e => { e.stopPropagation(); setSelectedAerodrome(aerodrome); setShowQrDialog(true); }} aria-label="QR Code" title="QR Code"><QrCode className="w-4 h-4"/></button>
                {isManager && <button className="action-button" aria-label={`Modifier ${aerodrome.nom}`} title="Modifier" onClick={e => { e.stopPropagation(); handleDirectEdit(aerodrome); }}><PenSquare className="w-4 h-4" aria-hidden="true"/></button>}
                <button className="action-button" onClick={e => { e.stopPropagation(); handleExportFichePDF(aerodrome); }} aria-label="Exporter la fiche PDF" title="Exporter la fiche PDF"><Download className="w-4 h-4"/></button>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );

  // ── Vue Carte ─────────────────────────────────────────────────────────────
  const renderMapView = () => (
  <div className="card overflow-hidden">
    <div className="card-content p-0">
      {!mapLoaded && viewMode === 'carte' && (
        <div className="h-[400px] bg-brand-soft rounded-xl flex items-center justify-center animate-pulse">
          <MapPin className="h-8 w-8 text-brand" />
          <span className="ml-2 text-muted-foreground">Chargement de la carte...</span>
        </div>
      )}
      {(mapLoaded || viewMode !== 'carte') && (
        <div className={viewMode === 'carte' ? 'block' : 'hidden'}>
          <AerodromeMap aerodromes={filteredAerodromes} />
        </div>
      )}
    </div>
  </div>
);

  // ── Modale Suppression ────────────────────────────────────────────────────
  // ── Modale Détail ─────────────────────────────────────────────────────────
  // ── Modale Formulaire ─────────────────────────────────────────────────────
  // La progression est gérée en interne par FormShell (injectée via cloneElement).
  // Le Module ne re-render plus sur les changements de progression du formulaire.

  if (!mounted) return null;

  return (
    <div className="space-y-6 animate-fade-up" data-role={currentUserRole} data-module="aerodromes">

      <ModuleHeader
        icon={<Plane />}
        title={isOperator ? 'Mon Infrastructure' : 'Aérodromes & Hélistations'}
        description={isOperator ? 'Consultation de votre infrastructure' : 'Gestion des infrastructures aéronautiques du Sénégal'}
        actions={isManager ? (
          <button onClick={() => { setSelectedAerodrome(null); setShowFormDialog(true); }} className="btn btn-primary gap-2">
            <Plus className="w-4 h-4" />Nouvelle infrastructure
          </button>
        ) : undefined}
      />

      {/* ── KPIs ─────────────────────────────────────────────────────────── */}
      <div className="kpi-grid">
        {[
          { icon: Plane,      bg: 'bg-brand-soft', color: 'text-brand', label: 'Total',              value: stats.total },
          { icon: Building2,  bg: 'bg-neutral-soft',      color: 'text-foreground',   label: 'Aérodromes',        value: stats.aerodromes },
          ...(stats.helistations > 0 || !isOperator ? [{
            icon: Shield, bg: 'bg-warning-soft', color: 'text-warning', label: 'Hélistations / Mixtes', value: stats.helistations + stats.mixtes,
          }] : []),
          { icon: Shield,     bg: 'bg-success-soft',      color: 'text-success',       label: 'Certifiés',         value: stats.certifies },
          { icon: Scale,      bg: 'bg-info-soft',         color: 'text-info',          label: 'Homologués',        value: stats.homologues },
          { icon: AlertTriangle, bg: 'bg-danger-soft',    color: 'text-danger',        label: 'En alerte',          value: stats.enAlerte },
        ].map((kpi, i) => (
          <div key={i} className="kpi-card">
            <div className={`kpi-icon ${kpi.bg}`}><kpi.icon className={`w-5 h-5 ${kpi.color}`} /></div>
            <div className="kpi-label">{kpi.label}</div>
            <div className={`kpi-value ${kpi.color}`}>{kpi.value}</div>
          </div>
        ))}
      </div>

      {/* ── Barre de filtres ──────────────────────────────────────────────── */}
      {!isOperator && (
        <Card className="border-brand/20 bg-brand-soft/30" icon={<Filter className="w-4 h-4 text-brand" />} title="Filtres & recherche">
          <div className="flex flex-wrap items-center gap-3">
            {/* Recherche */}
            <div className="flex-1 min-w-[200px] relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground"/>
              <input aria-label="Rechercher par nom ou code OACI…" type="text" placeholder="Rechercher par nom ou code OACI…" value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
                className={`w-full h-10 pl-9 pr-3 rounded-xl border border-border bg-background text-foreground placeholder:text-muted-foreground ${focusClass}`}/>
            </div>

            {/* Filtre Région */}
            <select aria-label="Filtrer par région" value={filters.region} onChange={e => setFilters({...filters, region: e.target.value})}
              className={`h-10 px-3 pr-8 rounded-xl border border-border bg-background text-foreground text-sm cursor-pointer appearance-none ${focusClass}`}
              style={selectStyle}>
              <option value="tous">Toutes régions</option>
              {lireRegions().map(r => <option key={r} value={r}>{r}</option>)}
            </select>

            {/* Filtre Type (international/national) */}
            <select aria-label="Filtrer par type" value={filters.type} onChange={e => setFilters({...filters, type: e.target.value})}
              className={`h-10 px-3 pr-8 rounded-xl border border-border bg-background text-foreground text-sm cursor-pointer appearance-none ${focusClass}`}
              style={selectStyle}>
              <option value="tous">Tous types</option>
              <option value="international">International</option>
              <option value="national">National</option>
            </select>

            {/* Filtre Nature (aérodrome / hélistation / mixte) — NOUVEAU */}
            <select aria-label="Filtrer par nature" value={filters.type_entite} onChange={e => setFilters({...filters, type_entite: e.target.value})}
              className={`h-10 px-3 pr-8 rounded-xl border border-border bg-background text-foreground text-sm cursor-pointer appearance-none ${focusClass}`}
              style={selectStyle}>
              <option value="tous">Toutes natures</option>
              <option value="aerodrome">✈ Aérodromes</option>
              <option value="helistation">🚁 Hélistations</option>
              <option value="mixte">✈🚁 Mixtes</option>
            </select>

            {/* Filtre Risque */}
            <select aria-label="Filtrer par niveau de risque" value={filters.niveauRisque} onChange={e => setFilters({...filters, niveauRisque: e.target.value})}
              className={`h-10 px-3 pr-8 rounded-xl border border-border bg-background text-foreground text-sm cursor-pointer appearance-none ${focusClass}`}
              style={selectStyle}>
              <option value="tous">Tous risques</option>
              <option value="faible">Faible</option>
              <option value="moyen">Modéré</option>
              <option value="eleve">Élevé</option>
              <option value="critique">Critique</option>
            </select>

            {/* Filtre Statut */}
            <select aria-label="Filtrer par statut" value={filters.statut} onChange={e => setFilters({...filters, statut: e.target.value})}
              className={`h-10 px-3 pr-8 rounded-xl border border-border bg-background text-foreground text-sm cursor-pointer appearance-none ${focusClass}`}
              style={selectStyle}>
              <option value="tous">Tous statuts</option>
              <option value="actif">Actif</option>
              <option value="brouillon">Brouillon</option>
              <option value="suspendu">Suspendu</option>
              <option value="ferme">Fermé</option>
            </select>

            {/* Compteur résultats */}
            <span className="text-xs text-muted-foreground whitespace-nowrap ml-auto">
              {filteredAerodromes.length} résultat{filteredAerodromes.length !== 1 ? 's' : ''}
            </span>

            {/* Toggle vue */}
            <div className="view-toggle">
              <button className={viewMode==='liste'  ? 'active' : ''} onClick={() => setViewMode('liste')}  aria-label="Vue liste" title="Vue liste"><List     className="w-4 h-4"/></button>
              <button className={viewMode==='grille' ? 'active' : ''} onClick={() => setViewMode('grille')} aria-label="Vue grille" title="Vue grille"><Grid3x3 className="w-4 h-4"/></button>
              <button className={viewMode==='carte'  ? 'active' : ''} onClick={() => setViewMode('carte')}  aria-label="Vue carte" title="Vue carte"><Map      className="w-4 h-4"/></button>
            </div>

            <button className="action-button" onClick={() => { setExportSearch(''); setShowExportModal(true); }} aria-label="Exporter une fiche ou la liste en PDF" title="Exporter une fiche ou la liste en PDF" disabled={exportingPdf}><Download className="w-4 h-4"/></button>
          </div>
        </Card>
      )}

      {/* ── Vue principale ────────────────────────────────────────────────── */}
      {viewMode === 'liste'  && renderListView()}
      {viewMode === 'grille' && renderGridView()}
      {viewMode === 'carte'  && renderMapView()}

      {/* ── Modale Suppression (inline — type stable) ── */}
      {showDeleteDialog && selectedAerodrome && createPortal(
        <div className="modal-overlay" data-role={currentUserRole} onClick={() => setShowDeleteDialog(false)}>
          <div role="dialog" aria-modal="true" aria-label="Fenêtre de dialogue" className="modal-content max-w-md rounded-2xl overflow-hidden border-t-4 border-t-brand" onClick={e => e.stopPropagation()}>
            <div className="modal-header border-b border-border bg-gradient-to-r from-brand/10 to-transparent">
              <div className="modal-title text-danger flex items-center gap-2"><AlertTriangle className="w-5 h-5"/>Confirmer la suppression</div>
              <button className="modal-close" aria-label="Fermer" title="Fermer" onClick={() => setShowDeleteDialog(false)}><X className="w-4 h-4"/></button>
            </div>
            <div className="modal-body p-5 space-y-4">
              <p className="text-body">Êtes-vous sûr de vouloir supprimer <span className="font-semibold text-brand">{selectedAerodrome.code_oaci}</span> ?</p>
              <p className="text-small text-muted-foreground mt-2">Cette action est irréversible.</p>
            </div>
            <div className="modal-footer border-t border-border p-4 flex justify-end gap-2">
              <button className="btn btn-secondary" onClick={() => setShowDeleteDialog(false)} disabled={isDeleting}>
                <X className="w-4 h-4" />
                Annuler
              </button>
              <button className="btn btn-danger" onClick={confirmDelete} disabled={isDeleting}>
                {isDeleting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                {isDeleting ? 'Suppression...' : 'Supprimer définitivement'}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* ── Modale Détail — FormShell gère le portail, les onglets et l'accessibilité ── */}
      {showDetailDialog && selectedAerodrome && (
        <AerodromeDetail
          open={showDetailDialog}
          aerodrome={selectedAerodrome}
          onClose={() => setShowDetailDialog(false)}
          onEdit={handleEdit}
          canEdit={isManager}
          onExport={() => handleExportFichePDF(selectedAerodrome)}
          onQr={() => { setShowDetailDialog(false); setShowQrDialog(true); }}
          userRole={currentUserRole}
        />
      )}

      {/* ── Modale Formulaire (inline — type stable, FormShell/AerodromeForm sont des imports) ── */}
      {showFormDialog && (
        <FormShell
          open={showFormDialog}
          onClose={closeForm}
          title={getFormTitle(selectedAerodrome)}
          icon={Plane}
          size="4xl"
          dataRole={userRole}
        >
          <AerodromeForm
            aerodrome={selectedAerodrome || undefined}
            onClose={closeForm}
            onSuccess={closeForm}
            userRole={userRole}
          />
        </FormShell>
      )}

      {/* ── Modale QR Code ── */}
      {showQrDialog && selectedAerodrome && createPortal(
        <div className="modal-overlay" onClick={() => setShowQrDialog(false)}>
          <div role="dialog" aria-modal="true" aria-label="Fenêtre de dialogue" className="modal-content max-w-md rounded-2xl overflow-hidden border-t-4 border-t-brand" onClick={e => e.stopPropagation()}>
            <div className="modal-header border-b border-border bg-gradient-to-r from-brand/10 to-transparent">
              <div className="modal-title">
                <QrCode className="w-5 h-5 text-brand" />
                QR Code — {selectedAerodrome.code_oaci}
              </div>
              <button className="modal-close" aria-label="Fermer" title="Fermer" onClick={() => setShowQrDialog(false)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="modal-body p-5">
              <QrCodeGenerator aerodrome={selectedAerodrome} />
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* ── Modale Sélection Export (fiche PDF, liste PDF, Rapport IA) ── */}
      {showExportModal && createPortal(
        <div className="modal-overlay" onClick={() => { if (!generatingIA) { setShowExportModal(false); setExportIAError(null) } }}>
          <div role="dialog" aria-modal="true" aria-label="Exporter ou rédiger un rapport" className="modal-content max-w-2xl max-h-[85vh] rounded-2xl overflow-hidden border-t-4 border-t-brand flex flex-col" onClick={e => e.stopPropagation()}>
            <div className="modal-header border-b border-border bg-gradient-to-r from-brand/10 to-transparent">
              <div className="modal-title">
                <Download className="w-5 h-5 text-brand" />
                Exporter une fiche ou rédiger un rapport IA
              </div>
              <button className="modal-close" aria-label="Fermer" title="Fermer" onClick={() => { if (!generatingIA) { setShowExportModal(false); setExportIAError(null) } }} disabled={!!generatingIA}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="modal-body p-5 flex flex-col gap-4 min-h-0 overflow-hidden">
              <p className="text-small text-muted-foreground">
                Sélectionnez une infrastructure pour générer sa <span className="font-semibold text-foreground">fiche descriptive PDF</span> (consultable hors ligne) ou demander à AERORISQ un <span className="font-semibold text-foreground">rapport IA</span> rédigé à partir des données réelles.
              </p>

              <div className="rounded-xl border border-border bg-background/60 p-3 flex flex-col gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-brand" aria-hidden="true" />
                    Rapport IA — page de garde, sommaire, résumé exécutif, en-tête ANACIM et pagination inclus
                  </span>
                  <div className="ml-auto flex items-center gap-1" role="group" aria-label="Format du rapport IA">
                    {(['pdf', 'word', 'csv'] as const).map(f => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => setExportIAFormat(f)}
                        disabled={!!generatingIA}
                        className={`px-2.5 py-1 rounded-lg border text-xs ${exportIAFormat === f ? 'border-brand bg-brand/10 font-medium text-foreground' : 'border-border text-foreground/70'}`}
                      >
                        {f === 'pdf' ? 'PDF' : f === 'word' ? 'Word' : 'CSV'}
                      </button>
                    ))}
                  </div>
                </div>
                <input
                  aria-label="Consigne optionnelle pour le rapport IA"
                  type="text"
                  placeholder="Consigne optionnelle pour l'IA (ex. : synthèse pour le DG, insister sur les écarts critiques)"
                  value={exportConsigne}
                  onChange={e => setExportConsigne(e.target.value)}
                  disabled={!!generatingIA}
                  className="w-full h-9 px-3 rounded-lg border border-border bg-background text-foreground text-xs placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-brand"
                />
              </div>

              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground"/>
                <input aria-label="Rechercher par nom ou code OACI…" type="text" placeholder="Rechercher par nom ou code OACI…" value={exportSearch}
                  onChange={e => setExportSearch(e.target.value)}
                  className="w-full h-10 pl-9 pr-3 rounded-xl border border-border bg-background text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-brand"/>
              </div>
              <div className="overflow-y-auto border border-border rounded-xl divide-y divide-border min-h-[220px] max-h-[40vh]">
                {exportList.length === 0 ? (
                  <div className="py-10 text-center text-muted-foreground text-sm">
                    <MapPin className="w-8 h-8 mx-auto mb-2 opacity-20" />
                    Aucune infrastructure correspondante
                  </div>
                ) : exportList.map(a => {
                  const p = profilsRisque[a.id];
                  const ecartsN = ecarts.filter(e => e.aerodrome_id === a.id && e.statut !== 'cloture').length;
                  const occupe = !!generatingIA || exportingPdf;
                  return (
                    <div key={a.id} className="w-full flex items-center justify-between gap-2 px-4 py-3 hover:bg-brand-soft/40 transition-colors">
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <div className="w-8 h-8 rounded-xl bg-brand-soft flex items-center justify-center shrink-0">
                          <EntiteIcon typeEntite={a.type_entite} className="w-4 h-4 text-brand" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="code-oaci-badge">{a.code_oaci}</span>
                            <span className="font-medium text-sm truncate">{a.nom}</span>
                          </div>
                          <div className="text-xs text-muted-foreground truncate">
                            {a.region}
                            {p && <span className={`ml-2 ${classePastilleRisque(p.niveau)}`}>{p.score_global}%</span>}
                            {ecartsN > 0 && <span className="badge warning ml-2 text-[11px]">{ecartsN} écarts</span>}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button type="button" onClick={() => handleExportFichePDF(a)} disabled={occupe}
                          className="action-button" title="Exporter la fiche PDF" aria-label={`Exporter la fiche PDF de ${a.code_oaci}`}>
                          <Download className="w-4 h-4" />
                        </button>
                        <button type="button" onClick={() => handleRapportIA(a)} disabled={occupe}
                          className="btn btn-sm btn-secondary gap-1 whitespace-nowrap" title={`Rédiger un rapport IA sur ${a.code_oaci}`}>
                          {generatingIA === a.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5 text-brand" />}
                          Rapport IA
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
              {generatingIA && (
                <p className="flex items-center gap-2 text-xs text-foreground/75" role="status" aria-live="polite">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  {generatingIA === 'global' ? 'Rédaction du rapport IA — synthèse réseau…' : 'Rédaction du rapport IA…'}
                </p>
              )}
              {exportIAError && (
                <p className="rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-foreground" role="alert">
                  {exportIAError}
                </p>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                <span className="text-xs text-muted-foreground">
                  {exportList.length} infrastructure{exportList.length !== 1 ? 's' : ''}
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" className="btn btn-secondary gap-2" onClick={() => { setShowExportModal(false); handleExportListePDF(); }} disabled={!!generatingIA || exportingPdf}>
                    {exportingPdf ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                    Exporter la liste ({filteredAerodromes.length})
                  </button>
                  <button type="button" className="btn btn-primary gap-2" onClick={() => handleRapportIA(null)} disabled={!!generatingIA || exportingPdf}>
                    {generatingIA === 'global' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                    Synthèse réseau IA
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
