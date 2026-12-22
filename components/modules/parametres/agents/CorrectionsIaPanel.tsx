// components/modules/parametres/agents/CorrectionsIaPanel.tsx
// Gouvernance admin des corrections utilisateurs : consulter les questions,
// réponses IA initiales et corrections validées, puis valider, rejeter,
// réactiver ou supprimer. Les corrections validées sont injectées en few-shot
// ciblé dans le Copilote et l'orchestrateur.

'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { CheckCircle2, History, RefreshCw, ShieldCheck, Trash2, XCircle } from 'lucide-react'
import { Card } from '@/components/ui/card'
import { authFetch } from '@/lib/api/authFetch'
import { confirmDialog } from '@/lib/confirmDialog'

interface CorrectionUi {
  id: string
  module: string
  agent_id: string
  intention: string | null
  aerodrome_id: string | null
  question: string
  reponse_ia: string
  correction: string
  statut: 'en_attente' | 'validee' | 'rejetee'
  role_createur: string | null
  motif_rejet: string | null
  created_at: string
  updated_at: string
}

interface ReponseCorrections {
  corrections: CorrectionUi[]
  total: number
  en_attente: number
  validees: number
  rejetees: number
  disponible?: boolean
  error?: string
}

const STATUT_LABEL: Record<CorrectionUi['statut'], string> = {
  en_attente: 'En attente',
  validee: 'Validée',
  rejetee: 'Rejetée',
}

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleString('fr-FR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
  } catch {
    return iso
  }
}

export default function CorrectionsIaPanel() {
  const [filtre, setFiltre] = useState<'toutes' | CorrectionUi['statut']>('toutes')
  const [data, setData] = useState<ReponseCorrections | null>(null)
  const [chargement, setChargement] = useState(true)
  const [erreur, setErreur] = useState<string | null>(null)
  const [enCours, setEnCours] = useState<string | null>(null)

  const charger = useCallback(async (statut: typeof filtre = filtre) => {
    setChargement(true)
    setErreur(null)
    try {
      const res = await authFetch(`/api/ia/admin/corrections?statut=${statut}`)
      const json = await res.json().catch(() => ({})) as ReponseCorrections
      if (!res.ok) throw new Error(json.error || `Erreur HTTP ${res.status}`)
      setData(json)
    } catch (e) {
      setErreur((e as Error).message || 'Chargement des corrections impossible.')
    } finally {
      setChargement(false)
    }
  }, [filtre])

  useEffect(() => {
    void charger(filtre)
  }, [charger, filtre])

  const agir = async (c: CorrectionUi, action: 'valider' | 'rejeter' | 'supprimer' | 'reouvrir') => {
    if (action === 'supprimer') {
      const ok = await confirmDialog({
        title: 'Supprimer cette correction ?',
        message: 'La correction et sa mémoire d’apprentissage seront définitivement supprimées.',
        confirmLabel: 'Supprimer',
        variant: 'danger',
      })
      if (!ok) return
    }
    setEnCours(c.id)
    setErreur(null)
    try {
      const res = await authFetch('/api/ia/admin/corrections', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: c.id, action }),
      })
      const json = await res.json().catch(() => ({})) as ReponseCorrections
      if (!res.ok) throw new Error(json.error || `Erreur HTTP ${res.status}`)
      setData(json)
    } catch (e) {
      setErreur((e as Error).message || 'Mise à jour impossible.')
    } finally {
      setEnCours(null)
    }
  }

  const corrections = useMemo(() => data?.corrections || [], [data])

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-border bg-card px-4 py-3 flex items-start gap-2 text-xs text-foreground/80">
        <ShieldCheck className="w-4 h-4 text-brand mt-0.5 shrink-0" aria-hidden="true" />
        <div className="space-y-1">
          <p className="text-foreground font-medium">Corrections IA — mémoire d’apprentissage contrôlée</p>
          <p>
            Les corrections envoyées par les inspecteurs/administrateurs depuis le Copilote sont actives immédiatement
            (rôles de confiance ANACIM) et réinjectées en few-shot ciblé. Vous pouvez ici les rejeter,
            les réactiver ou les supprimer. Chaque décision est auditée.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-xs">
        <div className="rounded-lg border border-border bg-card p-3">
          <p className="text-muted-foreground">Total</p>
          <p className="text-xl font-bold text-foreground">{data?.total ?? '—'}</p>
        </div>
        <div className="rounded-lg border border-success/30 bg-success/5 p-3">
          <p className="text-muted-foreground">Validées</p>
          <p className="text-xl font-bold text-foreground">{data?.validees ?? '—'}</p>
        </div>
        <div className="rounded-lg border border-warning/30 bg-warning/5 p-3">
          <p className="text-muted-foreground">En attente</p>
          <p className="text-xl font-bold text-foreground">{data?.en_attente ?? '—'}</p>
        </div>
        <div className="rounded-lg border border-danger/30 bg-danger/5 p-3">
          <p className="text-muted-foreground">Rejetées</p>
          <p className="text-xl font-bold text-foreground">{data?.rejetees ?? '—'}</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <label className="text-xs text-foreground/70">
          Filtre
          <select
            aria-label="Filtrer les corrections par statut"
            value={filtre}
            onChange={(e) => setFiltre(e.target.value as typeof filtre)}
            className="ml-2 rounded-md border border-border bg-card px-2 py-1 text-xs text-foreground"
          >
            <option value="toutes">Toutes</option>
            <option value="validee">Validées</option>
            <option value="en_attente">En attente</option>
            <option value="rejetee">Rejetées</option>
          </select>
        </label>
        <button type="button" className="btn btn-secondary btn-sm gap-1.5" onClick={() => void charger(filtre)} disabled={chargement}>
          <RefreshCw className={`w-3.5 h-3.5 ${chargement ? 'animate-spin' : ''}`} aria-hidden="true" /> Rafraîchir
        </button>
      </div>

      {erreur && (
        <p role="alert" className="rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-foreground">
          {erreur}
        </p>
      )}

      <Card title="Corrections enregistrées" icon={<History className="w-4 h-4" aria-hidden="true" />} size="sm">
        {chargement && !data ? (
          <p className="text-xs text-foreground/70">Chargement…</p>
        ) : corrections.length === 0 ? (
          <p className="text-xs text-foreground/70 py-4 text-center">
            Aucune correction pour ce filtre. Les corrections s’ajoutent depuis le Copilote via 👎 puis le champ de correction.
          </p>
        ) : (
          <div className="space-y-3">
            {corrections.map(c => {
              const occupe = enCours === c.id
              const badge = c.statut === 'validee' ? 'badge success' : c.statut === 'rejetee' ? 'badge danger' : 'badge warning'
              return (
                <article key={c.id} className="rounded-xl border border-border p-3 space-y-2">
                  <div className="flex items-start justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={badge}>{STATUT_LABEL[c.statut]}</span>
                      <span className="badge outline text-xs font-mono">{c.module} · {c.agent_id}</span>
                      {c.intention && <span className="badge outline text-xs">{c.intention}</span>}
                    </div>
                    <span className="text-[11px] text-muted-foreground">
                      {c.updated_at ? formatDate(c.updated_at) : ''}{c.role_createur ? ` · ${c.role_createur}` : ''}
                    </span>
                  </div>
                  <div className="text-xs space-y-1.5">
                    <p><span className="font-semibold text-foreground">Question :</span> <span className="text-foreground/85">{c.question}</span></p>
                    <p><span className="font-semibold text-foreground">Réponse initiale :</span> <span className="text-foreground/70 whitespace-pre-wrap">{c.reponse_ia.slice(0, 600)}{c.reponse_ia.length > 600 ? '…' : ''}</span></p>
                    <p className="rounded-md border border-success/30 bg-success/5 p-2"><span className="font-semibold text-foreground">Correction attendue :</span> <span className="text-foreground whitespace-pre-wrap">{c.correction}</span></p>
                    {c.motif_rejet && <p className="text-danger">Motif de rejet : {c.motif_rejet}</p>}
                  </div>
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {c.statut !== 'validee' && (
                      <button type="button" className="btn btn-sm btn-success gap-1" disabled={occupe} onClick={() => void agir(c, 'valider')}>
                        <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" /> Valider
                      </button>
                    )}
                    {c.statut !== 'rejetee' ? (
                      <button type="button" className="btn btn-sm btn-secondary gap-1" disabled={occupe} onClick={() => void agir(c, 'rejeter')}>
                        <XCircle className="w-3.5 h-3.5" aria-hidden="true" /> Rejeter
                      </button>
                    ) : (
                      <button type="button" className="btn btn-sm btn-secondary gap-1" disabled={occupe} onClick={() => void agir(c, 'reouvrir')}>
                        <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" /> Réactiver en attente
                      </button>
                    )}
                    <button type="button" className="btn btn-sm btn-outline text-danger gap-1" disabled={occupe} onClick={() => void agir(c, 'supprimer')}>
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" /> Supprimer
                    </button>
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
