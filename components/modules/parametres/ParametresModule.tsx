// components/modules/parametres/ParametresModule.tsx
// Paramètres — apparence de l'organisation (admin) et préférences d'affichage
// par utilisateur. Les réglages d'organisation sont enregistrés dans
// app_settings (RLS admin) ; les préférences personnelles dans user_preferences.
// Les calculs et workflows métier ne sont pas modifiés par ce module.

'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Settings, Palette, SlidersHorizontal, Sun, Moon, Monitor,
  Type, Table2, Accessibility, Save, RotateCcw, CheckCircle2,
  AlertTriangle, Info, Building2, User as UserIcon,
  Scale, Bell, Boxes, Database, Map as MapIcon, Sparkles, Bot, KeyRound,
} from 'lucide-react'
import { RiskSettingsPanel } from './RiskSettingsPanel'
import { NotificationsSettingsPanel } from './NotificationsSettingsPanel'
import { ModulesSettingsPanel } from './ModulesSettingsPanel'
import { SystemSettingsPanel } from './SystemSettingsPanel'
import { ReglesMetierPanel } from './ReglesMetierPanel'
import { CarriereInspecteurPanel } from './CarriereInspecteurPanel'
import { BrandingPdfPanel } from './BrandingPdfPanel'
import { MessageTemplatesPanel } from './MessageTemplatesPanel'
import { ReferentielPanel } from './ReferentielPanel'
import SkillsStudioPanel from './skills/SkillsStudioPanel'
import AgentsMcpStudioPanel from './agents/AgentsMcpStudioPanel'
import ApiKeysPanel from './ApiKeysPanel'
import type { AuthUser } from '@/lib/auth'
import { useAppStore } from '@/lib/store'
import { Card } from '@/components/ui/card'
import { ModuleHeader } from '@/components/layout/ModuleHeader'
import { fetchAppSetting, enregistrerApparenceOrganisation, fetchUserPreferences, enregistrerUserPreferences } from '@/lib/datastore/appSettings'
import {
  ACCENT_PRESETS, FONT_PRESETS, TEXT_SIZE_PRESETS, DENSITY_PRESETS,
  DEFAULT_ORGANISATION_APPEARANCE, DEFAULT_USER_PREFERENCES,
  APPARENCE_SETTING_KEY,
  appliquerApparence, appliquerPreferencesAffichage,
  ecrireApparenceCachee, ecrirePreferencesCachees,
  lireApparenceCachee, lirePreferencesCachees,
  normaliserApparence, normaliserPreferences,
  type AccentId, type AppFontId, type TextSizeId, type DensityId, type ThemePref,
  type OrganisationAppearance, type UserPreferences,
} from '@/lib/preferences'

interface Props { user: AuthUser }

type StatutSync = 'idle' | 'enregistrement' | 'serveur' | 'local'

type OngletId = 'organisation' | 'risque' | 'regles' | 'referentiel' | 'notifications' | 'integrations' | 'modules' | 'skills' | 'agents' | 'systeme' | 'affichage'

const LIBELLE_STATUT: Record<StatutSync, string> = {
  idle: '',
  enregistrement: 'Enregistrement en cours…',
  serveur: 'Enregistré et synchronisé sur le serveur partagé.',
  local: 'Serveur momentanément indisponible : réglage conservé sur ce poste.',
}

export default function ParametresModule({ user }: Props) {
  const isAdmin = user?.role === 'admin'
  const theme = useAppStore(s => s.theme)
  const setTheme = useAppStore(s => s.setTheme)
  const userId = useAppStore(s => s.user?.id) || user?.id || ''
  const utilisateurs = useAppStore(s => s.utilisateurs)
  const updateUtilisateur = useAppStore(s => s.updateUtilisateur)
  const utilisateurCourant = utilisateurs.find((u) =>
    u.id === userId
    || (!!user?.id && u.id === user.id)
    || (!!userId && u.auth_id === userId)
    || (!!user?.email && !!u.email && u.email.toLowerCase() === user.email.toLowerCase()),
  )
  const emailNotifsActif = utilisateurCourant?.notifications_email !== false
  const smsNotifsActif = utilisateurCourant?.notifications_sms === true

  const basculerPreferenceNotification = (
    patch: Partial<{ notifications_email: boolean; notifications_sms: boolean }>,
  ) => {
    if (!utilisateurCourant) return
    void updateUtilisateur(utilisateurCourant.id, patch).catch(() => { /* hors-ligne : état local conservé */ })
  }

  const onglets: { id: OngletId; label: string; icon: React.ElementType }[] = isAdmin
    ? [
        { id: 'organisation', label: 'Apparence', icon: Building2 },
        { id: 'risque', label: 'Seuils & poids', icon: Scale },
        { id: 'regles', label: 'Règles métier', icon: SlidersHorizontal },
        { id: 'referentiel', label: 'Référentiel', icon: MapIcon },
        { id: 'notifications', label: 'Notifications', icon: Bell },
        { id: 'integrations', label: 'Intégrations & clés API', icon: KeyRound },
        { id: 'modules', label: 'Modules', icon: Boxes },
        { id: 'skills', label: 'AERORISQ Skills', icon: Sparkles },
        { id: 'agents', label: 'AERORISQ Agents & MCP', icon: Bot },
        { id: 'systeme', label: 'Configuration & journal', icon: Database },
        { id: 'affichage', label: 'Mes préférences', icon: UserIcon },
      ]
    : [{ id: 'affichage', label: 'Mes préférences d’affichage', icon: UserIcon }]

  const [onglet, setOnglet] = useState<OngletId>(isAdmin ? 'organisation' : 'affichage')
  const refsOnglets = useRef<Record<string, HTMLButtonElement | null>>({})

  // ── Apparence de l'organisation (admin) ────────────────────────────────
  const [savedApparence, setSavedApparence] = useState<OrganisationAppearance>(() => lireApparenceCachee())
  const savedRef = useRef<OrganisationAppearance>(savedApparence)
  const [draftApparence, setDraftApparence] = useState<OrganisationAppearance>(() => lireApparenceCachee())
  const [statutApparence, setStatutApparence] = useState<StatutSync>('idle')

  useEffect(() => { savedRef.current = savedApparence }, [savedApparence])

  useEffect(() => {
    if (!isAdmin) return
    let actif = true
    fetchAppSetting<OrganisationAppearance>(APPARENCE_SETTING_KEY)
      .then((res) => {
        if (!actif || res.error || !res.data) return
        const apparence = normaliserApparence(res.data)
        ecrireApparenceCachee(apparence)
        savedRef.current = apparence
        setSavedApparence(apparence)
        setDraftApparence(apparence)
        appliquerApparence(apparence)
      })
      .catch(() => { /* hors-ligne : cache local conservé */ })
    return () => { actif = false }
  }, [isAdmin])

  // Aperçu en direct tant qu'on est sur l'onglet organisation.
  useEffect(() => {
    if (!isAdmin || onglet !== 'organisation') return
    appliquerApparence(draftApparence)
  }, [draftApparence, onglet, isAdmin])

  // Quitter l'onglet ou le module sans enregistrer annule l'aperçu.
  useEffect(() => {
    if (!isAdmin || onglet === 'organisation') return
    appliquerApparence(savedRef.current)
  }, [onglet, isAdmin])
  useEffect(() => {
    if (!isAdmin) return
    return () => { appliquerApparence(savedRef.current) }
  }, [isAdmin])

  const enregistrerApparence = async () => {
    const apparence = normaliserApparence(draftApparence)
    setStatutApparence('enregistrement')
    appliquerApparence(apparence)
    ecrireApparenceCachee(apparence)
    savedRef.current = apparence
    setSavedApparence(apparence)
    setDraftApparence(apparence)
    const res = await enregistrerApparenceOrganisation(apparence, userId || null).catch(() => ({ error: 'offline' }))
    setStatutApparence(res.error ? 'local' : 'serveur')
  }

  const annulerApparence = () => {
    setDraftApparence(savedApparence)
    appliquerApparence(savedApparence)
    setStatutApparence('idle')
  }

  const reinitialiserApparence = () => {
    setDraftApparence({ ...DEFAULT_ORGANISATION_APPEARANCE })
    setStatutApparence('idle')
  }

  const apparenceModifiee = draftApparence.accent !== savedApparence.accent || draftApparence.font !== savedApparence.font

  // ── Préférences d'affichage (tous les utilisateurs) ────────────────────
  const [affichage, setAffichage] = useState<Pick<UserPreferences, 'textSize' | 'density' | 'reducedMotion'>>(() => {
    const cache = lirePreferencesCachees()
    return { textSize: cache.textSize, density: cache.density, reducedMotion: cache.reducedMotion }
  })
  const [statutPrefs, setStatutPrefs] = useState<StatutSync>('idle')

  useEffect(() => {
    if (!userId) return
    let actif = true
    fetchUserPreferences(userId)
      .then((res) => {
        if (!actif || res.error || !res.data) return
        const prefs = normaliserPreferences(res.data)
        ecrirePreferencesCachees(prefs)
        appliquerPreferencesAffichage(prefs)
        setAffichage({ textSize: prefs.textSize, density: prefs.density, reducedMotion: prefs.reducedMotion })
        if (prefs.theme !== theme) setTheme(prefs.theme)
      })
      .catch(() => { /* hors-ligne : cache local conservé */ })
    return () => { actif = false }
    // Hydratation unique par utilisateur ; le thème est géré par PreferencesSync.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, setTheme])

  const persisterAffichage = useCallback(async (
    next: Pick<UserPreferences, 'textSize' | 'density' | 'reducedMotion'>,
    nextTheme: ThemePref = theme,
  ) => {
    const merged: UserPreferences = { ...next, theme: nextTheme }
    ecrirePreferencesCachees(merged)
    appliquerPreferencesAffichage(merged)
    setStatutPrefs('enregistrement')
    if (!userId) { setStatutPrefs('local'); return }
    const res = await enregistrerUserPreferences(userId, merged).catch(() => ({ error: 'offline' }))
    setStatutPrefs(res.error ? 'local' : 'serveur')
  }, [theme, userId])

  const changerTaille = (textSize: TextSizeId) => {
    const next = { ...affichage, textSize }
    setAffichage(next)
    void persisterAffichage(next)
  }
  const changerDensite = (density: DensityId) => {
    const next = { ...affichage, density }
    setAffichage(next)
    void persisterAffichage(next)
  }
  const basculerAnimations = () => {
    const next = { ...affichage, reducedMotion: !affichage.reducedMotion }
    setAffichage(next)
    void persisterAffichage(next)
  }
  const choisirTheme = (nextTheme: ThemePref) => {
    setTheme(nextTheme)
    ecrirePreferencesCachees({ ...affichage, theme: nextTheme })
    void persisterAffichage(affichage, nextTheme)
  }
  const reinitialiserAffichage = () => {
    const next = {
      textSize: DEFAULT_USER_PREFERENCES.textSize,
      density: DEFAULT_USER_PREFERENCES.density,
      reducedMotion: DEFAULT_USER_PREFERENCES.reducedMotion,
    }
    setAffichage(next)
    setTheme(DEFAULT_USER_PREFERENCES.theme)
    void persisterAffichage(next, DEFAULT_USER_PREFERENCES.theme)
  }

  // ── Navigation clavier des onglets (ARIA tablist) ──────────────────────
  const activerOnglet = (id: OngletId) => {
    setOnglet(id)
    refsOnglets.current[id]?.focus()
  }
  const surToucheOnglet = (e: React.KeyboardEvent) => {
    const index = onglets.findIndex(o => o.id === onglet)
    if (index < 0) return
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft' || e.key === 'Home' || e.key === 'End') {
      e.preventDefault()
      let cible = index
      if (e.key === 'ArrowRight') cible = (index + 1) % onglets.length
      if (e.key === 'ArrowLeft') cible = (index - 1 + onglets.length) % onglets.length
      if (e.key === 'Home') cible = 0
      if (e.key === 'End') cible = onglets.length - 1
      activerOnglet(onglets[cible].id)
    }
  }

  const THEMES: { id: ThemePref; label: string; icon: React.ElementType }[] = [
    { id: 'light', label: 'Clair', icon: Sun },
    { id: 'dark', label: 'Sombre', icon: Moon },
    { id: 'system', label: 'Système', icon: Monitor },
  ]

  return (
    <div className="space-y-6 animate-fade-in" data-module="parametres" data-role={user?.role}>
      <ModuleHeader
        icon={<Settings className="h-8 w-8 text-brand" aria-hidden="true" />}
        title="Paramètres"
        description={isAdmin
          ? 'Apparence de l’organisation et préférences d’affichage'
          : 'Préférences d’affichage de l’application'}
      />

      {onglets.length > 1 && (
        <div
          role="tablist"
          aria-label="Sections des paramètres"
          className="flex flex-wrap gap-1 border-b border-border"
          onKeyDown={surToucheOnglet}
        >
          {onglets.map(({ id, label, icon: Icon }) => {
            const actif = onglet === id
            return (
              <button
                key={id}
                ref={(el) => { refsOnglets.current[id] = el }}
                type="button"
                role="tab"
                id={`parametres-tab-${id}`}
                aria-selected={actif}
                aria-controls={`parametres-panel-${id}`}
                tabIndex={actif ? 0 : -1}
                onClick={() => setOnglet(id)}
                className={`inline-flex items-center gap-2 px-3.5 py-2.5 text-sm font-medium border-b-2 -mb-px transition-colors whitespace-nowrap ${
                  actif
                    ? 'border-brand text-brand'
                    : 'border-transparent text-foreground/70 hover:text-foreground hover:border-border'
                }`}
              >
                <Icon className="w-4 h-4" aria-hidden="true" />
                {label}
              </button>
            )
          })}
        </div>
      )}

      {isAdmin && onglet === 'organisation' && (
        <div
          role="tabpanel"
          id="parametres-panel-organisation"
          aria-labelledby="parametres-tab-organisation"
          className="space-y-6"
        >
          <p className="flex items-start gap-2 rounded-xl border border-border bg-card px-4 py-3 text-xs text-foreground/80">
            <Info className="w-4 h-4 text-brand mt-0.5 shrink-0" aria-hidden="true" />
            <span>
              Ces réglages s’appliquent à <strong className="text-foreground">tous les utilisateurs</strong> et sont
              enregistrés sur le serveur partagé. Les couleurs de statut (danger, succès, information) restent fixes pour
              préserver la lisibilité du risque. Les rapports PDF officiels conservent leur mise en page réglementaire.
            </span>
          </p>

          <Card icon={<Palette className="w-4 h-4 text-brand" aria-hidden="true" />} title="Couleur d’accent">
            <div className="space-y-3">
              <p className="text-xs text-foreground/70">
                Palette validée pour garantir le contraste en thème clair et sombre.
              </p>
              <div role="radiogroup" aria-label="Couleur d’accent" className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {ACCENT_PRESETS.map((p) => {
                  const choisi = draftApparence.accent === p.id
                  return (
                    <label
                      key={p.id}
                      className={`flex items-start gap-3 rounded-xl border p-3 cursor-pointer transition-colors ${
                        choisi ? 'border-brand bg-brand-soft/40' : 'border-border hover:bg-muted/20'
                      }`}
                    >
                      <input
                        type="radio"
                        name="accent-organisation"
                        value={p.id}
                        checked={choisi}
                        onChange={() => setDraftApparence(d => ({ ...d, accent: p.id as AccentId }))}
                        className="mt-1 accent-brand"
                      />
                      <span className="flex-1">
                        <span className="flex items-center gap-2 text-sm font-medium text-foreground">
                          <span
                            className="inline-block w-5 h-5 rounded-full border border-border shrink-0"
                            style={{ background: `linear-gradient(135deg, ${p.swatch}, ${p.swatchDark})` }}
                            aria-hidden="true"
                          />
                          {p.label}
                        </span>
                        <span className="block text-xs text-foreground/70 mt-1">{p.description}</span>
                      </span>
                    </label>
                  )
                })}
              </div>
            </div>
          </Card>

          <Card icon={<Type className="w-4 h-4 text-brand" aria-hidden="true" />} title="Police de l’interface">
            <div className="space-y-3">
              <p className="text-xs text-foreground/70">
                Choix curaté parmi les polices déjà optimisées par l’application ou la police native de l’appareil.
              </p>
              <div role="radiogroup" aria-label="Police de l’interface" className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {FONT_PRESETS.map((p) => {
                  const choisi = draftApparence.font === p.id
                  return (
                    <label
                      key={p.id}
                      className={`flex items-start gap-3 rounded-xl border p-3 cursor-pointer transition-colors ${
                        choisi ? 'border-brand bg-brand-soft/40' : 'border-border hover:bg-muted/20'
                      }`}
                    >
                      <input
                        type="radio"
                        name="font-organisation"
                        value={p.id}
                        checked={choisi}
                        onChange={() => setDraftApparence(d => ({ ...d, font: p.id as AppFontId }))}
                        className="mt-1 accent-brand"
                      />
                      <span className="flex-1">
                        <span className="block text-sm font-medium text-foreground">{p.label}</span>
                        <span className="block text-xs text-foreground/70 mt-1">{p.description}</span>
                      </span>
                    </label>
                  )
                })}
              </div>
            </div>
          </Card>

          <Card icon={<SlidersHorizontal className="w-4 h-4 text-brand" aria-hidden="true" />} title="Aperçu et enregistrement">
            <div className="space-y-4">
              <div className="rounded-xl border border-border bg-muted/10 p-4">
                <p className="text-xs text-foreground/70 uppercase tracking-wide mb-2">Aperçu</p>
                <div className="flex flex-wrap items-center gap-3">
                  <button type="button" className="btn btn-primary btn-sm" disabled>Aperçu bouton</button>
                  <span className="badge primary text-xs">Badge accent</span>
                  <span className="badge success text-xs">Statut conforme</span>
                  <span className="badge warning text-xs">Statut vigilance</span>
                  <span className="badge danger text-xs">Statut critique</span>
                </div>
                <p className="text-sm font-semibold text-foreground mt-3">Titre d’exemple — suivi des aérodromes</p>
                <p className="text-xs text-foreground/70 mt-1">
                  Le texte courant reste lisible et les statuts de risque gardent leurs couleurs sémantiques.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={enregistrerApparence}
                  disabled={!apparenceModifiee || statutApparence === 'enregistrement'}
                  className="btn btn-primary btn-sm gap-1.5"
                >
                  <Save className="w-4 h-4" aria-hidden="true" />
                  {statutApparence === 'enregistrement' ? 'Enregistrement…' : 'Enregistrer l’apparence'}
                </button>
                <button
                  type="button"
                  onClick={annulerApparence}
                  disabled={!apparenceModifiee || statutApparence === 'enregistrement'}
                  className="btn btn-secondary btn-sm"
                >
                  Annuler l’aperçu
                </button>
                <button
                  type="button"
                  onClick={reinitialiserApparence}
                  disabled={statutApparence === 'enregistrement'}
                  className="btn btn-secondary btn-sm gap-1.5"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  Valeurs par défaut
                </button>
              </div>

              {statutApparence !== 'idle' && (
                <p
                  role="status"
                  aria-live="polite"
                  className={`flex items-center gap-1.5 text-xs ${statutApparence === 'local' ? 'text-warning' : 'text-success'}`}
                >
                  {statutApparence === 'local'
                    ? <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                    : statutApparence === 'serveur'
                      ? <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                      : null}
                  {LIBELLE_STATUT[statutApparence]}
                </p>
              )}
              {apparenceModifiee && statutApparence === 'idle' && (
                <p className="text-xs text-foreground/70">Aperçu en cours — cliquez sur « Enregistrer l’apparence » pour l’appliquer à tous.</p>
              )}
            </div>
          </Card>

          <BrandingPdfPanel user={user} />
        </div>
      )}

      {isAdmin && onglet === 'risque' && (
        <div role="tabpanel" id="parametres-panel-risque" aria-labelledby="parametres-tab-risque">
          <RiskSettingsPanel user={user} />
        </div>
      )}

      {isAdmin && onglet === 'regles' && (
        <div role="tabpanel" id="parametres-panel-regles" aria-labelledby="parametres-tab-regles">
          <div className="space-y-8">
            <ReglesMetierPanel user={user} />
            <CarriereInspecteurPanel user={user} />
          </div>
        </div>
      )}

      {isAdmin && onglet === 'referentiel' && (
        <div role="tabpanel" id="parametres-panel-referentiel" aria-labelledby="parametres-tab-referentiel">
          <ReferentielPanel user={user} />
        </div>
      )}

      {isAdmin && onglet === 'notifications' && (
        <div role="tabpanel" id="parametres-panel-notifications" aria-labelledby="parametres-tab-notifications" className="space-y-6">
          <NotificationsSettingsPanel user={user} />
          <MessageTemplatesPanel user={user} />
        </div>
      )}

      {isAdmin && onglet === 'integrations' && (
        <div role="tabpanel" id="parametres-panel-integrations" aria-labelledby="parametres-tab-integrations">
          <ApiKeysPanel />
        </div>
      )}

      {isAdmin && onglet === 'modules' && (
        <div role="tabpanel" id="parametres-panel-modules" aria-labelledby="parametres-tab-modules">
          <ModulesSettingsPanel user={user} />
        </div>
      )}

      {isAdmin && onglet === 'skills' && (
        <div role="tabpanel" id="parametres-panel-skills" aria-labelledby="parametres-tab-skills">
          <SkillsStudioPanel />
        </div>
      )}

      {isAdmin && onglet === 'agents' && (
        <div role="tabpanel" id="parametres-panel-agents" aria-labelledby="parametres-tab-agents">
          <AgentsMcpStudioPanel />
        </div>
      )}

      {isAdmin && onglet === 'systeme' && (
        <div role="tabpanel" id="parametres-panel-systeme" aria-labelledby="parametres-tab-systeme">
          <SystemSettingsPanel user={user} />
        </div>
      )}

      {onglet === 'affichage' && (
        <div
          role="tabpanel"
          id="parametres-panel-affichage"
          aria-labelledby="parametres-tab-affichage"
          className="space-y-6"
        >
          <p className="flex items-start gap-2 rounded-xl border border-border bg-card px-4 py-3 text-xs text-foreground/80">
            <Info className="w-4 h-4 text-brand mt-0.5 shrink-0" aria-hidden="true" />
            <span>
              Ces préférences sont <strong className="text-foreground">personnelles</strong> : elles suivent votre compte
              d’un poste à l’autre et n’affectent pas les autres utilisateurs.
            </span>
          </p>

          <Card icon={<Monitor className="w-4 h-4 text-brand" aria-hidden="true" />} title="Thème">
            <fieldset>
              <legend className="text-xs text-foreground/70 mb-3">
                Choisissez l’apparence claire, sombre, ou suivez le réglage de l’appareil.
              </legend>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {THEMES.map(({ id, label, icon: Icon }) => {
                  const choisi = theme === id
                  return (
                    <label
                      key={id}
                      className={`flex items-center gap-3 rounded-xl border p-3 cursor-pointer transition-colors ${
                        choisi ? 'border-brand bg-brand-soft/40' : 'border-border hover:bg-muted/20'
                      }`}
                    >
                      <input
                        type="radio"
                        name="theme-utilisateur"
                        value={id}
                        checked={choisi}
                        onChange={() => choisirTheme(id)}
                        className="accent-brand"
                      />
                      <Icon className="w-4 h-4 text-foreground/70" aria-hidden="true" />
                      <span className="text-sm font-medium text-foreground">{label}</span>
                    </label>
                  )
                })}
              </div>
            </fieldset>
          </Card>

          <Card icon={<Type className="w-4 h-4 text-brand" aria-hidden="true" />} title="Taille du texte">
            <fieldset>
              <legend className="text-xs text-foreground/70 mb-3">
                Met à l’échelle l’ensemble de l’interface (les rapports imprimés gardent leur format).
              </legend>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {TEXT_SIZE_PRESETS.map((p) => {
                  const choisi = affichage.textSize === p.id
                  return (
                    <label
                      key={p.id}
                      className={`flex items-start gap-3 rounded-xl border p-3 cursor-pointer transition-colors ${
                        choisi ? 'border-brand bg-brand-soft/40' : 'border-border hover:bg-muted/20'
                      }`}
                    >
                      <input
                        type="radio"
                        name="taille-texte"
                        value={p.id}
                        checked={choisi}
                        onChange={() => changerTaille(p.id)}
                        className="mt-1 accent-brand"
                      />
                      <span>
                        <span className="block text-sm font-medium text-foreground">{p.label}</span>
                        <span className="block text-xs text-foreground/70 mt-1">{p.description}</span>
                      </span>
                    </label>
                  )
                })}
              </div>
            </fieldset>
          </Card>

          <Card icon={<Table2 className="w-4 h-4 text-brand" aria-hidden="true" />} title="Densité des tableaux">
            <fieldset>
              <legend className="text-xs text-foreground/70 mb-3">
                Ajuste l’espacement vertical des lignes dans les tableaux de données.
              </legend>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {DENSITY_PRESETS.map((p) => {
                  const choisi = affichage.density === p.id
                  return (
                    <label
                      key={p.id}
                      className={`flex items-start gap-3 rounded-xl border p-3 cursor-pointer transition-colors ${
                        choisi ? 'border-brand bg-brand-soft/40' : 'border-border hover:bg-muted/20'
                      }`}
                    >
                      <input
                        type="radio"
                        name="densite-tableaux"
                        value={p.id}
                        checked={choisi}
                        onChange={() => changerDensite(p.id)}
                        className="mt-1 accent-brand"
                      />
                      <span>
                        <span className="block text-sm font-medium text-foreground">{p.label}</span>
                        <span className="block text-xs text-foreground/70 mt-1">{p.description}</span>
                      </span>
                    </label>
                  )
                })}
              </div>
            </fieldset>
          </Card>

          <Card icon={<Accessibility className="w-4 h-4 text-brand" aria-hidden="true" />} title="Animations et confort">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-sm font-medium text-foreground" id="label-animations-reduites">Réduire les animations</p>
                <p className="text-xs text-foreground/70 mt-1" id="aide-animations-reduites">
                  Neutralise les transitions, défilements animés et effets de survol.
                </p>
              </div>
              <label className="form-toggle shrink-0">
                <input
                  type="checkbox"
                  checked={affichage.reducedMotion}
                  onChange={basculerAnimations}
                  aria-labelledby="label-animations-reduites"
                  aria-describedby="aide-animations-reduites"
                />
                <span className="form-toggle-slider" />
              </label>
            </div>
          </Card>

          <Card icon={<Bell className="w-4 h-4 text-brand" aria-hidden="true" />} title="Notifications personnelles">
            <div className="space-y-4">
              <p className="text-xs text-foreground/70">
                Les notifications in-app restent toujours actives. Choisissez ici les canaux externes
                que vous souhaitez recevoir (les réglages globaux sont gérés par l’administrateur).
              </p>
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-sm font-medium text-foreground" id="label-pref-notif-email">Notifications par email</p>
                  <p className="text-xs text-foreground/70 mt-0.5" id="aide-pref-notif-email">
                    {utilisateurCourant?.notification_email || utilisateurCourant?.email || user?.email || 'Aucune adresse email enregistrée'}
                  </p>
                </div>
                <label className="form-toggle shrink-0">
                  <input
                    type="checkbox"
                    checked={emailNotifsActif}
                    disabled={!utilisateurCourant}
                    onChange={e => basculerPreferenceNotification({ notifications_email: e.target.checked })}
                    aria-labelledby="label-pref-notif-email"
                    aria-describedby="aide-pref-notif-email"
                  />
                  <span className="form-toggle-slider" />
                </label>
              </div>
              <div className="flex items-start justify-between gap-4 pt-3 border-t border-border">
                <div>
                  <p className="text-sm font-medium text-foreground" id="label-pref-notif-sms">Notifications par SMS</p>
                  <p className="text-xs text-foreground/70 mt-0.5" id="aide-pref-notif-sms">
                    {utilisateurCourant?.telephone
                      ? `Numéro enregistré : ${utilisateurCourant.telephone}`
                      : 'Aucun numéro de téléphone enregistré — demandez à un administrateur de l’ajouter.'}
                  </p>
                </div>
                <label className="form-toggle shrink-0">
                  <input
                    type="checkbox"
                    checked={smsNotifsActif}
                    disabled={!utilisateurCourant || !utilisateurCourant.telephone}
                    onChange={e => basculerPreferenceNotification({ notifications_sms: e.target.checked })}
                    aria-labelledby="label-pref-notif-sms"
                    aria-describedby="aide-pref-notif-sms"
                  />
                  <span className="form-toggle-slider" />
                </label>
              </div>
            </div>
          </Card>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={reinitialiserAffichage}
              className="btn btn-secondary btn-sm gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              Réinitialiser mes préférences
            </button>
            {statutPrefs !== 'idle' && (
              <p
                role="status"
                aria-live="polite"
                className={`flex items-center gap-1.5 text-xs ${statutPrefs === 'local' ? 'text-warning' : 'text-success'}`}
              >
                {statutPrefs === 'local'
                  ? <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                  : statutPrefs === 'serveur'
                    ? <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                    : null}
                {LIBELLE_STATUT[statutPrefs]}
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
