'use client'

// components/modules/parametres/agents/SouveraineteAnacimPanel.tsx
// Packaging souverain ANACIM : manifeste de configuration (sans secret),
// indicateurs de conformité, export JSON et procédures de rollback.

import { useCallback, useEffect, useState } from 'react'
import { Download, RefreshCw, ShieldCheck, CheckCircle2, XCircle, FileText } from 'lucide-react'
import { Card } from '@/components/ui/card'
import { authFetch } from '@/lib/api/authFetch'
import type { ManifesteSouverainete } from '@/lib/ia/souverainete/manifeste'

export default function SouveraineteAnacimPanel() {
  const [manifeste, setManifeste] = useState<ManifesteSouverainete | null>(null)
  const [chargement, setChargement] = useState(true)
  const [erreur, setErreur] = useState<string | null>(null)

  const charger = useCallback(async () => {
    setChargement(true)
    setErreur(null)
    try {
      const res = await authFetch('/api/ia/souverainete')
      const json = await res.json().catch(() => ({})) as { manifeste?: ManifesteSouverainete; error?: string }
      if (!res.ok) throw new Error(json.error || `Erreur HTTP ${res.status}`)
      setManifeste(json.manifeste || null)
    } catch (e) {
      setErreur((e as Error).message || 'Manifeste indisponible.')
    } finally {
      setChargement(false)
    }
  }, [])

  useEffect(() => { void charger() }, [charger])

  const telecharger = () => {
    if (!manifeste) return
    const blob = new Blob([JSON.stringify(manifeste, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `manifeste-souverainete-aerorisq-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="space-y-4" data-module="souverainete-anacim">
      <Card
        icon={<ShieldCheck className="w-4 h-4 text-brand" />}
        title="Packaging souverain ANACIM"
        badge={manifeste ? <span className="badge success text-[11px]">local-first</span> : undefined}
      >
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button type="button" className="btn btn-sm btn-secondary gap-1.5" onClick={() => void charger()} disabled={chargement}>
            <RefreshCw className={`w-3.5 h-3.5 ${chargement ? 'animate-spin' : ''}`} aria-hidden="true" /> Rafraîchir
          </button>
          {manifeste && (
            <button type="button" className="btn btn-sm btn-primary gap-1.5" onClick={telecharger}>
              <Download className="w-3.5 h-3.5" aria-hidden="true" /> Télécharger le manifeste JSON
            </button>
          )}
          {manifeste && (
            <span className="text-[11px] text-muted-foreground">
              {manifeste.produit} · version {manifeste.version} · généré le {new Date(manifeste.genereLe).toLocaleString('fr-FR')}
            </span>
          )}
        </div>
        {erreur && <p role="alert" className="mt-3 rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-xs text-foreground">{erreur}</p>}
      </Card>

      {chargement && !manifeste ? (
        <p className="text-xs text-muted-foreground">Chargement du manifeste…</p>
      ) : manifeste ? (
        <>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            <div className="rounded-xl border border-border bg-card p-3">
              <p className="text-[11px] text-muted-foreground">Mode de déploiement</p>
              <p className="text-sm font-bold text-foreground">Local-first</p>
            </div>
            <div className="rounded-xl border border-border bg-card p-3">
              <p className="text-[11px] text-muted-foreground">Appels récents (30 j)</p>
              <p className="text-xl font-bold text-foreground">{manifeste.observations.appelsRecents}</p>
            </div>
            <div className="rounded-xl border border-border bg-card p-3">
              <p className="text-[11px] text-muted-foreground">Part locale</p>
              <p className="text-xl font-bold text-foreground">{manifeste.observations.partLocale}%</p>
            </div>
            <div className="rounded-xl border border-border bg-card p-3">
              <p className="text-[11px] text-muted-foreground">Fournisseurs actifs</p>
              <p className="text-sm font-bold text-foreground truncate">{manifeste.runtime.fournisseursActifs.join(', ') || 'ollama'}</p>
            </div>
            <div className="rounded-xl border border-border bg-card p-3">
              <p className="text-[11px] text-muted-foreground">Prompts en base</p>
              <p className="text-sm font-bold text-success">Non</p>
            </div>
          </div>

          <Card icon={<CheckCircle2 className="w-4 h-4 text-brand" />} title="Garanties de souveraineté">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {manifeste.garanties.map(g => (
                <div key={g.code} className={`rounded-lg border p-3 flex items-start gap-2 ${g.actif ? 'border-success/30 bg-success/5' : 'border-warning/30 bg-warning/5'}`}>
                  {g.actif
                    ? <CheckCircle2 className="w-4 h-4 text-success mt-0.5 shrink-0" aria-hidden="true" />
                    : <XCircle className="w-4 h-4 text-warning mt-0.5 shrink-0" aria-hidden="true" />}
                  <div>
                    <p className="text-xs font-semibold text-foreground">{g.libelle} {!g.actif && <span className="text-warning">(inactif)</span>}</p>
                    <p className="text-[11px] text-muted-foreground mt-0.5">{g.detail}</p>
                  </div>
                </div>
              ))}
            </div>
          </Card>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Card icon={<FileText className="w-4 h-4 text-brand" />} title="Runtime & données">
              <div className="space-y-1.5 text-xs">
                {Object.entries(manifeste.runtime.flags).map(([k, v]) => (
                  <div key={k} className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] text-muted-foreground">{k}</span>
                    <span className={`badge ${v === true || v === 'true' ? 'success' : v === false || v === 'false' ? 'neutral' : 'outline'} text-[11px]`}>{String(v)}</span>
                  </div>
                ))}
                <div className="border-t border-border pt-2 mt-2 text-[11px] text-muted-foreground">
                  <p>Rôles IA autorisés : {manifeste.donnees.iaRolesAutorises.join(', ')}</p>
                  <p>Rôles exclus : {manifeste.donnees.rolesExclus.join(', ')}</p>
                </div>
              </div>
            </Card>

            <Card icon={<RefreshCw className="w-4 h-4 text-brand" />} title="Procédures de rollback">
              <div className="space-y-2">
                {manifeste.procedures.map(p => (
                  <div key={p.id} className="rounded-lg border border-border bg-muted/5 p-2.5">
                    <p className="text-xs font-semibold text-foreground">{p.titre}</p>
                    <p className="text-[11px] text-muted-foreground mt-0.5"><strong>Déclencheur :</strong> {p.declencheur}</p>
                    <p className="text-[11px] text-muted-foreground"><strong>Action :</strong> {p.action}</p>
                  </div>
                ))}
              </div>
            </Card>
          </div>
        </>
      ) : null}
    </div>
  )
}
