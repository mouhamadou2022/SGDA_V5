import { NextResponse } from 'next/server'
import { requireSession } from '@/lib/api/serverAuth'

// Rattache la session Supabase Auth courante à une ligne `utilisateurs`.
// Sécurité : le jeton est vérifié côté serveur et l'email de la session doit
// correspondre à celui du compte applicatif ciblé (aucune confiance au userId
// fourni par le client seul).
export async function POST(request: Request) {
  try {
    const auth = await requireSession(request)
    if (!auth.ok) return auth.response

    const body = await request.json().catch(() => ({}))
    const userId = typeof body.userId === 'string' ? body.userId.trim() : ''
    if (!userId) {
      return NextResponse.json({ error: 'userId requis' }, { status: 400 })
    }

    const { data: cible, error: fetchError } = await auth.admin
      .from('utilisateurs')
      .select('id, email, auth_id')
      .eq('id', userId)
      .maybeSingle()

    if (fetchError) {
      console.error('[link-anonymous] Erreur lecture utilisateur:', fetchError)
      return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 })
    }
    if (!cible) {
      return NextResponse.json({ error: 'Utilisateur introuvable' }, { status: 404 })
    }

    const emailSession = auth.session.email.trim().toLowerCase()
    const emailCible = String(cible.email || '').trim().toLowerCase()
    if (!emailSession || !emailCible || emailSession !== emailCible) {
      return NextResponse.json({ error: 'Non autorisé' }, { status: 403 })
    }

    const now = new Date().toISOString()
    const { error: linkError } = await auth.admin
      .from('utilisateurs')
      .update({
        auth_id: auth.session.authId,
        last_login: now,
        updated_at: now,
      })
      .eq('id', userId)

    if (linkError) {
      console.error('[link-anonymous] Erreur rattachement:', linkError)
      return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 })
    }

    return NextResponse.json({ success: true })
  } catch (err: unknown) {
    console.error('[link-anonymous] Erreur:', err)
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Erreur serveur' },
      { status: 500 },
    )
  }
}
