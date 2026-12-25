// components/modules/planning/PlanningNPlus1.tsx
// N+1 : génération + revue individuelle avec réajustements + consolidation style AerodromeDetail
'use client'

import { AerorisqMark } from '@/components/ui/AerorisqMark'
import {
  formatDateCourte } from '@/lib/utils';

import React,
  { useState,
  useMemo,
  useEffect,
  useRef,
  useCallback } from 'react'
import { createPortal } from 'react-dom'
import { useAppStore,
  Planning,
  ProfilRisque } from '@/lib/store'
import { canManageRole } from '@/lib/config'
import { DOMAINES_SURVEILLANCE } from '@/lib/domaines'
import { normalizePlanningType,
  getPlanningTypeLabel } from '@/lib/planning'
import { proposerEquipeSuggestion } from '@/lib/planning/suggestionsAerorisq'
import { estPlanningCloture,
  intervallesSeChevauchent } from '@/lib/planning/pertinence'
import { useSeuilsSgs } from '@/lib/sgs/useSeuilsSgs'
import { Calendar,
  CheckCircle2,
  XCircle,
  X,
  TrendingUp,
  AlertTriangle,
  Shield,
  Target,
  Edit2,
  Save,
  Users,
} from 'lucide-react'

interface Props { onClose?: () => void; userRole?: string }

// Libellés canoniques (lib/planning.ts). La normalisation gère les valeurs
// legacy (`programmee`→`periodique`) à l'affichage comme au filtre.
const TYPE_LABELS: Record<string, string> = {
  certification: 'Certification', suivi_ecarts: 'Suivi écarts',
  mise_oeuvre_pac: 'Mise en œuvre PAC', maintien: 'Maintien',
  audit_complet: 'Audit complet', periodique: 'Périodique',
}
const TYPE_ICONS: Record<string, React.ReactNode> = {
  certification: <Shield className="w-4 h-4" />, suivi_ecarts: <AlertTriangle className="w-4 h-4" />,
  mise_oeuvre_pac: <CheckCircle2 className="w-4 h-4" />, maintien: <Target className="w-4 h-4" />,
  audit_complet: <Target className="w-4 h-4" />, periodique: <Calendar className="w-4 h-4" />,
}
const SOURCE_CLS: Record<string, string> = {
  profil_risque: 'badge teal', carryover_ecart: 'badge danger',
  carryover_pac: 'badge warning', carryover_surveillance: 'badge danger',
  certification_renouvellement: 'badge success', homologation_renouvellement: 'badge success',
  suggestion_aerorisq: 'badge teal', injection: 'badge neutral',
}
const SOURCE_LABEL: Record<string, string> = {
  profil_risque: 'Profil', carryover_ecart: 'Écart', carryover_pac: 'PAC',
  carryover_surveillance: 'Report N', certification_renouvellement: 'Certificat',
  homologation_renouvellement: 'Homologation', suggestion_aerorisq: 'AERORISQ', injection: 'Manuel',
}
const PERTINENCE_BADGE: Record<string, string> = { haute: 'badge danger', moyenne: 'badge warning', faible: 'badge neutral' }
const SOURCE_LABELS_FALLBACK = 'Proposition'
const MOTIFS_REFUS = ['Déjà planifié', 'Fréquence trop élevée', 'Domaines non pertinents', 'Période inadaptée', 'Doublon avec un planning existant']
const SURVEILLANCE_TYPES = ['periodique', 'maintien', 'suivi_ecarts', 'mise_oeuvre_pac', 'audit_complet', 'certification']
const PRIORITE_BADGE: Record<string, string> = { critique: 'badge danger', haute: 'badge warning', moyenne: 'badge teal', basse: 'badge success' }
const PRIORITE_LABEL: Record<string, string> = { critique: 'Critique', haute: 'Élevée', moyenne: 'Moyen', basse: 'Faible' }

export default function PlanningNPlus1({ onClose, userRole = '' }: Props) {
  const aerodromes = useAppStore(s => s.aerodromes)
  const plannings = useAppStore(s => s.plannings)
  const surveillances = useAppStore(s => s.surveillances)
  const profilsRisque = useAppStore(s => s.profilsRisque)
  const propositionsN1 = useAppStore(s => s.propositionsN1)
  const setPropositionsN1 = useAppStore(s => s.setPropositionsN1)
  const genererPlanningN1 = useAppStore(s => s.genererPlanningN1)
  const refuserPropositionN1 = useAppStore(s => s.refuserPropositionN1)
  const consoliderPropositionsN1 = useAppStore(s => s.consoliderPropositionsN1)
  const user = useAppStore(s => s.user)
  const addNotification = useAppStore(s => s.addNotification)
  const isManager = canManageRole(userRole || user?.role || '')
  const seuilsSgs = useSeuilsSgs()

  const anneeN1 = new Date().getFullYear() + 1
  const moisActuel = new Date().getMonth() + 1 // 1-12
  const isNovemberOrLater = moisActuel >= 11
  const [generating, setGenerating] = useState(false)
  const [selectedAero, setSelectedAero] = useState('')
  const [refusModal, setRefusModal] = useState<{ id: string; motif: string } | null>(null)
  const [validatedIds, setValidatedIds] = useState<Set<string>>(new Set())
  const [consolidating, setConsolidating] = useState(false)
  const [showConsolidation, setShowConsolidation] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editForm, setEditForm] = useState<Partial<Planning> & { observations?: string }>({})
  // Gardes d'idempotence : évitent la double notification/génération lors des
  // remontages (StrictMode) et la régénération quand l'année N+1 existe déjà.
  const notifiedRef = useRef(false)
  const generatedRef = useRef(false)

  // Notification unique (un envoi par montage, même en StrictMode)
  useEffect(() => {
    if (notifiedRef.current || !user?.id) return
    notifiedRef.current = true
    addNotification({
      user_id: user.id,
      type: 'info',
      title: `Planning N+1 ${anneeN1}`,
      message: isNovemberOrLater
        ? `Le planning de surveillance pour ${anneeN1} est disponible. Les propositions sont générées automatiquement.`
        : `Le planning de surveillance pour ${anneeN1} sera disponible dès novembre ${new Date().getFullYear()}.`,
      canal: 'in_app',
    })
  }, [user?.id, anneeN1, isNovemberOrLater, addNotification])

  // Auto-génération idempotente : novembre+, jamais régénérée si des
  // propositions ou des plannings existent déjà pour l'année cible.
  // (Pas de dépendance à `generating`/`propositionsN1` : le ref fait foi,
  // sinon chaque génération relancerait l'effet en boucle.)
  useEffect(() => {
    if (!isNovemberOrLater || generatedRef.current) return
    generatedRef.current = true
    void handleGenererRef.current(false)
  }, [isNovemberOrLater, anneeN1])

  const planningsN1 = useMemo(() =>
    plannings.filter(p => !p.deleted_at && !p.est_proposition && (
      p.annee_cible === anneeN1
      || (p.date_debut && new Date(p.date_debut).getFullYear() === anneeN1)
    )),
    [plannings, anneeN1]
  )

  // Missions de l'année N encore ouvertes (surveillance non clôturée / rapport
  // non transmis) : elles comptent dans les conflits et le quota annuel.
  const missionsNOuvertes = useMemo(() =>
    plannings.filter(p => {
      if (p.deleted_at || p.est_proposition || p.statut === 'annulee') return false
      const anneeMission = p.date_debut ? new Date(p.date_debut).getFullYear() : p.annee_cible
      if (!anneeMission || anneeMission >= anneeN1) return false
      return !estPlanningCloture(p, surveillances || [])
    }),
    [plannings, surveillances, anneeN1]
  )

  const propositionsN1Annee = useMemo(
    () => propositionsN1.filter(p => p.annee_cible === anneeN1 || !p.annee_cible),
    [propositionsN1, anneeN1],
  )

  const overlap = (a: Planning, b: Planning) => a.aerodrome_id === b.aerodrome_id
    && intervallesSeChevauchent(a, b)

  const grouped = useMemo(() => {
    const map = new Map<string, { aero: any; existants: Planning[]; propositions: Planning[]; missionsN: Planning[]; profil?: ProfilRisque }>()
    for (const a of aerodromes) {
      if (!a.deleted_at) map.set(a.id, {
        aero: a, existants: [], propositions: [],
        missionsN: missionsNOuvertes.filter(p => p.aerodrome_id === a.id),
        profil: profilsRisque[a.id],
      })
    }
    for (const p of planningsN1) { const g = map.get(p.aerodrome_id); if (g) g.existants.push(p) }
    for (const p of propositionsN1Annee) {
      const g = map.get(p.aerodrome_id)
      if (g) g.propositions.push(p)
      else { const a = aerodromes.find(x => x.id === p.aerodrome_id); if (a) map.set(p.aerodrome_id, { aero: a, existants: [], propositions: [p], missionsN: [], profil: profilsRisque[a.id] }) }
    }
    return Array.from(map.values()).filter(g =>
      selectedAero === ''
        ? (g.existants.length > 0 || g.propositions.length > 0 || g.missionsN.length > 0)
        : g.aero.id === selectedAero,
    )
  }, [aerodromes, planningsN1, propositionsN1Annee, missionsNOuvertes, profilsRisque, selectedAero])

  const stats = useMemo(() => ({
    total: propositionsN1Annee.length,
    carryOver: propositionsN1Annee.filter(p => p.source?.type?.startsWith('carryover')).length,
    reportsN: propositionsN1Annee.filter(p => p.source?.type === 'carryover_surveillance').length,
    aerorisq: propositionsN1Annee.filter(p => p.source?.type === 'suggestion_aerorisq').length,
    certif: propositionsN1Annee.filter(p => p.source?.type === 'certification_renouvellement' || p.source?.type === 'homologation_renouvellement').length,
    conflits: propositionsN1Annee.filter(p => [...planningsN1, ...missionsNOuvertes].some(pe => overlap(p, pe))).length,
  }), [propositionsN1Annee, planningsN1, missionsNOuvertes])

  const enrichirAvecEquipe = useCallback((propositions: Planning[]): Planning[] => {
    const etat = useAppStore.getState()
    const cacheEquipes = new Map<string, ReturnType<typeof proposerEquipeSuggestion>>()
    return propositions.map(p => {
      if ((p.equipe_ids?.length ?? 0) > 0 && p.chef_id) return p
      const cle = `${p.aerodrome_id}|${p.priorite || 'moyenne'}|${(p.portee || []).join(',')}`
      let equipe = cacheEquipes.get(cle)
      if (!equipe) {
        equipe = proposerEquipeSuggestion({
          utilisateurs: etat.utilisateurs || [],
          inspecteurs: etat.inspecteurs || [],
          plannings: etat.plannings || [],
          formations: etat.formations || [],
          portee: p.portee || [],
          priorite: (p.priorite || 'moyenne') as Planning['priorite'],
          aerodromeId: p.aerodrome_id,
          ecarts: (etat.ecarts || []).filter(e => e.aerodrome_id === p.aerodrome_id),
        })
        cacheEquipes.set(cle, equipe)
      }
      return { ...p, equipe_ids: equipe.equipe_ids, chef_id: equipe.chef_id }
    })
  }, [])

  const handleGenerer = useCallback(async (force = true) => {
    // Gardes : pas de génération concurrente ; en auto-génération
    // (force=false), ne jamais remplacer une revue en cours ni des
    // plannings déjà consolidés.
    if (generating) return
    if (!force) {
      const st = useAppStore.getState()
      const existe = st.propositionsN1.some(p => p.annee_cible === anneeN1)
        || st.plannings.some(p => p.annee_cible === anneeN1 && !p.deleted_at)
      if (existe) return
    }
    setGenerating(true)
    setValidatedIds(new Set())
    try {
      const toutes: Planning[] = []
      for (const a of aerodromes) {
        if (a.deleted_at) continue
        if (selectedAero !== '' && a.id !== selectedAero) continue
        const props = genererPlanningN1(a.id, anneeN1, { seuilsSgs })
        if (props?.length) toutes.push(...props)
      }
      // Proposer une équipe (chef + membres) dès la génération N+1, comme
      // pour les suggestions AERORISQ : la proposition consolidée est ainsi
      // directement préparable par l'équipe de surveillance.
      const enrichies = enrichirAvecEquipe(toutes)
      setPropositionsN1(enrichies.map(p => ({ ...p, type: normalizePlanningType(p.type) as Planning['type'] })))
    } catch (e) { console.error('[N+1] Erreur:', e) } finally { setGenerating(false) }
  }, [aerodromes, selectedAero, anneeN1, genererPlanningN1, setPropositionsN1, generating, enrichirAvecEquipe, seuilsSgs])

  // Réf stable pour l'auto-génération (évite la dépendance circulaire d'effet)
  const handleGenererRef = useRef(handleGenerer)
  handleGenererRef.current = handleGenerer

  // Enrichissement unique des propositions N+1 déjà persistées (anciennes
  // versions sans équipe proposée) : évite des plannings consolidés sans équipe.
  const enrichissementFaitRef = useRef(false)
  useEffect(() => {
    if (!isNovemberOrLater || enrichissementFaitRef.current) return
    if (propositionsN1.length === 0) return
    if (!propositionsN1.some(p => !(p.equipe_ids?.length) || !p.chef_id)) {
      enrichissementFaitRef.current = true
      return
    }
    enrichissementFaitRef.current = true
    const enrichies = enrichirAvecEquipe(propositionsN1)
    const change = enrichies.some((p, i) =>
      p.chef_id !== propositionsN1[i].chef_id
      || (p.equipe_ids || []).join(',') !== (propositionsN1[i].equipe_ids || []).join(','))
    if (change) setPropositionsN1(enrichies)
  }, [isNovemberOrLater, propositionsN1, setPropositionsN1, enrichirAvecEquipe])

  const handleStartEdit = (prop: Planning) => {
    setEditingId(prop.id!)
    setEditForm({
      type: prop.type,
      date_debut: prop.date_debut?.split('T')[0] || '',
      date_fin: prop.date_fin?.split('T')[0] || '',
      portee: [...(prop.portee || [])],
      priorite: prop.priorite,
      equipe_ids: [...(prop.equipe_ids || [])],
      observations: ((prop as any).source?.raison || ''),
    })
  }

  const handleSaveEdit = (propId: string) => {
    setEditingId(null)
    setPropositionsN1(propositionsN1.map(p => p.id === propId ? {
      ...p,
      type: (editForm.type ? normalizePlanningType(editForm.type) : p.type) as Planning['type'],
      date_debut: editForm.date_debut ? new Date(editForm.date_debut).toISOString() : p.date_debut,
      date_fin: editForm.date_fin ? new Date(editForm.date_fin).toISOString() : p.date_fin,
      portee: editForm.portee || p.portee,
      priorite: editForm.priorite || p.priorite,
      equipe_ids: editForm.equipe_ids || p.equipe_ids,
      observations: editForm.observations || (p as any).observations,
    } as Planning : p))
  }

  const handleCancelEdit = () => { setEditingId(null); setEditForm({}) }

  const handleValider = (id: string) => {
    if (!isManager) return
    if (editingId === id) handleSaveEdit(id)
    setValidatedIds(prev => new Set(prev).add(id))
  }
  const handleUnvalider = (id: string) => { if (!isManager) return; setValidatedIds(prev => { const n = new Set(prev); n.delete(id); return n }) }
  const handleRefuser = (id: string) => { if (!isManager) return; setRefusModal({ id, motif: '' }) }
  const confirmRefus = () => {
    if (!isManager) return
    if (!refusModal) return
    refuserPropositionN1(refusModal.id, refusModal.motif || MOTIFS_REFUS[0])
    setValidatedIds(prev => { const n = new Set(prev); n.delete(refusModal.id); return n })
    if (editingId === refusModal.id) handleCancelEdit()
    setRefusModal(null)
  }

  const handleConsolider = async () => {
    if (!isManager) return
    setConsolidating(true)
    try {
      const ids = Array.from(validatedIds)
      await consoliderPropositionsN1(ids)
      const restantes = useAppStore.getState().propositionsN1.filter(p => ids.includes(p.id!))
      const idsRestants = new Set(restantes.map(p => p.id!))
      setValidatedIds(idsRestants)
      if (idsRestants.size === 0) {
        setShowConsolidation(false)
        addNotification({
          user_id: user?.id || '',
          type: 'success',
          title: 'Planning N+1 consolidé',
          message: `${ids.length} proposition(s) ajoutée(s) au planning officiel ${anneeN1}.`,
          canal: 'in_app',
        })
      }
    } catch (e) { console.error('[N+1] Erreur consolidation:', e) } finally { setConsolidating(false) }
  }

  const toggleDomaine = (code: string) => {
    const current = editForm.portee || []
    setEditForm(f => ({ ...f, portee: current.includes(code) ? current.filter(d => d !== code) : [...current, code] }))
  }

  const role = userRole || user?.role || ''
  const validatedProps = propositionsN1.filter(p => validatedIds.has(p.id!))

  return (
    <div className="bg-background rounded-2xl overflow-hidden shadow-2xl border border-border border-t-4 border-t-brand" data-role={role}>
      <div className="modal-header border-b border-border bg-brand-soft">
        <div className="flex items-center gap-3 flex-1">
          <div className="w-10 h-10 rounded-xl bg-brand flex items-center justify-center !text-brand-foreground"><TrendingUp className="w-5 h-5" /></div>
          <div>
            <h2 className="text-lg font-bold text-foreground">Planning N+1 — {anneeN1}</h2>
            <p className="text-sm text-muted-foreground">
              {!isNovemberOrLater
                ? `Disponible dès novembre ${new Date().getFullYear()} — génération automatique via profil, écarts, PAC et certifications`
                : propositionsN1Annee.length > 0
                  ? `${propositionsN1Annee.length} propositions · ${validatedIds.size} validée(s) · ${stats.carryOver} carry-over · ${stats.certif} renouvellement(s)`
                  : 'Génération automatique en cours...'}
            </p>
          </div>
        </div>
        {onClose && <button onClick={onClose} className="btn btn-secondary gap-2"><X className="h-4 w-4" />Fermer</button>}
      </div>

      <div className="p-6 space-y-4">
        {/* Avant novembre : accès verrouillé */}
        {!isNovemberOrLater && (
          <div className="text-center py-16">
            <div className="w-16 h-16 rounded-2xl bg-brand-soft mx-auto flex items-center justify-center mb-4">
              <Calendar className="w-8 h-8 text-brand" />
            </div>
            <h3 className="text-lg font-bold text-foreground mb-2">Planning N+1 — Disponible en novembre {new Date().getFullYear()}</h3>
            <p className="text-sm text-muted-foreground max-w-md mx-auto">
              Les propositions pour l'année {anneeN1} seront générées automatiquement à partir de novembre {new Date().getFullYear()}.
              Elles prendront en compte le profil de risque, les écarts actifs, les PAC et les certifications de chaque aérodrome.
            </p>
            <p className="text-xs text-muted-foreground mt-4">Mois actuel : {new Date().toLocaleDateString('fr-FR', { month: 'long' })} — revenez en novembre</p>
          </div>
        )}

        {isNovemberOrLater && (<>
        <div className="flex items-center gap-3 flex-wrap">
          {validatedIds.size > 0 && (
            <button onClick={() => setShowConsolidation(true)} className="btn btn-success gap-2 animate-fade-up">
              <CheckCircle2 className="w-4 h-4" />Consolider le planning N+1 ({validatedIds.size})
            </button>
          )}
          <div className="flex-1" />
          <select aria-label="Filtrer par aérodrome" value={selectedAero} onChange={e => setSelectedAero(e.target.value)} className="form-select py-2 w-64">
            <option value="">Tous les aérodromes</option>
            {aerodromes?.filter(a => !a.deleted_at).map(a => <option key={a.id} value={a.id}>{a.code_oaci} — {a.nom}</option>)}
          </select>
        </div>

        {propositionsN1Annee.length > 0 && (
          <div className="flex items-center gap-3 flex-wrap text-sm text-muted-foreground bg-brand-soft/20 p-3 rounded-lg">
            <span className="font-semibold text-foreground">{stats.total} propositions</span>
            {stats.carryOver > 0 && <span className="badge danger text-xs">{stats.carryOver} carry-over</span>}
            {stats.reportsN > 0 && <span className="badge danger text-xs">{stats.reportsN} report(s) N</span>}
            {stats.aerorisq > 0 && <span className="badge teal text-xs">{stats.aerorisq} AERORISQ</span>}
            {stats.certif > 0 && <span className="badge success text-xs">{stats.certif} renouvellement(s)</span>}
            {stats.conflits > 0 && <span className="badge warning text-xs">{stats.conflits} conflit(s) de dates</span>}
            {stats.total === 0 && <span>Aucune mission jugée suffisamment pertinente : les aérodromes restent sous vigilance.</span>}
            {validatedIds.size > 0 && <span className="badge success text-xs">{validatedIds.size} validée(s)</span>}
          </div>
        )}

        {propositionsN1Annee.length === 0 && (
          <div className="text-center py-12 text-muted-foreground">
            <Calendar className="w-12 h-12 mx-auto mb-3 opacity-30" />
            <p>Aucune proposition retenue pour {anneeN1}</p>
            <p className="text-sm mt-1 max-w-lg mx-auto">
              Le générateur n’a retenu aucune mission au-dessus du seuil de pertinence, ou toutes ont déjà été traitées.
              Les aérodromes sans mission restent suivis via leur profil de risque, leurs écarts et leurs PAC.
            </p>
          </div>
        )}

        {grouped.map(g => (
          <div key={g.aero.id} className="border border-border rounded-xl overflow-hidden">
            <div className="bg-brand-soft/30 px-4 py-2 flex items-center gap-3">
              <span className="code-oaci-badge text-sm">{g.aero.code_oaci}</span>
              <span className="font-semibold text-sm text-foreground">{g.aero.nom}</span>
              {g.profil && (
                <span className={`badge text-xs ${g.profil.score_global < 30 ? 'danger' : g.profil.score_global < 60 ? 'warning' : 'success'}`}>
                  Score {g.profil.score_global}/100
                </span>
              )}
              {g.missionsN.length > 0 && (
                <span className="badge danger text-xs" title="Missions de l'année N dont la surveillance n'est pas clôturée / rapport non transmis">
                  {g.missionsN.length} mission(s) N ouverte(s)
                </span>
              )}
              <span className="text-sm text-muted-foreground ml-auto">{g.existants.length} planning(s) · {g.propositions.length} proposition(s)</span>
              {isManager && g.propositions.some(p => !validatedIds.has(p.id!)) && (
                <button
                  type="button"
                  onClick={() => setValidatedIds(prev => {
                    const n = new Set(prev)
                    g.propositions.forEach(p => { if (p.id) n.add(p.id) })
                    return n
                  })}
                  className="btn btn-sm btn-success gap-1 text-xs"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />Valider l’aérodrome
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 divide-x divide-border">
              <div className="p-3 space-y-2">
                <p className="text-sm font-semibold text-muted-foreground uppercase">Planning {anneeN1} existant &amp; missions N ouvertes</p>
                {g.existants.length === 0 && g.missionsN.length === 0 && <p className="text-sm text-muted-foreground italic">Aucun</p>}
                {g.missionsN.map(p => (
                  <div key={`n-${p.id}`} className="p-2 rounded-lg bg-danger-soft/20 border border-danger/30 text-sm">
                    <div className="flex items-center gap-2 flex-wrap">
                      {TYPE_ICONS[normalizePlanningType(p.type)] || <Calendar className="w-4 h-4" />}
                      <span className="font-medium">{getPlanningTypeLabel(p.type)}</span>
                      <span className="badge danger text-xs">N — non clôturée</span>
                      <span className="text-muted-foreground">{p.date_debut ? formatDateCourte(p.date_debut) : '?'}</span>
                    </div>
                    <p className="text-xs text-muted-foreground mt-0.5">Statut planning : {p.statut} — à reporter ou à clôturer (surveillance + rapport transmis)</p>
                  </div>
                ))}
                {g.existants.map(p => (
                  <div key={p.id} className="p-2 rounded-lg bg-muted/20 text-sm">
                    <div className="flex items-center gap-2">
                      {TYPE_ICONS[normalizePlanningType(p.type)] || <Calendar className="w-4 h-4" />}
                      <span className="font-medium">{getPlanningTypeLabel(p.type)}</span>
                      <span className="text-muted-foreground">{p.date_debut ? formatDateCourte(p.date_debut) : '?'}</span>
                    </div>
                    {p.portee?.length > 0 && <p className="text-sm text-muted-foreground mt-0.5">{p.portee.slice(0, 4).join(', ')}</p>}
                  </div>
                ))}
              </div>
              <div className="p-3 space-y-2">
                <p className="text-sm font-semibold text-muted-foreground uppercase">Propositions N+1</p>
                {g.propositions.length === 0 ? <p className="text-sm text-muted-foreground italic">Aucune</p> : g.propositions.map((prop, pi) => {
                  const isValide = validatedIds.has(prop.id!)
                  const isEditing = editingId === prop.id
                  const conflict = !isValide && [...g.existants, ...g.missionsN].some(e => overlap(prop, e))
                  const source = prop.source
                  const creditSgsProp = (() => {
                    const texte = [prop.objectifs, source?.raison, ...(source?.details || [])].join(' ')
                    const m = texte.match(/crédit\s+SGS\s+(\d+)\s*%/i)
                    return m ? Number(m[1]) : 0
                  })()

                  if (isEditing) return (
                    <div key={prop.id || `prop-${pi}`} className="p-3 rounded-lg border border-brand/50 bg-brand-soft/5 text-sm space-y-3">
                      {/* Type */}
                      <div>
                        <label className="text-xs text-muted-foreground block mb-1">Type de surveillance</label>
                        <select aria-label="Type de surveillance" value={editForm.type || prop.type} onChange={e => setEditForm(f => ({ ...f, type: e.target.value as Planning['type'] }))} className="form-select py-1.5 text-sm w-full">
                          {SURVEILLANCE_TYPES.map(t => <option key={t} value={t}>{TYPE_LABELS[t] || t}</option>)}
                        </select>
                      </div>
                      {/* Dates */}
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="text-xs text-muted-foreground block mb-1">Début</label>
                          <input aria-label="Début" type="date" value={editForm.date_debut as string || ''} onChange={e => setEditForm(f => ({ ...f, date_debut: e.target.value }))} className="form-input py-1.5 text-sm w-full" />
                        </div>
                        <div>
                          <label className="text-xs text-muted-foreground block mb-1">Fin</label>
                          <input aria-label="Fin" type="date" value={editForm.date_fin as string || ''} onChange={e => setEditForm(f => ({ ...f, date_fin: e.target.value }))} className="form-input py-1.5 text-sm w-full" />
                        </div>
                      </div>
                      {/* Domaines */}
                      <div>
                        <label className="text-xs text-muted-foreground block mb-1">Domaines ({editForm.portee?.length || 0})</label>
                        <div className="flex flex-wrap gap-1 max-h-24 overflow-y-auto">
                          {DOMAINES_SURVEILLANCE.filter(d => d.code !== 'AGA').map(d => (
                            <button key={d.code} onClick={() => toggleDomaine(d.code)}
                              className={`px-2 py-0.5 rounded text-xs transition-colors ${(editForm.portee || []).includes(d.code) ? 'bg-brand !text-brand-foreground' : 'bg-muted/30 text-muted-foreground hover:bg-muted/50'}`}>
                              {d.code}
                            </button>
                          ))}
                        </div>
                      </div>
                      {/* Observations */}
                      <div>
                        <label className="text-xs text-muted-foreground block mb-1">Observations (profil / IA)</label>
                        <textarea aria-label="Notes, justification, remarques..." value={editForm.observations as string || ''} onChange={e => setEditForm(f => ({ ...f, observations: e.target.value }))} className="form-input py-1.5 text-sm w-full resize-none" rows={2} placeholder="Notes, justification, remarques..." />
                      </div>
                      <div className="flex items-center gap-2">
                        <button onClick={() => { handleSaveEdit(prop.id!); handleValider(prop.id!) }} className="btn btn-sm btn-success gap-1 text-xs"><Save className="w-3.5 h-3.5" />Enregistrer & Valider</button>
                        <button onClick={handleCancelEdit} className="btn btn-sm btn-secondary gap-1 text-xs"><X className="w-3.5 h-3.5" />Annuler</button>
                      </div>
                    </div>
                  )

                  return (
                    <div key={prop.id || `prop-${pi}`} className={`p-3 rounded-lg border text-sm transition-colors ${
                      isValide ? 'border-success/50 bg-success/5' : conflict ? 'border-warning/50 bg-warning/5' : 'border-border bg-brand-soft/10'
                    }`}>
                      <div className="flex items-center gap-2 flex-wrap">
                        {TYPE_ICONS[normalizePlanningType(prop.type)] || <Calendar className="w-4 h-4" />}
                        <span className="font-medium">{getPlanningTypeLabel(prop.type)}</span>
                        {source && <span className={`${SOURCE_CLS[source.type] || 'badge-outline'} text-xs`}>{SOURCE_LABEL[source.type] || SOURCE_LABELS_FALLBACK}</span>}
                        {prop.pertinence && (
                          <span className={`badge text-xs ${PERTINENCE_BADGE[prop.pertinence.niveau] || 'badge neutral'}`} title={prop.pertinence.impact}>
                            Pertinence {prop.pertinence.score}/100
                          </span>
                        )}
                        {creditSgsProp > 0 && (
                          <span className="badge teal text-xs" title="SGS mature et stable : crédit conditionnel, portée allégée des autres domaines">
                            Crédit SGS {creditSgsProp} %
                          </span>
                        )}
                        <span className={`badge text-xs ${PRIORITE_BADGE[prop.priorite] || 'badge neutral'}`}>{PRIORITE_LABEL[prop.priorite] || prop.priorite}</span>
                        {isValide && <span className="badge success text-xs">Validée</span>}
                        {conflict && <span className="badge warning text-xs">Conflit de dates</span>}
                      </div>
                      <div className="flex items-center gap-2 text-sm text-muted-foreground mt-1.5 flex-wrap">
                        <span>{prop.date_debut ? formatDateCourte(prop.date_debut) : '?'} → {prop.date_fin ? formatDateCourte(prop.date_fin) : '?'}</span>
                        {prop.portee?.length > 0 && <span className="font-medium text-foreground">{prop.portee.slice(0, 4).join(', ')}</span>}
                        {(prop.equipe_ids?.length ?? 0) > 0 && (
                          <span className="text-xs">Équipe proposée : {prop.equipe_ids!.length} inspecteur(s)</span>
                        )}
                      </div>
                      {source?.raison && <p className="text-xs text-muted-foreground mt-1 italic">{source.raison}</p>}
                      {prop.pertinence && (
                        <div className="mt-2 rounded-md border border-border/60 bg-background/70 p-2 text-xs space-y-1">
                          <p className="font-medium text-foreground">Justification : {prop.pertinence.impact}</p>
                          {prop.pertinence.justifications.length > 0 && (
                            <ul className="list-disc pl-4 text-muted-foreground space-y-0.5">
                              {prop.pertinence.justifications.slice(0, 5).map((j, idx) => <li key={idx}>{j}</li>)}
                            </ul>
                          )}
                          {(source?.details?.length ?? 0) > 0 && (
                            <p className="text-muted-foreground">
                              Preuves : {source!.details!.slice(0, 4).join(' · ')}
                            </p>
                          )}
                        </div>
                      )}
                      {!(prop.equipe_ids?.length) && !prop.chef_id && (g.propositions.length > 0) && (
                        <p className="text-xs text-warning mt-1">Équipe non proposée : aucun inspecteur habilité disponible.</p>
                      )}
                      <div className="flex items-center gap-2 mt-2">
                        <button onClick={() => handleStartEdit(prop)} className="btn btn-sm btn-secondary gap-1 text-xs"><Edit2 className="w-3 h-3" />Ajuster</button>
                        {isValide ? (
                          <button onClick={() => handleUnvalider(prop.id!)} className="btn btn-sm btn-secondary gap-1 text-xs"><X className="w-3.5 h-3.5" />Annuler val.</button>
                        ) : (
                          <button onClick={() => handleValider(prop.id!)} className="btn btn-sm btn-success gap-1 text-xs"><CheckCircle2 className="w-3.5 h-3.5" />Valider</button>
                        )}
                        <button onClick={() => handleRefuser(prop.id!)} className="btn btn-sm btn-secondary gap-1 text-xs"><XCircle className="w-3.5 h-3.5" />Refuser</button>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          </div>
        ))}
        </>)}
      </div>

      {/* Consolidation + Refus — seulement si novembre+ */}
      {isNovemberOrLater && (<>
      {showConsolidation && createPortal(
        <div className="modal-overlay" data-role={role} onClick={() => setShowConsolidation(false)}>
          <div role="dialog" aria-modal="true" aria-label="Fenêtre de dialogue" className="modal-content max-w-5xl max-h-[92vh] overflow-y-auto p-0" onClick={e => e.stopPropagation()}>
            <div className="bg-background rounded-2xl overflow-hidden shadow-2xl border border-border border-t-4 border-t-success" data-role={role}>
              <div className="modal-header border-b border-border bg-brand-soft">
                <div className="flex items-center gap-3 flex-1">
                  <div className="w-10 h-10 rounded-xl bg-success/20 flex items-center justify-center"><CheckCircle2 className="w-5 h-5 text-success" /></div>
                  <div>
                    <h2 className="text-lg font-bold text-foreground">Consolidation du Planning {anneeN1}</h2>
                    <p className="text-sm text-muted-foreground">{validatedProps.length} surveillance(s) — validation définitive</p>
                  </div>
                </div>
                <button onClick={() => setShowConsolidation(false)} className="modal-close"><X className="w-4 h-4" /></button>
              </div>

              <div className="p-6 space-y-5">
                <div className="alert alert-info"><div className="alert-content"><div className="alert-title">Confirmation irréversible</div><div className="alert-description">Ces {validatedProps.length} surveillances seront ajoutées au planning officiel {anneeN1}. Vérifiez chaque élément avant de confirmer.</div></div></div>

                {validatedProps.map(prop => {
                  const aero = aerodromes.find(a => a.id === prop.aerodrome_id)
                  const profil = profilsRisque[prop.aerodrome_id]
                  const source = (prop as any).source

                  return (
                    <div key={prop.id} className="card border-border hover:shadow-md transition-shadow">
                      <div className="card-header border-b border-border bg-gradient-to-r from-brand/5 to-transparent">
                        <div className="flex items-center gap-3 flex-wrap">
                          <span className="code-oaci-badge">{aero?.code_oaci || '?'}</span>
                          <span className="font-semibold text-foreground">{aero?.nom || prop.aerodrome_id}</span>
                          {profil && (
                            <span className={`badge text-xs ${profil.score_global < 30 ? 'danger' : profil.score_global < 60 ? 'warning' : 'success'}`}>
                              Risque {profil.niveau} ({profil.score_global}/100)
                            </span>
                          )}
                          <span className={`badge text-xs ${PRIORITE_BADGE[prop.priorite] || 'badge neutral'}`}>
                            {PRIORITE_LABEL[prop.priorite] || prop.priorite}
                          </span>
                        </div>
                      </div>
                      <div className="card-content p-4">
                        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-3">
                          <div className="flex items-start gap-2">
                            <Target className="w-4 h-4 text-brand mt-0.5 shrink-0" />
                            <div>
                              <p className="text-xs text-muted-foreground">Type</p>
                              <p className="text-sm font-medium">{getPlanningTypeLabel(prop.type)}</p>
                              {source && <span className={`${SOURCE_CLS[source.type] || 'badge-outline'} text-xs mt-0.5`}>{SOURCE_LABEL[source.type] || ''}</span>}
                            </div>
                          </div>
                          <div className="flex items-start gap-2">
                            <Calendar className="w-4 h-4 text-brand mt-0.5 shrink-0" />
                            <div>
                              <p className="text-xs text-muted-foreground">Période</p>
                              <p className="text-sm font-medium">{prop.date_debut ? formatDateCourte(prop.date_debut) : '?'} → {prop.date_fin ? formatDateCourte(prop.date_fin) : '?'}</p>
                            </div>
                          </div>
                          <div className="flex items-start gap-2">
                            <Users className="w-4 h-4 text-brand mt-0.5 shrink-0" />
                            <div>
                              <p className="text-xs text-muted-foreground">Équipe</p>
                              <p className="text-sm font-medium">{prop.equipe_ids?.length || 0} inspecteur(s)</p>
                            </div>
                          </div>
                          <div className="flex items-start gap-2">
                            <AerorisqMark className="w-4 h-4 text-brand mt-0.5 shrink-0" />
                            <div>
                              <p className="text-xs text-muted-foreground">Observations</p>
                              <p className="text-sm font-medium">{((prop as any).observations || source?.raison || '—').slice(0, 80)}</p>
                            </div>
                          </div>
                        </div>
                        <div>
                          <p className="text-xs text-muted-foreground mb-1.5">Domaines</p>
                          <div className="flex flex-wrap gap-1">
                            {(prop.portee || []).map(d => <span key={d} className="code-oaci-badge text-xs">{d}</span>)}
                            {(!prop.portee || prop.portee.length === 0) && <span className="text-xs text-muted-foreground italic">Tous les domaines</span>}
                          </div>
                        </div>
                      </div>
                    </div>
                  )
                })}

                <div className="flex justify-end gap-3 pt-4 border-t border-border">
                  <button onClick={() => setShowConsolidation(false)} className="btn btn-secondary">Retour</button>
                  <button onClick={handleConsolider} disabled={consolidating} className="btn btn-success gap-2">
                    <CheckCircle2 className="w-4 h-4" />{consolidating ? 'Ajout en cours...' : `Confirmer l'ajout de ${validatedProps.length} planning(s)`}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>, document.body
      )}

      {/* Refus modal */}
      {refusModal && createPortal(
        <div className="modal-overlay" data-role={role} onClick={() => setRefusModal(null)}>
          <div role="dialog" aria-modal="true" aria-label="Fenêtre de dialogue" className="modal-content max-w-sm" onClick={e => e.stopPropagation()}>
            <div className="modal-header border-b border-border bg-gradient-to-r from-brand/10 to-transparent">
              <div className="modal-title flex items-center gap-2"><XCircle className="w-4 h-4 text-danger" />Motif du refus</div>
              <button onClick={() => setRefusModal(null)} className="modal-close"><X className="w-4 h-4" /></button>
            </div>
            <div className="p-4 space-y-3">
              {MOTIFS_REFUS.map(m => (
                <button key={m} onClick={() => setRefusModal({ ...refusModal, motif: m })}
                  className={`w-full text-left p-2 rounded-lg text-sm transition-colors ${refusModal.motif === m ? 'bg-brand-soft border border-brand/30' : 'hover:bg-brand-soft/20'}`}>{m}</button>
              ))}
              <label className="block text-xs text-muted-foreground">
                Motif / précision (conservé pour l’audit et l’anti-régénération)
                <input
                  type="text"
                  value={refusModal.motif}
                  onChange={e => setRefusModal({ ...refusModal, motif: e.target.value })}
                  className="form-input py-1.5 text-sm w-full mt-1"
                  placeholder="Ex. Déjà couvert par une mission N en cours"
                />
              </label>
              <div className="flex justify-end gap-2 pt-2 border-t border-border">
                <button onClick={() => setRefusModal(null)} className="btn btn-secondary btn-sm">Annuler</button>
                <button onClick={confirmRefus} className="btn btn-danger btn-sm gap-1"><XCircle className="w-3 h-3" />Confirmer le refus</button>
              </div>
            </div>
          </div>
        </div>, document.body
      )}
      </>)}
    </div>
  )
}
