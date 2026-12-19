// components/modules/parametres/SystemSettingsPanel.tsx
// Export / import de la configuration (app_settings) et journal des changements
// de paramètres (audit_logs, module='parametres').

'use client'

import { useEffect, useMemo, useState } from 'react'
import { Download, Upload, History, FileJson, AlertTriangle, CheckCircle2, Info } from 'lucide-react'
import type { AuthUser } from '@/lib/auth'
import { useAppStore, type AuditLog } from '@/lib/store'
import { Card } from '@/components/ui/card'
import { confirmDialog } from '@/lib/confirmDialog'
import { fetchAllAppSettings, saveAppSetting, fetchAuditLogs, upsertThreshold } from '@/lib/datastore'
import { weightController } from '@/lib/ia/weightController'
import { thresholdController } from '@/lib/ia/thresholdController'
import {
  appliquerApparence,
  ecrireApparenceCachee,
  normaliserApparence,
  normaliserParametresNotifications,
  ecrireParametresNotificationsCache,
  lireParametresNotificationsCache,
  lireApparenceCachee,
  NOTIFICATION_SETTINGS_KEY,
  APPARENCE_SETTING_KEY,
} from '@/lib/preferences'
import {
  MODULES_SETTING_KEY,
  listerModulesDesactives,
  setModulesDesactives,
} from '@/lib/modulesSettings'
import {
  RISK_PARAMETERS_SETTING_KEY,
  RISK_HISTORY_SETTING_KEY,
  lireParametresRisqueCache,
  ecrireParametresRisqueCache,
  ecrireHistoriqueParametresRisqueCache,
  normaliserParametresRisque,
  normaliserHistoriqueRisque,
  validerParametresRisque,
  type RiskParameters,
} from '@/lib/parametres/riskParameters'
import {
  REGLES_METIER_SETTING_KEY,
  appliquerReglesMetier,
  normaliserReglesMetier,
  validerReglesMetier,
  lireReglesMetierCache,
} from '@/lib/parametres/reglesMetier'
import {
  BRANDING_SETTING_KEY,
  appliquerBranding,
  ecrireBrandingCache,
  lireBrandingCache,
  normaliserBranding,
  validerBranding,
} from '@/lib/parametres/branding'
import {
  MESSAGE_TEMPLATES_SETTING_KEY,
  appliquerGabaritsMessages,
  ecrireGabaritsMessagesCache,
  lireGabaritsMessagesCache,
  normaliserGabaritsMessages,
} from '@/lib/parametres/messageTemplates'
import {
  REFERENTIEL_SETTING_KEY,
  appliquerReferentiel,
  ecrireReferentielCache,
  lireReferentielCache,
  normaliserReferentiel,
  validerReferentiel,
} from '@/lib/parametres/referentiel'
import {
  CARRIERE_INSPECTEUR_SETTING_KEY,
  appliquerCarriereInspecteur,
  lireCarriereInspecteurCache,
  normaliserCarriereInspecteur,
  validerCarriereInspecteur,
} from '@/lib/parametres/carriereInspecteur'

type StatutSync = 'idle' | 'export' | 'enregistrement' | 'serveur' | 'local'

const CLES_EXPORTEES = [
  APPARENCE_SETTING_KEY,
  NOTIFICATION_SETTINGS_KEY,
  MODULES_SETTING_KEY,
  RISK_PARAMETERS_SETTING_KEY,
  RISK_HISTORY_SETTING_KEY,
  REGLES_METIER_SETTING_KEY,
  CARRIERE_INSPECTEUR_SETTING_KEY,
  BRANDING_SETTING_KEY,
  MESSAGE_TEMPLATES_SETTING_KEY,
  REFERENTIEL_SETTING_KEY,
]

export function SystemSettingsPanel({ user }: { user: AuthUser }) {
  const addAuditLog = useAppStore(s => s.addAuditLog)
  const logsLocaux = useAppStore(s => s.auditLogs)
  const [logsServeur, setLogsServeur] = useState<AuditLog[]>([])
  const [statut, setStatut] = useState<StatutSync>('idle')
  const [message, setMessage] = useState<string | null>(null)
  const [erreurs, setErreurs] = useState<string[]>([])

  useEffect(() => {
    let actif = true
    fetchAuditLogs(300)
      .then((res) => { if (actif && res.data) setLogsServeur(res.data) })
      .catch(() => { /* journal local uniquement */ })
    return () => { actif = false }
  }, [])

  const journal = useMemo(() => {
    const parId = new Map<string, AuditLog>()
    for (const l of [...logsServeur, ...logsLocaux]) {
      if (l.module === 'parametres') parId.set(l.id, l)
    }
    return Array.from(parId.values()).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 15)
  }, [logsServeur, logsLocaux])

  const ajouterAudit = (entiteType: string, entiteNom: string, details: Record<string, unknown>) => {
    addAuditLog({
      utilisateur_id: user?.id || '',
      utilisateur_nom: `${user?.prenom || ''} ${user?.nom || ''}`.trim() || user?.email || 'Administrateur',
      utilisateur_role: user?.role || 'admin',
      action: 'modification',
      module: 'parametres',
      entite_type: entiteType,
      entite_id: 'configuration',
      entite_nom: entiteNom,
      details,
    })
  }

  const exporterConfiguration = async () => {
    setStatut('export')
    setMessage(null)
    setErreurs([])
    try {
      const res = await fetchAllAppSettings()
      if (res.error) setErreurs([`Lecture serveur partielle : ${res.error}`])
      const settings: Record<string, unknown> = {}
      for (const row of res.data || []) {
        if (CLES_EXPORTEES.includes(row.key)) settings[row.key] = row.value
      }
      if (!(APPARENCE_SETTING_KEY in settings)) settings[APPARENCE_SETTING_KEY] = lireApparenceCachee()
      if (!(MODULES_SETTING_KEY in settings)) settings[MODULES_SETTING_KEY] = { disabled: listerModulesDesactives() }
      if (!(NOTIFICATION_SETTINGS_KEY in settings)) settings[NOTIFICATION_SETTINGS_KEY] = lireParametresNotificationsCache()
      if (!(RISK_PARAMETERS_SETTING_KEY in settings)) settings[RISK_PARAMETERS_SETTING_KEY] = lireParametresRisqueCache()
      if (!(REGLES_METIER_SETTING_KEY in settings)) settings[REGLES_METIER_SETTING_KEY] = lireReglesMetierCache()
      if (!(CARRIERE_INSPECTEUR_SETTING_KEY in settings)) settings[CARRIERE_INSPECTEUR_SETTING_KEY] = lireCarriereInspecteurCache()
      if (!(BRANDING_SETTING_KEY in settings)) settings[BRANDING_SETTING_KEY] = lireBrandingCache()
      if (!(MESSAGE_TEMPLATES_SETTING_KEY in settings)) settings[MESSAGE_TEMPLATES_SETTING_KEY] = lireGabaritsMessagesCache()
      if (!(REFERENTIEL_SETTING_KEY in settings)) settings[REFERENTIEL_SETTING_KEY] = lireReferentielCache()

      const payload = {
        app: 'SGDA V5',
        type: 'configuration',
        version: 1,
        exported_at: new Date().toISOString(),
        settings,
      }
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `configuration-sgda-${new Date().toISOString().split('T')[0]}.json`
      a.click()
      URL.revokeObjectURL(url)
      setMessage('Configuration exportée (apparence, notifications, modules, paramètres de risque et historique).')
      setStatut('serveur')
      ajouterAudit('export_configuration', 'Export de la configuration', { cles: Object.keys(settings) })
    } catch (err) {
      setErreurs([err instanceof Error ? err.message : 'Export impossible'])
      setStatut('local')
    }
  }

  const importerFichier = () => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = '.json,application/json'
    input.onchange = async (e: Event) => {
      const file = (e.target as HTMLInputElement).files?.[0]
      if (!file) return
      setMessage(null)
      setErreurs([])
      let payload: { type?: string; version?: number; settings?: Record<string, unknown> } | null = null
      try {
        payload = JSON.parse(await file.text())
      } catch {
        setErreurs(['Fichier JSON illisible.'])
        return
      }
      if (!payload || payload.type !== 'configuration' || !payload.settings || typeof payload.settings !== 'object') {
        setErreurs(['Fichier de configuration SGDA invalide (type ou structure inattendue).'])
        return
      }
      const ok = await confirmDialog({
        title: 'Importer la configuration',
        message: 'Les réglages actuels (apparence, notifications, modules, paramètres de risque) seront remplacés par ceux du fichier. Continuer ?',
        confirmLabel: 'Importer',
        variant: 'warning',
      })
      if (!ok) return

      setStatut('enregistrement')
      const settings = payload.settings as Record<string, unknown>
      const erreursImport: string[] = []
      const clesImportees: string[] = []
      const userId = user?.id || null

      if (APPARENCE_SETTING_KEY in settings) {
        const apparence = normaliserApparence(settings[APPARENCE_SETTING_KEY])
        ecrireApparenceCachee(apparence)
        appliquerApparence(apparence)
        const r = await saveAppSetting(APPARENCE_SETTING_KEY, apparence, userId).catch(() => ({ error: 'offline' }))
        if (r.error) erreursImport.push(`Apparence : ${r.error}`)
        clesImportees.push(APPARENCE_SETTING_KEY)
      }

      if (NOTIFICATION_SETTINGS_KEY in settings) {
        const notifs = normaliserParametresNotifications(settings[NOTIFICATION_SETTINGS_KEY])
        ecrireParametresNotificationsCache(notifs)
        const r = await saveAppSetting(NOTIFICATION_SETTINGS_KEY, notifs, userId).catch(() => ({ error: 'offline' }))
        if (r.error) erreursImport.push(`Notifications : ${r.error}`)
        clesImportees.push(NOTIFICATION_SETTINGS_KEY)
      }

      if (MODULES_SETTING_KEY in settings) {
        const desactives = setModulesDesactives(settings[MODULES_SETTING_KEY])
        const r = await saveAppSetting(MODULES_SETTING_KEY, { disabled: desactives }, userId).catch(() => ({ error: 'offline' }))
        if (r.error) erreursImport.push(`Modules : ${r.error}`)
        clesImportees.push(MODULES_SETTING_KEY)
      }

      if (RISK_PARAMETERS_SETTING_KEY in settings) {
        const params = normaliserParametresRisque(settings[RISK_PARAMETERS_SETTING_KEY])
        const validation = validerParametresRisque(params)
        if (validation.length > 0) {
          erreursImport.push(...validation.map(v => `Paramètres de risque : ${v}`))
        } else {
          const upserts = await Promise.all([
            ...Object.entries(params.weights).map(([dim, val]) =>
              upsertThreshold(`weight_${dim}`, val, 'recommendation', 'Import de configuration')),
            ...(['C1', 'C2', 'C3', 'C4', 'C5'] as const).map((code) =>
              upsertThreshold(`cSeuils.${code}`, params.thresholds.cSeuils[code], 'riskProfile', 'Import de configuration')),
            upsertThreshold('scoreAlerteImmediate', params.thresholds.scoreAlerteImmediate, 'recommendation', 'Import de configuration'),
            upsertThreshold('scoreAlerteCorrectif', params.thresholds.scoreAlerteCorrectif, 'recommendation', 'Import de configuration'),
          ])
          const errDb = upserts.find(r => r.error)?.error
          if (errDb) erreursImport.push(`Seuils ia_thresholds : ${errDb}`)
          weightController.appliquerPoidsManuels(params.weights, 'Import de configuration')
          thresholdController.appliquerSeuilsManuels(params.thresholds, 'Import de configuration')
          ecrireParametresRisqueCache(params)
          const r = await saveAppSetting(RISK_PARAMETERS_SETTING_KEY, params, userId).catch(() => ({ error: 'offline' }))
          if (r.error) erreursImport.push(`Paramètres de risque : ${r.error}`)
          clesImportees.push(RISK_PARAMETERS_SETTING_KEY)
        }
      }

      if (RISK_HISTORY_SETTING_KEY in settings) {
        const historique = normaliserHistoriqueRisque(settings[RISK_HISTORY_SETTING_KEY])
        ecrireHistoriqueParametresRisqueCache(historique)
        const r = await saveAppSetting(RISK_HISTORY_SETTING_KEY, historique, userId).catch(() => ({ error: 'offline' }))
        if (r.error) erreursImport.push(`Historique de risque : ${r.error}`)
        clesImportees.push(RISK_HISTORY_SETTING_KEY)
      }

      if (REFERENTIEL_SETTING_KEY in settings) {
        const referentiel = normaliserReferentiel(settings[REFERENTIEL_SETTING_KEY])
        const validation = validerReferentiel(referentiel)
        if (validation.length > 0) {
          erreursImport.push(...validation.map(v => `Référentiel : ${v}`))
        } else {
          ecrireReferentielCache(referentiel)
          appliquerReferentiel(referentiel)
          const r = await saveAppSetting(REFERENTIEL_SETTING_KEY, referentiel, userId).catch(() => ({ error: 'offline' }))
          if (r.error) erreursImport.push(`Référentiel : ${r.error}`)
          clesImportees.push(REFERENTIEL_SETTING_KEY)
        }
      }

      if (MESSAGE_TEMPLATES_SETTING_KEY in settings) {
        const gabarits = normaliserGabaritsMessages(settings[MESSAGE_TEMPLATES_SETTING_KEY])
        ecrireGabaritsMessagesCache(gabarits)
        appliquerGabaritsMessages(gabarits)
        const r = await saveAppSetting(MESSAGE_TEMPLATES_SETTING_KEY, gabarits, userId).catch(() => ({ error: 'offline' }))
        if (r.error) erreursImport.push(`Gabarits de messages : ${r.error}`)
        clesImportees.push(MESSAGE_TEMPLATES_SETTING_KEY)
      }

      if (BRANDING_SETTING_KEY in settings) {
        const branding = normaliserBranding(settings[BRANDING_SETTING_KEY])
        const validation = validerBranding(branding)
        if (validation.length > 0) {
          erreursImport.push(...validation.map(v => `Identité PDF : ${v}`))
        } else {
          ecrireBrandingCache(branding)
          appliquerBranding(branding)
          const r = await saveAppSetting(BRANDING_SETTING_KEY, branding, userId).catch(() => ({ error: 'offline' }))
          if (r.error) erreursImport.push(`Identité PDF : ${r.error}`)
          clesImportees.push(BRANDING_SETTING_KEY)
        }
      }

      if (REGLES_METIER_SETTING_KEY in settings) {
        const regles = normaliserReglesMetier(settings[REGLES_METIER_SETTING_KEY])
        const validation = validerReglesMetier(regles)
        if (validation.length > 0) {
          erreursImport.push(...validation.map(v => `Règles métier : ${v}`))
        } else {
          appliquerReglesMetier(regles)
          const r = await saveAppSetting(REGLES_METIER_SETTING_KEY, regles, userId).catch(() => ({ error: 'offline' }))
          if (r.error) erreursImport.push(`Règles métier : ${r.error}`)
          clesImportees.push(REGLES_METIER_SETTING_KEY)
        }
      }

      if (CARRIERE_INSPECTEUR_SETTING_KEY in settings) {
        const carriere = normaliserCarriereInspecteur(settings[CARRIERE_INSPECTEUR_SETTING_KEY])
        const validation = validerCarriereInspecteur(carriere)
        if (validation.length > 0) {
          erreursImport.push(...validation.map(v => `Parcours carrière : ${v}`))
        } else {
          appliquerCarriereInspecteur(carriere)
          const r = await saveAppSetting(CARRIERE_INSPECTEUR_SETTING_KEY, carriere, userId).catch(() => ({ error: 'offline' }))
          if (r.error) erreursImport.push(`Parcours carrière : ${r.error}`)
          clesImportees.push(CARRIERE_INSPECTEUR_SETTING_KEY)
        }
      }

      setErreurs(erreursImport)
      if (clesImportees.length === 0) {
        setErreurs(prev => prev.length > 0 ? prev : ['Aucune clé de configuration reconnue dans ce fichier.'])
        setStatut('local')
        return
      }
      setMessage(`Import terminé : ${clesImportees.length} section(s) appliquée(s).`)
      setStatut(erreursImport.length > 0 ? 'local' : 'serveur')
      ajouterAudit('import_configuration', 'Import de configuration', { cles: clesImportees, erreurs: erreursImport.length })
    }
    input.click()
  }

  return (
    <div className="space-y-6">
      <p className="flex items-start gap-2 rounded-xl border border-border bg-card px-4 py-3 text-xs text-foreground/80">
        <Info className="w-4 h-4 text-brand mt-0.5 shrink-0" aria-hidden="true" />
        <span>
          L’export contient uniquement les réglages d’organisation et de risque (apparence, notifications, modules,
          poids/seuils et leur historique). Les comptes, données métier, mots de passe et clés API ne sont jamais exportés.
        </span>
      </p>

      <Card icon={<FileJson className="w-4 h-4 text-brand" aria-hidden="true" />} title="Sauvegarde de la configuration">
        <div className="space-y-4">
          <p className="text-xs text-foreground/70">
            Téléchargez un fichier JSON réutilisable pour restaurer ces réglages sur un autre environnement, ou importez
            un fichier existant. L’import remplace les sections présentes dans le fichier.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => { void exporterConfiguration() }}
              disabled={statut === 'export' || statut === 'enregistrement'}
              className="btn btn-primary btn-sm gap-1.5"
            >
              <Download className="w-4 h-4" aria-hidden="true" />
              {statut === 'export' ? 'Export en cours…' : 'Exporter la configuration'}
            </button>
            <button
              type="button"
              onClick={importerFichier}
              disabled={statut === 'export' || statut === 'enregistrement'}
              className="btn btn-secondary btn-sm gap-1.5"
            >
              <Upload className="w-4 h-4" aria-hidden="true" />
              Importer une configuration
            </button>
          </div>
          {message && (
            <p role="status" aria-live="polite" className="flex items-center gap-1.5 text-xs text-success">
              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
              {message}
            </p>
          )}
          {erreurs.length > 0 && (
            <ul role="alert" className="rounded-lg border border-danger/30 bg-danger/10 p-3 space-y-1">
              {erreurs.map((err, i) => (
                <li key={i} className="flex items-start gap-1.5 text-xs text-foreground">
                  <AlertTriangle className="w-3.5 h-3.5 text-danger mt-0.5 shrink-0" aria-hidden="true" />
                  {err}
                </li>
              ))}
            </ul>
          )}
        </div>
      </Card>

      <Card icon={<History className="w-4 h-4 text-brand" aria-hidden="true" />} title="Journal des changements de paramètres">
        {journal.length === 0 ? (
          <p className="text-sm text-foreground/70">Aucun changement de paramètres enregistré dans le journal.</p>
        ) : (
          <ul className="space-y-2">
            {journal.map((log) => {
              const details = log.details as { raison?: string; resume?: string; cles?: string[] } | undefined
              return (
                <li key={log.id} className="rounded-lg border border-border p-3">
                  <p className="text-xs font-medium text-foreground">
                    {new Date(log.date).toLocaleString('fr-FR')} · {log.utilisateur_nom || 'Utilisateur'}
                  </p>
                  <p className="text-xs text-foreground/80 mt-0.5">
                    {log.entite_nom || log.entite_type}
                  </p>
                  {details?.raison && <p className="text-xs text-foreground/70 mt-0.5">Motif : {details.raison}</p>}
                  {details?.resume && <p className="text-[11px] text-foreground/70 mt-0.5">{details.resume}</p>}
                  {Array.isArray(details?.cles) && details.cles.length > 0 && (
                    <p className="text-[11px] text-foreground/70 mt-0.5">Sections : {details.cles.join(', ')}</p>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </Card>
    </div>
  )
}

export default SystemSettingsPanel
