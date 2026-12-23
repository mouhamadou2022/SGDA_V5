// components/ui/TakeoffSplash.tsx
// Splash de connexion (décollage) et de déconnexion (atterrissage).
// Scène 3D Three.js chargée à la demande, avec repli 2D automatique.
'use client'

import Image from 'next/image'
import { useCallback, useEffect, useRef, useState, type ComponentType } from 'react'
import type { FlightMode } from './FlightScene3D'

type Scene3DProps = {
  mode: FlightMode
  onReady?: () => void
  onUnavailable?: () => void
  onCycle?: () => void
}

const MESSAGES = [
  'Initialisation du système SGDA…',
  'Chargement des aérodromes du Sénégal…',
  'Synchronisation des données ANACIM…',
  'Chargement des plannings et surveillances…',
  'Vérification des autorisations…',
  'Préparation de votre espace de travail…',
]

const LANDING_MESSAGES = [
  'Clôture de la session sécurisée…',
  'Sauvegarde des données de travail…',
  'Libération des accès ANACIM…',
  'À bientôt sur le réseau SGDA…',
]

// ─── SVG avion — repli 2D si WebGL est indisponible ─────────────────────────
function PlaneSVG() {
  return (
    <svg width="96" height="48" viewBox="0 0 96 48" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <path d="M12 24 Q24 21 58 21 Q76 21 87 24 Q76 27 58 27 Q24 27 12 24Z" fill="#e2e8f0" />
      <path d="M87 24 Q97 24 95 22 Q90 20 85 22 Z" fill="#cbd5e1" />
      <path d="M87 24 Q97 24 95 26 Q90 28 85 26 Z" fill="#cbd5e1" />
      <path d="M78 21 Q84 19 88 21 L86 23 Q81 22 78 23 Z" fill="#f2a33c" opacity="0.85" />
      <path d="M44 22 L22 5 L34 21 Z" fill="#94a3b8" />
      <path d="M44 26 L22 43 L34 27 Z" fill="#94a3b8" />
      <path d="M17 23 L7 15 L17 22 Z" fill="#64748b" />
      <path d="M17 25 L7 33 L17 26 Z" fill="#64748b" />
      <path d="M14 23 L10 11 L20 22 Z" fill="#64748b" />
      <ellipse cx="32" cy="27" rx="9" ry="3.5" fill="#475569" />
      <ellipse cx="23" cy="27" rx="3" ry="2.5" fill="#1e293b" />
      <ellipse cx="24" cy="27" rx="2" ry="1.5" fill="#f2a33c" opacity="0.9" />
      <path d="M22 27 Q16 25 10 27 Q16 29 22 27Z" fill="#ffcd88" opacity="0.35" />
      <line x1="46" y1="27" x2="46" y2="35" stroke="#64748b" strokeWidth="2" strokeLinecap="round" />
      <ellipse cx="46" cy="37" rx="3.5" ry="2.5" fill="#334155" />
      <line x1="32" y1="30" x2="32" y2="37" stroke="#64748b" strokeWidth="1.5" strokeLinecap="round" />
      <ellipse cx="32" cy="38.5" rx="2.5" ry="2" fill="#334155" />
      <circle cx="62" cy="24" r="2" fill="#f2a33c" opacity="0.5" />
      <circle cx="70" cy="24" r="2" fill="#f2a33c" opacity="0.5" />
    </svg>
  )
}

function supportsWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas')
    return Boolean(canvas.getContext('webgl2') || canvas.getContext('webgl'))
  } catch {
    return false
  }
}

export function TakeoffSplash({ mode = 'takeoff', onComplete }: { mode?: FlightMode; onComplete?: () => void } = {}) {
  const [msgIdx, setMsgIdx] = useState(0)
  const [Scene3D, setScene3D] = useState<ComponentType<Scene3DProps> | null>(null)
  const [sceneReady, setSceneReady] = useState(false)
  const [clearanceKey, setClearanceKey] = useState(0)
  const completedRef = useRef(false)
  const isLanding = mode === 'landing'

  const complete = useCallback(() => {
    if (completedRef.current) return
    completedRef.current = true
    onComplete?.()
  }, [onComplete])

  useEffect(() => {
    let cancelled = false
    const reduce = typeof window !== 'undefined'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reduce || !supportsWebGL()) return
    // Import à la demande : si le chunk échoue (hors-ligne), le repli 2D reste affiché.
    import('./FlightScene3D')
      .then((m) => {
        if (!cancelled) setScene3D(() => m.default)
      })
      .catch(() => {
        if (!cancelled) setScene3D(null)
      })
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    const list = isLanding ? LANDING_MESSAGES : MESSAGES
    const t = setInterval(() => setMsgIdx(i => (i + 1) % list.length), isLanding ? 950 : 1300)
    return () => clearInterval(t)
  }, [isLanding])

  // Atterrissage : l'animation est courte et sautée par Échap ou clic.
  useEffect(() => {
    if (!isLanding || !onComplete) return
    const timer = setTimeout(complete, 3200)
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') complete()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [isLanding, onComplete, complete])

  const messages = isLanding ? LANDING_MESSAGES : MESSAGES
  const clearance = isLanding
    ? 'AERORISQ 350, piste 36, autorisé à l’atterrissage'
    : 'AERORISQ 350, piste 36, autorisé au décollage'

  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      aria-label={isLanding ? 'Déconnexion en cours — atterrissage' : 'Chargement de l’application SGDA'}
      className="ops-dark fixed inset-0 z-[9999] overflow-hidden select-none"
      style={{
        position: 'fixed',
        inset: 0,
        background: 'linear-gradient(160deg, #050810 0%, #070c16 52%, #0a1220 100%)',
        cursor: isLanding ? 'pointer' : 'default',
      }}
      onClick={isLanding ? complete : undefined}
    >
      <style>{`
        @keyframes sgda-plane-takeoff {
          0%   { transform: translateX(-10vw) translateY(0px)   rotate(0deg)   scale(1);   opacity: 1; }
          38%  { transform: translateX(42vw)  translateY(0px)   rotate(0deg)   scale(1);   opacity: 1; }
          56%  { transform: translateX(58vw)  translateY(-8vh)  rotate(-14deg) scale(1);   opacity: 1; }
          78%  { transform: translateX(84vw)  translateY(-34vh) rotate(-20deg) scale(0.72); opacity: 0.7; }
          96%  { transform: translateX(112vw) translateY(-62vh) rotate(-24deg) scale(0.4); opacity: 0; }
          97%  { transform: translateX(-10vw) translateY(0px)   rotate(0deg)   scale(1);   opacity: 0; }
          100% { transform: translateX(-10vw) translateY(0px)   rotate(0deg)   scale(1);   opacity: 1; }
        }
        @keyframes sgda-plane-landing {
          0%   { transform: translateX(112vw) translateY(-55vh) rotate(-18deg) scale(0.42); opacity: 0; }
          18%  { opacity: 0.9; }
          64%  { transform: translateX(48vw)  translateY(-8vh)  rotate(-8deg)  scale(0.9);  opacity: 1; }
          82%  { transform: translateX(26vw)  translateY(0px)   rotate(0deg)   scale(1);    opacity: 1; }
          100% { transform: translateX(-18vw) translateY(0px)   rotate(0deg)   scale(1);    opacity: 1; }
        }
        @keyframes sgda-clearance-in {
          0%   { opacity: 0; transform: translateY(6px); }
          100% { opacity: 1; transform: translateY(0); }
        }
        @keyframes sgda-fadeup {
          from { opacity: 0; transform: translateY(10px); }
          to   { opacity: 1; transform: translateY(0); }
        }
        @keyframes sgda-fadein {
          from { opacity: 0; }
          to   { opacity: 1; }
        }
        @keyframes sgda-progress-bar {
          0%   { width: 4%; }
          55%  { width: 58%; }
          100% { width: 92%; }
        }
        @keyframes sgda-edge-light {
          0%, 100% { opacity: 0.35; }
          50%      { opacity: 1; }
        }
      `}</style>

      {/* Scène 3D plein écran */}
      {Scene3D && (
        <div
          className={`absolute inset-0 transition-opacity duration-700 ${sceneReady ? 'opacity-100' : 'opacity-0'}`}
        >
          <Scene3D
            mode={mode}
            onReady={() => setSceneReady(true)}
            onUnavailable={() => { setScene3D(null); setSceneReady(false) }}
            onCycle={() => setClearanceKey(k => k + 1)}
          />
        </div>
      )}

      {/* Repli 2D : visible tant que la scène 3D n'est pas prête ou sans WebGL */}
      {!sceneReady && (
        <div aria-hidden="true" className="absolute inset-x-0 bottom-[26%] h-[120px]">
          <div
            className="absolute bottom-0 left-0 right-0"
            style={{
              height: '54px',
              background: 'linear-gradient(to bottom, rgba(22,34,52,0.9) 0%, rgba(11,18,32,0.9) 100%)',
              borderTop: '2px solid rgba(255,255,255,0.08)',
              boxShadow: '0 18px 60px rgba(0,0,0,0.45)',
            }}
          />
          <div className="absolute bottom-10 left-[6%] flex gap-2">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} style={{ width: '28px', height: '10px', borderRadius: '3px', background: 'rgba(255,255,255,0.55)' }} />
            ))}
          </div>
          <div className="absolute left-0 right-0 flex gap-8 px-[18%]" style={{ bottom: '22px', overflow: 'hidden' }}>
            {Array.from({ length: 24 }).map((_, i) => (
              <div key={i} style={{ flexShrink: 0, width: '36px', height: '4px', borderRadius: '2px', background: 'rgba(255,255,255,0.22)' }} />
            ))}
          </div>
          <div className="absolute left-0 right-0 flex justify-between px-6" style={{ bottom: '4px' }}>
            {Array.from({ length: 22 }).map((_, i) => (
              <div
                key={i}
                style={{
                  width: '6px', height: '6px', borderRadius: '50%',
                  background: i < 3 || i > 18 ? 'var(--s-accent)' : 'var(--s-ink)',
                  animation: `sgda-edge-light ${1.6 + (i % 4) * 0.25}s ease-in-out infinite`,
                  animationDelay: `${i * 0.09}s`,
                }}
              />
            ))}
          </div>
          <div
            className="absolute font-bold font-mono text-white/25"
            style={{ bottom: '30px', left: '2.5%', fontSize: '22px', letterSpacing: '-0.02em' }}
          >
            36
          </div>
          <div
            style={{
              position: 'absolute',
              bottom: '48px',
              left: 0,
              animation: isLanding
                ? 'sgda-plane-landing 3.2s cubic-bezier(0.3,0,0.7,1) forwards'
                : 'sgda-plane-takeoff 5s cubic-bezier(0.3,0,0.7,1) infinite',
              transformOrigin: 'center center',
            }}
          >
            <PlaneSVG />
          </div>
        </div>
      )}

      {/* Voile de lisibilité */}
      <div
        aria-hidden="true"
        className="absolute inset-0 pointer-events-none"
        style={{
          background: 'linear-gradient(to bottom, rgba(5,8,16,0.52) 0%, rgba(5,8,16,0.08) 34%, rgba(5,8,16,0.18) 60%, rgba(5,8,16,0.86) 100%)',
        }}
      />

      {/* Grille radar discrète */}
      <div
        aria-hidden="true"
        className="absolute inset-0 pointer-events-none opacity-60"
        style={{
          backgroundImage: 'radial-gradient(circle at 1px 1px, rgba(242,163,60,0.05) 1px, transparent 1px)',
          backgroundSize: '52px 52px',
          maskImage: 'radial-gradient(900px 520px at 50% 28%, black 0%, transparent 80%)',
          WebkitMaskImage: 'radial-gradient(900px 520px at 50% 28%, black 0%, transparent 80%)',
        }}
      />

      {/* Contenu superposé */}
      <div className="relative z-10 flex h-full flex-col items-center px-6 pt-8 pb-7">

        {/* ── Marque ─────────────────────────────────────────────────────── */}
        <div className="flex flex-col items-center text-center" style={{ animation: 'sgda-fadeup 0.7s ease-out both' }}>
          <div className="mb-4 rounded-2xl overflow-hidden shadow-2xl" style={{ filter: 'drop-shadow(0 0 24px rgba(242,163,60,0.38))' }}>
            <Image
              src="/icon-192.png"
              alt="AERORISQ — SGDA ANACIM"
              width={72}
              height={72}
              priority
              className="object-contain"
            />
          </div>
          <h1 className="text-white text-3xl font-bold tracking-tight" style={{ letterSpacing: '-0.02em' }}>
            AERORISQ<span className="ml-1.5 align-middle text-sm font-bold uppercase tracking-widest text-[var(--s-accent)]">IA</span>
          </h1>
          <p className="text-white/50 text-[11px] tracking-[0.25em] uppercase mt-1 font-medium">
            SGDA · ANACIM — Aérodromes du Sénégal
          </p>
          <div
            className="mt-3 px-3 py-1.5 rounded-full border text-[11px] font-semibold tracking-wider"
            style={{
              borderColor: 'rgba(242,163,60,0.30)',
              color: 'rgba(242,163,60,0.9)',
              background: 'rgba(242,163,60,0.10)',
            }}
          >
            Surveillance aéroportuaire · <span className="text-white font-bold">Intelligence des risques</span>
          </div>
        </div>

        {/* ── Clairance tour + chargement ────────────────────────────────── */}
        <div className="mt-auto mb-5 flex flex-col items-center gap-4 text-center max-w-2xl w-full" style={{ animation: 'sgda-fadein 0.9s ease-out 0.35s both' }}>

          {/* Message de la tour de contrôle */}
          <div
            key={clearanceKey}
            aria-hidden="true"
            className="inline-flex items-center gap-2.5 px-4 py-2 rounded-full border backdrop-blur-md"
            style={{
              borderColor: 'rgba(242,163,60,0.34)',
              background: 'rgba(8,13,23,0.62)',
              boxShadow: '0 8px 30px rgba(0,0,0,0.28)',
              animation: 'sgda-clearance-in 420ms cubic-bezier(0.16,1,0.3,1) both',
            }}
          >
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full rounded-full bg-brand opacity-50 animate-ping" />
              <span className="relative inline-flex rounded-full h-2 w-2 bg-brand" />
            </span>
            <span className="text-[11px] font-mono uppercase tracking-[0.18em] text-white/45">Tour</span>
            <span className="w-px h-3 bg-white/15" />
            <span className="text-[11px] font-mono tracking-wide text-white/85">{clearance}</span>
          </div>

          {/* Message de chargement */}
          <p
            key={msgIdx}
            className="text-white/75 text-[11px] font-mono tracking-wide"
            style={{
              animation: 'sgda-fadeup 0.35s ease-out both',
              minHeight: '18px',
              textShadow: '0 1px 10px rgba(5, 8, 16, 0.95)',
            }}
          >
            {messages[msgIdx % messages.length]}
          </p>

          {/* Barre de progression */}
          <div
            aria-hidden="true"
            className="rounded-full overflow-hidden"
            style={{ width: '240px', height: '2px', background: 'rgba(255,255,255,0.10)' }}
          >
            <div
              className="h-full rounded-full"
              style={{
                background: 'linear-gradient(to right, var(--s-accent), var(--s-accent-strong), var(--s-accent))',
                animation: isLanding
                  ? 'sgda-progress-bar 3.1s cubic-bezier(0.16,1,0.3,1) forwards'
                  : 'sgda-progress-bar 6s cubic-bezier(0.16,1,0.3,1) infinite',
              }}
            />
          </div>

          {/* Indicateur sécurité */}
          <div className="flex items-center gap-2">
            <div
              className="w-1.5 h-1.5 rounded-full"
              style={{ background: 'var(--s-ok)', animation: 'sgda-edge-light 1.4s ease-in-out infinite' }}
            />
            <span className="text-white/35 text-[11px] font-mono tracking-widest uppercase">
              {isLanding ? 'Déconnexion sécurisée — ANACIM' : 'Connexion sécurisée — ANACIM'}
            </span>
          </div>

          {isLanding && (
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); complete() }}
              className="text-white/45 hover:text-white/80 text-[11px] transition-colors underline underline-offset-4"
            >
              Passer l’animation
            </button>
          )}
        </div>

        {/* ── Pied de page ───────────────────────────────────────────────── */}
        <p className="text-white/30 text-[11px] font-mono tracking-widest uppercase text-center">
          © ANACIM Sénégal — Aviation Civile &amp; Météorologie — Version 5.0
        </p>
      </div>
    </div>
  )
}
