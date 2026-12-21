// lib/__tests__/actionsIaCatalogue.test.ts
// Catalogue serveur des actions IA + validation stricte de la décision JSON.

import {
  ACTIONS_IA,
  construirePromptDecisionAction,
  extraireJsonObjet,
  resoudreSiteConnu,
  validerDecisionAction,
} from '../ia/actions/catalogue'

const SITES = [
  { code_oaci: 'GOTT', nom: 'Aéroport de Tambacounda', region: 'Tambacounda' },
  { code_oaci: 'GOBD', nom: 'Aérodrome International Blaise DIAGNE (AIBD)', region: 'Dakar' },
]

describe('catalogue actions IA (Phase 2)', () => {
  test('6 actions d’écriture déclarées avec schéma et rôles admin/inspector', () => {
    expect(ACTIONS_IA.map(a => a.nom).sort()).toEqual([
      'creer_ecart',
      'generer_rapport_ia',
      'generer_rapport_pdf',
      'generer_rapport_word',
      'preparer_checklist',
      'proposer_surveillance',
    ])
    for (const action of ACTIONS_IA) {
      expect(action.ecriture).toBe(true)
      expect([...action.rolesAutorises].sort()).toEqual(['admin', 'inspector'])
      expect(action.schema.required.length).toBeGreaterThan(0)
    }
  })

  test('prompt de décision : outils, sites connus et date du jour', () => {
    const prompt = construirePromptDecisionAction(SITES, '2026-12-21')
    expect(prompt).toContain('proposer_surveillance')
    expect(prompt).toContain('generer_rapport_pdf')
    expect(prompt).toContain('GOTT — Aéroport de Tambacounda')
    expect(prompt).toContain('Date du jour : 2026-12-21')
    expect(prompt).toContain('UNIQUEMENT par un objet JSON valide')
  })

  test('extraction JSON tolère les fences markdown et le bruit autour', () => {
    expect(extraireJsonObjet('```json\n{"outil":"aucune","message":"ok"}\n```')).toEqual({ outil: 'aucune', message: 'ok' })
    expect(extraireJsonObjet('Voici : {"outil":"creer_ecart"} fin')).toEqual({ outil: 'creer_ecart' })
    expect(extraireJsonObjet('pas du json')).toBeNull()
  })

  test('validation : action valide, paramètres nettoyés (clés inconnues ignorées)', () => {
    const res = validerDecisionAction({
      outil: 'proposer_surveillance',
      parametres: {
        site: 'GOTT',
        date_debut: '2026-12-30',
        type: 'PERIODIQUE',
        motif: 'Surveillance annuelle',
        inconnu: 'x',
      },
      message: 'Je propose une surveillance périodique à GOTT le 30 décembre 2026.',
      justification: 'Surveillance annuelle',
    }, { role: 'inspector' })
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.decision.outil).toBe('proposer_surveillance')
    expect(res.decision.parametres).toEqual({
      site: 'GOTT',
      date_debut: '2026-12-30',
      type: 'periodique',
      motif: 'Surveillance annuelle',
    })
    expect(res.decision.parametres).not.toHaveProperty('inconnu')
  })

  test('validation : aucun outil sans message refusé, aucune + message accepté', () => {
    expect(validerDecisionAction({ outil: 'aucune', parametres: {} }, { role: 'inspector' })).toMatchObject({ ok: false, code: 'MESSAGE_MANQUANT' })
    const res = validerDecisionAction({ outil: 'aucune', message: 'Précisez le site et la date.' }, { role: 'inspector' })
    expect(res.ok).toBe(true)
    if (res.ok) {
      expect(res.decision.outil).toBe('aucune')
      expect(res.decision.parametres).toEqual({})
      expect(res.decision.message).toContain('Précisez')
    }
  })

  test('validation : outil inconnu, paramètres manquants, date/enum invalides', () => {
    expect(validerDecisionAction({ outil: 'supprimer_tout', parametres: {} }, { role: 'inspector' })).toMatchObject({ ok: false, code: 'OUTIL_INCONNU' })
    expect(validerDecisionAction({ outil: 'creer_ecart', parametres: { site: 'GOTT' } }, { role: 'inspector' })).toMatchObject({ ok: false, code: 'PARAMETRES_MANQUANTS' })
    expect(validerDecisionAction({ outil: 'proposer_surveillance', parametres: { site: 'GOTT', date_debut: '30/12/2026' } }, { role: 'inspector' })).toMatchObject({ ok: false, code: 'PARAMETRES_INVALIDES' })
    expect(validerDecisionAction({ outil: 'creer_ecart', parametres: { site: 'GOTT', domaine: 'XXX', libelle: 'Test', niveau_risque: 'critique' } }, { role: 'inspector' })).toMatchObject({ ok: false, code: 'PARAMETRES_INVALIDES' })
    expect(validerDecisionAction({ outil: 'creer_ecart', parametres: { site: 'GOTT', domaine: 'SGS', libelle: 'Test', niveau_risque: 'urgent' } }, { role: 'inspector' })).toMatchObject({ ok: false, code: 'PARAMETRES_INVALIDES' })
  })

  test('validation : rôles écriture seulement (dg_anacim et guest refusés)', () => {
    const decision = { outil: 'creer_ecart', parametres: { site: 'GOTT', domaine: 'SGS', libelle: 'Fissure', niveau_risque: 'critique' } }
    expect(validerDecisionAction(decision, { role: 'dg_anacim' })).toMatchObject({ ok: false, code: 'ROLE_NON_AUTORISE' })
    expect(validerDecisionAction(decision, { role: 'guest' })).toMatchObject({ ok: false, code: 'ROLE_NON_AUTORISE' })
    expect(validerDecisionAction(decision, { role: 'admin' }).ok).toBe(true)
  })

  test('validation : rapports PDF/Word (site requis pour briefing/checklist, absent pour national)', () => {
    expect(validerDecisionAction({ outil: 'generer_rapport_pdf', parametres: { type: 'briefing' } }, { role: 'inspector' })).toMatchObject({ ok: false, code: 'PARAMETRES_MANQUANTS' })
    const briefing = validerDecisionAction({ outil: 'generer_rapport_pdf', parametres: { type: 'briefing', site: 'GOBD' } }, { role: 'inspector' })
    expect(briefing.ok).toBe(true)
    if (briefing.ok) expect(briefing.decision.parametres).toEqual({ type: 'briefing', site: 'GOBD' })
    const certif = validerDecisionAction({ outil: 'generer_rapport_word', parametres: { type: 'certification', site: 'GOBD' } }, { role: 'inspector' })
    expect(certif.ok).toBe(true)
    if (certif.ok) expect(certif.decision.parametres).toEqual({ type: 'certification' })
  })

  test('validation : rapport IA contextuel (format, module, sujet requis)', () => {
    expect(validerDecisionAction({ outil: 'generer_rapport_ia', parametres: { format: 'PDF', sujet: 'Synthèse pour le DG' } }, { role: 'inspector' })).toMatchObject({
      ok: true,
      decision: {
        outil: 'generer_rapport_ia',
        parametres: { format: 'pdf', sujet: 'Synthèse pour le DG' },
      },
    })
    expect(validerDecisionAction({ outil: 'generer_rapport_ia', parametres: { format: 'html', sujet: 'Test' } }, { role: 'inspector' })).toMatchObject({ ok: false, code: 'PARAMETRES_INVALIDES' })
    expect(validerDecisionAction({ outil: 'generer_rapport_ia', parametres: { format: 'word' } }, { role: 'inspector' })).toMatchObject({ ok: false, code: 'PARAMETRES_MANQUANTS' })
    const complet = validerDecisionAction({ outil: 'generer_rapport_ia', parametres: { format: 'word', sujet: 'Suivi PAC AIBD', module: 'surveillance', site: 'GOBD' } }, { role: 'admin' })
    expect(complet.ok).toBe(true)
    if (complet.ok) expect(complet.decision.parametres).toEqual({ format: 'word', sujet: 'Suivi PAC AIBD', module: 'surveillance', site: 'GOBD' })
  })

  test('résolution d’un site saisi vers le code OACI connu', () => {
    expect(resoudreSiteConnu('gott', SITES)).toBe('GOTT')
    expect(resoudreSiteConnu('Tambacounda', SITES)).toBe('GOTT')
    expect(resoudreSiteConnu('Aéroport de Tambacounda', SITES)).toBe('GOTT')
    expect(resoudreSiteConnu('Blaise Diagne', SITES)).toBe('GOBD')
    expect(resoudreSiteConnu('Aéroport inconnu', SITES)).toBe('Aéroport inconnu')
  })
})
