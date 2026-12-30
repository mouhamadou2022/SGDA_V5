// components/modules/kit-inspecteur/AuditConformiteChecklistPanel.tsx
// Lot 4 — Audit de conformité des checklists et boîte de propositions.
//
// Moteur déterministe (`lib/auditChecklistConformite`) : à une date de
// référence, chaque template et chaque item sont analysés (temporalité
// réglementaire, qualité des questions, directives SA/NS, couverture).
// Chaque correction possible est une PROPOSITION que l'inspecteur accepte,
// ajuste ou refuse. L'application crée une nouvelle version brouillon du
// template et archive l'ancienne — aucun écrasement ni publication automatique.

'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardList,
  Clock,
  FileText,
  History,
  Layers,
  Pencil,
  Play,
  RefreshCw,
  Shield,
  Target,
  X,
} from 'lucide-react'
import { useAppStore } from '@/lib/store'
import { Card } from '@/components/ui/card'
import { formaterDateFr, normaliserDateReference } from '@/lib/temporaliteReglementaire'
import {
  auditerChecklists,
  type ChampChecklistModifiable,
  type GraviteAudit,
  type PropositionAudit,
  type SourcePropositionAudit,
  type TypeFindingAudit,
} from '@/lib/auditChecklistConformite'
import {
  appliquerPropositionsAcceptees,
  chargerDecisionsAudit,
  cleDecisionAudit,
  enregistrerDecisionAudit,
  enregistrerPropositionsAudit,
  synchroniserTemplateApresApplication,
  type ModePersistanceAudit,
} from '@/lib/services/checklistAuditService'
import type { DecisionAuditChecklist, StatutDecisionAudit } from '@/lib/datastore'

const LABEL_GRAVITE: Record<GraviteAudit, string> = {
  critique: 'Critique',
  haute: 'Haute',
  moyenne: 'Moyenne',
  basse: 'Basse',
}

const BADGE_GRAVITE: Record<GraviteAudit, string> = {
  critique: 'danger',
  haute: 'warning',
  moyenne: 'primary',
  basse: 'neutral',
}

const LABEL_TYPE: Record<TypeFindingAudit, string> = {
  reference_perimee: 'Référence périmée',
  reference_a_venir: 'Référence à venir',
  reference_non_applicable: 'Référence non applicable',
  reference_document_absent: 'Document absent du Kit',
  reference_introuvable: 'Disposition introuvable',
  reference_non_normalisee: 'Référence non normalisée',
  reference_absente: 'Référence absente',
  echeance_proche: 'Échéance proche',
  transition_a_venir: 'Transition à venir',
  question_vide: 'Question vide',
  question_vague: 'Question vague',
  question_doublon: 'Question en doublon',
  directive_incomplete: 'Directive incomplète',
  directive_identique: 'Critères SA/NS identiques',
  directives_manquantes: 'Directives absentes',
  couverture_documentaire: 'Couverture documentaire',
}

const LABEL_CHAMP: Record<ChampChecklistModifiable, string> = {
  reference_reglementaire: 'Référence réglementaire',
  reference_ras14: 'Référence RAS 14',
  point_verification: 'Question',
  description: 'Description',
  directive_sa: 'Critère Satisfaisant',
  directive_ns: 'Critère Non Satisfaisant',
}

const LABEL_STATUT: Record<string, string> = {
  a_examiner: 'À examiner',
  acceptee: 'Acceptée',
  ajustee: 'Ajustée',
  refusee: 'Refusée',
  appliquee: 'Appliquée',
  obsolete: 'Obsolète',
}

const BADGE_STATUT: Record<string, string> = {
  a_examiner: 'outline',
  acceptee: 'success',
  ajustee: 'primary',
  refusee: 'danger',
  appliquee: 'success',
  obsolete: 'neutral',
}

function aujourdhuiIso(): string {
  return new Date().toISOString().slice(0, 10)
}

function lignesSource(source: SourcePropositionAudit): string[] {
  const lignes: string[] = []
  if (source.documentNom || source.document) lignes.push(source.documentNom || source.document || '')
  if (source.identifiant) {
    lignes.push(`Disposition ${source.typeDisposition === 'chapitre' ? 'Chapitre' : '§'} ${source.identifiant}`)
  }
  if (source.identifiant_alternative) lignes.push(`→ ${source.identifiant_alternative}`)
  if (source.date_debut) lignes.push(`Applicable à compter du ${formaterDateFr(source.date_debut)}`)
  if (source.date_fin) lignes.push(`Applicable jusqu'au ${formaterDateFr(source.date_fin)}`)
  if (source.date_transition) lignes.push(`Transition prévue le ${formaterDateFr(source.date_transition)}`)
  if (source.reference_alternative) lignes.push(`Version applicable : ${source.reference_alternative}`)
  if (source.domaine) lignes.push(`Domaine ${source.domaine}`)
  return lignes
}

interface PropositionStatuee {
  proposition: PropositionAudit
  cle: string
  decision?: DecisionAuditChecklist
  statut: string
  apresEffectif: string
}

export default function AuditConformiteChecklistPanel() {
  const documents = useAppStore(s => s.kitDocuments || [])
  const masterChecklists = useAppStore(s => s.masterChecklists || {})
  const ensureKitDocumentContents = useAppStore(s => s.ensureKitDocumentContents)
  const addNotification = useAppStore(s => s.addNotification)
  const user = useAppStore(s => s.user)

  const [dateReference, setDateReference] = useState<string>(() => aujourdhuiIso())
  const [chargement, setChargement] = useState(true)
  const [decisions, setDecisions] = useState<DecisionAuditChecklist[]>([])
  const [decisionsChargees, setDecisionsChargees] = useState(false)
  const [modePersistance, setModePersistance] = useState<ModePersistanceAudit>('serveur')
  const [erreurPersistance, setErreurPersistance] = useState<string | undefined>()

  const [filtreTemplate, setFiltreTemplate] = useState('tous')
  const [filtreGravite, setFiltreGravite] = useState('tous')
  const [filtreType, setFiltreType] = useState('tous')
  const [filtreStatut, setFiltreStatut] = useState('tous')
  const [afficherRefusees, setAfficherRefusees] = useState(false)

  const [selection, setSelection] = useState<Set<string>>(new Set())
  const [motifLot, setMotifLot] = useState('')
  const [lotEnCours, setLotEnCours] = useState(false)

  const [editionCle, setEditionCle] = useState<string | null>(null)
  const [texteAjuste, setTexteAjuste] = useState('')
  const [motifAjustement, setMotifAjustement] = useState('')
  const [refusCle, setRefusCle] = useState<string | null>(null)
  const [motifRefus, setMotifRefus] = useState('')

  const [applicationEnCours, setApplicationEnCours] = useState<string | null>(null)
  const [erreurAction, setErreurAction] = useState<string | null>(null)
  const [limiteConstats, setLimiteConstats] = useState(120)
  const [historiqueOuvert, setHistoriqueOuvert] = useState(false)

  const notifier = useCallback((type: 'success' | 'warning' | 'danger' | 'info', title: string, message: string) => {
    try {
      addNotification({
        user_id: user?.id || '',
        type: type === 'info' ? 'info' : type,
        title,
        message,
        canal: 'in_app',
      })
    } catch { /* notification best-effort */ }
  }, [addNotification, user?.id])

  const rechargerDecisions = useCallback(async () => {
    try {
      const res = await chargerDecisionsAudit()
      setDecisions(res.decisions)
      setModePersistance(res.mode)
      setErreurPersistance(res.erreur)
    } catch (e) {
      setErreurPersistance(e instanceof Error ? e.message : 'Erreur')
    } finally {
      setDecisionsChargees(true)
    }
  }, [])

  useEffect(() => {
    let actif = true
    Promise.resolve()
      .then(() => ensureKitDocumentContents?.())
      .catch(() => {})
      .finally(() => { if (actif) setChargement(false) })
    rechargerDecisions()
    return () => { actif = false }
  }, [ensureKitDocumentContents, rechargerDecisions])

  const dateRef = useMemo(() => normaliserDateReference(dateReference), [dateReference])

  const audit = useMemo(
    () => auditerChecklists(documents, masterChecklists, { date_reference: dateRef }),
    [documents, masterChecklists, dateRef],
  )

  // Persiste les propositions en base (sans écraser les décisions existantes).
  useEffect(() => {
    if (!decisionsChargees || audit.propositions.length === 0) return
    enregistrerPropositionsAudit(audit.propositions, audit.dateReference, modePersistance).catch(() => {})
  }, [audit.propositions, audit.dateReference, modePersistance, decisionsChargees])

  const decisionParCle = useMemo(() => {
    const map = new Map<string, DecisionAuditChecklist>()
    for (const d of decisions) {
      if (d && d.proposition_id && d.empreinte) {
        map.set(cleDecisionAudit(d.proposition_id, d.empreinte), d)
      }
    }
    return map
  }, [decisions])

  const propositionsStatuees = useMemo<PropositionStatuee[]>(() => {
    return audit.propositions.map(proposition => {
      const cle = cleDecisionAudit(proposition.id, proposition.empreinte)
      const decision = decisionParCle.get(cle)
      const statut = decision?.statut || 'a_examiner'
      const apresEffectif = statut === 'ajustee' && decision?.apres_ajuste
        ? decision.apres_ajuste
        : proposition.apres
      return { proposition, cle, decision, statut, apresEffectif }
    })
  }, [audit.propositions, decisionParCle])

  const typesDisponibles = useMemo(() => {
    const types = new Set<string>()
    for (const p of audit.propositions) types.add(p.typeConstat)
    for (const c of audit.constats) types.add(c.type)
    return [...types].sort((a, b) => (LABEL_TYPE[a as TypeFindingAudit] || a).localeCompare(LABEL_TYPE[b as TypeFindingAudit] || b, 'fr'))
  }, [audit.propositions, audit.constats])

  const propositionsFiltrees = useMemo(() => {
    return propositionsStatuees.filter(x => {
      if (filtreTemplate !== 'tous' && x.proposition.templateId !== filtreTemplate) return false
      if (filtreGravite !== 'tous' && x.proposition.gravite !== filtreGravite) return false
      if (filtreType !== 'tous' && x.proposition.typeConstat !== filtreType) return false
      if (filtreStatut !== 'tous' && x.statut !== filtreStatut) return false
      if (x.statut === 'refusee' && !afficherRefusees && filtreStatut !== 'refusee') return false
      return true
    })
  }, [propositionsStatuees, filtreTemplate, filtreGravite, filtreType, filtreStatut, afficherRefusees])

  const constatsFiltres = useMemo(() => {
    return audit.constats.filter(c => {
      if (filtreTemplate !== 'tous' && c.templateId !== filtreTemplate) return false
      if (filtreGravite !== 'tous' && c.gravite !== filtreGravite) return false
      if (filtreType !== 'tous' && c.type !== filtreType) return false
      return true
    })
  }, [audit.constats, filtreTemplate, filtreGravite, filtreType])

  const propositionsParTemplate = useMemo(() => {
    const map = new Map<string, PropositionStatuee[]>()
    for (const x of propositionsStatuees) {
      const liste = map.get(x.proposition.templateId)
      if (liste) liste.push(x)
      else map.set(x.proposition.templateId, [x])
    }
    return map
  }, [propositionsStatuees])

  const nbAExaminer = propositionsStatuees.filter(x => x.statut === 'a_examiner').length
  const nbRefusees = propositionsStatuees.filter(x => x.statut === 'refusee').length
  const nbValideesAAppliquer = propositionsStatuees.filter(x => x.statut === 'acceptee' || x.statut === 'ajustee').length
  const nbAppliquees = decisions.filter(d => d.statut === 'appliquee').length
  const refuseesMasquees = propositionsStatuees.filter(x => x.statut === 'refusee').length

  const scoreGlobal = audit.scoreGlobal
  const classeScore = scoreGlobal >= 85 ? 'text-success' : scoreGlobal >= 70 ? 'text-warning' : 'text-danger'
  const classeBadgeScore = scoreGlobal >= 85 ? 'success' : scoreGlobal >= 70 ? 'warning' : 'danger'

  const basculerSelection = (cle: string) => {
    setSelection(prev => {
      const suivante = new Set(prev)
      if (suivante.has(cle)) suivante.delete(cle)
      else suivante.add(cle)
      return suivante
    })
  }

  const selectionnerTout = () => {
    setSelection(prev => {
      const suivante = new Set(prev)
      const cles = propositionsFiltrees
        .filter(x => x.statut !== 'appliquee')
        .map(x => x.cle)
      const toutSelectionne = cles.length > 0 && cles.every(cle => suivante.has(cle))
      if (toutSelectionne) cles.forEach(cle => suivante.delete(cle))
      else cles.forEach(cle => suivante.add(cle))
      return suivante
    })
  }

  const enregistrerDecisionEtMaj = async (
    proposition: PropositionAudit,
    statut: 'acceptee' | 'ajustee' | 'refusee',
    options?: { apresAjuste?: string; motif?: string },
  ): Promise<DecisionAuditChecklist | null> => {
    try {
      const res = await enregistrerDecisionAudit({
        proposition,
        statut,
        apresAjuste: options?.apresAjuste,
        motifDecision: options?.motif,
        dateReference: audit.dateReference,
        mode: modePersistance,
      })
      setModePersistance(res.mode)
      setDecisions(prev => {
        const cle = cleDecisionAudit(proposition.id, proposition.empreinte)
        const sans = prev.filter(d => cleDecisionAudit(d.proposition_id, d.empreinte) !== cle)
        return [...sans, res.decision]
      })
      if (res.erreur) {
        notifier('warning', 'Décision enregistrée localement', `Base indisponible (${res.erreur}). La décision est conservée dans ce navigateur.`)
      }
      return res.decision
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Erreur inconnue'
      setErreurAction(message)
      notifier('danger', 'Échec de l’enregistrement', message)
      return null
    }
  }

  const handleAccepter = async (p: PropositionAudit) => {
    setErreurAction(null)
    const decision = await enregistrerDecisionEtMaj(p, 'acceptee', {})
    if (decision) {
      setEditionCle(null)
      setRefusCle(null)
    }
  }

  const ouvrirAjustement = (x: PropositionStatuee) => {
    setRefusCle(null)
    setEditionCle(x.cle)
    setTexteAjuste(x.apresEffectif || x.proposition.apres)
    setMotifAjustement(x.decision?.motif_decision || '')
  }

  const enregistrerAjustement = async (p: PropositionAudit) => {
    setErreurAction(null)
    if (!texteAjuste.trim()) {
      setErreurAction('La valeur ajustée ne peut pas être vide.')
      return
    }
    const decision = await enregistrerDecisionEtMaj(p, 'ajustee', {
      apresAjuste: texteAjuste,
      motif: motifAjustement,
    })
    if (decision) {
      setEditionCle(null)
      setTexteAjuste('')
      setMotifAjustement('')
    }
  }

  const ouvrirRefus = (x: PropositionStatuee) => {
    setEditionCle(null)
    setRefusCle(x.cle)
    setMotifRefus(x.decision?.motif_decision || '')
  }

  const enregistrerRefus = async (p: PropositionAudit) => {
    setErreurAction(null)
    const decision = await enregistrerDecisionEtMaj(p, 'refusee', { motif: motifRefus })
    if (decision) {
      setRefusCle(null)
      setMotifRefus('')
    }
  }

  const handleLot = async (statut: 'acceptee' | 'refusee') => {
    const cibles = propositionsFiltrees.filter(x => selection.has(x.cle) && x.statut !== 'appliquee')
    if (cibles.length === 0) return
    setErreurAction(null)
    setLotEnCours(true)
    const majs: DecisionAuditChecklist[] = []
    for (const x of cibles) {
      const decision = await enregistrerDecisionEtMaj(x.proposition, statut, statut === 'refusee' ? { motif: motifLot } : { motif: motifLot })
      if (decision) majs.push(decision)
    }
    setDecisions(prev => {
      const cles = new Set(majs.map(d => cleDecisionAudit(d.proposition_id, d.empreinte)))
      return [...prev.filter(d => !cles.has(cleDecisionAudit(d.proposition_id, d.empreinte))), ...majs]
    })
    setSelection(new Set())
    setMotifLot('')
    setLotEnCours(false)
    notifier(
      'success',
      statut === 'acceptee' ? 'Sélection acceptée' : 'Sélection refusée',
      `${majs.length} proposition(s) ${statut === 'acceptee' ? 'acceptée(s)' : 'refusée(s)'}. Utilisez « Appliquer » pour créer une version brouillon.`,
    )
  }

  const handleAppliquer = async (templateId: string) => {
    const conforme = propositionsStatuees
      .filter(x => x.proposition.templateId === templateId && (x.statut === 'acceptee' || x.statut === 'ajustee'))
    if (conforme.length === 0) return
    setErreurAction(null)
    setApplicationEnCours(templateId)
    try {
      const res = await appliquerPropositionsAcceptees({
        templateId,
        modifications: conforme.map(x => ({
          proposition: x.proposition,
          apresEffectif: x.apresEffectif,
          statutDecision: x.statut === 'ajustee' ? 'ajustee' : 'acceptee',
        })),
        dateReference: audit.dateReference,
        mode: modePersistance,
      })
      if (!res.ok || !res.hierarchy) {
        const message = res.error || 'Application impossible.'
        setErreurAction(message)
        notifier('danger', 'Application impossible', message)
        return
      }
      synchroniserTemplateApresApplication(templateId, res.hierarchy)
      try {
        const { loadTemplatesFromSupabase } = await import('@/lib/services/checklistTemplateService')
        await loadTemplatesFromSupabase()
      } catch { /* le store local est déjà synchronisé */ }
      await rechargerDecisions()
      notifier(
        'success',
        'Nouvelle version brouillon créée',
        `${templateId} : version ${res.version} (ancienne ${res.versionPrecedente || '—'} archivée). Le template brouillon est actif mais NON publié : vérifiez-le puis publiez-le.`,
      )
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Erreur inconnue'
      setErreurAction(message)
      notifier('danger', 'Échec de l’application', message)
    } finally {
      setApplicationEnCours(null)
    }
  }

  const le = (iso?: string | null) => {
    if (!iso) return '—'
    const d = new Date(iso)
    if (Number.isNaN(d.getTime())) return iso
    return d.toLocaleString('fr-FR')
  }

  return (
    <div className="space-y-6 animate-fade-up">
      <Card
        icon={<ClipboardList className="w-4 h-4 text-brand" />}
        title="Audit de conformité des checklists"
        badge={(
          <span className={`badge ${classeBadgeScore}`}>
            Score global {scoreGlobal}/100
          </span>
        )}
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <p className="text-sm text-foreground max-w-3xl">
              Audit item par item des templates à la date de référence : références réglementaires
              (en vigueur, périmées, à venir, échéances), qualité des questions, directives SA/NS,
              impact des bascules et couverture documentaire. Chaque correction est une
              <strong> proposition</strong> à accepter, ajuster ou refuser — aucun template n’est
              modifié sans validation, et aucune publication n’est automatique.
            </p>
            <label className="text-xs text-foreground">
              <span className="block mb-1 text-muted-foreground">Date de référence (surveillance ou simulation)</span>
              <input
                type="date"
                aria-label="Date de référence de l’audit de conformité"
                value={dateReference}
                onChange={e => setDateReference(e.target.value || aujourdhuiIso())}
                className="form-input text-sm"
              />
            </label>
          </div>

          {chargement && (
            <p className="text-xs text-muted-foreground">Chargement des textes intégraux des documents…</p>
          )}

          {decisionsChargees && modePersistance === 'local' && (
            <div className="flex items-start gap-2 rounded-lg border border-border bg-warning-soft p-3 text-xs text-foreground">
              <AlertTriangle className="w-4 h-4 shrink-0 text-warning mt-0.5" />
              <span>
                Persistance locale uniquement : la table <code>checklist_audit_propositions</code> n’est pas
                accessible ({erreurPersistance || 'lot SQL 04 non exécuté sur cet environnement'}). Les décisions
                sont conservées dans ce navigateur ; exécutez le lot SQL 04 pour la traçabilité partagée.
              </span>
            </div>
          )}

          {erreurAction && (
            <div className="flex items-start gap-2 rounded-lg border border-border bg-danger-soft p-3 text-xs text-foreground">
              <AlertTriangle className="w-4 h-4 shrink-0 text-danger mt-0.5" />
              <span>{erreurAction}</span>
            </div>
          )}

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-lg bg-brand-soft p-3 text-center">
              <p className="text-xs text-muted-foreground">Score de conformité</p>
              <p className={`text-2xl font-bold ${classeScore}`}>{scoreGlobal}<span className="text-sm font-medium text-muted-foreground">/100</span></p>
              <p className="text-[11px] text-muted-foreground">
                {audit.templatesAnalyses} template{audit.templatesAnalyses > 1 ? 's' : ''} · {audit.totalItems} item{audit.totalItems > 1 ? 's' : ''}
              </p>
            </div>
            <div className="rounded-lg bg-warning-soft p-3 text-center">
              <p className="text-xs text-muted-foreground">Propositions à examiner</p>
              <p className="text-2xl font-bold text-foreground">{nbAExaminer}</p>
              <p className="text-[11px] text-muted-foreground">
                {audit.propositions.length} proposition{audit.propositions.length > 1 ? 's' : ''} · {audit.constats.length} constat{audit.constats.length > 1 ? 's' : ''}
              </p>
            </div>
            <div className="rounded-lg bg-danger-soft p-3 text-center">
              <p className="text-xs text-muted-foreground">Critiques</p>
              <p className="text-2xl font-bold text-danger">{audit.parGravite.critique}</p>
              <p className="text-[11px] text-muted-foreground">
                dont {propositionsStatuees.filter(x => x.proposition.gravite === 'critique').length} proposition(s)
              </p>
            </div>
            <div className="rounded-lg bg-brand-soft p-3 text-center">
              <p className="text-xs text-muted-foreground">Décisions</p>
              <p className="text-2xl font-bold text-brand">{nbValideesAAppliquer}</p>
              <p className="text-[11px] text-muted-foreground">
                validée(s) à appliquer · {nbAppliquees} appliquée(s) · {nbRefusees} refusée(s)
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
            <label className="text-xs text-foreground">
              <span className="block mb-1 text-muted-foreground">Template</span>
              <select
                aria-label="Filtrer par template"
                value={filtreTemplate}
                onChange={e => setFiltreTemplate(e.target.value)}
                className="form-input text-sm w-full"
              >
                <option value="tous">Tous les templates ({audit.templatesAnalyses})</option>
                {audit.parTemplate.map(t => (
                  <option key={t.templateId} value={t.templateId}>
                    {t.templateId} — score {t.score}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs text-foreground">
              <span className="block mb-1 text-muted-foreground">Gravité</span>
              <select
                aria-label="Filtrer par gravité"
                value={filtreGravite}
                onChange={e => setFiltreGravite(e.target.value)}
                className="form-input text-sm w-full"
              >
                <option value="tous">Toutes ({audit.propositions.length + audit.constats.length})</option>
                {(['critique', 'haute', 'moyenne', 'basse'] as GraviteAudit[]).map(g => (
                  <option key={g} value={g}>{LABEL_GRAVITE[g]} ({audit.parGravite[g]})</option>
                ))}
              </select>
            </label>
            <label className="text-xs text-foreground">
              <span className="block mb-1 text-muted-foreground">Type de constat</span>
              <select
                aria-label="Filtrer par type de constat"
                value={filtreType}
                onChange={e => setFiltreType(e.target.value)}
                className="form-input text-sm w-full"
              >
                <option value="tous">Tous les types ({typesDisponibles.length})</option>
                {typesDisponibles.map(type => (
                  <option key={type} value={type}>
                    {LABEL_TYPE[type as TypeFindingAudit] || type}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs text-foreground">
              <span className="block mb-1 text-muted-foreground">Statut des propositions</span>
              <select
                aria-label="Filtrer par statut"
                value={filtreStatut}
                onChange={e => setFiltreStatut(e.target.value)}
                className="form-input text-sm w-full"
              >
                <option value="tous">Tous les statuts</option>
                <option value="a_examiner">À examiner</option>
                <option value="acceptee">Acceptées</option>
                <option value="ajustee">Ajustées</option>
                <option value="refusee">Refusées</option>
                <option value="appliquee">Appliquées</option>
              </select>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs text-foreground">
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={afficherRefusees}
                onChange={e => setAfficherRefusees(e.target.checked)}
              />
              Afficher les propositions refusées ({refuseesMasquees})
            </label>
            {chargement && (
              <span className="inline-flex items-center gap-1 text-muted-foreground">
                <RefreshCw className="w-3.5 h-3.5 animate-spin" /> textes en cours de chargement
              </span>
            )}
          </div>

          {audit.templatesAnalyses === 0 && !chargement && (
            <p className="rounded-lg border border-border p-3 text-sm text-foreground">
              Aucun template de checklist chargé. Importez ou rechargez les templates dans l’onglet « Templates ».
            </p>
          )}
        </div>
      </Card>

      {audit.parTemplate.length > 0 && (
        <Card
          icon={<Layers className="w-4 h-4 text-brand" />}
          title="Synthèse par template"
          badge={<span className="badge outline">{audit.parTemplate.length} template(s)</span>}
        >
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-2">
            {audit.parTemplate.map(t => {
              const propsTemplate = propositionsParTemplate.get(t.templateId) || []
              const aAppliquer = propsTemplate.filter(x => x.statut === 'acceptee' || x.statut === 'ajustee').length
              const badgeScore = t.score >= 85 ? 'success' : t.score >= 70 ? 'warning' : 'danger'
              const actif = filtreTemplate === t.templateId
              return (
                <div
                  key={t.templateId}
                  className={`rounded-lg border p-3 space-y-2 ${actif ? 'border-brand bg-brand-soft' : 'border-border'}`}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setFiltreTemplate(actif ? 'tous' : t.templateId)}
                      className="text-sm font-semibold text-foreground hover:text-brand text-left"
                      title="Filtrer sur ce template"
                    >
                      {t.templateId}
                    </button>
                    <span className={`badge ${badgeScore}`}>Score {t.score}</span>
                    <span className="badge outline">{t.nbItems} items</span>
                    <span className="badge outline">{t.nbPropositions} prop.</span>
                    <span className="badge outline">{t.nbConstats} constats</span>
                    {t.parGravite.critique > 0 && (
                      <span className="badge danger">{t.parGravite.critique} critique(s)</span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {(['critique', 'haute', 'moyenne', 'basse'] as GraviteAudit[])
                      .filter(g => t.parGravite[g] > 0)
                      .map(g => (
                        <span key={g} className={`badge ${BADGE_GRAVITE[g]}`}>
                          {t.parGravite[g]} {LABEL_GRAVITE[g].toLowerCase()}
                        </span>
                      ))}
                    {aAppliquer > 0 && (
                      <button
                        type="button"
                        className="btn btn-sm btn-primary gap-1.5 ml-auto"
                        disabled={applicationEnCours !== null || lotEnCours}
                        onClick={() => handleAppliquer(t.templateId)}
                      >
                        {applicationEnCours === t.templateId
                          ? <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                          : <Play className="w-3.5 h-3.5" />}
                        Appliquer ({aAppliquer}) — nouvelle version brouillon
                      </button>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
          {nbValideesAAppliquer > 0 && (
            <p className="mt-3 text-xs text-muted-foreground">
              Un clic sur « Appliquer » crée une nouvelle version <strong>brouillon</strong> du template (l’ancienne
              version est archivée). Aucune publication automatique : vérifiez la version brouillon puis publiez-la.
            </p>
          )}
        </Card>
      )}

      <Card
        icon={<Target className="w-4 h-4 text-brand" />}
        title="Modifications proposées"
        badge={(
          <span className={`badge ${propositionsFiltrees.length > 0 ? 'warning' : 'success'}`}>
            {propositionsFiltrees.length} proposition{propositionsFiltrees.length > 1 ? 's' : ''} affichée{propositionsFiltrees.length > 1 ? 's' : ''}
          </span>
        )}
      >
        <div className="space-y-3">
          {propositionsFiltrees.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border p-2.5">
              <button type="button" className="btn btn-sm btn-secondary" onClick={selectionnerTout}>
                {propositionsFiltrees.filter(x => x.statut !== 'appliquee').length > 0
                  && propositionsFiltrees.filter(x => x.statut !== 'appliquee').every(x => selection.has(x.cle))
                  ? 'Tout désélectionner'
                  : 'Tout sélectionner'}
              </button>
              <span className="text-xs text-muted-foreground">{selection.size} sélectionnée(s)</span>
              <input
                type="text"
                aria-label="Motif commun pour le traitement par lot"
                placeholder="Motif (optionnel) pour le lot"
                value={motifLot}
                onChange={e => setMotifLot(e.target.value)}
                className="form-input text-xs flex-1 min-w-[180px]"
              />
              <button
                type="button"
                className="btn btn-sm btn-success gap-1.5"
                disabled={selection.size === 0 || lotEnCours}
                onClick={() => handleLot('acceptee')}
              >
                <Check className="w-3.5 h-3.5" /> Accepter la sélection
              </button>
              <button
                type="button"
                className="btn btn-sm btn-secondary gap-1.5 text-danger"
                disabled={selection.size === 0 || lotEnCours}
                onClick={() => handleLot('refusee')}
              >
                <X className="w-3.5 h-3.5" /> Refuser la sélection
              </button>
            </div>
          )}

          {propositionsFiltrees.length === 0 ? (
            <div className="flex items-center gap-2 text-xs font-medium text-success">
              <CheckCircle2 className="w-4 h-4" />
              Aucune proposition ne correspond aux filtres — les checklists analysées sont cohérentes sur ce périmètre.
            </div>
          ) : (
            <div className="space-y-3">
              {propositionsFiltrees.map(x => {
                const { proposition: p, cle, decision, statut, apresEffectif } = x
                const estAppliquer = statut === 'appliquee'
                const ajustee = statut === 'ajustee' && apresEffectif !== p.apres
                const sourceLignes = lignesSource(p.source)
                const enEdition = editionCle === cle
                const enRefus = refusCle === cle
                return (
                  <div key={cle} className="rounded-lg border border-border p-3 space-y-2.5">
                    <div className="flex flex-wrap items-start gap-2">
                      <input
                        type="checkbox"
                        aria-label={`Sélectionner la proposition ${p.id}`}
                        checked={selection.has(cle)}
                        disabled={estAppliquer}
                        onChange={() => basculerSelection(cle)}
                        className="mt-1"
                      />
                      <div className="flex-1 min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-[11px] font-semibold text-foreground">{p.templateId}</span>
                          <span className="badge outline">Item {p.itemNumero || p.itemId}</span>
                          <span className={`badge ${BADGE_GRAVITE[p.gravite]}`}>{LABEL_GRAVITE[p.gravite]}</span>
                          <span className="badge neutral">{LABEL_TYPE[p.typeConstat]}</span>
                          <span className="badge outline">{LABEL_CHAMP[p.champ]}</span>
                          <span className={`badge ${BADGE_STATUT[statut] || 'outline'}`}>
                            {LABEL_STATUT[statut] || statut}
                            {decision?.version_template_appliquee ? ` · v${decision.version_template_appliquee}` : ''}
                          </span>
                          <span className="badge neutral" title="Origine de la proposition">
                            {p.origine === 'ia' ? 'IA' : 'Règle'}
                          </span>
                        </div>
                        <p className="text-xs text-foreground">{p.motif}</p>
                        {(p.domaine || p.source.documentNom || sourceLignes.length > 0) && (
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
                            {p.domaine && <span>Domaine : {p.domaine}</span>}
                            {sourceLignes.map((ligne, idx) => (
                              <span key={idx}>{ligne}</span>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-2">
                      <div className="rounded border border-border p-2 space-y-1">
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Actuel</p>
                        <p className="text-xs text-foreground whitespace-pre-wrap break-words">
                          {p.avant || <span className="italic text-muted-foreground">(vide)</span>}
                        </p>
                      </div>
                      <div className={`rounded border p-2 space-y-1 ${ajustee ? 'border-brand bg-brand-soft/40' : 'border-border'}`}>
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                          {ajustee ? 'Proposé — ajusté par l’inspecteur' : 'Proposé'}
                        </p>
                        <p className="text-xs text-foreground whitespace-pre-wrap break-words">
                          {apresEffectif || <span className="italic text-muted-foreground">(vide)</span>}
                        </p>
                        {ajustee && (
                          <p className="text-[11px] text-muted-foreground">
                            Proposition initiale : <span className="break-words">{p.apres}</span>
                          </p>
                        )}
                      </div>
                    </div>

                    {decision?.motif_decision && (
                      <p className="text-[11px] text-foreground">
                        <span className="font-semibold">Motif de décision :</span> {decision.motif_decision}
                      </p>
                    )}
                    {decision && (decision.decide_par_nom || decision.decide_le) && (
                      <p className="text-[11px] text-muted-foreground">
                        Décision enregistrée{decision.decide_par_nom ? ` par ${decision.decide_par_nom}` : ''} le {le(decision.decide_le)}.
                        {decision.applique_le ? ` Appliquée le ${le(decision.applique_le)}${decision.applique_par ? ` par ${decision.applique_par}` : ''}.` : ''}
                      </p>
                    )}

                    {!estAppliquer && (
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          className="btn btn-sm btn-success gap-1.5"
                          onClick={() => handleAccepter(p)}
                          disabled={lotEnCours}
                        >
                          <Check className="w-3.5 h-3.5" /> Accepter
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-secondary gap-1.5"
                          onClick={() => ouvrirAjustement(x)}
                          disabled={lotEnCours}
                        >
                          <Pencil className="w-3.5 h-3.5" /> Ajuster
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-secondary gap-1.5 text-danger"
                          onClick={() => ouvrirRefus(x)}
                          disabled={lotEnCours}
                        >
                          <X className="w-3.5 h-3.5" /> Refuser
                        </button>
                      </div>
                    )}

                    {enEdition && (
                      <div className="rounded-lg border border-border bg-muted/20 p-3 space-y-2">
                        <label className="block text-xs font-semibold text-foreground">
                          Valeur ajustée
                          <textarea
                            value={texteAjuste}
                            onChange={e => setTexteAjuste(e.target.value)}
                            rows={3}
                            className="form-input text-sm w-full mt-1"
                          />
                        </label>
                        <label className="block text-xs font-semibold text-foreground">
                          Motif de l’ajustement (optionnel)
                          <input
                            type="text"
                            value={motifAjustement}
                            onChange={e => setMotifAjustement(e.target.value)}
                            className="form-input text-sm w-full mt-1"
                            placeholder="Ex. : formulation retenue par le service"
                          />
                        </label>
                        <div className="flex flex-wrap gap-2">
                          <button type="button" className="btn btn-sm btn-primary gap-1.5" onClick={() => enregistrerAjustement(p)}>
                            <Check className="w-3.5 h-3.5" /> Enregistrer l’ajustement
                          </button>
                          <button type="button" className="btn btn-sm btn-secondary" onClick={() => setEditionCle(null)}>
                            Annuler
                          </button>
                        </div>
                      </div>
                    )}

                    {enRefus && (
                      <div className="rounded-lg border border-border bg-muted/20 p-3 space-y-2">
                        <label className="block text-xs font-semibold text-foreground">
                          Motif du refus (optionnel)
                          <input
                            type="text"
                            value={motifRefus}
                            onChange={e => setMotifRefus(e.target.value)}
                            className="form-input text-sm w-full mt-1"
                            placeholder="Ex. : disposition conservée pour la campagne en préparation"
                          />
                        </label>
                        <p className="text-[11px] text-muted-foreground">
                          Le refus est mémorisé pour cette proposition : elle ne sera pas re-proposée à l’identique.
                        </p>
                        <div className="flex flex-wrap gap-2">
                          <button type="button" className="btn btn-sm btn-primary gap-1.5" onClick={() => enregistrerRefus(p)}>
                            <Check className="w-3.5 h-3.5" /> Confirmer le refus
                          </button>
                          <button type="button" className="btn btn-sm btn-secondary" onClick={() => setRefusCle(null)}>
                            Annuler
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </Card>

      <Card
        icon={<Shield className="w-4 h-4 text-brand" />}
        title="Constats à vérifier (sans proposition automatique)"
        badge={(
          <span className={`badge ${constatsFiltres.length > 0 ? 'warning' : 'success'}`}>
            {constatsFiltres.length} constat{constatsFiltres.length > 1 ? 's' : ''}
          </span>
        )}
      >
        <div className="space-y-2.5">
          {constatsFiltres.length === 0 ? (
            <div className="flex items-center gap-2 text-xs font-medium text-success">
              <CheckCircle2 className="w-4 h-4" />
              Aucun constat complémentaire sur ce périmètre.
            </div>
          ) : (
            <>
              {constatsFiltres.slice(0, limiteConstats).map(c => {
                const lignes = lignesSource(c.source)
                return (
                  <div key={c.id} className="rounded border border-border p-2.5 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[11px] font-semibold text-foreground">{c.templateId}</span>
                      {c.itemNumero && <span className="badge outline">Item {c.itemNumero}</span>}
                      <span className={`badge ${BADGE_GRAVITE[c.gravite]}`}>{LABEL_GRAVITE[c.gravite]}</span>
                      <span className="badge neutral">{LABEL_TYPE[c.type]}</span>
                      {c.source.domaine && <span className="badge outline">Domaine {c.source.domaine}</span>}
                    </div>
                    <p className="text-xs font-semibold text-foreground">{c.titre}</p>
                    <p className="text-xs text-foreground">{c.detail}</p>
                    {lignes.length > 0 && (
                      <p className="text-[11px] text-muted-foreground">{lignes.join(' · ')}</p>
                    )}
                  </div>
                )
              })}
              {constatsFiltres.length > limiteConstats && (
                <button
                  type="button"
                  className="btn btn-sm btn-secondary"
                  onClick={() => setLimiteConstats(n => n + 120)}
                >
                  Afficher 120 constats de plus ({constatsFiltres.length - limiteConstats} restants)
                </button>
              )}
            </>
          )}
        </div>
      </Card>

      <Card
        icon={<History className="w-4 h-4 text-brand" />}
        title="Historique des décisions"
        badge={<span className="badge outline">{decisions.length} décision(s) mémorisée(s)</span>}
      >
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-3 text-xs text-foreground">
            <span className="inline-flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-muted-foreground" />
              Mode : {modePersistance === 'serveur' ? 'base partagée' : 'cache local du navigateur'}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <FileText className="w-3.5 h-3.5 text-muted-foreground" />
              {decisions.filter(d => d.statut === 'acceptee').length} acceptée(s) · {decisions.filter(d => d.statut === 'ajustee').length} ajustée(s) · {decisions.filter(d => d.statut === 'refusee').length} refusée(s) · {decisions.filter(d => d.statut === 'appliquee').length} appliquée(s)
            </span>
            {decisions.length > 0 && (
              <button
                type="button"
                className="btn btn-sm btn-secondary ml-auto"
                onClick={() => setHistoriqueOuvert(v => !v)}
              >
                {historiqueOuvert ? 'Masquer la liste' : 'Afficher la liste'}
              </button>
            )}
          </div>
          {decisions.length === 0 && (
            <p className="text-xs text-muted-foreground">
              Aucune décision enregistrée pour le moment. Acceptez, ajustez ou refusez une proposition : la décision
              est tracée ici (et dans la table <code>checklist_audit_propositions</code> si elle est disponible).
            </p>
          )}
          {historiqueOuvert && decisions.length > 0 && (
            <ul className="space-y-1.5">
              {[...decisions]
                .sort((a, b) => (Date.parse(String(b.updated_at || b.decide_le || '')) || 0) - (Date.parse(String(a.updated_at || a.decide_le || '')) || 0))
                .slice(0, 100)
                .map((d, idx) => {
                  const statut = d.statut as StatutDecisionAudit
                  return (
                    <li key={`${d.proposition_id}|${d.empreinte}|${idx}`} className="rounded border border-border/70 p-2 text-[11px] text-foreground flex flex-wrap items-center gap-2">
                      <span className="font-mono font-semibold">{d.template_id}</span>
                      {d.item_numero && <span className="badge outline">Item {d.item_numero}</span>}
                      {d.champ && <span className="badge outline">{LABEL_CHAMP[d.champ as ChampChecklistModifiable] || d.champ}</span>}
                      <span className={`badge ${BADGE_STATUT[statut] || 'outline'}`}>{LABEL_STATUT[statut] || statut}</span>
                      {d.version_template_appliquee && <span className="badge success">v{d.version_template_appliquee}</span>}
                      <span className="text-muted-foreground">{le(d.decide_le || d.applique_le || d.updated_at)}</span>
                      {d.decide_par_nom && <span className="text-muted-foreground">par {d.decide_par_nom}</span>}
                      {d.motif_decision && <span className="basis-full">Motif : {d.motif_decision}</span>}
                    </li>
                  )
                })}
            </ul>
          )}
        </div>
      </Card>
    </div>
  )
}
