// lib/__tests__/contexteApplication.test.ts
// Contexte des données réelles SGDA injecté dans le copilote (sans pièce jointe).

import {
  construireContexteApplication,
  estActionApplicative,
  estActionOutil,
  estQuestionApplication,
} from '../ia/capacites/contexteApplication'

const etat = {
  aerodromes: [
    { id: 'a1', code_oaci: 'GOTT', nom: 'Aéroport de Tambacounda', region: 'Tambacounda', type: 'national', statut_sgs: 'complet' },
    { id: 'a2', code_oaci: 'GOBD', nom: 'Aéroport Blaise Diagne', region: 'Dakar', type: 'international', statut_sgs: 'complet' },
  ],
  profilsRisque: {
    a1: { score_global: 60, niveau: 'moyen', tendance: 'stable', c1: 20, c2: 50, c3: 55, c4: 70, c5: 45 },
    a2: { score_global: 82, niveau: 'faible', tendance: 'stable', c1: 80, c2: 70, c3: 75, c4: 65, c5: 80 },
  },
  ecarts: [
    { id: 'e1', aerodrome_id: 'a1', reference: 'ECA-1', libelle: 'Fissure piste', niveau_risque: 'critique', statut: 'ouvert', delai_pac: '2026-12-31' },
    { id: 'e2', aerodrome_id: 'a1', reference: 'ECA-2', libelle: 'Marquage', niveau_risque: 'eleve', statut: 'preuves_soumises' },
  ],
  surveillances: [
    { id: 's1', aerodrome_id: 'a1', type: 'periodique', statut: 'transmise', date_debut: '2026-02-02', date_fin: '2026-02-04', score_global: 60 },
  ],
}

describe('contexte application SGDA', () => {
  test('détecte les questions sur les données de l’application', () => {
    expect(estQuestionApplication('Quels sont les aérodromes à risque élevé ?')).toBe(true)
    expect(estQuestionApplication('Liste les écarts critiques de GOTT')).toBe(true)
    expect(estQuestionApplication('bonjour')).toBe(false)
    expect(estQuestionApplication('Rédige un guide sur la sécurité')).toBe(false)
  })

  test('distingue une question de données d’une action applicative', () => {
    expect(estActionApplicative('Quels sont les aérodromes à risque élevé ?')).toBe(false)
    expect(estActionApplicative('Planifie une surveillance périodique à GOTT')).toBe(true)
    expect(estActionApplicative('Génère le rapport PDF de GOTT')).toBe(true)
    expect(estActionApplicative('Crée un écart critique')).toBe(true)
  })

  test('estActionOutil : seules les écritures ou générations de fichiers déclenchent le mode actions', () => {
    expect(estActionOutil('Planifie une surveillance périodique à GOTT')).toBe(true)
    expect(estActionOutil('Prépare la checklist de GOTT')).toBe(true)
    expect(estActionOutil('Génère le rapport PDF de GOTT')).toBe(true)
    expect(estActionOutil('Fais un briefing de GOBD en Word')).toBe(true)
    expect(estActionOutil('Rédige le rapport de synthèse du réseau en PDF')).toBe(true)
    expect(estActionOutil('Crée un écart critique')).toBe(true)
    expect(estActionOutil('Rédige un courrier aux exploitants')).toBe(false)
    expect(estActionOutil('Rédige le rapport de synthèse de GOTT')).toBe(false)
    expect(estActionOutil('Fais un rapport sur Tambacounda')).toBe(false)
    expect(estActionOutil('Quel est le programme de surveillance 2026 ?')).toBe(false)
    expect(estActionOutil('Quels sont les aérodromes à risque élevé ?')).toBe(false)
  })

  test('injecte les aérodromes, scores, niveaux et écarts réels', () => {
    const ctx = construireContexteApplication('Quels sont les aérodromes à risque élevé ?', etat)
    expect(ctx.utilise).toBe(true)
    expect(ctx.intention).toBe('risque')
    expect(ctx.texte).toContain('GOTT')
    expect(ctx.texte).toContain('Aéroport de Tambacounda')
    expect(ctx.texte).toContain('score 60/100')
    expect(ctx.texte).toContain('niveau Moyen')
    expect(ctx.texte).toContain('critiques 1')
    expect(ctx.sources).toEqual(expect.arrayContaining(['Aérodromes SGDA (2)', 'Profils de risque (2)']))
  })

  test('inclut le détail des écarts ouverts pour une question écarts', () => {
    const ctx = construireContexteApplication('Quels sont les écarts ouverts à GOTT ?', etat)
    expect(ctx.utilise).toBe(true)
    expect(ctx.intention).toBe('ecarts')
    expect(ctx.texte).toContain('ÉCARTS OUVERTS')
    expect(ctx.texte).toContain('ECA-1')
    expect(ctx.texte).toContain('Critique')
    expect(ctx.texte).toContain('Ouvert')
  })

  test('retourne un contexte vide pour une question hors application', () => {
    const ctx = construireContexteApplication('Rédige un courrier de félicitations', etat)
    expect(ctx.utilise).toBe(false)
    expect(ctx.texte).toBe('')
  })

  test('couvre aussi les événements, dossiers et formations', () => {
    const etendu = {
      ...etat,
      evenements: [
        { id: 'ev1', aerodrome_id: 'a1', reference: 'EVT-2026-01', type: 'incursion', gravite: 'critique', statut: 'analyse', date: '2026-12-01', localisation: 'Piste' },
      ],
      dossiers: [
        { id: 'd1', aerodrome_id: 'a1', reference: 'DOS-GOTT-2026-01', titre: 'Instruction certification', categorie: 'reglementaire', statut: 'en_cours', progression: 60, date_limite: '2026-12-31' },
      ],
      formations: [
        { id: 'f1', reference: 'FORM-2026-01', titre: 'SSLIA', type: 'continue', domaines: ['SLI'], date: '2026-11-02', statut: 'terminee', participants: ['u1', 'u2'] },
      ],
    }
    const evts = construireContexteApplication('Quels sont les événements à GOTT ?', etendu)
    expect(evts.intention).toBe('evenement')
    expect(evts.texte).toContain('EVT-2026-01')
    expect(evts.sources).toEqual(expect.arrayContaining(['Événements de sécurité SGDA (1)']))

    const dossiers = construireContexteApplication('Où en est le dossier DOS-GOTT-2026-01 ?', etendu)
    expect(dossiers.intention).toBe('dossier')
    expect(dossiers.texte).toContain('DOS-GOTT-2026-01')
    expect(dossiers.sources).toEqual(expect.arrayContaining(['Dossiers techniques SGDA (1)']))

    const formations = construireContexteApplication('Quelles formations sont planifiées ?', etendu)
    expect(formations.intention).toBe('formation')
    expect(formations.texte).toContain('FORM-2026-01')
    expect(formations.sources).toEqual(expect.arrayContaining(['Formations SGDA (1)']))
  })

  test('certification/homologation : filtre le site cité et ne mélange jamais les autres sites', () => {
    const etatCert = {
      ...etat,
      certifications: [
        { id: 'c-gobd', aerodrome_id: 'a2', reference: 'CERT-GOBD-2026', phase_active: 2, statut_global: 'en_cours', date_expiration: '2027-01-31' },
      ],
      homologations: [
        { id: 'h-gogg', aerodrome_id: 'a3', reference: 'HOMO-GOGG-2026', phase_active: 3, statut_global: 'archive', date_expiration: '2026-12-31' },
      ],
    }
    const gottHomo = construireContexteApplication('Où en est l’homologation de GOTT ?', etatCert)
    expect(gottHomo.texte).toContain('GOTT')
    expect(gottHomo.texte).toContain('aucune donnée enregistrée')
    expect(gottHomo.texte).not.toContain('GOGG')
    expect(gottHomo.texte).not.toContain('GOBD')

    const gobdCert = construireContexteApplication('Où en est la certification de GOBD ?', etatCert)
    expect(gobdCert.texte).toContain('CERT-GOBD-2026')
    expect(gobdCert.texte).toContain('phase 2')
    expect(gobdCert.texte).not.toContain('GOGG')
  })
})
