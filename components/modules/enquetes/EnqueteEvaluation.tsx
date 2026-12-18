// components/modules/enquetes/EnqueteEvaluation.tsx
// Évaluation d'une enquête par l'inspecteur responsable, puis retour à l'admin.
// L'admin déclenche l'enquête ; l'exploitant répond ; l'inspecteur évalue ;
// l'admin consulte le retour et clôture.
'use client'

import { useMemo, useState } from 'react'
import { useAppStore } from '@/lib/store'
import { Card } from '@/components/ui/card'
import { CheckCircle2, Clock, Lock, MessageSquare, Send, UserCheck } from 'lucide-react'

interface EnqueteEvaluationProps {
  enqueteId: string
  userRole?: string
  onClose: () => void
}

const focusClass = "focus:outline-none focus:shadow-[0_0_0_2px_var(--s-accent)] focus:border-transparent transition-all"

function formatReponse(valeur: unknown, type: string): string {
  if (valeur === undefined || valeur === null || valeur === '') return '—'
  if (Array.isArray(valeur)) return valeur.join(', ')
  if (type === 'likert_5') return `${valeur}/5`
  if (type === 'note_10') return `${valeur}/10`
  return String(valeur)
}

export function EnqueteEvaluation({ enqueteId, userRole = 'admin', onClose }: EnqueteEvaluationProps) {
  const enquetes = useAppStore((s) => s.enquetes)
  const reponsesEnquetes = useAppStore((s) => s.reponsesEnquetes)
  const aerodromes = useAppStore((s) => s.aerodromes)
  const utilisateurs = useAppStore((s) => s.utilisateurs)
  const user = useAppStore((s) => s.user)
  const retournerEnqueteAdmin = useAppStore((s) => s.retournerEnqueteAdmin)

  const enquete = enquetes.find((e) => e.id === enqueteId)
  const reponses = useMemo(
    () => reponsesEnquetes.filter((r) => r.enquete_id === enqueteId),
    [reponsesEnquetes, enqueteId],
  )

  const [evaluation, setEvaluation] = useState(enquete?.evaluation_inspecteur || '')
  const [avis, setAvis] = useState(enquete?.avis_inspecteur || '')
  const [envoi, setEnvoi] = useState(false)

  if (!enquete) return null

  const estResponsable = !!user?.id && enquete.responsable_id === user.id
  const retourRecu = enquete.evaluation_statut === 'retournee'
  const nomDe = (id?: string) => {
    const u = utilisateurs.find((x) => x.id === id)
    return u ? `${u.prenom || ''} ${u.nom || ''}`.trim() || (id || '—') : '—'
  }
  const questions = [...(enquete.questions || [])].sort((a, b) => a.ordre - b.ordre)

  const envoyerRetour = async () => {
    if (!estResponsable || evaluation.trim().length < 10 || envoi) return
    setEnvoi(true)
    try {
      retournerEnqueteAdmin(enquete.id, { evaluation: evaluation.trim(), avis: avis.trim() || undefined })
      onClose()
    } finally {
      setEnvoi(false)
    }
  }

  return (
    <div className="space-y-4" data-role={userRole}>
      {/* Bandeau de statut */}
      {retourRecu ? (
        <Card variant="level" levelColor="success" size="sm" className="bg-success/5">
          <p className="font-medium flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-success" />
            Retour de l'inspecteur reçu — l'admin peut clôturer
          </p>
          <p className="text-xs text-muted-foreground mt-1">
            Par {nomDe(enquete.evalue_par)}
            {enquete.evalue_le ? ` le ${new Date(enquete.evalue_le).toLocaleString('fr-FR')}` : ''}
          </p>
        </Card>
      ) : estResponsable ? (
        <Card variant="level" levelColor="warning" size="sm" className="bg-warning-soft/20">
          <p className="font-medium flex items-center gap-2 text-warning">
            <UserCheck className="w-4 h-4" />
            Vous êtes l'inspecteur responsable : évaluez les réponses puis retournez votre synthèse à l'admin
          </p>
        </Card>
      ) : (
        <Card variant="level" levelColor="primary" size="sm" className="bg-brand-soft">
          <p className="font-medium flex items-center gap-2">
            <Clock className="w-4 h-4" />
            En attente du retour de l'inspecteur responsable
            {enquete.responsable_id ? ` (${nomDe(enquete.responsable_id)})` : ''}
          </p>
          {!enquete.responsable_id && (
            <p className="text-xs text-muted-foreground mt-1">
              Aucun responsable n'est désigné : l'admin doit désigner un inspecteur pour permettre l'évaluation.
            </p>
          )}
        </Card>
      )}

      {/* Retour déjà saisi — lecture seule */}
      {retourRecu && (
        <Card variant="role" size="sm" className="space-y-3">
          <div>
            <p className="text-xs font-semibold uppercase text-brand flex items-center gap-1.5">
              <MessageSquare className="w-3.5 h-3.5" /> Synthèse de l'évaluation
            </p>
            <p className="text-sm mt-1 whitespace-pre-line">{enquete.evaluation_inspecteur || '—'}</p>
          </div>
          {enquete.avis_inspecteur && (
            <div>
              <p className="text-xs font-semibold uppercase text-brand">Avis et recommandations</p>
              <p className="text-sm mt-1 whitespace-pre-line">{enquete.avis_inspecteur}</p>
            </div>
          )}
        </Card>
      )}

      {/* Formulaire d'évaluation — responsable uniquement */}
      {!retourRecu && estResponsable && (
        <Card variant="role" size="sm" className="space-y-3">
          <div className="form-field">
            <label className="text-brand text-xs uppercase font-semibold">
              Synthèse de l'évaluation <span className="text-danger">*</span>
            </label>
            <textarea aria-label="Analyse des réponses, points saillants, niveau de maturité constaté…"
              className={`form-textarea w-full bg-background text-foreground py-3 px-4 rounded-xl ${focusClass}`}
              rows={5}
              value={evaluation}
              onChange={(e) => setEvaluation(e.target.value)}
              placeholder="Analyse des réponses, points saillants, niveau de maturité constaté…"
            />
            <p className="text-[11px] text-muted-foreground mt-1">
              {evaluation.trim().length}/10 caractères minimum
            </p>
          </div>
          <div className="form-field">
            <label className="text-brand text-xs uppercase font-semibold">Avis et recommandations (optionnel)</label>
            <textarea aria-label="Recommandations à l'attention de l'admin…"
              className={`form-textarea w-full bg-background text-foreground py-3 px-4 rounded-xl ${focusClass}`}
              rows={3}
              value={avis}
              onChange={(e) => setAvis(e.target.value)}
              placeholder="Recommandations à l'attention de l'admin…"
            />
          </div>
          <button
            className="btn btn-primary gap-2"
            onClick={envoyerRetour}
            disabled={envoi || evaluation.trim().length < 10}
          >
            {envoi ? <Lock className="w-4 h-4 animate-pulse" /> : <Send className="w-4 h-4" />}
            {envoi ? 'Envoi…' : "Retourner à l'admin"}
          </button>
        </Card>
      )}

      {/* Réponses des exploitants */}
      <div className="space-y-3">
        <p className="text-xs font-semibold uppercase text-brand">
          Réponses des exploitants ({reponses.length})
        </p>
        {reponses.length === 0 && (
          <Card className="text-center text-sm text-muted-foreground">
            Aucune réponse reçue pour le moment.
          </Card>
        )}
        {reponses.map((reponse) => {
          const code = aerodromes.find((a) => a.id === reponse.aerodrome_id)?.code_oaci ?? reponse.aerodrome_id
          return (
            <Card key={reponse.id} variant="role" size="sm" className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="code-oaci-badge">{code}</span>
                <span className="text-xs text-muted-foreground">{reponse.repondant_nom || 'Exploitant'}</span>
                <span className="text-xs text-muted-foreground ml-auto">
                  {reponse.submitted_at ? new Date(reponse.submitted_at).toLocaleString('fr-FR') : ''}
                </span>
                {reponse.score_c1 != null && (
                  <span className="badge neutral">C1 : {Math.round(reponse.score_c1 * 20)}%</span>
                )}
              </div>
              <div className="space-y-2">
                {questions.map((question, index) => (
                  <div key={question.id} className="text-sm">
                    <p className="text-muted-foreground">
                      {index + 1}. {question.texte}
                    </p>
                    <p className="font-medium text-foreground">
                      {formatReponse((reponse.reponses || {})[question.id], question.type)}
                    </p>
                  </div>
                ))}
              </div>
            </Card>
          )
        })}
      </div>

      <div className="flex justify-end">
        <button className="btn btn-secondary" onClick={onClose}>Fermer</button>
      </div>
    </div>
  )
}

export default EnqueteEvaluation
