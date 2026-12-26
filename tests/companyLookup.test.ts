import { describe, expect, it } from 'vitest'
import { PortalRestError } from '../server/utils/portalError'
import {
  ACCOUNT_FIELDS,
  CRM_ENTITY_TYPE_COMPANY,
  bankDetailFilter,
  extractEntityIds,
  extractItemIds,
  findCompanyByAccount,
  findCounterpartyCompany,
  findMyCompanyByAccount,
  matchingEntityIds,
  myCompanyFilter,
  normalizeAccount,
  readCompanyResponsible,
  requisiteFilter,
  type RestCall
} from '../server/utils/companyLookup'

describe('normalizeAccount', () => {
  it('trims and drops internal whitespace', () => {
    expect(normalizeAccount('  BY13 ALFA 3012 3456 7890  ')).toBe('BY13ALFA301234567890')
  })
  it('empty stays empty', () => {
    expect(normalizeAccount('   ')).toBe('')
  })
})

describe('extractEntityIds', () => {
  it('collects ENTITY_ID as strings, skipping empties', () => {
    const resp = { result: [{ ENTITY_ID: 27 }, { ENTITY_ID: '30' }, { ENTITY_ID: '' }, { ENTITY_ID: null }, {}] }
    expect(extractEntityIds(resp)).toEqual(['27', '30'])
  })
  it('tolerates a missing / non-array result', () => {
    expect(extractEntityIds({})).toEqual([])
    expect(extractEntityIds({ result: 'nope' } as unknown as Record<string, unknown>)).toEqual([])
  })
})

describe('filters', () => {
  it('bankDetailFilter targets one account field', () => {
    // ⚠ The field rides in `select` next to ENTITY_ID: the post-check (`matchingEntityIds`)
    // verifies each row against it — the B24 filter cannot be trusted (see its tests below).
    expect(bankDetailFilter('ACC1', 'RQ_ACC_NUM')).toEqual({ filter: { '=RQ_ACC_NUM': 'ACC1' }, select: ['ID', 'ENTITY_ID', 'RQ_ACC_NUM'], order: { ID: 'ASC' } })
  })
  it('requisiteFilter requests every requisite by id array', () => {
    expect(requisiteFilter(['5', '6'])).toEqual({
      filter: { '@ID': ['5', '6'] },
      select: ['ID', 'ENTITY_TYPE_ID', 'ENTITY_ID'], order: { ID: 'ASC' }
    })
  })
})

/** Build a fake RestCall from canned responses keyed by method, recording calls. */
function fakeCall(
  responses: Partial<Record<string, (params: Record<string, unknown>) => Record<string, unknown>>>
): { call: RestCall, calls: { method: string, params: Record<string, unknown> }[] } {
  const calls: { method: string, params: Record<string, unknown> }[] = []
  const call: RestCall = async (method, params) => {
    calls.push({ method, params })
    return responses[method]?.(params) ?? { result: [] }
  }
  return { call, calls }
}

describe('matchingEntityIds — the B24 filter cannot be trusted (measured live)', () => {
  const resp = (rows: Record<string, unknown>[]) => ({ result: rows })

  it('drops a row with a DIFFERENT value — the portal ignores an unknown filter field silently', () => {
    // ⚠ Measured on a live portal: filtering by a non-existent field returns EVERY row. Blind
    // extraction turned «search by account» into «the portal's first company» — the payment landed
    // on a stranger's card with a green log, and with autoDistribute armed the mutation would
    // have followed it.
    const all = resp([
      { ENTITY_ID: '1', RQ_ACC_NUM: 'BY26PJCB0000' },
      { ENTITY_ID: '2', RQ_ACC_NUM: 'BY09ALFA0000' },
      { ENTITY_ID: '3', RQ_ACC_NUM: 'BY11ALFA0001' }
    ])
    expect(matchingEntityIds(all, 'RQ_ACC_NUM', 'BY99NONE0000')).toEqual([])
    expect(matchingEntityIds(all, 'RQ_ACC_NUM', 'BY09ALFA0000')).toEqual(['2'])
  })

  it('keeps EVERY matching row of a mixed set, in response order', () => {
    const mixed = resp([
      { ENTITY_ID: '1', RQ_ACC_NUM: 'BY11ALFA0001' },
      { ENTITY_ID: '2', RQ_ACC_NUM: 'BY99OTHER000' },
      { ENTITY_ID: '3', RQ_ACC_NUM: 'BY11ALFA0001' }
    ])
    expect(matchingEntityIds(mixed, 'RQ_ACC_NUM', 'BY11ALFA0001')).toEqual(['1', '3'])
  })

  it('drops a %-substring match', () => {
    // ⚠ Measured: `%30120A%` in the filter VALUE acts as a wildcard. The counterparty account
    // comes from the statement (on the manual path — from an uploaded file), and
    // normalizeAccount strips whitespace only.
    const rows = resp([{ ENTITY_ID: '7', RQ_ACC_NUM: 'BY11ALFA30120A11111111111111' }])
    expect(matchingEntityIds(rows, 'RQ_ACC_NUM', '%30120A%')).toEqual([])
  })

  it('a case-ONLY difference is a match: the live filter already matches case-insensitively', () => {
    const rows = resp([{ ENTITY_ID: '5', RQ_ACC_NUM: 'BY11ALFA0001' }])
    expect(matchingEntityIds(rows, 'RQ_ACC_NUM', 'by11alfa0001')).toEqual(['5'])
  })

  it('whitespace in the STORED value does not hurt: normalized forms are compared', () => {
    // Today such a row is never found by the server-side filter at all (#494 looks-same), but if
    // it ever were, dropping it would be wrong: it is the same account.
    const rows = resp([{ ENTITY_ID: '9', RQ_ACC_NUM: 'BY11 ALFA 0001' }])
    expect(matchingEntityIds(rows, 'RQ_ACC_NUM', 'BY11ALFA0001')).toEqual(['9'])
  })

  it('a MISSING field is not a match (fail-closed)', () => {
    // select asks for the field explicitly; a response without it is off-contract.
    expect(matchingEntityIds(resp([{ ENTITY_ID: '4' }]), 'RQ_ACC_NUM', 'X')).toEqual([])
  })

  it('a present NUMERIC value is coerced, not rejected — B24 returns numbers elsewhere too', () => {
    // ⚠ The sibling readers of these fields already tolerate numeric values (`{ENTITY_ID: 27}` is
    // a long-standing fixture in this very file); a hard string-only check would silently drop a
    // REAL match on a portal that stores a purely numeric account in the fallback field.
    const rows = resp([{ ENTITY_ID: '6', RQ_IIK: 30120000 }])
    expect(matchingEntityIds(rows, 'RQ_IIK', '30120000')).toEqual(['6'])
  })

  it('verifies by the REQUESTED field, not a hardcoded one', () => {
    // Guards the `field` parameter: a row matching on RQ_ACC_NUM must not satisfy an RQ_IIK query.
    const rows = resp([{ ENTITY_ID: '8', RQ_ACC_NUM: 'BY13X', RQ_IIK: 'KZ99Y' }])
    expect(matchingEntityIds(rows, 'RQ_IIK', 'KZ99Y')).toEqual(['8'])
    expect(matchingEntityIds(rows, 'RQ_IIK', 'BY13X')).toEqual([])
  })

  it('an empty searched account matches nothing', () => {
    const rows = resp([{ ENTITY_ID: '1', RQ_ACC_NUM: '' }])
    expect(matchingEntityIds(rows, 'RQ_ACC_NUM', '  ')).toEqual([])
  })
})

describe('findCompanyByAccount', () => {
  it('resolves company via bankdetail → requisite (RQ_ACC_NUM hit)', async () => {
    const { call, calls } = fakeCall({
      'crm.requisite.bankdetail.list': () => ({ result: [{ ENTITY_ID: '11', RQ_ACC_NUM: 'ACC-1', RQ_IIK: '' }] }),
      'crm.requisite.list': () => ({ result: [{ ID: '11', ENTITY_TYPE_ID: '4', ENTITY_ID: '42' }] })
    })
    expect(await findCompanyByAccount('ACC-1', call)).toBe('42')
    // Оба поля проверяются, чтобы не пропустить дубликат.
    expect(calls.map(c => c.method)).toEqual(['crm.requisite.bankdetail.list', 'crm.requisite.bankdetail.list', 'crm.requisite.list'])
    expect(calls[0]!.params).toEqual(bankDetailFilter('ACC-1', 'RQ_ACC_NUM'))
    expect(calls[2]!.params).toEqual(requisiteFilter(['11']))
  })

  it('falls back to RQ_IIK when RQ_ACC_NUM finds nothing', async () => {
    const { call, calls } = fakeCall({
      'crm.requisite.bankdetail.list': params =>
        (params.filter as Record<string, unknown>)['=RQ_IIK'] ? { result: [{ ENTITY_ID: '7', RQ_IIK: 'BY13' }] } : { result: [] },
      'crm.requisite.list': () => ({ result: [{ ID: '7', ENTITY_TYPE_ID: '4', ENTITY_ID: '99' }] })
    })
    expect(await findCompanyByAccount('BY13', call)).toBe('99')
    const fields = calls.filter(c => c.method === 'crm.requisite.bankdetail.list')
      .map(c => Object.keys(c.params.filter as object)[0])
    expect(fields).toEqual(ACCOUNT_FIELDS.map(field => `=${field}`))
  })

  it('не выбирает компанию при нескольких совпадениях счёта', async () => {
    // Confirmed live: the same settlement account can sit on several companies —
    // findCompanyByAccount collects every requisite id and rejects ambiguity.
    const { call, calls } = fakeCall({
      'crm.requisite.bankdetail.list': () => ({
        result: [{ ENTITY_ID: '11', RQ_ACC_NUM: 'ACC-DUP', RQ_IIK: '' }, { ENTITY_ID: '12', RQ_ACC_NUM: 'ACC-DUP', RQ_IIK: '' }]
      }),
      'crm.requisite.list': () => ({ result: [{ ID: '11', ENTITY_TYPE_ID: '4', ENTITY_ID: '42' }, { ID: '12', ENTITY_TYPE_ID: '4', ENTITY_ID: '43' }] })
    })
    expect(await findCompanyByAccount('ACC-DUP', call)).toBeNull()
    expect(calls[2]!.params).toEqual(requisiteFilter(['11', '12']))
  })

  it('an IGNORED filter must not resolve a stranger — end-to-end, not just the helper unit', async () => {
    // ⚠ The measured scenario: the portal returned ALL bank details as if there were no filter.
    // Asserted through findCompanyByAccount on purpose: the `matchingEntityIds` units above stay
    // green even with blind extraction inside resolveCompanyIdsByAccount (proved by mutation —
    // every other fixture carries matching values, so swapping the call broke none of them).
    const { call, calls } = fakeCall({
      'crm.requisite.bankdetail.list': () => ({
        result: [
          { ENTITY_ID: '11', RQ_ACC_NUM: 'BY26PJCB0000', RQ_IIK: '' },
          { ENTITY_ID: '12', RQ_ACC_NUM: 'BY09ALFA0000', RQ_IIK: '' }
        ]
      }),
      'crm.requisite.list': () => ({ result: [{ ID: '11', ENTITY_TYPE_ID: '4', ENTITY_ID: '42' }, { ID: '12', ENTITY_TYPE_ID: '4', ENTITY_ID: '43' }] })
    })
    expect(await findCompanyByAccount('BY99NONE0000', call)).toBeNull()
    // …and step 2 was never reached: there is nothing to reconcile requisites against.
    expect(calls.some(c => c.method === 'crm.requisite.list')).toBe(false)
  })

  it('a transport honouring `select` still resolves — the field must actually be requested', async () => {
    // ⚠ Behavioural twin of the shape assert on bankDetailFilter. Every other fixture puts the
    // account field on the row UNCONDITIONALLY, so dropping the field from `select` (which makes
    // live B24 omit it → fail-closed on every row → the lookup never finds anything again) kept
    // 30 of 31 tests green and hung on that one shape assert alone. This fake projects rows onto
    // the REQUESTED `select`, the way the real portal does, so the invariant is behavioural.
    const db = [{ ENTITY_ID: '11', RQ_ACC_NUM: 'ACC-1', RQ_IIK: '' }]
    const { call } = fakeCall({
      'crm.requisite.bankdetail.list': (params) => {
        const select = params.select as string[]
        return { result: db.map(row => Object.fromEntries(select.map(f => [f, (row as Record<string, unknown>)[f]]))) }
      },
      'crm.requisite.list': () => ({ result: [{ ID: '11', ENTITY_TYPE_ID: '4', ENTITY_ID: '42' }] })
    })
    expect(await findCompanyByAccount('ACC-1', call)).toBe('42')
  })

  it('returns null when no bank detail matches (no requisite query made)', async () => {
    const { call, calls } = fakeCall({ 'crm.requisite.bankdetail.list': () => ({ result: [] }) })
    expect(await findCompanyByAccount('NOPE', call)).toBeNull()
    expect(calls.some(c => c.method === 'crm.requisite.list')).toBe(false)
  })

  it('returns null when the requisite is not a company', async () => {
    const { call } = fakeCall({
      'crm.requisite.bankdetail.list': () => ({ result: [{ ENTITY_ID: '11', RQ_ACC_NUM: 'ACC-1', RQ_IIK: '' }] }),
      'crm.requisite.list': () => ({ result: [{ ID: '11', ENTITY_TYPE_ID: '3', ENTITY_ID: '42' }] })
    })
    expect(await findCompanyByAccount('ACC-1', call)).toBeNull()
  })

  it('a REST error thrown by call propagates (not swallowed as a miss)', async () => {
    const call: RestCall = async () => {
      throw new Error('QUERY_LIMIT_EXCEEDED')
    }
    await expect(findCompanyByAccount('ACC-1', call)).rejects.toThrow('QUERY_LIMIT_EXCEEDED')
  })

  it('ошибка REST в ответе не считается отсутствием совпадения', async () => {
    // If a binding resolves with B24's {error,...} shape instead of throwing, the
    // lookup cannot tell it from "nothing found". RestCall MUST throw on error.
    const { call } = fakeCall({
      'crm.requisite.bankdetail.list': () => ({ error: 'insufficient_scope', error_description: 'need crm' })
    })
    await expect(findCompanyByAccount('ACC-1', call)).rejects.toThrow('Некорректный ответ')
  })

  it('returns null for an empty account without calling REST', async () => {
    const { call, calls } = fakeCall({})
    expect(await findCompanyByAccount('   ', call)).toBeNull()
    expect(calls).toHaveLength(0)
  })

  it('normalizes the account before querying', async () => {
    const { call, calls } = fakeCall({
      'crm.requisite.bankdetail.list': () => ({ result: [{ ENTITY_ID: '1', RQ_ACC_NUM: 'ACC1', RQ_IIK: '' }] }),
      'crm.requisite.list': () => ({ result: [{ ID: '1', ENTITY_TYPE_ID: '4', ENTITY_ID: '2' }] })
    })
    await findCompanyByAccount(' AC C1 ', call)
    expect((calls[0]!.params.filter as Record<string, unknown>)['=RQ_ACC_NUM']).toBe('ACC1')
  })
})

describe('поиск контрагента по счёту и УНП (#869)', () => {
  const unp = '190123456'
  const row = (id: string, company: string, inn = unp, type = '4') => ({
    ID: id, ENTITY_ID: company, ENTITY_TYPE_ID: type, RQ_INN: inn
  })

  it('однозначный счёт имеет приоритет, УНП не запрашивается', async () => {
    const { call, calls } = fakeCall({
      'crm.requisite.bankdetail.list': () => ({ result: [{ ID: '101', ENTITY_ID: '11', RQ_ACC_NUM: 'ACC', RQ_IIK: '' }] }),
      'crm.requisite.list': () => ({ result: [row('11', '42', '999999999')] })
    })
    expect(await findCounterpartyCompany('ACC', unp, call)).toBe('42')
    expect(calls.filter(c => c.method === 'crm.requisite.list')).toHaveLength(1)
  })

  it('сводит несколько реквизитов одной компании, сравнивает УНП и тип владельца', async () => {
    const { call, calls } = fakeCall({
      'crm.requisite.list': () => ({ result: [
        row('11', '42'), row('12', '42'), row('13', '43', '190123457'), row('14', '44', unp, '3')
      ] })
    })
    expect(await findCounterpartyCompany('MISS', unp, call)).toBe('42')
    expect(calls.at(-1)?.params).toEqual({
      filter: { 'ENTITY_TYPE_ID': 4, '=RQ_INN': unp }, select: ['ID', 'ENTITY_TYPE_ID', 'ENTITY_ID', 'RQ_INN'], order: { ID: 'ASC' }
    })
  })

  it.each(['', ' ', '000000000', '12345678', '1234567890', '190%23456', '190 123456'])('не запрашивает некорректный УНП %s', async (bad) => {
    const { call, calls } = fakeCall({})
    expect(await findCounterpartyCompany('', bad, call)).toBeNull()
    expect(calls).toHaveLength(0)
  })

  it('нет совпадений или несколько компаний по УНП → неизвестный контрагент', async () => {
    const no = fakeCall({})
    expect(await findCounterpartyCompany('', unp, no.call)).toBeNull()
    const duplicate = fakeCall({ 'crm.requisite.list': () => ({ result: [row('11', '42'), row('12', '43')] }) })
    expect(await findCounterpartyCompany('', unp, duplicate.call)).toBeNull()
  })

  it('дубликат счёта в RQ_IIK не разрешается даже при единственном УНП', async () => {
    const { call, calls } = fakeCall({
      'crm.requisite.bankdetail.list': params => (params.filter as Record<string, unknown>)['=RQ_IIK']
        ? { result: [{ ENTITY_ID: '12', RQ_IIK: 'ACC' }] }
        : { result: [{ ID: '101', ENTITY_ID: '11', RQ_ACC_NUM: 'ACC', RQ_IIK: '' }] },
      'crm.requisite.list': () => ({ result: [row('11', '42'), row('12', '43')] })
    })
    expect(await findCounterpartyCompany('ACC', unp, call)).toBeNull()
    expect(calls.filter(c => c.method === 'crm.requisite.list')).toHaveLength(1)
  })

  it('учитывает вторую страницу счёта и реквизитов, не выбирает первую компанию', async () => {
    const { call } = fakeCall({
      'crm.requisite.bankdetail.list': (params) => {
        if ((params.filter as Record<string, unknown>)['=RQ_IIK']) return { result: [] }
        return params.start
          ? { result: [{ ID: '102', ENTITY_ID: '12', RQ_ACC_NUM: 'ACC', RQ_IIK: '' }] }
          : { result: [{ ID: '101', ENTITY_ID: '11', RQ_ACC_NUM: 'ACC', RQ_IIK: '' }], next: true }
      },
      'crm.requisite.list': params => params.start
        ? { result: [row('12', '43')] }
        : { result: [row('11', '42')], total: 2 }
    })
    expect(await findCounterpartyCompany('ACC', unp, call)).toBeNull()
  })

  it('не забывает total на поздней странице и проверяет полноту выборки УНП', async () => {
    const { call } = fakeCall({
      'crm.requisite.list': params => params.start === 2
        ? { result: [row('13', '43')] }
        : params.start === 1
          ? { result: [row('12', '42')], total: 0 }
          : { result: [row('11', '42')], total: 3, next: 1 }
    })
    expect(await findCounterpartyCompany('', unp, call)).toBeNull()
  })

  it('отклоняет потерянную страницу или противоречивый total', async () => {
    for (const finalPage of [{ result: [] }, { result: [row('12', '42')], total: 2 }]) {
      const { call } = fakeCall({
        'crm.requisite.list': params => params.start ? finalPage : { result: [row('11', '42')], total: 3, next: 1 }
      })
      await expect(findCounterpartyCompany('', unp, call)).rejects.toThrow('Некорректная пагинация')
    }
  })

  it('не сканирует весь список для неподдерживаемого поля банковского реквизита', async () => {
    const { call, calls } = fakeCall({
      'crm.requisite.bankdetail.list': params => (params.filter as Record<string, unknown>)['=RQ_IIK']
        ? { result: [{ ENTITY_ID: '12' }], total: 50000 }
        : { result: [{ ID: '101', ENTITY_ID: '11', RQ_ACC_NUM: 'ACC', RQ_IIK: '' }] },
      'crm.requisite.bankdetail.fields': () => ({ result: { ENTITY_ID: {}, RQ_ACC_NUM: {} } }),
      'crm.requisite.list': () => ({ result: [row('11', '42')] })
    })
    expect(await findCounterpartyCompany('ACC', unp, call)).toBe('42')
    expect(calls.filter(c => c.method === 'crm.requisite.bankdetail.list')).toHaveLength(2)
    expect(await findCounterpartyCompany('ACC', unp, call)).toBe('42')
    expect(calls.filter(c => c.method === 'crm.requisite.bankdetail.fields')).toHaveLength(1)
    expect(calls.filter(c => c.method === 'crm.requisite.bankdetail.list')).toHaveLength(3)
  })

  it('не кэширует неподдерживаемое поле из противоречивой поздней страницы', async () => {
    let broken = true
    const { call, calls } = fakeCall({
      'crm.requisite.bankdetail.list': (params) => {
        if ((params.filter as Record<string, unknown>)['=RQ_IIK']) return { result: [] }
        if (params.start) return { result: [{ ID: '102', ENTITY_ID: '12' }] }
        return { result: [{ ID: '101', ENTITY_ID: '11', RQ_ACC_NUM: 'ACC' }], ...(broken ? { total: 2 } : {}) }
      },
      'crm.requisite.bankdetail.fields': () => ({ result: { ENTITY_ID: {} } }),
      'crm.requisite.list': () => ({ result: [row('11', '42')] })
    })
    await expect(findCounterpartyCompany('ACC', unp, call)).rejects.toThrow('Некорректный ответ')
    broken = false
    expect(await findCounterpartyCompany('ACC', unp, call)).toBe('42')
    expect(calls.some(c => c.method === 'crm.requisite.bankdetail.fields')).toBe(false)
  })

  it('не сканирует страницы, если поддерживаемый фильтр возвращает посторонние счета', async () => {
    const { call, calls } = fakeCall({
      'crm.requisite.bankdetail.list': () => ({ result: [{ ENTITY_ID: '12', RQ_ACC_NUM: 'OTHER' }], total: 50000 })
    })
    await expect(findCounterpartyCompany('ACC', unp, call)).rejects.toThrow('фильтр')
    expect(calls).toHaveLength(1)
  })

  it('не переключается на УНП при неполном ответе по счёту', async () => {
    const { call, calls } = fakeCall({
      'crm.requisite.bankdetail.list': () => ({ result: [{ ID: '101', ENTITY_ID: '11', RQ_ACC_NUM: 'ACC', RQ_IIK: '' }] }),
      'crm.requisite.list': () => ({ result: [{ ID: '11', ENTITY_ID: '42' }] })
    })
    await expect(findCounterpartyCompany('ACC', unp, call)).rejects.toThrow('тип владельца')
    expect(calls.filter(c => c.method === 'crm.requisite.list')).toHaveLength(1)
  })

  it('не скрывает неоднозначность при неполном совпадающем реквизите по УНП', async () => {
    const { call } = fakeCall({ 'crm.requisite.list': () => ({ result: [row('11', '42'), { RQ_INN: unp, ENTITY_ID: '43' }] }) })
    await expect(findCounterpartyCompany('', unp, call)).rejects.toThrow('тип владельца')
  })

  it('не выбирает компанию и не ищет по УНП при осиротевшем банковском реквизите', async () => {
    const { call, calls } = fakeCall({
      'crm.requisite.bankdetail.list': () => ({ result: [
        { ID: '101', ENTITY_ID: '11', RQ_ACC_NUM: 'ACC', RQ_IIK: '' },
        { ID: '102', ENTITY_ID: '12', RQ_ACC_NUM: 'ACC', RQ_IIK: '' }
      ] }),
      'crm.requisite.list': () => ({ result: [row('11', '42')] })
    })
    expect(await findCounterpartyCompany('ACC', unp, call)).toBeNull()
    expect(calls.filter(c => c.method === 'crm.requisite.list')).toHaveLength(1)
  })

  it('осиротевший счёт без доступного реквизита не заменяется совпадением по УНП', async () => {
    const { call, calls } = fakeCall({
      'crm.requisite.bankdetail.list': params => (params.filter as Record<string, unknown>)['=RQ_ACC_NUM']
        ? { result: [{ ENTITY_ID: '11', RQ_ACC_NUM: 'ACC', RQ_IIK: '' }] }
        : { result: [] },
      'crm.requisite.list': params => (params.filter as Record<string, unknown>)['=RQ_INN']
        ? { result: [row('12', '43')] }
        : { result: [] }
    })
    expect(await findCounterpartyCompany('ACC', unp, call)).toBeNull()
    expect(calls.filter(c => c.method === 'crm.requisite.list')).toHaveLength(1)
  })

  it('отклоняет повтор первой страницы вместо второй', async () => {
    const { call } = fakeCall({ 'crm.requisite.list': () => ({ result: [row('11', '42')], total: 2 }) })
    await expect(findCounterpartyCompany('', unp, call)).rejects.toThrow('Некорректная пагинация')
  })

  it('не принимает числовой next, пропускающий строки', async () => {
    const { call, calls } = fakeCall({
      'crm.requisite.list': () => ({ result: [row('11', '42')], next: 2, total: 3 })
    })
    await expect(findCounterpartyCompany('', unp, call)).rejects.toThrow('Некорректная пагинация')
    expect(calls).toHaveLength(1)
  })

  it('номер счёта с шаблоном не отправляется в фильтр', async () => {
    const { call, calls } = fakeCall({ 'crm.requisite.list': () => ({ result: [row('11', '42')] }) })
    expect(await findCounterpartyCompany('BY%123', unp, call)).toBe('42')
    expect(calls.map(c => c.method)).toEqual(['crm.requisite.list'])
  })

  it('пагинация УНП проверяет неоднозначность на второй странице', async () => {
    const { call } = fakeCall({
      'crm.requisite.list': params => params.start
        ? { result: [row('12', '43')] }
        : { result: [row('11', '42')], next: 1 }
    })
    expect(await findCounterpartyCompany('', unp, call)).toBeNull()
  })

  it('отказ REST и незавершённая пагинация не превращаются в отсутствие совпадений', async () => {
    const failed = fakeCall({ 'crm.requisite.bankdetail.list': () => ({ error: 'ACCESS_DENIED' }) })
    await expect(findCounterpartyCompany('ACC', unp, failed.call)).rejects.toThrow('Некорректный ответ')
    const stuck = fakeCall({ 'crm.requisite.list': () => ({ result: [], next: true }) })
    await expect(findCounterpartyCompany('', unp, stuck.call)).rejects.toThrow('Некорректная пагинация')
  })
})

describe('myCompanyFilter', () => {
  it('filters companies by id IN-list AND isMyCompany=Y', () => {
    expect(myCompanyFilter(['5', '7'])).toEqual({
      entityTypeId: CRM_ENTITY_TYPE_COMPANY,
      filter: { id: ['5', '7'], isMyCompany: 'Y' },
      select: ['id']
    })
  })
})

describe('extractItemIds', () => {
  it('pulls result.items[].id and tolerates a missing/!array shape', () => {
    expect(extractItemIds({ result: { items: [{ id: 5 }, { id: 7 }] } })).toEqual(['5', '7'])
    expect(extractItemIds({})).toEqual([])
    expect(extractItemIds({ result: {} })).toEqual([])
    expect(extractItemIds({ result: { items: 'x' } })).toEqual([])
    expect(extractItemIds({ result: { items: [{ id: '' }] } })).toEqual([])
  })
})

describe('findMyCompanyByAccount', () => {
  it('resolves OUR company (isMyCompany=Y) for our account', async () => {
    const { call, calls } = fakeCall({
      'crm.requisite.bankdetail.list': () => ({ result: [{ ENTITY_ID: '11', RQ_ACC_NUM: 'OUR-ACC' }] }),
      'crm.requisite.list': () => ({ result: [{ ID: '11', ENTITY_TYPE_ID: '4', ENTITY_ID: '89' }] }),
      'crm.item.list': () => ({ result: { items: [{ id: '89' }] } })
    })
    expect(await findMyCompanyByAccount('OUR-ACC', call)).toBe('89')
    // The my-company filter is the 3rd call, over the resolved company ids.
    expect(calls[2]!.method).toBe('crm.item.list')
    expect(calls[2]!.params).toEqual(myCompanyFilter(['89']))
  })

  it('returns null when the account resolves only to client (not-my) companies', async () => {
    const { call } = fakeCall({
      'crm.requisite.bankdetail.list': () => ({ result: [{ ENTITY_ID: '11', RQ_ACC_NUM: 'CLIENT-ACC' }] }),
      'crm.requisite.list': () => ({ result: [{ ID: '11', ENTITY_TYPE_ID: '4', ENTITY_ID: '42' }] }),
      'crm.item.list': () => ({ result: { items: [] } }) // isMyCompany=Y filter excluded it
    })
    expect(await findMyCompanyByAccount('CLIENT-ACC', call)).toBeNull()
  })

  it('picks my company among SEVERAL resolved companies (shared account)', async () => {
    const { call, calls } = fakeCall({
      'crm.requisite.bankdetail.list': () => ({
        result: [{ ENTITY_ID: '11', RQ_ACC_NUM: 'SHARED' }, { ENTITY_ID: '12', RQ_ACC_NUM: 'SHARED' }]
      }),
      'crm.requisite.list': () => ({ result: [{ ID: '11', ENTITY_TYPE_ID: '4', ENTITY_ID: '42' }, { ID: '12', ENTITY_TYPE_ID: '4', ENTITY_ID: '89' }] }),
      'crm.item.list': () => ({ result: { items: [{ id: '89' }] } }) // only 89 is ours
    })
    expect(await findMyCompanyByAccount('SHARED', call)).toBe('89')
    expect(calls[2]!.params).toEqual(myCompanyFilter(['42', '89'])) // whole set goes to the filter
  })

  it('returns null and skips the my-company query when no company owns the account', async () => {
    const { call, calls } = fakeCall({ 'crm.requisite.bankdetail.list': () => ({ result: [] }) })
    expect(await findMyCompanyByAccount('NOPE', call)).toBeNull()
    expect(calls.some(c => c.method === 'crm.item.list')).toBe(false)
  })

  it('propagates a REST error thrown by the my-company (crm.item.list) call', async () => {
    const call: RestCall = async (method) => {
      if (method === 'crm.requisite.bankdetail.list') return { result: [{ ENTITY_ID: '11', RQ_ACC_NUM: 'OUR-ACC' }] }
      if (method === 'crm.requisite.list') return { result: [{ ID: '11', ENTITY_TYPE_ID: '4', ENTITY_ID: '89' }] }
      throw new Error('QUERY_LIMIT_EXCEEDED')
    }
    await expect(findMyCompanyByAccount('OUR-ACC', call)).rejects.toThrow('QUERY_LIMIT_EXCEEDED')
  })

  it('an error-SHAPED my-company body (no result) reads as «not mine» → null', async () => {
    const { call } = fakeCall({
      'crm.requisite.bankdetail.list': () => ({ result: [{ ENTITY_ID: '11', RQ_ACC_NUM: 'OUR-ACC' }] }),
      'crm.requisite.list': () => ({ result: [{ ID: '11', ENTITY_TYPE_ID: '4', ENTITY_ID: '89' }] }),
      'crm.item.list': () => ({ error: 'insufficient_scope', error_description: 'need crm' })
    })
    expect(await findMyCompanyByAccount('OUR-ACC', call)).toBeNull()
  })

  it('returns null for an empty account without calling REST', async () => {
    const { call, calls } = fakeCall({})
    expect(await findMyCompanyByAccount('   ', call)).toBeNull()
    expect(calls).toHaveLength(0)
  })
})

// The activity goes on the company's responsible (owner's decision 2026-09-29).
describe('readCompanyResponsible', () => {
  it('reads assignedById of the company BY ID (crm.item.get, not a trusted list filter)', async () => {
    const { call, calls } = fakeCall({ 'crm.item.get': () => ({ result: { item: { id: 42, assignedById: 17 } } }) })
    expect(await readCompanyResponsible('42', call)).toBe(17)
    expect(calls).toEqual([{ method: 'crm.item.get', params: { entityTypeId: CRM_ENTITY_TYPE_COMPANY, id: 42 } }])
  })

  it('a numeric string from the portal is still a responsible', async () => {
    const { call } = fakeCall({ 'crm.item.get': () => ({ result: { item: { assignedById: '17' } } }) })
    expect(await readCompanyResponsible('42', call)).toBe(17)
  })

  // ⚠ The portal does not validate the responsible (box code reading 2026-09-28; a probe stored 0),
  // so anything unusable must stop HERE — sent on, it would create an activity with nobody on it.
  it.each([
    ['absent', {}],
    ['zero', { assignedById: 0 }],
    ['negative', { assignedById: -3 }],
    ['fractional', { assignedById: 1.5 }],
    ['not a number', { assignedById: 'boss' }],
    ['null', { assignedById: null }],
    // `Number()` would turn these into 1 and 17 — off-contract shapes must not become a person.
    ['boolean', { assignedById: true }],
    ['array', { assignedById: [17] }],
    ['beyond a safe integer', { assignedById: 2 ** 53 + 2 }]
  ])('unusable responsible (%s) → null', async (_label, item) => {
    const { call } = fakeCall({ 'crm.item.get': () => ({ result: { item } }) })
    expect(await readCompanyResponsible('42', call)).toBeNull()
  })

  it('an envelope without an item → null (defensive: the real transport throws on NOT_FOUND instead)', async () => {
    const { call } = fakeCall({ 'crm.item.get': () => ({ error: 'NOT_FOUND' }) })
    expect(await readCompanyResponsible('42', call)).toBeNull()
  })

  it('a non-numeric company id → null without calling REST', async () => {
    const { call, calls } = fakeCall({})
    expect(await readCompanyResponsible('CO', call)).toBeNull()
    expect(await readCompanyResponsible('0', call)).toBeNull()
    expect(calls).toHaveLength(0)
  })

  it('propagates a transport error — it runs BEFORE the write, so a throw is a clean retry', async () => {
    const call: RestCall = async () => {
      throw new Error('QUERY_LIMIT_EXCEEDED')
    }
    await expect(readCompanyResponsible('42', call)).rejects.toThrow('QUERY_LIMIT_EXCEEDED')
  })

  it('a transient portal CODE still propagates — only a definite refusal degrades', async () => {
    const call: RestCall = async () => {
      throw new PortalRestError('Too many requests', 'QUERY_LIMIT_EXCEEDED', 'crm.item.get')
    }
    await expect(readCompanyResponsible('42', call)).rejects.toThrow('Too many requests')
  })

  // ⚠ Found in review of #780: a PERMANENT refusal thrown here would fail the job on every retry,
  // and every later operation of the batch — other clients included — would never be written.
  it.each([
    ['ACCESS_DENIED', new PortalRestError('Access denied', 'ACCESS_DENIED', 'crm.item.get')],
    ['NOT_FOUND', new PortalRestError('Not found', 'NOT_FOUND', 'crm.item.get')],
    ['ERROR_METHOD_NOT_FOUND inside the SDK wrapper', { code: 'JSSDK_UNKNOWN_ERROR', originalError: { code: 'ERROR_METHOD_NOT_FOUND' } }]
  ])('a definite refusal (%s) → null: the activity is still written, without a responsible', async (_label, error) => {
    const call: RestCall = async () => {
      throw error
    }
    await expect(readCompanyResponsible('42', call)).resolves.toBeNull()
  })
})
