// lib/services/__tests__/emailTemplate.test.ts
import {
  construireEmailHtml,
  construireEmailTexte,
  construirePromptPersonnalisationEmail,
  construireSalutationEmail,
  extraireCorpsEmail,
  htmlVersTexteEmail,
  nettoyerMessageEmail,
  resoudreMessageModele,
} from '../emailTemplate'
import { personnalisationEmailActive } from '../emailPersonalization'

describe('emailTemplate — résolution des modèles historiques', () => {
  test('pac-soumis / pac-accepte / pac-refuse / ecart-pac-requis / ecart-evenement', () => {
    expect(resoudreMessageModele('pac-soumis', { reference: 'ECA-2026-001', aerodrome: 'GOBD' }))
      .toContain('PAC')
    expect(resoudreMessageModele('pac-soumis', { reference: 'ECA-2026-001', aerodrome: 'GOBD' }))
      .toContain('ECA-2026-001 — GOBD')
    expect(resoudreMessageModele('pac-accepte', { reference: 'ECA-1', commentaire: 'Conforme' }))
      .toContain('accepté')
    expect(resoudreMessageModele('pac-refuse', { reference: 'ECA-1', commentaire: 'Actions insuffisantes' }))
      .toContain('refusé')
    expect(resoudreMessageModele('ecart-pac-requis', { reference: 'ECA-2', libelle: 'Balise HS', niveau: 'eleve', delai: '30/01/2027' }))
      .toContain('avant le 30/01/2027')
    expect(resoudreMessageModele('ecart-evenement', { reference: 'ECA-3', evenement: 'EVT-1', aerodrome: 'GOBD' }))
      .toContain('EVT-1')
    expect(resoudreMessageModele('inconnu', {})).toBeNull()
  })
})

describe('emailTemplate — nettoyage et personnalisation', () => {
  test('nettoie HTML, signatures historiques et formule d’appel', () => {
    expect(htmlVersTexteEmail('<p>Bonjour <strong>Oumar</strong></p><ul><li>Action 1</li></ul>'))
      .toContain('Bonjour Oumar')
    expect(nettoyerMessageEmail('Bonjour Oumar,\n\nUn écart est en retard.\n\nCordialement,\nANACIM - SGDA'))
      .toBe('Bonjour Oumar,\n\nUn écart est en retard.')
    expect(extraireCorpsEmail('Bonjour Oumar,\n\nMerci de traiter le PAC.')).toBe('Merci de traiter le PAC.')
    expect(construireSalutationEmail('Oumar')).toBe('Bonjour Oumar,')
    expect(construireSalutationEmail(undefined)).toBe('Bonjour,')
  })

  test('prompt IA : contextualisé, sans invention, sans formule d’appel', () => {
    const prompt = construirePromptPersonnalisationEmail({
      sujet: 'PAC refusé - ECA-2026-001',
      message: 'Votre PAC a été refusé.',
      prenom: 'Oumar',
      role: 'inspector',
      contexte: { reference: 'ECA-2026-001' },
    })
    expect(prompt).toContain('AERORISQ')
    expect(prompt).toContain('Ne rien inventer')
    expect(prompt).toContain('Oumar')
    expect(prompt).toContain('ECA-2026-001')
    expect(prompt).toContain("formule d'appel")
  })
})

describe('emailTemplate — enveloppe SGDA + AERORISQ', () => {
  test('HTML et texte contiennent la signature SGDA / AERORISQ et échappent le contenu', () => {
    const html = construireEmailHtml({
      sujet: 'Écart <critique>',
      salutation: 'Bonjour Oumar,',
      corps: 'Message avec <script>alert(1)</script> et lien.',
      lien: 'https://sgda.anacim.sn/plans-actions/123',
      signaturePersonnalisee: 'Direction de la Navigation Aérienne',
      nomExpediteur: 'SGDA ANACIM',
    })
    expect(html).toContain('SGDA — ANACIM')
    expect(html).toContain('Propulsé par AERORISQ')
    expect(html).toContain('Direction de la Navigation Aérienne')
    expect(html).toContain('&lt;script&gt;')
    expect(html).not.toContain('<script>alert(1)</script>')
    expect(html).toContain('Écart &lt;critique&gt;')

    const texte = construireEmailTexte({
      salutation: 'Bonjour Oumar,',
      corps: 'Un PAC vous attend.',
      lien: 'https://sgda.anacim.sn',
      signaturePersonnalisee: 'Direction de la Navigation Aérienne',
    })
    expect(texte).toContain('Bonjour Oumar,')
    expect(texte).toContain('SGDA / ANACIM')
    expect(texte).toContain('Propulsé par AERORISQ')
  })

  test('interrupteur IA email', () => {
    expect(personnalisationEmailActive({})).toBe(true)
    expect(personnalisationEmailActive({ EMAIL_AI_PERSONALIZATION: 'false' })).toBe(false)
    expect(personnalisationEmailActive({ EMAIL_AI_PERSONALIZATION: 'true' })).toBe(true)
  })
})
