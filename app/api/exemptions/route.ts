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
import { normaliserContraintesExemption, mesuresAttenuationValides, MESURES_ATTENUATION_MIN } from '@/lib/exemptions'
import { normaliserReglesMetier } from '@/lib/parametres/reglesMetier'

const ALLOWED_COLS = [
  'id', 'reference', 'parent_id', 'parent_type', 'certification_id',
  'homologation_id', 'aerodrome_id', 'ecart_id', 'contraintes',
  'date_demande', 'domaines_concerne',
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

    // Toute exemption doit être rattachée à un écart que l'exploitant ne peut
    // corriger dans les délais requis (contraintes financières, topographiques,
    // environnementales, etc.). Le rattachement est vérifié côté serveur.
    if (!clean.ecart_id) {
      return NextResponse.json(
        { error: 'Une exemption doit être rattachée à un écart.' },
        { status: 400 },
      )
    }
    const { data: ecartLie } = await ctx.sb
      .from('ecarts')
      .select('id, aerodrome_id, statut, surveillance_id')
      .eq('id', clean.ecart_id as string)
      .maybeSingle()
    if (!ecartLie) {
      return NextResponse.json({ error: 'Écart introuvable.' }, { status: 404 })
    }
    if (ecartLie.aerodrome_id !== clean.aerodrome_id) {
      return NextResponse.json({ error: 'L\'écart ne dépend pas de cet aérodrome.' }, { status: 403 })
    }
    if (ecartLie.statut === 'cloture' || ecartLie.statut === 'pac_accepte') {
      return NextResponse.json(
        { error: 'Écart déjà soldé (PAC accepté ou clôturé) : aucune exemption n\'est recevable pour cet écart.' },
        { status: 409 },
      )
    }
    const contraintes = normaliserContraintesExemption(clean.contraintes)
    if (contraintes.length === 0) {
      return NextResponse.json(
        { error: 'Au moins une contrainte justifiant l\'exemption doit être renseignée.' },
        { status: 400 },
      )
    }
    clean.contraintes = contraintes
    if (!mesuresAttenuationValides(clean.mesures)) {
      return NextResponse.json(
        { error: `Au moins ${MESURES_ATTENUATION_MIN} mesures d'atténuation complètes (description et responsable) sont obligatoires : elles seront suivies dans les checklists de surveillance continue.` },
        { status: 400 },
      )
    }

    const estInstructeur = !!ctx.role && ROLES_INSTRUCTEURS.includes(ctx.role)
    if (!estInstructeur && (!ctx.role || !ROLES_EXPLOITANTS.includes(ctx.role))) {
      return NextResponse.json({ error: 'Rôle non autorisé à déposer une exemption' }, { status: 403 })
    }
    if (!estInstructeur && (!ctx.aerodromeId || clean.aerodrome_id !== ctx.aerodromeId)) {
      return NextResponse.json({ error: 'Un exploitant ne peut déposer que pour son aérodrome' }, { status: 403 })
    }

    // Rattachement au dossier et contrôle du plafond configurable.
    const parentId = clean.parent_id as string | undefined
    const parentType = clean.parent_type as string | undefined
    if (parentId && (parentType === 'homologation' || parentType === 'certification')) {
      const table = parentType === 'homologation' ? 'homologations' : 'certifications'
      const { data: dossier } = await ctx.sb
        .from(table)
        .select('aerodrome_id, statut_global, phases_data')
        .eq('id', parentId)
        .maybeSingle()
      if (dossier && dossier.aerodrome_id && dossier.aerodrome_id !== clean.aerodrome_id) {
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
      // L'exemption doit porter sur un écart identifié durant la phase de
      // vérification sur site (surveillance de phase 3 certification /
      // phase 2 homologation), pas sur un écart quelconque de l'aérodrome.
      const phase = parentType === 'homologation' ? 'phase2' : 'phase3'
      const surveillanceVerificationId = (dossier?.phases_data as Record<string, any> | undefined)?.[phase]?.surveillance_id as string | undefined
      if (!surveillanceVerificationId) {
        return NextResponse.json(
          { error: 'Aucune surveillance de vérification sur site n\'est rattachée à ce dossier.' },
          { status: 409 },
        )
      }
      if (ecartLie.surveillance_id !== surveillanceVerificationId) {
        return NextResponse.json(
          { error: 'L\'écart doit avoir été identifié durant la phase de vérification sur site du dossier.' },
          { status: 409 },
        )
      }

      // Nombre maximal de demandes d'exemption par dossier (5 par défaut,
      // configurable par l'admin dans les règles métier).
      const { data: setting } = await ctx.sb
        .from('app_settings')
        .select('value')
        .eq('key', 'regles_metier')
        .maybeSingle()
      const regles = normaliserReglesMetier(setting?.value)
      const maxDemandes = regles.exemptions.nombreMaxDemandes
      const { count } = await ctx.sb
        .from('exemptions')
        .select('id', { count: 'exact', head: true })
        .eq('parent_id', parentId)
        .is('deleted_at', null)
      if ((count || 0) >= maxDemandes) {
        return NextResponse.json(
          { error: `Le nombre maximal de demandes d'exemption pour ce dossier (${maxDemandes}) est atteint.` },
          { status: 409 },
        )
      }
    }

    if (!estInstructeur) {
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
