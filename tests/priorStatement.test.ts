import { describe, expect, it } from 'vitest'
import {
  normalizePriorTransaction,
  normalizePriorTransactionList,
  priorDirection
} from '~/utils/priorStatement'
import type { PriorTransaction } from '~/utils/priorStatement'

// A real Priorbank sandbox transaction (incoming credit) — anonymized test data
// as returned by GET /accounts/{id}/transactions/{listId}. See docs/PRIOR_API.md.
const creditTx: PriorTransaction = {
  transactionId: '4895639',
  creditDebitIndicator: 'Credit',
  status: 'Z00',
  bookingDateTime: '2022-01-26T00:00:00+03:00',
  transactionDetails: 'Оплата товаров и услуг',
  amount: 600000.00,
  debtor: {
    name: 'Счет 3012000041012',
    organisationIdentification: [{ code: 'TXID', identification: 'INN191167894' }]
  },
  debtorAccount: { schemeName: 'BY.NBRB.OTHER', identification: '3012000041012' },
  debtorAgent: { identification: 'PJCBBY2X', name: '«Приорбанк» ОАО' }
}

describe('normalizePriorTransaction — credit (приход)', () => {
  const item = normalizePriorTransaction(creditTx, { account: 'BY55PJCB301200000000700009 33', currency: 'BYN' })

  it('classifies Credit as a приход (credit) and maps the money/purpose', () => {
    expect(item.direction).toBe('credit')
    expect(item.amount).toBe(600000)
    expect(item.currency).toBe('BYN') // filled from the account context (tx omits it)
    expect(item.purpose).toBe('Оплата товаров и услуг')
    expect(item.docId).toBe('4895639')
    expect(item.acceptDate).toBe('2022-01-26T00:00:00+03:00')
  })

  it('takes the counterparty from the debtor (payer) on a credit', () => {
    expect(item.counterparty).toEqual({
      name: 'Счет 3012000041012',
      unp: '191167894', // digits pulled out of "INN191167894"
      account: '3012000041012',
      bank: '«Приорбанк» ОАО',
      bic: 'PJCBBY2X'
    })
  })
})

describe('normalizePriorTransaction — debit (расход)', () => {
  // Priorbank sandbox only returned credits; a debit puts the counterparty in creditor.
  const debitTx: PriorTransaction = {
    transactionId: '9001',
    number: 'PP-42',
    creditDebitIndicator: 'Debit',
    bookingDateTime: '2024-05-05T00:00:00+03:00',
    valueDate: '2024-05-06',
    transactionDetails: 'Оплата поставщику',
    amount: 1250.5,
    currency: 'USD',
    creditor: { name: 'ООО Ромашка', organisationIdentification: [{ identification: '123456789' }] },
    creditorAccount: { schemeName: 'BY.NBRB.IBAN', identification: 'BY13ALFA30120000000000000933' },
    creditorAgent: { identification: 'ALFABY2X', name: 'Альфа-Банк' }
  }

  it('classifies Debit as a расход and takes the counterparty from the creditor', () => {
    const item = normalizePriorTransaction(debitTx, { account: 'BY00X', currency: 'BYN' })
    expect(item.direction).toBe('debit')
    expect(item.docNum).toBe('PP-42')
    expect(item.currency).toBe('USD') // tx currency wins over the account currency
    expect(item.operDate).toBe('2024-05-06')
    expect(item.counterparty).toEqual({
      name: 'ООО Ромашка',
      unp: '123456789',
      account: 'BY13ALFA30120000000000000933',
      bank: 'Альфа-Банк',
      bic: 'ALFABY2X'
    })
  })
})

describe('normalizePriorTransaction — edge cases', () => {
  it('defaults direction to credit when the indicator is absent', () => {
    expect(normalizePriorTransaction({ amount: 1 }, { account: 'A' }).direction).toBe('credit')
  })
  it('omits docNum/operDate/bank/bic when absent', () => {
    const item = normalizePriorTransaction(
      { transactionId: 't', creditDebitIndicator: 'Credit', amount: 5, debtor: { name: 'X' } },
      { account: 'A' }
    )
    expect(item).not.toHaveProperty('docNum')
    expect(item).not.toHaveProperty('operDate')
    expect(item.counterparty).toEqual({ name: 'X', unp: '', account: '' })
  })
  it('keeps a non-numeric identification verbatim when no digits', () => {
    const item = normalizePriorTransaction(
      { creditDebitIndicator: 'Credit', debtor: { name: 'X', organisationIdentification: [{ identification: 'N/A' }] } },
      { account: 'A' }
    )
    expect(item.counterparty.unp).toBe('N/A')
    expect(item.amount).toBe(0)
  })
  it('не выбирает первый из конфликтующих налоговых идентификаторов Приора', () => {
    const tx = { creditDebitIndicator: 'Credit', debtor: { organisationIdentification: [
      { identification: '190123456' }, { code: 'TXID', identification: 'INN190123457' }
    ] } }
    expect(normalizePriorTransaction(tx, { account: 'A' }).counterparty.unp).toBe('')
    tx.debtor.organisationIdentification[0]!.identification = '190123457'
    expect(normalizePriorTransaction(tx, { account: 'A' }).counterparty.unp).toBe('190123457')
  })

  it('сверяет налоговый номер организации с явно маркированным номером и игнорирует личный ID', () => {
    const transaction = (identification: string) => normalizePriorTransaction({
      creditDebitIndicator: 'Credit',
      debtor: {
        organisationIdentification: [{ code: 'TXID', identification: '190123456' }],
        privateIdentification: [{ identification }, { identification: 'ID3012345678' }]
      }
    }, { account: 'A' }).counterparty.unp
    expect(transaction('INN190123457')).toBe('')
    expect(transaction('INN190123456')).toBe('190123456')
    expect(transaction('190123457')).toBe('190123456')
  })

  it('не переносит личный идентификатор в УНП', () => {
    const item = normalizePriorTransaction(
      { creditDebitIndicator: 'Credit', debtor: { name: 'ИП Иванов', privateIdentification: [{ identification: 'ID3012345678' }] } },
      { account: 'A' }
    )
    expect(item.counterparty.unp).toBe('')
  })
  it('не принимает личный девятизначный ID за УНП, но явный налоговый номер допустим', () => {
    const tx = (identification: string) => normalizePriorTransaction({
      creditDebitIndicator: 'Credit', debtor: { privateIdentification: [{ identification }] }
    }, { account: 'A' })
    expect(tx('190123456').counterparty.unp).toBe('')
    expect(tx('INN190123456').counterparty.unp).toBe('190123456')
  })
  it('yields an empty УНП when there is no identification at all', () => {
    const item = normalizePriorTransaction(
      { creditDebitIndicator: 'Credit', debtor: { name: 'X' } },
      { account: 'A' }
    )
    expect(item.counterparty.unp).toBe('')
  })
  it('coerces a string amount and guards against NaN', () => {
    // Open Banking JSON may send the amount as a string.
    expect(normalizePriorTransaction({ amount: '1234.56' }, { account: 'A' }).amount).toBe(1234.56)
    expect(normalizePriorTransaction({ amount: 'oops' }, { account: 'A' }).amount).toBe(0)
  })
  it('empty transactionId collapses to an empty docId (dedup caveat)', () => {
    // Documented limitation: no transactionId → docId '' → weak dedup key.
    expect(normalizePriorTransaction({ creditDebitIndicator: 'Credit' }, { account: 'A' }).docId).toBe('')
  })
})

describe('normalizePriorTransactionList', () => {
  it('normalizes every transaction and falls back to the response accountId', () => {
    const res = { data: { accountId: 'C-78901', transaction: [creditTx, { ...creditTx, transactionId: '2' }] } }
    const items = normalizePriorTransactionList(res, { account: '', currency: 'BYN' })
    expect(items).toHaveLength(2)
    expect(items[0]!.account).toBe('C-78901')
    expect(items[1]!.docId).toBe('2')
  })
  it('returns [] for an empty/absent transaction array', () => {
    expect(normalizePriorTransactionList({ data: { transaction: [] } }, { account: 'A' })).toEqual([])
    expect(normalizePriorTransactionList({}, { account: 'A' })).toEqual([])
  })
})

describe('направление операции у Приора — не одна строка «Debit»', () => {
  const ctx = { account: 'BY26PJCB0001', currency: 'BYN' }
  const tx = (over: Record<string, unknown>) => ({
    transactionId: 'T1', amount: 10, currency: 'BYN', bookingDateTime: '2026-08-18T10:00:00', ...over
  })

  it('понимает регистр и форму ISO 20022 (DBIT/CRDT)', () => {
    // ⚠ Прежде сравнение было строгим `=== 'Debit'`, и любое иное написание молча давало ПРИХОД.
    // Это не потеря операции, а неверное её отображение: расход показывался приходом, и числа в
    // карточке компании выглядели достоверными. Половина банковских API пишет DBIT/CRDT.
    for (const flag of ['Debit', 'debit', 'DEBIT', 'DBIT', ' dbit ']) {
      expect(priorDirection(tx({ creditDebitIndicator: flag }) as never, ctx.account), flag).toBe('debit')
    }
    for (const flag of ['Credit', 'credit', 'CRDT']) {
      expect(priorDirection(tx({ creditDebitIndicator: flag }) as never, ctx.account), flag).toBe('credit')
    }
  })

  it('индикатор непонятен — смотрим, не наш ли счёт плательщик', () => {
    // ⚠ Независимый признак: если деньги списаны С НАШЕГО счёта, это расход, чем бы банк его ни
    // пометил. Применяется ТОЛЬКО когда индикатор нечитаем — спорить с явным ответом банка нельзя.
    const out = tx({ creditDebitIndicator: 'что-то новое', debtorAccount: { identification: ctx.account } })
    expect(priorDirection(out as never, ctx.account)).toBe('debit')
    const inc = tx({ creditDebitIndicator: '', creditorAccount: { identification: ctx.account } })
    expect(priorDirection(inc as never, ctx.account)).toBe('credit')
  })

  it('явный индикатор ВАЖНЕЕ совпадения счёта', () => {
    const both = tx({ creditDebitIndicator: 'Credit', debtorAccount: { identification: ctx.account } })
    expect(priorDirection(both as never, ctx.account), 'угадали вопреки ответу банка').toBe('credit')
  })
})
