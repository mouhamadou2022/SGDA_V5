// components/modules/parametres/CarriereInspecteurPanel.tsx
// Paramétrage du parcours de carrière des inspecteurs : grades, conditions
// de nomination (ancienneté, missions, formations théoriques/pratiques,
// actes officiels) et maintien périodique des compétences.
// Valeurs par défaut : documents ANACIM (Manuel 2018, Programme AGA 2019).

'use client'

import { useEffect, useRef, useState } from 'react'
import {
  AlertTriangle, Award, CheckCircle2, GraduationCap, Info, Plus, RotateCcw,
  Save, Trash2, CalendarCheck,
} from 'lucide-react'
import type { AuthUser } from '@/lib/auth'
import { useAppStore } from '@/lib/store'
import { Card } from '@/components/ui/card'
import { fetchAppSetting, saveAppSetting } from '@/lib/datastore'
import {
  CARRIERE_INSPECTEUR_SETTING_KEY,
  DEFAULT_CARRIERE_INSPECTEUR,
  DOMAINES_INSPECTION,
  appliquerCarriereInspecteur,
  ecrireCarriereInspecteurCache,
  lireCarriereInspecteurCache,
  motsClesDepuisTexte,
  motsClesVersTexte,
  normaliserCarriereInspecteur,
  validerCarriereInspecteur,
  type EtapeCarriere,
  type ExigenceFormationCarriere,
  type ReglesCarriereInspecteur,
} from '@/lib/parametres/carriereInspecteur'

type StatutSync = 'idle' | 'enregistrement' | 'serveur' | 'local'

type ScopeExigences =
  | { type: 'grade'; gradeId: EtapeCarriere['id'] }
  | { type: 'maintien' }

function nouveauIdExigence(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `ex-${crypto.randomUUID()}`
    }
  } catch { /* fallback */ }
  return `ex-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

function ExigenceEditor({
  exigence,
  onChange,
  onSupprimer,
  libelleContexte,
}: {
  exigence: ExigenceFormationCarriere
  onChange: (patch: Partial<ExigenceFormationCarriere>) => void
  onSupprimer: () => void
  libelleContexte: string
}) {
  const [texteMotsCles, setTexteMotsCles] = useState(() => motsClesVersTexte(exigence.motsCles))
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (document.activeElement !== inputRef.current) {
      setTexteMotsCles(motsClesVersTexte(exigence.motsCles))
    }
  }, [exigence.motsCles])

  const domainesLabels = exigence.domaines.length > 0
    ? exigence.domaines.map(d => DOMAINES_INSPECTION.find(x => x.id === d)?.label || d).join(', ')
    : 'Tronc commun'

  const basculerDomaine = (domaineId: string, coche: boolean) => {
    const suivants = coche
      ? Array.from(new Set([...exigence.domaines, domaineId]))
      : exigence.domaines.filter(d => d !== domaineId)
    onChange({ domaines: suivants })
  }

  return (
    <details className="rounded-lg border border-border">
      <summary className="cursor-pointer px-3 py-2 text-xs flex flex-wrap items-center gap-2 list-none [&::-webkit-details-marker]:hidden">
        <span className="font-medium text-foreground">{exigence.libelle || 'Nouvelle exigence'}</span>
        <span className={`badge text-[10px] ${exigence.type === 'pratique' ? 'primary' : 'neutral'}`}>
          {exigence.type === 'pratique' ? 'Pratique' : 'Théorique'}
        </span>
        {exigence.evaluationMin > 0 && (
          <span className="badge neutral text-[10px]">Note ≥ {exigence.evaluationMin}/5</span>
        )}
        {exigence.validiteAnnees > 0 && (
          <span className="badge neutral text-[10px]">Validité {exigence.validiteAnnees} ans</span>
        )}
        <span className="text-[10px] text-muted-foreground truncate max-w-[260px]">{domainesLabels}</span>
        {!exigence.actif && <span className="badge neutral text-[10px]">Inactive</span>}
      </summary>
      <div className="border-t border-border p-3 grid grid-cols-1 md:grid-cols-2 gap-3">
        <label className="block md:col-span-2">
          <span className="block text-[11px] text-foreground/70">Libellé de l&apos;exigence</span>
          <input
            type="text"
            value={exigence.libelle}
            onChange={e => onChange({ libelle: e.target.value })}
            aria-label={`Libellé de l'exigence (${libelleContexte})`}
            className="form-input w-full text-sm py-1.5 mt-1"
          />
        </label>
        <label className="block">
          <span className="block text-[11px] text-foreground/70">Type</span>
          <select
            value={exigence.type}
            onChange={e => onChange({ type: e.target.value === 'pratique' ? 'pratique' : 'theorique' })}
            aria-label={`Type de l'exigence (${libelleContexte})`}
            className="form-select w-full text-sm py-1.5 mt-1"
          >
            <option value="theorique">Théorique</option>
            <option value="pratique">Pratique (stage / OJT…)</option>
          </select>
        </label>
        <label className="block">
          <span className="block text-[11px] text-foreground/70">
            Mots-clés du titre de formation (séparés par des virgules)
          </span>
          <input
            ref={inputRef}
            type="text"
            value={texteMotsCles}
            onChange={e => {
              setTexteMotsCles(e.target.value)
              onChange({ motsCles: motsClesDepuisTexte(e.target.value) })
            }}
            placeholder="ex. fce, ojt, stage pratique"
            aria-label={`Mots-clés de l'exigence (${libelleContexte})`}
            className="form-input w-full text-sm py-1.5 mt-1"
          />
        </label>
        <label className="block">
          <span className="block text-[11px] text-foreground/70">Note minimale sur 5 (0 = aucune)</span>
          <input
            type="number"
            min={0}
            max={5}
            step={1}
            value={exigence.evaluationMin}
            onChange={e => onChange({ evaluationMin: e.target.value === '' ? 0 : Number(e.target.value) })}
            aria-label={`Note minimale de l'exigence (${libelleContexte})`}
            className="form-input w-24 text-sm py-1.5 mt-1 text-right"
          />
        </label>
        <label className="block">
          <span className="block text-[11px] text-foreground/70">Validité en années (0 = définitive)</span>
          <input
            type="number"
            min={0}
            max={30}
            step={1}
            value={exigence.validiteAnnees}
            onChange={e => onChange({ validiteAnnees: e.target.value === '' ? 0 : Number(e.target.value) })}
            aria-label={`Validité en années de l'exigence (${libelleContexte})`}
            className="form-input w-24 text-sm py-1.5 mt-1 text-right"
          />
        </label>
        <fieldset className="md:col-span-2">
          <legend className="text-[11px] text-foreground/70">
            Domaines concernés (aucun coché = tronc commun, tous domaines)
          </legend>
          <div className="flex flex-wrap gap-x-4 gap-y-1.5 mt-1.5">
            {DOMAINES_INSPECTION.map(d => (
              <label key={d.id} className="inline-flex items-center gap-1.5 text-xs text-foreground">
                <input
                  type="checkbox"
                  checked={exigence.domaines.includes(d.id)}
                  onChange={e => basculerDomaine(d.id, e.target.checked)}
                />
                {d.label}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="md:col-span-2 flex items-center justify-between gap-2">
          <label className="inline-flex items-center gap-1.5 text-xs text-foreground">
            <input
              type="checkbox"
              checked={exigence.actif}
              onChange={e => onChange({ actif: e.target.checked })}
            />
            Exigence active
          </label>
          <button
            type="button"
            onClick={onSupprimer}
            className="btn btn-secondary btn-sm gap-1.5 text-danger"
            aria-label={`Supprimer l'exigence ${exigence.libelle || ''}`}
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            Supprimer
          </button>
        </div>
      </div>
    </details>
  )
}

export function CarriereInspecteurPanel({ user }: { user: AuthUser }) {
  const addAuditLog = useAppStore(s => s.addAuditLog)
  const [saved, setSaved] = useState<ReglesCarriereInspecteur>(() => lireCarriereInspecteurCache())
  const [draft, setDraft] = useState<ReglesCarriereInspecteur>(() => lireCarriereInspecteurCache())
  const [erreurs, setErreurs] = useState<string[]>([])
  const [statut, setStatut] = useState<StatutSync>('idle')

  useEffect(() => {
    let actif = true
    fetchAppSetting<unknown>(CARRIERE_INSPECTEUR_SETTING_KEY)
      .then((res) => {
        if (!actif || res.error || !res.data) return
        const regles = appliquerCarriereInspecteur(res.data)
        setSaved(regles)
        setDraft(regles)
      })
      .catch(() => { /* hors-ligne : cache local */ })
    return () => { actif = false }
  }, [])

  const modifierEtape = (gradeId: EtapeCarriere['id'], updater: (etape: EtapeCarriere) => EtapeCarriere) => {
    setDraft(d => ({
      ...d,
      grades: d.grades.map(g => (g.id === gradeId ? updater(g) : g)),
    }))
    setStatut('idle')
  }

  const modifierCondition = <K extends keyof EtapeCarriere['conditions']>(
    gradeId: EtapeCarriere['id'],
    key: K,
    valeur: EtapeCarriere['conditions'][K],
  ) => {
    modifierEtape(gradeId, etape => ({
      ...etape,
      conditions: { ...etape.conditions, [key]: valeur },
    }))
  }

  const modifierListe = (scope: ScopeExigences, updater: (exigences: ExigenceFormationCarriere[]) => ExigenceFormationCarriere[]) => {
    if (scope.type === 'maintien') {
      setDraft(d => ({ ...d, maintien: { ...d.maintien, exigences: updater(d.maintien.exigences) } }))
    } else {
      modifierEtape(scope.gradeId, etape => ({
        ...etape,
        conditions: { ...etape.conditions, exigences: updater(etape.conditions.exigences) },
      }))
    }
    setStatut('idle')
  }

  const ajouterExigence = (scope: ScopeExigences) => {
    const nouvelle: ExigenceFormationCarriere = {
      id: nouveauIdExigence(),
      libelle: 'Nouvelle exigence',
      type: 'theorique',
      motsCles: [],
      domaines: [],
      evaluationMin: 0,
      validiteAnnees: 0,
      actif: true,
    }
    modifierListe(scope, liste => [...liste, nouvelle])
  }

  const modifierExigence = (scope: ScopeExigences, id: string, patch: Partial<ExigenceFormationCarriere>) => {
    modifierListe(scope, liste => liste.map(e => (e.id === id ? { ...e, ...patch } : e)))
  }

  const supprimerExigence = (scope: ScopeExigences, id: string) => {
    modifierListe(scope, liste => liste.filter(e => e.id !== id))
  }

  const enregistrer = async () => {
    const erreursValidation = validerCarriereInspecteur(draft)
    if (erreursValidation.length > 0) {
      setErreurs(erreursValidation)
      return
    }
    setErreurs([])
    setStatut('enregistrement')
    const next = normaliserCarriereInspecteur(draft)
    appliquerCarriereInspecteur(next)
    setSaved(next)
    setDraft(next)
    const res = await saveAppSetting(CARRIERE_INSPECTEUR_SETTING_KEY, next, user?.id || null)
      .catch(() => ({ error: 'offline' }))
    setStatut(res.error ? 'local' : 'serveur')
    if (typeof addAuditLog === 'function') {
      addAuditLog({
        utilisateur_id: user?.id || '',
        utilisateur_nom: `${user?.prenom || ''} ${user?.nom || ''}`.trim() || user?.email || 'Administrateur',
        utilisateur_role: user?.role || 'admin',
        action: 'modification',
        module: 'parametres',
        entite_type: 'parametres_carriere_inspecteur',
        entite_id: CARRIERE_INSPECTEUR_SETTING_KEY,
        entite_nom: 'Parcours de carrière des inspecteurs (nomination, maintien)',
        details: {
          grades: next.grades.map(g => ({
            id: g.id,
            ancienneteMinAnnees: g.conditions.ancienneteMinAnnees,
            missionsMin: g.conditions.missionsMin,
            exigences: g.conditions.exigences.filter(e => e.actif).length,
          })),
          maintien: {
            actif: next.maintien.actif,
            bloquerNomination: next.maintien.bloquerNomination,
            exigences: next.maintien.exigences.filter(e => e.actif).length,
          },
        },
      })
    }
  }

  const reinitialiser = () => {
    const defauts = normaliserCarriereInspecteur(DEFAULT_CARRIERE_INSPECTEUR)
    setDraft(defauts)
    setErreurs([])
    setStatut('idle')
  }

  const modifie = JSON.stringify(draft) !== JSON.stringify(saved)

  return (
    <div className="space-y-6">
      <p className="flex items-start gap-2 rounded-xl border border-border bg-card px-4 py-3 text-xs text-foreground/80">
        <Info className="w-4 h-4 text-brand mt-0.5 shrink-0" aria-hidden="true" />
        <span>
          Référentiel du parcours de carrière des inspecteurs (domaine fixe, grades et nominations).
          Les valeurs par défaut reprennent les documents de référence ANACIM
          ({DEFAULT_CARRIERE_INSPECTEUR.reference}). Les documents étant vivants, vous pouvez faire évoluer
          les exigences : formations théoriques/pratiques (recherchées par mots-clés dans le titre des formations),
          expérience, missions, actes officiels et périodicité de maintien des compétences.
          Les modifications n&apos;altèrent aucune donnée existante et sont journalisées.
        </span>
      </p>

      {DEFAULT_CARRIERE_INSPECTEUR.grades.slice(0, 1).map(grade => (
        <Card key={grade.id} icon={<GraduationCap className="w-4 h-4 text-brand" aria-hidden="true" />} title={`Point d'entrée — ${grade.libelle}`}>
          <p className="text-xs text-foreground/80">{grade.description}</p>
        </Card>
      ))}

      {draft.grades.map((grade, index) => {
        if (index === 0) return null
        const scope: ScopeExigences = { type: 'grade', gradeId: grade.id }
        return (
          <Card
            key={grade.id}
            icon={<Award className="w-4 h-4 text-brand" aria-hidden="true" />}
            title={`Nomination — ${grade.libelle}`}
          >
            <div className="space-y-4">
              <label className="block">
                <span className="block text-[11px] text-foreground/70">Description / référence réglementaire</span>
                <textarea
                  value={grade.description}
                  onChange={e => modifierEtape(grade.id, etape => ({ ...etape, description: e.target.value }))}
                  aria-label={`Description du passage au grade ${grade.libelle}`}
                  rows={2}
                  className="form-input w-full text-xs py-2 mt-1"
                />
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <label className="rounded-lg border border-border p-3 block">
                  <span className="block text-sm font-medium text-foreground">Ancienneté minimale (ans)</span>
                  <span className="block text-xs text-foreground/70 mt-0.5">Dans le grade actuel.</span>
                  <input
                    type="number"
                    min={0}
                    max={50}
                    step={1}
                    value={grade.conditions.ancienneteMinAnnees}
                    onChange={e => modifierCondition(grade.id, 'ancienneteMinAnnees', e.target.value === '' ? 0 : Number(e.target.value))}
                    aria-label={`Ancienneté minimale pour ${grade.libelle} en années`}
                    className="form-input w-24 text-sm py-1.5 mt-2 text-right"
                  />
                </label>
                <label className="rounded-lg border border-border p-3 block">
                  <span className="block text-sm font-medium text-foreground">Missions réalisées (min.)</span>
                  <span className="block text-xs text-foreground/70 mt-0.5">Surveillances non planifiées.</span>
                  <input
                    type="number"
                    min={0}
                    max={500}
                    step={1}
                    value={grade.conditions.missionsMin}
                    onChange={e => modifierCondition(grade.id, 'missionsMin', e.target.value === '' ? 0 : Number(e.target.value))}
                    aria-label={`Nombre minimal de missions pour ${grade.libelle}`}
                    className="form-input w-24 text-sm py-1.5 mt-2 text-right"
                  />
                </label>
                <div className="rounded-lg border border-border p-3 sm:col-span-2 flex flex-wrap items-center gap-x-4 gap-y-2">
                  <span className="w-full text-sm font-medium text-foreground">Actes officiels de nomination</span>
                  <label className="inline-flex items-center gap-1.5 text-xs text-foreground">
                    <input
                      type="checkbox"
                      checked={grade.conditions.commission}
                      onChange={e => modifierCondition(grade.id, 'commission', e.target.checked)}
                    />
                    Commission de sélection
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-xs text-foreground">
                    <input
                      type="checkbox"
                      checked={grade.conditions.visaDG}
                      onChange={e => modifierCondition(grade.id, 'visaDG', e.target.checked)}
                    />
                    Décision / visa DG
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-xs text-foreground">
                    <input
                      type="checkbox"
                      checked={grade.conditions.serment}
                      onChange={e => modifierCondition(grade.id, 'serment', e.target.checked)}
                    />
                    Prestation de serment
                  </label>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-foreground">
                    Formations exigées ({grade.conditions.exigences.length})
                  </p>
                  <button
                    type="button"
                    onClick={() => ajouterExigence(scope)}
                    className="btn btn-secondary btn-sm gap-1.5"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    Ajouter une exigence
                  </button>
                </div>
                {grade.conditions.exigences.length === 0 ? (
                  <p className="text-xs text-muted-foreground rounded-lg border border-dashed border-border px-3 py-2">
                    Aucune formation exigée pour ce passage (seules l&apos;expérience et les actes officiels comptent).
                  </p>
                ) : (
                  <div className="space-y-2">
                    {grade.conditions.exigences.map(ex => (
                      <ExigenceEditor
                        key={ex.id}
                        exigence={ex}
                        libelleContexte={`nomination ${grade.libelle}`}
                        onChange={patch => modifierExigence(scope, ex.id, patch)}
                        onSupprimer={() => supprimerExigence(scope, ex.id)}
                      />
                    ))}
                  </div>
                )}
              </div>
            </div>
          </Card>
        )
      })}

      <Card
        icon={<CalendarCheck className="w-4 h-4 text-brand" aria-hidden="true" />}
        title="Maintien des compétences (formation périodique)"
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <label className="inline-flex items-center gap-1.5 text-xs text-foreground">
              <input
                type="checkbox"
                checked={draft.maintien.actif}
                onChange={e => {
                  setDraft(d => ({ ...d, maintien: { ...d.maintien, actif: e.target.checked } }))
                  setStatut('idle')
                }}
              />
              Suivre le maintien des compétences
            </label>
            <label className="inline-flex items-center gap-1.5 text-xs text-foreground">
              <input
                type="checkbox"
                checked={draft.maintien.bloquerNomination}
                onChange={e => {
                  setDraft(d => ({ ...d, maintien: { ...d.maintien, bloquerNomination: e.target.checked } }))
                  setStatut('idle')
                }}
              />
              Bloquer la nomination si un recyclage est expiré
            </label>
          </div>
          <p className="text-[11px] text-muted-foreground">
            Formation de base : périodicité de 3 ans. Formations spécialisées par sous-domaine AGA : périodicité de 5 ans
            (Programme de formation inspecteur AGA, tableau de formation périodique).
          </p>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-foreground">
                Modules de maintien ({draft.maintien.exigences.length})
              </p>
              <button
                type="button"
                onClick={() => ajouterExigence({ type: 'maintien' })}
                className="btn btn-secondary btn-sm gap-1.5"
                disabled={!draft.maintien.actif}
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                Ajouter un module
              </button>
            </div>
            {draft.maintien.exigences.length === 0 ? (
              <p className="text-xs text-muted-foreground rounded-lg border border-dashed border-border px-3 py-2">
                Aucun module de maintien configuré.
              </p>
            ) : (
              <div className="space-y-2">
                {draft.maintien.exigences.map(ex => (
                  <ExigenceEditor
                    key={ex.id}
                    exigence={ex}
                    libelleContexte="maintien des compétences"
                    onChange={patch => modifierExigence({ type: 'maintien' }, ex.id, patch)}
                    onSupprimer={() => supprimerExigence({ type: 'maintien' }, ex.id)}
                  />
                ))}
              </div>
            )}
          </div>
        </div>
      </Card>

      <Card icon={<Save className="w-4 h-4 text-brand" aria-hidden="true" />} title="Enregistrer le référentiel carrière">
        <div className="space-y-4">
          {erreurs.length > 0 && (
            <ul className="rounded-lg border border-danger/30 bg-danger/10 p-3 space-y-1" role="alert">
              {erreurs.map((err, i) => (
                <li key={i} className="flex items-start gap-1.5 text-xs text-foreground">
                  <AlertTriangle className="w-3.5 h-3.5 text-danger mt-0.5 shrink-0" aria-hidden="true" />
                  {err}
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => { void enregistrer() }}
              disabled={!modifie || statut === 'enregistrement'}
              className="btn btn-primary btn-sm gap-1.5"
            >
              <Save className="w-4 h-4" aria-hidden="true" />
              {statut === 'enregistrement' ? 'Enregistrement.' : 'Enregistrer le parcours'}
            </button>
            <button
              type="button"
              onClick={() => { setDraft(saved); setErreurs([]); setStatut('idle') }}
              disabled={!modifie || statut === 'enregistrement'}
              className="btn btn-secondary btn-sm"
            >
              Annuler les modifications
            </button>
            <button
              type="button"
              onClick={reinitialiser}
              disabled={statut === 'enregistrement'}
              className="btn btn-secondary btn-sm gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              Valeurs par défaut (documents ANACIM)
            </button>
          </div>
          {statut !== 'idle' && (
            <p role="status" aria-live="polite" className={`flex items-center gap-1.5 text-xs ${statut === 'local' ? 'text-warning' : 'text-success'}`}>
              {statut === 'local'
                ? <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                : statut === 'serveur'
                  ? <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                  : null}
              {statut === 'local'
                ? 'Serveur momentanément indisponible : référentiel appliqué sur ce poste.'
                : statut === 'serveur'
                  ? 'Référentiel carrière enregistré et synchronisé.'
                  : 'Enregistrement en cours.'}
            </p>
          )}
        </div>
      </Card>
    </div>
  )
}

export default CarriereInspecteurPanel
