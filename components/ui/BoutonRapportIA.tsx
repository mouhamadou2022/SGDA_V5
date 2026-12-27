// components/ui/BoutonRapportIA.tsx
// Bouton « Rapport IA » réutilisable dans les modules : ouvre une demande
// (format PDF/Word + consigne optionnelle), rédige le rapport à partir des
// données réelles et le télécharge. Page de garde, sommaire, résumé exécutif,
// en-tête ANACIM et pagination sont toujours inclus par le moteur.

'use client'

import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { FileText, Loader2, Sparkles, X } from 'lucide-react'
import { useAppStore } from '@/lib/store'
import { genererRapportIA } from '@/lib/documents/rapportIA'
import { LIBELLES_MODULES_RAPPORT, type ModuleRapportIA } from '@/lib/documents/rapports/donnees'

export interface BoutonRapportIAProps {
  module: ModuleRapportIA
  aerodromeId?: string
  surveillanceId?: string
  /** Libellé du bouton (défaut : « Rapport IA »). */
  libelle?: string
  className?: string
}

export function BoutonRapportIA({
  module,
  aerodromeId,
  surveillanceId,
  libelle = 'Rapport IA',
  className = 'btn btn-sm btn-secondary gap-1.5',
}: BoutonRapportIAProps) {
  const user = useAppStore(s => s.user)
  const [ouvert, setOuvert] = useState(false)
  const [format, setFormat] = useState<'pdf' | 'word' | 'csv'>('pdf')
  const [consigne, setConsigne] = useState('')
  const [chargement, setChargement] = useState(false)
  const [etape, setEtape] = useState('')
  const [erreur, setErreur] = useState<string | null>(null)

  const moduleLibelle = LIBELLES_MODULES_RAPPORT[module] || 'Rapport'
  const role = String((user as any)?.role || '')
  // Rapports institutionnels ANACIM réservés aux rôles internes (les
  // exploitants disposent de leur propre portail).
  const roleAutorise = !role || ['admin', 'inspector', 'inspecteur', 'chef_inspecteur', 'dg_anacim'].includes(role)

  useEffect(() => {
    if (!ouvert) return
    const surTouche = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !chargement) {
        setOuvert(false)
        setErreur(null)
      }
    }
    window.addEventListener('keydown', surTouche)
    return () => window.removeEventListener('keydown', surTouche)
  }, [ouvert, chargement])

  if (!roleAutorise) return null

  const fermer = () => {
    if (chargement) return
    setOuvert(false)
    setErreur(null)
  }

  const generer = async () => {
    setChargement(true)
    setErreur(null)
    setEtape('Collecte des données réelles…')
    try {
      const redacteur = user ? `${user.prenom || ''} ${user.nom || ''}`.trim() : undefined
      const res = await genererRapportIA({
        module,
        aerodromeId,
        surveillanceId,
        instruction: consigne.trim() || undefined,
        format,
        redacteur: redacteur || undefined,
        onProgression: (p) => setEtape(p.label || p.phase || 'Rédaction du rapport…'),
      })
      if (!res.ok) {
        setErreur(res.error || 'Génération du rapport impossible.')
        return
      }
      setOuvert(false)
      setConsigne('')
    } catch (err) {
      setErreur(err instanceof Error ? err.message : 'Génération du rapport impossible.')
    } finally {
      setChargement(false)
      setEtape('')
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => { setOuvert(true); setErreur(null) }}
        className={className}
        title="Rédiger un rapport IA (PDF, Word ou CSV) à partir des données réelles"
      >
        <Sparkles className="w-3.5 h-3.5 text-brand" aria-hidden="true" />
        {libelle}
      </button>

      {ouvert && typeof document !== 'undefined' && createPortal(
        <div
          className="fixed inset-0 z-[1200] flex items-center justify-center bg-black/50 backdrop-blur-sm p-4"
          style={{ position: 'fixed', inset: 0, zIndex: 1200 }}
          role="dialog"
          aria-modal="true"
          aria-label={`Rapport IA — ${moduleLibelle}`}
          onClick={fermer}
        >
          <div
            className="w-full max-w-lg rounded-2xl border border-border bg-card shadow-2xl"
            style={{ maxHeight: '90vh', overflowY: 'auto' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
              <div className="flex items-center gap-2">
                <FileText className="h-4 w-4 text-brand" aria-hidden="true" />
                <h3 className="text-base font-semibold text-foreground">Rapport IA — {moduleLibelle}</h3>
              </div>
              <button type="button" onClick={fermer} disabled={chargement} className="action-button h-8 w-8 p-0" aria-label="Fermer">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4 px-5 py-4">
              <p className="text-xs leading-relaxed text-foreground/75">
                AERORISQ rédige un rapport professionnel adapté au contexte à partir des données réelles de l’application.
                La page de garde, le sommaire, le résumé exécutif, l’en-tête ANACIM et la numérotation des pages sont inclus automatiquement.
              </p>

              <div>
                <span className="text-xs font-medium text-foreground">Format</span>
                <div className="mt-1 flex flex-wrap gap-2">
                  {(['pdf', 'word', 'csv'] as const).map(f => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setFormat(f)}
                      disabled={chargement}
                      className={`rounded-lg border px-3 py-1.5 text-sm ${format === f ? 'border-brand bg-brand/10 font-medium text-foreground' : 'border-border text-foreground/70'}`}
                    >
                      {f === 'pdf' ? 'PDF' : f === 'word' ? 'Word (.docx)' : 'CSV (.csv)'}
                    </button>
                  ))}
                </div>
              </div>

              <label className="block">
                <span className="text-xs font-medium text-foreground">Consigne pour l’IA (optionnel)</span>
                <textarea
                  value={consigne}
                  onChange={(e) => setConsigne(e.target.value)}
                  disabled={chargement}
                  rows={4}
                  placeholder="Ex. : synthèse pour le DG, insister sur les écarts critiques et le plan d’actions à 30 jours."
                  className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
                />
              </label>

              {chargement && (
                <p className="flex items-center gap-2 text-xs text-foreground/75" role="status" aria-live="polite">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  {etape || 'Rédaction du rapport…'}
                </p>
              )}
              {erreur && (
                <p className="rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-foreground" role="alert">
                  {erreur}
                </p>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-border px-5 py-3">
              <button type="button" onClick={fermer} disabled={chargement} className="btn btn-sm btn-secondary">
                Annuler
              </button>
              <button type="button" onClick={generer} disabled={chargement} className="btn btn-sm btn-primary gap-1.5">
                {chargement ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Sparkles className="h-4 w-4" aria-hidden="true" />}
                {chargement ? 'Génération…' : `Générer le rapport ${format === 'word' ? 'Word' : format === 'csv' ? 'CSV' : 'PDF'}`}
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  )
}
