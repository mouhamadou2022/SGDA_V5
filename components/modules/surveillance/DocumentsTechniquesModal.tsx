'use client'

// components/modules/surveillance/DocumentsTechniquesModal.tsx
// Documents techniques accessibles à l'équipe (et aux experts externes
// temporaires) pendant la mission : référentiels du Kit (réglementation,
// procédures, guides, checklists) + pièces du dossier de certification lié.

import { useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { FileText, Download, Eye, Search, X, FolderOpen, Shield } from 'lucide-react'
import { useAppStore } from '@/lib/store'
import { trouverCertificationSurveillance } from '@/lib/certification/expertsExternes'

interface Props {
  open: boolean
  onClose: () => void
  surveillanceId: string
}

const LIBELLES_DOCS: Record<string, string> = {
  statuts_societe: 'Statuts de la société exploitante',
  manuel_exploitation: "Manuel d'exploitation aérodrome",
  plan_masse: "Plan de masse de l'aérodrome",
  rapport_obstacles: "Rapport d'inspection des obstacles",
  plan_sslia: 'Plan de sauvetage et lutte contre incendie',
  evaluation_faunique: 'Évaluation des risques fauniques',
  procedures_sop: 'Procédures opérationnelles standard',
  registre_maintenance: 'Registre de maintenance des équipements',
}

export function DocumentsTechniquesModal({ open, onClose, surveillanceId }: Props) {
  const surveillance = useAppStore(s => (s.surveillances || []).find(x => x.id === surveillanceId))
  const certifications = useAppStore(s => s.certifications || [])
  const kitDocuments = useAppStore(s => (s as any).kitDocuments || [])
  const [recherche, setRecherche] = useState('')

  const cert = useMemo(
    () => trouverCertificationSurveillance(surveillance || null, certifications),
    [surveillance, certifications],
  )

  const docsKit = useMemo(() => {
    const q = recherche.trim().toLowerCase()
    return (kitDocuments as any[])
      .filter(d => d && d.etat !== 'obsolete')
      .filter(d => {
        if (!q) return true
        const texte = `${d.nom || ''} ${d.type_document || ''} ${d.reference_base || ''} ${(d.domaines || []).join(' ')} ${d.resume || ''}`.toLowerCase()
        return texte.includes(q)
      })
  }, [kitDocuments, recherche])

  const piecesDossier = useMemo(() => {
    const out: Array<{ nom: string; url: string; categorie: string; date?: string }> = []
    if (!cert) return out
    const p1 = (cert.phases_data as any)?.phase1 || {}
    const p2 = (cert.phases_data as any)?.phase2 || {}
    const p4 = (cert.phases_data as any)?.phase4 || {}
    if (p1.lettre_intent_url) out.push({ nom: p1.lettre_intent_name || "Lettre d'intention", url: p1.lettre_intent_url, categorie: 'Phase 1 — Expression d’intérêt' })
    if (p1.rapport_preliminaire_url) out.push({ nom: p1.rapport_preliminaire_name || 'Rapport préliminaire', url: p1.rapport_preliminaire_url, categorie: 'Phase 1 — Expression d’intérêt' })
    const urls = p2.documents_urls || {}
    for (const [key, val] of Object.entries(p2.documents || {})) {
      if (val && urls[key]) out.push({ nom: LIBELLES_DOCS[key] || key, url: urls[key], categorie: 'Phase 2 — Demande formelle' })
    }
    if (p2.rapport_evaluation_url) out.push({ nom: "Rapport d'évaluation", url: p2.rapport_evaluation_url, categorie: 'Phase 2 — Demande formelle' })
    if (p2.lettre_transmission_url) out.push({ nom: 'Lettre de transmission', url: p2.lettre_transmission_url, categorie: 'Phase 2 — Demande formelle' })
    if (p4.certificat_url) out.push({ nom: 'Certificat signé (PDF)', url: p4.certificat_url, categorie: 'Phase 4 — Délivrance du certificat' })
    return out
  }, [cert])

  if (!open || typeof window === 'undefined') return null

  return createPortal(
    <div className="modal-overlay" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Documents techniques de la mission"
        className="modal-content max-w-4xl max-h-[90vh] overflow-y-auto"
        onClick={e => e.stopPropagation()}
      >
        <div className="bg-background rounded-2xl overflow-hidden border-t-4 border-t-brand">
          <div className="modal-header border-b border-border bg-gradient-to-r from-brand/10 to-transparent p-5">
            <div className="modal-title flex items-center gap-2">
              <FolderOpen className="w-5 h-5 text-brand" />
              Documents techniques de la mission
            </div>
            <button className="modal-close" onClick={onClose} aria-label="Fermer"><X className="w-4 h-4" /></button>
          </div>

          <div className="p-5 space-y-5">
            <p className="text-xs text-muted-foreground">
              Référentiels techniques et pièces utiles à la vérification. Accès en consultation et téléchargement uniquement.
            </p>

            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <input
                aria-label="Rechercher un document technique"
                value={recherche}
                onChange={e => setRecherche(e.target.value)}
                placeholder="Rechercher par titre, domaine, référence…"
                className="w-full h-10 pl-9 pr-3 rounded-xl border border-border bg-background text-foreground text-sm"
              />
            </div>

            {piecesDossier.length > 0 && (
              <section className="space-y-2">
                <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
                  <Shield className="w-4 h-4 text-brand" /> Dossier de certification lié
                  <span className="badge outline text-[11px]">{piecesDossier.length}</span>
                </h3>
                <div className="space-y-2">
                  {piecesDossier.map((p, i) => (
                    <div key={`${p.url}-${i}`} className="flex items-center justify-between gap-2 p-2.5 rounded-xl border border-border bg-card">
                      <div className="flex items-center gap-2 min-w-0">
                        <FileText className="w-4 h-4 text-brand shrink-0" />
                        <div className="min-w-0">
                          <p className="text-sm text-foreground truncate">{p.nom}</p>
                          <p className="text-[11px] text-muted-foreground">{p.categorie}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <a href={p.url} target="_blank" rel="noopener noreferrer" className="action-button" title="Voir" aria-label={`Voir ${p.nom}`}><Eye className="w-4 h-4" /></a>
                        <a href={p.url} download target="_blank" rel="noopener noreferrer" className="action-button" title="Télécharger" aria-label={`Télécharger ${p.nom}`}><Download className="w-4 h-4" /></a>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            <section className="space-y-2">
              <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
                <FolderOpen className="w-4 h-4 text-brand" /> Référentiels techniques (Kit ANACIM)
                <span className="badge outline text-[11px]">{docsKit.length}</span>
              </h3>
              {docsKit.length === 0 ? (
                <p className="text-sm text-muted-foreground">Aucun document technique ne correspond à la recherche.</p>
              ) : (
                <div className="space-y-2">
                  {docsKit.map((d: any) => (
                    <div key={d.id || d.nom} className="flex items-start justify-between gap-3 p-3 rounded-xl border border-border bg-card">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="text-sm font-medium text-foreground">{d.nom}</p>
                          <span className={`badge text-[11px] ${d.etat === 'a_jour' ? 'success' : 'warning'}`}>
                            {d.etat === 'a_jour' ? 'À jour' : 'En révision'}
                          </span>
                          {d.version && <span className="text-[11px] text-muted-foreground">v{d.version}</span>}
                        </div>
                        <p className="text-[11px] text-muted-foreground mt-0.5">
                          {[d.reference_base, d.type_document ? String(d.type_document).replace(/_/g, ' ') : '', d.date_revision ? `révisé le ${new Date(d.date_revision).toLocaleDateString('fr-FR')}` : ''].filter(Boolean).join(' · ')}
                        </p>
                        {Array.isArray(d.domaines) && d.domaines.length > 0 && (
                          <div className="flex flex-wrap gap-1 mt-1.5">
                            {d.domaines.map((dom: string) => <span key={dom} className="badge outline text-[10px]">{dom}</span>)}
                          </div>
                        )}
                        {d.resume && <p className="text-xs text-muted-foreground mt-1.5">{d.resume}</p>}
                      </div>
                      {(d.fichier_url || d.url) && (
                        <div className="flex items-center gap-1 shrink-0">
                          <a href={d.fichier_url || d.url} target="_blank" rel="noopener noreferrer" className="action-button" title="Voir" aria-label={`Voir ${d.nom}`}><Eye className="w-4 h-4" /></a>
                          <a href={d.fichier_url || d.url} download target="_blank" rel="noopener noreferrer" className="action-button" title="Télécharger" aria-label={`Télécharger ${d.nom}`}><Download className="w-4 h-4" /></a>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}

export default DocumentsTechniquesModal
