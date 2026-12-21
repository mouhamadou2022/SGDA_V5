/** @jest-environment node */
// lib/__tests__/aerorisqLive.integration.test.ts
// Tests d'intégration réels AERORISQ WORKPLACE : Supabase réel + données
// réelles des aérodromes (GOTT, GOBD, ...), Skills/Agents/MCP actifs.
// Exécution : SGDA_LIVE_TESTS=1 npx jest lib/__tests__/aerorisqLive.integration.test.ts --runInBand
// Sans SGDA_LIVE_TESTS=1, les tests sont ignorés (CI hors environnement connecté).

import path from 'path'
import dotenv from 'dotenv'

dotenv.config({ path: path.resolve(process.cwd(), '.env.local'), quiet: true })
process.env.IA_SKILLS_ENABLED = process.env.IA_SKILLS_ENABLED || 'true'
process.env.IA_AGENTS_ENABLED = process.env.IA_AGENTS_ENABLED || 'true'
process.env.IA_MCP_ENABLED = process.env.IA_MCP_ENABLED || 'true'

const live = process.env.SGDA_LIVE_TESTS === '1'
  && !!process.env.NEXT_PUBLIC_SUPABASE_URL
  && !!process.env.SUPABASE_SERVICE_ROLE_KEY
const describeLive = live ? describe : describe.skip

jest.setTimeout(90000)

describeLive('AERORISQ WORKPLACE — intégration réelle Supabase & aérodromes', () => {
  let admin: any
  let adminId: string | null = null

  beforeAll(async () => {
    const { createClient } = await import('@supabase/supabase-js')
    admin = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
      { auth: { persistSession: false } },
    )
    const { data } = await admin
      .from('utilisateurs')
      .select('id')
      .eq('role', 'admin')
      .limit(1)
      .maybeSingle()
    adminId = data?.id ?? null
  })

  test('MCP lecture seule : données réelles des aérodromes sénégalais', async () => {
    const { executerOutilMcp } = await import('../ia/mcp/executeur')
    const ctx = { admin, acteur: { userId: adminId, role: 'inspector' } }

    const liste: any = await executerOutilMcp(ctx, 'sgda_lister_aerodromes', { limite: 20 })
    const codes = liste.aerodromes.map((a: any) => a.code_oaci)
    expect(codes).toEqual(expect.arrayContaining(['GOTT', 'GOBD', 'GOGG']))
    const gott = liste.aerodromes.find((a: any) => a.code_oaci === 'GOTT')
    expect(gott.nom).toContain('Tambacounda')

    const profil: any = await executerOutilMcp(ctx, 'sgda_profil_risque', { site: 'GOTT' })
    expect(profil.site).toBe('GOTT')
    expect(profil.profil).not.toBeNull()
    expect(typeof profil.profil.score_global).toBe('number')
    expect(profil.profil.criteres).toEqual(expect.objectContaining({ c1: expect.any(Number) }))

    const ecarts: any = await executerOutilMcp(ctx, 'sgda_lister_ecarts', { site: 'GOTT', limite: 5 })
    expect(ecarts.total_ouverts).toBeGreaterThanOrEqual(0)
    expect(Array.isArray(ecarts.ecarts)).toBe(true)

    const surveillances: any = await executerOutilMcp(ctx, 'sgda_etat_surveillances', { site: 'GOTT', limite: 5 })
    expect(Array.isArray(surveillances.surveillances)).toBe(true)

    // Permissions réelles : les dossiers ne sont pas ouverts au DG ni à l'invité.
    const dgCtx = { admin, acteur: { userId: adminId, role: 'dg_anacim' } }
    await expect(executerOutilMcp(dgCtx, 'sgda_lister_dossiers', {})).rejects.toMatchObject({ code: 'ROLE_NON_AUTORISE' })
    const guestCtx = { admin, acteur: { userId: null, role: 'guest' } }
    await expect(executerOutilMcp(guestCtx, 'sgda_lister_aerodromes', {})).rejects.toMatchObject({ code: 'ROLE_NON_AUTORISE' })
  })

  test('Skills actifs et planificateur : le bon Skill est retenu pour un PAC', async () => {
    const { chargerSkillsActifs } = await import('../ia/skills/storeServeur')
    const chargement = await chargerSkillsActifs(admin)
    expect(chargement.skills.length).toBeGreaterThanOrEqual(4)
    const ids = chargement.skills.map(s => s.id)
    expect(ids).toEqual(expect.arrayContaining([
      'evaluation_pac',
      'inspection_surveillance_aerodromes',
      'redaction_administrative',
      'referentiels_oaci_ras',
    ]))

    const { planifierOrchestrationIA } = await import('../ia/orchestrateur/planificateur')
    const plan = planifierOrchestrationIA(
      { requete: 'Évalue le PAC de l’aérodrome de Tambacounda' },
      { skillsActifs: chargement.skills },
    )
    expect(plan.intention).toBe('ecart')
    expect(plan.skills?.map(s => s.id)).toContain('evaluation_pac')
    expect(plan.validationHumaineRequise).toBe(true)
  })

  test('Message simple « bonsoir » : vraie réponse IA rapide (pas de message prédéfini)', async () => {
    const { executerTacheIA } = await import('../ia/gateway')
    const { PROMPT_CONVERSATION_LEGERE } = await import('../ia/capacites/iaLegere')
    const debut = Date.now()
    const result = await executerTacheIA(
      'chat_interne',
      {
        messages: [
          { role: 'system', content: PROMPT_CONVERSATION_LEGERE },
          { role: 'user', content: 'Bonsoir' },
        ],
        temperature: 0.45,
        max_tokens: 160,
      },
      { userRole: 'inspector', agentId: 'copilote' },
    )
    const duree = Date.now() - debut
    expect(result.content.trim().length).toBeGreaterThan(5)
    expect(duree).toBeLessThan(15000)
    expect(result.provider).toBeTruthy()
  })

  test('Question réelle « aérodromes à risque élevé » : contexte SGDA réel + réponse IA', async () => {
    const { data: aerodromes } = await admin
      .from('aerodromes')
      .select('id, code_oaci, nom, region, type, statut_sgs, deleted_at')
      .is('deleted_at', null)
    const { data: profils } = await admin.from('profils_risque').select('*')
    const { data: ecarts } = await admin.from('ecarts').select('*').is('deleted_at', null)
    const profilsRisque = Object.fromEntries((profils || []).map((p: any) => [p.aerodrome_id, p]))

    const { construireContexteApplication } = await import('../ia/capacites/contexteApplication')
    const { PROMPT_APPLICATION } = await import('../ia/capacites/iaApplication')
    const { executerTacheIA } = await import('../ia/gateway')

    const contexte = construireContexteApplication('Quels sont les aérodromes à risque élevé ?', {
      aerodromes: aerodromes || [],
      profilsRisque,
      ecarts: ecarts || [],
    })
    expect(contexte.utilise).toBe(true)
    expect(contexte.texte).toContain('GOTT')
    expect(contexte.texte).toContain('Tambacounda')
    expect(contexte.sources.some(s => s.startsWith('Aérodromes SGDA'))).toBe(true)

    const result = await executerTacheIA(
      'chat_interne',
      {
        messages: [
          { role: 'system', content: PROMPT_APPLICATION },
          { role: 'user', content: `=== DONNÉES RÉELLES DE L'APPLICATION SGDA ===\n${contexte.texte}\n=== FIN DONNÉES APPLICATION ===\n\nQuestion : Quels sont les aérodromes à risque élevé ?` },
        ],
        temperature: 0.2,
        max_tokens: 900,
      },
      { userRole: 'inspector', agentId: 'copilote' },
    )
    expect(result.content.trim().length).toBeGreaterThan(20)
    expect(result.content).toMatch(/GOTT|Tambacounda/i)
  })

  test('Agent réel : composition Skills + RAG + outils MCP et exécution', async () => {
    const { executerAgentAdmin } = await import('../ia/agentsL2/executeur')
    const acteur = { userId: adminId, role: 'admin' }

    const apercu = await executerAgentAdmin(admin, acteur, {
      agentId: 'agent_pac_guide',
      requete: 'Prépare un guide institutionnel pour le PAC de GOTT',
      executer: false,
    })
    expect(apercu.mode).toBe('apercu')
    expect(apercu.composition.skillsRetenus.map(s => s.id)).toEqual(expect.arrayContaining([
      'evaluation_pac',
      'redaction_administrative',
    ]))
    expect(apercu.composition.outils.some(o => o.nom === 'sgda_profil_risque' && o.utilisable)).toBe(true)
    expect(apercu.flags.skillsRuntimeActives).toBe(true)

    const execution = await executerAgentAdmin(admin, acteur, {
      agentId: 'agent_pac_guide',
      requete: 'En deux phrases, explique comment tu rédiges un guide institutionnel à partir d’un PAC, sans inventer de données.',
      executer: true,
    })
    expect(execution.mode).toBe('execution')
    expect(typeof execution.reponse).toBe('string')
    expect((execution.reponse || '').trim().length).toBeGreaterThan(20)
  })

  test('Phase 2 réelle : décision d’action serveur (Gateway cloud, JSON validé, site résolu)', async () => {
    const { deciderActionServeur } = await import('../ia/actions/decisionServeur')

    const decision = await deciderActionServeur({
      admin,
      userId: adminId,
      userRole: 'inspector',
      question: 'Planifie une surveillance périodique à Tambacounda le 30 décembre 2026',
    })
    expect(decision.ok).toBe(true)
    expect(decision.decision).toBeDefined()
    expect(decision.decision!.outil).toBe('proposer_surveillance')
    expect(decision.decision!.parametres.site).toBe('GOTT')
    expect(decision.decision!.parametres.date_debut).toBe('2026-12-30')
    expect((decision.decision!.message || '').trim().length).toBeGreaterThan(10)

    const briefing = await deciderActionServeur({
      admin,
      userId: adminId,
      userRole: 'inspector',
      question: 'Génère le briefing PDF de GOBD',
    })
    expect(briefing.ok).toBe(true)
    expect(briefing.decision!.outil).toBe('generer_rapport_pdf')
    expect(briefing.decision!.parametres).toEqual({ type: 'briefing', site: 'GOBD' })
  })

  test('Rapport IA réel : collecte Supabase → JSON structuré validé (résumé + sections)', async () => {
    const { data: aerodromes } = await admin.from('aerodromes').select('*').is('deleted_at', null)
    const { data: profils } = await admin.from('profils_risque').select('*')
    const { data: ecarts } = await admin.from('ecarts').select('*').is('deleted_at', null)
    const { data: surveillances } = await admin.from('surveillances').select('*').is('deleted_at', null)
    const aeroGo = (aerodromes || []).find((a: any) => a.code_oaci === 'GOBD') || (aerodromes || [])[0]
    const etat = {
      aerodromes: aerodromes || [],
      profilsRisque: Object.fromEntries((profils || []).map((p: any) => [p.aerodrome_id, p])),
      ecarts: ecarts || [],
      surveillances: surveillances || [],
    }
    const { collecterPaquetRapport } = await import('../documents/rapportIA/donnees')
    const { construireMessageRedactionRapport, PROMPT_REDACTION_RAPPORT } = await import('../documents/rapportIA/prompt')
    const { extraireJsonObjet } = await import('../ia/actions/catalogue')
    const { normaliserRapportIA } = await import('../documents/rapportIA/modele')
    const { executerTacheIA } = await import('../ia/gateway')

    const paquet = collecterPaquetRapport({
      module: 'aerodrome',
      aerodromeId: aeroGo.id,
      instruction: 'Synthèse pour le Directeur général : situation générale, écarts critiques et priorités.',
    }, etat)
    expect(paquet.faits.length).toBeGreaterThan(1)

    const result = await executerTacheIA(
      'generation_contenu',
      {
        messages: [
          { role: 'system', content: PROMPT_REDACTION_RAPPORT },
          { role: 'user', content: construireMessageRedactionRapport(paquet, { format: 'pdf', redacteur: 'Test Live' }) },
        ],
        temperature: 0.2,
        max_tokens: 6000,
        response_format: { type: 'json_object' },
      },
      { userRole: 'inspector', agentId: 'rapport', metadata: { processus: 'rapport_ia_live' } },
    )
    const brut = extraireJsonObjet(result.content || '')
    expect(brut).not.toBeNull()
    const normalise = normaliserRapportIA(brut, {
      titre: paquet.metaSuggeree.titre,
      reference: paquet.metaSuggeree.reference,
      aerodrome: paquet.metaSuggeree.aerodrome,
    })
    expect(normalise.ok).toBe(true)
    if (!normalise.ok) return
    const rapport = normalise.rapport
    expect(rapport.meta.titre.length).toBeGreaterThan(5)
    expect(rapport.resume.length).toBeGreaterThan(0)
    expect(rapport.sections.length).toBeGreaterThanOrEqual(3)
    const texteComplet = JSON.stringify(rapport)
    expect(texteComplet).toContain(aeroGo.code_oaci)
  }, 240000)
})
