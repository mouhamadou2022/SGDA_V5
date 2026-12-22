'use client'

// components/modules/surveillance/GroupesVerificationPanel.tsx
// Groupes de vérification sur la surveillance : composition, domaines et chef
// de groupe. Le chef d'équipe (ou l'admin) peut créer/modifier les groupes
// directement depuis le module Surveillance ; les chefs de groupe peuvent
// signaler un problème au chef d'équipe.

import { useEffect, useMemo, useState } from 'react'
import { Users, Send, CheckCircle2, Save, X, PenSquare, Plus } from 'lucide-react'
import { Card } from '@/components/ui/card'
import { useAppStore } from '@/lib/store'
import {
  groupesPourSurveillance,
  groupesDirigesPar,
  normaliserGroupes,
  type GroupeVerification,
} from '@/lib/certification/groupesVerification'
import { appliquerGroupesASurveillance } from '@/lib/groupesVerificationSync'
import { GroupesVerificationPhase3 } from '@/components/modules/certification/GroupesVerificationPhase3'

const DOMAINES_DEFAUT = ['SGS', 'SLI', 'PHY', 'OLS', 'RA', 'ELEC', 'MFP', 'COP', 'OPS']
const STATUTS_GROUPES_VERROUILLES = ['checklist_signee', 'ecarts_signes', 'rapport_signe', 'lettre_signee', 'transmise', 'archivee']

export function GroupesVerificationPanel({ surveillanceId }: { surveillanceId: string }) {
  const surveillance = useAppStore(s => s.surveillances.find(x => x.id === surveillanceId))
  const certifications = useAppStore(s => s.certifications)
  const homologations = useAppStore(s => s.homologations)
  const plannings = useAppStore(s => s.plannings)
  const utilisateurs = useAppStore(s => s.utilisateurs)
  const user = useAppStore(s => s.user)
  const addNotification = useAppStore(s => s.addNotification)
  const [messages, setMessages] = useState<Record<string, string>>({})
  const [envoyes, setEnvoyes] = useState<Record<string, boolean>>({})
  const [editing, setEditing] = useState(false)
  const [draftGroupes, setDraftGroupes] = useState<GroupeVerification[]>([])
  const [saving, setSaving] = useState(false)

  const groupes = useMemo(
    () => groupesPourSurveillance(surveillance, certifications, homologations, plannings),
    [surveillance, certifications, homologations, plannings],
  )

  useEffect(() => {
    setEditing(false)
    setDraftGroupes([])
  }, [surveillanceId])

  if (!surveillance) return null

  const statutVerrouille = STATUTS_GROUPES_VERROUILLES.includes(String(surveillance.statut || ''))
  const peutGerer = (user?.role === 'admin' || user?.id === surveillance.chef_id) && !statutVerrouille
  if (groupes.length === 0 && !peutGerer && !editing) return null

  const nom = (id: string) => {
    const u = utilisateurs.find(x => x.id === id)
    return u ? `${u.prenom || ''} ${u.nom || ''}`.trim() || u.email || id : id
  }
  const groupesDiriges = groupesDirigesPar(groupes, user?.id)

  const inspecteursOptions = utilisateurs
    .filter(u => u.role === 'inspector' && u.statut !== 'inactif' && u.statut !== 'suspendu' && !u.deleted_at)
    .map(u => ({ id: u.id, prenom: u.prenom, nom: u.nom, email: u.email }))
  const expertsDisponibles = Array.from(new Map(
    [...groupes, ...draftGroupes]
      .flatMap(g => g.experts_externes || [])
      .map(e => [e.id, e]),
  ).values())
  const domainesSurveillance = (surveillance.portee && surveillance.portee.length > 0)
    ? surveillance.portee
    : DOMAINES_DEFAUT

  const demarrerEdition = () => {
    setDraftGroupes(normaliserGroupes(groupes))
    setEditing(true)
  }

  const annulerEdition = () => {
    setEditing(false)
    setDraftGroupes([])
  }

  const enregistrerGroupes = async () => {
    if (saving) return
    setSaving(true)
    try {
      const result = await appliquerGroupesASurveillance({
        surveillanceId: surveillance.id,
        groupes: draftGroupes,
        utilisateurId: user?.id,
      })
      if (!result.ok) {
        addNotification({
          user_id: user?.id || '',
          type: 'warning',
          title: 'Groupes incomplets',
          message: result.erreur || 'Veuillez compléter les groupes.',
          canal: 'in_app',
        })
        return
      }
      addNotification({
        user_id: user?.id || '',
        type: 'success',
        title: 'Groupes de vérification enregistrés',
        message: `${normaliserGroupes(draftGroupes).length} groupe(s) — domaines délégués aux chefs de groupe.`,
        canal: 'in_app',
      })
      setEditing(false)
      setDraftGroupes([])
    } catch (err) {
      addNotification({
        user_id: user?.id || '',
        type: 'danger',
        title: 'Enregistrement impossible',
        message: err instanceof Error ? err.message : 'Erreur lors de la sauvegarde des groupes.',
        canal: 'in_app',
      })
    } finally {
      setSaving(false)
    }
  }

  const signaler = (groupeId: string, groupeNom: string) => {
    const texte = (messages[groupeId] || '').trim()
    if (texte.length < 5) return
    const chefId = surveillance.chef_id
    addNotification({
      user_id: chefId,
      type: 'warning',
      title: `Signalement groupe — ${groupeNom}`,
      message: `${nom(user?.id || '')} (chef du groupe ${groupeNom}) a signalé : ${texte.slice(0, 500)}`,
      canal: 'in_app',
      link: `/surveillance/${surveillanceId}`,
    })
    addNotification({
      user_id: user?.id || '',
      type: 'success',
      title: 'Signalement transmis',
      message: `Le chef d’équipe ${nom(chefId)} a été informé.`,
      canal: 'in_app',
    })
    setMessages(prev => ({ ...prev, [groupeId]: '' }))
    setEnvoyes(prev => ({ ...prev, [groupeId]: true }))
  }

  return (
    <Card
      icon={<Users className="w-4 h-4 text-brand" />}
      title="Groupes de vérification"
      badge={<span className="badge outline text-[11px]">{groupes.length} groupe(s)</span>}
    >
      <div className="space-y-3">
        {peutGerer && !editing && (
          <div className="flex justify-end">
            <button type="button" onClick={demarrerEdition} className="btn btn-sm btn-secondary gap-1.5">
              {groupes.length > 0 ? <PenSquare className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
              {groupes.length > 0 ? 'Modifier les groupes' : 'Créer des groupes'}
            </button>
          </div>
        )}
        {editing && (
          <div className="space-y-3">
            <GroupesVerificationPhase3
              groupes={draftGroupes}
              experts={expertsDisponibles}
              inspecteurs={inspecteursOptions}
              domaines={domainesSurveillance}
              onChange={setDraftGroupes}
              afficherExperts={expertsDisponibles.length > 0}
            />
            <div className="flex items-center justify-end gap-2">
              <button type="button" onClick={annulerEdition} disabled={saving} className="btn btn-sm btn-secondary gap-1.5">
                <X className="w-3.5 h-3.5" /> Annuler
              </button>
              <button type="button" onClick={enregistrerGroupes} disabled={saving} className="btn btn-sm btn-primary gap-1.5">
                <Save className="w-3.5 h-3.5" /> {saving ? 'Enregistrement…' : 'Enregistrer les groupes'}
              </button>
            </div>
          </div>
        )}

        {!editing && groupes.length === 0 && peutGerer && (
          <p className="text-sm text-muted-foreground">
            Aucun groupe configuré. Créez des groupes, désignez un chef de groupe et attribuez les domaines et inspecteurs.
          </p>
        )}

        {!editing && groupes.map(g => {
          const estChef = groupesDiriges.some(x => x.id === g.id)
          return (
            <article key={g.id} className="rounded-xl border border-border p-3 space-y-2">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <p className="text-sm font-semibold text-foreground">{g.nom}</p>
                <span className="badge primary text-[11px]">
                  Chef : {g.chef_id ? nom(g.chef_id) : '—'}
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5 text-[11px]">
                {g.domaines.map(d => <span key={d} className="badge outline">{d}</span>)}
              </div>
              <p className="text-xs text-muted-foreground">
                <span className="font-medium text-foreground">Inspecteurs :</span>{' '}
                {g.membres_ids.length > 0 ? g.membres_ids.map(nom).join(', ') : '—'}
              </p>
              {g.experts_externes.length > 0 && (
                <p className="text-xs text-muted-foreground">
                  <span className="font-medium text-foreground">Experts externes :</span>{' '}
                  {g.experts_externes.map(e => `${e.nom}${e.specialite ? ` (${e.specialite})` : ''}`).join(', ')}
                </p>
              )}
              {estChef && (
                <div className="pt-2 border-t border-border space-y-2">
                  <p className="text-[11px] text-muted-foreground">
                    Vous coordonnez ce groupe. En cas de difficulté, signalez-le au chef d’équipe ({nom(surveillance.chef_id)}).
                  </p>
                  {envoyes[g.id] && (
                    <p className="flex items-center gap-1 text-[11px] text-success">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Signalement transmis au chef d’équipe.
                    </p>
                  )}
                  <div className="flex gap-2">
                    <textarea
                      aria-label={`Signalement au chef d’équipe — ${g.nom}`}
                      value={messages[g.id] || ''}
                      onChange={e => setMessages(prev => ({ ...prev, [g.id]: e.target.value }))}
                      rows={2}
                      placeholder="Décrire le problème ou le besoin de coordination…"
                      className="form-textarea flex-1 text-xs"
                    />
                    <button
                      type="button"
                      className="btn btn-sm btn-primary gap-1 self-end"
                      onClick={() => signaler(g.id, g.nom)}
                      disabled={(messages[g.id] || '').trim().length < 5}
                    >
                      <Send className="w-3.5 h-3.5" /> Signaler
                    </button>
                  </div>
                </div>
              )}
            </article>
          )
        })}
      </div>
    </Card>
  )
}

export default GroupesVerificationPanel
