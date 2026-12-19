// components/modules/surveillance/ChefDashboard.tsx
// Tableau de bord du chef d'équipe pour suivre les délégations en temps réel.
// Objectif : répondre en un coup d'œil à « qui fait quoi, où ça bloque, qui
// relancer ». Aucune logique métier ici : lecture du store + notifications.
'use client';
import { formatDateCourte } from '@/lib/utils';

import React, { useState, useMemo, useEffect } from 'react';
import {
  Users, CheckCircle2, AlertTriangle, ChevronDown, Wifi, WifiOff,
  UserCheck, FileText, RefreshCw, Shield, ClipboardCheck, FileCheck2,
  Send, Clock, Bell, TrendingUp, CircleDot,
} from 'lucide-react'
import { Card } from '@/components/ui/card';
import { useAppStore, Delegation } from '@/lib/store';

// ─── Types ─────────────────────────────────────────────────────────────────────

export interface ChefDashboardProps {
  surveillanceId: string;
  /** Appelé quand tous les domaines ont été transmis → ouvre modal rapport */
  onToutRecu?: () => void;
  onRefresh?: () => void;
  refreshInterval?: number;
}

// ─── Helpers ───────────────────────────────────────────────────────────────────

const STATUT_ORDER: Record<string, number> = {
  bloque:            -1,
  assigne:            0,
  en_cours:           1,
  checklist_en_cours: 1,
  checklist_signee:   2,
  ecarts_en_cours:    3,
  ecarts_signes:      4,
  transmis_chef:      5,
  termine:            5,
};

/** Libellé explicite : le chef voit l'étape ET l'action attendue. */
const STATUT_LABEL: Record<string, string> = {
  bloque:            'Bloqué',
  assigne:           'Assigné — checklist à démarrer',
  en_cours:          'Checklist en cours',
  checklist_en_cours:'Checklist en cours',
  checklist_signee:  'Checklist signée — écarts à rédiger',
  ecarts_en_cours:   'Écarts en cours',
  ecarts_signes:     'Écarts signés — à transmettre',
  transmis_chef:     'Transmis au chef',
  termine:           'Terminé',
};

const STATUT_BADGE: Record<string, string> = {
  bloque:            'badge danger animate-pulse',
  assigne:           'badge neutral',
  en_cours:          'badge primary',
  checklist_en_cours:'badge primary',
  checklist_signee:  'badge warning',
  ecarts_en_cours:   'badge warning',
  ecarts_signes:     'badge success',
  transmis_chef:     'badge success',
  termine:           'badge success',
};

/** Une délégation non transmise sans activité depuis 4 h mérite une relance. */
const SEUIL_INACTIVITE_MS = 4 * 60 * 60 * 1000;

const isTransmis = (d: Delegation) => d.statut === 'transmis_chef' || d.statut === 'termine';
const isBloque   = (d: Delegation) => d.statut === 'bloque';
const lastActivity = (d: Delegation) => d.derniere_activite || d.derniere_sync || d.assigne_le;

function minutesDepuis(iso: string, now: number): number {
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t) || !now) return 0;
  return Math.max(0, Math.round((now - t) / 60000));
}

function formatAgo(iso: string, now: number): string {
  const min = minutesDepuis(iso, now);
  if (!now) return '—';
  if (min < 1) return "à l'instant";
  if (min < 60) return `il y a ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `il y a ${h} h`;
  const j = Math.floor(h / 24);
  return `il y a ${j} j`;
}

function estStale(d: Delegation, now: number): boolean {
  if (!now || isTransmis(d) || isBloque(d)) return false;
  return minutesDepuis(lastActivity(d), now) * 60000 > SEUIL_INACTIVITE_MS;
}

/** Progression : valeur persistée, sinon estimation par étape. */
function progressionDe(d: Delegation): number {
  if (typeof d.progression === 'number' && d.progression > 0) {
    return Math.max(0, Math.min(100, d.progression));
  }
  const order = STATUT_ORDER[d.statut] ?? 0;
  return Math.max(0, Math.min(100, Math.round((order / 5) * 100)));
}

// ─── Mini-timeline par délégation ─────────────────────────────────────────────

function TimelineStep({ threshold, order, isBloque: bloque, label }: { threshold: number; order: number; isBloque: boolean; label: string }) {
  const done   = !bloque && order >= threshold;
  const active = !bloque && order === threshold - 1;
  return (
      <div className="flex flex-col items-center">
        <div
          className={`w-5 h-5 rounded-full flex items-center justify-center border-2 text-[11px] font-bold transition-all ${
            done    ? 'bg-success border-success text-success-foreground'
            : active ? 'bg-brand border-brand text-brand-foreground animate-pulse'
            : bloque ? 'bg-danger/20 border-danger text-danger'
            : 'bg-muted/20 border-border text-muted-foreground'
          }`}
          aria-hidden="true"
        >
          {done ? <CheckCircle2 className="w-3 h-3" /> : bloque ? <AlertTriangle className="w-3 h-3" /> : active ? <CircleDot className="w-2.5 h-2.5" /> : <span className="w-1.5 h-1.5 rounded-full bg-current" />}
        </div>
        <span className="text-[11px] text-muted-foreground mt-0.5 whitespace-nowrap">{label}</span>
      </div>
    );
}

function TimelineConnector({ reached }: { reached: boolean }) {
  return <div className={`h-0.5 w-4 mb-3.5 flex-shrink-0 rounded-full ${reached ? 'bg-success' : 'bg-border'}`} />;
}

function MiniTimeline({ statut }: { statut: string }) {
  const order  = STATUT_ORDER[statut] ?? 0;
  const bloque = statut === 'bloque';

  return (
    <div className="flex items-center gap-0.5" role="group" aria-label={`Étapes de la délégation : ${STATUT_LABEL[statut] ?? statut}`}>
      <TimelineStep threshold={0} order={order} isBloque={bloque} label="Assigné"  />
      <TimelineConnector reached={!bloque && order >= 2} />
      <TimelineStep threshold={2} order={order} isBloque={bloque} label="Checklist" />
      <TimelineConnector reached={!bloque && order >= 4} />
      <TimelineStep threshold={4} order={order} isBloque={bloque} label="Écarts"   />
      <TimelineConnector reached={!bloque && order >= 5} />
      <TimelineStep threshold={5} order={order} isBloque={bloque} label="Transmis" />
    </div>
  );
}

// ─── Carte par délégation ─────────────────────────────────────────────────────

function DelegationTransmissionCard({ delegation, now, onRelancer, relance, nom }: {
  delegation: Delegation;
  now: number;
  onRelancer?: (d: Delegation) => void;
  relance?: boolean;
  /** Nom d'affichage de l'inspecteur (résolu depuis les utilisateurs). */
  nom: string;
}) {
  const transmis = isTransmis(delegation);
  const bloque   = isBloque(delegation);
  const stale    = estStale(delegation, now);
  const isSGS    = delegation.domaine === 'SGS';
  const pct      = progressionDe(delegation);
  const items    = delegation.items_count ?? delegation.items_ids.length;

  return (
    <div className={`border rounded-lg p-3 transition-all ${
      transmis ? 'border-success/40 bg-success/5'
      : bloque ? 'border-danger/40 bg-danger/5'
      : stale  ? 'border-warning/50 bg-warning/5'
      : 'border-border'
    }`}>
      {/* Header: domaine + inspecteur + statut */}
      <div className="flex items-start justify-between gap-2 mb-2 flex-wrap">
        <div className="flex items-center gap-2 min-w-0">
          <div className={`flex-shrink-0 w-8 h-8 rounded-lg flex items-center justify-center text-[11px] font-bold text-white ${
            isSGS ? 'bg-warning' : 'bg-brand'
          }`}>
            {isSGS ? <Shield className="w-4 h-4" /> : delegation.domaine.slice(0, 3)}
          </div>
          <div className="min-w-0">
            <p className="text-sm font-medium text-foreground truncate leading-tight">
              {delegation.domaine_nom ?? delegation.domaine}
            </p>
            <p className="text-[11px] text-muted-foreground leading-tight truncate">
              {nom}
              {' · '}
              {items} item{items > 1 ? 's' : ''}
            </p>
          </div>
        </div>
        <span className={`${STATUT_BADGE[delegation.statut] ?? 'badge neutral'} text-[11px] flex-shrink-0`}>
          {STATUT_LABEL[delegation.statut] ?? delegation.statut}
        </span>
      </div>

      {/* Mini-timeline */}
      <MiniTimeline statut={delegation.statut} />

      {/* Progression + dernière activité */}
      <div className="mt-2">
        <div className="flex justify-between text-[11px] mb-1">
          <span className="text-muted-foreground">Avancement</span>
          <span className="font-medium text-foreground">{pct}%</span>
        </div>
        <div
          className="progress h-1.5"
          role="progressbar"
          aria-label={`Avancement du domaine ${delegation.domaine_nom ?? delegation.domaine}`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={pct}
        >
          <div
            className={`progress-bar transition-all ${pct === 100 ? 'bg-success' : stale ? 'bg-warning' : 'bg-brand'}`}
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 mt-1.5 flex-wrap">
        <p className="text-[11px] text-muted-foreground flex items-center gap-1">
          <Clock className="w-3 h-3" />
          {formatAgo(lastActivity(delegation), now)}
          {stale && <span className="text-warning font-medium">· à relancer</span>}
        </p>

        {!transmis && !bloque && onRelancer && (
          <button
            type="button"
            onClick={() => onRelancer(delegation)}
            disabled={relance}
            className={`text-xs inline-flex items-center gap-1 px-2.5 py-1.5 min-h-7 rounded-md border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
              relance
                ? 'border-success/40 text-success bg-success/5'
                : 'border-border text-foreground hover:bg-brand-soft'
            }`}
            aria-label={`Relancer ${nom} pour le domaine ${delegation.domaine_nom ?? delegation.domaine}`}
            title="Envoyer une notification de rappel à l'inspecteur"
          >
            <Bell className="w-3 h-3" />
            {relance ? 'Relancé' : 'Relancer'}
          </button>
        )}
      </div>

      {/* Date de transmission */}
      {delegation.transmis_le && (
        <p className="text-[11px] text-success mt-1.5 flex items-center gap-1">
          <CheckCircle2 className="w-3 h-3" />
          Transmis le {formatDateCourte(delegation.transmis_le)} à{' '}
          {new Date(delegation.transmis_le).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}
        </p>
      )}

      {/* Signatures disponibles */}
      {(delegation.checklist_signe_le || delegation.ecarts_signes_le) && (
        <div className="flex flex-wrap gap-2 mt-1.5">
          {delegation.checklist_signe_le && (
            <span className="flex items-center gap-0.5 text-[11px] text-success">
              <ClipboardCheck className="w-3 h-3" />
              Checklist signée
            </span>
          )}
          {delegation.ecarts_signes_le && (
            <span className="flex items-center gap-0.5 text-[11px] text-success">
              <FileCheck2 className="w-3 h-3" />
              Écarts signés
            </span>
          )}
        </div>
      )}
    </div>
  );
}

// ─── Composant principal ────────────────────────────────────────────────────────

export function ChefDashboard({
  surveillanceId,
  onToutRecu,
  onRefresh,
  refreshInterval = 30000,
}: ChefDashboardProps) {
  const delegationsStore             = useAppStore(s => s.delegations);
  const addNotification              = useAppStore(s => s.addNotification);
  const user                         = useAppStore(s => s.user);
  const utilisateurs                 = useAppStore(s => s.utilisateurs);

  // `assigne_nom` n'a pas de colonne en base : après rechargement la
  // délégation ne porte que `assigne_a`. On résout le nom d'affichage depuis
  // les utilisateurs du store (sinon le chef voit un UUID).
  const nomParId = useMemo(
    () => new Map(utilisateurs.map(u => [u.id, `${u.prenom} ${u.nom}`.trim()])),
    [utilisateurs],
  );
  const nomDe = (d: Delegation) => d.assigne_nom ?? nomParId.get(d.assigne_a) ?? d.assigne_a;

  const [expandedSections, setExpandedSections] = useState<string[]>(['attention', 'transmissions', 'inspecteurs']);
  const [isRefreshing, setIsRefreshing]          = useState(false);
  const [now, setNow]                            = useState(0);
  const [relances, setRelances]                  = useState<string[]>([]);
  const [, setTick]                              = useState(0);

  // Live data from store (souscription directe → l'UI suit les updates de
  // délégation sans attendre le prochain tick/rechargement).
  const delegations = useMemo(
    () => delegationsStore.filter(d => d.surveillance_id === surveillanceId),
    [delegationsStore, surveillanceId],
  );

  // Horloge locale : initialisée après montage (évite tout écart SSR/client).
  useEffect(() => {
    setNow(Date.now());
    if (refreshInterval <= 0) return;
    const id = setInterval(() => {
      setNow(Date.now());
      setTick(t => t + 1);
    }, refreshInterval);
    return () => clearInterval(id);
  }, [refreshInterval]);

  // Tri actionnable : bloqués → à relancer → moins avancés → plus anciens.
  const delegationsTriees = useMemo(() => {
    const score = (d: Delegation) => {
      if (isBloque(d)) return 0;
      if (estStale(d, now)) return 1;
      return 2;
    };
    return [...delegations].sort((a, b) => {
      const s = score(a) - score(b);
      if (s !== 0) return s;
      const o = (STATUT_ORDER[a.statut] ?? 0) - (STATUT_ORDER[b.statut] ?? 0);
      if (o !== 0) return o;
      return new Date(lastActivity(a)).getTime() - new Date(lastActivity(b)).getTime();
    });
  }, [delegations, now]);

  const total     = delegations.length;
  const transmis  = delegations.filter(isTransmis).length;
  const bloques   = delegations.filter(isBloque).length;
  const stale     = delegations.filter(d => estStale(d, now)).length;
  const enCours   = total - transmis - bloques;
  const toutTransmis = total > 0 && transmis === total;
  const progressionGlobale = total > 0 ? Math.round((transmis / total) * 100) : 0;

  // Points d'attention : bloqués + sans activité.
  const attention = useMemo(
    () => delegationsTriees.filter(d => isBloque(d) || estStale(d, now)),
    [delegationsTriees, now],
  );

  // Group by inspector
  const parInspecteur = useMemo(() => {
    const map = new Map<string, { nom: string; dels: Delegation[] }>();
    delegations.forEach(d => {
      const key = d.assigne_a;
      if (!map.has(key)) map.set(key, { nom: nomDe(d), dels: [] });
      map.get(key)!.dels.push(d);
    });
    return Array.from(map.values()).sort((a, b) => {
      const relanceA = a.dels.filter(d => isBloque(d) || estStale(d, now)).length;
      const relanceB = b.dels.filter(d => isBloque(d) || estStale(d, now)).length;
      return relanceB - relanceA;
    });
  }, [delegations, now, nomParId]);

  // État vide utile : le chef sait qu'aucune délégation n'est encore posée.
  if (total === 0) {
    return (
      <Card className="border-brand/30" data-module="chef-dashboard"
        icon={<Users className="w-4 h-4 text-brand" />}
        title="Suivi des délégations"
      >
        <p className="text-sm text-muted-foreground text-center py-4">
          Aucune délégation configurée pour le moment. Utilisez la zone « Gérer les délégations » ci-dessus pour répartir les domaines de la surveillance.
        </p>
      </Card>
    );
  }

  const handleRefresh = async () => {
    setIsRefreshing(true);
    await new Promise(r => setTimeout(r, 400));
    setNow(Date.now());
    setTick(t => t + 1);
    setIsRefreshing(false);
    onRefresh?.();
  };

  const handleRelancer = (d: Delegation) => {
    const expediteur = `${user?.prenom ?? ''} ${user?.nom ?? ''}`.trim() || "Chef d'équipe";
    addNotification({
      user_id: d.assigne_a,
      type: 'warning',
      title: `Relance — ${d.domaine}`,
      message: `${expediteur} vous relance sur le domaine ${d.domaine_nom ?? d.domaine} (${STATUT_LABEL[d.statut] ?? d.statut}). Dernière activité : ${formatAgo(lastActivity(d), now)}.`,
      link: `/surveillance/${surveillanceId}`,
      canal: 'in_app',
      data: { delegation_id: d.id, domaine: d.domaine, surveillance_id: surveillanceId },
    });
    setRelances(prev => prev.includes(d.id) ? prev : [...prev, d.id]);
  };

  const toggleSection = (s: string) =>
    setExpandedSections(prev =>
      prev.includes(s) ? prev.filter(x => x !== s) : [...prev, s]
    );

  return (
    <Card className="border-brand/30" data-module="chef-dashboard"
      icon={<Users className="w-4 h-4 text-brand" />}
      title="Suivi des délégations"
      badge={<>
        <span className="badge outline text-xs">{transmis}/{total} transmis</span>
        {toutTransmis && (
          <span className="badge success text-xs inline-flex items-center gap-1">
            <CheckCircle2 className="w-3 h-3" aria-hidden="true" /> Tout reçu
          </span>
        )}
      </>}
    >
      <div className="flex items-center justify-between gap-2 mb-3">
        <p className="text-xs text-muted-foreground flex items-center gap-1.5" aria-live="polite">
          <CircleDot className="w-3 h-3" aria-hidden="true" />
          Vue chef d'équipe · mise à jour automatique
        </p>
        <button
          type="button"
          onClick={handleRefresh}
          className="action-button focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          disabled={isRefreshing}
          aria-label="Rafraîchir le suivi des délégations" title="Rafraîchir"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
        </button>
      </div>

      <div className="space-y-4">
        {/* ── KPIs ── */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2" role="group" aria-label="Résumé des délégations">
          <div className="text-center p-2 bg-success/10 rounded-lg">
            <div className="text-xl font-bold text-success">{transmis}</div>
            <div className="text-[11px] text-muted-foreground">Transmis</div>
          </div>
          <div className="text-center p-2 bg-brand-soft rounded-lg">
            <div className="text-xl font-bold text-brand">{enCours}</div>
            <div className="text-[11px] text-muted-foreground">En cours</div>
          </div>
          <div className={`text-center p-2 rounded-lg ${stale > 0 ? 'bg-warning/10' : 'bg-muted/20'}`}>
            <div className={`text-xl font-bold ${stale > 0 ? 'text-warning' : 'text-muted-foreground'}`}>{stale}</div>
            <div className="text-[11px] text-muted-foreground">À relancer</div>
          </div>
          <div className={`text-center p-2 rounded-lg ${bloques > 0 ? 'bg-danger/10' : 'bg-muted/20'}`}>
            <div className={`text-xl font-bold ${bloques > 0 ? 'text-danger' : 'text-muted-foreground'}`}>{bloques}</div>
            <div className="text-[11px] text-muted-foreground">Bloqués</div>
          </div>
        </div>

        {/* ── Barre de progression globale ── */}
        <div>
          <div className="flex justify-between text-xs mb-1">
            <span className="text-muted-foreground flex items-center gap-1">
              <TrendingUp className="w-3 h-3" />
              Avancement des transmissions
            </span>
            <span className="font-medium">{progressionGlobale}%</span>
          </div>
          <div
            className="progress h-2"
            role="progressbar"
            aria-label="Avancement global des transmissions au chef"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progressionGlobale}
          >
            <div
              className={`progress-bar transition-all ${toutTransmis ? 'bg-success' : 'bg-brand'}`}
              style={{ width: `${progressionGlobale}%` }}
            />
          </div>
        </div>

        {/* ── Section : points d'attention ── */}
        {attention.length > 0 && (
          <div className="border border-warning/40 rounded-lg overflow-hidden">
            <button
              type="button"
              className="w-full flex items-center justify-between p-3 bg-warning/10 hover:bg-warning/15 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand"
              onClick={() => toggleSection('attention')}
              aria-expanded={expandedSections.includes('attention')}
              aria-controls="chef-dashboard-attention"
            >
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-3.5 h-3.5 text-warning" />
                <span className="font-medium text-sm">Points d'attention</span>
                <span className="badge warning text-xs">{attention.length}</span>
              </div>
              <ChevronDown className={`w-4 h-4 transition-transform ${
                expandedSections.includes('attention') ? 'rotate-180' : ''
              }`} />
            </button>

            {expandedSections.includes('attention') && (
              <div id="chef-dashboard-attention" role="region" aria-label="Points d'attention" className="p-3 space-y-2">
                {attention.map(d => (
                  <div key={`att-${d.id}`} className="flex items-start justify-between gap-2 p-2 rounded-lg bg-background border border-border">
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-foreground truncate">
                        {d.domaine_nom ?? d.domaine} — {nomDe(d)}
                      </p>
                      <p className={`text-[11px] ${isBloque(d) ? 'text-danger' : 'text-warning'}`}>
                        {isBloque(d)
                          ? 'Bloqué — contacter l\'inspecteur pour débloquer'
                          : `Sans activité depuis ${formatAgo(lastActivity(d), now).replace('il y a ', '')} — relance conseillée`}
                      </p>
                    </div>
                    {!isBloque(d) && (
                      <button
                        type="button"
                        onClick={() => handleRelancer(d)}
                        disabled={relances.includes(d.id)}
                        className={`text-xs inline-flex items-center gap-1 px-2.5 py-1.5 min-h-7 rounded-md border flex-shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
                          relances.includes(d.id)
                            ? 'border-success/40 text-success bg-success/5'
                            : 'border-border text-foreground hover:bg-brand-soft'
                        }`}
                        aria-label={`Relancer ${nomDe(d)} pour le domaine ${d.domaine_nom ?? d.domaine}`}
                      >
                        <Bell className="w-3 h-3" />
                        {relances.includes(d.id) ? 'Relancé' : 'Relancer'}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ── Section : État des transmissions ── */}
        <div className="border border-border rounded-lg overflow-hidden">
          <button
            type="button"
            className="w-full flex items-center justify-between p-3 bg-muted/20 hover:bg-brand-soft transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand"
            onClick={() => toggleSection('transmissions')}
            aria-expanded={expandedSections.includes('transmissions')}
            aria-controls="chef-dashboard-transmissions"
          >
            <div className="flex items-center gap-2">
              <Send className="w-3.5 h-3.5 text-brand" />
              <span className="font-medium text-sm">État des transmissions</span>
              <span className="badge outline text-xs">
                {total} domaine{total > 1 ? 's' : ''}
              </span>
            </div>
            <ChevronDown className={`w-4 h-4 transition-transform ${
              expandedSections.includes('transmissions') ? 'rotate-180' : ''
            }`} />
          </button>

          {expandedSections.includes('transmissions') && (
            <div id="chef-dashboard-transmissions" role="region" aria-label="État des transmissions" className="p-3 grid grid-cols-1 sm:grid-cols-2 gap-2">
              {delegationsTriees.map(d => (
                <DelegationTransmissionCard
                  key={d.id}
                  delegation={d}
                  now={now}
                  onRelancer={handleRelancer}
                  relance={relances.includes(d.id)}
                  nom={nomDe(d)}
                />
              ))}
            </div>
          )}
        </div>

        {/* ── Section : Progression par inspecteur ── */}
        <div className="border border-border rounded-lg overflow-hidden">
          <button
            type="button"
            className="w-full flex items-center justify-between p-3 bg-muted/20 hover:bg-brand-soft transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand"
            onClick={() => toggleSection('inspecteurs')}
            aria-expanded={expandedSections.includes('inspecteurs')}
            aria-controls="chef-dashboard-inspecteurs"
          >
            <div className="flex items-center gap-2">
              <UserCheck className="w-3.5 h-3.5 text-brand" />
              <span className="font-medium text-sm">Progression par inspecteur</span>
              <span className="badge outline text-xs">
                {parInspecteur.length} inspecteur{parInspecteur.length > 1 ? 's' : ''}
              </span>
            </div>
            <ChevronDown className={`w-4 h-4 transition-transform ${
              expandedSections.includes('inspecteurs') ? 'rotate-180' : ''
            }`} />
          </button>

          {expandedSections.includes('inspecteurs') && (
            <div id="chef-dashboard-inspecteurs" role="region" aria-label="Progression par inspecteur" className="p-3 space-y-2">
              {parInspecteur.map(({ nom, dels }) => {
                const doneCount = dels.filter(isTransmis).length;
                const pct = dels.length > 0 ? Math.round((doneCount / dels.length) * 100) : 0;
                const relanceCount = dels.filter(d => isBloque(d) || estStale(d, now)).length;
                const syncRecente = dels.some(d => {
                  const ref = lastActivity(d);
                  return now > 0 && now - new Date(ref).getTime() < 10 * 60 * 1000;
                });
                const plusAncienne = dels.reduce((oldest, d) =>
                  new Date(lastActivity(d)).getTime() < new Date(lastActivity(oldest)).getTime() ? d : oldest
                , dels[0]);

                return (
                  <div key={nom} className="border border-border rounded-lg p-3">
                    <div className="flex items-center justify-between mb-2 gap-2 flex-wrap">
                      <div className="flex items-center gap-2 min-w-0">
                        <div className="w-7 h-7 rounded-full bg-brand text-brand-foreground flex items-center justify-center text-xs font-bold flex-shrink-0">
                          {nom.charAt(0).toUpperCase()}
                        </div>
                        <span className="font-medium text-sm truncate">{nom}</span>
                        {syncRecente ? (
                          <span className="flex items-center gap-0.5 text-[11px] text-success flex-shrink-0">
                            <Wifi className="w-3 h-3" />
                            Actif
                          </span>
                        ) : (
                          <span className="flex items-center gap-0.5 text-[11px] text-muted-foreground flex-shrink-0">
                            <WifiOff className="w-3 h-3" />
                            {formatAgo(lastActivity(plusAncienne), now)}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 flex-shrink-0">
                        {relanceCount > 0 && (
                          <span className="badge warning text-[11px]">{relanceCount} à relancer</span>
                        )}
                        <span className="text-xs font-medium text-muted-foreground">
                          {doneCount}/{dels.length} transmis
                        </span>
                      </div>
                    </div>

                    <div
                      className="progress h-1.5 mb-2"
                      role="progressbar"
                      aria-label={`Avancement des transmissions de ${nom}`}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={pct}
                    >
                      <div
                        className={`progress-bar ${
                          pct === 100 ? 'bg-success'
                          : relanceCount > 0 ? 'bg-warning'
                          : 'bg-brand'
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>

                    <div className="flex flex-wrap gap-1">
                      {dels.map(d => (
                        <span
                          key={d.id}
                          className={`${STATUT_BADGE[d.statut] ?? 'badge neutral'} text-[11px]`}
                          title={`${d.domaine_nom ?? d.domaine} — ${STATUT_LABEL[d.statut] ?? d.statut}`}
                        >
                          {d.domaine}
                        </span>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* ── Alerte : domaines bloqués ── */}
        {bloques > 0 && (
          <div className="flex items-start gap-2 p-3 border border-danger/30 bg-danger/5 rounded-lg">
            <AlertTriangle className="w-4 h-4 text-danger flex-shrink-0 mt-0.5" />
            <p className="text-xs text-danger">
              <strong>{bloques} domaine{bloques > 1 ? 's bloqués' : ' bloqué'}</strong> — contactez l'inspecteur
              concerné pour débloquer la situation.
            </p>
          </div>
        )}

        {/* ── CTA : Rédiger le rapport ── */}
        {toutTransmis && onToutRecu && (
          <div className="flex flex-col items-center gap-2 pt-2 border-t border-border">
            <p className="text-xs text-success font-medium flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5" />
              Tous les domaines ont été transmis — vous pouvez rédiger le rapport.
            </p>
            <button onClick={onToutRecu} className="btn btn-success gap-2">
              <FileText className="w-4 h-4" />
              Charger / Rédiger le rapport
            </button>
          </div>
        )}

      </div>
    </Card>
  );
}

export default ChefDashboard;
