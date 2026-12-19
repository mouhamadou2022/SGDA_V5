'use client';

// Signalement temps réel au chef d'équipe pendant le déroulement de la
// checklist : un membre de l'équipe (non chef) signale un ou plusieurs items
// non satisfaisants (risque critique/élevé) ou un problème grave de sécurité.
// Le chef reçoit immédiatement une notification exigeant un accusé de réception.

import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Siren, AlertTriangle, CheckCircle2, X, ShieldAlert } from 'lucide-react';
import { useAppStore } from '@/lib/store';

export interface SignalementItem {
  id: string;
  numero: string;
  description: string;
  domaine: string;
}

interface SignalementChefProps {
  surveillanceId: string;
  domaine: string;
  itemsNs?: SignalementItem[];
  compact?: boolean;
}

export function SignalementChef({
  surveillanceId,
  domaine,
  itemsNs = [],
  compact = false,
}: SignalementChefProps) {
  const user = useAppStore((s) => s.user);
  const surveillance = useAppStore((s) => s.surveillances.find((x) => x.id === surveillanceId));
  const addNotification = useAppStore((s) => s.addNotification);
  const addAlerteSecurite = useAppStore((s) => s.addAlerteSecurite);

  const [open, setOpen] = useState(false);
  const [niveau, setNiveau] = useState<'critique' | 'eleve'>('critique');
  const [message, setMessage] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);

  const estMembreEquipe =
    !!user?.id &&
    !!surveillance &&
    surveillance.chef_id !== user.id &&
    (surveillance.equipe_ids || []).includes(user.id);

  const itemsAffiches = useMemo(() => {
    const uniques = new Map<string, SignalementItem>();
    for (const item of itemsNs) {
      if (!uniques.has(item.id)) uniques.set(item.id, item);
    }
    return [...uniques.values()];
  }, [itemsNs]);

  if (!estMembreEquipe || !surveillance) return null;

  const ouvrir = () => {
    setSelectedIds(itemsAffiches.map((i) => i.id));
    setMessage('');
    setError('');
    setSent(false);
    setOpen(true);
  };

  const basculer = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const envoyer = () => {
    if (!surveillance.chef_id) {
      setError("Chef d'équipe introuvable pour cette surveillance.");
      return;
    }
    const choisis = itemsAffiches.filter((i) => selectedIds.includes(i.id));
    const texte = message.trim();
    if (choisis.length === 0 && texte.length < 5) {
      setError(
        'Sélectionnez au moins un item non satisfaisant ou décrivez le problème grave de sécurité (5 caractères minimum).',
      );
      return;
    }
    if (texte.length > 0 && texte.length < 5) {
      setError('Décrivez le problème en quelques mots (5 caractères minimum).');
      return;
    }

    const now = new Date().toISOString();
    const signataire =
      `${user?.prenom || ''} ${user?.nom || ''}`.replace(/\s+/g, ' ').trim() ||
      'Membre d’équipe';
    const refs = choisis.map((i) => i.numero).join(', ');
    const detail =
      texte ||
      `Écart(s) non satisfaisant(s) constaté(s) sur le terrain${refs ? ` : ${refs}` : ''}.`;

    const cibles: SignalementItem[] =
      choisis.length > 0
        ? choisis
        : [
            {
              id: 'signalement-libre',
              numero: 'SIGNALEMENT',
              description: detail,
              domaine,
            },
          ];

    for (const item of cibles) {
      addAlerteSecurite({
        surveillance_id: surveillanceId,
        item_id: item.id,
        item_numero: item.numero,
        item_description: item.description || detail,
        domaine: item.domaine || domaine,
        niveau,
        message: detail,
        declenchee_par: user?.id || '',
        declencheur_nom: signataire,
        declenchee_le: now,
        statut: 'active',
        preuves: [],
        notifie_chef: true,
        notifie_chef_le: now,
        notifie_dg: false,
      });
    }

    addNotification({
      user_id: surveillance.chef_id,
      type: niveau === 'critique' ? 'danger' : 'warning',
      title: `Signalement ${niveau} — ${domaine}`,
      message: `${signataire} signale ${
        choisis.length > 0
          ? `${choisis.length} écart(s) non satisfaisant(s)`
          : 'un problème grave de sécurité'
      } sur le domaine ${domaine} : ${detail}${refs ? ` [${refs}]` : ''} (accusé de réception requis).`,
      link: `/surveillance/${surveillanceId}`,
      canal: 'in_app',
      exige_accuse: true,
      data: {
        surveillance_id: surveillanceId,
        domaine,
        niveau,
        item_ids: choisis.map((i) => i.id),
        item_numeros: choisis.map((i) => i.numero),
        message: detail,
      },
    });

    setOpen(false);
    setSent(true);
  };

  const modal = open ? createPortal(
    <div className="modal-overlay" onClick={() => setOpen(false)}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="signalement-chef-title"
        className="modal-content max-w-lg w-full max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="border-t-4 border-t-danger rounded-2xl overflow-hidden">
          <div className="modal-header bg-gradient-to-r from-danger/10 to-transparent">
            <div className="modal-title flex items-center gap-2">
              <ShieldAlert className="w-5 h-5 text-danger" aria-hidden="true" />
              <span id="signalement-chef-title">Signalement au chef d’équipe</span>
            </div>
            <button
              type="button"
              className="modal-close"
              onClick={() => setOpen(false)}
              aria-label="Fermer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          <div className="modal-body p-5 space-y-4">
            <p className="text-xs text-muted-foreground">
              Transmission immédiate au chef d’équipe ({domaine}). Une notification
              exigeant un accusé de réception est envoyée.
            </p>

            <fieldset>
              <legend className="text-xs font-semibold uppercase tracking-wide text-brand mb-2">
                Niveau de gravité
              </legend>
              <div className="grid grid-cols-2 gap-2">
                {([
                  { v: 'critique' as const, label: 'Critique — danger immédiat', cls: 'border-danger bg-danger/10 text-danger' },
                  { v: 'eleve' as const, label: 'Élevé — à traiter sans délai', cls: 'border-warning bg-warning/10 text-warning' },
                ]).map(({ v, label, cls }) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setNiveau(v)}
                    aria-pressed={niveau === v}
                    className={`p-2.5 rounded-lg border text-xs font-semibold text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
                      niveau === v ? cls : 'border-border bg-background text-foreground hover:bg-muted/40'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </fieldset>

            {itemsAffiches.length > 0 ? (
              <fieldset>
                <legend className="text-xs font-semibold uppercase tracking-wide text-brand mb-2">
                  Items non satisfaisants détectés ({itemsAffiches.length})
                </legend>
                <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
                  {itemsAffiches.map((item) => {
                    const coche = selectedIds.includes(item.id);
                    return (
                      <label
                        key={item.id}
                        className={`flex items-start gap-2 p-2 rounded-lg border cursor-pointer text-xs ${
                          coche ? 'border-danger/40 bg-danger/5' : 'border-border bg-background'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={coche}
                          onChange={() => basculer(item.id)}
                          className="mt-0.5"
                        />
                        <span className="min-w-0">
                          <span className="font-mono font-semibold text-foreground">{item.numero}</span>
                          {' — '}
                          <span className="text-foreground/80">{item.description}</span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>
            ) : (
              <p className="text-xs text-muted-foreground rounded-lg border border-border bg-muted/30 p-2.5">
                Aucun item NS dans votre périmètre pour le moment — décrivez ci-dessous
                le problème grave de sécurité constaté sur site.
              </p>
            )}

            <div>
              <label htmlFor="signalement-chef-message" className="text-xs font-semibold uppercase tracking-wide text-brand">
                Description du problème {itemsAffiches.length === 0 ? '*' : '(optionnel si items cochés)'}
              </label>
              <textarea
                id="signalement-chef-message"
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                rows={3}
                placeholder="Ex. : balisage de piste dégradé, présence d’un obstacle non signalé, défaut de secours incendie…"
                className="form-textarea mt-1.5 w-full focus:outline-none focus:shadow-[0_0_0_2px_var(--s-accent)] focus:border-transparent"
              />
            </div>

            {error && (
              <p role="alert" className="text-xs text-danger flex items-start gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0 mt-0.5" aria-hidden="true" />
                {error}
              </p>
            )}
          </div>

          <div className="modal-footer flex items-center justify-end gap-2 p-4 border-t border-border">
            <button type="button" className="btn btn-secondary" onClick={() => setOpen(false)}>
              Annuler
            </button>
            <button type="button" className="btn btn-danger gap-2" onClick={envoyer}>
              <Siren className="w-4 h-4" aria-hidden="true" />
              Envoyer le signalement au chef
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  ) : null;

  return (
    <>
      <button
        type="button"
        onClick={ouvrir}
        className={`btn ${compact ? 'btn-sm' : ''} ${sent ? 'btn-success' : 'btn-danger'} gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand`}
        title="Signaler immédiatement au chef d’équipe un écart critique ou un problème grave de sécurité"
      >
        {sent ? (
          <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
        ) : (
          <Siren className="w-4 h-4" aria-hidden="true" />
        )}
        {sent ? 'Signalement transmis ✓' : 'Signaler au chef'}
        {!sent && itemsAffiches.length > 0 && (
          <span className="badge danger text-[11px]">{itemsAffiches.length} NS</span>
        )}
      </button>
      {modal}
    </>
  );
}
