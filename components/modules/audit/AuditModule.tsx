// components/modules/audit/AuditModule.tsx
// Traçabilité complète des actions — journal append-only

'use client';

import React, { useState, useMemo, useCallback } from 'react';
import { FormShell } from '@/components/ui/FormShell';
import { Card } from '@/components/ui/card';
import { DataTable, type Column } from '@/components/ui/DataTable';
import {
  FileSearch,
  Download,
  Search,
  Calendar,
  Shield,
  Clock,
  Eye,
  AlertCircle,
  AlertTriangle,
  XCircle,
  Key,
  Mail,
  LogIn,
  LogOut,
  FileText,
  Briefcase,
  Users,
  Plane,
  MessageSquare,
  TrendingUp,
  Grid3x3,
  List,
  Filter,
} from 'lucide-react';
import { useAppStore, type AuditLog } from '@/lib/store';
import { ModuleHeader } from '@/components/layout/ModuleHeader';
import { auditUtils } from '@/lib/auditUtils';
import { telechargerCSV } from '@/lib/csv';

const focusClass = "focus:outline-none focus:shadow-[0_0_0_2px_var(--s-accent)] focus:border-transparent transition-all";
const selectStyle = {
  backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='14' viewBox='0 0 24 24' fill='none' stroke='%2394a3b8' stroke-width='2'%3E%3Cpolyline points='6 9 12 15 18 9'/%3E%3C/svg%3E")`,
  backgroundPosition: 'right 0.75rem center',
  backgroundRepeat: 'no-repeat'
};

interface AuditModuleProps {
  userRole: string;
}

const PAGE_SIZE = 50;

// Types d'actions (labels via auditUtils pour éviter la duplication)
const ACTIONS = [
  { id: 'connexion', icon: LogIn, severity: 'success', badgeClass: 'badge success' },
  { id: 'deconnexion', icon: LogOut, severity: 'neutral', badgeClass: 'badge neutral' },
  { id: 'creation', icon: FileText, severity: 'primary', badgeClass: 'badge primary' },
  { id: 'modification', icon: FileText, severity: 'warning', badgeClass: 'badge warning' },
  { id: 'suppression', icon: FileText, severity: 'danger', badgeClass: 'badge danger pulse' },
  { id: 'consultation', icon: Eye, severity: 'info', badgeClass: 'badge teal' },
  { id: 'signature', icon: FileText, severity: 'primary', badgeClass: 'badge primary' },
  { id: 'transmission', icon: Mail, severity: 'teal', badgeClass: 'badge teal' },
  { id: 'generation_code', icon: Key, severity: 'warning', badgeClass: 'badge warning' },
  { id: 'revocation', icon: XCircle, severity: 'danger', badgeClass: 'badge danger pulse' },
];

const MODULES = [
  { id: 'auth', label: 'Authentification', icon: Shield },
  { id: 'aerodromes', label: 'Aérodromes', icon: Plane },
  { id: 'certification', label: 'Certification', icon: FileText },
  { id: 'homologation', label: 'Homologation', icon: FileText },
  { id: 'planning', label: 'Planning', icon: Calendar },
  { id: 'surveillance', label: 'Surveillance', icon: Eye },
  { id: 'ecarts', label: 'Écarts & PAC', icon: AlertTriangle },
  { id: 'evenements', label: 'Événements', icon: AlertCircle },
  { id: 'enquetes', label: 'Enquêtes', icon: MessageSquare },
  { id: 'messagerie', label: 'Messagerie', icon: Mail },
  { id: 'dossiers', label: 'Dossiers', icon: Briefcase },
  { id: 'formation', label: 'Formation', icon: Users },
  { id: 'kit', label: 'Kit Inspecteur', icon: FileText },
  { id: 'utilisateurs', label: 'Utilisateurs', icon: Users },
  { id: 'codes', label: "Codes d'accès", icon: Key },
];

export default function AuditModule({ userRole }: AuditModuleProps) {
  const auditLogs = useAppStore((s) => s.auditLogs);
  const addNotification = useAppStore((s) => s.addNotification);

  const [searchTerm, setSearchTerm] = useState('');
  const [filters, setFilters] = useState({
    action: 'tous',
    module: 'tous',
    utilisateur: 'tous',
    dateDebut: '',
    dateFin: '',
  });
  const [selectedLog, setSelectedLog] = useState<AuditLog | null>(null);
  const [showDetails, setShowDetails] = useState(false);
  const [activeTab, setActiveTab] = useState<'details' | 'raw'>('details');
  const [viewMode, setViewMode] = useState<'liste' | 'compact'>('liste');
  const [currentPage, setCurrentPage] = useState(1);

  const listeLogs = auditLogs ?? [];

  const filteredLogs = useMemo(() => {
    return listeLogs.filter(log => {
      if (searchTerm) {
        const term = searchTerm.toLowerCase();
        const matches =
          log.utilisateur_nom?.toLowerCase().includes(term) ||
          log.entite_nom?.toLowerCase().includes(term) ||
          log.entite_id?.toLowerCase().includes(term) ||
          log.ip?.includes(term);
        if (!matches) return false;
      }

      if (filters.action !== 'tous' && log.action !== filters.action) return false;
      if (filters.module !== 'tous' && log.module !== filters.module) return false;
      if (filters.utilisateur !== 'tous' && log.utilisateur_id !== filters.utilisateur) return false;

      if (filters.dateDebut) {
        const dateDebut = new Date(filters.dateDebut);
        const logDate = new Date(log.date);
        if (logDate < dateDebut) return false;
      }
      if (filters.dateFin) {
        const dateFin = new Date(filters.dateFin);
        dateFin.setHours(23, 59, 59);
        const logDate = new Date(log.date);
        if (logDate > dateFin) return false;
      }

      return true;
    });
  }, [listeLogs, searchTerm, filters]);

  const paginatedLogs = useMemo(() => {
    const start = (currentPage - 1) * PAGE_SIZE;
    return filteredLogs.slice(start, start + PAGE_SIZE);
  }, [filteredLogs, currentPage]);

  const totalPages = Math.ceil(filteredLogs.length / PAGE_SIZE);

  const handlePageChange = useCallback((page: number) => {
    setCurrentPage(page);
    setShowDetails(false);
  }, []);

  // Graphique d'activité — 7 jours (même rendu CSS fiable que le module Registres).
  // Ancré sur aujourd'hui ; si aucune action sur les 7 derniers jours, ancré sur
  // la dernière activité disponible pour que les données existantes restent visibles.
  const showActivityChart = true;
  const chartData = useMemo(() => {
    const logs = listeLogs || [];
    const parserDate = (valeur?: string) => {
      if (!valeur) return null;
      const d = new Date(valeur);
      return Number.isNaN(d.getTime()) ? null : d;
    };
    const cleJour = (d: Date) =>
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

    const compteParJour = new Map<string, number>();
    const datesLogs: Date[] = [];
    for (const log of logs) {
      const d = parserDate(log.date);
      if (!d) continue;
      datesLogs.push(d);
      const k = cleJour(d);
      compteParJour.set(k, (compteParJour.get(k) || 0) + 1);
    }

    const aujourdHui = new Date();
    const debutJour = new Date(aujourdHui.getFullYear(), aujourdHui.getMonth(), aujourdHui.getDate());
    let ancre = debutJour;
    const fenetreCourante = Array.from({ length: 7 }, (_, i) => {
      const d = new Date(debutJour);
      d.setDate(d.getDate() - (6 - i));
      return cleJour(d);
    });
    const totalCourant = fenetreCourante.reduce((s, k) => s + (compteParJour.get(k) || 0), 0);
    if (totalCourant === 0 && datesLogs.length > 0) {
      const plusRecente = new Date(Math.max(...datesLogs.map(d => d.getTime())));
      ancre = new Date(plusRecente.getFullYear(), plusRecente.getMonth(), plusRecente.getDate());
    }

    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(ancre);
      d.setDate(d.getDate() - (6 - i));
      const key = cleJour(d);
      return {
        key,
        date: d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' }),
        libelle: d.toLocaleDateString('fr-FR', { weekday: 'short', day: '2-digit', month: 'short' }),
        activites: compteParJour.get(key) || 0,
      };
    });
  }, [listeLogs]);
  const maxActivitesJour = Math.max(...chartData.map(d => d.activites), 1);
  const totalPeriode = chartData.reduce((s, d) => s + d.activites, 0);

  const stats = useMemo(() => ({
    total: listeLogs.length,
    parAction: listeLogs.reduce((acc, log) => {
      acc[log.action] = (acc[log.action] || 0) + 1;
      return acc;
    }, {} as Record<string, number>),
    utilisateursActifs: new Set(listeLogs.map(l => l.utilisateur_id)).size,
    actionsCritiques: listeLogs.filter(l => l.action === 'suppression' || l.action === 'revocation').length,
  }), [listeLogs]);

  const getActionBadge = useCallback((action: string) => {
    const config = ACTIONS.find(a => a.id === action);
    return config?.badgeClass || 'badge neutral';
  }, []);

  const getActionIcon = useCallback((action: string) => {
    const config = ACTIONS.find(a => a.id === action);
    if (!config) return <FileText className="w-4 h-4" />;
    const Icon = config.icon;
    return <Icon className="w-4 h-4" />;
  }, []);

  const getActionLabel = useCallback((action: string) => {
    return auditUtils.formatAction(action);
  }, []);

  const getModuleIcon = useCallback((moduleId: string) => {
    const config = MODULES.find(m => m.id === moduleId);
    if (!config) return <FileText className="w-4 h-4" />;
    const Icon = config.icon;
    return <Icon className="w-4 h-4" />;
  }, []);

  const getModuleLabel = useCallback((moduleId: string) => {
    const config = MODULES.find(m => m.id === moduleId);
    return config?.label || auditUtils.formatModule(moduleId);
  }, []);

  const handleExportCSV = useCallback(() => {
    const headers = [
      'Date', 'Utilisateur', 'Rôle', 'Action', 'Module',
      "Type d'entité", 'Entité', 'IP', 'Détails',
    ];
    const rows = filteredLogs.map(log => [
      log.date ? new Date(log.date).toLocaleString('fr-FR') : '',
      log.utilisateur_nom || '',
      log.utilisateur_role || '',
      auditUtils.formatAction(log.action),
      auditUtils.formatModule(log.module),
      log.entite_type || '',
      log.entite_nom || log.entite_id || '',
      log.ip || '',
      log.details !== undefined && log.details !== null ? log.details : '',
    ]);
    telechargerCSV(`audit_${new Date().toISOString().slice(0, 10)}`, headers, rows);

    addNotification?.({
      user_id: '',
      type: 'success',
      title: 'Export réussi',
      message: `${filteredLogs.length} lignes exportées en CSV`,
      canal: 'in_app',
    });
  }, [filteredLogs, addNotification]);

  const handleOpenDetails = useCallback((log: AuditLog) => {
    setSelectedLog(log);
    setActiveTab('details');
    setShowDetails(true);
  }, []);

  const utilisateursList = useMemo(() => {
    const unique = new Map<string, { id: string; nom: string }>();
    listeLogs.forEach(log => {
      if (!unique.has(log.utilisateur_id)) {
        unique.set(log.utilisateur_id, {
          id: log.utilisateur_id,
          nom: log.utilisateur_nom,
        });
      }
    });
    return Array.from(unique.values());
  }, [listeLogs]);

  // Vue liste
  const columns: Column<AuditLog>[] = useMemo(() => [
    {
      key: 'date',
      header: 'Date/Heure',
      render: (log) => (
        <div className="flex items-center gap-1.5">
          <Clock className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
          <span className="text-sm">{new Date(log.date).toLocaleString('fr-FR')}</span>
        </div>
      ),
    },
    {
      key: 'utilisateur',
      header: 'Utilisateur',
      render: (log) => (
        <div className="flex items-center gap-2">
          <div className={`w-2 h-2 rounded-full shrink-0 ${
            log.utilisateur_role === 'admin' ? 'bg-brand' :
            log.utilisateur_role === 'inspector' ? 'bg-warning' : 'bg-success'
          }`} />
          <div>
            <p className="text-sm font-medium">{log.utilisateur_nom}</p>
            <p className="text-xs text-muted-foreground">{log.utilisateur_role}</p>
          </div>
        </div>
      ),
    },
    {
      key: 'action',
      header: 'Action',
      render: (log) => (
        <span className={`${getActionBadge(log.action)} flex items-center gap-1 w-fit`}>
          {getActionIcon(log.action)}
          <span>{getActionLabel(log.action)}</span>
        </span>
      ),
    },
    {
      key: 'module',
      header: 'Module',
      render: (log) => (
        <div className="flex items-center gap-2">
          {getModuleIcon(log.module)}
          <span className="text-sm">{getModuleLabel(log.module)}</span>
        </div>
      ),
    },
    {
      key: 'entite',
      header: 'Entité',
      render: (log) => (
        <div>
          <p className="text-xs font-mono">{log.entite_id}</p>
          <p className="text-xs text-muted-foreground">{log.entite_nom || '-'}</p>
        </div>
      ),
    },
    {
      key: 'ip',
      header: 'IP',
      render: (log) => (
        <code className="text-xs bg-muted/30 px-1.5 py-0.5 rounded font-mono">
          {log.ip || '-'}
        </code>
      ),
    },
    {
      key: 'actions',
      header: '',
      headerClassName: 'text-right',
      className: 'text-right',
      render: (log) => (
        <button
          className="action-button hover:text-brand hover:bg-brand/10 transition-all duration-200"
          onClick={(e) => { e.stopPropagation(); handleOpenDetails(log); }}
          aria-label="Voir détails" title="Voir détails"
        >
          <Eye className="w-4 h-4" />
        </button>
      ),
    },
  ], [getActionBadge, getActionIcon, getActionLabel, getModuleIcon, getModuleLabel, handleOpenDetails]);

  const renderListView = () => (
    <DataTable
      data={paginatedLogs}
      columns={columns}
      keyExtractor={(log) => log.id}
      onRowClick={handleOpenDetails}
      emptyState={{
        icon: FileSearch,
        title: 'Aucun log trouvé',
        description: 'Modifiez vos filtres pour élargir la recherche',
      }}
      pagination={{
        total: filteredLogs.length,
        current: currentPage,
        pageSize: PAGE_SIZE,
        onPageChange: handlePageChange,
      }}
    />
  );

  // Vue compacte (cartes)
  const renderCompactView = () => (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
      {paginatedLogs.map((log) => (
        <Card
          key={log.id}
          variant="role"
          className="cursor-pointer transition-all"
          onClick={() => handleOpenDetails(log)}
        >
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-brand-soft flex items-center justify-center">
                {getActionIcon(log.action)}
              </div>
              <div>
                <p className="text-xs font-mono text-foreground">{log.entite_id}</p>
                <p className="text-xs font-medium text-foreground">{log.utilisateur_nom}</p>
              </div>
            </div>
            <span className={getActionBadge(log.action)}>
              {getActionLabel(log.action)}
            </span>
          </div>
          <div className="flex items-center gap-2 text-xs text-foreground mt-2">
            <Clock className="w-3 h-3" />
            <span>{new Date(log.date).toLocaleString('fr-FR')}</span>
          </div>
          <div className="flex items-center gap-2 mt-2">
            {getModuleIcon(log.module)}
            <span className="text-xs text-foreground">{getModuleLabel(log.module)}</span>
            <code className="code-oaci-badge text-[11px] ml-auto">{log.ip || '-'}</code>
          </div>
          <div className="flex justify-end mt-3 pt-2 border-t border-border">
            <button
              className="action-button hover:text-brand hover:bg-brand/10 transition-all duration-200"
              onClick={(e) => { e.stopPropagation(); handleOpenDetails(log); }}
              aria-label="Voir détails" title="Voir détails"
            >
              <Eye className="w-3 h-3" />
            </button>
          </div>
        </Card>
      ))}

      {totalPages > 1 && (
        <div className="col-span-full flex items-center justify-between py-3">
          <span className="text-xs text-muted-foreground">
            {filteredLogs.length} résultat{filteredLogs.length !== 1 ? 's' : ''}
          </span>
          <div className="flex items-center gap-1">
            <button
              className="px-2.5 py-1 text-xs rounded-md border border-border hover:bg-muted disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
              disabled={currentPage <= 1}
              onClick={() => handlePageChange(currentPage - 1)}
            >←</button>
            {Array.from({ length: Math.min(totalPages, 5) }, (_, i) => {
              const start = Math.max(1, currentPage - 2);
              const page = start + i;
              if (page > totalPages) return null;
              return (
                <button
                  key={page}
                  className={`px-2.5 py-1 text-xs rounded-md border transition-colors ${
                    page === currentPage
                      ? 'border-brand bg-brand-soft text-brand font-semibold'
                      : 'border-border hover:bg-muted'
                  }`}
                  onClick={() => handlePageChange(page)}
                >{page}</button>
              );
            })}
            <button
              className="px-2.5 py-1 text-xs rounded-md border border-border hover:bg-muted disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
              disabled={currentPage >= totalPages}
              onClick={() => handlePageChange(currentPage + 1)}
            >→</button>
          </div>
        </div>
      )}

      {filteredLogs.length === 0 && (
        <div className="col-span-full p-12 text-center text-foreground">
          <FileSearch className="w-12 h-12 mx-auto mb-4 opacity-30" />
          <p className="text-body text-foreground">Aucun log trouvé</p>
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-6 animate-fade-up" data-role={userRole} data-module="audit">

      <ModuleHeader
        icon={<FileSearch />}
        title="Journal d'Audit"
        description={`Traçabilité complète des actions — ${stats.total} événements`}
        actions={
          <button onClick={handleExportCSV} className="btn btn-secondary gap-2 hover:bg-secondary/20 transition-all duration-200">
            <Download className="w-4 h-4" />
            CSV
          </button>
        }
      />

      {/* KPIs */}
      <div className="kpi-grid animate-fade-up">
        <div className="kpi-card">
          <div className="kpi-icon bg-brand-soft">
            <FileSearch className="w-5 h-5 text-brand" />
          </div>
          <div className="kpi-label text-foreground">Total événements</div>
          <div className="kpi-value text-foreground">{stats.total}</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-icon bg-brand-soft">
            <Users className="w-5 h-5 text-brand" />
          </div>
          <div className="kpi-label text-foreground">Utilisateurs actifs</div>
          <div className="kpi-value text-foreground">{stats.utilisateursActifs}</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-icon bg-teal-soft">
            <Eye className="w-5 h-5 text-teal" />
          </div>
          <div className="kpi-label text-foreground">Consultations</div>
          <div className="kpi-value text-foreground">{stats.parAction.consultation || 0}</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-icon bg-danger-soft">
            <AlertTriangle className="w-5 h-5 text-danger" />
          </div>
          <div className="kpi-label text-foreground">Actions critiques</div>
          <div className="kpi-value text-danger">{stats.actionsCritiques}</div>
          {stats.actionsCritiques > 0 && (
            <div className="kpi-trend down pulse text-xs text-foreground">Actions à surveiller</div>
          )}
        </div>
      </div>

      {/* Graphique d'activité */}
      {showActivityChart && chartData.length > 0 && (
        <Card
          variant="role"
          title="Activité des 7 derniers jours"
          icon={<TrendingUp className="h-4 w-4" />}
          badge={<span className="badge neutral">{totalPeriode} action{totalPeriode > 1 ? 's' : ''}</span>}
          className="animate-fade-up"
          style={{ animationDelay: '0.05s' } as any}
        >
          <div
            role="img"
            aria-label={`Activité du journal d'audit sur 7 jours : ${chartData.map(d => `${d.libelle} ${d.activites} action${d.activites > 1 ? 's' : ''}`).join(', ')}`}
            className="grid grid-cols-7 gap-2 sm:gap-3 items-end"
          >
            {chartData.map(item => {
              const heightPx = item.activites > 0
                ? Math.max(12, Math.round((item.activites / maxActivitesJour) * 112))
                : 2;
              return (
                <div key={item.key} className="flex min-w-0 flex-col items-center justify-end gap-1">
                  <span className="text-xs font-semibold text-foreground tabular-nums" aria-hidden="true">
                    {item.activites}
                  </span>
                  <div className="flex h-28 w-full items-end justify-center" aria-hidden="true">
                    <div
                      className={`w-full max-w-12 rounded-t-lg transition-all duration-300 ${
                        item.activites > 0 ? 'bg-brand hover:bg-brand/80' : 'bg-muted'
                      }`}
                      style={{ height: `${heightPx}px` }}
                      title={`${item.libelle} : ${item.activites} action${item.activites > 1 ? 's' : ''}`}
                    />
                  </div>
                  <span className="w-full truncate text-center text-xs text-muted-foreground" aria-hidden="true">
                    {item.date}
                  </span>
                </div>
              );
            })}
          </div>
          <p className="text-xs text-muted-foreground mt-3">
            Chaque barre représente le nombre d&apos;actions enregistrées dans le journal d&apos;audit pour la journée correspondante.
          </p>
        </Card>
      )}

      {/* Filtres */}
      <Card className="border-brand/20 bg-brand-soft/30" icon={<Filter className="w-4 h-4 text-brand" />} title="Filtres & recherche">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex-1 min-w-[200px] relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-foreground" />
            <input aria-label="Rechercher (utilisateur, entité, IP...)"
              type="text"
              placeholder="Rechercher (utilisateur, entité, IP...)"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className={`w-full h-10 pl-9 pr-3 rounded-xl border border-border bg-background text-foreground placeholder:text-foreground ${focusClass}`}
            />
          </div>

          <select
            aria-label="Filtrer par action"
            className={`h-10 px-3 pr-8 rounded-xl border border-border bg-background text-foreground text-sm cursor-pointer appearance-none ${focusClass}`}
            style={selectStyle}
            value={filters.action}
            onChange={e => setFilters({ ...filters, action: e.target.value })}
          >
            <option value="tous">Toutes actions</option>
            {ACTIONS.map(a => (
              <option key={a.id} value={a.id}>{auditUtils.formatAction(a.id)}</option>
            ))}
          </select>

          <select
            aria-label="Filtrer par module"
            className={`h-10 px-3 pr-8 rounded-xl border border-border bg-background text-foreground text-sm cursor-pointer appearance-none ${focusClass}`}
            style={selectStyle}
            value={filters.module}
            onChange={e => setFilters({ ...filters, module: e.target.value })}
          >
            <option value="tous">Tous modules</option>
            {MODULES.map(m => (
              <option key={m.id} value={m.id}>{m.label}</option>
            ))}
          </select>

          <select
            aria-label="Filtrer par utilisateur"
            className={`h-10 px-3 pr-8 rounded-xl border border-border bg-background text-foreground text-sm cursor-pointer appearance-none ${focusClass}`}
            style={selectStyle}
            value={filters.utilisateur}
            onChange={e => setFilters({ ...filters, utilisateur: e.target.value })}
          >
            <option value="tous">Tous utilisateurs</option>
            {utilisateursList.map(u => (
              <option key={u.id} value={u.id}>{u.nom}</option>
            ))}
          </select>

          <input
            aria-label="Date de début de la période"
            type="date"
            value={filters.dateDebut}
            onChange={e => setFilters({ ...filters, dateDebut: e.target.value })}
            className={`h-10 px-3 rounded-xl border border-border bg-background text-foreground text-sm ${focusClass}`}
          />

          <input
            aria-label="Date de fin de la période"
            type="date"
            value={filters.dateFin}
            onChange={e => setFilters({ ...filters, dateFin: e.target.value })}
            className={`h-10 px-3 rounded-xl border border-border bg-background text-foreground text-sm ${focusClass}`}
          />

          <div className="view-toggle">
            <button className={viewMode === 'liste' ? 'active' : ''} onClick={() => setViewMode('liste')} aria-label="Vue détaillée" title="Vue détaillée">
              <List className="w-4 h-4" />
            </button>
            <button className={viewMode === 'compact' ? 'active' : ''} onClick={() => setViewMode('compact')} aria-label="Vue compacte" title="Vue compacte">
              <Grid3x3 className="w-4 h-4" />
            </button>
          </div>

          <button onClick={handleExportCSV} className="action-button hover:bg-brand/10 transition-all duration-200" aria-label="Exporter CSV" title="Exporter CSV">
            <Download className="w-4 h-4" />
          </button>
        </div>
      </Card>

      {viewMode === 'liste' && renderListView()}
      {viewMode === 'compact' && renderCompactView()}

      {/* Modal Détails */}
      <FormShell
        open={showDetails && !!selectedLog}
        onClose={() => setShowDetails(false)}
        title="Détails de l'événement"
        icon={FileSearch}
        size="2xl"
        dataRole={userRole}
        tabs={[
          { id: 'details', label: 'Détails' },
          { id: 'raw', label: 'Données brutes' },
        ]}
        activeTab={activeTab}
        onTabChange={(id) => setActiveTab(id as 'details' | 'raw')}
      >
        {selectedLog && (
          <>
            {activeTab === 'details' && (
              <div className="space-y-4 animate-fade-in">
                <div className="form-grid grid-cols-2 gap-4">
                  <div className="form-field">
                    <label className="filter-label">Date et heure</label>
                    <p className="text-body font-medium text-foreground">{new Date(selectedLog.date).toLocaleString('fr-FR')}</p>
                  </div>
                  <div className="form-field">
                    <label className="filter-label">Utilisateur</label>
                    <p className="text-body font-medium text-foreground">{selectedLog.utilisateur_nom}</p>
                    <p className="text-xs text-foreground">{selectedLog.utilisateur_role}</p>
                  </div>
                  <div className="form-field">
                    <label className="filter-label">Action</label>
                    <span className={getActionBadge(selectedLog.action)}>
                      {getActionLabel(selectedLog.action)}
                    </span>
                  </div>
                  <div className="form-field">
                    <label className="filter-label">Module</label>
                    <p className="text-body text-foreground">{getModuleLabel(selectedLog.module)}</p>
                  </div>
                  <div className="form-field">
                    <label className="filter-label">Type d'entité</label>
                    <p className="text-body text-foreground">{selectedLog.entite_type}</p>
                  </div>
                  <div className="form-field">
                    <label className="filter-label">ID entité</label>
                    <p className="code-oaci-badge">{selectedLog.entite_id}</p>
                  </div>
                  <div className="form-field">
                    <label className="filter-label">Nom entité</label>
                    <p className="text-body text-foreground">{selectedLog.entite_nom || '-'}</p>
                  </div>
                  <div className="form-field">
                    <label className="filter-label">IP</label>
                    <code className="code-oaci-badge text-xs">{selectedLog.ip || '-'}</code>
                  </div>
                  <div className="col-span-2 form-field">
                    <label className="filter-label">User Agent</label>
                    <p className="text-small text-foreground truncate">{selectedLog.user_agent || '-'}</p>
                  </div>
                </div>

                {selectedLog.details && (
                  <div className="form-field">
                    <label className="filter-label">Détails supplémentaires</label>
                    <pre className="bg-brand-soft p-3 rounded-xl text-xs overflow-auto max-h-40 font-mono text-foreground">
                      {JSON.stringify(selectedLog.details, null, 2)}
                    </pre>
                  </div>
                )}
              </div>
            )}

            {activeTab === 'raw' && (
              <div className="animate-fade-in">
                <pre className="bg-brand-soft p-4 rounded-xl text-xs overflow-auto max-h-96 font-mono text-foreground">
                  {JSON.stringify(selectedLog, null, 2)}
                </pre>
              </div>
            )}
          </>
        )}
      </FormShell>
    </div>
  );
}
