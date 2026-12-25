// components/modules/messagerie/MessagerieModule.tsx
'use client'

import { useState, useMemo, useEffect, useCallback } from 'react'
import { Card } from '@/components/ui/card'
import { FormShell } from '@/components/ui/FormShell'
import { useAppStore, type Message } from '@/lib/store'
import { ModuleHeader } from '@/components/layout/ModuleHeader'
import { formatDate } from '@/lib/utils'
import {
  Mail, Send, Inbox, FileText, Paperclip, Download, Trash2, Archive, Star,
  Search, Users, Building, Clock, Plus, Filter, MessageSquare,
} from 'lucide-react'
import { ComposeMessage } from './ComposeMessage'
import type { AuthUser } from '@/lib/auth'
import { subscribeToMessages } from '@/lib/datastore'
import { clavierActivation } from '@/lib/a11y'
import {
  LIBELLES_CONTEXTE_MESSAGE,
  parserContexteConversation,
  type TypeContexteMessage,
} from '@/lib/messagerieDemandeAvis'
import {
  estMessageArchivePour,
  estMessageNonLuPour,
  estMessageSupprimePour,
} from '@/lib/messagerieLecture'
import { calculerIndicateursMessagerie } from '@/lib/messagerieIndicateurs'
import {
  construireCorpsEmailDepuisFil,
  construireMailtoOutlook,
  emailUtilisateur,
} from '@/lib/messagerieOutlook'

const focusClass = "focus:outline-none focus:shadow-[0_0_0_2px_var(--s-accent)] focus:border-transparent transition-all"
const selectStyle = {
  backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='14' viewBox='0 0 24 24' fill='none' stroke='%2394a3b8' stroke-width='2'%3E%3Cpolyline points='6 9 12 15 18 9'/%3E%3C/svg%3E")`,
  backgroundPosition: 'right 0.75rem center',
  backgroundRepeat: 'no-repeat'
}

interface ContexteThread {
  type: TypeContexteMessage
  id: string
  label: string
  reference: string
  titre: string
  module?: string
  actionLabel?: string
}

interface MessageThread {
  key: string
  id: string
  canal: Message['canal']
  messages: Message[]
  lastMessage: Message
  subject: string
  contexte: ContexteThread | null
  unreadCount: number
  hasAttachment: boolean
  inInbox: boolean
  inSent: boolean
  archived: boolean
  enAttenteReponse: boolean
  joursAttente: number
}

function estDestinataireMessage(msg: Message, userId: string): boolean {
  return Array.isArray(msg.to_id) ? msg.to_id.includes(userId) : msg.to_id === userId
}

function estEnCopieMessage(msg: Message, userId: string): boolean {
  return Array.isArray(msg.cc_id) && msg.cc_id.includes(userId)
}

function nomUtilisateurComplet(u: { prenom?: string | null; nom?: string | null; email?: string | null } | undefined): string {
  if (!u) return ''
  return [u.prenom, u.nom].filter(Boolean).join(' ').trim() || u.email || ''
}

export function MessagerieModule({ user: userProp }: { user: AuthUser }) {
  const messages = useAppStore((s) => s.messages)
  const utilisateurs = useAppStore((s) => s.utilisateurs)
  const dossiers = useAppStore((s) => s.dossiers)
  const ecarts = useAppStore((s) => s.ecarts)
  const kitDocuments = useAppStore((s) => s.kitDocuments)
  const envoyerMessage = useAppStore((s) => s.envoyerMessage)
  const marquerCommeLu = useAppStore((s) => s.marquerCommeLu)
  const supprimerMessage = useAppStore((s) => s.supprimerMessage)
  const archiverMessage = useAppStore((s) => s.archiverMessage)
  const marquerCommeNonLu = useAppStore((s) => s.marquerCommeNonLu)
  const storeUser = useAppStore((s) => s.user)
  const user = userProp || storeUser
  const userId = user?.id || ''
  const userRole = user?.role || 'inspector'

  // Abonnement temps réel aux nouveaux messages
  useEffect(() => {
    if (!userId) return
    const sub = subscribeToMessages(userId, (payload) => {
      if (payload.new) {
        useAppStore.getState().setMessages([...useAppStore.getState().messages, payload.new as Message])
      }
    })
    return () => { sub?.unsubscribe?.() }
  }, [userId])

  const [canal, setCanal] = useState<'interne' | 'exploitant'>(
    userRole === 'dg_operator' || userRole === 'focal_operator' || userRole === 'staff_operator'
      ? 'exploitant'
      : 'interne'
  )
  const [view, setView] = useState<'inbox' | 'sent' | 'archived'>('inbox')
  const [typeFilter, setTypeFilter] = useState<'tous' | 'avis' | 'generaux'>('tous')
  const [selectedThreadKey, setSelectedThreadKey] = useState<string | null>(null)
  const [showCompose, setShowCompose] = useState(false)
  const [searchTerm, setSearchTerm] = useState('')
  const [replyContent, setReplyContent] = useState('')
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false)
  const [threadToDelete, setThreadToDelete] = useState<MessageThread | null>(null)
  const [maintenant] = useState<number>(() => Date.now())

  const isOperator = userRole === 'dg_operator' || userRole === 'focal_operator' || userRole === 'staff_operator'

  const resoudreContexte = useCallback((conversationId?: string | null): ContexteThread | null => {
    const parsed = parserContexteConversation(conversationId)
    if (!parsed) return null
    const label = LIBELLES_CONTEXTE_MESSAGE[parsed.type] || 'Élément'
    if (parsed.type === 'dossier') {
      const dossier = dossiers?.find((d) => d.id === parsed.id)
      return {
        type: parsed.type,
        id: parsed.id,
        label,
        reference: dossier?.reference || parsed.id,
        titre: dossier?.titre || 'Dossier',
        module: 'dossiers',
        actionLabel: 'Ouvrir le dossier',
      }
    }
    if (parsed.type === 'ecart') {
      const ecart = ecarts?.find((e) => e.id === parsed.id)
      return {
        type: parsed.type,
        id: parsed.id,
        label,
        reference: ecart?.reference || parsed.id,
        titre: ecart?.libelle || 'Écart',
        module: 'plans-actions',
        actionLabel: 'Ouvrir les écarts & PAC',
      }
    }
    if (parsed.type === 'document') {
      const doc = kitDocuments?.find((d) => d.id === parsed.id)
      return {
        type: parsed.type,
        id: parsed.id,
        label,
        reference: doc?.reference_base || doc?.version || parsed.id,
        titre: doc?.nom || 'Document du Kit',
        module: 'kit',
        actionLabel: 'Ouvrir le Kit Inspecteur',
      }
    }
    return { type: parsed.type, id: parsed.id, label, reference: parsed.id, titre: label }
  }, [dossiers, ecarts, kitDocuments])

  const nomUtilisateur = useCallback((id?: string | null): string => {
    if (!id) return ''
    const u = utilisateurs?.find((x) => x.id === id)
    return nomUtilisateurComplet(u) || id
  }, [utilisateurs])

  const nomDestinataires = useCallback((msg: Message): string => {
    const ids = Array.isArray(msg.to_id) ? msg.to_id : [msg.to_id]
    return ids.map((id) => nomUtilisateur(id)).filter(Boolean).join(', ') || '—'
  }, [nomUtilisateur])

  const threads = useMemo<MessageThread[]>(() => {
    const map = new Map<string, Message[]>()
    for (const msg of messages || []) {
      if (estMessageSupprimePour(msg, userId)) continue
      const conversationId = msg.conversation_id || msg.id
      const key = `${msg.canal}:${conversationId}`
      const liste = map.get(key)
      if (liste) liste.push(msg)
      else map.set(key, [msg])
    }

    const resultat: MessageThread[] = []
    for (const [key, liste] of map.entries()) {
      const sorted = [...liste].sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime())
      const last = sorted[sorted.length - 1]
      if (!last) continue
      const conversationId = last.conversation_id || last.id
      const sujetBase = (sorted.find((m) => m.subject && !/^re:\s*/i.test(m.subject))?.subject
        || last.subject
        || '(Sans objet)').replace(/^re:\s*/i, '')
      const unreadCount = sorted.filter((m) =>
        estDestinataireMessage(m, userId) && estMessageNonLuPour(m, userId),
      ).length
      const recus = sorted.some((m) => estDestinataireMessage(m, userId) || estEnCopieMessage(m, userId))
      const envoyes = sorted.some((m) => m.from_id === userId)
      const archived = sorted.every((m) => estMessageArchivePour(m, userId))
      const enAttenteReponse = last.from_id === userId
      const joursAttente = enAttenteReponse
        ? Math.max(0, Math.floor((maintenant - new Date(last.created_at).getTime()) / 86400000))
        : 0
      resultat.push({
        key,
        id: conversationId,
        canal: last.canal,
        messages: sorted,
        lastMessage: last,
        subject: sujetBase,
        contexte: resoudreContexte(conversationId),
        unreadCount,
        hasAttachment: sorted.some((m) => (m.attachments?.length || 0) > 0),
        inInbox: recus && !archived,
        inSent: envoyes && !archived,
        archived,
        enAttenteReponse,
        joursAttente,
      })
    }
    return resultat.sort((a, b) => new Date(b.lastMessage.created_at).getTime() - new Date(a.lastMessage.created_at).getTime())
  }, [messages, userId, resoudreContexte, maintenant])

  const filteredThreads = useMemo(() => {
    return threads.filter((thread) => {
      if (thread.canal !== canal) return false
      if (view === 'inbox' && !thread.inInbox) return false
      if (view === 'sent' && !thread.inSent) return false
      if (view === 'archived' && !thread.archived) return false
      if (typeFilter === 'avis' && !thread.contexte) return false
      if (typeFilter === 'generaux' && thread.contexte) return false

      if (searchTerm) {
        const term = searchTerm.toLowerCase()
        const haystack = [
          thread.subject,
          thread.contexte?.reference || '',
          thread.contexte?.titre || '',
          ...thread.messages.map((m) => `${m.from_nom} ${m.body}`),
        ].join(' ').toLowerCase()
        if (!haystack.includes(term)) return false
      }
      return true
    })
  }, [threads, canal, view, typeFilter, searchTerm])

  const selectedThread = useMemo(
    () => (selectedThreadKey ? threads.find((t) => t.key === selectedThreadKey) || null : null),
    [threads, selectedThreadKey],
  )

  const indicateurs = useMemo(
    () => calculerIndicateursMessagerie(messages || [], userId),
    [messages, userId],
  )

  const nonLusCount = useMemo(() => {
    return threads
      .filter((t) => t.canal === canal && !t.archived)
      .reduce((acc, t) => acc + t.unreadCount, 0)
  }, [threads, canal])

  const nonLusInterneCount = useMemo(() => {
    return threads
      .filter((t) => t.canal === 'interne')
      .reduce((acc, t) => acc + t.unreadCount, 0)
  }, [threads])

  const nonLusExploitantCount = useMemo(() => {
    return threads
      .filter((t) => t.canal === 'exploitant')
      .reduce((acc, t) => acc + t.unreadCount, 0)
  }, [threads])

  const sentCount = useMemo(() => {
    return threads.filter((t) => t.canal === canal && t.inSent).length
  }, [threads, canal])

  const archivedCount = useMemo(() => {
    return threads.filter((t) => t.canal === canal && t.archived).length
  }, [threads, canal])

  const getInitials = (nomComplet: string) => {
    const parts = (nomComplet || '').trim().split(/\s+/)
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
    return `${parts[1]?.[0] || ''}${parts[0]?.[0] || ''}`.toUpperCase()
  }

  const handleThreadClick = (thread: MessageThread) => {
    setSelectedThreadKey(thread.key)
    for (const msg of thread.messages) {
      const recu = estDestinataireMessage(msg, userId)
      if (recu && estMessageNonLuPour(msg, userId)) marquerCommeLu(msg.id, userId)
    }
  }

  const handleSendReply = () => {
    if (!selectedThread || !replyContent.trim()) return
    const dernierAutre = [...selectedThread.messages].reverse().find((m) => m.from_id !== userId)
    const cible = dernierAutre || selectedThread.lastMessage
    const destinataireId = cible.from_id !== userId
      ? cible.from_id
      : (Array.isArray(cible.to_id) ? cible.to_id[0] : cible.to_id)
    if (!destinataireId) return
    envoyerMessage({
      canal: selectedThread.canal,
      from_id: userId,
      from_nom: nomUtilisateurComplet(user) || user?.nom || 'ANACIM',
      from_role: userRole,
      to_id: destinataireId,
      ...(selectedThread.lastMessage.aerodrome_id ? { aerodrome_id: selectedThread.lastMessage.aerodrome_id } : {}),
      subject: /^re:\s*/i.test(selectedThread.subject) ? selectedThread.subject : `Re: ${selectedThread.subject}`,
      body: replyContent,
      conversation_id: selectedThread.id,
    } as Omit<Message, 'id' | 'created_at'>)
    setReplyContent('')
  }

  const handleDeleteThread = () => {
    if (!threadToDelete) return
    for (const msg of threadToDelete.messages) supprimerMessage(msg.id, userId)
    if (selectedThreadKey === threadToDelete.key) setSelectedThreadKey(null)
    setShowDeleteConfirm(false)
    setThreadToDelete(null)
  }

  const handleArchiveThread = (thread: MessageThread) => {
    for (const msg of thread.messages) archiverMessage(msg.id, userId)
    if (selectedThreadKey === thread.key) setSelectedThreadKey(null)
  }

  const handleMarkThreadUnread = (thread: MessageThread) => {
    const cible = [...thread.messages].reverse().find((m) =>
      estDestinataireMessage(m, userId) || estEnCopieMessage(m, userId),
    )
    if (cible) marquerCommeNonLu(cible.id, userId)
  }

  const handleRelancer = (thread: MessageThread) => {
    const dernier = thread.lastMessage
    const destinataireId = Array.isArray(dernier.to_id) ? dernier.to_id[0] : dernier.to_id
    if (!destinataireId) return
    envoyerMessage({
      canal: thread.canal,
      from_id: userId,
      from_nom: nomUtilisateurComplet(user) || user?.nom || 'ANACIM',
      from_role: userRole,
      to_id: destinataireId,
      ...(dernier.aerodrome_id ? { aerodrome_id: dernier.aerodrome_id } : {}),
      subject: `Relance — ${thread.subject}`,
      body: `Bonjour,\n\nJe reviens vers vous concernant « ${thread.subject} » : ma demande du ${new Date(dernier.created_at).toLocaleDateString('fr-FR')} est toujours en attente de votre retour.\n\nMerci d’avance.`,
      conversation_id: thread.id,
    } as Omit<Message, 'id' | 'created_at'>, { canalNotification: 'email' })
  }

  const DeleteConfirmModal = () => (
    <FormShell
      open={showDeleteConfirm}
      onClose={() => setShowDeleteConfirm(false)}
      title="Confirmer la suppression"
      icon={Trash2}
      size="md"
      dataRole={userRole}
      footer={
        <>
          <button className="btn btn-secondary" onClick={() => setShowDeleteConfirm(false)}>Annuler</button>
          <button className="btn btn-danger" onClick={handleDeleteThread}>Supprimer</button>
        </>
      }
    >
      <p className="text-foreground">Masquer cette conversation pour vous ?</p>
      <p className="text-small text-muted-foreground mt-2">
        Les messages restent conservés pour les autres participants ; ils disparaissent de votre messagerie.
      </p>
    </FormShell>
  )

  const dernierCorrespondant = selectedThread
    ? ([...selectedThread.messages].reverse().find((m) => m.from_id !== userId) || selectedThread.lastMessage)
    : null

  const handleOuvrirOutlook = (thread: MessageThread) => {
    const dernier = thread.lastMessage
    const cible = thread.enAttenteReponse
      ? dernier
      : ([...thread.messages].reverse().find((m) => m.from_id !== userId) || dernier)
    const destinataireId = cible.from_id !== userId
      ? cible.from_id
      : (Array.isArray(cible.to_id) ? cible.to_id[0] : cible.to_id)
    const compte = utilisateurs?.find((u) => u.id === destinataireId)
    const email = emailUtilisateur(compte)
    const sujet = /^re:\s*/i.test(thread.subject) ? thread.subject : `Re: ${thread.subject}`
    const corps = construireCorpsEmailDepuisFil({
      sujet: thread.subject,
      contexte: thread.contexte
        ? { label: thread.contexte.label, reference: thread.contexte.reference, titre: thread.contexte.titre }
        : null,
      dernierMessage: {
        auteur: cible.from_nom || '—',
        date: new Date(cible.created_at).toLocaleString('fr-FR'),
        corps: cible.body,
      },
    })
    const url = construireMailtoOutlook({ to: email, subject: sujet, body: corps })
    if (typeof window !== 'undefined') window.location.href = url
  }

  return (
    <div className="space-y-6 animate-fade-up" data-role={userRole} data-module="messagerie">

      {/* En-tête */}
      <ModuleHeader
        icon={<Mail />}
        title="Messagerie"
        description="Communication interne, exploitants et demandes d’avis contextuelles"
        actions={<button onClick={() => setShowCompose(true)} className="btn btn-primary gap-2">
          <Plus className="w-4 h-4" /> Nouveau message
        </button>}
      />

      {/* Barre d'outils */}
      <Card className="border-brand/20 bg-brand-soft/30" icon={<Filter className="w-4 h-4 text-brand" />} title="Filtres & recherche">
        <div className="flex flex-wrap items-center gap-3">

          {/* Canal */}
          <div className="view-toggle">
            <button
              onClick={() => !isOperator && setCanal('interne')}
              disabled={isOperator}
              className={canal === 'interne' ? 'active' : ''}
              title="Messagerie interne"
            >
              <Users className="w-4 h-4" />
              <span>Interne</span>
              {nonLusInterneCount > 0 && (
                <span className="inline-flex items-center ml-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium bg-danger-soft text-danger border border-danger/20">
                  {nonLusInterneCount}
                </span>
              )}
            </button>
            <button
              onClick={() => setCanal('exploitant')}
              className={canal === 'exploitant' ? 'active' : ''}
              title="Messagerie exploitants"
            >
              <Building className="w-4 h-4" />
              <span>Exploitant</span>
              {nonLusExploitantCount > 0 && (
                <span className="inline-flex items-center ml-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium bg-danger-soft text-danger border border-danger/20">
                  {nonLusExploitantCount}
                </span>
              )}
            </button>
          </div>

          {/* Vues */}
          <div className="view-toggle">
            <button
              className={view === 'inbox' ? 'active' : ''}
              onClick={() => setView('inbox')}
              title="Conversations reçues"
            >
              <Inbox className="w-4 h-4" />
              <span>Réception</span>
              {nonLusCount > 0 && (
                <span className="inline-flex items-center ml-2 px-2 py-0.5 rounded-full text-xs font-medium bg-danger-soft text-danger border border-danger/20">
                  {nonLusCount}
                </span>
              )}
            </button>
            <button
              className={view === 'sent' ? 'active' : ''}
              onClick={() => setView('sent')}
              title="Conversations envoyées"
            >
              <Send className="w-4 h-4" />
              <span>Envoyés</span>
              {sentCount > 0 && (
                <span className="inline-flex items-center ml-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium bg-muted text-muted-foreground border border-border">
                  {sentCount}
                </span>
              )}
            </button>
            <button
              className={view === 'archived' ? 'active' : ''}
              onClick={() => setView('archived')}
              title="Conversations archivées"
            >
              <Archive className="w-4 h-4" />
              <span>Archivés</span>
              {archivedCount > 0 && (
                <span className="inline-flex items-center ml-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium bg-muted text-muted-foreground border border-border">
                  {archivedCount}
                </span>
              )}
            </button>
          </div>

          {/* Type */}
          <select
            aria-label="Filtrer les conversations par type"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as 'tous' | 'avis' | 'generaux')}
            className={`h-10 px-3 pr-8 rounded-xl border border-border bg-background text-foreground text-sm cursor-pointer appearance-none ${focusClass}`}
            style={selectStyle}
          >
            <option value="tous">Tous types</option>
            <option value="avis">Demandes d’avis</option>
            <option value="generaux">Messages généraux</option>
          </select>

          {/* Recherche */}
          <div className="flex-1 min-w-[200px] relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <input aria-label="Rechercher une conversation..."
              type="text"
              placeholder="Rechercher un objet, un contexte, un expéditeur..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className={`w-full h-10 pl-9 pr-3 rounded-xl border border-border bg-background text-foreground placeholder:text-muted-foreground ${focusClass}`}
            />
          </div>
        </div>
      </Card>

      {/* Indicateurs des demandes d'avis */}
      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-icon bg-brand-soft">
            <MessageSquare className="w-5 h-5 text-brand" />
          </div>
          <div className="kpi-label">Demandes d’avis</div>
          <div className="kpi-value">{indicateurs.demandesAvis}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-icon bg-warning-soft">
            <Clock className="w-5 h-5 text-warning" />
          </div>
          <div className="kpi-label">En attente</div>
          <div className="kpi-value">{indicateurs.enAttente}</div>
          {indicateurs.enSouffrance > 0 && (
            <p className="text-[11px] text-danger mt-0.5">{indicateurs.enSouffrance} en souffrance</p>
          )}
        </div>
        <div className="kpi-card">
          <div className="kpi-icon bg-success-soft">
            <Send className="w-5 h-5 text-success" />
          </div>
          <div className="kpi-label">Taux de réponse</div>
          <div className="kpi-value">
            {indicateurs.tauxReponse !== null ? `${indicateurs.tauxReponse} %` : '—'}
          </div>
        </div>
        <div className="kpi-card">
          <div className="kpi-icon bg-info-soft">
            <Clock className="w-5 h-5 text-info" />
          </div>
          <div className="kpi-label">Délai moyen</div>
          <div className="kpi-value">
            {indicateurs.delaiMoyenHeures !== null
              ? (indicateurs.delaiMoyenHeures >= 48
                  ? `${Math.round(indicateurs.delaiMoyenHeures / 24)} j`
                  : `${indicateurs.delaiMoyenHeures} h`)
              : '—'}
          </div>
        </div>
      </div>

      {/* Grille conversations */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

        {/* Liste des conversations */}
        <div className="card col-span-1 overflow-hidden animate-fade-in border-border shadow-md">
          <div className="card-header bg-gradient-to-r from-brand/5 to-transparent border-b border-border py-3 px-4">
            <div className="card-title text-sm font-semibold text-foreground flex items-center justify-between gap-2">
              <span>
                {view === 'inbox' && '📥 Conversations reçues'}
                {view === 'sent' && '📤 Conversations envoyées'}
                {view === 'archived' && '📦 Conversations archivées'}
              </span>
              <span className="badge outline text-[11px]">{filteredThreads.length}</span>
            </div>
          </div>
          <div className="card-content p-0 max-h-[560px] overflow-y-auto">
            {filteredThreads.length === 0 ? (
              <div className="p-10 text-center text-muted-foreground animate-fade-in">
                <Mail className="w-14 h-14 mx-auto mb-3 opacity-30" />
                <p className="text-sm font-medium">Aucune conversation trouvée</p>
                <p className="text-xs mt-1">Modifiez vos critères de recherche</p>
              </div>
            ) : (
              <div className="divide-y divide-border">
                {filteredThreads.map((thread, idx) => {
                  const dernier = thread.lastMessage
                  const estMoi = dernier.from_id === userId
                  const nomAffiche = estMoi ? `À: ${nomDestinataires(dernier)}` : dernier.from_nom
                  const estSelectionne = selectedThreadKey === thread.key
                  const urgent = /\[URGENT\]/i.test(thread.subject) || thread.messages.some((m) => /\[URGENT\]/i.test(m.subject))
                  return (
                    <div role="button" tabIndex={0} onKeyDown={clavierActivation}
                      key={thread.key}
                      className={`p-4 cursor-pointer hover:bg-brand-soft transition-all duration-200 ${
                        thread.unreadCount > 0 ? 'bg-brand-soft/60' : ''
                      } ${estSelectionne ? 'border-l-4 border-l-brand bg-brand-soft/30' : ''}`}
                      onClick={() => handleThreadClick(thread)}
                      style={{ animationDelay: `${idx * 25}ms` }}
                    >
                      <div className="flex items-start gap-3">
                        <div className="w-10 h-10 rounded-full bg-brand-soft flex items-center justify-center flex-shrink-0 shadow-sm">
                          <span className="text-brand font-semibold text-sm">{getInitials(nomAffiche.replace(/^À:\s*/, ''))}</span>
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between flex-wrap gap-1 mb-0.5">
                            <span className="font-semibold text-foreground text-sm truncate">{nomAffiche}</span>
                            <span className="text-xs text-muted-foreground bg-muted px-2 py-0.5 rounded-full">
                              {formatDate(dernier.created_at, 'relative')}
                            </span>
                          </div>
                          <p className="text-sm font-medium text-foreground truncate mb-0.5">{thread.subject}</p>
                          <p className="text-xs text-muted-foreground truncate line-clamp-2">{dernier.body}</p>
                          <div className="flex flex-wrap items-center gap-1.5 mt-2">
                            {thread.unreadCount > 0 && (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-danger-soft text-danger border border-danger/20">
                                {thread.unreadCount} non lu{thread.unreadCount > 1 ? 's' : ''}
                              </span>
                            )}
                            {thread.contexte && (
                              <span className="badge primary text-[11px] px-2 py-0.5 inline-flex items-center gap-1">
                                <MessageSquare className="w-3 h-3" />
                                {thread.contexte.label}
                              </span>
                            )}
                            {urgent && <span className="badge danger text-[11px] px-2 py-0.5">Urgent</span>}
                            {thread.enAttenteReponse && thread.contexte && (
                              <span className="badge warning text-[11px] px-2 py-0.5">
                                En attente {thread.joursAttente} j
                              </span>
                            )}
                            {thread.messages.length > 1 && (
                              <span className="badge outline text-[11px] px-2 py-0.5">
                                {thread.messages.length} messages
                              </span>
                            )}
                            {thread.hasAttachment && (
                              <span className="badge outline text-[11px] px-2 py-0.5">
                                <Paperclip className="w-3 h-3 inline mr-0.5" />
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>

        {/* Détail du fil */}
        <div className="card col-span-2 animate-fade-in border-border shadow-md" style={{ animationDelay: '100ms' }}>
          {selectedThread ? (
            <>
              <div className="card-header bg-gradient-to-r from-brand/5 to-transparent border-b border-border flex items-start justify-between flex-wrap gap-3 py-4 px-5">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="card-title text-base font-bold text-foreground">{selectedThread.subject}</h3>
                    {/\[URGENT\]/i.test(selectedThread.subject) && <span className="badge danger text-[11px]">Urgent</span>}
                    {selectedThread.contexte && (
                      <span className="badge primary text-[11px]">{selectedThread.contexte.label}</span>
                    )}
                    {selectedThread.enAttenteReponse && (
                      <span className="badge warning text-[11px]">
                        En attente de réponse{selectedThread.joursAttente > 0 ? ` · ${selectedThread.joursAttente} j` : ''}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground mt-1">
                    Dernier message : {formatDate(selectedThread.lastMessage.created_at, 'long')}
                    {dernierCorrespondant && dernierCorrespondant.from_id !== userId
                      ? ` · De ${dernierCorrespondant.from_nom}`
                      : ` · À ${nomDestinataires(selectedThread.lastMessage)}`}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {selectedThread.enAttenteReponse && (
                    <button
                      type="button"
                      className="btn btn-sm btn-secondary gap-1.5"
                      onClick={() => handleRelancer(selectedThread)}
                      title="Relancer le destinataire"
                    >
                      <Send className="w-3.5 h-3.5" />
                      Relancer
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-sm btn-secondary gap-1.5"
                    onClick={() => handleOuvrirOutlook(selectedThread)}
                    title="Préparer un email dans Outlook"
                  >
                    <Mail className="w-3.5 h-3.5" />
                    Outlook
                  </button>
                  <button className="action-button w-8 h-8 rounded-full hover:bg-brand-soft transition-all flex items-center justify-center" onClick={() => handleArchiveThread(selectedThread)} aria-label="Archiver la conversation" title="Archiver la conversation">
                    <Archive className="w-4 h-4" />
                  </button>
                  <button className="action-button w-8 h-8 rounded-full hover:bg-brand-soft transition-all flex items-center justify-center" onClick={() => handleMarkThreadUnread(selectedThread)} aria-label="Marquer comme non lu" title="Marquer comme non lu">
                    <Star className="w-4 h-4" />
                  </button>
                  <button className="action-button w-8 h-8 rounded-full hover:bg-danger-soft transition-all flex items-center justify-center" onClick={() => {
                    setThreadToDelete(selectedThread)
                    setShowDeleteConfirm(true)
                  }} aria-label="Supprimer la conversation" title="Supprimer la conversation">
                    <Trash2 className="w-4 h-4 text-danger" />
                  </button>
                </div>
              </div>
              <div className="card-content p-5 space-y-4">
                {selectedThread.contexte && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-brand/20 bg-brand-soft/30 p-3 text-xs">
                    <span className="text-foreground">
                      <span className="font-semibold text-brand">{selectedThread.contexte.label} :</span>{' '}
                      <span className="font-mono">{selectedThread.contexte.reference}</span> — {selectedThread.contexte.titre}
                    </span>
                    {selectedThread.contexte.module && selectedThread.contexte.type !== 'autre' && (
                      <button
                        type="button"
                        className="btn btn-xs btn-secondary"
                        onClick={() => {
                          const ctx = selectedThread.contexte!
                          useAppStore.getState().ouvrirCible({
                            module: ctx.module!,
                            type: ctx.type as 'dossier' | 'ecart' | 'document',
                            id: ctx.id,
                          })
                        }}
                      >
                        {selectedThread.contexte.actionLabel || 'Ouvrir'}
                      </button>
                    )}
                  </div>
                )}

                {/* Fil des messages */}
                <div className="space-y-3 max-h-[420px] overflow-y-auto pr-1">
                  {selectedThread.messages.map((msg) => {
                    const estMoi = msg.from_id === userId
                    const enCopie = estEnCopieMessage(msg, userId)
                    return (
                      <div
                        key={msg.id}
                        className={`rounded-xl border p-3 ${estMoi ? 'ml-6 sm:ml-10 border-brand/20 bg-brand-soft/20' : 'mr-6 sm:mr-10 border-border bg-background'}`}
                      >
                        <div className="flex items-start justify-between gap-2 flex-wrap mb-1.5">
                          <div className="flex items-center gap-2 min-w-0">
                            <div className="w-7 h-7 rounded-full bg-brand-soft flex items-center justify-center shrink-0">
                              <span className="text-brand font-semibold text-[11px]">{getInitials(msg.from_nom || '?')}</span>
                            </div>
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-foreground truncate">
                                {msg.from_nom}
                                {estMoi && <span className="ml-1.5 badge outline text-[10px]">Vous</span>}
                                {enCopie && !estMoi && <span className="ml-1.5 badge outline text-[10px]">CC</span>}
                              </p>
                              <p className="text-[11px] text-muted-foreground">
                                {estMoi ? `À: ${nomDestinataires(msg)}` : `De: ${msg.from_nom}`}
                              </p>
                            </div>
                          </div>
                          <span className="text-[11px] text-muted-foreground flex items-center gap-1 shrink-0">
                            <Clock className="w-3 h-3" />
                            {new Date(msg.created_at).toLocaleString('fr-FR')}
                          </span>
                        </div>
                        <div className="text-sm text-foreground whitespace-pre-wrap leading-relaxed">
                          {msg.body}
                        </div>
                        {msg.attachments && msg.attachments.length > 0 && (
                          <div className="mt-2 pt-2 border-t border-border/60">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                              {msg.attachments.map((att, i) => (
                                <div key={i} className="flex items-center justify-between p-2 bg-brand-soft/40 rounded-lg">
                                  <div className="flex items-center gap-2 min-w-0">
                                    <FileText className="w-3.5 h-3.5 text-brand shrink-0" />
                                    <span className="text-xs truncate text-foreground">{att.nom}</span>
                                  </div>
                                  <button className="action-button w-7 h-7 rounded-full hover:bg-background transition-all flex items-center justify-center shrink-0" aria-label={`Ouvrir la pièce jointe ${att.nom || ''}`.trim()} title="Ouvrir la pièce jointe" onClick={() => window.open(att.url, '_blank')}>
                                    <Download className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>

                {/* Réponse intégrée au fil */}
                <div className="border-t border-border pt-4">
                  <label className="text-xs uppercase font-semibold text-brand mb-2 block">
                    Répondre{dernierCorrespondant && dernierCorrespondant.from_id !== userId ? ` à ${dernierCorrespondant.from_nom}` : ''}
                  </label>
                  <textarea aria-label="Écrivez votre réponse..."
                    value={replyContent}
                    onChange={(e) => setReplyContent(e.target.value)}
                    placeholder="Écrivez votre réponse..."
                    className={`form-textarea w-full min-h-[90px] bg-background border-border text-foreground py-3 px-4 rounded-lg ${focusClass} text-sm`}
                  />
                  <div className="flex items-center justify-between gap-2 mt-3 flex-wrap">
                    <span className="text-[11px] text-muted-foreground">
                      La réponse reste dans ce fil{selectedThread.contexte ? ' contextuel' : ''} et notifie le destinataire.
                    </span>
                    <button onClick={handleSendReply} disabled={!replyContent.trim()} className="btn btn-primary gap-2 px-4 py-1.5 text-sm">
                      <Send className="w-4 h-4" />
                      Envoyer
                    </button>
                  </div>
                </div>
              </div>
            </>
          ) : (
            <div className="flex flex-col items-center justify-center py-16 text-muted-foreground animate-fade-in">
              <Mail className="w-20 h-20 mb-4 opacity-20" />
              <p className="text-lg font-medium text-foreground/60">Sélectionnez une conversation</p>
              <p className="text-sm mt-1">Choisissez une conversation dans la liste pour afficher son fil et répondre</p>
            </div>
          )}
        </div>
      </div>

      {/* Modales */}
      <ComposeMessage open={showCompose} onOpenChange={setShowCompose} canal={canal} userRole={userRole} onSuccess={() => {}} />
      {showDeleteConfirm && DeleteConfirmModal()}
    </div>
  )
}
