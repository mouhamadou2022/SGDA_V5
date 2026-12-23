// lib/__tests__/notificationsProviders.test.ts
import {
  adresseExpeditriceEmail,
  choisirFournisseurEmail,
  choisirFournisseurMobile,
  destinatairesEmailEffectifs,
  normaliserNumeroWhatsApp,
} from '../services/notificationProviders'

describe('fournisseurs email', () => {
  test('sélectionne Brevo ou Resend, avec EMAIL_PROVIDER prioritaire', () => {
    expect(choisirFournisseurEmail({})).toBeNull()
    expect(choisirFournisseurEmail({ BREVO_API_KEY: 'k' })).toBe('brevo')
    expect(choisirFournisseurEmail({ RESEND_API_KEY: 're' })).toBe('resend')
    expect(choisirFournisseurEmail({ BREVO_API_KEY: 'k', RESEND_API_KEY: 're' })).toBe('brevo')
    expect(choisirFournisseurEmail({ BREVO_API_KEY: 'k', RESEND_API_KEY: 're', EMAIL_PROVIDER: 'resend' })).toBe('resend')
    expect(choisirFournisseurEmail({ BREVO_API_KEY: 'k', EMAIL_PROVIDER: 'resend' })).toBe('brevo')
  })

  test('EMAIL_FROM prime, sinon domaine historique', () => {
    expect(adresseExpeditriceEmail({ EMAIL_FROM: 'mon@gmail.com' })).toBe('mon@gmail.com')
    expect(adresseExpeditriceEmail({ EMAIL_DOMAIN: 'exemple.sn' })).toBe('notifications@exemple.sn')
  })

  test('EMAIL_TEST_TO redirige tous les envois et les adresses invalides sont ignorées', () => {
    expect(destinatairesEmailEffectifs(['a@x.sn', 'invalide'], {})).toEqual(['a@x.sn'])
    expect(destinatairesEmailEffectifs(['a@x.sn', 'b@y.sn'], { EMAIL_TEST_TO: 'test@moi.sn' })).toEqual(['test@moi.sn'])
  })
})

describe('fournisseurs messages courts', () => {
  test('priorité Twilio > WhatsApp Cloud > CallMeBot > Telegram > Orange', () => {
    const complet = {
      TWILIO_ACCOUNT_SID: 'AC', TWILIO_AUTH_TOKEN: 'tok', TWILIO_PHONE_NUMBER: '+221',
      WHATSAPP_ACCESS_TOKEN: 'wa', WHATSAPP_PHONE_NUMBER_ID: 'id',
      CALLMEBOT_API_KEY: 'cb', CALLMEBOT_PHONE: '+22177',
      TELEGRAM_BOT_TOKEN: 'tg', TELEGRAM_CHAT_ID: '42',
      SMS_PROVIDER: 'orange',
    }
    expect(choisirFournisseurMobile(complet)).toBe('twilio')
    expect(choisirFournisseurMobile({ ...complet, TWILIO_ACCOUNT_SID: undefined })).toBe('whatsapp_cloud')
    expect(choisirFournisseurMobile({ ...complet, TWILIO_ACCOUNT_SID: undefined, WHATSAPP_ACCESS_TOKEN: undefined })).toBe('callmebot')
    expect(choisirFournisseurMobile({ ...complet, TWILIO_ACCOUNT_SID: undefined, WHATSAPP_ACCESS_TOKEN: undefined, CALLMEBOT_API_KEY: undefined })).toBe('telegram')
    expect(choisirFournisseurMobile({ SMS_PROVIDER: 'orange' })).toBe('orange')
    expect(choisirFournisseurMobile({})).toBeNull()
  })

  test('normalise un numéro WhatsApp (chiffres uniquement)', () => {
    expect(normaliserNumeroWhatsApp('+221 77 000 00 00')).toBe('221770000000')
  })
})
