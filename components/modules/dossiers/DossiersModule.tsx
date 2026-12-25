// components/modules/dossiers/DossiersModule.tsx
// ✅ CDC 5.9 - Dossiers techniques
// ✅ Workflow de traitement avec progression
// ✅ Filtres par catégorie, service, inspecteur
// ✅ Onglet Archives avec accordéon Année → Catégorie
// ✅ Archivage automatique des dossiers terminés
// ✅ Classes du design system harmonisées

'use client';

import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { FolderOpen, FileText, Eye, PenSquare, Trash2, Plus, Search, User, Clock, CheckCircle2, AlertCircle, AlertTriangle, Filter } from 'lucide-react'
import { Card } from '@/components/ui/card';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { useAppStore, type Dossier } from '@/lib/store';
import { ModuleHeader } from '@/components/layout/ModuleHeader';
import { dossierUtils, ajouterJours } from '@/lib/dossierUtils';
import { canManageRole } from '@/lib/config';
import { prioriteDossierItem } from '@/lib/processusTri';
import { statutEffectifDossier } from '@/lib/dossiersStatuts';
import { FormShell } from '@/components/ui/FormShell';
import { AccordionSection, AccordionGroup } from '@/components/ui/AccordionSection';
import { DossierForm } from '@/components/forms/DossierForm';
import { DossierCard } from '@/components/cards/DossierCard';
import DetailsModal from './DetailsModal';

interface DossiersModuleProps {
  userRole?: string;
  aerodromeId?: string;
}

// Catégories de dossiers (CDC 5.9.1)
const CATEGORIES_DOSSIERS = [
  { id: 'reglementaire', label: 'Réglementaire', icon: FileText },
  { id: 'technique', label: 'Technique', icon: FileText },
  { id: 'operationnel', label: 'Opérationnel', icon: FileText },
  { id: 'surveillance', label: 'Surveillance', icon: Eye },
  { id: 'formation', label: 'Formation', icon: FileText },
  { id: 'financier', label: 'Financier', icon: FileText },
];

// Services assignés
const SERVICES = [
  { id: 'securite_aerodromes', label: 'Sécurité des Aérodromes' },
  { id: 'normes_aerodromes', label: 'Normes des Aérodromes' },
];

export default function DossiersModule({ userRole: _userRole, aerodromeId }: DossiersModuleProps) {
  const dossiers = useAppStore(s => s.dossiers);
  const aerodromes = useAppStore(s => s.aerodromes);
  const utilisateurs = useAppStore(s => s.utilisateurs);
  const user = useAppStore(s => s.user);
  const userRole = user?.role || _userRole || '';
  const canManage = canManageRole(userRole)
  const addDossier = useAppStore(s => s.addDossier);
  const updateDossier = useAppStore(s => s.updateDossier);
  const extendreDossier = useAppStore(s => s.extendreDossier);
  const traiterExtension = useAppStore(s => s.traiterExtension);
  const deleteDossier = useAppStore(s => s.deleteDossier);
  const archiverDossierAutomatique = useAppStore(s => s.archiverDossierAutomatique);
  const addAssignment = useAppStore(s => s.addAssignment);
  const updateAssignment = useAppStore(s => s.updateAssignment);
  const reassignAssignment = useAppStore(s => s.reassignAssignment);
  const addAssignmentFeedback = useAppStore(s => s.addAssignmentFeedback);
  const navigationCible = useAppStore(s => s.navigationCible);
  const consommerCible = useAppStore(s => s.consommerCible);

  // États
  const [searchTerm, setSearchTerm] = useState('');
  const [filters, setFilters] = useState({
    categorie: 'tous',
    service: 'tous',
    inspecteur: 'tous',
    statut: 'tous',
    urgence: 'tous'
  });
  const [showForm, setShowForm] = useState(false);
  const [editingDossierId, setEditingDossierId] = useState<string | null>(null);
  const [selectedDossierId, setSelectedDossierId] = useState<string | null>(null);
  const selectedDossier = useAppStore(s => selectedDossierId ? s.dossiers.find(d => d.id === selectedDossierId) || null : null);
  const [showDetails, setShowDetails] = useState(false);
  const [showExtendModal, setShowExtendModal] = useState(false);
  const [extMotif, setExtMotif] = useState('');
  const [extJours, setExtJours] = useState<3 | 7 | 10>(7);
  const [isExtending, setIsExtending] = useState(false);
  const [viewMode, setViewMode] = useState<'liste' | 'grille'>('liste');
  const [mounted, setMounted] = useState(false);

  // Lien profond depuis la messagerie contextuelle (demande d'avis).
  useEffect(() => {
    if (!navigationCible || navigationCible.type !== 'dossier') return;
    const dossier = (dossiers || []).find(d => d.id === navigationCible.id);
    if (!dossier) return;
    setSelectedDossierId(dossier.id);
    setShowDetails(true);
    consommerCible();
  }, [navigationCible, dossiers, consommerCible]);

  const [currentPage, setCurrentPage] = useState<Record<string, number>>({})
  const PAGE_SIZE = 20

  useEffect(() => {
    setMounted(true);
    return () => setMounted(false);
  }, []);
  useEffect(() => { setCurrentPage({}) }, [filters, searchTerm])

  // Archivage automatique des dossiers terminés (admin uniquement)
  useEffect(() => {
    if (!dossiers || !canManage) return;

    const dossiersTermines = dossiers.filter(
      d => d.statut === 'termine'
    );

    dossiersTermines.forEach(dossier => {
      // Archivage automatique après 30 jours (délai de conservation)
      const dateFin = new Date(dossier.updated_at);
      dateFin.setDate(dateFin.getDate() + 30);
      if (new Date() >= dateFin) {
        archiverDossierAutomatique(dossier.id);
      }
    });
  }, [dossiers, archiverDossierAutomatique, canManage]);

  // Formulaire géré par DossierForm — plus de state local

  const listeDossiers = dossiers ?? [];

  // Dossiers actifs (non archivés)
  const dossiersActifs = useMemo(() => {
    return listeDossiers.filter(d => d.statut !== 'archive');
  }, [listeDossiers]);

  // Filtrer les dossiers actifs
  const filteredDossiers = useMemo(() => {
    return dossiersActifs.filter(d => {
      if (aerodromeId && d.aerodrome_id !== aerodromeId) return false;

      if (searchTerm) {
        const term = searchTerm.toLowerCase();
        const matches = d.titre?.toLowerCase().includes(term) || d.reference?.toLowerCase().includes(term);
        if (!matches) return false;
      }

      if (filters.categorie !== 'tous' && d.categorie !== filters.categorie) return false;
      if (filters.service !== 'tous' && d.service_assigne !== filters.service) return false;
      if (filters.inspecteur !== 'tous') {
        const matchesOld = d.inspecteur_id === filters.inspecteur;
        const matchesNew = d.assignments?.some(a => a.inspecteur_id === filters.inspecteur);
        if (!matchesOld && !matchesNew) return false;
      }
      if (filters.statut !== 'tous' && statutEffectifDossier(d) !== filters.statut) return false;

      if (filters.urgence !== 'tous') {
        // Même règle que le KPI « URGENTS » et dossierUtils.estUrgent :
        // un dossier terminé n'est plus urgent même si son échéance est passée.
        const { jours } = dossierUtils.getDelaiRestant(d.date_limite);
        if (d.statut === 'termine') return false;
        if (filters.urgence === 'urgent' && jours >= 7) return false;
        if (filters.urgence === 'critique' && jours >= 3) return false;
      }

      return true;
    });
  }, [dossiersActifs, searchTerm, filters, aerodromeId]);

  // Grouper par catégorie pour les actifs
  const dossiersParCategorie = useMemo(() => {
    const grouped: Record<string, Dossier[]> = {};

    CATEGORIES_DOSSIERS.forEach(c => {
      grouped[c.id] = [];
    });

    filteredDossiers.forEach(d => {
      if (grouped[d.categorie]) {
        grouped[d.categorie].push(d);
      }
    });

    return grouped;
  }, [filteredDossiers]);

  const paginatedEntries = useMemo(() => {
    const result: Record<string, Dossier[]> = {}
    CATEGORIES_DOSSIERS.forEach(cat => {
      // Rangement unique : en retard → en cours → en attente → terminés.
      const entries = [...(dossiersParCategorie[cat.id] || [])].sort((a, b) =>
        prioriteDossierItem({ statut: a.statut, joursRestants: dossierUtils.getDelaiRestant(a.date_limite).jours }) -
        prioriteDossierItem({ statut: b.statut, joursRestants: dossierUtils.getDelaiRestant(b.date_limite).jours }))
      const page = currentPage[cat.id] || 1
      const start = (page - 1) * PAGE_SIZE
      result[cat.id] = entries.slice(start, start + PAGE_SIZE)
    })
    return result
  }, [dossiersParCategorie, currentPage])

  // Statistiques
  const stats = useMemo(() => {
    return {
      total: filteredDossiers.length,
      enCours: filteredDossiers.filter(d => statutEffectifDossier(d) === 'en_cours' || statutEffectifDossier(d) === 'en_validation').length,
      enAttente: filteredDossiers.filter(d => statutEffectifDossier(d) === 'en_attente').length,
      termines: filteredDossiers.filter(d => d.statut === 'termine').length,
      urgents: filteredDossiers.filter(d => dossierUtils.estUrgent(d)).length,
    };
  }, [filteredDossiers]);

  const getIconeCategorie = (categorieId: string, className?: string) => {
    const cat = CATEGORIES_DOSSIERS.find(c => c.id === categorieId);
    if (!cat) return <FileText className={className || "w-5 h-5"} />;
    const Icon = cat.icon;
    return <Icon className={className || "w-5 h-5 text-brand"} />;
  };

  // Statut affiché dérivé (voir statutEffectifDossier) : un dossier dont le
  // travail est soumis passe en « En validation » côté admin, même si la
  // colonne `statut` reste `en_cours` (l'enum dossier n'a pas cette valeur).
  const statutEffectif = (d: any): string => statutEffectifDossier(d);

  const getCouleurStatut = (statut: string): string => {
    const couleurs: Record<string, string> = {
      'en_cours': 'badge primary',
      'en_validation': 'badge warning',
      'en_attente': 'badge warning',
      'termine': 'badge success',
      'archive': 'badge neutral'
    };
    return couleurs[statut] || 'badge neutral';
  };

  const getLibelleStatut = (statut: string): string => {
    const libelles: Record<string, string> = {
      'en_cours': 'En cours',
      'en_validation': 'En validation',
      'en_attente': 'En attente',
      'termine': 'Terminé',
      'archive': 'Archivé'
    };
    return libelles[statut] || statut;
  };

  const getDelaiIndicator = (dateLimite: string) => {
    const { jours } = dossierUtils.getDelaiRestant(dateLimite);

    if (jours <= 0) {
      const overdue = Math.abs(jours);
      return {
        label: overdue > 0 ? `${overdue}j de retard` : 'Échéance aujourd\'hui',
        className: 'badge danger animate-pulse',
        icon: AlertCircle
      };
    }
    if (jours === 1) {
      return {
        label: 'Demain',
        className: 'badge danger',
        icon: AlertTriangle
      };
    }
    if (jours < 7) {
      return {
        label: `${jours}j`,
        className: 'badge warning',
        icon: Clock
      };
    }
    return {
      label: `${jours}j`,
      className: 'badge success',
      icon: CheckCircle2
    };
  };

  const canCreate = canManageRole(userRole)

  const handleMarquerTermine = (dossierId: string) => {
    if (!canManage) return
    const dossier = listeDossiers.find(d => d.id === dossierId)
    if (!dossier) return
    const enAttente = (dossier.assignments || []).filter(a => a.statut !== 'valide' && a.statut !== 'termine').length
    const msg = enAttente > 0
      ? `Ce dossier a ${enAttente} assignation(s) non validée(s). Le clôturer quand même et refuser les extensions en attente ?`
      : 'Marquer ce dossier comme terminé ?'
    if (typeof window !== 'undefined' && !window.confirm(msg)) return
    const now = new Date().toISOString()
    const auteur = user?.nom || 'Système'

    // Compléter toutes les assignments non terminées
    const updatedAssignments = (dossier.assignments || []).map(a => {
      if (a.statut === 'termine' || a.statut === 'valide') return a
      return {
        ...a,
        statut: 'termine' as const,
        progression: 100 as 0 | 25 | 50 | 75 | 100,
        historique: [...a.historique, { date: now, action: 'Dossier clôturé par le chef', details: 'Assignation automatiquement terminée' }],
      }
    })

    // Refuser les extensions en attente
    const updatedExtensions = (dossier.extensions || []).map(e =>
      e.statut === 'en_attente' ? { ...e, statut: 'refuse' as const, superieur_approbation: auteur } : e
    )

    updateDossier(dossierId, {
      progression: 100,
      statut: 'termine',
      assignments: updatedAssignments,
      extensions: updatedExtensions,
      updated_at: now,
      historique: [
        ...(dossier.historique || []),
        { date: now, action: 'Dossier terminé', utilisateur: auteur, commentaire: 'Traitement finalisé — toutes les assignations clôturées' },
        ...(updatedExtensions.some(e => e.statut === 'refuse') ? [{ date: now, action: 'Extensions en attente refusées (clôture)', utilisateur: auteur, commentaire: 'Clôture automatique' }] : []),
      ],
    } as any)
  };

  const handleEditDossier = (dossier: Dossier) => {
    if (!canManage) return
    setEditingDossierId(dossier.id);
    setShowForm(true);
  };

  const handleDeleteDossier = (dossier: Dossier) => {
    if (!canManage) return
    const estTermine = dossier.statut === 'termine' || dossier.statut === 'archive'
    const msg = estTermine
      ? `Ce dossier est ${dossier.statut === 'archive' ? 'déjà archivé' : 'terminé'}. L\'archiver définitivement ?`
      : 'Supprimer ce dossier définitivement ? Cette action est irréversible.'
    if (confirm(msg)) {
      deleteDossier(dossier.id);
    }
  };

  // Style pour les selects avec flèche personnalisée
  const selectStyle = {
    backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='14' viewBox='0 0 24 24' fill='none' stroke='%2394a3b8' stroke-width='2'%3E%3Cpolyline points='6 9 12 15 18 9'/%3E%3C/svg%3E")`,
    backgroundPosition: 'right 0.75rem center',
    backgroundRepeat: 'no-repeat'
  };

  const handleCloseForm = useCallback(() => {
    setShowForm(false);
    setEditingDossierId(null);
  }, [])

  // Modales via FormShell
  const FormModal = () => (
    <FormShell
      open={!!mounted && showForm}
      onClose={handleCloseForm}
      title={editingDossierId ? "Modifier le dossier" : "Nouveau dossier technique"}
      icon={FolderOpen}
      size="3xl"
      dataRole={userRole}
    >
      <DossierForm
        mode={editingDossierId ? "modification" : "creation"}
        dossierId={editingDossierId || undefined}
        aerodromeId={aerodromeId}
        userRole={userRole}
        onSuccess={handleCloseForm}
        onCancel={handleCloseForm}
      />
    </FormShell>
  );

  const ExtendModal = () => {
    const localFocus = "focus:outline-none focus:shadow-[0_0_0_2px_var(--s-accent)] focus:border-transparent transition-all"
    const estAdmin = canManageRole(userRole)
    const dateActuelle = selectedDossier?.date_limite
    const nouvelleDate = dateActuelle ? ajouterJours(dateActuelle, extJours) : null
    const handleExtend = async () => {
      if (!selectedDossier || !extMotif.trim() || isExtending) return
      setIsExtending(true)
      try {
        await extendreDossier(selectedDossier.id, { date: new Date().toISOString(), jours: extJours, motif: extMotif.trim(), statut: estAdmin ? 'approuve' : 'en_attente' }, user?.nom)
        setShowExtendModal(false)
        setExtMotif('')
      } finally {
        setIsExtending(false)
      }
    }
    return (
      <FormShell
        open={showExtendModal}
        onClose={() => { if (!isExtending) setShowExtendModal(false) }}
        title={estAdmin ? 'Prolonger le délai' : 'Demander une extension de délai'}
        icon={Clock}
        size="sm"
        dataRole={userRole}
        progress={extMotif.trim() ? 100 : 50}
        footer={
          <div className="flex gap-2">
            <button type="button" className="btn btn-secondary" onClick={() => setShowExtendModal(false)} disabled={isExtending}>Annuler</button>
            <button type="button" className="btn btn-primary" onClick={handleExtend} disabled={!extMotif.trim() || isExtending}>
              {isExtending ? 'Enregistrement…' : estAdmin ? 'Prolonger' : 'Envoyer la demande'}
            </button>
          </div>
        }
      >
        <div className="space-y-4">
          <div className="rounded-xl border border-border bg-background/60 p-3 space-y-1.5 text-sm">
            <p className="text-foreground/65">
              Date limite actuelle : <strong className="text-foreground">{dateActuelle ? new Date(dateActuelle).toLocaleDateString('fr-FR') : '—'}</strong>
            </p>
            {nouvelleDate && (
              <p className="text-foreground/65">
                {estAdmin ? 'Nouvelle date limite :' : 'Nouvelle date limite si approuvée :'}{' '}
                <strong className="text-success">{new Date(nouvelleDate).toLocaleDateString('fr-FR')}</strong>
              </p>
            )}
            {!estAdmin && (
              <p className="text-xs text-foreground/55">
                La demande sera soumise à validation de l&apos;administrateur avant toute modification de l&apos;échéance.
              </p>
            )}
          </div>
          <fieldset className="form-field">
            <legend className="filter-label">Jours supplémentaires</legend>
            <div className="flex gap-2" role="group" aria-label="Nombre de jours supplémentaires">
              {[3, 7, 10].map(j => (
                <button
                  key={j}
                  type="button"
                  aria-pressed={extJours === j}
                  onClick={() => setExtJours(j as 3 | 7 | 10)}
                  className={`btn btn-sm flex-1 ${extJours === j ? 'btn-primary' : 'btn-secondary'}`}
                >
                  {j} jours
                </button>
              ))}
            </div>
          </fieldset>
          <div className="form-field">
            <label htmlFor="extension-motif" className="filter-label">
              Motif <span className="text-danger" aria-hidden="true">*</span>
            </label>
            <textarea
              id="extension-motif"
              className={`form-textarea ${localFocus}`}
              rows={3}
              value={extMotif}
              onChange={e => setExtMotif(e.target.value)}
              placeholder="Raison de l'extension..."
              required
              aria-required="true"
            />
          </div>
        </div>
      </FormShell>
    )
  }

  return (
    <div className="space-y-6 animate-fade-up" data-role={userRole} data-module="dossiers">

      {/* En-tête */}
      <ModuleHeader
        icon={<FolderOpen />}
        title="Dossiers techniques"
        description="Gestion des dossiers et instructions"
        actions={<div className="flex items-center gap-2">
          {canCreate && (
            <button onClick={() => setShowForm(true)} className="btn btn-primary gap-2">
              <Plus className="w-4 h-4" />
              Nouveau dossier
            </button>
          )}
        </div>}
      />

      {/* KPIs */}
      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-icon bg-brand-soft">
            <FolderOpen className="w-5 h-5 text-brand" />
          </div>
          <div className="kpi-label">Total actifs</div>
          <div className="kpi-value">{stats.total}</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-icon bg-brand-soft">
            <Clock className="w-5 h-5 text-brand" />
          </div>
          <div className="kpi-label">En cours</div>
          <div className="kpi-value">{stats.enCours}</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-icon bg-warning-soft">
            <AlertCircle className="w-5 h-5 text-warning" />
          </div>
          <div className="kpi-label">En attente</div>
          <div className="kpi-value">{stats.enAttente}</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-icon bg-success-soft">
            <CheckCircle2 className="w-5 h-5 text-success" />
          </div>
          <div className="kpi-label">Terminés</div>
          <div className="kpi-value">{stats.termines}</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-icon bg-danger-soft">
            <AlertTriangle className="w-5 h-5 text-danger" />
          </div>
          <div className="kpi-label">Urgents</div>
          <div className="kpi-value">{stats.urgents}</div>
        </div>
      </div>

      {/* Barre d'outils */}
          <Card className="border-brand/20 bg-brand-soft/30" icon={<Filter className="w-4 h-4 text-brand" />} title="Filtres & recherche">
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex-1 min-w-[240px] relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <input aria-label="Rechercher un dossier..."
                  type="text"
                  placeholder="Rechercher un dossier..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-full h-10 pl-9 pr-3 rounded-xl border border-border bg-background text-foreground placeholder:text-muted-foreground focus:outline-none focus:shadow-[0_0_0_2px_var(--s-accent)] focus:border-transparent transition-all"
                />
              </div>

              <select aria-label="Filtrer par catégorie"
                value={filters.categorie}
                onChange={(e) => setFilters({...filters, categorie: e.target.value})}
                className="h-10 px-3 pr-8 rounded-xl border border-border bg-background text-foreground text-sm cursor-pointer focus:outline-none focus:shadow-[0_0_0_2px_var(--s-accent)] focus:border-transparent appearance-none"
                style={selectStyle}
              >
                <option value="tous">Toutes catégories</option>
                {CATEGORIES_DOSSIERS.map(c => (
                  <option key={c.id} value={c.id}>{c.label}</option>
                ))}
              </select>

              <select aria-label="Filtrer par service"
                value={filters.service}
                onChange={(e) => setFilters({...filters, service: e.target.value})}
                className="h-10 px-3 pr-8 rounded-xl border border-border bg-background text-foreground text-sm cursor-pointer focus:outline-none focus:shadow-[0_0_0_2px_var(--s-accent)] focus:border-transparent appearance-none"
                style={selectStyle}
              >
                <option value="tous">Tous services</option>
                {SERVICES.map(s => (
                  <option key={s.id} value={s.id}>{s.label}</option>
                ))}
              </select>

              <select aria-label="Filtrer par statut"
                value={filters.statut}
                onChange={(e) => setFilters({...filters, statut: e.target.value})}
                className="h-10 px-3 pr-8 rounded-xl border border-border bg-background text-foreground text-sm cursor-pointer focus:outline-none focus:shadow-[0_0_0_2px_var(--s-accent)] focus:border-transparent appearance-none"
                style={selectStyle}
              >
                <option value="tous">Tous statuts</option>
                <option value="en_cours">En cours</option>
                <option value="en_attente">En attente</option>
                <option value="termine">Terminé</option>
              </select>

              <select aria-label="Filtrer par urgence"
                value={filters.urgence}
                onChange={(e) => setFilters({...filters, urgence: e.target.value})}
                className="h-10 px-3 pr-8 rounded-xl border border-border bg-background text-foreground text-sm cursor-pointer focus:outline-none focus:shadow-[0_0_0_2px_var(--s-accent)] focus:border-transparent appearance-none"
                style={selectStyle}
              >
                <option value="tous">Toute urgence</option>
                <option value="urgent">Urgent (&lt;7j)</option>
                <option value="critique">Critique (&lt;3j)</option>
              </select>

              <div className="view-toggle" role="group" aria-label="Mode d'affichage des dossiers">
                <button
                  type="button"
                  aria-pressed={viewMode === 'liste'}
                  className={viewMode === 'liste' ? 'active' : ''}
                  onClick={() => setViewMode('liste')}
                >
                  <FileText className="w-4 h-4" />
                  Liste
                </button>
                <button
                  type="button"
                  aria-pressed={viewMode === 'grille'}
                  className={viewMode === 'grille' ? 'active' : ''}
                  onClick={() => setViewMode('grille')}
                >
                  <FolderOpen className="w-4 h-4" />
                  Grille
                </button>
            </div>
          </div>
        </Card>

        {/* Vue Liste avec catégories */}
          {viewMode === 'liste' && (
            <AccordionGroup spacing="lg">
              {CATEGORIES_DOSSIERS.map(cat => {
                const entries = dossiersParCategorie[cat.id] || [];
                if (entries.length === 0) return null;

                return (
                  <AccordionSection
                    key={cat.id}
                    icon={getIconeCategorie(cat.id, "w-4 h-4 text-white")}
                    title={cat.label}
                    badges={
                      <div className="flex items-center gap-2">
                        <span className="badge outline">{entries.length} dossier(s)</span>
                        {entries.filter(d => {
                          const { jours } = dossierUtils.getDelaiRestant(d.date_limite);
                          return jours < 7 && d.statut !== 'termine';
                        }).length > 0 && (
                          <span className="badge danger animate-pulse">
                            {entries.filter(d => {
                              const { jours } = dossierUtils.getDelaiRestant(d.date_limite);
                              return jours < 7 && d.statut !== 'termine';
                            }).length} urgent(s)
                          </span>
                        )}
                      </div>
                    }
                      defaultOpen={true}
                    >
                      <DataTable
                        data={paginatedEntries[cat.id] || []}
                        ariaLabel={`Dossiers — ${cat.label}`}
                        columns={[
                          { key: 'reference', header: 'Référence', render: (d: any) => <span className="font-mono text-sm font-semibold">{d.reference}</span> },
                          { key: 'titre', header: 'Titre', render: (d: any) => (
                            <div className="flex items-center gap-2">
                              {getIconeCategorie(d.categorie, "w-4 h-4 text-brand")}
                              <span>{d.titre}</span>
                            </div>
                          ) },
                          { key: 'aerodrome', header: 'Aérodrome', render: (d: any) => {
                            const aerodrome = aerodromes.find((a: any) => a.id === d.aerodrome_id);
                            return aerodrome ? <span className="badge outline">{aerodrome.code_oaci}</span> : <span className="text-muted">-</span>;
                          }},
                          { key: 'inspecteur', header: 'Inspecteur', render: (d: any) => (
                            <div className="flex items-center gap-1">
                              <User className="w-3 h-3 text-muted" />
                              <span className="text-small">{d.assignments?.map((a: any) => a.inspecteur_nom).join(', ') || '—'}</span>
                            </div>
                          ) },
                          { key: 'progression', header: 'Progression', render: (d: any) => (
                            <div className="flex items-center gap-2 w-32">
                              <div className="progress flex-1 h-2">
                                <div className="progress-bar" style={{ width: `${d.progression}%` }} />
                              </div>
                              <span className="text-xs">{d.progression}%</span>
                            </div>
                          ) },
                          { key: 'echeance', header: 'Échéance', render: (d: any) => {
                            const delai = getDelaiIndicator(d.date_limite);
                            const DelaiIcon = delai.icon;
                            return <span className={`${delai.className} flex items-center gap-1`}><DelaiIcon className="w-3 h-3" />{delai.label}</span>;
                          }},
                          { key: 'statut', header: 'Statut', render: (d: any) => (
                            <span className={getCouleurStatut(statutEffectif(d))}>{getLibelleStatut(statutEffectif(d))}</span>
                          ) },
                          { key: 'actions', header: '', className: 'text-right', render: (d: any) => (
                            <div className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
                              <button className="action-button" onClick={() => { setSelectedDossierId(d.id); setShowDetails(true); }} aria-label="Voir détails" title="Voir détails"><Eye className="w-4 h-4" /></button>
                              {canManage && d.statut !== 'termine' && (
                                <button className="action-button text-success" onClick={() => handleMarquerTermine(d.id)} aria-label="Marquer comme terminé" title="Marquer comme terminé"><CheckCircle2 className="w-4 h-4" /></button>
                              )}
                              {canManage && (
                                <button className="action-button" onClick={() => handleEditDossier(d)} aria-label="Modifier" title="Modifier"><PenSquare className="w-4 h-4" /></button>
                              )}
                              {canManage && (
                                <button className="action-button text-danger" onClick={() => handleDeleteDossier(d)} aria-label="Supprimer" title="Supprimer"><Trash2 className="w-4 h-4" /></button>
                              )}
                            </div>
                          ) },
                        ]}
                        keyExtractor={(d: any) => d.id}
                        emptyState={{ icon: FileText, title: 'Aucun dossier' }}
                        pagination={{ total: entries.length, current: currentPage[cat.id] || 1, pageSize: PAGE_SIZE, onPageChange: (page) => setCurrentPage(prev => ({ ...prev, [cat.id]: page })) }}
                        headerClassName="bg-brand-soft/40"
                      />
                    </AccordionSection>
                );
              })}
            </AccordionGroup>
          )}

          {/* Bilan d'activité : en cours, en retard, terminés */}
          <p className="text-xs text-muted-foreground">
            <strong className="text-foreground">{stats.enCours + stats.enAttente} dossier(s) actif(s)</strong>
            {stats.urgents > 0 ? `, dont ${stats.urgents} urgent(s)` : ', aucun urgent'}
            {stats.termines > 0 ? ` — ${stats.termines} terminé(s)` : ''}.
          </p>

          {/* Vue Grille */}
          {viewMode === 'grille' && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {[...filteredDossiers].sort((a, b) =>
                prioriteDossierItem({ statut: a.statut, joursRestants: dossierUtils.getDelaiRestant(a.date_limite).jours }) -
                prioriteDossierItem({ statut: b.statut, joursRestants: dossierUtils.getDelaiRestant(b.date_limite).jours })
              ).map(d => {
                const aerodrome = aerodromes.find(a => a.id === d.aerodrome_id);
                return (
                  <DossierCard
                    key={d.id}
                    dossier={d}
                    aerodrome={aerodrome}
                    userRole={userRole}
                    onViewDetails={() => { setSelectedDossierId(d.id); setShowDetails(true); }}
                    onMarkComplete={d.statut !== 'termine' ? () => handleMarquerTermine(d.id) : undefined}
                    onEdit={() => handleEditDossier(d)}
                    onDelete={() => handleDeleteDossier(d)}
                  />
                );
              })}
            </div>
          )}
      {/* Modales via Portal */}
      {showForm && FormModal()}
      <DetailsModal
        dossier={selectedDossier}
        open={!!mounted && showDetails && !!selectedDossier}
        onClose={() => setShowDetails(false)}
        userRole={userRole}
        user={user}
        utilisateurs={utilisateurs}
        onRequestExtend={() => setShowExtendModal(true)}
        onTraiterExtension={(dossierId, extensionIndex, statut) =>
          traiterExtension(dossierId, extensionIndex, statut, user?.nom)
        }
        onAddFeedback={(dossierId, assignmentId, feedback) =>
          addAssignmentFeedback(dossierId, assignmentId, feedback)
        }
        onReassign={(dossierId, assignmentId, newInspectorId, newInspectorNom, motif) =>
          reassignAssignment(dossierId, assignmentId, newInspectorId, newInspectorNom, motif)
        }
      />
      {showExtendModal && ExtendModal()}
    </div>
  );
}