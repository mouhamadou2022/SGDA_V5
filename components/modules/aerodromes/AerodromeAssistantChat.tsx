// components/modules/aerodromes/AerodromeAssistantChat.tsx
// Assistant AERORISQ dédié à un aérodrome : uniquement des questions/réponses
// sur l'aérodrome consulté (contexte transmis via aerodromeId).
'use client'


import { AerorisqMark } from '@/components/ui/AerorisqMark'
import React, { useEffect, useRef, useState } from 'react'
import {
  Loader2,
  Send,
  Sparkles,
  Trash2,
  User,
} from 'lucide-react'
import { assistantAgent } from '@/lib/ia/agents/assistantAgent'
import type { SourceReference } from '@/lib/ia/agents/assistantAgent'
import { Markdown } from '@/components/ui/markdown'
import { erreurIaEnClair } from '@/lib/ia/aiClient'
import { useAppStore } from '@/lib/store'

interface Props {
  aerodromeId: string
  codeOaci: string
  nom: string
}

interface MessageChat {
  id: string
  role: 'user' | 'assistant'
  content: string
  sources?: SourceReference[]
  date: Date
}

export default function AerodromeAssistantChat({ aerodromeId, codeOaci, nom }: Props) {
  const user = useAppStore(s => s.user)
  const [messages, setMessages] = useState<MessageChat[]>([])
  const [saisie, setSaisie] = useState('')
  const [chargement, setChargement] = useState(false)
  const finConversationRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    finConversationRef.current?.scrollIntoView({ block: 'nearest' })
  }, [messages, chargement])

  useEffect(() => {
    setMessages([])
    setSaisie('')
    setChargement(false)
  }, [aerodromeId])

  const suggestions = [
    `Quelle est la situation générale de ${codeOaci} ?`,
    `Quels sont les écarts ouverts pour ${codeOaci} ?`,
    `Quelles sont les dernières surveillances de ${codeOaci} ?`,
    `Quel est l'état de certification de ${codeOaci} ?`,
    `Quelles actions prioritaires sont recommandées pour ${codeOaci} ?`,
  ]

  const envoyer = async (texteChoisi?: string) => {
    const question = (texteChoisi ?? saisie).trim()
    if (!question || chargement) return

    setMessages(prev => [...prev, {
      id: `u-${Date.now()}`,
      role: 'user',
      content: question,
      date: new Date(),
    }])
    setSaisie('')
    setChargement(true)

    try {
      const reponse = await assistantAgent.chat({
        message: question,
        contexte: {
          module: `aerodrome-${aerodromeId}`,
          aerodromeId,
          userId: user?.id,
        },
        userRole: user?.role || 'inspector',
      })
      setMessages(prev => [...prev, {
        id: `a-${Date.now() + 1}`,
        role: 'assistant',
        content: reponse.message || 'Aucune réponse exploitable.',
        sources: reponse.sources,
        date: new Date(),
      }])
    } catch (error) {
      setMessages(prev => [...prev, {
        id: `a-${Date.now() + 1}`,
        role: 'assistant',
        content: erreurIaEnClair((error as Error)?.message),
        date: new Date(),
      }])
    } finally {
      setChargement(false)
    }
  }

  return (
    <div className="space-y-4 animate-fade-in">
      <div className="p-4 rounded-2xl border border-brand/20 bg-gradient-to-br from-brand-soft/10 to-transparent">
        <p className="text-xs font-semibold uppercase tracking-wide text-foreground/55 mb-1 flex items-center gap-1.5">
          <AerorisqMark className="w-3.5 h-3.5 text-brand" /> Assistant AERORISQ — questions sur l&apos;aérodrome
        </p>
        <p className="text-sm text-foreground leading-relaxed">
          Posez vos questions sur <span className="font-semibold">{codeOaci} — {nom}</span> :
          situation, écarts, surveillances, certification, historique. Les réponses s&apos;appuient
          sur les données réelles SGDA de cet aérodrome.
        </p>
      </div>

      <section className="rounded-2xl border border-border bg-card p-4" aria-label={`Conversation avec AERORISQ sur ${codeOaci}`}>
        <div className="flex items-center justify-between gap-2 mb-3">
          <h4 className="text-sm font-semibold text-foreground flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-brand" /> Échanger avec AERORISQ
          </h4>
          {messages.length > 0 && (
            <button
              type="button"
              onClick={() => { setMessages([]); setSaisie('') }}
              disabled={chargement}
              className="btn btn-ghost h-7 px-2 text-xs gap-1"
              aria-label="Effacer la conversation"
            >
              <Trash2 className="w-3.5 h-3.5" /> Effacer
            </button>
          )}
        </div>

        <div
          className="max-h-[340px] min-h-[180px] overflow-y-auto space-y-3 pr-1"
          aria-live="polite"
          aria-busy={chargement}
        >
          {messages.length === 0 && !chargement ? (
            <div className="h-[180px] flex flex-col items-center justify-center text-center text-foreground/55">
              <AerorisqMark className="w-9 h-9 mb-2 opacity-30" />
              <p className="text-sm">Posez une question sur {codeOaci}</p>
              <p className="text-xs mt-1 max-w-sm">Ex. : « Quels sont les écarts critiques ouverts ? »</p>
            </div>
          ) : (
            messages.map(message => (
              <div key={message.id} className={`flex gap-2.5 ${message.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                {message.role === 'assistant' && (
                  <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-brand/10 text-brand">
                    <AerorisqMark className="w-3.5 h-3.5" />
                  </span>
                )}
                <div className={`max-w-[85%] rounded-xl px-3 py-2.5 text-sm ${
                  message.role === 'user'
                    ? 'bg-brand text-brand-foreground'
                    : 'bg-background border border-border text-foreground'
                }`}>
                  {message.role === 'user'
                    ? <p className="whitespace-pre-wrap break-words">{message.content}</p>
                    : <Markdown texte={message.content} className="text-sm" />}

                  {message.role === 'assistant' && message.sources && message.sources.length > 0 && (
                    <div className="mt-2 pt-2 border-t border-border/60">
                      <p className="text-[10px] font-semibold uppercase tracking-wide text-foreground/50 mb-1">
                        Sources (données SGDA)
                      </p>
                      {message.sources.map((source, i) => (
                        <p key={i} className="text-[11px] text-foreground/65">
                          • {source.title}{source.reference ? ` — ${source.reference}` : ''}
                        </p>
                      ))}
                    </div>
                  )}
                </div>
                {message.role === 'user' && (
                  <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-brand-soft text-brand">
                    <User className="w-3.5 h-3.5" />
                  </span>
                )}
              </div>
            ))
          )}

          {chargement && (
            <div className="flex items-start gap-2.5">
              <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-brand/10 text-brand">
                <AerorisqMark className="w-3.5 h-3.5" />
              </span>
              <div className="flex items-center gap-2 rounded-xl border border-border bg-background px-3 py-2.5 text-xs text-foreground/65">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                AERORISQ analyse les données de {codeOaci}…
              </div>
            </div>
          )}
          <div ref={finConversationRef} />
        </div>

        {messages.length === 0 && !chargement && (
          <div className="mt-3 pt-3 border-t border-border/60">
            <p className="text-[11px] uppercase tracking-wide text-foreground/50 mb-2">Questions suggérées</p>
            <div className="flex flex-wrap gap-1.5">
              {suggestions.map(suggestion => (
                <button
                  key={suggestion}
                  type="button"
                  onClick={() => envoyer(suggestion)}
                  className="rounded-full border border-border bg-background px-2.5 py-1 text-xs text-foreground/75 hover:border-brand hover:text-brand transition-colors text-left"
                >
                  {suggestion}
                </button>
              ))}
            </div>
          </div>
        )}

        <form
          onSubmit={(e) => { e.preventDefault(); void envoyer() }}
          className="mt-3 pt-3 border-t border-border flex gap-2"
        >
          <label htmlFor="assistant-aerodrome-input" className="sr-only">
            Votre question sur {codeOaci}
          </label>
          <input
            id="assistant-aerodrome-input"
            type="text"
            value={saisie}
            onChange={e => setSaisie(e.target.value)}
            placeholder={`Posez votre question sur ${codeOaci}…`}
            className="flex-1 form-input text-sm"
            disabled={chargement}
            autoComplete="off"
          />
          <button
            type="submit"
            disabled={chargement || !saisie.trim()}
            className="btn btn-primary gap-1.5"
            aria-label="Envoyer la question"
          >
            {chargement ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            Envoyer
          </button>
        </form>
      </section>
    </div>
  )
}
