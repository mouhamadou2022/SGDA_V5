'use client'

// components/modules/parametres/agents/InteroperabilitePanel.tsx
// Interopérabilité encadrée : connecteurs externes en lecture seule, jetons
// remis une seule fois, scopes, expiration, restriction aérodrome et audit.

import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, Copy, KeyRound, Plus, RefreshCw, ShieldCheck, Trash2 } from 'lucide-react'
import { Card } from '@/components/ui/card'
import { authFetch } from '@/lib/api/authFetch'
import { useAppStore } from '@/lib/store'
import { formatDateCourte } from '@/lib/utils'
import { confirmDialog } from '@/lib/confirmDialog'
import {
  LIBELLES_SCOPES_INTEROP,
  SCOPES_INTEROP,
  type ConnecteurInterop,
} from '@/lib/interop/connecteurs'

interface ReponseListe {
  connecteurs?: ConnecteurInterop[]
  disponible?: boolean
  error?: string
}

export default function InteroperabilitePanel() {
  const aerodromes = useAppStore(s => s.aerodromes || [])
  const [connecteurs, setConnecteurs] = useState<ConnecteurInterop[]>([])
  const [chargement, setChargement] = useState(true)
  const [erreur, setErreur] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [enCours, setEnCours] = useState(false)
  const [showForm, setShowForm] = useState(false)
  const [jetonCree, setJetonCree] = useState<string | null>(null)

  const [nom, setNom] = useState('')
  const [description, setDescription] = useState('')
  const [aerodromeId, setAerodromeId] = useState('')
  const [scopes, setScopes] = useState<string[]>(['lecture:aerodromes', 'lecture:etat_aerodrome'])
  const [expireLe, setExpireLe] = useState('')

  const charger = useCallback(async () => {
    setChargement(true)
    setErreur(null)
    try {
      const res = await authFetch('/api/interop/connecteurs')
      const json = await res.json().catch(() => ({})) as ReponseListe
      if (!res.ok) throw new Error(json.error || `Erreur HTTP ${res.status}`)
      setConnecteurs(json.connecteurs || [])
      if (json.disponible === false && json.error) setErreur(json.error)
    } catch (e) {
      setErreur((e as Error).message || 'Chargement impossible.')
    } finally {
      setChargement(false)
    }
  }, [])

  useEffect(() => { void charger() }, [charger])

  const creer = async () => {
    if (enCours) return
    if (nom.trim().length < 3) { setErreur('Nom du connecteur requis (3 caractères minimum).'); return }
    if (scopes.length === 0) { setErreur('Sélectionnez au moins un scope.'); return }
    setEnCours(true)
    setErreur(null)
    setMessage(null)
    try {
      const res = await authFetch('/api/interop/connecteurs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nom: nom.trim(),
          description: description.trim(),
          aerodrome_id: aerodromeId || null,
          scopes,
          expire_le: expireLe ? new Date(`${expireLe}T23:59:00`).toISOString() : null,
        }),
      })
      const json = await res.json().catch(() => ({})) as { jeton?: string; error?: string }
      if (!res.ok) throw new Error(json.error || `Erreur HTTP ${res.status}`)
      setJetonCree(json.jeton || null)
      setNom(''); setDescription(''); setAerodromeId(''); setExpireLe('')
      setScopes(['lecture:aerodromes', 'lecture:etat_aerodrome'])
      setShowForm(false)
      setMessage('Connecteur créé. Copiez le jeton maintenant : il ne sera plus jamais affiché.')
      await charger()
    } catch (e) {
      setErreur((e as Error).message || 'Création impossible.')
    } finally {
      setEnCours(false)
    }
  }

  const basculer = async (c: ConnecteurInterop) => {
    setEnCours(true)
    try {
      const res = await authFetch(`/api/interop/connecteurs/${c.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ actif: !c.actif }),
      })
      const json = await res.json().catch(() => ({})) as { error?: string }
      if (!res.ok) throw new Error(json.error || `Erreur HTTP ${res.status}`)
      await charger()
    } catch (e) {
      setErreur((e as Error).message || 'Mise à jour impossible.')
    } finally {
      setEnCours(false)
    }
  }

  const supprimer = async (c: ConnecteurInterop) => {
    const ok = await confirmDialog({
      title: 'Révoquer définitivement ce connecteur ?',
      message: `Le jeton « ${c.jeton_prefixe}… » ne fonctionnera plus. Cette action est irréversible.`,
      confirmLabel: 'Révoquer',
      variant: 'danger',
    })
    if (!ok) return
    setEnCours(true)
    try {
      const res = await authFetch(`/api/interop/connecteurs/${c.id}`, { method: 'DELETE' })
      if (!res.ok) {
        const json = await res.json().catch(() => ({})) as { error?: string }
        throw new Error(json.error || `Erreur HTTP ${res.status}`)
      }
      await charger()
    } catch (e) {
      setErreur((e as Error).message || 'Suppression impossible.')
    } finally {
      setEnCours(false)
    }
  }

  return (
    <div className="space-y-4" data-module="interoperabilite">
      <Card
        icon={<ShieldCheck className="w-4 h-4 text-brand" />}
        title="Interopérabilité encadrée"
        badge={<span className="badge outline text-[11px]">{connecteurs.length} connecteur(s)</span>}
      >
        <div className="space-y-3">
          <p className="text-xs text-muted-foreground">
            Connecteurs externes <strong>en lecture seule</strong>, authentifiés par jeton Bearer hashé, avec scopes, expiration éventuelle, restriction à un aérodrome et audit des appels.
            Endpoints : <code>GET /api/interop/v1/aerodromes</code> et <code>GET /api/interop/v1/etat-aerodrome</code>.
          </p>
          <button type="button" className="btn btn-primary btn-sm gap-1.5" onClick={() => setShowForm(v => !v)}>
            <Plus className="w-3.5 h-3.5" aria-hidden="true" /> {showForm ? 'Fermer' : 'Nouveau connecteur'}
          </button>
          {erreur && <p role="alert" className="rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-xs text-foreground">{erreur}</p>}
          {message && <p role="status" className="rounded-lg border border-success/30 bg-success/10 px-3 py-2 text-xs text-foreground">{message}</p>}
          {jetonCree && (
            <div className="rounded-lg border border-warning/40 bg-warning/10 p-3 space-y-2 text-xs">
              <p className="font-semibold text-foreground flex items-center gap-1.5">
                <KeyRound className="w-4 h-4 text-warning" aria-hidden="true" /> Jeton d’accès (affiché une seule fois)
              </p>
              <div className="flex items-center gap-2 flex-wrap">
                <code className="rounded-md border border-border bg-card px-2 py-1 break-all text-[11px]">{jetonCree}</code>
                <button
                  type="button"
                  className="btn btn-sm btn-secondary gap-1"
                  onClick={async () => {
                    try { await navigator.clipboard.writeText(jetonCree); setMessage('Jeton copié.') } catch { setErreur('Copie impossible.') }
                  }}
                >
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" /> Copier
                </button>
              </div>
              <p className="flex items-center gap-1 text-[11px] text-muted-foreground">
                <AlertTriangle className="w-3 h-3 text-warning" aria-hidden="true" /> Conservez-le de manière sécurisée ; il ne pourra pas être relu.
              </p>
            </div>
          )}
        </div>
      </Card>

      {showForm && (
        <Card icon={<Plus className="w-4 h-4 text-brand" />} title="Créer un connecteur">
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <label className="text-muted-foreground">
                Nom *
                <input aria-label="Nom du connecteur" value={nom} onChange={e => setNom(e.target.value)}
                  className="mt-1 w-full rounded-md border border-border bg-card px-2 py-1.5 text-xs text-foreground" />
              </label>
              <label className="text-muted-foreground">
                Aérodrome (optionnel — vide = périmètre autorisé par scopes)
                <select aria-label="Aérodrome du connecteur" value={aerodromeId} onChange={e => setAerodromeId(e.target.value)}
                  className="mt-1 w-full rounded-md border border-border bg-card px-2 py-1.5 text-xs text-foreground">
                  <option value="">Tous / libre</option>
                  {aerodromes.map(a => <option key={a.id} value={a.id}>{a.code_oaci} — {a.nom}</option>)}
                </select>
              </label>
              <label className="text-muted-foreground">
                Description
                <input aria-label="Description du connecteur" value={description} onChange={e => setDescription(e.target.value)}
                  className="mt-1 w-full rounded-md border border-border bg-card px-2 py-1.5 text-xs text-foreground" />
              </label>
              <label className="text-muted-foreground">
                Expiration (optionnel)
                <input aria-label="Date d’expiration du connecteur" type="date" value={expireLe} onChange={e => setExpireLe(e.target.value)}
                  className="mt-1 w-full rounded-md border border-border bg-card px-2 py-1.5 text-xs text-foreground" />
              </label>
            </div>
            <fieldset className="rounded-lg border border-border p-3">
              <legend className="px-1 text-[11px] font-medium text-foreground">Scopes autorisés</legend>
              <div className="space-y-1.5">
                {SCOPES_INTEROP.map(s => (
                  <label key={s} className="flex items-start gap-2">
                    <input
                      type="checkbox"
                      checked={scopes.includes(s)}
                      onChange={e => setScopes(prev => e.target.checked ? [...new Set([...prev, s])] : prev.filter(v => v !== s))}
                    />
                    <span><span className="font-mono text-[11px] text-foreground">{s}</span> — <span className="text-muted-foreground">{LIBELLES_SCOPES_INTEROP[s]}</span></span>
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="flex justify-end gap-2">
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setShowForm(false)}>Annuler</button>
              <button type="button" className="btn btn-sm btn-primary" disabled={enCours} onClick={() => void creer()}>Créer le connecteur</button>
            </div>
          </div>
        </Card>
      )}

      <Card icon={<KeyRound className="w-4 h-4 text-brand" />} title="Connecteurs">
        {chargement && connecteurs.length === 0 ? (
          <p className="text-xs text-muted-foreground">Chargement…</p>
        ) : connecteurs.length === 0 ? (
          <p className="text-xs text-muted-foreground">Aucun connecteur configuré.</p>
        ) : (
          <div className="space-y-2">
            {connecteurs.map(c => {
              const expire = c.expire_le && new Date(c.expire_le).getTime() <= Date.now()
              const aero = aerodromes.find(a => a.id === c.aerodrome_id)
              return (
                <article key={c.id} className="rounded-xl border border-border p-3 space-y-2">
                  <div className="flex items-start justify-between gap-2 flex-wrap">
                    <div>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <p className="text-sm font-semibold text-foreground">{c.nom}</p>
                        <span className={`badge ${c.actif && !expire ? 'success' : 'danger'} text-[11px]`}>
                          {c.actif ? (expire ? 'Expiré' : 'Actif') : 'Inactif'}
                        </span>
                        <span className="badge outline text-[11px] font-mono">{c.jeton_prefixe}…</span>
                      </div>
                      {c.description && <p className="text-xs text-muted-foreground mt-0.5">{c.description}</p>}
                      <p className="text-[11px] text-muted-foreground mt-1">
                        {aero ? `Périmètre : ${aero.code_oaci} — ${aero.nom}` : 'Périmètre : aucun aérodrome fixé'}
                        {c.expire_le ? ` · expire le ${formatDateCourte(c.expire_le)}` : ''}
                        {c.dernier_appel_le ? ` · dernier appel ${formatDateCourte(c.dernier_appel_le)}` : ' · jamais appelé'}
                      </p>
                      <div className="flex flex-wrap gap-1 mt-1">
                        {c.scopes.map(s => <span key={s} className="badge primary text-[11px]">{s}</span>)}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button type="button" className="btn btn-sm btn-secondary" disabled={enCours} onClick={() => void basculer(c)}>
                        {c.actif ? 'Désactiver' : 'Réactiver'}
                      </button>
                      <button type="button" className="btn btn-sm btn-ghost text-danger gap-1" disabled={enCours} onClick={() => void supprimer(c)}>
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" /> Révoquer
                      </button>
                    </div>
                  </div>
                </article>
              )
            })}
          </div>
        )}
      </Card>
    </div>
  )
}
