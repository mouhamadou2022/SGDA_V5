'use client'

// components/modules/usoap-aga/UsoapAgaModule.tsx
// Module USOAP CMA – AGA : 12 espaces internes, état local au module (aucun
// ajout au store Zustand global), API serveur dédiées /api/usoap/*.

import React, { useCallback, useEffect, useMemo, useState } from 'react'
import {
  LayoutDashboard, BookOpen, GitBranch, FileText, ClipboardCheck,
  SlidersHorizontal, CalendarRange, Target, BarChart3, BellRing,
  FlaskConical, Download, Globe, ShieldCheck, ListTodo, MessageSquare,
} from 'lucide-react'
import { ModuleHeader } from '@/components/layout/ModuleHeader'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { appelApi, BlocErreur, Chargement, classesFocus, classesInput, EspaceUsoapProps } from './helpers'
import { TableauBordEspace } from './TableauBordEspace'
import { ReferentielEspace } from './ReferentielEspace'
import { EvolutionReferentielEspace } from './EvolutionReferentielEspace'
import { DocumentsEspace } from './DocumentsEspace'
import { PreuvesEspace } from './PreuvesEspace'
import { EvaluationsEiEspace } from './EvaluationsEiEspace'
import { CyclesMissionsEspace } from './CyclesMissionsEspace'
import { PacEspace } from './PacEspace'
import { CockpitEspace } from './CockpitEspace'
import { AlertesEspace } from './AlertesEspace'
import { PreparationsEspace } from './PreparationsEspace'
import { GouvernanceEspace } from './GouvernanceEspace'
import { SupervisionAdminEspace } from './SupervisionAdminEspace'
import { MonTravailEspace } from './MonTravailEspace'
import { ContributionsEspace } from './ContributionsEspace'

const ESPACES: Array<{ id: string; label: string; icon: React.ElementType; adminOnly?: boolean; inspectorOnly?: boolean }> = [
  { id: 'supervision', label: 'Supervision AERORISQ', icon: ShieldCheck, adminOnly: true },
  { id: 'mon-travail', label: 'Mon travail USOAP', icon: ListTodo, inspectorOnly: true },
  { id: 'contributions', label: 'Corrections, preuves & leçons', icon: MessageSquare },
  { id: 'tableau-bord', label: 'Tableau de bord', icon: LayoutDashboard },
  { id: 'referentiel', label: 'Référentiel PQ AGA', icon: BookOpen },
  { id: 'evolution', label: 'Évolution du référentiel', icon: GitBranch },
  { id: 'documents', label: 'Bibliothèque documentaire', icon: FileText },
  { id: 'preuves', label: 'Dossiers de preuves par PQ', icon: ClipboardCheck },
  { id: 'evaluations', label: 'Évaluations internes & EI', icon: SlidersHorizontal },
  { id: 'cycles', label: 'Cycles, missions & résultats officiels', icon: CalendarRange },
  { id: 'pac', label: 'PAC OACI', icon: Target },
  { id: 'cockpit', label: 'Cockpit graphique PAC & historique', icon: BarChart3 },
  { id: 'alertes', label: 'Surveillance continue & alertes', icon: BellRing },
  { id: 'preparations', label: 'Préparations & simulateur OACI', icon: FlaskConical },
  { id: 'gouvernance', label: 'Exports, assistant & gouvernance', icon: Download },
]

export function UsoapAgaModule({ user }: { user?: any; userRole?: string }) {
  const role = String(user?.role || 'inspector')
  const estAdmin = role === 'admin'
  const utilisateurId = String(user?.id || '')
  const [cycles, setCycles] = useState<any[]>([])
  const [cycleId, setCycleId] = useState<string | null>(null)
  const [espace, setEspace] = useState(estAdmin ? 'supervision' : 'mon-travail')
  const [chargementCycles, setChargementCycles] = useState(true)
  const [erreur, setErreur] = useState('')

  const rafraichirCycles = useCallback(async () => {
    setErreur('')
    try {
      const r = await appelApi<any>('cycles')
      const items = r?.items ?? []
      setCycles(items)
      setCycleId(prev => {
        if (prev && items.some((c: any) => c.id === prev)) return prev
        const enCours = items.find((c: any) => c.statut === 'en_cours')
        return enCours?.id || items[0]?.id || null
      })
    } catch (e) {
      setErreur((e as Error).message)
    } finally {
      setChargementCycles(false)
    }
  }, [])

  useEffect(() => { rafraichirCycles() }, [rafraichirCycles])

  const cycle = useMemo(() => cycles.find((c: any) => c.id === cycleId) || null, [cycles, cycleId])

  const espacesVisibles = ESPACES.filter(e => (!e.adminOnly || estAdmin) && (!e.inspectorOnly || !estAdmin))
  const espaceActif = espacesVisibles.some(e => e.id === espace) ? espace : (estAdmin ? 'supervision' : 'mon-travail')

  const props: EspaceUsoapProps = {
    cycleId,
    cycle,
    cycles,
    role,
    estAdmin,
    utilisateurId,
    onCycleChange: (id: string) => setCycleId(id || null),
    onNaviguer: (id: string) => setEspace(id),
    rafraichirCycles,
  }

  const rendreEspace = () => {
    switch (espaceActif) {
      case 'supervision': return estAdmin ? <SupervisionAdminEspace {...props} /> : <TableauBordEspace {...props} />
      case 'mon-travail': return estAdmin ? <SupervisionAdminEspace {...props} /> : <MonTravailEspace {...props} />
      case 'contributions': return <ContributionsEspace {...props} />
      case 'tableau-bord': return <TableauBordEspace {...props} />
      case 'referentiel': return <ReferentielEspace {...props} />
      case 'evolution': return <EvolutionReferentielEspace {...props} />
      case 'documents': return <DocumentsEspace {...props} />
      case 'preuves': return <PreuvesEspace {...props} />
      case 'evaluations': return <EvaluationsEiEspace {...props} />
      case 'cycles': return <CyclesMissionsEspace {...props} />
      case 'pac': return <PacEspace {...props} />
      case 'cockpit': return <CockpitEspace {...props} />
      case 'alertes': return <AlertesEspace {...props} />
      case 'preparations': return <PreparationsEspace {...props} />
      case 'gouvernance': return <GouvernanceEspace {...props} />
      default: return <TableauBordEspace {...props} />
    }
  }

  return (
    <div className="space-y-5 animate-fade-in" data-module="usoap-aga" data-role={user?.role} aria-busy={chargementCycles}>
      <ModuleHeader
        icon={<Globe className="w-5 h-5" />}
        title="USOAP CMA – AGA"
        description="Référentiel OACI versionné, preuves, évaluations internes, cycle USOAP, EI dynamique, PAC OACI, cockpit graphique et historique inter-missions."
        actions={(
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Badge variant={estAdmin ? 'primary' : 'neutral'}>
              {estAdmin ? 'Administrateur — supervision & validation' : 'Inspecteur — production & propositions'}
            </Badge>
            <label className="text-xs text-foreground/60" htmlFor="usoap-cycle-select">Cycle :</label>
            <select
              id="usoap-cycle-select"
              className={classesInput}
              style={{ minWidth: 240 }}
              value={cycleId || ''}
              onChange={e => props.onCycleChange(e.target.value)}
              disabled={chargementCycles}
              aria-label="Cycle USOAP actif"
            >
              {cycles.length === 0 && <option value="">Aucun cycle</option>}
              {cycles.map((c: any) => (
                <option key={c.id} value={c.id}>
                  {c.code} — {c.libelle} ({c.statut})
                </option>
              ))}
            </select>
          </div>
        )}
      />

      {erreur && <BlocErreur message={erreur} onRetry={rafraichirCycles} />}

      <nav aria-label="Espaces du module USOAP AGA" className="sticky top-0 z-20 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-2 rounded-xl border border-border bg-card/95 p-2 shadow-sm backdrop-blur">
        {espacesVisibles.map((e, index) => {
          const Icone = e.icon
          const actif = espaceActif === e.id
          return (
            <button
              key={e.id}
              type="button"
              title={e.label}
              aria-current={actif ? 'page' : undefined}
              onClick={() => setEspace(e.id)}
              className={`flex flex-col items-start gap-1 rounded-xl border px-3 py-2 text-left transition-colors ${classesFocus} ${
                actif ? 'border-brand bg-brand/10 text-brand' : 'border-border bg-card text-foreground hover:border-brand/40'
              }`}
            >
              <span className="flex items-center gap-1.5 text-[11px] font-semibold text-foreground/50">
                <Icone className="w-3.5 h-3.5" aria-hidden="true" /> {index + 1}
              </span>
              <span className="text-xs font-semibold leading-tight">{e.label}</span>
            </button>
          )
        })}
      </nav>

      <section aria-label={espacesVisibles.find(e => e.id === espaceActif)?.label || 'Espace USOAP AGA'}>
        {chargementCycles ? <Chargement label="Chargement des cycles USOAP…" /> : rendreEspace()}
      </section>

      <Card variant="role" size="sm" contentClassName="text-xs text-foreground/65">
        Module autonome USOAP CMA – AGA : les workflows verrouillés Planning, Surveillance, Écarts et Portail exploitant ne sont pas modifiés.
        Les faits officiels OACI et les estimations internes AERORISQ sont strictement séparés ; aucune étape PAC ne modifie l’EI.
      </Card>
    </div>
  )
}

export default UsoapAgaModule
