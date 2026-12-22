'use client'

// components/modules/agents/RechercheSourcesAerorisq.tsx
// Recherche multi-documents sourcée (Knowledge Layer) avec preuves
// cliquables : document, version, référence, section/page, extrait et lien
// direct vers le document du Kit. Réservée aux rôles IA ANACIM.

import { useState } from 'react'
import { BookOpen, Check, Copy, ExternalLink, FileText, Search, Loader2 } from 'lucide-react'
import { Card } from '@/components/ui/card'
import { authFetch } from '@/lib/api/authFetch'
import { DOMAINES_SURVEILLANCE } from '@/lib/domaines'
import type { PreuveSource } from '@/lib/ia/rag/preuves'

interface ReponseRecherche {
  preuves?: PreuveSource[]
  moteur?: string
  stats?: { documents?: number; candidats?: number; dureeMs?: number }
  error?: string
}

export default function RechercheSourcesAerorisq() {
  const [requete, setRequete] = useState('')
  const [domaine, setDomaine] = useState('')
  const [chargement, setChargement] = useState(false)
  const [erreur, setErreur] = useState<string | null>(null)
  const [preuves, setPreuves] = useState<PreuveSource[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  const [moteur, setMoteur] = useState<string | null>(null)
  const [stats, setStats] = useState<NonNullable<ReponseRecherche['stats']> | null>(null)
  const [copie, setCopie] = useState<string | null>(null)
  const [rechercheFaite, setRechercheFaite] = useState(false)

  const lancer = async () => {
    const q = requete.trim()
    if (q.length < 2) { setErreur('Saisissez une recherche (2 caractères minimum).'); return }
    setChargement(true)
    setErreur(null)
    setCopie(null)
    try {
      const res = await authFetch('/api/ia/rag/rechercher', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requete: q,
          domaines: domaine ? [domaine] : [],
          maxChunks: 10,
          maxChars: 9000,
        }),
      })
      const json = await res.json().catch(() => ({})) as ReponseRecherche
      if (!res.ok) throw new Error(json.error || `Erreur HTTP ${res.status}`)
      setPreuves(json.preuves || [])
      setMoteur(json.moteur || null)
      setStats(json.stats || null)
      setActiveId(json.preuves?.[0]?.id || null)
      setRechercheFaite(true)
    } catch (e) {
      setErreur((e as Error).message || 'Recherche indisponible.')
      setPreuves([])
    } finally {
      setChargement(false)
    }
  }

  const copierReference = async (p: PreuveSource) => {
    const texte = `[${p.reference}] ${p.titre} — ${p.reference_base || p.document_nom} (v${p.version})${p.section ? `, ${p.section}` : ''}${p.page ? `, p. ${p.page}` : ''}`
    try {
      await navigator.clipboard.writeText(texte)
      setCopie(p.id)
      setTimeout(() => setCopie(null), 2000)
    } catch { setErreur('Copie impossible sur ce navigateur.') }
  }

  const active = preuves.find(p => p.id === activeId) || null

  return (
    <div className="space-y-4" data-module="recherche-sources-aerorisq">
      <Card icon={<BookOpen className="w-4 h-4 text-brand" />} title="Recherche multi-documents sourcée">
        <div className="space-y-3">
          <p className="text-xs text-muted-foreground">
            Recherche dans les documents du Kit Inspecteur (réglementation, procédures, checklists, guides). Chaque résultat est une preuve cliquable avec sa référence et sa localisation.
          </p>
          <div className="flex flex-wrap gap-2">
            <input
              aria-label="Rechercher dans les documents"
              value={requete}
              onChange={e => setRequete(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') void lancer() }}
              placeholder="Ex : largeur de bande piste, SSLIA, gestion du changement…"
              className="min-w-[220px] flex-1 rounded-lg border border-border bg-card px-3 py-2 text-sm text-foreground"
            />
            <select
              aria-label="Filtrer par domaine"
              value={domaine}
              onChange={e => setDomaine(e.target.value)}
              className="rounded-lg border border-border bg-card px-2 py-2 text-xs text-foreground"
            >
              <option value="">Tous domaines</option>
              {DOMAINES_SURVEILLANCE.map(d => <option key={d.code} value={d.code}>{d.code} — {d.label}</option>)}
            </select>
            <button type="button" className="btn btn-primary gap-1.5" onClick={() => void lancer()} disabled={chargement}>
              {chargement ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Search className="w-4 h-4" aria-hidden="true" />}
              Rechercher
            </button>
          </div>
          {erreur && <p role="alert" className="rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-xs text-foreground">{erreur}</p>}
          {moteur && (
            <p className="text-[11px] text-muted-foreground">
              Moteur : {moteur === 'hybride-embeddings' ? 'hybride + embeddings locaux' : 'hybride local (BM25 + trigrammes)'}
              {stats ? ` · ${stats.documents ?? 0} document(s) indexé(s) · ${preuves.length} preuve(s) · ${stats.dureeMs ?? 0} ms` : ''}
            </p>
          )}
        </div>
      </Card>

      {rechercheFaite && preuves.length === 0 && (
        <Card>
          <p className="text-sm text-muted-foreground text-center py-6">Aucune preuve documentaire trouvée pour cette recherche.</p>
        </Card>
      )}

      {preuves.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
          <div className="lg:col-span-2 space-y-2">
            {preuves.map((p, index) => {
              const selectionnee = p.id === activeId
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setActiveId(p.id)}
                  aria-pressed={selectionnee}
                  className={`w-full text-left rounded-xl border p-3 transition-colors ${
                    selectionnee ? 'border-brand bg-brand-soft/30' : 'border-border bg-card hover:border-brand/40'
                  }`}
                >
                  <div className="flex items-start gap-2">
                    <span className="badge primary text-[11px] mt-0.5">{index + 1}</span>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-foreground truncate">{p.reference || p.titre}</p>
                      <p className="text-[11px] text-muted-foreground truncate">{p.document_nom} · v{p.version}</p>
                      <p className="text-[11px] text-foreground/70 mt-1 line-clamp-2">{p.extrait}</p>
                    </div>
                  </div>
                </button>
              )
            })}
          </div>

          <div className="lg:col-span-3">
            {active && (
              <Card icon={<FileText className="w-4 h-4 text-brand" />} title={active.reference || active.titre || active.document_nom}>
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                    <span className="badge outline">{active.document_nom}</span>
                    <span className="badge outline">v{active.version}</span>
                    {active.domaine && <span className="badge primary">{active.domaine}</span>}
                    {active.statut && <span className="badge outline">{active.statut}</span>}
                  </div>
                  <p className="text-xs font-medium text-foreground">{active.titre}</p>
                  {(active.section || active.paragraphe || active.page) && (
                    <p className="text-[11px] text-muted-foreground">
                      {[active.section, active.paragraphe, active.page ? `page ${active.page}` : ''].filter(Boolean).join(' · ')}
                    </p>
                  )}
                  <div className="rounded-lg border border-border bg-muted/10 p-3">
                    <p className="text-sm text-foreground whitespace-pre-wrap leading-relaxed">{active.extrait}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {active.url_preuve && (
                      <a href={active.url_preuve} target="_blank" rel="noreferrer" className="btn btn-sm btn-primary gap-1.5">
                        <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" /> Ouvrir la preuve dans le document
                      </a>
                    )}
                    <button type="button" className="btn btn-sm btn-secondary gap-1.5" onClick={() => void copierReference(active)}>
                      {copie === active.id ? <Check className="w-3.5 h-3.5" aria-hidden="true" /> : <Copy className="w-3.5 h-3.5" aria-hidden="true" />}
                      {copie === active.id ? 'Référence copiée' : 'Copier la référence'}
                    </button>
                  </div>
                </div>
              </Card>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
