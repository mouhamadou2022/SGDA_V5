// lib/__tests__/datastoreReparation.test.ts
// Auto-réparation des écritures PostgREST : une colonne absente du schéma
// (migration non exécutée) ne doit pas faire échouer toute la sauvegarde.
import { ecrireAvecReparation, extraireColonneInconnue } from '../datastore/_shared'

describe('extraireColonneInconnue', () => {
  test('message PostgREST PGRST204 (colonne absente du schema cache)', () => {
    expect(extraireColonneInconnue(
      "Could not find the 'evalue_par' column of 'enquetes' in the schema cache",
    )).toBe('evalue_par')
  })

  test('message PostgreSQL 42703', () => {
    expect(extraireColonneInconnue(
      'column enquetes.date_debut does not exist',
    )).toBe('date_debut')
  })

  test('erreur non liée à une colonne → null', () => {
    expect(extraireColonneInconnue('duplicate key value violates unique constraint')).toBeNull()
    expect(extraireColonneInconnue('')).toBeNull()
  })
})

describe('ecrireAvecReparation', () => {
  test('retire la colonne fautive et réessaie jusqu’au succès', async () => {
    const tentatives: Record<string, unknown>[] = []
    const ecrire = async (p: Record<string, unknown>) => {
      tentatives.push({ ...p })
      if ('evalue_par' in p) {
        return { data: null, error: { message: "Could not find the 'evalue_par' column of 'enquetes' in the schema cache" } }
      }
      if ('evaluation_statut' in p) {
        return { data: null, error: { message: "Could not find the 'evaluation_statut' column of 'enquetes' in the schema cache" } }
      }
      return { data: { ok: true }, error: null }
    }

    const result = await ecrireAvecReparation(ecrire, {
      statut: 'active',
      evaluation_statut: 'retournee',
      evalue_par: 'u1',
    })

    expect(result.error).toBeNull()
    expect(result.data).toEqual({ ok: true })
    expect(tentatives).toHaveLength(3)
    // La sauvegarde partielle conserve bien les colonnes existantes.
    expect(tentatives[2]).toEqual({ statut: 'active' })
  })

  test('erreur non réparable → une seule tentative et l’erreur est remontée', async () => {
    const ecrire = jest.fn(async () => ({
      data: null,
      error: { message: 'permission denied for table enquetes' },
    }))

    const result = await ecrireAvecReparation(ecrire, { statut: 'active' })

    expect(ecrire).toHaveBeenCalledTimes(1)
    expect(result.data).toBeNull()
    expect(result.error).toContain('permission denied')
  })

  test('colonne signalée absente du payload → arrêt immédiat', async () => {
    const ecrire = jest.fn(async () => ({
      data: null,
      error: { message: "Could not find the 'autre_colonne' column of 'enquetes' in the schema cache" },
    }))

    const result = await ecrireAvecReparation(ecrire, { statut: 'active' })

    expect(ecrire).toHaveBeenCalledTimes(1)
    expect(result.error).toContain('autre_colonne')
  })
})
