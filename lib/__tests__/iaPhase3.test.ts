// lib/__tests__/iaPhase3.test.ts
// Phase 3 : preuves cliquables, statistiques qualité IA, manifeste de
// souveraineté, jetons d'interopérabilité et hash de feedback.

import { hacherFeedbackIa } from '../ia/training/feedbackHash'
import { construirePreuvesCliquables } from '../ia/rag/preuves'
import { agregerQualiteIA, classifierWorkflow } from '../ia/qualite/statistiques'
import { construireManifesteSouverainete } from '../ia/souverainete/manifeste'
import {
  connecteurAutoriseScope,
  connecteurEstValide,
  hacherJetonInterop,
  prefixeJetonInterop,
  genererJetonInterop,
} from '../interop/connecteurs'

describe('feedback IA — empreinte basée sur le contenu', () => {
  test('deux textes de même longueur mais contenus différents ont des hashs différents', () => {
    const a = hacherFeedbackIa('agent-copilote', 'copilote', 'Réponse A sur GOTT')
    const b = hacherFeedbackIa('agent-copilote', 'copilote', 'Réponse B sur GOTT')
    expect(a).toHaveLength(64)
    expect(a).not.toBe(b)
  })

  test('espaces et casse normalisés : même feedback = même hash', () => {
    expect(hacherFeedbackIa('agent-copilote', 'copilote', '  Réponse   A  '))
      .toBe(hacherFeedbackIa('agent-copilote', 'copilote', 'réponse a'))
  })
})

describe('preuves cliquables', () => {
  test('construit document, url et url_preuve avec page', () => {
    const preuves = construirePreuvesCliquables(
      [{
        document_id: 'doc-1', document_nom: 'RAS 14', reference_base: 'RAS 14', version: '2026',
        statut: 'a_jour', reference: 'RAS 14 § 3.2', titre: 'Largeur de bande', contenu: 'Extrait...',
        domaine: 'PHY', priorite: 1, page: 12, chunk_id: 'c1',
      }],
      [{ id: 'doc-1', fichier_url: 'https://example.test/ras.pdf' }],
    )
    expect(preuves).toHaveLength(1)
    expect(preuves[0]).toMatchObject({
      id: 'c1',
      document_id: 'doc-1',
      url: 'https://example.test/ras.pdf',
      url_preuve: 'https://example.test/ras.pdf#page=12',
      reference: 'RAS 14 § 3.2',
    })
  })
})

describe('tableau de bord qualité IA', () => {
  test('agrège volume, succès, latence, tokens, local/cloud et workflows', () => {
    const now = Date.UTC(2026, 5, 10)
    const logs = [
      { created_at: new Date(now - 1000).toISOString(), tache: 'copilote_document', agent_id: 'copilote', mode: 'local', statut: 'succes', duree_ms: 100, tokens_total: 50 },
      { created_at: new Date(now - 2000).toISOString(), tache: 'copilote_document', agent_id: 'copilote', mode: 'cloud', statut: 'echec', duree_ms: 300, tokens_total: 20, code_erreur: 'TIMEOUT' },
      { created_at: new Date(now - 3000).toISOString(), tache: 'rediger_ecart', agent_id: 'ecart', mode: 'local', statut: 'succes', duree_ms: 200, tokens_total: 80 },
      { created_at: new Date(now - 60 * 86400000).toISOString(), tache: 'copilote_document', statut: 'succes' },
    ]
    const stats = agregerQualiteIA(logs, { jours: 30, now })
    expect(stats.global.total).toBe(3)
    expect(stats.global.tauxSucces).toBe(67)
    expect(stats.global.tokensTotal).toBe(150)
    expect(stats.global.local).toBe(2)
    expect(stats.parWorkflow.map(w => w.workflow)).toEqual(['Copilote', 'Écarts / PAC'])
    expect(stats.parWorkflow.find(w => w.workflow === 'Copilote')?.principalesErreurs[0]).toEqual({ code: 'TIMEOUT', nombre: 1 })
    expect(classifierWorkflow('certification_check', null)).toBe('Certification')
  })
})

describe('manifeste de souveraineté', () => {
  test('expose garanties, rôles et observations sans secret', () => {
    const m = construireManifesteSouverainete({
      env: { IA_GATEWAY_ENABLED: 'true', IA_AGENTS_ENABLED: 'true', IA_MCP_ENABLED: 'true', IA_SKILLS_ENABLED: 'true', GROQ_API_KEY: 'x' },
      observations: { appelsRecents: 10, appelsLocaux: 8, appelsCloud: 2 },
    })
    expect(m.modeleDeploiement).toBe('local-first')
    expect(m.donnees.promptsJournalises).toBe(false)
    expect(m.donnees.rolesExclus).toContain('focal_operator')
    expect(m.garanties.every(g => typeof g.actif === 'boolean')).toBe(true)
    expect(m.observations.partLocale).toBe(80)
    expect(JSON.stringify(m)).not.toContain('GROQ_API_KEY')
  })
})

describe('interopérabilité encadrée — jetons et scopes', () => {
  test('jeton aléatoire hashé, scope et expiration contrôlés', () => {
    const j = genererJetonInterop()
    expect(j.startsWith('sgda_live_')).toBe(true)
    expect(hacherJetonInterop(j)).not.toContain(j)
    expect(prefixeJetonInterop(j)).toBe(j.slice(0, 18))
    const c = { actif: true, expire_le: new Date(Date.now() + 3600000).toISOString(), scopes: ['lecture:aerodromes'] }
    expect(connecteurEstValide(c)).toBe(true)
    expect(connecteurEstValide({ ...c, actif: false })).toBe(false)
    expect(connecteurEstValide({ ...c, expire_le: new Date(Date.now() - 1000).toISOString() })).toBe(false)
    expect(connecteurAutoriseScope(c, 'lecture:aerodromes')).toBe(true)
    expect(connecteurAutoriseScope(c, 'lecture:etat_aerodrome')).toBe(false)
  })
})
