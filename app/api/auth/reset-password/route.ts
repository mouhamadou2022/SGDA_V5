import { NextResponse } from 'next/server'
import { requireAuth } from '@/lib/api/serverAuth'
import { genererMotDePasseTemporaire } from '@/lib/api/tempPassword'

// Réinitialisation du mot de passe par un administrateur :
// génère un mot de passe temporaire aléatoire et force son changement
// à la prochaine connexion (plus de mot de passe partagé en dur).
export async function POST(request: Request) {
  try {
    const auth = await requireAuth(request, ['admin'])
    if (!auth.ok) return auth.response
    const supabaseAdmin = auth.admin

    const { id } = await request.json()
    if (!id) {
      return NextResponse.json({ error: 'id utilisateur requis' }, { status: 400 })
    }
    const motDePasseTemporaire = genererMotDePasseTemporaire()

    const { data: user, error: fetchError } = await supabaseAdmin
      .from('utilisateurs')
      .select('id, email, auth_id, nom, prenom')
      .eq('id', id)
      .maybeSingle()

    if (fetchError) {
      console.error('[reset-password] Erreur fetch utilisateur:', fetchError)
      return NextResponse.json({ error: `Erreur base de données : ${fetchError.message}` }, { status: 500 })
    }

    if (!user) {
      return NextResponse.json({ error: 'Utilisateur introuvable' }, { status: 404 })
    }

    const email = user.email
    if (!email) {
      return NextResponse.json({ error: "Cet utilisateur n'a pas d'email" }, { status: 400 })
    }

    // Garantir un compte Supabase Auth avec le mot de passe par défaut
    let authId = user.auth_id

    if (authId) {
      const { error: updateError } = await supabaseAdmin.auth.admin.updateUserById(authId, {
        password: motDePasseTemporaire,
      })
      if (updateError) {
        console.error('[reset-password] Erreur updateUserById:', updateError)
        authId = null
      }
    }

    if (!authId) {
      // Chercher un compte Auth existant par email (auth_id obsolète ou absent)
      const { data: existingUsers, error: listError } = await supabaseAdmin.auth.admin.listUsers()
      if (!listError) {
        const existingUser = existingUsers.users.find(u => u.email === email)
        if (existingUser) {
          authId = existingUser.id
          const { error: updateError } = await supabaseAdmin.auth.admin.updateUserById(authId, {
            password: motDePasseTemporaire,
          })
          if (updateError) {
            console.error('[reset-password] Erreur updateUserById (par email):', updateError)
          }
        }
      } else {
        console.error('[reset-password] Erreur listUsers:', listError)
      }
    }

    if (!authId) {
      // Aucun compte Auth → le créer avec le mot de passe par défaut
      const { data: authData, error: authError } = await supabaseAdmin.auth.admin.createUser({
        email,
        password: motDePasseTemporaire,
        email_confirm: true,
        user_metadata: {
          prenom: user.prenom,
          nom: user.nom,
          force_pwd_change: true,
        },
      })
      if (authError) {
        console.error('[reset-password] Erreur createUser:', authError)
        return NextResponse.json({ error: `Supabase n'a pas pu réinitialiser le compte : ${authError.message}` }, { status: 500 })
      }
      authId = authData.user.id
    }

    // Relier auth_id si nécessaire + forcer le changement de mot de passe
    const { error: dbError } = await supabaseAdmin
      .from('utilisateurs')
      .update({ auth_id: authId, force_pwd_change: true })
      .eq('id', id)

    if (dbError) {
      console.error('[reset-password] Erreur update utilisateurs:', dbError)
      return NextResponse.json({ error: `Erreur base de données : ${dbError.message}` }, { status: 500 })
    }

    return NextResponse.json({
      success: true,
      email,
      motDePasseTemporaire,
      message: `Mot de passe réinitialisé (${motDePasseTemporaire}). L'utilisateur devra le changer à la prochaine connexion.`,
    })
  } catch (error: unknown) {
    console.error('[reset-password] Erreur API:', error)
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Erreur serveur' }, { status: 500 })
  }
}
