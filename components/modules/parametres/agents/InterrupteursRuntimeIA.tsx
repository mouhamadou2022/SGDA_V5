// components/modules/parametres/agents/InterrupteursRuntimeIA.tsx
// SGDA Studio — Pilotage admin des flags runtime IA (Agents & MCP).
//
// Les variables d'environnement `IA_AGENTS_ENABLED` et `IA_MCP_ENABLED`
// restent la valeur par défaut (fail-safe : false). L'administrateur peut
// poser une surcharge persistée dans `app_settings`, prise en compte
// immédiatement sans redéploiement et tracée dans `audit_logs`.
//
// Accessibilité : chaque interrupteur est un <button role="switch"> natif
// (clavier Entrée/Espace), associé à son libellé et sa description via
// aria-labelledby / aria-describedby, avec anneau de focus visible. Les
// changements d'état sont annoncés dans une zone aria-live.

'use client'

import { useCallback, useEffect, useId, useState } from 'react'
import {
  AlertTriangle, CheckCircle2, Info, Power, RotateCcw,
} from 'lucide-react'
import { Card } from '@/components/ui/card'
import { authFetch } from '@/lib/api/authFetch'
import { confirmDialog } from '@/lib/confirmDialog'
import type {
  EtatFlagRuntimeIA,
  EtatFlagsRuntimeIA,
} from '@/lib/ia/runtimeFlagsTypes'

type CleFlag = 'agents' | 'mcp'

const LIBELLES: Record<CleFlag, { titre: string; variable: string; description: string }> = {
  agents: {
    titre: 'Exécution LLM des Agents',
    variable: 'IA_AGENTS_ENABLED',
    description:
      'Autorise l’exécution des Agents actifs via l’AI Gateway. Sans ce flag, seul l’aperçu de composition reste disponible. Toute écriture SGDA reste soumise à validation humaine et l’accès aux fournisseurs suit la politique de confidentialité de la tâche.',
  },
  mcp: {
    titre: 'Outils MCP en lecture seule',
    variable: 'IA_MCP_ENABLED',
    description:
      'Autorise l’appel des outils MCP actifs et autorisés pour le rôle de l’appelant. Les outils restent inactifs par défaut et aucun outil MCP ne peut écrire dans SGDA.',
  },
}

const CONFIRMATIONS: Record<CleFlag, { title: string; message: string }> = {
  agents: {
    title: 'Activer l’exécution LLM des Agents ?',
    message:
      'Les Agents dont une version est active pourront être exécutés via l’AI Gateway (les versions brouillon ou désactivées restent inutilisables). La prise en compte est immédiate et tracée dans l’audit. Aucune écriture SGDA n’est effectuée automatiquement.',
  },
  mcp: {
    title: 'Activer les outils MCP ?',
    message:
      'Les outils MCP actifs deviennent mobilisables par les rôles autorisés (lecture seule uniquement). La prise en compte est immédiate et tracée dans l’audit.',
  },
}

class ErreurFlagsUi extends Error {
  code?: string
  constructor(message: string, code?: string) {
    super(message)
    this.code = code
  }
}

async function appelFlags<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await authFetch(url, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
  })
  const data = await res.json().catch(() => ({})) as Record<string, unknown>
  if (!res.ok) {
    throw new ErreurFlagsUi(
      typeof data.error === 'string' ? data.error : `Erreur ${res.status}`,
      typeof data.code === 'string' ? data.code : undefined,
    )
  }
  return data as T
}

function formatDate(iso: string | null): string {
  if (!iso) return '—'
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString('fr-FR')
}

function LigneFlag({
  cle,
  flag,
  enCours,
  desactive,
  onBasculer,
  onRevenirEnv,
}: {
  cle: CleFlag
  flag: EtatFlagRuntimeIA
  enCours: boolean
  desactive: boolean
  onBasculer: (cle: CleFlag, actif: boolean) => void
  onRevenirEnv: (cle: CleFlag) => void
}) {
  const baseId = useId()
  const labelId = `${baseId}-label`
  const descId = `${baseId}-desc`
  const sourceId = `${baseId}-source`
  const { titre, variable, description } = LIBELLES[cle]

  return (
    <div className="rounded-lg border border-border bg-card p-3">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span id={labelId} className="text-xs font-medium text-foreground">
              {titre}
            </span>
            <code className="rounded bg-muted/40 px-1.5 py-0.5 text-[11px] text-foreground/80">
              {variable}
            </code>
            <span
              className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium ${
                flag.actif
                  ? 'bg-success/15 text-success'
                  : 'bg-muted/50 text-foreground/80'
              }`}
            >
              {flag.actif ? 'Activé' : 'Désactivé'}
            </span>
            <span
              id={sourceId}
              className="inline-flex items-center rounded-full border border-border px-2 py-0.5 text-[11px] text-foreground/80"
            >
              {flag.source === 'studio' ? 'Surcharge Studio' : 'Valeur d’environnement'}
            </span>
          </div>
          <p id={descId} className="text-[11px] leading-snug text-foreground/80">
            {description}
          </p>
          <p className="text-[11px] text-foreground/70">
            Environnement : <strong className="text-foreground/80">{flag.envActif ? 'true' : 'false'}</strong>
            {flag.source === 'studio' ? ' · surcharge active dans le Studio' : ' · aucune surcharge Studio'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            role="switch"
            aria-checked={flag.actif}
            aria-labelledby={labelId}
            aria-describedby={`${descId} ${sourceId}`}
            aria-busy={enCours}
            disabled={desactive || enCours}
            onClick={() => onBasculer(cle, !flag.actif)}
            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 ${
              flag.actif ? 'border-brand bg-brand' : 'border-border bg-muted'
            }`}
          >
            <span
              aria-hidden="true"
              className={`inline-block h-4 w-4 transform rounded-full shadow transition-transform ${
                flag.actif
                  ? 'translate-x-6 bg-brand-foreground'
                  : 'translate-x-1 bg-card'
              }`}
            />
          </button>
          {flag.source === 'studio' && (
            <button
              type="button"
              className="btn btn-secondary btn-sm gap-1.5"
              disabled={desactive || enCours}
              onClick={() => onRevenirEnv(cle)}
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              Revenir à l’environnement
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

export default function InterrupteursRuntimeIA({
  onFlagsChange,
}: {
  onFlagsChange?: () => void
}) {
  const [etat, setEtat] = useState<EtatFlagsRuntimeIA | null>(null)
  const [chargement, setChargement] = useState(true)
  const [enCours, setEnCours] = useState<CleFlag | null>(null)
  const [erreur, setErreur] = useState<unknown>(null)
  const [succes, setSucces] = useState('')

  const charger = useCallback(async () => {
    setErreur(null)
    try {
      const res = await appelFlags<{ flags: EtatFlagsRuntimeIA }>('/api/ia/admin/runtime-flags')
      setEtat(res.flags)
    } catch (err) {
      setErreur(err)
    } finally {
      setChargement(false)
    }
  }, [])

  useEffect(() => {
    void charger()
  }, [charger])

  const appliquer = async (cle: CleFlag, valeur: boolean | null, messageSucces: string) => {
    setEnCours(cle)
    setErreur(null)
    setSucces('')
    try {
      const res = await appelFlags<{ flags: EtatFlagsRuntimeIA }>('/api/ia/admin/runtime-flags', {
        method: 'PATCH',
        body: JSON.stringify({ [cle]: valeur }),
      })
      setEtat(res.flags)
      setSucces(messageSucces)
      onFlagsChange?.()
    } catch (err) {
      setErreur(err)
    } finally {
      setEnCours(null)
    }
  }

  const basculer = async (cle: CleFlag, actifVoulu: boolean) => {
    if (actifVoulu) {
      const confirmation = CONFIRMATIONS[cle]
      const ok = await confirmDialog({
        title: confirmation.title,
        message: confirmation.message,
        confirmLabel: 'Activer',
        cancelLabel: 'Annuler',
        variant: 'warning',
      })
      if (!ok) return
    }
    await appliquer(
      cle,
      actifVoulu,
      `${LIBELLES[cle].titre} ${actifVoulu ? 'activé' : 'désactivé'} (surcharge Studio).`,
    )
  }

  const revenirEnv = async (cle: CleFlag) => {
    const flag = etat?.[cle]
    if (!flag) return
    if (flag.envActif) {
      const ok = await confirmDialog({
        title: `Revenir à ${LIBELLES[cle].variable}=true ?`,
        message:
          'La variable d’environnement active ce flag : retirer la surcharge Studio le réactivera immédiatement.',
        confirmLabel: 'Revenir à l’environnement',
        cancelLabel: 'Annuler',
        variant: 'warning',
      })
      if (!ok) return
    }
    await appliquer(
      cle,
      null,
      `${LIBELLES[cle].titre} : retour à la valeur d’environnement.`,
    )
  }

  const enErreur = erreur instanceof Error ? erreur.message : erreur ? String(erreur) : ''
  const erreurCode = erreur instanceof ErreurFlagsUi ? erreur.code : undefined

  return (
    <Card
      title="Pilotage des flags runtime IA"
      subtitle="Activation immédiate sans redéploiement — les valeurs par défaut restent dans les variables d’environnement"
      icon={<Power className="w-4 h-4" aria-hidden="true" />}
      size="sm"
    >
      <div className="space-y-3" aria-busy={chargement}>
        <div className="flex items-start gap-2 rounded-lg border border-border bg-muted/10 px-3 py-2 text-[11px] text-foreground/80">
          <Info className="w-4 h-4 text-brand mt-0.5 shrink-0" aria-hidden="true" />
          <p>
            Chaque changement est enregistré dans <code>app_settings</code> et tracé dans l’audit
            (métadonnées uniquement). Les flags restent désactivés par défaut ; une surcharge Studio
            prime sur la variable d’environnement jusqu’à son retrait. Les workflows existants ne
            dépendent pas de ces flags.
          </p>
        </div>

        {chargement ? (
          <p className="text-xs text-foreground/70" role="status">
            Chargement des flags runtime…
          </p>
        ) : etat ? (
          <div className="grid gap-3">
            {(['agents', 'mcp'] as CleFlag[]).map(cle => (
              <LigneFlag
                key={cle}
                cle={cle}
                flag={etat[cle]}
                enCours={enCours === cle}
                desactive={enCours !== null}
                onBasculer={(c, a) => void basculer(c, a)}
                onRevenirEnv={c => void revenirEnv(c)}
              />
            ))}
          </div>
        ) : null}

        {etat?.misAJour && (
          <p className="text-[11px] text-foreground/70">
            Dernière modification : {formatDate(etat.misAJour.le)}
            {etat.misAJour.par ? ` par ${etat.misAJour.par}` : ''}
            {etat.misAJour.role ? ` (${etat.misAJour.role})` : ''}.
          </p>
        )}

        {enErreur && (
          <div className="rounded-lg border border-danger/30 bg-danger/10 p-3 space-y-1" role="alert">
            <p className="flex items-start gap-1.5 text-xs font-medium text-foreground">
              <AlertTriangle className="w-4 h-4 text-danger mt-0.5 shrink-0" aria-hidden="true" />
              {enErreur}
            </p>
            {erreurCode === 'FLAGS_DB_INDISPONIBLE' && (
              <p className="text-[11px] text-foreground/80">
                La table <code>app_settings</code> n’est pas accessible : vérifiez la migration SQL
                correspondante puis réessayez. Les flags effectifs restent ceux des variables
                d’environnement.
              </p>
            )}
          </div>
        )}

        <div role="status" aria-live="polite">
          {succes && (
            <p className="flex items-center gap-2 rounded-lg border border-success/30 bg-success/10 px-3 py-2 text-xs text-foreground">
              <CheckCircle2 className="w-4 h-4 text-success" aria-hidden="true" /> {succes}
            </p>
          )}
        </div>
      </div>
    </Card>
  )
}
