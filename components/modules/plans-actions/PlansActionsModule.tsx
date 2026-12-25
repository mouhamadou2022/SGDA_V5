// components/modules/plans-actions/PlansActionsModule.tsx
// VERSION COMPLÈTE AMÉLIORÉE AVEC IA
// ✅ Intègre le profil de risque pour la priorisation dynamique
// ✅ Utilise les modèles avancés (Hawkes, prédictions, etc.)
// ✅ IA pour rédaction des écarts
// ✅ IA pour évaluation des PAC
// ✅ Assistant IA pour aide contextuelle
// AJOUT: Onglet Archive pour les écarts clôturés
'use client'

import { AerorisqMark } from '@/components/ui/AerorisqMark'
import {
  formatDateCourte } from '@/lib/utils';

import { useState,
  useEffect,
  useMemo,
  useCallback } from 'react'
import { createPortal } from 'react-dom'
import { useOptimizedStore,
  useGlobalDebounce,
  useGlobalTransition } from '@/lib/performance/globalOptimizer'
import { useAppStore } from '@/lib/store'
import { Card } from '@/components/ui/card'
import { EcartNiveauBadge } from '@/components/ui/EcartNiveauBadge'
import { Markdown } from '@/components/ui/markdown'
import { getProcessusActifs } from '@/lib/processus'
import { ModuleHeader } from '@/components/layout/ModuleHeader'
import { AccordionSection,
  AccordionGroup } from '@/components/ui/AccordionSection'
import { Role } from '@/lib/config'
import { canEditSurveillanceContent } from '@/lib/config'
import { ClipboardList,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Search,
  Filter,
  Download,
  Eye,
  FileText,
  TrendingUp,
  Flame,
  Send,
  Mail,
  Shield,
  Target,
  Archive,
  Loader2,
  Sparkles,
  X,
  RefreshCw,
} from 'lucide-react'
import { EcartCard } from '@/components/cards/EcartCard'
import { EvaluationPACModal } from './EvaluationPACModal'
import { EvaluationPreuvesModal } from './EvaluationPreuvesModal'
import { HistoriqueEcartModal } from './HistoriqueEcartModal'
import { SoumissionPACModal } from './SoumissionPACModal'
import { ValidationChefModal } from './ValidationChefModal'
import { computeHawkesContagion, computeProactiveAlert, getRiskLevelFromCell, classeBadgeRisque } from '@/lib/risque'
import { TYPES_SURVEILLANCE, getTypeSurveillanceLabel, DOMAINES_SURVEILLANCE, getDomaineLabel, DomaineCode, grouperParDomaine, DomaineItems } from '@/lib/domaines'
import { ecartAgent } from '@/lib/ia/agents/ecartAgent'
import type { GenerateEcartResult, EvaluatePACResult } from '@/lib/ia/agents/ecartAgent'
import { assistantAgent } from '@/lib/ia/agents/assistantAgent'
import { ActivityFilter, type ActiviteVisibilite } from '@/components/ui/activity-filter'
import { TermineActions } from '@/components/ui/termine-actions'
import { construireEntreeExplication, enregistrerFocusRegistre } from '@/lib/registreFocus'

interface PlansActionsModuleProps {
  user?: { role?: string; aerodrome_id?: string }
  userRole?: Role
  aerodromeId?: string
}

const focusClass = "focus:outline-none focus:shadow-[0_0_0_2px_var(--s-accent)] focus:border-transparent transition-all"
const selectStyle = {backgroundImage:`url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='14' viewBox='0 0 24 24' fill='none' stroke='%2394a3b8' stroke-width='2'%3E%3Cpolyline points='6 9 12 15 18 9'/%3E%3C/svg%3E")`,backgroundPosition:'right 0.75rem center',backgroundRepeat:'no-repeat'}

/**
 * Carte statistique rattachée à UN accordéon (surveillance / événement /
 * aérodrome-processus). Affiche le suivi des preuves ET la transmission
 * groupée des PAC, strictement scopés aux écarts de l'accordéon parent.
 * Remplace les anciennes cartes globales qui mélangeaient les aérodromes.
 */
function StatsAccordeon({ ecarts, evalDrafts, onEvaluer, onTransmettre, isSubmitting }: {
  ecarts: any[]
  evalDrafts: Record<string, any>
  onEvaluer: (ecart: any) => void
  onTransmettre: (ecarts: any[]) => void
  isSubmitting: boolean
}) {
  const preuvesAEvaluer = ecarts.filter((e: any) => e.statut === 'preuves_soumises')
  const preuvesEvaluees = ecarts.filter((e: any) => ['preuves_evaluees', 'cloture'].includes(e.statut))
  const pacAEvaluer = ecarts.filter((e: any) => e.statut === 'pac_soumis')
  const pacComplets = pacAEvaluer.filter((e: any) => {
    const d = evalDrafts[e.id]
    return d && d.notes && Object.values(d.notes).every((v: any) => v > 0) && d.decision
  })
  if (preuvesAEvaluer.length === 0 && preuvesEvaluees.length === 0 && pacAEvaluer.length === 0) return null
  const pct = pacAEvaluer.length > 0 ? Math.round((pacComplets.length / pacAEvaluer.length) * 100) : 0
  const allReady = pacAEvaluer.length > 0 && pacComplets.length === pacAEvaluer.length
  return (
    <div className="space-y-3 mb-3">
      {(preuvesAEvaluer.length > 0 || preuvesEvaluees.length > 0) && (
        <Card variant="role" size="sm">
          <div className="flex items-center gap-2 mb-2">
            <CheckCircle2 className="w-4 h-4 text-brand" />
            <span className="font-semibold text-sm">Suivi des preuves</span>
            <span className="badge neutral text-[11px]">{preuvesEvaluees.length}/{preuvesAEvaluer.length + preuvesEvaluees.length} évaluées</span>
          </div>
          <ListesEvaluation aEvaluer={preuvesAEvaluer} complets={preuvesEvaluees} onEvaluer={onEvaluer} />
        </Card>
      )}
      {pacAEvaluer.length > 0 && (
        <Card variant="role" size="sm">
          <div className="flex items-center gap-2 mb-3">
            <Send className="w-4 h-4 text-brand" />
            <span className="font-semibold text-sm">Évaluations PAC — cet ensemble uniquement</span>
          </div>
          <div className="grid grid-cols-3 gap-3 mb-3">
            <div className="text-center p-2 rounded bg-muted/20"><p className="text-2xl font-bold">{pacAEvaluer.length}</p><p className="text-[11px] text-muted-foreground">PAC à évaluer</p></div>
            <div className="text-center p-2 rounded bg-muted/20"><p className="text-2xl font-bold">{pacComplets.length}/{pacAEvaluer.length}</p><p className="text-[11px] text-muted-foreground">Évaluations complètes</p></div>
            <div className="text-center p-2 rounded bg-muted/20"><p className="text-2xl font-bold">{pct}%</p><p className="text-[11px] text-muted-foreground">Avancement</p></div>
          </div>
          <div className="progress h-2 mb-3"><div className={`progress-bar ${allReady ? 'progress-faible' : 'progress-moyen'}`} style={{ width: `${pct}%` }} /></div>
          {allReady ? (
            <div className="flex items-center justify-between flex-wrap gap-2 mb-2">
              <div className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-success" /><span className="text-sm">Toutes les évaluations de cet ensemble sont prêtes — {pacComplets.length} PAC</span></div>
              <button onClick={() => onTransmettre(pacAEvaluer)} disabled={isSubmitting} className="btn btn-sm btn-primary gap-1">
                <Send className="w-3.5 h-3.5" />{isSubmitting ? 'Transmission...' : 'Transmettre ce lot'}
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2 mb-2"><AlertTriangle className="w-4 h-4 text-warning" /><span className="text-sm text-muted-foreground">{pacAEvaluer.length - pacComplets.length} évaluation(s) encore incomplète(s) dans cet ensemble</span></div>
          )}
          <ListesEvaluation aEvaluer={pacAEvaluer} complets={pacComplets} onEvaluer={onEvaluer} />
        </Card>
      )}
    </div>
  )
}

/**
 * Listes cliquables évalués / restants (comme les liens d'écarts) : chaque
 * ligne saute directement vers l'évaluation du PAC concerné.
 */
function ListesEvaluation({ aEvaluer, complets, onEvaluer }: {
  aEvaluer: any[]
  complets: any[]
  onEvaluer: (ecart: any) => void
}) {
  const completIds = new Set(complets.map(e => e.id))
  const restants = aEvaluer.filter(e => !completIds.has(e.id))
  if (aEvaluer.length === 0) return null
  const ligne = (e: any, evalue: boolean) => (
    <button
      key={e.id}
      onClick={() => onEvaluer(e)}
      title={evalue ? 'Revoir l’évaluation' : 'Évaluer ce PAC'}
      className="w-full flex items-center gap-2 rounded px-2 py-1 text-left text-xs hover:bg-muted/40 transition-colors"
    >
      {evalue
        ? <CheckCircle2 className="w-3.5 h-3.5 text-success flex-shrink-0" />
        : <AlertTriangle className="w-3.5 h-3.5 text-warning flex-shrink-0" />}
      <span className="font-mono font-medium flex-shrink-0">{e.reference || e.id.slice(0, 8)}</span>
      <span className="text-muted-foreground truncate flex-1">{e.libelle || ''}</span>
      <span className="text-brand font-medium flex-shrink-0">{evalue ? 'Revoir →' : 'Évaluer →'}</span>
    </button>
  )
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mt-3">
      <details className="rounded-lg border border-warning/30 bg-warning/5 p-2">
        <summary className="text-xs font-semibold cursor-pointer">
          ⚠ Restants ({restants.length}) — cliquer pour évaluer
        </summary>
        <div className="mt-1 space-y-0.5 max-h-56 overflow-y-auto">
          {restants.length > 0
            ? restants.map(e => ligne(e, false))
            : <p className="text-xs text-muted-foreground px-2 py-1">Aucun — tout est évalué.</p>}
        </div>
      </details>
      <details className="rounded-lg border border-success/30 bg-success/5 p-2">
        <summary className="text-xs font-semibold cursor-pointer">
          ✓ Évalués ({complets.length}) — cliquer pour revoir
        </summary>
        <div className="mt-1 space-y-0.5 max-h-56 overflow-y-auto">
          {complets.length > 0
            ? complets.map(e => ligne(e, true))
            : <p className="text-xs text-muted-foreground px-2 py-1">Aucun pour le moment.</p>}
        </div>
      </details>
    </div>
  )
}

export function PlansActionsModule({ user: userProp, userRole: userRoleProp, aerodromeId: aerodromeIdProp }: PlansActionsModuleProps) {
  const { startTransition } = useGlobalTransition()
  const ecarts = useOptimizedStore(s => s.ecarts)
  const aerodromes = useOptimizedStore(s => s.aerodromes)
  const surveillances = useOptimizedStore(s => s.surveillances)
  const delegations = useOptimizedStore(s => s.delegations)
  const evenements = useOptimizedStore(s => s.evenements)
  const profilsRisque = useOptimizedStore(s => s.profilsRisque)
  const historiqueScores = useOptimizedStore(s => s.historiqueScores)
  const certifications = useAppStore(s => s.certifications)
  const homologations = useAppStore(s => s.homologations)
  const getStatistiquesPAC = useAppStore(s => s.getStatistiquesPAC)
  const user = useOptimizedStore(s => s.user)
  const userRole = (userRoleProp ?? userProp?.role ?? user?.role ?? '') as Role
  const aerodromeId = aerodromeIdProp ?? userProp?.aerodrome_id ?? user?.aerodrome_id
  const addNotification = useAppStore(s => s.addNotification)
  const setActiveModule = useAppStore(s => s.setActiveModule)
  const navigationCible = useAppStore(s => s.navigationCible)
  const consommerCible = useAppStore(s => s.consommerCible)
  const checklistItems = useOptimizedStore(s => s.checklistItems)

  // Saut direct vers l'évaluation d'un PAC (même cible que le bouton Évaluer des cartes).
  const ouvrirEvaluationEcart = useCallback((ecart: any) => {
    setSelectedEcart(ecart.id)
    if (ecart.statut === 'preuves_soumises') setShowPreuvesEvaluationModal(true)
    else setShowEvaluationModal(true)
  }, [])

  // Détermine si l'utilisateur peut évaluer un écart lié à une surveillance :
  // seuls le chef d'équipe, les membres de l'équipe ou l'inspecteur délégué sur
  // le domaine peuvent évaluer PAC/preuves (miroir de la garde côté store).
  const peutEvaluerEcart = useCallback((ecart: any): boolean => {
    const userId = user?.id
    if (!userId) return false
    if (!ecart.surveillance_id) {
      // Écarts sans surveillance (événements) : comportement historique par rôle
      return userRole === 'inspector' || userRole === 'admin'
    }
    const surv = surveillances.find(s => s.id === ecart.surveillance_id)
    if (!surv) return false
    if (surv.chef_id === userId || (surv.equipe_ids || []).includes(userId)) return true
    return delegations.some(d =>
      d.surveillance_id === ecart.surveillance_id &&
      d.domaine === ecart.domaine &&
      d.assigne_a === userId
    )
  }, [surveillances, delegations, user?.id, userRole])

  const estChefDeSurveillance = useCallback((ecart: any): boolean => {
    const userId = user?.id
    if (!userId || !ecart.surveillance_id) return false
    const surv = surveillances.find(s => s.id === ecart.surveillance_id)
    return !!surv && surv.chef_id === userId
  }, [surveillances, user?.id])

  const [searchTerm, setSearchTerm] = useState('')
  const debouncedSearchTerm = useGlobalDebounce(searchTerm, 300)
  const [filters, setFilters] = useState({
    aerodrome: 'tous',
    niveau: 'tous',
    statut: 'tous',
    typeSource: 'tous',
    periode: 'tous',
    urgence: 'tous',
    prioritaire: false
  })
  const [selectedEcart, setSelectedEcart] = useState<string | null>(null)
  const [showEvaluationModal, setShowEvaluationModal] = useState(false)
  const [showPreuvesEvaluationModal, setShowPreuvesEvaluationModal] = useState(false)
  const [showHistoriqueModal, setShowHistoriqueModal] = useState(false)
  const [showSoumissionModal, setShowSoumissionModal] = useState(false)
  const [showValidationChefModal, setShowValidationChefModal] = useState(false)
  const [activeTab, setActiveTab] = useState('surveillances')
  const [visibilityFilter, setVisibilityFilter] = useState<ActiviteVisibilite>('actifs')
  const [showAnalytics, setShowAnalytics] = useState(false)

  // Lien profond depuis la messagerie contextuelle (demande d'avis).
  useEffect(() => {
    if (!navigationCible || navigationCible.type !== 'ecart') return
    const ecart = ecarts.find(e => e.id === navigationCible.id)
    if (!ecart) return
    setSelectedEcart(ecart.id)
    setShowHistoriqueModal(true)
    consommerCible()
  }, [navigationCible, ecarts, consommerCible])

  // États pour l'IA
  const [isIaGenerating, setIsIaGenerating] = useState(false)
  const [iaSuggestion, setIaSuggestion] = useState<GenerateEcartResult | EvaluatePACResult | null>(null)
  const [showIaModal, setShowIaModal] = useState(false)
  const [iaQuestion, setIaQuestion] = useState('')
  const [iaAnswer, setIaAnswer] = useState('')
  const [isAskingIa, setIsAskingIa] = useState(false)

  // État des brouillons d'évaluation (localStorage)
  const EVAL_DRAFT_KEY = 'sgda_evaluation_drafts'
  const [evalDrafts, setEvalDrafts] = useState<Record<string, any>>({})
  const [showEvalTransmissionModal, setShowEvalTransmissionModal] = useState(false)
  const [isSubmittingEvalBulk, setIsSubmittingEvalBulk] = useState(false)
  // Progression visible de la transmission par lot (jamais de fermeture aveugle).
  const [bulkProgress, setBulkProgress] = useState<{ fait: number; total: number; refEnCours: string | null; erreurs: string[] } | null>(null)
  // Affichage progressif : nb de cartes par groupe (surveillance+domaine), 10 par défaut.
  const [limitesGroupes, setLimitesGroupes] = useState<Record<string, number>>({})
  const LIMITE_GROUPE_DEFAUT = 10
  const [pendingEvalGroup, setPendingEvalGroup] = useState<{ domaine: string; ecarts: any[] } | null>(null)
  const evaluerPAC = useAppStore(s => s.evaluerPAC)

  useEffect(() => {
    try {
      const saved = localStorage.getItem(EVAL_DRAFT_KEY)
      if (saved) setEvalDrafts(JSON.parse(saved))
    } catch {}
  }, [])

  const saveEvalDraft = (ecartId: string, data: any) => {
    const updated = { ...evalDrafts, [ecartId]: { ...data, savedAt: new Date().toISOString() } }
    setEvalDrafts(updated)
    localStorage.setItem(EVAL_DRAFT_KEY, JSON.stringify(updated))
  }

  const deleteEvalDraft = (ecartId: string) => {
    const updated = { ...evalDrafts }
    delete updated[ecartId]
    setEvalDrafts(updated)
    localStorage.setItem(EVAL_DRAFT_KEY, JSON.stringify(updated))
  }

  const handleSubmitAllEvaluations = async () => {
    if (!pendingEvalGroup || isSubmittingEvalBulk) return
    setIsSubmittingEvalBulk(true)
    const toSubmit = pendingEvalGroup.ecarts.filter((e: any) => evalDrafts[e.id])
    setBulkProgress({ fait: 0, total: toSubmit.length, refEnCours: null, erreurs: [] })
    // Parallèle (évaluations indépendantes par écart) avec suivi unitaire :
    // le séquentiel d'avant prenait N allers-retours réseau sans aucun retour.
    let termines = 0
    const resultats = await Promise.allSettled(toSubmit.map(async (ecart: any) => {
      const draft = evalDrafts[ecart.id]
      try {
        await evaluerPAC(ecart.id, {
          note_pertinence: draft.notes?.pertinence || 0,
          note_exhaustivite: draft.notes?.exhaustivite || 0,
          note_precision: draft.notes?.precision || 0,
          note_specificite: draft.notes?.specificite || 0,
          note_realisme: draft.notes?.realisme || 0,
          note_tracabilite: draft.notes?.realisme || 0,
          note_coherence: draft.notes?.coherence || 0,
          note_globale: (() => {
            const pond = { pertinence: 0.20, exhaustivite: 0.18, precision: 0.18, specificite: 0.16, realisme: 0.15, coherence: 0.13 }
            const s = Object.entries(draft.notes || {}).reduce((sum, [k, v]) => sum + (v as number) * (pond as any)[k] || 0.16, 0)
            return Math.round(s * 10) / 10
          })(),
          decision: draft.decision || 'refuse',
          commentaire_refus: draft.commentaire || '',
          evalue_par: user?.id || '',
          evalue_le: new Date().toISOString(),
        })
        return ecart
      } finally {
        termines++
        setBulkProgress(prev => (prev ? { ...prev, fait: termines, refEnCours: ecart.reference || ecart.id } : prev))
      }
    }))
    const errors: string[] = []
    let ok = 0
    resultats.forEach((r, i) => {
      if (r.status === 'fulfilled') {
        ok++
        deleteEvalDraft(toSubmit[i].id)
      } else {
        const ref = toSubmit[i]?.reference || toSubmit[i]?.id
        errors.push(`${ref}: ${r.reason instanceof Error ? r.reason.message : String(r.reason)}`)
      }
    })
    setBulkProgress(prev => (prev ? { ...prev, refEnCours: null, erreurs: errors } : prev))
    setIsSubmittingEvalBulk(false)
    if (errors.length === 0) {
      addNotification({ user_id: user?.id || '', type: 'success', title: 'Évaluations transmises', message: `${ok} évaluation(s) envoyée(s) à l'exploitant`, canal: 'in_app' })
      setShowEvalTransmissionModal(false)
      setPendingEvalGroup(null)
      setBulkProgress(null)
    } else {
      // Résumé d'erreurs dans le modal (données conservées : seuls les succès
      // effacent leurs brouillons) + notification récapitulative.
      addNotification({ user_id: user?.id || '', type: 'warning', title: 'Erreurs partielles', message: `${ok} envoyée(s), ${errors.length} erreur(s) — détail dans la fenêtre`, canal: 'in_app' })
    }
  }

  useEffect(() => {
    const interval = setInterval(() => {
      // Un appelant = quatre vigies propriétaires (écarts, dossiers, plannings, notifications).
      const s = useAppStore.getState()
      s.verifierRappelsEcarts()
      s.verifierRappelsDossiers()
      s.verifierPlanningsDepasses()
      s.verifierEscaladesNotifications()
    }, 60 * 60 * 1000)
    return () => clearInterval(interval)
  }, [])

  // Récupérer les items de checklist pour la surveillance courante
  const getCurrentSurveillanceItems = useCallback((surveillanceId: string) => {
    return checklistItems[surveillanceId] || []
  }, [checklistItems])

  // Calcul de l'urgence dynamique basée sur le profil de risque
  const getUrgenceDynamique = useMemo(() => {
    return (ecart: any): { niveau: 'critique' | 'haute' | 'normale' | 'basse'; raison: string; points: number } => {
      const profil = profilsRisque[ecart.aerodrome_id]
      if (!profil) {
        switch (ecart.niveau_risque) {
          case 'critique': return { niveau: 'critique', raison: 'Écart critique', points: 40 }
          case 'eleve': return { niveau: 'haute', raison: 'Écart élevé', points: 25 }
          case 'moyen': return { niveau: 'normale', raison: 'Écart moyen', points: 15 }
          default: return { niveau: 'basse', raison: 'Écart faible', points: 5 }
        }
      }

      let points = 0
      const raisons: string[] = []

      // Score de base selon niveau d'écart
      switch (ecart.niveau_risque) {
        case 'critique': points += 40; raisons.push('Écart critique'); break
        case 'eleve': points += 25; raisons.push('Écart élevé'); break
        case 'moyen': points += 15; raisons.push('Écart moyen'); break
        default: points += 5; raisons.push('Écart faible')
      }

      // Ajustement selon score global de l'aérodrome
      if (profil.score_global < 30) {
        points += 30
        raisons.push(`Aérodrome critique (score ${profil.score_global}/100)`)
      } else if (profil.score_global < 50) {
        points += 15
        raisons.push(`Aérodrome en tension (score ${profil.score_global}/100)`)
      } else if (profil.tendance === 'baisse') {
        points += 10
        raisons.push(`Tendance à la dégradation`)
      }

      // Ajustement selon C4 (charge critique)
      if (profil.c4 < 40) {
        points += 20
        raisons.push(`Charge critique élevée (C4: ${profil.c4}/100)`)
      }

      // Ajustement selon délai expiré
      const estEnRetard = ecart.statut === 'en_retard'
      if (estEnRetard) {
        points += 25
        raisons.push('Délai expiré')
      }

      let niveau: 'critique' | 'haute' | 'normale' | 'basse'
      if (points >= 70) niveau = 'critique'
      else if (points >= 45) niveau = 'haute'
      else if (points >= 25) niveau = 'normale'
      else niveau = 'basse'

      return { niveau, raison: raisons.join(' · '), points }
    }
  }, [profilsRisque])

  // Calcul du risque de cascade Hawkes pour un aérodrome
  const getHawkesRisk = useMemo(() => {
    return (aerodromeId: string) => {
      const ecartsAerodrome = ecarts.filter(e => e.aerodrome_id === aerodromeId)
      const hawkes = computeHawkesContagion(ecartsAerodrome.map(e => ({ createdAt: e.created_at, niveau: e.niveau_risque })))
      return hawkes
    }
  }, [ecarts])

  // Écarts avec priorisation dynamique
  const ecartsAvecPriorite = useMemo(() => {
    return ecarts.map(ecart => {
      const urgence = getUrgenceDynamique(ecart)
      return { ...ecart, prioriteDynamique: urgence.niveau, raisonPriorite: urgence.raison, pointsPriorite: urgence.points }
    })
  }, [ecarts, getUrgenceDynamique])

  // ============================================================
  // FONCTIONS IA
  // ============================================================

  const handleIaGenerateEcart = async (surveillanceId: string) => {
    const items = getCurrentSurveillanceItems(surveillanceId)
    const itemsNSNV = items.filter(i => i.resultat === 'NS' || i.resultat === 'NV')

    if (itemsNSNV.length === 0) {
      addNotification({
        user_id: user?.id || '',
        type: 'warning',
        title: 'Aucun écart',
        message: 'Aucun point de vérification NS/NV à transformer en écart',
        canal: 'in_app'
      })
      return
    }

    setIsIaGenerating(true)
    try {
      const surveillance = surveillances.find(s => s.id === surveillanceId)
      const profil = surveillance ? profilsRisque[surveillance.aerodrome_id] : undefined

      const result = await ecartAgent.generateEcart({
        itemsNSNV: itemsNSNV.map(item => ({
          id: item.id,
          numero: (item as any).numero || (item as any).ordre || '',
          point_verification: (item as any).point_verification || item.description || '',
          reference_reglementaire: item.reference_ras14 || '',
          observation: item.observation,
          domaine: item.domaine || 'Général'
        })),
        aerodromeId: surveillance?.aerodrome_id || aerodromeId || '',
        surveillanceId: surveillanceId,
        profil: profil
      }, {})

      setIaSuggestion(result)
      startTransition(() => setShowIaModal(true))

      addNotification({
        user_id: user?.id || '',
        type: 'success',
        title: 'AERORISQ a généré un écart',
        message: `${itemsNSNV.length} écart(s) généré(s) - Vérifiez et ajustez si nécessaire`,
        canal: 'in_app'
      })
    } catch (error) {
      addNotification({
        user_id: user?.id || '',
        type: 'danger',
        title: 'Erreur AERORISQ',
        message: error instanceof Error ? error.message : 'Impossible de générer l\'écart',
        canal: 'in_app'
      })
    } finally {
      setIsIaGenerating(false)
    }
  }

  const handleIaEvaluatePAC = async (ecartId: string, pacData: any) => {
    setIsIaGenerating(true)
    try {
      const result = await ecartAgent.evaluatePAC({
        ecartId,
        pac: pacData
      }, {})

      setIaSuggestion(result)
      startTransition(() => setShowIaModal(true))

      addNotification({
        user_id: user?.id || '',
        type: 'success',
        title: 'AERORISQ a évalué le PAC',
        message: `Note suggérée: ${result.note_globale}/100 - ${result.decision === 'accepte' ? 'Accepté' : 'Refusé'}`,
        canal: 'in_app'
      })
    } catch (error) {
      addNotification({
        user_id: user?.id || '',
        type: 'danger',
        title: 'Erreur AERORISQ',
        message: error instanceof Error ? error.message : 'Impossible d\'évaluer le PAC',
        canal: 'in_app'
      })
    } finally {
      setIsIaGenerating(false)
    }
  }

  const handleAskAssistant = async () => {
    if (!iaQuestion.trim()) return

    setIsAskingIa(true)
    try {
      const result = await assistantAgent.chat({
        message: iaQuestion,
        contexte: {
          module: 'plans-actions',
          aerodromeId: aerodromeId,
        },
        userRole: userRole
      })
      setIaAnswer(result.message)
    } catch (error) {
      addNotification({
        user_id: user?.id || '',
        type: 'danger',
        title: 'Erreur',
        message: 'Impossible de contacter l\'assistant',
        canal: 'in_app'
      })
    } finally {
      setIsAskingIa(false)
    }
  }

  const ecartsBase = ecartsAvecPriorite.filter(ecart => {
    if (aerodromeId && ecart.aerodrome_id !== aerodromeId) return false
    if (debouncedSearchTerm) {
      const term = debouncedSearchTerm.toLowerCase()
      const matches =
        ecart.reference.toLowerCase().includes(term) ||
        ecart.libelle.toLowerCase().includes(term) ||
        ecart.ref_reglementaire.toLowerCase().includes(term)
      if (!matches) return false
    }
    if (filters.aerodrome !== 'tous' && ecart.aerodrome_id !== filters.aerodrome) return false
    if (filters.niveau !== 'tous' && ecart.niveau_risque !== filters.niveau) return false
    if (filters.statut !== 'tous' && ecart.statut !== filters.statut) return false
    if (filters.typeSource === 'surveillance' && !ecart.surveillance_id) return false
    if (filters.typeSource === 'evenement' && !ecart.evenement_id) return false
    if (filters.prioritaire && ecart.prioriteDynamique === 'normale') return false
    if (filters.prioritaire && ecart.prioriteDynamique === 'basse') return false
    if (filters.urgence !== 'tous') {
      if (filters.urgence === 'critique' && ecart.prioriteDynamique !== 'critique') return false
      if (filters.urgence === 'haute' && !['critique', 'haute'].includes(ecart.prioriteDynamique)) return false
    }
    if (filters.periode !== 'tous') {
      const dateEcart = new Date(ecart.created_at)
      const now = new Date()
      const diffJours = Math.ceil((now.getTime() - dateEcart.getTime()) / (1000 * 60 * 60 * 24))
      if (filters.periode === '7j' && diffJours > 7) return false
      if (filters.periode === '30j' && diffJours > 30) return false
      if (filters.periode === '90j' && diffJours > 90) return false
    }
    return true
  })

  const filteredEcarts = ecartsBase.filter(ecart => {
    if (visibilityFilter === 'actifs') return ecart.statut !== 'cloture'
    if (visibilityFilter === 'retards') return ecart.statut === 'en_retard'
    if (visibilityFilter === 'termines') return ecart.statut === 'cloture'
    return true
  })

  const compteursVisibilite = {
    actifs: ecartsBase.filter(e => e.statut !== 'cloture').length,
    retards: ecartsBase.filter(e => e.statut === 'en_retard').length,
    termines: ecartsBase.filter(e => e.statut === 'cloture').length,
    tous: ecartsBase.length,
  }

  // Trier par priorité dynamique, les retards d'abord
  const sortedEcarts = [...filteredEcarts].sort((a, b) => {
    const retardDiff = Number(b.statut === 'en_retard') - Number(a.statut === 'en_retard')
    if (retardDiff !== 0) return retardDiff
    const order = { critique: 3, haute: 2, normale: 1, basse: 0 }
    return (order[b.prioriteDynamique] || 0) - (order[a.prioriteDynamique] || 0)
  })

  const rendreActionsTermineEcart = (ecart: any) => {
    if (visibilityFilter !== 'termines') return null
    const aero = aerodromes.find(a => a.id === ecart.aerodrome_id)
    const focus = {
      sourceType: 'ecart' as const,
      sourceId: ecart.id,
      label: `${ecart.reference} — ${aero?.code_oaci || ''}`.trim(),
    }
    const fichiers: Array<{ nom: string; url: string }> = Array.isArray(ecart.pac?.fichiers) ? ecart.pac.fichiers : []
    const entree = construireEntreeExplication({
      type: 'ecart',
      sourceId: ecart.id,
      reference: ecart.reference || ecart.id,
      titre: ecart.libelle || ecart.reference || ecart.id,
      description: `Écart ${ecart.niveau_risque || ecart.domaine || ''} clôturé${ecart.cloture_le ? ` le ${String(ecart.cloture_le).slice(0, 10)}` : ''}. Référence réglementaire : ${ecart.ref_reglementaire || 'non renseignée'}. ${ecart.evaluation_pac?.decision ? `Décision PAC : ${ecart.evaluation_pac.decision}.` : ''}`,
      dateEntree: ecart.cloture_le || ecart.updated_at || ecart.created_at,
      aerodromeId: ecart.aerodrome_id,
      fichiers,
      timeline: [
        { id: 'creation', etape: 'Création', date: ecart.created_at || '', acteur: 'Système', acteur_role: 'automatique', details: ecart.libelle },
        ...(ecart.cloture_le ? [{ id: 'cloture', etape: 'Clôturé', date: ecart.cloture_le, acteur: 'Système', acteur_role: 'automatique', details: 'Écart clôturé' }] : []),
      ],
    })
    return (
      <TermineActions
        entry={entree}
        onOuvrirRegistre={() => {
          enregistrerFocusRegistre(focus)
          setActiveModule('registres')
        }}
      />
    )
  }

  const processusActifs = useMemo(() =>
    getProcessusActifs(certifications, homologations, surveillances, ecarts, aerodromes),
  [certifications, homologations, surveillances, ecarts, aerodromes]);

  // Surveillances rattachées à un processus certif/homologation actif :
  // leurs écarts vivent dans l'onglet « Certification / Homologation » uniquement,
  // jamais dans l'onglet « Surveillances » (source unique de vérité, pas de doublon).
  const surveillanceIdsProcessus = useMemo(
    () => new Set(processusActifs.map(p => p.surveillance_id).filter(Boolean) as string[]),
    [processusActifs]
  )

  const ecartsParSurveillance = sortedEcarts
    .filter(e => e.surveillance_id && !surveillanceIdsProcessus.has(e.surveillance_id))
    .reduce((acc, ecart) => {
      const surveillance = surveillances.find(s => s.id === ecart.surveillance_id)
      if (!surveillance) return acc
      const key = surveillance.id
      if (!acc[key]) acc[key] = { surveillance, ecarts: [] }
      acc[key].ecarts.push(ecart)
      return acc
    }, {} as Record<string, { surveillance: any; ecarts: any[] }>)

  const ecartsParEvenement = sortedEcarts
    .filter(e => e.evenement_id)
    .reduce((acc, ecart) => {
      const evenement = evenements?.find(ev => ev.id === ecart.evenement_id)
      if (!evenement) return acc
      const key = evenement.id
      if (!acc[key]) acc[key] = { evenement, ecarts: [] }
      acc[key].ecarts.push(ecart)
      return acc
    }, {} as Record<string, { evenement: any; ecarts: any[] }>)

  // Transmission d'un lot scopé à un accordéon (surveillance / événement / aérodrome).
  const transmettreLot = useCallback((lot: any[]) => {
    const aTransmettre = lot.filter((e: any) => evalDrafts[e.id])
    setPendingEvalGroup({ domaine: 'Lot accordéon', ecarts: aTransmettre.length > 0 ? aTransmettre : lot })
    setBulkProgress(null)
    setShowEvalTransmissionModal(true)
  }, [evalDrafts])

  const stats = getStatistiquesPAC(aerodromeId)

  // Statistiques avancées
  const statsAvancees = useMemo(() => {
    const critiquesAvecProfil = sortedEcarts.filter(e => e.prioriteDynamique === 'critique').length
    const urgentes = sortedEcarts.filter(e => e.prioriteDynamique === 'critique' || e.prioriteDynamique === 'haute').length
    const risqueCascade = aerodromeId ? getHawkesRisk(aerodromeId).riskNext30Days : null

    // Nombre d'écarts clôturés (pour l'onglet archive)
    const clotures = ecarts.filter(e => e.statut === 'cloture').length

    return { critiquesAvecProfil, urgentes, risqueCascade, clotures }
  }, [sortedEcarts, aerodromeId, getHawkesRisk, ecarts])

  return (
    <div className="space-y-6" data-role={userRole} data-module="plans-actions">

      {/* En-tête */}
      <ModuleHeader
        icon={<ClipboardList />}
        title="Plans d'actions & Écarts"
        description="Gestion des non-conformités et plans correctifs"
        actions={<div className="flex items-center gap-2">
          <button
            onClick={() => setShowAnalytics(!showAnalytics)}
            className="btn btn-sm px-3 py-1 btn-secondary gap-2"
          >
            <AerorisqMark className="w-4 h-4" />
            {showAnalytics ? 'Masquer analyses' : 'Afficher analyses avancées'}
          </button>
        </div>}
      />

      {/* Assistant IA - Zone de chat rapide */}
      <Card className="border-brand/20 bg-brand-soft/30">
          <div className="flex items-center gap-2 mb-2">
            <AerorisqMark className="w-4 h-4 text-brand" />
            <span className="text-sm font-medium">Assistant AERORISQ - Posez une question</span>
          </div>
          <div className="flex gap-2">
            <input aria-label="Ex: Quels sont les écarts prioritaires ? Comment évaluer un PAC ?"
              type="text"
              value={iaQuestion}
              onChange={(e) => setIaQuestion(e.target.value)}
              placeholder="Ex: Quels sont les écarts prioritaires ? Comment évaluer un PAC ?"
              className={`flex-1 form-input text-sm ${focusClass}`}
              onKeyDown={(e) => e.key === 'Enter' && handleAskAssistant()}
            />
            <button
              onClick={handleAskAssistant}
              disabled={isAskingIa || !iaQuestion.trim()}
              className="btn btn-primary gap-2"
            >
              {isAskingIa ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              Demander
            </button>
          </div>
          {iaAnswer && (
            <div className="mt-3 p-3 bg-white rounded-lg border border-gray-200">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs text-muted-foreground mb-1">
                  <AerorisqMark className="w-3 h-3" /> Réponse
                </div>
                <div className="flex items-center gap-1">
                  <button onClick={() => { setIaAnswer(''); setIaQuestion(''); }}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium text-brand bg-brand-soft hover:bg-brand-soft/80 transition-colors">
                    <RefreshCw className="w-3 h-3" /> Nouvelle question
                  </button>
                  <button onClick={() => setIaAnswer('')}
                    className="action-button w-6 h-6 p-0" aria-label="Fermer" title="Fermer">
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
              <Markdown texte={iaAnswer} className="text-sm text-gray-700" />
            </div>
          )}
      </Card>

      {/* KPIs enrichis */}
      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-icon"><ClipboardList className="w-5 h-5 text-brand" /></div>
          <div className="kpi-label">Total écarts</div>
          <div className="kpi-value">{stats.total}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-icon"><Clock className="w-5 h-5 text-brand" /></div>
          <div className="kpi-label">En attente</div>
          <div className="kpi-value">{stats.en_attente}</div>
        </div>
        <div className="kpi-card border-danger">
          <div className="kpi-icon bg-danger-soft"><Flame className="w-5 h-5 text-danger" /></div>
          <div className="kpi-label text-danger">Priorité critique</div>
          <div className="kpi-value text-danger">{statsAvancees.critiquesAvecProfil}</div>
          <p className="text-[11px] text-gray-400">basé sur profil risque</p>
        </div>
        <div className="kpi-card">
          <div className="kpi-icon"><CheckCircle2 className="w-5 h-5 text-brand" /></div>
          <div className="kpi-label">Taux acceptation</div>
          <div className="kpi-value">{stats.taux_acceptation}%</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-icon"><TrendingUp className="w-5 h-5 text-brand" /></div>
          <div className="kpi-label">Délai moy.</div>
          <div className="kpi-value">{stats.delai_moyen_traitement}j</div>
        </div>
      </div>

      {/* Analyses avancées (toggle) */}
      {showAnalytics && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 animate-fade-up">
          <Card icon={<Shield className="w-4 h-4 text-info" />} title={`Risque de cascade (Hawkes) - ${aerodromeId ? 'Aérodrome sélectionné' : 'Analyse globale'}`} className="border-info">
              {aerodromeId ? (
                <>
                  <p className="text-2xl font-bold text-info">{statsAvancees.risqueCascade}%</p>
                  <div className="progress h-2 mt-2">
                    <div className={`progress-bar ${statsAvancees.risqueCascade && statsAvancees.risqueCascade > 50 ? 'progress-critique' : 'progress-moyen'}`}
                         style={{ width: `${statsAvancees.risqueCascade || 0}%` }} />
                  </div>
                  <p className="text-xs text-muted-foreground mt-2">
                    Risque de nouveaux écarts dans les 30 jours
                  </p>
                </>
              ) : (
                <p className="text-sm text-muted-foreground">Sélectionnez un aérodrome pour voir l'analyse de cascade</p>
              )}
          </Card>
          <Card variant="level" levelColor="warning" icon={<Target className="w-4 h-4 text-warning" />} title="Priorisation dynamique">
              <div className="flex items-center justify-between">
                <span className="text-sm">Critique</span>
                <span className="text-sm font-bold text-danger">{statsAvancees.critiquesAvecProfil}</span>
              </div>
              <div className="flex items-center justify-between mt-1">
                <span className="text-sm">Haute priorité</span>
                <span className="text-sm font-bold text-warning">{statsAvancees.urgentes}</span>
              </div>
              <p className="text-xs text-muted-foreground mt-2">
                Basé sur score risque aérodrome + tendance + C4
              </p>
          </Card>
        </div>
      )}

      {/* Barre d'outils */}
      <Card className="border-brand/20 bg-brand-soft/30" icon={<Filter className="w-4 h-4 text-brand" />} title="Filtres & recherche">
        <div className="flex flex-col lg:flex-row gap-4 items-start lg:items-center justify-between">
          <div className="flex-1 w-full lg:w-auto">
            <div className="search-box">
              <Search />
              <input aria-label="Rechercher par référence, libellé, réglementation..."
                type="text"
                placeholder="Rechercher par référence, libellé, réglementation..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <select
              aria-label="Filtrer par aérodrome"
              value={filters.aerodrome}
              onChange={(e) => setFilters({...filters, aerodrome: e.target.value})}
              className={`h-10 px-3 pr-8 rounded-xl border border-border appearance-none ${focusClass}`}
              style={selectStyle}
            >
              <option value="tous">Tous les aérodromes</option>
              {aerodromes.map(a => (
                <option key={a.id} value={a.id}>{a.code_oaci} - {a.nom}</option>
              ))}
            </select>

            <select
              aria-label="Filtrer par niveau de risque"
              value={filters.niveau}
              onChange={(e) => setFilters({...filters, niveau: e.target.value})}
              className={`h-10 px-3 pr-8 rounded-xl border border-border appearance-none ${focusClass}`}
              style={selectStyle}
            >
              <option value="tous">Tous niveaux</option>
              <option value="critique">Critique</option>
              <option value="eleve">Élevé</option>
              <option value="moyen">Moyen</option>
              <option value="faible">Faible</option>
            </select>

            <select
              aria-label="Filtrer par statut"
              value={filters.statut}
              onChange={(e) => {
                const valeur = e.target.value
                setFilters({ ...filters, statut: valeur })
                if (valeur === 'cloture') setVisibilityFilter('termines')
                else if (valeur === 'en_retard') setVisibilityFilter('retards')
                else if (valeur !== 'tous') setVisibilityFilter('tous')
              }}
              className={`h-10 px-3 pr-8 rounded-xl border border-border appearance-none ${focusClass}`}
              style={selectStyle}
            >
              <option value="tous">Tous statuts</option>
              <option value="ouvert">Ouvert</option>
              <option value="pac_attendu">PAC attendu</option>
              <option value="pac_soumis">PAC soumis</option>
              <option value="pac_accepte">PAC accepté</option>
              <option value="preuves_soumises">Preuves soumises</option>
              <option value="en_attente_validation_chef">Attente validation chef</option>
              <option value="cloture">Clôturé</option>
              <option value="en_retard">En retard</option>
            </select>

            <select
              aria-label="Filtrer par urgence"
              value={filters.urgence}
              onChange={(e) => setFilters({...filters, urgence: e.target.value})}
              className={`h-10 px-3 pr-8 rounded-xl border border-border appearance-none ${focusClass}`}
              style={selectStyle}
            >
              <option value="tous">Toutes urgences</option>
              <option value="critique">Critique (dynamique)</option>
              <option value="haute">Haute priorité</option>
            </select>

            <button
              onClick={() => setFilters({...filters, prioritaire: !filters.prioritaire})}
              className={`btn btn-sm px-3 py-1 ${filters.prioritaire ? 'btn-primary' : 'btn-secondary'} h-10 px-3 gap-1`}
            >
              <Target className="w-4 h-4" />
              {filters.prioritaire ? 'Priorité ON' : 'Tous écarts'}
            </button>

            <button aria-label="Télécharger" className="btn btn-sm px-3 py-1 btn-secondary h-10 px-3">
              <Download className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Filtre de visibilité partagé + filtres rapides */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-brand/10 pt-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-foreground/70">Afficher :</span>
            <ActivityFilter
              value={visibilityFilter}
              onChange={(valeur) => {
                setVisibilityFilter(valeur)
                setFilters(prev => ({ ...prev, statut: 'tous' }))
              }}
              options={[
                { id: 'actifs', label: 'Actifs', count: compteursVisibilite.actifs },
                { id: 'retards', label: 'En retard', count: compteursVisibilite.retards },
                { id: 'termines', label: 'Terminés', count: compteursVisibilite.termines },
                { id: 'tous', label: 'Tous', count: compteursVisibilite.tous },
              ]}
            />
          </div>
          <div className="filter-chips flex flex-wrap gap-2">
            <button
              className={`filter-chip ${filters.niveau === 'critique' ? 'active' : ''}`}
              onClick={() => setFilters({...filters, niveau: 'critique'})}
            >
              <Flame className="w-3 h-3 mr-1" />
              Critiques ({stats.critiques})
            </button>
            <button
              className={`filter-chip ${filters.statut === 'pac_attendu' ? 'active' : ''}`}
              onClick={() => { setVisibilityFilter('tous'); setFilters({...filters, statut: 'pac_attendu'}) }}
            >
              <Mail className="w-3 h-3 mr-1" />
              PAC attendus
            </button>
            <button
              className="filter-chip"
              onClick={() => setFilters({...filters, urgence: 'critique'})}
            >
              <AlertTriangle className="w-3 h-3 mr-1" />
              Priorité dynamique
            </button>
          </div>
        </div>
        <p className="mt-2 text-[11px] text-muted-foreground">
          « Actifs » inclut les retards (triés en premier) ; « Terminés » affiche les écarts clôturés avec explication IA et accès au registre.
        </p>
      </Card>

      {/* Compteur de résultats après filtres */}
      <p className="text-xs text-muted-foreground -mt-1 mb-1">
        {sortedEcarts.length} écart(s) affiché(s){sortedEcarts.length !== ecarts.length ? ` sur ${ecarts.length} (filtres actifs)` : ''}
      </p>

      {/* Brouillons non transmis : locaux à ce navigateur, perdus si vidé — transmettre vite. */}
      {(() => {
        const brouillons = Object.keys(evalDrafts).filter(id =>
          sortedEcarts.some((e: any) => e.id === id && e.statut === 'pac_soumis'))
        if (brouillons.length === 0) return null
        return (
          <div className="mb-3 flex items-start gap-2 rounded-xl border border-warning/40 bg-warning/10 p-3">
            <AlertTriangle className="w-4 h-4 text-warning flex-shrink-0 mt-0.5" />
            <p className="text-xs text-foreground">
              <strong>{brouillons.length} évaluation(s) en brouillon local</strong> — visibles uniquement sur cet appareil. Transmettez-les
              (bouton « Transmettre ce lot » dans l'accordéon concerné) sinon elles seront perdues en cas de vidage du navigateur.
            </p>
          </div>
        )
      })()}

      {/* Onglets */}
      <div className="tabs">
        <button className={`tab ${activeTab === 'surveillances' ? 'active' : ''}`} onClick={() => setActiveTab('surveillances')}>
          <Eye className="w-4 h-4 mr-2" />
          Surveillances
          {statsAvancees.critiquesAvecProfil > 0 && (
            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-danger-soft text-danger border border-danger/20 ml-2">{statsAvancees.critiquesAvecProfil}</span>
          )}
        </button>
        <button className={`tab ${activeTab === 'evenements' ? 'active' : ''}`} onClick={() => setActiveTab('evenements')}>
          <AlertTriangle className="w-4 h-4 mr-2" />
          Événements
        </button>
        <button className={`tab ${activeTab === 'urgences' ? 'active' : ''}`} onClick={() => setActiveTab('urgences')}>
          <Flame className="w-4 h-4 mr-2" />
          Urgences
          {statsAvancees.critiquesAvecProfil > 0 && (
            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-danger-soft text-danger border border-danger/20 animate-pulse ml-2">{statsAvancees.critiquesAvecProfil}</span>
          )}
        </button>
        {processusActifs.length > 0 && (
          <button className={`tab ${activeTab === 'processus' ? 'active' : ''}`} onClick={() => setActiveTab('processus')}>
            <Shield className="w-4 h-4 mr-2" />
            Certification / Homologation
            <span className="ml-1.5 inline-flex items-center justify-center w-5 h-5 rounded-full text-[11px] font-bold bg-brand text-brand-foreground">{processusActifs.length}</span>
          </button>
        )}
        <button
          className="tab text-muted-foreground hover:text-brand transition-colors"
          onClick={() => setActiveModule('registres')}
          title="Les archives sont consultables dans le module Registres"
        >
          <Archive className="w-4 h-4 mr-2" />
          Archives → Registres
        </button>
      </div>

      <div className="tab-content">
        {activeTab === 'surveillances' && (<>
          <AccordionGroup spacing="sm">
            {Object.entries(ecartsParSurveillance)
              // Urgences d'abord : retards, critiques, puis moins avancés.
              .sort(([, a], [, b]) => {
                const retard = (g: { ecarts: any[] }) => g.ecarts.filter(e => e.statut === 'en_retard').length
                const critiques = (g: { ecarts: any[] }) => g.ecarts.filter(e => e.prioriteDynamique === 'critique').length
                const closRatio = (g: { ecarts: any[] }) => {
                  const clos = g.ecarts.filter(e => e.statut === 'cloture').length
                  return g.ecarts.length > 0 ? clos / g.ecarts.length : 1
                }
                return (retard(b) - retard(a)) || (critiques(b) - critiques(a)) || (closRatio(a) - closRatio(b))
              })
              .map(([survId, { surveillance, ecarts }]) => {
              const aerodrome = aerodromes.find(a => a.id === surveillance.aerodrome_id)
              const totalEcarts = ecarts.length
              const clos = ecarts.filter(e => e.statut === 'cloture').length
              const progression = totalEcarts > 0 ? (clos / totalEcarts) * 100 : 0
              const enRetard = ecarts.filter(e => e.statut === 'en_retard').length
              const critiques = ecarts.filter(e => e.prioriteDynamique === 'critique').length
              const peutRediger = canEditSurveillanceContent(surveillance.chef_id, surveillance.equipe_ids || [], user?.id)

              return (
                <AccordionSection
                  key={survId}
                  icon={<FileText className="w-4 h-4 text-white" />}
                  title={<><span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-gray-100 text-gray-600 border border-gray-200 mr-2">{getTypeSurveillanceLabel(surveillance.type_surveillance || surveillance.type)}</span>{aerodrome?.code_oaci} - {aerodrome?.nom}</>}
                  subtitle={formatDateCourte(surveillance.date_debut)}
                  badges={
                    <>
                      {enRetard > 0 && <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-danger-soft text-danger border border-danger/20">{enRetard} en retard</span>}
                      {critiques > 0 && <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-danger-soft text-danger border border-danger/20">{critiques} critique(s)</span>}
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-gray-100 text-gray-600 border border-gray-200">{totalEcarts} écart{totalEcarts > 1 ? 's' : ''}</span>
                      <span className="text-sm text-muted-foreground">{clos}/{totalEcarts} clos</span>
                    </>
                  }
                  actions={
                    peutRediger ? (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        handleIaGenerateEcart(survId)
                      }}
                      disabled={isIaGenerating}
                      className="action-button text-brand"
                      title="AERORISQ - Générer les écarts"
                    >
                      {isIaGenerating ? <Loader2 className="w-4 h-4 animate-spin" /> : <AerorisqMark className="w-4 h-4" />}
                    </button>
                    ) : undefined
                  }
                >
                  {/* Stats rattachées à CETTE surveillance / CET aérodrome uniquement */}
                  <StatsAccordeon ecarts={ecarts} evalDrafts={evalDrafts} onEvaluer={ouvrirEvaluationEcart} onTransmettre={transmettreLot} isSubmitting={isSubmittingEvalBulk} />
                  {/* Regroupement par domaine réglementaire */}
                  {grouperParDomaine(ecarts).map((groupe: DomaineItems<any>) => {
                    const ecartsAEvaluer = groupe.items.filter((e: any) => e.statut === 'pac_soumis')
                    const draftComplet = ecartsAEvaluer.filter((e: any) => {
                      const d = evalDrafts[e.id]; return d && d.notes && Object.values(d.notes).every((v: any) => v > 0) && d.decision
                    })
                    const cleGroupe = `${survId}:${groupe.domaine}`
                    const limite = limitesGroupes[cleGroupe] ?? LIMITE_GROUPE_DEFAUT
                    const visibles = groupe.items.slice(0, limite)
                    const masques = groupe.items.length - visibles.length
                    return (
                    <div key={groupe.domaine} className="space-y-3">
                      <div className="flex items-center gap-2 px-3 py-1.5 bg-muted/20 rounded-lg border border-border/50">
                        <span className="inline-flex items-center justify-center w-8 h-6 rounded-md text-[11px] font-bold bg-brand text-brand-foreground tracking-wide">{groupe.domaine}</span>
                        <span className="text-sm font-medium text-foreground">{groupe.domaineLabel}</span>
                        <span className="badge outline text-[11px]">{groupe.items.length} écart{groupe.items.length > 1 ? 's' : ''}</span>
                        {ecartsAEvaluer.length > 0 && (
                          <span className={`badge text-[11px] ${draftComplet.length === ecartsAEvaluer.length ? 'success' : 'warning'}`}>
                            {draftComplet.length}/{ecartsAEvaluer.length} évalué{draftComplet.length > 1 ? 's' : ''}
                          </span>
                        )}
                      </div>
                      {visibles.map((ecart: any) => {
                      const evalAutorise = peutEvaluerEcart(ecart)
                      return (
                        <div key={ecart.id} className="space-y-1">
                          <EcartCard
                            ecart={ecart}
                            aerodrome={aerodrome}
                            hideDomaine={true}
                            prioriteDynamique={ecart.prioriteDynamique}
                            raisonPriorite={ecart.raisonPriorite}
                            onViewDetails={() => { setSelectedEcart(ecart.id); setShowHistoriqueModal(true) }}
                            onEvaluate={() => { setSelectedEcart(ecart.id); if (ecart.statut === 'preuves_soumises') setShowPreuvesEvaluationModal(true); else setShowEvaluationModal(true) }}
                            onSubmitPAC={() => { setSelectedEcart(ecart.id); setShowSoumissionModal(true) }}
                            onIaEvaluate={evalAutorise ? (pacData) => handleIaEvaluatePAC(ecart.id, pacData) : undefined}
                            canEvaluate={evalAutorise}
                            userRole={userRole}
                            userId={user?.id || ''}
                            evalDraft={evalDrafts[ecart.id] || null}
                          />
                          {rendreActionsTermineEcart(ecart)}
                        </div>
                      )
                    })}
                    {masques > 0 && (
                      <button
                        type="button"
                        onClick={() => setLimitesGroupes(prev => ({ ...prev, [cleGroupe]: (prev[cleGroupe] ?? LIMITE_GROUPE_DEFAUT) + 20 }))}
                        className="btn btn-sm btn-secondary w-full"
                      >
                        Afficher plus ({masques} restant{masques > 1 ? 's' : ''})
                      </button>
                    )}
                    </div>
                    )
                  })}
                </AccordionSection>
              )
            })}
          </AccordionGroup>
        </> )}

        {activeTab === 'evenements' && (<>
          <AccordionGroup spacing="sm">
            {Object.entries(ecartsParEvenement).map(([evId, { evenement, ecarts }]) => {
              const aerodrome = aerodromes.find(a => a.id === evenement.aerodrome_id)
              const totalEcarts = ecarts.length
              const clos = ecarts.filter(e => e.statut === 'cloture').length
              const critiques = ecarts.filter(e => e.prioriteDynamique === 'critique').length

              return (
                <AccordionSection
                  key={evId}
                  icon={<AlertTriangle className="w-4 h-4 text-white" />}
                  title={<><span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border mr-2 ${evenement.gravite === 'critique' ? 'bg-danger-soft text-danger border-danger/20' : 'bg-warning-soft text-warning border-warning/20'}`}>{evenement.type}</span>{aerodrome?.code_oaci}</>}
                  subtitle={formatDateCourte(evenement.date)}
                  badges={
                    <>
                      {critiques > 0 && <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-danger-soft text-danger border border-danger/20">{critiques} critique(s)</span>}
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-gray-100 text-gray-600 border border-gray-200">{totalEcarts} écart{totalEcarts > 1 ? 's' : ''}</span>
                      <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border ${clos === totalEcarts ? 'bg-success-soft text-success border-success/20' : 'bg-gray-100 text-gray-600 border-gray-200'}`}>{clos}/{totalEcarts} clos</span>
                    </>
                  }
                >
                  {/* Stats rattachées à CET événement / CET aérodrome uniquement */}
                  <StatsAccordeon ecarts={ecarts} evalDrafts={evalDrafts} onEvaluer={ouvrirEvaluationEcart} onTransmettre={transmettreLot} isSubmitting={isSubmittingEvalBulk} />
                  {grouperParDomaine(ecarts).map((groupe: DomaineItems<any>) => {
                    const ecartsAEvaluer = groupe.items.filter((e: any) => e.statut === 'pac_soumis')
                    const draftComplet = ecartsAEvaluer.filter((e: any) => {
                      const d = evalDrafts[e.id]; return d && d.notes && Object.values(d.notes).every((v: any) => v > 0) && d.decision
                    })
                    return (
                    <div key={groupe.domaine} className="space-y-3">
                      <div className="flex items-center gap-2 px-3 py-1.5 bg-muted/20 rounded-lg border border-border/50">
                        <span className="inline-flex items-center justify-center w-8 h-6 rounded-md text-[11px] font-bold bg-brand text-brand-foreground tracking-wide">{groupe.domaine}</span>
                        <span className="text-sm font-medium text-foreground">{groupe.domaineLabel}</span>
                        <span className="badge outline text-[11px]">{groupe.items.length} écart{groupe.items.length > 1 ? 's' : ''}</span>
                        {ecartsAEvaluer.length > 0 && (
                          <span className={`badge text-[11px] ${draftComplet.length === ecartsAEvaluer.length ? 'success' : 'warning'}`}>
                            {draftComplet.length}/{ecartsAEvaluer.length} évalué{draftComplet.length > 1 ? 's' : ''}
                          </span>
                        )}
                      </div>
                      {groupe.items.map((ecart: any) => {
                      const evalAutorise = peutEvaluerEcart(ecart)
                      return (
                        <div key={ecart.id} className="space-y-1">
                          <EcartCard
                            ecart={ecart}
                            aerodrome={aerodrome}
                            hideDomaine={true}
                            prioriteDynamique={ecart.prioriteDynamique}
                            raisonPriorite={ecart.raisonPriorite}
                            onViewDetails={() => { setSelectedEcart(ecart.id); setShowHistoriqueModal(true) }}
                            onEvaluate={() => { setSelectedEcart(ecart.id); if (ecart.statut === 'preuves_soumises') setShowPreuvesEvaluationModal(true); else setShowEvaluationModal(true) }}
                            onSubmitPAC={() => { setSelectedEcart(ecart.id); setShowSoumissionModal(true) }}
                            onIaEvaluate={evalAutorise ? (pacData) => handleIaEvaluatePAC(ecart.id, pacData) : undefined}
                            canEvaluate={evalAutorise}
                            userRole={userRole}
                            userId={user?.id || ''}
                            evalDraft={evalDrafts[ecart.id] || null}
                          />
                          {rendreActionsTermineEcart(ecart)}
                        </div>
                      )
                    })}
                    </div>
                    )
                  })}
                </AccordionSection>
              )
            })}
          </AccordionGroup>
        </> )}

        {activeTab === 'urgences' && (
          <div className="animate-fade-in space-y-4">
            {/* Triage : rangé par aérodrome (critiques + retards d'abord) pour traiter par lots.
                L'onglet est conservé : avec des dizaines de PAC/preuves, c'est la seule vue
                qui remonte tout ce qui brûle, quel que soit l'onglet d'origine. */}
            {(() => {
              const urgents = sortedEcarts.filter(e => e.prioriteDynamique === 'critique' || e.statut === 'en_retard' || e.prioriteDynamique === 'haute')
              if (urgents.length === 0) {
                return (
                  <Card className="text-center">
                      <CheckCircle2 className="w-10 h-10 text-success mx-auto mb-3" />
                      <p className="text-muted-foreground">Aucun écart urgent ou critique</p>
                      <p className="text-xs text-muted-foreground mt-1">Tous les écarts sont sous contrôle</p>
                  </Card>
                )
              }
              const parAero = new Map<string, { aerodrome: any; ecarts: any[] }>()
              urgents.forEach(e => {
                const aero = aerodromes.find(a => a.id === e.aerodrome_id)
                if (!aero) return
                if (!parAero.has(aero.id)) parAero.set(aero.id, { aerodrome: aero, ecarts: [] })
                parAero.get(aero.id)!.ecarts.push(e)
              })
              const groupes = Array.from(parAero.values()).sort((a, b) => {
                const score = (g: { ecarts: any[] }) =>
                  g.ecarts.filter(e => e.prioriteDynamique === 'critique').length * 100 +
                  g.ecarts.filter(e => e.statut === 'en_retard').length * 10 +
                  g.ecarts.length
                return score(b) - score(a)
              })
              return (
                <AccordionGroup spacing="sm">
                  {groupes.map(({ aerodrome, ecarts: urgAero }) => {
                    const critiques = urgAero.filter(e => e.prioriteDynamique === 'critique').length
                    const retards = urgAero.filter(e => e.statut === 'en_retard').length
                    const nbSurv = new Set(urgAero.map(e => e.surveillance_id).filter(Boolean)).size
                    const nbEvt = new Set(urgAero.map(e => e.evenement_id).filter(Boolean)).size
                    const sources: string[] = []
                    if (nbSurv > 0) sources.push(`${nbSurv} surveillance${nbSurv > 1 ? 's' : ''}`)
                    if (nbEvt > 0) sources.push(`${nbEvt} événement${nbEvt > 1 ? 's' : ''}`)
                    if (urgAero.some(e => surveillanceIdsProcessus.has(e.surveillance_id))) sources.push('certif/homologation')
                    const tries = [...urgAero].sort((a, b) => {
                      const order = { critique: 3, haute: 2, normale: 1, basse: 0 } as Record<string, number>
                      const retardFirst = (b.statut === 'en_retard' ? 1 : 0) - (a.statut === 'en_retard' ? 1 : 0)
                      return retardFirst || ((order[b.prioriteDynamique] || 0) - (order[a.prioriteDynamique] || 0))
                    })
                    return (
                      <AccordionSection
                        key={aerodrome.id}
                        icon={<Flame className="w-4 h-4 text-white" />}
                        title={<><span className="code-oaci-badge mr-2">{aerodrome.code_oaci}</span>{aerodrome.nom}</>}
                        subtitle={sources.length > 0 ? sources.join(' • ') : undefined}
                        badges={
                          <>
                            {critiques > 0 && <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-danger-soft text-danger border border-danger/20">{critiques} critique(s)</span>}
                            {retards > 0 && <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-danger-soft text-danger border border-danger/20">{retards} en retard</span>}
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-gray-100 text-gray-600 border border-gray-200">{urgAero.length} urgent{urgAero.length > 1 ? 's' : ''}</span>
                          </>
                        }
                      >
                        <StatsAccordeon ecarts={urgAero} evalDrafts={evalDrafts} onEvaluer={ouvrirEvaluationEcart} onTransmettre={transmettreLot} isSubmitting={isSubmittingEvalBulk} />
                        <div className="space-y-3">
                          {tries.map(ecart => {
                            const evalAutorise = peutEvaluerEcart(ecart)
                            const lieProcessus = !!ecart.surveillance_id && surveillanceIdsProcessus.has(ecart.surveillance_id)
                            return (
                              <div key={ecart.id} className="space-y-1">
                                <EcartCard
                                  ecart={ecart}
                                  aerodrome={aerodrome}
                                  prioriteDynamique={ecart.prioriteDynamique}
                                  raisonPriorite={`${lieProcessus ? 'Certif/Homologation • ' : ecart.surveillance_id ? 'Surveillance • ' : ecart.evenement_id ? 'Événement • ' : ''}${ecart.raisonPriorite || ''}`}
                                  onViewDetails={() => { setSelectedEcart(ecart.id); setShowHistoriqueModal(true) }}
                                  onEvaluate={() => { setSelectedEcart(ecart.id); if (ecart.statut === 'preuves_soumises') setShowPreuvesEvaluationModal(true); else setShowEvaluationModal(true) }}
                                  onSubmitPAC={() => { setSelectedEcart(ecart.id); setShowSoumissionModal(true) }}
                                  onIaEvaluate={evalAutorise ? (pacData) => handleIaEvaluatePAC(ecart.id, pacData) : undefined}
                                  onValidationChef={estChefDeSurveillance(ecart) ? () => { setSelectedEcart(ecart.id); setShowValidationChefModal(true) } : undefined}
                                  canEvaluate={evalAutorise}
                                  canValiderChef={estChefDeSurveillance(ecart)}
                                  userRole={userRole}
                                  userId={user?.id || ''}
                                  urgent
                                />
                                {rendreActionsTermineEcart(ecart)}
                              </div>
                            )
                          })}
                        </div>
                      </AccordionSection>
                    )
                  })}
                </AccordionGroup>
              )
            })()}
          </div>
        )}

        {activeTab === 'processus' && (<>
          <AccordionGroup spacing="sm">
            {(() => {
              const processusParAerodrome = new Map<string, { aerodrome: any; processus: typeof processusActifs; ecarts: any[] }>()
              processusActifs.forEach(pr => {
                const aero = aerodromes.find(a => a.id === pr.aerodrome_id)
                if (!aero) return
                if (!processusParAerodrome.has(pr.aerodrome_id)) {
                  processusParAerodrome.set(pr.aerodrome_id, { aerodrome: aero, processus: [], ecarts: [] })
                }
                const group = processusParAerodrome.get(pr.aerodrome_id)!
                group.processus.push(pr)
                if (pr.surveillance_id) {
                  // Respecte les filtres actifs (recherche, niveau, statut…) via sortedEcarts
                  const ecartsPr = sortedEcarts.filter(e => e.surveillance_id === pr.surveillance_id)
                  group.ecarts.push(...ecartsPr)
                }
              })
              return Array.from(processusParAerodrome.values()).map(({ aerodrome, processus, ecarts: aeroEcarts }) => {
                const total = aeroEcarts.length
                const clos = aeroEcarts.filter(e => e.statut === 'cloture').length
                return (
                  <AccordionSection
                    key={aerodrome.id}
                    icon={<Shield className="w-4 h-4 text-white" />}
                    title={<><span className="code-oaci-badge mr-2">{aerodrome.code_oaci}</span>{aerodrome.nom}</>}
                    badges={
                      <>
                        {processus.map(pr => (
                          <span key={pr.processus_id} className={`badge ${pr.processus_type === 'certification' ? 'primary' : 'info'} text-[11px] mr-1`}>
                            {pr.processus_type === 'certification' ? 'Certification' : 'Homologation'} · {pr.phase_label}
                          </span>
                        ))}
                        <span className="badge outline">{total} écart{total > 1 ? 's' : ''}</span>
                        <span className="text-sm text-muted-foreground">{clos}/{total} clos</span>
                      </>
                    }
                    actions={
                      <button className="action-button text-[11px] text-brand hover:underline" onClick={() => setActiveModule(processus[0].processus_type)}>
                        Voir le processus →
                      </button>
                    }
                  >
                    {/* Stats rattachées à CET aérodrome-processus uniquement (ex : GOTT) */}
                    <StatsAccordeon ecarts={aeroEcarts} evalDrafts={evalDrafts} onEvaluer={ouvrirEvaluationEcart} onTransmettre={transmettreLot} isSubmitting={isSubmittingEvalBulk} />
                    {grouperParDomaine(aeroEcarts).map((groupe: DomaineItems<any>) => {
                      const ecartsAEvaluer = groupe.items.filter((e: any) => e.statut === 'pac_soumis')
                      const draftComplet = ecartsAEvaluer.filter((e: any) => {
                        const d = evalDrafts[e.id]; return d && d.notes && Object.values(d.notes).every((v: any) => v > 0) && d.decision
                      })
                      return (
                      <div key={groupe.domaine} className="space-y-3">
                        <div className="flex items-center gap-2 px-3 py-1.5 bg-muted/20 rounded-lg border border-border/50">
                          <span className="inline-flex items-center justify-center w-8 h-6 rounded-md text-[11px] font-bold bg-brand text-brand-foreground tracking-wide">{groupe.domaine}</span>
                          <span className="text-sm font-medium text-foreground">{groupe.domaineLabel}</span>
                          <span className="badge outline text-[11px]">{groupe.items.length} écart{groupe.items.length > 1 ? 's' : ''}</span>
                          {ecartsAEvaluer.length > 0 && (
                            <span className={`badge text-[11px] ${draftComplet.length === ecartsAEvaluer.length ? 'success' : 'warning'}`}>
                              {draftComplet.length}/{ecartsAEvaluer.length} évalué{draftComplet.length > 1 ? 's' : ''}
                            </span>
                          )}
                        </div>
{groupe.items.map((ecart: any) => {
                        const evalAutorise = peutEvaluerEcart(ecart)
                        return (
                          <div key={ecart.id} className="space-y-1">
                            <EcartCard
                              ecart={ecart}
                              aerodrome={aerodrome}
                              hideDomaine={true}
                              prioriteDynamique={ecart.prioriteDynamique}
                              raisonPriorite={ecart.raisonPriorite}
                              onViewDetails={() => { setSelectedEcart(ecart.id); setShowHistoriqueModal(true) }}
                              onEvaluate={() => { setSelectedEcart(ecart.id); if (ecart.statut === 'preuves_soumises') setShowPreuvesEvaluationModal(true); else setShowEvaluationModal(true) }}
                              onSubmitPAC={() => { setSelectedEcart(ecart.id); setShowSoumissionModal(true) }}
                              onIaEvaluate={evalAutorise ? (pacData) => handleIaEvaluatePAC(ecart.id, pacData) : undefined}
                              onValidationChef={estChefDeSurveillance(ecart) ? () => { setSelectedEcart(ecart.id); setShowValidationChefModal(true) } : undefined}
                              canEvaluate={evalAutorise}
                              canValiderChef={estChefDeSurveillance(ecart)}
                              userRole={userRole}
                              userId={user?.id || ''}
                              evalDraft={evalDrafts[ecart.id] || null}
                            />
                            {rendreActionsTermineEcart(ecart)}
                          </div>
                      )
                    })}
                    </div>
                    )
                  })}
                    {aeroEcarts.length === 0 && (
                      <Card className="text-center">
                        <CheckCircle2 className="w-10 h-10 text-success mx-auto mb-3" />
                        <p className="text-muted-foreground">Tous les écarts de ce processus sont clôturés</p>
                      </Card>
                    )}
                  </AccordionSection>
                )
              })
            })()}
          </AccordionGroup>
        </> )}

      </div>

      {/* Modal IA pour suggestion */}
      {showIaModal && iaSuggestion && (() => {
        const sug = iaSuggestion as any;
        return (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" onClick={() => setShowIaModal(false)}>
          <div className="bg-background rounded-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h2 className="modal-title flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-brand" />
                Suggestion IA
              </h2>
              <button className="modal-close" onClick={() => setShowIaModal(false)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="modal-body p-5 space-y-4">
              {sug.libelle && (
                <div className="form-field">
                  <label className="filter-label">Libellé suggéré</label>
                  <p className="p-2 bg-gray-50 rounded text-sm">{sug.libelle}</p>
                </div>
              )}
              {sug.ref_reglementaire && (
                <div className="form-field">
                  <label className="filter-label">Référence réglementaire</label>
                  <p className="p-2 bg-gray-50 rounded text-sm">{sug.ref_reglementaire}</p>
                </div>
              )}
              {sug.niveau_risque && (
                <div className="form-field">
                  <label className="filter-label">{sug.domaine === 'SGS' ? 'Maturité SGS suggérée' : 'Niveau de risque suggéré'}</label>
                  <EcartNiveauBadge ecart={{ ...sug, domaine: sug.domaine }} />
                </div>
              )}
              {sug.delai_pac_propose && (
                <div className="form-field">
                  <label className="filter-label">Délai PAC proposé</label>
                  <p className="text-sm">{sug.delai_pac_propose} jours</p>
                </div>
              )}
              {sug.note_globale !== undefined && (
                <div className="form-field">
                  <label className="filter-label">Note suggérée</label>
                  <p className="text-2xl font-bold">{sug.note_globale}/100</p>
                  <div className="progress h-2 mt-1">
                    <div className="progress-bar" style={{ width: `${sug.note_globale}%` }} />
                  </div>
                </div>
              )}
              {sug.decision && (
                <div className="form-field">
                  <label className="filter-label">Décision suggérée</label>
                  <span className={`badge ${sug.decision === 'accepte' ? 'success' : 'danger'}`}>
                    {sug.decision === 'accepte' ? 'Accepter' : 'Refuser'}
                  </span>
                </div>
              )}
              {sug.commentaire && (
                <div className="form-field">
                  <label className="filter-label">Commentaire AERORISQ</label>
                  <p className="p-2 bg-gray-50 rounded text-sm">{sug.commentaire}</p>
                </div>
              )}
              {sug.ameliorations_suggestions && sug.ameliorations_suggestions.length > 0 && (
                <div className="form-field">
                  <label className="filter-label">Suggestions d'amélioration</label>
                  <ul className="list-disc pl-5 space-y-1">
                    {sug.ameliorations_suggestions.map((s: string, i: number) => (
                      <li key={i} className="text-sm">{s}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
            <div className="modal-footer gap-2">
              <button className="btn btn-secondary" onClick={() => setShowIaModal(false)}>Fermer</button>
              <button className="btn btn-primary" onClick={() => {
                if (sug.libelle) {
                  addNotification({
                    user_id: user?.id || '',
                    type: 'success',
                    title: 'Suggestion appliquée',
                    message: 'Le formulaire a été pré-rempli avec la suggestion AERORISQ',
                    canal: 'in_app'
                  })
                }
                setShowIaModal(false)
              }}>Appliquer la suggestion</button>
            </div>
          </div>
        </div>
        );
      })()}

      {/* Modals */}
      {selectedEcart && (
        <>
          <EvaluationPACModal
            isOpen={showEvaluationModal}
            onClose={() => { setShowEvaluationModal(false); setSelectedEcart(null) }}
            ecartId={selectedEcart}
            userRole={userRole}
            onSaveDraft={(data) => saveEvalDraft(selectedEcart!, data)}
            initialEvaluation={evalDrafts[selectedEcart!] ? {
              notes: evalDrafts[selectedEcart!].notes,
              decision: evalDrafts[selectedEcart!].decision,
              commentaire: evalDrafts[selectedEcart!].commentaire,
              reserves: evalDrafts[selectedEcart!].reserves,
            } : undefined}
          />
          <EvaluationPreuvesModal
            isOpen={showPreuvesEvaluationModal}
            onClose={() => { setShowPreuvesEvaluationModal(false); setSelectedEcart(null) }}
            ecartId={selectedEcart}
            userRole={userRole}
          />
          <HistoriqueEcartModal
            isOpen={showHistoriqueModal}
            onClose={() => { setShowHistoriqueModal(false); setSelectedEcart(null) }}
            ecartId={selectedEcart}
            userRole={userRole}
          />
          <SoumissionPACModal
            isOpen={showSoumissionModal}
            onClose={() => { setShowSoumissionModal(false); setSelectedEcart(null) }}
            ecartId={selectedEcart}
          />
          <ValidationChefModal
            isOpen={showValidationChefModal}
            onClose={() => { setShowValidationChefModal(false); setSelectedEcart(null) }}
            ecartId={selectedEcart}
          />
        </>
      )}

      {/* Modal confirmation transmission groupée évaluations */}
      {showEvalTransmissionModal && pendingEvalGroup && typeof window !== 'undefined' && createPortal(
        <div className="fixed inset-0 z-[10002] flex items-center justify-center p-4 bg-black/50">
          <div className="bg-background rounded-2xl max-w-md w-full border-t-4 border-t-brand">
            <div className="modal-header">
              <div className="modal-title flex items-center gap-2"><Send className="w-5 h-5 text-brand" />Transmettre les évaluations</div>
              <button className="modal-close" disabled={isSubmittingEvalBulk} onClick={() => { setShowEvalTransmissionModal(false); setPendingEvalGroup(null); }}><X className="w-4 h-4" /></button>
            </div>
            <div className="modal-body p-5 space-y-4">
              {!bulkProgress && (
                <>
                  <div className="flex items-center gap-3 p-3 rounded-lg bg-warning/5 border border-warning/30">
                    <AlertTriangle className="w-5 h-5 text-warning shrink-0" />
                    <p className="text-sm text-muted-foreground">
                      Vous êtes sur le point de transmettre {pendingEvalGroup.ecarts.length} évaluation(s). Cette action est irréversible.
                    </p>
                  </div>
                  <p className="text-xs text-muted-foreground">Les exploitants seront notifiés des résultats de l'évaluation de leurs PAC.</p>
                </>
              )}
              {bulkProgress && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-sm">
                    <span className="font-medium text-foreground">
                      {bulkProgress.erreurs.length > 0 ? 'Transmission terminée avec erreurs' : isSubmittingEvalBulk ? 'Transmission en cours…' : 'Transmission terminée'}
                    </span>
                    <span className="text-muted-foreground">{bulkProgress.fait}/{bulkProgress.total}</span>
                  </div>
                  <div className="progress h-2">
                    <div className="progress-bar progress-fill" style={{ '--pf': bulkProgress.total > 0 ? Math.round((bulkProgress.fait / bulkProgress.total) * 100) : 0 } as React.CSSProperties} />
                  </div>
                  {isSubmittingEvalBulk && bulkProgress.refEnCours && (
                    <p className="text-xs text-muted-foreground">Traitement : <span className="font-mono">{bulkProgress.refEnCours}</span>…</p>
                  )}
                  {bulkProgress.erreurs.length > 0 && (
                    <div className="max-h-40 overflow-y-auto space-y-1 rounded-lg border border-danger/30 bg-danger/5 p-2">
                      {bulkProgress.erreurs.map((msg, i) => (
                        <p key={i} className="text-xs text-danger">{msg}</p>
                      ))}
                      <p className="text-[11px] text-muted-foreground pt-1">Les brouillons en échec sont conservés — corrigez (contrainte base ?) puis relancez.</p>
                    </div>
                  )}
                </div>
              )}
            </div>
            <div className="modal-footer gap-2">
              {bulkProgress && !isSubmittingEvalBulk ? (
                <button className="btn btn-secondary" onClick={() => { setShowEvalTransmissionModal(false); setBulkProgress(null); }}>Fermer</button>
              ) : (
                <>
                  <button className="btn btn-secondary" disabled={isSubmittingEvalBulk} onClick={() => { setShowEvalTransmissionModal(false); setPendingEvalGroup(null); }}>Annuler</button>
                  <button className="btn btn-primary" onClick={handleSubmitAllEvaluations} disabled={isSubmittingEvalBulk}>
                    {isSubmittingEvalBulk ? 'Transmission...' : `Confirmer la transmission (${pendingEvalGroup.ecarts.length})`}
                  </button>
                </>
              )}
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  )
}
