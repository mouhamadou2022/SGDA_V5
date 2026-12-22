'use client'

// components/modules/surveillance/GroupesVerificationPanel.tsx
// Affichage des groupes de vérification (phase 3 certification) sur la
// surveillance : composition, domaines, chef de groupe. Le chef de groupe
// peut signaler un problème au chef d'équipe de certification (notification).

import { useMemo, useState } from 'react'
import { Users, Send, CheckCircle2 } from 'lucide-react'
import { Card } from '@/components/ui/card'
import { useAppStore } from '@/lib/store'
import { groupesPourSurveillance, groupesDirigesPar } from '@/lib/certification/groupesVerification'

export function GroupesVerificationPanel({ surveillanceId }: { surveillanceId: string }) {
  const surveillance = useAppStore(s => s.surveillances.find(x => x.id === surveillanceId))
  const certifications = useAppStore(s => s.certifications)
  const homologations = useAppStore(s => s.homologations)
  const utilisateurs = useAppStore(s => s.utilisateurs)
  const user = useAppStore(s => s.user)
  const addNotification = useAppStore(s => s.addNotification)
  const [messages, setMessages] = useState<Record<string, string>>({})
  const [envoyes, setEnvoyes] = useState<Record<string, boolean>>({})

  const groupes = useMemo(
    () => groupesPourSurveillance(surveillance, certifications, homologations),
    [surveillance, certifications, homologations],
  )
  if (!surveillance || groupes.length === 0) return null

  const nom = (id: string) => {
    const u = utilisateurs.find(x => x.id === id)
    return u ? `${u.prenom || ''} ${u.nom || ''}`.trim() || u.email || id : id
  }
  const groupesDiriges = groupesDirigesPar(groupes, user?.id)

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
        {groupes.map(g => {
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
