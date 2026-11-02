import { describe, expect, it } from 'vitest'
import { accountFilterOptions, pageRangeCaption, sharedCurrency, shortAccount } from '~/utils/appOperationsView'

const op = (account: string, currency = 'BYN', ownBank?: string) => ({ account, currency, ownBank })

describe('appOperationsView (#805)', () => {
  it('фильтр реквизита — только при двух и более счетах, банк — только если записан', () => {
    expect(accountFilterOptions([op('BY10A0001'), op('BY10A0001')])).toEqual([])
    const opts = accountFilterOptions([op('BY10A0001', 'BYN', 'Альфа-Банк'), op('BY20B0002'), op('BY10A0001'), op('')])
    expect(opts).toEqual([
      { value: 'BY10A0001', label: 'Альфа-Банк · …0001', count: 2 },
      { value: 'BY20B0002', label: '…0002', count: 1 }
    ])
  })
  it('shortAccount', () => {
    expect(shortAccount('BY10 DEMO 0001')).toBe('…0001')
    expect(shortAccount('123')).toBe('123')
  })
  it('валюта в шапке — только общая для всех строк', () => {
    expect(sharedCurrency([op('a'), op('b')])).toBe('BYN')
    expect(sharedCurrency([op('a'), op('b', 'USD')])).toBe('')
    expect(sharedCurrency([op('a', '')])).toBe('')
    expect(sharedCurrency([])).toBe('')
  })
  it('подпись пагинации', () => {
    expect(pageRangeCaption(1, 20, 64)).toBe('1–20 из 64')
    expect(pageRangeCaption(4, 20, 64)).toBe('61–64 из 64')
    expect(pageRangeCaption(1, 20, 0)).toBe('')
  })
})
