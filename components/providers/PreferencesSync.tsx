// components/providers/PreferencesSync.tsx
// Synchronise l'apparence d'organisation (app_settings) et les préférences
// d'affichage de l'utilisateur connecté (user_preferences) tout en conservant
// le cache localStorage déjà appliqué avant peinture par le script de thème.
// Best-effort : hors-ligne ou RLS indisponible = cache local conservé.

'use client'

import { useEffect, useRef } from 'react'
import { useAppStore } from '@/lib/store'
import { fetchAppSetting, fetchUserPreferences, enregistrerUserPreferences } from '@/lib/datastore/appSettings'
import { fetchUserModuleOverride } from '@/lib/datastore/userModules'
import {
  APPARENCE_SETTING_KEY,
  appliquerApparence,
  appliquerPreferencesAffichage,
  appliquerToutDepuisCache,
  ecrireApparenceCachee,
  ecrirePreferencesCachees,
  lirePreferencesCachees,
  normaliserApparence,
  normaliserPreferences,
  type OrganisationAppearance,
  type UserPreferences,
} from '@/lib/preferences'
import { MODULES_SETTING_KEY, setModulesDesactives, setModulesUtilisateurDesactives } from '@/lib/modulesSettings'
import { REGLES_METIER_SETTING_KEY, appliquerReglesMetier } from '@/lib/parametres/reglesMetier'
import { CARRIERE_INSPECTEUR_SETTING_KEY, appliquerCarriereInspecteur } from '@/lib/parametres/carriereInspecteur'
import { BRANDING_SETTING_KEY, appliquerBranding } from '@/lib/parametres/branding'
import { MESSAGE_TEMPLATES_SETTING_KEY, appliquerGabaritsMessages } from '@/lib/parametres/messageTemplates'
import { REFERENTIEL_SETTING_KEY, appliquerReferentiel } from '@/lib/parametres/referentiel'

export function PreferencesSync() {
  const userId = useAppStore(s => s.user?.id)
  const theme = useAppStore(s => s.theme)
  const setTheme = useAppStore(s => s.setTheme)
  const hydratePour = useRef<string | null>(null)

  // Filet de sécurité après hydratation : réapplique le cache (déjà posé par ThemeScript).
  useEffect(() => {
    appliquerToutDepuisCache()
  }, [])

  // Apparence de l'organisation : valeur partagée en base (lecture authentifiée).
  useEffect(() => {
    let actif = true
    fetchAppSetting<OrganisationAppearance>(APPARENCE_SETTING_KEY)
      .then((res) => {
        if (!actif || res.error || !res.data) return
        const apparence = normaliserApparence(res.data)
        ecrireApparenceCachee(apparence)
        appliquerApparence(apparence)
      })
      .catch(() => { /* hors-ligne : cache local conservé */ })
    // Modules optionnels désactivés (partagé entre postes).
    fetchAppSetting<unknown>(MODULES_SETTING_KEY)
      .then((res) => {
        if (!actif || res.error || !res.data) return
        setModulesDesactives(res.data)
      })
      .catch(() => { /* hors-ligne : cache local conservé */ })
    // Règles métier (charge, écarts & PAC, calibration, planification).
    fetchAppSetting<unknown>(REGLES_METIER_SETTING_KEY)
      .then((res) => {
        if (!actif || res.error || !res.data) return
        appliquerReglesMetier(res.data)
      })
      .catch(() => { /* hors-ligne : cache local conservé */ })
    // Référentiel du parcours de carrière des inspecteurs.
    fetchAppSetting<unknown>(CARRIERE_INSPECTEUR_SETTING_KEY)
      .then((res) => {
        if (!actif || res.error || !res.data) return
        appliquerCarriereInspecteur(res.data)
      })
      .catch(() => { /* hors-ligne : cache local conservé */ })
    // Identité des rapports PDF (marque avancée).
    fetchAppSetting<unknown>(BRANDING_SETTING_KEY)
      .then((res) => {
        if (!actif || res.error || !res.data) return
        appliquerBranding(res.data)
      })
      .catch(() => { /* hors-ligne : cache local conservé */ })
    // Gabarits de messages métier.
    fetchAppSetting<unknown>(MESSAGE_TEMPLATES_SETTING_KEY)
      .then((res) => {
        if (!actif || res.error || !res.data) return
        appliquerGabaritsMessages(res.data)
      })
      .catch(() => { /* hors-ligne : cache local conservé */ })
    // Référentiel aérodromes (régions).
    fetchAppSetting<unknown>(REFERENTIEL_SETTING_KEY)
      .then((res) => {
        if (!actif || res.error || !res.data) return
        appliquerReferentiel(res.data)
      })
      .catch(() => { /* hors-ligne : cache local conservé */ })
    return () => { actif = false }
  }, [userId])

  // Modules désactivés pour l'utilisateur connecté (restriction personnelle admin).
  useEffect(() => {
    let actif = true
    if (!userId) {
      setModulesUtilisateurDesactives([])
      return
    }
    fetchUserModuleOverride(userId)
      .then((res) => {
        if (!actif || res.error) return
        setModulesUtilisateurDesactives(res.data?.modules_desactives ?? [])
      })
      .catch(() => { /* hors-ligne : cache local conservé */ })
    return () => { actif = false }
  }, [userId])

  // Préférences d'affichage de l'utilisateur : serveur prioritaire, cache en secours.
  useEffect(() => {
    let actif = true
    hydratePour.current = null
    if (!userId) return
    fetchUserPreferences(userId)
      .then((res) => {
        if (!actif) return
        if (!res.error && res.data) {
          const prefs = normaliserPreferences(res.data)
          ecrirePreferencesCachees(prefs)
          appliquerPreferencesAffichage(prefs)
          if (prefs.theme !== theme) setTheme(prefs.theme)
        }
        hydratePour.current = userId
      })
      .catch(() => { if (actif) hydratePour.current = userId })
    return () => { actif = false }
    // Volontairement sans `theme` : on hydrate une seule fois par utilisateur.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, setTheme])

  // Persiste les changements de thème (y compris via le menu en-tête) après hydratation.
  useEffect(() => {
    if (!userId || hydratePour.current !== userId) return
    const prefs: UserPreferences = { ...lirePreferencesCachees(), theme }
    ecrirePreferencesCachees(prefs)
    enregistrerUserPreferences(userId, prefs).catch(() => { /* hors-ligne : cache local */ })
  }, [theme, userId])

  return null
}

export default PreferencesSync
