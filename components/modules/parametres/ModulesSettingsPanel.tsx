// components/modules/parametres/ModulesSettingsPanel.tsx
// Activation / désactivation des modules optionnels (hors workflows verrouillés).
// Appliqué immédiatement à la navigation, à la palette de commandes et au routeur
// de modules via lib/modulesSettings.ts (cache local + app_settings).

'use client'

import { useEffect, useMemo, useState } from 'react'
import { Blocks, Save, CheckCircle2, AlertTriangle, Info, Users } from 'lucide-react'
import type { AuthUser } from '@/lib/auth'
import { useAppStore } from '@/lib/store'
import { Card } from '@/components/ui/card'
import { fetchAppSetting, saveAppSetting, fetchUserModuleOverride, saveUserModuleOverride } from '@/lib/datastore'
import {
  MODULES_OPTIONNELS,
  MODULES_SETTING_KEY,
  listerModulesDesactives,
  normaliserModulesUtilisateur,
  setModulesDesactives,
  setModulesUtilisateurDesactives,
} from '@/lib/modulesSettings'
import { MODULES_PROTEGES, modulesPourUtilisateur } from '@/lib/moduleCatalog'

const ROLE_LABELS: Record<string, string> = {
  admin: 'Administrateur',
  inspector: 'Inspecteur',
  inspecteur: 'Inspecteur',
  chef_inspecteur: 'Chef inspecteur',
  dg_anacim: 'DG ANACIM',
  dg_operator: 'DG Exploitant',
  focal_operator: 'Point focal',
  staff_operator: 'Personnel exploitant',
  guest: 'Invité',
}

type StatutSync = 'idle' | 'enregistrement' | 'serveur' | 'local'

export function ModulesSettingsPanel({ user }: { user: AuthUser }) {
  const addAuditLog = useAppStore(s => s.addAuditLog)
  const utilisateurs = useAppStore(s => s.utilisateurs)
  const [saved, setSaved] = useState<string[]>(() => listerModulesDesactives())
  const [draft, setDraft] = useState<string[]>(() => listerModulesDesactives())
  const [statut, setStatut] = useState<StatutSync>('idle')

  // ── Activation par utilisateur ─────────────────────────────────────────
  const [selectedUserId, setSelectedUserId] = useState('')
  const [rechercheUtilisateur, setRechercheUtilisateur] = useState('')
  const [userSaved, setUserSaved] = useState<string[]>([])
  const [userDraft, setUserDraft] = useState<string[]>([])
  const [userStatut, setUserStatut] = useState<StatutSync>('idle')
  const [userLoading, setUserLoading] = useState(false)

  const utilisateursTries = useMemo(() => {
    const q = rechercheUtilisateur.trim().toLowerCase()
    return [...(utilisateurs || [])]
      .filter(u => !q || `${u.prenom} ${u.nom} ${u.email} ${u.role}`.toLowerCase().includes(q))
      .sort((a, b) => `${a.nom} ${a.prenom}`.localeCompare(`${b.nom} ${b.prenom}`, 'fr'))
  }, [utilisateurs, rechercheUtilisateur])

  const utilisateurSelectionne = useMemo(
    () => (utilisateurs || []).find(u => u.id === selectedUserId) || null,
    [utilisateurs, selectedUserId],
  )
  const modulesUtilisateur = useMemo(
    () => modulesPourUtilisateur(utilisateurSelectionne?.role).filter(m => !(MODULES_PROTEGES as readonly string[]).includes(m.id)),
    [utilisateurSelectionne],
  )

  useEffect(() => {
    if (!selectedUserId) {
      setUserSaved([])
      setUserDraft([])
      setUserStatut('idle')
      return
    }
    let actif = true
    setUserLoading(true)
    setUserStatut('idle')
    fetchUserModuleOverride(selectedUserId)
      .then((res) => {
        if (!actif) return
        const liste = normaliserModulesUtilisateur(res.error ? [] : (res.data?.modules_desactives ?? []))
        setUserSaved(liste)
        setUserDraft(liste)
        setUserLoading(false)
      })
      .catch(() => {
        if (!actif) return
        setUserSaved([])
        setUserDraft([])
        setUserLoading(false)
      })
    return () => { actif = false }
  }, [selectedUserId])

  const basculerUtilisateur = (id: string) => {
    setUserDraft(list => list.includes(id) ? list.filter(x => x !== id) : [...list, id])
    setUserStatut('idle')
  }

  const enregistrerUtilisateur = async () => {
    if (!selectedUserId) return
    setUserStatut('enregistrement')
    const normalises = normaliserModulesUtilisateur(userDraft)
    setUserSaved(normalises)
    setUserDraft(normalises)
    const res = await saveUserModuleOverride(selectedUserId, normalises, user?.id || null)
      .catch(() => ({ error: 'offline' }))
    if (selectedUserId === user?.id) setModulesUtilisateurDesactives(normalises)
    setUserStatut(res.error ? 'local' : 'serveur')
    const cible = utilisateurSelectionne
    addAuditLog({
      utilisateur_id: user?.id || '',
      utilisateur_nom: `${user?.prenom || ''} ${user?.nom || ''}`.trim() || user?.email || 'Administrateur',
      utilisateur_role: user?.role || 'admin',
      action: 'modification',
      module: 'parametres',
      entite_type: 'parametres_modules_utilisateur',
      entite_id: selectedUserId,
      entite_nom: `Modules de ${cible ? `${cible.prenom} ${cible.nom}` : selectedUserId}`,
      details: { modules_desactives: normalises },
    })
  }

  const userModifie = JSON.stringify([...userDraft].sort()) !== JSON.stringify([...userSaved].sort())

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

      <p className="flex items-start gap-2 rounded-xl border border-border bg-card px-4 py-3 text-xs text-foreground/80">
        <Info className="w-4 h-4 text-brand mt-0.5 shrink-0" aria-hidden="true" />
        <span>
          <strong className="text-foreground">Activation par utilisateur</strong> : choisissez un compte puis décochez les
          modules que vous souhaitez masquer pour cette personne. Un module ne peut jamais être accordé au-delà des
          permissions de son rôle ; le tableau de bord et les paramètres restent toujours accessibles.
        </span>
      </p>

      <Card icon={<Users className="w-4 h-4 text-brand" aria-hidden="true" />} title="Modules par utilisateur">
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <label className="block">
              <span className="block text-xs font-medium text-foreground mb-1">Rechercher un utilisateur</span>
              <input
                type="text"
                value={rechercheUtilisateur}
                onChange={e => setRechercheUtilisateur(e.target.value)}
                placeholder="Nom, prénom, email ou rôle…"
                className="form-input w-full text-sm"
              />
            </label>
            <label className="block">
              <span className="block text-xs font-medium text-foreground mb-1">Utilisateur</span>
              <select
                value={selectedUserId}
                onChange={e => setSelectedUserId(e.target.value)}
                className="form-select w-full text-sm"
              >
                <option value="">— Sélectionner un utilisateur —</option>
                {utilisateursTries.map(u => (
                  <option key={u.id} value={u.id}>
                    {u.prenom} {u.nom} — {ROLE_LABELS[u.role] || u.role}{u.statut && u.statut !== 'en_service' ? ` (${u.statut})` : ''}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {!selectedUserId ? (
            <p className="text-sm text-foreground/70">
              Sélectionnez un utilisateur pour afficher les modules autorisés par son rôle.
            </p>
          ) : userLoading ? (
            <p className="text-sm text-foreground/70" role="status" aria-live="polite">Chargement des modules de l’utilisateur…</p>
          ) : modulesUtilisateur.length === 0 ? (
            <p className="text-sm text-foreground/70">Aucun module paramétrable pour le rôle de cet utilisateur.</p>
          ) : (
            <>
              <p className="text-xs text-foreground/70">
                Rôle : <strong className="text-foreground">{utilisateurSelectionne ? `${utilisateurSelectionne.prenom} ${utilisateurSelectionne.nom}` : ''}</strong>
                {' '}({ROLE_LABELS[utilisateurSelectionne?.role || ''] || utilisateurSelectionne?.role})
                {' · '}Modules actifs : {modulesUtilisateur.filter(m => !userDraft.includes(m.id)).length}/{modulesUtilisateur.length}
              </p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {modulesUtilisateur.map((mod) => {
                  const actif = !userDraft.includes(mod.id)
                  const globalementDesactive = saved.includes(mod.id)
                  return (
                    <div key={mod.id} className="flex items-start justify-between gap-3 rounded-lg border border-border p-3">
                      <div>
                        <p className="text-sm font-medium text-foreground" id={`label-user-module-${mod.id}`}>{mod.label}</p>
                        <p className="text-[11px] text-foreground/70 mt-0.5">
                          {mod.group}
                          {globalementDesactive ? ' · désactivé globalement' : ''}
                        </p>
                      </div>
                      <label className="form-toggle shrink-0">
                        <input
                          type="checkbox"
                          checked={actif}
                          onChange={() => basculerUtilisateur(mod.id)}
                          disabled={globalementDesactive}
                          aria-labelledby={`label-user-module-${mod.id}`}
                        />
                        <span className="form-toggle-slider" />
                      </label>
                    </div>
                  )
                })}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => { void enregistrerUtilisateur() }}
                  disabled={!userModifie || userStatut === 'enregistrement'}
                  className="btn btn-primary btn-sm gap-1.5"
                >
                  <Save className="w-4 h-4" aria-hidden="true" />
                  {userStatut === 'enregistrement' ? 'Enregistrement…' : 'Enregistrer pour cet utilisateur'}
                </button>
                {userStatut !== 'idle' && (
                  <p
                    role="status"
                    aria-live="polite"
                    className={`flex items-center gap-1.5 text-xs ${userStatut === 'local' ? 'text-warning' : 'text-success'}`}
                  >
                    {userStatut === 'local'
                      ? <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                      : userStatut === 'serveur'
                        ? <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                        : null}
                    {userStatut === 'local'
                      ? 'Serveur momentanément indisponible : réglage non synchronisé.'
                      : userStatut === 'serveur'
                        ? 'Modules mis à jour pour cet utilisateur.'
                        : 'Enregistrement en cours…'}
                  </p>
                )}
              </div>
            </>
          )}
        </div>
      </Card>
    </div>
  )
}

export default ModulesSettingsPanel
