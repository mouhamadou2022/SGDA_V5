// lib/parametres/branding.ts — Identité des rapports PDF (marque avancée).
// Stocké dans app_settings (clé `branding`) + cache localStorage.
// Les valeurs par défaut reproduisent exactement l'en-tête historique.

export interface BrandingPdf {
  nomOrganisme: string
  ligneInstitutionnelle1: string
  ligneInstitutionnelle2: string
  mentionConfidentialite: string
  piedPage: string
  logoDataUrl: string
}

export const BRANDING_SETTING_KEY = 'branding'
export const BRANDING_STORAGE_KEY = 'sgda-branding'

export const DEFAULT_BRANDING_PDF: BrandingPdf = {
  nomOrganisme: 'ANACIM',
  ligneInstitutionnelle1: 'RÉPUBLIQUE DU SÉNÉGAL',
  ligneInstitutionnelle2: "AGENCE NATIONALE DE L'AVIATION CIVILE ET DE LA MÉTÉOROLOGIE",
  mentionConfidentialite: 'Document confidentiel — diffusion restreinte',
  piedPage: '',
  logoDataUrl: '',
}

function asRecord(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw as Record<string, unknown>
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Record<string, unknown>
    } catch { /* défauts */ }
  }
  return {}
}

function texte(v: unknown, fallback: string, max = 220): string {
  if (typeof v !== 'string') return fallback
  const t = v.replace(/\r/g, '').trim()
  return (t || fallback).slice(0, max)
}

function texteOptionnel(v: unknown, max = 220): string {
  return typeof v === 'string' ? v.replace(/\r/g, '').trim().slice(0, max) : ''
}

function logoValide(v: unknown): string {
  if (typeof v !== 'string') return ''
  const s = v.trim()
  if (!s) return ''
  if (!/^data:image\/(png|jpeg|jpg);base64,[A-Za-z0-9+/=\s]+$/i.test(s)) return ''
  if (s.length > 350_000) return ''
  return s
}

export function normaliserBranding(raw: unknown): BrandingPdf {
  const r = asRecord(raw)
  return {
    nomOrganisme: texte(r.nomOrganisme, DEFAULT_BRANDING_PDF.nomOrganisme, 80),
    ligneInstitutionnelle1: texte(r.ligneInstitutionnelle1, DEFAULT_BRANDING_PDF.ligneInstitutionnelle1, 140),
    ligneInstitutionnelle2: texte(r.ligneInstitutionnelle2, DEFAULT_BRANDING_PDF.ligneInstitutionnelle2, 180),
    mentionConfidentialite: texte(r.mentionConfidentialite, DEFAULT_BRANDING_PDF.mentionConfidentialite, 160),
    piedPage: texteOptionnel(r.piedPage, 220),
    logoDataUrl: logoValide(r.logoDataUrl),
  }
}

export function validerBranding(branding: BrandingPdf): string[] {
  const erreurs: string[] = []
  if (!branding.nomOrganisme.trim()) erreurs.push('Le nom de l’organisme est requis.')
  if (!branding.ligneInstitutionnelle1.trim()) erreurs.push('La première ligne institutionnelle est requise.')
  if (!branding.ligneInstitutionnelle2.trim()) erreurs.push('La deuxième ligne institutionnelle est requise.')
  if (branding.logoDataUrl && !logoValide(branding.logoDataUrl)) {
    erreurs.push('Le logo doit être une image PNG ou JPEG de moins de 250 Ko.')
  }
  return erreurs
}

function copieDefauts(): BrandingPdf {
  return normaliserBranding(DEFAULT_BRANDING_PDF)
}

export function lireBrandingCache(): BrandingPdf {
  if (typeof window === 'undefined') return copieDefauts()
  try {
    const raw = window.localStorage.getItem(BRANDING_STORAGE_KEY)
    if (!raw) return copieDefauts()
    return normaliserBranding(JSON.parse(raw))
  } catch { return copieDefauts() }
}

let courant: BrandingPdf = lireBrandingCache()

export function ecrireBrandingCache(branding: BrandingPdf): BrandingPdf {
  const next = normaliserBranding(branding)
  courant = next
  if (typeof window !== 'undefined') {
    try {
      // Le logo est stocké en base (app_settings) ; le cache local évite un
      // aller-retour réseau au premier rendu PDF. On le conserve aussi.
      window.localStorage.setItem(BRANDING_STORAGE_KEY, JSON.stringify(next))
    } catch { /* stockage saturé : le logo reste en mémoire pour la session */ }
  }
  return next
}

export function appliquerBranding(raw: unknown): BrandingPdf {
  const next = normaliserBranding(raw)
  courant = next
  if (typeof window !== 'undefined') {
    try { window.localStorage.setItem(BRANDING_STORAGE_KEY, JSON.stringify(next)) } catch { /* ignore */ }
  }
  return next
}

export function lireBrandingPdf(): BrandingPdf {
  return courant
}

/** Couleur d'accent de l'application reportée sur l'accent PDF (contraste papier). */
export const ACCENT_PDF_RGB: Record<string, [number, number, number]> = {
  ambre: [0x96, 0x5f, 0x10],
  indigo: [0x43, 0x38, 0xca],
  violet: [0x7e, 0x22, 0xce],
  ardoise: [0x33, 0x41, 0x55],
  'bleu-aviation': [0x00, 0x3b, 0x71],
  // Or : encre bronze sur papier blanc pour conserver un contraste lisible.
  or: [0x7a, 0x5c, 0x0a],
}
