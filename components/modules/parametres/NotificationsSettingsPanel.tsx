// components/modules/parametres/NotificationsSettingsPanel.tsx
// Réglages globaux des canaux email/SMS et de l'identité des messages.
// Lus côté serveur par /api/notifications/email et /api/notifications/sms.
// Les valeurs par défaut reproduisent exactement le comportement historique.

'use client'

import { useEffect, useState } from 'react'
import { BellRing, Mail, MessageSquare, Save, RotateCcw, CheckCircle2, AlertTriangle, Info } from 'lucide-react'
import type { AuthUser } from '@/lib/auth'
import { useAppStore } from '@/lib/store'
import { Card } from '@/components/ui/card'
import { fetchAppSetting, saveAppSetting } from '@/lib/datastore'
import {
  DEFAULT_NOTIFICATION_SETTINGS,
  NOTIFICATION_SETTINGS_KEY,
  ecrireParametresNotificationsCache,
  lireParametresNotificationsCache,
  normaliserParametresNotifications,
  type NotificationSettings,
} from '@/lib/preferences'

type StatutSync = 'idle' | 'enregistrement' | 'serveur' | 'local'

export function NotificationsSettingsPanel({ user }: { user: AuthUser }) {
  const addAuditLog = useAppStore(s => s.addAuditLog)
  const [saved, setSaved] = useState<NotificationSettings>(() => lireParametresNotificationsCache())
  const [draft, setDraft] = useState<NotificationSettings>(() => lireParametresNotificationsCache())
  const [statut, setStatut] = useState<StatutSync>('idle')

  useEffect(() => {
    let actif = true
    fetchAppSetting<unknown>(NOTIFICATION_SETTINGS_KEY)
      .then((res) => {
        if (!actif || res.error || !res.data) return
        const settings = normaliserParametresNotifications(res.data)
        ecrireParametresNotificationsCache(settings)
        setSaved(settings)
        setDraft(settings)
      })
      .catch(() => { /* hors-ligne : cache local */ })
    return () => { actif = false }
  }, [])

  const enregistrer = async () => {
    const next = normaliserParametresNotifications(draft)
    setStatut('enregistrement')
    ecrireParametresNotificationsCache(next)
    setSaved(next)
    setDraft(next)
    const res = await saveAppSetting(NOTIFICATION_SETTINGS_KEY, next, user?.id || null).catch(() => ({ error: 'offline' }))
    setStatut(res.error ? 'local' : 'serveur')
    addAuditLog({
      utilisateur_id: user?.id || '',
      utilisateur_nom: `${user?.prenom || ''} ${user?.nom || ''}`.trim() || user?.email || 'Administrateur',
      utilisateur_role: user?.role || 'admin',
      action: 'modification',
      module: 'parametres',
      entite_type: 'parametres_notifications',
      entite_id: NOTIFICATION_SETTINGS_KEY,
      entite_nom: 'Notifications email / SMS',
      details: { emailActif: next.emailActif, smsActif: next.smsActif, prefixeSujet: next.prefixeSujet, signature: Boolean(next.signature) },
    })
  }

  const reinitialiser = () => {
    setDraft({ ...DEFAULT_NOTIFICATION_SETTINGS })
    setStatut('idle')
  }

  const modifie = JSON.stringify(draft) !== JSON.stringify(saved)

  return (
    <div className="space-y-6">
      <p className="flex items-start gap-2 rounded-xl border border-border bg-card px-4 py-3 text-xs text-foreground/80">
        <Info className="w-4 h-4 text-brand mt-0.5 shrink-0" aria-hidden="true" />
        <span>
          Ces réglages s’appliquent aux envois passant par les routes de notification de l’application.
          Email : Resend (y compris mode test <code>onboarding@resend.dev</code>) ou Brevo (gratuit, adresse
          expéditrice vérifiée sans domaine). Les emails sont mis en forme avec la signature institutionnelle
          SGDA — ANACIM / Propulsé par AERORISQ et peuvent être contextualisés par l’IA (AERORISQ).
          Messages courts : Twilio, WhatsApp Cloud API, CallMeBot ou Telegram Bot. Les notifications
          in-app restent toujours disponibles. Désactiver un canal coupe les envois correspondants pour tous les modules.
        </span>
      </p>

      <Card icon={<Mail className="w-4 h-4 text-brand" aria-hidden="true" />} title="Canaux d’envoi">
        <div className="space-y-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-sm font-medium text-foreground" id="label-email-actif">Notifications par email</p>
              <p className="text-xs text-foreground/70 mt-0.5" id="aide-email-actif">
                Autorise les envois via le service email configuré (Brevo ou Resend).
              </p>
            </div>
            <label className="form-toggle shrink-0">
              <input
                type="checkbox"
                checked={draft.emailActif}
                onChange={e => { setDraft(d => ({ ...d, emailActif: e.target.checked })); setStatut('idle') }}
                aria-labelledby="label-email-actif"
                aria-describedby="aide-email-actif"
              />
              <span className="form-toggle-slider" />
            </label>
          </div>
          <div className="flex items-start justify-between gap-4 pt-3 border-t border-border">
            <div>
              <p className="text-sm font-medium text-foreground" id="label-sms-actif">Notifications par SMS</p>
              <p className="text-xs text-foreground/70 mt-0.5" id="aide-sms-actif">
                Autorise les envois SMS (Twilio ou fournisseur configuré).
              </p>
            </div>
            <label className="form-toggle shrink-0">
              <input
                type="checkbox"
                checked={draft.smsActif}
                onChange={e => { setDraft(d => ({ ...d, smsActif: e.target.checked })); setStatut('idle') }}
                aria-labelledby="label-sms-actif"
                aria-describedby="aide-sms-actif"
              />
              <span className="form-toggle-slider" />
            </label>
          </div>
        </div>
      </Card>

      <Card icon={<BellRing className="w-4 h-4 text-brand" aria-hidden="true" />} title="Identité et présentation des messages">
        <div className="space-y-4">
          <label className="block">
            <span className="block text-xs font-medium text-foreground mb-1">Nom de l’expéditeur</span>
            <input
              type="text"
              value={draft.nomExpediteur}
              maxLength={80}
              onChange={e => { setDraft(d => ({ ...d, nomExpediteur: e.target.value })); setStatut('idle') }}
              className="form-input w-full text-sm"
              placeholder="SGDA ANACIM"
            />
          </label>
          <label className="block">
            <span className="block text-xs font-medium text-foreground mb-1">Préfixe des sujets email (optionnel)</span>
            <input
              type="text"
              value={draft.prefixeSujet}
              maxLength={60}
              onChange={e => { setDraft(d => ({ ...d, prefixeSujet: e.target.value })); setStatut('idle') }}
              className="form-input w-full text-sm"
              placeholder="Ex. : [SGDA ANACIM]"
            />
            <span className="block text-[11px] text-foreground/70 mt-1">
              Vide = sujets inchangés. Sinon, le préfixe est ajouté devant les sujets email.
            </span>
          </label>
          <label className="block">
            <span className="block text-xs font-medium text-foreground mb-1">Signature complémentaire (optionnelle)</span>
            <textarea
              value={draft.signature}
              maxLength={400}
              rows={3}
              onChange={e => { setDraft(d => ({ ...d, signature: e.target.value })); setStatut('idle') }}
              className="form-input w-full text-sm"
              placeholder="Ex. : Direction de la Navigation Aérienne - ANACIM"
            />
            <span className="block text-[11px] text-foreground/70 mt-1">
              La signature institutionnelle AERORISQ IA · SGDA — ANACIM (avec le logo AERORISQ) est toujours ajoutée aux emails.
            </span>
          </label>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => { void enregistrer() }}
              disabled={!modifie || statut === 'enregistrement'}
              className="btn btn-primary btn-sm gap-1.5"
            >
              <Save className="w-4 h-4" aria-hidden="true" />
              {statut === 'enregistrement' ? 'Enregistrement…' : 'Enregistrer les notifications'}
            </button>
            <button
              type="button"
              onClick={reinitialiser}
              disabled={statut === 'enregistrement'}
              className="btn btn-secondary btn-sm gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              Valeurs par défaut
            </button>
          </div>

          {statut !== 'idle' && (
            <p
              role="status"
              aria-live="polite"
              className={`flex items-center gap-1.5 text-xs ${statut === 'local' ? 'text-warning' : 'text-success'}`}
            >
              {statut === 'local'
                ? <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                : statut === 'serveur'
                  ? <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                  : null}
              {statut === 'local'
                ? 'Serveur momentanément indisponible : réglage conservé sur ce poste.'
                : statut === 'serveur'
                  ? 'Réglages synchronisés : les prochains envois utilisent ces valeurs.'
                  : 'Enregistrement en cours…'}
            </p>
          )}
        </div>
      </Card>

      <p className="flex items-start gap-2 text-xs text-foreground/70">
        <MessageSquare className="w-3.5 h-3.5 mt-0.5 shrink-0" aria-hidden="true" />
        Astuce : les gabarits métier (contenu des alertes, des rapports, etc.) restent gérés par leurs modules respectifs ;
        ce panneau configure l’enveloppe commune des messages sortants.
      </p>
    </div>
  )
}

export default NotificationsSettingsPanel
