// components/modules/utilisateurs/UtilisateursModule.tsx
'use client';

import { authFetch } from '@/lib/api/authFetch'
import React, { useState, useMemo, useEffect } from 'react';
import { Users, UserPlus, Search, Filter, Edit3, Trash2, Eye, Mail, Phone, Clock, CheckCircle2, Key, Shield, Building, Briefcase, XCircle, AlertCircle, List, LayoutGrid } from 'lucide-react'
import { useAppStore, type Utilisateur } from '@/lib/store';
import { ModuleHeader } from '@/components/layout/ModuleHeader';
import { Card } from '@/components/ui/card';
import { ROLES } from '@/lib/config';
import { confirmDialog } from '@/lib/confirmDialog';
import { SPECIALITES_INSPECTEUR } from '@/lib/domaines';
import { UtilisateurForm } from '@/components/forms/UtilisateurForm';
import { FormShell } from '@/components/ui/FormShell';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { DemandesAccesPanel } from '@/components/modules/utilisateurs/DemandesAccesPanel';

const focusClass = "focus:outline-none focus:shadow-[0_0_0_2px_var(--s-accent)] focus:border-transparent transition-all";
const selectStyle = { backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='14' viewBox='0 0 24 24' fill='none' stroke='%2394a3b8' stroke-width='2'%3E%3Cpolyline points='6 9 12 15 18 9'/%3E%3C/svg%3E")`, backgroundPosition: 'right 0.75rem center', backgroundRepeat: 'no-repeat' };

interface UtilisateursModuleProps {
  userRole: string;
}

// Types d'inspecteur
const TYPES_INSPECTEUR = [
  { id: 'cadre_technique', label: 'Cadre Technique' },
  { id: 'inspecteur_titulaire', label: 'Inspecteur Titulaire' },
  { id: 'inspecteur_principal', label: 'Inspecteur Principal' },
  { id: 'inspecteur_stagiaire', label: 'Inspecteur Stagiaire' },
];

// Services
const SERVICES = [
  { id: 'normes_aerodromes', label: 'Normes des Aérodromes' },
  { id: 'securite_aerodromes', label: 'Sécurité des Aérodromes' },
];

// Statuts
const STATUTS = [
  { id: 'actif', label: 'Actif', variant: 'success' },
  { id: 'inactif', label: 'Inactif', variant: 'neutral' },
  { id: 'suspendu', label: 'Suspendu', variant: 'danger' },
];

// Couleurs pour les KPIs
const KPI_COLORS = {
  purple: 'bg-brand-soft text-brand',
  teal: 'bg-brand-soft text-brand',
};

// Main component
export default function UtilisateursModule({ userRole }: UtilisateursModuleProps) {
  const utilisateurs = useAppStore(s => s.utilisateurs)
  const aerodromes = useAppStore(s => s.aerodromes)
  const deleteUtilisateur = useAppStore(s => s.deleteUtilisateur)

  // États
  const [searchTerm, setSearchTerm] = useState('');
  const [viewMode, setViewMode] = useState<'liste' | 'grille'>('liste');
  const [filters, setFilters] = useState({
    role: 'tous',
    service: 'tous',
    statut: 'tous',
  });
  const [selectedUtilisateur, setSelectedUtilisateur] = useState<Utilisateur | null>(null);
  const [showDetails, setShowDetails] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [activeTab, setActiveTab] = useState<'informations' | 'securite'>('informations');
  const [currentPage, setCurrentPage] = useState(1);
  const [resetLoading, setResetLoading] = useState(false);
  const [resetResult, setResetResult] = useState<{ message: string; motDePasse?: string; isError?: boolean } | null>(null);
  const PAGE_SIZE = 20;

  const listeUtilisateurs = utilisateurs ?? [];

  // Filtrer les utilisateurs
  const filteredUtilisateurs = useMemo(() => {
    return listeUtilisateurs.filter(u => {
      if (searchTerm) {
        const term = searchTerm.toLowerCase();
        const matches =
          `${u.prenom} ${u.nom}`.toLowerCase().includes(term) ||
          u.email?.toLowerCase().includes(term) ||
          u.telephone?.includes(term);
        if (!matches) return false;
      }

      if (filters.role !== 'tous' && u.role !== filters.role) return false;
      if (filters.service !== 'tous' && u.service !== filters.service) return false;
      if (filters.statut !== 'tous' && u.statut !== filters.statut) return false;

      return true;
    });
  }, [listeUtilisateurs, searchTerm, filters]);

  const paginatedData = useMemo(() => {
    const start = (currentPage - 1) * PAGE_SIZE;
    return filteredUtilisateurs.slice(start, start + PAGE_SIZE);
  }, [filteredUtilisateurs, currentPage]);
  useEffect(() => { setCurrentPage(1); }, [filters, searchTerm]);

  // Statistiques
  const stats = useMemo(() => ({
    total: listeUtilisateurs.length,
    actifs: listeUtilisateurs.filter(u => u.statut === 'actif').length,
    inactifs: listeUtilisateurs.filter(u => u.statut === 'inactif').length,
    suspendus: listeUtilisateurs.filter(u => u.statut === 'suspendu').length,
    admins: listeUtilisateurs.filter(u => u.role === 'admin').length,
    inspecteurs: listeUtilisateurs.filter(u => u.role === 'inspector').length,
    exploitants: listeUtilisateurs.filter(u => u.role.includes('operator')).length,
  }), [listeUtilisateurs]);

  const getRoleBadge = (role: string) => {
    const variants: Record<string, { label: string; className: string }> = {
      'admin': { label: 'Admin', className: 'bg-brand' },
      'inspector': { label: 'Inspecteur', className: 'bg-brand' },
      'dg_anacim': { label: 'DG ANACIM', className: 'bg-brand' },
      'dg_operator': { label: 'DG Exploitant', className: 'bg-brand' },
      'focal_operator': { label: 'Focal', className: 'bg-brand' },
      'staff_operator': { label: 'Staff', className: 'bg-brand' },
      'guest': { label: 'Invité', className: '' },
    };
    const config = variants[role] || { label: role, className: '' };
    return <span className={`badge primary ${config.className}`}>{config.label}</span>;
  };

  const getStatutBadge = (statut?: string) => {
    const config = STATUTS.find(s => s.id === statut);
    if (!config) return <span className="badge neutral">{statut}</span>;
    return <span className={`badge ${config.variant}`}>{config.label}</span>;
  };

  const getInitials = (prenom: string, nom: string) => {
    return `${prenom?.[0] || ''}${nom?.[0] || ''}`.toUpperCase();
  };

  const getLastLoginText = (dateStr?: string) => {
    if (!dateStr) return 'Jamais';
    const date = new Date(dateStr);
    const maintenant = new Date();
    const diffJours = Math.floor((maintenant.getTime() - date.getTime()) / (1000 * 60 * 60 * 24));
    if (diffJours === 0) return "Aujourd'hui";
    if (diffJours === 1) return 'Hier';
    if (diffJours < 7) return `Il y a ${diffJours} jours`;
    return date.toLocaleDateString('fr-FR');
  };

  const handleDelete = async (id: string) => {
    const user = listeUtilisateurs.find(u => u.id === id);
    if (!user) return;
    if (await confirmDialog({
      title: 'Supprimer l’utilisateur',
      message: `Supprimer définitivement ${user.prenom} ${user.nom} ? Cette action est irréversible et supprimera le compte associé.`,
      confirmLabel: 'Supprimer définitivement',
    })) {
      await deleteUtilisateur(id);
    }
  };

  const handleResetPassword = async (userId: string) => {
    setResetLoading(true);
    setResetResult(null);
    try {
      const res = await authFetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: userId }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body?.success) {
        setResetResult({ message: body?.error || 'Erreur lors de la réinitialisation', isError: true });
        return;
      }
      setResetResult({ message: body.message, motDePasse: body.motDePasseTemporaire });
    } catch (err) {
      setResetResult({ message: err instanceof Error ? err.message : 'Erreur réseau', isError: true });
    } finally {
      setResetLoading(false);
    }
  };

  const copierMotDePasse = async (motDePasse: string) => {
    try {
      await navigator.clipboard.writeText(motDePasse);
      alert('Mot de passe copié dans le presse-papiers');
    } catch {
      alert(motDePasse);
    }
  };

  const columns: Column<Utilisateur>[] = [
    {
      key: 'utilisateur',
      header: 'Utilisateur',
      render: (user) => (
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-full bg-brand flex items-center justify-center text-brand-foreground font-bold text-sm shrink-0">
            {getInitials(user.prenom, user.nom)}
          </div>
          <div>
            <p className="font-medium text-small">{user.prenom} {user.nom}</p>
            <p className="text-xs text-gray-500">{(user as any).matricule || 'Sans matricule'}</p>
          </div>
        </div>
      ),
    },
    {
      key: 'contact',
      header: 'Contact',
      render: (user) => (
        <div className="space-y-1">
          <div className="flex items-center gap-1 text-small">
            <Mail className="w-3 h-3 text-gray-400" />
            <span>{user.email}</span>
          </div>
          {user.telephone && (
            <div className="flex items-center gap-1 text-small">
              <Phone className="w-3 h-3 text-gray-400" />
              <span>{user.telephone}</span>
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'role',
      header: 'Rôle',
      render: (user) => {
        const aerodrome = aerodromes.find(a => a.id === user.aerodrome_id);
        return (
          <div className="space-y-1">
            {getRoleBadge(user.role)}
            {aerodrome && <div className="text-xs text-gray-500">{aerodrome.code_oaci}</div>}
          </div>
        );
      },
    },
    {
      key: 'service',
      header: 'Service',
      render: (user) => (
        user.service ? (
          <span className="badge outline">
            {SERVICES.find(s => s.id === user.service)?.label || user.service}
          </span>
        ) : (
          <span className="text-gray-400">-</span>
        )
      ),
    },
    {
      key: 'statut',
      header: 'Statut',
      render: (user) => getStatutBadge(user.statut),
    },
    {
      key: 'derniere_connexion',
      header: 'Dernière connexion',
      render: (user) => (
        <div className="flex items-center gap-1 text-small">
          <Clock className="w-3 h-3 text-gray-400" />
          {getLastLoginText((user as any).last_login)}
        </div>
      ),
    },
    {
      key: 'actions',
      header: '',
      className: 'text-right',
      headerClassName: 'text-right',
      render: (user) => (
        <div className="action-buttons justify-end">
          <button
            className="action-button"
            onClick={() => { setSelectedUtilisateur(user); setShowDetails(true); }}
            aria-label="Voir détails" title="Voir détails"
          >
            <Eye className="w-4 h-4" />
          </button>
          <button
            className="action-button"
            onClick={() => { setSelectedUtilisateur(user); setShowForm(true); }}
            aria-label="Modifier" title="Modifier"
          >
            <Edit3 className="w-4 h-4" />
          </button>
          <button
            className="action-button danger hover:bg-danger/10"
            onClick={() => handleDelete(user.id)}
            aria-label="Supprimer" title="Supprimer"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6 animate-fade-up" data-role={userRole} data-module="utilisateurs">

      {/* En-tête */}
      <ModuleHeader
        icon={<Users />}
        title="Utilisateurs"
        description={`Gestion des comptes — ${stats.total} utilisateurs`}
        actions={<div className="flex items-center gap-2">
          <button
            onClick={() => { setSelectedUtilisateur(null); setShowForm(true); }}
            className="btn btn-primary gap-2"
          >
            <UserPlus className="w-4 h-4" />
            Nouvel utilisateur
          </button>
        </div>}
      />

      {/* KPIs - 6 cartes */}
      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-icon bg-brand-soft">
            <Users className="w-5 h-5 text-brand" />
          </div>
          <div className="kpi-label">Total</div>
          <div className="kpi-value">{stats.total}</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-icon bg-success-soft">
            <CheckCircle2 className="w-5 h-5 text-success" />
          </div>
          <div className="kpi-label">Actifs</div>
          <div className="kpi-value">{stats.actifs}</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-icon bg-neutral-soft">
            <XCircle className="w-5 h-5 text-muted" />
          </div>
          <div className="kpi-label">Inactifs</div>
          <div className="kpi-value">{stats.inactifs}</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-icon bg-danger-soft">
            <AlertCircle className="w-5 h-5 text-danger" />
          </div>
          <div className="kpi-label">Suspendus</div>
          <div className="kpi-value text-danger">{stats.suspendus}</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-icon bg-brand-soft">
            <Shield className="w-5 h-5 text-brand" />
          </div>
          <div className="kpi-label">Inspecteurs</div>
          <div className="kpi-value">{stats.inspecteurs}</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-icon bg-brand-soft">
            <Building className="w-5 h-5 text-brand" />
          </div>
          <div className="kpi-label">Exploitants</div>
          <div className="kpi-value">{stats.exploitants}</div>
        </div>
      </div>

      {/* Demandes d'accès au système (admin / DG ANACIM) */}
      {(userRole === 'admin' || userRole === 'dg_anacim') && (
        <Card className="border-brand/20 bg-brand-soft/20">
          <DemandesAccesPanel />
        </Card>
      )}

      {/* Barre d'outils */}
      <Card className="border-brand/20 bg-brand-soft/30" icon={<Filter className="w-4 h-4 text-brand" />} title="Filtres & recherche">
        <div className="flex flex-wrap items-center gap-3">
          {/* Recherche */}
          <div className="flex-1 min-w-[200px] relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <input aria-label="Rechercher un utilisateur (nom, email, téléphone)..."
              type="text"
              placeholder="Rechercher un utilisateur (nom, email, téléphone)..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className={`w-full h-10 pl-9 pr-3 rounded-xl border border-border bg-background text-foreground placeholder:text-muted-foreground ${focusClass}`}
            />
          </div>

          {/* Filtre Rôle */}
          <select
            aria-label="Filtrer par rôle"
            className={`h-10 px-3 pr-8 rounded-xl border border-border bg-background text-foreground text-sm cursor-pointer appearance-none ${focusClass}`}
            style={selectStyle}
            value={filters.role}
            onChange={e => setFilters({ ...filters, role: e.target.value })}
          >
            <option value="tous">Tous rôles</option>
            {ROLES.map(role => (
              <option key={role} value={role}>
                {role === 'admin' ? 'Admin' :
                 role === 'inspector' ? 'Inspecteur' :
                 role === 'dg_anacim' ? 'DG ANACIM' :
                 role === 'dg_operator' ? 'DG Exploitant' :
                 role === 'focal_operator' ? 'Focal' :
                 role === 'staff_operator' ? 'Staff' : 'Invité'}
              </option>
            ))}
          </select>

          {/* Filtre Service */}
          <select
            aria-label="Filtrer par service"
            className={`h-10 px-3 pr-8 rounded-xl border border-border bg-background text-foreground text-sm cursor-pointer appearance-none ${focusClass}`}
            style={selectStyle}
            value={filters.service}
            onChange={e => setFilters({ ...filters, service: e.target.value })}
          >
            <option value="tous">Tous services</option>
            {SERVICES.map(s => (
              <option key={s.id} value={s.id}>{s.label}</option>
            ))}
          </select>

          {/* Filtre Statut */}
          <select
            aria-label="Filtrer par statut"
            className={`h-10 px-3 pr-8 rounded-xl border border-border bg-background text-foreground text-sm cursor-pointer appearance-none ${focusClass}`}
            style={selectStyle}
            value={filters.statut}
            onChange={e => setFilters({ ...filters, statut: e.target.value })}
          >
            <option value="tous">Tous statuts</option>
            {STATUTS.map(s => (
              <option key={s.id} value={s.id}>{s.label}</option>
            ))}
          </select>

          {/* View Toggle */}
          <div className="view-toggle">
            <button
              className={viewMode === 'liste' ? 'active' : ''}
              onClick={() => setViewMode('liste')}
              title="Vue liste"
            >
              <List className="w-4 h-4" />
              <span>Liste</span>
            </button>
            <button
              className={viewMode === 'grille' ? 'active' : ''}
              onClick={() => setViewMode('grille')}
              title="Vue grille"
            >
              <LayoutGrid className="w-4 h-4" />
              <span>Grille</span>
            </button>
          </div>
        </div>
      </Card>

      {/* Vue Liste */}
      {viewMode === 'liste' && (
        <DataTable
          data={paginatedData}
          columns={columns}
          keyExtractor={(user) => user.id}
          ariaLabel="Liste des utilisateurs"
          emptyState={{ icon: Users, title: 'Aucun utilisateur trouvé', description: 'Essayez de modifier vos filtres ou votre recherche.' }}
          pagination={{ total: filteredUtilisateurs.length, current: currentPage, pageSize: PAGE_SIZE, onPageChange: setCurrentPage }}
          headerClassName="bg-brand-soft/40"
        />
      )}

      {/* Vue Grille */}
      {viewMode === 'grille' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredUtilisateurs.map(user => {
            const aerodrome = aerodromes.find(a => a.id === user.aerodrome_id);

            return (
              <Card
                key={user.id}
                variant="role"
                className="hover:shadow-lg transition-shadow"
                heading={
                  <div className="flex items-start justify-between w-full">
                    <div className="flex items-center gap-3">
                      <div className="w-12 h-12 rounded-full bg-brand flex items-center justify-center text-brand-foreground font-bold text-lg shrink-0">
                        {getInitials(user.prenom, user.nom)}
                      </div>
                      <div>
                        <p className="font-semibold text-small">{user.prenom} {user.nom}</p>
                        <p className="text-xs text-gray-500">{user.email}</p>
                      </div>
                    </div>
                  </div>
                }
                badge={getRoleBadge(user.role)}
              >
                  {user.telephone && (
                    <div className="flex items-center gap-2 text-small">
                      <Phone className="w-4 h-4 text-gray-400" />
                      {user.telephone}
                    </div>
                  )}

                  {user.service && (
                    <div className="flex items-center gap-2 text-small">
                      <Briefcase className="w-4 h-4 text-gray-400" />
                      {SERVICES.find(s => s.id === user.service)?.label || user.service}
                    </div>
                  )}

                  {aerodrome && (
                    <div className="flex items-center gap-2 text-small">
                      <Building className="w-4 h-4 text-gray-400" />
                      {aerodrome.code_oaci} - {aerodrome.nom}
                    </div>
                  )}

                  <div className="flex items-center justify-between pt-2 border-t">
                    <div className="flex items-center gap-1 text-xs text-gray-500">
                      <Clock className="w-3 h-3" />
                      {getLastLoginText((user as any).last_login)}
                    </div>
                    {getStatutBadge(user.statut)}
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-2 border-t border-border">
                    <button
                      className="action-button"
                      onClick={() => { setSelectedUtilisateur(user); setShowDetails(true); }}
                      aria-label="Voir détails" title="Voir détails"
                    >
                      <Eye className="w-4 h-4" />
                    </button>
                    <button
                      className="action-button"
                      onClick={() => { setSelectedUtilisateur(user); setShowForm(true); }}
                      aria-label="Modifier" title="Modifier"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      className="action-button danger hover:bg-danger/10"
                      onClick={() => handleDelete(user.id)}
                      aria-label="Supprimer" title="Supprimer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Modal Formulaire */}
      <FormShell
        open={showForm}
        onClose={() => setShowForm(false)}
        title={selectedUtilisateur ? "Modifier l'utilisateur" : 'Nouvel utilisateur'}
        icon={UserPlus}
        size="3xl"
        dataRole={userRole}
      >
        <UtilisateurForm
          key={selectedUtilisateur?.id || 'new'}
          mode={selectedUtilisateur ? 'modification' : 'creation'}
          utilisateurId={selectedUtilisateur?.id}
          onSuccess={() => { setShowForm(false); setSelectedUtilisateur(null); }}
          onCancel={() => { setShowForm(false); setSelectedUtilisateur(null); }}
          userRole={userRole}
        />
      </FormShell>

      {/* Modal Détails */}
      <FormShell
        open={showDetails && !!selectedUtilisateur}
        onClose={() => setShowDetails(false)}
        title="Détails de l'utilisateur"
        icon={Users}
        size="2xl"
        dataRole={userRole}
        tabs={[
          { id: 'informations', label: 'Informations' },
          { id: 'securite', label: 'Sécurité' },
        ]}
        activeTab={activeTab}
        onTabChange={(id) => setActiveTab(id as 'informations' | 'securite')}
        footer={
          <button onClick={() => setShowDetails(false)} className="btn btn-secondary">Fermer</button>
        }
      >
        {/* Tab: Informations */}
        {activeTab === 'informations' && selectedUtilisateur && (
          <div className="space-y-4 animate-fade-in">
            <div className="flex items-center gap-4 p-4 bg-brand-soft rounded-lg">
              <div className="w-16 h-16 rounded-full bg-brand flex items-center justify-center text-brand-foreground font-bold text-xl shrink-0">
                {getInitials(selectedUtilisateur.prenom, selectedUtilisateur.nom)}
              </div>
              <div className="flex-1">
                <h3 className="text-xl font-semibold">
                  {selectedUtilisateur.prenom} {selectedUtilisateur.nom}
                </h3>
                <p className="text-small text-gray-600">{selectedUtilisateur.email}</p>
              </div>
              {getStatutBadge(selectedUtilisateur.statut)}
            </div>

            <div className="form-grid grid grid-cols-2 gap-4">
              <div className="form-field">
                <p className="filter-label">Rôle</p>
                <div className="mt-1">{getRoleBadge(selectedUtilisateur.role)}</div>
              </div>
              <div className="form-field">
                <p className="filter-label">Matricule</p>
                <p className="font-medium text-small">{selectedUtilisateur.matricule || 'Non défini'}</p>
              </div>
              <div className="form-field">
                <p className="filter-label">Téléphone</p>
                <p className="font-medium text-small">{selectedUtilisateur.telephone || 'Non renseigné'}</p>
              </div>
              <div className="form-field">
                <p className="filter-label">Date création</p>
                <p className="font-medium text-small">
                  {new Date((selectedUtilisateur as any).created_at).toLocaleDateString('fr-FR')}
                </p>
              </div>

              {selectedUtilisateur.role === 'inspector' && (
                <>
                  <div className="form-field">
                    <p className="filter-label">Type d'inspecteur</p>
                    <p className="font-medium text-small">
                      {TYPES_INSPECTEUR.find(t => t.id === (selectedUtilisateur as any).type_inspecteur)?.label}
                    </p>
                  </div>
                  <div className="form-field">
                    <p className="filter-label">Service</p>
                    <p className="font-medium text-small">
                      {SERVICES.find(s => s.id === selectedUtilisateur.service)?.label}
                    </p>
                  </div>
                  <div className="form-field">
                    <p className="filter-label">Spécialité(s)</p>
                    <div className="flex flex-wrap gap-1 mt-1">
                      {((selectedUtilisateur as any).specialites || []).length > 0
                        ? (selectedUtilisateur as any).specialites.map((sp: string) => {
                            const found = SPECIALITES_INSPECTEUR.find(s => s.code === sp)
                            return <span key={sp} className="badge info text-xs">{found?.label || sp}</span>
                          })
                        : <p className="font-medium text-small text-muted-foreground">Non définie</p>
                      }
                    </div>
                  </div>
                </>
              )}

              {selectedUtilisateur.role.includes('operator') && selectedUtilisateur.aerodrome_id && (
                <>
                  <div className="form-field">
                    <p className="filter-label">Aérodrome</p>
                    <p className="font-medium text-small">
                      {aerodromes.find(a => a.id === selectedUtilisateur.aerodrome_id)?.nom}
                    </p>
                  </div>
                  {(selectedUtilisateur as any).notification_email && (
                    <div className="form-field">
                      <p className="filter-label">Email notification</p>
                      <p className="font-medium text-small">{(selectedUtilisateur as any).notification_email}</p>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        )}

        {/* Tab: Sécurité */}
        {activeTab === 'securite' && selectedUtilisateur && (
          <div className="space-y-4 animate-fade-in">
            <div className="form-field">
              <p className="filter-label">Dernière connexion</p>
              <p className="font-medium text-small">
                {selectedUtilisateur.last_login
                  ? new Date(selectedUtilisateur.last_login).toLocaleString('fr-FR')
                  : 'Jamais'}
              </p>
            </div>

            <div className="form-field">
              <p className="filter-label mb-2">Préférences de notification</p>
              <div className="space-y-2">
                <div className="flex items-center justify-between p-2 bg-brand-soft rounded">
                  <span className="text-small">Notifications par email</span>
                  {selectedUtilisateur.notifications_email ? (
                    <span className="badge success">Activées</span>
                  ) : (
                    <span className="badge neutral">Désactivées</span>
                  )}
                </div>
                <div className="flex items-center justify-between p-2 bg-brand-soft rounded">
                  <span className="text-small">Notifications par SMS</span>
                  {selectedUtilisateur.notifications_sms ? (
                    <span className="badge success">Activées</span>
                  ) : (
                    <span className="badge neutral">Désactivées</span>
                  )}
                </div>
              </div>
            </div>

            <div className="pt-4">
              <button
                className="btn btn-secondary gap-2"
                onClick={() => handleResetPassword(selectedUtilisateur.id)}
                disabled={resetLoading}
              >
                <Key className="w-4 h-4" />
                {resetLoading ? 'Réinitialisation en cours…' : 'Réinitialiser le mot de passe'}
              </button>

              {resetResult && (
                <div className={`mt-3 p-3 rounded-md text-small ${resetResult.isError ? 'bg-danger-soft text-danger' : 'bg-brand-soft'}`}>
                  <p className="font-medium">{resetResult.message}</p>
                  {resetResult.motDePasse && !resetResult.isError && (
                    <div className="mt-2 flex flex-col gap-2">
                      <code className="block text-xs break-all p-2 bg-white rounded border">{resetResult.motDePasse}</code>
                      <button className="btn btn-sm btn-primary" onClick={() => copierMotDePasse(resetResult.motDePasse!)}>
                        Copier le mot de passe
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </FormShell>
    </div>
  );
}