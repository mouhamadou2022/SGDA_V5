// components/modules/parametres/RiskSettingsPanel.tsx
// Paramétrage administrateur des poids C1-C5 et des seuils d'alerte,
// avec historique partagé (app_settings) et restauration d'un état antérieur.
// Persistance : ia_thresholds (weight_*, cSeuils.*, scoreAlerte*) + app_settings.

'use client'

import { useCallback, useEffect, useState } from 'react'
import { Scale, SlidersHorizontal, Save, RotateCcw, History, AlertTriangle, CheckCircle2, Info } from 'lucide-react'
import type { AuthUser } from '@/lib/auth'
import { useAppStore } from '@/lib/store'
import { Card } from '@/components/ui/card'
import { confirmDialog } from '@/lib/confirmDialog'
import { fetchThresholds, upsertThreshold, fetchAppSetting, saveAppSetting } from '@/lib/datastore'
import { weightController } from '@/lib/ia/weightController'
import { thresholdController } from '@/lib/ia/thresholdController'
import { BORNES_SEUILS_SGS, CLES_THRESHOLDS_SGS, type SeuilsSgs } from '@/lib/sgs/ciblage'
import { calibrerSeuilsSgs } from '@/lib/sgs/calibrationSeuils'
import {
  CRITERES_POIDS,
  DEFAULT_RISK_PARAMETERS,
  MAX_RISK_HISTORY,
  RISK_PARAMETERS_SETTING_KEY,
  RISK_HISTORY_SETTING_KEY,
  ecrireHistoriqueParametresRisqueCache,
  ecrireParametresRisqueCache,
  extraireParametresDepuisThresholds,
  lireHistoriqueParametresRisqueCache,
  lireParametresRisqueCache,
  normaliserHistoriqueRisque,
  normaliserParametresRisque,
  validerParametresRisque,
  type RiskParameters,
  type RiskParameterHistoryEntry,
} from '@/lib/parametres/riskParameters'

type StatutSync = 'idle' | 'enregistrement' | 'serveur' | 'local'

const LIBELLE_STATUT: Record<StatutSync, string> = {
  idle: '',
  enregistrement: 'Application et enregistrement en cours…',
  serveur: 'Paramètres enregistrés et synchronisés sur le serveur partagé.',
  local: 'Serveur momentanément indisponible : paramètres appliqués sur ce poste.',
}

const SGS_SEUILS_UI: Array<{ cle: keyof SeuilsSgs; label: string; aide: string }> = [
  { cle: 'seuilElementFaible', label: 'Seuil élément faible', aide: 'Score sous lequel un élément PAOE est ciblé.' },
  { cle: 'seuilComposanteFaible', label: 'Seuil composante faible', aide: 'Score sous lequel une composante est faible.' },
  { cle: 'seuilBaisseElement', label: 'Baisse élément', aide: 'Delta (points) déclenchant un ciblage.' },
  { cle: 'seuilBaisseComposante', label: 'Baisse composante', aide: 'Delta (points) déclenchant un renforcement.' },
  { cle: 'seuilCreditGlobal', label: 'Seuil crédit global', aide: 'Maturité minimale pour accorder un crédit SGS.' },
  { cle: 'seuilCouvertureMin', label: 'Couverture minimale', aide: 'Part minimale d’éléments évalués (0-1).' },
  { cle: 'creditMax', label: 'Crédit SGS maximal', aide: 'Allègement maximal des autres domaines (0-0,5).' },
]

function resumeChangement(entry: RiskParameterHistoryEntry): string {
  const morceaux: string[] = []
  for (const c of CRITERES_POIDS) {
    const avant = entry.avant.weights[c.key]
    const apres = entry.apres.weights[c.key]
    if (avant !== apres) morceaux.push(`${c.code} ${avant}→${apres}`)
  }
  const t1 = entry.avant.thresholds
  const t2 = entry.apres.thresholds
  if (t1.scoreAlerteImmediate !== t2.scoreAlerteImmediate) morceaux.push(`alerte immédiate ${t1.scoreAlerteImmediate}→${t2.scoreAlerteImmediate}`)
  if (t1.scoreAlerteCorrectif !== t2.scoreAlerteCorrectif) morceaux.push(`alerte correctif ${t1.scoreAlerteCorrectif}→${t2.scoreAlerteCorrectif}`)
  for (const code of ['C1', 'C2', 'C3', 'C4', 'C5'] as const) {
    if (t1.cSeuils[code] !== t2.cSeuils[code]) morceaux.push(`seuil ${code} ${t1.cSeuils[code]}→${t2.cSeuils[code]}`)
  }
  for (const s of SGS_SEUILS_UI) {
    const a1 = entry.avant.sgs?.[s.cle]
    const a2 = entry.apres.sgs?.[s.cle]
    if (a1 !== a2) morceaux.push(`${s.label} ${a1}→${a2}`)
  }
  return morceaux.length > 0 ? morceaux.join(' · ') : 'Aucune valeur modifiée'
}

export function RiskSettingsPanel({ user }: { user: AuthUser }) {
  const addAuditLog = useAppStore(s => s.addAuditLog)
  const [saved, setSaved] = useState<RiskParameters>(() => lireParametresRisqueCache())
  const [draft, setDraft] = useState<RiskParameters>(() => lireParametresRisqueCache())
  const [history, setHistory] = useState<RiskParameterHistoryEntry[]>(() => lireHistoriqueParametresRisqueCache())
  const [raison, setRaison] = useState('')
  const [errors, setErrors] = useState<string[]>([])
  const [statut, setStatut] = useState<StatutSync>('idle')
  const [messageCalibrageSgs, setMessageCalibrageSgs] = useState('')

  useEffect(() => {
    let actif = true
    fetchThresholds()
      .then((res) => {
        if (!actif || res.error || !res.data || res.data.length === 0) return
        const params = extraireParametresDepuisThresholds(res.data)
        ecrireParametresRisqueCache(params)
        setSaved(params)
        setDraft(params)
      })
      .catch(() => { /* hors-ligne : cache local */ })
    fetchAppSetting<unknown>(RISK_HISTORY_SETTING_KEY)
      .then((res) => {
        if (!actif || res.error || !res.data) return
        const h = normaliserHistoriqueRisque(res.data)
        setHistory(h)
        ecrireHistoriqueParametresRisqueCache(h)
      })
      .catch(() => { /* hors-ligne : cache local */ })
    return () => { actif = false }
  }, [])

  const modifierPoids = (key: keyof RiskParameters['weights'], valeur: number) => {
    setDraft(d => ({ ...d, weights: { ...d.weights, [key]: valeur } }))
    setStatut('idle')
  }

  const modifierSeuilCritere = (code: keyof RiskParameters['thresholds']['cSeuils'], valeur: number) => {
    setDraft(d => ({ ...d, thresholds: { ...d.thresholds, cSeuils: { ...d.thresholds.cSeuils, [code]: valeur } } }))
    setStatut('idle')
  }

  const modifierSeuilAlerte = (key: 'scoreAlerteImmediate' | 'scoreAlerteCorrectif', valeur: number) => {
    setDraft(d => ({ ...d, thresholds: { ...d.thresholds, [key]: valeur } }))
    setStatut('idle')
  }

  const modifierSeuilSgs = (key: keyof SeuilsSgs, valeur: number) => {
    setDraft(d => ({ ...d, sgs: { ...d.sgs, [key]: valeur } }))
    setStatut('idle')
    setMessageCalibrageSgs('')
  }

  const calibrerSgsDepuisHistorique = () => {
    const aerodromes = useAppStore.getState().aerodromes || []
    const res = calibrerSeuilsSgs(
      aerodromes.map(a => a.maturite_sgs_detaille as never),
      draft.sgs,
    )
    setDraft(d => ({ ...d, sgs: res.seuils }))
    setStatut('idle')
    setMessageCalibrageSgs(
      res.ajustements.length > 0
        ? `${res.ajustements.join(' ')} (${res.stats.creditsAccordes} crédit(s) analysé(s), ${res.stats.fauxCredits} faux crédit(s)).`
        : 'Aucun ajustement proposé.',
    )
  }

  const appliquerParametres = useCallback(async (
    cible: RiskParameters,
    raisonBrute: string,
    options: { depuisRestauration?: boolean } = {},
  ) => {
    const validation = validerParametresRisque(cible)
    if (validation.length > 0) {
      setErrors(validation)
      return
    }
    setErrors([])
    const apres = normaliserParametresRisque(cible)
    const avant = saved
    const raisonFinale = raisonBrute.trim() || (options.depuisRestauration
      ? 'Restauration d’un paramétrage antérieur'
      : 'Ajustement manuel administrateur')

    setStatut('enregistrement')

    const upserts = await Promise.all([
      ...Object.entries(apres.weights).map(([dim, val]) =>
        upsertThreshold(`weight_${dim}`, val, 'recommendation', raisonFinale)),
      ...(['C1', 'C2', 'C3', 'C4', 'C5'] as const).map((code) =>
        upsertThreshold(`cSeuils.${code}`, apres.thresholds.cSeuils[code], 'riskProfile', raisonFinale)),
      upsertThreshold('scoreAlerteImmediate', apres.thresholds.scoreAlerteImmediate, 'recommendation', raisonFinale),
      upsertThreshold('scoreAlerteCorrectif', apres.thresholds.scoreAlerteCorrectif, 'recommendation', raisonFinale),
      ...Object.entries(CLES_THRESHOLDS_SGS).map(([cle, parametre]) =>
        upsertThreshold(parametre, apres.sgs[cle as keyof SeuilsSgs], 'recommendation', raisonFinale)),
    ])
    const erreurDb = upserts.find(r => r.error)?.error ?? null

    weightController.appliquerPoidsManuels(apres.weights, raisonFinale)
    thresholdController.appliquerSeuilsManuels(apres.thresholds, raisonFinale)

    ecrireParametresRisqueCache(apres)
    setSaved(apres)
    setDraft(apres)
    setRaison('')

    const entree: RiskParameterHistoryEntry = {
      id: `rp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      date: new Date().toISOString(),
      par: user?.id || '',
      parNom: `${user?.prenom || ''} ${user?.nom || ''}`.trim() || user?.email || 'Administrateur',
      raison: raisonFinale,
      avant,
      apres,
    }
    const nouvelHistorique = [entree, ...history].slice(0, MAX_RISK_HISTORY)
    setHistory(nouvelHistorique)
    ecrireHistoriqueParametresRisqueCache(nouvelHistorique)

    const [resHist, resParams] = await Promise.all([
      saveAppSetting(RISK_HISTORY_SETTING_KEY, nouvelHistorique, user?.id || null),
      saveAppSetting(RISK_PARAMETERS_SETTING_KEY, apres, user?.id || null),
    ]).catch(() => [{ error: 'offline' }, { error: 'offline' }])
    setStatut(erreurDb || resHist.error || resParams.error ? 'local' : 'serveur')

    addAuditLog({
      utilisateur_id: user?.id || '',
      utilisateur_nom: `${user?.prenom || ''} ${user?.nom || ''}`.trim() || user?.email || 'Administrateur',
      utilisateur_role: user?.role || 'admin',
      action: 'modification',
      module: 'parametres',
      entite_type: 'parametres_risque',
      entite_id: RISK_PARAMETERS_SETTING_KEY,
      entite_nom: 'Poids C1-C5, seuils et seuils SGS',
      details: { raison: raisonFinale, resume: resumeChangement(entree), poids: apres.weights, seuils: apres.thresholds, seuilsSgs: apres.sgs },
    })
  }, [saved, history, user, addAuditLog])

  const enregistrer = () => { void appliquerParametres(draft, raison) }

  const reinitialiser = () => {
    setDraft({
      weights: { ...DEFAULT_RISK_PARAMETERS.weights },
      thresholds: {
        cSeuils: { ...DEFAULT_RISK_PARAMETERS.thresholds.cSeuils },
        scoreAlerteImmediate: DEFAULT_RISK_PARAMETERS.thresholds.scoreAlerteImmediate,
        scoreAlerteCorrectif: DEFAULT_RISK_PARAMETERS.thresholds.scoreAlerteCorrectif,
      },
      sgs: { ...DEFAULT_RISK_PARAMETERS.sgs },
    })
    setErrors([])
    setStatut('idle')
    setMessageCalibrageSgs('')
  }

  const restaurer = async (entry: RiskParameterHistoryEntry) => {
    const ok = await confirmDialog({
      title: 'Restaurer ce paramétrage',
      message: `Rétablir les poids et seuils du ${new Date(entry.date).toLocaleString('fr-FR')} ? Le paramétrage actuel sera conservé dans l’historique.`,
      confirmLabel: 'Restaurer',
      variant: 'warning',
    })
    if (!ok) return
    await appliquerParametres(entry.avant, `Restauration du ${new Date(entry.date).toLocaleDateString('fr-FR')}`, { depuisRestauration: true })
  }

  const sommePoids = CRITERES_POIDS.reduce((s, c) => s + (Number(draft.weights[c.key]) || 0), 0)
  const modifie = JSON.stringify(draft) !== JSON.stringify(saved)

  return (
    <div className="space-y-6">
      <p className="flex items-start gap-2 rounded-xl border border-border bg-card px-4 py-3 text-xs text-foreground/80">
        <Info className="w-4 h-4 text-brand mt-0.5 shrink-0" aria-hidden="true" />
        <span>
          Les poids C1-C5 et les seuils d’alerte pilotent le calcul du profil de risque. Les nouvelles valeurs
          s’appliquent aux <strong className="text-foreground">prochains recalculs</strong> (surveillance, cron
          <code className="mx-1 rounded bg-muted/40 px-1 text-[11px]">recalculate-risk</code>). Chaque changement est
          historisé et restaurable.
        </span>
      </p>

      <Card icon={<Scale className="w-4 h-4 text-brand" aria-hidden="true" />} title="Poids des critères C1-C5">
        <div className="space-y-4">
          <p className="text-xs text-foreground/70">
            Valeurs par défaut : C1 20 · C2 25 · C3 20 · C4 20 · C5 15. La somme est automatiquement ramenée à 100
            à l’enregistrement.
          </p>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {CRITERES_POIDS.map((c) => (
              <label key={c.key} className="rounded-xl border border-border p-3 block">
                <span className="block text-sm font-medium text-foreground">
                  {c.code} — {c.label}
                </span>
                <span className="block text-xs text-foreground/70 mt-0.5">{c.description}</span>
                <span className="mt-2 flex items-center gap-2">
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step={1}
                    value={draft.weights[c.key]}
                    onChange={e => modifierPoids(c.key, e.target.value === '' ? 0 : Number(e.target.value))}
                    aria-label={`Poids ${c.code} — ${c.label}`}
                    className="form-input w-24 text-sm py-1.5 text-right"
                  />
                  <span className="text-xs text-foreground/70">/ 100</span>
                </span>
              </label>
            ))}
          </div>
          <p className={`text-xs font-medium ${sommePoids === 100 ? 'text-success' : 'text-warning'}`} role="status" aria-live="polite">
            Somme saisie : {sommePoids} / 100
            {sommePoids !== 100 && sommePoids > 0 && ' — normalisation automatique à l’enregistrement.'}
          </p>
        </div>
      </Card>

      <Card icon={<SlidersHorizontal className="w-4 h-4 text-brand" aria-hidden="true" />} title="Seuils d’alerte">
        <div className="space-y-4">
          <div>
            <h4 className="text-sm font-medium text-foreground mb-2">Seuils de faiblesse par dimension</h4>
            <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
              {(['C1', 'C2', 'C3', 'C4', 'C5'] as const).map((code) => (
                <label key={code} className="rounded-lg border border-border p-2.5 block">
                  <span className="block text-xs font-medium text-foreground">Seuil {code}</span>
                  <input
                    type="number"
                    min={10}
                    max={95}
                    step={1}
                    value={draft.thresholds.cSeuils[code]}
                    onChange={e => modifierSeuilCritere(code, e.target.value === '' ? 0 : Number(e.target.value))}
                    aria-label={`Seuil de faiblesse ${code}`}
                    className="form-input w-full text-sm py-1.5 mt-1 text-right"
                  />
                </label>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="rounded-lg border border-border p-3 block">
              <span className="block text-sm font-medium text-foreground">Score d’alerte immédiate</span>
              <span className="block text-xs text-foreground/70 mt-0.5">Doit rester inférieur au seuil correctif.</span>
              <input
                type="number"
                min={0}
                max={100}
                step={1}
                value={draft.thresholds.scoreAlerteImmediate}
                onChange={e => modifierSeuilAlerte('scoreAlerteImmediate', e.target.value === '' ? 0 : Number(e.target.value))}
                aria-label="Score d’alerte immédiate"
                className="form-input w-24 text-sm py-1.5 mt-2 text-right"
              />
            </label>
            <label className="rounded-lg border border-border p-3 block">
              <span className="block text-sm font-medium text-foreground">Score d’alerte correctif</span>
              <span className="block text-xs text-foreground/70 mt-0.5">Seuil de déclenchement des actions correctives.</span>
              <input
                type="number"
                min={0}
                max={100}
                step={1}
                value={draft.thresholds.scoreAlerteCorrectif}
                onChange={e => modifierSeuilAlerte('scoreAlerteCorrectif', e.target.value === '' ? 0 : Number(e.target.value))}
                aria-label="Score d’alerte correctif"
                className="form-input w-24 text-sm py-1.5 mt-2 text-right"
              />
            </label>
          </div>
        </div>
      </Card>

      <Card icon={<SlidersHorizontal className="w-4 h-4 text-brand" aria-hidden="true" />} title="Seuils SGS (crédit conditionnel)">
        <div className="space-y-4">
          <p className="text-xs text-foreground/70">
            Ces seuils pilotent le ciblage PAOE et le crédit SGS accordé aux autres domaines. Les seuils de niveau
            PAOE (Absent → Efficace) restent fixes ; seuls les déclencheurs sont bornés et surchargeables ici.
          </p>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {SGS_SEUILS_UI.map(s => {
              const [min, max] = BORNES_SEUILS_SGS[s.cle]
              const pas = s.cle === 'creditMax' || s.cle === 'seuilCouvertureMin' ? 0.01 : 1
              return (
                <label key={s.cle} className="rounded-xl border border-border p-3 block">
                  <span className="block text-sm font-medium text-foreground">{s.label}</span>
                  <span className="block text-xs text-foreground/70 mt-0.5">{s.aide}</span>
                  <span className="mt-2 flex items-center gap-2">
                    <input
                      type="number"
                      min={min}
                      max={max}
                      step={pas}
                      value={draft.sgs[s.cle]}
                      onChange={e => modifierSeuilSgs(s.cle, e.target.value === '' ? 0 : Number(e.target.value))}
                      aria-label={s.label}
                      className="form-input w-28 text-sm py-1.5 text-right"
                    />
                    <span className="text-xs text-foreground/70">[{min} – {max}]</span>
                  </span>
                </label>
              )
            })}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={calibrerSgsDepuisHistorique} className="btn btn-secondary btn-sm gap-1.5">
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              Proposer un calibrage depuis l’historique SGS
            </button>
            {messageCalibrageSgs && (
              <p className="text-[11px] text-foreground/80" role="status" aria-live="polite">{messageCalibrageSgs}</p>
            )}
          </div>
        </div>
      </Card>

      <Card icon={<Save className="w-4 h-4 text-brand" aria-hidden="true" />} title="Enregistrer le paramétrage">
        <div className="space-y-4">
          <label className="block">
            <span className="block text-xs font-medium text-foreground mb-1">Motif du changement (optionnel)</span>
            <input
              type="text"
              value={raison}
              onChange={e => setRaison(e.target.value)}
              maxLength={200}
              placeholder="Ex. : arbitrage comité risque du 19/12"
              className="form-input w-full text-sm"
            />
          </label>

          {errors.length > 0 && (
            <ul className="rounded-lg border border-danger/30 bg-danger/10 p-3 space-y-1" role="alert">
              {errors.map((err, i) => (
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
              onClick={enregistrer}
              disabled={!modifie || statut === 'enregistrement'}
              className="btn btn-primary btn-sm gap-1.5"
            >
              <Save className="w-4 h-4" aria-hidden="true" />
              {statut === 'enregistrement' ? 'Enregistrement…' : 'Appliquer le paramétrage'}
            </button>
            <button
              type="button"
              onClick={() => { setDraft(saved); setErrors([]); setStatut('idle') }}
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
              Charger les valeurs par défaut
            </button>
          </div>

          {statut !== 'idle' && (
            <p
              role="status"
              aria-live="polite"
              className={`flex items-center gap-1.5 text-xs ${statut === 'local' ? 'text-warning' : 'text-success'}`}
            >
              {statut === 'local'
                ? <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                : statut === 'serveur'
                  ? <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                  : null}
              {LIBELLE_STATUT[statut]}
            </p>
          )}
        </div>
      </Card>

      <Card icon={<History className="w-4 h-4 text-brand" aria-hidden="true" />} title="Historique des paramétrages">
        {history.length === 0 ? (
          <p className="text-sm text-foreground/70">Aucun changement enregistré pour le moment.</p>
        ) : (
          <ul className="space-y-2">
            {history.slice(0, 10).map((entry) => (
              <li key={entry.id} className="rounded-lg border border-border p-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-foreground">
                      {new Date(entry.date).toLocaleString('fr-FR')} · {entry.parNom || 'Administrateur'}
                    </p>
                    <p className="text-xs text-foreground/70 mt-0.5">{entry.raison}</p>
                    <p className="text-[11px] text-foreground/70 mt-1">{resumeChangement(entry)}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => { void restaurer(entry) }}
                    disabled={statut === 'enregistrement'}
                    className="btn btn-sm btn-secondary gap-1.5 shrink-0"
                    aria-label={`Restaurer le paramétrage du ${new Date(entry.date).toLocaleString('fr-FR')}`}
                  >
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                    Restaurer
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  )
}

export default RiskSettingsPanel
