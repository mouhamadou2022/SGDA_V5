// components/modules/surveillance/EcartsEnCoursPanel.tsx
// Espace de travail « écarts » de la surveillance : lecture intégrale des écarts
// antérieurs encore en cours, rangés par domaine puis par criticité, avec indice
// OACI, statut, ancienneté, observations et proposition d'évolution issue du
// suivi des écarts / PAC.
//
// Composant de présentation : aucune décision n'est appliquée ici, l'inspecteur
// confirme chaque action (mêmes callbacks que la réconciliation historique).

'use client'

import React, { useMemo, useState } from 'react'
import {
  AccordionGroup,
  AccordionSection,
} from '@/components/ui/AccordionSection'
import { getCellColor, classeBadgeRisque } from '@/lib/risque'
import { EcartNiveauBadge } from '@/components/ui/EcartNiveauBadge'
import {
  ORDRE_MATURITE,
  estEcartSgs,
  infosNiveauEcart,
  LIBELLES_MATURITE_ECART,
  type SurveillanceSgsLike,
} from '@/lib/ecarts/niveauEcart'
import type { PAOELevel } from '@/types/checklist'
import { useAppStore } from '@/lib/store'
import {
  type EcartLike,
  type EvaluationPacLike,
  type ItemNSNVLike,
  type SuiviEcartLike,
  type ActionEvolution,
  type DoublonPotentiel,
  actionsCoherentesChecklists,
  ancienneteJours,
  estClos,
  grouperParDomaine,
  indiceRisque,
  joursRetard,
  libelleDomaine,
  libelleNiveau,
  niveauEffectif,
  propositionDepuisChecklists,
  resultatChecklistPourEcart,
  rangDomaine,
  rangNiveau,
  texteEcart,
} from '@/lib/ecarts/analyseEcarts'
import { LIBELLES_SUITE_PAC } from '@/lib/pac/pacProgression'
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Archive,
  CheckCircle2,
  Clock,
  Eye,
  FileSignature,
  Filter,
  FolderTree,
  Merge,
  MinusCircle,
  Search,
  Sparkles,
  StickyNote,
  Timer,
  X,
} from 'lucide-react'

export interface EcartActionState {
  action: string
  nouveauNiveau?: string
  fusionneVersId?: string
}

interface Props {
  ecarts: EcartLike[]
  itemsNSNV: ItemNSNVLike[]
  suivi: SuiviEcartLike[]
  /** Évaluations de la checklist PAC, indexées par référence d'écart. */
  evaluationsPac?: Record<string, EvaluationPacLike>
  ecartActions: Record<string, EcartActionState>
  doublons?: DoublonPotentiel[]
  onAction: (ecartId: string, action: string) => void
  onNouveauNiveau: (ecartId: string, niveau: string) => void
  onFusionnerVers: (ecartId: string, itemId: string) => void
  onRediger: () => void
  onVoirDetail?: (ecartId: string) => void
  onOuvrirChecklist?: (type: 'suivi' | 'pac') => void
}

const ACTIONS: {
  value: ActionEvolution
  label: string
  icon: React.ElementType
  actif: string
}[] = [
  { value: 'inchangé', label: 'Inchangé', icon: MinusCircle, actif: 'bg-muted text-foreground border-border' },
  { value: 'aggravé', label: 'Aggravé', icon: ArrowUp, actif: 'bg-danger/10 text-danger border-danger/40' },
  { value: 'amélioré', label: 'Amélioré', icon: ArrowDown, actif: 'bg-success/10 text-success border-success/40' },
  { value: 'résolu', label: 'Résolu', icon: CheckCircle2, actif: 'bg-success/15 text-success border-success/50' },
  { value: 'obsolète', label: 'Obsolète', icon: Archive, actif: 'bg-muted text-muted-foreground border-border' },
  { value: 'fusionné', label: 'Fusionné', icon: Merge, actif: 'bg-brand-soft text-brand border-brand/40' },
]

const BADGE_NIVEAU: Record<string, string> = Object.fromEntries(
  ['critique', 'eleve', 'moyen', 'faible', 'tres_faible'].map(n => [n, classeBadgeRisque(n)])
)

const BORDURE_NIVEAU: Record<string, string> = {
  critique: 'border-l-danger',
  eleve: 'border-l-eleve',
  moyen: 'border-l-moyen',
  faible: 'border-l-success',
  tres_faible: 'border-l-success',
}

const BORDURE_MATURITE: Record<string, string> = {
  absent: 'border-l-danger',
  present: 'border-l-warning',
  approprie: 'border-l-warning',
  operationnel: 'border-l-success',
  efficace: 'border-l-success',
}

const STATUTS: Record<string, { cls: string; label: string }> = {
  ouvert: { cls: 'badge danger', label: 'Ouvert' },
  pac_attendu: { cls: 'badge warning', label: 'PAC attendu' },
  pac_soumis: { cls: 'badge primary', label: 'PAC soumis' },
  pac_refuse: { cls: 'badge danger', label: 'PAC refusé' },
  pac_accepte: { cls: 'badge success', label: 'PAC accepté' },
  preuves_soumises: { cls: 'badge primary', label: 'Preuves soumises' },
  preuves_evaluees: { cls: 'badge warning', label: 'Preuves évaluées' },
  en_retard: { cls: 'badge danger', label: 'En retard' },
  en_attente_validation_chef: { cls: 'badge warning', label: 'Attente chef' },
  cloture: { cls: 'badge neutral', label: 'Clôturé' },
}

function statutBadge(statut?: string, motif?: string) {
  if (statut === 'cloture') {
    const motifs: Record<string, string> = {
      resolu_normal: 'Clôturé',
      resolu_reconciliation: 'Résolu',
      obsolete: 'Obsolète',
      fusionne: 'Fusionné',
    }
    return { cls: 'badge neutral', label: (motif && motifs[motif]) || 'Clôturé' }
  }
  return STATUTS[statut || ''] || { cls: 'badge outline', label: statut || '—' }
}

function formatDate(iso?: string): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleDateString('fr-FR')
}

export default function EcartsEnCoursPanel({
  ecarts,
  itemsNSNV,
  suivi,
  evaluationsPac = {},
  ecartActions,
  doublons = [],
  onAction,
  onNouveauNiveau,
  onFusionnerVers,
  onRediger,
  onVoirDetail,
  onOuvrirChecklist,
}: Props) {
  const [recherche, setRecherche] = useState('')
  const [domaineFiltre, setDomaineFiltre] = useState<string>('tous')
  const [niveauFiltre, setNiveauFiltre] = useState<string>('tous')
  const [statutFiltre, setStatutFiltre] = useState<'en_cours' | 'tous' | 'retard'>('en_cours')
  const surveillances = useAppStore(s => s.surveillances) as unknown as SurveillanceSgsLike[]

  const maintenant = useMemo(() => Date.now(), [])

  // Domaines réellement présents (chips de filtre).
  const domainesPresents = useMemo(() => {
    const codes = [...new Set(ecarts.map(e => e.domaine || 'AUTRE'))]
    return codes.sort((a, b) => rangDomaine(a) - rangDomaine(b))
  }, [ecarts])

  const ecartsFiltres = useMemo(() => {
    const q = recherche.trim().toLowerCase()
    return ecarts.filter(ecart => {
      if (statutFiltre === 'en_cours' && estClos(ecart)) return false
      if (statutFiltre === 'retard' && joursRetard(ecart, maintenant) === 0) return false
      if (domaineFiltre !== 'tous' && (ecart.domaine || 'AUTRE') !== domaineFiltre) return false
      if (niveauFiltre !== 'tous' && niveauEffectif(ecart) !== niveauFiltre) return false
      if (q) {
        const haystack = `${ecart.reference || ''} ${texteEcart(ecart.libelle)}`.toLowerCase()
        if (!haystack.includes(q)) return false
      }
      return true
    })
  }, [ecarts, recherche, domaineFiltre, niveauFiltre, statutFiltre, maintenant])

  const groupes = useMemo(() => grouperParDomaine(ecartsFiltres, maintenant), [ecartsFiltres, maintenant])

  const stats = useMemo(() => {
    const enCours = ecarts.filter(e => !estClos(e))
    return {
      enCours: enCours.length,
      critiques: enCours.filter(e => rangNiveau(niveauEffectif(e)) >= 3).length,
      enRetard: enCours.filter(e => joursRetard(e, maintenant) > 0).length,
      propositions: enCours.filter(e => propositionDepuisChecklists(e, suivi, evaluationsPac)).length,
    }
  }, [ecarts, suivi, evaluationsPac, maintenant])

  const filtresActifs =
    recherche.trim() !== '' || domaineFiltre !== 'tous' || niveauFiltre !== 'tous' || statutFiltre !== 'en_cours'

  const reinitialiser = () => {
    setRecherche('')
    setDomaineFiltre('tous')
    setNiveauFiltre('tous')
    setStatutFiltre('en_cours')
  }

  return (
    <div className="space-y-3">
      {/* En-tête de section */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-brand" />
          <h2 className="text-base font-bold text-foreground">Écarts antérieurs à traiter</h2>
          <span className="badge outline text-xs">{stats.enCours} en cours</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs text-muted-foreground">
            {Object.keys(ecartActions).length} décision(s) saisie(s)
          </span>
          <button onClick={onRediger} className="btn btn-sm btn-secondary gap-1.5 text-xs">
            <FileSignature className="w-3.5 h-3.5" /> Rédaction directe
          </button>
        </div>
      </div>

      {/* Indicateurs de charge */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
        <div className="card border-l-4 border-l-brand px-3 py-2">
          <p className="text-xs text-muted-foreground">Écarts en cours</p>
          <p className="text-lg font-bold text-foreground leading-tight">{stats.enCours}</p>
        </div>
        <div className="card border-l-4 border-l-danger px-3 py-2">
          <p className="text-xs text-muted-foreground">Critiques / élevés</p>
          <p className="text-lg font-bold text-danger leading-tight">{stats.critiques}</p>
        </div>
        <div className="card border-l-4 border-l-warning px-3 py-2">
          <p className="text-xs text-muted-foreground">En retard</p>
          <p className="text-lg font-bold text-warning leading-tight">{stats.enRetard}</p>
        </div>
        <div className="card border-l-4 border-l-success px-3 py-2">
          <p className="text-xs text-muted-foreground">Propositions checklists (PAC / suivi)</p>
          <p className="text-lg font-bold text-success leading-tight">{stats.propositions}</p>
        </div>
      </div>

      {/* Barre de filtres */}
      <div className="card p-3 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
            <input aria-label="Rechercher une référence ou un constat…"
              type="search"
              value={recherche}
              onChange={e => setRecherche(e.target.value)}
              placeholder="Rechercher une référence ou un constat…"
              className="w-full h-9 pl-9 pr-3 text-sm rounded-lg border border-border bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-brand/30"
            />
          </div>
          <div className="flex items-center gap-1">
            {(['en_cours', 'retard', 'tous'] as const).map(valeur => (
              <button
                key={valeur}
                onClick={() => setStatutFiltre(valeur)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                  statutFiltre === valeur
                    ? 'bg-brand text-brand-foreground border-brand'
                    : 'bg-background text-muted-foreground border-border hover:bg-muted'
                }`}
              >
                {valeur === 'en_cours' ? 'En cours' : valeur === 'retard' ? 'En retard' : 'Tous'}
              </button>
            ))}
          </div>
          {filtresActifs && (
            <button onClick={reinitialiser} className="btn btn-ghost btn-sm text-xs gap-1">
              <X className="w-3.5 h-3.5" /> Réinitialiser
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1.5 flex-wrap">
            <Filter className="w-3.5 h-3.5 text-muted-foreground" />
            <span className="text-xs font-medium text-muted-foreground">Domaine</span>
            <button
              onClick={() => setDomaineFiltre('tous')}
              className={`px-2 py-1 rounded-md text-xs border transition-colors ${
                domaineFiltre === 'tous'
                  ? 'bg-brand-soft text-brand border-brand/40 font-semibold'
                  : 'bg-background text-muted-foreground border-border hover:bg-muted'
              }`}
            >
              Tous
            </button>
            {domainesPresents.map(code => (
              <button
                key={code}
                onClick={() => setDomaineFiltre(code)}
                title={libelleDomaine(code)}
                className={`px-2 py-1 rounded-md text-xs border transition-colors ${
                  domaineFiltre === code
                    ? 'bg-brand-soft text-brand border-brand/40 font-semibold'
                    : 'bg-background text-muted-foreground border-border hover:bg-muted'
                }`}
              >
                {code === 'AUTRE' ? 'Sans domaine' : code}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-xs font-medium text-muted-foreground">Criticité</span>
            {['tous', 'critique', 'eleve', 'moyen', 'faible'].map(niveau => (
              <button
                key={niveau}
                onClick={() => setNiveauFiltre(niveau)}
                className={`px-2 py-1 rounded-md text-xs border transition-colors ${
                  niveauFiltre === niveau
                    ? 'bg-brand-soft text-brand border-brand/40 font-semibold'
                    : 'bg-background text-muted-foreground border-border hover:bg-muted'
                }`}
              >
                {niveau === 'tous' ? 'Toutes' : libelleNiveau(niveau)}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Liste groupée */}
      {ecarts.length === 0 ? (
        <div className="card p-8 text-center">
          <CheckCircle2 className="w-10 h-10 text-success mx-auto mb-3" />
          <p className="text-sm font-medium text-foreground">Aucun écart antérieur</p>
          <p className="text-xs text-muted-foreground mt-1">
            Tous les écarts de cet aérodrome sont clôturés.
          </p>
        </div>
      ) : groupes.length === 0 ? (
        <div className="card p-8 text-center">
          <Filter className="w-10 h-10 text-muted-foreground mx-auto mb-3" />
          <p className="text-sm font-medium text-foreground">Aucun écart ne correspond aux filtres</p>
          <button onClick={reinitialiser} className="btn btn-sm btn-secondary mt-3 text-xs">
            Réinitialiser les filtres
          </button>
        </div>
      ) : (
        <AccordionGroup spacing="sm">
          {groupes.map(groupe => (
            <AccordionSection
              key={groupe.domaine}
              icon={<FolderTree className="w-4 h-4 !text-white" />}
              title={groupe.label}
              subtitle={`${groupe.total} écart(s)`}
              defaultOpen
              badges={
                <>
                  {groupe.critiques > 0 && (
                    <span className="badge danger text-[11px]">{groupe.critiques} critique(s)/élevé(s)</span>
                  )}
                  {groupe.enRetard > 0 && (
                    <span className="badge warning text-[11px]">{groupe.enRetard} en retard</span>
                  )}
                  <span className="badge outline text-[11px]">{groupe.domaine}</span>
                </>
              }
            >
              <div className="space-y-2">
                {groupe.ecarts.map(ecart => (
                  <EcartRow
                    key={ecart.id}
                    ecart={ecart}
                    itemsNSNV={itemsNSNV}
                    suivi={suivi}
                    evaluationsPac={evaluationsPac}
                    surveillances={surveillances}
                    actionState={ecartActions[ecart.id]}
                    doublon={doublons.find(d => d.ecartId === ecart.id)}
                    maintenant={maintenant}
                    onAction={onAction}
                    onNouveauNiveau={onNouveauNiveau}
                    onFusionnerVers={onFusionnerVers}
                    onVoirDetail={onVoirDetail}
                    onOuvrirChecklist={onOuvrirChecklist}
                  />
                ))}
              </div>
            </AccordionSection>
          ))}
        </AccordionGroup>
      )}
    </div>
  )
}

// ─────────────────────────────────────────────────────────────
// Ligne d'écart
// ─────────────────────────────────────────────────────────────

interface RowProps {
  ecart: EcartLike
  itemsNSNV: ItemNSNVLike[]
  suivi: SuiviEcartLike[]
  evaluationsPac?: Record<string, EvaluationPacLike>
  surveillances?: readonly SurveillanceSgsLike[] | null
  actionState?: EcartActionState
  doublon?: DoublonPotentiel
  maintenant: number
  onAction: (ecartId: string, action: string) => void
  onNouveauNiveau: (ecartId: string, niveau: string) => void
  onFusionnerVers: (ecartId: string, itemId: string) => void
  onVoirDetail?: (ecartId: string) => void
  onOuvrirChecklist?: (type: 'suivi' | 'pac') => void
}

function EcartRow({
  ecart,
  itemsNSNV,
  suivi,
  evaluationsPac,
  surveillances,
  actionState,
  doublon,
  maintenant,
  onAction,
  onNouveauNiveau,
  onFusionnerVers,
  onVoirDetail,
  onOuvrirChecklist,
}: RowProps) {
  const niveau = niveauEffectif(ecart)
  const infosNiveau = infosNiveauEcart(ecart, { surveillances })
  const bordureNiveau = infosNiveau.kind === 'maturite'
    ? (BORDURE_MATURITE[infosNiveau.level] || 'border-l-border')
    : (BORDURE_NIVEAU[niveau] || 'border-l-border')
  const indice = indiceRisque(ecart)
  const statut = statutBadge(ecart.statut, ecart.motif_cloture)
  const anciennete = ancienneteJours(ecart, maintenant)
  const retard = joursRetard(ecart, maintenant)
  const resultatChecklist = resultatChecklistPourEcart(ecart, suivi, evaluationsPac)
  const proposition = propositionDepuisChecklists(ecart, suivi, evaluationsPac)
  const conclusionSuivi = resultatChecklist?.source === 'suivi_ecarts'
    ? resultatChecklist.conclusion
    : undefined
  const actionsProposees = (() => {
    const autorisees = actionsCoherentesChecklists(ecart, suivi, evaluationsPac)
    if (autorisees) return ACTIONS.filter(opt => autorisees.includes(opt.value))
    // Aucun résultat de checklist PAC/ECART lié : seule la fusion vers un
    // constat NS/NV (résultat de la checklist standard/SGS en cours) est liée.
    return ACTIONS.filter(opt => opt.value === 'fusionné')
  })()
  const libelle = texteEcart(ecart.libelle) || 'Libellé non renseigné'
  const actionCourante = actionState?.action
  // Suite affichée : choix explicite de l'inspecteur, sinon proposition issue
  // des checklists PAC / Suivi des écarts (pour matérialiser la cohérence).
  const actionAffichee = actionCourante
    ?? (resultatChecklist && proposition ? proposition.action : undefined)
  const clos = estClos(ecart)
  const observationsPac = ecart && (ecart as { pac?: { observations?: string } }).pac?.observations

  return (
    <div
      className={`rounded-lg border border-border bg-background border-l-4 ${bordureNiveau} ${
        clos ? 'opacity-70' : ''
      } ${actionCourante && actionCourante !== 'inchangé' ? 'ring-1 ring-brand/20' : ''}`}
    >
      <div className="p-3 space-y-2">
        {/* Ligne 1 — identité */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-sm font-semibold text-foreground">{ecart.reference || '—'}</span>
          <span className="badge outline text-[11px]">{ecart.domaine || 'Sans domaine'}</span>
          <span className={`${statut.cls} text-[11px]`}>{statut.label}</span>
          <EcartNiveauBadge ecart={ecart} surveillances={surveillances} className="text-[11px]" />
          {indice ? (
            <span
              className={`inline-flex items-center justify-center rounded px-1.5 py-0.5 font-mono text-[11px] font-bold tracking-wide ${getCellColor(indice)}`}
              title={`Indice de risque OACI : ${indice}`}
            >
              {indice}
            </span>
          ) : ecart.domaine === 'SGS' ? (
            <span
              className="inline-flex items-center rounded px-1.5 py-0.5 text-[11px] text-muted-foreground border border-dashed border-border"
              title="Le SGS n'utilise pas la matrice OACI"
            >
              Indice SGS : n/a
            </span>
          ) : (
            <span
              className="inline-flex items-center rounded px-1.5 py-0.5 text-[11px] text-warning border border-dashed border-warning/50"
              title="Indice OACI non renseigné : à compléter dans la fiche écart"
            >
              Indice OACI à renseigner
            </span>
          )}
          {retard > 0 ? (
            <span className="badge danger text-[11px] gap-1">
              <Timer className="w-3 h-3" /> {retard} j de retard
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
              <Clock className="w-3 h-3" /> ouvert depuis {anciennete} j
            </span>
          )}
          {ecart.retard_inspecteur && (
            <span className="badge warning text-[11px]">Retard côté inspection</span>
          )}
          <div className="ml-auto flex items-center gap-1">
            {onVoirDetail && (
              <button
                onClick={() => onVoirDetail(ecart.id)}
                className="btn btn-ghost btn-sm text-xs gap-1"
                title="Voir la fiche complète"
              >
                <Eye className="w-3.5 h-3.5" /> Détail
              </button>
            )}
          </div>
        </div>

        {/* Ligne 2 — constat intégral */}
        <p className="text-sm text-foreground leading-relaxed whitespace-pre-wrap">{libelle}</p>

        {/* Observations */}
        {observationsPac && (
          <div className="flex items-start gap-2 rounded-md bg-muted/40 border border-border px-2.5 py-2">
            <StickyNote className="w-3.5 h-3.5 text-brand mt-0.5 shrink-0" />
            <p className="text-xs text-foreground">
              <span className="font-semibold">Observations du PAC : </span>
              {observationsPac}
            </p>
          </div>
        )}

        {/* Échéances + lien doublon */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
          <span>
            PAC attendu le <span className="font-medium text-foreground">{formatDate(ecart.delai_pac)}</span>
          </span>
          <span>
            Régularisation : <span className="font-medium text-foreground">{formatDate(ecart.delai_regularisation)}</span>
          </span>
          {doublon && (
            <span className="inline-flex items-center gap-1 text-brand font-medium">
              <Sparkles className="w-3 h-3" /> recoupe l’item {doublon.itemNumero} (
              {Math.round(doublon.score * 100)} %)
            </span>
          )}
        </div>

        {/* Proposition issue du suivi */}
        {proposition && (
          <div className="flex flex-wrap items-center gap-2 rounded-md bg-brand-soft/60 border border-brand/20 px-2.5 py-2">
            <Sparkles className="w-3.5 h-3.5 text-brand shrink-0" />
            <p className="text-xs text-foreground">
              <span className="font-semibold">
                Proposition ({proposition.source === 'suivi' ? 'suivi des écarts' : 'PAC'}) :
              </span>{' '}
              {proposition.motif}
            </p>
            <button
              onClick={() => onAction(ecart.id, proposition.action)}
              className={`ml-auto px-2 py-1 rounded-md text-xs font-semibold border transition-colors ${
                actionCourante === proposition.action
                  ? 'bg-brand text-brand-foreground border-brand'
                  : 'bg-background text-brand border-brand/40 hover:bg-brand-soft'
              }`}
            >
              Appliquer : {proposition.action}
            </button>
          </div>
        )}

        {/* Décision de réconciliation */}
        {!clos && (
          <div className="pt-1 space-y-2">
            {conclusionSuivi === 'NV' && (
              <div className="rounded-md border border-warning/30 bg-warning/10 px-2.5 py-1.5 text-[11px] text-foreground">
                Conclusion <strong>NV</strong> dans le suivi des écarts — renseignez une conclusion SA/NS dans la checklist « Suivi des écarts » avant de statuer sur cet écart.
              </div>
            )}
            {conclusionSuivi === 'SA' && (
              <div className="rounded-md border border-success/30 bg-success/10 px-2.5 py-1.5 text-[11px] text-foreground flex flex-wrap items-center gap-2">
                <span>
                  Suivi des écarts : conclusion <strong>SA</strong> → suite cohérente : <strong>amélioré</strong> ou <strong>résolu</strong>.
                </span>
                {onOuvrirChecklist && (
                  <button
                    type="button"
                    onClick={() => onOuvrirChecklist('suivi')}
                    className="ml-auto font-semibold underline underline-offset-2"
                  >
                    Voir le suivi des écarts
                  </button>
                )}
              </div>
            )}
            {conclusionSuivi === 'NS' && (
              <div className="rounded-md border border-warning/30 bg-warning/10 px-2.5 py-1.5 text-[11px] text-foreground flex flex-wrap items-center gap-2">
                <span>
                  Suivi des écarts : conclusion <strong>NS</strong> → suite cohérente : <strong>inchangé</strong> ou <strong>aggravé</strong>.
                </span>
                {onOuvrirChecklist && (
                  <button
                    type="button"
                    onClick={() => onOuvrirChecklist('suivi')}
                    className="ml-auto font-semibold underline underline-offset-2"
                  >
                    Voir le suivi des écarts
                  </button>
                )}
              </div>
            )}
            {resultatChecklist?.source === 'pac' && (
              <div className="rounded-md border border-brand/30 bg-brand-soft/60 px-2.5 py-1.5 text-[11px] text-foreground flex flex-wrap items-center gap-2">
                <span>
                  Checklist PAC : conclusion <strong>{resultatChecklist.conclusion || '—'}</strong>
                  {resultatChecklist.suiteDonnee && (
                    <> · suite donnée au PAC : <strong>{LIBELLES_SUITE_PAC[resultatChecklist.suiteDonnee]}</strong></>
                  )}
                  {proposition && <> → suite cohérente : <strong>{proposition.action}</strong></>}.
                </span>
                {onOuvrirChecklist && (
                  <button
                    type="button"
                    onClick={() => onOuvrirChecklist('pac')}
                    className="ml-auto font-semibold underline underline-offset-2"
                  >
                    Voir la checklist PAC
                  </button>
                )}
              </div>
            )}
            {!resultatChecklist && (
              <div className="rounded-md border border-warning/30 bg-warning/10 px-2.5 py-1.5 text-[11px] text-foreground flex flex-wrap items-center gap-2">
                <span>
                  Aucun résultat de checklist <strong>PAC</strong> ou <strong>Suivi des écarts</strong> lié à cet écart.
                  Renseignez la checklist avant de statuer ; seule la fusion vers un constat NS/NV reste possible.
                </span>
                {onOuvrirChecklist && (
                  <span className="ml-auto flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onOuvrirChecklist('pac')}
                      className="font-semibold underline underline-offset-2"
                    >
                      Checklist PAC
                    </button>
                    <button
                      type="button"
                      onClick={() => onOuvrirChecklist('suivi')}
                      className="font-semibold underline underline-offset-2"
                    >
                      Suivi des écarts
                    </button>
                  </span>
                )}
              </div>
            )}
            {actionsProposees.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-medium text-muted-foreground mr-1">Suite donnée :</span>
                {actionsProposees.map(opt => {
                  const Icon = opt.icon
                  const actif = actionAffichee === opt.value
                  return (
                    <button
                      key={opt.value}
                      onClick={() => onAction(ecart.id, opt.value)}
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs border transition-colors ${
                        actif ? opt.actif + ' font-semibold' : 'bg-background text-muted-foreground border-border hover:bg-muted'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" /> {opt.label}
                    </button>
                  )
                })}
              </div>
            )}

            {(actionAffichee === 'aggravé' || actionAffichee === 'amélioré') && (() => {
              const estSgs = estEcartSgs(ecart)
              let options: { value: string; label: string }[] = []
              if (estSgs) {
                const rang = ORDRE_MATURITE.indexOf(infosNiveau.level as PAOELevel)
                const cibles = actionAffichee === 'amélioré'
                  ? ORDRE_MATURITE.filter((_, i) => i > rang)
                  : ORDRE_MATURITE.filter((_, i) => i < rang)
                options = cibles.map(n => ({ value: n, label: LIBELLES_MATURITE_ECART[n] }))
              } else {
                const ordre = ['faible', 'moyen', 'eleve', 'critique']
                const rang = ordre.indexOf(niveau)
                options = (actionAffichee === 'amélioré'
                  ? ordre.filter((_, i) => i < rang)
                  : ordre.filter((_, i) => i > rang)
                ).map(n => ({ value: n, label: libelleNiveau(n) }))
              }
              return (
                <div className="flex items-center gap-2">
                  <span className="text-[11px] text-muted-foreground">
                    {estSgs ? 'Nouvelle maturité' : 'Nouveau niveau'}
                  </span>
                  <select
                    aria-label={estSgs
                      ? (actionAffichee === 'amélioré' ? 'Sélectionner la maturité cible (amélioration)' : 'Sélectionner la maturité cible (dégradation)')
                      : (actionAffichee === 'amélioré' ? 'Sélectionner le nouveau niveau (amélioration)' : 'Sélectionner le nouveau niveau de gravité')}
                    value={actionState?.nouveauNiveau || ''}
                    onChange={e => onNouveauNiveau(ecart.id, e.target.value)}
                    className={`h-8 text-xs px-2 rounded-md border text-foreground ${actionAffichee === 'amélioré' ? 'border-success/40 bg-success/5' : 'border-danger/40 bg-danger/5'}`}
                  >
                    <option value="">Choisir…</option>
                    {options.map(opt => (
                      <option key={opt.value} value={opt.value}>{opt.label}</option>
                    ))}
                  </select>
                </div>
              )
            })()}

            {actionAffichee === 'fusionné' && (
              <div className="flex items-center gap-2">
                <span className="text-[11px] text-muted-foreground">Fusionner vers l’item</span>
                <select
                  aria-label="Sélectionner le point de vérification vers lequel fusionner"
                  value={actionState?.fusionneVersId || ''}
                  onChange={e => onFusionnerVers(ecart.id, e.target.value)}
                  className="h-8 text-xs px-2 rounded-md border border-brand/40 bg-brand-soft text-foreground max-w-[420px]"
                >
                  <option value="">Choisir un point de vérification NS/NV…</option>
                  {itemsNSNV.map(item => (
                    <option key={item.id} value={item.id}>
                      {item.numero} — {(item.description || '').slice(0, 70)}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
