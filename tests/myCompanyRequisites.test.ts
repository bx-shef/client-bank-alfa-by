import { describe, expect, it, vi } from 'vitest'
import {
  MAX_MY_COMPANIES, MY_COMPANY_GATE_MESSAGE, findMyCompanyAccounts, myCompanyGate
} from '../server/utils/myCompanyRequisites'

// Первый боевой прогон дал «117 обработано, 117 не опознано, 0 создано» при полностью исправном
// транспорте — потому что искать было нечего: компании «моя» с расчётным счётом в CRM не было
// (#493). На свежем портале контрагенты ещё не заведены, то есть КЛИЕНТ не находится никогда, и
// «моя компания» — единственное, что удерживает платёж в CRM вообще.

function fakeCall(replies: Record<string, unknown>) {
  const seen: { method: string, params: Record<string, unknown> }[] = []
  const call = vi.fn(async (method: string, params: Record<string, unknown>) => {
    seen.push({ method, params })
    return (replies[method] ?? {}) as Record<string, unknown>
  })
  return { call, seen }
}

const MY = { result: { items: [{ id: 7 }] } }
const REQ = { result: [{ ID: '70', ENTITY_ID: '7' }] }

describe('findMyCompanyAccounts', () => {
  it('идёт компания → реквизиты → банковские детали, тремя вызовами', async () => {
    const { call, seen } = fakeCall({
      'crm.item.list': MY,
      'crm.requisite.list': REQ,
      'crm.requisite.bankdetail.list': { result: [{ ENTITY_ID: '70', RQ_ACC_NUM: 'BY00BANK0001' }] }
    })
    await expect(findMyCompanyAccounts(call)).resolves.toEqual([{ companyId: '7', accounts: ['BY00BANK0001'] }])
    expect(seen.map(s => s.method)).toEqual(['crm.item.list', 'crm.requisite.list', 'crm.requisite.bankdetail.list'])
    expect(seen[0]!.params).toMatchObject({ filter: { isMyCompany: 'Y' } })
  })

  it('⚠ номер отдаётся КАК ХРАНИТСЯ — без нормализации', async () => {
    // Поиск в CRM сравнивает значение дословно. Убрав тут пробелы, мы бы дали зелёный гейт при
    // импорте, который всё равно не работает, — а это хуже отсутствия проверки (#494).
    const { call } = fakeCall({
      'crm.item.list': MY,
      'crm.requisite.list': REQ,
      'crm.requisite.bankdetail.list': { result: [{ ENTITY_ID: '70', RQ_ACC_NUM: 'BY00 BANK 0001' }] }
    })
    const [row] = await findMyCompanyAccounts(call)
    expect(row!.accounts).toEqual(['BY00 BANK 0001'])
  })

  it('берёт и RQ_IIK — белорусские порталы заполняют то одно, то другое', async () => {
    const { call } = fakeCall({
      'crm.item.list': MY,
      'crm.requisite.list': REQ,
      'crm.requisite.bankdetail.list': { result: [{ ENTITY_ID: '70', RQ_ACC_NUM: '', RQ_IIK: 'BY00IIK0001' }] }
    })
    const [row] = await findMyCompanyAccounts(call)
    expect(row!.accounts).toEqual(['BY00IIK0001'])
  })

  it('компания есть, реквизитов нет → строка со ПУСТЫМ списком, а не отсутствие компании', async () => {
    // Различие несущее: «нет моей компании» и «есть, но без счёта» чинятся по-разному.
    const { call } = fakeCall({ 'crm.item.list': MY, 'crm.requisite.list': { result: [] } })
    await expect(findMyCompanyAccounts(call)).resolves.toEqual([{ companyId: '7', accounts: [] }])
  })

  it('нет ни одной «моей» компании → пусто и БЕЗ лишних вызовов', async () => {
    const { call, seen } = fakeCall({ 'crm.item.list': { result: { items: [] } } })
    await expect(findMyCompanyAccounts(call)).resolves.toEqual([])
    expect(seen).toHaveLength(1)
  })

  it('число компаний капнуто — фильтр, поймавший сотни, это баг, а не повод веерить запросы', async () => {
    const items = Array.from({ length: MAX_MY_COMPANIES + 5 }, (_, i) => ({ id: i + 1 }))
    const { call, seen } = fakeCall({ 'crm.item.list': { result: { items } }, 'crm.requisite.list': { result: [] } })
    await findMyCompanyAccounts(call)
    expect((seen[1]!.params.filter as { ENTITY_ID: string[] }).ENTITY_ID).toHaveLength(MAX_MY_COMPANIES)
  })

  it('ошибка транспорта ПРОБРАСЫВАЕТСЯ — «не смогли спросить» это не «не настроено»', async () => {
    const call = vi.fn(async () => {
      throw new Error('rest down')
    })
    await expect(findMyCompanyAccounts(call)).rejects.toThrow('rest down')
  })
})

describe('myCompanyGate', () => {
  it('три РАЗНЫХ состояния, потому что чинятся они по-разному', () => {
    expect(myCompanyGate([])).toBe('no-company')
    expect(myCompanyGate([{ companyId: '7', accounts: [] }])).toBe('no-account')
    expect(myCompanyGate([{ companyId: '7', accounts: ['BY1'] }])).toBe('ok')
  })

  it('хватает ОДНОЙ компании со счётом среди нескольких', () => {
    expect(myCompanyGate([{ companyId: '1', accounts: [] }, { companyId: '2', accounts: ['BY1'] }])).toBe('ok')
  })

  it('текст называет ДЕЙСТВИЕ, а не состояние', () => {
    // «no-account» ничего не говорит тому, кто не знает, где живут реквизиты.
    expect(MY_COMPANY_GATE_MESSAGE['no-company']).toContain('Моя компания')
    expect(MY_COMPANY_GATE_MESSAGE['no-account']).toContain('реквизит')
    for (const m of Object.values(MY_COMPANY_GATE_MESSAGE)) expect(m.length).toBeGreaterThan(80)
  })
})

describe('гейт в точках входа (#493)', () => {
  it('отправка приглашения отклоняется ДО похода в банк', async () => {
    // Смысл именно в порядке: дальше владелец счёта введёт пароль от интернет-банка и подтвердит
    // доступ к деньгам компании. Потратить это на настройку, которая не создаст ни одной записи, —
    // самая дорогая ошибка, а не неудобство.
    //
    // ⚠ Точка входа сменилась: самостоятельное подключение администратором снято (решение
    // владельца 2026-09-17), и единственный путь теперь — приглашение владельцу счёта. Гейт тот
    // же самый, проверяем его там, где он остался.
    const { handleSendBankInvite } = await import('../server/utils/bankInviteSend')
    const called: string[] = []
    const r = await handleSendBankInvite({
      memberIdByDomain: async () => 'M1',
      validateFrame: async () => ({ userId: '1', isAdmin: true }),
      priorConfig: () => ({ tokenUrl: 'https://prior/token' }) as never,
      buildPriorUrl: async () => {
        called.push('prior')
        return 'x'
      },
      secret: 'a'.repeat(32),
      myCompanyGate: async () => 'no-company',
      sendMessage: async () => {
        called.push('chat')
      },
      rememberContact: async () => {},
      alfaClientId: () => 'CID',
      siteUrl: () => '',
      appCode: () => 'local.test',
      keyScreenLink: () => 'https://p.bitrix24.by/marketplace/view/x/?params[place]=app-bank-key'
    }, {
      accessToken: 't', domain: 'p.bitrix24.by', provider: 'prior-by',
      userId: '7', nonce: 'n', nowMs: 1
    })
    expect(r.status).toBe(409)
    expect(String(r.body.error)).toContain('Моя компания')
    expect(r.body.reason).toBe('no-company')
    expect(called).toEqual([]) // ни в банк, ни в чат не дошли
  })

  it('ручная загрузка отклоняется, а НЕ принимается молча', async () => {
    // Иначе файл разберётся, кнопка отработает, интерфейс скажет «принято» — и не создастся ничего.
    const { handleImportUpload } = await import('../server/utils/importIngest')
    const enqueued: unknown[] = []
    const r = await handleImportUpload({
      licenseAllows: async () => true,
      validateFrame: async () => '1',
      memberIdByDomain: async () => 'M1',
      enqueueParse: async (j) => {
        enqueued.push(j)
        return true
      },
      hash: () => 'h',
      myCompanyGate: async () => 'no-account'
    }, { accessToken: 't', domain: 'p.bitrix24.by', fileName: 'a.txt', bytes: new Uint8Array([1, 2, 3]) })
    expect(r.status).toBe(409)
    expect(String(r.body.error)).toContain('реквизит')
    expect(enqueued).toEqual([]) // в очередь не попало
  })

  it('⚠ не смогли СПРОСИТЬ — пропускаем, а не блокируем исправный портал', async () => {
    // Гейт бережёт время владельца счёта, а не защищает что-то. Заблокировать верно настроенного
    // клиента из-за нашей же неудачи хуже, чем пропустить настроенного неверно: второе чинится
    // на экране готовности, первое со стороны админа не чинится вовсе.
    const { handleImportUpload } = await import('../server/utils/importIngest')
    const enqueued: unknown[] = []
    const r = await handleImportUpload({
      licenseAllows: async () => true,
      validateFrame: async () => '1',
      memberIdByDomain: async () => 'M1',
      enqueueParse: async (j) => {
        enqueued.push(j)
        return true
      },
      hash: () => 'h',
      myCompanyGate: async () => {
        throw new Error('rest down')
      }
    }, { accessToken: 't', domain: 'p.bitrix24.by', fileName: 'a.txt', bytes: new Uint8Array([1, 2, 3]) })
    expect(r.status).toBe(202)
    expect(enqueued).toHaveLength(1)
  })
})

describe('findMyCompanyAccounts — ровно один счёт на строку реквизита (#494, ревью)', () => {
  it('оба поля заполнены → берём ОДИН номер, а не два', () => {
    // BY-порталы заполняют и `RQ_ACC_NUM`, и `RQ_IIK` — это один физический счёт. Раньше он попадал
    // в список дважды, и на экране сверки вторая копия неизбежно оказывалась «банк его не отдаёт».
    const calls: Array<[string, Record<string, unknown>]> = []
    const call = async (method: string, params: Record<string, unknown>) => {
      calls.push([method, params])
      if (method === 'crm.item.list') return { result: { items: [{ id: 7 }] } }
      if (method === 'crm.requisite.list') return { result: [{ ID: 100, ENTITY_ID: 7 }] }
      return { result: [{ ENTITY_ID: 100, RQ_ACC_NUM: 'BY00BANK0001', RQ_IIK: 'BY00BANK0001' }] }
    }
    return findMyCompanyAccounts(call).then((out) => {
      expect(out).toEqual([{ companyId: '7', accounts: ['BY00BANK0001'] }])
    })
  })

  it('заполнен только RQ_IIK → он и берётся (фолбэк, как при поиске)', async () => {
    const call = async (method: string) => {
      if (method === 'crm.item.list') return { result: { items: [{ id: 7 }] } }
      if (method === 'crm.requisite.list') return { result: [{ ID: 100, ENTITY_ID: 7 }] }
      return { result: [{ ENTITY_ID: 100, RQ_ACC_NUM: '', RQ_IIK: 'BY00BANK0002' }] }
    }
    expect(await findMyCompanyAccounts(call)).toEqual([{ companyId: '7', accounts: ['BY00BANK0002'] }])
  })

  it('номер отдаётся ДОСЛОВНО — краевой пробел не срезается', async () => {
    // Он и есть та поломка, которую экран сверки обязан показать: в CRM пробел лежит, а поиск
    // сравнивает посимвольно. Срезав его здесь, мы бы отчитались «сопоставлено» на сломанном
    // портале — тот самый зелёный флажок, который хуже отсутствия проверки.
    const call = async (method: string) => {
      if (method === 'crm.item.list') return { result: { items: [{ id: 7 }] } }
      if (method === 'crm.requisite.list') return { result: [{ ID: 100, ENTITY_ID: 7 }] }
      return { result: [{ ENTITY_ID: 100, RQ_ACC_NUM: ' BY00BANK0001' }] }
    }
    const out = await findMyCompanyAccounts(call)
    expect(out[0]?.accounts).toEqual([' BY00BANK0001'])
  })

  it('поле из одних пробелов считается пустым и уходит в фолбэк', async () => {
    const call = async (method: string) => {
      if (method === 'crm.item.list') return { result: { items: [{ id: 7 }] } }
      if (method === 'crm.requisite.list') return { result: [{ ID: 100, ENTITY_ID: 7 }] }
      return { result: [{ ENTITY_ID: 100, RQ_ACC_NUM: '   ', RQ_IIK: 'BY00BANK0003' }] }
    }
    expect((await findMyCompanyAccounts(call))[0]?.accounts).toEqual(['BY00BANK0003'])
  })
})
