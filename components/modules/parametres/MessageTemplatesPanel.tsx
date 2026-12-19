// components/modules/parametres/MessageTemplatesPanel.tsx
// Éditeur des gabarits de messages métier (surcharge des notifications centrales).
// Laisser un champ vide conserve le message par défaut du module.

'use client'

import { useEffect, useState } from 'react'
import { MessageSquareText, Save, RotateCcw, CheckCircle2, AlertTriangle, Info } from 'lucide-react'
import type { AuthUser } from '@/lib/auth'
import { useAppStore } from '@/lib/store'
import { Card } from '@/components/ui/card'
import { fetchAppSetting, saveAppSetting } from '@/lib/datastore'
import {
  MESSAGE_TEMPLATES_SETTING_KEY,
  MODELES_MESSAGES,
  appliquerGabaritsMessages,
  ecrireGabaritsMessagesCache,
  lireGabaritsMessagesCache,
  normaliserGabaritsMessages,
  type GabaritsMessages,
} from '@/lib/parametres/messageTemplates'

type StatutSync = 'idle' | 'enregistrement' | 'serveur' | 'local'

export function MessageTemplatesPanel({ user }: { user: AuthUser }) {
  const addAuditLog = useAppStore(s => s.addAuditLog)
  const [saved, setSaved] = useState<GabaritsMessages>(() => lireGabaritsMessagesCache())
  const [draft, setDraft] = useState<GabaritsMessages>(() => lireGabaritsMessagesCache())
  const [statut, setStatut] = useState<StatutSync>('idle')

  useEffect(() => {
    let actif = true
    fetchAppSetting<unknown>(MESSAGE_TEMPLATES_SETTING_KEY)
      .then((res) => {
        if (!actif || res.error || !res.data) return
        const gabarits = appliquerGabaritsMessages(res.data)
        setSaved(gabarits)
        setDraft(gabarits)
      })
      .catch(() => { /* hors-ligne : cache local */ })
    return () => { actif = false }
  }, [])

  const modifier = (event: string, key: 'title' | 'message', valeur: string) => {
    setDraft(d => {
      const courant = d[event as keyof GabaritsMessages] || {}
      return { ...d, [event]: { ...courant, [key]: valeur } }
    })
    setStatut('idle')
  }

  const viderModele = (event: string) => {
    setDraft(d => {
      const next = { ...d }
      delete next[event as keyof GabaritsMessages]
      return next
    })
    setStatut('idle')
  }

  const enregistrer = async () => {
    setStatut('enregistrement')
    const next = ecrireGabaritsMessagesCache(normaliserGabaritsMessages(draft))
    setSaved(next)
    setDraft(next)
    const res = await saveAppSetting(MESSAGE_TEMPLATES_SETTING_KEY, next, user?.id || null)
      .catch(() => ({ error: 'offline' }))
    setStatut(res.error ? 'local' : 'serveur')
    addAuditLog({
      utilisateur_id: user?.id || '',
      utilisateur_nom: `${user?.prenom || ''} ${user?.nom || ''}`.trim() || user?.email || 'Administrateur',
      utilisateur_role: user?.role || 'admin',
      action: 'modification',
      module: 'parametres',
      entite_type: 'parametres_gabarits_messages',
      entite_id: MESSAGE_TEMPLATES_SETTING_KEY,
      entite_nom: 'Gabarits de messages métier',
      details: { evenements: Object.keys(next) },
    })
  }

  const reinitialiser = () => {
    setDraft({})
    setStatut('idle')
  }

  const modifie = JSON.stringify(draft) !== JSON.stringify(saved)

  return (
    <Card icon={<MessageSquareText className="w-4 h-4 text-brand" aria-hidden="true" />} title="Gabarits de messages métier">
      <div className="space-y-4">
        <p className="flex items-start gap-2 text-xs text-foreground/70">
          <Info className="w-4 h-4 text-brand mt-0.5 shrink-0" aria-hidden="true" />
          <span>
            Personnalisez le titre et le corps des notifications centrales (surveillance, écarts & PAC, profil de risque,
            dossiers…). Utilisez les variables {'{{nom}}'} listées pour insérer les données dynamiques. Un champ vide
            conserve le message par défaut du module.
          </span>
        </p>

        <div className="space-y-2">
          {MODELES_MESSAGES.map((modele) => {
            const gabarit = draft[modele.event] || {}
            const personnalise = Boolean(gabarit.title?.trim() || gabarit.message?.trim())
            return (
              <details key={modele.event} className="rounded-lg border border-border">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2.5 text-sm font-medium text-foreground hover:bg-muted/20">
                  <span>{modele.label}</span>
                  <span className={`text-[11px] font-medium ${personnalise ? 'text-brand' : 'text-foreground/60'}`}>
                    {personnalise ? 'Personnalisé' : 'Par défaut'}
                  </span>
                </summary>
                <div className="border-t border-border p-3 space-y-3">
                  <div className="flex flex-wrap gap-1.5 text-[11px]">
                    {modele.variables.map(v => (
                      <code key={v} className="rounded bg-muted/40 px-1.5 py-0.5 text-foreground/80">{`{{${v}}}`}</code>
                    ))}
                  </div>
                  <label className="block">
                    <span className="block text-xs font-medium text-foreground mb-1">Titre (optionnel)</span>
                    <input
                      type="text"
                      value={gabarit.title || ''}
                      maxLength={200}
                      onChange={e => modifier(modele.event, 'title', e.target.value)}
                      placeholder="Vide = titre par défaut"
                      className="form-input w-full text-sm"
                    />
                  </label>
                  <label className="block">
                    <span className="block text-xs font-medium text-foreground mb-1">Message (optionnel)</span>
                    <textarea
                      value={gabarit.message || ''}
                      maxLength={1200}
                      rows={3}
                      onChange={e => modifier(modele.event, 'message', e.target.value)}
                      placeholder="Vide = message par défaut"
                      className="form-input w-full text-sm"
                    />
                  </label>
                  {personnalise && (
                    <button type="button" onClick={() => viderModele(modele.event)} className="btn btn-secondary btn-sm">
                      Revenir au message par défaut
                    </button>
                  )}
                </div>
              </details>
            )
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => { void enregistrer() }} disabled={!modifie || statut === 'enregistrement'} className="btn btn-primary btn-sm gap-1.5">
            <Save className="w-4 h-4" aria-hidden="true" />
            {statut === 'enregistrement' ? 'Enregistrement…' : 'Enregistrer les gabarits'}
          </button>
          <button type="button" onClick={() => { setDraft(saved); setStatut('idle') }} disabled={!modifie || statut === 'enregistrement'} className="btn btn-secondary btn-sm">
            Annuler
          </button>
          <button type="button" onClick={reinitialiser} disabled={statut === 'enregistrement'} className="btn btn-secondary btn-sm gap-1.5">
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" /> Tout revenir par défaut
          </button>
        </div>

        {statut !== 'idle' && (
          <p role="status" aria-live="polite" className={`flex items-center gap-1.5 text-xs ${statut === 'local' ? 'text-warning' : 'text-success'}`}>
            {statut === 'local'
              ? <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
              : statut === 'serveur'
                ? <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                : null}
            {statut === 'local'
              ? 'Serveur momentanément indisponible : gabarits conservés sur ce poste.'
              : statut === 'serveur'
                ? 'Gabarits enregistrés et synchronisés.'
                : 'Enregistrement en cours…'}
          </p>
        )}
      </div>
    </Card>
  )
}

export default MessageTemplatesPanel
