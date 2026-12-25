'use client'


import { AerorisqMark } from '@/components/ui/AerorisqMark'
// components/modules/homologation/HomologationPhaseDetailsModal.tsx
// Modale « Voir » d'une phase d'homologation : consultation complète,
// compréhensive et progressive, alimentée en direct par le store (surveillance,
// checklist, écarts, exemptions, documents, équipe…).
// Même principe que la certification : la consultation est en lecture seule,
// l'édition reste dans la modale de phase dédiée via « Modifier la phase ».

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
  RefreshCw,
  PenSquare,
  Lock,
  ExternalLink,
} from 'lucide-react'
import { FormShell } from '@/components/ui/FormShell'
import { useAppStore, type Aerodrome, type Homologation } from '@/lib/store'
import { authFetch } from '@/lib/api/authFetch'
import { lireInstruction } from '@/lib/instructionHabilitation'
import {
  statsChecklistHierarchy,
  type EtatEtape,
  type EtapeProgression,
  type StatsChecklistPhase3,
} from '@/lib/certification/phaseDetails'
import { verifierConditionsDecision } from '@/lib/workflow/decisionGate'
import {
  ecartCouvertParExemptionAcceptee,
  estExemptionAcceptee,
  libelleContrainteExemption,
} from '@/lib/exemptions'
import { normaliserGroupes } from '@/lib/certification/groupesVerification'

const TITRES: Record<number, string> = {
  1: 'Demande Formelle',
  2: 'Vérification sur Site',
  3: 'Délivrance Décision',
}

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  phase: number
  aerodrome: Aerodrome
  homologation?: Homologation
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

export function HomologationPhaseDetailsModal({
  open,
  onOpenChange,
  phase,
  aerodrome,
  homologation,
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
  const checklistItems = useAppStore(s => (s as any).checklistItems || {})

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
  }, [open, phase, homologation?.id])

  const phaseData = ((homologation?.phases_data as Record<string, any> | undefined)?.[`phase${phase}`] || {}) as Record<string, any>
  const phaseActive = homologation?.phase_active || 1
  const isPhase3Completed = phase === 3 && (!!phaseData.cloture_le || homologation?.statut_global === 'homologue' || homologation?.statut_global === 'archive')
  const isLocked = phase > phaseActive && !isPhase3Completed
  const isCompleted = phase < phaseActive || isPhase3Completed
  const canEdit = !!onEdit && !isLocked && (!isCompleted || userRole === 'admin')
  const instruction = lireInstruction(homologation?.phases_data as never)

  // ── Données phase 2 en direct ──
  const planningPhase2 = useMemo(() => {
    if (phase !== 2) return undefined
    return plannings.find((p: any) =>
      p.id === phaseData.planning_id
      || (phaseData.surveillance_id && p.surveillance_id === phaseData.surveillance_id)
    )
  }, [phase, phaseData.planning_id, phaseData.surveillance_id, plannings])

  const surveillance = useMemo(() => {
    if (phase !== 2) return undefined
    return surveillances.find((s: any) =>
      s.id === phaseData.surveillance_id
      || (phaseData.planning_id && s.planning_id === phaseData.planning_id)
    )
  }, [phase, phaseData.surveillance_id, phaseData.planning_id, surveillances])

  const statsChecklist = useMemo<StatsChecklistPhase3>(() => {
    const depuisHierarchie = statsChecklistHierarchy(surveillance?.checklist_hierarchy || [])
    if (depuisHierarchie.total > 0) return depuisHierarchie
    const items: any[] = surveillance?.id ? (checklistItems?.[surveillance.id] || []) : []
    const compteur = { total: 0, sa: 0, ns: 0, nv: 0, na: 0 }
    for (const item of items) {
      const r = String(item?.resultat || '').toUpperCase()
      if (!['SA', 'NS', 'NV', 'NA'].includes(r)) continue
      compteur.total++
      if (r === 'SA') compteur.sa++
      else if (r === 'NS') compteur.ns++
      else if (r === 'NV') compteur.nv++
      else compteur.na++
    }
    const denominateur = compteur.sa + compteur.ns + compteur.nv
    return {
      ...compteur,
      taux: denominateur > 0 ? Math.round((compteur.sa / denominateur) * 100) : 0,
    }
  }, [surveillance, checklistItems])

  const ecartsPhase2 = useMemo(
    () => (phase === 2 && surveillance ? ecarts.filter((e: any) => e.surveillance_id === surveillance.id) : []),
    [phase, surveillance, ecarts],
  )
  const brouillonsPhase2 = useMemo(
    () => (phase === 2 && surveillance ? ecartsRedaction.filter((e: any) => e.surveillance_id === surveillance.id).length : 0),
    [phase, surveillance, ecartsRedaction],
  )
  const exemptionsHomo = useMemo(
    () => exemptions.filter((e: any) => e.parent_id === homologation?.id),
    [exemptions, homologation?.id],
  )
  const exemptionsNonAcceptees = exemptionsHomo.filter((e: any) => !estExemptionAcceptee(e)).length
  const groupesPhase2 = useMemo(
    () => (phase === 2 ? normaliserGroupes(phaseData.groupes) : []),
    [phase, phaseData.groupes],
  )

  const dateFin2 = useMemo(() => {
    if (typeof phaseData.cloture_le === 'string' && phaseData.cloture_le.trim()) {
      return { date: phaseData.cloture_le, libelle: 'Date de clôture de la phase 2' }
    }
    if (typeof phaseData.date_fin === 'string' && phaseData.date_fin.trim()) {
      return { date: phaseData.date_fin, libelle: 'Date de fin de la phase 2' }
    }
    if (typeof surveillance?.date_fin === 'string' && surveillance.date_fin.trim()) {
      return { date: surveillance.date_fin, libelle: 'Fin de la surveillance sur site' }
    }
    return { date: '', libelle: '' }
  }, [phaseData.cloture_le, phaseData.date_fin, surveillance?.date_fin])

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
        { id: 'instruction', label: 'Instruction du dossier', description: (coordsOk && docsOk) ? 'Coordonnées et lettre de demande complètes' : 'Pièces ou coordonnées à compléter', etat: statut === 'favorable' || statut === 'defavorable' ? 'fait' : statut === 'accuse' || statut === 'en_cours' ? 'en_cours' : 'a_faire' },
        { id: 'decision', label: 'Décision', description: phaseData.date_decision ? `Décision le ${fmtDate(phaseData.date_decision)}` : 'Avis favorable, à réviser ou défavorable attendu', etat: decisionOk ? (statut === 'favorable' ? 'fait' : 'bloque') : statut === 'a_reviser' ? 'en_cours' : 'a_faire' },
      ]
    }
    if (phase === 2) {
      const rang = ['planifiee', 'en_cours', 'checklist_signee', 'ecarts_signes', 'rapport_signe', 'lettre_signee', 'transmise', 'archivee']
      const idx = rang.indexOf(String(surveillance?.statut || ''))
      const ecartsTousAcceptes = ecartsPhase2.length === 0 || ecartsPhase2.every((e: any) =>
        e.statut === 'pac_accepte'
        || e.statut === 'cloture'
        || e.statut === 'clos'
        || ecartCouvertParExemptionAcceptee(e.id, exemptionsHomo, { parentId: homologation?.id }),
      )
      const conclusion = !!phaseData.conclusion
      const pacAcceptes = ecartsPhase2.filter((e: any) => e.statut === 'pac_accepte' || e.statut === 'cloture' || e.statut === 'clos').length
      const couvertsExemption = ecartsPhase2.filter((e: any) =>
        e.statut !== 'pac_accepte' && e.statut !== 'cloture' && e.statut !== 'clos'
        && ecartCouvertParExemptionAcceptee(e.id, exemptionsHomo, { parentId: homologation?.id }),
      ).length
      return [
        { id: 'planning', label: "Planning d'homologation créé", description: phaseData.planning_id ? 'Planning lié au dossier' : 'Aucun planning créé', etat: phaseData.planning_id ? 'fait' : 'a_faire' },
        { id: 'surveillance', label: 'Surveillance lancée sur site', description: surveillance ? `Statut : ${String(surveillance.statut || '').replace(/_/g, ' ') || '—'}` : 'En attente de lancement depuis le Planning', etat: surveillance ? (idx >= 1 ? 'fait' : 'en_cours') : phaseData.planning_id ? 'en_cours' : 'a_faire' },
        { id: 'checklist', label: 'Checklist renseignée et signée', description: idx >= 2 ? 'Checklist signée' : 'En cours de saisie / signature', etat: idx >= 2 ? 'fait' : idx === 1 ? 'en_cours' : 'a_faire' },
        { id: 'ecarts', label: 'Écarts rédigés et signés', description: idx >= 3 ? `${ecartsPhase2.length} écart(s) — ${pacAcceptes} PAC accepté(s)${couvertsExemption > 0 ? `, ${couvertsExemption} couvert(s) par exemption` : ''}` : brouillonsPhase2 > 0 ? `${brouillonsPhase2} brouillon(s) en cours` : 'Aucun écart signé pour le moment', etat: idx >= 3 ? 'fait' : idx === 2 ? 'en_cours' : 'a_faire' },
        { id: 'rapport', label: 'Rapport final signé', description: idx >= 4 ? 'Rapport signé' : 'En attente des signatures requises', etat: idx >= 4 ? 'fait' : idx === 3 ? 'en_cours' : 'a_faire' },
        { id: 'lettre', label: 'Lettre de transmission DG signée', description: surveillance?.lettre_signee_url ? 'Lettre chargée' : 'En attente du document signé DG', etat: idx >= 5 ? 'fait' : idx === 4 ? 'en_cours' : 'a_faire' },
        { id: 'transmission', label: 'Transmission au portail exploitant', description: idx >= 6 ? 'Dossier transmis' : 'Après lettre DG et vérification des prérequis', etat: idx >= 6 ? 'fait' : 'a_faire' },
        { id: 'conclusion', label: 'Conclusion de la phase 2', description: conclusion ? `Conclusion : ${String(phaseData.conclusion).replace(/_/g, ' ')}` : 'Déverrouillée après transmission, PAC acceptés et exemptions évaluées', etat: conclusion ? 'fait' : (idx >= 6 && ecartsTousAcceptes && exemptionsNonAcceptees === 0) ? 'en_cours' : 'a_faire' },
      ]
    }
    if (phase === 3) {
      const survId = phaseData.surveillance_id || (homologation?.phases_data as any)?.phase2?.surveillance_id || null
      const controle = verifierConditionsDecision({
        surveillanceId: survId,
        surveillance: surveillances.find((s: any) => s.id === survId) || null,
        ecarts,
        exemptions,
        parentId: homologation?.id || null,
        profilRisque: profilsRisque?.[aerodrome?.id] || null,
      })
      const decisionRenseignee = !!(phaseData.numero_decision && phaseData.date_delivrance && phaseData.nature_decision)
      return [
        { id: 'controles', label: 'Contrôles préalables', description: controle.ok ? 'Toutes les conditions sont réunies' : controle.points.filter((p: any) => p.bloquant && !p.ok).map((p: any) => p.label).join(' ; '), etat: controle.ok ? 'fait' : 'bloque' },
        { id: 'infos', label: "Informations de la décision", description: phaseData.numero_decision ? `N° ${phaseData.numero_decision}` : 'Numéro, date et nature à renseigner', etat: decisionRenseignee ? 'fait' : 'en_cours' },
        { id: 'signature', label: 'Décision signée', description: phaseData.decision_url ? 'PDF signé disponible' : 'En attente du PDF signé', etat: phaseData.decision_url ? 'fait' : 'a_faire' },
        { id: 'notification', label: 'Notification exploitant', description: phaseData.notification_envoyee ? 'Notification confirmée' : 'En attente', etat: phaseData.notification_envoyee ? 'fait' : 'a_faire' },
      ]
    }
    return []
  }, [phase, phaseData, surveillance, ecartsPhase2, brouillonsPhase2, exemptionsHomo, exemptionsNonAcceptees, homologation, ecarts, exemptions, profilsRisque, aerodrome?.id, surveillances])

  const progression = useMemo(() => {
    if (isCompleted) return 100
    if (isLocked) return 0
    const faits = etapes.filter(e => e.etat === 'fait').length
    if (etapes.length === 0) return 0
    return Math.round((faits / etapes.length) * 100)
  }, [isCompleted, isLocked, etapes])

  const conditionsDecision = useMemo(() => {
    if (phase !== 3) return null
    const survId = phaseData.surveillance_id || (homologation?.phases_data as any)?.phase2?.surveillance_id || null
    return verifierConditionsDecision({
      surveillanceId: survId,
      surveillance: surveillances.find((s: any) => s.id === survId) || null,
      ecarts,
      exemptions,
      parentId: homologation?.id || null,
      profilRisque: profilsRisque?.[aerodrome?.id] || null,
    })
  }, [phase, phaseData.surveillance_id, homologation, surveillances, ecarts, exemptions, profilsRisque, aerodrome?.id])

  const resume = useMemo(() => {
    if (phase === 1) {
      return phaseData.statut
        ? `Demande formelle reçue le ${fmtDate(phaseData.date_reception)}. Décision : ${String(phaseData.statut).replace(/_/g, ' ')}.`
        : "Aucune demande exploitant reçue pour cet aérodrome."
    }
    if (phase === 2) {
      if (!surveillance) {
        if (phaseData.planning_id) {
          return "Le planning d'homologation est créé mais la surveillance n'est pas encore lancée. Lancez la surveillance depuis le module Planning pour démarrer la vérification sur site."
        }
        return "Aucune surveillance n'est encore liée à la phase 2. Créez le planning d'homologation puis lancez la surveillance sur site."
      }
      const statut = String(surveillance.statut || '').replace(/_/g, ' ')
      const morceaux = [
        `Surveillance ${statut || 'en cours'} sur ${surveillance.portee?.length || 0} domaine(s).`,
        statsChecklist.total > 0
          ? `Checklist : ${statsChecklist.total} points évalués, taux de conformité ${statsChecklist.taux} % (${statsChecklist.sa} SA, ${statsChecklist.ns} NS, ${statsChecklist.nv} NV, ${statsChecklist.na} NA).`
          : 'Checklist non encore renseignée.',
        ecartsPhase2.length > 0
          ? `${ecartsPhase2.length} écart(s) identifié(s), dont ${ecartsPhase2.filter((e: any) => e.statut === 'pac_accepte' || e.statut === 'cloture' || e.statut === 'clos').length} avec PAC accepté(s).`
          : 'Aucun écart enregistré.',
      ]
      if (dateFin2.date) {
        morceaux.push(`Fin de la phase 2 : ${fmtDate(dateFin2.date)} (${dateFin2.libelle.toLowerCase()}).`)
      }
      return morceaux.join(' ')
    }
    if (phaseData.numero_decision) {
      const nature = String(phaseData.nature_decision || '').replace(/_/g, ' ')
      return `Décision ${phaseData.numero_decision}${nature ? ` (${nature})` : ''}, délivrée le ${fmtDate(phaseData.date_delivrance)}${phaseData.date_expiration ? `, valable jusqu'au ${fmtDate(phaseData.date_expiration)}` : ''}.`
    }
    return "Décision d'homologation non encore rendue."
  }, [phase, phaseData, surveillance, statsChecklist, ecartsPhase2, dateFin2])

  const recommandations = useMemo(() => {
    const out: string[] = []
    for (const e of etapes) {
      if (e.etat === 'bloque') out.push(`À débloquer : ${e.label}${e.description ? ` — ${e.description}` : ''}`)
      else if (e.etat === 'a_faire' || e.etat === 'en_cours') out.push(`${e.etat === 'en_cours' ? 'À poursuivre' : 'À réaliser'} : ${e.label}${e.description ? ` — ${e.description}` : ''}`)
    }
    if (phase === 2 && surveillance && statsChecklist.total === 0) {
      out.push('Ouvrir la checklist de la surveillance pour renseigner les items.')
    }
    return out.slice(0, 8)
  }, [etapes, phase, surveillance, statsChecklist.total])

  const contexteIA = useMemo(() => {
    return [
      `Aérodrome : ${aerodrome?.code_oaci} — ${aerodrome?.nom}`,
      `Dossier : ${homologation?.reference || '—'} (phase active ${phaseActive}/3)`,
      `Phase consultée : ${phase} — ${TITRES[phase] || ''} (${isCompleted ? 'terminée' : isLocked ? 'verrouillée' : 'en cours'})`,
      `Synthèse : ${resume}`,
      `Étapes : ${etapes.map(e => `${e.label} [${e.etat}]`).join(' ; ')}`,
      phase === 2 && surveillance
        ? `Surveillance : statut ${surveillance.statut}, portée ${(surveillance.portee || []).join(', ')}, checklist ${statsChecklist.sa} SA / ${statsChecklist.ns} NS / ${statsChecklist.nv} NV / ${statsChecklist.na} NA (taux ${statsChecklist.taux}%), ${ecartsPhase2.length} écart(s), fin ${fmtDate(dateFin2.date)}.`
        : '',
      phase === 2 && groupesPhase2.length > 0
        ? `Groupes : ${groupesPhase2.map(g => `${g.nom} (${g.domaines.join('/')}) — chef ${nomUtilisateur(utilisateurs.find((u: any) => u.id === g.chef_id))}`).join(' ; ')}.`
        : '',
    ].filter(Boolean).join('\n')
  }, [aerodrome, homologation, phaseActive, phase, isCompleted, isLocked, resume, etapes, surveillance, statsChecklist, ecartsPhase2.length, dateFin2.date, groupesPhase2, utilisateurs])

  const lancerAnalyseIA = async () => {
    if (iaLoading) return
    setIaLoading(true)
    setIaErreur('')
    try {
      const prompt = `Tu es AERORISQ, assistant décisionnel de l'ANACIM (Sénégal). Rédige en français, ton institutionnel, une analyse compréhensive et progressive de cette phase du processus d'homologation d'aérodrome. Explique où en est la phase, les points acquis, ce qui reste à faire, les risques/blocages et les prochaines actions concrètes. Ne réinvente aucune donnée absente.\n\n${contexteIA}\n\nStructure attendue : 1) Situation actuelle, 2) Acquis, 3) Points de vigilance, 4) Prochaines étapes recommandées.`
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

  const statutLabel = isCompleted ? 'Terminée' : isLocked ? 'Verrouillée' : phase === 3 && phaseData.numero_decision
    ? `Décision — ${String(phaseData.nature_decision || '').replace(/_/g, ' ')}`
    : phaseData.conclusion
      ? `En cours — conclusion : ${String(phaseData.conclusion).replace(/_/g, ' ')}`
      : phaseData.statut ? String(phaseData.statut).replace(/_/g, ' ') : 'En cours'

  const renderDetails = () => {
    if (phase === 1) {
      const docs = Object.entries(phaseData.documents || {}).filter(([, v]) => v)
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
              <Champ label="Statut">{phaseData.statut ? String(phaseData.statut).replace(/_/g, ' ') : '—'}</Champ>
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
                ? <FichierLigne nom={phaseData.lettre_intent_name || 'Demande d’homologation'} url={phaseData.lettre_intent_url} />
                : <p className="text-xs text-muted-foreground">Demande d’homologation non fournie.</p>}
              {docs.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {docs.map(([key]) => (
                    <span key={key} className="badge neutral text-[11px]">{String(key).replace(/_/g, ' ')}</span>
                  ))}
                </div>
              )}
              {phaseData.rapport_evaluation_url && (
                <FichierLigne nom="Rapport d’évaluation" url={phaseData.rapport_evaluation_url} />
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
              <Champ label="Responsable">{nomUtilisateur(utilisateurs.find((u: any) => u.id === (instruction.responsable_id || phaseData.responsable_id)))}</Champ>
              <Champ label="Chef d’équipe">{nomUtilisateur(utilisateurs.find((u: any) => u.id === (instruction.chef_id || phaseData.chef_id)))}</Champ>
              <Champ label="Équipe interne">{((instruction.equipe_ids?.length ? instruction.equipe_ids : phaseData.equipe_ids) || []).length > 0
                ? ((instruction.equipe_ids?.length ? instruction.equipe_ids : phaseData.equipe_ids) || []).map((id: string) => nomUtilisateur(utilisateurs.find((u: any) => u.id === id))).join(', ')
                : '—'}</Champ>
              <Champ label="Experts externes">{(instruction.externes || []).length > 0 ? (instruction.externes || []).map((e: any) => e.nom).join(', ') : '—'}</Champ>
            </div>
          </Bloc>
        </div>
      )
    }

    if (phase === 2) {
      const equipeIds: string[] = Array.isArray(phaseData.equipe_ids) && phaseData.equipe_ids.length > 0
        ? phaseData.equipe_ids
        : (instruction.equipe_ids || [])
      const chefId = phaseData.chef_id || instruction.chef_id || surveillance?.chef_id
      const planningCible = planningPhase2
      return (
        <div className="space-y-4">
          <Bloc titre="Planning et surveillance" icone={<Calendar className="w-4 h-4 text-brand" />}>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <Champ label="Planning">{planningCible ? `${planningCible.type || 'homologation'} — ${String(planningCible.statut || '').replace(/_/g, ' ') || '—'}` : phaseData.planning_id ? 'Planning lié' : 'Aucun planning'}</Champ>
              <Champ label="Période prévue">{planningCible ? `${fmtDate(planningCible.date_debut)} → ${fmtDate(planningCible.date_fin)}` : '—'}</Champ>
              <Champ label="Surveillance">{surveillance ? `Statut : ${String(surveillance.statut || '').replace(/_/g, ' ')}` : phaseData.surveillance_id ? 'Surveillance liée' : 'Non lancée'}</Champ>
              <Champ label="Dates de surveillance">{surveillance ? `${fmtDate(surveillance.date_debut)} → ${fmtDate(surveillance.date_fin)}` : '—'}</Champ>
              <Champ label="Date de début de la phase 2">{fmtDate(phaseData.date_debut || phaseData.date_verification)}</Champ>
              <Champ label="Date de fin de la phase 2">
                {dateFin2.date ? <>{fmtDate(dateFin2.date)} <span className="text-xs text-muted-foreground">({dateFin2.libelle})</span></> : '—'}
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

          <Bloc titre="Équipe de vérification et groupes" icone={<Users className="w-4 h-4 text-brand" />}>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <Champ label="Chef d’équipe">{nomUtilisateur(utilisateurs.find((u: any) => u.id === chefId))}</Champ>
              <Champ label="Équipe interne">{equipeIds.length > 0 ? equipeIds.map((id: string) => nomUtilisateur(utilisateurs.find((u: any) => u.id === id))).join(', ') : '—'}</Champ>
            </div>
            {groupesPhase2.length === 0 ? (
              <p className="text-xs text-muted-foreground mt-3">Aucun groupe de vérification configuré.</p>
            ) : (
              <div className="space-y-2 mt-3">
                {groupesPhase2.map(g => (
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
                    <p className="font-semibold text-foreground">{ecartsPhase2.length} ({ecartsPhase2.filter((e: any) => e.statut === 'pac_accepte' || e.statut === 'cloture' || e.statut === 'clos').length} PAC accepté(s))</p>
                  </div>
                  <div className="p-2 rounded-lg border border-border bg-background">
                    <span className="text-muted-foreground">Exemptions</span>
                    <p className="font-semibold text-foreground">{exemptionsHomo.length > 0 ? `${exemptionsHomo.length} (${exemptionsNonAcceptees} à évaluer/accepter)` : 'Aucune'}</p>
                  </div>
                </div>
                {ecartsPhase2.length > 0 && (
                  <div className="space-y-1">
                    {ecartsPhase2.map((e: any) => (
                      <div key={e.id} className="flex items-center justify-between gap-2 text-xs px-2 py-1.5 rounded-lg border border-border bg-background">
                        <span className="truncate text-foreground"><span className="font-mono text-muted-foreground mr-1.5">{e.reference || '—'}</span>{String(e.libelle || '').replace(/<[^>]*>/g, '').slice(0, 120)}</span>
                        <span className="badge neutral shrink-0">{String(e.statut || '—').replace(/_/g, ' ')}</span>
                      </div>
                    ))}
                  </div>
                )}
                {exemptionsHomo.length > 0 && (
                  <div className="space-y-1">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Exemptions liées aux écarts</p>
                    {exemptionsHomo.map((ex: any) => {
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
                            <p className="text-muted-foreground">{ex.mesures.length} mesure(s) d’atténuation suivie(s) en surveillance continue</p>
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
                  {phaseData.rapport_verification_url && <FichierLigne nom="Rapport de vérification" url={phaseData.rapport_verification_url} />}
                  {(phaseData.inspecteur_fichiers || []).map((f: any, i: number) => (
                    <FichierLigne key={i} nom={f.nom || `Fichier ${i + 1}`} url={f.url} />
                  ))}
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

    if (phase === 3) {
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
          <Bloc titre="Décision d’homologation" icone={<Shield className="w-4 h-4 text-brand" />}>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <Champ label="N° décision">{phaseData.numero_decision || '—'}</Champ>
              <Champ label="Nature de la décision">{phaseData.nature_decision ? String(phaseData.nature_decision).replace(/_/g, ' ') : '—'}</Champ>
              <Champ label="Date de délivrance">{fmtDate(phaseData.date_delivrance)}</Champ>
              <Champ label="Date d’expiration">{fmtDate(phaseData.date_expiration)}</Champ>
              <Champ label="Signataire">{nomUtilisateur(utilisateurs.find((u: any) => u.id === phaseData.signataire_id))}</Champ>
              <Champ label="Notification exploitant">{phaseData.notification_envoyee ? 'Envoyée' : 'Non envoyée'}</Champ>
              <Champ label="Clôture de la phase">{fmtDate(phaseData.cloture_le)}</Champ>
              <Champ label="Date de signature">{fmtDate(phaseData.date_signature)}</Champ>
            </div>
            {phaseData.conditions_exploitation && <div className="mt-3"><Champ label="Conditions d’exploitation">{phaseData.conditions_exploitation}</Champ></div>}
            {phaseData.decision_url && <div className="mt-3"><FichierLigne nom="Décision d’homologation signée (PDF)" url={phaseData.decision_url} date={phaseData.date_signature} /></div>}
            {(phaseData.inspecteur_fichiers || []).map((f: any, i: number) => <FichierLigne key={i} nom={f.nom || `Fichier ${i + 1}`} url={f.url} />)}
          </Bloc>
        </div>
      )
    }

    return null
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
                <PenSquare className="w-4 h-4" /> Modifier la phase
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
            <p className="text-xs text-muted-foreground">{homologation?.reference || "Dossier d'homologation"} · Phase {phase}/3</p>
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
                <Champ label="Début">{fmtDate(phaseData.date_debut || phaseData.date_reception || phaseData.date_verification || phaseData.date_delivrance)}</Champ>
                <Champ label={phase === 2 ? 'Fin de la phase 2' : 'Fin / clôture'}>{phase === 2 ? fmtDate(dateFin2.date) : fmtDate(phaseData.cloture_le || phaseData.date_fin)}</Champ>
                <Champ label="Dernière activité">{fmtDate(phaseData.last_activity)}</Champ>
                <Champ label="Progression">{progression} %</Champ>
              </div>
              {phase === 2 && dateFin2.date && (
                <p className="text-[11px] text-muted-foreground mt-2">
                  La date de fin affichée correspond à la fin réelle de la phase 2 ({dateFin2.libelle.toLowerCase()}).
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

export default HomologationPhaseDetailsModal
