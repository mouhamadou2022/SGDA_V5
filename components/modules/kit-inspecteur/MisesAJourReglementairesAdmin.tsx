'use client'

// components/modules/kit-inspecteur/MisesAJourReglementairesAdmin.tsx
// Publication et suivi des mises à jour réglementaires (admin/inspecteur) :
// remplacement d'un RAS / document du Kit, parties amendées, échéance,
// formation requise et diffusion ciblée aux aérodromes exploitants.

import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Archive, BellRing, CheckCircle2, FileText, GraduationCap, Plus, RefreshCw,
  Send, ShieldAlert, Users,
} from 'lucide-react'
import { Card } from '@/components/ui/card'
import { useAppStore } from '@/lib/store'
import { formatDateCourte } from '@/lib/utils'
import {
  badgeImpact,
  LIBELLES_IMPACT,
  parserPartiesAmendees,
  type MiseAJourReglementaire,
  type SuiviMiseAJourReglementaire,
} from '@/lib/reglementaire/misesAJour'
import {
  creerRegulatoryUpdate,
  listerRegulatoryUpdates,
  listerSuivisRegulatoryUpdates,
  mettreAJourRegulatoryUpdate,
} from '@/lib/datastore/regulatoryUpdates'

interface Props {
  userRole: string
}

export default function MisesAJourReglementairesAdmin({ userRole }: Props) {
  const kitDocuments = useAppStore(s => s.kitDocuments || [])
  const aerodromes = useAppStore(s => s.aerodromes || [])
  const utilisateurs = useAppStore(s => s.utilisateurs || [])
  const user = useAppStore(s => s.user)
  const updateKitDocument = useAppStore(s => s.updateKitDocument)
  const addNotification = useAppStore(s => s.addNotification)

  const [updates, setUpdates] = useState<MiseAJourReglementaire[]>([])
  const [suivis, setSuivis] = useState<SuiviMiseAJourReglementaire[]>([])
  const [chargement, setChargement] = useState(true)
  const [erreur, setErreur] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [enCours, setEnCours] = useState(false)
  const [showForm, setShowForm] = useState(false)

  const [documentId, setDocumentId] = useState('')
  const [titre, setTitre] = useState('')
  const [versionPrecedente, setVersionPrecedente] = useState('')
  const [versionNouvelle, setVersionNouvelle] = useState('')
  const [impact, setImpact] = useState<'majeur' | 'modere' | 'mineur'>('modere')
  const [resume, setResume] = useState('')
  const [echeance, setEcheance] = useState('')
  const [partiesTexte, setPartiesTexte] = useState('')
  const [tousAerodromes, setTousAerodromes] = useState(true)
  const [aerodromeIds, setAerodromeIds] = useState<string[]>([])
  const [formationRequise, setFormationRequise] = useState(false)
  const [formationTitre, setFormationTitre] = useState('')
  const [formationDescription, setFormationDescription] = useState('')
  const [formationDuree, setFormationDuree] = useState('')

  const peutGerer = ['admin', 'inspector'].includes(userRole)

  const charger = useCallback(async () => {
    setChargement(true)
    setErreur(null)
    try {
      const [resUpdates, resSuivis] = await Promise.all([
        listerRegulatoryUpdates({ includeArchives: true }),
        listerSuivisRegulatoryUpdates(),
      ])
      if (resUpdates.data) setUpdates(resUpdates.data)
      if (resSuivis.data) setSuivis(resSuivis.data)
      const err = resUpdates.error || resSuivis.error
      setErreur(err === 'TABLE_ABSENTE' ? 'Migration SQL 25 requise pour les mises à jour réglementaires.' : err)
    } finally {
      setChargement(false)
    }
  }, [])

  useEffect(() => { void charger() }, [charger])

  const docById = useMemo(() => new Map(kitDocuments.map(d => [d.id, d])), [kitDocuments])
  const suiviParUpdate = useMemo(() => {
    const m = new Map<string, SuiviMiseAJourReglementaire[]>()
    for (const s of suivis) {
      const arr = m.get(s.update_id) || []
      arr.push(s)
      m.set(s.update_id, arr)
    }
    return m
  }, [suivis])

  const selectionnerDocument = (id: string) => {
    setDocumentId(id)
    const doc = kitDocuments.find(d => d.id === id)
    if (doc) {
      setTitre(`Mise à jour — ${doc.nom}`)
      setVersionPrecedente(doc.version || '')
      setVersionNouvelle('')
    }
  }

  const reinitialiser = () => {
    setDocumentId(''); setTitre(''); setVersionPrecedente(''); setVersionNouvelle('')
    setImpact('modere'); setResume(''); setEcheance(''); setPartiesTexte('')
    setTousAerodromes(true); setAerodromeIds([])
    setFormationRequise(false); setFormationTitre(''); setFormationDescription(''); setFormationDuree('')
  }

  const publier = async () => {
    if (!peutGerer || enCours) return
    if (!documentId) { setErreur('Sélectionnez un document du Kit.'); return }
    if (titre.trim().length < 3) { setErreur('Le titre de la mise à jour est requis.'); return }
    const parties = parserPartiesAmendees(partiesTexte)
    if (parties.length === 0) { setErreur('Renseignez au moins une partie amendée.'); return }
    if (!tousAerodromes && aerodromeIds.length === 0) { setErreur('Sélectionnez au moins un aérodrome cible.'); return }
    if (formationRequise && formationTitre.trim().length < 3) { setErreur('Le titre de la formation requise est requis.'); return }
    setEnCours(true)
    setErreur(null)
    setMessage(null)
    try {
      const cibles = tousAerodromes ? [] : aerodromeIds
      const res = await creerRegulatoryUpdate({
        document_id: documentId,
        titre: titre.trim(),
        version_precedente: versionPrecedente.trim() || null,
        version_nouvelle: versionNouvelle.trim() || null,
        impact,
        resume: resume.trim(),
        parties_amendees: parties,
        echeance: echeance ? new Date(`${echeance}T23:59:00`).toISOString() : null,
        shared_aerodrome_ids: cibles,
        formation_requise: formationRequise,
        formation_titre: formationRequise ? formationTitre.trim() : null,
        formation_description: formationRequise ? formationDescription.trim() : null,
        formation_duree_heures: formationRequise && formationDuree ? Math.max(1, Math.round(Number(formationDuree))) : null,
        created_by: user?.id || null,
      })
      if (res.error) throw new Error(res.error === 'TABLE_ABSENTE' ? 'Migration SQL 25 requise.' : res.error)

      // S'assurer que le document est bien diffusé aux exploitants ciblés.
      const doc = kitDocuments.find(d => d.id === documentId)
      if (doc) {
        const patch: Record<string, unknown> = {}
        if (!doc.accessible_exploitant) patch.accessible_exploitant = true
        if (cibles.length > 0) {
          patch.shared_aerodrome_ids = Array.from(new Set([...(doc.shared_aerodrome_ids || []), ...cibles]))
        }
        if (Object.keys(patch).length > 0) updateKitDocument(doc.id, patch as any)
      }

      // Notifier les rôles exploitants concernés (in-app).
      const aeroCibles = new Set(cibles.length > 0 ? cibles : aerodromes.map(a => a.id))
      const destinataires = utilisateurs.filter(u =>
        aeroCibles.has(u.aerodrome_id || '') && ['focal_operator', 'dg_operator', 'staff_operator'].includes(u.role),
      )
      destinataires.forEach(u => addNotification({
        user_id: u.id,
        type: impact === 'majeur' ? 'warning' : 'info',
        title: `Mise à jour réglementaire — ${doc?.nom || titre}`,
        message: `${titre}${versionNouvelle ? ` (${versionPrecedente || '—'} → ${versionNouvelle})` : ''}${formationRequise ? ' — formation requise' : ''}. Consultez les parties amendées dans vos documents de référence.`,
        canal: 'in_app',
        data: { module: 'operator-documentations', update_id: res.data?.id },
      }))

      setMessage(`Mise à jour publiée et notifiée à ${destinataires.length} compte(s) exploitant.`)
      setShowForm(false)
      reinitialiser()
      await charger()
    } catch (e) {
      setErreur((e as Error).message || 'Publication impossible')
    } finally {
      setEnCours(false)
    }
  }

  const archiver = async (id: string) => {
    if (!peutGerer) return
    setEnCours(true)
    try {
      const res = await mettreAJourRegulatoryUpdate(id, { statut: 'archive' })
      if (res.error) throw new Error(res.error)
      await charger()
    } catch (e) {
      setErreur((e as Error).message || 'Archivage impossible')
    } finally {
      setEnCours(false)
    }
  }

  return (
    <div className="space-y-4" data-module="mises-a-jour-reglementaires-admin">
      <Card
        icon={<ShieldAlert className="w-4 h-4 text-brand" />}
        title="Mises à jour réglementaires"
        badge={<span className="badge outline text-[11px]">{updates.length}</span>}
      >
        <div className="space-y-3">
          <p className="text-xs text-muted-foreground">
            Pour remplacer un RAS ou un document : mettez d’abord à jour le document dans l’onglet <strong>Documents</strong> (nouveau fichier / nouvelle version),
            puis publiez ici la mise à jour avec les parties amendées, l’échéance et la formation éventuelle.
          </p>
          {peutGerer && (
            <button
              type="button"
              className="btn btn-primary btn-sm gap-1.5"
              onClick={() => setShowForm(v => !v)}
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" /> {showForm ? 'Fermer le formulaire' : 'Publier une mise à jour'}
            </button>
          )}
          {erreur && (
            <p role="alert" className="rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-xs text-foreground">{erreur}</p>
          )}
          {message && (
            <p role="status" className="rounded-lg border border-success/30 bg-success/10 px-3 py-2 text-xs text-foreground">{message}</p>
          )}
        </div>
      </Card>

      {showForm && peutGerer && (
        <Card icon={<Plus className="w-4 h-4 text-brand" />} title="Nouvelle mise à jour réglementaire">
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <label className="text-muted-foreground">
                Document du Kit *
                <select
                  aria-label="Document du Kit concerné"
                  value={documentId}
                  onChange={e => selectionnerDocument(e.target.value)}
                  className="mt-1 w-full rounded-md border border-border bg-card px-2 py-1.5 text-xs text-foreground"
                >
                  <option value="">— Sélectionner —</option>
                  {kitDocuments.map(d => (
                    <option key={d.id} value={d.id}>{d.nom} ({d.version})</option>
                  ))}
                </select>
              </label>
              <label className="text-muted-foreground">
                Titre de la mise à jour *
                <input
                  aria-label="Titre de la mise à jour"
                  value={titre}
                  onChange={e => setTitre(e.target.value)}
                  className="mt-1 w-full rounded-md border border-border bg-card px-2 py-1.5 text-xs text-foreground"
                />
              </label>
              <label className="text-muted-foreground">
                Version précédente
                <input aria-label="Version précédente" value={versionPrecedente} onChange={e => setVersionPrecedente(e.target.value)}
                  className="mt-1 w-full rounded-md border border-border bg-card px-2 py-1.5 text-xs text-foreground" placeholder="ex. RAS 14 v2024" />
              </label>
              <label className="text-muted-foreground">
                Nouvelle version
                <input aria-label="Nouvelle version" value={versionNouvelle} onChange={e => setVersionNouvelle(e.target.value)}
                  className="mt-1 w-full rounded-md border border-border bg-card px-2 py-1.5 text-xs text-foreground" placeholder="ex. RAS 14 v2026" />
              </label>
              <label className="text-muted-foreground">
                Impact
                <select aria-label="Impact" value={impact} onChange={e => setImpact(e.target.value as typeof impact)}
                  className="mt-1 w-full rounded-md border border-border bg-card px-2 py-1.5 text-xs text-foreground">
                  <option value="majeur">Majeur</option>
                  <option value="modere">Modéré</option>
                  <option value="mineur">Mineur</option>
                </select>
              </label>
              <label className="text-muted-foreground">
                Échéance de mise en conformité
                <input aria-label="Échéance de mise en conformité" type="date" value={echeance} onChange={e => setEcheance(e.target.value)}
                  className="mt-1 w-full rounded-md border border-border bg-card px-2 py-1.5 text-xs text-foreground" />
              </label>
            </div>
            <label className="block text-muted-foreground">
              Résumé / contexte
              <textarea aria-label="Résumé de la mise à jour" value={resume} onChange={e => setResume(e.target.value)} rows={2}
                className="mt-1 w-full rounded-md border border-border bg-card px-2 py-1.5 text-xs text-foreground" />
            </label>
            <label className="block text-muted-foreground">
              Parties amendées *
              <span className="block text-[11px] mt-0.5">
                Séparez chaque partie par une ligne <code>---</code>. Première ligne optionnelle : <code>Référence | Titre | ajout|modification|suppression</code>, puis le contenu.
              </span>
              <textarea
                aria-label="Parties amendées"
                value={partiesTexte}
                onChange={e => setPartiesTexte(e.target.value)}
                rows={6}
                placeholder={'RAS 14 § 3.2.1 | Caractéristiques physiques | modification\nNouvelle exigence sur les largeurs de bande...\n---\nRAS 14 § 3.2.9 | Nouvelle obligation | ajout\nContenu de l’ajout...'}
                className="mt-1 w-full rounded-md border border-border bg-card px-2 py-1.5 text-xs text-foreground font-mono"
              />
            </label>

            <div className="rounded-lg border border-border p-3 space-y-2">
              <p className="font-medium text-foreground flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-brand" aria-hidden="true" /> Diffusion
              </p>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={tousAerodromes} onChange={e => setTousAerodromes(e.target.checked)} />
                Tous les exploitants ayant accès au document
              </label>
              {!tousAerodromes && (
                <div className="grid grid-cols-2 md:grid-cols-3 gap-1.5 max-h-40 overflow-y-auto">
                  {aerodromes.map(a => (
                    <label key={a.id} className="flex items-center gap-1.5 text-[11px]">
                      <input
                        type="checkbox"
                        checked={aerodromeIds.includes(a.id)}
                        onChange={e => setAerodromeIds(prev => e.target.checked ? [...new Set([...prev, a.id])] : prev.filter(id => id !== a.id))}
                      />
                      {a.code_oaci} — {a.nom}
                    </label>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-lg border border-border p-3 space-y-2">
              <label className="flex items-center gap-2 font-medium text-foreground">
                <input type="checkbox" checked={formationRequise} onChange={e => setFormationRequise(e.target.checked)} />
                <GraduationCap className="w-3.5 h-3.5 text-brand" aria-hidden="true" /> Formation requise sur les nouvelles exigences
              </label>
              {formationRequise && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  <label className="text-muted-foreground md:col-span-2">
                    Titre de la formation
                    <input aria-label="Titre de la formation" value={formationTitre} onChange={e => setFormationTitre(e.target.value)}
                      className="mt-1 w-full rounded-md border border-border bg-card px-2 py-1.5 text-xs text-foreground" />
                  </label>
                  <label className="text-muted-foreground">
                    Durée (heures)
                    <input aria-label="Durée de la formation en heures" type="number" min={1} value={formationDuree}
                      onChange={e => setFormationDuree(e.target.value)}
                      className="mt-1 w-full rounded-md border border-border bg-card px-2 py-1.5 text-xs text-foreground" />
                  </label>
                  <label className="text-muted-foreground md:col-span-2">
                    Description / objectifs
                    <textarea aria-label="Description de la formation" value={formationDescription}
                      onChange={e => setFormationDescription(e.target.value)} rows={2}
                      className="mt-1 w-full rounded-md border border-border bg-card px-2 py-1.5 text-xs text-foreground" />
                  </label>
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2">
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => { setShowForm(false); reinitialiser() }}>Annuler</button>
              <button type="button" className="btn btn-sm btn-primary gap-1.5" disabled={enCours} onClick={() => void publier()}>
                <Send className="w-3.5 h-3.5" aria-hidden="true" /> Publier et notifier
              </button>
            </div>
          </div>
        </Card>
      )}

      {chargement && updates.length === 0 ? (
        <p className="text-xs text-muted-foreground">Chargement des mises à jour…</p>
      ) : updates.length === 0 ? (
        <p className="text-xs text-muted-foreground">Aucune mise à jour réglementaire publiée pour le moment.</p>
      ) : (
        <div className="space-y-2">
          {updates.map(u => {
            const doc = docById.get(u.document_id)
            const suivisU = suiviParUpdate.get(u.id) || []
            const appliques = suivisU.filter(s => s.statut === 'amendements_appliques').length
            const formationsRealisees = suivisU.filter(s => s.formation_statut === 'realisee').length
            return (
              <div key={u.id} className={`rounded-xl border p-3 space-y-2 ${u.statut === 'archive' ? 'border-border bg-muted/10 opacity-75' : 'border-border'}`}>
                <div className="flex items-start justify-between gap-2 flex-wrap">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className={`badge ${badgeImpact(u.impact)} text-[11px]`}>{LIBELLES_IMPACT[u.impact]}</span>
                      {u.statut === 'archive' && <span className="badge neutral text-[11px]">Archivée</span>}
                      <p className="text-sm font-semibold text-foreground">{u.titre}</p>
                    </div>
                    <p className="text-[11px] text-muted-foreground mt-1">
                      {doc?.nom || 'Document supprimé'}
                      {u.version_precedente || u.version_nouvelle
                        ? ` · ${u.version_precedente || '—'} → ${u.version_nouvelle || '—'}`
                        : ''}
                      {' · '}publiée le {formatDateCourte(u.date_publication)}
                      {u.echeance ? ` · échéance ${formatDateCourte(u.echeance)}` : ''}
                    </p>
                  </div>
                  {peutGerer && u.statut === 'publie' && (
                    <button type="button" className="btn btn-sm btn-ghost gap-1" disabled={enCours} onClick={() => void archiver(u.id)}>
                      <Archive className="w-3.5 h-3.5" aria-hidden="true" /> Archiver
                    </button>
                  )}
                </div>
                {u.resume && <p className="text-xs text-muted-foreground">{u.resume}</p>}
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="badge outline inline-flex items-center gap-1"><FileText className="w-3 h-3" aria-hidden="true" /> {u.parties_amendees?.length || 0} partie(s) amendée(s)</span>
                  {u.formation_requise && (
                    <span className="badge primary inline-flex items-center gap-1">
                      <GraduationCap className="w-3 h-3" aria-hidden="true" /> {u.formation_titre || 'Formation requise'}
                    </span>
                  )}
                  <span className="badge outline inline-flex items-center gap-1">
                    <CheckCircle2 className="w-3 h-3" aria-hidden="true" /> {appliques} appliqué(s)
                  </span>
                  {u.formation_requise && (
                    <span className="badge outline inline-flex items-center gap-1">
                      <GraduationCap className="w-3 h-3" aria-hidden="true" /> {formationsRealisees} formation(s) réalisée(s)
                    </span>
                  )}
                  {u.shared_aerodrome_ids?.length > 0 ? (
                    <span className="badge outline">Ciblé : {u.shared_aerodrome_ids.length} aérodrome(s)</span>
                  ) : (
                    <span className="badge outline">Tous exploitants du document</span>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
