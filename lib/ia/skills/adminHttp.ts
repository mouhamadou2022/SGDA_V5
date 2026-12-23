// lib/ia/skills/adminHttp.ts
// Réponses d'erreur uniformes pour les routes admin AERORISQ Skills.
// Code 503 `SKILLS_DB_ABSENTE` si la migration 19 n'a pas été appliquée.

import { NextResponse } from 'next/server'
import { ErreurSkillsAdmin, estErreurTableAbsente } from './adminStore'
import { skillsRuntimeActives, validationDualeRequise } from './flag'

export function repondreErreurSkills(error: unknown): NextResponse {
  if (error instanceof ErreurSkillsAdmin) {
    return NextResponse.json(
      {
        error: error.message,
        code: error.code,
        ...(error.details !== undefined ? { details: error.details } : {}),
      },
      { status: error.status },
    )
  }
  if (estErreurTableAbsente(error)) {
    return NextResponse.json(
      {
        error: 'Tables Skills absentes : appliquez supabase/sql/06_aerorisq_exploitant.sql.',
        code: 'SKILLS_DB_ABSENTE',
      },
      { status: 503 },
    )
  }
  console.error('[skills-admin]', error instanceof Error ? error.message.slice(0, 200) : 'erreur')
  return NextResponse.json(
    { error: 'Opération Skills impossible pour le moment.', code: 'ERREUR_SKILLS' },
    { status: 500 },
  )
}

export function etatFlagsSkills(): { runtimeActives: boolean; validationDuale: boolean } {
  return {
    runtimeActives: skillsRuntimeActives(),
    validationDuale: validationDualeRequise(),
  }
}
