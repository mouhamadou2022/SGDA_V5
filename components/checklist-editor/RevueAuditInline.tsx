'use client'

// Revue d'audit inline dans le studio de checklist.
// Le moteur d'audit propose des corrections champ par champ ; chaque
// proposition est examinée SUR PLACE (Accepter / Ajuster / Refuser), avec le
// champ modifié barré, la proposition, sa justification et sa source à côté.
// Les critères SA/NS/NV/NA et le guide d'évaluation restent visibles autour.
// Aucun écrasement silencieux ni publication automatique : un seul brouillon
// est créé au premier accept puis alimenté par les décisions suivantes.

import React, { useCallback, useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Loader2,
  RefreshCw,
  Shield,
  Sparkles,
  X,
} from 'lucide-react'
import { useAppStore } from '@/lib/store'
import { normaliserDateReference } from '@/lib/temporaliteReglementaire'
import { regrouperHierarchieParDomaine } from '@/lib/checklistRegroupement'
import {
  auditerChecklists,
  cleItemLocalise,
  collecterItemsChecklist,
  detecterSousDomaines,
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
  type ResultatApplicationAudit,
} from '@/lib/services/checklistAuditService'
import type { DecisionAuditChecklist } from '@/lib/datastore'
import type { ChecklistItem, DomaineChecklist } from '@/lib/store'

const LABEL_TYPE_CONSTAT: Partial<Record<TypeFindingAudit, string>> = {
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
  couverture_famille: 'Couverture de famille IT/SOP',
  perimetre_famille: 'Domaine hors périmètre IT/SOP',
  item_manquant: 'Item manquant',
  item_obsolete: 'Item obsolète',
}

const LABEL_CHAMP: Record<ChampChecklistModifiable, string> = {
  reference_reglementaire: 'Référence réglementaire',
  reference_ras14: 'Référence RAS 14',
  point_verification: 'Question',
  description: 'Description',
  directive_sa: 'Critère Satisfaisant',
  directive_ns: 'Critère Non Satisfaisant',
  item: 'Item',
}

const BADGE_GRAVITE: Record<GraviteAudit, string> = {
  critique: 'danger',
  haute: 'warning',
  moyenne: 'primary',
  basse: 'neutral',
}

interface PropositionStatuee {
  proposition: PropositionAudit
  cle: string
  decision?: DecisionAuditChecklist
  statut: string
  apresEffectif: string
}

export interface RevueAuditInlineProps {
  templateId: string
  domaines: DomaineChecklist[]
  dateReference?: string
  onApplied?: (resultat: ResultatApplicationAudit) => void | Promise<void>
}

function aujourdhuiIso(): string {
  return new Date().toISOString().slice(0, 10)
}

function formaterSource(source?: SourcePropositionAudit): string {
  if (!source) return ''
  const morceaux: string[] = []
  if (source.documentNom || source.document) morceaux.push(String(source.documentNom || source.document))
  if (source.identifiant) morceaux.push(`§ ${source.identifiant}`)
  if (source.identifiant_alternative) morceaux.push(`→ ${source.identifiant_alternative}`)
  if (source.date_debut) morceaux.push(`à partir du ${source.date_debut}`)
  if (source.date_fin) morceaux.push(`jusqu'au ${source.date_fin}`)
  if (source.date_transition) morceaux.push(`transition ${source.date_transition}`)
  if (source.message && source.message !== 'echeance_proche') morceaux.push(String(source.message))
  return morceaux.join(' · ')
}

function valeurChamp(item: ChecklistItem, champ: string): string {
  const dyn = item as unknown as Record<string, unknown>
  return String(dyn[champ] ?? '').trim()
}

function libelleChampEffectif(champ: string): string {
  if (champ === 'point_verification' || champ === 'description') return 'Question'
  return LABEL_CHAMP[champ as ChampChecklistModifiable] || champ
}

type BlocRevue =
  | { kind: 'item'; item: ChecklistItem }
  | { kind: 'sdHeader'; nom: string }
  | { kind: 'ssdHeader'; nom: string }

function blocsDuDomaine(domaine: DomaineChecklist): BlocRevue[] {
  const blocs: BlocRevue[] = []
  for (const item of domaine.items || []) blocs.push({ kind: 'item', item })
  for (const sd of domaine.sousDomaines || []) {
    if (sd.nom) blocs.push({ kind: 'sdHeader', nom: sd.nom })
    for (const item of sd.items || []) blocs.push({ kind: 'item', item })
    for (const ssd of sd.sousSousDomaines || []) {
      if (ssd.nom) blocs.push({ kind: 'ssdHeader', nom: ssd.nom })
      for (const item of ssd.items || []) blocs.push({ kind: 'item', item })
    }
  }
  return blocs
}

export default function RevueAuditInline({
  templateId,
  domaines,
  dateReference: dateReferenceInitiale,
  onApplied,
}: RevueAuditInlineProps) {
  const documents = useAppStore(s => s.kitDocuments || [])
  const ensureKitDocumentContents = useAppStore(s => s.ensureKitDocumentContents)
  const addNotification = useAppStore(s => s.addNotification)
  const user = useAppStore(s => s.user)

  const [dateReference, setDateReference] = useState<string>(() => dateReferenceInitiale || aujourdhuiIso())
  const [chargement, setChargement] = useState(true)
  const [decisions, setDecisions] = useState<DecisionAuditChecklist[]>([])
  const [decisionsChargees, setDecisionsChargees] = useState(false)
  const [modePersistance, setModePersistance] = useState<ModePersistanceAudit>('serveur')
  const [erreurPersistance, setErreurPersistance] = useState<string | undefined>()

  const [afficherTout, setAfficherTout] = useState(true)
  const [constatsOuverts, setConstatsOuverts] = useState(false)
  const [domainesOuverts, setDomainesOuverts] = useState<Set<string>>(new Set())

  const [editionCle, setEditionCle] = useState<string | null>(null)
  const [texteAjuste, setTexteAjuste] = useState('')
  const [motifAjustement, setMotifAjustement] = useState('')
  const [refusCle, setRefusCle] = useState<string | null>(null)
  const [motifRefus, setMotifRefus] = useState('')
  const [actionEnCours, setActionEnCours] = useState<string | null>(null)
  const [erreurAction, setErreurAction] = useState<string | null>(null)

  const notifier = useCallback((type: 'success' | 'warning' | 'danger' | 'info', title: string, message: string) => {
    try {
      addNotification({
        user_id: user?.id || '',
        type,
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

  const domainesRevue = useMemo(
    () => (regrouperHierarchieParDomaine(domaines) || domaines) as DomaineChecklist[],
    [domaines],
  )

  const audit = useMemo(
    () => auditerChecklists(documents, { [templateId]: domainesRevue }, { date_reference: dateRef }),
    [documents, domainesRevue, templateId, dateRef],
  )

  // Persiste les propositions en base sans écraser les décisions existantes.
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

  // Propositions d'ajout/suppression d'items persistées (IA ou règle) mais
  // non recalculées par le moteur déterministe : on les réintègre au fil.
  const propositionsMergees = useMemo<PropositionAudit[]>(() => {
    const base = [...audit.propositions]
    const vues = new Set(base.map(p => `${p.id}|${p.empreinte}`))
    for (const d of decisions) {
      if (!d || d.template_id !== templateId) continue
      if (d.type_proposition !== 'ajouter_item' && d.type_proposition !== 'supprimer_item') continue
      if (!d.proposition_id || !d.empreinte) continue
      if (d.statut === 'refusee' || d.statut === 'appliquee' || d.statut === 'obsolete') continue
      const cle = `${d.proposition_id}|${d.empreinte}`
      if (vues.has(cle)) continue
      vues.add(cle)
      const sourceBrute = { ...((d.source || {}) as Record<string, unknown>) }
      const itemCible = sourceBrute.itemCible as (Partial<ChecklistItem> & Record<string, unknown>) | undefined
      delete sourceBrute.itemCible
      const source = sourceBrute as SourcePropositionAudit
      base.push({
        id: d.proposition_id,
        empreinte: d.empreinte,
        templateId: d.template_id,
        itemId: d.item_id || '',
        itemNumero: d.item_numero || '',
        ...(source.domaine ? { domaine: String(source.domaine) } : {}),
        champ: (d.champ || 'item') as ChampChecklistModifiable,
        avant: d.avant || '',
        apres: d.apres || '',
        type: d.type_proposition as PropositionAudit['type'],
        typeConstat: (d.type_constat || (d.type_proposition === 'ajouter_item' ? 'item_manquant' : 'item_obsolete')) as TypeFindingAudit,
        gravite: (d.gravite || 'moyenne') as GraviteAudit,
        motif: d.motif || '',
        source,
        origine: d.origine === 'ia' ? 'ia' : 'regle',
        cible: `item:${d.type_proposition}:${d.item_id || d.item_numero || d.proposition_id}`,
        ...(itemCible ? { itemCible } : {}),
      })
    }
    return base
  }, [audit.propositions, decisions, templateId])

  const itemsParId = useMemo(() => {
    const map = new Map<string, { item: ChecklistItem; domaine: string }>()
    for (const l of collecterItemsChecklist(domainesRevue)) {
      if (l.item?.id) map.set(String(l.item.id), { item: l.item, domaine: l.domaine })
    }
    return map
  }, [domainesRevue])

  const propositionsStatuees = useMemo<PropositionStatuee[]>(() => {
    return propositionsMergees.map(proposition => {
      const cle = cleDecisionAudit(proposition.id, proposition.empreinte)
      const decision = decisionParCle.get(cle)
      const statut = decision?.statut || 'a_examiner'
      const apresEffectif = statut === 'ajustee' && decision?.apres_ajuste
        ? decision.apres_ajuste
        : proposition.apres
      return { proposition, cle, decision, statut, apresEffectif }
    })
  }, [propositionsMergees, decisionParCle])

  const propositionsVisibles = useMemo<PropositionStatuee[]>(() => {
    return propositionsStatuees.filter(x => {
      if (x.statut === 'refusee' || x.statut === 'appliquee' || x.statut === 'obsolete') return false
      const p = x.proposition
      if (p.type === 'supprimer_item') {
        return !!p.itemId && itemsParId.has(p.itemId)
      }
      if (p.type === 'ajouter_item') return true
      const localise = p.itemId ? itemsParId.get(p.itemId) : undefined
      if (!localise) return false
      const champ = p.champ === 'reference_ras14' && !valeurChamp(localise.item, 'reference_ras14')
        ? 'reference_reglementaire'
        : p.champ
      const champDyn = (champ === 'reference_reglementaire' || champ === 'reference_ras14')
        ? (valeurChamp(localise.item, 'reference_reglementaire') || valeurChamp(localise.item, 'reference_ras14'))
        : valeurChamp(localise.item, champ)
      // Valeur déjà conforme (appliquée ou corrigée à la main) : on n'affiche plus rien.
      if (champDyn.trim() === String(x.apresEffectif || '').trim()) return false
      return true
    })
  }, [propositionsStatuees, itemsParId])

  const parItem = useMemo(() => {
    const map = new Map<string, PropositionStatuee[]>()
    for (const x of propositionsVisibles) {
      const id = x.proposition.itemId
      if (!id) continue
      const liste = map.get(id) || []
      liste.push(x)
      map.set(id, liste)
    }
    return map
  }, [propositionsVisibles])

  const ajoutsParDomaine = useMemo(() => {
    const map = new Map<string, PropositionStatuee[]>()
    for (const x of propositionsVisibles) {
      if (x.proposition.type !== 'ajouter_item') continue
      const cible = String(x.proposition.domaine || x.proposition.source?.domaine || '').toUpperCase()
      const dom = domainesRevue.find(d => {
        const nom = String(d.nom || d.code || '').toUpperCase()
        return nom && cible && (nom === cible || nom.includes(cible) || cible.includes(nom))
      }) || domainesRevue[0]
      const key = dom ? String(dom.id || dom.nom) : '__hors__'
      const liste = map.get(key) || []
      liste.push(x)
      map.set(key, liste)
    }
    return map
  }, [propositionsVisibles, domainesRevue])

  const headers = useMemo(() => detecterSousDomaines(domainesRevue), [domainesRevue])

  const famille = useMemo(() => String(templateId || '').split('_')[0].toUpperCase(), [templateId])
  const constatsTemplate = useMemo(() => {
    const propre = audit.constats.filter(c => c.templateId === templateId || c.templateId === `FAMILLE_${famille}`)
    const ordre: Record<GraviteAudit, number> = { critique: 0, haute: 1, moyenne: 2, basse: 3 }
    return propre.sort((a, b) => ordre[a.gravite] - ordre[b.gravite])
  }, [audit.constats, templateId, famille])

  const syntheseTemplate = useMemo(
    () => audit.parTemplate.find(t => t.templateId === templateId),
    [audit.parTemplate, templateId],
  )
  const score = syntheseTemplate?.score ?? audit.scoreGlobal
  const classeBadgeScore = score >= 85 ? 'success' : score >= 70 ? 'warning' : 'danger'

  const nbEnAttente = propositionsVisibles.length
  const nbCritiques = propositionsVisibles.filter(x => x.proposition.gravite === 'critique').length

  const appliquerUne = async (
    x: PropositionStatuee,
    statutDecision: 'acceptee' | 'ajustee',
    apresEffectif?: string,
    motifDecision?: string,
  ) => {
    setErreurAction(null)
    setActionEnCours(x.cle)
    try {
      const res = await appliquerPropositionsAcceptees({
        templateId,
        modifications: [{
          proposition: x.proposition,
          ...(apresEffectif !== undefined ? { apresEffectif } : {}),
          statutDecision,
          ...(motifDecision && motifDecision.trim() ? { motifDecision: motifDecision.trim() } : {}),
        }],
        dateReference: audit.dateReference,
        mode: modePersistance,
        hierarchieActuelle: domaines,
      })
      if (!res.ok || !res.hierarchy) {
        const message = res.error || 'Application impossible.'
        setErreurAction(message)
        notifier('danger', 'Application impossible', message)
        return
      }
      synchroniserTemplateApresApplication(templateId, res.hierarchy)
      await rechargerDecisions()
      if (onApplied) await onApplied(res)
      setEditionCle(null)
      setTexteAjuste('')
      setMotifAjustement('')
      setRefusCle(null)
      setMotifRefus('')
      if (res.brouillonCree) {
        notifier(
          'success',
          'Brouillon créé',
          `Version ${res.version} en brouillon (ancienne ${res.versionPrecedente || '—'} archivée). Le planning et la surveillance continuent d'utiliser la version publiée jusqu'à votre publication manuelle.`,
        )
      } else {
        notifier(
          'success',
          statutDecision === 'ajustee' ? 'Proposition ajustée et appliquée' : 'Proposition acceptée et appliquée',
          `Brouillon ${res.version} mis à jour.`,
        )
      }
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Erreur inconnue'
      setErreurAction(message)
      notifier('danger', 'Échec de l’application', message)
    } finally {
      setActionEnCours(null)
    }
  }

  const handleAccepter = (x: PropositionStatuee) => {
    void appliquerUne(x, 'acceptee')
  }

  const ouvrirAjustement = (x: PropositionStatuee) => {
    setRefusCle(null)
    setEditionCle(x.cle)
    setTexteAjuste(x.apresEffectif || x.proposition.apres)
    setMotifAjustement(x.decision?.motif_decision || '')
  }

  const enregistrerAjustement = (x: PropositionStatuee) => {
    if (!texteAjuste.trim()) {
      setErreurAction('La valeur ajustée ne peut pas être vide.')
      return
    }
    void appliquerUne(x, 'ajustee', texteAjuste, motifAjustement)
  }

  const ouvrirRefus = (x: PropositionStatuee) => {
    setEditionCle(null)
    setRefusCle(x.cle)
    setMotifRefus(x.decision?.motif_decision || '')
  }

  const enregistrerRefus = async (x: PropositionStatuee) => {
    setErreurAction(null)
    setActionEnCours(x.cle)
    try {
      const res = await enregistrerDecisionAudit({
        proposition: x.proposition,
        statut: 'refusee',
        motifDecision: motifRefus,
        dateReference: audit.dateReference,
        mode: modePersistance,
      })
      setModePersistance(res.mode)
      setDecisions(prev => {
        const cle = cleDecisionAudit(x.proposition.id, x.proposition.empreinte)
        return [
          ...prev.filter(d => cleDecisionAudit(d.proposition_id, d.empreinte) !== cle),
          res.decision,
        ]
      })
      setRefusCle(null)
      setMotifRefus('')
      notifier('info', 'Proposition refusée', 'La décision est mémorisée : cette proposition ne sera plus relancée.')
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Erreur inconnue'
      setErreurAction(message)
      notifier('danger', 'Échec de l’enregistrement', message)
    } finally {
      setActionEnCours(null)
    }
  }

  const domaineEstOuvert = (id: string) => domainesOuverts.size === 0 || domainesOuverts.has(id)

  const basculerDomaine = (id: string) => {
    setDomainesOuverts(prev => {
      const next = new Set(prev)
      if (next.size === 0) {
        for (const d of domainesRevue) {
          const did = String(d.id || d.nom)
          if (did !== id) next.add(did)
        }
        // id reste ouvert (absent du set fermé)
      } else if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const rendreActions = (x: PropositionStatuee) => {
    const enCours = actionEnCours === x.cle
    // Une seule application à la fois : évite deux créations de brouillon concurrentes.
    const bloque = actionEnCours !== null
    if (editionCle === x.cle) {
      return (
        <div className="mt-2 space-y-1.5 rounded-md border border-brand/25 bg-white/70 p-2">
          {x.proposition.type !== 'supprimer_item' && (
            <textarea
              aria-label="Valeur ajustée"
              value={texteAjuste}
              onChange={e => setTexteAjuste(e.target.value)}
              rows={2}
              className="form-input w-full text-xs"
            />
          )}
          <input
            aria-label="Motif de l'ajustement"
            value={motifAjustement}
            onChange={e => setMotifAjustement(e.target.value)}
            placeholder="Motif de l'ajustement (optionnel)"
            className="form-input w-full text-xs"
          />
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => enregistrerAjustement(x)}
              disabled={bloque}
              className="btn btn-sm btn-primary gap-1"
            >
              {enCours ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />}
              Valider l'ajustement
            </button>
            <button
              type="button"
              onClick={() => { setEditionCle(null); setTexteAjuste(''); setMotifAjustement('') }}
              className="btn btn-sm btn-secondary"
            >
              Annuler
            </button>
          </div>
        </div>
      )
    }
    if (refusCle === x.cle) {
      return (
        <div className="mt-2 space-y-1.5 rounded-md border border-danger/25 bg-white/70 p-2">
          <input
            aria-label="Motif du refus"
            value={motifRefus}
            onChange={e => setMotifRefus(e.target.value)}
            placeholder="Motif du refus (mémorisé avec la décision)"
            className="form-input w-full text-xs"
          />
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => void enregistrerRefus(x)}
              disabled={bloque}
              className="btn btn-sm btn-secondary gap-1 text-danger"
            >
              {enCours ? <Loader2 className="w-3 h-3 animate-spin" /> : <X className="w-3 h-3" />}
              Confirmer le refus
            </button>
            <button
              type="button"
              onClick={() => { setRefusCle(null); setMotifRefus('') }}
              className="btn btn-sm btn-secondary"
            >
              Annuler
            </button>
          </div>
        </div>
      )
    }
    return (
      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => handleAccepter(x)}
          disabled={bloque}
          className="btn btn-sm btn-success gap-1 disabled:opacity-50"
        >
          {enCours ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />}
          Accepter
        </button>
        {x.proposition.type !== 'supprimer_item' && (
          <button
            type="button"
            onClick={() => ouvrirAjustement(x)}
            disabled={bloque}
            className="btn btn-sm btn-secondary gap-1 disabled:opacity-50"
          >
            Ajuster
          </button>
        )}
        <button
          type="button"
          onClick={() => ouvrirRefus(x)}
          disabled={bloque}
          className="btn btn-sm btn-secondary gap-1 text-danger disabled:opacity-50"
        >
          Refuser
        </button>
      </div>
    )
  }

  const rendrePropositionChamp = (x: PropositionStatuee, valeurCourante: string) => {
    const p = x.proposition
    const source = formaterSource(p.source)
    const enAjustement = editionCle === x.cle
    return (
      <div key={x.cle} className="rounded-md border border-warning/50 bg-warning-soft/40 px-2 py-1.5">
        <div className="flex flex-wrap items-center gap-1.5 mb-1">
          <span className="text-[10px] font-semibold uppercase tracking-wide text-warning">
            {libelleChampEffectif(p.champ)} — proposition
          </span>
          <span className={`badge ${BADGE_GRAVITE[p.gravite]} text-[10px]`}>{p.gravite}</span>
          <span className="text-[10px] text-muted-foreground">
            {LABEL_TYPE_CONSTAT[p.typeConstat] || p.typeConstat}
            {p.origine === 'ia' ? ' · IA' : ''}
          </span>
        </div>
        <div className="flex flex-wrap items-start gap-2 text-xs">
          <span className="line-through decoration-danger decoration-2 text-danger/90">
            {(p.avant || valeurCourante || '—').trim()}
          </span>
          <span className="text-muted-foreground">→</span>
          {enAjustement ? (
            <span className="italic text-muted-foreground">(à ajuster ci-dessous)</span>
          ) : (
            <span className="font-semibold text-foreground">{x.apresEffectif || '—'}</span>
          )}
        </div>
        {p.motif && (
          <p className="mt-1 text-[11px] text-foreground">
            <span className="font-semibold">Justification :</span> {p.motif}
          </p>
        )}
        {source && (
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            <span className="font-semibold">Source :</span> {source}
          </p>
        )}
        {rendreActions(x)}
      </div>
    )
  }

  const rendreChamp = (
    item: ChecklistItem,
    champsGroupe: string[],
    label: string,
    valeur: string,
    propositionsItem: PropositionStatuee[],
    className: string,
  ) => {
    const propsChamp = propositionsItem.filter(x =>
      x.proposition.type !== 'supprimer_item'
      && x.proposition.type !== 'ajouter_item'
      && champsGroupe.includes(x.proposition.champ),
    )
    if (propsChamp.length === 0) {
      return (
        <span className={className}>
          {label ? <span className="text-[10px] uppercase font-semibold text-muted-foreground mr-1">{label}</span> : null}
          {valeur || '—'}
        </span>
      )
    }
    return (
      <div className="space-y-1">
        <span className="block text-[10px] uppercase font-semibold text-muted-foreground">{label}</span>
        {propsChamp.map(x => rendrePropositionChamp(x, valeur))}
      </div>
    )
  }

  const rendreLigneAjout = (x: PropositionStatuee) => {
    const p = x.proposition
    const cible: Record<string, unknown> = { ...((p.itemCible || {}) as Record<string, unknown>) }
    const question = String(cible.point_verification || cible.description || p.apres || '')
    const source = formaterSource(p.source)
    const enAjustement = editionCle === x.cle
    return (
      <div
        key={x.cle}
        className="mx-3 my-2 rounded-lg border-2 border-success/50 bg-success-soft/40 px-3 py-2"
      >
        <div className="flex flex-wrap items-center gap-2 mb-1">
          <Sparkles className="w-3.5 h-3.5 text-success" />
          <span className="text-[11px] font-semibold uppercase tracking-wide text-success">Nouvel item proposé</span>
          <span className={`badge ${BADGE_GRAVITE[p.gravite]} text-[10px]`}>{p.gravite}</span>
          <span className="text-[10px] text-muted-foreground">
            {LABEL_TYPE_CONSTAT[p.typeConstat] || p.typeConstat}
            {p.origine === 'ia' ? ' · IA' : ''}
          </span>
          {p.domaine && <span className="badge outline text-[10px]">{p.domaine}</span>}
        </div>
        <div className="text-xs text-foreground space-y-1">
          <div className="flex items-start gap-2">
            <span className="font-mono text-[11px] text-brand shrink-0">{String(cible.numero || p.itemNumero || '—')}</span>
            {enAjustement ? (
              <span className="italic text-muted-foreground">(énoncé à ajuster ci-dessous)</span>
            ) : (
              <span className="font-medium">{question || '—'}</span>
            )}
          </div>
          {cible.reference_reglementaire ? (
            <div className="text-[11px] text-muted-foreground">Référence : {String(cible.reference_reglementaire)}</div>
          ) : null}
          {cible.directive_sa ? (
            <div className="text-[11px]"><span className="font-semibold text-success">SA :</span> {String(cible.directive_sa)}</div>
          ) : null}
          {cible.directive_ns ? (
            <div className="text-[11px]"><span className="font-semibold text-danger">NS :</span> {String(cible.directive_ns)}</div>
          ) : null}
          {cible.directive_preuve ? (
            <div className="text-[11px] text-foreground/80"><span className="font-semibold">Guide d'évaluation :</span> {String(cible.directive_preuve)}</div>
          ) : null}
        </div>
        {p.motif && (
          <p className="mt-1 text-[11px] text-foreground">
            <span className="font-semibold">Justification :</span> {p.motif}
          </p>
        )}
        {source && (
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            <span className="font-semibold">Source :</span> {source}
          </p>
        )}
        {rendreActions(x)}
      </div>
    )
  }

  const rendreLigneItem = (
    item: ChecklistItem,
    domaineNom: string,
    propositionsItem: PropositionStatuee[],
  ) => {
    const header = headers.get(cleItemLocalise(item, domaineNom))
    if (header) {
      return (
        <div
          key={`hdr-${item.id || header.numero}`}
          className="flex flex-wrap items-center gap-2 px-3 py-1.5 bg-brand-soft/70 border-y border-brand/15"
        >
          <span className="font-mono text-[11px] font-semibold text-brand">{header.numero}</span>
          <span className="text-[13px] font-semibold text-foreground">{header.titre}</span>
          {item.reference_reglementaire ? (
            <span className="text-[11px] text-muted-foreground">{item.reference_reglementaire}</span>
          ) : null}
          <span className="ml-auto text-[10px] uppercase tracking-wide text-muted-foreground">Sous-domaine</span>
        </div>
      )
    }

    const suppressions = propositionsItem.filter(x => x.proposition.type === 'supprimer_item')
    const modifsChamp = propositionsItem.filter(x => x.proposition.type !== 'supprimer_item' && x.proposition.type !== 'ajouter_item')
    const aProposition = propositionsItem.length > 0 || modifsChamp.length > 0

    if (!afficherTout && !aProposition) return null

    const supprime = suppressions.length > 0
    const question = String(item.point_verification || item.description || '').trim()
    const reference = String((item as unknown as Record<string, unknown>).reference_reglementaire
      || (item as unknown as Record<string, unknown>).reference_ras14 || '').trim()
    const sa = String(item.directive_sa || '').trim()
    const ns = String(item.directive_ns || '').trim()
    const nv = String((item as unknown as Record<string, unknown>).directive_nv || '').trim()
    const na = String((item as unknown as Record<string, unknown>).directive_na || '').trim()
    const guide = String(item.directive_preuve || '').trim()

    return (
      <div
        key={item.id || `ligne-${item.numero}`}
        className={`border-t border-border/60 px-3 py-2 ${
          supprime ? 'bg-danger-soft/40 border-l-4 border-l-danger' : aProposition ? 'bg-warning-soft/20' : ''
        }`}
      >
        <div className={`flex items-start gap-2 ${supprime ? 'line-through decoration-danger/70 text-foreground/60' : ''}`}>
          <span className="font-mono text-[11px] text-muted-foreground w-20 shrink-0 break-all">{item.numero || '—'}</span>
          <div className="flex-1 min-w-0 space-y-1.5">
            {rendreChamp(
              item,
              ['point_verification', 'description'],
              '',
              question,
              modifsChamp,
              'text-[13px] text-foreground font-medium leading-snug',
            )}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-4 gap-y-1">
              {rendreChamp(
                item,
                ['reference_reglementaire', 'reference_ras14'],
                'Référence',
                reference,
                modifsChamp,
                'text-[11px] text-foreground/90',
              )}
              <div>
                <span className="block text-[10px] uppercase font-semibold text-muted-foreground">Critères SA / NS / NV / NA</span>
                {(sa || ns || nv || na) ? (
                  <div className="mt-0.5 space-y-0.5">
                    {sa && (
                      <div className="text-[11px]">
                        {rendreChamp(item, ['directive_sa'], 'SA', sa, modifsChamp, 'text-foreground/90')}
                      </div>
                    )}
                    {ns && (
                      <div className="text-[11px]">
                        {rendreChamp(item, ['directive_ns'], 'NS', ns, modifsChamp, 'text-foreground/90')}
                      </div>
                    )}
                    {nv && (
                      <div className="text-[11px]">
                        {rendreChamp(item, ['directive_nv'], 'NV', nv, modifsChamp, 'text-foreground/90')}
                      </div>
                    )}
                    {na && (
                      <div className="text-[11px]">
                        {rendreChamp(item, ['directive_na'], 'NA', na, modifsChamp, 'text-foreground/90')}
                      </div>
                    )}
                    {/* Propositions sur un critère dont la valeur courante est vide */}
                    {modifsChamp
                      .filter(x => ['directive_sa', 'directive_ns', 'directive_nv', 'directive_na'].includes(x.proposition.champ)
                        && !({ directive_sa: sa, directive_ns: ns, directive_nv: nv, directive_na: na } as Record<string, string>)[x.proposition.champ])
                      .map(x => rendrePropositionChamp(x, ''))}
                  </div>
                ) : (
                  <div className="mt-0.5 space-y-1">
                    {modifsChamp.filter(x => ['directive_sa', 'directive_ns', 'directive_nv', 'directive_na'].includes(x.proposition.champ)).length > 0 ? (
                      modifsChamp
                        .filter(x => ['directive_sa', 'directive_ns', 'directive_nv', 'directive_na'].includes(x.proposition.champ))
                        .map(x => rendrePropositionChamp(x, ''))
                    ) : (
                      <span className="text-[11px] text-muted-foreground">—</span>
                    )}
                  </div>
                )}
              </div>
            </div>
            {guide && (
              <div className="text-[11px] text-foreground/80">
                <span className="text-[10px] uppercase font-semibold text-muted-foreground mr-1">Guide d'évaluation</span>
                {guide}
              </div>
            )}
          </div>
        </div>
        {supprime && (
          <div className="mt-2 space-y-1.5">
            {suppressions.map(x => {
              const source = formaterSource(x.proposition.source)
              return (
                <div key={x.cle} className="rounded-md border border-danger/40 bg-danger-soft/30 px-2 py-1.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[10px] font-semibold uppercase tracking-wide text-danger">Suppression d'item proposée</span>
                    <span className={`badge ${BADGE_GRAVITE[x.proposition.gravite]} text-[10px]`}>{x.proposition.gravite}</span>
                  </div>
                  {x.proposition.motif && (
                    <p className="mt-1 text-[11px] text-foreground">
                      <span className="font-semibold">Justification :</span> {x.proposition.motif}
                    </p>
                  )}
                  {source && (
                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                      <span className="font-semibold">Source :</span> {source}
                    </p>
                  )}
                  {rendreActions(x)}
                </div>
              )
            })}
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="space-y-3">
      {/* Bandeau de synthèse */}
      <div className="rounded-xl border border-border bg-white px-4 py-3 shadow-sm space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-2">
            <Shield className="w-4 h-4 text-brand mt-0.5" />
            <div>
              <h2 className="text-sm font-semibold text-foreground">Revue d'audit de la checklist</h2>
              <p className="text-[11px] text-foreground/80 max-w-3xl">
                Chaque correction est une <strong>proposition</strong> : seul le champ modifié est barré,
                la proposition, sa justification et sa source sont à côté. Accepter crée un brouillon unique
                (ou l'alimente) ; la publication reste manuelle.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className={`badge ${classeBadgeScore}`}>Score {score}/100</span>
            <span className="badge warning">{nbEnAttente} proposition{nbEnAttente > 1 ? 's' : ''} en attente</span>
            {nbCritiques > 0 && <span className="badge danger">{nbCritiques} critique{nbCritiques > 1 ? 's' : ''}</span>}
            <label className="text-[11px] text-foreground flex items-center gap-1.5">
              <span className="text-muted-foreground">Date de référence</span>
              <input
                type="date"
                aria-label="Date de référence de l'audit de conformité"
                value={dateReference}
                onChange={e => setDateReference(e.target.value || aujourdhuiIso())}
                className="form-input text-xs py-1"
              />
            </label>
            <button
              type="button"
              onClick={() => { void rechargerDecisions() }}
              className="btn btn-sm btn-secondary gap-1"
              title="Recharger les décisions d'audit"
            >
              <RefreshCw className="w-3 h-3" /> Recharger
            </button>
          </div>
        </div>

        {chargement && (
          <p className="text-[11px] text-muted-foreground">Chargement des textes intégraux des documents…</p>
        )}
        {decisionsChargees && modePersistance === 'local' && (
          <div className="flex items-start gap-2 rounded-lg border border-border bg-warning-soft p-2.5 text-[11px] text-foreground">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-warning mt-0.5" />
            <span>
              Persistance locale uniquement : la table <code>checklist_audit_propositions</code> n'est pas
              accessible ({erreurPersistance || 'lot SQL 04 non exécuté'}). Les décisions restent dans ce navigateur.
            </span>
          </div>
        )}
        {erreurAction && (
          <div className="flex items-start gap-2 rounded-lg border border-border bg-danger-soft p-2.5 text-[11px] text-foreground">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-danger mt-0.5" />
            <span>{erreurAction}</span>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-xs text-foreground cursor-pointer">
            <input
              type="checkbox"
              checked={afficherTout}
              onChange={e => setAfficherTout(e.target.checked)}
              className="form-checkbox"
            />
            Afficher toute la checklist (sinon uniquement les items concernés)
          </label>
          {nbEnAttente === 0 && (
            <span className="inline-flex items-center gap-1 text-[11px] text-success font-medium">
              <CheckCircle2 className="w-3.5 h-3.5" /> Aucune proposition en attente à cette date.
            </span>
          )}
        </div>
      </div>

      {/* Fil de la checklist avec propositions inline */}
      {domainesRevue.length === 0 ? (
        <div className="card border-border p-8 text-center text-muted-foreground text-sm">
          Aucun domaine chargé.
        </div>
      ) : (
        <div className="space-y-3">
          {domainesRevue.map(domaine => {
            const domId = String(domaine.id || domaine.nom)
            const domaineNom = domaine.nom || domaine.code || ''
            const blocs = blocsDuDomaine(domaine)
            const ajouts = ajoutsParDomaine.get(domId) || []
            const ouvert = domaineEstOuvert(domId)
            const nbPropsDomaine = (domaine.items || []).reduce((n, it) => n + (parItem.get(it.id)?.length || 0), 0)
              + ajouts.length
              + (domaine.sousDomaines || []).reduce((n, sd) => n
                + (sd.items || []).reduce((m, it) => m + (parItem.get(it.id)?.length || 0), 0)
                + (sd.sousSousDomaines || []).reduce((m, ssd) => m
                  + (ssd.items || []).reduce((k, it) => k + (parItem.get(it.id)?.length || 0), 0), 0), 0)
            if (!afficherTout && nbPropsDomaine === 0) return null
            return (
              <div
                key={domId}
                id={`checklist-domaine-${domaine.code || domaine.nom}`}
                className="rounded-xl border border-border bg-white overflow-hidden scroll-mt-24"
              >
                <button
                  type="button"
                  onClick={() => basculerDomaine(domId)}
                  className="w-full flex items-center gap-2 px-3 py-2 bg-brand text-brand-foreground hover:bg-brand/90 transition-colors text-left"
                >
                  {ouvert ? <ChevronDown className="w-4 h-4 shrink-0" /> : <ChevronRight className="w-4 h-4 shrink-0" />}
                  <span className="inline-flex items-center justify-center w-7 h-7 rounded-md text-[12px] font-bold bg-white/20 shrink-0">
                    {String(domaineNom).slice(0, 3)}
                  </span>
                  <span className="font-semibold text-[14px]">{domaineNom}</span>
                  <span className="text-[11px] opacity-90">{blocs.filter(b => b.kind === 'item').length} item(s)</span>
                  {nbPropsDomaine > 0 && (
                    <span className="ml-auto badge warning text-[10px]">{nbPropsDomaine} proposition(s)</span>
                  )}
                </button>
                {ouvert && (
                  <div>
                    {blocs.map(bloc => {
                      if (bloc.kind === 'sdHeader' || bloc.kind === 'ssdHeader') {
                        return (
                          <div key={`${bloc.kind}-${bloc.nom}`} className="px-3 py-1.5 bg-brand-soft/50 border-t border-brand/15 text-[12px] font-semibold text-brand">
                            {bloc.nom}
                          </div>
                        )
                      }
                      return rendreLigneItem(bloc.item, domaineNom, parItem.get(bloc.item.id) || [])
                    })}
                    {ajouts.map(x => rendreLigneAjout(x))}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      {/* Constats sans proposition (références absentes, doublons, couverture…) */}
      {constatsTemplate.length > 0 && (
        <div className="rounded-xl border border-border bg-white overflow-hidden">
          <button
            type="button"
            onClick={() => setConstatsOuverts(o => !o)}
            className="w-full flex items-center gap-2 px-3 py-2 text-left hover:bg-muted/20"
          >
            {constatsOuverts ? <ChevronDown className="w-4 h-4 text-brand" /> : <ChevronRight className="w-4 h-4 text-brand" />}
            <AlertTriangle className="w-4 h-4 text-warning" />
            <span className="text-sm font-semibold text-foreground">
              Constats à examiner manuellement ({constatsTemplate.length})
            </span>
            <span className="ml-auto text-[11px] text-muted-foreground">Sans proposition automatique</span>
          </button>
          {constatsOuverts && (
            <div className="border-t border-border divide-y divide-border/60">
              {constatsTemplate.slice(0, 200).map(c => (
                <div key={c.id} className="px-3 py-2 text-xs">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className={`badge ${BADGE_GRAVITE[c.gravite]} text-[10px]`}>{c.gravite}</span>
                    <span className="font-semibold text-foreground">{c.titre}</span>
                    <span className="text-[10px] text-muted-foreground">{LABEL_TYPE_CONSTAT[c.type] || c.type}</span>
                  </div>
                  <p className="mt-1 text-[11px] text-foreground/85">{c.detail}</p>
                  {formaterSource(c.source) && (
                    <p className="mt-0.5 text-[11px] text-muted-foreground">Source : {formaterSource(c.source)}</p>
                  )}
                </div>
              ))}
              {constatsTemplate.length > 200 && (
                <p className="px-3 py-2 text-[11px] text-muted-foreground">
                  … {constatsTemplate.length - 200} autre(s) constat(s) non affiché(s).
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
