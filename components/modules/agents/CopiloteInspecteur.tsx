// components/modules/agents/CopiloteInspecteur.tsx
// Copilote conversationnel LIBRE de l'inspecteur.
// Un grand chat libre : l'inspecteur joint des documents quand il le souhaite
// (optionnel), converse naturellement avec l'IA sur n'importe quel sujet selon
// son besoin (question règlementaire, analyse d'une pièce, rédaction d'une
// note ou d'un courrier, comparaison…), et peut exporter la conversation en
// PDF / Word à tout moment. Aucun parcours imposé.

'use client'

import { authFetch } from '@/lib/api/authFetch'
import React, { useState, useMemo, useRef, useEffect } from 'react'
import { useAppStore } from '@/lib/store'
import { Card } from '@/components/ui/card'
import {
  MessageSquare,
  Send,
  Paperclip,
  FileText,
  Loader2,
  X,
  Sparkles,
  FileDown,
  Eraser,
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  ThumbsUp,
  ThumbsDown,
} from 'lucide-react'
import { copiloteAgent, preparerContextePieces, messagePiecesIllisibles } from '@/lib/ia/agents/copiloteAgent'
import type { CapacitesReponseCopilote, MessageCopilote, PieceJointeCopilote } from '@/lib/ia/agents/copiloteAgent'
import { appelerOrchestrateurFlux } from '@/lib/ia/orchestrateur/client'
import { construireContexteApplicationDepuisStore } from '@/lib/ia/capacites/contexteApplicationStore'
import { detecterFormatOffice, extractTextFromOffice } from '@/lib/services/officeExtractor'
import { Markdown, markdownVersTexte } from '@/components/ui/markdown'
import { executerPilote, selectionnerOutils } from '@/lib/ia/pilote/bouclePilote'
import { trouverOutil } from '@/lib/ia/pilote/outils'
import { demanderDecisionAction } from '@/lib/ia/actions/client'
import { composerMessageAction, executerPlanActionIA } from '@/lib/ia/actions/execution'
import { erreurIaEnClair } from '@/lib/ia/aiClient'
import { exporterRapportConversation } from '@/lib/services/rapportConversation'
import { construirePlanMission } from '@/lib/ia/capacites/planMission'
import { estSalutationSimple } from '@/lib/ia/capacites/salutations'
import { estQuestionApplication, estActionOutil } from '@/lib/ia/capacites/contexteApplication'
import type { CapacitesDisponibles, CapacitesMessageCopilote } from '@/lib/ia/capacites/types'

const SUGGESTIONS = [
  'Peux-tu analyser les documents joints et m\'en faire une synthèse ?',
  'Quelles exigences OACI / ANACIM s\'appliquent à ce type d\'étude ?',
  'Rédige un projet de note de synthèse à partir du dossier joint.',
  'Compare la norme ANACIM applicable avec la pratique décrite dans la pièce jointe.',
]

const MAX_FILE_SIZE = 20 * 1024 * 1024

/** État de lecture d'une pièce (repli pour les pièces sans statut explicite). */
function statutPiece(p: PieceJointeCopilote): 'ok' | 'vision' | 'ocr' | 'echec' {
  return p.statutLecture ?? (p.texte.trim().length > 50 ? 'ok' : 'echec')
}

function libelleLecture(p: PieceJointeCopilote): string {
  const statut = statutPiece(p)
  if (statut === 'ok') return 'texte lu'
  if (statut === 'vision') return 'lu par l’IA locale'
  if (statut === 'ocr') return 'scan récupéré par OCR'
  return p.detailEchec || 'non exploitable'
}

function CapacitesMessageBloc({ capacites }: { capacites: CapacitesMessageCopilote }) {
  const nbSources = capacites.sources?.length || 0
  const nbOutils = capacites.outils?.length || 0
  const resume = [
    capacites.mode === 'action' ? 'Mode actions' : 'Mode conseil',
    nbSources > 0 ? `${nbSources} source${nbSources > 1 ? 's' : ''}` : null,
    nbOutils > 0 ? `${nbOutils} outil${nbOutils > 1 ? 's' : ''}` : null,
    capacites.modeExecution ? (capacites.modeExecution === 'local' ? 'moteur local' : 'moteur cloud') : null,
  ].filter(Boolean).join(' · ')

  return (
    <details className="rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs text-foreground/80">
      <summary className="cursor-pointer select-none font-medium text-foreground/80 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/60">
        Capacités mobilisées
        <span className="font-normal text-muted-foreground"> — {resume}</span>
      </summary>
      <div className="mt-2 space-y-2">
        {(capacites.intention || capacites.modele || capacites.modeExecution || capacites.fournisseur) && (
          <div className="flex flex-wrap gap-1.5" aria-label="Traçabilité de la réponse">
            {capacites.intention && (
              <span className="rounded-full border border-brand/30 bg-brand/5 px-2 py-0.5 text-[11px] text-foreground">
                Intention : <span className="font-medium">{capacites.intention}</span>
              </span>
            )}
            {(capacites.modele || capacites.modeExecution) && (
              <span className="rounded-full border border-border bg-card px-2 py-0.5 text-[11px] text-foreground">
                Moteur : <span className="font-medium">{capacites.modele || 'modèle'}</span>
                {capacites.modeExecution ? ` · ${capacites.modeExecution === 'local' ? 'local' : 'cloud'}` : ''}
                {capacites.fournisseur ? ` · ${capacites.fournisseur}` : ''}
              </span>
            )}
          </div>
        )}
        {capacites.plan && capacites.plan.length > 0 && (
          <div>
            <p className="font-semibold text-foreground/80">Plan de mission</p>
            <ol className="mt-0.5 list-decimal space-y-0.5 pl-4 text-foreground/70">
              {capacites.plan.map((etape, index) => <li key={index}>{etape}</li>)}
            </ol>
          </div>
        )}
        {capacites.methodes && capacites.methodes.length > 0 && (
          <div>
            <p className="font-semibold text-foreground/80">Méthodes</p>
            <div className="mt-0.5 flex flex-wrap gap-1">
              {capacites.methodes.map((methode, index) => (
                <span key={index} className="rounded-full border border-border bg-card px-2 py-0.5 text-[11px] text-foreground/80">
                  {methode}
                </span>
              ))}
            </div>
          </div>
        )}
        {capacites.sources && capacites.sources.length > 0 && (
          <div>
            <p className="font-semibold text-foreground/80">Sources</p>
            <ul className="mt-0.5 list-disc space-y-0.5 pl-4 text-foreground/70">
              {capacites.sources.map((source, index) => <li key={index}>{source}</li>)}
            </ul>
          </div>
        )}
        {capacites.outils && capacites.outils.length > 0 && (
          <div>
            <p className="font-semibold text-foreground/80">Outils mobilisés</p>
            <div className="mt-0.5 flex flex-wrap gap-1">
              {capacites.outils.slice(0, 8).map((outil, index) => (
                <span key={index} className="rounded border border-border bg-muted/40 px-1.5 py-0.5 font-mono text-[10.5px] text-foreground/75">
                  {outil}
                </span>
              ))}
              {capacites.outils.length > 8 && (
                <span className="text-[11px] text-muted-foreground">+{capacites.outils.length - 8} autre(s)</span>
              )}
            </div>
          </div>
        )}
        {capacites.actions && capacites.actions.length > 0 && (
          <div>
            <p className="font-semibold text-foreground/80">Actions</p>
            <ul className="mt-0.5 space-y-0.5 text-foreground/70">
              {capacites.actions.map((action, index) => (
                <li key={index} className="flex items-center gap-1.5">
                  <span className="font-mono text-[10.5px]">{action.outil}</span>
                  <span className="text-foreground/50">·</span>
                  <span className={
                    action.statut === 'refusée' || action.statut === 'erreur'
                      ? 'text-danger'
                      : 'text-success'
                  }>
                    {action.statut}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {capacites.alertes && capacites.alertes.length > 0 && (
          <div className="rounded-md border border-warning/30 bg-warning/10 px-2 py-1 text-warning">
            {capacites.alertes.map((alerte, index) => <p key={index}>{alerte}</p>)}
          </div>
        )}
        {typeof capacites.dureeMs === 'number' && (
          <p className="text-[10.5px] text-muted-foreground">Durée : {(capacites.dureeMs / 1000).toFixed(1)} s</p>
        )}
      </div>
    </details>
  )
}

function BibliothequeCapacites({
  capacites,
  erreur,
  onPreparerDemande,
}: {
  capacites: CapacitesDisponibles | null
  erreur: string | null
  onPreparerDemande: (texte: string) => void
}) {
  const outilsActifs = capacites ? capacites.outils.filter(o => o.actif).length : 0
  return (
    <Card
      className="min-w-0"
      contentClassName="min-w-0"
      variant="level"
      levelColor="primary"
      title="Méthodes & agents"
      subtitle="Autorisées pour votre rôle"
      icon={<Sparkles className="w-5 h-5 text-brand" />}
    >
      {!capacites && !erreur && (
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <Loader2 className="w-3.5 h-3.5 animate-spin" /> Chargement des capacités…
        </p>
      )}
      {erreur && (
        <p className="text-xs text-danger">Bibliothèque indisponible : {erreur}</p>
      )}
      {capacites && (
        <div className="space-y-2">
          <details open className="rounded-lg border border-border px-2 py-1.5">
            <summary className="cursor-pointer select-none text-xs font-medium text-foreground">
              Agents disponibles ({capacites.agents.length})
            </summary>
            <ul className="mt-1.5 max-h-56 space-y-1.5 overflow-y-auto pr-1">
              {capacites.agents.map(agent => (
                <li key={`${agent.source}-${agent.id}`} className="text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="font-medium text-foreground">{agent.nom}</span>
                      <span className="block truncate text-[11px] text-muted-foreground" title={agent.description}>
                        {agent.description}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onPreparerDemande(`Utilise l'agent « ${agent.nom} » pour : `)}
                      className="shrink-0 rounded border border-border px-1.5 py-0.5 text-[10px] text-brand hover:bg-brand-soft"
                      aria-label={`Préparer une demande avec l'agent ${agent.nom}`}
                    >
                      Utiliser
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </details>

          <details className="rounded-lg border border-border px-2 py-1.5">
            <summary className="cursor-pointer select-none text-xs font-medium text-foreground">
              Skills actifs ({capacites.skills.length})
              {!capacites.skillsRuntimeActives && (
                <span className="ml-1 font-normal text-warning">— runtime inactif</span>
              )}
            </summary>
            {!capacites.skillsDisponibles ? (
              <p className="mt-1.5 text-[11px] text-muted-foreground">
                Liste des skills indisponible (configuration serveur à vérifier).
              </p>
            ) : capacites.skills.length === 0 ? (
              <p className="mt-1.5 text-[11px] text-muted-foreground">
                Aucun skill actif configuré par l’administrateur.
              </p>
            ) : (
              <ul className="mt-1.5 max-h-56 space-y-1.5 overflow-y-auto pr-1">
                {capacites.skills.map(skill => (
                  <li key={skill.id} className="text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <span className="font-medium text-foreground">{skill.nom}</span>
                        <span className="block truncate text-[11px] text-muted-foreground" title={skill.description}>
                          {skill.domaine}{skill.version != null ? ` · v${skill.version}` : ''}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => onPreparerDemande(`Utilise la méthode « ${skill.nom} » pour : `)}
                        className="shrink-0 rounded border border-border px-1.5 py-0.5 text-[10px] text-brand hover:bg-brand-soft"
                        aria-label={`Préparer une demande avec la méthode ${skill.nom}`}
                      >
                        Utiliser
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </details>

          <details className="rounded-lg border border-border px-2 py-1.5">
            <summary className="cursor-pointer select-none text-xs font-medium text-foreground">
              Outils lecture seule ({outilsActifs}/{capacites.outils.length})
            </summary>
            {!capacites.outilsDisponibles ? (
              <p className="mt-1.5 text-[11px] text-muted-foreground">
                Catalogue des outils indisponible (configuration serveur à vérifier).
              </p>
            ) : capacites.outils.length === 0 ? (
              <p className="mt-1.5 text-[11px] text-muted-foreground">
                Aucun outil autorisé pour votre rôle.
              </p>
            ) : (
              <ul className="mt-1.5 max-h-56 space-y-1.5 overflow-y-auto pr-1">
                {capacites.outils.map(outil => (
                  <li key={outil.nom} className="text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <span className="font-medium text-foreground">{outil.titre}</span>
                        <span className="block truncate text-[11px] text-muted-foreground" title={outil.description}>
                          {outil.nom}
                        </span>
                      </div>
                      <span className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] ${
                        outil.actif ? 'bg-success/15 text-success' : 'bg-muted text-muted-foreground'
                      }`}>
                        {outil.actif ? 'actif' : 'inactif'}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </details>

          {!capacites.agentsDeclaratifsDisponibles && (
            <p className="text-[11px] text-muted-foreground">
              Les agents déclaratifs complémentaires ne sont pas disponibles pour le moment.
            </p>
          )}
          <p className="text-[10.5px] leading-snug text-muted-foreground">
            La sélection des méthodes et outils est automatique ; écrivez simplement votre besoin.
          </p>
        </div>
      )}
    </Card>
  )
}

export function CopiloteInspecteur() {
  const aerodromes = useAppStore(s => s.aerodromes)
  const user = useAppStore(s => s.user)
  const roleUtilisateur = String((user as any)?.role || '')
  // Écritures IA réservées admin/inspector : un rôle lecture seule (DG) ne
  // dispose pas du mode actions et ne peut jamais préparer d'écriture.
  const peutActions = ['admin', 'inspector'].includes(roleUtilisateur)
  const badgeRole = roleUtilisateur === 'dg_anacim'
    ? 'DG ANACIM — lecture seule'
    : roleUtilisateur === 'admin'
      ? 'Administrateur'
      : 'Inspecteur'

  const [messages, setMessages] = useState<MessageCopilote[]>([])
  const [question, setQuestion] = useState('')
  const [repondreLoading, setRepondreLoading] = useState(false)
  const [fichiers, setFichiers] = useState<File[]>([])
  const [pieces, setPieces] = useState<PieceJointeCopilote[]>([])
  const [extracting, setExtracting] = useState(false)
  const [aerodromeId, setAerodromeId] = useState('')
  const [contexte, setContexte] = useState('')
  const [exporting, setExporting] = useState<'pdf' | 'word' | 'csv' | null>(null)
  const [erreur, setErreur] = useState<string | null>(null)
  const [secondesAttente, setSecondesAttente] = useState(0)
  // Mode normal en flux : fragments reçus au fil de l'eau + étape lisible.
  const [reponseEnCours, setReponseEnCours] = useState('')
  const [progressionCopilote, setProgressionCopilote] = useState('')
  const jetonReponse = useRef(0)
  const abortPiloteRef = useRef<AbortController | null>(null)
  const abortNormalRef = useRef<AbortController | null>(null)
  // ── Mode pilote AERORISQ : l'IA agit via des outils (écritures confirmées).
  const [modePilote, setModePilote] = useState(false)
  // Rapports auto : PDF/Word sans demander (lecture seule). Le reste confirmé.
  const [autoRapports, setAutoRapports] = useState(() => {
    try { return localStorage.getItem('sgda_auto_rapports') === '1' } catch { return false }
  })
  const basculerAutoRapports = (v: boolean) => {
    setAutoRapports(v)
    try { localStorage.setItem('sgda_auto_rapports', v ? '1' : '0') } catch { /* stockage indisponible */ }
  }
  const [tracePilote, setTracePilote] = useState<string[]>([])
  const [feedbackMessages, setFeedbackMessages] = useState<Record<number, {
    vote?: 'up' | 'down'
    correction?: string
    envoye?: boolean
    erreur?: string
  }>>({})
  const [planMission, setPlanMission] = useState<string[]>([])
  const [capacitesDisponibles, setCapacitesDisponibles] = useState<CapacitesDisponibles | null>(null)
  const [capacitesErreur, setCapacitesErreur] = useState<string | null>(null)
  const [confirmation, setConfirmation] = useState<{
    outil: string
    args: Record<string, unknown>
    resoudre: (ok: boolean) => void
  } | null>(null)
  // ── Commandes vocales : dictée (STT) + lecture des réponses (TTS).
  const [dictation, setDictation] = useState(false)
  const [lectureActive, setLectureActive] = useState(false)
  const [niveauMicro, setNiveauMicro] = useState(0)
  const [transcriptionWhisper, setTranscriptionWhisper] = useState(false)
  const [micros, setMicros] = useState<Array<{ id: string; nom: string }>>([])
  const [microChoisi, setMicroChoisi] = useState('')
  // Niveau max capté pendant la dictée : resté à zéro = micro muet,
  // inutile d'appeler Whisper (qui hallucinerait sur du silence).
  const niveauMaxRef = useRef(0)
  const recognitionRef = useRef<any>(null)
  // Capture audio parallèle (secours Whisper si le service navigateur échoue).
  const captureRef = useRef<{
    stream?: MediaStream
    enregistreur?: MediaRecorder
    morceaux: Blob[]
    ctx?: AudioContext
    analyseur?: AnalyserNode
    raf?: number
  }>({ morceaux: [] })

  const arreterCapture = () => {
    const c = captureRef.current
    if (c.raf) cancelAnimationFrame(c.raf)
    try { c.ctx?.close() } catch { /* silencieux */ }
    try { c.stream?.getTracks().forEach(t => t.stop()) } catch { /* silencieux */ }
    captureRef.current = { morceaux: [] }
    setNiveauMicro(0)
  }

  /** Vu-mètre : prouve que le son arrive (ou pas) jusqu'au navigateur. */
  const demarrerVuMetre = async (): Promise<boolean> => {
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        setErreur('Capture audio non supportée par ce navigateur — utilisez Chrome ou Edge récent.')
        return false
      }
      // Liste les micros pour choisir le bon (souvent le mauvais par défaut).
      try {
        const appareils = await navigator.mediaDevices.enumerateDevices()
        const entrees = appareils
          .filter(d => d.kind === 'audioinput')
          .map((d, i) => ({ id: d.deviceId, nom: d.label || `Micro ${i + 1}` }))
        setMicros(entrees)
        if (entrees.length === 0) {
          setErreur('Aucun micro détecté par le navigateur — branchez un micro puis rechargez la page.')
          return false
        }
      } catch { /* enumerateDevices optionnel */ }
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: microChoisi ? { deviceId: { exact: microChoisi } } : true,
      })
      const morceaux: Blob[] = []
      const enregistreur = new MediaRecorder(stream)
      enregistreur.ondataavailable = (e: BlobEvent) => { if (e.data?.size) morceaux.push(e.data) }
      enregistreur.start(250)
      const Ctx = window.AudioContext || (window as any).webkitAudioContext
      let analyseur: AnalyserNode | undefined
      let ctx: AudioContext | undefined
      if (Ctx) {
        ctx = new Ctx()
        const source = ctx.createMediaStreamSource(stream)
        analyseur = ctx.createAnalyser()
        analyseur.fftSize = 512
        source.connect(analyseur)
        const tampon = new Uint8Array(analyseur.frequencyBinCount)
        niveauMaxRef.current = 0
        const boucle = () => {
          analyseur!.getByteTimeDomainData(tampon as unknown as Uint8Array<ArrayBuffer>)
          let somme = 0
          for (let i = 0; i < tampon.length; i++) {
            const v = (tampon[i] - 128) / 128
            somme += v * v
          }
          const niveau = Math.min(100, Math.round(Math.sqrt(somme / tampon.length) * 300))
          if (niveau > niveauMaxRef.current) niveauMaxRef.current = niveau
          setNiveauMicro(niveau)
          captureRef.current.raf = requestAnimationFrame(boucle)
        }
        boucle()
      }
      captureRef.current = { stream, enregistreur, morceaux, ctx, analyseur }
      return true
    } catch (err: any) {
      const nom = err?.name || ''
      if (nom === 'NotAllowedError' || nom === 'SecurityError') {
        setErreur('Micro bloqué : autorisez-le (cadenas à gauche de l’adresse), fermez les autres onglets/applis qui l’utilisent (Teams, Zoom…), puis rechargez la page.')
      } else if (nom === 'NotFoundError' || nom === 'OverconstrainedError') {
        setErreur('Le micro choisi est introuvable — sélectionnez-en un autre ci-dessous puis réessayez.')
      } else if (nom === 'NotReadableError') {
        setErreur('Micro déjà utilisé par une autre application (Teams, Zoom, enregistreur…) — fermez-la puis réessayez.')
      } else {
        setErreur('Capture micro impossible — réessayez ou écrivez la demande.')
      }
      return false
    }
  }

  /** Secours Whisper : transcrit l'audio capté quand le navigateur échoue. */
  const transcrireSecours = async (): Promise<boolean> => {
    // Vu-mètre resté plat = micro muet : on n'appelle même pas Whisper
    // (il hallucinerait des génériques sur du silence).
    if (niveauMaxRef.current <= 5) {
      arreterCapture()
      setErreur('Micro muet : aucun son capté pendant l’écoute — vérifiez le volume et le micro par défaut de Windows, ou choisissez un autre micro ci-dessus.')
      return false
    }
    const c = captureRef.current
    const morceaux = c.morceaux || []
    try { c.enregistreur?.state !== 'inactive' && c.enregistreur?.stop() } catch { /* silencieux */ }
    await new Promise(r => setTimeout(r, 400))
    const blob = new Blob(morceaux, { type: c.enregistreur?.mimeType || 'audio/webm' })
    arreterCapture()
    if (blob.size < 2000) return false
    setTranscriptionWhisper(true)
    try {
      const form = new FormData()
      form.append('audio', blob, 'dictee.webm')
      const res = await authFetch('/api/ia/transcrire', {
        method: 'POST', body: form, signal: AbortSignal.timeout(110000),
      })
      const data = await res.json().catch(() => ({}))
      const texte = (data?.texte || '').trim()
      if (res.ok && texte) {
        setErreur(null)
        setQuestion(texte)
        setTimeout(() => envoyerRef.current(texte), 50)
        return true
      }
      setErreur(data?.error
        ? `Whisper : ${data.error}`
        : 'Whisper n’a rien compris non plus — écrivez la demande.')
      return false
    } catch {
      setErreur('Transcription Whisper injoignable — écrivez la demande.')
      return false
    } finally {
      setTranscriptionWhisper(false)
    }
  }
  // Référence toujours fraîche d'envoyer (la dictée est asynchrone : le
  // callback onresult fermerait sinon sur un envoyer périmé).
  const envoyerRef = useRef<(q?: string) => Promise<void>>(async () => {})
  const voixSupportee = typeof window !== 'undefined' &&
    ('webkitSpeechRecognition' in window || 'SpeechRecognition' in window)

  // Meilleure voix française : neurale/naturelle d'abord (Edge : « Natural »,
  // Chrome : « Google français »), voix robotiques en dernier recours.
  // Note : getVoices() est souvent vide au premier appel → écoute voiceschanged.
  const choisirVoixFr = (): SpeechSynthesisVoice | null => {
    try {
      const voix = window.speechSynthesis.getVoices().filter(v => v.lang?.toLowerCase().startsWith('fr'))
      if (voix.length === 0) return null
      const score = (v: SpeechSynthesisVoice) => {
        const nom = (v.name || '').toLowerCase()
        let s = 0
        if (/natural|neural/.test(nom)) s += 3
        if (/google français/.test(nom)) s += 2
        if (/microsoft|google/.test(nom)) s += 1
        if (v.localService) s += 1
        return s
      }
      return [...voix].sort((a, b) => score(b) - score(a))[0]
    } catch {
      return null
    }
  }

  useEffect(() => {
    try {
      if ('speechSynthesis' in window) {
        window.speechSynthesis.getVoices()
        window.speechSynthesis.onvoiceschanged = () => window.speechSynthesis.getVoices()
      }
    } catch { /* silencieux */ }
    return () => {
      try {
        window.speechSynthesis?.cancel()
        if ('speechSynthesis' in window) window.speechSynthesis.onvoiceschanged = null
      } catch { /* silencieux */ }
    }
  }, [])

  const lireTexte = (texte: string) => {
    try {
      if (!('speechSynthesis' in window)) return
      window.speechSynthesis.cancel()
      const propre = markdownVersTexte(texte).slice(0, 2000)
      if (!propre.trim()) return
      const voix = new SpeechSynthesisUtterance(propre)
      voix.lang = 'fr-FR'
      voix.rate = 1.02
      const fr = choisirVoixFr()
      if (fr) voix.voice = fr
      window.speechSynthesis.speak(voix)
    } catch { /* TTS indisponible : silencieux */ }
  }

  const basculerLecture = () => {
    const prochaine = !lectureActive
    setLectureActive(prochaine)
    if (!prochaine) {
      try { window.speechSynthesis?.cancel() } catch { /* silencieux */ }
      return
    }
    const derniere = [...messages].reverse().find(m => m.role === 'assistant')
    if (derniere) lireTexte(derniere.content)
  }

  const basculerDictee = async () => {
    if (!voixSupportee) {
      setErreur('Commandes vocales non supportées par ce navigateur — utilisez Chrome ou Edge (micro autorisé).')
      return
    }
    if (dictation) {
      try { recognitionRef.current?.stop() } catch { /* silencieux */ }
      setDictation(false)
      arreterCapture()
      return
    }
    // Erreurs micro explicites (avant : silence total, « l'IA n'écrit rien »).
    const expliquerErreurMicro = (code?: string) => {
      setDictation(false)
      if (code === 'not-allowed' || code === 'service-not-allowed') {
        setErreur('Micro refusé par le navigateur — cliquez sur le cadenas à gauche de l’adresse, autorisez le micro, puis rechargez la page.')
      } else if (code === 'no-speech') {
        setErreur('Rien entendu — parlez plus fort ou rapprochez-vous du micro, puis réessayez.')
      } else if (code === 'network') {
        setErreur('Reconnaissance vocale injoignable (réseau requis) — vérifiez la connexion puis réessayez.')
      } else if (code === 'audio-capture') {
        setErreur('Aucun micro détecté sur cet appareil.')
      } else if (code) {
        setErreur(`Dictée impossible (${code}) — réessayez ou écrivez la demande.`)
      }
    }
    let rec: any = null
    try {
      const Classe = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
      rec = new Classe()
    } catch {
      setErreur('Dictée indisponible — réessayez ou écrivez la demande.')
      return
    }
    // Résultats intermédiaires : l'utilisateur VOIT les mots arriver —
    // si rien ne s'affiche, c'est le micro/la page, pas l'IA.
    let finalRecu = false
    try {
      rec.lang = 'fr-FR'
      rec.continuous = false
      rec.interimResults = true
      rec.onresult = (event: any) => {
        let interim = ''
        let finale = ''
        const resultats = event.results || []
        for (let i = event.resultIndex || 0; i < resultats.length; i++) {
          const texte = resultats[i]?.[0]?.transcript || ''
          if (resultats[i]?.isFinal) finale += texte + ' '
          else interim += texte + ' '
        }
        if (interim.trim()) setQuestion(interim.trim())
        if (finale.trim()) {
          finalRecu = true
          setDictation(false)
          setErreur(null)
          try { rec.stop() } catch { /* silencieux */ }
          setQuestion(finale.trim())
          // Envoi automatique : « demande à l'IA » d'une phrase.
          setTimeout(() => envoyerRef.current(finale.trim()), 50)
        }
      }
      rec.onerror = (event: any) => expliquerErreurMicro(event?.error)
      rec.onend = async () => {
        setDictation(false)
        // Fin d'écoute SANS aucun résultat : bascule auto vers Whisper avec
        // l'audio capté en parallèle (le vu-mètre dit si le son arrivait).
        if (!finalRecu) {
          const ok = await transcrireSecours()
          if (!ok && captureRef.current.morceaux.length === 0) {
            setErreur('Écoute terminée sans rien capter et aucun audio enregistré — vérifiez le volume micro de Windows et le micro par défaut, gardez l’onglet au premier plan, puis réessayez.')
          }
        } else {
          arreterCapture()
        }
      }
      recognitionRef.current = rec
      // Capture parallèle (vu-mètre + secours Whisper) avant de démarrer.
      // Sans capture, inutile d'écouter : le message d'erreur est déjà posé.
      const captureOk = await demarrerVuMetre()
      if (!captureOk) return
      rec.start()
      setDictation(true)
      setErreur(null)
    } catch {
      expliquerErreurMicro('network')
    }
  }

  // Référence fraîche d'envoyer pour la dictée asynchrone (voir basculerDictee).
  useEffect(() => {
    envoyerRef.current = envoyer
  })

  // Bibliothèque en lecture seule des capacités autorisées pour le rôle.
  useEffect(() => {
    let annule = false
    ;(async () => {
      try {
        const res = await authFetch('/api/ia/capacites')
        const data = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error((data as any)?.error || 'Capacités AERORISQ indisponibles.')
        if (!annule) {
          setCapacitesDisponibles(data as CapacitesDisponibles)
          setCapacitesErreur(null)
        }
      } catch (err) {
        if (!annule) setCapacitesErreur((err as Error)?.message || 'Capacités AERORISQ indisponibles.')
      }
    })()
    return () => { annule = true }
  }, [])

  const preparerDemande = (texte: string) => {
    setQuestion(texte)
  }

  // Retour utilisateur → dataset d'apprentissage AERORISQ (best-effort, non bloquant).
  const enregistrerFeedback = async (
    index: number,
    message: MessageCopilote,
    vote: 'up' | 'down',
    correction?: string,
  ) => {
    setFeedbackMessages(prev => ({
      ...prev,
      [index]: { ...(prev[index] || {}), vote, correction, envoye: false, erreur: undefined },
    }))
    const correctionPropre = typeof correction === 'string' ? correction.trim() : ''
    const estCorrection = vote === 'down' && correctionPropre.length > 0
    try {
      if (estCorrection) {
        const questionOrigine = [...messages.slice(0, index)]
          .reverse()
          .find(m => m.role === 'user')?.content || ''
        const res = await authFetch('/api/ia/corrections', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            module: 'agent-copilote',
            agent_id: 'copilote',
            question: questionOrigine.slice(0, 4000),
            reponse_ia: message.content.slice(0, 8000),
            correction: correctionPropre.slice(0, 4000),
            aerodrome_id: aerodromeId || undefined,
            contexte: {
              source: 'copilote_inspecteur',
              aerodromeId: aerodromeId || undefined,
              intention: message.capacites?.intention,
            },
          }),
        })
        if (!res.ok) {
          const json = await res.json().catch(() => ({})) as { error?: string }
          throw new Error(json.error || `HTTP ${res.status}`)
        }
        // Trace complémentaire de vote (best-effort, non bloquant).
        authFetch('/api/ia/training', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            module: 'agent-copilote',
            agentId: 'copilote',
            texte: message.content.slice(0, 4000),
            vote: 'down',
            contexte: {
              source: 'copilote_inspecteur',
              aerodromeId: aerodromeId || undefined,
              correction: correctionPropre.slice(0, 1000),
            },
          }),
        }).catch(() => {})
      } else {
        const res = await authFetch('/api/ia/training', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            module: 'agent-copilote',
            agentId: 'copilote',
            texte: message.content.slice(0, 4000),
            vote,
            contexte: {
              source: 'copilote_inspecteur',
              aerodromeId: aerodromeId || undefined,
            },
          }),
        })
        if (!res.ok) {
          const json = await res.json().catch(() => ({})) as { error?: string }
          throw new Error(json.error || `HTTP ${res.status}`)
        }
      }
      setFeedbackMessages(prev => ({
        ...prev,
        [index]: { ...(prev[index] || {}), vote, correction, envoye: true, erreur: undefined },
      }))
    } catch (err) {
      setFeedbackMessages(prev => ({
        ...prev,
        [index]: {
          ...(prev[index] || {}),
          vote,
          correction,
          envoye: false,
          erreur: (err as Error)?.message || 'Retour non enregistré.',
        },
      }))
    }
  }

  // Chronomètre d'attente pendant la réponse IA (rassure quand le modèle est lent).
  useEffect(() => {
    if (!repondreLoading) return
    const id = setInterval(() => setSecondesAttente(s => s + 1), 1000)
    return () => clearInterval(id)
  }, [repondreLoading])
  const finRef = useRef<HTMLDivElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const aerodromeNom = aerodromes.find(a => a.id === aerodromeId)?.nom || ''

  useEffect(() => {
    finRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, repondreLoading])

  const canEnvoyer = useMemo(() => question.trim().length > 0 && !repondreLoading, [question, repondreLoading])

  // ── Pièces jointes ────────────────────────────────────────

  const handleFichiers = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files) return
    const all = Array.from(e.target.files)
    const tropLourds = all.filter(f => f.size > MAX_FILE_SIZE)
    if (tropLourds.length > 0) {
      setErreur(`Fichier(s) trop lourd(s) (20 Mo max) : ${tropLourds.map(f => f.name).join(', ')}.`)
    }
    const valides = all.filter(f => f.size <= MAX_FILE_SIZE)
    setFichiers(prev => [...prev, ...valides])
    if (valides.length) setErreur(null)
    if (valides.length) {
      setExtracting(true)
      try {
        const extraites: PieceJointeCopilote[] = []
        for (const f of valides) {
          // Documents Office (Word/Excel/PowerPoint) : lecture locale instantanée.
          if (detecterFormatOffice(f.name)) {
            try {
              const office = await extractTextFromOffice(await f.arrayBuffer(), f.name)
              extraites.push({
                id: f.name, nom: f.name, texte: office.texte,
                nbPages: office.nbUnites || undefined, uniteLecture: office.nbUnites ? office.unite : undefined,
                type: f.type, statutLecture: office.texte.trim().length > 50 ? 'ok' : 'echec',
                detailEchec: office.texte.trim().length > 50 ? undefined : 'Document Office vide — vérifiez son contenu.',
              })
            } catch (err) {
              extraites.push({
                id: f.name, nom: f.name, texte: '', type: f.type,
                statutLecture: 'echec', detailEchec: (err as Error).message,
              })
            }
            continue
          }
          // Ni PDF ni Office supporté (ex. vieux .doc/.xls/.ppt) : message clair.
          const estPdf = /\.pdf$/i.test(f.name) || f.type === 'application/pdf'
          if (!estPdf) {
            extraites.push({
              id: f.name, nom: f.name, texte: '', type: f.type,
              statutLecture: 'echec',
              detailEchec: `Format non pris en charge : « ${f.name} ». Formats acceptés : PDF, Word (.docx), Excel (.xlsx), PowerPoint (.pptx).`,
            })
            continue
          }
          // PDF : texte natif, sinon lecture par l'IA de vision.
          const url = URL.createObjectURL(f)
          try {
            const { texte, nbPages, statutLecture, detailEchec } = await copiloteAgent.extraireTextePiece(url, f.name)
            extraites.push({ id: f.name, nom: f.name, texte, nbPages, uniteLecture: 'pages', type: f.type, statutLecture, detailEchec })
          } finally {
            URL.revokeObjectURL(url)
          }
        }
        setPieces(prev => [...prev, ...extraites])
      } finally {
        setExtracting(false)
      }
    }
    e.target.value = ''
  }

  const retirerPiece = (index: number) => {
    setPieces(prev => prev.filter((_, i) => i !== index))
    setFichiers(prev => prev.filter((_, i) => i !== index))
  }

  // ── Dialogue ──────────────────────────────────────────────

  /** Confirmation humaine d'une écriture (rapports auto si l'option est cochée). */
  const demanderConfirmation = (outil: string, args: Record<string, unknown>, signal: AbortSignal): Promise<boolean> => {
    if (autoRapports && (outil === 'generer_rapport_pdf' || outil === 'generer_rapport_word' || outil === 'generer_rapport_ia')) {
      setTracePilote(prev => [...prev, `✅ ${outil} (auto — rapports sans demander)`])
      return Promise.resolve(true)
    }
    return new Promise<boolean>(resoudre => {
      if (signal.aborted) { resoudre(false); return }
      const surAbort = () => resoudre(false)
      signal.addEventListener('abort', surAbort, { once: true })
      setConfirmation({
        outil,
        args,
        resoudre: (ok) => {
          signal.removeEventListener('abort', surAbort)
          resoudre(ok)
        },
      })
    })
  }

  const envoyer = async (questionForcee?: string) => {
    const q = (questionForcee ?? question).trim()
    if (!q || repondreLoading) return
    try { window.speechSynthesis?.cancel() } catch { /* silencieux */ }
    setRepondreLoading(true)
    setSecondesAttente(0)
    setReponseEnCours('')
    setProgressionCopilote('')
    setErreur(null)
    const debutMission = Date.now()
    const demandeAction = modePilote && peutActions && estActionOutil(q)
    const modeMission: 'copilote' | 'action' = demandeAction ? 'action' : 'copilote'
    const reponseDirecteApp = !demandeAction && pieces.length === 0 && estQuestionApplication(q)
    const plan = estSalutationSimple(q)
      ? []
      : reponseDirecteApp
        ? ['Lecture des données réelles de l’application', 'Rédaction de la réponse']
        : construirePlanMission({
            mode: modeMission,
            pieces: pieces.map(p => p.nom),
            outils: demandeAction ? selectionnerOutils(q) : [],
          })
    setPlanMission(plan)
    const userMsg: MessageCopilote = { role: 'user', content: q }
    const historique = [...messages, userMsg]
    setMessages(historique)
    setQuestion('')
    // L'appel IA n'est pas annulable côté client : en cas d'abandon on ignore
    // simplement la réponse à son arrivée (flag) au lieu de la perdre en erreur.
    const jeton = ++jetonReponse.current
    try {
      if (demandeAction) {
        // MODE ACTIONS : AERORISQ prépare des actions via ses outils
        // (confirmations humaines). Les questions de lecture (données,
        // réglementation, rédaction libre) passent par le copilote conseil
        // ci-dessous, rapide et sans Ollama local.
        // Le texte s'affiche au fil de la génération (placeholder mis à jour).
        const controleur = new AbortController()
        abortPiloteRef.current = controleur

        // ── Phase 2 : décision d'action côté serveur (AI Gateway, JSON validé) ──
        // Le serveur choisit l'outil et ses paramètres (rôle vérifié, journalisé) ;
        // l'exécution reste locale APRÈS confirmation humaine. En cas d'échec,
        // repli transparent sur la boucle d'outils locale historique (Ollama).
        setTracePilote(['🧭 Décision d’action AERORISQ (serveur)…'])
        setProgressionCopilote('Décision d’action…')
        const decisionServeur = await demanderDecisionAction({
          question: q,
          historique: messages,
          aerodromeNom: aerodromeNom || undefined,
          contexte: contexte.trim() || undefined,
          signal: controleur.signal,
        })
        if (controleur.signal.aborted) return
        if (decisionServeur.ok && decisionServeur.decision) {
          const decisionAction = decisionServeur.decision
          if (decisionAction.outil === 'aucune') {
            const clarification = (decisionAction.message || '').trim()
            if (clarification) {
              abortPiloteRef.current = null
              setTracePilote([])
              setProgressionCopilote('')
              const capacitesDecision: CapacitesMessageCopilote = {
                mode: 'action',
                plan,
                methodes: ['Décision AERORISQ (serveur)'],
                sources: [],
                outils: [],
                alertes: [],
                dureeMs: Date.now() - debutMission,
              }
              setMessages([...historique, { role: 'assistant', content: clarification, capacites: capacitesDecision }])
              if (lectureActive) lireTexte(clarification)
              return
            }
          } else if (trouverOutil(decisionAction.outil)) {
            const indexPlaceHolderDecision = historique.length
            setMessages([...historique, { role: 'assistant', content: '' }])
            setTracePilote(prev => [...prev, `🧰 Action proposée : ${decisionAction.outil}`])
            const execution = await executerPlanActionIA({
              outil: decisionAction.outil,
              parametres: decisionAction.parametres,
              confirmer: (outil, args) => demanderConfirmation(outil, args, controleur.signal),
              contexte: {
                userId: user?.id,
                userRole: (user as any)?.role,
                userName: [(user as any)?.prenom, (user as any)?.nom].filter(Boolean).join(' ') || undefined,
              },
              signal: controleur.signal,
            })
            if (controleur.signal.aborted) return
            abortPiloteRef.current = null
            const contenuFinal = composerMessageAction({
              message: decisionAction.message,
              justification: decisionAction.justification,
              outil: execution.outil,
              statut: execution.statut,
              detail: execution.detail,
            })
            const statutAction = execution.statut === 'executee'
              ? 'exécutée'
              : execution.statut === 'refusee'
                ? 'refusée'
                : 'erreur'
            const capacitesDecision: CapacitesMessageCopilote = {
              mode: 'action',
              plan,
              methodes: ['Décision AERORISQ (serveur)', 'Exécution confirmée côté client'],
              sources: [],
              outils: [execution.outil],
              actions: [{ outil: execution.outil, statut: statutAction }],
              alertes: execution.statut === 'erreur' && execution.detail ? [execution.detail] : [],
              dureeMs: Date.now() - debutMission,
            }
            setMessages(prev => prev.map((m, i) =>
              i === indexPlaceHolderDecision && m.role === 'assistant'
                ? { ...m, content: contenuFinal, capacites: capacitesDecision }
                : m))
            setTracePilote([])
            setProgressionCopilote('')
            if (lectureActive) lireTexte(contenuFinal)
            return
          }
        }
        // Repli : décision serveur indisponible/inexploitable → boucle locale.
        setTracePilote(prev => [
          ...prev,
          `↩️ ${decisionServeur.error ? String(decisionServeur.error).slice(0, 120) : 'Décision serveur indisponible'} — repli sur les outils locaux.`,
        ])
        setProgressionCopilote('')
        let textesPieces = ''
        if (pieces.length > 0) {
          const prep = await preparerContextePieces(pieces, q, 9000, controleur.signal)
          if (controleur.signal.aborted) return
          if (!prep.ok) {
            setMessages([...historique, { role: 'assistant', content: messagePiecesIllisibles(prep.echecs) }])
            return
          }
          const echecs = prep.echecs.length > 0
            ? `\nPIÈCES NON LUES (ne prétends jamais les avoir lues) : ${prep.echecs.map(e => `${e.nom} (${e.detail || 'illisible'})`).join(', ')}`
            : ''
          textesPieces = `=== PIÈCES JOINTES — SOURCE PRIMAIRE ===\n${prep.texte}${prep.noteLecture ? `\n${prep.noteLecture}` : ''}${echecs}\n=== FIN PIÈCES JOINTES ===\n` +
            `RÈGLE : pour toute question sur ces documents, fonde ta réponse EXCLUSIVEMENT sur leur texte ci-dessus ; n'invente aucun chiffre, nom, date ou citation. ` +
            `Le référentiel externe et l'historique ne doivent jamais remplacer le document joint.`
        }
        const indexPlaceHolder = historique.length
        setMessages([...historique, { role: 'assistant' as const, content: '' }])
        let texteStream = ''
        const instructionPilote = [textesPieces, `DEMANDE : ${q}`].filter(Boolean).join('\n\n')
        const outilsSelectionnes = selectionnerOutils(instructionPilote)
        const resultat = await executerPilote({
          instruction: instructionPilote,
          historique: messages,
          contexte: {
            userId: user?.id,
            userRole: (user as any)?.role,
            userName: [(user as any)?.prenom, (user as any)?.nom].filter(Boolean).join(' ') || undefined,
          },
          onConfirmer: (outil, args) => demanderConfirmation(outil, args, controleur.signal),
          onTrace: (etape) => setTracePilote(prev => [...prev, etape]),
          onToken: (texte) => {
            if (jetonReponse.current !== jeton) return
            texteStream += texte
            const fige = texteStream
            setMessages(prev => prev.map((m, i) =>
              i === indexPlaceHolder && m.role === 'assistant' ? { ...m, content: fige } : m))
          },
          signal: controleur.signal,
        })
        abortPiloteRef.current = null
        if (jetonReponse.current !== jeton) return
        if (resultat.interrompu) return
        const resumeActions = resultat.actions.length > 0
          ? `\n\n---\n**Actions du pilote :**\n${resultat.actions.map(a => `- ${a.outil} : ${a.statut}`).join('\n')}`
          : ''
        const contenuFinal = (texteStream + resumeActions).trim() || resultat.reponse + resumeActions
        const capacitesPilote: CapacitesMessageCopilote = {
          mode: 'action',
          plan,
          methodes: ['Mode actions — outils AERORISQ'],
          sources: pieces.filter(p => statutPiece(p) !== 'echec').map(p => p.nom),
          outils: outilsSelectionnes,
          actions: resultat.actions.map(a => ({
            outil: a.outil,
            statut: a.statut === 'executee' ? 'exécutée' : a.statut === 'refusee' ? 'refusée' : 'erreur',
          })),
          alertes: resultat.modeleAbsent ? ['Modèle pilote indisponible ou injoignable.'] : [],
          dureeMs: Date.now() - debutMission,
        }
        setMessages([...historique, { role: 'assistant', content: contenuFinal, capacites: capacitesPilote }])
        if (lectureActive) lireTexte(contenuFinal)
      } else {
        // MODE CONSEIL : orchestration canonique en flux (plan → données SGDA /
        // RAG → réponse), avec repli documentaire si l'orchestrateur est indisponible.
        const controleurNormal = new AbortController()
        abortNormalRef.current = controleurNormal
        setProgressionCopilote('Analyse de la demande…')
        const peutOrchestrer = pieces.length === 0 && !estSalutationSimple(q)
        if (peutOrchestrer) {
          try {
            const etat = useAppStore.getState()
            const contexteApp = construireContexteApplicationDepuisStore(q, roleUtilisateur)
            const profil = aerodromeId ? (etat.profilsRisque?.[aerodromeId] as any) : undefined
            let planOrchestrateur: string[] | null = null
            const resultat = await appelerOrchestrateurFlux(
              {
                requete: q,
                aerodromeId: aerodromeId || undefined,
                aerodromeNom: aerodromeNom || undefined,
                profil,
                historique: messages.slice(-6).map(m => ({ role: m.role, content: m.content })),
                contexte: {
                  ...(contexteApp.texte
                    ? { donneesApplication: contexteApp.texte, sourcesApplication: contexteApp.sources }
                    : {}),
                  ...(contexte.trim() ? { instructions: contexte.trim() } : {}),
                },
              },
              {
                signal: controleurNormal.signal,
                onPlan: (p) => {
                  if (jetonReponse.current !== jeton) return
                  planOrchestrateur = p.etapes.map(e => e.libelle)
                  setPlanMission(planOrchestrateur)
                  setProgressionCopilote('Consultation des sources et données SGDA…')
                },
                onProgress: (libelle) => {
                  if (jetonReponse.current === jeton) setProgressionCopilote(libelle)
                },
                onToken: (fragment) => {
                  if (jetonReponse.current !== jeton || controleurNormal.signal.aborted) return
                  setReponseEnCours(prev => prev + fragment)
                },
              },
            )
            if (controleurNormal.signal.aborted || jetonReponse.current !== jeton) return
            if (!resultat.reponse?.trim()) throw new Error('Réponse de l’orchestrateur vide.')
            setReponseEnCours('')
            setProgressionCopilote('')
            const planFinal = planOrchestrateur || plan
            const sourcesOrch = resultat.sources
              .map(s => [s.reference, s.document_nom].filter(Boolean).join(' — '))
              .filter(Boolean)
            const sourcesNormal = [...new Set([
              ...sourcesOrch,
              ...(contexteApp.sources || []),
            ])]
            const methodes: string[] = [`Agent ${resultat.plan.agentPrincipal.nom}`]
            if (resultat.plan.skills?.length) {
              methodes.push(...resultat.plan.skills.map(s => `Skill ${s.nom} v${s.version}`))
            }
            if (resultat.plan.ragRequis) methodes.push('Référentiel réglementaire (Knowledge Layer / RAG)')
            if (resultat.outils?.some(o => o.statut === 'succes')) {
              methodes.push('Données SGDA en lecture seule (outils MCP)')
            }
            if (resultat.correctionsUtilisees?.length) {
              methodes.push(`Mémoire de corrections validées (${resultat.correctionsUtilisees.length})`)
            }
            const capacitesNormal: CapacitesMessageCopilote = {
              mode: 'copilote',
              plan: planFinal,
              methodes,
              sources: sourcesNormal,
              outils: (resultat.outils || []).filter(o => o.statut === 'succes').map(o => o.nom),
              alertes: resultat.avertissements || [],
              dureeMs: Date.now() - debutMission,
              intention: resultat.intention,
              ...(resultat.modele ? { modele: resultat.modele } : {}),
              ...(resultat.mode ? { modeExecution: resultat.mode } : {}),
              ...(resultat.fournisseur ? { fournisseur: resultat.fournisseur } : {}),
            }
            setMessages([...historique, { role: 'assistant', content: resultat.reponse, capacites: capacitesNormal }])
            if (lectureActive) lireTexte(resultat.reponse)
            return
          } catch (err) {
            if (controleurNormal.signal.aborted || (err as Error)?.name === 'AbortError') return
            if (jetonReponse.current !== jeton) return
            // Repli transparent sur le copilote documentaire historique.
            setReponseEnCours('')
            setProgressionCopilote('Préparation de la réponse…')
          }
        }
        // Repli / pièces jointes / salutations : copilote documentaire historique.
        setProgressionCopilote('Préparation de la réponse…')
        let reponse: string
        const metaNormalRef: { valeur: CapacitesReponseCopilote | null } = { valeur: null }
        try {
          reponse = await copiloteAgent.repondre({
            question: q,
            pieces,
            historique: messages,
            aerodromeNom: aerodromeNom || undefined,
            instructions: contexte.trim() || undefined,
            role: roleUtilisateur || undefined,
            signal: controleurNormal.signal,
            onCapacites: (meta) => { metaNormalRef.valeur = meta },
            onToken: (fragment) => {
              if (jetonReponse.current !== jeton || controleurNormal.signal.aborted) return
              setReponseEnCours(prev => prev + fragment)
            },
            onProgression: (progression) => {
              if (jetonReponse.current !== jeton || controleurNormal.signal.aborted) return
              setProgressionCopilote(progression.label || progression.phase)
            },
          })
        } finally {
          if (abortNormalRef.current === controleurNormal) abortNormalRef.current = null
        }
        if (controleurNormal.signal.aborted) return
        if (jetonReponse.current !== jeton) return
        setReponseEnCours('')
        setProgressionCopilote('')
        const metaNormal = metaNormalRef.valeur
        const methodesNormal: string[] = ['Dialogue documentaire AERORISQ']
        if (metaNormal?.ragUtilise) methodesNormal.push('Référentiel réglementaire (Kit Inspecteur / RAG)')
        if (metaNormal?.donneesApplication?.length) methodesNormal.push('Données réelles SGDA (aérodromes, profils, écarts, événements, dossiers)')
        const sourcesNormal: string[] = [...(metaNormal?.piecesUtilisees || [])]
        if (metaNormal?.ragUtilise) sourcesNormal.push('Référentiel OACI / IATA / ANACIM')
        sourcesNormal.push(...(metaNormal?.donneesApplication || []))
        const capacitesNormal: CapacitesMessageCopilote = {
          mode: 'copilote',
          plan,
          methodes: methodesNormal,
          sources: sourcesNormal,
          outils: [],
          alertes: metaNormal?.alertes || [],
          dureeMs: Date.now() - debutMission,
        }
        setMessages([...historique, { role: 'assistant', content: reponse, capacites: capacitesNormal }])
        if (lectureActive) lireTexte(reponse)
      }
    } catch (err) {
      if (jetonReponse.current !== jeton) return
      // Annulation utilisateur : pas un échec IA, pas de message d'erreur.
      if ((err as Error)?.name === 'AbortError') return
      setMessages([...historique, { role: 'assistant', content: erreurIaEnClair((err as Error)?.message) }])
    } finally {
      if (jetonReponse.current === jeton) {
        abortPiloteRef.current = null
        abortNormalRef.current = null
        setRepondreLoading(false)
        setReponseEnCours('')
        setProgressionCopilote('')
        setPlanMission([])
        setConfirmation(null)
      }
    }
  }

  const abandonnerReponse = () => {
    // Interruption réelle : annule le streaming pilote ET l'appel copilote.
    abortPiloteRef.current?.abort()
    abortPiloteRef.current = null
    abortNormalRef.current?.abort()
    abortNormalRef.current = null
    jetonReponse.current++
    setRepondreLoading(false)
    setReponseEnCours('')
    setProgressionCopilote('')
    setPlanMission([])
    setConfirmation(null)
    setMessages(prev => [...prev, { role: 'assistant', content: 'Réponse interrompue à votre demande — reformulez ou réessayez.' }])
  }

  const resetAll = () => {
    try { recognitionRef.current?.stop() } catch { /* silencieux */ }
    arreterCapture()
    setDictation(false)
    setMessages([])
    setQuestion('')
    setFichiers([])
    setPieces([])
    setContexte('')
    setAerodromeId('')
    setErreur(null)
    setReponseEnCours('')
    setProgressionCopilote('')
    setPlanMission([])
    setTracePilote([])
    setFeedbackMessages({})
    setConfirmation(null)
  }

  // ── Export ────────────────────────────────────────────────

  const telecharger = async (format: 'pdf' | 'word' | 'csv') => {
    if (!messages.length) return
    setExporting(format)
    setErreur(null)
    try {
      await exporterRapportConversation({
        titre: 'Dialogue IA — Inspecteur ANACIM',
        aerodromeNom: aerodromeNom || undefined,
        redacteur: user ? `${user.prenom} ${user.nom}`.trim() : undefined,
        messages,
      }, format)
    } catch (err) {
      setErreur((err as Error).message || `Erreur export ${format}.`)
    } finally {
      setExporting(null)
    }
  }

  // ── Rendu ─────────────────────────────────────────────────

  return (
    <div className="space-y-4">
      <Card
        variant="role"
        title="Copilote Inspecteur"
        subtitle="Dialogue libre avec l'IA : posez vos questions, joignez des documents si besoin, et exportez la conversation. Aucun parcours imposé."
        icon={<MessageSquare className="w-5 h-5 text-brand" />}
        badge={
          <span className={`badge ${roleUtilisateur === 'dg_anacim' ? 'outline' : 'primary'}`} title="Rôle et périmètre appliqués côté serveur">
            {badgeRole}
          </span>
        }
      >
        {roleUtilisateur === 'dg_anacim' && (
          <p className="mb-3 rounded-lg border border-info/30 bg-info/10 px-3 py-2 text-xs text-foreground" role="note">
            Lecture seule : le copilote consulte les données nationales agrégées et les référentiels autorisés, sans aucune action d’écriture.
          </p>
        )}
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-[minmax(190px,1fr)_minmax(300px,2fr)_auto] xl:items-end">
          <label className="block min-w-0">
            <span className="text-xs text-muted-foreground">Aérodrome concerné (optionnel)</span>
            <select
              value={aerodromeId}
              onChange={(e) => setAerodromeId(e.target.value)}
              className="mt-0.5 w-full rounded-lg border border-border bg-card px-3 py-1.5 text-sm text-foreground"
            >
              <option value="">— Non précisé —</option>
              {aerodromes.map(a => <option key={a.id} value={a.id}>{a.code_oaci} — {a.nom}</option>)}
            </select>
          </label>
          <label className="block min-w-0 md:col-span-1">
            <span className="text-xs text-muted-foreground">Contexte de travail (optionnel)</span>
            <input aria-label="Ex : étude de sécurité, aéroport de Diass — je prépare un avis technique."
              value={contexte}
              onChange={(e) => setContexte(e.target.value)}
              placeholder="Ex : étude de sécurité, aéroport de Diass — je prépare un avis technique."
              className="mt-0.5 w-full rounded-lg border border-border bg-card px-3 py-1.5 text-sm text-foreground"
            />
          </label>
          {peutActions && (
          <label className="flex items-center gap-2 cursor-pointer xl:self-end" title="Le copilote conseille ; le mode actions PRÉPARE des actions réelles (surveillance, écart, checklist, rapports PDF/Word) que vous confirmez avant exécution. Les questions de lecture restent traitées par le copilote rapide.">
            <input
              type="checkbox"
              checked={modePilote}
              onChange={(e) => setModePilote(e.target.checked)}
              className="accent-warning w-4 h-4"
            />
            <span className={`text-xs font-medium flex items-center gap-1 rounded-full px-2.5 py-1 border ${modePilote ? 'bg-warning/10 border-warning/40 text-foreground' : 'border-border text-foreground/70'}`}>
              <Sparkles className="w-3.5 h-3.5 text-warning" /> Mode actions — à confirmer
            </span>
          </label>
          )}
          {peutActions && modePilote && (
            <label className="flex items-center gap-1.5 cursor-pointer md:col-span-2 xl:col-span-3" title="PDF/Word générés et téléchargés aussitôt, sans demander. Ne concerne QUE les rapports (lecture seule) — planifications et écarts restent confirmés un par un.">
              <input
                type="checkbox"
                checked={autoRapports}
                onChange={(e) => basculerAutoRapports(e.target.checked)}
                className="accent-success w-3.5 h-3.5"
              />
              <span className="text-xs text-foreground/70">Rapports auto (PDF/Word sans demander)</span>
            </label>
          )}
        </div>
        {messages.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center justify-end gap-2 border-t border-border pt-3">
            <button type="button" onClick={resetAll} className="btn btn-secondary h-9 px-3 text-xs gap-1.5" aria-label="Démarrer une nouvelle conversation">
              <Eraser className="w-3.5 h-3.5" aria-hidden="true" /> Nouvelle conversation
            </button>
            <button type="button" onClick={() => telecharger('pdf')} disabled={exporting !== null} className="btn btn-primary h-9 px-3 text-xs gap-1.5" aria-label="Exporter la conversation en PDF">
              {exporting === 'pdf' ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" /> : <FileDown className="w-3.5 h-3.5" aria-hidden="true" />} PDF
            </button>
            <button type="button" onClick={() => telecharger('word')} disabled={exporting !== null} className="btn btn-secondary h-9 px-3 text-xs gap-1.5" aria-label="Exporter la conversation en Word">
              {exporting === 'word' ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" /> : <FileText className="w-3.5 h-3.5" aria-hidden="true" />} Word
            </button>
            <button type="button" onClick={() => telecharger('csv')} disabled={exporting !== null} className="btn btn-secondary h-9 px-3 text-xs gap-1.5" aria-label="Exporter la conversation en CSV">
              {exporting === 'csv' ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" /> : <FileText className="w-3.5 h-3.5" aria-hidden="true" />} CSV
            </button>
          </div>
        )}
      </Card>

      {erreur && (
        <div className="flex items-center gap-2 rounded-lg bg-danger-soft border border-danger/20 px-3 py-2 text-sm text-foreground">
          <X className="w-4 h-4 text-danger shrink-0" /> {erreur}
        </div>
      )}

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[300px_minmax(0,1fr)] xl:grid-cols-[320px_minmax(0,1fr)]">
        {/* Pièces jointes + capacités (optionnel) */}
        <div className="min-w-0 space-y-4">
          <Card className="min-w-0" contentClassName="min-w-0" variant="level" levelColor="primary" title="Documents joints" subtitle="Optionnel — pièces jointes" icon={<Paperclip className="w-5 h-5 text-brand" />}>
            <button
              onClick={() => fileInputRef.current?.click()}
              className="w-full flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-border bg-card p-6 text-center cursor-pointer hover:border-brand/40 transition-colors"
            >
              <Paperclip className="w-6 h-6 text-brand mb-2" />
              <span className="text-xs font-medium text-foreground">Joindre un document</span>
              <span className="text-xs text-muted-foreground mt-1">PDF, Word, Excel, PowerPoint · 20 Mo max</span>
            </button>
            <input aria-label="Importer un document à joindre" ref={fileInputRef} type="file" multiple accept=".pdf,.docx,.xlsx,.pptx,application/pdf" className="hidden" onChange={handleFichiers} />
            {(extracting || fichiers.length > 0) && (
              <div className="mt-3 space-y-1.5">
                {extracting && (
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" /> Lecture du document (texte direct, sinon l’IA locale lit les pages)…
                  </div>
                )}
                {pieces.map((p, i) => (
                  <div key={`${p.id}-${i}`} className="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm">
                    <FileText className="w-4 h-4 text-brand shrink-0" />
                    <div className="flex-1 min-w-0">
                      <div className="truncate text-foreground text-xs">{p.nom}</div>
                      <div className={`text-xs ${statutPiece(p) === 'echec' ? 'text-danger' : 'text-muted-foreground'}`} title={p.detailEchec}>
                        {p.nbPages ? `${p.nbPages} ${p.uniteLecture || 'pages'} · ` : ''}{libelleLecture(p)}
                      </div>
                    </div>
                    <button onClick={() => retirerPiece(i)} className="text-foreground/40 hover:text-danger" aria-label="Retirer" title="Retirer">
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
            {pieces.length === 0 && !extracting && (
              <p className="text-xs text-muted-foreground mt-3">Le dialogue fonctionne sans pièce jointe : l&apos;IA s&apos;appuie alors sur la réglementation OACI / IATA / ANACIM.</p>
            )}
          </Card>

          <BibliothequeCapacites
            capacites={capacitesDisponibles}
            erreur={capacitesErreur}
            onPreparerDemande={preparerDemande}
          />
        </div>

        {/* Conversation */}
        <div className="min-w-0">
          <Card className="min-w-0" contentClassName="min-w-0" variant="role" title="Conversation" subtitle="Conseil ou action avec validation." icon={<Sparkles className="w-5 h-5 text-brand" />}>
            {peutActions && modePilote && (
              <p className="mb-2 rounded-lg border border-warning/40 bg-warning/10 px-3 py-1.5 text-xs text-foreground">
                ⚡ Mode actions actif : AERORISQ prépare les actions (surveillance, écart, checklist, rapports) et vous les soumet pour confirmation. Les questions de lecture sont traitées normalement par le copilote.
              </p>
            )}
            {repondreLoading && planMission.length > 0 && (
              <div className="mb-3 rounded-xl border border-brand/25 bg-brand-soft/30 px-3 py-2 text-xs" role="status" aria-live="polite">
                <p className="flex items-center gap-1.5 font-semibold text-foreground">
                  <Sparkles className="w-3.5 h-3.5 text-brand" aria-hidden="true" /> Plan de mission
                </p>
                <ol className="mt-1 list-decimal space-y-0.5 pl-4 text-foreground/75">
                  {planMission.map((etape, index) => <li key={index}>{etape}</li>)}
                </ol>
              </div>
            )}
            <div className="mb-3 min-h-[18rem] max-h-[32rem] space-y-3 overflow-y-auto pr-1" role="region" aria-label="Conversation avec AERORISQ" aria-busy={repondreLoading}>
              {messages.length === 0 && (
                <div className="text-center py-10 text-foreground/50">
                  <MessageSquare className="w-10 h-10 mx-auto mb-3 opacity-30" aria-hidden="true" />
                  <p className="text-sm font-medium text-foreground">Que puis-je faire pour vous, Inspecteur ?</p>
                  <p className="text-xs mt-1 mb-6">Demandez librement : analyse, rédaction, question réglementaire, comparaison…</p>
                  <div className="flex flex-wrap justify-center gap-2">
                    {SUGGESTIONS.map((s, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => setQuestion(s)}
                        className="px-3 py-1.5 rounded-full border border-border bg-card text-xs text-foreground/70 hover:border-brand/40 hover:text-brand transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/60"
                      >
                        {s.length > 70 ? s.slice(0, 70) + '…' : s}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {messages.map((m, i) => (
                <div key={i} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                  <div className={`max-w-[85%] ${m.role === 'assistant' ? 'space-y-1.5' : ''}`}>
                    <div className={`rounded-xl px-3 py-2 text-sm leading-relaxed ${m.role === 'user' ? 'bg-brand text-brand-foreground whitespace-pre-wrap' : 'bg-muted text-foreground'}`}>
                      {m.role === 'user' ? m.content : <Markdown texte={m.content} />}
                    </div>
                    {m.role === 'assistant' && m.capacites && (
                      <CapacitesMessageBloc capacites={m.capacites} />
                    )}
                    {m.role === 'assistant' && (
                      <div className="rounded-lg border border-border/70 bg-card/60 px-2.5 py-1.5">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                          <span className="text-muted-foreground">Cette réponse est-elle utile ?</span>
                          <button
                            type="button"
                            onClick={() => enregistrerFeedback(i, m, 'up')}
                            aria-label="Réponse utile"
                            title="Utile — aide AERORISQ à apprendre"
                            className={`rounded-md border px-1.5 py-0.5 transition-colors ${
                              feedbackMessages[i]?.vote === 'up'
                                ? 'border-success bg-success/15 text-success'
                                : 'border-border text-foreground/60 hover:border-success hover:text-success'
                            }`}
                          >
                            <ThumbsUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setFeedbackMessages(prev => ({
                              ...prev,
                              [i]: { ...(prev[i] || {}), vote: 'down', envoye: false, erreur: undefined },
                            }))}
                            aria-label="Réponse à améliorer"
                            title="À améliorer — indiquer la correction attendue"
                            className={`rounded-md border px-1.5 py-0.5 transition-colors ${
                              feedbackMessages[i]?.vote === 'down'
                                ? 'border-danger bg-danger/15 text-danger'
                                : 'border-border text-foreground/60 hover:border-danger hover:text-danger'
                            }`}
                          >
                            <ThumbsDown className="w-3.5 h-3.5" />
                          </button>
                          {feedbackMessages[i]?.envoye && (
                            <span className="text-success">
                              {feedbackMessages[i]?.correction?.trim()
                                ? 'Correction enregistrée — AERORISQ l’utilisera.'
                                : 'Retour enregistré — merci.'}
                            </span>
                          )}
                          {feedbackMessages[i]?.erreur && (
                            <span className="text-danger">{feedbackMessages[i]?.erreur}</span>
                          )}
                        </div>
                        {feedbackMessages[i]?.vote === 'down' && !feedbackMessages[i]?.envoye && peutActions && (
                          <div className="mt-1.5 space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <input
                                aria-label="Correction attendue pour aider AERORISQ à apprendre"
                                value={feedbackMessages[i]?.correction || ''}
                                onChange={(e) => setFeedbackMessages(prev => ({
                                  ...prev,
                                  [i]: { ...(prev[i] || {}), correction: e.target.value },
                                }))}
                                placeholder="Ce qui devrait être corrigé…"
                                className="min-w-[180px] flex-1 rounded-md border border-border bg-card px-2 py-1 text-xs text-foreground"
                              />
                              <button
                                type="button"
                                onClick={() => enregistrerFeedback(i, m, 'down', feedbackMessages[i]?.correction)}
                                className="btn btn-secondary h-7 px-2.5 text-xs"
                                disabled={!feedbackMessages[i]?.correction?.trim()}
                              >
                                Envoyer la correction
                              </button>
                            </div>
                            <p className="text-[11px] text-muted-foreground">
                              La correction est enregistrée comme mémoire d’apprentissage validée (réversible par un administrateur).
                            </p>
                          </div>
                        )}
                        {feedbackMessages[i]?.vote === 'down' && !peutActions && (
                          <p className="mt-1.5 text-[11px] text-muted-foreground">
                            La correction des réponses IA est réservée aux inspecteurs et administrateurs.
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              ))}
              {repondreLoading && !reponseEnCours && (
                <div className="flex justify-start">
                  <div className="bg-muted rounded-xl px-3 py-2 text-sm text-foreground/60 flex items-center gap-2">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    {progressionCopilote || 'Réflexion en cours…'} ({secondesAttente}s)
                    <button type="button" onClick={abandonnerReponse} className="ml-1 underline hover:text-danger" title="Interrompre l'attente" aria-label="Interrompre l’attente de la réponse">
                      Interrompre
                    </button>
                  </div>
                </div>
              )}
              {repondreLoading && reponseEnCours && (
                <div className="flex justify-start">
                  <div className="max-w-[85%] rounded-xl px-3 py-2 text-sm leading-relaxed bg-muted text-foreground">
                    <Markdown texte={reponseEnCours} />
                    <div className="mt-1.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                      <Loader2 className="w-3 h-3 animate-spin" />
                      {progressionCopilote || 'Réponse en cours…'} ({secondesAttente}s)
                      <button type="button" onClick={abandonnerReponse} className="ml-1 underline hover:text-danger" title="Interrompre la génération" aria-label="Interrompre la génération de la réponse">
                        Interrompre
                      </button>
                    </div>
                  </div>
                </div>
              )}
              {tracePilote.length > 0 && (
                <div className="rounded-lg border border-border bg-card px-3 py-2 text-xs text-muted-foreground">
                  <p className="font-medium mb-0.5">Traces du pilote</p>
                  {tracePilote.slice(-6).map((t, i) => <p key={i}>{t}</p>)}
                </div>
              )}
              {confirmation && (
                <div className="rounded-xl border-2 border-warning bg-warning/5 p-3">
                  <p className="text-sm font-semibold text-foreground">✋ Le pilote demande votre approbation</p>
                  <p className="text-xs text-foreground mt-1">
                    Action : <span className="font-mono font-medium">{confirmation.outil}</span>
                  </p>
                  <pre className="mt-1 max-h-32 overflow-auto rounded bg-card p-2 text-[11px] text-foreground/80">
                    {JSON.stringify(confirmation.args, null, 2)}
                  </pre>
                  <div className="mt-2 flex gap-2">
                    <button
                      type="button"
                      onClick={() => { confirmation.resoudre(true); setConfirmation(null) }}
                      className="btn btn-primary h-8 px-4 text-xs"
                    >
                      Approuver et exécuter
                    </button>
                    <button
                      type="button"
                      onClick={() => { confirmation.resoudre(false); setConfirmation(null) }}
                      className="btn btn-secondary h-8 px-4 text-xs"
                    >
                      Refuser
                    </button>
                  </div>
                </div>
              )}
              <div ref={finRef} />
            </div>
            <div className="flex items-center gap-2 border-t border-border pt-3">
              <textarea aria-label="Votre demande, votre question… ou dictez-la au micro"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); envoyer() } }}
                placeholder="Votre demande, votre question… ou dictez-la au micro"
                rows={1}
                className="flex-1 resize-none rounded-lg border border-border bg-card px-3 py-2 text-sm text-foreground"
              />
              <button
                type="button"
                onClick={basculerDictee}
                aria-label={dictation ? 'Arrêter la dictée vocale' : 'Dicter la demande'}
                aria-pressed={dictation}
                title={voixSupportee ? 'Dicter la demande (envoi automatique)' : 'Voix non supportée par ce navigateur'}
                className={`btn h-9 px-3 gap-1.5 text-sm ${dictation ? 'btn-danger' : 'btn-secondary'}`}
              >
                {dictation ? <MicOff className="w-4 h-4 animate-pulse" aria-hidden="true" /> : <Mic className="w-4 h-4" aria-hidden="true" />}
              </button>
              <button
                type="button"
                onClick={basculerLecture}
                aria-label={lectureActive ? 'Couper la lecture vocale des réponses' : 'Lire les réponses à voix haute'}
                aria-pressed={lectureActive}
                title={lectureActive ? 'Couper la lecture vocale des réponses' : 'Lire les réponses à voix haute'}
                className={`btn h-9 px-3 gap-1.5 text-sm ${lectureActive ? 'btn-primary' : 'btn-secondary'}`}
              >
                {lectureActive ? <Volume2 className="w-4 h-4" aria-hidden="true" /> : <VolumeX className="w-4 h-4" aria-hidden="true" />}
              </button>
              <button type="button" onClick={() => envoyer()} disabled={!canEnvoyer} className="btn btn-primary h-9 px-4 gap-1.5 text-sm" aria-label="Envoyer la demande">
                {repondreLoading ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Send className="w-4 h-4" aria-hidden="true" />} Envoyer
              </button>
            </div>
            {dictation && (
              <div className="mt-1.5 space-y-1">
                <p className="text-xs text-danger flex items-center gap-1.5">
                  <Mic className="w-3.5 h-3.5 animate-pulse" /> Écoute en cours… parlez, la demande part automatiquement.
                </p>
                <div className="flex items-center gap-2">
                  <div className="h-1.5 flex-1 rounded-full bg-muted overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${niveauMicro > 5 ? 'bg-success' : 'bg-muted-foreground/40'}`}
                      style={{ width: `${niveauMicro}%` }}
                    />
                  </div>
                  <span className="text-xs text-muted-foreground">
                    {niveauMicro > 5 ? 'Le micro capte ✓' : 'Aucun son détecté'}
                  </span>
                </div>
                {micros.length > 1 && (
                  <label className="flex items-center gap-2 text-xs text-muted-foreground">
                    Micro :
                    <select
                      value={microChoisi}
                      onChange={e => setMicroChoisi(e.target.value)}
                      className="rounded border border-border bg-card px-1.5 py-1 text-xs text-foreground"
                    >
                      <option value="">Par défaut</option>
                      {micros.map(m => <option key={m.id} value={m.id}>{m.nom}</option>)}
                    </select>
                  </label>
                )}
              </div>
            )}
            {transcriptionWhisper && (
              <p className="text-xs text-muted-foreground mt-1.5 flex items-center gap-1.5">
                <Loader2 className="w-3.5 h-3.5 animate-spin" /> Le navigateur n’a rien capté — transcription via Whisper…
              </p>
            )}
          </Card>
        </div>
      </div>
    </div>
  )
}

export default CopiloteInspecteur