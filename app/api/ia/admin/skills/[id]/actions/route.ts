// app/api/ia/admin/skills/[id]/actions/route.ts
// Actions de cycle de vie et de revue métier/réglementaire d'un Skill.
// La validation technique, la revue méthodologique et la vérification des
// références sont trois actions distinctes et tracées séparément.

import { NextResponse } from 'next/server'
import { requireAuth } from '@/lib/api/serverAuth'
import {
  activerOuRestaurerVersionAdmin,
  desactiverSkillAdmin,
  enregistrerRevueMetierAdmin,
  ErreurSkillsAdmin,
  validerTechniquementVersionAdmin,
} from '@/lib/ia/skills/adminStore'
import { etatFlagsSkills, repondreErreurSkills } from '@/lib/ia/skills/adminHttp'
import type { DecisionRevueSkill } from '@/lib/ia/skills/types'

interface ContexteRoute {
  params: Promise<{ id: string }>
}

const DECISIONS: DecisionRevueSkill[] = ['validee', 'rejetee', 'retiree']

export async function POST(request: Request, contexte: ContexteRoute) {
  try {
    const auth = await requireAuth(request, ['admin'])
    if (!auth.ok) return auth.response
    const { id } = await contexte.params
    const body = await request.json().catch(() => ({})) as {
      action?: unknown
      version?: unknown
      decision?: unknown
      commentaire?: unknown
    }
    const action = typeof body.action === 'string' ? body.action : ''
    const version = typeof body.version === 'number' && Number.isFinite(body.version)
      ? Math.floor(body.version)
      : undefined
    const acteur = { userId: auth.ctx.userId, role: auth.ctx.role }

    if (action === 'desactiver') {
      const detail = await desactiverSkillAdmin(auth.admin, acteur, id, version)
      return NextResponse.json({ ...detail, flags: etatFlagsSkills() })
    }

    if (version === undefined || version < 1) {
      throw new ErreurSkillsAdmin('VERSION_REQUISE', 400, 'Numéro de version requis pour cette action.')
    }

    if (action === 'valider_technique') {
      const detail = await validerTechniquementVersionAdmin(auth.admin, acteur, id, version)
      return NextResponse.json({ ...detail, flags: etatFlagsSkills() })
    }

    if (action === 'revue_methodologie' || action === 'revue_references') {
      const decision = body.decision as DecisionRevueSkill
      if (!DECISIONS.includes(decision)) {
        throw new ErreurSkillsAdmin('DECISION_INVALIDE', 400, 'Décision de revue invalide.')
      }
      const detail = await enregistrerRevueMetierAdmin(auth.admin, acteur, id, version, {
        type: action === 'revue_methodologie' ? 'methodologie' : 'references',
        decision,
        commentaire: typeof body.commentaire === 'string' ? body.commentaire : null,
      })
      return NextResponse.json({ ...detail, flags: etatFlagsSkills() })
    }

    if (action === 'activer' || action === 'restaurer') {
      const detail = await activerOuRestaurerVersionAdmin(auth.admin, acteur, id, version)
      return NextResponse.json({ ...detail, flags: etatFlagsSkills() })
    }

    throw new ErreurSkillsAdmin('ACTION_INCONNUE', 400, 'Action Skills inconnue.')
  } catch (error) {
    return repondreErreurSkills(error)
  }
}
