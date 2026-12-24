// app/page.tsx
// ✅ LOGIN PREMIUM — Design système complet, animations avion, effets radar
// ✅ R1, R5, R12 respectées

'use client'

import React, { useState, useEffect, useCallback, useRef, Suspense, lazy, Component, type ReactNode } from 'react'
import { Plane, LogIn, User, Lock, Eye, EyeOff, AlertCircle, ShieldCheck, TrendingUp, Cloud, Wind, MapPin, Activity, ArrowRight, ChevronLeft, ChevronRight, Sparkles, Thermometer, Droplets, Gauge, Sun, Radar, Compass, Wifi, Key, HelpCircle, Phone, CheckCircle2, XCircle, RefreshCw } from 'lucide-react'
import { useAppStore } from '@/lib/store'
import { loadInitialData, sanitizeEcart } from '@/lib/datastore'
import { fusionnerParId, fusionnerEnquetes, fusionnerUtilisateurs, fusionnerInspecteurs, fusionnerSurveillancesLegere, rehydraterChecklists } from '@/lib/hydratation'
import { subscribeToEcarts, subscribeToCertifications, subscribeToSurveillances, subscribeToNotifications, subscribeToMessages, subscribeToEvenements, subscribeToTable } from '@/lib/subscriptions'
import { authService, AuthUser, detectLoginType } from '@/lib/auth'
import { supabase } from '@/lib/supabase'
import { PERMISSIONS } from '@/lib/config'
import { useModulesDesactives } from '@/lib/modulesSettings'
import { AppShell } from '@/components/layout/AppShell'
import AdminPortal from '@/components/modules/admin/AdminPortal'
import AerorisqDNAState from '@/components/modules/admin/AerorisqDNAState'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { TakeoffSplash } from '@/components/ui/TakeoffSplash'
import { ModuleSkeleton } from '@/components/ui/skeleton'

// ============================================================
// DONNÉES MOCKÉES
// ============================================================

const WEATHER_DATA = [
  { code: 'GOBD', nom: 'Dakar AIBD', temp: '28°C', vent: '12 kt', cond: 'CAVOK', humidity: '65%', pressure: '1013 hPa' },
  { code: 'GOGS', nom: 'Cap Skirring', temp: '31°C', vent: '8 kt', cond: 'FEW020', humidity: '70%', pressure: '1012 hPa' },
  { code: 'GOGG', nom: 'Ziguinchor', temp: '32°C', vent: '5 kt', cond: 'SCT015', humidity: '72%', pressure: '1011 hPa' },
  { code: 'GOSS', nom: 'Saint-Louis', temp: '26°C', vent: '15 kt', cond: 'CAVOK', humidity: '60%', pressure: '1014 hPa' },
  { code: 'GOTT', nom: 'Tambacounda', temp: '35°C', vent: '6 kt', cond: 'CAVOK', humidity: '45%', pressure: '1010 hPa' },
]

// ============================================================
// COMPOSANT CARTE STATS PREMIUM
// ============================================================

function StatCard({ label, value, icon: Icon, trend, trendLabel, delay = 0 }: {
  label: string, value: string, icon: React.ComponentType<{ className?: string }>, trend: string, trendLabel: string, delay?: number
}) {
  const [isHovered, setIsHovered] = useState(false)

  return (
    <div
      className="bg-white/5 backdrop-blur-sm rounded-2xl p-5 border border-white/10 hover:border-white/20 hover:bg-white/10 transition-all duration-300 group animate-fade-up"
      style={{ animationDelay: `${delay}s` }}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
    >
      <div className="flex items-start justify-between mb-3">
        <div>
          <p className="text-white/50 text-[11px] uppercase tracking-wider mb-1">{label}</p>
          <p className="text-white text-3xl font-bold tracking-tight">{value}</p>
        </div>
        <div className="relative">
          <div className="w-10 h-10 rounded-xl bg-white/10 flex items-center justify-center group-hover:scale-110 transition-all duration-300">
            <Icon className="w-5 h-5 text-white/70" />
          </div>
          {isHovered && (
            <div className="absolute -top-8 -right-2 whitespace-nowrap bg-brand-soft text-brand text-[11px] px-2 py-0.5 rounded-full animate-fade-up">
              {trend}
            </div>
          )}
        </div>
      </div>
      <div className="flex items-center gap-2 pt-3 border-t border-white/10">
        <Sparkles className="w-3 h-3 text-brand" />
        <span className="text-brand/90 text-xs font-medium">{trend}</span>
        <span className="text-white/45 text-[11px]">{trendLabel}</span>
      </div>
    </div>
  )
}

// ============================================================
// COMPOSANT CARROUSEL MÉTÉO PREMIUM
// ============================================================

function WeatherCarousel() {
  const [currentIndex, setCurrentIndex] = useState(0)
  const [isAutoPlaying, setIsAutoPlaying] = useState(true)
  const [isHovered, setIsHovered] = useState(false)

  useEffect(() => {
    if (!isAutoPlaying) return
    const interval = setInterval(() => {
      setCurrentIndex((prev) => (prev + 1) % WEATHER_DATA.length)
    }, 5000)
    return () => clearInterval(interval)
  }, [isAutoPlaying])

  const current = WEATHER_DATA[currentIndex]

  const getConditionColor = () => {
    if (current.cond === 'CAVOK') return 'from-success/20 to-success/20 border-success/30'
    return 'from-brand/20 to-brand/20 border-brand/30'
  }

  const getConditionIcon = () => {
    if (current.cond === 'CAVOK') return <Sun className="w-4 h-4 text-success" />
    return <Cloud className="w-4 h-4 text-brand" />
  }

  return (
    <div
      className="relative group"
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
    >
      {/* Effet radar au survol */}
      {isHovered && (
        <div className="absolute -inset-2 rounded-2xl bg-brand/5 blur-xl animate-pulse" />
      )}

      {/* Navigation buttons */}
      <button
        onClick={() => {
          setIsAutoPlaying(false)
          setCurrentIndex((prev) => (prev - 1 + WEATHER_DATA.length) % WEATHER_DATA.length)
          setTimeout(() => setIsAutoPlaying(true), 5000)
        }}
        className="absolute -left-3 top-1/2 -translate-y-1/2 z-10 w-8 h-8 rounded-full bg-white/10 backdrop-blur border border-white/20 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-all hover:scale-110 hover:bg-white/20"
      >
        <ChevronLeft className="w-4 h-4 text-white" />
      </button>
      <button
        onClick={() => {
          setIsAutoPlaying(false)
          setCurrentIndex((prev) => (prev + 1) % WEATHER_DATA.length)
          setTimeout(() => setIsAutoPlaying(true), 5000)
        }}
        className="absolute -right-3 top-1/2 -translate-y-1/2 z-10 w-8 h-8 rounded-full bg-white/10 backdrop-blur border border-white/20 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-all hover:scale-110 hover:bg-white/20"
      >
        <ChevronRight className="w-4 h-4 text-white" />
      </button>

      <div className={`bg-gradient-to-br ${getConditionColor()} rounded-2xl p-5 backdrop-blur-sm border transition-all duration-500 ${isHovered ? '' : ''}`}>
        {/* Header avec indicateur live */}
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-3">
            <div className="relative">
              <div className="w-9 h-9 rounded-xl bg-white/10 flex items-center justify-center">
                <Cloud className="w-4 h-4 text-white" />
              </div>
              <div className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-success/30 animate-pulse" />
            </div>
            <div>
              <p className="text-white/50 text-[11px] uppercase tracking-wider font-mono">METAR — EN TEMPS RÉEL</p>
              <div className="flex items-center gap-2 mt-0.5">
                <span className="font-mono text-white font-bold text-lg tracking-wide">{current.code}</span>
                <span className="text-white/40 text-xs">•</span>
                <span className="text-white/80 text-sm font-medium">{current.nom}</span>
              </div>
            </div>
          </div>
          <Badge variant="outline" className="bg-white/10 border-white/20 text-white/70 text-[11px] gap-1">
            <Wifi className="w-2.5 h-2.5" />
            LIVE
          </Badge>
        </div>

        {/* Grille météo */}
        <div className="grid grid-cols-4 gap-2 mb-3">
          <div className="bg-white/5 rounded-xl p-2 text-center hover:bg-white/10 transition group/item">
            <Thermometer className="w-3.5 h-3.5 text-white/50 mx-auto mb-1 group-hover/item:scale-110 transition" />
            <p className="text-white text-lg font-bold">{current.temp}</p>
            <p className="text-white/40 text-[11px] uppercase mt-0.5">Température</p>
          </div>
          <div className="bg-white/5 rounded-xl p-2 text-center hover:bg-white/10 transition group/item">
            <Wind className="w-3.5 h-3.5 text-white/50 mx-auto mb-1 group-hover/item:scale-110 transition" />
            <p className="text-white text-lg font-bold">{current.vent}</p>
            <p className="text-white/40 text-[11px] uppercase mt-0.5">Vent</p>
          </div>
          <div className="bg-white/5 rounded-xl p-2 text-center hover:bg-white/10 transition group/item">
            <Droplets className="w-3.5 h-3.5 text-white/50 mx-auto mb-1 group-hover/item:scale-110 transition" />
            <p className="text-white text-lg font-bold">{current.humidity}</p>
            <p className="text-white/40 text-[11px] uppercase mt-0.5">Humidité</p>
          </div>
          <div className="bg-white/5 rounded-xl p-2 text-center hover:bg-white/10 transition group/item">
            <Gauge className="w-3.5 h-3.5 text-white/50 mx-auto mb-1 group-hover/item:scale-110 transition" />
            <p className="text-white text-sm font-bold">{current.pressure}</p>
            <p className="text-white/40 text-[11px] uppercase mt-0.5">Pression</p>
          </div>
        </div>

        {/* Condition météo */}
        <div className="flex justify-between items-center pt-2 border-t border-white/10">
          <div className="flex items-center gap-1.5">
            {getConditionIcon()}
            <span className="text-white text-xs font-medium">{current.cond}</span>
          </div>
          <div className="text-white/25 text-[11px] font-mono">
            {new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}
          </div>
        </div>

        {/* Indicateurs de slide */}
        <div className="flex justify-center gap-1 mt-3">
          {WEATHER_DATA.map((_, idx) => (
            <button
              key={idx}
              onClick={() => {
                setIsAutoPlaying(false)
                setCurrentIndex(idx)
                setTimeout(() => setIsAutoPlaying(true), 5000)
              }}
              className={`h-1 rounded-full transition-all duration-300 ${
                idx === currentIndex ? 'w-5 bg-white' : 'w-1.5 bg-white/30'
              }`}
            />
          ))}
        </div>
      </div>
    </div>
  )
}

// ============================================================
// FORMULAIRE DE CONNEXION PREMIUM
// ============================================================

const MAX_ATTEMPTS = 5

function LoginForm({ onLoginSuccess }: { onLoginSuccess: (user: AuthUser) => void }) {
  const [identifiant, setIdentifiant] = useState('')
  const [motDePasse, setMotDePasse] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [isLoading, setIsLoading] = useState(false)

  // Views: 'login' | 'forgot-password' | 'forgot-identifier' | 'change-password'
  const [view, setView] = useState<'login' | 'forgot-password' | 'forgot-identifier' | 'change-password'>('login')

  // Failed attempts lockout
  const [failedAttempts, setFailedAttempts] = useState(0)
  const isLocked = failedAttempts >= MAX_ATTEMPTS

  // Forgot password
  const [recoveryEmail, setRecoveryEmail] = useState('')
  const [recoverySent, setRecoverySent] = useState(false)
  const [recoveryLoading, setRecoveryLoading] = useState(false)
  const [recoveryError, setRecoveryError] = useState('')

  // Forgot identifier (envoi de l'identifiant par email — plus de divulgation par nom)
  const [forgotEmail, setForgotEmail] = useState('')
  const [forgotIdentifierSent, setForgotIdentifierSent] = useState(false)
  const [forgotIdentifierLoading, setForgotIdentifierLoading] = useState(false)
  const [forgotIdentifierError, setForgotIdentifierError] = useState('')

  // Force password change
  const [pendingUser, setPendingUser] = useState<AuthUser | null>(null)
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showNewPassword, setShowNewPassword] = useState(false)
  const [passwordChanging, setPasswordChanging] = useState(false)
  const [passwordError, setPasswordError] = useState('')

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (isLocked) return
    setError('')
    setIsLoading(true)
    try {
      const loginType = detectLoginType(identifiant)
      let user: AuthUser | undefined

      if (loginType === 'code_acces') {
        user = await authService.loginWithCode(identifiant)
      } else {
        try {
          user = await authService.loginWithEmail(identifiant, motDePasse)
        } catch (supabaseErr) {
          // Fallback : Supabase Auth échoue → on interroge directement la table utilisateurs
          try {
            const { data: utilisateurs, error: fetchErr } = await supabase
              .from('utilisateurs')
              .select('*')
            if (!fetchErr && utilisateurs) {
              const utilisateur = utilisateurs.find(
                (u: any) => u.email === identifiant && (u as any).mot_de_passe === motDePasse
              )
              if (utilisateur) {
                user = {
                  id: utilisateur.id,
                  email: utilisateur.email ?? '',
                  nom: utilisateur.nom,
                  prenom: utilisateur.prenom,
                  role: utilisateur.role as import('@/lib/config').Role,
                  must_change_password: false,
                  last_login: new Date().toISOString(),
                }
              }
            }
          } catch { /* ignored */ }
          if (!user) throw new Error('Identifiant ou mot de passe incorrect')
        }
      }

      if (!user) throw new Error('Authentification échouée')
      setFailedAttempts(0)
      if (user.must_change_password) {
        setPendingUser(user)
        setView('change-password')
      } else {
        onLoginSuccess(user)
      }
    } catch (err: unknown) {
      const next = failedAttempts + 1
      setFailedAttempts(next)
      if (next >= MAX_ATTEMPTS) {
        setError(`Compte temporairement bloqué après ${MAX_ATTEMPTS} tentatives échouées. Contactez l'administrateur.`)
      } else {
        const remaining = MAX_ATTEMPTS - next
        const message = err instanceof Error ? err.message : 'Identifiant ou mot de passe incorrect'
        setError(`${message || 'Identifiant ou mot de passe incorrect'} — ${remaining} tentative${remaining > 1 ? 's' : ''} restante${remaining > 1 ? 's' : ''}.`)
      }
    } finally {
      setIsLoading(false)
    }
  }

  const handleRecovery = async (e: React.FormEvent) => {
    e.preventDefault()
    setRecoveryError('')
    setRecoveryLoading(true)
    try {
      await authService.resetPassword(recoveryEmail)
      setRecoverySent(true)
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Erreur lors de l\'envoi du lien'
      setRecoveryError(message || 'Erreur lors de l\'envoi du lien')
    } finally {
      setRecoveryLoading(false)
    }
  }

  const handleForgotIdentifier = async (e: React.FormEvent) => {
    e.preventDefault()
    setForgotIdentifierError('')
    setForgotIdentifierLoading(true)
    try {
      await authService.recoverIdentifier(forgotEmail)
      setForgotIdentifierSent(true)
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Erreur lors de l’envoi de l’identifiant'
      setForgotIdentifierError(message || 'Erreur lors de l’envoi de l’identifiant')
    } finally {
      setForgotIdentifierLoading(false)
    }
  }

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault()
    setPasswordError('')
    if (newPassword.length < 8) {
      setPasswordError('Le mot de passe doit comporter au moins 8 caractères.')
      return
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('Les mots de passe ne correspondent pas.')
      return
    }
    setPasswordChanging(true)
    try {
      await authService.forcePasswordChange(pendingUser!.id, newPassword)
      onLoginSuccess(pendingUser!)
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Erreur lors du changement de mot de passe.'
      setPasswordError(message || 'Erreur lors du changement de mot de passe.')
    } finally {
      setPasswordChanging(false)
    }
  }

  // Helpers
  const goToLogin = () => {
    setView('login')
    setError('')
    setRecoveryError('')
    setRecoverySent(false)
    setForgotIdentifierError('')
    setForgotIdentifierSent(false)
    setForgotIdentifierLoading(false)
  }
  const attemptsLeft = MAX_ATTEMPTS - failedAttempts

  return (
    <div className="min-h-screen relative overflow-hidden auth-shell">
      {/* Fond premium : dégradés profonds, grille fine et halo ambré animé */}
      <div className="auth-backdrop" aria-hidden="true" />

      <div className="relative z-10 min-h-screen flex flex-col">

        {/* Marque AERORISQ en haut à gauche avec animation */}
        <div className="absolute top-8 left-8 flex items-center gap-3 z-20 group animate-slide-down">
          <div className="auth-logo-tile w-10 h-10 rounded-xl flex items-center justify-center overflow-hidden p-0">
            <img src="/logo-aerorisq-mark.svg" alt="" className="block h-full w-full object-cover" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-white tracking-tight">
              AERORISQ<span className="ml-1 align-middle text-[10px] font-bold uppercase tracking-widest text-[var(--s-accent)]">IA</span>
            </h1>
            <p className="text-white/55 text-[11px] tracking-wide">SGDA · ANACIM — Gestion des aérodromes du Sénégal</p>
          </div>
        </div>

        {/* Contenu principal centré */}
        <div className="flex-1 flex items-center">
          <div className="container mx-auto px-8 lg:px-16 py-8">
            <div className="grid lg:grid-cols-2 gap-20 items-start">

              {/* ==================== COLONNE GAUCHE ==================== */}
              <div className="pt-20 flex flex-col h-full rounded-3xl p-8 auth-panel">

                {/* SECTION 1 : SLOGAN avec animation */}
                <div className="animate-fade-up">
                  <div className="flex items-center gap-2 mb-4">
                    <Compass className="w-5 h-5 text-brand/80" />
                    <span className="text-white/55 text-[11px] uppercase tracking-wider font-mono">Bienvenue</span>
                  </div>
                  <h2 className="text-white text-4xl lg:text-5xl font-bold leading-tight tracking-tight">
                    Sécurité, Sûreté et<br />
                    <span className="text-transparent bg-clip-text bg-gradient-to-r from-[var(--s-accent)] via-[var(--s-accent-strong)] to-[var(--s-accent)]">
                      Développement Durable
                    </span>
                  </h2>
                  <p className="text-white/55 text-base mt-3">des aérodromes du Sénégal</p>
                  <div className="mt-6 flex items-center gap-2 px-3 py-2 rounded-lg border border-brand/15" style={{ background: 'rgba(242,163,60,0.05)' }}>
                    <div className="w-6 h-6 rounded-md bg-gradient-to-br from-brand/30 to-brand flex items-center justify-center text-[11px] font-bold text-black shadow-sm shadow-brand/30">
                      AR
                    </div>
                    <p className="text-brand/80 text-[11px] font-medium tracking-wide">
                      <span className="text-brand font-bold">AERORISQ</span> — Analyse &amp; Décision par Intelligence Artificielle
                    </p>
                  </div>
                </div>

                {/* Espace SLOGAN → RÉSEAU */}
                <div className="h-8" />

                {/* SECTION 2 : RÉSEAU AÉROPORTUAIRE */}
                <div className="animate-fade-up" style={{ animationDelay: '0.1s' }}>
                  <div className="flex items-center gap-2 mb-5">
                    <div className="w-1 h-5 bg-gradient-to-b from-brand to-warning rounded-full" />
                    <span className="text-white/60 text-[11px] uppercase tracking-wider font-semibold">
                      Chaîne de sécurité
                    </span>
                    <Radar className="w-3 h-3 text-brand animate-pulse" />
                  </div>
                  <div className="grid grid-cols-2 gap-5">
                    <StatCard label="AÉRODROMES" value="Réseau" icon={MapPin} trend="Cartographier" trendLabel="données terrain" delay={0.15} />
                    <StatCard label="SURVEILLANCE" value="Terrain" icon={Activity} trend="Planifier" trendLabel="missions & checklists" delay={0.2} />
                    <StatCard label="CERTIFICATION" value="Dossiers" icon={ShieldCheck} trend="Instruire" trendLabel="phases & décisions" delay={0.25} />
                    <StatCard label="RISQUE" value="C1–C5" icon={TrendingUp} trend="Anticiper" trendLabel="score & alertes" delay={0.3} />
                  </div>
                </div>

                {/* Espace flexible */}
                <div className="flex-1" />
              </div>

              {/* ==================== COLONNE DROITE ==================== */}
              <div className="relative flex items-center justify-center rounded-3xl p-6">

                {/* Lueur décorative (désactivée par le système OPS) */}
                <div className="auth-glow-base" />

                {/* Carte de connexion */}
                <div className="auth-card relative w-full max-w-lg overflow-hidden">

                  {/* En-tête */}
                  <div className="auth-card-head relative px-10 pt-10 pb-7 text-center">

                    <div className="auth-tile mx-auto mb-5 flex items-center justify-center">
                      {view === 'forgot-password' && <ShieldCheck className="w-6 h-6" />}
                      {view === 'forgot-identifier' && <HelpCircle className="w-6 h-6" />}
                      {view === 'change-password' && <Key className="w-6 h-6" />}
                      {view === 'login' && <LogIn className="w-6 h-6" />}
                    </div>

                    <h3 className="text-white text-2xl font-bold tracking-tight">
                      {view === 'forgot-password' && 'Réinitialisation'}
                      {view === 'forgot-identifier' && 'Identifiant oublié'}
                      {view === 'change-password' && 'Nouveau mot de passe'}
                      {view === 'login' && 'Connexion'}
                    </h3>
                    <p className="text-white/60 text-sm mt-2">
                      {view === 'forgot-password' && 'Recevez un lien pour changer votre mot de passe'}
                      {view === 'forgot-identifier' && 'Retrouvez votre identifiant ANACIM'}
                      {view === 'change-password' && 'Votre mot de passe provisoire doit être changé'}
                      {view === 'login' && 'Accédez à votre espace de travail'}
                    </p>

                    {/* Badge sécurité */}
                    <div className="absolute top-4 right-4">
                      <Badge variant="outline" className="border-white/15 text-white/65 text-[11px] gap-1 bg-white/5">
                        <ShieldCheck className="w-2.5 h-2.5" />
                        Sécurisé
                      </Badge>
                    </div>
                  </div>

                  {/* Contenu conditionnel selon la vue */}
                  {view === 'login' ? (
                    <>
                      {/* Formulaire de connexion */}
                      <div className="px-10 py-10">

                        {/* Avertissement tentatives */}
                        {failedAttempts >= 3 && !isLocked && (
                          <div className="mb-6 p-3 rounded-xl bg-brand/10 border border-brand/20 flex items-center gap-3">
                            <AlertCircle className="w-4 h-4 text-brand flex-shrink-0" />
                            <p className="text-brand/80 text-xs">
                              Attention — {attemptsLeft} tentative{attemptsLeft > 1 ? 's' : ''} restante{attemptsLeft > 1 ? 's' : ''} avant blocage.
                            </p>
                          </div>
                        )}

                        {/* Blocage compte */}
                        {isLocked && (
                          <div className="mb-6 space-y-3">
                            <div className="p-4 rounded-xl bg-danger/10 border border-danger/20">
                              <div className="flex items-start gap-3">
                                <XCircle className="w-5 h-5 text-danger flex-shrink-0 mt-0.5" />
                                <div>
                                  <p className="text-danger/80 text-sm font-medium">Compte temporairement bloqué</p>
                                  <p className="text-danger/70 text-xs mt-1">
                                    {MAX_ATTEMPTS} tentatives échouées. Contactez l'administrateur.
                                  </p>
                                </div>
                              </div>
                            </div>
                            <a
                              href="mailto:admin@anacim.sn?subject=Déverrouillage compte SGDA&body=Bonjour, mon compte SGDA est bloqué après plusieurs tentatives de connexion. Merci de m'aider."
                              className="flex items-center justify-center gap-2 w-full py-3 px-4 rounded-xl bg-white/5 border border-white/10 text-white/70 hover:bg-white/10 hover:text-white transition-all text-sm"
                            >
                              <Phone className="w-4 h-4" />
                              Contacter l'administrateur
                            </a>
                            <button
                              type="button"
                              onClick={() => { setFailedAttempts(0); setError(''); }}
                              className="flex items-center justify-center gap-2 w-full py-2 text-white/55 hover:text-white/90 transition-colors text-xs"
                            >
                              <RefreshCw className="w-3 h-3" />
                              Réessayer
                            </button>
                          </div>
                        )}

                        <form onSubmit={handleSubmit} className="space-y-8">

                          {/* Champ identifiant */}
                          <div className="space-y-2.5">
                            <label className="text-white/60 text-[11px] uppercase tracking-wider font-medium flex items-center gap-2">
                              <User size={12} />
                              Email ou code d'accès
                            </label>
                            <div className="relative group">
                              <input aria-label="Email ou code d'accès"
                                type="text"
                                autoComplete="username"
                                value={identifiant}
                                onChange={(e) => setIdentifiant(e.target.value)}
                                className="w-full bg-white/5 border border-white/10 rounded-xl py-4 px-5 pl-12 text-white text-base placeholder-white/35 focus:border-brand/60 focus:ring-2 focus:ring-brand/25 focus:bg-white/10 transition-all outline-none"
                                placeholder="prenom.nom@anacim.sn"
                                required
                              />
                              <User className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-white/40 group-focus-within:text-brand transition-colors" />
                              <div className="absolute inset-0 rounded-xl bg-gradient-to-r from-transparent via-white/5 to-transparent -translate-x-full group-focus-within:translate-x-full transition-transform duration-1000 pointer-events-none" />
                            </div>
                            <p className="text-white/45 text-[11px]">
                              Format: prenom.nom@anacim.sn ou code GOXX-XXXXXXX
                            </p>
                          </div>

                          {/* Champ mot de passe (conditionnel) */}
                          {detectLoginType(identifiant) === 'email' && (
                            <div className="space-y-2.5 animate-fade-up">
                              <label className="text-white/60 text-[11px] uppercase tracking-wider font-medium flex items-center gap-2">
                                <Lock size={12} />
                                Mot de passe
                              </label>
                              <div className="relative group">
                                <input aria-label="Mot de passe"
                                  type={showPassword ? 'text' : 'password'}
                                  autoComplete="current-password"
                                  value={motDePasse}
                                  onChange={(e) => setMotDePasse(e.target.value)}
                                  className="w-full bg-white/5 border border-white/10 rounded-xl py-4 px-5 pl-12 pr-12 text-white text-base placeholder-white/35 focus:border-brand/60 focus:ring-2 focus:ring-brand/25 focus:bg-white/10 transition-all outline-none"
                                  placeholder="••••••••"
                                  required
                                />
                                <Lock className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-white/40 group-focus-within:text-brand transition-colors" />
                                <button
                                  type="button"
                                  aria-label={showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
                                  onClick={() => setShowPassword(!showPassword)}
                                  className="absolute right-4 top-1/2 -translate-y-1/2 text-white/55 hover:text-white/90 transition-colors"
                                >
                                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                                </button>
                                <div className="absolute inset-0 rounded-xl bg-gradient-to-r from-transparent via-white/5 to-transparent -translate-x-full group-focus-within:translate-x-full transition-transform duration-1000 pointer-events-none" />
                              </div>
                            </div>
                          )}

                          {/* Bouton connexion avec animation avion */}
                          <button
                            type="submit"
                            disabled={isLoading}
                            className="btn btn-primary w-full h-11 mt-2 gap-2 text-sm font-semibold"
                          >
                            {isLoading ? (
                              <span>Connexion en cours…</span>
                            ) : (
                              <>
                                <LogIn className="w-4 h-4" />
                                <span>Se connecter</span>
                                <ArrowRight className="w-4 h-4 ml-auto opacity-70" />
                              </>
                            )}
                          </button>

                          {/* Message d'erreur avec animation */}
                          {error && (
                            <div className="mt-4 p-4 rounded-xl bg-danger/10 border border-danger/20 flex items-start gap-3 animate-shake">
                              <AlertCircle className="w-5 h-5 text-danger flex-shrink-0 mt-0.5 animate-pulse" />
                              <p className="text-danger/80 text-sm">{error}</p>
                            </div>
                          )}
                        </form>

                        {/* Liens aide */}
                        <div className="mt-6 flex items-center justify-center gap-4">
                          <button
                            type="button"
                            onClick={() => { setView('forgot-password'); setError(''); }}
                            className="text-white/60 text-[11px] hover:text-white/90 transition-colors"
                          >
                            Mot de passe oublié ?
                          </button>
                          <span className="w-px h-3 bg-white/15" />
                          <button
                            type="button"
                            onClick={() => { setView('forgot-identifier'); setError(''); }}
                            className="text-white/60 text-[11px] hover:text-white/90 transition-colors"
                          >
                            Identifiant oublié ?
                          </button>
                        </div>
                      </div>
                    </>
                  ) : view === 'forgot-password' ? (
                    <>
                      {/* Vue : Mot de passe oublié */}
                      <div className="px-10 py-10">
                        {recoverySent ? (
                          <div className="text-center space-y-6 animate-fade-up">
                            <div className="w-16 h-16 mx-auto rounded-full bg-success/20 flex items-center justify-center">
                              <CheckCircle2 className="w-8 h-8 text-success" />
                            </div>
                            <p className="text-white/80 text-sm">
                              Lien de réinitialisation envoyé à<br />
                              <span className="text-white font-semibold">{recoveryEmail}</span>
                            </p>
                            <p className="text-white/55 text-xs">Vérifiez votre boîte de réception et vos spams.</p>
                            <button onClick={() => { goToLogin(); setRecoverySent(false); setRecoveryEmail(''); }} className="relative w-full group pt-4">
                              <div className="absolute -inset-0.5 bg-gradient-to-r from-brand to-warning rounded-xl blur opacity-75 group-hover:opacity-100 transition duration-300" />
                              <div className="relative flex items-center justify-center gap-3 bg-gradient-to-r from-brand to-warning rounded-xl py-4 px-6 text-brand-foreground font-semibold text-base overflow-hidden">
                                <ArrowRight className="w-5 h-5 rotate-180" />
                                <span>Revenir à la connexion</span>
                              </div>
                            </button>
                          </div>
                        ) : (
                          <form onSubmit={handleRecovery} className="space-y-8">
                            <div className="space-y-2.5">
                              <label className="text-white/60 text-[11px] uppercase tracking-wider font-medium flex items-center gap-2">
                                <User size={12} />Adresse email ANACIM
                              </label>
                              <div className="relative group">
                                <input aria-label="Adresse email ANACIM"
                                  type="email"
                                  autoComplete="email"
                                  value={recoveryEmail}
                                  onChange={(e) => setRecoveryEmail(e.target.value)}
                                  className="w-full bg-white/5 border border-white/10 rounded-xl py-4 px-5 pl-12 text-white text-base placeholder-white/35 focus:border-brand/60 focus:ring-2 focus:ring-brand/25 focus:bg-white/10 transition-all outline-none"
                                  placeholder="prenom.nom@anacim.sn"
                                  required
                                />
                                <User className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-white/40 group-focus-within:text-brand transition-colors" />
                              </div>
                            </div>
                            <button aria-label="Envoyer le lien de réinitialisation" type="submit" disabled={recoveryLoading} className="relative w-full group pt-4">
                              <div className="absolute -inset-0.5 bg-gradient-to-r from-brand to-warning rounded-xl blur opacity-75 group-hover:opacity-100 transition duration-300" />
                              <div className="relative flex items-center justify-center gap-3 bg-gradient-to-r from-brand to-warning rounded-xl py-4 px-6 text-brand-foreground font-semibold text-base overflow-hidden group-hover:scale-[1.02] transition-transform">
                                {recoveryLoading ? (
                                  <><div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" /><span>Envoi...</span></>
                                ) : (
                                  <><Sparkles className="w-5 h-5" /><span>Envoyer le lien</span><ArrowRight className="w-5 h-5" /></>
                                )}
                              </div>
                            </button>
                            {recoveryError && (
                              <div className="p-4 rounded-xl bg-danger/10 border border-danger/20 flex items-start gap-3">
                                <AlertCircle className="w-5 h-5 text-danger flex-shrink-0 mt-0.5" />
                                <p className="text-danger/80 text-sm">{recoveryError}</p>
                              </div>
                            )}
                          </form>
                        )}
                        <div className="mt-6 text-center">
                          <button onClick={goToLogin} className="text-white/60 text-[11px] hover:text-white/90 transition-colors">
                            ← Revenir à la connexion
                          </button>
                        </div>
                      </div>
                    </>
                  ) : view === 'forgot-identifier' ? (
                    <>
                      {/* Vue : Identifiant oublié — envoi sécurisé par email */}
                      <div className="px-10 py-10 space-y-6">
                        {forgotIdentifierSent ? (
                          <div className="space-y-6 animate-fade-up">
                            <div className="w-16 h-16 mx-auto rounded-full bg-success/20 flex items-center justify-center">
                              <CheckCircle2 className="w-8 h-8 text-success" />
                            </div>
                            <p className="text-white/80 text-sm text-center">
                              Si un compte SGDA correspond à<br />
                              <span className="text-white font-semibold">{forgotEmail}</span>,<br />
                              l’identifiant de connexion vient d’être envoyé par email.
                            </p>
                            <p className="text-white/55 text-xs text-center">
                              Vérifiez votre boîte de réception et vos spams. Pour des raisons de sécurité, l’identifiant n’est pas affiché ici.
                            </p>
                            <button onClick={() => { goToLogin(); setForgotIdentifierSent(false); setForgotEmail(''); }} className="relative w-full group pt-2">
                              <div className="absolute -inset-0.5 bg-gradient-to-r from-brand to-warning rounded-xl blur opacity-75 group-hover:opacity-100 transition duration-300" />
                              <div className="relative flex items-center justify-center gap-3 bg-gradient-to-r from-brand to-warning rounded-xl py-3 px-6 text-brand-foreground font-semibold text-sm overflow-hidden">
                                <ArrowRight className="w-4 h-4 rotate-180" />
                                <span>Revenir à la connexion</span>
                              </div>
                            </button>
                          </div>
                        ) : (
                          <form onSubmit={handleForgotIdentifier} className="space-y-6">
                            <p className="text-white/50 text-sm">
                              Saisissez l’adresse email de votre compte SGDA : votre identifiant de connexion vous sera envoyé par email.
                            </p>
                            <div className="space-y-2.5">
                              <label className="text-white/60 text-[11px] uppercase tracking-wider font-medium flex items-center gap-2">
                                <User size={12} />Adresse email ANACIM
                              </label>
                              <div className="relative group">
                                <input aria-label="Adresse email ANACIM"
                                  type="email"
                                  autoComplete="email"
                                  value={forgotEmail}
                                  onChange={(e) => setForgotEmail(e.target.value)}
                                  className="w-full bg-white/5 border border-white/10 rounded-xl py-3 px-5 pl-12 text-white text-base placeholder-white/35 focus:border-brand/60 focus:ring-2 focus:ring-brand/25 focus:bg-white/10 transition-all outline-none"
                                  placeholder="prenom.nom@anacim.sn"
                                  required
                                />
                                <User className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-white/40 group-focus-within:text-brand transition-colors" />
                              </div>
                            </div>
                            {forgotIdentifierError && (
                              <div className="p-4 rounded-xl bg-danger/10 border border-danger/20 flex items-start gap-3">
                                <AlertCircle className="w-5 h-5 text-danger flex-shrink-0 mt-0.5" />
                                <p className="text-danger/80 text-sm">{forgotIdentifierError}</p>
                              </div>
                            )}
                            <button type="submit" disabled={forgotIdentifierLoading} className="relative w-full group">
                              <div className="absolute -inset-0.5 bg-gradient-to-r from-brand to-warning rounded-xl blur opacity-75 group-hover:opacity-100 transition duration-300" />
                              <div className="relative flex items-center justify-center gap-3 bg-gradient-to-r from-brand to-warning rounded-xl py-3 px-6 text-brand-foreground font-semibold text-sm overflow-hidden">
                                {forgotIdentifierLoading ? (
                                  <><div className="w-4 h-4 border-2 border-brand-foreground/30 border-t-brand-foreground rounded-full animate-spin" /><span>Envoi...</span></>
                                ) : (
                                  <><HelpCircle className="w-4 h-4" /><span>Envoyer mon identifiant par email</span></>
                                )}
                              </div>
                            </button>
                          </form>
                        )}
                        <div className="text-center">
                          <button onClick={goToLogin} className="text-white/60 text-[11px] hover:text-white/90 transition-colors">
                            ← Revenir à la connexion
                          </button>
                        </div>
                      </div>
                    </>
                  ) : (
                    <>
                      {/* Vue : Changement de mot de passe obligatoire */}
                      <div className="px-10 py-10">
                        <div className="mb-6 p-3 rounded-xl bg-brand/10 border border-brand/20 flex items-start gap-3">
                          <AlertCircle className="w-4 h-4 text-brand flex-shrink-0 mt-0.5" />
                          <p className="text-brand/80 text-xs">
                            Votre mot de passe provisoire doit être changé avant d'accéder au système.
                          </p>
                        </div>
                        <form onSubmit={handlePasswordChange} className="space-y-6">
                          <div className="space-y-2.5">
                            <label className="text-white/60 text-[11px] uppercase tracking-wider font-medium flex items-center gap-2">
                              <Key size={12} />Nouveau mot de passe
                            </label>
                            <div className="relative group">
                              <input aria-label="Nouveau mot de passe"
                                type={showNewPassword ? 'text' : 'password'}
                                autoComplete="new-password"
                                value={newPassword}
                                onChange={(e) => setNewPassword(e.target.value)}
                                className="w-full bg-white/5 border border-white/10 rounded-xl py-3 px-5 pl-12 pr-12 text-white text-base placeholder-white/35 focus:border-brand/60 focus:ring-2 focus:ring-brand/25 focus:bg-white/10 transition-all outline-none"
                                placeholder="Minimum 8 caractères"
                                required
                                minLength={8}
                              />
                              <Lock className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-white/40 group-focus-within:text-brand transition-colors" />
                              <button type="button" aria-label={showNewPassword ? 'Masquer le nouveau mot de passe' : 'Afficher le nouveau mot de passe'} onClick={() => setShowNewPassword(!showNewPassword)} className="absolute right-4 top-1/2 -translate-y-1/2 text-white/55 hover:text-white/90 transition-colors">
                                {showNewPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                              </button>
                            </div>
                            {newPassword.length > 0 && (
                              <div className="flex gap-1 mt-1">
                                {[...Array(4)].map((_, i) => (
                                  <div key={i} className={`h-1 flex-1 rounded-full transition-all duration-300 ${
                                    newPassword.length >= (i + 1) * 3
                                      ? i < 1 ? 'bg-danger/30' : i < 2 ? 'bg-brand/30' : i < 3 ? 'bg-brand/30' : 'bg-success/30'
                                      : 'bg-white/10'
                                  }`} />
                                ))}
                              </div>
                            )}
                          </div>
                          <div className="space-y-2.5">
                            <label className="text-white/60 text-[11px] uppercase tracking-wider font-medium flex items-center gap-2">
                              <Key size={12} />Confirmer le mot de passe
                            </label>
                            <div className="relative group">
                              <input aria-label="Confirmer le mot de passe"
                                type="password"
                                autoComplete="new-password"
                                value={confirmPassword}
                                onChange={(e) => setConfirmPassword(e.target.value)}
                                className="w-full bg-white/5 border border-white/10 rounded-xl py-3 px-5 pl-12 text-white text-base placeholder-white/35 focus:border-brand/60 focus:ring-2 focus:ring-brand/25 focus:bg-white/10 transition-all outline-none"
                                placeholder="Répétez le mot de passe"
                                required
                              />
                              <Lock className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-white/40 group-focus-within:text-brand transition-colors" />
                              {confirmPassword.length > 0 && (
                                <div className="absolute right-4 top-1/2 -translate-y-1/2">
                                  {newPassword === confirmPassword
                                    ? <CheckCircle2 className="w-4 h-4 text-success" />
                                    : <XCircle className="w-4 h-4 text-danger" />
                                  }
                                </div>
                              )}
                            </div>
                          </div>
                          {passwordError && (
                            <div className="p-3 rounded-xl bg-danger/10 border border-danger/20 flex items-start gap-3">
                              <AlertCircle className="w-4 h-4 text-danger flex-shrink-0 mt-0.5" />
                              <p className="text-danger/80 text-xs">{passwordError}</p>
                            </div>
                          )}
                          <button type="submit" disabled={passwordChanging} className="relative w-full group pt-2">
                            <div className="absolute -inset-0.5 bg-gradient-to-r from-brand to-warning rounded-xl blur opacity-75 group-hover:opacity-100 transition duration-300" />
                            <div className="relative flex items-center justify-center gap-3 bg-gradient-to-r from-brand to-warning rounded-xl py-4 px-6 text-brand-foreground font-semibold text-base overflow-hidden group-hover:scale-[1.02] transition-transform">
                              {passwordChanging ? (
                                <><div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" /><span>Enregistrement...</span></>
                              ) : (
                                <><Key className="w-5 h-5" /><span>Définir mon mot de passe</span><ArrowRight className="w-5 h-5" /></>
                              )}
                            </div>
                          </button>
                        </form>
                      </div>
                    </>
                  )}

                  {/* Footer carte */}
                  <div className="px-10 pb-8 text-center border-t border-white/10 pt-6">
                    <p className="text-white/50 text-[11px] tracking-wide">
                      Code d'accès temporaire fourni par l'ANACIM
                    </p>
                    <div className="mt-4 px-3 py-2 rounded-full border border-white/10 inline-flex items-center gap-2" style={{ background: 'rgba(255,255,255,0.03)' }}>
                      <img src="/logo-aerorisq-dark.png" alt="AERORISQ IA — SGDA · ANACIM" className="h-5 w-auto" />
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Footer centré avec animation */}
        <div className="relative z-10 py-6 text-center animate-fade-up" style={{ animationDelay: '0.5s' }}>
          <div className="flex items-center justify-center gap-4 text-white/45 text-xs tracking-wide">
            <span>© ANACIM Sénégal</span>
            <span className="w-1 h-1 rounded-full bg-white/20" />
            <span>Version 5.0</span>
            <span className="w-1 h-1 rounded-full bg-white/20" />
            <span>Mai 2026</span>
          </div>
          <p className="text-white/40 text-[11px] mt-2 font-mono">
            Système de Gestion des Aérodromes — Tous droits réservés
          </p>
        </div>
      </div>
    </div>
  )
}

// ============================================================
// CHARGEMENT DES MODULES (lazy loading)
// ============================================================

type PermissionsEntry = { all?: boolean; modules?: string[]; readOnly?: boolean; writeModules?: string[] }

type AnyModule = React.ComponentType<{ user: AuthUser; userRole?: string }> & Record<string, unknown>

function resolveModule(mod: Record<string, unknown>, exportName: string): { default: AnyModule } {
  const named = mod[exportName] as AnyModule | undefined
  const defaultExport = mod.default as AnyModule | undefined
  return { default: (named || defaultExport) as AnyModule }
}

const MODULES = {
  dashboard: lazy(() => import('@/components/modules/dashboard/DashboardModule').then((m) => resolveModule(m, 'DashboardModule'))),
  aerodromes: lazy(() => import('@/components/modules/aerodromes/AerodromesModule').then((m) => resolveModule(m, 'AerodromesModule'))),
  certification: lazy(() => import('@/components/modules/certification/CertificationModule').then((m) => resolveModule(m, 'CertificationModule'))),
  homologation: lazy(() => import('@/components/modules/homologation/HomologationModule').then((m) => resolveModule(m, 'HomologationModule'))),
  planning: lazy(() => import('@/components/modules/planning/PlanningModule').then((m) => resolveModule(m, 'PlanningModule'))),
  surveillance: lazy(() => import('@/components/modules/surveillance/SurveillanceModule').then((m) => resolveModule(m, 'SurveillanceModule'))),
  'plans-actions': lazy(() => import('@/components/modules/plans-actions/PlansActionsModule').then((m) => resolveModule(m, 'PlansActionsModule'))),
  'usoap-aga': lazy(() => import('@/components/modules/usoap-aga/UsoapAgaModule').then((m) => resolveModule(m, 'UsoapAgaModule'))),
  registres: lazy(() => import('@/components/modules/registres/RegistresModule').then((m) => resolveModule(m, 'RegistresModule'))),
  dossiers: lazy(() => import('@/components/modules/dossiers/DossiersModule').then((m) => resolveModule(m, 'DossiersModule'))),
  formation: lazy(() => import('@/components/modules/formation/FormationModule').then((m) => resolveModule(m, 'FormationModule'))),
  kit: lazy(() => import('@/components/modules/kit-inspecteur/KitInspecteurModule').then((m) => resolveModule(m, 'KitInspecteurModule'))),
  evenements: lazy(() => import('@/components/modules/evenements/EvenementsModule').then((m) => resolveModule(m, 'EvenementsModule'))),
  enquetes: lazy(() => import('@/components/modules/enquetes/EnquetesModule').then((m) => resolveModule(m, 'EnquetesModule'))),
  messagerie: lazy(() => import('@/components/modules/messagerie/MessagerieModule').then((m) => resolveModule(m, 'MessagerieModule'))),
  risque: lazy(() => import('@/components/modules/profil-risque/RisqueModule').then((m) => resolveModule(m, 'RisqueModule'))),
  signatures: lazy(() => import('@/components/modules/signatures/SignaturesModule').then((m) => resolveModule(m, 'SignaturesModule'))),
  charge: lazy(() => import('@/components/modules/charge-travail/ChargeTravailModule').then((m) => resolveModule(m, 'ChargeTravailModule'))),
  utilisateurs: lazy(() => import('@/components/modules/utilisateurs/UtilisateursModule').then((m) => resolveModule(m, 'UtilisateursModule'))),
  codes: lazy(() => import('@/components/modules/codes-acces/CodesAccesModule').then((m) => resolveModule(m, 'CodesAccesModule'))),
  audit: lazy(() => import('@/components/modules/audit/AuditModule').then((m) => resolveModule(m, 'AuditModule'))),
  parametres: lazy(() => import('@/components/modules/parametres/ParametresModule').then((m) => resolveModule(m, 'ParametresModule'))),
  'operator-dashboard': lazy(() => import('@/components/modules/portail-exploitant/OperatorDashboardModule').then((m) => resolveModule(m, 'OperatorDashboardModule'))),
  'dg-operator-dashboard': lazy(() => import('@/components/modules/portail-exploitant/DgOperatorDashboardModule').then((m) => resolveModule(m, 'DgOperatorDashboardModule'))),
  'operator-situation-securite': lazy(() => import('@/components/modules/portail-exploitant/SituationSecuriteModule').then((m) => resolveModule(m, 'SituationSecuriteModule'))),
  'operator-conformite-echeances': lazy(() => import('@/components/modules/portail-exploitant/ConformiteEcheancesModule').then((m) => resolveModule(m, 'ConformiteEcheancesModule'))),
  'operator-impact-decisions': lazy(() => import('@/components/modules/portail-exploitant/ImpactDecisionsModule').then((m) => resolveModule(m, 'ImpactDecisionsModule'))),
  'operator-ecarts': lazy(() => import('@/components/modules/portail-exploitant/OperatorEcartsModule').then((m) => resolveModule(m, 'OperatorEcartsModule'))),
  'operator-planning': lazy(() => import('@/components/modules/portail-exploitant/OperatorPlanningModule').then((m) => resolveModule(m, 'OperatorPlanningModule'))),
  'operator-self-assessment': lazy(() => import('@/components/modules/portail-exploitant/OperatorSelfAssessment').then((m) => resolveModule(m, 'OperatorSelfAssessment'))),
  'operator-evenements': lazy(() => import('@/components/modules/portail-exploitant/OperatorEvenementsModule').then((m) => resolveModule(m, 'OperatorEvenementsModule'))),
  'operator-documentations': lazy(() => import('@/components/modules/portail-exploitant/OperatorKitModule').then((m) => resolveModule(m, 'OperatorKitModule'))),
  'operator-enquetes': lazy(() => import('@/components/modules/portail-exploitant/OperatorEnquetesModule').then((m) => resolveModule(m, 'OperatorEnquetesModule'))),
  'operator-messagerie': lazy(() => import('@/components/modules/portail-exploitant/OperatorMessagerie').then((m) => resolveModule(m, 'OperatorMessagerie'))),
  'operator-certification': lazy(() => import('@/components/modules/portail-exploitant/OperatorCertificationModule').then((m) => resolveModule(m, 'OperatorCertificationModule'))),
  'operator-homologation': lazy(() => import('@/components/modules/portail-exploitant/OperatorHomologationModule').then((m) => resolveModule(m, 'OperatorHomologationModule'))),
  'operator-archives': lazy(() => import('@/components/modules/portail-exploitant/OperatorArchivesModule').then((m) => resolveModule(m, 'OperatorArchivesModule'))),
  'dg-dashboard': lazy(() => import('@/components/modules/dashboard/DgDashboardModule').then((m) => resolveModule(m, 'DgDashboardModule'))),
  'dg-pilotage-securite': lazy(() => import('@/components/modules/dashboard/PilotageSecuriteModule').then((m) => resolveModule(m, 'PilotageSecuriteModule'))),
  'dg-conformite-controle': lazy(() => import('@/components/modules/dashboard/ConformiteControleModule').then((m) => resolveModule(m, 'ConformiteControleModule'))),
  'dg-decisions-impact': lazy(() => import('@/components/modules/dashboard/DecisionsImpactModule').then((m) => resolveModule(m, 'DecisionsImpactModule'))),
  'dg-usoap-aga': lazy(() => import('@/components/modules/usoap-aga/dg/DgUsoapAgaModule').then((m) => resolveModule(m, 'DgUsoapAgaModule'))),
  'guest-dashboard': lazy(() => import('@/components/modules/dashboard/GuestDashboardModule').then((m) => resolveModule(m, 'GuestDashboardModule'))),
  'admin-dashboard': lazy(() => import('@/components/modules/dashboard/AdminDashboardModule').then((m) => resolveModule(m, 'AdminDashboardModule'))),
  'staff-dashboard': lazy(() => import('@/components/modules/portail-exploitant/StaffDashboardModule').then((m) => resolveModule(m, 'StaffDashboardModule'))),
  'ml-monitoring': lazy(() => import('@/components/modules/ml-monitoring/MLMonitoringModule').then((m) => resolveModule(m, 'MLMonitoringModule'))),
  agents: lazy(() => import('@/components/modules/agents/AgentsModule').then((m) => resolveModule(m, 'AgentsModule'))),
} as Record<string, React.LazyExoticComponent<React.ComponentType<{ user: AuthUser; userRole?: string }>>>

// Planifie un travail non critique après le rendu (ne retarde jamais l'affichage).
function planifierApresRendu(tache: () => void, delaiMs = 300): void {
  if (typeof window === 'undefined') return
  const w = window as unknown as { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number }
  if (typeof w.requestIdleCallback === 'function') {
    w.requestIdleCallback(tache, { timeout: Math.max(delaiMs, 1200) })
  } else {
    setTimeout(tache, delaiMs)
  }
}

let templatesPlanifies = false
function planifierChargementTemplates(): void {
  if (templatesPlanifies) return
  templatesPlanifies = true
  planifierApresRendu(() => {
    import('@/lib/services/checklistTemplateService')
      .then(({ loadTemplatesFromSupabase }) => { loadTemplatesFromSupabase().catch(() => {}) })
      .catch(() => {})
  }, 500)
}

export default function Page() {
  const user = useAppStore(s => s.user)
  const setUser = useAppStore(s => s.setUser)
  const activeModule = useAppStore(s => s.activeModule)
  const setActiveModule = useAppStore(s => s.setActiveModule)
  const activeDepartement = useAppStore(s => s.activeDepartement)
  const [showWelcome, setShowWelcome] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [hydrationDone, setHydrationDone] = useState(false)
  const [landingSplash, setLandingSplash] = useState(false)
  const hasSyncedRef = useRef(false)

  // Attendre la fin de la réhydratation Zustand avant de charger Supabase.
  // IMPORTANT : si un utilisateur est déjà présent dans Zustand (persist),
  // on passe syncing=true dans le MÊME batch que hydrationDone=true pour éviter
  // qu'AppShell ne s'affiche un instant avec des données IndexedDB périmées,
  // ce qui provoquerait un « Rendered fewer hooks than expected » dans les modules.
  useEffect(() => {
    const afterHydration = () => {
      // Initialiser le subscriber de notifications (détection automatique
      // des changements de profil risque, certifications, homologations)
      import('@/lib/services/notificationSubscriber').then(m => m.initNotificationSubscriber())

      // Initialiser l'auto-création de surveillance pour les profils critiques
      import('@/lib/services/surveillanceAutoCreator').then(m => m.initSurveillanceAutoCreator())

      // Les templates du Kit Inspecteur (~2 Mo) ne sont plus chargés en
      // concurrence du chargement initial : planifiés après le premier rendu
      // utile (masterChecklists persisté sert de cache immédiat).

      const zustandUser = useAppStore.getState().user
      if (zustandUser) {
        // Déclencher le syncing AVANT de révéler hydrationDone
        // React 18 batch ces deux setState → un seul rendu avec syncing=true
        setSyncing(true)
      }
      setHydrationDone(true)
    }
    if (useAppStore.persist.hasHydrated()) {
      afterHydration()
      return
    }
    const unsub = useAppStore.persist.onFinishHydration(afterHydration)
    return unsub
  }, [])

  const handleSyncData = useCallback(async (u: AuthUser) => {
    setSyncing(true)
    try {
      // Garde-fou session : sans JWT Supabase valide, PostgREST répond en rôle
      // « anon » et la RLS renvoie 0 ligne. L'application restait alors
      // « connectée » (utilisateur persisté) tout en vidant le store : tous les
      // écrans apparaissaient sans données. On vérifie donc la session AVANT de
      // charger, et on renvoie vers l'écran de connexion si elle a expiré.
      const { data: { session } } = await supabase.auth.getSession()
      const expireBientot = !session
        || (typeof session.expires_at === 'number' && session.expires_at * 1000 <= Date.now() + 30_000)
      if (expireBientot) {
        const { data: refreshed } = await supabase.auth.refreshSession()
        if (!refreshed.session) {
          if (typeof window !== 'undefined') localStorage.removeItem('sgda_user')
          setUser(null)
          return
        }
      }

      const { data, error } = await loadInitialData(u.id, u.role, { acces_temporaire: u.acces_temporaire })
      if (error) {
        // Silencieux en production
      } else if (data) {
        const aeroCount = data.aerodromes?.length ?? 0
        const survCount = data.surveillances?.length ?? 0
        const ecartCount = data.ecarts?.length ?? 0
        const formCount = data.formations?.length ?? 0
        // Fusionner les inspecteurs existants (indexedDB) avec ceux de Supabase
        // Déduplication par id, puis email, puis matricule (rétrocompatibilité ID auto-généré)
          // Fusions local-prime : voir lib/hydratation.ts (le local
          // IndexedDB, créé hors-ligne, prime ; Supabase complète).
          const mergedInspecteurs = fusionnerInspecteurs(
            useAppStore.getState().inspecteurs, data.inspecteurs)

          const existingMessages = useAppStore.getState().messages || []
          const mergedDossiers = fusionnerParId(
            useAppStore.getState().dossiers, data.dossiers)
          // Événements : le serveur fait foi pour l'exhaustivité (sinon un poste
          // ne voit jamais les déclarations d'un autre), le local prime en cas
          // de conflit sur une même ligne.
          const mergedEvenements = fusionnerParId(
            useAppStore.getState().evenements, data.evenements || [])
          // Présences + audit : même règle (le serveur complète, le local prime).
          const mergedPresence = fusionnerParId(
            useAppStore.getState().fichesPresence, data.fichesPresence || [])
          const mergedAudit = fusionnerParId(
            useAppStore.getState().auditLogs, data.auditLogs || [])
          const mergedRegistre = fusionnerParId(
            useAppStore.getState().registreEntries, data.registreEntries)
          const mergedExemptions = fusionnerParId(
            useAppStore.getState().exemptions, data.exemptions)
          const mergedDelegations = fusionnerParId(
            useAppStore.getState().delegations, data.delegations)
          const mergedEnquetes = fusionnerEnquetes(
            useAppStore.getState().enquetes, data.enquetes)
          const mergedReponses = fusionnerParId(
            useAppStore.getState().reponsesEnquetes, data.reponsesEnquetes)
          // Mémoire checklist : le local prime (apprentissage du poste),
          // Supabase complète (mutualisation inter-postes).
          const mergedMemory = fusionnerParId(
            useAppStore.getState().checklistMemoryRecords, data.checklistMemory)
          const mergedUtilisateurs = fusionnerUtilisateurs(
            useAppStore.getState().utilisateurs, data.utilisateurs)
          // Données allégées au démarrage : conserver les champs lourds déjà
          // en cache local (checklist_hierarchy persistée, rapport_html déjà
          // chargé) en attendant l'hydratation en arrière-plan.
          const mergedSurveillances = fusionnerSurveillancesLegere(
            data.surveillances,
            useAppStore.getState().surveillances,
          )
          const { hierarchyFromDb, itemsFromDb } = rehydraterChecklists(mergedSurveillances)
          const existingHierarchy = useAppStore.getState().checklistHierarchy || {}
          const existingItems = useAppStore.getState().checklistItems || {}
          useAppStore.setState({
             aerodromes: data.aerodromes || [],
             surveillances: mergedSurveillances,
             checklistHierarchy: { ...hierarchyFromDb, ...existingHierarchy },
             checklistItems: { ...itemsFromDb, ...existingItems },
             ecarts: data.ecarts || [],
            evenements: mergedEvenements,
            fichesPresence: mergedPresence,
            auditLogs: mergedAudit,
             dossiers: mergedDossiers,
             utilisateurs: mergedUtilisateurs,
           plannings: data.plannings || [],
           certifications: data.certifications || [],
           homologations: data.homologations || [],
           profilsRisque: data.profilsRisque ? Object.fromEntries(data.profilsRisque.map(p => [p.aerodrome_id, p])) : {},
           notifications: data.notifications || [],
           codesAcces: data.codesAcces || [],
           formations: data.formations || [],
           inspecteurs: mergedInspecteurs,
           competences: data.competences || [],
           kitDocuments: data.kitDocuments || [],
           messages: data.messages && data.messages.length > 0 ? data.messages : existingMessages,
            apiKeys: data.apiKeys || [],
            registreEntries: mergedRegistre,
            exemptions: mergedExemptions,
            delegations: mergedDelegations,
            enquetes: mergedEnquetes,
            reponsesEnquetes: mergedReponses,
            checklistMemoryRecords: mergedMemory,
          })
         // Hydratation non bloquante des champs lourds des surveillances
         // (checklist_hierarchy, rapport_html) une fois l'interface affichée.
         planifierApresRendu(() => {
           void useAppStore.getState().ensureSurveillanceDetails()
         }, 150)
         planifierChargementTemplates()
         if (aeroCount === 0) {
           // Aucun aérodrome — silencieux en production
         }
       }
     } catch (err) {
       // Erreur silencieuse en production
     } finally {
       setSyncing(false)
       // Vérifier les codes d'accès expirés après chaque sync
       const codes = useAppStore.getState().codesAcces
       const now = Date.now()
       codes.forEach(c => {
         if (c.statut === 'actif' && c.expires_at && new Date(c.expires_at).getTime() < now) {
           useAppStore.getState().revoquerCode(c.id)
         }
       })
     }
   }, [setUser])

   // Intervalle de vérification des codes expirés (toutes les 5 min)
   useEffect(() => {
     if (!user) return
     const checkExpiredCodes = () => {
       const codes = useAppStore.getState().codesAcces
       const now = Date.now()
       codes.forEach(c => {
         if (c.statut === 'actif' && c.expires_at && new Date(c.expires_at).getTime() < now) {
           useAppStore.getState().revoquerCode(c.id)
         }
       })
     }
     const intervalId = setInterval(checkExpiredCodes, 5 * 60 * 1000)
     return () => clearInterval(intervalId)
   }, [user])

  // Souscription temps réel — met à jour le store Zustand quand un écart change dans Supabase.
  // Indispensable pour que l'inspecteur voie les PAC soumis sans rafraîchir le navigateur.
  useEffect(() => {
    if (!user) return
    const channel = subscribeToEcarts((payload: any) => {
      const { eventType, new: newEcart, old: oldEcart } = payload
      if (eventType === 'UPDATE' && newEcart) {
        useAppStore.setState(state => ({
          ecarts: state.ecarts.map(e => e.id === newEcart.id ? { ...e, ...sanitizeEcart(newEcart) } : e)
        }))
      } else if (eventType === 'INSERT' && newEcart) {
        useAppStore.setState(state => ({
          ecarts: [sanitizeEcart(newEcart), ...state.ecarts]
        }))
      } else if (eventType === 'DELETE' && oldEcart) {
        useAppStore.setState(state => ({
          ecarts: state.ecarts.filter(e => e.id !== oldEcart.id)
        }))
      }
    })
    return () => { channel.unsubscribe() }
  }, [user])

  // Souscription temps réel certifications
  useEffect(() => {
    if (!user) return
    const channel = subscribeToCertifications((payload: any) => {
      const { eventType, new: newCert, old: oldCert } = payload
      if (eventType === 'INSERT' && newCert) {
        useAppStore.setState(state => ({
          certifications: [...state.certifications, newCert]
        }))
      } else if (eventType === 'UPDATE' && newCert) {
        useAppStore.setState(state => ({
          certifications: state.certifications.map(c => c.id === newCert.id ? { ...c, ...newCert } : c)
        }))
      } else if (eventType === 'DELETE' && oldCert) {
        useAppStore.setState(state => ({
          certifications: state.certifications.filter(c => c.id !== oldCert.id)
        }))
      }
    })
    return () => { channel.unsubscribe() }
  }, [user])

  // Realtime surveillance
  useEffect(() => {
    if (!user) return
    const channel = subscribeToSurveillances((payload: any) => {
      const { eventType, new: s, old: o } = payload
      if (eventType === 'UPDATE' && s) {
        useAppStore.setState(state => ({
          surveillances: state.surveillances.map(sv => sv.id === s.id ? { ...sv, ...s } : sv)
        }))
      } else if (eventType === 'INSERT' && s) {
        useAppStore.setState(state => ({ surveillances: [s, ...state.surveillances] }))
      } else if (eventType === 'DELETE' && o) {
        useAppStore.setState(state => ({ surveillances: state.surveillances.filter(sv => sv.id !== o.id) }))
      }
    })
    return () => { channel.unsubscribe() }
  }, [user])

  // Realtime notifications
  useEffect(() => {
    if (!user) return
    const channel = subscribeToNotifications(user.id, (payload: any) => {
      if (payload.eventType === 'INSERT' && payload.new) {
        useAppStore.setState(state => {
          // Dédupliquer l'écho (la notif créée localement revient via realtime
          // avec un autre id) et insérer en tête : le panneau n'affiche que
          // les 50 premières, un append enterrait les arrivées en direct.
          if (state.notifications.some(n => n.id === payload.new.id)) return state
          return {
            notifications: [payload.new, ...state.notifications],
            unreadCount: state.unreadCount + 1,
          }
        })
      }
    })
    return () => { channel.unsubscribe() }
  }, [user])

  // Realtime messages
  useEffect(() => {
    if (!user) return
    const channel = subscribeToMessages(user.id, (payload: any) => {
      if (payload.eventType === 'INSERT' && payload.new) {
        useAppStore.setState(state => {
          if (state.messages.some(m => m.id === payload.new.id)) return state
          return { messages: [payload.new, ...state.messages] }
        })
      }
    })
    return () => { channel.unsubscribe() }
  }, [user])

  // Realtime evenements
  useEffect(() => {
    if (!user) return
    const channel = subscribeToEvenements((payload: any) => {
      const { eventType, new: e, old: o } = payload
      if (eventType === 'UPDATE' && e) {
        useAppStore.setState(state => ({
          evenements: (state.evenements || []).map(ev => ev.id === e.id ? { ...ev, ...e } : ev)
        }))
      } else if (eventType === 'INSERT' && e) {
        useAppStore.setState(state => ({ evenements: [e, ...(state.evenements || [])] }))
      } else if (eventType === 'DELETE' && o) {
        useAppStore.setState(state => ({ evenements: (state.evenements || []).filter(ev => ev.id !== o.id) }))
      }
    })
    return () => { channel.unsubscribe() }
  }, [user])

  // Realtime générique (délégations, plannings, homologations, exemptions,
  // enquêtes) : sans lui, le changement d'un autre poste n'apparaît qu'au
  // rechargement (« terminé ici, en cours ailleurs »).
  useEffect(() => {
    if (!user) return
    const tables: Array<{ table: string; cle: 'delegations' | 'plannings' | 'homologations' | 'exemptions' | 'enquetes' }> = [
      { table: 'delegations', cle: 'delegations' },
      { table: 'plannings', cle: 'plannings' },
      { table: 'homologations', cle: 'homologations' },
      { table: 'exemptions', cle: 'exemptions' },
      { table: 'enquetes', cle: 'enquetes' },
    ]
    const channels = tables.map(({ table, cle }) =>
      subscribeToTable(table, (payload: any) => {
        const { eventType, new:row, old } = payload
        if (eventType === 'UPDATE' && row) {
          useAppStore.setState((state: any) => ({
            [cle]: (state[cle] || []).map((r: any) => r.id === row.id ? { ...r, ...row } : r),
          }))
        } else if (eventType === 'INSERT' && row) {
          useAppStore.setState((state: any) => {
            const liste = state[cle] || []
            if (liste.some((r: any) => r.id === row.id)) return state
            return { [cle]: [row, ...liste] }
          })
        } else if (eventType === 'DELETE' && old) {
          useAppStore.setState((state: any) => ({
            [cle]: (state[cle] || []).filter((r: any) => r.id !== old.id),
          }))
        }
      }),
    )
    return () => { channels.forEach(c => c.unsubscribe()) }
  }, [user])

  useEffect(() => {
    if (!hydrationDone || hasSyncedRef.current) return
    hasSyncedRef.current = true

    if (user) {
      // Utilisateur déjà présent dans Zustand persist → sync Supabase quand même
      // pour garantir des données fraîches et cohérentes (évite "fewer hooks")
      handleSyncData(user)
    } else {
      // Pas d'utilisateur Zustand → vérifier localStorage
      const stored = typeof window !== 'undefined' ? localStorage.getItem('sgda_user') : null
      if (stored) {
        try {
          const u = JSON.parse(stored) as AuthUser
          setUser(u)
          handleSyncData(u)
        } catch {
          localStorage.removeItem('sgda_user')
        }
      }
    }
  }, [user, hydrationDone, setUser, handleSyncData])

  // Pendant l'hydratation Zustand (< 200 ms) on masque le flash LoginForm
  if (!hydrationDone) {
    return <TakeoffSplash />
  }

  if (!user) {
    return (
      <>
        <LoginForm onLoginSuccess={(u) => {
          setLandingSplash(false)
          setUser(u)
          if (typeof window !== 'undefined') localStorage.setItem('sgda_user', JSON.stringify(u))
          // Exploitants : toujours atterrir sur le tableau de bord à la connexion
          // (sans ça, le dernier module visité persisté rouvre l'ancienne page).
          if (['dg_operator', 'focal_operator', 'staff_operator'].includes(u.role)) {
            setActiveModule('dashboard')
          }
          if (u.acces_temporaire?.type === 'expert_externe') {
            setActiveModule('surveillance')
          }
          setShowWelcome(true)
          handleSyncData(u)
        }} />
        {landingSplash && (
          <TakeoffSplash mode="landing" onComplete={() => setLandingSplash(false)} />
        )}
      </>
    )
  }

  // Synchronisation Supabase en cours → animation de décollage
  if (syncing) {
    return <TakeoffSplash />
  }

  const handleLogout = () => {
    // La session est fermée immédiatement ; l'animation d'atterrissage est
    // purement visuelle et peut être interrompue sans remettre la session.
    if (typeof window !== 'undefined') {
      localStorage.removeItem('sgda_user')
      // Le dernier module visité est mémorisé : sans ça, le compte suivant
      // hérite d'un module qui ne correspond pas à son rôle.
      localStorage.removeItem('sgda-last-module')
    }
    // Déconnecte aussi la session Supabase Auth : sinon un JWT encore valide
    // reste en localStorage et le poste continue de lire les données (RLS) alors
    // que l'utilisateur croit être déconnecté.
    void supabase.auth.signOut().catch(() => undefined)
    setShowWelcome(false)
    setLandingSplash(true)
    setUser(null)
    // Remet le module courant sur le tableau de bord : sinon l'écran d'accueil
    // du compte suivant serait celui du compte précédent.
    useAppStore.getState().setActiveModule('dashboard')
  }

  return (
    <>
      {showWelcome && user.role === 'admin' ? (
        <AdminPortal user={user} onEnter={() => setShowWelcome(false)} />
      ) : (
        <>
          {showWelcome && <WelcomeToast user={user} onClose={() => setShowWelcome(false)} />}
          <AppShell user={user} onLogout={handleLogout}>
            {activeDepartement === 'DNA' ? (
              <AerorisqDNAState moduleKey={activeModule} />
            ) : (
              <ActiveModuleRenderer moduleKey={activeModule} user={user} />
            )}
          </AppShell>
        </>
      )}
    </>
  )
}

function WelcomeToast({ user, onClose }: { user: AuthUser; onClose: () => void }) {
  useEffect(() => {
    const timer = setTimeout(onClose, 5000)
    return () => clearTimeout(timer)
  }, [onClose])

  const estExpertTemporaire = user.acces_temporaire?.type === 'expert_externe'
  const messages: Record<string, string> = {
    admin: `Accès administrateur — Tous modules disponibles.`,
    inspector: `Inspecteur — Bon retour.`,
    dg_anacim: `Vue stratégique nationale disponible.`,
    dg_operator: `Portail Direction — Bienvenue.`,
    focal_operator: `Portail Exploitant — Bienvenue.`,
    staff_operator: `Mode consultation — Bienvenue.`,
    guest: `Mode consultation publique.`,
  }

  return (
    <div className="fixed top-20 right-6 z-[9999] animate-slide-right">
      <div className="bg-gradient-to-r from-brand to-warning text-brand-foreground rounded-2xl shadow-2xl px-5 py-4 flex items-center gap-3 min-w-[300px] border border-white/20 backdrop-blur-sm">
        <div className="w-10 h-10 bg-white/20 rounded-full flex items-center justify-center animate-pulse">
          <Plane className="w-5 h-5" />
        </div>
        <div>
          <p className="font-semibold text-sm">Bienvenue, {user.prenom} {user.nom}</p>
          <p className="text-xs text-white">
            {estExpertTemporaire
              ? 'Expert externe — accès temporaire de mission actif.'
              : (messages[user.role] || 'Connecté avec succès')}
          </p>
        </div>
      </div>
    </div>
  )
}

const DASHBOARD_BY_ROLE: Record<string, string> = {
  admin: 'admin-dashboard',
  inspector: 'dashboard',
  dg_anacim: 'dg-dashboard',
  dg_operator: 'dg-operator-dashboard',
  focal_operator: 'operator-dashboard',
  staff_operator: 'staff-dashboard',
  guest: 'guest-dashboard',
}

class ChunkErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean }> {
  constructor(props: { children: ReactNode }) {
    super(props)
    this.state = { hasError: false }
  }
  static getDerivedStateFromError() {
    return { hasError: true }
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="flex items-center justify-center min-h-[60vh]">
          <div className="text-center p-8 max-w-md">
            <div className="w-24 h-24 mx-auto mb-6 rounded-full bg-warning/10 flex items-center justify-center">
              <AlertCircle className="w-12 h-12 text-warning" />
            </div>
            <h2 className="text-2xl font-bold text-foreground mb-2">Échec de chargement</h2>
            <p className="text-muted mb-4">Le module n'a pas pu être chargé. Un rechargement de la page peut résoudre le problème.</p>
            <button className="btn btn-primary" onClick={() => window.location.reload()}>
              Recharger la page
            </button>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}

function ActiveModuleRenderer({ moduleKey, user }: { moduleKey: string; user: AuthUser }) {
  const estExpertTemporaire = user.acces_temporaire?.type === 'expert_externe'
  const resolvedKey = estExpertTemporaire
    ? 'surveillance'
    : moduleKey === 'dashboard' ? (DASHBOARD_BY_ROLE[user.role] ?? 'dashboard') : moduleKey
  const modulesDesactives = useModulesDesactives()

  /**
   * Le dernier module ouvert est mémorisé dans localStorage, tous comptes
   * confondus. Après un changement de compte, ce module peut ne pas être
   * autorisé pour le nouveau rôle : « Retour à l'accueil » rechargeait «/»
   * qui restaurait le MÊME module interdit → boucle sans issue.
   * On repart donc explicitement sur le tableau de bord (toujours autorisé).
   */
  const retourAccueil = () => {
    try { localStorage.setItem('sgda-last-module', 'dashboard') } catch { /* stockage indisponible */ }
    window.location.href = '/'
  }

  const perms = PERMISSIONS[user.role] as PermissionsEntry
  // L'espace « Pilotage stratégique USOAP CMA – AGA » est réservé au rôle DG ANACIM
  // (l'admin utilise le module opérationnel `usoap-aga`). Cette garde couvre aussi
  // un éventuel `activeModule` restauré depuis localStorage.
  const estEspaceDgUsoap = resolvedKey === 'dg-usoap-aga' || moduleKey === 'dg-usoap-aga'
  const aAccesDgUsoap = !estEspaceDgUsoap || user.role === 'dg_anacim'
  const hasAccess = aAccesDgUsoap && (estExpertTemporaire
    ? (moduleKey === 'surveillance' || moduleKey === 'dashboard')
    : (perms.all === true || moduleKey === 'dashboard' ||
      (perms.modules && perms.modules.includes(resolvedKey)) ||
      (perms.modules && perms.modules.includes(moduleKey))))

  if (!hasAccess) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <div className="text-center p-8 max-w-md">
          <div className="w-24 h-24 mx-auto mb-6 rounded-full bg-danger/10 flex items-center justify-center">
            <AlertCircle className="w-12 h-12 text-danger" />
          </div>
          <h2 className="text-2xl font-bold text-foreground mb-2">Accès refusé</h2>
          <p className="text-muted">Vous n'avez pas la permission d'accéder à ce module.</p>
          <Button className="mt-6 btn-primary" onClick={retourAccueil}>
            Retour à l'accueil
          </Button>
        </div>
      </div>
    )
  }

  if (modulesDesactives.includes(resolvedKey)) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <div className="text-center p-8 max-w-md">
          <div className="w-24 h-24 mx-auto mb-6 rounded-full bg-warning/10 flex items-center justify-center">
            <AlertCircle className="w-12 h-12 text-warning" aria-hidden="true" />
          </div>
          <h2 className="text-2xl font-bold text-foreground mb-2">Module désactivé</h2>
          <p className="text-muted">
            Ce module optionnel a été désactivé par l’administrateur dans les paramètres de l’organisation.
          </p>
          <Button className="mt-6 btn-primary" onClick={retourAccueil}>
            Retour à l&apos;accueil
          </Button>
        </div>
      </div>
    )
  }

  const ModuleComponent = MODULES[resolvedKey]
  if (!ModuleComponent) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <div className="text-center p-8 max-w-md">
          <div className="w-24 h-24 mx-auto mb-6 rounded-full bg-warning/10 flex items-center justify-center">
            <AlertCircle className="w-12 h-12 text-warning" />
          </div>
          <h2 className="text-2xl font-bold text-foreground mb-2">Module introuvable</h2>
          <p className="text-muted">Le module « {resolvedKey} » n'existe pas.</p>
          <Button className="mt-6 btn-primary" onClick={retourAccueil}>
            Retour à l'accueil
          </Button>
        </div>
      </div>
    )
  }

  return (
    <ChunkErrorBoundary>
      <Suspense fallback={<ModuleSkeleton label="Chargement du module…" />}>
        <ModuleComponent key={resolvedKey} user={user} userRole={user.role} />
      </Suspense>
    </ChunkErrorBoundary>
  )
}