// lib/preferences.ts — Apparence de l'organisation & préférences d'affichage.
// Deux niveaux distincts :
//   - OrganisationAppearance : réglage global (admin), synchronisé via app_settings.
//   - UserPreferences        : préférences par utilisateur, synchronisées via user_preferences.
// Le localStorage sert de cache d'affichage immédiat (évite tout flash au chargement)
// et de secours hors-ligne. Les valeurs CSS correspondantes vivent dans
// app/styles/design-system.css (sélecteurs html[data-*]).

export type AccentId = 'ambre' | 'indigo' | 'violet' | 'ardoise' | 'bleu-aviation' | 'or'
export type AppFontId = 'default' | 'sora' | 'system'
export type TextSizeId = 'compact' | 'normal' | 'large'
export type DensityId = 'confortable' | 'compacte'
export type ThemePref = 'light' | 'dark' | 'system'

export interface OrganisationAppearance {
  accent: AccentId
  font: AppFontId
}

export interface UserPreferences {
  theme: ThemePref
  textSize: TextSizeId
  density: DensityId
  reducedMotion: boolean
}

export const APPARENCE_STORAGE_KEY = 'sgda-appearance'
export const USER_PREFERENCES_STORAGE_KEY = 'sgda-user-preferences'
export const THEME_STORAGE_KEY = 'sgda-theme'
export const APPARENCE_SETTING_KEY = 'appearance'

// Notifications : réglages globaux lus côté serveur par les routes d'envoi.
// Valeurs par défaut = comportement historique inchangé (aucun préfixe/signature).
export interface NotificationSettings {
  emailActif: boolean
  smsActif: boolean
  prefixeSujet: string
  signature: string
  nomExpediteur: string
}

export const NOTIFICATION_SETTINGS_KEY = 'notifications'
export const NOTIFICATIONS_STORAGE_KEY = 'sgda-notifications-settings'

export const DEFAULT_NOTIFICATION_SETTINGS: NotificationSettings = {
  emailActif: true,
  smsActif: true,
  prefixeSujet: '',
  signature: '',
  nomExpediteur: 'SGDA ANACIM',
}

export function normaliserParametresNotifications(raw: unknown): NotificationSettings {
  const r = asRecord(raw)
  return {
    emailActif: typeof r.emailActif === 'boolean' ? r.emailActif : DEFAULT_NOTIFICATION_SETTINGS.emailActif,
    smsActif: typeof r.smsActif === 'boolean' ? r.smsActif : DEFAULT_NOTIFICATION_SETTINGS.smsActif,
    prefixeSujet: typeof r.prefixeSujet === 'string' ? r.prefixeSujet.slice(0, 60) : '',
    signature: typeof r.signature === 'string' ? r.signature.slice(0, 400) : '',
    nomExpediteur: typeof r.nomExpediteur === 'string'
      ? (r.nomExpediteur.trim().slice(0, 80) || DEFAULT_NOTIFICATION_SETTINGS.nomExpediteur)
      : DEFAULT_NOTIFICATION_SETTINGS.nomExpediteur,
  }
}

export function lireParametresNotificationsCache(): NotificationSettings {
  if (typeof window === 'undefined') return { ...DEFAULT_NOTIFICATION_SETTINGS }
  try {
    return normaliserParametresNotifications(window.localStorage.getItem(NOTIFICATIONS_STORAGE_KEY))
  } catch { return { ...DEFAULT_NOTIFICATION_SETTINGS } }
}

export function ecrireParametresNotificationsCache(settings: NotificationSettings): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(NOTIFICATIONS_STORAGE_KEY, JSON.stringify(normaliserParametresNotifications(settings)))
  } catch { /* stockage indisponible */ }
}

export const DEFAULT_ORGANISATION_APPEARANCE: OrganisationAppearance = {
  accent: 'ambre',
  font: 'default',
}

export const DEFAULT_USER_PREFERENCES: UserPreferences = {
  theme: 'system',
  textSize: 'normal',
  density: 'confortable',
  reducedMotion: false,
}

export const ACCENT_PRESETS: readonly {
  id: AccentId
  label: string
  description: string
  swatch: string
  swatchDark: string
}[] = [
  { id: 'ambre', label: 'Ambre ANACIM', description: 'Signature institutionnelle (par défaut).', swatch: '#965f10', swatchDark: '#f2a33c' },
  { id: 'indigo', label: 'Indigo', description: 'Accent sobre et technique, distinct des couleurs d’état.', swatch: '#4338ca', swatchDark: '#93a4ff' },
  { id: 'violet', label: 'Violet', description: 'Accent contemporain, lisible en clair et en sombre.', swatch: '#7e22ce', swatchDark: '#c084fc' },
  { id: 'ardoise', label: 'Ardoise', description: 'Neutre élégant, pour un rendu plus discret.', swatch: '#334155', swatchDark: '#cbd5e1' },
  { id: 'bleu-aviation', label: 'Bleu aviation', description: 'Bleu institutionnel aéronautique (#003B71).', swatch: '#003B71', swatchDark: '#7cc0ff' },
  { id: 'or', label: 'Or', description: 'Or cérémoniel (#D4AF37), contraste renforcé sur le texte en thème clair.', swatch: '#D4AF37', swatchDark: '#E9C95C' },
]

export const FONT_PRESETS: readonly {
  id: AppFontId
  label: string
  description: string
  sample: string
}[] = [
  { id: 'default', label: 'Inter + Sora', description: 'Interface Inter, titres Sora, chiffres JetBrains Mono (par défaut).', sample: 'Inter' },
  { id: 'sora', label: 'Sora', description: 'Typographie géométrique unique pour l’interface et les titres.', sample: 'Sora' },
  { id: 'system', label: 'Police du système', description: 'Utilise la police native de l’appareil (aucun chargement).', sample: 'Aa' },
]

export const TEXT_SIZE_PRESETS: readonly { id: TextSizeId; label: string; description: string }[] = [
  { id: 'compact', label: 'Petite', description: 'Plus de contenu à l’écran.', },
  { id: 'normal', label: 'Normale', description: 'Taille recommandée (par défaut).', },
  { id: 'large', label: 'Grande', description: 'Confort de lecture accru.', },
]

export const DENSITY_PRESETS: readonly { id: DensityId; label: string; description: string }[] = [
  { id: 'confortable', label: 'Confortable', description: 'Lignes de tableau aérées (par défaut).', },
  { id: 'compacte', label: 'Compacte', description: 'Lignes de tableau resserrées.', },
]

const ACCENT_IDS: AccentId[] = ['ambre', 'indigo', 'violet', 'ardoise', 'bleu-aviation', 'or']
const FONT_IDS: AppFontId[] = ['default', 'sora', 'system']
const TEXT_SIZE_IDS: TextSizeId[] = ['compact', 'normal', 'large']
const DENSITY_IDS: DensityId[] = ['confortable', 'compacte']
const THEME_IDS: ThemePref[] = ['light', 'dark', 'system']

function pick<T extends string>(value: unknown, allowed: T[], fallback: T): T {
  return typeof value === 'string' && (allowed as string[]).includes(value) ? (value as T) : fallback
}

function asRecord(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw as Record<string, unknown>
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Record<string, unknown>
    } catch { /* valeur illisible : valeurs par défaut */ }
  }
  return {}
}

export function normaliserApparence(raw: unknown): OrganisationAppearance {
  const r = asRecord(raw)
  return {
    accent: pick(r.accent, ACCENT_IDS, DEFAULT_ORGANISATION_APPEARANCE.accent),
    font: pick(r.font, FONT_IDS, DEFAULT_ORGANISATION_APPEARANCE.font),
  }
}

export function normaliserPreferences(raw: unknown): UserPreferences {
  const r = asRecord(raw)
  return {
    theme: pick(r.theme, THEME_IDS, DEFAULT_USER_PREFERENCES.theme),
    textSize: pick(r.textSize, TEXT_SIZE_IDS, DEFAULT_USER_PREFERENCES.textSize),
    density: pick(r.density, DENSITY_IDS, DEFAULT_USER_PREFERENCES.density),
    reducedMotion: typeof r.reducedMotion === 'boolean' ? r.reducedMotion : DEFAULT_USER_PREFERENCES.reducedMotion,
  }
}

export function lireApparenceCachee(): OrganisationAppearance {
  if (typeof window === 'undefined') return { ...DEFAULT_ORGANISATION_APPEARANCE }
  try {
    return normaliserApparence(window.localStorage.getItem(APPARENCE_STORAGE_KEY))
  } catch {
    return { ...DEFAULT_ORGANISATION_APPEARANCE }
  }
}

export function ecrireApparenceCachee(apparence: OrganisationAppearance): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(APPARENCE_STORAGE_KEY, JSON.stringify(normaliserApparence(apparence)))
  } catch { /* stockage indisponible : l'apparence reste appliquée pour la session */ }
}

export function lirePreferencesCachees(): UserPreferences {
  if (typeof window === 'undefined') return { ...DEFAULT_USER_PREFERENCES }
  try {
    const saved = normaliserPreferences(window.localStorage.getItem(USER_PREFERENCES_STORAGE_KEY))
    // Compatibilité : le thème hist. est stocké dans sgda-theme.
    const legacyTheme = window.localStorage.getItem(THEME_STORAGE_KEY)
    if (legacyTheme && !window.localStorage.getItem(USER_PREFERENCES_STORAGE_KEY)) {
      saved.theme = pick(legacyTheme, THEME_IDS, saved.theme)
    }
    return saved
  } catch {
    return { ...DEFAULT_USER_PREFERENCES }
  }
}

export function ecrirePreferencesCachees(prefs: UserPreferences): void {
  if (typeof window === 'undefined') return
  try {
    const normalisees = normaliserPreferences(prefs)
    window.localStorage.setItem(USER_PREFERENCES_STORAGE_KEY, JSON.stringify(normalisees))
    window.localStorage.setItem(THEME_STORAGE_KEY, normalisees.theme)
  } catch { /* stockage indisponible : préférences appliquées pour la session */ }
}

export function appliquerApparence(apparence: OrganisationAppearance): void {
  if (typeof document === 'undefined') return
  const a = normaliserApparence(apparence)
  const root = document.documentElement
  root.dataset.accent = a.accent
  root.dataset.appFont = a.font
}

export function appliquerPreferencesAffichage(prefs: UserPreferences): void {
  if (typeof document === 'undefined') return
  const p = normaliserPreferences(prefs)
  const root = document.documentElement
  root.dataset.textSize = p.textSize
  root.dataset.density = p.density
  root.dataset.reducedMotion = p.reducedMotion ? 'true' : 'false'
}

export function appliquerToutDepuisCache(): void {
  appliquerApparence(lireApparenceCachee())
  appliquerPreferencesAffichage(lirePreferencesCachees())
}
