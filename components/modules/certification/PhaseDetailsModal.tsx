'use client'


import { AerorisqMark } from '@/components/ui/AerorisqMark'
// components/modules/certification/PhaseDetailsModal.tsx
// Modale « Voir » d'une phase de certification : consultation complète,
// compréhensive et progressive, alimentée en direct par le store (surveillance,
// checklist, écarts, exemptions, documents, équipe, groupes, accès experts…).
// L'onglet Assistant AERORISQ sollicite l'IA à la demande, avec un plan
// d'action déterministe toujours disponible en repli.

import React, { useEffect, useMemo, useState } from 'react'
import {
  Shield,
  Eye,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Clock,
  Calendar,
  Users,
  FileText,
  Download,
  Loader2,
  Sparkles,
  FolderOpen,
  BarChart3,
  ListChecks,
  KeyRound,
  RefreshCw,
  PenSquare,
  Lock,
  ExternalLink,
} from 'lucide-react'
import { FormShell } from '@/components/ui/FormShell'
import { useAppStore, type Aerodrome, type Certification } from '@/lib/store'
import { authFetch } from '@/lib/api/authFetch'
import { lireInstruction } from '@/lib/instructionHabilitation'
import {
  expertsExternesDepuisPhases,
  type ExpertExterne,
} from '@/lib/certification/expertsExternes'
import {
  normaliserGroupes,
  domainesGroupePourUtilisateur,
} from '@/lib/certification/groupesVerification'
import {
  etapesPhase3,
  dateFinPhase3,
  statsChecklistHierarchy,
  synthesePhase3,
  type EtatEtape,
  type EtapeProgression,
} from '@/lib/certification/phaseDetails'
import { verifierConditionsDecision } from '@/lib/workflow/decisionGate'
import { estExemptionAcceptee, libelleContrainteExemption } from '@/lib/exemptions'

const TITRES: Record<number, string> = {
  1: "Expression d'Intérêt",
  2: 'Demande Formelle',
  3: 'Vérification sur Site',
  4: 'Délivrance du Certificat',
  5: 'Publication Statut',
}

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  phase: number
  aerodrome: Aerodrome
  certification?: Certification
  userRole: string
  onEdit?: () => void
}

function fmtDate(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) return '—'
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return value
  return d.toLocaleDateString('fr-FR')
}

function nomUtilisateur(u: { prenom?: string; nom?: string; email?: string } | undefined, fallback = '—'): string {
  if (!u) return fallback
  return `${u.prenom || ''} ${u.nom || ''}`.trim() || u.email || fallback
}

function badgeEtat(etat: EtatEtape): { label: string; cls: string } {
  if (etat === 'fait') return { label: 'Fait', cls: 'success' }
  if (etat === 'en_cours') return { label: 'En cours', cls: 'primary' }
  if (etat === 'bloque') return { label: 'Bloqué', cls: 'danger' }
  return { label: 'À faire', cls: 'neutral' }
}

function iconeEtat(etat: EtatEtape) {
  if (etat === 'fait') return <CheckCircle2 className="w-4 h-4 text-success shrink-0" />
  if (etat === 'en_cours') return <Clock className="w-4 h-4 text-brand shrink-0" />
  if (etat === 'bloque') return <AlertCircle className="w-4 h-4 text-danger shrink-0" />
  return <div className="w-4 h-4 rounded-full border-2 border-border shrink-0" />
}

function Champ({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</p>
      <div className="text-sm text-foreground break-words mt-0.5">{children}</div>
    </div>
  )
}

function FichierLigne({ nom, url, date }: { nom: string; url: string; date?: string }) {
  return (
    <div className="flex items-center justify-between gap-2 p-2 rounded-lg border border-border bg-background">
      <div className="flex items-center gap-2 min-w-0">
        <FileText className="w-4 h-4 text-brand shrink-0" />
        <span className="text-sm text-foreground truncate">{nom}</span>
        {date && <span className="text-[11px] text-muted-foreground shrink-0">{fmtDate(date)}</span>}
      </div>
      <div className="flex items-center gap-1 shrink-0">
        <a href={url} target="_blank" rel="noopener noreferrer" className="action-button" title="Voir" aria-label={`Voir ${nom}`}>
          <Eye className="w-4 h-4" />
        </a>
        <a href={url} download target="_blank" rel="noopener noreferrer" className="action-button" title="Télécharger" aria-label={`Télécharger ${nom}`}>
          <Download className="w-4 h-4" />
        </a>
      </div>
    </div>
  )
}

function Bloc({ titre, icone, children }: { titre: string; icone?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-border bg-card p-4">
      <h4 className="text-sm font-semibold text-foreground mb-3 flex items-center gap-2">
        {icone}{titre}
      </h4>
      {children}
    </section>
  )
}

export function PhaseDetailsModal({
  open,
  onOpenChange,
  phase,
  aerodrome,
  certification,
  userRole,
  onEdit,
}: Props) {
  const utilisateurs = useAppStore(s => (s as any).utilisateurs || [])
  const surveillances = useAppStore(s => (s as any).surveillances || [])
  const ecarts = useAppStore(s => (s as any).ecarts || [])
  const ecartsRedaction = useAppStore(s => (s as any).ecartsRedaction || [])
  const exemptions = useAppStore(s => (s as any).exemptions || [])
  const profilsRisque = useAppStore(s => (s as any).profilsRisque || {})
  const plannings = useAppStore(s => (s as any).plannings || [])
  const codesAcces = useAppStore(s => (s as any).codesAcces || [])
  const inspecteurs = useAppStore(s => (s as any).inspecteurs || [])

  const [activeTab, setActiveTab] = useState('ensemble')
  const [iaLoading, setIaLoading] = useState(false)
  const [iaTexte, setIaTexte] = useState('')
  const [iaErreur, setIaErreur] = useState('')
  const [mounted, setMounted] = useState(false)

  useEffect(() => { setMounted(true) }, [])
  useEffect(() => {
    if (open) {
      setActiveTab('ensemble')
      setIaTexte('')
      setIaErreur('')
    }
  }, [open, phase, certification?.id])

  const phaseData = ((certification?.phases_data as Record<string, any> | undefined)?.[`phase${phase}`] || {}) as Record<string, any>
  const phaseActive = certification?.phase_active || 1
  const isLocked = phase > phaseActive
  const isCompleted = phase < phaseActive
  const canEdit = !!onEdit && !isLocked && (!isCompleted || userRole === 'admin')
  const instruction = lireInstruction(certification?.phases_data as never)

  // ── Données phase 3 en direct ──
  const planningPhase3 = useMemo(() => {
    if (phase !== 3) return undefined
    return plannings.find((p: any) =>
      p.id === phaseData.planning_id
      || (phaseData.surveillance_id && p.surveillance_id === phaseData.surveillance_id)
    )
  }, [phase, phaseData.planning_id, phaseData.surveillance_id, plannings])

  const surveillance = useMemo(() => {
    if (phase !== 3) return undefined
    return surveillances.find((s: any) =>
      s.id === phaseData.surveillance_id
      || (phaseData.planning_id && s.planning_id === phaseData.planning_id)
    )
  }, [phase, phaseData.surveillance_id, phaseData.planning_id, surveillances])

  const statsChecklist = useMemo(
    () => statsChecklistHierarchy(surveillance?.checklist_hierarchy || []),
    [surveillance?.checklist_hierarchy],
  )
  const ecartsPhase3 = useMemo(
    () => (phase === 3 && surveillance ? ecarts.filter((e: any) => e.surveillance_id === surveillance.id) : []),
    [phase, surveillance, ecarts],
  )
  const brouillonsPhase3 = useMemo(
    () => (phase === 3 && surveillance ? ecartsRedaction.filter((e: any) => e.surveillance_id === surveillance.id).length : 0),
    [phase, surveillance, ecartsRedaction],
  )
  const exemptionsCert = useMemo(
    () => exemptions.filter((e: any) => e.parent_id === certification?.id),
    [exemptions, certification?.id],
  )
  const exemptionsNonEvaluees = exemptionsCert.filter((e: any) => !estExemptionAcceptee(e)).length
  const groupesPhase3 = useMemo(
    () => (phase === 3 ? normaliserGroupes(phaseData.groupes) : []),
    [phase, phaseData.groupes],
  )
  const expertsPhase3: ExpertExterne[] = useMemo(() => {
    if (phase !== 3) return []
    const depuisPhase3 = expertsExternesDepuisPhases(certification?.phases_data)
    if (depuisPhase3.length > 0) return depuisPhase3
    const inspect = lireInstruction(certification?.phases_data as never)
    return (inspect.externes || []) as unknown as ExpertExterne[]
  }, [phase, certification?.phases_data])

  const dateFin3 = useMemo(
    () => dateFinPhase3(phaseData, surveillance as any),
    [phaseData, surveillance],
  )

  const etapes: EtapeProgression[] = useMemo(() => {
    if (phase === 1) {
      const statut = phaseData.statut
      const docsOk = !!phaseData.lettre_intent_url
      const coordsOk = !!(phaseData.coordonnees?.nom && phaseData.coordonnees?.email)
      const recu = !!phaseData.date_reception
      const decisionOk = statut === 'favorable' || statut === 'defavorable'
      return [
        { id: 'reception', label: 'Demande reçue', description: recu ? `Reçue le ${fmtDate(phaseData.date_reception)}` : 'Date de réception non renseignée', etat: recu ? 'fait' : 'a_faire' },
        { id: 'accuse', label: 'Accusé de réception', description: phaseData.date_accuse_reception ? `Le ${fmtDate(phaseData.date_accuse_reception)}` : 'En attente', etat: phaseData.date_accuse_reception ? 'fait' : statut === 'en_attente' ? 'en_cours' : 'a_faire' },
        { id: 'instruction', label: 'Instruction du dossier', description: (coordsOk && docsOk) ? 'Coordonnées et lettre d’intention complètes' : 'Pièces ou coordonnées à compléter', etat: statut === 'favorable' || statut === 'defavorable' ? 'fait' : statut === 'accuse' || statut === 'en_cours' ? 'en_cours' : 'a_faire' },
        { id: 'decision', label: 'Décision', description: phaseData.date_decision ? `Décision le ${fmtDate(phaseData.date_decision)}` : 'Avis favorable, à réviser ou défavorable attendu', etat: decisionOk ? (statut === 'favorable' ? 'fait' : 'bloque') : statut === 'a_reviser' ? 'en_cours' : 'a_faire' },
      ]
    }
    if (phase === 2) {
      const statut = phaseData.statut
      const docs = phaseData.documents || {}
      const nbDocs = Object.values(docs).filter(Boolean).length
      const avisOk = !!phaseData.avis
      const decisionOk = statut === 'favorable' || statut === 'defavorable'
      return [
        { id: 'reception', label: 'Dossier reçu', description: phaseData.date_reception ? `Reçu le ${fmtDate(phaseData.date_reception)}` : 'Date non renseignée', etat: phaseData.date_reception ? 'fait' : 'a_faire' },
        { id: 'completude', label: 'Pièces du dossier', description: `${nbDocs} document(s) reçu(s)${phaseData.completude !== undefined ? ` — complétude ${Math.round(phaseData.completude)} %` : ''}`, etat: nbDocs > 0 ? 'fait' : 'en_cours' },
        { id: 'avis', label: 'Avis d’instruction', description: avisOk ? String(phaseData.avis).replace(/_/g, ' ') : 'Avis attendu', etat: avisOk ? 'fait' : statut === 'accuse' || statut === 'en_cours' ? 'en_cours' : 'a_faire' },
        { id: 'decision', label: 'Décision', description: phaseData.date_decision ? `Le ${fmtDate(phaseData.date_decision)}` : 'Favorable / à réviser / défavorable', etat: decisionOk ? (statut === 'favorable' ? 'fait' : 'bloque') : statut === 'a_reviser' ? 'en_cours' : 'a_faire' },
      ]
    }
    if (phase === 3) {
      return etapesPhase3({
        phase3: phaseData,
        surveillance: surveillance as any,
        ecarts: ecartsPhase3,
        NbEcartsDraft: brouillonsPhase3,
        exemptionsNonEvaluees,
        exemptions: exemptionsCert as any,
      })
    }
    if (phase === 4) {
      const controle = verifierConditionsDecision({
        surveillanceId: phaseData.surveillance_id || (certification?.phases_data as any)?.phase3?.surveillance_id || null,
        surveillance: surveillances.find((s: any) => s.id === ((certification?.phases_data as any)?.phase3?.surveillance_id)) || null,
        ecarts,
        exemptions,
        parentId: certification?.id || null,
        profilRisque: profilsRisque?.[aerodrome?.id] || null,
      })
      return [
        { id: 'controles', label: 'Contrôles préalables', description: controle.ok ? 'Toutes les conditions sont réunies' : controle.points.filter(p => p.bloquant && !p.ok).map(p => p.label).join(' ; '), etat: controle.ok ? 'fait' : 'bloque' },
        { id: 'infos', label: 'Informations du certificat', description: phaseData.numero_certificat ? `N° ${phaseData.numero_certificat}` : 'Numéro et dates à renseigner', etat: phaseData.numero_certificat && phaseData.date_delivrance && phaseData.date_expiration ? 'fait' : 'en_cours' },
        { id: 'signature', label: 'Certificat signé', description: phaseData.certificat_url ? 'PDF signé disponible' : 'En attente du PDF signé', etat: phaseData.certificat_url ? 'fait' : 'a_faire' },
      ]
    }
    return [
      { id: 'statut', label: 'Statut officiel', description: phaseData.statut_officiel ? String(phaseData.statut_officiel).replace(/_/g, ' ') : 'À définir', etat: phaseData.statut_officiel ? 'fait' : 'a_faire' },
      { id: 'aip', label: 'Publication AIP', description: phaseData.reference_aip ? `${phaseData.reference_aip} — ${fmtDate(phaseData.date_publication_aip)}` : 'Référence et date AIP attendues', etat: phaseData.reference_aip && phaseData.date_publication_aip ? 'fait' : 'en_cours' },
      { id: 'notification', label: 'Notification exploitant', description: phaseData.notification_envoyee ? 'Notification confirmée' : 'En attente', etat: phaseData.notification_envoyee ? 'fait' : 'a_faire' },
    ]
  }, [phase, phaseData, surveillance, ecartsPhase3, brouillonsPhase3, exemptionsNonEvaluees, exemptionsCert, certification, ecarts, exemptions, profilsRisque, aerodrome?.id, surveillances])

  const progression = useMemo(() => {
    if (isCompleted) return 100
    if (isLocked) return 0
    const faits = etapes.filter(e => e.etat === 'fait').length
    if (etapes.length === 0) return 0
    return Math.round((faits / etapes.length) * 100)
  }, [isCompleted, isLocked, etapes])

  const conditionsDecision = useMemo(() => {
    if (phase !== 4) return null
    const survId = phaseData.surveillance_id || (certification?.phases_data as any)?.phase3?.surveillance_id || null
    return verifierConditionsDecision({
      surveillanceId: survId,
      surveillance: surveillances.find((s: any) => s.id === survId) || null,
      ecarts,
      exemptions,
      parentId: certification?.id || null,
      profilRisque: profilsRisque?.[aerodrome?.id] || null,
    })
  }, [phase, phaseData.surveillance_id, certification, surveillances, ecarts, exemptions, profilsRisque, aerodrome?.id])

  const resume = useMemo(() => {
    if (phase === 3) {
      return synthesePhase3({
        phase3: phaseData,
        surveillance: surveillance as any,
        stats: statsChecklist,
        ecarts: ecartsPhase3,
        dateFin: dateFin3,
      })
    }
    if (phase === 1) {
      return phaseData.statut
        ? `Demande d'expression d'intérêt reçue le ${fmtDate(phaseData.date_reception)}. Décision : ${String(phaseData.statut).replace(/_/g, ' ')}.`
        : "Aucune demande exploitant reçue pour cet aérodrome."
    }
    if (phase === 2) {
      return phaseData.statut
        ? `Dossier formel ${phaseData.numero_dossier || ''} — complétude ${Math.round(phaseData.completude || 0)} %. Avis : ${String(phaseData.statut).replace(/_/g, ' ')}.`
        : 'Aucune demande formelle reçue pour cet aérodrome.'
    }
    if (phase === 4) {
      return phaseData.numero_certificat
        ? `Certificat ${phaseData.numero_certificat}, délivré le ${fmtDate(phaseData.date_delivrance)}, valable jusqu'au ${fmtDate(phaseData.date_expiration)}.`
        : 'Certificat non encore délivré.'
    }
    return phaseData.statut_officiel
      ? `Statut officiel : ${String(phaseData.statut_officiel).replace(/_/g, ' ')}. Publication AIP : ${phaseData.reference_aip || '—'} (${fmtDate(phaseData.date_publication_aip)}).`
      : 'Publication officielle non encore renseignée.'
  }, [phase, phaseData, surveillance, statsChecklist, ecartsPhase3, dateFin3])

  const recommandations = useMemo(() => {
    const out: string[] = []
    for (const e of etapes) {
      if (e.etat === 'bloque') out.push(`À débloquer : ${e.label}${e.description ? ` — ${e.description}` : ''}`)
      else if (e.etat === 'a_faire' || e.etat === 'en_cours') out.push(`${e.etat === 'en_cours' ? 'À poursuivre' : 'À réaliser'} : ${e.label}${e.description ? ` — ${e.description}` : ''}`)
    }
    if (phase === 3 && surveillance && statsChecklist.total === 0) {
      out.push('Ouvrir la checklist de la surveillance pour renseigner les items.')
    }
    return out.slice(0, 8)
  }, [etapes, phase, surveillance, statsChecklist.total])

  const contexteIA = useMemo(() => {
    return [
      `Aérodrome : ${aerodrome?.code_oaci} — ${aerodrome?.nom}`,
      `Dossier : ${certification?.reference || '—'} (phase active ${phaseActive}/5)`,
      `Phase consultée : ${phase} — ${TITRES[phase] || ''} (${isCompleted ? 'terminée' : isLocked ? 'verrouillée' : 'en cours'})`,
      `Synthèse : ${resume}`,
      `Étapes : ${etapes.map(e => `${e.label} [${e.etat}]`).join(' ; ')}`,
      phase === 3 && surveillance
        ? `Surveillance : statut ${surveillance.statut}, portée ${(surveillance.portee || []).join(', ')}, checklist ${statsChecklist.sa} SA / ${statsChecklist.ns} NS / ${statsChecklist.nv} NV / ${statsChecklist.na} NA (taux ${statsChecklist.taux}%), ${ecartsPhase3.length} écart(s), fin ${fmtDate(dateFin3.date)}.`
        : '',
      phase === 3 && groupesPhase3.length > 0
        ? `Groupes : ${groupesPhase3.map(g => `${g.nom} (${g.domaines.join('/')})`).join(' ; ')}.`
        : '',
    ].filter(Boolean).join('\n')
  }, [aerodrome, certification, phaseActive, phase, isCompleted, isLocked, resume, etapes, surveillance, statsChecklist, ecartsPhase3.length, dateFin3.date, groupesPhase3])

  const lancerAnalyseIA = async () => {
    if (iaLoading) return
    setIaLoading(true)
    setIaErreur('')
    try {
      const prompt = `Tu es AERORISQ, assistant décisionnel de l'ANACIM (Sénégal). Rédige en français, ton institutionnel, une analyse compréhensive et progressive de cette phase du processus de certification aérodrome. Explique où en est la phase, les points acquis, ce qui reste à faire, les risques/blocages et les prochaines actions concrètes. Ne réinvente aucune donnée absente.\n\n${contexteIA}\n\nStructure attendue : 1) Situation actuelle, 2) Acquis, 3) Points de vigilance, 4) Prochaines étapes recommandées.`
      const res = await authFetch('/api/ia/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.content) throw new Error(data.error || 'AERORISQ n’a pas pu produire l’analyse.')
      setIaTexte(String(data.content))
    } catch (err) {
      setIaErreur(err instanceof Error ? err.message : 'Analyse IA indisponible.')
    } finally {
      setIaLoading(false)
    }
  }

  const statutLabel = isCompleted ? 'Terminée' : isLocked ? 'Verrouillée' : phaseData.conclusion
    ? `En cours — conclusion : ${String(phaseData.conclusion).replace(/_/g, ' ')}`
    : phaseData.statut ? String(phaseData.statut).replace(/_/g, ' ') : 'En cours'

  const renderDetails = () => {
    if (phase === 1) {
      return (
        <div className="space-y-4">
          <Bloc titre="Demandeur" icone={<Users className="w-4 h-4 text-brand" />}>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <Champ label="Nom">{phaseData.coordonnees?.nom || '—'}</Champ>
              <Champ label="Poste / fonction">{phaseData.coordonnees?.poste || '—'}</Champ>
              <Champ label="Email">{phaseData.coordonnees?.email || '—'}</Champ>
              <Champ label="Téléphone">{phaseData.coordonnees?.telephone || '—'}</Champ>
              <Champ label="Date de réception">{fmtDate(phaseData.date_reception)}</Champ>
              <Champ label="Accusé de réception">{fmtDate(phaseData.date_accuse_reception)}</Champ>
              <Champ label="Nature de la demande">{phaseData.nature_demande || '—'}</Champ>
              <Champ label="Décision">{phaseData.date_decision ? `${String(phaseData.statut || '').replace(/_/g, ' ')} le ${fmtDate(phaseData.date_decision)}` : '—'}</Champ>
            </div>
            {phaseData.description && (
              <div className="mt-3">
                <Champ label="Description">{phaseData.description}</Champ>
              </div>
            )}
            {phaseData.inspecteur_commentaires && (
              <div className="mt-3">
                <Champ label="Avis de l’inspecteur">{phaseData.inspecteur_commentaires}</Champ>
              </div>
            )}
          </Bloc>
          <Bloc titre="Pièces et documents" icone={<FolderOpen className="w-4 h-4 text-brand" />}>
            <div className="space-y-2">
              {phaseData.lettre_intent_url
                ? <FichierLigne nom={phaseData.lettre_intent_name || "Lettre d'intention"} url={phaseData.lettre_intent_url} />
                : <p className="text-xs text-muted-foreground">Lettre d’intention non fournie.</p>}
              {phaseData.rapport_preliminaire_url && (
                <FichierLigne nom={phaseData.rapport_preliminaire_name || 'Rapport préliminaire'} url={phaseData.rapport_preliminaire_url} />
              )}
              {(phaseData.inspecteur_fichiers || []).map((f: any, i: number) => (
                <FichierLigne key={i} nom={f.nom || `Fichier ${i + 1}`} url={f.url} />
              ))}
              {phaseData.lettre_transmission_url && (
                <FichierLigne nom="Lettre de transmission DG" url={phaseData.lettre_transmission_url} date={phaseData.lettre_transmission_date} />
              )}
            </div>
          </Bloc>
          <Bloc titre="Équipe d’instruction" icone={<Users className="w-4 h-4 text-brand" />}>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <Champ label="Responsable">{nomUtilisateur(utilisateurs.find((u: any) => u.id === instruction.responsable_id))}</Champ>
              <Champ label="Chef d’équipe">{nomUtilisateur(utilisateurs.find((u: any) => u.id === instruction.chef_id))}</Champ>
              <Champ label="Équipe interne">{(instruction.equipe_ids || []).length > 0 ? (instruction.equipe_ids || []).map(id => nomUtilisateur(utilisateurs.find((u: any) => u.id === id))).join(', ') : '—'}</Champ>
              <Champ label="Experts externes">{(instruction.externes || []).length > 0 ? (instruction.externes || []).map((e: any) => e.nom).join(', ') : '—'}</Champ>
            </div>
          </Bloc>
        </div>
      )
    }

    if (phase === 2) {
      const docs = Object.entries(phaseData.documents || {}).filter(([, v]) => v)
      const urls = phaseData.documents_urls || {}
      const labels: Record<string, string> = {
        statuts_societe: 'Statuts de la société exploitante',
        manuel_exploitation: "Manuel d'exploitation aérodrome",
        plan_masse: "Plan de masse de l'aérodrome",
        rapport_obstacles: "Rapport d'inspection des obstacles",
        plan_sslia: 'Plan de sauvetage et lutte contre incendie',
        evaluation_faunique: 'Évaluation des risques fauniques',
        procedures_sop: 'Procédures opérationnelles standard',
        registre_maintenance: 'Registre de maintenance des équipements',
      }
      return (
        <div className="space-y-4">
          <Bloc titre="Dossier formel" icone={<FileText className="w-4 h-4 text-brand" />}>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <Champ label="N° de dossier">{phaseData.numero_dossier || '—'}</Champ>
              <Champ label="Date de réception">{fmtDate(phaseData.date_reception)}</Champ>
              <Champ label="Complétude">{phaseData.completude !== undefined ? `${Math.round(phaseData.completude)} %` : '—'}</Champ>
              <Champ label="Responsable instruction">{nomUtilisateur(utilisateurs.find((u: any) => u.id === phaseData.responsable_id))}</Champ>
              <Champ label="Avis">{phaseData.avis ? String(phaseData.avis).replace(/_/g, ' ') : '—'}</Champ>
              <Champ label="Décision">{phaseData.date_decision ? `${String(phaseData.statut || '').replace(/_/g, ' ')} le ${fmtDate(phaseData.date_decision)}` : '—'}</Champ>
            </div>
            {phaseData.details_reserves && (
              <div className="mt-3"><Champ label="Réserves / motif">{phaseData.details_reserves}</Champ></div>
            )}
            {phaseData.inspecteur_commentaires && (
              <div className="mt-3"><Champ label="Avis de l’inspecteur">{phaseData.inspecteur_commentaires}</Champ></div>
            )}
          </Bloc>
          <Bloc titre="Documents du dossier" icone={<FolderOpen className="w-4 h-4 text-brand" />}>
            {docs.length === 0 ? (
              <p className="text-xs text-muted-foreground">Aucun document coché dans le dossier.</p>
            ) : (
              <div className="space-y-2">
                {docs.map(([key]) => {
                  const url = urls[key]
                  return url
                    ? <FichierLigne key={key} nom={labels[key] || key} url={url} />
                    : (
                      <div key={key} className="flex items-center gap-2 p-2 rounded-lg border border-border bg-background">
                        <CheckCircle2 className="w-4 h-4 text-success" />
                        <span className="text-sm text-foreground">{labels[key] || key}</span>
                      </div>
                    )
                })}
              </div>
            )}
            <div className="space-y-2 mt-3">
              {phaseData.rapport_evaluation_url && <FichierLigne nom="Rapport d'évaluation" url={phaseData.rapport_evaluation_url} />}
              {phaseData.lettre_transmission_url && <FichierLigne nom="Lettre de transmission" url={phaseData.lettre_transmission_url} />}
              {(phaseData.inspecteur_fichiers || []).map((f: any, i: number) => (
                <FichierLigne key={i} nom={f.nom || `Fichier ${i + 1}`} url={f.url} />
              ))}
            </div>
          </Bloc>
        </div>
      )
    }

    if (phase === 3) {
      const equipeIds: string[] = Array.isArray(phaseData.equipe_ids) && phaseData.equipe_ids.length > 0
        ? phaseData.equipe_ids
        : (instruction.equipe_ids || [])
      const chefId = phaseData.chef_id || instruction.chef_id
      const planningCible = planningPhase3
      return (
        <div className="space-y-4">
          <Bloc titre="Planning et surveillance" icone={<Calendar className="w-4 h-4 text-brand" />}>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <Champ label="Planning">{planningCible ? `${planningCible.type || 'certification'} — ${String(planningCible.statut || '').replace(/_/g, ' ') || '—'}` : phaseData.planning_id ? 'Planning lié' : 'Aucun planning'}</Champ>
              <Champ label="Période prévue">{planningCible ? `${fmtDate(planningCible.date_debut)} → ${fmtDate(planningCible.date_fin)}` : '—'}</Champ>
              <Champ label="Surveillance">{surveillance ? `Statut : ${String(surveillance.statut || '').replace(/_/g, ' ')}` : phaseData.surveillance_id ? 'Surveillance liée' : 'Non lancée'}</Champ>
              <Champ label="Dates de surveillance">{surveillance ? `${fmtDate(surveillance.date_debut)} → ${fmtDate(surveillance.date_fin)}` : '—'}</Champ>
              <Champ label="Date de début de la phase 3">{fmtDate(phaseData.date_debut || phaseData.date_verification)}</Champ>
              <Champ label="Date de fin de la phase 3">
                {dateFin3.date ? <>{fmtDate(dateFin3.date)} <span className="text-xs text-muted-foreground">({dateFin3.libelle})</span></> : '—'}
              </Champ>
              <Champ label="Portée">{(surveillance?.portee || planningCible?.portee || []).join(', ') || '—'}</Champ>
              <Champ label="Chef d’équipe">{nomUtilisateur(utilisateurs.find((u: any) => u.id === chefId))}</Champ>
            </div>
            {surveillance && (
              <div className="mt-3 flex flex-wrap gap-2">
                <a href={`/surveillance/${surveillance.id}`} className="btn btn-sm btn-secondary gap-1.5">
                  <ExternalLink className="w-3.5 h-3.5" /> Ouvrir la surveillance
                </a>
                {surveillance.planning_id && (
                  <a href={`/preparation-checklist/${surveillance.planning_id}?type=standard`} className="btn btn-sm btn-secondary gap-1.5">
                    <FileText className="w-3.5 h-3.5" /> Préparation
                  </a>
                )}
              </div>
            )}
          </Bloc>

          <Bloc titre="Équipe de certification et groupes" icone={<Users className="w-4 h-4 text-brand" />}>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-3">
              <Champ label="Équipe interne">{equipeIds.length > 0 ? equipeIds.map((id: string) => nomUtilisateur(utilisateurs.find((u: any) => u.id === id))).join(', ') : '—'}</Champ>
              <Champ label="Experts externes">{expertsPhase3.length > 0 ? expertsPhase3.map(e => e.nom).join(', ') : '—'}</Champ>
            </div>
            {groupesPhase3.length === 0 ? (
              <p className="text-xs text-muted-foreground">Aucun groupe de vérification configuré.</p>
            ) : (
              <div className="space-y-2">
                {groupesPhase3.map(g => (
                  <div key={g.id} className="p-2.5 rounded-xl border border-border bg-background/60">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <p className="text-sm font-medium text-foreground">{g.nom}</p>
                      <span className="text-[11px] text-muted-foreground">Chef : {nomUtilisateur(utilisateurs.find((u: any) => u.id === g.chef_id))}</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5 mt-1.5">
                      {g.domaines.map(d => <span key={d} className="badge outline text-[11px]">{d}</span>)}
                    </div>
                    <p className="text-[11px] text-muted-foreground mt-1.5">
                      Inspecteurs : {g.membres_ids.length > 0 ? g.membres_ids.map(id => nomUtilisateur(utilisateurs.find((u: any) => u.id === id))).join(', ') : '—'}
                      {g.experts_externes.length > 0 ? ` · Experts : ${g.experts_externes.map(e => e.nom).join(', ')}` : ''}
                    </p>
                  </div>
                ))}
              </div>
            )}
            {expertsPhase3.length > 0 && (
              <div className="mt-3 space-y-1.5">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground flex items-center gap-1"><KeyRound className="w-3 h-3" /> Accès temporaires des experts</p>
                {expertsPhase3.map(e => {
                  const a = e.acces_temporaire
                  const code = a && codesAcces.find((c: any) => c.code_type === 'EX' && c.statut === 'actif' && String(c.email || '').toLowerCase() === String(a.email || '').toLowerCase())?.code
                  return (
                    <div key={e.id} className="flex items-center justify-between gap-2 flex-wrap text-xs px-2 py-1.5 rounded-lg border border-border bg-background">
                      <span className="font-medium text-foreground">{e.nom}</span>
                      {a ? (
                        a.statut === 'actif' && !a.fin_le ? (
                          <span className="text-success">Accès actif {code ? `· code ${code}` : `· ${a.code_partiel}`} · jusqu’à la signature du rapport final</span>
                        ) : (
                          <span className="text-muted-foreground">Accès clôturé {a.fin_le ? `le ${fmtDate(a.fin_le)}` : ''}</span>
                        )
                      ) : (
                        <span className="text-muted-foreground">Accès ouvert au lancement de la surveillance</span>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </Bloc>

          <Bloc titre="Résultats de la vérification" icone={<BarChart3 className="w-4 h-4 text-brand" />}>
            {!surveillance ? (
              <p className="text-xs text-muted-foreground">La surveillance n’est pas encore lancée : pas de résultats disponibles.</p>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                  <div className="p-2.5 rounded-xl border border-border bg-background text-center"><p className="text-lg font-bold text-foreground">{statsChecklist.total}</p><p className="text-[11px] text-muted-foreground">Points évalués</p></div>
                  <div className="p-2.5 rounded-xl border border-border bg-background text-center"><p className="text-lg font-bold text-success">{statsChecklist.sa}</p><p className="text-[11px] text-muted-foreground">SA</p></div>
                  <div className="p-2.5 rounded-xl border border-border bg-background text-center"><p className="text-lg font-bold text-danger">{statsChecklist.ns}</p><p className="text-[11px] text-muted-foreground">NS</p></div>
                  <div className="p-2.5 rounded-xl border border-border bg-background text-center"><p className="text-lg font-bold text-warning">{statsChecklist.nv + statsChecklist.na}</p><p className="text-[11px] text-muted-foreground">NV / NA</p></div>
                </div>
                <div>
                  <div className="flex justify-between text-xs mb-1"><span className="text-muted-foreground">Taux de conformité</span><span className="font-semibold text-foreground">{statsChecklist.taux} %</span></div>
                  <div className="progress h-2"><div className="progress-bar progress-moyen" style={{ width: `${statsChecklist.taux}%` }} /></div>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-2 text-xs">
                  <div className="p-2 rounded-lg border border-border bg-background">
                    <span className="text-muted-foreground">Score global surveillance</span>
                    <p className="font-semibold text-foreground">{surveillance.score_global != null ? `${surveillance.score_global}/100` : '—'}</p>
                  </div>
                  <div className="p-2 rounded-lg border border-border bg-background">
                    <span className="text-muted-foreground">Écarts</span>
                    <p className="font-semibold text-foreground">{ecartsPhase3.length} ({ecartsPhase3.filter((e: any) => e.statut === 'pac_accepte' || e.statut === 'cloture').length} PAC accepté(s))</p>
                  </div>
                  <div className="p-2 rounded-lg border border-border bg-background">
                    <span className="text-muted-foreground">Exemptions</span>
                    <p className="font-semibold text-foreground">{exemptionsCert.length > 0 ? `${exemptionsCert.length} (${exemptionsNonEvaluees} à évaluer/accepter)` : 'Aucune'}</p>
                  </div>
                </div>
                {ecartsPhase3.length > 0 && (
                  <div className="space-y-1">
                    {ecartsPhase3.map((e: any) => (
                      <div key={e.id} className="flex items-center justify-between gap-2 text-xs px-2 py-1.5 rounded-lg border border-border bg-background">
                        <span className="truncate text-foreground"><span className="font-mono text-muted-foreground mr-1.5">{e.reference || '—'}</span>{String(e.libelle || '').replace(/<[^>]*>/g, '').slice(0, 120)}</span>
                        <span className="badge neutral shrink-0">{String(e.statut || '—').replace(/_/g, ' ')}</span>
                      </div>
                    ))}
                  </div>
                )}
                {exemptionsCert.length > 0 && (
                  <div className="space-y-1">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Exemptions liées aux écarts</p>
                    {exemptionsCert.map((ex: any) => {
                      const ec = ecarts.find((e: any) => e.id === ex.ecart_id)
                      return (
                        <div key={ex.id} className="p-2 rounded-lg border border-border bg-background text-xs space-y-1">
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <span className="font-mono font-semibold text-foreground">{ex.reference}</span>
                            <span className={`badge ${ex.avis_final === 'favorable' ? 'success' : ex.avis_final === 'defavorable' ? 'danger' : ex.avis_final === 'a_reviser' ? 'warning' : 'neutral'}`}>
                              {ex.avis_final === 'favorable' ? 'Acceptée' : ex.avis_final === 'defavorable' ? 'Refusée' : ex.avis_final === 'a_reviser' ? 'À réviser' : 'En attente'}
                            </span>
                          </div>
                          {ex.ecart_id && (
                            <p className="text-foreground">
                              Écart : <span className="font-mono">{ec?.reference || ex.ecart_id}</span>
                              {ec?.libelle ? ` — ${String(ec.libelle).replace(/<[^>]*>/g, '').slice(0, 110)}` : ''}
                            </p>
                          )}
                          {ex.contraintes?.length > 0 && (
                            <div className="flex flex-wrap gap-1">
                              {ex.contraintes.map((c: string) => (
                                <span key={c} className="badge warning text-[10px]">{libelleContrainteExemption(c)}</span>
                              ))}
                            </div>
                          )}
                          {ex.mesures?.length > 0 && (
                            <p className="text-muted-foreground">{ex.mesures.length} mesure(s) d'atténuation suivie(s) en surveillance continue</p>
                          )}
                        </div>
                      )
                    })}
                  </div>
                )}
                <div className="flex flex-wrap gap-2 text-xs">
                  {surveillance.rapport_fichier_url || surveillance.rapport_pdf_url ? (
                    <FichierLigne nom="Rapport final" url={surveillance.rapport_pdf_url || surveillance.rapport_fichier_url} />
                  ) : null}
                  {surveillance.lettre_signee_url && <FichierLigne nom="Lettre de transmission DG" url={surveillance.lettre_signee_url} />}
                </div>
              </div>
            )}
          </Bloc>

          <Bloc titre="Conclusion et suites" icone={<CheckCircle2 className="w-4 h-4 text-brand" />}>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <Champ label="Conclusion">{phaseData.conclusion ? String(phaseData.conclusion).replace(/_/g, ' ') : 'Non renseignée'}</Champ>
              <Champ label="Délai des conditions">{fmtDate(phaseData.delai_conditions)}</Champ>
              <Champ label="Clôture de la phase">{fmtDate(phaseData.cloture_le)}</Champ>
              <Champ label="Dernière activité">{fmtDate(phaseData.last_activity)}</Champ>
            </div>
            {phaseData.conditions && <div className="mt-3"><Champ label="Conditions imposées">{phaseData.conditions}</Champ></div>}
          </Bloc>
        </div>
      )
    }

    if (phase === 4) {
      const controle = conditionsDecision
      return (
        <div className="space-y-4">
          <Bloc titre="Contrôles préalables à la délivrance" icone={<ListChecks className="w-4 h-4 text-brand" />}>
            {controle ? (
              <>
                <div className="flex justify-end mb-2">
                  <span className={`badge ${controle.ok ? 'success' : 'warning'}`}>{controle.ok ? 'Conditions réunies' : 'Conditions non réunies'}</span>
                </div>
                <ul className="space-y-1.5">
                  {controle.points.map((p: any) => (
                    <li key={p.id} className="flex items-start gap-2 text-xs">
                      {p.ok ? <CheckCircle2 className="w-3.5 h-3.5 text-success shrink-0 mt-0.5" /> : p.bloquant ? <AlertCircle className="w-3.5 h-3.5 text-danger shrink-0 mt-0.5" /> : <Clock className="w-3.5 h-3.5 text-warning shrink-0 mt-0.5" />}
                      <span className="text-foreground"><span className="font-medium">{p.label}</span>{p.detail ? ` — ${p.detail}` : ''}</span>
                    </li>
                  ))}
                </ul>
              </>
            ) : <p className="text-xs text-muted-foreground">Contrôles indisponibles.</p>}
          </Bloc>
          <Bloc titre="Certificat" icone={<Shield className="w-4 h-4 text-brand" />}>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <Champ label="N° certificat">{phaseData.numero_certificat || '—'}</Champ>
              <Champ label="Date de délivrance">{fmtDate(phaseData.date_delivrance)}</Champ>
              <Champ label="Date d’expiration">{fmtDate(phaseData.date_expiration)}</Champ>
              <Champ label="Signataire">{nomUtilisateur(utilisateurs.find((u: any) => u.id === phaseData.signataire_id))}</Champ>
              <Champ label="Clôture de la phase">{fmtDate(phaseData.cloture_le)}</Champ>
            </div>
            {phaseData.conditions_exploitation && <div className="mt-3"><Champ label="Conditions d’exploitation">{phaseData.conditions_exploitation}</Champ></div>}
            {phaseData.limitations && <div className="mt-3"><Champ label="Limitations">{phaseData.limitations}</Champ></div>}
            {phaseData.certificat_url && <div className="mt-3"><FichierLigne nom="Certificat signé (PDF)" url={phaseData.certificat_url} date={phaseData.date_signature} /></div>}
            {(phaseData.inspecteur_fichiers || []).map((f: any, i: number) => <FichierLigne key={i} nom={f.nom || `Fichier ${i + 1}`} url={f.url} />)}
          </Bloc>
        </div>
      )
    }

    return (
      <div className="space-y-4">
        <Bloc titre="Publication officielle" icone={<FileText className="w-4 h-4 text-brand" />}>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <Champ label="Statut officiel">{phaseData.statut_officiel ? String(phaseData.statut_officiel).replace(/_/g, ' ') : '—'}</Champ>
            <Champ label="Date de publication AIP">{fmtDate(phaseData.date_publication_aip)}</Champ>
            <Champ label="Référence AIP">{phaseData.reference_aip || '—'}</Champ>
            <Champ label="NOTAM">{phaseData.notam || '—'}</Champ>
            <Champ label="Notification exploitant">{phaseData.notification_envoyee ? 'Envoyée' : 'Non envoyée'}</Champ>
            <Champ label="Clôture de la phase">{fmtDate(phaseData.cloture_le)}</Champ>
          </div>
          {phaseData.commentaires && <div className="mt-3"><Champ label="Commentaires finaux">{phaseData.commentaires}</Champ></div>}
          {(phaseData.inspecteur_fichiers || []).map((f: any, i: number) => <FichierLigne key={i} nom={f.nom || `Fichier ${i + 1}`} url={f.url} />)}
        </Bloc>
        <Bloc titre="Rappel du dossier" icone={<Shield className="w-4 h-4 text-brand" />}>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <Champ label="Référence">{certification?.reference || '—'}</Champ>
            <Champ label="N° certificat">{certification?.numero_cert || '—'}</Champ>
            <Champ label="Délivrance">{fmtDate(certification?.date_delivrance)}</Champ>
            <Champ label="Expiration">{fmtDate(certification?.date_expiration)}</Champ>
            <Champ label="Statut du dossier">{String(certification?.statut_global || '—').replace(/_/g, ' ')}</Champ>
          </div>
        </Bloc>
      </div>
    )
  }

  if (!mounted || !open) return null

  const tabs = [
    { id: 'ensemble', label: "Vue d'ensemble" },
    { id: 'details', label: 'Détails complets' },
    { id: 'ia', label: 'Assistant AERORISQ' },
  ]

  return (
    <FormShell
      open={mounted && open}
      onClose={() => onOpenChange(false)}
      title={`Phase ${phase} — ${TITRES[phase] || ''}`}
      icon={Eye}
      size="3xl"
      dataRole={userRole}
      progress={progression}
      tabs={tabs}
      activeTab={activeTab}
      onTabChange={setActiveTab}
      footer={
        <div className="flex items-center justify-between gap-3 w-full flex-wrap">
          <span className="text-xs text-muted-foreground flex items-center gap-1.5">
            <RefreshCw className="w-3.5 h-3.5" /> Données mises à jour en direct
          </span>
          <div className="flex gap-2">
            <button className="btn btn-secondary" onClick={() => onOpenChange(false)}>
              <Lock className="w-4 h-4" /> Fermer
            </button>
            {canEdit && (
              <button
                className="btn btn-primary gap-2"
                onClick={() => { onOpenChange(false); onEdit?.() }}
              >
                <PenSquare className="w-4 h-4" /> {isCompleted ? "Modifier l'équipe / la phase" : 'Modifier la phase'}
              </button>
            )}
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div>
            <p className="text-sm text-foreground font-medium">{aerodrome?.nom} ({aerodrome?.code_oaci})</p>
            <p className="text-xs text-muted-foreground">{certification?.reference || 'Dossier de certification'} · Phase {phase}/5</p>
          </div>
          <span className={`badge ${isCompleted ? 'success' : isLocked ? 'neutral' : 'primary'}`}>{statutLabel}</span>
        </div>

        {activeTab === 'ensemble' && (
          <div className="space-y-4">
            <div className="p-4 rounded-2xl border border-brand/20 bg-gradient-to-br from-brand-soft/10 to-transparent">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-1 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-brand" /> Synthèse de la phase
              </p>
              <p className="text-sm text-foreground leading-relaxed">{resume}</p>
            </div>

            <Bloc titre="Repères chronologiques" icone={<Calendar className="w-4 h-4 text-brand" />}>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <Champ label="Début">{fmtDate(phaseData.date_debut || phaseData.date_reception || phaseData.date_verification)}</Champ>
                <Champ label={phase === 3 ? 'Fin de la phase 3' : 'Fin / clôture'}>{phase === 3 ? fmtDate(dateFin3.date) : fmtDate(phaseData.cloture_le || phaseData.date_fin)}</Champ>
                <Champ label="Dernière activité">{fmtDate(phaseData.last_activity)}</Champ>
                <Champ label="Progression">{progression} %</Champ>
              </div>
              {phase === 3 && dateFin3.date && (
                <p className="text-[11px] text-muted-foreground mt-2">
                  La date de fin affichée correspond à la fin réelle de la phase 3 ({dateFin3.libelle.toLowerCase()}).
                </p>
              )}
            </Bloc>

            <Bloc titre="Progression étape par étape" icone={<ListChecks className="w-4 h-4 text-brand" />}>
              <ol className="space-y-2">
                {etapes.map((e, i) => {
                  const b = badgeEtat(e.etat)
                  return (
                    <li key={e.id} className="flex items-start gap-3 p-2.5 rounded-xl border border-border bg-background/60">
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-[11px] font-mono text-muted-foreground w-4">{i + 1}.</span>
                        {iconeEtat(e.etat)}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-foreground">{e.label}</p>
                        {e.description && <p className="text-xs text-muted-foreground">{e.description}</p>}
                      </div>
                      <span className={`badge ${b.cls} shrink-0`}>{b.label}</span>
                    </li>
                  )
                })}
              </ol>
            </Bloc>

            {(recommandations.length > 0 || isLocked) && (
              <Bloc titre="Points d’attention et prochaines actions" icone={<AlertTriangle className="w-4 h-4 text-warning" />}>
                {isLocked ? (
                  <p className="text-sm text-muted-foreground">Cette phase est verrouillée tant que les phases précédentes ne sont pas clôturées.</p>
                ) : (
                  <ul className="space-y-1.5">
                    {recommandations.map((r, i) => (
                      <li key={i} className="text-sm text-foreground flex items-start gap-2">
                        <span className="w-1.5 h-1.5 rounded-full bg-warning mt-1.5 shrink-0" />{r}
                      </li>
                    ))}
                  </ul>
                )}
              </Bloc>
            )}
          </div>
        )}

        {activeTab === 'details' && renderDetails()}

        {activeTab === 'ia' && (
          <div className="space-y-4">
            <div className="p-4 rounded-2xl border border-brand/20 bg-gradient-to-br from-brand-soft/10 to-transparent">
              <p className="text-sm font-semibold text-foreground flex items-center gap-2 mb-1">
                <AerorisqMark className="w-4 h-4 text-brand" /> Assistant AERORISQ — analyse de la phase {phase}
              </p>
              <p className="text-xs text-muted-foreground mb-3">
                Synthèse compréhensive de l’état de la phase et des prochaines actions. L’IA est sollicitée à la demande ; le plan d’action ci-dessous reste disponible même hors connexion.
              </p>
              <button type="button" onClick={lancerAnalyseIA} disabled={iaLoading} className="btn btn-primary gap-2">
                {iaLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                {iaLoading ? 'Analyse en cours…' : iaTexte ? 'Relancer l’analyse IA' : 'Analyser cette phase avec AERORISQ'}
              </button>
            </div>

            {iaErreur && (
              <div className="p-3 rounded-xl border border-warning/40 bg-warning/10 text-xs text-foreground flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-warning shrink-0 mt-0.5" />
                <span>Analyse IA momentanément indisponible ({iaErreur}). Le plan d’action déterministe ci-dessous reste applicable.</span>
              </div>
            )}

            {iaTexte && (
              <Bloc titre="Analyse générée par AERORISQ" icone={<AerorisqMark className="w-4 h-4 text-brand" />}>
                <div className="text-sm text-foreground whitespace-pre-wrap leading-relaxed">{iaTexte}</div>
              </Bloc>
            )}

            <Bloc titre="Plan d’action déterministe" icone={<ListChecks className="w-4 h-4 text-brand" />}>
              {recommandations.length === 0 ? (
                <p className="text-sm text-muted-foreground">Aucune action en attente : les étapes de cette phase sont complètes.</p>
              ) : (
                <ul className="space-y-1.5">
                  {recommandations.map((r, i) => (
                    <li key={i} className="text-sm text-foreground flex items-start gap-2">
                      <span className="text-brand font-semibold shrink-0">{i + 1}.</span>{r}
                    </li>
                  ))}
                </ul>
              )}
            </Bloc>
          </div>
        )}
      </div>
    </FormShell>
  )
}

export default PhaseDetailsModal
