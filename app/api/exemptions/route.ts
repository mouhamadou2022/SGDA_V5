// app/api/exemptions/route.ts
// API de persistance des exemptions.
//
// Pourquoi une route serveur : la politique RLS `exemptions_write` réserve
// l'écriture aux rôles admin/inspector. Or le circuit métier exige que
// l'EXPLOITANT dépose lui-même sa demande (elle doit remonter à l'inspecteur
// d'un autre navigateur) — un insert direct côté client était rejeté (403
// « new row violates row-level security policy ») et la demande restait
// locale au navigateur de l'exploitant.
//
// La clé service_role contourne RLS, donc la route vérifie elle-même :
//  - la session (JWT Supabase) ;
//  - le rôle de l'appelant (utilisateurs.role) ;
//  - un déposant non-instructeur est forcé en « en attente » (aucune
//    décision, aucun avis, aucun commentaire d'inspection forgé) et ne peut
//    déposer que pour son propre aérodrome ;
//  - un non-instructeur ne peut pas modifier les champs de décision.

import { NextRequest, NextResponse } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'

const ALLOWED_COLS = [
  'id', 'reference', 'parent_id', 'parent_type', 'certification_id',
  'homologation_id', 'aerodrome_id', 'date_demande', 'domaines_concerne',
  'description', 'etude_securite_url', 'formulaire_dg_url', 'decision',
  'numero_arrete', 'date_arrete', 'date_debut', 'date_fin', 'date_fin_prevue',
  'duree_mois', 'statut', 'mesures', 'workflow_statut', 'avis_final',
  'responsable_id', 'equipe_ids', 'chef_id', 'externes', 'assigne_le',
  'assigne_par', 'valide_par', 'transmis_exploitant_le',
  'inspecteur_commentaires', 'inspecteur_fichiers', 'date_accuse_reception',
  'date_decision', 'dernier_recalcul_risque', 'dernier_score_c3_ajuste',
  'created_at', 'updated_at', 'created_by',
]

/** Champs réservés à l'instruction ANACIM (jamais modifiables par l'exploitant). */
const CHAMPS_INSTRUCTION = [
  'avis_final', 'decision', 'statut', 'workflow_statut', 'valide_par',
  'date_decision', 'transmis_exploitant_le', 'inspecteur_commentaires',
  'inspecteur_fichiers', 'numero_arrete', 'date_arrete', 'responsable_id',
  'equipe_ids', 'chef_id', 'externes', 'assigne_le', 'assigne_par',
  'date_accuse_reception', 'dernier_recalcul_risque', 'dernier_score_c3_ajuste',
]

const ROLES_INSTRUCTEURS = ['admin', 'inspector']
const ROLES_EXPLOITANTS = ['focal_operator', 'dg_operator', 'staff_operator']

function cleanPayload(payload: Record<string, unknown>): Record<string, unknown> {
  const clean: Record<string, unknown> = {}
  for (const key of ALLOWED_COLS) {
    if (payload[key] !== undefined) clean[key] = payload[key]
  }
  return clean
}

type Contexte =
  | { error: string; status: number }
  | {
      sb: SupabaseClient
      userId: string
      userInterneId: string | null
      role: string | null
      aerodromeId: string | null
    }

async function contexte(req: NextRequest): Promise<Contexte> {
  const { createClient } = await import('@supabase/supabase-js')
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!supabaseUrl || !serviceKey) {
    return { error: 'Supabase non configuré', status: 500 }
  }
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim()
  if (!token) {
    return { error: 'Authentification requise', status: 401 }
  }
  const sb = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } })
  const { data: auth, error: authError } = await sb.auth.getUser(token)
  if (authError || !auth?.user) {
    return { error: 'Session invalide', status: 401 }
  }
  const { data: profil } = await sb
    .from('utilisateurs')
    .select('id, role, aerodrome_id')
    .eq('auth_id', auth.user.id)
    .maybeSingle()
  return {
    sb,
    userId: auth.user.id,
    userInterneId: profil?.id ?? null,
    role: profil?.role ?? null,
    aerodromeId: profil?.aerodrome_id ?? null,
  }
}

export async function POST(req: NextRequest) {
  try {
    const ctx = await contexte(req)
    if ('error' in ctx) return NextResponse.json({ error: ctx.error }, { status: ctx.status })

    const payload = await req.json()
    const clean = cleanPayload(payload)
    const now = new Date().toISOString()
    if (!clean.id) clean.id = crypto.randomUUID()
    if (!clean.created_at) clean.created_at = now
    clean.updated_at = now

    const estInstructeur = !!ctx.role && ROLES_INSTRUCTEURS.includes(ctx.role)
    if (!estInstructeur) {
      if (!ctx.role || !ROLES_EXPLOITANTS.includes(ctx.role)) {
        return NextResponse.json({ error: 'Rôle non autorisé à déposer une exemption' }, { status: 403 })
      }
      if (!ctx.aerodromeId || clean.aerodrome_id !== ctx.aerodromeId) {
        return NextResponse.json({ error: 'Un exploitant ne peut déposer que pour son aérodrome' }, { status: 403 })
      }
      // Une exemption ne se demande que PENDANT le processus en cours : une
      // fois la décision délivrée (homologation homologuée / certification
      // certifiée), le dossier est clos. Le portail masque déjà le bouton ;
      // ce garde-fou serveur empêche un appel direct à l'API.
      const parentId = clean.parent_id as string | undefined
      const parentType = clean.parent_type as string | undefined
      if (parentId && (parentType === 'homologation' || parentType === 'certification')) {
        const table = parentType === 'homologation' ? 'homologations' : 'certifications'
        const { data: dossier } = await ctx.sb
          .from(table)
          .select('aerodrome_id, statut_global')
          .eq('id', parentId)
          .maybeSingle()
        if (dossier && dossier.aerodrome_id && dossier.aerodrome_id !== ctx.aerodromeId) {
          return NextResponse.json({ error: 'Dossier hors de votre aérodrome' }, { status: 403 })
        }
        const clos = parentType === 'homologation'
          ? dossier?.statut_global === 'homologue'
          : dossier?.statut_global === 'certifie'
        if (clos) {
          return NextResponse.json(
            { error: 'Dossier clôturé : aucune demande d\'exemption n\'est plus recevable.' },
            { status: 409 },
          )
        }
      }
      // Demande en attente : la décision appartient à l'inspecteur.
      for (const key of CHAMPS_INSTRUCTION) delete clean[key]
      clean.decision = 'refusee'
      clean.workflow_statut = 'en_attente'
      clean.avis_final = null
      clean.statut = 'active'
      clean.valide_par = null
      clean.date_decision = null
      clean.transmis_exploitant_le = null
      clean.inspecteur_commentaires = null
      clean.inspecteur_fichiers = []
    }
    if (ctx.userInterneId) clean.created_by = ctx.userInterneId

    const { data, error } = await ctx.sb.from('exemptions').insert(clean).select().single()
    if (error) {
      console.error('[api/exemptions] POST error:', JSON.stringify(error))
      return NextResponse.json({ error: error.message }, { status: 400 })
    }
    return NextResponse.json({ data })
  } catch (err) {
    console.error('[api/exemptions] POST exception:', err)
    return NextResponse.json({ error: String(err) }, { status: 500 })
  }
}

export async function PUT(req: NextRequest) {
  try {
    const ctx = await contexte(req)
    if ('error' in ctx) return NextResponse.json({ error: ctx.error }, { status: ctx.status })

    const { id, ...payload } = await req.json()
    if (!id) return NextResponse.json({ error: 'id requis' }, { status: 400 })

    const clean = cleanPayload(payload)
    clean.updated_at = new Date().toISOString()

    const estInstructeur = !!ctx.role && ROLES_INSTRUCTEURS.includes(ctx.role)
    if (!estInstructeur) {
      if (!ctx.role || !ROLES_EXPLOITANTS.includes(ctx.role)) {
        return NextResponse.json({ error: 'Rôle non autorisé' }, { status: 403 })
      }
      // L'exploitant peut suivre ses mesures, jamais statuer.
      for (const key of CHAMPS_INSTRUCTION) delete clean[key]
      delete clean.created_by
      delete clean.id
      const { data: existant } = await ctx.sb.from('exemptions').select('aerodrome_id').eq('id', id).maybeSingle()
      if (!existant || existant.aerodrome_id !== ctx.aerodromeId) {
        return NextResponse.json({ error: 'Exemption hors de votre aérodrome' }, { status: 403 })
      }
    }

    const { data, error } = await ctx.sb.from('exemptions').update(clean).eq('id', id).select().single()
    if (error) {
      console.error('[api/exemptions] PUT error:', JSON.stringify(error))
      return NextResponse.json({ error: error.message }, { status: 400 })
    }
    return NextResponse.json({ data })
  } catch (err) {
    console.error('[api/exemptions] PUT exception:', err)
    return NextResponse.json({ error: String(err) }, { status: 500 })
  }
}
