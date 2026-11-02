import { describe, expect, it } from 'vitest'
import { bankAccountsCounter, filterBankAccounts } from '../app/utils/bankAccountSearch'
import { BANK_LABELS } from '../app/utils/bankLabels'

const rows = [
  { provider: 'alfa-by', accountKey: 'BY20ALFA30120000000000000001' },
  { provider: 'prior-by', accountKey: 'BY86PJCB30120000000000000002' },
  { provider: 'prior-by', accountKey: '~pending:abc' }
]

describe('filterBankAccounts (#809)', () => {
  it('пустой запрос — весь список', () => {
    expect(filterBankAccounts(rows, '  ', BANK_LABELS)).toHaveLength(3)
  })
  it('номер — без пробелов и регистра (копия из реквизитов)', () => {
    expect(filterBankAccounts(rows, 'by20 alfa 3012', BANK_LABELS).map(r => r.provider)).toEqual(['alfa-by'])
  })
  it('по названию банка находит и незавершённое подключение', () => {
    expect(filterBankAccounts(rows, 'приор', BANK_LABELS)).toHaveLength(2)
  })
  it('по временному ключу НЕ ищем — он служебный', () => {
    expect(filterBankAccounts(rows, 'pending', BANK_LABELS)).toHaveLength(0)
  })
})

describe('bankAccountsCounter', () => {
  it('без поиска — всего, с поиском — «N из M»', () => {
    expect(bankAccountsCounter(3, 3, '')).toBe('3')
    expect(bankAccountsCounter(1, 3, 'alfa')).toBe('1 из 3')
  })
})
