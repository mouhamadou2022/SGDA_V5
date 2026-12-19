// components/modules/parametres/ModulesSettingsPanel.tsx
// Activation / désactivation des modules optionnels (hors workflows verrouillés).
// Appliqué immédiatement à la navigation, à la palette de commandes et au routeur
// de modules via lib/modulesSettings.ts (cache local + app_settings).

'use client'

import { useEffect, useState } from 'react'
import { Blocks, Save, CheckCircle2, AlertTriangle, Info } from 'lucide-react'
import type { AuthUser } from '@/lib/auth'
import { useAppStore } from '@/lib/store'
import { Card } from '@/components/ui/card'
import { fetchAppSetting, saveAppSetting } from '@/lib/datastore'
import {
  MODULES_OPTIONNELS,
  MODULES_SETTING_KEY,
  listerModulesDesactives,
  setModulesDesactives,
} from '@/lib/modulesSettings'

type StatutSync = 'idle' | 'enregistrement' | 'serveur' | 'local'

export function ModulesSettingsPanel({ user }: { user: AuthUser }) {
  const addAuditLog = useAppStore(s => s.addAuditLog)
  const [saved, setSaved] = useState<string[]>(() => listerModulesDesactives())
  const [draft, setDraft] = useState<string[]>(() => listerModulesDesactives())
  const [statut, setStatut] = useState<StatutSync>('idle')

  useEffect(() => {
    let actif = true
    fetchAppSetting<unknown>(MODULES_SETTING_KEY)
      .then((res) => {
        if (!actif || res.error || !res.data) return
        const normalises = setModulesDesactives(res.data)
        setSaved(normalises)
        setDraft(normalises)
      })
      .catch(() => { /* hors-ligne : cache local */ })
    return () => { actif = false }
  }, [])

  const basculer = (id: string) => {
    setDraft(list => list.includes(id) ? list.filter(x => x !== id) : [...list, id])
    setStatut('idle')
  }

  const enregistrer = async () => {
    setStatut('enregistrement')
    const actifs = setModulesDesactives(draft)
    setSaved(actifs)
    setDraft(actifs)
    const res = await saveAppSetting(MODULES_SETTING_KEY, { disabled: actifs }, user?.id || null)
      .catch(() => ({ error: 'offline' }))
    setStatut(res.error ? 'local' : 'serveur')
    addAuditLog({
      utilisateur_id: user?.id || '',
      utilisateur_nom: `${user?.prenom || ''} ${user?.nom || ''}`.trim() || user?.email || 'Administrateur',
      utilisateur_role: user?.role || 'admin',
      action: 'modification',
      module: 'parametres',
      entite_type: 'parametres_modules',
      entite_id: MODULES_SETTING_KEY,
      entite_nom: 'Modules optionnels',
      details: { desactives: actifs },
    })
  }

  const modifie = JSON.stringify([...draft].sort()) !== JSON.stringify([...saved].sort())

  return (
    <div className="space-y-6">
      <p className="flex items-start gap-2 rounded-xl border border-border bg-card px-4 py-3 text-xs text-foreground/80">
        <Info className="w-4 h-4 text-brand mt-0.5 shrink-0" aria-hidden="true" />
        <span>
          Les modules optionnels désactivés disparaissent de la navigation et de la palette de commandes pour tous les
          utilisateurs. Les <strong className="text-foreground">workflows verrouillés</strong> (planning, surveillance,
          écarts, portail exploitant), le tableau de bord, le profil de risque et l’administration restent toujours actifs.
        </span>
      </p>

      <Card icon={<Blocks className="w-4 h-4 text-brand" aria-hidden="true" />} title="Modules optionnels">
        <div className="space-y-3">
          {MODULES_OPTIONNELS.map((mod) => {
            const actif = !draft.includes(mod.id)
            return (
              <div key={mod.id} className="flex items-start justify-between gap-4 rounded-lg border border-border p-3">
                <div>
                  <p className="text-sm font-medium text-foreground" id={`label-module-${mod.id}`}>{mod.label}</p>
                  <p className="text-xs text-foreground/70 mt-0.5" id={`aide-module-${mod.id}`}>{mod.description}</p>
                  <p className="text-[11px] text-foreground/70 mt-1">
                    État : <span className={actif ? 'text-success font-medium' : 'text-warning font-medium'}>{actif ? 'Actif' : 'Désactivé'}</span>
                  </p>
                </div>
                <label className="form-toggle shrink-0">
                  <input
                    type="checkbox"
                    checked={actif}
                    onChange={() => basculer(mod.id)}
                    aria-labelledby={`label-module-${mod.id}`}
                    aria-describedby={`aide-module-${mod.id}`}
                  />
                  <span className="form-toggle-slider" />
                </label>
              </div>
            )
          })}
        </div>
      </Card>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => { void enregistrer() }}
          disabled={!modifie || statut === 'enregistrement'}
          className="btn btn-primary btn-sm gap-1.5"
        >
          <Save className="w-4 h-4" aria-hidden="true" />
          {statut === 'enregistrement' ? 'Enregistrement…' : 'Enregistrer les modules'}
        </button>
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
                ? 'Modules mis à jour pour tous les utilisateurs.'
                : 'Enregistrement en cours…'}
          </p>
        )}
      </div>
    </div>
  )
}

export default ModulesSettingsPanel
