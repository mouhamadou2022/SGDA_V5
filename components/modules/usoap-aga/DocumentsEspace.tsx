'use client'

// components/modules/usoap-aga/DocumentsEspace.tsx
// Espace 4 — Bibliothèque documentaire : upload privé (bucket usoap-evidence,
// originaux immuables SHA-256), versions, extraction, recherche et obsolescence.

import React, { useCallback, useEffect, useState } from 'react'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import {
  appelApi,
  BlocErreur,
  BlocSucces,
  Champ,
  Chargement,
  classesInput,
  classesTextarea,
  envoyerJson,
  envoyerMultipart,
  EspaceUsoapProps,
  formatDate,
  formatDateHeure,
  TableSimple,
  classesTable,
  texteCourt,
  Vide,
} from './helpers'

export function DocumentsEspace(_props: EspaceUsoapProps) {
  const [documents, setDocuments] = useState<any[]>([])
  const [detail, setDetail] = useState<any>(null)
  const [selectionId, setSelectionId] = useState<string | null>(null)
  const [recherche, setRecherche] = useState('')
  const [chunks, setChunks] = useState<any[] | null>(null)
  const [chargement, setChargement] = useState(true)
  const [envoi, setEnvoi] = useState(false)
  const [erreur, setErreur] = useState('')
  const [message, setMessage] = useState('')

  const [titre, setTitre] = useState('')
  const [typeDocument, setTypeDocument] = useState('procedure')
  const [emetteur, setEmetteur] = useState('')
  const [reference, setReference] = useState('')
  const [dateDocument, setDateDocument] = useState('')
  const [description, setDescription] = useState('')
  const [fichier, setFichier] = useState<File | null>(null)
  const [fichierVersion, setFichierVersion] = useState<File | null>(null)
  const [motifVersion, setMotifVersion] = useState('')
  const [motifObsolete, setMotifObsolete] = useState('')

  const charger = useCallback(async () => {
    setChargement(true)
    setErreur('')
    try {
      const r = await appelApi<any>('documents')
      setDocuments(r?.items ?? [])
    } catch (e) {
      setErreur((e as Error).message)
    } finally {
      setChargement(false)
    }
  }, [])

  useEffect(() => { charger() }, [charger])

  const ouvrirDocument = async (id: string) => {
    setSelectionId(id)
    setErreur('')
    setMessage('')
    try {
      const d = await appelApi<any>(`documents/${id}`)
      setDetail(d)
    } catch (e) {
      setErreur((e as Error).message)
    }
  }

  const creer = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!titre.trim()) { setErreur('Le titre du document est obligatoire.'); return }
    setEnvoi(true)
    setErreur('')
    setMessage('')
    try {
      let r: any
      if (fichier) {
        const fd = new FormData()
        fd.append('titre', titre.trim())
        fd.append('type_document', typeDocument)
        if (emetteur.trim()) fd.append('emetteur', emetteur.trim())
        if (reference.trim()) fd.append('reference', reference.trim())
        if (dateDocument) fd.append('date_document', dateDocument)
        if (description.trim()) fd.append('description', description.trim())
        fd.append('fichier', fichier)
        r = await envoyerMultipart<any>('documents', fd)
      } else {
        r = await envoyerJson<any>('documents', 'POST', {
          titre: titre.trim(),
          type_document: typeDocument,
          emetteur: emetteur.trim() || null,
          reference: reference.trim() || null,
          date_document: dateDocument || null,
          description: description.trim() || null,
          origine: 'lien_externe',
        })
      }
      setMessage(`Document « ${r?.document?.titre || titre} » créé${r?.version ? ` (version ${r.version.numero_version || 1})` : ''}.`)
      setTitre(''); setEmetteur(''); setReference(''); setDateDocument(''); setDescription(''); setFichier(null)
      await charger()
      if (r?.document?.id) await ouvrirDocument(r.document.id)
    } catch (err) {
      setErreur((err as Error).message)
    } finally {
      setEnvoi(false)
    }
  }

  const ajouterVersion = async () => {
    if (!selectionId || !fichierVersion) { setErreur('Sélectionnez un fichier pour la nouvelle version.'); return }
    setEnvoi(true); setErreur(''); setMessage('')
    try {
      const fd = new FormData()
      fd.append('fichier', fichierVersion)
      if (motifVersion.trim()) fd.append('motif', motifVersion.trim())
      await envoyerMultipart<any>(`documents/${selectionId}/versions`, fd)
      setMessage('Nouvelle version immuable enregistrée.')
      setFichierVersion(null); setMotifVersion('')
      await charger()
      await ouvrirDocument(selectionId)
    } catch (err) {
      setErreur((err as Error).message)
    } finally {
      setEnvoi(false)
    }
  }

  const extraire = async () => {
    if (!selectionId) return
    setEnvoi(true); setErreur(''); setMessage('')
    try {
      const r = await envoyerJson<any>(`documents/${selectionId}/extraire`, 'POST', {})
      setMessage(`Extraction terminée : ${r?.nb_chunks ?? r?.chunks?.length ?? '—'} chunk(s).`)
      await ouvrirDocument(selectionId)
    } catch (err) {
      setErreur((err as Error).message)
    } finally {
      setEnvoi(false)
    }
  }

  const obsolete = async () => {
    if (!selectionId) return
    setEnvoi(true); setErreur(''); setMessage('')
    try {
      await envoyerJson<any>(`documents/${selectionId}/obsolete`, 'POST', { motif: motifObsolete || null })
      setMessage('Document marqué obsolète (les preuves validées associées passent en obsolète).')
      setMotifObsolete('')
      await charger()
      await ouvrirDocument(selectionId)
    } catch (err) {
      setErreur((err as Error).message)
    } finally {
      setEnvoi(false)
    }
  }

  const ouvrirFichier = async () => {
    if (!selectionId) return
    setErreur('')
    try {
      const r = await appelApi<any>(`documents/${selectionId}/fichier`)
      if (r?.url) window.open(r.url, '_blank', 'noopener,noreferrer')
    } catch (err) {
      setErreur((err as Error).message)
    }
  }

  const chercher = async () => {
    if (!recherche.trim()) { setChunks(null); return }
    setErreur('')
    try {
      const r = await appelApi<any>(`documents/recherche?q=${encodeURIComponent(recherche.trim())}&limite=30`)
      setChunks(r?.items ?? [])
    } catch (err) {
      setErreur((err as Error).message)
    }
  }

  return (
    <div className="space-y-4">
      {erreur && <BlocErreur message={erreur} onRetry={charger} />}
      {message && <BlocSucces message={message} />}

      <Card title="Ajouter un document à la bibliothèque" subtitle="Stockage privé usoap-evidence — original immuable, SHA-256, aucun écrasement" variant="role">
        <form onSubmit={creer} className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
          <Champ label="Titre *">
            <input className={classesInput} value={titre} onChange={e => setTitre(e.target.value)} required />
          </Champ>
          <Champ label="Type">
            <select className={classesInput} value={typeDocument} onChange={e => setTypeDocument(e.target.value)}>
              <option value="loi_reglement">Loi / règlement</option>
              <option value="procedure">Procédure / manuel</option>
              <option value="programme">Programme / plan</option>
              <option value="preuve_mise_en_oeuvre">Preuve de mise en œuvre</option>
              <option value="preuve_efficacite">Preuve d’efficacité</option>
              <option value="rapport">Rapport</option>
              <option value="autre">Autre</option>
            </select>
          </Champ>
          <Champ label="Émetteur">
            <input className={classesInput} value={emetteur} onChange={e => setEmetteur(e.target.value)} />
          </Champ>
          <Champ label="Référence">
            <input className={classesInput} value={reference} onChange={e => setReference(e.target.value)} />
          </Champ>
          <Champ label="Date du document">
            <input type="date" className={classesInput} value={dateDocument} onChange={e => setDateDocument(e.target.value)} />
          </Champ>
          <Champ label="Fichier (≤ 50 Mo)">
            <input type="file" className={classesInput} onChange={e => setFichier(e.target.files?.[0] || null)} />
          </Champ>
          <div className="md:col-span-3">
            <Champ label="Description">
              <textarea className={classesTextarea} value={description} onChange={e => setDescription(e.target.value)} />
            </Champ>
          </div>
          <div className="md:col-span-3">
            <button type="submit" className="btn btn-primary" disabled={envoi}>{envoi ? 'Enregistrement…' : 'Créer le document'}</button>
          </div>
        </form>
      </Card>

      <Card title="Recherche plein texte dans les documents extraits" variant="role">
        <div className="flex flex-wrap gap-2 items-end">
          <div className="flex-1 min-w-[220px]">
            <Champ label="Mots-clés">
              <input className={classesInput} value={recherche} onChange={e => setRecherche(e.target.value)} placeholder="ex. programme de surveillance des pistes" />
            </Champ>
          </div>
          <button type="button" className="btn btn-primary" onClick={chercher}>Rechercher</button>
          {chunks !== null && <button type="button" className="btn btn-secondary" onClick={() => { setChunks(null); setRecherche('') }}>Effacer</button>}
        </div>
        {chunks !== null && (
          <div className="mt-3">
            {chunks.length === 0 ? <Vide message="Aucun extrait trouvé." /> : (
              <ul className="space-y-2 text-sm">
                {chunks.map((c: any, i: number) => (
                  <li key={c.id || i} className="rounded border border-border p-2">
                    <div className="text-xs text-foreground/60">
                      {c.document?.titre || 'Document'} {c.page ? `— p. ${c.page}` : ''} {c.chunk_id ? `— ${c.chunk_id}` : ''}
                    </div>
                    <div className="text-foreground mt-1">{texteCourt(c.texte, 320)}</div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </Card>

      <Card title="Documents" variant="role" badge={<Badge variant="neutral">{documents.length}</Badge>}>
        {chargement ? <Chargement /> : documents.length === 0 ? <Vide message="Aucun document enregistré." /> : (
          <TableSimple colonnes={['Titre', 'Type', 'Référence', 'Version', 'Statut', 'Créé le', 'Action']}>
            {documents.map((d: any) => (
              <tr key={d.id} className={selectionId === d.id ? 'bg-brand/5' : undefined}>
                <td className={classesTable.td}>
                  <div className="font-medium">{d.titre}</div>
                  <div className="text-xs text-foreground/55">{d.emetteur || '—'}</div>
                </td>
                <td className={classesTable.td}>{d.type_document}</td>
                <td className={classesTable.td}>{d.reference || '—'}</td>
                <td className={classesTable.td}>{d.version_libelle || '—'}</td>
                <td className={classesTable.td}><Badge variant={d.statut_cycle_vie === 'actif' ? 'success' : d.statut_cycle_vie === 'obsolete' ? 'danger' : 'warning'}>{d.statut_cycle_vie}</Badge></td>
                <td className={classesTable.td}>{formatDate(d.created_at)}</td>
                <td className={classesTable.td}>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => ouvrirDocument(d.id)}>Détail</button>
                </td>
              </tr>
            ))}
          </TableSimple>
        )}
      </Card>

      {detail?.document && (
        <Card
          title={`Document : ${detail.document.titre}`}
          subtitle={`${detail.document.type_document} • ${detail.document.statut_cycle_vie} • SHA-256 ${detail.document.empreinte_sha256 ? `${String(detail.document.empreinte_sha256).slice(0, 16)}…` : '—'}`}
          variant="role"
        >
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <Champ label="Nouvelle version (fichier)">
                <input type="file" className={classesInput} onChange={e => setFichierVersion(e.target.files?.[0] || null)} />
              </Champ>
              <Champ label="Motif de la nouvelle version">
                <input className={classesInput} value={motifVersion} onChange={e => setMotifVersion(e.target.value)} />
              </Champ>
              <div className="flex items-end gap-2">
                <button type="button" className="btn btn-primary btn-sm" disabled={envoi || !fichierVersion} onClick={ajouterVersion}>Ajouter la version</button>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn btn-secondary btn-sm" onClick={ouvrirFichier}>Ouvrir le fichier courant (URL signée)</button>
              <button type="button" className="btn btn-secondary btn-sm" disabled={envoi} onClick={extraire}>Extraire / indexer</button>
              <div className="flex items-center gap-2">
                <input className={classesInput} style={{ maxWidth: 220 }} placeholder="Motif d’obsolescence" value={motifObsolete} onChange={e => setMotifObsolete(e.target.value)} />
                <button type="button" className="btn btn-danger btn-sm" disabled={envoi} onClick={obsolete}>Marquer obsolète</button>
              </div>
            </div>

            <div>
              <h4 className="font-semibold text-sm mb-2">Versions</h4>
              <TableSimple colonnes={['Version', 'Fichier', 'Taille', 'SHA-256', 'Statut', 'Déposée le']}>
                {(detail.versions ?? []).map((v: any) => (
                  <tr key={v.id}>
                    <td className={classesTable.td}>v{v.numero_version}</td>
                    <td className={classesTable.td}>{v.fichier_nom}</td>
                    <td className={classesTable.td}>{v.fichier_taille ? `${Math.round(v.fichier_taille / 1024)} Ko` : '—'}</td>
                    <td className={`${classesTable.td} font-mono text-xs`}>{v.sha256 ? `${String(v.sha256).slice(0, 16)}…` : '—'}</td>
                    <td className={classesTable.td}>{v.statut}</td>
                    <td className={classesTable.td}>{formatDateHeure(v.created_at)}</td>
                  </tr>
                ))}
              </TableSimple>
            </div>

            <div>
              <h4 className="font-semibold text-sm mb-2">Extractions</h4>
              {(detail.extractions ?? []).length === 0 ? <Vide message="Aucune extraction." /> : (
                <TableSimple colonnes={['Méthode', 'Statut', 'Pages', 'Erreur', 'Terminée le']}>
                  {(detail.extractions ?? []).map((x: any) => (
                    <tr key={x.id}>
                      <td className={classesTable.td}>{x.methode}</td>
                      <td className={classesTable.td}>{x.statut}</td>
                      <td className={classesTable.td}>{x.nb_pages ?? '—'}</td>
                      <td className={classesTable.td}>{x.erreur || '—'}</td>
                      <td className={classesTable.td}>{formatDateHeure(x.termine_le)}</td>
                    </tr>
                  ))}
                </TableSimple>
              )}
            </div>
          </div>
        </Card>
      )}
    </div>
  )
}
