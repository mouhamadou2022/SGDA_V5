// app/layout.tsx
import type { Metadata, Viewport } from 'next'
import { Inter, Sora, JetBrains_Mono } from 'next/font/google'
import { GlobalOptimizer } from '@/components/providers/GlobalOptimizer'
import ServiceWorkerRegister from '@/components/ServiceWorkerRegister'
import { ThemeScript } from './ThemeScript'
// Source unique de vérité CSS : tokens, socle Tailwind, chrome et primitives.
import './styles/design-system.css'
import { ModalA11yManager } from '@/components/providers/ModalA11yManager'
import { ConfirmDialogHost } from '@/components/providers/ConfirmDialogHost'
import { PreferencesSync } from '@/components/providers/PreferencesSync'

const inter = Inter({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-inter',
  weight: ['400', '500', '600', '700'],
  preload: true,
})

const sora = Sora({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-sora',
  weight: ['300', '400', '500', '600', '700', '800'],
  preload: true,
})

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-mono',
  weight: ['400', '500', '600'],
  preload: true,
})

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? 'https://sgda.anacim.sn'),
  title: {
    default: 'AERORISQ — SGDA · ANACIM Sénégal',
    template: '%s | AERORISQ · SGDA ANACIM',
  },
  description: 'AERORISQ — intelligence des risques aéroportuaires du SGDA, Système de Gestion des Aérodromes du Sénégal (ANACIM) — Sécurité, Sûreté et Développement Durable',
  authors: [{ name: 'ANACIM Sénégal', url: 'https://anacim.sn' }],
  keywords: [
    'aérodromes', 
    'sécurité aérienne', 
    'ANACIM', 
    'Sénégal', 
    'AERORISQ',
    'intelligence artificielle',
    'surveillance', 
    'aviation civile',
    'météorologie',
    'certification aérodrome',
    'homologation'
  ],
  manifest: '/manifest.json',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'AERORISQ',
  },
  formatDetection: {
    telephone: false,
    date: false,
    address: false,
    email: false,
  },
  openGraph: {
    title: 'AERORISQ — SGDA · ANACIM Sénégal',
    description: 'AERORISQ — intelligence des risques aéroportuaires du Système de Gestion des Aérodromes du Sénégal',
    url: 'https://sgda.anacim.sn',
    siteName: 'AERORISQ — SGDA ANACIM',
    locale: 'fr_FR',
    type: 'website',
    images: [
      {
        url: '/og-image.jpg',
        width: 1200,
        height: 630,
        alt: 'AERORISQ IA — SGDA · ANACIM Sénégal',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'AERORISQ — SGDA · ANACIM Sénégal',
    description: 'AERORISQ — intelligence des risques aéroportuaires du SGDA (ANACIM)',
    images: ['/og-image.jpg'],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      'max-video-preview': -1,
      'max-image-preview': 'large',
      'max-snippet': -1,
    },
  },
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: 'any' },
      { url: '/logo-aerorisq-mark.svg', type: 'image/svg+xml' },
      { url: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
    apple: { url: '/apple-icon.png', sizes: '180x180' },
  },
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f2f5f9' },
    { media: '(prefers-color-scheme: dark)', color: '#070b13' },
  ],
  colorScheme: 'light dark',
}

const themeScript = `
  (function() {
    try {
      const root = document.documentElement;
      const savedTheme = localStorage.getItem('sgda-theme');
      const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
      const isDark = savedTheme === 'dark' || (savedTheme !== 'light' && prefersDark);
      if (isDark) {
        root.classList.add('dark');
      } else {
        root.classList.remove('dark');
      }
      const accents = ['ambre', 'indigo', 'violet', 'ardoise', 'bleu-aviation', 'or'];
      const fonts = ['default', 'sora', 'system'];
      const sizes = ['compact', 'normal', 'large'];
      const densities = ['confortable', 'compacte'];
      let apparence = {};
      try { apparence = JSON.parse(localStorage.getItem('sgda-appearance') || '{}') || {}; } catch (e) {}
      root.dataset.accent = accents.indexOf(apparence.accent) >= 0 ? apparence.accent : 'ambre';
      root.dataset.appFont = fonts.indexOf(apparence.font) >= 0 ? apparence.font : 'default';
      let prefs = {};
      try { prefs = JSON.parse(localStorage.getItem('sgda-user-preferences') || '{}') || {}; } catch (e) {}
      root.dataset.textSize = sizes.indexOf(prefs.textSize) >= 0 ? prefs.textSize : 'normal';
      root.dataset.density = densities.indexOf(prefs.density) >= 0 ? prefs.density : 'confortable';
      root.dataset.reducedMotion = prefs.reducedMotion === true ? 'true' : 'false';
    } catch (e) {}
  })();
`

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html 
      lang="fr" 
      suppressHydrationWarning 
      className={`${inter.variable} ${sora.variable} ${jetbrainsMono.variable}`}
    >
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link rel="icon" href="/favicon.ico" sizes="any" />
        <link rel="apple-touch-icon" href="/apple-icon.png" />
        <link rel="dns-prefetch" href="https://api.anacim.sn" />
        <link rel="manifest" href="/manifest.json" />
        <meta name="application-name" content="SGDA ANACIM" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
        <meta name="apple-mobile-web-app-title" content="SGDA" />
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="color-scheme" content="light dark" />
        <meta name="description" content="SGDA — Système de Gestion des Données Aéroportuaires de l'ANACIM" />
        <meta name="author" content="ANACIM Sénégal" />
        <meta name="geo.region" content="SN" />
        <meta name="geo.placename" content="Dakar" />
        <meta name="geo.position" content="14.6937;-17.4441" />
        <meta name="ICBM" content="14.6937, -17.4441" />
      </head>
      <body
        className="antialiased min-h-screen bg-gradient-to-br from-background to-muted/20"
        suppressHydrationWarning
      >
        <ThemeScript themeScript={themeScript} />
        <GlobalOptimizer>
          {children}
        </GlobalOptimizer>
        <PreferencesSync />
        <ModalA11yManager />
        <ConfirmDialogHost />
        <ServiceWorkerRegister />
      </body>
    </html>
  )
}