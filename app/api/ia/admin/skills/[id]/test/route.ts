// app/api/ia/admin/skills/[id]/test/route.ts
// Test mono-cas d'un Skill depuis le Studio admin.
//  - APERÇU : fonctionne toujours (même avec IA_SKILLS_ENABLED=false) ;
//  - EXÉCUTION LLM : uniquement si IA_SKILLS_ENABLED=true, via l'AI Gateway
//    (aucun contournement : politique de confidentialité, routage et logs
//    Gateway inchangés). Métadonnées journalisées : `skills` + `skills_mode:
//    'test_admin'`, jamais le prompt ni la réponse.
//  - Les documents méthodologiques sont filtrés selon la confidentialité de
//    la tâche (un document non vérifiable ou plus sensible est retiré).

import { NextResponse } from 'next/server'
import { requireAuth } from '@/lib/api/serverAuth'
import { executerTacheIA, GatewayIABloqueeError } from '@/lib/ia/gateway'
import { CATALOGUE_TACHES_IA } from '@/lib/ia/gateway/politique'
import { chargerConfidentialiteDocuments } from '@/lib/ia/skills/storeServeur'
import { filtrerDocumentsMethodologiques } from '@/lib/ia/skills/confidentialite'
import { confidentialiteCompatible } from '@/lib/ia/skills/constantes'
import { construireBlocSkills } from '@/lib/ia/skills/formatage'
import { skillsRuntimeActives } from '@/lib/ia/skills/flag'
import {
  detailSkillAdmin,
  ErreurSkillsAdmin,
  extraireContenuVersion,
  tracerTestSkillAdmin,
} from '@/lib/ia/skills/adminStore'
import { etatFlagsSkills, repondreErreurSkills } from '@/lib/ia/skills/adminHttp'

interface ContexteRoute {
  params: Promise<{ id: string }>
}

export async function POST(request: Request, contexte: ContexteRoute) {
  const debut = Date.now()
  try {
    const auth = await requireAuth(request, ['admin'])
    if (!auth.ok) return auth.response
    const { id } = await contexte.params
    const body = await request.json().catch(() => ({})) as {
      version?: unknown
      requete?: unknown
      executer?: unknown
    }
    const requete = typeof body.requete === 'string' ? body.requete.trim().slice(0, 4000) : ''
    if (requete.length < 2) {
      return NextResponse.json({ error: 'requete requise (2 caractères minimum)' }, { status: 400 })
    }
    const executer = body.executer === true

    const detail = await detailSkillAdmin(auth.admin, id)
    const identite = detail.skill
    const demandee = typeof body.version === 'number' && Number.isFinite(body.version)
      ? Math.floor(body.version)
      : null
    const version = demandee !== null
      ? detail.versions.find(v => v.version === demandee)
      : (detail.versions.find(v => v.version === identite.versionActive) ?? detail.versions[0])
    if (!version) {
      throw new ErreurSkillsAdmin('VERSION_INCONNUE', 404, 'Version du Skill introuvable.')
    }

    const tache = CATALOGUE_TACHES_IA[identite.tacheGateway]
    if (!tache) {
      throw new ErreurSkillsAdmin('TACHE_INCONNUE', 422, 'Tâche AI Gateway inconnue pour ce Skill.')
    }
    const confidentialiteTache = tache.confidentialite
    if (!confidentialiteCompatible(confidentialiteTache, identite.confidentialiteMin)) {
      throw new ErreurSkillsAdmin(
        'CONFIDENTIALITE_INCOMPATIBLE',
        422,
        `Plancher de confidentialité du Skill incompatible avec la tâche « ${identite.tacheGateway} ».`,
      )
    }

    const contenu = extraireContenuVersion(version)
    const idsDocuments = contenu.documentsMethodologiques
      .filter((d): d is Extract<typeof d, { type: 'kit_document' }> => d.type === 'kit_document')
      .map(d => d.documentId)
    const niveaux = await chargerConfidentialiteDocuments(auth.admin, idsDocuments)
    const filtre = filtrerDocumentsMethodologiques(
      contenu.documentsMethodologiques,
      confidentialiteTache,
      niveaux,
    )
    const avertissements: string[] = []
    if (filtre.retires > 0) {
      avertissements.push(
        `${filtre.retires} référence(s) documentaire(s) retirée(s) : confidentialité incompatible ou document non vérifiable.`,
      )
    }

    const blocSkill = construireBlocSkills([{
      id: identite.id,
      nom: identite.nom,
      version: version.version,
      contenu: { ...contenu, documentsMethodologiques: filtre.documents },
    }])
    if (!blocSkill) {
      throw new ErreurSkillsAdmin('CONTENU_VIDE', 422, 'Aucun contenu de méthode exploitable pour ce test.')
    }
    const promptSysteme = [
      `Test mono-cas administrateur du Skill « ${identite.nom} » (${identite.id}, version ${version.version}).`,
      'Applique strictement la méthode fournie ci-dessous ; ce test ne produit aucune décision réglementaire.',
      blocSkill,
    ].join('\n\n')

    const flags = etatFlagsSkills()

    if (!executer) {
      return NextResponse.json({
        mode: 'apercu',
        prompt: promptSysteme,
        blocSkill,
        confidentialiteTache,
        avertissements,
        flags,
      })
    }

    if (!skillsRuntimeActives()) {
      throw new ErreurSkillsAdmin(
        'SKILLS_FLAG_OFF',
        409,
        'Exécution LLM désactivée (IA_SKILLS_ENABLED=false). L’aperçu reste disponible.',
      )
    }

    try {
      const resultat = await executerTacheIA(
        identite.tacheGateway,
        {
          messages: [
            { role: 'system', content: promptSysteme },
            { role: 'user', content: requete },
          ],
          temperature: 0.2,
          max_tokens: 900,
        },
        {
          userId: auth.ctx.userId,
          userRole: auth.ctx.role,
          agentId: 'studio_skills',
          metadata: {
            skills: [{
              id: identite.id,
              version: version.version,
              empreinte: version.empreinte,
            }],
            skills_mode: 'test_admin' as const,
          },
        },
      )
      await tracerTestSkillAdmin(
        auth.admin,
        { userId: auth.ctx.userId, role: auth.ctx.role },
        identite.id,
        version.version,
        {
          version: version.version,
          statut: 'succes',
          duree_ms: Date.now() - debut,
          fournisseur: resultat.provider,
          modele: resultat.model,
          mode: resultat.local ? 'local' : 'cloud',
        },
      )
      return NextResponse.json({
        mode: 'execution',
        reponse: resultat.content,
        fournisseur: resultat.provider,
        modele: resultat.model,
        execution: resultat.local ? 'local' : 'cloud',
        tokens: resultat.usage
          ? {
              prompt: resultat.usage.prompt_tokens,
              completion: resultat.usage.completion_tokens,
              total: resultat.usage.total_tokens,
            }
          : undefined,
        blocSkill,
        confidentialiteTache,
        avertissements,
        flags,
      })
    } catch (err) {
      const code = err instanceof GatewayIABloqueeError ? err.code : 'ERREUR_GATEWAY'
      await tracerTestSkillAdmin(
        auth.admin,
        { userId: auth.ctx.userId, role: auth.ctx.role },
        identite.id,
        version.version,
        {
          version: version.version,
          statut: 'echec',
          code,
          duree_ms: Date.now() - debut,
        },
      )
      if (err instanceof GatewayIABloqueeError) {
        throw new ErreurSkillsAdmin(err.code, 503, err.message)
      }
      console.error('[skills-admin] test mono-cas en échec:', err instanceof Error ? err.message.slice(0, 160) : 'erreur')
      throw new ErreurSkillsAdmin('EXECUTION_ECHOUEE', 502, 'Exécution du test impossible via l’AI Gateway.')
    }
  } catch (error) {
    return repondreErreurSkills(error)
  }
}
