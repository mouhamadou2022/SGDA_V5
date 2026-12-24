'use client'

import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, CheckCircle2, FilePen, Info, Loader2, X } from 'lucide-react'
import type { ReponseConfigurationOnlyOffice } from '@/lib/onlyoffice/types'

interface EvenementOnlyOffice {
  data?: {
    errorDescription?: string
  } | boolean | string | number
}

const SCRIPTS_CHARGES = new Map<string, Promise<void>>()

function chargerApiOnlyOffice(documentServerUrl: string): Promise<void> {
  const base = documentServerUrl.trim().replace(/\/+$/, '')
  const src = `${base}/web-apps/apps/api/documents/api.js`
  const existant = SCRIPTS_CHARGES.get(src)
  if (existant) return existant

  const promesse = new Promise<void>((resolve, reject) => {
    if (typeof window === 'undefined') {
      reject(new Error('ONLYOFFICE ne peut être chargé que dans le navigateur.'))
      return
    }
    if ((window as unknown as { DocsAPI?: { DocEditor?: unknown } }).DocsAPI?.DocEditor) {
      resolve()
      return
    }
    const script = document.createElement('script')
    script.src = src
    script.async = true
    script.onload = () => resolve()
    script.onerror = () => {
      SCRIPTS_CHARGES.delete(src)
      reject(new Error(
        `Impossible de joindre le serveur ONLYOFFICE (${base}). Vérifiez ONLYOFFICE_DOCUMENT_SERVER_URL et que le Document Server est démarré.`,
      ))
    }
    document.body.appendChild(script)
  })
  SCRIPTS_CHARGES.set(src, promesse)
  return promesse
}

export interface OnlyOfficeEditeurModalProps {
  session: ReponseConfigurationOnlyOffice
  onClose: () => void
}

/**
 * Éditeur Word avancé ONLYOFFICE dans une fenêtre plein écran SGDA.
 * La configuration (et le JWT) est construite par le serveur ; les événements
 * sont attachés côté client (comme dans l'intégration officielle).
 */
export function OnlyOfficeEditeurModal({ session, onClose }: OnlyOfficeEditeurModalProps) {
  const [conteneurId] = useState(() => `onlyoffice-editeur-${Math.random().toString(36).slice(2)}`)
  const [chargement, setChargement] = useState(true)
  const [erreur, setErreur] = useState<string | null>(null)
  const [modifie, setModifie] = useState(false)
  const modifieRef = useRef(false)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  modifieRef.current = modifie

  useEffect(() => {
    let annule = false
    let editeur: { destroyEditor?: () => void } | null = null
    setChargement(true)
    setErreur(null)
    setModifie(false)

    chargerApiOnlyOffice(session.documentServerUrl)
      .then(() => {
        if (annule) return
        const DocsAPI = (window as unknown as {
          DocsAPI?: { DocEditor: new (id: string, config: Record<string, unknown>) => { destroyEditor?: () => void } }
        }).DocsAPI
        if (!DocsAPI?.DocEditor) {
          throw new Error('API ONLYOFFICE indisponible après chargement du script.')
        }
        editeur = new DocsAPI.DocEditor(conteneurId, {
          ...session.config,
          events: {
            onDocumentReady: () => {
              if (!annule) setChargement(false)
            },
            onDocumentStateChange: (evenement: EvenementOnlyOffice) => {
              if (!annule) setModifie(Boolean(evenement?.data))
            },
            onError: (evenement: EvenementOnlyOffice) => {
              if (annule) return
              const data = evenement?.data
              const description = typeof data === 'object' && data && 'errorDescription' in data
                ? String(data.errorDescription || '')
                : ''
              setErreur(description || 'ONLYOFFICE a signalé une erreur pendant l’édition du document.')
              setChargement(false)
            },
            onRequestClose: () => {
              if (modifieRef.current) {
                const confirme = window.confirm(
                  'Des modifications sont en cours. Fermer l’éditeur ? ONLYOFFICE enregistre automatiquement le document dans l’historique SGDA.',
                )
                if (!confirme) return
              }
              onCloseRef.current()
            },
          },
        })
      })
      .catch((error: unknown) => {
        if (annule) return
        setErreur(error instanceof Error ? error.message : 'Impossible de charger l’éditeur ONLYOFFICE.')
        setChargement(false)
      })

    return () => {
      annule = true
      try { editeur?.destroyEditor?.() } catch { /* éditeur déjà détruit */ }
    }
  }, [session, conteneurId])

  const fermer = () => {
    if (modifie && !window.confirm(
      'Des modifications sont en cours. Fermer l’éditeur ? ONLYOFFICE enregistre automatiquement le document dans l’historique SGDA.',
    )) {
      return
    }
    onClose()
  }

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Édition Word avancée ONLYOFFICE"
    >
      <div className="flex h-[95vh] w-full max-w-[1600px] flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex flex-wrap items-center gap-3 border-b border-gray-200 px-4 py-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-soft">
            <FilePen className="h-4 w-4 text-brand" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-sm font-bold text-foreground">Édition Word avancée — ONLYOFFICE</h2>
            <p className="truncate text-[11px] text-muted-foreground">
              Version de travail v{session.version} · suivi des modifications, commentaires et mise en forme complète
            </p>
          </div>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium ${
              erreur
                ? 'bg-danger/10 text-danger'
                : chargement
                  ? 'bg-gray-100 text-gray-600'
                  : modifie
                    ? 'bg-warning/10 text-warning'
                    : 'bg-success/10 text-success'
            }`}
            role="status"
            aria-live="polite"
          >
            {erreur ? (
              <AlertTriangle className="h-3 w-3" />
            ) : chargement ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : modifie ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <CheckCircle2 className="h-3 w-3" />
            )}
            {erreur
              ? 'Erreur'
              : chargement
                ? 'Chargement…'
                : modifie
                  ? 'Modifications en cours…'
                  : 'Synchronisé avec SGDA'}
          </span>
          <button
            type="button"
            onClick={fermer}
            className="btn btn-secondary btn-sm gap-1.5 text-[11px]"
            title="Fermer l’éditeur (sauvegarde automatique)"
          >
            <X className="h-3.5 w-3.5" />
            Fermer
          </button>
        </div>

        <div className="flex items-start gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2 text-[11px] text-amber-900">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <p>
            Chaque sauvegarde ONLYOFFICE crée une nouvelle version téléchargeable dans l’historique SGDA.
            Le rapport structuré et les annexes AERORISQ restent conservés en parallèle.
          </p>
        </div>

        <div className="relative flex-1 bg-gray-100">
          <div id={conteneurId} className="h-full w-full" />
          {chargement && !erreur && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-white/85">
              <Loader2 className="h-8 w-8 animate-spin text-brand" />
              <p className="text-sm font-medium text-foreground">Chargement de l’éditeur ONLYOFFICE…</p>
              <p className="text-xs text-muted-foreground">Connexion au serveur documentaire et ouverture du rapport.</p>
            </div>
          )}
          {erreur && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-white/95 px-6 text-center">
              <AlertTriangle className="h-8 w-8 text-danger" />
              <p className="max-w-xl text-sm font-semibold text-foreground">L’éditeur ONLYOFFICE n’a pas pu s’ouvrir</p>
              <p className="max-w-xl text-xs text-muted-foreground">{erreur}</p>
              <button type="button" onClick={onClose} className="btn btn-secondary btn-sm mt-2 text-xs">
                Fermer
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
