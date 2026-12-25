'use client'

// components/modules/messagerie/DemanderAvisModal.tsx
// Demande d'avis contextualisée depuis un objet métier (dossier, écart,
// surveillance, document) à un collègue ANACIM ou à un exploitant.
// Le message rejoint un fil contextuel (ctx-<type>-<id>), est notifié in-app
// et peut aussi être envoyé par email via le canal de notifications existant.

import { useEffect, useMemo, useState } from 'react'
import { Building2, Mail, MessageSquare, Paperclip, Send, Users, X } from 'lucide-react'
import { FormShell } from '@/components/ui/FormShell'
import { AutoResizeTextarea } from '@/components/ui/AutoResizeTextarea'
import { useAppStore } from '@/lib/store'
import { uploadFile } from '@/lib/datastore'
import { messagerieUtils } from '@/lib/messagerieUtils'
import {
  construireConversationIdContexte,
  construireCorpsDemandeAvis,
  construireObjetDemandeAvis,
  LIBELLES_CONTEXTE_MESSAGE,
  modelesDemandeAvis,
  PRIORITES_DEMANDE_AVIS,
  type ContexteDemandeAvis,
  type PrioriteDemandeAvis,
} from '@/lib/messagerieDemandeAvis'

const ROLES_INTERNES = ['admin', 'inspector', 'dg_anacim']
const ROLES_EXPLOITANTS = ['dg_operator', 'focal_operator', 'staff_operator']

const ROLE_LABELS: Record<string, string> = {
  admin: 'Administrateur',
  inspector: 'Inspecteur',
  dg_anacim: 'DG ANACIM',
  dg_operator: 'DG Exploitant',
  focal_operator: 'Point Focal',
  staff_operator: 'Personnel exploitant',
}

interface DemanderAvisModalProps {
  open: boolean
  onClose: () => void
  contexte: ContexteDemandeAvis | null
  userRole: string
  onEnvoye?: () => void
}

const focusClass = 'focus:outline-none focus:shadow-[0_0_0_2px_var(--s-accent)] focus:border-transparent transition-all'

export function DemanderAvisModal({ open, onClose, contexte, userRole, onEnvoye }: DemanderAvisModalProps) {
  const utilisateurs = useAppStore(s => s.utilisateurs || [])
  const aerodromes = useAppStore(s => s.aerodromes || [])
  const user = useAppStore(s => s.user)
  const envoyerMessage = useAppStore(s => s.envoyerMessage)

  const [destinataireId, setDestinataireId] = useState('')
  const [point, setPoint] = useState('')
  const [priorite, setPriorite] = useState<PrioriteDemandeAvis>('normale')
  const [emailAussi, setEmailAussi] = useState(true)
  const [fichiers, setFichiers] = useState<File[]>([])
  const [envoi, setEnvoi] = useState(false)
  const [erreur, setErreur] = useState('')

  useEffect(() => {
    if (!open) return
    setDestinataireId('')
    setPoint('')
    setPriorite('normale')
    setEmailAussi(true)
    setFichiers([])
    setErreur('')
  }, [open, contexte?.type, contexte?.id])

  const internes = useMemo(
    () => utilisateurs.filter(u =>
      ROLES_INTERNES.includes(u.role) && u.statut !== 'inactif' && u.id !== user?.id,
    ),
    [utilisateurs, user?.id],
  )
  const exploitants = useMemo(() => {
    const tous = utilisateurs.filter(u => ROLES_EXPLOITANTS.includes(u.role) && u.statut !== 'inactif')
    if (!contexte?.aerodromeId) return tous
    const deLAerodrome = tous.filter(u => u.aerodrome_id === contexte.aerodromeId)
    return deLAerodrome.length > 0 ? deLAerodrome : tous
  }, [utilisateurs, contexte?.aerodromeId])

  const destinataire = utilisateurs.find(u => u.id === destinataireId)
  const estExploitant = !!destinataire && ROLES_EXPLOITANTS.includes(destinataire.role)
  const aerodromeContexte = contexte?.aerodromeId
    ? aerodromes.find(a => a.id === contexte.aerodromeId)
    : undefined

  if (!contexte) return null

  const labelContexte = LIBELLES_CONTEXTE_MESSAGE[contexte.type] || 'Élément'
  const objet = construireObjetDemandeAvis(contexte, priorite)
  const nomExpediteur = [user?.prenom, user?.nom].filter(Boolean).join(' ').trim() || 'ANACIM'

  const ajouterFichiers = (liste: FileList | null) => {
    if (!liste || liste.length === 0) return
    const candidats = Array.from(liste)
    const validation = messagerieUtils.validerPiecesJointes(candidats)
    if (!validation.valide) {
      setErreur(validation.erreurs.join(' '))
      return
    }
    setErreur('')
    setFichiers(prev => [...prev, ...candidats])
  }

  const envoyer = async () => {
    if (envoi) return
    if (!destinataire) { setErreur('Sélectionnez un destinataire.'); return }
    if (!point.trim()) { setErreur('Précisez le point sur lequel vous demandez un avis.'); return }
    setEnvoi(true)
    setErreur('')
    try {
      const conversationId = construireConversationIdContexte(contexte.type, contexte.id)
      const attachments = await Promise.all(fichiers.map(async file => {
        const path = `messages/${conversationId}/${crypto.randomUUID()}_${file.name}`
        const upload = await uploadFile('documents', path, file)
        if (upload.error || !upload.data?.url) {
          throw new Error(`Pièce jointe « ${file.name} » non enregistrée (${upload.error || 'URL manquante'}).`)
        }
        return { nom: file.name, url: upload.data.url, taille: file.size, type: file.type }
      }))

      envoyerMessage({
        canal: estExploitant ? 'exploitant' : 'interne',
        from_id: user?.id || '',
        from_nom: nomExpediteur,
        from_role: user?.role || userRole,
        to_id: destinataire.id,
        ...(estExploitant ? { aerodrome_id: destinataire.aerodrome_id || contexte.aerodromeId } : {}),
        subject: objet,
        body: construireCorpsDemandeAvis(contexte, point),
        attachments: attachments.length > 0 ? attachments : undefined,
        conversation_id: conversationId,
      }, {
        canalNotification: emailAussi ? 'email' : 'in_app',
        module: estExploitant ? 'operator-messagerie' : 'messagerie',
      })

      onClose()
      onEnvoye?.()
    } catch (e) {
      setErreur((e as Error).message || 'Envoi impossible.')
    } finally {
      setEnvoi(false)
    }
  }

  return (
    <FormShell
      open={open}
      onClose={onClose}
      title="Demander un avis"
      subtitle={`${labelContexte} ${contexte.reference} — ${contexte.titre}`}
      icon={MessageSquare}
      size="2xl"
      dataRole={userRole}
      footer={
        <>
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={envoi}>Annuler</button>
          <button type="button" className="btn btn-primary gap-2" onClick={() => void envoyer()} disabled={envoi}>
            {envoi ? <span className="spinner spinner-sm" /> : <Send className="w-4 h-4" />}
            {envoi ? 'Envoi…' : 'Envoyer la demande'}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {erreur && (
          <p role="alert" className="rounded-lg border border-danger/30 bg-danger-soft px-3 py-2 text-xs text-foreground">
            {erreur}
          </p>
        )}

        <div className="rounded-xl border border-brand/20 bg-brand-soft/20 p-3 text-xs text-foreground space-y-1">
          <p className="font-semibold">Contexte transmis avec la demande</p>
          <p><span className="text-muted-foreground">Type :</span> {labelContexte}</p>
          <p><span className="text-muted-foreground">Référence :</span> <span className="font-mono">{contexte.reference}</span></p>
          <p><span className="text-muted-foreground">Objet :</span> {contexte.titre}</p>
          {aerodromeContexte && (
            <p><span className="text-muted-foreground">Aérodrome :</span> {aerodromeContexte.code_oaci} — {aerodromeContexte.nom}</p>
          )}
        </div>

        <div className="form-field">
          <label className="filter-label flex items-center gap-1"><Users className="w-3 h-3" /> Destinataire *</label>
          <select
            aria-label="Destinataire de la demande d'avis"
            value={destinataireId}
            onChange={e => setDestinataireId(e.target.value)}
            className={`form-select w-full ${focusClass}`}
          >
            <option value="">— Choisir un destinataire —</option>
            {internes.length > 0 && (
              <optgroup label="Collègues ANACIM (interne)">
                {internes.map(u => (
                  <option key={u.id} value={u.id}>{u.prenom} {u.nom} — {ROLE_LABELS[u.role] || u.role}</option>
                ))}
              </optgroup>
            )}
            {exploitants.length > 0 && (
              <optgroup label="Exploitants">
                {exploitants.map(u => (
                  <option key={u.id} value={u.id}>
                    {u.prenom} {u.nom} — {ROLE_LABELS[u.role] || u.role}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
          <p className="field-description">
            Le destinataire reçoit une notification dans SGDA{emailAussi ? ' et un email' : ''}.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="form-field">
            <label className="filter-label">Priorité</label>
            <select
              aria-label="Priorité de la demande"
              value={priorite}
              onChange={e => setPriorite(e.target.value as PrioriteDemandeAvis)}
              className={`form-select w-full ${focusClass}`}
            >
              {PRIORITES_DEMANDE_AVIS.map(p => (
                <option key={p} value={p}>{p === 'normale' ? 'Normale' : p === 'haute' ? 'Haute' : 'Urgente'}</option>
              ))}
            </select>
          </div>
          <div className="form-field">
            <label className="filter-label flex items-center gap-1"><Mail className="w-3 h-3" /> Notification</label>
            <label className="flex items-center gap-2.5 min-h-10 px-3 py-2 rounded-lg border border-border bg-muted/30 text-xs text-foreground cursor-pointer transition-colors hover:border-brand/50">
              <input
                type="checkbox"
                checked={emailAussi}
                onChange={e => setEmailAussi(e.target.checked)}
                className="shrink-0 rounded border border-border"
                style={{ accentColor: 'var(--s-accent)', width: 16, height: 16, padding: 0, flex: '0 0 16px' }}
              />
              <span className="leading-tight">Envoyer aussi par email</span>
            </label>
          </div>
        </div>

        <div className="form-field">
          <label className="filter-label">Objet</label>
          {/* Champ adapté au texte : l'objet complet reste visible (pas de troncature) */}
          <AutoResizeTextarea
            aria-label="Objet de la demande"
            value={objet}
            readOnly
            rows={2}
            className="form-textarea w-full bg-muted/20 text-foreground cursor-default"
          />
        </div>

        <div className="form-field">
          <label className="filter-label">Modèle de demande (optionnel)</label>
          <select
            aria-label="Modèle de demande d'avis"
            value=""
            onChange={e => {
              const modele = modelesDemandeAvis(contexte.type).find(m => m.id === e.target.value)
              if (modele) setPoint(modele.texte)
            }}
            className={`form-select w-full ${focusClass}`}
          >
            <option value="">— Choisir un modèle —</option>
            {modelesDemandeAvis(contexte.type).map(m => (
              <option key={m.id} value={m.id}>{m.label}</option>
            ))}
          </select>
        </div>

        <div className="form-field">
          <label className="filter-label">Point précis à évaluer *</label>
          <textarea
            aria-label="Point précis à évaluer"
            value={point}
            onChange={e => setPoint(e.target.value)}
            rows={4}
            placeholder="Ex. La justification de conformité jointe couvre-t-elle bien la hauteur de bande exigée en § 3.2.1 ?"
            className={`form-textarea w-full ${focusClass}`}
          />
        </div>

        <div className="form-field">
          <label className="filter-label flex items-center gap-1"><Paperclip className="w-3 h-3" /> Pièces jointes (optionnel)</label>
          <input
            aria-label="Ajouter des pièces jointes"
            type="file"
            multiple
            accept=".pdf,.doc,.docx,.xls,.xlsx,.jpg,.jpeg,.png"
            onChange={e => { ajouterFichiers(e.target.files); e.target.value = '' }}
            className="block w-full text-xs text-foreground file:mr-3 file:rounded-lg file:border-0 file:bg-brand-soft file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-brand"
          />
          {fichiers.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {fichiers.map((f, i) => (
                <span key={`${f.name}-${i}`} className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] text-foreground">
                  {f.name}
                  <button type="button" onClick={() => setFichiers(prev => prev.filter((_, j) => j !== i))} aria-label={`Retirer ${f.name}`} className="text-danger">
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>

        {destinataire && (
          <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
            {estExploitant ? <Building2 className="w-3 h-3" /> : <Users className="w-3 h-3" />}
            Fil contextuel : {labelContexte} {contexte.reference}
          </div>
        )}
      </div>
    </FormShell>
  )
}

export default DemanderAvisModal
