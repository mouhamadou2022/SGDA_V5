'use client';

import { useMemo } from 'react';
import { ModuleHeader } from '@/components/layout/ModuleHeader';
import {
  Users,
  Plane,
  AlertCircle,
  Eye,
  Key,
  FileSearch,
  BarChart3,
  CheckCircle2,
  Shield,
  TrendingUp,
  Gauge,
  Sparkles,
  Compass,
} from 'lucide-react';
import { useAppStore } from '@/lib/store';
import { FileTraitement } from './FileTraitement';
import { fileTraitementAdmin, alertesTriage, avecAlertes } from '@/lib/triage';

export default function AdminDashboardModule({ user: _user }: { user: any }) {
  const user = useAppStore(s => s.user);
  const utilisateurs = useAppStore(s => s.utilisateurs);
  const aerodromes = useAppStore(s => s.aerodromes);
  const ecarts = useAppStore(s => s.ecarts);
  const surveillances = useAppStore(s => s.surveillances);
  const evenements = useAppStore(s => s.evenements);
  const messages = useAppStore(s => s.messages);
  const profilsRisque = useAppStore(s => s.profilsRisque);
  const recalibrationAlerts = useAppStore(s => s.recalibrationAlerts);
  const codesAcces = useAppStore(s => s.codesAcces);
  const setActiveModule = useAppStore(s => s.setActiveModule);
  const envoyerMessage = useAppStore(s => s.envoyerMessage);
  const addNotification = useAppStore(s => s.addNotification);
  // Relance automatique : l'admin orchestre (message + notification à
  // l'inspecteur concerné) — il n'évalue jamais lui-même.
  const handleRelancer = (item: { relance?: { destinataireId: string; objet: string; corps: string } }) => {
    const relance = item.relance;
    if (!relance) return;
    if (!relance.destinataireId) {
      addNotification({
        user_id: user?.id || '', type: 'warning', title: 'Relance impossible',
        message: 'Aucun inspecteur référent sur ce dossier — désignez-le dans le module écarts.',
        canal: 'in_app',
      });
      return;
    }
    const nomAdmin = `${user?.prenom || ''} ${user?.nom || ''}`.trim() || 'Administration SGDA';
    // Le message interne notifie l'inspecteur (in-app + email si activé ;
    // SMS uniquement s'il l'a explicitement demandé) et pointe vers Messagerie.
    envoyerMessage({
      canal: 'interne',
      from_id: user?.id || 'admin',
      from_nom: nomAdmin,
      from_role: user?.role || 'admin',
      to_id: relance.destinataireId,
      subject: relance.objet,
      body: relance.corps,
    }, { canalNotification: 'email_sms', module: 'messagerie' });
    addNotification({
      user_id: user?.id || '', type: 'info', title: 'Rappel envoyé',
      message: `${relance.objet} — envoyé à l'inspecteur.`,
      canal: 'in_app',
      data: { module: 'messagerie' },
    });
  };

  // File de traitement dérivée (lib/triage.ts) : éléments unitaires + alertes
  // agrégées fusionnés dans UNE seule carte (remplace l'AlertCard séparée).
  const fileTraitement = useMemo(() => {
    const nomsAerodromes: Record<string, string> = {};
    for (const a of aerodromes || []) {
      if (a.id) nomsAerodromes[a.id] = a.code_oaci || a.nom || a.id;
    }
    const entrees = {
      evenements, ecarts, surveillances, messages, nomsAerodromes,
      profils: Object.values(profilsRisque || {}),
      mlRecalEnAttente: (recalibrationAlerts || []).filter(a => !a.traitee).length,
      utilisateurs,
    };
    return avecAlertes(
      fileTraitementAdmin(entrees, user?.id || ''),
      alertesTriage(entrees, 'admin', { userId: user?.id || '' }),
    );
  }, [evenements, ecarts, surveillances, messages, aerodromes, profilsRisque, recalibrationAlerts, utilisateurs, user]);

  const stats = useMemo(() => {
    const totalUsers = utilisateurs?.length || 0;
    const activeUsers = utilisateurs?.filter(u => u.statut !== 'inactif' && u.statut !== 'suspendu').length || 0;
    const totalAerodromes = (aerodromes || []).filter(a => !a.deleted_at).length;
    const ecartsOuverts = ecarts?.filter(e =>
      ['ouvert', 'pac_attendu', 'pac_soumis', 'en_retard'].includes(e.statut)
    ).length || 0;
    const ecartsCritiques = ecarts?.filter(e =>
      e.niveau_risque === 'critique' && e.statut !== 'cloture'
    ).length || 0;
    const surveillancesCeMois = surveillances?.filter(s => {
      const date = new Date(s.date_debut);
      const now = new Date();
      return date.getMonth() === now.getMonth() && date.getFullYear() === now.getFullYear();
    }).length || 0;
    const codesActifs = codesAcces?.filter(c => c.statut === 'actif').length || 0;

    return { totalUsers, activeUsers, totalAerodromes, ecartsOuverts, ecartsCritiques, surveillancesCeMois, codesActifs };
  }, [utilisateurs, aerodromes, ecarts, surveillances, codesAcces]);

  return (
    <div className="space-y-6 animate-fade-in" data-module="admin-dashboard">

      {/* Header */}
      <ModuleHeader
        icon={<Compass className="w-5 h-5" />}
        title="Tableau de bord"
        description={`Vue administrateur — ${stats.totalAerodromes} aérodromes, ${stats.totalUsers} utilisateurs, ${stats.ecartsOuverts} écarts ouverts`}
      />

      {/* ==================== À TRAITER (file + alertes fusionnées, non masquable) ==================== */}
      <FileTraitement
        titre="À traiter"
        sousTitre="Ce qui attend une action admin — par urgence"
        items={fileTraitement.items}
        compteurs={fileTraitement.compteurs}
        onOuvrir={(module) => setActiveModule?.(module)}
        onRelancer={handleRelancer}
        labelsCompteurs={{ aValider: 'En attente inspecteurs' }}
      />

      {/* ==================== KPIs ==================== */}
      <div className="kpi-grid">
        {([
          { value: stats.totalUsers, label: 'Utilisateurs', sub: `${stats.activeUsers} actifs`, icon: Users, delay: '0.05s', module: 'utilisateurs', tone: 'neutral' },
          { value: stats.totalAerodromes, label: 'Aérodromes', sub: 'actifs', icon: Plane, delay: '0.1s', module: 'aerodromes', tone: 'neutral' },
          { value: stats.ecartsOuverts, label: 'Écarts ouverts', sub: stats.ecartsCritiques > 0 ? `${stats.ecartsCritiques} critiques` : '', icon: AlertCircle, delay: '0.15s', module: 'plans-actions', tone: stats.ecartsCritiques > 0 ? 'danger' : 'neutral' },
          { value: stats.surveillancesCeMois, label: 'Surveillances', sub: 'ce mois', icon: Eye, delay: '0.2s', module: 'surveillance', tone: 'neutral' },
          { value: stats.codesActifs, label: 'Codes actifs', sub: '', icon: Key, delay: '0.25s', module: 'codes', tone: 'neutral' },
        ] as const).map((kpi, i) => (
          <div key={i}
            role="button"
            tabIndex={0}
            aria-label={`Ouvrir ${kpi.label}`}
            className="kpi-card cursor-pointer animate-fade-up"
            style={{ animationDelay: kpi.delay }}
            onClick={() => setActiveModule(kpi.module)}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setActiveModule(kpi.module) } }}
          >
            <div className="kpi-icon"><kpi.icon className="h-5 w-5" /></div>
            <div className="kpi-content">
              <div className="kpi-label">{kpi.label}</div>
              <div className="kpi-value">{kpi.value}</div>
              {kpi.sub && (
                <div className={`text-xs mt-1 flex items-center gap-1 ${kpi.tone === 'danger' ? 'text-danger' : 'text-muted-foreground'}`}>
                  {kpi.sub}
                </div>
              )}
            </div>
          </div>
        ))}
      </div>

      {/* ==================== ACTIONS RAPIDES ==================== */}
      <div className="animate-fade-up" style={{ animationDelay: '0.27s' }}>
        <h3 className="text-sm font-semibold text-foreground/60 mb-3 tracking-wide">Modules</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
          {([
            { id: 'utilisateurs', label: 'Gérer les utilisateurs', desc: 'Comptes et permissions', icon: Users },
            { id: 'codes', label: "Codes d'accès", desc: 'Génération et révocation', icon: Key },
            { id: 'audit', label: "Journal d'audit", desc: 'Traçabilité des actions', icon: FileSearch },
            { id: 'planning', label: 'Planning général', desc: "Vue d'ensemble", icon: BarChart3 },
            { id: 'certification', label: 'Certifications', desc: 'Suivi des dossiers', icon: CheckCircle2 },
            { id: 'homologation', label: 'Homologations', desc: 'Gestion des phases', icon: Shield },
            { id: 'formation', label: 'Formation', desc: 'Planification', icon: TrendingUp },
            { id: 'charge', label: 'Charge de travail', desc: 'Répartition des missions', icon: Gauge },
          ] as const).map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                className="quick-action flex items-center gap-3 p-4 text-left group"
                onClick={() => setActiveModule(item.id)}
              >
                <div className="p-2 rounded-lg bg-brand-soft group-hover:scale-110 transition-transform shrink-0">
                  <Icon className="h-5 w-5 text-brand" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-medium leading-tight">{item.label}</div>
                  <div className="text-xs text-muted-foreground truncate">{item.desc}</div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Les clés API & intégrations sont gérées dans Paramètres (onglet dédié). */}

      {/* Footer AERORISQ */}
      <div className="flex items-center justify-center gap-2 text-[11px] text-muted-foreground/40 pt-4">
        <Sparkles className="w-3 h-3" />
        <span>SGDA · AERORISQ</span>
        <span className="w-1 h-1 rounded-full bg-muted-foreground/20" />
        <span className="text-brand/40">Administrateur</span>
      </div>
    </div>
  );
}
