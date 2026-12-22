// components/modules/parametres/ReglesMetierPanel.tsx
// Règles métier paramétrables : charge de travail, délais écarts & PAC,
// calibration du profil de risque, anticipation des renouvellements.
// Les valeurs par défaut reproduisent exactement le comportement historique.

'use client'

import { useEffect, useState } from 'react'
import { SlidersHorizontal, Clock, FileWarning, Scale, CalendarClock, Shield, Save, RotateCcw, CheckCircle2, AlertTriangle, Info } from 'lucide-react'
import type { AuthUser } from '@/lib/auth'
import { useAppStore } from '@/lib/store'
import { Card } from '@/components/ui/card'
import { fetchAppSetting, saveAppSetting } from '@/lib/datastore'
import {
  DEFAULT_REGLES_METIER,
  REGLES_METIER_SETTING_KEY,
  appliquerReglesMetier,
  ecrireReglesMetierCache,
  lireReglesMetierCache,
  normaliserReglesMetier,
  validerReglesMetier,
  type NiveauEcart,
  type ReglesMetier,
} from '@/lib/parametres/reglesMetier'

type StatutSync = 'idle' | 'enregistrement' | 'serveur' | 'local'

const NIVEAUX: { id: NiveauEcart; label: string }[] = [
  { id: 'critique', label: 'Critique' },
  { id: 'eleve', label: 'Élevé' },
  { id: 'moyen', label: 'Moyen' },
  { id: 'faible', label: 'Faible' },
]

const CHAMPS_DELAIS: { key: keyof ReglesMetier['ecarts']['delais']['moyen']; label: string }[] = [
  { key: 'delai_pac', label: 'Délai PAC' },
  { key: 'delai_regularisation', label: 'Délai régularisation' },
  { key: 'delai_evaluation_pac', label: 'Délai évaluation PAC' },
  { key: 'delai_evaluation_preuves', label: 'Délai évaluation preuves' },
]

export function ReglesMetierPanel({ user }: { user: AuthUser }) {
  const addAuditLog = useAppStore(s => s.addAuditLog)
  const [saved, setSaved] = useState<ReglesMetier>(() => lireReglesMetierCache())
  const [draft, setDraft] = useState<ReglesMetier>(() => lireReglesMetierCache())
  const [erreurs, setErreurs] = useState<string[]>([])
  const [statut, setStatut] = useState<StatutSync>('idle')

  useEffect(() => {
    let actif = true
    fetchAppSetting<unknown>(REGLES_METIER_SETTING_KEY)
      .then((res) => {
        if (!actif || res.error || !res.data) return
        const regles = appliquerReglesMetier(res.data)
        setSaved(regles)
        setDraft(regles)
      })
      .catch(() => { /* hors-ligne : cache local */ })
    return () => { actif = false }
  }, [])

  const modifierCharge = (key: keyof ReglesMetier['charge'], valeur: number) => {
    setDraft(d => ({ ...d, charge: { ...d.charge, [key]: valeur } }))
    setStatut('idle')
  }
  const modifierPlanning = (key: keyof ReglesMetier['planning'], valeur: number) => {
    setDraft(d => ({ ...d, planning: { ...d.planning, [key]: valeur } }))
    setStatut('idle')
  }
  const modifierCalibration = (key: keyof ReglesMetier['calibration'], valeur: number) => {
    setDraft(d => ({ ...d, calibration: { ...d.calibration, [key]: valeur } }))
    setStatut('idle')
  }
  const modifierExemptions = (key: keyof ReglesMetier['exemptions'], valeur: number) => {
    setDraft(d => ({ ...d, exemptions: { ...d.exemptions, [key]: valeur } }))
    setStatut('idle')
  }
  const modifierDelai = (niveau: NiveauEcart, key: keyof ReglesMetier['ecarts']['delais']['moyen'], valeur: number) => {
    setDraft(d => ({
      ...d,
      ecarts: {
        delais: {
          ...d.ecarts.delais,
          [niveau]: { ...d.ecarts.delais[niveau], [key]: valeur },
        },
      },
    }))
    setStatut('idle')
  }

  const enregistrer = async () => {
    const erreursValidation = validerReglesMetier(draft)
    if (erreursValidation.length > 0) {
      setErreurs(erreursValidation)
      return
    }
    setErreurs([])
    setStatut('enregistrement')
    const next = normaliserReglesMetier(draft)
    appliquerReglesMetier(next)
    setSaved(next)
    setDraft(next)
    const res = await saveAppSetting(REGLES_METIER_SETTING_KEY, next, user?.id || null)
      .catch(() => ({ error: 'offline' }))
    setStatut(res.error ? 'local' : 'serveur')
    addAuditLog({
      utilisateur_id: user?.id || '',
      utilisateur_nom: `${user?.prenom || ''} ${user?.nom || ''}`.trim() || user?.email || 'Administrateur',
      utilisateur_role: user?.role || 'admin',
      action: 'modification',
      module: 'parametres',
      entite_type: 'parametres_regles_metier',
      entite_id: REGLES_METIER_SETTING_KEY,
      entite_nom: 'Règles métier (charge, écarts, calibration, planning)',
      details: { charge: next.charge, calibration: next.calibration, planning: next.planning, exemptions: next.exemptions },
    })
  }

  const reinitialiser = () => {
    setDraft({
      charge: { ...DEFAULT_REGLES_METIER.charge },
      ecarts: { delais: JSON.parse(JSON.stringify(DEFAULT_REGLES_METIER.ecarts.delais)) },
      calibration: { ...DEFAULT_REGLES_METIER.calibration },
      planning: { ...DEFAULT_REGLES_METIER.planning },
      exemptions: { ...DEFAULT_REGLES_METIER.exemptions },
    })
    setErreurs([])
    setStatut('idle')
  }

  const modifie = JSON.stringify(draft) !== JSON.stringify(saved)

  const nombre = (v: string) => (v === '' ? 0 : Number(v))

  return (
    <div className="space-y-6">
      <p className="flex items-start gap-2 rounded-xl border border-border bg-card px-4 py-3 text-xs text-foreground/80">
        <Info className="w-4 h-4 text-brand mt-0.5 shrink-0" aria-hidden="true" />
        <span>
          Ces règles ajustent les calculs et délais des modules métier. Les valeurs par défaut sont celles d’origine :
          modifier un réglage n’altère pas les données existantes, mais s’applique aux <strong className="text-foreground">nouveaux
          calculs et nouvelles échéances</strong>. Les modifications sont journalisées.
        </span>
      </p>

      <Card icon={<Clock className="w-4 h-4 text-brand" aria-hidden="true" />} title="Charge de travail">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <label className="rounded-lg border border-border p-3 block">
            <span className="block text-sm font-medium text-foreground">Heures par jour ouvré</span>
            <span className="block text-xs text-foreground/70 mt-0.5">Utilisé pour le temps disponible des inspecteurs (7 par défaut).</span>
            <input type="number" min={1} max={12} step={1} value={draft.charge.heuresParJour}
              onChange={e => modifierCharge('heuresParJour', nombre(e.target.value))}
              aria-label="Heures par jour ouvré" className="form-input w-24 text-sm py-1.5 mt-2 text-right" />
          </label>
          <label className="rounded-lg border border-border p-3 block">
            <span className="block text-sm font-medium text-foreground">Jours ouvrés par mois</span>
            <span className="block text-xs text-foreground/70 mt-0.5">Base de la capacité annuelle dans le Gantt (22 par défaut).</span>
            <input type="number" min={10} max={31} step={1} value={draft.charge.joursOuvresParMois}
              onChange={e => modifierCharge('joursOuvresParMois', nombre(e.target.value))}
              aria-label="Jours ouvrés par mois" className="form-input w-24 text-sm py-1.5 mt-2 text-right" />
          </label>
          <label className="rounded-lg border border-border p-3 block">
            <span className="block text-sm font-medium text-foreground">Seuil d’alerte de charge (%)</span>
            <span className="block text-xs text-foreground/70 mt-0.5">Au-delà, la charge est signalée en alerte (80 % par défaut).</span>
            <input type="number" min={50} max={100} step={1} value={draft.charge.seuilAlerteCharge}
              onChange={e => modifierCharge('seuilAlerteCharge', nombre(e.target.value))}
              aria-label="Seuil d’alerte de charge en pourcentage" className="form-input w-24 text-sm py-1.5 mt-2 text-right" />
          </label>
          <label className="rounded-lg border border-border p-3 block">
            <span className="block text-sm font-medium text-foreground">Seuil de surcharge (surveillances/mois)</span>
            <span className="block text-xs text-foreground/70 mt-0.5">Déclenche la détection de surcharge d’un inspecteur (4 par défaut).</span>
            <input type="number" min={1} max={30} step={1} value={draft.charge.seuilSurchargeSurveillancesMois}
              onChange={e => modifierCharge('seuilSurchargeSurveillancesMois', nombre(e.target.value))}
              aria-label="Seuil de surcharge en surveillances par mois" className="form-input w-24 text-sm py-1.5 mt-2 text-right" />
          </label>
        </div>
      </Card>

      <Card icon={<FileWarning className="w-4 h-4 text-brand" aria-hidden="true" />} title="Écarts & PAC — délais par niveau de risque">
        <div className="space-y-3">
          <p className="text-xs text-foreground/70">
            Délais en jours appliqués lors de la création des écarts, de l’acceptation d’un PAC et des évaluations.
          </p>
          {NIVEAUX.map(({ id, label }) => (
            <div key={id} className="rounded-lg border border-border p-3">
              <p className="text-sm font-medium text-foreground mb-2">Niveau {label}</p>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
                {CHAMPS_DELAIS.map((champ) => (
                  <label key={champ.key} className="block">
                    <span className="block text-[11px] text-foreground/70">{champ.label} (j)</span>
                    <input
                      type="number"
                      min={1}
                      max={365}
                      step={1}
                      value={draft.ecarts.delais[id][champ.key]}
                      onChange={e => modifierDelai(id, champ.key, nombre(e.target.value))}
                      aria-label={`${champ.label} — niveau ${label} (jours)`}
                      className="form-input w-full text-sm py-1.5 mt-1 text-right"
                    />
                  </label>
                ))}
              </div>
            </div>
          ))}
        </div>
      </Card>

      <Card icon={<Scale className="w-4 h-4 text-brand" aria-hidden="true" />} title="Profil de risque — seuils de calibration">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <label className="rounded-lg border border-border p-3 block">
            <span className="block text-sm font-medium text-foreground">Seuil MAE</span>
            <span className="block text-xs text-foreground/70 mt-0.5">Erreur moyenne absolue tolérée (10 par défaut).</span>
            <input type="number" min={1} max={50} step={1} value={draft.calibration.seuilMae}
              onChange={e => modifierCalibration('seuilMae', nombre(e.target.value))}
              aria-label="Seuil MAE de calibration" className="form-input w-24 text-sm py-1.5 mt-2 text-right" />
          </label>
          <label className="rounded-lg border border-border p-3 block">
            <span className="block text-sm font-medium text-foreground">Seuil de biais</span>
            <span className="block text-xs text-foreground/70 mt-0.5">Écart signé toléré avant correction (5 par défaut).</span>
            <input type="number" min={1} max={30} step={1} value={draft.calibration.seuilBiais}
              onChange={e => modifierCalibration('seuilBiais', nombre(e.target.value))}
              aria-label="Seuil de biais de calibration" className="form-input w-24 text-sm py-1.5 mt-2 text-right" />
          </label>
          <label className="rounded-lg border border-border p-3 block">
            <span className="block text-sm font-medium text-foreground">Couverture minimale IC95 (%)</span>
            <span className="block text-xs text-foreground/70 mt-0.5">En dessous, la calibration est signalée (85 % par défaut).</span>
            <input type="number" min={50} max={99} step={1} value={draft.calibration.couvertureMin}
              onChange={e => modifierCalibration('couvertureMin', nombre(e.target.value))}
              aria-label="Couverture minimale de l’intervalle de confiance 95 %" className="form-input w-24 text-sm py-1.5 mt-2 text-right" />
          </label>
        </div>
      </Card>

      <Card icon={<CalendarClock className="w-4 h-4 text-brand" aria-hidden="true" />} title="Planification — plan annuel, renouvellements et pertinence">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <label className="rounded-lg border border-border p-3 block">
            <span className="block text-sm font-medium text-foreground">Anticipation avant expiration (jours)</span>
            <span className="block text-xs text-foreground/70 mt-0.5">Date de début proposée pour le renouvellement (120 jours par défaut).</span>
            <input type="number" min={30} max={365} step={1} value={draft.planning.anticipationRenouvellementCertificationJours}
              onChange={e => modifierPlanning('anticipationRenouvellementCertificationJours', nombre(e.target.value))}
              aria-label="Anticipation du renouvellement de certification en jours" className="form-input w-24 text-sm py-1.5 mt-2 text-right" />
          </label>
          <label className="rounded-lg border border-border p-3 block">
            <span className="block text-sm font-medium text-foreground">Durée du créneau proposé (jours)</span>
            <span className="block text-xs text-foreground/70 mt-0.5">Durée de la mission de renouvellement (5 jours par défaut).</span>
            <input type="number" min={1} max={30} step={1} value={draft.planning.dureeRenouvellementCertificationJours}
              onChange={e => modifierPlanning('dureeRenouvellementCertificationJours', nombre(e.target.value))}
              aria-label="Durée du créneau de renouvellement en jours" className="form-input w-24 text-sm py-1.5 mt-2 text-right" />
          </label>
          <label className="rounded-lg border border-border p-3 block">
            <span className="block text-sm font-medium text-foreground">Plafond de missions par aérodrome et par an</span>
            <span className="block text-xs text-foreground/70 mt-0.5">Évite la prolifération de plans : seules les missions les plus pertinentes sont proposées (3 par défaut).</span>
            <input type="number" min={1} max={12} step={1} value={draft.planning.maxMissionsParAerodromeAn}
              onChange={e => modifierPlanning('maxMissionsParAerodromeAn', nombre(e.target.value))}
              aria-label="Plafond de missions par aérodrome et par an" className="form-input w-24 text-sm py-1.5 mt-2 text-right" />
          </label>
          <label className="rounded-lg border border-border p-3 block">
            <span className="block text-sm font-medium text-foreground">Seuil minimal de pertinence (0-100)</span>
            <span className="block text-xs text-foreground/70 mt-0.5">Sous ce score, aucune mission automatique n’est créée (45 par défaut) : l’aérodrome reste sous vigilance.</span>
            <input type="number" min={0} max={100} step={1} value={draft.planning.seuilPertinenceMin}
              onChange={e => modifierPlanning('seuilPertinenceMin', nombre(e.target.value))}
              aria-label="Seuil minimal de pertinence" className="form-input w-24 text-sm py-1.5 mt-2 text-right" />
          </label>
          <label className="rounded-lg border border-border p-3 block">
            <span className="block text-sm font-medium text-foreground">Fenêtre de fusion (jours)</span>
            <span className="block text-xs text-foreground/70 mt-0.5">Deux propositions proches d’un même aérodrome et du même type sont regroupées en une mission multi-domaines (45 jours par défaut).</span>
            <input type="number" min={0} max={180} step={1} value={draft.planning.fenetreFusionJours}
              onChange={e => modifierPlanning('fenetreFusionJours', nombre(e.target.value))}
              aria-label="Fenêtre de fusion des propositions en jours" className="form-input w-24 text-sm py-1.5 mt-2 text-right" />
          </label>
        </div>
      </Card>

      <Card icon={<Shield className="w-4 h-4 text-brand" aria-hidden="true" />} title="Exemptions — plafond par dossier">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <label className="rounded-lg border border-border p-3 block">
            <span className="block text-sm font-medium text-foreground">Nombre maximal de demandes d’exemption par dossier</span>
            <span className="block text-xs text-foreground/70 mt-0.5">
              Une exemption est rattachée à un écart identifié durant la vérification sur site. Plafond des demandes déposées par l’exploitant sur un même dossier (5 par défaut).
            </span>
            <input
              type="number"
              min={1}
              max={50}
              step={1}
              value={draft.exemptions.nombreMaxDemandes}
              onChange={e => modifierExemptions('nombreMaxDemandes', nombre(e.target.value))}
              aria-label="Nombre maximal de demandes d’exemption par dossier"
              className="form-input w-24 text-sm py-1.5 mt-2 text-right"
            />
          </label>
        </div>
      </Card>

      <Card icon={<SlidersHorizontal className="w-4 h-4 text-brand" aria-hidden="true" />} title="Enregistrer les règles métier">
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
            <button type="button" onClick={() => { void enregistrer() }} disabled={!modifie || statut === 'enregistrement'} className="btn btn-primary btn-sm gap-1.5">
              <Save className="w-4 h-4" aria-hidden="true" />
              {statut === 'enregistrement' ? 'Enregistrement…' : 'Enregistrer les règles'}
            </button>
            <button type="button" onClick={() => { setDraft(saved); setErreurs([]); setStatut('idle') }} disabled={!modifie || statut === 'enregistrement'} className="btn btn-secondary btn-sm">
              Annuler les modifications
            </button>
            <button type="button" onClick={reinitialiser} disabled={statut === 'enregistrement'} className="btn btn-secondary btn-sm gap-1.5">
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              Valeurs par défaut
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
                ? 'Serveur momentanément indisponible : règles appliquées sur ce poste.'
                : statut === 'serveur'
                  ? 'Règles métier enregistrées et synchronisées.'
                  : 'Enregistrement en cours…'}
            </p>
          )}
        </div>
      </Card>
    </div>
  )
}

export default ReglesMetierPanel
