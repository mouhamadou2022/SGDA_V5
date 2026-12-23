// app/api/auth/recovery/route.ts
// Récupération de compte sans authentification :
//   - type 'password'   : lien de réinitialisation (token Supabase recovery)
//     envoyé par notre service email (Brevo/Resend + signature SGDA/AERORISQ).
//   - type 'identifier' : envoi de l'identifiant de connexion par email.
// Réponse volontairement générique pour ne pas révéler l'existence d'un compte.

import { NextResponse } from 'next/server'
import { getAdminClient } from '@/lib/api/serverAuth'
import { executerEnvoiEmail } from '@/lib/services/emailSender'

export const dynamic = 'force-dynamic'

const RATE_LIMIT = new Map<string, { count: number; resetAt: number }>()
const FENETRE_MS = 15 * 60 * 1000
const MAX_REQUETES = 5

function siteUrl(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL || process.env.NEXT_PUBLIC_APP_URL || 'https://sgda-v5.vercel.app').replace(/\/+$/, '')
}

function identifiantDeConnexion(compte: {
  email?: string | null
  identifiant?: string | null
}): string {
  // L'écran de connexion accepte l'email comme identifiant.
  return (compte.email || compte.identifiant || '').trim()
}

function verifierRateLimit(cle: string): boolean {
  const maintenant = Date.now()
  const entree = RATE_LIMIT.get(cle)
  if (!entree || entree.resetAt <= maintenant) {
    RATE_LIMIT.set(cle, { count: 1, resetAt: maintenant + FENETRE_MS })
    return true
  }
  if (entree.count >= MAX_REQUETES) return false
  entree.count++
  return true
}

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({})) as { type?: unknown; email?: unknown }
    const type = body.type === 'identifier' ? 'identifier' : body.type === 'password' ? 'password' : null
    const emailSaisi = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
    if (!type || !emailSaisi || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(emailSaisi)) {
      return NextResponse.json({ error: 'Type et adresse email valides requis' }, { status: 400 })
    }

    const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'local'
    if (!verifierRateLimit(`${ip}|${emailSaisi}`)) {
      return NextResponse.json({ error: 'Trop de demandes. Réessayez dans quelques minutes.' }, { status: 429 })
    }

    const admin = getAdminClient()
    if (!admin) {
      return NextResponse.json({ error: 'Configuration serveur manquante' }, { status: 500 })
    }

    interface CompteRecovery {
      id: string
      email: string | null
      notification_email?: string | null
      prenom?: string | null
      nom?: string | null
      role?: string | null
      identifiant?: string | null
      statut?: string | null
    }
    let compte: CompteRecovery | null = null

    const { data: parEmail } = await admin
      .from('utilisateurs')
      .select('id, email, notification_email, prenom, nom, role, identifiant, statut')
      .eq('email', emailSaisi)
      .maybeSingle()
    if (parEmail) compte = parEmail as CompteRecovery

    if (!compte) {
      const { data: parNotif } = await admin
        .from('utilisateurs')
        .select('id, email, notification_email, prenom, nom, role, identifiant, statut')
        .eq('notification_email', emailSaisi)
        .maybeSingle()
      if (parNotif) compte = parNotif as CompteRecovery
    }

    // Réponse générique (anti-énumération) si aucun compte ou compte inactif.
    if (!compte || !compte.email || ['inactif', 'suspendu'].includes(compte.statut || '')) {
      return NextResponse.json({
        success: true,
        message: 'Si un compte SGDA correspond à cette adresse, un email de récupération vient d’être envoyé.',
      })
    }

    const emailCompte = compte.email
    const base = siteUrl()

    if (type === 'identifier') {
      const identifiant = identifiantDeConnexion(compte)
      const resultat = await executerEnvoiEmail(
        {
          to: emailCompte,
          subject: 'SGDA - Récupération de votre identifiant',
          template: 'recovery-identifier',
          data: { identifiant },
          link: base,
          destinatairePrenom: compte.prenom,
          destinataireRole: compte.role,
          skipAi: true,
        },
        { admin },
      )
      if (!resultat.body.success) {
        console.error('[auth/recovery] Échec envoi identifiant:', resultat.body)
        return NextResponse.json({ error: 'Service email momentanément indisponible' }, { status: 503 })
      }
      return NextResponse.json({
        success: true,
        message: 'Si un compte SGDA correspond à cette adresse, un email de récupération vient d’être envoyé.',
      })
    }

    // type === 'password' : lien de réinitialisation Supabase (token_hash) envoyé
    // par notre propre service email afin de maîtriser l'expéditeur et la signature.
    let { data: linkData, error: linkErr } = await admin.auth.admin.generateLink({
      type: 'recovery',
      email: emailCompte,
      options: { redirectTo: `${base}/reset-password` },
    })

    // Compte applicatif legacy sans compte Auth : en créer un puis régénérer le lien.
    if (linkErr && /not found|does not exist|unable to find/i.test(linkErr.message || '')) {
      const { error: createErr } = await admin.auth.admin.createUser({
        email: emailCompte,
        email_confirm: true,
        user_metadata: { prenom: compte.prenom, nom: compte.nom },
      })
      if (!createErr) {
        const retry = await admin.auth.admin.generateLink({
          type: 'recovery',
          email: emailCompte,
          options: { redirectTo: `${base}/reset-password` },
        })
        linkData = retry.data
        linkErr = retry.error
      }
    }

    if (linkErr || !linkData?.properties) {
      console.error('[auth/recovery] generateLink:', linkErr?.message || 'propriétés absentes')
      return NextResponse.json({ error: 'Impossible de préparer la réinitialisation du mot de passe' }, { status: 500 })
    }

    const tokenHash = linkData.properties.hashed_token
    const actionLink = linkData.properties.action_link
    const lienRecuperation = tokenHash
      ? `${base}/reset-password?token_hash=${encodeURIComponent(tokenHash)}&type=recovery`
      : actionLink

    const resultat = await executerEnvoiEmail(
      {
        to: emailCompte,
        subject: 'SGDA - Réinitialisation de votre mot de passe',
        template: 'recovery-password',
        link: lienRecuperation,
        destinatairePrenom: compte.prenom,
        destinataireRole: compte.role,
        skipAi: true,
      },
      { admin },
    )
    if (!resultat.body.success) {
      console.error('[auth/recovery] Échec envoi lien mot de passe:', resultat.body)
      return NextResponse.json({ error: 'Service email momentanément indisponible' }, { status: 503 })
    }

    return NextResponse.json({
      success: true,
      message: 'Si un compte SGDA correspond à cette adresse, un email de récupération vient d’être envoyé.',
    })
  } catch (error) {
    console.error('[auth/recovery]', error instanceof Error ? error.message.slice(0, 200) : error)
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 })
  }
}
