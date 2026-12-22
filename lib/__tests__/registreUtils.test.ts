// lib/__tests__/registreUtils.test.ts
// Normalisation des références du registre officiel et métadonnées d'archivage.

import { createStore } from 'zustand/vanilla'
import type { StateCreator } from 'zustand'
import {
  estReferenceTechnique,
  referenceSurveillanceRegistre,
  registreUtils,
} from '../registreUtils'
import { createRegistresSlice, type RegistreEntry, type RegistreSlice } from '../store/registresSlice'

jest.mock('../datastore', () => ({
  saveRegistreEntry: async (e: unknown) => ({ data: e, error: null }),
  deleteRegistreEntryFromDB: async () => ({ error: null }),
}))

const aero = { id: 'aero-1', code_oaci: 'GOBD', nom: 'AIBD' }

describe('références humaines du registre', () => {
  test('détecte une référence technique UUID', () => {
    expect(estReferenceTechnique('f0b28dd8-0f24-4eca-b662-281aac556e2c')).toBe(true)
    expect(estReferenceTechnique('SURV-GOBD-2026-CERT-01')).toBe(false)
  })

  test('génère une référence lisible et incrémentale pour une surveillance', () => {
    const surv = { id: 'uuid-1', type: 'certification', date_debut: '2026-12-22T00:00:00Z', aerodrome_id: 'aero-1' }
    expect(referenceSurveillanceRegistre(surv, aero, [])).toBe('SURV-GOBD-2026-CERT-01')
    expect(referenceSurveillanceRegistre(surv, aero, [{ reference: 'SURV-GOBD-2026-CERT-01' }]))
      .toBe('SURV-GOBD-2026-CERT-02')
  })

  test('l’entrée de surveillance n’utilise jamais l’UUID comme référence', () => {
    const surv = {
      id: 'f0b28dd8-0f24-4eca-b662-281aac556e2c',
      type: 'periodique',
      date_debut: '2026-12-22',
      date_entree: '2026-12-22',
      aerodrome_id: 'aero-1',
      observations: '',
    }
    const entry = registreUtils.toRegistreEntryFromSurveillance(surv, { ...aero, code_oaci: 'GOSS' }, [])
    expect(entry.reference).toBe('SURV-GOSS-2026-PER-01')
    expect(entry.reference).not.toBe(surv.id)
  })

  test('l’entrée de certification porte le certificat, la date et le statut officiel', () => {
    const cert = {
      id: 'cert-1',
      reference: 'CERT-GOBD-2026',
      aerodrome_id: 'aero-1',
      statut_global: 'certifie',
      phase_active: 5,
      created_at: '2026-10-04T00:00:00Z',
      phases_data: {
        phase4: {
          numero_certificat: 'ANACIM/CERT/GOBD/2026/001',
          date_delivrance: '2026-12-22',
          date_expiration: '2031-12-22',
          certificat_url: 'https://x/certificat.pdf',
        },
        phase5: { statut_officiel: 'certifie', date_publication_aip: '2026-12-22', reference_aip: 'AIP/SENEGAL/GOBD/2026-01' },
      },
    }
    const entry = registreUtils.toRegistreEntryFromCertification(cert, aero)
    expect(entry.reference).toBe('CERT-GOBD-2026')
    expect(entry.date_entree).toBe('2026-12-22')
    expect(entry.metadata).toMatchObject({
      numero_certificat: 'ANACIM/CERT/GOBD/2026/001',
      date_delivrance: '2026-12-22',
      statut_officiel: 'certifie',
      reference_aip: 'AIP/SENEGAL/GOBD/2026-01',
    })
    expect(entry.fichiers?.some(f => f.url === 'https://x/certificat.pdf')).toBe(true)
  })
})

describe('addRegistreEntry — mise à jour de la fiche archivée', () => {
  test('met à jour la fiche existante au lieu de garder un ancien archivage', async () => {
    const s = createStore<RegistreSlice>()(
      createRegistresSlice as unknown as StateCreator<RegistreSlice, [], [], RegistreSlice>,
    )
    const base = {
      id: 'r1',
      type: 'certification',
      reference: 'CERT-GOBD-2026',
      titre: 'Certification GOBD — CERT-GOBD-2026',
      description: 'Certification certifie — Phase 5/5',
      date_entree: '2026-10-04',
      fichiers: [],
      timeline: [],
      statut: 'valide',
      auto_generated: true,
      source_id: 'cert-1',
      source_type: 'certification',
      created_at: '2026-12-22T00:00:00Z',
      created_by: 'u1',
    } as RegistreEntry
    await s.getState().addRegistreEntry(base)
    const maj = {
      ...base,
      id: 'autre-id',
      titre: 'Certification GOBD — ANACIM/CERT/GOBD/2026/001',
      date_entree: '2026-12-22',
      metadata: { numero_certificat: 'ANACIM/CERT/GOBD/2026/001', date_delivrance: '2026-12-22', statut_officiel: 'certifie' },
      timeline: [{ id: 't1', etape: 'Publication du statut AIP', date: '2026-12-22', acteur: 'Système', acteur_role: 'systeme' }],
    } as RegistreEntry
    await s.getState().addRegistreEntry(maj)
    const entries = s.getState().registreEntries
    expect(entries).toHaveLength(1)
    expect(entries[0].id).toBe(base.id)
    expect(entries[0].date_entree).toBe('2026-12-22')
    expect(entries[0].metadata).toMatchObject({ numero_certificat: 'ANACIM/CERT/GOBD/2026/001' })
    expect(entries[0].timeline).toHaveLength(1)
  })
})
