// components/modules/parametres/BrandingPdfPanel.tsx
// Marque avancée : identité des rapports PDF (en-tête institutionnel, logo,
// mention de confidentialité, pied de page). Édité par l'admin uniquement.

'use client'

import { useEffect, useRef, useState } from 'react'
import { FileText, Image as ImageIcon, Save, RotateCcw, CheckCircle2, AlertTriangle, Info, Trash2 } from 'lucide-react'
import type { AuthUser } from '@/lib/auth'
import { useAppStore } from '@/lib/store'
import { Card } from '@/components/ui/card'
import { fetchAppSetting, saveAppSetting } from '@/lib/datastore'
import {
  BRANDING_SETTING_KEY,
  DEFAULT_BRANDING_PDF,
  appliquerBranding,
  ecrireBrandingCache,
  lireBrandingCache,
  normaliserBranding,
  validerBranding,
  type BrandingPdf,
} from '@/lib/parametres/branding'

type StatutSync = 'idle' | 'enregistrement' | 'serveur' | 'local'

export function BrandingPdfPanel({ user }: { user: AuthUser }) {
  const addAuditLog = useAppStore(s => s.addAuditLog)
  const [saved, setSaved] = useState<BrandingPdf>(() => lireBrandingCache())
  const [draft, setDraft] = useState<BrandingPdf>(() => lireBrandingCache())
  const [erreurs, setErreurs] = useState<string[]>([])
  const [statut, setStatut] = useState<StatutSync>('idle')
  const fileRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    let actif = true
    fetchAppSetting<unknown>(BRANDING_SETTING_KEY)
      .then((res) => {
        if (!actif || res.error || !res.data) return
        const branding = appliquerBranding(res.data)
        setSaved(branding)
        setDraft(branding)
      })
      .catch(() => { /* hors-ligne : cache local */ })
    return () => { actif = false }
  }, [])

  const modifier = (key: keyof BrandingPdf, valeur: string) => {
    setDraft(d => ({ ...d, [key]: valeur }))
    setStatut('idle')
  }

  const chargerLogo = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setErreurs([])
    if (!/^image\/(png|jpeg)$/i.test(file.type)) {
      setErreurs(['Le logo doit être une image PNG ou JPEG.'])
      return
    }
    if (file.size > 250 * 1024) {
      setErreurs(['Le logo dépasse 250 Ko : utilisez une image plus légère.'])
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : ''
      if (!dataUrl) { setErreurs(['Impossible de lire le logo sélectionné.']); return }
      setDraft(d => ({ ...d, logoDataUrl: dataUrl }))
      setStatut('idle')
    }
    reader.onerror = () => setErreurs(['Impossible de lire le logo sélectionné.'])
    reader.readAsDataURL(file)
  }

  const enregistrer = async () => {
    const aValider = normaliserBranding(draft)
    const validation = validerBranding({ ...aValider, logoDataUrl: draft.logoDataUrl })
    if (validation.length > 0) { setErreurs(validation); return }
    setErreurs([])
    setStatut('enregistrement')
    const next = ecrireBrandingCache(aValider)
    setSaved(next)
    setDraft(next)
    const res = await saveAppSetting(BRANDING_SETTING_KEY, next, user?.id || null)
      .catch(() => ({ error: 'offline' }))
    setStatut(res.error ? 'local' : 'serveur')
    addAuditLog({
      utilisateur_id: user?.id || '',
      utilisateur_nom: `${user?.prenom || ''} ${user?.nom || ''}`.trim() || user?.email || 'Administrateur',
      utilisateur_role: user?.role || 'admin',
      action: 'modification',
      module: 'parametres',
      entite_type: 'parametres_branding_pdf',
      entite_id: BRANDING_SETTING_KEY,
      entite_nom: 'Identité des rapports PDF',
      details: { nomOrganisme: next.nomOrganisme, logo: Boolean(next.logoDataUrl), piedPage: Boolean(next.piedPage) },
    })
  }

  const reinitialiser = () => {
    setDraft({ ...DEFAULT_BRANDING_PDF })
    setErreurs([])
    setStatut('idle')
  }

  const modifie = JSON.stringify(draft) !== JSON.stringify(saved)

  return (
    <Card icon={<FileText className="w-4 h-4 text-brand" aria-hidden="true" />} title="Identité des rapports PDF">
      <div className="space-y-4">
        <p className="flex items-start gap-2 text-xs text-foreground/70">
          <Info className="w-4 h-4 text-brand mt-0.5 shrink-0" aria-hidden="true" />
          <span>
            Ces mentions remplacent l’en-tête institutionnel sur la page de garde des rapports PDF générés par la
            bibliothèque commune (surveillance, événements, registres, certification, homologation, monitoring ML…).
            La couleur d’accent de l’application est également reportée sur l’accent des rapports.
          </span>
        </p>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <label className="block">
            <span className="block text-xs font-medium text-foreground mb-1">Nom court de l’organisme</span>
            <input type="text" value={draft.nomOrganisme} maxLength={80}
              onChange={e => modifier('nomOrganisme', e.target.value)}
              className="form-input w-full text-sm" placeholder="ANACIM" />
          </label>
          <label className="block">
            <span className="block text-xs font-medium text-foreground mb-1">Pied de page complémentaire (optionnel)</span>
            <input type="text" value={draft.piedPage} maxLength={220}
              onChange={e => modifier('piedPage', e.target.value)}
              className="form-input w-full text-sm" placeholder="Ex. : Direction de la Navigation Aérienne — Dakar" />
          </label>
          <label className="block md:col-span-2">
            <span className="block text-xs font-medium text-foreground mb-1">Ligne institutionnelle 1 (page de garde)</span>
            <input type="text" value={draft.ligneInstitutionnelle1} maxLength={140}
              onChange={e => modifier('ligneInstitutionnelle1', e.target.value)}
              className="form-input w-full text-sm" />
          </label>
          <label className="block md:col-span-2">
            <span className="block text-xs font-medium text-foreground mb-1">Ligne institutionnelle 2 (page de garde)</span>
            <input type="text" value={draft.ligneInstitutionnelle2} maxLength={180}
              onChange={e => modifier('ligneInstitutionnelle2', e.target.value)}
              className="form-input w-full text-sm" />
          </label>
          <label className="block md:col-span-2">
            <span className="block text-xs font-medium text-foreground mb-1">Mention de confidentialité (bas de page de garde)</span>
            <input type="text" value={draft.mentionConfidentialite} maxLength={160}
              onChange={e => modifier('mentionConfidentialite', e.target.value)}
              className="form-input w-full text-sm" />
          </label>
        </div>

        <div className="rounded-lg border border-border p-3">
          <p className="text-sm font-medium text-foreground flex items-center gap-1.5">
            <ImageIcon className="w-4 h-4 text-brand" aria-hidden="true" /> Logo institutionnel (optionnel)
          </p>
          <p className="text-xs text-foreground/70 mt-1">
            PNG ou JPEG, 250 Ko maximum. Affiché en haut de la page de garde des rapports PDF.
          </p>
          <div className="flex flex-wrap items-center gap-3 mt-3">
            <input ref={fileRef} type="file" accept="image/png,image/jpeg" className="sr-only"
              onChange={chargerLogo} aria-label="Choisir un logo PNG ou JPEG" />
            <button type="button" onClick={() => fileRef.current?.click()} className="btn btn-secondary btn-sm gap-1.5">
              <ImageIcon className="w-4 h-4" aria-hidden="true" /> Choisir un logo
            </button>
            {draft.logoDataUrl && (
              <>
                <img src={draft.logoDataUrl} alt="Aperçu du logo" className="h-12 w-auto rounded border border-border bg-white p-1" />
                <button type="button" onClick={() => { setDraft(d => ({ ...d, logoDataUrl: '' })); setStatut('idle') }}
                  className="btn btn-ghost btn-sm gap-1.5 text-foreground">
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" /> Retirer
                </button>
              </>
            )}
          </div>
        </div>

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
            {statut === 'enregistrement' ? 'Enregistrement…' : 'Enregistrer l’identité PDF'}
          </button>
          <button type="button" onClick={() => { setDraft(saved); setErreurs([]); setStatut('idle') }} disabled={!modifie || statut === 'enregistrement'} className="btn btn-secondary btn-sm">
            Annuler
          </button>
          <button type="button" onClick={reinitialiser} disabled={statut === 'enregistrement'} className="btn btn-secondary btn-sm gap-1.5">
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" /> Valeurs par défaut
          </button>
        </div>

        {statut !== 'idle' && (
          <p role="status" aria-live="polite" className={`flex items-center gap-1.5 text-xs ${statut === 'local' ? 'text-warning' : 'text-success'}`}>
            {statut === 'local'
              ? <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
              : statut === 'serveur'
                ? <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                : null}
            {statut === 'local'
              ? 'Serveur momentanément indisponible : identité PDF conservée sur ce poste.'
              : statut === 'serveur'
                ? 'Identité PDF enregistrée et synchronisée.'
                : 'Enregistrement en cours…'}
          </p>
        )}
      </div>
    </Card>
  )
}

export default BrandingPdfPanel
