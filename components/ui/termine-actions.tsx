'use client'


import { AerorisqMark } from '@/components/ui/AerorisqMark'
// components/ui/termine-actions.tsx
// Actions disponibles sur un élément terminé : explication IA détaillée à la
// demande (sourcée sur les données réelles, jamais automatique) et ouverture
// de la fiche correspondante dans le Registre officiel.

import React, { useId, useState } from 'react'
import { ExternalLink, Loader2, Sparkles } from 'lucide-react'
import type { RegistreEntry } from '@/lib/store'
import { registreAgent } from '@/lib/ia/agents/registreAgent'
import { Markdown } from '@/components/ui/markdown'

export function TermineActions({
  entry,
  onOuvrirRegistre,
  libelleRegistre = 'Ouvrir au registre',
}: {
  entry: RegistreEntry
  onOuvrirRegistre?: () => void
  libelleRegistre?: string
}) {
  const [chargement, setChargement] = useState(false)
  const [texte, setTexte] = useState<string | null>(null)
  const [source, setSource] = useState<'ia' | 'deterministe' | 'indisponible' | null>(null)
  const [erreur, setErreur] = useState<string | null>(null)
  const [ouvert, setOuvert] = useState(false)
  const idPanneau = useId()

  const demander = async () => {
    if (chargement) return
    if (texte) {
      setOuvert(o => !o)
      return
    }
    setChargement(true)
    setErreur(null)
    try {
      const res = await registreAgent.explain({
        entry,
        sujet: entry.type === 'surveillance' ? 'surveillance' : 'archivage',
        question: `Explique-moi en détail cet élément terminé (${entry.reference} — ${entry.titre}) : ce qui a été fait, les acteurs et preuves, le résultat final, et ce qu'il faut retenir pour la suite.`,
      })
      if (res.ok && res.texte) {
        setTexte(res.texte)
        setSource(res.source)
        setOuvert(true)
      } else {
        setErreur(res.texte || 'Explication IA indisponible.')
      }
    } catch (err) {
      setErreur(err instanceof Error ? err.message : 'Explication IA indisponible.')
    } finally {
      setChargement(false)
    }
  }

  return (
    <div className="rounded-lg border border-brand/20 bg-brand-soft/20 p-2">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => { void demander() }}
          disabled={chargement}
          aria-expanded={texte ? ouvert : undefined}
          aria-controls={idPanneau}
          className="btn btn-secondary btn-sm gap-1.5"
        >
          {chargement
            ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            : texte ? <Sparkles className="h-3.5 w-3.5" aria-hidden="true" /> : <AerorisqMark className="h-3.5 w-3.5" aria-hidden="true" />}
          {chargement ? 'Analyse en cours…' : texte ? (ouvert ? 'Masquer l’explication' : 'Afficher l’explication') : 'Expliquer avec AERORISQ'}
        </button>
        {onOuvrirRegistre && (
          <button type="button" onClick={onOuvrirRegistre} className="btn btn-primary btn-sm gap-1.5">
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            {libelleRegistre}
          </button>
        )}
        <span className="text-[11px] text-foreground/55">
          Explication d’aide à la lecture — ne remplace pas la décision ou le document officiel.
        </span>
      </div>
      {erreur && <p role="alert" className="mt-2 text-xs text-danger">{erreur}</p>}
      {texte && ouvert && (
        <div id={idPanneau} role="status" aria-live="polite" className="mt-2 rounded-lg border border-border bg-card p-3">
          {source === 'deterministe' && (
            <p className="mb-2 text-[11px] text-foreground/55">
              Synthèse locale générée à partir des données réelles (IA externe indisponible).
            </p>
          )}
          <div className="max-h-80 overflow-y-auto text-sm">
            <Markdown texte={texte} className="text-sm" />
          </div>
        </div>
      )}
    </div>
  )
}
