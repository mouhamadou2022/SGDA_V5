'use client'

// components/modules/certification/GroupesVerificationPhase3.tsx
// Phase 3 de certification (grands aéroports) : répartition des inspecteurs
// et experts externes en groupes, attribution des domaines par groupe,
// désignation d'un chef de groupe (coordonne et rend compte au chef d'équipe).
// Composant contrôlé et isolé du module parent.

import { Plus, Trash2, Users, Target } from 'lucide-react'
import type { ExpertExterne } from '@/lib/certification/expertsExternes'
import {
  validerGroupes,
  type GroupeVerification,
} from '@/lib/certification/groupesVerification'

interface InspecteurOption {
  id: string
  prenom?: string
  nom?: string
  email?: string
}

interface Props {
  groupes: GroupeVerification[]
  experts: ExpertExterne[]
  inspecteurs: InspecteurOption[]
  domaines: string[]
  onChange: (groupes: GroupeVerification[]) => void
  readOnly?: boolean
  /** Affiche la sélection des experts externes (certification) ou seulement les inspecteurs. */
  afficherExperts?: boolean
}

const DOMAINES_CERTIFICATION = ['SGS', 'SLI', 'PHY', 'OLS', 'RA', 'ELEC', 'MFP', 'COP', 'OPS']

function nomInsp(u: InspecteurOption | undefined): string {
  if (!u) return '—'
  return `${u.prenom || ''} ${u.nom || ''}`.trim() || u.email || u.id
}

export function GroupesVerificationPhase3({
  groupes,
  experts,
  inspecteurs,
  domaines,
  onChange,
  readOnly = false,
  afficherExperts = true,
}: Props) {
  const listeDomaines = domaines.length > 0 ? domaines : DOMAINES_CERTIFICATION
  const erreurs = validerGroupes(groupes)

  const majGroupe = (id: string, patch: Partial<GroupeVerification>) => {
    onChange(groupes.map(g => g.id === id ? { ...g, ...patch } : g))
  }

  const ajouterGroupe = () => {
    const id = `grp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`
    onChange([
      ...groupes,
      {
        id,
        nom: `Groupe ${groupes.length + 1}`,
        chef_id: '',
        membres_ids: [],
        experts_externes: [],
        domaines: [],
      },
    ])
  }

  const toggleTableau = (liste: string[], valeur: string): string[] =>
    liste.includes(valeur) ? liste.filter(x => x !== valeur) : [...liste, valeur]

  return (
    <div className="p-4 bg-card border border-border rounded-xl space-y-3" data-module="groupes-verification-phase3">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div>
          <p className="filter-label flex items-center gap-1.5">
            <Users className="w-3.5 h-3.5" /> Groupes de vérification
          </p>
          <p className="text-xs text-muted-foreground">
            Répartition des inspecteurs et experts externes par groupe. Chaque groupe reçoit des domaines et son chef coordonne puis rend compte au chef d’équipe.
          </p>
        </div>
        {!readOnly && (
          <button type="button" onClick={ajouterGroupe} className="btn btn-sm btn-secondary gap-1">
            <Plus className="w-3.5 h-3.5" /> Ajouter un groupe
          </button>
        )}
      </div>

      {groupes.length === 0 && (
        <p className="text-xs text-muted-foreground">
          Aucun groupe configuré. La délégation reste individuelle (modèle classique).
        </p>
      )}

      {groupes.map(g => (
        <div key={g.id} className="rounded-xl border border-border p-3 space-y-3 bg-background/60">
          <div className="flex items-center gap-2 flex-wrap">
            <label className="text-xs text-muted-foreground flex-1 min-w-[180px]">
              Nom du groupe
              <input
                aria-label={`Nom du groupe ${g.nom}`}
                value={g.nom}
                onChange={e => majGroupe(g.id, { nom: e.target.value })}
                disabled={readOnly}
                className="mt-1 w-full rounded-md border border-border bg-card px-2 py-1.5 text-xs text-foreground"
              />
            </label>
            <label className="text-xs text-muted-foreground flex-1 min-w-[180px]">
              Chef de groupe
              <select
                aria-label={`Chef du groupe ${g.nom}`}
                value={g.chef_id}
                onChange={e => majGroupe(g.id, { chef_id: e.target.value })}
                disabled={readOnly}
                className="mt-1 w-full rounded-md border border-border bg-card px-2 py-1.5 text-xs text-foreground"
              >
                <option value="">— Choisir le chef —</option>
                {inspecteurs.map(u => (
                  <option key={u.id} value={u.id}>{nomInsp(u)}</option>
                ))}
              </select>
            </label>
            {!readOnly && (
              <button
                type="button"
                onClick={() => onChange(groupes.filter(x => x.id !== g.id))}
                className="btn btn-sm btn-ghost text-danger gap-1 self-end"
                aria-label={`Supprimer le groupe ${g.nom}`}
              >
                <Trash2 className="w-3.5 h-3.5" /> Supprimer
              </button>
            )}
          </div>

          <div>
            <p className="text-[11px] uppercase tracking-wide text-muted-foreground mb-1 flex items-center gap-1">
              <Target className="w-3 h-3" /> Domaines attribués
            </p>
            <div className="flex flex-wrap gap-1.5">
              {listeDomaines.map(d => {
                const actif = g.domaines.includes(d)
                return (
                  <button
                    key={d}
                    type="button"
                    disabled={readOnly}
                    aria-pressed={actif}
                    onClick={() => majGroupe(g.id, { domaines: toggleTableau(g.domaines, d) })}
                    className={`px-2 py-1 rounded-full text-[11px] border transition-colors ${
                      actif ? 'bg-brand text-brand-foreground border-brand' : 'border-border text-foreground/70 hover:border-brand/40'
                    }`}
                  >
                    {d}
                  </button>
                )
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <p className="text-[11px] uppercase tracking-wide text-muted-foreground mb-1">Inspecteurs du groupe</p>
              <div className="flex flex-wrap gap-1.5">
                {inspecteurs.map(u => {
                  const actif = g.membres_ids.includes(u.id) || g.chef_id === u.id
                  return (
                    <button
                      key={u.id}
                      type="button"
                      disabled={readOnly || g.chef_id === u.id}
                      aria-pressed={actif}
                      onClick={() => majGroupe(g.id, { membres_ids: toggleTableau(g.membres_ids, u.id) })}
                      className={`px-2 py-1 rounded-full text-[11px] border transition-colors disabled:opacity-70 ${
                        actif ? 'bg-brand-soft border-brand text-brand' : 'border-border text-foreground/70 hover:border-brand/40'
                      }`}
                    >
                      {nomInsp(u)}{g.chef_id === u.id ? ' (chef)' : ''}
                    </button>
                  )
                })}
              </div>
            </div>
            {afficherExperts && (
            <div>
              <p className="text-[11px] uppercase tracking-wide text-muted-foreground mb-1">Experts externes du groupe</p>
              {experts.length === 0 ? (
                <p className="text-[11px] text-muted-foreground">Aucun expert externe disponible (ajoutez-en ci-dessus).</p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {experts.map(x => {
                    const actif = g.experts_externes.some(e => e.id === x.id)
                    const next = actif
                      ? g.experts_externes.filter(e => e.id !== x.id)
                      : [...g.experts_externes, x]
                    return (
                      <button
                        key={x.id}
                        type="button"
                        disabled={readOnly}
                        aria-pressed={actif}
                        onClick={() => majGroupe(g.id, { experts_externes: next })}
                        className={`px-2 py-1 rounded-full text-[11px] border transition-colors ${
                          actif ? 'bg-warning/20 border-warning text-foreground' : 'border-border text-foreground/70 hover:border-warning/40'
                        }`}
                      >
                        {x.nom}{x.specialite ? ` · ${x.specialite}` : ''}
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
            )}
          </div>
        </div>
      ))}

      {erreurs.length > 0 && (
        <div className="rounded-lg border border-warning/40 bg-warning/10 p-2 text-[11px] text-foreground">
          {erreurs.map((e, i) => <p key={i}>⚠ {e}</p>)}
        </div>
      )}
    </div>
  )
}

export default GroupesVerificationPhase3
