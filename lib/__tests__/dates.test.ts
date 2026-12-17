import { formatDateCourte, formatDateHeure } from '@/lib/utils'

describe('formatDateCourte / formatDateHeure', () => {
  test('date courte au format jj/mm/aaaa', () => {
    expect(formatDateCourte('2026-12-17T10:30:00')).toBe('17/12/2026')
  })

  test('date courte accepte un objet Date', () => {
    expect(formatDateCourte(new Date(2026, 0, 5, 8, 0))).toBe('05/01/2026')
  })

  test('date et heure au format jj/mm/aaaa hh:mm', () => {
    const out = formatDateHeure(new Date(2026, 11, 17, 9, 5))
    expect(out).toMatch(/^17\/12\/2026\s+09:05$/)
  })

  test('valeur absente ou invalide renvoie un tiret cadratin', () => {
    expect(formatDateCourte(null)).toBe('—')
    expect(formatDateCourte(undefined)).toBe('—')
    expect(formatDateCourte('')).toBe('—')
    expect(formatDateCourte('pas-une-date')).toBe('—')
    expect(formatDateHeure('')).toBe('—')
    expect(formatDateHeure(new Date('invalid'))).toBe('—')
  })
})
