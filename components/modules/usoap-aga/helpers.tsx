'use client'

// components/modules/usoap-aga/helpers.tsx
// Utilitaires partagés par les espaces du module USOAP CMA – AGA.
// Toutes les données viennent des API serveur /api/usoap/* (aucun ajout au store
// global) ; les écritures restent contrôlées côté serveur par les rôles.

import React, { ReactNode } from 'react'
import { authFetch } from '@/lib/api/authFetch'
import { Badge } from '@/components/ui/badge'

export interface EspaceUsoapProps {
  cycleId: string | null
  cycle: any | null
  cycles: any[]
  role: string
  estAdmin: boolean
  utilisateurId: string
  onCycleChange: (id: string) => void
  onNaviguer: (espace: string) => void
  rafraichirCycles?: () => void
  onImporte?: () => void
}

export async function appelApi<T = any>(chemin: string, init?: RequestInit): Promise<T> {
  const url = `/api/usoap/${chemin.replace(/^\/+/, '')}`
  const rep = await authFetch(url, init)
  const texte = await rep.text()
  let donnees: any = null
  if (texte) {
    try { donnees = JSON.parse(texte) } catch { donnees = { error: texte } }
  }
  if (!rep.ok) {
    const message = donnees?.error || `Erreur HTTP ${rep.status}`
    const code = donnees?.code ? ` (${donnees.code})` : ''
    throw new Error(`${message}${code}`)
  }
  return donnees as T
}

export function envoyerJson<T = any>(chemin: string, method: 'POST' | 'PATCH' | 'PUT' | 'DELETE', body: unknown): Promise<T> {
  return appelApi<T>(chemin, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}

export function envoyerMultipart<T = any>(chemin: string, formData: FormData, method: 'POST' = 'POST'): Promise<T> {
  return appelApi<T>(chemin, { method, body: formData })
}

export function formatDate(valeur?: string | null): string {
  if (!valeur) return '—'
  const s = String(valeur)
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10)
  const d = new Date(s)
  if (Number.isNaN(d.getTime())) return s
  return d.toLocaleDateString('fr-FR')
}

function dateUtc(valeur?: string | null): Date | null {
  if (!valeur) return null
  const s = String(valeur).slice(0, 10)
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!m) return null
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])))
}

function jourMoisFr(d: Date): string {
  return d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', timeZone: 'UTC' })
}

/**
 * Période lisible à la française : « 11 au 21 février 2019 »,
 * « 17 au 24 avril 2024 » ou « 28 décembre 2026 au 4 janvier 2027 ».
 */
export function formatPeriode(debut?: string | null, fin?: string | null): string {
  const d = dateUtc(debut)
  const f = dateUtc(fin || debut)
  if (!d && !f) return '-'
  if (!d) return f!.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
  if (!f) return d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
  if (d.getUTCFullYear() === f.getUTCFullYear() && d.getUTCMonth() === f.getUTCMonth() && d.getUTCDate() === f.getUTCDate()) {
    return `${f.getUTCDate()} ${f.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' })}`
  }
  if (d.getUTCFullYear() === f.getUTCFullYear() && d.getUTCMonth() === f.getUTCMonth()) {
    return `${d.getUTCDate()} au ${f.getUTCDate()} ${f.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' })}`
  }
  if (d.getUTCFullYear() === f.getUTCFullYear()) {
    return `${jourMoisFr(d)} au ${jourMoisFr(f)} ${f.getUTCFullYear()}`
  }
  const long = (x: Date) => x.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
  return `${long(d)} au ${long(f)}`
}

export function formatDateHeure(valeur?: string | null): string {
  if (!valeur) return '—'
  const d = new Date(String(valeur))
  if (Number.isNaN(d.getTime())) return String(valeur)
  return d.toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })
}

export function pourcentage(valeur?: number | string | null): string {
  if (valeur === null || valeur === undefined || valeur === '') return 'N/D'
  const n = Number(valeur)
  if (!Number.isFinite(n)) return 'N/D'
  return `${n.toFixed(1).replace('.0', '')} %`
}

export function texteCourt(valeur?: string | null, max = 140): string {
  const t = String(valeur || '').replace(/\s+/g, ' ').trim()
  return t.length > max ? `${t.slice(0, max)}…` : t
}

export const classesTable = {
  th: 'text-left text-xs font-semibold uppercase tracking-wide text-foreground/60 px-3 py-2 border-b border-border bg-muted/30',
  td: 'px-3 py-2 border-b border-border/60 align-top text-foreground',
  table: 'w-full text-sm border-collapse',
}

export const classesFocus = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-background'

export function Chargement({ label = 'Chargement…' }: { label?: string }) {
  return (
    <div className="flex items-center gap-2 text-sm text-foreground/60 py-6" role="status" aria-live="polite" aria-busy="true">
      <span className="inline-block h-4 w-4 rounded-full border-2 border-brand border-t-transparent animate-spin" aria-hidden="true" />
      {label}
    </div>
  )
}

export function BlocErreur({ message, onRetry }: { message: string; onRetry?: () => void }) {
  if (!message) return null
  return (
    <div className="rounded-lg border border-danger/30 bg-danger/5 px-4 py-3 text-sm text-danger flex items-start justify-between gap-3" role="alert" aria-live="assertive">
      <span className="whitespace-pre-wrap">{message}</span>
      {onRetry && (
        <button type="button" className={`btn btn-secondary btn-sm shrink-0 ${classesFocus}`} onClick={onRetry}>
          Réessayer
        </button>
      )}
    </div>
  )
}

export function BlocSucces({ message }: { message: string }) {
  if (!message) return null
  return (
    <div className="rounded-lg border border-success/30 bg-success/5 px-4 py-3 text-sm text-success" role="status" aria-live="polite">
      {message}
    </div>
  )
}

export function Vide({ message = 'Aucune donnée enregistrée.' }: { message?: string }) {
  return <div className="text-sm text-foreground/55 py-5 text-center" role="status">{message}</div>
}

export function BadgeOfficiel() {
  return <Badge variant="success">Officiel OACI</Badge>
}

export function BadgeInterne() {
  return <Badge variant="warning">Estimation interne AERORISQ — non officielle OACI</Badge>
}

export function TableSimple({ colonnes, children, ariaLabel }: { colonnes: string[]; children: ReactNode; ariaLabel?: string }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-border">
      <table className={classesTable.table} aria-label={ariaLabel}>
        <thead>
          <tr>
            {colonnes.map(c => (
              <th key={c} className={classesTable.th} scope="col">{c}</th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  )
}

export function Champ({ label, children, aide }: { label: string; children: ReactNode; aide?: string }) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span className="font-medium text-foreground">{label}</span>
      {children}
      {aide && <span className="text-xs text-foreground/55">{aide}</span>}
    </label>
  )
}

export const classesInput = 'form-input w-full'
export const classesTextarea = 'form-input w-full min-h-[72px] py-2'

export function SelecteurMultiplePq({
  pq,
  selection,
  onChange,
  recherche,
}: {
  pq: Array<{ id: string; numero_affiche?: string; question_texte?: string; ec_code?: string; ppq?: boolean }>
  selection: string[]
  onChange: (ids: string[]) => void
  recherche?: string
}) {
  const q = (recherche || '').toLowerCase().trim()
  const visibles = pq.filter(p => {
    if (!q) return true
    return `${p.numero_affiche || ''} ${p.question_texte || ''} ${p.ec_code || ''}`.toLowerCase().includes(q)
  })
  const basculer = (id: string) => {
    onChange(selection.includes(id) ? selection.filter(x => x !== id) : [...selection, id])
  }
  return (
    <div className="rounded-lg border border-border max-h-64 overflow-y-auto divide-y divide-border/60" role="group" aria-label="Sélection des PQ">
      {visibles.length === 0 && <div className="px-3 py-2 text-xs text-foreground/55">Aucune PQ ne correspond.</div>}
      {visibles.map(p => (
        <label key={p.id} className="flex items-start gap-2 px-3 py-2 text-sm cursor-pointer hover:bg-muted/30 focus-within:bg-brand/5">
          <input
            type="checkbox"
            className={`mt-1 ${classesFocus}`}
            checked={selection.includes(p.id)}
            onChange={() => basculer(p.id)}
          />
          <span>
            <span className="font-semibold text-foreground">{p.numero_affiche || p.id}</span>
            {p.ec_code && <span className="ml-2 text-xs text-foreground/60">{p.ec_code}</span>}
            {p.ppq && <span className="ml-1 text-[11px] font-semibold text-brand">PPQ</span>}
            <span className="block text-xs text-foreground/70">{texteCourt(p.question_texte, 150)}</span>
          </span>
        </label>
      ))}
    </div>
  )
}
