// components/modules/parametres/ReferentielPanel.tsx
// Référentiel aérodromes : gestion de la liste des régions (formulaire et filtres).

'use client'

import { useEffect, useState } from 'react'
import { Map, Save, RotateCcw, CheckCircle2, AlertTriangle, Info } from 'lucide-react'
import type { AuthUser } from '@/lib/auth'
import { useAppStore } from '@/lib/store'
import { Card } from '@/components/ui/card'
import { fetchAppSetting, saveAppSetting } from '@/lib/datastore'
import {
  REFERENTIEL_SETTING_KEY,
  DEFAULT_REFERENTIEL,
  appliquerReferentiel,
  ecrireReferentielCache,
  lireReferentielCache,
  normaliserRegions,
  validerReferentiel,
} from '@/lib/parametres/referentiel'

type StatutSync = 'idle' | 'enregistrement' | 'serveur' | 'local'

export function ReferentielPanel({ user }: { user: AuthUser }) {
  const addAuditLog = useAppStore(s => s.addAuditLog)
  const [saved, setSaved] = useState<string[]>(() => lireReferentielCache().regions)
  const [draft, setDraft] = useState<string[]>(() => lireReferentielCache().regions)
  const [nouvelle, setNouvelle] = useState('')
  const [erreurs, setErreurs] = useState<string[]>([])
  const [statut, setStatut] = useState<StatutSync>('idle')

  useEffect(() => {
    let actif = true
    fetchAppSetting<unknown>(REFERENTIEL_SETTING_KEY)
      .then((res) => {
        if (!actif || res.error || !res.data) return
        const ref = appliquerReferentiel(res.data)
        setSaved(ref.regions)
        setDraft(ref.regions)
      })
      .catch(() => { /* hors-ligne : cache local */ })
    return () => { actif = false }
  }, [])

  const ajouter = () => {
    const r = nouvelle.trim().replace(/\s+/g, ' ')
    if (!r) return
    if (draft.some(x => x.toLowerCase() === r.toLowerCase())) {
      setNouvelle('')
      return
    }
    setDraft(d => [...d, r.slice(0, 80)])
    setNouvelle('')
    setStatut('idle')
  }

  const retirer = (region: string) => {
    setDraft(d => d.filter(r => r !== region))
    setStatut('idle')
  }

  const enregistrer = async () => {
    const regions = normaliserRegions(draft)
    const validation = validerReferentiel({ regions })
    if (validation.length > 0) { setErreurs(validation); return }
    setErreurs([])
    setStatut('enregistrement')
    const next = ecrireReferentielCache({ regions })
    setSaved(next.regions)
    setDraft(next.regions)
    const res = await saveAppSetting(REFERENTIEL_SETTING_KEY, next, user?.id || null)
      .catch(() => ({ error: 'offline' }))
    setStatut(res.error ? 'local' : 'serveur')
    addAuditLog({
      utilisateur_id: user?.id || '',
      utilisateur_nom: `${user?.prenom || ''} ${user?.nom || ''}`.trim() || user?.email || 'Administrateur',
      utilisateur_role: user?.role || 'admin',
      action: 'modification',
      module: 'parametres',
      entite_type: 'parametres_referentiel',
      entite_id: REFERENTIEL_SETTING_KEY,
      entite_nom: 'Référentiel des régions',
      details: { regions: next.regions },
    })
  }

  const reinitialiser = () => {
    setDraft([...DEFAULT_REFERENTIEL.regions])
    setErreurs([])
    setStatut('idle')
  }

  const modifie = JSON.stringify(draft) !== JSON.stringify(saved)

  return (
    <div className="space-y-6">
      <p className="flex items-start gap-2 rounded-xl border border-border bg-card px-4 py-3 text-xs text-foreground/80">
        <Info className="w-4 h-4 text-brand mt-0.5 shrink-0" aria-hidden="true" />
        <span>
          La liste des régions alimente le formulaire de création/modification des aérodromes et les filtres du module
          Aérodromes. Les types d’aérodrome, domaines OACI et catégories SSLIA restent des référentiels techniques
          utilisés par les scores et checklists : ils ne sont pas modifiables ici afin de préserver les calculs.
        </span>
      </p>

      <Card icon={<Map className="w-4 h-4 text-brand" aria-hidden="true" />} title="Régions">
        <div className="space-y-4">
          <div className="flex flex-wrap items-end gap-2">
            <label className="flex-1 min-w-[220px]">
              <span className="block text-xs font-medium text-foreground mb-1">Ajouter une région</span>
              <input
                type="text"
                value={nouvelle}
                maxLength={80}
                onChange={e => setNouvelle(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); ajouter() } }}
                placeholder="Ex. : Matam"
                className="form-input w-full text-sm"
              />
            </label>
            <button type="button" onClick={ajouter} disabled={!nouvelle.trim()} className="btn btn-secondary btn-sm">
              Ajouter
            </button>
          </div>

          {draft.length === 0 ? (
            <p className="text-sm text-foreground/70">Aucune région : ajoutez-en au moins une ou restaurez les valeurs par défaut.</p>
          ) : (
            <ul className="flex flex-wrap gap-2" aria-label="Régions configurées">
              {draft.map(r => (
                <li key={r} className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted/20 pl-3 pr-1.5 py-1 text-xs text-foreground">
                  {r}
                  <button
                    type="button"
                    onClick={() => retirer(r)}
                    aria-label={`Retirer la région ${r}`}
                    title={`Retirer ${r}`}
                    className="rounded-full w-5 h-5 inline-flex items-center justify-center text-foreground/70 hover:bg-danger/10 hover:text-danger"
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}
          <p className="text-xs text-foreground/70">{draft.length} région{draft.length > 1 ? 's' : ''} configurée{draft.length > 1 ? 's' : ''}.</p>
        </div>
      </Card>

      {erreurs.length > 0 && (
        <ul className="rounded-lg border border-danger/30 bg-danger/10 p-3 space-y-1" role="alert">
          {erreurs.map((err, i) => (
            <li key={i} className="flex items-start gap-1.5 text-xs text-foreground">
              <AlertTriangle className="w-3.5 h-3.5 text-danger mt-0.5 shrink-0" aria-hidden="true" /> {err}
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => { void enregistrer() }} disabled={!modifie || statut === 'enregistrement'} className="btn btn-primary btn-sm gap-1.5">
          <Save className="w-4 h-4" aria-hidden="true" />
          {statut === 'enregistrement' ? 'Enregistrement…' : 'Enregistrer le référentiel'}
        </button>
        <button type="button" onClick={() => { setDraft(saved); setErreurs([]); setStatut('idle') }} disabled={!modifie || statut === 'enregistrement'} className="btn btn-secondary btn-sm">
          Annuler
        </button>
        <button type="button" onClick={reinitialiser} disabled={statut === 'enregistrement'} className="btn btn-secondary btn-sm gap-1.5">
          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" /> Valeurs par défaut
        </button>
        {statut !== 'idle' && (
          <p role="status" aria-live="polite" className={`flex items-center gap-1.5 text-xs ${statut === 'local' ? 'text-warning' : 'text-success'}`}>
            {statut === 'local'
              ? <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
              : statut === 'serveur'
                ? <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                : null}
            {statut === 'local'
              ? 'Serveur momentanément indisponible : référentiel conservé sur ce poste.'
              : statut === 'serveur'
                ? 'Référentiel enregistré et synchronisé.'
                : 'Enregistrement en cours…'}
          </p>
        )}
      </div>
    </div>
  )
}

export default ReferentielPanel
