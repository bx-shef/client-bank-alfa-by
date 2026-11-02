import { describe, expect, it } from 'vitest'
import {
  buildCompanyTitlesCall,
  crmLandingLabel,
  landingCompanyIds,
  withCompanyNames,
  buildRecentOperationsListCall,
  mapRecentOperations,
  paymentElementToStatementItem
} from '~/utils/recentOperations'
import { PAYMENT_SP_FIELDS, buildUfFieldNameCamel, type SpRef } from '~/config/distributionSp'

// «Последние операции» (#5/#36) — обратный маппинг элементов СП «Платежи» в StatementItem для
// витрины. Проверяется прежде всего, что данные разворачиваются ВЕРНО (направление, сумма,
// контрагент) и что чужой/битый элемент не показывается нулём.

const SP: SpRef = { entityTypeId: 1044, id: 3 }
const uf = (postfix: string) => buildUfFieldNameCamel(SP.id, postfix)

/** Элемент СП с нашими полями реестра — ключи строим тем же билдером, что и продакшн. */
function element(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: '10',
    [uf(PAYMENT_SP_FIELDS.total.postfix)]: 450,
    [uf(PAYMENT_SP_FIELDS.currency.postfix)]: 'BYN',
    [uf(PAYMENT_SP_FIELDS.operationDate.postfix)]: '2026-08-21',
    [uf(PAYMENT_SP_FIELDS.direction.postfix)]: 'Приход',
    [uf(PAYMENT_SP_FIELDS.counterparty.postfix)]: 'ООО Ромашка',
    [uf(PAYMENT_SP_FIELDS.counterpartyAccount.postfix)]: 'BY99PAYER0001',
    [uf(PAYMENT_SP_FIELDS.counterpartyUnp.postfix)]: '191',
    [uf(PAYMENT_SP_FIELDS.purpose.postfix)]: 'оплата по счёту',
    [uf(PAYMENT_SP_FIELDS.ownAccount.postfix)]: 'BY01ALFA',
    [uf(PAYMENT_SP_FIELDS.bank.postfix)]: 'Альфа-Банк',
    [uf(PAYMENT_SP_FIELDS.marker.postfix)]: 'BY01ALFA|D42',
    ...over
  }
}

describe('paymentElementToStatementItem', () => {
  it('разворачивает элемент реестра в операцию (все поля)', () => {
    const item = paymentElementToStatementItem(element(), SP)
    expect(item).toEqual({
      crm: { kind: 'unmatched' },
      account: 'BY01ALFA',
      docId: 'D42',
      direction: 'credit',
      amount: 450,
      currency: 'BYN',
      purpose: 'оплата по счёту',
      acceptDate: '2026-08-21',
      ownBank: 'Альфа-Банк',
      counterparty: { name: 'ООО Ромашка', unp: '191', account: 'BY99PAYER0001' }
    })
  })

  it('«Расход» → debit, «Приход» и всё прочее → credit', () => {
    expect(paymentElementToStatementItem(element({ [uf(PAYMENT_SP_FIELDS.direction.postfix)]: 'Расход' }), SP)!.direction).toBe('debit')
    expect(paymentElementToStatementItem(element({ [uf(PAYMENT_SP_FIELDS.direction.postfix)]: 'Приход' }), SP)!.direction).toBe('credit')
    expect(paymentElementToStatementItem(element({ [uf(PAYMENT_SP_FIELDS.direction.postfix)]: '' }), SP)!.direction).toBe('credit')
  })

  it('элемент без валидной положительной суммы — не наша строка реестра → null (не нулём)', () => {
    expect(paymentElementToStatementItem(element({ [uf(PAYMENT_SP_FIELDS.total.postfix)]: 'мусор' }), SP)).toBeNull()
    expect(paymentElementToStatementItem(element({ [uf(PAYMENT_SP_FIELDS.total.postfix)]: undefined }), SP)).toBeNull()
    expect(paymentElementToStatementItem(element({ [uf(PAYMENT_SP_FIELDS.total.postfix)]: 0 }), SP)).toBeNull()
    expect(paymentElementToStatementItem(element({ [uf(PAYMENT_SP_FIELDS.total.postfix)]: null }), SP)).toBeNull()
  })

  it('docId из маркера: <счёт>|<docId>, а хеш-сигнатуру пустого docId не берём', () => {
    expect(paymentElementToStatementItem(element({ [uf(PAYMENT_SP_FIELDS.marker.postfix)]: 'BY01ALFA|~sig:abcdef' }), SP)!.docId).toBe('')
    expect(paymentElementToStatementItem(element({ [uf(PAYMENT_SP_FIELDS.marker.postfix)]: 'кривой' }), SP)!.docId).toBe('')
  })

  it('дата берётся календарной частью, даже если портал отдал с временем', () => {
    const item = paymentElementToStatementItem(element({ [uf(PAYMENT_SP_FIELDS.operationDate.postfix)]: '2026-08-21T00:00:00+03:00' }), SP)
    expect(item!.acceptDate).toBe('2026-08-21')
  })

  it('банк контрагента НЕ подставляется из поля «наш банк» реестра', () => {
    // В реестре поле bank — наш провайдер (Альфа/Приор), а не банк плательщика.
    const item = paymentElementToStatementItem(element(), SP)
    expect(item!.counterparty.bank).toBeUndefined()
  })
})

describe('mapRecentOperations', () => {
  it('разворачивает страницу и отбрасывает битые элементы', () => {
    const rows = [element({ id: '1' }), element({ id: '2', [uf(PAYMENT_SP_FIELDS.total.postfix)]: null }), element({ id: '3' })]
    const ops = mapRecentOperations(rows, SP)
    expect(ops).toHaveLength(2) // средний (без суммы) отброшен
  })
})

describe('buildRecentOperationsListCall', () => {
  // Имя поля даты в форме, которую отдаёт портал (camel), — по нему идут и фильтр, и сортировка.
  const DATE_FIELD = 'ufCrm3OpDate'

  it('свежие сверху, первая страница, select:[*] для всех полей (#41)', () => {
    const call = buildRecentOperationsListCall(SP)
    expect(call.method).toBe('crm.item.list')
    expect(call.params.entityTypeId).toBe(1044)
    expect(call.params.start).toBe(0)
    // ⚠ `select: ['*']`, а не перечень полей: явный select недавно добавленных UF-полей СП на живом
    // портале не возвращал поля реестра #575 (см. комментарий в recentOperations.ts). По документации
    // `'*'` отдаёт ВСЕ поля, включая UF; опускать select нельзя — UF-поля тогда не гарантированы.
    expect(call.params.select).toEqual(['*'])
  })

  // ⚠ Сортировка по ДАТЕ ОПЕРАЦИИ, а не по `id`: ручная загрузка старой выписки создаёт свежие
  // элементы старых операций, и порядок по `id` показал бы их первыми под подписью «за неделю».
  // Второй ключ `id` обязателен — у операций одного дня даты равны, и без него порядок ничьей не
  // определён, то есть строки прыгали бы между запросами.
  it('сортировка: дата операции убыв., вторым ключом id убыв.', () => {
    const order = buildRecentOperationsListCall(SP).params.order as Record<string, string>
    expect(Object.entries(order)).toEqual([[DATE_FIELD, 'DESC'], ['id', 'DESC']])
  })

  // ── Период (#42) ─────────────────────────────────────────────────────────────────────────────
  it('обе границы → включающий фильтр по полю даты операции', () => {
    const call = buildRecentOperationsListCall(SP, { from: '2026-08-01', to: '2026-08-31' })
    expect(call.params.filter).toEqual({
      [`>=${DATE_FIELD}`]: '2026-08-01',
      [`<=${DATE_FIELD}`]: '2026-08-31'
    })
  })

  // ⚠ Пустая граница — условие НЕ ставится вовсе. Подставь мы сюда пустую строку, портал сравнивал
  // бы дату с пустым значением, и «с 1 августа по сегодня» превратилось бы в неизвестно что.
  it('пустая граница не ставит условия', () => {
    expect(buildRecentOperationsListCall(SP, { from: '2026-08-01', to: '' }).params.filter)
      .toEqual({ [`>=${DATE_FIELD}`]: '2026-08-01' })
    expect(buildRecentOperationsListCall(SP, { from: '', to: '' }).params.filter).toEqual({})
    expect(buildRecentOperationsListCall(SP).params.filter).toEqual({})
  })
})

// «Куда записано» (#795, решение владельца 2026-11-01): ссылка на компанию у элемента реестра
// ставится ТОЛЬКО для опознанного плательщика — по ней строка и говорит, куда лёг платёж.
describe('куда записано', () => {
  it('ссылка на компанию — «→ название», нет ссылки — «плательщик не опознан»', () => {
    const found = paymentElementToStatementItem(element({ companyId: 77 }), SP)!
    const missed = paymentElementToStatementItem(element({ companyId: 0 }), SP)!
    expect(found.crm).toEqual({ kind: 'client', companyId: '77', companyName: '' })
    expect(missed.crm).toEqual({ kind: 'unmatched' })
    const named = withCompanyNames([found, missed], new Map([['77', 'ООО Ромашка']]))
    expect(named.map(o => crmLandingLabel(o.crm))).toEqual([
      { target: true, text: 'ООО Ромашка' },
      { target: false, text: 'Плательщик не опознан' }
    ])
  })

  it('мусор вместо id компании — «не опознан», а не чужая компания', () => {
    for (const bad of ['-1', 'abc', null, '', '1.5', ' ']) {
      expect(paymentElementToStatementItem(element({ companyId: bad }), SP)!.crm).toEqual({ kind: 'unmatched' })
    }
  })

  it('название не нашлось — не выдумываем, пишем «компания в CRM»', () => {
    const found = paymentElementToStatementItem(element({ companyId: '5' }), SP)!
    expect(crmLandingLabel(withCompanyNames([found], new Map())[0]!.crm)).toEqual({ target: true, text: 'компания в CRM' })
  })

  it('у предпросмотра разбора поля нет — подписи нет', () => {
    expect(crmLandingLabel(undefined)).toBeNull()
  })

  it('названия — одним запросом, без повторов id', () => {
    const ops = ['3', '3', '9'].map(id => paymentElementToStatementItem(element({ companyId: id }), SP)!)
    expect(landingCompanyIds(ops)).toEqual(['3', '9'])
    expect(buildCompanyTitlesCall(['3', '9'])).toEqual({
      method: 'crm.item.list',
      params: { entityTypeId: 4, select: ['id', 'title'], filter: { '@id': ['3', '9'] }, start: 0 }
    })
  })
})
