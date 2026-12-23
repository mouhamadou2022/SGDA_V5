// lib/services/notificationProviders.ts
// Sélection pure des fournisseurs de notifications externes.
// Permet de tester facilement sans domaine : Resend sandbox, Brevo (email
// vérifié), WhatsApp Cloud API / CallMeBot, Telegram, Twilio.

export type FournisseurEmail = 'brevo' | 'resend'

export type FournisseurMobile =
  | 'twilio'
  | 'whatsapp_cloud'
  | 'callmebot'
  | 'telegram'
  | 'orange'
  | null

type EnvLike = Record<string, string | undefined>

/** Choisit le fournisseur email disponible. `EMAIL_PROVIDER` force le choix. */
export function choisirFournisseurEmail(env: EnvLike = process.env): FournisseurEmail | null {
  const force = (env.EMAIL_PROVIDER || '').trim().toLowerCase()
  if (force === 'brevo' && env.BREVO_API_KEY) return 'brevo'
  if (force === 'resend' && env.RESEND_API_KEY) return 'resend'
  if (env.BREVO_API_KEY) return 'brevo'
  if (env.RESEND_API_KEY) return 'resend'
  return null
}

/**
 * Adresse expéditrice : `EMAIL_FROM` prime (ex. Gmail vérifié dans Brevo ou
 * onboarding@resend.dev en mode test Resend), sinon repli historique Resend.
 */
export function adresseExpeditriceEmail(env: EnvLike = process.env): string {
  const explicite = (env.EMAIL_FROM || env.EMAIL_SENDER_EMAIL || '').trim()
  if (explicite) return explicite
  const domaine = (env.EMAIL_DOMAIN || env.NEXT_PUBLIC_EMAIL_DOMAIN || 'anacim.sn').trim()
  return `notifications@${domaine}`
}

/** Choisit le transport pour les messages courts (SMS / WhatsApp / Telegram). */
export function choisirFournisseurMobile(env: EnvLike = process.env): FournisseurMobile {
  if (env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN && env.TWILIO_PHONE_NUMBER) return 'twilio'
  if (env.WHATSAPP_ACCESS_TOKEN && env.WHATSAPP_PHONE_NUMBER_ID) return 'whatsapp_cloud'
  if (env.CALLMEBOT_API_KEY && (env.CALLMEBOT_PHONE || env.WHATSAPP_TEST_TO)) return 'callmebot'
  if (env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID) return 'telegram'
  if ((env.SMS_PROVIDER || '').trim().toLowerCase() === 'orange') return 'orange'
  return null
}

/** Destinataires effectifs : `EMAIL_TEST_TO` redirige tout vers une adresse de test. */
export function destinatairesEmailEffectifs(to: unknown, env: EnvLike = process.env): string[] {
  const testTo = (env.EMAIL_TEST_TO || '').trim()
  if (testTo) return [testTo]
  const brut = Array.isArray(to) ? to : [to]
  return brut
    .map((v) => String(v || '').trim())
    .filter((v) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v))
}

/** Normalise un numéro pour WhatsApp Cloud (chiffres uniquement, sans +). */
export function normaliserNumeroWhatsApp(to: unknown): string {
  return String(to || '').replace(/[^\d]/g, '')
}
