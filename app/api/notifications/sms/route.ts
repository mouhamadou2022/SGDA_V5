import { NextResponse } from 'next/server'
import { requireAuth } from '@/lib/api/serverAuth'
import { lireParametreServeur } from '@/lib/services/serverAppSettings'
import { normaliserParametresNotifications, NOTIFICATION_SETTINGS_KEY } from '@/lib/preferences'
import { choisirFournisseurMobile, normaliserNumeroWhatsApp } from '@/lib/services/notificationProviders'

export async function POST(request: Request) {
  try {
    const auth = await requireAuth(request)
    if (!auth.ok) return auth.response
    const { to, message } = await request.json()
    if (!to || !message) {
      return NextResponse.json({ error: 'Destinataire et message requis' }, { status: 400 })
    }

    const reglages = normaliserParametresNotifications(
      await lireParametreServeur(NOTIFICATION_SETTINGS_KEY),
    )
    if (!reglages.smsActif) {
      return NextResponse.json({ success: false, disabled: true, reason: 'Envoi des SMS désactivé par l’administrateur' })
    }

    const fournisseur = choisirFournisseurMobile()
    const messageBrut = String(message).slice(0, 1000)
    const messageCourt = `SGDA: ${messageBrut}`

    if (fournisseur === 'twilio') {
      const twilioModule = await import('twilio').catch(() => null) as { default: any } | null
      if (!twilioModule) {
        return NextResponse.json({ error: 'Service Twilio indisponible' }, { status: 503 })
      }
      const client = twilioModule.default(
        process.env.TWILIO_ACCOUNT_SID,
        process.env.TWILIO_AUTH_TOKEN,
      )
      const destinataire = process.env.SMS_TEST_TO?.trim() || String(to)
      const result = await client.messages.create({
        body: messageCourt,
        from: process.env.TWILIO_PHONE_NUMBER,
        to: destinataire,
      })
      return NextResponse.json({ success: true, provider: 'twilio', data: result })
    }

    if (fournisseur === 'whatsapp_cloud') {
      // WhatsApp Cloud API (Meta) : gratuit en sandbox de test avec des numéros
      // autorisés. Hors fenêtre de 24 h, configurer un template approuvé via
      // WHATSAPP_TEMPLATE_NAME (ex. hello_world) et WHATSAPP_TEMPLATE_LANG.
      const version = process.env.WHATSAPP_API_VERSION?.trim() || 'v23.0'
      const destinataire = normaliserNumeroWhatsApp(process.env.WHATSAPP_TEST_TO || to)
      const templateName = process.env.WHATSAPP_TEMPLATE_NAME?.trim()
      const payload: Record<string, unknown> = {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: destinataire,
      }
      if (templateName) {
        payload.type = 'template'
        payload.template = {
          name: templateName,
          language: { code: process.env.WHATSAPP_TEMPLATE_LANG?.trim() || 'en_US' },
          ...(process.env.WHATSAPP_TEMPLATE_PARAM === 'true'
            ? { components: [{ type: 'body', parameters: [{ type: 'text', text: messageBrut }] }] }
            : {}),
        }
      } else {
        payload.type = 'text'
        payload.text = { preview_url: false, body: messageCourt }
      }
      const res = await fetch(`https://graph.facebook.com/${version}/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${process.env.WHATSAPP_ACCESS_TOKEN}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      })
      const body = await res.json().catch(() => ({})) as Record<string, unknown>
      if (!res.ok) {
        const err = (body as { error?: { message?: string; code?: number } }).error
        const messageErreur = err?.message || `Erreur WhatsApp (${res.status})`
        const fenetre = /24|window|re-engagement|template|131047/i.test(messageErreur)
          ? ' Fenêtre de 24 h fermée : en test, envoie d’abord un message WhatsApp au numéro de test pour l’ouvrir, ou configure WHATSAPP_TEMPLATE_NAME (ex. hello_world).'
          : ''
        return NextResponse.json(
          { success: false, provider: 'whatsapp_cloud', error: messageErreur + fenetre, detail: body },
          { status: 400 },
        )
      }
      return NextResponse.json({ success: true, provider: 'whatsapp_cloud', version, data: body })
    }

    if (fournisseur === 'callmebot') {
      // CallMeBot : WhatsApp gratuit pour un usage personnel/test. Le numéro
      // destinataire et la clé API sont liés (CALLMEBOT_PHONE + CALLMEBOT_API_KEY).
      const phone = (process.env.CALLMEBOT_PHONE || process.env.WHATSAPP_TEST_TO || String(to)).trim()
      const url = new URL('https://api.callmebot.com/whatsapp.php')
      url.searchParams.set('phone', phone)
      url.searchParams.set('text', messageCourt)
      url.searchParams.set('apikey', process.env.CALLMEBOT_API_KEY || '')
      const res = await fetch(url.toString(), { method: 'GET' })
      const body = await res.text().catch(() => '')
      if (!res.ok) {
        return NextResponse.json(
          { success: false, provider: 'callmebot', error: body.slice(0, 200) || `Erreur CallMeBot (${res.status})` },
          { status: 400 },
        )
      }
      return NextResponse.json({ success: true, provider: 'callmebot', data: { response: body.slice(0, 200) } })
    }

    if (fournisseur === 'telegram') {
      // Telegram Bot API : 100 % gratuit, idéal pour les alertes internes de test.
      const res = await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: process.env.TELEGRAM_CHAT_ID,
          text: messageCourt,
          disable_web_page_preview: true,
        }),
      })
      const body = await res.json().catch(() => ({})) as Record<string, unknown>
      if (!res.ok) {
        return NextResponse.json(
          { success: false, provider: 'telegram', error: (body as { description?: string }).description || `Erreur Telegram (${res.status})`, detail: body },
          { status: 400 },
        )
      }
      return NextResponse.json({ success: true, provider: 'telegram', data: body })
    }

    if (fournisseur === 'orange') {
      // Orange SMS API — à implémenter selon documentation partenaire
      console.log('[SMS] Orange provider sélectionné, envoi à', to)
      return NextResponse.json({ success: true, provider: 'orange' })
    }

    console.log('[SMS] Aucun fournisseur configuré. Simulation d\'envoi à', to)
    console.log('[SMS] Message:', messageCourt)
    return NextResponse.json({
      success: true,
      simulated: true,
      reason: 'Aucun fournisseur configuré (Twilio, WhatsApp Cloud, CallMeBot ou Telegram) — message simulé.',
    })
  } catch (error: any) {
    console.error('[SMS] Erreur:', error)
    return NextResponse.json({ error: error.message || 'Erreur serveur' }, { status: 500 })
  }
}
