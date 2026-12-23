// app/reset-password/page.tsx
// Page publique de définition d'un nouveau mot de passe après récupération.
// Le lien email contient un token_hash Supabase (type=recovery) vérifié ici ;
// aucune donnée sensible n'est stockée dans l'URL au-delà du token à usage unique.

'use client'

import { useEffect, useState } from 'react'
import { Key, Eye, EyeOff, CheckCircle2, AlertCircle, ArrowRight, ShieldCheck } from 'lucide-react'
import { supabase } from '@/lib/supabase'

type Etat = 'verification' | 'pret' | 'invalide' | 'succes'

export default function ResetPasswordPage() {
  const [etat, setEtat] = useState<Etat>('verification')
  const [erreur, setErreur] = useState('')
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [show, setShow] = useState(false)
  const [envoi, setEnvoi] = useState(false)

  useEffect(() => {
    let actif = true
    const verifier = async () => {
      try {
        const params = new URLSearchParams(window.location.search)
        const tokenHash = params.get('token_hash')
        const type = params.get('type')
        if (tokenHash && type === 'recovery') {
          const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: 'recovery' })
          if (error) throw error
          if (actif) setEtat('pret')
          return
        }
        // Repli : session déjà établie (ex. redirection Supabase classique)
        const { data } = await supabase.auth.getSession()
        if (data.session) {
          if (actif) setEtat('pret')
          return
        }
        throw new Error('Lien de réinitialisation incomplet ou expiré.')
      } catch (err) {
        if (!actif) return
        setErreur(err instanceof Error ? err.message : 'Lien de réinitialisation invalide ou expiré.')
        setEtat('invalide')
      }
    }
    verifier()
    return () => { actif = false }
  }, [])

  const soumettre = async (e: React.FormEvent) => {
    e.preventDefault()
    setErreur('')
    if (password.length < 8) {
      setErreur('Le mot de passe doit comporter au moins 8 caractères.')
      return
    }
    if (password !== confirmation) {
      setErreur('Les mots de passe ne correspondent pas.')
      return
    }
    setEnvoi(true)
    try {
      const { error } = await supabase.auth.updateUser({ password })
      if (error) throw error
      try {
        const { data: sessionData } = await supabase.auth.getSession()
        const token = sessionData.session?.access_token
        if (token) {
          await fetch('/api/auth/complete-password-change', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          }).catch(() => {})
        }
      } catch { /* best-effort */ }
      setEtat('succes')
    } catch (err) {
      setErreur(err instanceof Error ? err.message : 'Impossible de mettre à jour le mot de passe.')
    } finally {
      setEnvoi(false)
    }
  }

  return (
    <main className="relative min-h-screen overflow-hidden bg-[#08111f] flex items-center justify-center px-4 py-10">
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_top_right,rgba(150,95,16,0.35),transparent_45%)]" />
      <div className="relative z-10 w-full max-w-md rounded-2xl border border-white/10 bg-white/5 p-8 backdrop-blur-xl">
        <div className="mb-6 flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand/20 text-brand">
            {etat === 'succes' ? <CheckCircle2 className="h-5 w-5" /> : <ShieldCheck className="h-5 w-5" />}
          </span>
          <div>
            <h1 className="text-xl font-bold text-white">Réinitialisation du mot de passe</h1>
            <p className="text-xs text-white/55">SGDA — ANACIM · Propulsé par AERORISQ</p>
          </div>
        </div>

        {etat === 'verification' && (
          <p className="flex items-center gap-2 text-sm text-white/70">
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
            Vérification du lien de récupération…
          </p>
        )}

        {etat === 'invalide' && (
          <div className="space-y-4">
            <div className="flex items-start gap-2 rounded-xl border border-danger/30 bg-danger/10 p-4 text-sm text-danger/90">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{erreur || 'Lien invalide ou expiré. Demandez un nouveau lien.'}</span>
            </div>
            <a href="/" className="btn btn-primary w-full justify-center gap-2">Retour à la connexion <ArrowRight className="h-4 w-4" /></a>
          </div>
        )}

        {etat === 'pret' && (
          <form onSubmit={soumettre} className="space-y-5">
            <div className="space-y-2">
              <label htmlFor="reset-password" className="text-[11px] font-medium uppercase tracking-wider text-white/60">Nouveau mot de passe</label>
              <div className="relative">
                <input
                  id="reset-password"
                  aria-label="Nouveau mot de passe"
                  type={show ? 'text' : 'password'}
                  autoComplete="new-password"
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-xl border border-white/10 bg-white/5 px-4 py-3 pr-11 text-white outline-none placeholder:text-white/35 focus:border-brand/60 focus:ring-2 focus:ring-brand/25"
                  placeholder="8 caractères minimum"
                  required
                />
                <Key className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-white/35" />
                <button type="button" onClick={() => setShow((v) => !v)} className="absolute right-4 top-1/2 -translate-y-1/2 text-white/50 hover:text-white" aria-label={show ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}>
                  {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
            <div className="space-y-2">
              <label htmlFor="reset-confirm" className="text-[11px] font-medium uppercase tracking-wider text-white/60">Confirmer le mot de passe</label>
              <input
                id="reset-confirm"
                aria-label="Confirmer le mot de passe"
                type={show ? 'text' : 'password'}
                autoComplete="new-password"
                minLength={8}
                value={confirmation}
                onChange={(e) => setConfirmation(e.target.value)}
                className="w-full rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-white outline-none placeholder:text-white/35 focus:border-brand/60 focus:ring-2 focus:ring-brand/25"
                placeholder="Répétez le mot de passe"
                required
              />
            </div>
            {erreur && (
              <p role="alert" className="flex items-start gap-2 rounded-xl border border-danger/25 bg-danger/10 p-3 text-xs text-danger/90">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{erreur}
              </p>
            )}
            <button type="submit" disabled={envoi} className="btn btn-primary w-full justify-center gap-2">
              {envoi ? 'Enregistrement…' : 'Définir mon mot de passe'}
              {!envoi && <ArrowRight className="h-4 w-4" />}
            </button>
          </form>
        )}

        {etat === 'succes' && (
          <div className="space-y-5">
            <div className="rounded-xl border border-success/25 bg-success/10 p-4 text-sm text-success">
              Votre mot de passe a été modifié. Vous pouvez maintenant vous connecter avec votre nouveau mot de passe.
            </div>
            <a href="/" className="btn btn-primary w-full justify-center gap-2">Se connecter <ArrowRight className="h-4 w-4" /></a>
          </div>
        )}
      </div>
    </main>
  )
}
