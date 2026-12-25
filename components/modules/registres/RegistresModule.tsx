// components/modules/registre/RegistreModule.tsx
// VERSION FINALE - Design inspiré de AerodromesModule
// Accordéons par année et par aérodrome/inspecteur/type
// Barre d'outils sur une seule ligne
// IA intégrée (assistant, analyse besoins formation)

'use client';


import { AerorisqMark } from '@/components/ui/AerorisqMark'
import React, { useState, useEffect, useMemo } from 'react';
import {
  FormShell } from '@/components/ui/FormShell';
import { AccordionSection,
  AccordionGroup } from '@/components/ui/AccordionSection';
import { Subsection } from '@/components/ui/Subsection';
import { Archive,
  Search,
  Grid3x3,
  List,
  Plus,
  Eye,
  Trash2,
  Download,
  Shield,
  Scale,
  AlertTriangle,
  Clock,
  MapPin,
  Loader2,
  Send,
  Sparkles,
  GraduationCap,
  AlertCircle,
  Calendar,
  User,
  FileText,
  History,
  PenSquare,
  CheckCircle,
  XCircle,
  X,
  FileCheck,
  LayoutDashboard,
  TrendingUp,
  ClipboardList,
  Mail,
  Printer,
  Filter,
} from 'lucide-react'
import { useAppStore, RegistreEntry, CertificationMetadata, HomologationMetadata } from '@/lib/store';
import { nomActeur } from '@/lib/acteurs';
import { getSurveillanceEquipeIds } from '@/lib/surveillanceTeam';
import { canManageRole } from '@/lib/config';
import { getGraviteRisqueLabel, getGraviteRisqueClasse } from '@/lib/evenementUtils';
import type { TrainingNeedsAnalysisResult } from '@/lib/ia/agents/registreAgent';
import { ModuleHeader } from '@/components/layout/ModuleHeader';
import { registreAgent } from '@/lib/ia/agents/registreAgent';
import { RegistreForm } from '@/components/forms/RegistreForm';
import { exporterRegistreSurveillancePDF, exporterRegistreEcartPDF, exporterRegistreEvenementPDF, exporterRegistreFormationPDF } from '@/lib/services/exportRegistres';
import { Card } from '@/components/ui/card';
import { EcartNiveauBadge } from '@/components/ui/EcartNiveauBadge';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { estReferenceTechnique, referenceSurveillanceRegistre } from '@/lib/registreUtils';
import { consommerFocusRegistre, type RegistreFocus } from '@/lib/registreFocus';
import { telechargerCSV } from '@/lib/csv';

const focusClass = "focus:outline-none focus:shadow-[0_0_0_2px_var(--s-accent)] focus:border-transparent transition-all";
const selectStyle = {
  backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='14' viewBox='0 0 24 24' fill='none' stroke='%2394a3b8' stroke-width='2'%3E%3Cpolyline points='6 9 12 15 18 9'/%3E%3C/svg%3E")`,
  backgroundPosition: 'right 0.75rem center',
  backgroundRepeat: 'no-repeat'
};

interface RegistreModuleProps {
  userRole?: string;
  user?: { role?: string; id?: string; prenom?: string; nom?: string };
}

type ViewMode = 'liste' | 'grille';
type TabType = 'dashboard' | 'cert-homo' | 'surv-ecarts' | 'evenements-formations' | 'documents-dossiers';

const TAB_CONFIG: { id: TabType; label: string; icon: React.ElementType; description: string }[] = [
  { id: 'dashboard', label: 'Tableau de bord', icon: LayoutDashboard, description: 'Vue d\'ensemble du registre' },
  { id: 'cert-homo', label: 'Certifications & Homologations', icon: Shield, description: 'Certifications et homologations des aérodromes' },
  { id: 'surv-ecarts', label: 'Surveillance & Écarts', icon: Eye, description: 'Rapports de surveillance et non-conformités' },
  { id: 'evenements-formations', label: 'Événements & Formations', icon: AlertCircle, description: 'Incidents, accidents et formations' },
  { id: 'documents-dossiers', label: 'Documents & Dossiers', icon: FileText, description: 'Décrets, notes, dossiers techniques' },
];

// Types d'entrées pour les badges
const ENTRY_TYPE_LABELS: Record<string, { label: string; badgeClass: string }> = {
  certification: { label: 'Certification', badgeClass: 'badge success' },
  homologation: { label: 'Homologation', badgeClass: 'badge primary' },
  surveillance: { label: 'Surveillance', badgeClass: 'badge info' },
  evenement: { label: 'Événement', badgeClass: 'badge warning' },
  ecart: { label: 'Écart', badgeClass: 'badge danger' },
  formation: { label: 'Formation', badgeClass: 'badge teal' },
  document: { label: 'Document', badgeClass: 'badge neutral' },
  dossier: { label: 'Dossier', badgeClass: 'badge primary' },
};

// Badge de risque
const getGraviteBadgeClass = (gravite: string) => getGraviteRisqueClasse(gravite);

interface RegistreTabFilters {
  searchTerm?: string
  selectedYear?: string
  selectedAerodrome?: string
}

function normaliserTexteRegistre(valeur: unknown): string {
  return String(valeur ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
}

/** Recherche multi-mots insensible à la casse et aux accents. */
function correspondRechercheRegistre(recherche: string | undefined, ...valeurs: unknown[]): boolean {
  const q = normaliserTexteRegistre(recherche)
  if (!q) return true
  const haystack = valeurs.map(normaliserTexteRegistre).join(' ')
  return q.split(/\s+/).every(mot => haystack.includes(mot))
}

function correspondAnnee(date: unknown, annee: string | undefined): boolean {
  if (!annee || annee === 'all') return true
  return String(date ?? '').startsWith(annee)
}

function correspondAerodrome(aerodromeId: unknown, filtre: string | undefined): boolean {
  if (!filtre || filtre === 'all') return true
  return String(aerodromeId ?? '') === filtre
}

// ─── Helpers timeline + fichiers + PDF ──────────────────────────────────────

interface TimelineStep { id: string; etape: string; date: string; acteur: string; acteur_role: string; details?: string; fichiers?: { nom: string; url: string }[] }

function construireTimelineSurveillance(s: any): TimelineStep[] {
  const steps: TimelineStep[] = [{ id: '1', etape: 'Planification', date: s.created_at || s.date_debut, acteur: '—', acteur_role: 'Système', details: 'Surveillance planifiée' }]
  if (s.date_debut) steps.push({ id: '2', etape: 'Début surveillance', date: s.date_debut, acteur: '—', acteur_role: 'Système', details: `Début le ${new Date(s.date_debut).toLocaleDateString('fr-FR')}` })
  if (s.date_fin) steps.push({ id: '3', etape: 'Fin surveillance', date: s.date_fin, acteur: '—', acteur_role: 'Système', details: `Fin le ${new Date(s.date_fin).toLocaleDateString('fr-FR')}` })
  if (s.statut === 'transmise' || s.statut === 'archivee') steps.push({ id: '4', etape: `Transmise`, date: s.transmitted_at || s.updated_at, acteur: '—', acteur_role: 'Système', details: 'Transmise au portail exploitant' })
  steps.push({ id: '5', etape: 'Archivée', date: s.updated_at, acteur: '—', acteur_role: 'Système', details: 'Archivée dans le registre' })
  return steps
}

function construireTimelineEcart(e: any): TimelineStep[] {
  const steps: TimelineStep[] = [{ id: '1', etape: 'Création', date: e.created_at, acteur: '—', acteur_role: 'Système', details: e.libelle }]
  if (e.statut !== 'ouvert') steps.push({ id: '2', etape: 'PAC soumis', date: e.pac?.soumis_le || e.updated_at, acteur: e.pac?.soumis_par || '—', acteur_role: 'Exploitant', details: 'PAC soumis pour évaluation' })
  if (e.evaluation_pac) steps.push({ id: '3', etape: 'PAC évalué', date: e.evaluation_pac.evalue_le, acteur: e.evaluation_pac.evalue_par || '—', acteur_role: 'Inspecteur', details: `Note: ${e.evaluation_pac.note_globale}/4 — ${e.evaluation_pac.decision}` })
  if (e.cloture_le) steps.push({ id: '4', etape: 'Clôturé', date: e.cloture_le, acteur: '—', acteur_role: 'Système', details: 'Écart clôturé' })
  return steps
}

function construireTimelineEvenement(ev: any): TimelineStep[] {
  const steps: TimelineStep[] = [{ id: '1', etape: 'Déclaration', date: ev.created_at, acteur: '—', acteur_role: 'Système', details: ev.type }]
  if (ev.statut !== 'recu') steps.push({ id: '2', etape: 'En cours', date: ev.updated_at, acteur: '—', acteur_role: 'Système', details: 'Prise en charge' })
  if (ev.analyse_preliminaire) steps.push({ id: '3', etape: 'Analyse', date: ev.updated_at, acteur: '—', acteur_role: 'Inspecteur', details: ev.analyse_preliminaire.substring(0, 100) })
  if (ev.classification) steps.push({ id: '4', etape: 'Classification', date: ev.updated_at, acteur: '—', acteur_role: 'Inspecteur', details: ev.classification === 'incident_grave' ? 'Incident grave' : ev.classification })
  if (ev.date_cloture) steps.push({ id: '5', etape: 'Clôturé', date: ev.date_cloture, acteur: '—', acteur_role: 'Système', details: 'Événement clôturé' })
  return steps
}

function construireTimelineFormation(f: any): TimelineStep[] {
  const steps: TimelineStep[] = [{ id: '1', etape: 'Planifiée', date: f.created_at, acteur: '—', acteur_role: 'Système', details: f.titre }]
  if (f.date) steps.push({ id: '2', etape: 'Réalisée', date: f.date, acteur: '—', acteur_role: 'Système', details: `Le ${new Date(f.date).toLocaleDateString('fr-FR')}` })
  if (f.statut === 'terminee') steps.push({ id: '3', etape: 'Terminée', date: f.updated_at, acteur: '—', acteur_role: 'Système', details: 'Formation terminée' })
  return steps
}

function extraireFichiersSurveillance(s: any): { nom: string; url: string }[] {
  const fichiers: { nom: string; url: string }[] = []
  const rapportSigneUrl = s.rapport_pdf_url || s.rapport_fichier_url
  if (rapportSigneUrl) fichiers.push({ nom: 'rapport_signe.pdf', url: rapportSigneUrl })
  if (s.checklist_pdf_url) fichiers.push({ nom: 'checklist_signee.pdf', url: s.checklist_pdf_url })
  return fichiers
}

function extraireFichiersEcart(e: any): { nom: string; url: string }[] {
  const fichiers: { nom: string; url: string }[] = []
  if (e.pac?.fichiers) fichiers.push(...e.pac.fichiers)
  return fichiers
}

function extraireFichiersEvenement(ev: any): { nom: string; url: string }[] {
  const fichiers: { nom: string; url: string }[] = []
  if (ev.rapport_final_url) fichiers.push({ nom: 'rapport_final.pdf', url: ev.rapport_final_url })
  return fichiers
}

function extraireFichiersFormation(f: any): { nom: string; url: string }[] {
  return (f.documents || []).map((d: any) => ({ nom: d.nom, url: d.url }))
}

function TimelineSection({ steps }: { steps: TimelineStep[] }) {
  if (!steps.length) return null
  return (
    <div>
      <h4 className="font-semibold text-sm mb-3 flex items-center gap-2"><History className="w-4 h-4 text-brand" />Chronologie</h4>
      <div className="timeline">
        {steps.map((step, idx) => (
          <div key={step.id} className="timeline-item">
            <div className={`timeline-dot ${idx === steps.length - 1 ? 'timeline-dot-success' : 'timeline-dot-primary'}`} />
            <div className="timeline-content">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <span className="font-medium text-sm">{step.etape}</span>
                <span className="text-xs text-muted-foreground">{new Date(step.date).toLocaleDateString('fr-FR')}</span>
              </div>
              {step.details && <p className="text-xs text-muted-foreground mt-1">{step.details}</p>}
              {step.fichiers?.length ? <div className="flex gap-2 mt-2">{step.fichiers.map((f, i) => <button key={i} onClick={() => window.open(f.url, '_blank')} className="text-xs text-brand hover:underline">📎 {f.nom}</button>)}</div> : null}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

function FichiersSection({ fichiers }: { fichiers: { nom: string; url: string }[] }) {
  if (!fichiers.length) return null
  return (
    <div>
      <h4 className="font-semibold text-sm mb-2 flex items-center gap-2 text-foreground"><FileText className="w-4 h-4 text-brand" />Documents joints</h4>
      <div className="space-y-2">
        {fichiers.map((f, idx) => (
          <div key={idx} className="flex items-center justify-between p-2 bg-brand-soft rounded-lg">
            <div className="flex items-center gap-2"><FileText className="w-4 h-4 text-brand" /><span className="text-sm text-foreground">{f.nom}</span></div>
            <button
              type="button"
              onClick={() => window.open(f.url, '_blank')}
              className="action-button hover:scale-105"
              aria-label={`Télécharger ${f.nom}`}
              title={`Télécharger ${f.nom}`}
            >
              <Download className="w-4 h-4" />
            </button>
          </div>
        ))}
      </div>
    </div>
  )
}

/** Rendu lisible d'une explication IA (titres, listes, gras simples). */
function FormattedIA({ text }: { text: string }) {
  const lignes = String(text || '').replace(/\r\n/g, '\n').split('\n')
  const renduGras = (contenu: string) => {
    const morceaux = contenu.split(/(\*\*[^*]+\*\*)/g)
    return morceaux.map((m, i) => m.startsWith('**') && m.endsWith('**')
      ? <strong key={i} className="font-semibold text-foreground">{m.slice(2, -2)}</strong>
      : <span key={i}>{m}</span>)
  }
  return (
    <div className="space-y-1.5 text-sm text-foreground leading-relaxed">
      {lignes.map((ligne, i) => {
        const t = ligne.trim()
        if (!t) return <div key={i} className="h-1.5" aria-hidden="true" />
        if (t.startsWith('### ')) return <h5 key={i} className="font-semibold text-sm text-foreground mt-2">{renduGras(t.slice(4))}</h5>
        if (t.startsWith('## ') || t.startsWith('# ')) return <h4 key={i} className="font-semibold text-sm text-foreground mt-3">{renduGras(t.replace(/^#+\s*/, ''))}</h4>
        if (/^[-*•]\s+/.test(t)) return <p key={i} className="pl-4 relative before:content-['•'] before:absolute before:left-1 before:text-brand">{renduGras(t.replace(/^[-*•]\s+/, ''))}</p>
        if (/^\d+[.)]\s+/.test(t)) return <p key={i} className="pl-1">{renduGras(t)}</p>
        return <p key={i}>{renduGras(t)}</p>
      })}
    </div>
  )
}

/** Explication IA à la demande pour une entrée archivée du registre. */
function EntryIAExplanation({ entry }: { entry: RegistreEntry }) {
  const [loading, setLoading] = useState(false)
  const [texte, setTexte] = useState<string | null>(null)
  const [erreur, setErreur] = useState<string | null>(null)
  const [ouvert, setOuvert] = useState(false)

  const demander = async () => {
    if (loading) return
    if (texte) { setOuvert(o => !o); return }
    setLoading(true)
    setErreur(null)
    try {
      const res = await registreAgent.explain({
        entry,
        sujet: entry.type === 'surveillance' ? 'surveillance' : 'archivage',
        question: `Explique-moi en détail cette entrée du registre officiel (${entry.reference} — ${entry.titre}) : son processus, le rôle de la surveillance et son archivage.`,
      })
      if (res.ok) {
        setTexte(res.texte)
        setOuvert(true)
      } else {
        setErreur(res.texte)
      }
    } catch (err) {
      setErreur(err instanceof Error ? err.message : 'Explication IA indisponible.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <section className="rounded-xl border border-brand/25 bg-brand-soft/30 p-3 space-y-2" aria-label="Explication IA de l'entrée">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <p className="text-xs font-semibold uppercase tracking-wide text-brand flex items-center gap-1.5">
          <AerorisqMark className="w-3.5 h-3.5" aria-hidden="true" /> Explication IA
        </p>
        <button
          type="button"
          onClick={() => { void demander() }}
          disabled={loading}
          aria-expanded={texte ? ouvert : undefined}
          className="btn btn-secondary btn-sm gap-1.5"
        >
          {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" /> : <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />}
          {loading ? 'Analyse en cours…' : texte ? (ouvert ? 'Masquer l’explication' : 'Afficher l’explication') : 'Expliquer avec l’IA'}
        </button>
      </div>
      {erreur && (
        <p role="alert" className="text-xs text-danger">{erreur}</p>
      )}
      {texte && ouvert && (
        <div role="status" aria-live="polite" className="rounded-lg border border-border bg-card p-3 max-h-80 overflow-y-auto">
          <FormattedIA text={texte} />
        </div>
      )}
    </section>
  )
}

function ExportPDFButton({ onExport }: { onExport: () => Promise<void> }) {
  const [exporting, setExporting] = useState(false)
  return (
    <button className="btn btn-sm btn-secondary gap-1.5" onClick={async () => {
      setExporting(true)
      try {
        await onExport()
      } catch (err) {
        console.error('[Registres] Échec export PDF:', err)
      } finally {
        setExporting(false)
      }
    }} disabled={exporting}>
      {exporting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Printer className="w-3.5 h-3.5" />}
      {exporting ? 'Export...' : 'Exporter PDF'}
    </button>
  )
}

// ============================================================
// SOUS-ONGLET: DASHBOARD (Tableau de bord)
// ============================================================
function DashboardTab() {
  const registreEntries = useAppStore((s) => s.registreEntries);
  const certifications = useAppStore((s) => s.certifications);
  const homologations = useAppStore((s) => s.homologations);
  const surveillances = useAppStore((s) => s.surveillances);
  const ecarts = useAppStore((s) => s.ecarts);
  const evenements = useAppStore((s) => s.evenements);
  const formations = useAppStore((s) => s.formations);
  const aerodromes = useAppStore((s) => s.aerodromes);
  const [selectedEntry, setSelectedEntry] = useState<RegistreEntry | null>(null);

  const stats = useMemo(() => ({
    total: registreEntries?.length || 0,
    certifications: certifications?.filter(c => c.statut_global === 'certifie').length || 0,
    homologations: homologations?.filter(h => h.statut_global === 'homologue').length || 0,
    surveillances: surveillances?.filter(s => s.statut === 'transmise' || s.statut === 'archivee').length || 0,
    ecarts: ecarts?.filter(e => e.statut === 'cloture').length || 0,
    evenements: evenements?.filter(e => e.statut === 'cloture').length || 0,
    formations: formations?.filter(f => f.statut === 'terminee').length || 0,
    documents: registreEntries?.filter(e => e.type === 'document').length || 0,
  }), [registreEntries, certifications, homologations, surveillances, ecarts, evenements, formations]);

  // Entrées par mois pour le graphique (tendance)
  const entriesByMonth = useMemo(() => {
    const months: Record<string, number> = {};
    const last6Months = [];
    const today = new Date();
    for (let i = 5; i >= 0; i--) {
      const date = new Date(today.getFullYear(), today.getMonth() - i, 1);
      const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
      months[key] = 0;
      last6Months.push(key);
    }
    (registreEntries || []).forEach(entry => {
      const month = String(entry.date_entree || '').slice(0, 7);
      if (months[month] !== undefined) months[month]++;
    });
    return last6Months.map(m => ({
      month: m,
      count: months[m] || 0,
      libelle: new Date(`${m}-01T12:00:00`).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' }),
    }));
  }, [registreEntries]);

  // Dernières entrées
  const recentEntries = useMemo(() => {
    return [...(registreEntries || [])]
      .sort((a, b) => new Date(b.date_entree).getTime() - new Date(a.date_entree).getTime())
      .slice(0, 5);
  }, [registreEntries]);

  const maxCount = Math.max(...entriesByMonth.map(e => e.count), 1);
  const total6Mois = entriesByMonth.reduce((s, e) => s + e.count, 0);

  return (<>
    <div className="space-y-6">
      {/* Graphique tendance — hauteurs en pixels pour un rendu fiable et accessible */}
      <Card
        icon={<TrendingUp className="w-4 h-4 text-brand" aria-hidden="true" />}
        title="Évolution des entrées (6 derniers mois)"
        badge={<span className="badge neutral">{total6Mois} entrée(s) sur 6 mois</span>}
      >
        <div
          role="img"
          aria-label={`Évolution des entrées du registre sur 6 mois : ${entriesByMonth.map(e => `${e.libelle} ${e.count}`).join(', ')}`}
          className="grid grid-cols-6 gap-2 sm:gap-3 items-end"
        >
          {entriesByMonth.map((item) => {
            const heightPx = item.count > 0 ? Math.max(10, Math.round((item.count / maxCount) * 112)) : 2;
            const moisCourt = new Date(`${item.month}-01T12:00:00`).toLocaleDateString('fr-FR', { month: 'short' });
            return (
              <div key={item.month} className="flex min-w-0 flex-col items-center justify-end gap-1">
                <span className="text-xs font-semibold text-foreground tabular-nums" aria-hidden="true">{item.count}</span>
                <div className="flex h-28 w-full items-end justify-center" aria-hidden="true">
                  <div
                    className={`w-full max-w-14 rounded-t-lg transition-all duration-300 ${item.count > 0 ? 'bg-brand hover:bg-brand/80' : 'bg-muted'}`}
                    style={{ height: `${heightPx}px` }}
                    title={`${item.libelle} : ${item.count} entrée(s)`}
                  />
                </div>
                <span className="text-xs text-muted-foreground capitalize truncate w-full text-center" aria-hidden="true">{moisCourt}</span>
              </div>
            );
          })}
        </div>
        <p className="text-xs text-muted-foreground mt-3">
          Chaque barre représente le nombre d’entrées archivées au registre officiel pour le mois correspondant.
        </p>
      </Card>

      {/* Dernières entrées */}
      <DataTable
        data={recentEntries}
        columns={[
          { key: 'reference', header: 'Référence', render: (entry: RegistreEntry) => entry.reference },
          { key: 'titre', header: 'Titre', render: (entry: RegistreEntry) => <span className="text-foreground">{entry.titre}</span> },
          { key: 'type', header: 'Type', render: (entry: RegistreEntry) => {
            const typeInfo = ENTRY_TYPE_LABELS[entry.type] || ENTRY_TYPE_LABELS.document;
            return <span className={typeInfo.badgeClass}>{typeInfo.label}</span>;
          }},
          { key: 'date', header: 'Date', render: (entry: RegistreEntry) => <span className="text-muted-foreground">{new Date(entry.date_entree).toLocaleDateString('fr-FR')}</span> },
          { key: 'actions', header: 'Actions', headerClassName: 'text-right', className: 'text-right', render: (entry: RegistreEntry) => (
            <button className="action-button hover:scale-105 transition-all duration-200" aria-label="Voir détails" title="Voir détails" onClick={() => setSelectedEntry(entry)}>
              <Eye className="w-4 h-4" />
            </button>
          )},
        ]}
        keyExtractor={(entry: RegistreEntry) => entry.id}
        emptyState={{ icon: Clock, title: 'Aucune entrée', description: 'Aucune entrée récente' }}
        headerClassName="bg-brand-soft/40"
        cardProps={{ icon: <Clock className="w-4 h-4 text-brand" />, title: 'Dernières entrées' }}
      />
    </div>

    {/* Modal détail entrée */}
    <FormShell
      open={!!selectedEntry}
      onClose={() => setSelectedEntry(null)}
      title={selectedEntry ? `Détail — ${selectedEntry.titre}` : ''}
      icon={History}
      size="3xl"
      footer={<button className="btn btn-secondary" onClick={() => setSelectedEntry(null)}>Fermer</button>}
    >
      {selectedEntry && (
        <div className="space-y-5">
          <div className="flex items-center gap-3 flex-wrap">
            <span className="code-oaci-badge">{selectedEntry.reference}</span>
            <span className={ENTRY_TYPE_LABELS[selectedEntry.type]?.badgeClass || 'badge neutral'}>
              {ENTRY_TYPE_LABELS[selectedEntry.type]?.label || selectedEntry.type}
            </span>
            <span className="text-sm text-muted-foreground flex items-center gap-1">
              <Calendar className="w-3.5 h-3.5" />
              {new Date(selectedEntry.date_entree).toLocaleDateString('fr-FR')}
            </span>
          </div>
          <div>
            <h3 className="font-semibold text-base text-foreground">{selectedEntry.titre}</h3>
            <p className="text-sm text-muted-foreground mt-1">{selectedEntry.description}</p>
          </div>
          {selectedEntry.timeline && selectedEntry.timeline.length > 0 && (
            <div>
              <h4 className="font-semibold text-sm mb-3 flex items-center gap-2">
                <History className="w-4 h-4 text-brand" />Chronologie
              </h4>
              <div className="space-y-3">
                {selectedEntry.timeline.map((step, idx) => (
                  <div key={step.id} className="flex gap-3">
                    <div className="flex flex-col items-center">
                      <div className={`w-3 h-3 rounded-full mt-1 ${idx === selectedEntry.timeline.length - 1 ? 'bg-success' : 'bg-brand'}`} />
                      {idx < selectedEntry.timeline.length - 1 && <div className="w-0.5 flex-1 bg-border mt-1" />}
                    </div>
                    <div className="pb-3 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-sm">{step.etape}</span>
                        <span className="text-xs text-muted-foreground">{new Date(step.date).toLocaleDateString('fr-FR')}</span>
                      </div>
                      <p className="text-xs text-muted-foreground">Par : {nomActeur(step.acteur, useAppStore.getState().utilisateurs || [])} ({step.acteur_role})</p>
                      {step.details && <p className="text-sm mt-1">{step.details}</p>}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
          {selectedEntry.fichiers && selectedEntry.fichiers.length > 0 && (
            <div>
              <h4 className="font-semibold text-sm mb-2 flex items-center gap-2 text-foreground">
                <FileText className="w-4 h-4 text-brand" />Documents joints
              </h4>
              <div className="space-y-2">
                {selectedEntry.fichiers.map((f, i) => (
                  <div key={i} className="flex items-center justify-between p-2 bg-brand-soft rounded-lg">
                    <span className="text-sm text-foreground flex items-center gap-2"><FileText className="w-3.5 h-3.5 text-brand" />{f.nom}</span>
                    <button
                      type="button"
                      onClick={() => window.open(f.url, '_blank')}
                      className="action-button"
                      aria-label={`Télécharger ${f.nom}`}
                      title={`Télécharger ${f.nom}`}
                    >
                      <Download className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
          <EntryIAExplanation entry={selectedEntry} />
        </div>
      )}
    </FormShell>
  </>
  );
}

// ============================================================
// SOUS-ONGLET: CERTIFICATIONS (par année puis aérodrome)
// ============================================================
function CertificationsTab({ onEdit, userRole = '', searchTerm, selectedYear, selectedAerodrome }: { onEdit?: (entry: any) => void; userRole?: string } & RegistreTabFilters) {
  const allCertifications = useAppStore((s) => s.certifications);
  const aerodromes = useAppStore((s) => s.aerodromes);
  const registreEntries = useAppStore((s) => s.registreEntries);
  const deleteRegistreEntry = useAppStore((s) => s.deleteRegistreEntry);
  const isManager = canManageRole(userRole);
  const [selectedCert, setSelectedCert] = useState<any | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const groupedData = useMemo(() => {
    const byYear: Record<string, any[]> = {};
    const certMap = new Map(allCertifications?.map(c => [c.id, c]) || [])
    const certRegistreEntries = registreEntries?.filter(e => e.type === 'certification') || []
    certRegistreEntries.forEach(entry => {
      const sourceCert = certMap.get(entry.source_id || '')
      const aerodrome = aerodromes.find(a => a.id === entry.aerodrome_id)
      if (!correspondAnnee(entry.date_entree, selectedYear)) return
      if (!correspondAerodrome(entry.aerodrome_id, selectedAerodrome)) return
      if (!correspondRechercheRegistre(
        searchTerm,
        entry.reference, entry.titre, entry.description,
        sourceCert?.numero_cert, (sourceCert as any)?.observations,
        aerodrome?.code_oaci, aerodrome?.nom,
      )) return
      const year = entry.date_entree?.slice(0, 4) || new Date().getFullYear().toString()
      if (!byYear[year]) byYear[year] = []
      byYear[year].push({ ...sourceCert, aerodrome, registreEntry: entry, id: entry.id })
    })
    return Object.entries(byYear).sort((a, b) => parseInt(b[0]) - parseInt(a[0]));
  }, [allCertifications, registreEntries, aerodromes, searchTerm, selectedYear, selectedAerodrome]);

  const handleDeleteCert = (entryId: string) => {
    if (!isManager) return;
    deleteRegistreEntry(entryId)
    setConfirmDeleteId(null)
  }

  const getStatutBadge = (statut: string) => {
    switch(statut) {
      case 'certifie':
      case 'certifie_restrictions': return 'badge success';
      case 'expire': return 'badge danger';
      case 'suspendu': return 'badge warning';
      default: return 'badge primary';
    }
  };

  const getStatutLabel = (statut: string) => {
    switch(statut) {
      case 'certifie': return 'Certifié';
      case 'certifie_restrictions': return 'Certifié avec restrictions';
      case 'expire': return 'Expiré';
      case 'suspendu': return 'Suspendu';
      default: return 'En cours';
    }
  };

  const getJoursRestants = (dateExpiration: string | undefined) => {
    if (!dateExpiration) return null;
    const jours = Math.floor((new Date(dateExpiration).getTime() - Date.now()) / 86400000);
    return jours;
  };

  return (<>
    <AccordionGroup spacing="md">
      {groupedData.map(([year, certs]) => {
        const aerodromeGroups: Record<string, any[]> = {};
        certs.forEach(cert => {
          const key = cert.aerodrome?.id || 'inconnu';
          if (!aerodromeGroups[key]) aerodromeGroups[key] = [];
          aerodromeGroups[key].push(cert);
        });

        return (
          <AccordionSection
            key={year}
            icon={<Calendar className="w-5 h-5 text-white" />}
            title={`Année ${year}`}
            badges={<span className="badge outline">{certs.length} certification(s)</span>}
          >
            <div className="space-y-4">
              {Object.entries(aerodromeGroups).map(([aerodromeId, aerodromeCerts]) => {
                const aerodrome = aerodromes.find(a => a.id === aerodromeId);

                return (
                  <Subsection
                    key={aerodromeId}                    title={`${aerodrome?.nom} (${aerodrome?.code_oaci})`}
                    badges={<span className="badge outline">{aerodromeCerts.length}</span>}
                  >
                    <DataTable
                      data={aerodromeCerts}
                      columns={[
                        { key: 'numCert', header: 'N° Certificat', render: (c: any) => {
                          const numCert = c.registreEntry?.metadata?.numero_certificat || c.numero_cert || '-';
                          return <span className="font-mono text-xs">{numCert}</span>;
                        }},
                        { key: 'delivrance', header: 'Délivrance', render: (c: any) => {
                          const dateDelivrance = c.registreEntry?.metadata?.date_delivrance || c.date_delivrance?.slice(0, 10) || '-';
                          return dateDelivrance.slice(0, 10);
                        }},
                        { key: 'expiration', header: 'Expiration', render: (c: any) => c.date_expiration?.slice(0, 10) || '-' },
                        { key: 'statut', header: 'Statut', render: (c: any) => {
                          const meta = c.registreEntry?.metadata as CertificationMetadata | undefined;
                          const statut = c.registreEntry?.metadata?.statut_officiel || c.statut_global || 'en_cours';
                          return (
                            <>
                              <span className={getStatutBadge(statut)}>
                                {statut === 'revoque' ? 'Révoqué' : statut === 'suspendu' ? 'Suspendu' : statut === 'annule' ? 'Annulé' : getStatutLabel(statut)}
                              </span>
                              {meta?.restriction && (
                                <span className="ml-1 badge warning" title={meta.restriction}>⚠</span>
                              )}
                            </>
                          );
                        }},
                        { key: 'joursRestants', header: 'Jours restants', headerClassName: 'text-right', className: 'text-right', render: (c: any) => {
                          const joursRestants = getJoursRestants(c.date_expiration);
                          return joursRestants !== null ? (
                            <span className={`text-xs px-2 py-0.5 rounded-full border ${joursRestants < 0 ? 'badge danger' : joursRestants < 60 ? 'badge warning' : 'badge success'}`}>
                              {joursRestants < 0 ? 'Expiré' : `${joursRestants} j`}
                            </span>
                          ) : null;
                        }},
                        { key: 'actions', header: 'Actions', headerClassName: 'text-right', className: 'text-right', render: (c: any) => (
                          <div className="flex items-center justify-end gap-1">
                            <button className="action-button hover:scale-105 transition-all duration-200" aria-label="Voir détails" title="Voir détails" onClick={() => setSelectedCert({ ...c, aerodrome })}>
                              <Eye className="w-4 h-4" />
                            </button>
                            {isManager && <button className="action-button hover:scale-105 transition-all duration-200 text-brand" aria-label="Modifier" title="Modifier" onClick={() => onEdit?.(c.registreEntry || c)}>
                              <PenSquare className="w-4 h-4" />
                            </button>}
                            {isManager && (confirmDeleteId === c.id ? (
                              <div className="flex items-center gap-1">
                                <button className="action-button text-danger" aria-label="Confirmer" title="Confirmer" onClick={() => handleDeleteCert(c.id)}>
                                  <CheckCircle className="w-4 h-4" />
                                </button>
                                <button className="action-button text-muted-foreground" aria-label="Annuler" title="Annuler" onClick={() => setConfirmDeleteId(null)}>
                                  <XCircle className="w-4 h-4" />
                                </button>
                              </div>
                            ) : (
                              <button className="action-button hover:scale-105 transition-all duration-200 text-danger" aria-label="Supprimer" title="Supprimer" onClick={() => setConfirmDeleteId(c.id)}>
                                <Trash2 className="w-4 h-4" />
                              </button>
                            ))}
                          </div>
                        )},
                      ]}
                      keyExtractor={(c: any) => c.id}
                      emptyState={{ icon: Shield, title: 'Aucune certification', description: 'Aucune certification pour cet aérodrome' }}
                      headerClassName="bg-brand-soft/40"
                    />
                  </Subsection>
                );
              })}
            </div>
          </AccordionSection>
        );
      })}

      {groupedData.length === 0 && (
        <Card className="py-8 text-center text-muted-foreground">
          <Shield className="w-12 h-12 mx-auto mb-4 opacity-30" />
          <p>Aucune certification enregistrée pour ces filtres</p>
        </Card>
      )}
    </AccordionGroup>

    {/* Modal détails certification */}
    <FormShell
      open={!!selectedCert}
      onClose={() => setSelectedCert(null)}
      title={selectedCert ? `Certification — ${selectedCert.aerodrome?.nom || 'Aérodrome inconnu'}` : ''}
      icon={Shield}
      size="2xl"
      footer={<button className="btn btn-secondary" onClick={() => setSelectedCert(null)}>Fermer</button>}
    >
      {selectedCert && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div className="p-3 bg-brand-soft rounded-xl">
              <p className="text-xs text-muted-foreground mb-1">Aérodrome</p>
              <p className="font-semibold text-sm">{selectedCert.aerodrome?.nom || '—'}</p>
              <p className="text-xs text-muted-foreground">{selectedCert.aerodrome?.code_oaci || ''}</p>
            </div>
            <div className="p-3 bg-brand-soft rounded-xl">
              <p className="text-xs text-muted-foreground mb-1">N° Certificat</p>
              <p className="font-semibold text-sm font-mono">{selectedCert.registreEntry?.metadata?.numero_certificat || selectedCert.numero_cert || '—'}</p>
            </div>
            <div className="p-3 bg-brand-soft rounded-xl">
              <p className="text-xs text-muted-foreground mb-1">Date de délivrance</p>
              <p className="font-semibold text-sm">{(selectedCert.registreEntry?.metadata?.date_delivrance || selectedCert.date_delivrance || '—').slice(0, 10)}</p>
            </div>
            <div className="p-3 bg-brand-soft rounded-xl">
              <p className="text-xs text-muted-foreground mb-1">Date d'expiration</p>
              <p className="font-semibold text-sm">{selectedCert.date_expiration?.slice(0, 10) || '—'}</p>
            </div>
          </div>
          <div className="flex items-center gap-3 flex-wrap">
            <span className="text-sm text-muted-foreground">Statut :</span>
            <span className={getStatutBadge(selectedCert.registreEntry?.metadata?.statut_officiel || selectedCert.statut_global)}>
              {(() => {
                const s = selectedCert.registreEntry?.metadata?.statut_officiel || selectedCert.statut_global
                if (s === 'revoque') return 'Révoqué'
                if (s === 'suspendu') return 'Suspendu'
                if (s === 'annule') return 'Annulé'
                return getStatutLabel(s)
              })()}
            </span>
            {(() => {
              const j = selectedCert.date_expiration
                ? Math.floor((new Date(selectedCert.date_expiration).getTime() - Date.now()) / 86400000)
                : null;
              if (j === null) return null;
              return (
                <span className={`text-xs px-2 py-0.5 rounded-full border ${j < 0 ? 'badge danger' : j < 60 ? 'badge warning' : 'badge success'}`}>
                  {j < 0 ? 'Expiré' : `${j} jour(s) restant(s)`}
                </span>
              );
            })()}
          </div>
          {(() => {
            const meta = selectedCert.registreEntry?.metadata as CertificationMetadata | undefined
            if (!meta) return null
            return (<>
              {meta.reference_aip && (
                <div className="p-3 bg-brand-soft rounded-xl">
                  <p className="text-xs text-muted-foreground mb-1">Référence AIP</p>
                  <p className="font-semibold text-sm">{meta.reference_aip}</p>
                </div>
              )}
              {meta.restriction && (
                <div className="p-3 bg-warning-soft border border-warning/20 rounded-xl">
                  <p className="text-xs text-warning font-semibold mb-1">Restriction</p>
                  <p className="text-sm text-warning">{meta.restriction}</p>
                </div>
              )}
              {meta.exemption?.numero && (
                <div className="p-3 bg-brand-soft border border-brand/20 rounded-xl">
                  <p className="text-xs text-brand font-semibold mb-1">Exemption {meta.exemption.numero}</p>
                  <p className="text-sm text-brand">{meta.exemption.type} — {meta.exemption.date?.slice(0, 10)}</p>
                </div>
              )}
            </>)
          })()}
        </div>
      )}
    </FormShell>
  </>);
}

// ============================================================
// SOUS-ONGLET: HOMOLOGATIONS
// ============================================================
function HomologationsTab({ onEdit, userRole = '', searchTerm, selectedYear, selectedAerodrome }: { onEdit?: (entry: any) => void; userRole?: string } & RegistreTabFilters) {
  const allHomologations = useAppStore((s) => s.homologations);
  const aerodromes = useAppStore((s) => s.aerodromes);
  const registreEntries = useAppStore((s) => s.registreEntries);
  const deleteRegistreEntry = useAppStore((s) => s.deleteRegistreEntry);
  const isManager = canManageRole(userRole);
  const [selectedHomo, setSelectedHomo] = useState<any | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const groupedData = useMemo(() => {
    const byYear: Record<string, any[]> = {};
    const homoMap = new Map(allHomologations?.map(h => [h.id, h]) || [])
    const homoRegistreEntries = registreEntries?.filter(e => e.type === 'homologation') || []
    homoRegistreEntries.forEach(entry => {
      const sourceHomo = homoMap.get(entry.source_id || '')
      const aerodrome = aerodromes.find(a => a.id === entry.aerodrome_id)
      if (!correspondAnnee(entry.date_entree, selectedYear)) return
      if (!correspondAerodrome(entry.aerodrome_id, selectedAerodrome)) return
      if (!correspondRechercheRegistre(
        searchTerm,
        entry.reference, entry.titre, entry.description,
        sourceHomo?.numero_decision, (sourceHomo as any)?.observations,
        aerodrome?.code_oaci, aerodrome?.nom,
      )) return
      const year = entry.date_entree?.slice(0, 4) || new Date().getFullYear().toString()
      if (!byYear[year]) byYear[year] = []
      byYear[year].push({ ...sourceHomo, aerodrome, registreEntry: entry, id: entry.id })
    })
    return Object.entries(byYear).sort((a, b) => parseInt(b[0]) - parseInt(a[0]));
  }, [allHomologations, registreEntries, aerodromes, searchTerm, selectedYear, selectedAerodrome]);

  const handleDeleteHomo = (entryId: string) => {
    if (!isManager) return;
    deleteRegistreEntry(entryId)
    setConfirmDeleteId(null)
  }

  const getStatutBadge = (statut: string) => {
    switch(statut) {
      case 'homologue': return 'badge success';
      case 'expire': return 'badge danger';
      case 'suspendu': return 'badge warning';
      default: return 'badge primary';
    }
  };

  const getStatutLabel = (statut: string) => {
    switch(statut) {
      case 'homologue': return 'Homologué';
      case 'expire': return 'Expiré';
      case 'suspendu': return 'Suspendu';
      default: return 'En cours';
    }
  };

  return (<>
    <AccordionGroup spacing="md">
      {groupedData.map(([year, homos]) => {
        const aerodromeGroups: Record<string, any[]> = {};
        homos.forEach(homo => {
          const key = homo.aerodrome?.id || 'inconnu';
          if (!aerodromeGroups[key]) aerodromeGroups[key] = [];
          aerodromeGroups[key].push(homo);
        });

        return (
          <AccordionSection
            key={year}
            icon={<Calendar className="w-5 h-5 text-white" />}
            title={`Année ${year}`}
            badges={<span className="badge outline">{homos.length} homologation(s)</span>}
          >
            <div className="space-y-4">
              {Object.entries(aerodromeGroups).map(([aerodromeId, aerodromeHomos]) => {
                const aerodrome = aerodromes.find(a => a.id === aerodromeId);

                return (
                  <Subsection
                    key={aerodromeId}                    title={`${aerodrome?.nom} (${aerodrome?.code_oaci})`}
                    badges={<span className="badge outline">{aerodromeHomos.length}</span>}
                  >
                    <DataTable
                      data={aerodromeHomos}
                      columns={[
                        { key: 'numDecision', header: 'N° Décision', render: (h: any) => {
                          const meta = h.registreEntry?.metadata as HomologationMetadata | undefined;
                          const numDecision = meta?.numero_decision || h.numero_decision || '-';
                          return <span className="font-mono text-xs">{numDecision}</span>;
                        }},
                        { key: 'delivrance', header: 'Délivrance', render: (h: any) => {
                          const meta = h.registreEntry?.metadata as HomologationMetadata | undefined;
                          const dateDelivrance = meta?.date_delivrance || h.date_delivrance?.slice(0, 10) || '-';
                          return dateDelivrance.slice(0, 10);
                        }},
                        { key: 'expiration', header: 'Expiration', render: (h: any) => h.date_expiration?.slice(0, 10) || '-' },
                        { key: 'statut', header: 'Statut', render: (h: any) => {
                          const meta = h.registreEntry?.metadata as HomologationMetadata | undefined;
                          const statut = meta?.statut_officiel || h.statut_global || 'en_cours';
                          return (
                            <>
                              <span className={getStatutBadge(statut === 'revoque' || statut === 'annule' ? 'expire' : statut)}>
                                {statut === 'revoque' ? 'Révoqué' : statut === 'suspendu' ? 'Suspendu' : statut === 'annule' ? 'Annulé' : getStatutLabel(statut)}
                              </span>
                              {meta?.restriction && (
                                <span className="ml-1 badge warning" title={meta.restriction}>⚠</span>
                              )}
                            </>
                          );
                        }},
                        { key: 'actions', header: 'Actions', headerClassName: 'text-right', className: 'text-right', render: (h: any) => (
                          <div className="flex items-center justify-end gap-1">
                            <button className="action-button hover:scale-105 transition-all duration-200" aria-label="Voir détails" title="Voir détails" onClick={() => setSelectedHomo({ ...h, aerodrome })}>
                              <Eye className="w-4 h-4" />
                            </button>
                            {isManager && <button className="action-button hover:scale-105 transition-all duration-200 text-brand" aria-label="Modifier" title="Modifier" onClick={() => onEdit?.(h.registreEntry || h)}>
                              <PenSquare className="w-4 h-4" />
                            </button>}
                            {isManager && (confirmDeleteId === h.id ? (
                              <div className="flex items-center gap-1">
                                <button className="action-button text-danger" aria-label="Confirmer" title="Confirmer" onClick={() => handleDeleteHomo(h.id)}>
                                  <CheckCircle className="w-4 h-4" />
                                </button>
                                <button className="action-button text-muted-foreground" aria-label="Annuler" title="Annuler" onClick={() => setConfirmDeleteId(null)}>
                                  <XCircle className="w-4 h-4" />
                                </button>
                              </div>
                            ) : (
                              <button className="action-button hover:scale-105 transition-all duration-200 text-danger" aria-label="Supprimer" title="Supprimer" onClick={() => setConfirmDeleteId(h.id)}>
                                <Trash2 className="w-4 h-4" />
                              </button>
                            ))}
                          </div>
                        )},
                      ]}
                      keyExtractor={(h: any) => h.id}
                      emptyState={{ icon: Scale, title: 'Aucune homologation', description: 'Aucune homologation pour cet aérodrome' }}
                      headerClassName="bg-brand-soft/40"
                    />
                  </Subsection>
                );
              })}
            </div>
          </AccordionSection>
        );
      })}

      {groupedData.length === 0 && (
        <Card className="py-8 text-center text-muted-foreground">
          <Scale className="w-12 h-12 mx-auto mb-4 opacity-30" />
          <p>Aucune homologation enregistrée</p>
        </Card>
      )}
    </AccordionGroup>

    {/* Modal détails homologation */}
    <FormShell
      open={!!selectedHomo}
      onClose={() => setSelectedHomo(null)}
      title={selectedHomo ? `Homologation — ${selectedHomo.aerodrome?.nom || 'Aérodrome inconnu'}` : ''}
      icon={Scale}
      size="2xl"
      footer={<button className="btn btn-secondary" onClick={() => setSelectedHomo(null)}>Fermer</button>}
    >
      {selectedHomo && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div className="p-3 bg-brand-soft rounded-xl">
              <p className="text-xs text-muted-foreground mb-1">Aérodrome</p>
              <p className="font-semibold text-sm">{selectedHomo.aerodrome?.nom || '—'}</p>
              <p className="text-xs text-muted-foreground">{selectedHomo.aerodrome?.code_oaci || ''}</p>
            </div>
            <div className="p-3 bg-brand-soft rounded-xl">
              <p className="text-xs text-muted-foreground mb-1">N° Décision</p>
              <p className="font-semibold text-sm font-mono">{selectedHomo.registreEntry?.metadata?.numero_decision || selectedHomo.numero_decision || '—'}</p>
            </div>
            <div className="p-3 bg-brand-soft rounded-xl">
              <p className="text-xs text-muted-foreground mb-1">Date de délivrance</p>
              <p className="font-semibold text-sm">{(selectedHomo.registreEntry?.metadata?.date_delivrance || selectedHomo.date_delivrance || '—').slice(0, 10)}</p>
            </div>
            <div className="p-3 bg-brand-soft rounded-xl">
              <p className="text-xs text-muted-foreground mb-1">Date d'expiration</p>
              <p className="font-semibold text-sm">{selectedHomo.date_expiration?.slice(0, 10) || '—'}</p>
            </div>
          </div>
          <div className="flex items-center gap-3 flex-wrap">
            <span className="text-sm text-muted-foreground">Statut :</span>
            <span className={getStatutBadge(
              (selectedHomo.registreEntry?.metadata?.statut_officiel === 'revoque' || selectedHomo.registreEntry?.metadata?.statut_officiel === 'annule') ? 'expire' :
              selectedHomo.registreEntry?.metadata?.statut_officiel === 'suspendu' ? 'suspendu' :
              selectedHomo.statut_global
            )}>
              {(() => {
                const s = selectedHomo.registreEntry?.metadata?.statut_officiel || selectedHomo.statut_global
                if (s === 'revoque') return 'Révoqué'
                if (s === 'suspendu') return 'Suspendu'
                if (s === 'annule') return 'Annulé'
                return getStatutLabel(s)
              })()}
            </span>
          </div>
          {(() => {
            const meta = selectedHomo.registreEntry?.metadata as HomologationMetadata | undefined
            if (!meta) return null
            return (<>
              {meta.restriction && (
                <div className="p-3 bg-warning-soft border border-warning/20 rounded-xl">
                  <p className="text-xs text-warning font-semibold mb-1">Restriction</p>
                  <p className="text-sm text-warning">{meta.restriction}</p>
                </div>
              )}
              {meta.exemption?.numero && (
                <div className="p-3 bg-brand-soft border border-brand/20 rounded-xl">
                  <p className="text-xs text-brand font-semibold mb-1">Exemption {meta.exemption.numero}</p>
                  <p className="text-sm text-brand">{meta.exemption.type} — {meta.exemption.date?.slice(0, 10)}</p>
                </div>
              )}
            </>)
          })()}
        </div>
      )}
    </FormShell>
  </>);
}

// ============================================================
// SOUS-ONGLET: SURVEILLANCES
// ============================================================
function SurveillancesTab({ focus, searchTerm, selectedYear, selectedAerodrome }: { focus?: RegistreFocus | null } & RegistreTabFilters = {}) {
  const surveillances = useAppStore((s) => s.surveillances);
  const aerodromes = useAppStore((s) => s.aerodromes);
  const plannings = useAppStore((s) => s.plannings);
  const registreEntries = useAppStore((s) => s.registreEntries);
  const [selectedSurv, setSelectedSurv] = useState<any | null>(null);
  const [modalMode, setModalMode] = useState<'checklist' | 'rapport' | 'details' | null>(null);
  const [focusTraite, setFocusTraite] = useState<string | null>(null);

  useEffect(() => {
    if (!focus || focus.sourceType !== 'surveillance' || focusTraite === focus.sourceId) return;
    const sv = (surveillances || []).find((s: any) => s.id === focus.sourceId);
    if (!sv) return;
    setSelectedSurv({ ...sv, aerodrome: aerodromes.find(a => a.id === sv.aerodrome_id) });
    setModalMode('details');
    setFocusTraite(focus.sourceId);
  }, [focus, focusTraite, surveillances, aerodromes]);

  const referenceSurveillance = (sv: any) => {
    const entry = (registreEntries || []).find(
      (e) => e.type === 'surveillance' && e.source_id === sv.id && !estReferenceTechnique(e.reference),
    )
    if (entry?.reference) return entry.reference
    return referenceSurveillanceRegistre(sv, sv.aerodrome || aerodromes.find(a => a.id === sv.aerodrome_id), registreEntries)
  };

  const archivedSurveillances = useMemo(() => {
    return (surveillances || []).filter((s: any) => {
      if (!(s.statut === 'transmise' || s.statut === 'archivee')) return false
      const aero = aerodromes.find(a => a.id === s.aerodrome_id)
      const dateRef = s.date_debut || s.transmitted_at || s.created_at
      return correspondAnnee(dateRef, selectedYear)
        && correspondAerodrome(s.aerodrome_id, selectedAerodrome)
        && correspondRechercheRegistre(searchTerm, s.type, s.observations, aero?.code_oaci, aero?.nom, s.id)
    });
  }, [surveillances, aerodromes, searchTerm, selectedYear, selectedAerodrome]);

  const groupedData = useMemo(() => {
    const byYear: Record<string, any[]> = {};
    archivedSurveillances.forEach(surv => {
      const year = surv.date_debut?.slice(0, 4) || new Date(surv.created_at).getFullYear().toString();
      if (!byYear[year]) byYear[year] = [];
      const aerodrome = aerodromes.find(a => a.id === surv.aerodrome_id);
      byYear[year].push({ ...surv, aerodrome });
    });
    return Object.entries(byYear).sort((a, b) => parseInt(b[0]) - parseInt(a[0]));
  }, [archivedSurveillances, aerodromes]);

  const getTypeLabel = (type: string) => {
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
    if (statut === 'archivee') return 'badge neutral';
    return 'badge warning';
  };

  return (<>
    <AccordionGroup spacing="md">
      {groupedData.map(([year, survs]) => {
        const aerodromeGroups: Record<string, any[]> = {};
        survs.forEach(surv => {
          const key = surv.aerodrome?.id || 'inconnu';
          if (!aerodromeGroups[key]) aerodromeGroups[key] = [];
          aerodromeGroups[key].push(surv);
        });

        return (
          <AccordionSection
            key={year}
            icon={<Calendar className="w-5 h-5 text-white" />}
            title={`Année ${year}`}
            badges={<span className="badge outline">{survs.length} surveillance(s)</span>}
          >
            <div className="space-y-4">
              {Object.entries(aerodromeGroups).map(([aerodromeId, aerodromeSurvs]) => {
                const aerodrome = aerodromes.find(a => a.id === aerodromeId);

                return (
                  <Subsection
                    key={aerodromeId}                    title={`${aerodrome?.nom} (${aerodrome?.code_oaci})`}
                    badges={<span className="badge outline">{aerodromeSurvs.length}</span>}
                  >
                    <DataTable
                      data={aerodromeSurvs}
                      columns={[
                        { key: 'reference', header: 'Référence', render: (sv: any) => <span className="font-mono text-xs text-foreground">{referenceSurveillance(sv)}</span> },
                        { key: 'type', header: 'Type', render: (sv: any) => getTypeLabel(sv.type) },
                        { key: 'periode', header: 'Période', render: (sv: any) => (
                          <span className="text-small">
                            {sv.date_debut ? new Date(sv.date_debut).toLocaleDateString('fr-FR') : '-'} → {sv.date_fin ? new Date(sv.date_fin).toLocaleDateString('fr-FR') : '-'}
                          </span>
                        )},
                        { key: 'equipe', header: 'Équipe', render: (sv: any) => <span className="text-small">{getSurveillanceEquipeIds(sv, plannings).length || 0} inspecteur(s)</span> },
                        { key: 'statut', header: 'Statut', render: (sv: any) => <span className={getStatutBadge(sv.statut)}>{sv.statut}</span> },
                        { key: 'actions', header: 'Actions', headerClassName: 'text-right', className: 'text-right', render: (sv: any) => (
                          <div className="flex justify-end gap-2">
                            <button className="action-button hover:scale-105 transition-all duration-200" aria-label="Voir checklist" title="Voir checklist" onClick={() => { setSelectedSurv({ ...sv, aerodrome }); setModalMode('checklist'); }}>
                              <ClipboardList className="w-4 h-4" />
                            </button>
                            <button className="action-button hover:scale-105 transition-all duration-200" aria-label="Voir rapport" title="Voir rapport" onClick={() => { setSelectedSurv({ ...sv, aerodrome }); setModalMode('rapport'); }}>
                              <FileText className="w-4 h-4" />
                            </button>
                            <button className="action-button hover:scale-105 transition-all duration-200" aria-label="Détails" title="Détails" onClick={() => { setSelectedSurv({ ...sv, aerodrome }); setModalMode('details'); }}>
                              <Eye className="w-4 h-4" />
                            </button>
                          </div>
                        )},
                      ]}
                      keyExtractor={(sv: any) => sv.id}
                      emptyState={{ icon: Eye, title: 'Aucune surveillance', description: 'Aucune surveillance archivée pour cet aérodrome' }}
                      headerClassName="bg-brand-soft/40"
                    />
                  </Subsection>
                );
              })}
            </div>
          </AccordionSection>
        );
      })}

      {groupedData.length === 0 && (
        <Card className="py-8 text-center text-muted-foreground">
          <Eye className="w-12 h-12 mx-auto mb-4 opacity-30" />
          <p>Aucune surveillance archivée</p>
        </Card>
      )}
    </AccordionGroup>

    {/* Modal surveillance */}
    <FormShell
      open={!!selectedSurv && !!modalMode}
      onClose={() => { setSelectedSurv(null); setModalMode(null); }}
      title={
        modalMode === 'checklist' ? 'Checklist de surveillance'
        : modalMode === 'rapport' ? 'Rapport de surveillance'
        : 'Détails de la surveillance'
      }
      icon={modalMode === 'checklist' ? ClipboardList : modalMode === 'rapport' ? FileText : Eye}
      size={modalMode === 'rapport' ? '4xl' : '2xl'}
      footer={<button className="btn btn-secondary" onClick={() => { setSelectedSurv(null); setModalMode(null); }}>Fermer</button>}
    >
      {selectedSurv && modalMode === 'details' && (
        <div id="registre-detail-surveillance" className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="p-3 bg-brand-soft rounded-xl col-span-2">
              <p className="text-xs text-muted-foreground mb-1">Référence au registre</p>
              <p className="font-semibold text-sm font-mono text-foreground">{referenceSurveillance(selectedSurv)}</p>
            </div>
            <div className="p-3 bg-brand-soft rounded-xl">
              <p className="text-xs text-muted-foreground mb-1">Aérodrome</p>
              <p className="font-semibold text-sm">{selectedSurv.aerodrome?.nom || '—'} ({selectedSurv.aerodrome?.code_oaci || '—'})</p>
            </div>
            <div className="p-3 bg-brand-soft rounded-xl">
              <p className="text-xs text-muted-foreground mb-1">Type</p>
              <p className="font-semibold text-sm">{getTypeLabel(selectedSurv.type)}</p>
            </div>
            <div className="p-3 bg-brand-soft rounded-xl">
              <p className="text-xs text-muted-foreground mb-1">Période</p>
              <p className="font-semibold text-sm">
                {selectedSurv.date_debut ? new Date(selectedSurv.date_debut).toLocaleDateString('fr-FR') : '—'}
                {' → '}
                {selectedSurv.date_fin ? new Date(selectedSurv.date_fin).toLocaleDateString('fr-FR') : '—'}
              </p>
            </div>
            <div className="p-3 bg-brand-soft rounded-xl">
              <p className="text-xs text-muted-foreground mb-1">Équipe</p>
              <p className="font-semibold text-sm">{getSurveillanceEquipeIds(selectedSurv, plannings).length || 0} inspecteur(s)</p>
            </div>
          </div>
          {selectedSurv.score_global !== undefined && (
            <div className="p-3 bg-brand-soft rounded-xl">
              <p className="text-xs text-muted-foreground mb-1">Score global</p>
              <div className="flex items-center gap-3">
                <div className="flex-1 h-2 bg-border rounded-full overflow-hidden">
                  <div className="h-full bg-brand rounded-full" style={{ width: `${selectedSurv.score_global}%` }} />
                </div>
                <span className="font-bold text-brand">{selectedSurv.score_global}%</span>
              </div>
            </div>
          )}
          {selectedSurv.observations && (
            <div className="p-3 bg-muted/30 rounded-xl">
              <p className="text-xs text-muted-foreground mb-1">Observations</p>
              <p className="text-sm">{selectedSurv.observations}</p>
            </div>
          )}
          <div className="flex items-center gap-2">
            <span className="text-sm text-muted-foreground">Statut :</span>
            <span className={getStatutBadge(selectedSurv.statut)}>{selectedSurv.statut}</span>
          </div>
          <TimelineSection steps={construireTimelineSurveillance(selectedSurv)} />
          <FichiersSection fichiers={extraireFichiersSurveillance(selectedSurv)} />
          <div className="flex justify-end"><ExportPDFButton onExport={() => exporterRegistreSurveillancePDF({ ...selectedSurv, reference: referenceSurveillance(selectedSurv) }, construireTimelineSurveillance(selectedSurv), extraireFichiersSurveillance(selectedSurv))} /></div>
        </div>
      )}
      {selectedSurv && modalMode === 'rapport' && (
        <div className="space-y-4">
          {selectedSurv.rapport_html ? (
            <div className="border border-border rounded-xl p-4 bg-background prose prose-sm max-w-none max-h-[60vh] overflow-y-auto"
              dangerouslySetInnerHTML={{ __html: selectedSurv.rapport_html }} />
          ) : (selectedSurv.rapport_pdf_url || selectedSurv.rapport_fichier_url) ? (
            <div className="text-center py-8">
              <FileText className="w-12 h-12 mx-auto mb-3 text-brand opacity-60" />
              <p className="text-sm font-medium mb-3">Rapport disponible en fichier</p>
              <a href={selectedSurv.rapport_pdf_url || selectedSurv.rapport_fichier_url} target="_blank" rel="noreferrer" download>
                <button className="btn btn-primary gap-2">
                  <Download className="w-4 h-4" />
                  Télécharger {selectedSurv.rapport_fichier_nom || 'le rapport'}
                </button>
              </a>
            </div>
          ) : (
            <div className="text-center py-10 text-muted-foreground">
              <FileText className="w-10 h-10 mx-auto mb-3 opacity-30" />
              <p className="text-sm font-medium">Rapport non disponible</p>
              <p className="text-xs mt-1">Aucun rapport HTML ni fichier n'a été attaché à cette surveillance.</p>
            </div>
          )}
        </div>
      )}
      {selectedSurv && modalMode === 'checklist' && (
        <div className="space-y-4">
          {selectedSurv.checklist_hierarchy && selectedSurv.checklist_hierarchy.length > 0 ? (
            <div className="space-y-3 max-h-[60vh] overflow-y-auto">
              {selectedSurv.checklist_hierarchy.map((domaine: any, di: number) => (
                <div key={di} className="border border-border rounded-xl overflow-hidden">
                  <div className="p-3 bg-brand-soft flex items-center gap-2">
                    <ClipboardList className="w-4 h-4 text-brand" />
                    <span className="font-semibold text-sm">{domaine.libelle || `Domaine ${di + 1}`}</span>
                    <span className="badge outline ml-auto">{domaine.items?.length || 0} item(s)</span>
                  </div>
                  {domaine.items && domaine.items.map((item: any, ii: number) => (
                    <div key={ii} className={`px-4 py-2 border-t border-border flex items-start justify-between gap-3 ${item.statut === 'conforme' ? 'bg-success/5' : item.statut === 'non_conforme' ? 'bg-danger/5' : ''}`}>
                      <p className="text-sm flex-1">{item.libelle || item.question}</p>
                      {item.statut && (
                        <span className={`badge text-[11px] shrink-0 ${item.statut === 'conforme' ? 'success' : item.statut === 'non_conforme' ? 'danger' : 'neutral'}`}>
                          {item.statut === 'conforme' ? '✓ Conforme' : item.statut === 'non_conforme' ? '✗ Non conforme' : item.statut}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          ) : (
            <div className="text-center py-10 text-muted-foreground">
              <ClipboardList className="w-10 h-10 mx-auto mb-3 opacity-30" />
              <p className="text-sm font-medium">Checklist non disponible</p>
              <p className="text-xs mt-1">Les données de checklist n'ont pas été archivées avec cette surveillance.</p>
            </div>
          )}
        </div>
      )}
    </FormShell>
  </>);
}

// ============================================================
// SOUS-ONGLET: ÉCARTS & PAC
// ============================================================
function EcartsTab({ focus, searchTerm, selectedYear, selectedAerodrome }: { focus?: RegistreFocus | null } & RegistreTabFilters = {}) {
  const ecarts = useAppStore((s) => s.ecarts);
  const aerodromes = useAppStore((s) => s.aerodromes);
  const [selectedEcart, setSelectedEcart] = useState<any | null>(null);
  const [focusTraite, setFocusTraite] = useState<string | null>(null);

  useEffect(() => {
    if (!focus || focus.sourceType !== 'ecart' || focusTraite === focus.sourceId) return;
    const ecart = (ecarts || []).find((e: any) => e.id === focus.sourceId);
    if (!ecart) return;
    setSelectedEcart({ ...ecart, aerodrome: aerodromes.find(a => a.id === ecart.aerodrome_id) });
    setFocusTraite(focus.sourceId);
  }, [focus, focusTraite, ecarts, aerodromes]);

  const closedEcarts = useMemo(() => {
    return (ecarts || []).filter((e: any) => {
      if (e.statut !== 'cloture') return false
      const aero = aerodromes.find(a => a.id === e.aerodrome_id)
      const dateRef = e.cloture_le || e.updated_at || e.created_at
      return correspondAnnee(dateRef, selectedYear)
        && correspondAerodrome(e.aerodrome_id, selectedAerodrome)
        && correspondRechercheRegistre(
          searchTerm,
          e.reference, e.libelle, e.ref_reglementaire, e.domaine,
          e.evaluation_pac?.decision, aero?.code_oaci, aero?.nom,
        )
    });
  }, [ecarts, aerodromes, searchTerm, selectedYear, selectedAerodrome]);

  const groupedData = useMemo(() => {
    const byYear: Record<string, any[]> = {};
    closedEcarts.forEach(ecart => {
      const year = ecart.cloture_le?.slice(0, 4) || new Date(ecart.updated_at).getFullYear().toString();
      if (!byYear[year]) byYear[year] = [];
      const aerodrome = aerodromes.find(a => a.id === ecart.aerodrome_id);
      byYear[year].push({ ...ecart, aerodrome });
    });
    return Object.entries(byYear).sort((a, b) => parseInt(b[0]) - parseInt(a[0]));
  }, [closedEcarts, aerodromes]);

  const getNiveauBadge = (niveau: string) => {
    switch(niveau) {
      case 'critique': return 'badge danger';
      case 'eleve': return 'badge warning';
      case 'moyen': return 'badge teal';
      default: return 'badge neutral';
    }
  };

  const getDecisionBadge = (decision: string) => {
    return decision === 'refuse' ? 'badge danger' : 'badge success';
  };

  return (<>
    <AccordionGroup spacing="md">
      {groupedData.map(([year, ecartsList]) => {
        const aerodromeGroups: Record<string, any[]> = {};
        ecartsList.forEach(ecart => {
          const key = ecart.aerodrome?.id || 'inconnu';
          if (!aerodromeGroups[key]) aerodromeGroups[key] = [];
          aerodromeGroups[key].push(ecart);
        });

        return (
          <AccordionSection
            key={year}
            icon={<Calendar className="w-5 h-5 text-white" />}
            title={`Année ${year}`}
            badges={<span className="badge outline">{ecartsList.length} écart(s)</span>}
          >
            <div className="space-y-4">
              {Object.entries(aerodromeGroups).map(([aerodromeId, aerodromeEcarts]) => {
                const aerodrome = aerodromes.find(a => a.id === aerodromeId);

                return (
                  <Subsection
                    key={aerodromeId}                    title={`${aerodrome?.nom} (${aerodrome?.code_oaci})`}
                    badges={<span className="badge outline">{aerodromeEcarts.length}</span>}
                  >
                    <DataTable
                      data={aerodromeEcarts}
                      columns={[
                        { key: 'reference', header: 'Référence', render: (e: any) => <span className="font-mono text-xs">{e.reference}</span> },
                        { key: 'niveau', header: 'Niveau / Maturité', render: (e: any) => <EcartNiveauBadge ecart={e} /> },
                        { key: 'libelle', header: 'Libellé', render: (e: any) => <span className="max-w-md truncate">{e.libelle}</span> },
                        { key: 'cloture', header: 'Clôture', render: (e: any) => <span className="text-small">{e.cloture_le?.slice(0, 10) || '-'}</span> },
                        { key: 'decision', header: 'Décision PAC', render: (e: any) => e.evaluation_pac?.decision ? (
                          <span className={getDecisionBadge(e.evaluation_pac.decision)}>
                            {e.evaluation_pac.decision === 'accepte' ? 'Accepté' : e.evaluation_pac.decision === 'reserve' ? 'Accepté avec rés.' : 'Refusé'}
                          </span>
                        ) : <span className="text-muted-foreground">—</span> },
                        { key: 'actions', header: 'Actions', headerClassName: 'text-right', className: 'text-right', render: (e: any) => (
                          <button className="action-button hover:scale-105 transition-all duration-200" aria-label="Voir timeline" title="Voir timeline" onClick={() => setSelectedEcart({ ...e, aerodrome })}>
                            <History className="w-4 h-4" />
                          </button>
                        )},
                      ]}
                      keyExtractor={(e: any) => e.id}
                      emptyState={{ icon: AlertTriangle, title: 'Aucun écart', description: 'Aucun écart clôturé pour cet aérodrome' }}
                      headerClassName="bg-brand-soft/40"
                    />
                  </Subsection>
                );
              })}
            </div>
          </AccordionSection>
        );
      })}

      {groupedData.length === 0 && (
        <Card className="py-8 text-center text-muted-foreground">
          <AlertTriangle className="w-12 h-12 mx-auto mb-4 opacity-30" />
          <p>Aucun écart clôturé</p>
        </Card>
      )}
    </AccordionGroup>

    {/* Modal timeline PAC écart */}
    <FormShell
      open={!!selectedEcart}
      onClose={() => setSelectedEcart(null)}
      title={selectedEcart ? `Timeline PAC — ${selectedEcart.reference}` : ''}
      icon={History}
      size="3xl"
      footer={<button className="btn btn-secondary" onClick={() => setSelectedEcart(null)}>Fermer</button>}
    >
      {selectedEcart && (
        <div id="registre-detail-ecart" className="space-y-5">
          {/* Résumé écart */}
          <div className="grid grid-cols-2 gap-3">
            <div className="p-3 bg-brand-soft rounded-xl col-span-2">
              <p className="text-xs text-muted-foreground mb-1">Libellé</p>
              <p className="font-semibold text-sm">{selectedEcart.libelle}</p>
            </div>
            <div className="p-3 bg-brand-soft rounded-xl">
              <p className="text-xs text-muted-foreground mb-1">Référence réglementaire</p>
              <p className="font-medium text-sm">{selectedEcart.ref_reglementaire || '—'}</p>
            </div>
            <div className="p-3 bg-brand-soft rounded-xl">
              <p className="text-xs text-muted-foreground mb-1">
                {selectedEcart.domaine === 'SGS' ? 'Maturité SGS' : 'Niveau de risque'}
              </p>
              <EcartNiveauBadge ecart={selectedEcart} />
            </div>
          </div>

          {/* PAC soumis */}
          {selectedEcart.pac && (
            <div>
              <h4 className="font-semibold text-sm mb-3 flex items-center gap-2 text-brand">
                <FileText className="w-4 h-4" />Plan d'Actions Correctives (PAC)
              </h4>
              <div className="space-y-2">
                {selectedEcart.pac.actions?.map((action: any, i: number) => (
                  <div key={i} className="p-3 border border-border rounded-lg bg-background">
                    <p className="text-sm font-medium">{action.description}</p>
                    <div className="flex items-center gap-4 mt-2 text-xs text-muted-foreground">
                      <span className="flex items-center gap-1"><User className="w-3 h-3" />{action.responsable}</span>
                      <span className="flex items-center gap-1"><Calendar className="w-3 h-3" />{action.date_prevue}</span>
                    </div>
                    {action.livrables?.length > 0 && (
                      <div className="mt-1 flex flex-wrap gap-1">
                        {action.livrables.map((l: string, li: number) => (
                          <span key={li} className="badge outline text-[11px]">{l}</span>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
              <p className="text-xs text-muted-foreground mt-2">
                Soumis par {selectedEcart.pac.soumis_par} le {selectedEcart.pac.soumis_le?.slice(0, 10)}
              </p>
            </div>
          )}

          {/* Évaluation PAC */}
          {selectedEcart.evaluation_pac?.decision && (
            <div className="border-l-4 border-l-brand p-4 bg-brand-soft rounded-r-xl">
              <h4 className="font-semibold text-sm mb-3 flex items-center gap-2">
                <CheckCircle className="w-4 h-4 text-brand" />Évaluation du PAC
              </h4>
              <div className="grid grid-cols-2 gap-2 text-sm mb-3">
                <span>Note globale : <strong>{selectedEcart.evaluation_pac.note_globale}/4</strong></span>
                <span>Décision : <span className={selectedEcart.evaluation_pac.decision === 'refuse' ? 'badge danger' : 'badge success'}>{selectedEcart.evaluation_pac.decision === 'accepte' ? 'Accepté' : selectedEcart.evaluation_pac.decision === 'reserve' ? 'Accepté avec rés.' : 'Refusé'}</span></span>
              </div>
              {selectedEcart.evaluation_pac.commentaire_refus && (
                <p className="text-sm text-muted-foreground">{selectedEcart.evaluation_pac.commentaire_refus}</p>
              )}
              <p className="text-xs text-muted-foreground mt-2">
                Évalué par {nomActeur(selectedEcart.evaluation_pac.evalue_par, useAppStore.getState().utilisateurs || [])} le {selectedEcart.evaluation_pac.evalue_le?.slice(0, 10)}
              </p>
            </div>
          )}

          {/* Clôture */}
          {selectedEcart.cloture_le && (
            <div className="flex items-center gap-2 text-sm">
              <CheckCircle className="w-4 h-4 text-success" />
              <span className="text-muted-foreground">Clôturé le</span>
              <strong>{selectedEcart.cloture_le.slice(0, 10)}</strong>
            </div>
          )}
          <TimelineSection steps={construireTimelineEcart(selectedEcart)} />
          <FichiersSection fichiers={extraireFichiersEcart(selectedEcart)} />
          <div className="flex justify-end"><ExportPDFButton onExport={() => exporterRegistreEcartPDF(selectedEcart, construireTimelineEcart(selectedEcart), extraireFichiersEcart(selectedEcart))} /></div>
        </div>
      )}
    </FormShell>
  </>);
}

// ============================================================
// SOUS-ONGLET: ÉVÉNEMENTS
// ============================================================
function EvenementsTab({ searchTerm, selectedYear, selectedAerodrome }: RegistreTabFilters = {}) {
  const evenements = useAppStore((s) => s.evenements);
  const aerodromes = useAppStore((s) => s.aerodromes);
  const [selectedEvent, setSelectedEvent] = useState<any | null>(null);

  const closedEvenements = useMemo(() => {
    return (evenements || []).filter((e: any) => {
      if (e.statut !== 'cloture') return false
      const aero = aerodromes.find(a => a.id === e.aerodrome_id)
      const dateRef = e.date || e.created_at
      return correspondAnnee(dateRef, selectedYear)
        && correspondAerodrome(e.aerodrome_id, selectedAerodrome)
        && correspondRechercheRegistre(
          searchTerm,
          e.reference, e.type, e.gravite, e.description,
          e.localisation, e.actions_immediates, aero?.code_oaci, aero?.nom,
        )
    });
  }, [evenements, aerodromes, searchTerm, selectedYear, selectedAerodrome]);

  const groupedData = useMemo(() => {
    const byYear: Record<string, any[]> = {};
    closedEvenements.forEach(event => {
      const year = event.date?.slice(0, 4) || new Date(event.created_at).getFullYear().toString();
      if (!byYear[year]) byYear[year] = [];
      const aerodrome = aerodromes.find(a => a.id === event.aerodrome_id);
      byYear[year].push({ ...event, aerodrome });
    });
    return Object.entries(byYear).sort((a, b) => parseInt(b[0]) - parseInt(a[0]));
  }, [closedEvenements, aerodromes]);

  return (<>
    <AccordionGroup spacing="md">
      {groupedData.map(([year, events]) => {
        const aerodromeGroups: Record<string, any[]> = {};
        events.forEach(event => {
          const key = event.aerodrome?.id || 'inconnu';
          if (!aerodromeGroups[key]) aerodromeGroups[key] = [];
          aerodromeGroups[key].push(event);
        });

        return (
          <AccordionSection
            key={year}
            icon={<Calendar className="w-5 h-5 text-white" />}
            title={`Année ${year}`}
            badges={<span className="badge outline">{events.length} événement(s)</span>}
          >
            <div className="space-y-4">
              {Object.entries(aerodromeGroups).map(([aerodromeId, aerodromeEvents]) => {
                const aerodrome = aerodromes.find(a => a.id === aerodromeId);

                return (
                  <Subsection
                    key={aerodromeId}                    title={`${aerodrome?.nom} (${aerodrome?.code_oaci})`}
                    badges={<span className="badge outline">{aerodromeEvents.length}</span>}
                  >
                    <DataTable
                      data={aerodromeEvents}
                      columns={[
                        { key: 'reference', header: 'Référence', render: (ev: any) => <span className="font-mono text-xs">{ev.reference}</span> },
                        { key: 'date', header: 'Date', render: (ev: any) => <span className="text-small">{ev.date || '-'}</span> },
                        { key: 'type', header: 'Type', render: (ev: any) => ev.type },
                        { key: 'gravite', header: 'Gravité', render: (ev: any) => <span className={getGraviteBadgeClass(ev.gravite)}>{getGraviteRisqueLabel(ev.gravite)}</span> },
                        { key: 'statut', header: 'Statut', render: () => <span className="badge success">Clôturé</span> },
                        { key: 'actions', header: 'Actions', headerClassName: 'text-right', className: 'text-right', render: (ev: any) => (
                          <button className="action-button hover:scale-105 transition-all duration-200" aria-label="Voir rapport" title="Voir rapport" onClick={() => setSelectedEvent({ ...ev, aerodrome })}>
                            <FileText className="w-4 h-4" />
                          </button>
                        )},
                      ]}
                      keyExtractor={(ev: any) => ev.id}
                      emptyState={{ icon: AlertCircle, title: 'Aucun événement', description: 'Aucun événement clôturé pour cet aérodrome' }}
                      headerClassName="bg-brand-soft/40"
                    />
                  </Subsection>
                );
              })}
            </div>
          </AccordionSection>
        );
      })}

      {groupedData.length === 0 && (
        <Card className="py-8 text-center text-muted-foreground">
          <AlertCircle className="w-12 h-12 mx-auto mb-4 opacity-30" />
          <p>Aucun événement clôturé</p>
        </Card>
      )}
    </AccordionGroup>

    {/* Modal détails événement */}
    <FormShell
      open={!!selectedEvent}
      onClose={() => setSelectedEvent(null)}
      title={selectedEvent ? `Événement — ${selectedEvent.reference}` : ''}
      icon={AlertCircle}
      size="3xl"
      footer={<button className="btn btn-secondary" onClick={() => setSelectedEvent(null)}>Fermer</button>}
    >
      {selectedEvent && (
        <div id="registre-detail-evenement" className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className={getGraviteBadgeClass(selectedEvent.gravite)}>{getGraviteRisqueLabel(selectedEvent.gravite)}</span>
            <span className="badge success">Clôturé</span>
            <span className="text-sm text-muted-foreground flex items-center gap-1">
              <MapPin className="w-3.5 h-3.5" />{selectedEvent.aerodrome?.nom || selectedEvent.aerodrome_id}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="p-3 bg-brand-soft rounded-xl">
              <p className="text-xs text-muted-foreground mb-1">Date / Heure</p>
              <p className="font-semibold text-sm">{selectedEvent.date} {selectedEvent.heure ? `à ${selectedEvent.heure}` : ''}</p>
            </div>
            <div className="p-3 bg-brand-soft rounded-xl">
              <p className="text-xs text-muted-foreground mb-1">Type</p>
              <p className="font-semibold text-sm">{selectedEvent.type}</p>
            </div>
            {selectedEvent.localisation && (
              <div className="p-3 bg-brand-soft rounded-xl col-span-2">
                <p className="text-xs text-muted-foreground mb-1">Localisation</p>
                <p className="font-semibold text-sm">{selectedEvent.localisation}</p>
              </div>
            )}
          </div>
          <div className="p-3 bg-muted/30 rounded-xl">
            <p className="text-xs text-muted-foreground mb-2">Description</p>
            <p className="text-sm">{selectedEvent.description}</p>
          </div>
          {selectedEvent.actions_immediates && (
            <div className="p-3 bg-warning/10 border border-warning/20 rounded-xl">
              <p className="text-xs text-muted-foreground mb-2 font-semibold flex items-center gap-1">
                <AlertTriangle className="w-3.5 h-3.5 text-warning" />Actions immédiates
              </p>
              <p className="text-sm">{selectedEvent.actions_immediates}</p>
            </div>
          )}
          {selectedEvent.aeronef && (
            <div className="p-3 bg-brand-soft rounded-xl">
              <p className="text-xs text-muted-foreground mb-2">Aéronef impliqué</p>
              <div className="grid grid-cols-3 gap-2 text-sm">
                <span><strong>Immat. :</strong> {selectedEvent.aeronef.immatriculation}</span>
                <span><strong>Type :</strong> {selectedEvent.aeronef.type}</span>
                <span><strong>Exploitant :</strong> {selectedEvent.aeronef.exploitant}</span>
              </div>
            </div>
          )}
          {selectedEvent.rapport_final_url && (
            <div className="flex justify-end">
              <a href={selectedEvent.rapport_final_url} target="_blank" rel="noreferrer" download>
                <button className="btn btn-primary gap-2">
                  <Download className="w-4 h-4" />Rapport final
                </button>
              </a>
            </div>
          )}
          <TimelineSection steps={construireTimelineEvenement(selectedEvent)} />
          <FichiersSection fichiers={extraireFichiersEvenement(selectedEvent)} />
          <div className="flex justify-end"><ExportPDFButton onExport={() => exporterRegistreEvenementPDF(selectedEvent, construireTimelineEvenement(selectedEvent), extraireFichiersEvenement(selectedEvent))} /></div>
        </div>
      )}
    </FormShell>
  </>);
}

// ============================================================
// SOUS-ONGLET: FORMATIONS
// ============================================================
function FormationsTab({ searchTerm, selectedYear, selectedAerodrome }: RegistreTabFilters = {}) {
  const formations = useAppStore((s) => s.formations);
  const utilisateurs = useAppStore((s) => s.utilisateurs);
  const [selectedFormation, setSelectedFormation] = useState<any | null>(null);

  const completedFormations = useMemo(() => {
    return (formations || []).filter((f: any) => {
      if (f.statut !== 'terminee') return false
      const dateRef = f.date || f.created_at
      // Les formations sont rattachées aux inspecteurs, pas à un aérodrome :
      // le filtre aérodrome ne s'y applique pas.
      return correspondAnnee(dateRef, selectedYear)
        && correspondRechercheRegistre(
          searchTerm,
          f.titre, f.type, f.formateur, f.lieu, f.objectifs, f.id,
        )
    });
  }, [formations, searchTerm, selectedYear, selectedAerodrome]);

  const groupedData = useMemo(() => {
    const byYear: Record<string, any[]> = {};
    completedFormations.forEach(formation => {
      const year = formation.date?.slice(0, 4) || new Date(formation.created_at).getFullYear().toString();
      if (!byYear[year]) byYear[year] = [];
      byYear[year].push(formation);
    });
    return Object.entries(byYear).sort((a, b) => parseInt(b[0]) - parseInt(a[0]));
  }, [completedFormations]);

  const getInspectorName = (participantIds: string[]) => {
    if (!participantIds || participantIds.length === 0) return 'Inconnu';
    const inspector = utilisateurs?.find(u => u.id === participantIds[0]);
    return inspector ? `${inspector.prenom} ${inspector.nom}` : 'Inconnu';
  };

  const getDocumentsCount = (documents: any[]) => {
    if (!documents) return 0;
    return documents.length;
  };

  const getNoteMoyenne = (evaluation: Record<string, number> | undefined) => {
    if (!evaluation || Object.keys(evaluation).length === 0) return null;
    const values = Object.values(evaluation);
    const sum = values.reduce((acc, v) => acc + v, 0);
    return (sum / values.length).toFixed(1);
  };

  return (<>
    <AccordionGroup spacing="md">
      {groupedData.map(([year, formationsList]) => {
        const inspectorGroups: Record<string, any[]> = {};
        formationsList.forEach(formation => {
          const inspectorId = formation.participants?.[0] || 'inconnu';
          if (!inspectorGroups[inspectorId]) inspectorGroups[inspectorId] = [];
          inspectorGroups[inspectorId].push(formation);
        });

        return (
          <AccordionSection
            key={year}
            icon={<Calendar className="w-5 h-5 text-white" />}
            title={`Année ${year}`}
            badges={<span className="badge outline">{formationsList.length} formation(s)</span>}
          >
            <div className="space-y-4">
              {Object.entries(inspectorGroups).map(([inspectorId, inspectorFormations]) => {
                const inspectorName = getInspectorName([inspectorId]);

                return (
                  <Subsection
                    key={inspectorId}                    title={inspectorName}
                    badges={<span className="badge outline">{inspectorFormations.length}</span>}
                  >
                    <DataTable
                      data={inspectorFormations}
                      columns={[
                        { key: 'formation', header: 'Formation', render: (f: any) => <span className="font-medium">{f.titre}</span> },
                        { key: 'date', header: 'Date', render: (f: any) => <span className="text-small">{f.date ? new Date(f.date).toLocaleDateString('fr-FR') : '-'}</span> },
                        { key: 'duree', header: 'Durée', render: (f: any) => `${f.duree_heures}h` },
                        { key: 'note', header: 'Note', render: (f: any) => getNoteMoyenne(f.evaluation) ? `${getNoteMoyenne(f.evaluation)}/5` : '-' },
                        { key: 'documents', header: 'Documents', render: (f: any) => `${getDocumentsCount(f.documents)} fichier(s)` },
                        { key: 'actions', header: 'Actions', headerClassName: 'text-right', className: 'text-right', render: (f: any) => (
                          <button className="action-button hover:scale-105 transition-all duration-200" aria-label="Voir attestation" title="Voir attestation" onClick={() => setSelectedFormation(f)}>
                            <FileText className="w-4 h-4" />
                          </button>
                        )},
                      ]}
                      keyExtractor={(f: any) => f.id}
                      emptyState={{ icon: GraduationCap, title: 'Aucune formation', description: 'Aucune formation dans cette catégorie' }}
                      headerClassName="bg-brand-soft/40"
                    />
                  </Subsection>
                );
              })}
            </div>
          </AccordionSection>
        );
      })}

      {groupedData.length === 0 && (
        <Card className="py-8 text-center text-muted-foreground">
          <GraduationCap className="w-12 h-12 mx-auto mb-4 opacity-30" />
          <p>Aucune formation terminée</p>
        </Card>
      )}
    </AccordionGroup>

    {/* Modal formation */}
    <FormShell
      open={!!selectedFormation}
      onClose={() => setSelectedFormation(null)}
      title={selectedFormation ? selectedFormation.titre : ''}
      icon={GraduationCap}
      size="3xl"
      footer={<button className="btn btn-secondary" onClick={() => setSelectedFormation(null)}>Fermer</button>}
    >
      {selectedFormation && (
        <div id="registre-detail-formation" className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="p-3 bg-brand-soft rounded-xl">
              <p className="text-xs text-muted-foreground mb-1">Type</p>
              <p className="font-semibold text-sm capitalize">{selectedFormation.type}</p>
            </div>
            <div className="p-3 bg-brand-soft rounded-xl">
              <p className="text-xs text-muted-foreground mb-1">Date</p>
              <p className="font-semibold text-sm">
                {selectedFormation.date ? new Date(selectedFormation.date).toLocaleDateString('fr-FR') : '—'}
              </p>
            </div>
            <div className="p-3 bg-brand-soft rounded-xl">
              <p className="text-xs text-muted-foreground mb-1">Durée</p>
              <p className="font-semibold text-sm">{selectedFormation.duree_heures}h</p>
            </div>
            <div className="p-3 bg-brand-soft rounded-xl">
              <p className="text-xs text-muted-foreground mb-1">Lieu</p>
              <p className="font-semibold text-sm">{selectedFormation.lieu || '—'}</p>
            </div>
            <div className="p-3 bg-brand-soft rounded-xl col-span-2">
              <p className="text-xs text-muted-foreground mb-1">Formateur</p>
              <p className="font-semibold text-sm">{selectedFormation.formateur || '—'}</p>
            </div>
          </div>
          {selectedFormation.objectifs && (
            <div className="p-3 bg-muted/30 rounded-xl">
              <p className="text-xs text-muted-foreground mb-1">Objectifs</p>
              <p className="text-sm">{selectedFormation.objectifs}</p>
            </div>
          )}
          {selectedFormation.evaluation && Object.keys(selectedFormation.evaluation).length > 0 && (
            <div>
              <p className="text-sm font-semibold mb-2">Évaluations</p>
              <div className="grid grid-cols-2 gap-2">
                {Object.entries(selectedFormation.evaluation).map(([k, v]: [string, any]) => (
                  <div key={k} className="flex items-center justify-between p-2 bg-brand-soft rounded-lg text-sm">
                    <span className="text-muted-foreground capitalize">{k}</span>
                    <span className="font-bold text-brand">{v}/5</span>
                  </div>
                ))}
              </div>
            </div>
          )}
          {selectedFormation.documents && selectedFormation.documents.length > 0 && (
            <div>
              <p className="text-sm font-semibold mb-2 flex items-center gap-2">
                <FileText className="w-4 h-4 text-brand" />Documents / Attestations
              </p>
              <div className="space-y-2">
                {selectedFormation.documents.map((doc: any, i: number) => (
                  <div key={i} className="flex items-center justify-between p-3 bg-brand-soft rounded-xl">
                    <span className="text-sm flex items-center gap-2">
                      <FileText className="w-3.5 h-3.5 text-brand" />{doc.nom}
                    </span>
                    <a href={doc.url} target="_blank" rel="noreferrer" download>
                      <button className="btn btn-sm btn-primary gap-1.5 px-3 py-1.5">
                        <Download className="w-3.5 h-3.5" />Télécharger
                      </button>
                    </a>
                  </div>
                ))}
              </div>
            </div>
          )}
          {(!selectedFormation.documents || selectedFormation.documents.length === 0) && (
            <div className="text-center py-6 text-muted-foreground">
              <FileText className="w-8 h-8 mx-auto mb-2 opacity-30" />
              <p className="text-sm">Aucun document joint à cette formation</p>
            </div>
          )}
          <TimelineSection steps={construireTimelineFormation(selectedFormation)} />
          <div className="flex justify-end"><ExportPDFButton onExport={() => exporterRegistreFormationPDF(selectedFormation, construireTimelineFormation(selectedFormation))} /></div>
        </div>
      )}
    </FormShell>
  </>);
}

// ============================================================
// SOUS-ONGLET: DOCUMENTS
// ============================================================
function DocumentsTab({ viewMode, searchTerm, selectedYear, selectedAerodrome, onViewDetails, filterType }: {
  viewMode: ViewMode;
  searchTerm: string;
  selectedYear: string;
  selectedAerodrome?: string;
  onViewDetails: (entry: RegistreEntry) => void;
  filterType?: string;
}) {
  const registreEntries = useAppStore((s) => s.registreEntries);

  const documentEntries = useMemo(() => {
    let entries = (registreEntries || []).filter(e => e.type === (filterType || 'document'));

    if (searchTerm) {
      const term = searchTerm.toLowerCase();
      entries = entries.filter(e =>
        e.titre.toLowerCase().includes(term) ||
        e.description.toLowerCase().includes(term) ||
        e.reference.toLowerCase().includes(term)
      );
    }

    if (selectedYear !== 'all') {
      entries = entries.filter(e => e.date_entree.startsWith(selectedYear));
    }

    if (selectedAerodrome && selectedAerodrome !== 'all') {
      entries = entries.filter(e => e.aerodrome_id === selectedAerodrome);
    }

    return entries;
  }, [registreEntries, searchTerm, selectedYear, selectedAerodrome]);

  const groupedData = useMemo(() => {
    const byYear: Record<string, any[]> = {};
    documentEntries.forEach(entry => {
      const year = entry.date_entree.slice(0, 4);
      if (!byYear[year]) byYear[year] = [];
      byYear[year].push(entry);
    });
    return Object.entries(byYear).sort((a, b) => parseInt(b[0]) - parseInt(a[0]));
  }, [documentEntries]);

  const getDocumentType = (entry: RegistreEntry): string => {
    const titre = entry.titre.toLowerCase();
    if (titre.includes('décret') || titre.includes('decret')) return 'Décrets';
    if (titre.includes('note')) return 'Notes de service';
    if (titre.includes('lettre')) return 'Lettres officielles';
    if (titre.includes('circulaire')) return 'Circulaires';
    if (titre.includes('rapport')) return 'Rapports';
    return 'Autres documents';
  };

  const getDocumentTypeIcon = (type: string) => {
    switch(type) {
      case 'Décrets': return <FileCheck className="w-4 h-4" />;
      case 'Notes de service': return <FileText className="w-4 h-4" />;
      case 'Lettres officielles': return <Mail className="w-4 h-4" />;
      default: return <FileText className="w-4 h-4" />;
    }
  };

  const renderGridView = () => (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
      {documentEntries.map(entry => {
        const typeInfo = ENTRY_TYPE_LABELS[entry.type] || ENTRY_TYPE_LABELS.document;
        return (
          <Card
            key={entry.id}
            className="cursor-pointer transition-all duration-300"
            interactive
            heading={
              <div className="flex items-center justify-between w-full">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-xl bg-brand-soft flex items-center justify-center">
                    <FileText className="w-4 h-4 text-brand" />
                  </div>
                  <span>{entry.reference}</span>
                </div>
                <span className={typeInfo.badgeClass}>{typeInfo.label}</span>
              </div>
            }
            onClick={() => onViewDetails(entry)}
          >
            <h4 className="heading-4 font-semibold mb-2 line-clamp-2">{entry.titre}</h4>
            <p className="text-small text-muted line-clamp-3">{entry.description}</p>
            <div className="flex items-center gap-2 mt-3 text-xs text-muted-foreground">
              <Calendar className="w-3 h-3 text-brand" />
              {new Date(entry.date_entree).toLocaleDateString('fr-FR')}
            </div>
            {entry.fichiers && entry.fichiers.length > 0 && (
              <div className="mt-2 flex items-center gap-1 text-xs text-brand">
                <FileText className="w-3 h-3" />
                {entry.fichiers.length} fichier(s)
              </div>
            )}
            <div className="flex justify-between items-center mt-4 pt-3 border-t border-border">
              <span className="text-small text-brand hover:underline cursor-pointer">
                Voir détails
              </span>
              <button className="action-button hover:scale-105 transition-all duration-200" onClick={(e) => { e.stopPropagation(); onViewDetails(entry); }}>
                <Eye className="w-4 h-4" />
              </button>
            </div>
          </Card>
        );
      })}
    </div>
  );

  const renderListView = () => (
    <AccordionGroup spacing="md">
      {groupedData.map(([year, entries]) => {
        const typeGroups: Record<string, any[]> = {};
        entries.forEach(entry => {
          const docType = getDocumentType(entry);
          if (!typeGroups[docType]) typeGroups[docType] = [];
          typeGroups[docType].push(entry);
        });

        return (
          <AccordionSection
            key={year}
            icon={<Calendar className="w-5 h-5 text-white" />}
            title={`Année ${year}`}
            badges={<span className="badge outline">{entries.length} document(s)</span>}
          >
            <div className="space-y-4">
              {Object.entries(typeGroups).map(([docType, typeEntries]) => {
                return (
                  <Subsection
                    key={docType}                    title={docType}
                    badges={<span className="badge outline">{typeEntries.length}</span>}
                  >
                    <DataTable
                      data={typeEntries}
                      columns={[
                        { key: 'reference', header: 'Référence', render: (entry: RegistreEntry) => <span className="text-xs">{entry.reference}</span> },
                        { key: 'titre', header: 'Titre', render: (entry: RegistreEntry) => <span className="text-foreground">{entry.titre}</span> },
                        { key: 'date', header: 'Date', render: (entry: RegistreEntry) => <span className="text-small">{new Date(entry.date_entree).toLocaleDateString('fr-FR')}</span> },
                        { key: 'fichiers', header: 'Fichiers', render: (entry: RegistreEntry) => entry.fichiers && entry.fichiers.length > 0 ? (
                          <span className="flex items-center gap-1 text-xs text-brand">
                            <FileText className="w-3 h-3" />
                            {entry.fichiers.length}
                          </span>
                        ) : null },
                        { key: 'actions', header: 'Actions', headerClassName: 'text-right', className: 'text-right', render: (entry: RegistreEntry) => (
                          <button className="action-button hover:scale-105 transition-all duration-200" onClick={() => onViewDetails(entry)}>
                            <Eye className="w-4 h-4" />
                          </button>
                        )},
                      ]}
                      keyExtractor={(entry: RegistreEntry) => entry.id}
                      emptyState={{ icon: FileText, title: 'Aucun document', description: 'Aucun document dans cette catégorie' }}
                      headerClassName="bg-brand-soft/40"
                    />
                  </Subsection>
                );
              })}
            </div>
          </AccordionSection>
        );
      })}

      {groupedData.length === 0 && (
        <Card className="py-8 text-center text-muted-foreground">
          <FileText className="w-12 h-12 mx-auto mb-4 opacity-30" />
          <p>Aucun document trouvé</p>
        </Card>
      )}
    </AccordionGroup>
  );

  return viewMode === 'liste' ? renderListView() : renderGridView();
}

// ============================================================
// COMPOSANT PRINCIPAL
// ============================================================
export default function RegistreModule({ userRole: userRoleProp, user: userProp }: RegistreModuleProps) {
  const registreEntries = useAppStore((s) => s.registreEntries);
  const addRegistreEntry = useAppStore((s) => s.addRegistreEntry);
  const addNotification = useAppStore((s) => s.addNotification);
  const storeUser = useAppStore((s) => s.user);
  const user = storeUser ?? userProp;
  const userRole = userRoleProp ?? userProp?.role ?? storeUser?.role ?? 'inspector';
  const isManager = canManageRole(userRole);
  const regulationAnalyses = useAppStore((s) => s.regulationAnalyses);
  const formationSuggestions = useAppStore((s) => s.formationSuggestions);

  const pendingRegistreSource = useAppStore((s) => s.pendingRegistreSource);
  const setPendingRegistreSource = useAppStore((s) => s.setPendingRegistreSource);
  const certifications = useAppStore((s) => s.certifications);
  const homologations = useAppStore((s) => s.homologations);
  const toutesSurveillances = useAppStore((s) => s.surveillances);
  const tousEcarts = useAppStore((s) => s.ecarts);
  const tousEvenements = useAppStore((s) => s.evenements);
  const toutesFormations = useAppStore((s) => s.formations);
  const [activeTab, setActiveTab] = useState<TabType>('dashboard');
  const [viewMode, setViewMode] = useState<ViewMode>('liste');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedYear, setSelectedYear] = useState<string>('all');
  const [selectedAerodrome, setSelectedAerodrome] = useState<string>('all');
  const [showFormModal, setShowFormModal] = useState(false);
  const [formSourceData, setFormSourceData] = useState<any>(null);

  // Navigation depuis PhaseDocsModal
  useEffect(() => {
    if (!pendingRegistreSource) return
    const { type, id, aerodrome_id } = pendingRegistreSource
    setActiveTab('cert-homo')
    const source = type === 'certification'
      ? certifications?.find(c => c.id === id)
      : homologations?.find(h => h.id === id)
    if (source) {
      setFormSourceData({ ...source, source_type: type })
      setShowFormModal(true)
    }
    setPendingRegistreSource(null)
  }, [pendingRegistreSource, certifications, homologations, setPendingRegistreSource])

  const [focusRegistre, setFocusRegistre] = useState<RegistreFocus | null>(null);
  useEffect(() => {
    const focus = consommerFocusRegistre();
    if (focus) {
      setFocusRegistre(focus);
      setActiveTab('surv-ecarts');
    }
  }, []);

  const [selectedEntry, setSelectedEntry] = useState<RegistreEntry | null>(null);
  const [showDetailModal, setShowDetailModal] = useState(false);
  const [iaCommand, setIaCommand] = useState('');
  const [iaResponse, setIaResponse] = useState<string | null>(null);
  const [isIaProcessing, setIsIaProcessing] = useState(false);
  const [trainingNeeds, setTrainingNeeds] = useState<TrainingNeedsAnalysisResult | null>(null);
  const [isAnalyzingNeeds, setIsAnalyzingNeeds] = useState(false);
  const [showTrainingNeeds, setShowTrainingNeeds] = useState(false);
  const aerodromes = useAppStore((s) => s.aerodromes);

  const availableYears = useMemo(() => {
    const years = new Set<string>();
    const ajouter = (valeur: unknown) => {
      const annee = String(valeur || '').slice(0, 4)
      if (/^\d{4}$/.test(annee)) years.add(annee)
    }
    ;(registreEntries || []).forEach(entry => ajouter(entry.date_entree))
    ;(toutesSurveillances || []).forEach((s: any) => { ajouter(s.date_debut); ajouter(s.transmitted_at); ajouter(s.created_at) })
    ;(tousEcarts || []).forEach((e: any) => { ajouter(e.cloture_le); ajouter(e.updated_at); ajouter(e.created_at) })
    ;(tousEvenements || []).forEach((e: any) => { ajouter(e.date); ajouter(e.created_at) })
    ;(toutesFormations || []).forEach((f: any) => { ajouter(f.date); ajouter(f.created_at) })
    return Array.from(years).sort((a, b) => parseInt(b) - parseInt(a));
  }, [registreEntries, toutesSurveillances, tousEcarts, tousEvenements, toutesFormations]);

  const filtresRegistreActifs = Boolean(searchTerm.trim()) || selectedYear !== 'all' || selectedAerodrome !== 'all';
  const reinitialiserFiltresRegistre = () => {
    setSearchTerm('');
    setSelectedYear('all');
    setSelectedAerodrome('all');
  };

  const handleExportCSVRegistre = () => {
    const entrees = (registreEntries || []).filter(entry => {
      if (!correspondAnnee(entry.date_entree, selectedYear)) return false
      if (!correspondAerodrome(entry.aerodrome_id, selectedAerodrome)) return false
      const aero = aerodromes?.find(a => a.id === entry.aerodrome_id)
      return correspondRechercheRegistre(
        searchTerm, entry.reference, entry.titre, entry.description,
        aero?.code_oaci, aero?.nom, entry.type,
      )
    })
    telechargerCSV(
      `registre_officiel_${new Date().toISOString().slice(0, 10)}`,
      ['Référence', 'Type', 'Titre', 'Description', 'Date entrée', 'Aérodrome', 'Statut', 'Auto-généré'],
      entrees.map(entry => {
        const aero = aerodromes?.find(a => a.id === entry.aerodrome_id)
        return [
          entry.reference,
          ENTRY_TYPE_LABELS[entry.type]?.label || entry.type,
          entry.titre,
          entry.description || '',
          entry.date_entree ? new Date(entry.date_entree).toLocaleDateString('fr-FR') : '',
          aero ? `${aero.code_oaci || ''} ${aero.nom}`.trim() : '',
          entry.statut,
          entry.auto_generated ? 'Oui' : 'Non',
        ]
      }),
    )
    addNotification({
      user_id: user?.id || '',
      type: 'success',
      title: 'Export réussi',
      message: `${entrees.length} entrée(s) exportée(s) en CSV`,
      canal: 'in_app',
    })
  };

  const pendingRegulationAlerts = useMemo(() => {
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
    return (regulationAnalyses || []).filter(a =>
      new Date(a.date_analyse) > thirtyDaysAgo && a.impact !== 'aucun'
    );
  }, [regulationAnalyses]);

  const activeFormationSuggestions = useMemo(() => {
    return (formationSuggestions || []).filter(s => s.status === 'suggested');
  }, [formationSuggestions]);

  const stats = useMemo(() => ({
    total: registreEntries?.length || 0,
    certifications: registreEntries?.filter(e => e.type === 'certification').length || 0,
    homologations: registreEntries?.filter(e => e.type === 'homologation').length || 0,
    surveillances: registreEntries?.filter(e => e.type === 'surveillance').length || 0,
    ecarts: registreEntries?.filter(e => e.type === 'ecart').length || 0,
    evenements: registreEntries?.filter(e => e.type === 'evenement').length || 0,
    formations: registreEntries?.filter(e => e.type === 'formation').length || 0,
    documents: registreEntries?.filter(e => e.type === 'document').length || 0,
    dossiers: registreEntries?.filter(e => e.type === 'dossier').length || 0,
  }), [registreEntries]);

  const handleIACommand = async (commande?: string) => {
    const texte = (commande ?? iaCommand).trim();
    if (!texte) return;
    setIsIaProcessing(true);
    setIaResponse(null);
    try {
      const result = await registreAgent.executeCommand(texte);
      if (result.success) {
        setIaResponse(result.message);
        addNotification({
          user_id: user?.id || '',
          type: 'success',
          title: 'AERORISQ — Explication du registre',
          message: result.message.slice(0, 280),
          canal: 'in_app',
        });
      } else {
        setIaResponse(`❌ ${result.message}`);
      }
    } catch (error) {
      setIaResponse(`❌ Erreur: ${error instanceof Error ? error.message : 'Commande non reconnue'}`);
    } finally {
      setIsIaProcessing(false);
      setIaCommand('');
    }
  };

  const suggestionsIA = [
    { label: 'Processus d’archivage', prompt: 'Explique-moi en détail et de façon approfondie le processus d’archivage au registre officiel.' },
    { label: 'Processus de surveillance', prompt: 'Explique-moi en détail et de façon approfondie le processus de surveillance, des écarts, des PAC et des exemptions.' },
    { label: 'Entrées archivées', prompt: 'Explique-moi en détail et de façon approfondie ce que contient le registre officiel et comment lire les entrées archivées.' },
    { label: 'Synthèse approfondie', prompt: 'Fais une analyse approfondie et détaillée du registre officiel à partir des données réelles.' },
  ];

  const handleTrainingNeedsAnalysis = async () => {
    setIsAnalyzingNeeds(true);
    try {
      const result = await registreAgent.analyzeTrainingNeeds({});
      setTrainingNeeds(result);
      setShowTrainingNeeds(true);
      addNotification({
        user_id: user?.id || '',
        type: 'success',
        title: 'Analyse des besoins en formation',
        message: result.synthese,
        canal: 'in_app',
      });
    } catch (error) {
      addNotification({
        user_id: user?.id || '',
        type: 'danger',
        title: 'Erreur AERORISQ',
        message: error instanceof Error ? error.message : 'Analyse impossible',
        canal: 'in_app',
      });
    } finally {
      setIsAnalyzingNeeds(false);
    }
  };

  const handleManualAdd = async (formData: any) => {
    if (!isManager) return;
    try {
      const newEntry: RegistreEntry = {
        id: `reg-${Date.now()}-${Math.random().toString(36).substring(2, 8)}`,
        type: 'document',
        reference: formData.reference,
        titre: formData.titre,
        description: formData.description,
        date_entree: formData.date_entree,
        aerodrome_id: formData.aerodrome_id || undefined,
        fichiers: formData.fichiers || [],
        timeline: [],
        statut: 'valide',
        auto_generated: false,
        source_id: undefined,
        source_type: undefined,
        created_at: new Date().toISOString(),
        created_by: user?.id || 'unknown',
      };

      addRegistreEntry(newEntry);
      setShowFormModal(false);
      addNotification({
        user_id: user?.id || '',
        type: 'success',
        title: 'Document ajouté',
        message: `${formData.titre} a été ajouté au registre`,
        canal: 'in_app',
      });
    } catch (error) {
      addNotification({
        user_id: user?.id || '',
        type: 'danger',
        title: 'Erreur',
        message: "Impossible d'ajouter l'entrée",
        canal: 'in_app',
      });
    }
  };

  const renderTabContent = () => {
    switch (activeTab) {
      case 'dashboard':
        return <DashboardTab />;
      case 'cert-homo':
        return (
          <div className="space-y-8">
            <CertificationsTab
              onEdit={(entry) => { setFormSourceData(entry); setShowFormModal(true); }}
              userRole={userRole}
              searchTerm={searchTerm}
              selectedYear={selectedYear}
              selectedAerodrome={selectedAerodrome}
            />
            <HomologationsTab
              onEdit={(entry) => { setFormSourceData(entry); setShowFormModal(true); }}
              userRole={userRole}
              searchTerm={searchTerm}
              selectedYear={selectedYear}
              selectedAerodrome={selectedAerodrome}
            />
          </div>
        );
      case 'surv-ecarts':
        return (
          <div className="space-y-8">
            <SurveillancesTab focus={focusRegistre} searchTerm={searchTerm} selectedYear={selectedYear} selectedAerodrome={selectedAerodrome} />
            <EcartsTab focus={focusRegistre} searchTerm={searchTerm} selectedYear={selectedYear} selectedAerodrome={selectedAerodrome} />
          </div>
        );
      case 'evenements-formations':
        return (
          <div className="space-y-8">
            <EvenementsTab searchTerm={searchTerm} selectedYear={selectedYear} selectedAerodrome={selectedAerodrome} />
            <FormationsTab searchTerm={searchTerm} selectedYear={selectedYear} selectedAerodrome={selectedAerodrome} />
          </div>
        );
      case 'documents-dossiers':
        return (
          <div className="space-y-8">
            <DocumentsTab
              viewMode={viewMode}
              searchTerm={searchTerm}
              selectedYear={selectedYear}
              selectedAerodrome={selectedAerodrome}
              onViewDetails={(entry) => { setSelectedEntry(entry); setShowDetailModal(true); }}
            />
            <DocumentsTab
              viewMode={viewMode}
              searchTerm={searchTerm}
              selectedYear={selectedYear}
              selectedAerodrome={selectedAerodrome}
              onViewDetails={(entry) => { setSelectedEntry(entry); setShowDetailModal(true); }}
              filterType="dossier"
            />
          </div>
        );
      default:
        return null;
    }
  };

  const showFilters = activeTab !== 'dashboard';
  const showYearFilter = activeTab !== 'dashboard';
  const showAerodromeFilter = ['cert-homo', 'surv-ecarts', 'evenements-formations', 'documents-dossiers'].includes(activeTab);

  return (
    <div className="space-y-6 animate-fade-up" data-role={userRole} data-module="registre">

      {/* En-tête */}
      <ModuleHeader
        icon={<Archive className="h-6 w-6" />}
        title="Registre officiel"
        description="Traçabilité des certifications, homologations, surveillances et documents"
        actions={isManager ? <button onClick={() => setShowFormModal(true)} className="btn btn-primary gap-2">
          <Plus className="w-4 h-4" />
          Ajouter un document
        </button> : undefined}
      />

      {/* Intelligence réglementaire */}
      {(pendingRegulationAlerts.length > 0 || activeFormationSuggestions.length > 0) && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <AerorisqMark className="w-5 h-5 text-brand" />
              <h3 className="font-semibold text-foreground">Intelligence réglementaire</h3>
              <span className="badge danger animate-pulse">Nouveau</span>
            </div>
            <button
              onClick={handleTrainingNeedsAnalysis}
              disabled={isAnalyzingNeeds}
              className="btn btn-secondary btn-sm gap-2"
            >
              {isAnalyzingNeeds ? <Loader2 className="w-4 h-4 animate-spin" /> : <GraduationCap className="w-4 h-4" />}
              Analyser les besoins
            </button>
          </div>

          {pendingRegulationAlerts.length > 0 && (
            <Card variant="level" levelColor="danger" className="border-danger" icon={<AlertCircle className="w-4 h-4 text-danger" />} title="Évolutions réglementaires" badge={<span className="badge danger">{pendingRegulationAlerts.length}</span>}>
                {pendingRegulationAlerts.map(alert => (
                  <div key={alert.id} className={`border-l-4 ${alert.impact === 'majeur' ? 'border-danger' : 'border-warning'} p-3 bg-gray-50 rounded-r-lg`}>
                    <div className="flex justify-between items-start flex-wrap gap-2">
                      <div>
                        <span className="font-medium text-sm">{alert.documentTitre}</span>
                        <p className="text-xs text-muted-foreground mt-0.5">Version: {alert.version}</p>
                      </div>
                      <span className={`badge ${alert.impact === 'majeur' ? 'danger' : 'warning'} text-[11px]`}>
                        {alert.impact === 'majeur' ? 'Impact majeur' : 'Impact modéré'}
                      </span>
                    </div>
                    <p className="text-sm mt-2">{alert.impact_description}</p>
                    <div className="flex items-center gap-3 mt-2 text-xs text-muted-foreground">
                      <span className="flex items-center gap-1"><Calendar className="w-3 h-3" />Délai: {alert.delai_mise_conformite} jours</span>
                      <button className="text-brand hover:underline">Voir le document</button>
                    </div>
                  </div>
                ))}
            </Card>
          )}

          {activeFormationSuggestions.length > 0 && (
            <Card variant="level" levelColor="primary" className="border-brand" icon={<GraduationCap className="w-4 h-4 text-brand" />} title="Formations recommandées" badge={<span className="badge primary">{activeFormationSuggestions.length}</span>}>
                {activeFormationSuggestions.slice(0, 3).map(suggestion => (
                  <div key={suggestion.id} className="flex items-center justify-between p-2 border-b border-border last:border-0">
                    <div>
                      <span className="text-sm font-medium">{suggestion.titre}</span>
                      <p className="text-xs text-muted-foreground">{suggestion.description}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className={`badge ${suggestion.priorite === 'haute' ? 'danger' : 'neutral'} text-[11px]`}>
                        {suggestion.priorite}
                      </span>
                      <button className="btn btn-xs btn-primary">S'inscrire</button>
                    </div>
                  </div>
                ))}
            </Card>
          )}
        </div>
      )}

      {/* Assistant IA — explications détaillées sur les processus, la surveillance et l'archivage */}
      <Card className="border-brand/20 bg-brand-soft/30" icon={<AerorisqMark className="w-4 h-4 text-brand" aria-hidden="true" />} title="Assistant Registre — explications IA">
        <details>
          <summary className="cursor-pointer text-sm font-medium text-brand">
            Ouvrir l’assistant Registre — explications IA
          </summary>
          <div className="mt-3">
        <p className="text-xs text-foreground/80 mb-3">
          L’IA s’appuie sur les données réelles du registre (entrées, statuts, chronologies, pièces) pour expliquer en profondeur les processus, la surveillance et l’archivage.
        </p>
        <div className="flex flex-wrap gap-2 mb-3" role="group" aria-label="Sujets d'explication IA">
          {suggestionsIA.map(s => (
            <button
              key={s.label}
              type="button"
              disabled={isIaProcessing}
              onClick={() => { setIaCommand(s.prompt); void handleIACommand(s.prompt); }}
              className="btn btn-secondary btn-sm disabled:opacity-50"
            >
              {s.label}
            </button>
          ))}
        </div>
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            aria-label="Poser une question ou demander une explication sur le registre"
            type="text"
            value={iaCommand}
            onChange={(e) => setIaCommand(e.target.value)}
            placeholder="Ex: explique-moi le processus d’archivage, la surveillance, une entrée archivée…"
            className={`flex-1 form-input text-sm ${focusClass}`}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void handleIACommand(); } }}
            aria-busy={isIaProcessing}
          />
          <button
            type="button"
            onClick={() => { void handleIACommand(); }}
            disabled={isIaProcessing || !iaCommand.trim()}
            className="btn btn-primary gap-2"
          >
            {isIaProcessing ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Send className="w-4 h-4" aria-hidden="true" />}
            {isIaProcessing ? 'Analyse…' : 'Exécuter'}
          </button>
        </div>
        {iaResponse && (
          <div role="status" aria-live="polite" className="mt-3 p-3 bg-card rounded-lg border border-border">
            <div className="flex items-start gap-2">
              <Sparkles className="w-4 h-4 text-brand mt-0.5 flex-shrink-0" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <FormattedIA text={iaResponse} />
              </div>
            </div>
          </div>
        )}
          </div>
        </details>
      </Card>

      {/* Barre d'outils - UNE SEULE LIGNE */}
      {showFilters && (
        <Card className="border-brand/20 bg-brand-soft/30" icon={<Filter className="w-4 h-4 text-brand" />} title="Filtres & recherche">
          <div className="flex flex-wrap items-center gap-3">
            {/* Recherche globale de l'onglet courant */}
            <div className="flex-1 min-w-[240px] relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <input aria-label="Rechercher dans le registre (référence, titre, description, aérodrome…)"
                type="text"
                placeholder="Rechercher (référence, titre, description, aérodrome…)"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className={`w-full h-10 pl-9 pr-3 rounded-xl border border-border bg-background text-foreground text-sm ${focusClass}`}
              />
            </div>

            {/* Filtre année */}
            {showYearFilter && (
              <select
                aria-label="Filtrer par année"
                value={selectedYear}
                onChange={(e) => setSelectedYear(e.target.value)}
                className={`h-10 px-3 pr-8 rounded-xl border border-border bg-background text-foreground text-sm cursor-pointer appearance-none ${focusClass}`}
                style={selectStyle}
              >
                <option value="all">Toutes années</option>
                {availableYears.map(year => <option key={year} value={year}>{year}</option>)}
              </select>
            )}

            {/* Filtre aérodrome */}
            {showAerodromeFilter && (
              <select
                aria-label="Filtrer par aérodrome"
                value={selectedAerodrome}
                onChange={(e) => setSelectedAerodrome(e.target.value)}
                className={`h-10 px-3 pr-8 rounded-xl border border-border bg-background text-foreground text-sm cursor-pointer appearance-none ${focusClass}`}
                style={selectStyle}
              >
                <option value="all">Tous aérodromes</option>
                {aerodromes?.map(a => <option key={a.id} value={a.id}>{a.code_oaci} - {a.nom}</option>)}
              </select>
            )}

            {/* Vue liste/grille */}
            {activeTab === 'documents-dossiers' && (
              <div className="view-toggle">
                <button className={viewMode === 'liste' ? 'active' : ''} onClick={() => setViewMode('liste')} aria-label="Vue liste" title="Vue liste">
                  <List className="w-4 h-4" />
                </button>
                <button className={viewMode === 'grille' ? 'active' : ''} onClick={() => setViewMode('grille')} aria-label="Vue grille" title="Vue grille">
                  <Grid3x3 className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* Réinitialiser les filtres */}
            {filtresRegistreActifs && (
              <button type="button" onClick={reinitialiserFiltresRegistre} className="btn btn-secondary btn-sm gap-1.5 h-10">
                <X className="w-4 h-4" aria-hidden="true" />
                Réinitialiser
              </button>
            )}

            {/* Export CSV */}
            <button
              type="button"
              onClick={handleExportCSVRegistre}
              className="action-button hover:scale-105 transition-all duration-200"
              aria-label="Exporter le registre en CSV"
              title="Exporter le registre en CSV"
            >
              <Download className="w-4 h-4" />
            </button>
          </div>
          <p role="status" aria-live="polite" className="mt-2 text-xs text-muted-foreground">
            {filtresRegistreActifs
              ? `Filtres actifs appliqués à cet onglet${selectedYear !== 'all' ? ` — année ${selectedYear}` : ''}${selectedAerodrome !== 'all' ? ` — aérodrome filtré` : ''}${searchTerm.trim() ? ` — recherche « ${searchTerm.trim()} »` : ''}.`
              : 'Aucun filtre actif — toutes les années et tous les aérodromes sont affichés.'}
          </p>
        </Card>
      )}

      {/* Sous-onglets */}
      <div className="tabs-container border-b border-border" role="tablist" aria-label="Sections du registre officiel">
        <div className="tabs flex gap-1 flex-wrap">
          {TAB_CONFIG.map(tab => {
            const Icon = tab.icon;
            let count = 0;
            switch (tab.id) {
              case 'dashboard':             count = stats.total;               break;
              case 'cert-homo':             count = stats.certifications + stats.homologations; break;
              case 'surv-ecarts':           count = stats.surveillances + stats.ecarts; break;
              case 'evenements-formations': count = stats.evenements + stats.formations; break;
              case 'documents-dossiers':    count = stats.documents + stats.dossiers; break;
            }
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`tab px-4 py-2 font-medium transition-all whitespace-nowrap flex items-center gap-2 ${
                  activeTab === tab.id
                    ? 'active border-b-2 border-brand text-brand'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <Icon className="w-4 h-4 flex-shrink-0" aria-hidden="true" />
                {tab.label}
                {count > 0 && (
                  <span className={`text-xs px-1.5 py-0.5 rounded-full ${
                    activeTab === tab.id
                      ? 'bg-brand/15 text-brand'
                      : 'bg-muted text-muted-foreground'
                  }`}>
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Contenu */}
      {renderTabContent()}

      {/* Modal d'ajout/modification */}
      <FormShell
        open={showFormModal}
        onClose={() => { setShowFormModal(false); }}
        title={formSourceData?.id && formSourceData?.metadata ? 'Modifier l\'entrée au registre' : 'Nouvelle entrée au registre'}
        icon={Archive}
        size="4xl"
        dataRole={userRole}
      >
        <RegistreForm
          mode={formSourceData?.id && formSourceData?.metadata ? 'modification' : 'creation'}
          registreId={formSourceData?.id && formSourceData?.metadata ? formSourceData.id : undefined}
          aerodromeId={formSourceData?.aerodrome_id}
          typeRegistre={formSourceData ? (formSourceData.source_type === 'certification' || formSourceData.statut_global === 'certifie' ? 'certifications' : 'homologations') : undefined}
          sourceData={formSourceData}
          onSuccess={() => { setShowFormModal(false); setFormSourceData(null); setPendingRegistreSource(null); }}
          onCancel={() => { setShowFormModal(false); setFormSourceData(null); setPendingRegistreSource(null); }}
          userRole={userRole}
        />
      </FormShell>

      {/* Modal de détails */}
      <FormShell
        open={showDetailModal && !!selectedEntry}
        onClose={() => setShowDetailModal(false)}
        title={selectedEntry ? `Détail - ${selectedEntry.titre}` : 'Détail'}
        icon={History}
        size="3xl"
        dataRole={userRole}
        footer={
          <button className="btn btn-secondary" onClick={() => setShowDetailModal(false)}>Fermer</button>
        }
      >
        {selectedEntry && (
          <div className="space-y-5">
            <div className="flex items-center justify-between flex-wrap gap-3">
              <div className="flex items-center gap-2">
                <span className="code-oaci-badge">{selectedEntry.reference}</span>
                <span className={ENTRY_TYPE_LABELS[selectedEntry.type]?.badgeClass || 'badge neutral'}>
                  {ENTRY_TYPE_LABELS[selectedEntry.type]?.label || selectedEntry.type}
                </span>
              </div>
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Calendar className="w-4 h-4 text-brand" />
                {new Date(selectedEntry.date_entree).toLocaleDateString('fr-FR')}
              </div>
            </div>

            <div>
              <h3 className="text-lg font-semibold text-foreground">{selectedEntry.titre}</h3>
              <p className="text-sm text-muted-foreground mt-1">{selectedEntry.description}</p>
            </div>

            {selectedEntry.timeline && selectedEntry.timeline.length > 0 && (
              <div>
                <h4 className="font-semibold text-sm mb-3 flex items-center gap-2">
                  <History className="w-4 h-4 text-brand" />
                  Chronologie
                </h4>
                <div className="timeline">
                  {selectedEntry.timeline.map((step, idx) => (
                    <div key={step.id} className="timeline-item">
                      <div className={`timeline-dot ${idx === selectedEntry.timeline!.length - 1 ? 'timeline-dot-success' : 'timeline-dot-primary'}`} />
                      <div className="timeline-content">
                        <div className="flex items-center justify-between flex-wrap gap-2">
                          <span className="font-medium text-sm">{step.etape}</span>
                          <span className="text-xs text-muted-foreground">
                            {new Date(step.date).toLocaleDateString('fr-FR')}
                          </span>
                        </div>
                        <p className="text-xs text-muted-foreground mt-1">
                          Par: {nomActeur(step.acteur, useAppStore.getState().utilisateurs || [])} ({step.acteur_role})
                        </p>
                        {step.details && <p className="text-sm mt-1">{step.details}</p>}
                        {step.fichiers && step.fichiers.length > 0 && (
                          <div className="flex gap-2 mt-2">
                            {step.fichiers.map((f, i) => (
                              <button key={i} onClick={() => window.open(f.url, '_blank')} className="text-xs text-brand hover:underline">
                                📎 {f.nom}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {selectedEntry.fichiers && selectedEntry.fichiers.length > 0 && (
              <div>
                <h4 className="font-semibold text-sm mb-2 flex items-center gap-2 text-foreground">
                  <FileText className="w-4 h-4 text-brand" />
                  Documents joints
                </h4>
                <div className="space-y-2">
                  {selectedEntry.fichiers.map((f, idx) => (
                    <div key={idx} className="flex items-center justify-between p-2 bg-brand-soft rounded-lg">
                      <div className="flex items-center gap-2">
                        <FileText className="w-4 h-4 text-brand" />
                        <span className="text-sm text-foreground">{f.nom}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => window.open(f.url, '_blank')}
                        className="action-button hover:scale-105 transition-all duration-200"
                        aria-label={`Télécharger ${f.nom}`}
                        title={`Télécharger ${f.nom}`}
                      >
                        <Download className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
            <EntryIAExplanation entry={selectedEntry} />
          </div>
        )}
      </FormShell>
    </div>
  );
}
