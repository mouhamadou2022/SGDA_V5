import { NextResponse } from 'next/server'
import { requireAuth } from '@/lib/api/serverAuth'
import { lireParametreServeur } from '@/lib/services/serverAppSettings'
import { normaliserParametresNotifications, NOTIFICATION_SETTINGS_KEY } from '@/lib/preferences'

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

    if (process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN) {
      const twilioModule = await import('twilio').catch(() => null) as { default: any } | null
      if (twilioModule) {
        const client = twilioModule.default(
          process.env.TWILIO_ACCOUNT_SID,
          process.env.TWILIO_AUTH_TOKEN
        )
        const result = await client.messages.create({
          body: message,
          from: process.env.TWILIO_PHONE_NUMBER,
          to,
        })
        return NextResponse.json({ data: result })
      }
      return NextResponse.json({ error: 'SMS service unavailable' }, { status: 503 })
    }

    if (process.env.SMS_PROVIDER === 'orange') {
      // Orange SMS API — à implémenter selon documentation partenaire
      console.log('[SMS] Orange provider sélectionné, envoi à', to)
      return NextResponse.json({ success: true, provider: 'orange' })
    }

    console.log('[SMS] Aucun fournisseur configuré. Simulation d\'envoi à', to)
    console.log('[SMS] Message:', message)
    return NextResponse.json({ success: true, simulated: true })
  } catch (error: any) {
    console.error('[SMS] Erreur:', error)
    return NextResponse.json({ error: error.message || 'Erreur serveur' }, { status: 500 })
  }
}
