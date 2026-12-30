// components/modules/kit-inspecteur/TemporaliteReglementairePanel.tsx
// Lot 3 — Échéancier réglementaire et impact sur les templates de checklists.
// Lecture seule : s'appuie sur le moteur pur `lib/temporaliteSynthese`.

'use client'

import { useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  CheckCircle2,
  Clock,
  FileText,
  LayoutList,
  Shield,
} from 'lucide-react'
import { useAppStore } from '@/lib/store'
import { Card } from '@/components/ui/card'
import {
  construireSyntheseTemporalite,
  type DispositionResume,
  type GroupeDispositions,
  type TemplateImpactTemporal,
  type TransitionReglementaire,
} from '@/lib/temporaliteSynthese'
import { formaterDateFr, normaliserDateReference } from '@/lib/temporaliteReglementaire'
import type { AlerteTemporalite } from '@/lib/checklistTemporalite'

const LABEL_TRANSITION: Record<TransitionReglementaire['type'], string> = {
  bascule: 'Bascule réglementaire',
  debut: 'Entrée en applicabilité',
  fin: "Fin d'applicabilité",
}

const LABEL_ALERTE: Record<AlerteTemporalite, string> = {
  aucune: 'Applicable',
  echeance_proche: 'Échéance proche',
  version_alternative: 'Version alternative',
  non_applicable: 'Non applicable',
}

const BADGE_ALERTE: Record<AlerteTemporalite, string> = {
  aucune: 'success',
  echeance_proche: 'warning',
  version_alternative: 'primary',
  non_applicable: 'danger',
}

function aujourdhuiIso(): string {
  return new Date().toISOString().slice(0, 10)
}

function libelleJours(jours: number): string {
  if (jours === 0) return "Aujourd'hui"
  if (jours > 0) return `Dans ${jours} j`
  return `Il y a ${Math.abs(jours)} j`
}

function classeStatut(statut: TransitionReglementaire['statut']): string {
  if (statut === 'aujourdhui') return 'warning'
  if (statut === 'a_venir') return 'primary'
  return 'neutral'
}

function ChipsDispositions({ groupe }: { groupe: GroupeDispositions }) {
  if (groupe.total === 0) return <span className="text-xs text-muted-foreground">—</span>
  const principaux = groupe.principaux.slice(0, 6)
  const paragraphes = groupe.paragraphes.slice(0, 8)
  const affiches = principaux.length + paragraphes.length
  const reste = groupe.total - affiches
  return (
    <div className="flex flex-wrap gap-1">
      {principaux.map((p: DispositionResume) => (
        <span
          key={`${p.type}:${p.identifiant}`}
          className="rounded border border-border bg-muted/20 px-1.5 py-0.5 font-mono text-[11px] text-foreground"
        >
          {p.libelle}
        </span>
      ))}
      {paragraphes.map(id => (
        <span
          key={`p:${id}`}
          className="rounded border border-border px-1.5 py-0.5 font-mono text-[11px] text-foreground"
        >
          § {id}
        </span>
      ))}
      {reste > 0 && (
        <span className="rounded px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
          +{reste} autre{reste > 1 ? 's' : ''}
        </span>
      )}
    </div>
  )
}

function CarteTransition({ transition }: { transition: TransitionReglementaire }) {
  const titreDate = transition.type === 'bascule'
    ? `Bascule au ${formaterDateFr(transition.date)}`
    : transition.type === 'debut'
      ? `Applicable à compter du ${formaterDateFr(transition.date)}`
      : `Fin d'applicabilité le ${formaterDateFr(transition.date)}`

  return (
    <div className="rounded-lg border border-border p-3 space-y-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-foreground">
          <Calendar className="w-3.5 h-3.5 text-brand" />
          {titreDate}
        </span>
        <span className={`badge ${classeStatut(transition.statut)}`}>
          {libelleJours(transition.joursRestants)}
        </span>
        <span className="badge outline">{LABEL_TRANSITION[transition.type]}</span>
        <span className="ml-auto inline-flex items-center gap-1.5 text-xs font-medium text-foreground">
          <FileText className="w-3.5 h-3.5 text-muted-foreground" />
          {transition.documentNom}
        </span>
      </div>

      {transition.type === 'bascule' ? (
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_auto_1fr] gap-2 items-start">
          <div className="space-y-1">
            <p className="text-xs font-semibold text-foreground">
              Version sortante
              {transition.dateFinSortante && transition.dateFinSortante !== transition.date && (
                <span className="font-normal text-muted-foreground">
                  {' '}— jusqu'au {formaterDateFr(transition.dateFinSortante)}
                </span>
              )}
            </p>
            <ChipsDispositions groupe={transition.sortants} />
          </div>
          <ArrowRight className="hidden lg:block w-4 h-4 text-muted-foreground mt-5" />
          <div className="space-y-1">
            <p className="text-xs font-semibold text-foreground">Version entrante</p>
            <ChipsDispositions groupe={transition.entrants} />
          </div>
        </div>
      ) : (
        <div className="space-y-1">
          <p className="text-xs font-semibold text-foreground">
            {transition.type === 'fin' ? 'Dispositions concernées' : 'Dispositions entrantes'}
          </p>
          <ChipsDispositions groupe={transition.type === 'fin' ? transition.sortants : transition.entrants} />
        </div>
      )}

      {transition.echeanceProche && transition.statut !== 'passee' && (
        <p className="inline-flex items-center gap-1.5 text-xs font-medium text-warning">
          <AlertTriangle className="w-3.5 h-3.5" />
          Échéance proche : prévoir la mise à jour des checklists et la communication aux exploitants.
        </p>
      )}
    </div>
  )
}

function CarteImpactTemplate({ impact }: { impact: TemplateImpactTemporal }) {
  const a = impact.alertesParType
  return (
    <div className="rounded-lg border border-border p-3 space-y-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-foreground">
          <LayoutList className="w-3.5 h-3.5 text-brand" />
          {impact.templateId}
        </span>
        <span className="badge outline">
          {impact.itemsAnnotes}/{impact.totalItems} items avec fenêtre
        </span>
        {a.non_applicable > 0 && (
          <span className="badge danger">{a.non_applicable} non applicable{a.non_applicable > 1 ? 's' : ''}</span>
        )}
        {a.version_alternative > 0 && (
          <span className="badge primary">{a.version_alternative} version{a.version_alternative > 1 ? 's' : ''} alternative{a.version_alternative > 1 ? 's' : ''}</span>
        )}
        {a.echeance_proche > 0 && (
          <span className="badge warning">{a.echeance_proche} échéance{a.echeance_proche > 1 ? 's' : ''} proche{a.echeance_proche > 1 ? 's' : ''}</span>
        )}
      </div>

      {impact.exemplesAlertes.length > 0 && (
        <ul className="space-y-2">
          {impact.exemplesAlertes.map(ex => (
            <li key={`${ex.itemId}:${ex.alerte}`} className="rounded border border-border/70 p-2 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-[11px] font-semibold text-foreground">{ex.numero}</span>
                <span className={`badge ${BADGE_ALERTE[ex.alerte] || 'neutral'}`}>
                  {LABEL_ALERTE[ex.alerte] || ex.alerte}
                </span>
                {ex.joursAvantEcheance !== undefined && (
                  <span className="text-[11px] text-muted-foreground">dans {ex.joursAvantEcheance} j</span>
                )}
              </div>
              {ex.reference && (
                <p className="text-[11px] font-mono text-muted-foreground break-words">{ex.reference}</p>
              )}
              {ex.message && <p className="text-xs text-foreground">{ex.message}</p>}
              {ex.referenceAlternative && (
                <p className="text-xs font-medium text-brand">Version applicable : {ex.referenceAlternative}</p>
              )}
            </li>
          ))}
        </ul>
      )}
      {impact.itemsEnAlerte > impact.exemplesAlertes.length && (
        <p className="text-xs text-muted-foreground">
          +{impact.itemsEnAlerte - impact.exemplesAlertes.length} autre(s) item(s) en alerte dans ce template.
        </p>
      )}
    </div>
  )
}

export default function TemporaliteReglementairePanel() {
  const documents = useAppStore(s => s.kitDocuments || [])
  const masterChecklists = useAppStore(s => s.masterChecklists || {})
  const ensureKitDocumentContents = useAppStore(s => s.ensureKitDocumentContents)
  const [dateReference, setDateReference] = useState<string>(() => aujourdhuiIso())
  const [chargement, setChargement] = useState(true)

  // Les fenêtres de paragraphes proviennent des chunks du texte intégral,
  // hydraté à la demande à l'ouverture du panneau.
  useEffect(() => {
    let actif = true
    Promise.resolve()
      .then(() => ensureKitDocumentContents?.())
      .catch(() => {})
      .finally(() => { if (actif) setChargement(false) })
    return () => { actif = false }
  }, [ensureKitDocumentContents])

  const dateRef = useMemo(() => normaliserDateReference(dateReference), [dateReference])
  const synthese = useMemo(
    () => construireSyntheseTemporalite(documents, {
      date_reference: dateRef,
      templates: masterChecklists,
    }),
    [documents, masterChecklists, dateRef],
  )

  const futures = synthese.transitions.filter(t => t.statut !== 'passee').slice(0, 12)
  const passees = synthese.transitions.filter(t => t.statut === 'passee').slice(-12).reverse()
  const impactsAvecAlertes = synthese.templatesImpactes.filter(t => t.itemsEnAlerte > 0)
  const impactsSansAlerte = synthese.templatesImpactes.filter(t => t.itemsEnAlerte === 0)
  const prochaine = synthese.prochaineEcheance

  return (
    <div className="space-y-6 animate-fade-up">
      <Card
        icon={<Clock className="w-4 h-4 text-brand" />}
        title="Échéances et temporalité réglementaire"
        badge={(
          <span className={`badge ${synthese.totalItemsEnAlerte > 0 ? 'warning' : 'success'}`}>
            {synthese.totalItemsEnAlerte > 0 ? `${synthese.totalItemsEnAlerte} item(s) en alerte` : 'Aucune alerte'}
          </span>
        )}
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <p className="text-sm text-foreground max-w-2xl">
              Synthèse des bascules et échéances d’applicabilité détectées dans les documents du Kit,
              et des templates de checklists impactés à la date de référence. Lecture seule, calcul déterministe.
            </p>
            <label className="text-xs text-foreground">
              <span className="block mb-1 text-muted-foreground">Date de référence (surveillance ou simulation)</span>
              <input
                type="date"
                aria-label="Date de référence de la temporalité réglementaire"
                value={dateReference}
                onChange={e => setDateReference(e.target.value || aujourdhuiIso())}
                className="form-input text-sm"
              />
            </label>
          </div>

          {chargement && (
            <p className="text-xs text-muted-foreground">Chargement des textes intégraux des documents…</p>
          )}

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-lg bg-brand-soft p-3 text-center">
              <p className="text-xs text-muted-foreground">Dispositions temporelles</p>
              <p className="text-2xl font-bold text-brand">{synthese.dispositionsTemporelles}</p>
              <p className="text-[11px] text-muted-foreground">
                sur {synthese.documentsConcernes} document{synthese.documentsConcernes > 1 ? 's' : ''}
              </p>
            </div>
            <div className="rounded-lg bg-warning-soft p-3 text-center">
              <p className="text-xs text-muted-foreground">Prochaine échéance</p>
              <p className="text-lg font-bold text-foreground">
                {prochaine ? formaterDateFr(prochaine.date) : 'Aucune'}
              </p>
              {prochaine && (
                <p className="text-[11px] text-muted-foreground">
                  {libelleJours(prochaine.joursRestants)}
                </p>
              )}
            </div>
            <div className="rounded-lg bg-danger-soft p-3 text-center">
              <p className="text-xs text-muted-foreground">Templates impactés</p>
              <p className="text-2xl font-bold text-danger">{impactsAvecAlertes.length}</p>
              <p className="text-[11px] text-muted-foreground">
                sur {synthese.templatesAnalyses} template{synthese.templatesAnalyses > 1 ? 's' : ''}
              </p>
            </div>
            <div className="rounded-lg bg-brand-soft p-3 text-center">
              <p className="text-xs text-muted-foreground">Items annotés</p>
              <p className="text-2xl font-bold text-brand">{synthese.totalItemsAnnotes}</p>
              <p className="text-[11px] text-muted-foreground">
                dont {synthese.totalItemsEnAlerte} en alerte
              </p>
            </div>
          </div>

          {synthese.documentsConcernes === 0 && !chargement && (
            <p className="rounded-lg border border-border p-3 text-sm text-foreground">
              Aucune fenêtre d’applicabilité détectée dans les documents du Kit. Ajoutez un document comportant
              des mentions d’applicabilité (par exemple « Applicable à compter du … ») ou relancez l’extraction.
            </p>
          )}
        </div>
      </Card>

      {synthese.documentsConcernes > 0 && (
        <Card
          icon={<Calendar className="w-4 h-4 text-brand" />}
          title={`Échéances réglementaires au ${formaterDateFr(dateRef)}`}
          badge={<span className="badge outline">{synthese.transitions.length} transition(s)</span>}
        >
          <div className="space-y-3">
            {futures.length === 0 ? (
              <div className="flex items-center gap-2 text-xs font-medium text-success">
                <CheckCircle2 className="w-4 h-4" />
                Aucune échéance à venir pour les dispositions du Kit.
              </div>
            ) : (
              <div className="space-y-2.5">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">À venir</p>
                {futures.map(t => <CarteTransition key={t.cle} transition={t} />)}
              </div>
            )}

            {passees.length > 0 && (
              <details className="rounded-lg border border-border p-3">
                <summary className="cursor-pointer text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Échéances passées ({synthese.transitions.filter(t => t.statut === 'passee').length})
                </summary>
                <div className="mt-3 space-y-2.5">
                  {passees.map(t => <CarteTransition key={t.cle} transition={t} />)}
                </div>
              </details>
            )}
          </div>
        </Card>
      )}

      {synthese.templatesAnalyses > 0 && (
        <Card
          icon={<Shield className="w-4 h-4 text-brand" />}
          title="Templates de checklists impactés"
          badge={(
            <span className={`badge ${impactsAvecAlertes.length > 0 ? 'warning' : 'success'}`}>
              {impactsAvecAlertes.length > 0 ? `${impactsAvecAlertes.length} template(s) à revoir` : 'Tous à jour'}
            </span>
          )}
        >
          <div className="space-y-3">
            {impactsAvecAlertes.length === 0 ? (
              <div className="flex items-center gap-2 text-xs font-medium text-success">
                <CheckCircle2 className="w-4 h-4" />
                Aucun template ne présente d’item en alerte à la date de référence.
              </div>
            ) : (
              impactsAvecAlertes.map(impact => (
                <CarteImpactTemplate key={impact.templateId} impact={impact} />
              ))
            )}

            {impactsSansAlerte.length > 0 && (
              <p className="text-xs text-muted-foreground">
                {impactsSansAlerte.length} autre(s) template(s) avec items annotés mais sans alerte à cette date
                {' '}({impactsSansAlerte.map(i => i.templateId).join(', ')}).
              </p>
            )}
          </div>
        </Card>
      )}
    </div>
  )
}
