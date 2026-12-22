'use client'

// components/modules/certification/ExpertsExternesPhase3.tsx
// Phase 3 de certification : appui d'experts externes. Ils participent à la
// vérification sur site dans les groupes, disposent d'un accès temporaire
// ouvert au lancement de la surveillance et clôturé à la signature du rapport
// final. Composant contrôlé, réutilisable et isolé du module parent.

import { useState } from 'react'
import { Plus, X, Users, KeyRound, Clock } from 'lucide-react'
import { useAppStore } from '@/lib/store'
import type { ExpertExterne } from '@/lib/certification/expertsExternes'

interface Props {
  experts: ExpertExterne[]
  onChange: (experts: ExpertExterne[]) => void
  readOnly?: boolean
}

export function ExpertsExternesPhase3({ experts, onChange, readOnly = false }: Props) {
  const [nom, setNom] = useState('')
  const [specialite, setSpecialite] = useState('')
  const [organisme, setOrganisme] = useState('')
  const codesAcces = useAppStore(s => s.codesAcces)

  const codeComplet = (expert: ExpertExterne): string | null => {
    const acces = expert.acces_temporaire
    if (!acces || acces.statut !== 'actif') return null
    const code = codesAcces.find(c =>
      c.code_type === 'EX'
      && c.statut === 'actif'
      && String(c.email || '').trim().toLowerCase() === acces.email.trim().toLowerCase()
    )
    return code?.code || null
  }

  const ajouter = () => {
    const n = nom.trim()
    if (!n) return
    const id = `ext-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
    onChange([
      ...experts,
      {
        id,
        nom: n,
        ...(specialite.trim() ? { specialite: specialite.trim() } : {}),
        ...(organisme.trim() ? { organisme: organisme.trim() } : {}),
      },
    ])
    setNom('')
    setSpecialite('')
    setOrganisme('')
  }

  return (
    <div className="p-4 bg-card border border-border rounded-xl" data-module="experts-externes-phase3">
      <p className="filter-label mb-1 flex items-center gap-1.5">
        <Users className="w-3.5 h-3.5" /> Experts externes (appui ANACIM)
      </p>
      <p className="text-xs text-muted-foreground mb-3">
        Ils participent à la vérification sur site et signent le rapport final. Un accès temporaire est ouvert au lancement de la surveillance de phase 3 et clôturé automatiquement à la signature du rapport final.
      </p>

      {!readOnly && (
        <div className="grid grid-cols-1 md:grid-cols-[1.2fr_1fr_1fr_auto] gap-2">
          <input
            aria-label="Nom de l’expert externe"
            value={nom}
            onChange={e => setNom(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); ajouter() } }}
            placeholder="Nom de l’expert"
            className="rounded-lg border border-border bg-card px-2 py-1.5 text-xs text-foreground"
          />
          <input
            aria-label="Spécialité de l’expert externe"
            value={specialite}
            onChange={e => setSpecialite(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); ajouter() } }}
            placeholder="Spécialité (optionnel)"
            className="rounded-lg border border-border bg-card px-2 py-1.5 text-xs text-foreground"
          />
          <input
            aria-label="Organisme de l’expert externe"
            value={organisme}
            onChange={e => setOrganisme(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); ajouter() } }}
            placeholder="Organisme (optionnel)"
            className="rounded-lg border border-border bg-card px-2 py-1.5 text-xs text-foreground"
          />
          <button type="button" onClick={ajouter} className="btn btn-sm btn-secondary gap-1">
            <Plus className="w-3.5 h-3.5" /> Ajouter
          </button>
        </div>
      )}

      {experts.length === 0 ? (
        <p className="text-xs text-muted-foreground mt-2">Aucun expert externe ajouté.</p>
      ) : (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {experts.map(x => (
            <span
              key={x.id}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-full border border-warning/40 bg-warning/10 text-[11px] text-foreground"
            >
              <span className="font-medium">{x.nom}</span>
              {x.specialite && <span className="text-muted-foreground">· {x.specialite}</span>}
              {x.organisme && <span className="text-muted-foreground">· {x.organisme}</span>}
              {!readOnly && (
                <button
                  type="button"
                  onClick={() => onChange(experts.filter(e => e.id !== x.id))}
                  aria-label={`Retirer ${x.nom}`}
                  title="Retirer"
                  className="ml-0.5 hover:text-danger"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </span>
          ))}
        </div>
      )}

      {experts.some(x => x.acces_temporaire) && (
        <div className="mt-3 pt-3 border-t border-border space-y-1.5">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground flex items-center gap-1">
            <KeyRound className="w-3 h-3" /> Accès temporaires de mission
          </p>
          {experts.filter(x => x.acces_temporaire).map(x => {
            const acces = x.acces_temporaire!
            const actif = acces.statut === 'actif' && !acces.fin_le
            const code = codeComplet(x)
            return (
              <div
                key={`acces-${x.id}`}
                className={`flex items-center justify-between gap-2 flex-wrap text-[11px] px-2 py-1.5 rounded-lg border ${
                  actif ? 'border-success/30 bg-success/5' : 'border-border bg-muted/30'
                }`}
              >
                <span className="font-medium text-foreground">{x.nom}</span>
                {actif ? (
                  <span className="flex items-center gap-1.5 text-foreground">
                    <Clock className="w-3 h-3 text-success" />
                    Code d’accès :{' '}
                    <code className="font-mono font-semibold tracking-wide">{code || acces.code_partiel}</code>
                    <span className="text-muted-foreground">· valable jusqu’à la signature du rapport final</span>
                  </span>
                ) : (
                  <span className="text-muted-foreground">
                    Accès clôturé{acces.fin_le ? ` le ${new Date(acces.fin_le).toLocaleDateString('fr-FR')}` : ''}{acces.motif ? ` — ${acces.motif}` : ''}
                  </span>
                )}
              </div>
            )
          })}
        </div>
      )}
      {experts.length > 0 && !experts.some(x => x.acces_temporaire) && (
        <p className="mt-2 text-[11px] text-muted-foreground flex items-center gap-1">
          <KeyRound className="w-3 h-3" /> Les accès temporaires seront générés au lancement de la surveillance de certification.
        </p>
      )}
    </div>
  )
}

export default ExpertsExternesPhase3
