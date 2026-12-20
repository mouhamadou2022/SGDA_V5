import {
  estEcartSgs,
  infosNiveauEcart,
  libelleNiveauEcart,
  maturiteEcart,
  rangMaturite,
} from '../ecarts/niveauEcart'

describe('niveauEcart — SGS évalué selon la maturité PAOE', () => {
  const surveillanceSgs = {
    id: 'surv-1',
    aerodrome_id: 'aero-1',
    created_at: '2026-01-01T00:00:00Z',
    sgs_evaluation_prepa: {
      scoreGlobal: 51,
      composantes: [
        { id: 1, label: 'Politique et objectifs de sécurité', niveauGlobal: 'approprie' },
        { id: 5, label: 'Gestion des interfaces', niveauGlobal: 'present' },
      ],
    },
  }

  test('un écart SGS affiche une maturité, jamais un niveau de risque', () => {
    const ecart = {
      domaine: 'SGS',
      niveau_risque: 'moyen',
      ref_reglementaire: 'RAS 19 ; OACI Annexe 19 — Composante 5: Gestion des interfaces',
      surveillance_id: 'surv-1',
      aerodrome_id: 'aero-1',
    }
    const infos = infosNiveauEcart(ecart, { surveillances: [surveillanceSgs] })
    expect(estEcartSgs(ecart)).toBe(true)
    expect(infos.kind).toBe('maturite')
    expect(infos.label).toBe('Présent')
    expect(infos.badgeClass).toBe('badge muted')
    expect(libelleNiveauEcart(ecart, { surveillances: [surveillanceSgs] })).toBe('Présent')
  })

  test('sans composante identifiable, la maturité globale SGS sert de repli', () => {
    const ecart = {
      domaine: 'SGS',
      niveau_risque: 'moyen',
      ref_reglementaire: 'RAS 19',
      surveillance_id: 'surv-1',
      aerodrome_id: 'aero-1',
    }
    expect(maturiteEcart(ecart, surveillanceSgs.sgs_evaluation_prepa)).toBe('approprie')
  })

  test('sans évaluation disponible, le repli historique niveau_risque → maturité s’applique', () => {
    const ecart = { domaine: 'SGS', niveau_risque: 'critique', ref_reglementaire: 'RAS 19' }
    expect(maturiteEcart(ecart, null)).toBe('absent')
    expect(libelleNiveauEcart(ecart)).toBe('Absent')
  })

  test('un écart non-SGS conserve le badge de niveau de risque OACI', () => {
    const infos = infosNiveauEcart({ domaine: 'OPS', niveau_risque: 'eleve' })
    expect(infos.kind).toBe('risque')
    expect(infos.label).toBe('Élevé')
    expect(infos.badgeClass).toContain('eleve')
  })

  test('rangMaturite ordonne absent < présent < approprié < opérationnel < efficace', () => {
    expect(rangMaturite('absent')).toBe(0)
    expect(rangMaturite('present')).toBe(1)
    expect(rangMaturite('approprie')).toBe(2)
    expect(rangMaturite('operationnel')).toBe(3)
    expect(rangMaturite('efficace')).toBe(4)
  })
})
