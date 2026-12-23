// lib/services/emailSender.ts
// Envoi d'email serveur centralisé (Brevo / Resend) avec :
//   - résolution des modèles historiques { template, data } ;
//   - personnalisation IA AERORISQ (best-effort, optionnelle) ;
//   - enveloppe visuelle signée SGDA + AERORISQ ;
//   - pièces jointes PDF/base64.
// Utilisé par /api/notifications/email et /api/auth/recovery.

import type { SupabaseClient } from '@supabase/supabase-js'
import { lireParametreServeur } from '@/lib/services/serverAppSettings'
import { normaliserParametresNotifications, NOTIFICATION_SETTINGS_KEY } from '@/lib/preferences'
import {
  adresseExpeditriceEmail,
  choisirFournisseurEmail,
  destinatairesEmailEffectifs,
} from '@/lib/services/notificationProviders'
import {
  construireEmailHtml,
  construireEmailTexte,
  construireSalutationEmail,
  extraireCorpsEmail,
  nettoyerMessageEmail,
  resoudreMessageModele,
} from '@/lib/services/emailTemplate'
import { personnaliserMessageEmail } from '@/lib/services/emailPersonalization'

export interface PieceJointeEmail {
  filename: string
  content: string
}

export interface EnvoyerEmailParams {
  to?: unknown
  subject?: unknown
  message?: unknown
  link?: unknown
  attachments?: unknown
  template?: unknown
  data?: unknown
  context?: unknown
  /** Renseignés si connu (évite une requête de profilage) */
  destinatairePrenom?: string | null
  destinataireRole?: string | null
  /** Désactive la réécriture IA (ex. lien de récupération / code) */
  skipAi?: boolean
}

export interface EnvoyerEmailOptions {
  admin?: SupabaseClient
  userId?: string | null
  userRole?: string | null
  aerodromeId?: string | null
  signal?: AbortSignal
}

export interface EnvoyerEmailResult {
  status: number
  body: Record<string, unknown>
}

function normaliserPiecesJointes(raw: unknown): PieceJointeEmail[] {
  if (!Array.isArray(raw)) return []
  return raw
    .map((a) => {
      const item = (a || {}) as { filename?: unknown; content?: unknown }
      const filename = typeof item.filename === 'string' && item.filename.trim() ? item.filename.trim() : 'document.pdf'
      const contentBrut = typeof item.content === 'string' ? item.content.trim() : ''
      const content = contentBrut.includes(',') && contentBrut.startsWith('data:')
        ? contentBrut.slice(contentBrut.indexOf(',') + 1)
        : contentBrut
      return { filename, content }
    })
    .filter((a) => a.content.length > 0)
}

function lienEmailSur(valeur: unknown): string | null {
  if (typeof valeur !== 'string') return null
  const v = valeur.trim()
  if (!v || !(/^https?:\/\//i.test(v) || v.startsWith('/'))) return null
  const base = (process.env.NEXT_PUBLIC_SITE_URL || process.env.NEXT_PUBLIC_APP_URL || 'https://sgda-v5.vercel.app').replace(/\/+$/, '')
  return v.startsWith('/') ? `${base}${v}` : v
}

async function chargerProfilDestinataire(
  admin: SupabaseClient | undefined,
  email: string,
): Promise<{ prenom?: string; nom?: string; role?: string } | null> {
  if (!admin) return null
  try {
    const { data } = await admin
      .from('utilisateurs')
      .select('prenom, nom, role')
      .eq('email', email)
      .maybeSingle()
    if (data) return data as { prenom?: string; nom?: string; role?: string }
    const { data: parNotif } = await admin
      .from('utilisateurs')
      .select('prenom, nom, role')
      .eq('notification_email', email)
      .maybeSingle()
    return (parNotif as { prenom?: string; nom?: string; role?: string } | null) || null
  } catch {
    return null
  }
}

export async function executerEnvoiEmail(
  params: EnvoyerEmailParams,
  options: EnvoyerEmailOptions = {},
): Promise<EnvoyerEmailResult> {
  try {
    const to = params.to
    const subject = typeof params.subject === 'string' ? params.subject : ''
    const message = params.message
    const link = params.link
    const attachments = params.attachments
    const template = params.template
    const data = params.data
    const context = params.context

    const reglages = normaliserParametresNotifications(
      await lireParametreServeur(NOTIFICATION_SETTINGS_KEY),
    )
    if (!reglages.emailActif) {
      return { status: 200, body: { success: false, disabled: true, reason: 'Envoi des emails désactivé par l’administrateur' } }
    }

    const fournisseur = choisirFournisseurEmail()
    if (!fournisseur) {
      return {
        status: 200,
        body: {
          success: false,
          reason: 'Email non configuré. En test : RESEND_API_KEY + EMAIL_FROM=onboarding@resend.dev + EMAIL_TEST_TO=ton@email, ou BREVO_API_KEY + EMAIL_FROM=ton@email vérifié dans Brevo.',
        },
      }
    }

    const destinataires = destinatairesEmailEffectifs(to)
    if (destinataires.length === 0) {
      return { status: 400, body: { success: false, error: 'Aucun destinataire email valide' } }
    }

    const prefixe = reglages.prefixeSujet.trim()
    const sujetBase = subject.trim() || 'Notification SGDA'
    const sujetFinal = prefixe && !sujetBase.startsWith(prefixe) ? `${prefixe} - ${sujetBase}` : sujetBase

    const dataObj = data && typeof data === 'object' && !Array.isArray(data)
      ? data as Record<string, unknown>
      : {}
    const messageModele = resoudreMessageModele(
      typeof template === 'string' ? template : undefined,
      dataObj,
    )
    const messageBase = nettoyerMessageEmail(
      messageModele
      ?? message
      ?? (typeof dataObj.message === 'string' ? dataObj.message : '')
      ?? '',
    ) || `Vous avez une nouvelle notification concernant : ${sujetBase}.`

    const profil = params.destinatairePrenom !== undefined
      ? { prenom: params.destinatairePrenom || undefined, role: params.destinataireRole || undefined }
      : await chargerProfilDestinataire(options.admin, destinataires[0])
    const corpsBase = extraireCorpsEmail(messageBase) || messageBase
    const salutation = construireSalutationEmail(profil?.prenom)

    const personnalise = params.skipAi
      ? { texte: corpsBase, source: 'deterministe' as const }
      : await personnaliserMessageEmail(
          {
            sujet: sujetBase,
            message: corpsBase,
            prenom: profil?.prenom,
            role: profil?.role,
            contexte: {
              ...(typeof template === 'string' ? { modele: template } : {}),
              ...dataObj,
              ...(context && typeof context === 'object' && !Array.isArray(context)
                ? context as Record<string, unknown>
                : {}),
            },
          },
          {
            userId: options.userId ?? null,
            userRole: options.userRole ?? null,
            aerodromeId: options.aerodromeId ?? null,
            signal: options.signal,
          },
        )

    const corpsFinal = personnalise.texte || corpsBase
    const lienSur = lienEmailSur(link) || lienEmailSur(dataObj.lien)
    const signature = reglages.signature.trim() || null

    const html = construireEmailHtml({
      sujet: sujetFinal,
      salutation,
      corps: corpsFinal,
      lien: lienSur,
      signaturePersonnalisee: signature,
      nomExpediteur: reglages.nomExpediteur,
      horodatage: new Date().toLocaleString('fr-FR'),
    })
    const text = construireEmailTexte({
      salutation,
      corps: corpsFinal,
      lien: lienSur,
      signaturePersonnalisee: signature,
    })

    const nomExpediteur = reglages.nomExpediteur.replace(/[<>\r\n]/g, '').trim() || 'SGDA ANACIM'
    const emailExpediteur = adresseExpeditriceEmail()
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(emailExpediteur)) {
      return { status: 400, body: { success: false, error: 'Adresse expéditrice invalide (vérifiez EMAIL_FROM / EMAIL_DOMAIN)' } }
    }
    const piecesJointes = normaliserPiecesJointes(attachments)

    console.log(`[Email] Envoi via ${fournisseur} à`, destinataires, '| Sujet:', sujetFinal, '| IA:', personnalise.source)

    if (fournisseur === 'brevo') {
      const payload: Record<string, unknown> = {
        sender: { name: nomExpediteur, email: emailExpediteur },
        to: destinataires.map((email) => ({ email })),
        subject: sujetFinal,
        htmlContent: html,
        textContent: text,
      }
      if (piecesJointes.length > 0) {
        payload.attachment = piecesJointes.map((a) => ({ name: a.filename, content: a.content }))
      }
      const res = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          'api-key': process.env.BREVO_API_KEY || '',
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(payload),
      })
      const bodyRep = await res.json().catch(() => ({})) as Record<string, unknown>
      if (!res.ok) {
        const messageBrut = typeof bodyRep.message === 'string' ? bodyRep.message : `Erreur Brevo (${res.status})`
        const codeBrut = typeof bodyRep.code === 'string' ? bodyRep.code : ''
        const aide = /not authorized|permission_denied|transactional\.email/i.test(`${messageBrut} ${codeBrut}`)
          ? ' Dans Brevo > SMTP & API > Clés API, autorisez « Emails transactionnels » (Tous) sur cette clé, ou régénérez la clé.'
          : /sender|from/i.test(messageBrut)
            ? ' Vérifiez que EMAIL_FROM correspond à une adresse expéditrice validée dans Brevo (Expéditeurs, domaine, IP).'
            : ''
        console.error('[Email] Erreur Brevo:', bodyRep)
        return { status: 400, body: { success: false, provider: 'brevo', error: messageBrut + aide, detail: bodyRep } }
      }
      return {
        status: 200,
        body: {
          success: true,
          provider: 'brevo',
          personalized: personnalise.source === 'ia',
          data: bodyRep,
        },
      }
    }

    let ResendClient: { new(apiKey: string): { emails: { send: (payload: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }> } } } | undefined
    try { ResendClient = (await import('resend')).Resend as never } catch { /* not found */ }
    if (!ResendClient) {
      return { status: 503, body: { error: 'Service email indisponible' } }
    }
    const resend = new ResendClient(process.env.RESEND_API_KEY || '')
    const { data: dataResend, error } = await resend.emails.send({
      from: `${nomExpediteur} <${emailExpediteur}>`,
      to: destinataires,
      subject: sujetFinal,
      html,
      text,
      ...(piecesJointes.length > 0
        ? { attachments: piecesJointes.map((a) => ({ filename: a.filename, content: a.content })) }
        : {}),
    })

    if (error) {
      console.error('[Email] Erreur Resend:', error)
      const detail = error as { message?: string; name?: string; statusCode?: number }
      const messageErreur = typeof error === 'string'
        ? error
        : detail?.message || detail?.name || 'Erreur inconnue du service email'
      const aide = messageErreur.match(/only send testing emails|restricted to only send emails/i)
        ? ' La clé Resend est en mode test (sandbox) : elle ne peut envoyer qu\'à votre propre adresse. Utilisez EMAIL_FROM=onboarding@resend.dev et EMAIL_TEST_TO=votre@email, ou passez à Brevo (gratuit, adresse vérifiée) / un domaine Resend.'
        : messageErreur.match(/verify a domain/i)
          ? ' Le domaine de l\'expéditeur n\'est pas vérifié sur Resend. Renseignez EMAIL_FROM avec une adresse vérifiée, ou utilisez Brevo.'
          : ''
      return { status: 400, body: { success: false, provider: 'resend', error: messageErreur + aide, detail: error } }
    }
    console.log('[Email] Succès — ID:', (dataResend as { id?: string } | null)?.id)
    return {
      status: 200,
      body: {
        success: true,
        provider: 'resend',
        personalized: personnalise.source === 'ia',
        data: dataResend,
      },
    }
  } catch (error) {
    return {
      status: 500,
      body: { error: error instanceof Error ? error.message : String(error) },
    }
  }
}
