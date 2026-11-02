import { describe, expect, it } from 'vitest'
import { groupAccountForDisplay } from '../app/utils/accountGroups'

describe('groupAccountForDisplay (#811)', () => {
  it('IBAN — группами по четыре', () => {
    expect(groupAccountForDisplay('BY04ALFA30120000000000000000')).toBe('BY04 ALFA 3012 0000 0000 0000 0000')
  })
  it('хвост короче четырёх остаётся отдельной группой', () => {
    expect(groupAccountForDisplay('BY04ALFA301')).toBe('BY04 ALFA 301')
  })
  it('короткое и «не номер» — без изменений', () => {
    expect(groupAccountForDisplay('BY04')).toBe('BY04')
    expect(groupAccountForDisplay('BY00 ALFA 3012')).toBe('BY00 ALFA 3012')
    expect(groupAccountForDisplay('3012/0001')).toBe('3012/0001')
    expect(groupAccountForDisplay('СЧЁТ12345678')).toBe('СЧЁТ12345678')
    expect(groupAccountForDisplay('')).toBe('')
  })
})
