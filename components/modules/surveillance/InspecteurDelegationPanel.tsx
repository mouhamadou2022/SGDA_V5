// components/modules/surveillance/InspecteurDelegationPanel.tsx
// Panel affiché à un inspecteur qui a des domaines délégués pour cette surveillance
// Permet de suivre ses tâches et de transmettre au chef d'équipe
'use client';
import { formatDateCourte } from '@/lib/utils';

import React, { useState } from 'react';
import { CheckCircle2, Send, ChevronRight, Shield, FileSignature, Loader2, Info, Siren } from 'lucide-react'
import { Card } from '@/components/ui/card';
import { useAppStore, Delegation } from '@/lib/store';
import { getDomaineLabel } from '@/lib/domaines';
import { useRouter } from 'next/navigation';

// ─── Types ────────────────────────────────────────────────────────────────────

interface InspecteurDelegationPanelProps {
  surveillanceId: string;
  /** Portée de la surveillance (pour déterminer si SGS ou standard) */
  portee?: string[];
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function getNextAction(del: Delegation): {
  label: string;
  route?: string;
  action?: 'sign_checklist' | 'sign_ecarts' | 'transmettre';
  disabled: boolean;
  variant: 'primary' | 'success' | 'secondary';
} {
  switch (del.statut) {
    case 'assigne':
    case 'en_cours':
    case 'checklist_en_cours':
      return {
        label: 'Compléter la checklist',
        route: del.domaine === 'SGS' ? '__sgs_checklist__' : '__checklist__',
        disabled: false,
        variant: 'primary',
      };
    case 'checklist_signee':
    case 'ecarts_en_cours':
      return {
        label: 'Rédiger les écarts',
        route: del.domaine === 'SGS' ? '__sgs_ecarts__' : '__ecarts__',
        disabled: false,
        variant: 'primary',
      };
    case 'ecarts_signes':
      return {
        label: 'Transmettre au chef',
        action: 'transmettre',
        disabled: false,
        variant: 'success',
      };
    case 'transmis_chef':
    case 'termine':
      return {
        label: 'Transmis ✓',
        disabled: true,
        variant: 'secondary',
      };
    case 'bloque':
      return {
        label: 'Bloqué — contacter le chef',
        disabled: true,
        variant: 'secondary',
      };
    default:
      return { label: 'Commencer', disabled: false, variant: 'primary' };
  }
}

function StatutStep({
  done, active, label,
}: { done: boolean; active: boolean; label: string }) {
  return (
    <div className="flex flex-col items-center">
      <div
        className={`w-6 h-6 rounded-full flex items-center justify-center border-2 text-xs transition-all ${
          done
            ? 'bg-success border-success text-success-foreground'
            : active
            ? 'bg-brand border-brand text-brand-foreground animate-pulse'
            : 'bg-muted/20 border-border text-muted-foreground'
        }`}
        aria-hidden="true"
      >
        {done ? <CheckCircle2 className="w-3.5 h-3.5" /> : active ? <span className="w-2 h-2 rounded-full bg-current" /> : <span className="w-1.5 h-1.5 rounded-full border border-current" />}
      </div>
      <span className="text-[11px] text-muted-foreground mt-0.5 whitespace-nowrap">{label}</span>
    </div>
  );
}

// ─── Carte par délégation ─────────────────────────────────────────────────────

function DelegationTaskCard({
  delegation,
  surveillanceId,
  portee,
}: {
  delegation: Delegation;
  surveillanceId: string;
  portee?: string[];
}) {
  const updateDelegation = useAppStore(s => s.updateDelegation);
  const addNotification  = useAppStore(s => s.addNotification);
  const user             = useAppStore(s => s.user);
  const ecarts           = useAppStore(s => s.ecarts);
  const ecartsRedaction  = useAppStore(s => s.ecartsRedaction);
  const router           = useRouter();
  const [isTransmitting, setIsTransmitting] = useState(false);
  const [signale, setSignale] = useState(false);

  // Écarts élevés/critiques encore ouverts ou en cours de rédaction sur CE
  // domaine : c'est la matière du signalement. Les brouillons ecarts_redaction
  // comptent car les écarts officiels ne sont créés qu'à la transmission.
  const ecartsChauds = [
    ...ecarts.filter(e =>
      e.surveillance_id === surveillanceId &&
      e.domaine === delegation.domaine &&
      e.statut !== 'cloture' &&
      (e.niveau_risque === 'critique' || e.niveau_risque === 'eleve')),
    ...ecartsRedaction
      .filter(e =>
        e.surveillance_id === surveillanceId &&
        (e as { domaine?: string }).domaine === delegation.domaine &&
        (e.niveau === 'critique' || e.niveau === 'eleve'))
      .map(e => ({ niveau_risque: e.niveau as string })),
  ];

  // R4 — le délégué signale au chef un problème critique de son domaine.
  // Alerte exigeante : le chef doit accuser réception (escalade sinon).
  const handleSignaler = () => {
    const chauds = ecartsChauds;
    const niveau = chauds.some(e => e.niveau_risque === 'critique') ? 'critique' : 'eleve';
    const signataire = `${user?.prenom || ''} ${user?.nom || ''}`.replace(/\s+/g, ' ').trim() || 'Délégué';
    addNotification({
      user_id: delegation.chef_id,
      type: niveau === 'critique' ? 'danger' : 'warning',
      title: `Signalement ${niveau} — ${delegation.domaine}`,
      message: `${signataire} signale ${chauds.length} écart(s) ${niveau}(s) sur le domaine ${delegation.domaine} — mesures à prendre (accusé de réception requis).`,
      link: `/surveillance/${surveillanceId}/ecarts`,
      canal: 'in_app',
      exige_accuse: true,
      data: { niveau, domaine: delegation.domaine, surveillance_id: surveillanceId, delegation_id: delegation.id },
    });
    setSignale(true);
  };

  const next = getNextAction(delegation);
  const isSGS = delegation.domaine === 'SGS';
  const isTransmis = delegation.statut === 'transmis_chef' || delegation.statut === 'termine';

  // Calcul statut visuels pour la mini-timeline
  const order = { assigne: 0, en_cours: 1, checklist_en_cours: 1, checklist_signee: 2, ecarts_en_cours: 3, ecarts_signes: 4, transmis_chef: 5, termine: 5, bloque: -1 } as Record<string, number>;
  const currentOrder = order[delegation.statut] ?? 0;

  const handleAction = async () => {
    if (!next.route && next.action !== 'transmettre') return;

    if (next.action === 'transmettre') {
      setIsTransmitting(true);
      const now = new Date().toISOString();
      updateDelegation(delegation.id, {
        statut: 'transmis_chef',
        transmis_le: now,
        derniere_activite: now,
      });
      addNotification({
        user_id: user?.id ?? '',
        type: 'success',
        title: 'Travaux transmis',
        message: `Vos travaux sur le domaine ${delegation.domaine} ont été transmis au chef d'équipe.`,
        canal: 'in_app',
      });
      // Le chef doit être prévenu (avant, seul le délégué recevait la
      // confirmation : le chef ne savait jamais qu'une tâche était prête).
      const signataire = `${user?.prenom || ''} ${user?.nom || ''}`.replace(/\s+/g, ' ').trim() || 'Un inspecteur';
      if (delegation.chef_id) {
        addNotification({
          user_id: delegation.chef_id,
          type: 'info',
          title: `Travaux transmis — ${delegation.domaine}`,
          message: `${signataire} a transmis ses travaux (checklist + écarts signés) sur le domaine ${delegation.domaine}. À valider.`,
          link: `/surveillance/${surveillanceId}`,
          canal: 'in_app',
        });
      }
      await new Promise(r => setTimeout(r, 400));
      setIsTransmitting(false);
      return;
    }

    // Navigation
    // `?type=standard` : le délégataire doit atterrir sur SA checklist, jamais
    // sur l'onglet PAC (choisi par le profil) qui peut être vide.
    if (next.route === '__checklist__')     router.push(`/surveillance/${surveillanceId}/checklist?type=standard`);
    if (next.route === '__sgs_checklist__') router.push(`/surveillance/${surveillanceId}/checklist?type=sgs`);
    if (next.route === '__ecarts__')        router.push(`/surveillance/${surveillanceId}/ecarts`);
    if (next.route === '__sgs_ecarts__')    router.push(`/surveillance/${surveillanceId}/ecarts/sgs`);
  };

  return (
    <Card
      variant={isTransmis ? "level" : delegation.statut === 'bloque' ? "level" : "role"}
      levelColor={isTransmis ? "success" : delegation.statut === 'bloque' ? "danger" : undefined}
      className="transition-all"
    >
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div className="flex items-start gap-3 flex-1">
          <div className={`flex-shrink-0 w-10 h-10 rounded-xl flex items-center justify-center text-[11px] font-bold text-white ${
            isSGS ? 'bg-warning' : 'bg-brand'
          }`}>
            {isSGS ? <Shield className="w-5 h-5" /> : delegation.domaine}
          </div>

          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              {!isSGS && (
                <span className="inline-flex items-center justify-center px-2 py-0.5 rounded-md text-[11px] font-bold bg-brand text-brand-foreground">
                  {delegation.domaine}
                </span>
              )}
              <p className="font-medium text-sm text-foreground">
                {delegation.domaine_nom ?? getDomaineLabel(delegation.domaine as any) ?? delegation.domaine}
              </p>
              {isSGS && (
                <span className="badge warning text-[11px]">SGS — PAOE</span>
              )}
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">
              {delegation.items_count ?? delegation.items_ids.length} item{(delegation.items_count ?? 1) > 1 ? 's' : ''}
              {' • '}
              <span className="font-semibold text-foreground">{delegation.progression ?? 0}%</span> complété
              {' • '}Assigné le {formatDateCourte(delegation.assigne_le)}
            </p>
            <div
              className="mt-1.5 h-1.5 w-full max-w-[220px] rounded-full bg-muted overflow-hidden"
              role="progressbar"
              aria-label={`Progression du domaine ${delegation.domaine_nom ?? delegation.domaine}`}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.min(100, Math.max(0, delegation.progression ?? 0))}
            >
              <div
                className={`h-full rounded-full ${isTransmis ? 'bg-success' : 'bg-brand'}`}
                style={{ width: `${Math.min(100, Math.max(0, delegation.progression ?? 0))}%` }}
              />
            </div>

            <div className="flex items-center gap-1 mt-2" role="group" aria-label={`Étapes du domaine ${delegation.domaine_nom ?? delegation.domaine}`}>
              <StatutStep done={currentOrder >= 0} active={currentOrder === 0} label="Assigné" />
              <div className={`h-0.5 w-4 mb-3 rounded-full ${currentOrder >= 2 ? 'bg-success' : 'bg-border'}`} />
              <StatutStep done={currentOrder >= 2} active={currentOrder === 1} label="Checklist" />
              <div className={`h-0.5 w-4 mb-3 rounded-full ${currentOrder >= 4 ? 'bg-success' : 'bg-border'}`} />
              <StatutStep done={currentOrder >= 4} active={currentOrder === 3} label="Écarts" />
              <div className={`h-0.5 w-4 mb-3 rounded-full ${currentOrder >= 5 ? 'bg-success' : 'bg-border'}`} />
              <StatutStep done={currentOrder >= 5} active={currentOrder === 4} label="Transmis" />
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={handleAction}
          disabled={next.disabled || isTransmitting}
          className={`btn gap-2 flex-shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
            next.variant === 'success' ? 'btn-success' :
            next.variant === 'primary' ? 'btn-primary' :
            'btn-secondary opacity-60 cursor-default'
          }`}
        >
          {isTransmitting ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : next.variant === 'success' ? (
            <Send className="w-4 h-4" />
          ) : next.disabled ? (
            <CheckCircle2 className="w-4 h-4" />
          ) : (
            <ChevronRight className="w-4 h-4" />
          )}
          {isTransmitting ? 'Envoi...' : next.label}
        </button>
        {!isTransmis && (
          <button
            type="button"
            onClick={handleSignaler}
            disabled={signale || ecartsChauds.length === 0}
            className="btn btn-sm btn-ghost gap-1 text-[11px] flex-shrink-0 disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            title={ecartsChauds.length === 0
              ? 'Aucun écart élevé ou critique sur ce domaine : rien à signaler pour le moment'
              : 'Signaler un problème critique au chef (accusé de réception requis)'}
          >
            <Siren className="w-3.5 h-3.5" />
            {signale ? 'Signalé ✓' : 'Signaler au chef'}
          </button>
        )}
      </div>

      {isSGS && currentOrder < 2 && (
        <div className="mt-3 flex items-start gap-2 p-2 rounded-lg bg-warning/10 border border-warning/20">
          <Info className="w-3.5 h-3.5 text-warning flex-shrink-0 mt-0.5" />
          <p className="text-[11px] text-warning-foreground">
            Ce domaine utilise l'évaluation PAOE (Absent / Présent / Approprié / Opérationnel / Efficace)
            — pas de NS/NV, pas d'indice OACI.
          </p>
        </div>
      )}
    </Card>
  );
}

// ─── Composant principal ──────────────────────────────────────────────────────

export function InspecteurDelegationPanel({
  surveillanceId,
  portee,
}: InspecteurDelegationPanelProps) {
  const user                      = useAppStore(s => s.user);
  // Souscription directe à `delegations` : passer par la fonction du store ne
  // déclenchait aucun re-rendu après un updateDelegation (transmission,
  // progression) → la carte restait figée sur l'ancien statut.
  const toutesDelegations         = useAppStore(s => s.delegations);

  if (!user?.id) return null;

  // Délégations assignées à cet inspecteur pour cette surveillance
  const mesDelegations = toutesDelegations.filter(
    d => d.surveillance_id === surveillanceId && d.assigne_a === user.id
  );

  if (mesDelegations.length === 0) return null;

  const transmises = mesDelegations.filter(d => d.statut === 'transmis_chef' || d.statut === 'termine').length;
  const allDone    = transmises === mesDelegations.length;

  return (
    <Card className="border-brand/30" data-module="inspecteur-delegation"
      icon={<FileSignature className="w-4 h-4 text-brand" />}
      title="Mes domaines délégués"
      badge={<span className="badge outline text-xs">{transmises}/{mesDelegations.length} transmis</span>}
    >
      {allDone && (
        <p className="text-xs text-success mb-3 flex items-center gap-1">
          <CheckCircle2 className="w-3 h-3" />
          Tous vos travaux ont été transmis au chef d'équipe.
        </p>
      )}

      <div className="space-y-3">
        {!allDone && (
          <div className="alert alert-info p-3">
            <Info className="alert-icon w-4 h-4" />
            <div className="alert-content">
              <div className="alert-description text-xs">
                Pour chaque domaine : complétez la checklist → signez → rédigez les écarts → signez → transmettez au chef d'équipe.
              </div>
            </div>
          </div>
        )}

        {mesDelegations.map(del => (
          <DelegationTaskCard
            key={del.id}
            delegation={del}
            surveillanceId={surveillanceId}
            portee={portee}
          />
        ))}
      </div>
    </Card>
  );
}

