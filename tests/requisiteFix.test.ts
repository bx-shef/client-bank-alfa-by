import { describe, expect, it, vi } from 'vitest'
import { MAX_NAME, handleRequisiteFix, type RequisiteFixDeps, type RequisiteFixInput } from '../server/utils/requisiteFix'
import { findMyCompanyRequisites } from '../server/utils/myCompanyRequisites'

const COMPANIES = [{
  companyId: '7',
  title: 'ООО Ромашка',
  accounts: ['BY11 ALFA 0001'],
  requisites: [{ id: '30', name: 'Основной', countryId: '4' }],
  details: [{ id: '50', requisiteId: '30', number: 'BY11 ALFA 0001', field: 'RQ_ACC_NUM' as const }]
}]

function deps(over: Partial<RequisiteFixDeps> = {}) {
  const call = vi.fn(async (_d: string, _t: string, method: string) => ({ result: method.endsWith('.add') ? 77 : true }))
  const d: RequisiteFixDeps = {
    memberIdByDomain: async () => 'm1',
    validateFrame: async () => ({ userId: '1', isAdmin: true }),
    myCompanies: async () => COMPANIES,
    bankSide: async () => [{ provider: 'alfa-by', accounts: [{ number: 'BY11ALFA0001' }, { number: 'BY22ALFA0002' }], asked: 1, failed: 0 }],
    call,
    ...over
  }
  return { d, call: d.call as unknown as ReturnType<typeof vi.fn> }
}
const base: RequisiteFixInput = { accessToken: 't', domain: 'p.bitrix24.by', action: 'update', account: 'BY11ALFA0001', bankDetailId: '50' }

describe('handleRequisiteFix (#799)', () => {
  it('update: пишет точный номер из банка в найденную строку', async () => {
    const { d, call } = deps()
    const res = await handleRequisiteFix(d, base)
    expect(res.status).toBe(200)
    expect(call).toHaveBeenCalledWith('p.bitrix24.by', 't', 'crm.requisite.bankdetail.update', { id: 50, fields: { RQ_ACC_NUM: 'BY11ALFA0001' } })
  })

  it('не-админ получает 403 и ничего не пишет', async () => {
    const { d, call } = deps({ validateFrame: async () => ({ userId: '2', isAdmin: false }) })
    expect((await handleRequisiteFix(d, base)).status).toBe(403)
    expect(call).not.toHaveBeenCalled()
  })

  it('чужой id строки — 403 без записи', async () => {
    const { d, call } = deps()
    expect((await handleRequisiteFix(d, { ...base, bankDetailId: '999' })).status).toBe(403)
    expect(call).not.toHaveBeenCalled()
  })

  it('другой счёт в строке — 409 (это не «записан иначе»)', async () => {
    const { d, call } = deps()
    expect((await handleRequisiteFix(d, { ...base, account: 'BY22ALFA0002' })).status).toBe(409)
    expect(call).not.toHaveBeenCalled()
  })

  it('номер с пробелами — 400', async () => {
    const { d, call } = deps()
    expect((await handleRequisiteFix(d, { ...base, account: 'BY11 ALFA0001' })).status).toBe(400)
    expect(call).not.toHaveBeenCalled()
  })

  it('банк не называет номер — 409', async () => {
    const { d, call } = deps({ bankSide: async () => [{ provider: 'alfa-by', accounts: [], error: 'молчит', asked: 1, failed: 1 }] })
    expect((await handleRequisiteFix(d, base)).status).toBe(409)
    expect(call).not.toHaveBeenCalled()
  })

  it('add: добавляет банковский реквизит к реквизиту «моей компании»', async () => {
    const { d, call } = deps()
    const res = await handleRequisiteFix(d, { ...base, action: 'add', account: 'BY22ALFA0002', bankDetailId: '', requisiteId: '30', name: '' })
    expect(res.status).toBe(200)
    expect(call).toHaveBeenCalledWith('p.bitrix24.by', 't', 'crm.requisite.bankdetail.add', { fields: { ENTITY_ID: 30, COUNTRY_ID: 4, NAME: 'Расчётный счёт', RQ_ACC_NUM: 'BY22ALFA0002' } })
  })

  it('add: чужой реквизит — 403, уже существующий счёт — 409', async () => {
    const { d, call } = deps()
    expect((await handleRequisiteFix(d, { ...base, action: 'add', account: 'BY22ALFA0002', requisiteId: '31' })).status).toBe(403)
    expect((await handleRequisiteFix(d, { ...base, action: 'add', account: 'BY11ALFA0001', requisiteId: '30' })).status).toBe(409)
    expect(call).not.toHaveBeenCalled()
  })

  it('сбой записи — 502', async () => {
    const { d } = deps({ call: async () => {
      throw new Error('x')
    } })
    expect((await handleRequisiteFix(d, base)).status).toBe(502)
  })
})

describe('handleRequisiteFix — гейты и края (#799)', () => {
  it('нет авторизации / неизвестное действие — 400', async () => {
    const { d } = deps()
    expect((await handleRequisiteFix(d, { ...base, accessToken: '' })).status).toBe(400)
    expect((await handleRequisiteFix(d, { ...base, action: 'drop' })).status).toBe(400)
  })
  it('validateFrame бросает — 403; портал не установлен — 409', async () => {
    expect((await handleRequisiteFix(deps({ validateFrame: async () => {
      throw new Error('x')
    } }).d, base)).status).toBe(403)
    expect((await handleRequisiteFix(deps({ memberIdByDomain: async () => null }).d, base)).status).toBe(409)
  })
  it('строчные буквы и пунктуация в номере — 400', async () => {
    const { d, call } = deps()
    expect((await handleRequisiteFix(d, { ...base, account: 'BY11ALFA-0001' })).status).toBe(400)
    expect((await handleRequisiteFix(d, { ...base, account: 'by11alfa0001' })).status).toBe(409)
    expect(call).not.toHaveBeenCalled()
  })
  it('банк называет номер только в другом написании — 409', async () => {
    const { d, call } = deps({ bankSide: async () => [{ provider: 'alfa-by', accounts: [{ number: 'by11alfa0001' }], asked: 1, failed: 0 }] })
    expect((await handleRequisiteFix(d, base)).status).toBe(409)
    expect(call).not.toHaveBeenCalled()
  })
  it('bankSide бросает — 409 с текстом «банк не прислал»', async () => {
    const res = await handleRequisiteFix(deps({ bankSide: async () => {
      throw new Error('x')
    } }).d, base)
    expect(res.status).toBe(409)
    expect(String(res.body.error)).toContain('Банк сейчас не прислал')
  })
  it('уже верно — changed:false без записи', async () => {
    const { d, call } = deps({ myCompanies: async () => [{ ...COMPANIES[0], accounts: ['BY11ALFA0001'], details: [{ id: '50', requisiteId: '30', number: 'BY11ALFA0001', field: 'RQ_ACC_NUM' as const }] }] })
    const res = await handleRequisiteFix(d, base)
    expect(res.body.changed).toBe(false)
    expect(call).not.toHaveBeenCalled()
  })
  it('своё название и обрезка до MAX_NAME', async () => {
    const { d, call } = deps()
    await handleRequisiteFix(d, { ...base, action: 'add', account: 'BY22ALFA0002', requisiteId: '30', name: 'Я'.repeat(MAX_NAME + 20) })
    const fields = (call.mock.calls[0]![3] as { fields: { NAME: string } }).fields
    expect(fields.NAME).toBe('Я'.repeat(MAX_NAME))
  })
  it('myCompanies бросает — 502; запись вернула {result:false} — 502 с журналом', async () => {
    expect((await handleRequisiteFix(deps({ myCompanies: async () => {
      throw new Error('x')
    } }).d, base)).status).toBe(502)
    const log = vi.fn()
    const res = await handleRequisiteFix(deps({ call: async () => ({ result: false }), log }).d, base)
    expect(res.status).toBe(502)
    expect(log).toHaveBeenCalled()
  })
  it('add без числового id — 502', async () => {
    expect((await handleRequisiteFix(deps({ call: async () => ({ result: true }) }).d, { ...base, action: 'add', account: 'BY22ALFA0002', requisiteId: '30' })).status).toBe(502)
  })
  it('номер из RQ_IIK — исправление пишет RQ_IIK', async () => {
    const { d, call } = deps({ myCompanies: async () => [{ ...COMPANIES[0], details: [{ id: '50', requisiteId: '30', number: 'BY11 ALFA 0001', field: 'RQ_IIK' as const }] }] })
    await handleRequisiteFix(d, base)
    expect(call).toHaveBeenCalledWith('p.bitrix24.by', 't', 'crm.requisite.bankdetail.update', { id: 50, fields: { RQ_IIK: 'BY11ALFA0001' } })
  })
})

describe('findMyCompanyRequisites', () => {
  it('параметры REST: фильтр «моя компания» и расширенные select', async () => {
    const seen: Array<{ method: string, params: Record<string, unknown> }> = []
    const call = async (method: string, params: Record<string, unknown>) => {
      seen.push({ method, params })
      if (method === 'crm.item.list') return { result: { items: [{ id: 7 }] } }
      if (method === 'crm.requisite.list') return { result: [{ ID: 30, ENTITY_ID: 7 }] }
      return { result: [{ ID: 50, ENTITY_ID: 30, RQ_IIK: 'X1' }] }
    }
    const [c] = await findMyCompanyRequisites(call)
    expect(seen[0]!.params).toMatchObject({ filter: { isMyCompany: 'Y' }, select: ['id', 'title'] })
    expect(seen[1]!.params.select).toEqual(['ID', 'ENTITY_ID', 'NAME', 'PRESET_ID'])
    expect(seen[1]!.params.select).not.toContain('COUNTRY_ID')
    expect(seen[2]!.params.select).toContain('ID')
    expect(c!.details).toEqual([{ id: '50', requisiteId: '30', number: 'X1', field: 'RQ_IIK' }])
  })

  it('страну берёт из шаблона реквизита (у самого реквизита COUNTRY_ID нет, портал отвечает 400)', async () => {
    const presetCalls: unknown[] = []
    const call = async (method: string, params: Record<string, unknown>) => {
      if (method === 'crm.item.list') return { result: { items: [{ id: 7 }] } }
      if (method === 'crm.requisite.list') return { result: [{ ID: 30, ENTITY_ID: 7, NAME: 'Основной', PRESET_ID: '4' }, { ID: 31, ENTITY_ID: 7, NAME: 'Другой', PRESET_ID: '5' }] }
      if (method === 'crm.requisite.preset.list') {
        presetCalls.push(params)
        return { result: [{ ID: '4', COUNTRY_ID: '4' }, { ID: '5', COUNTRY_ID: '1' }] }
      }
      return { result: [] }
    }
    const [c] = await findMyCompanyRequisites(call)
    expect(presetCalls).toEqual([{ filter: { '@ID': ['4', '5'] }, select: ['ID', 'COUNTRY_ID'] }])
    expect(c!.requisites).toEqual([{ id: '30', name: 'Основной', countryId: '4' }, { id: '31', name: 'Другой', countryId: '1' }])
  })

  it('шаблоны не прочитались: сверка не падает, страна пустая', async () => {
    const call = async (method: string) => {
      if (method === 'crm.item.list') return { result: { items: [{ id: 7 }] } }
      if (method === 'crm.requisite.list') return { result: [{ ID: 30, ENTITY_ID: 7, NAME: 'Основной', PRESET_ID: '4' }] }
      if (method === 'crm.requisite.preset.list') throw new Error('boom')
      return { result: [] }
    }
    const [c] = await findMyCompanyRequisites(call)
    expect(c!.requisites).toEqual([{ id: '30', name: 'Основной' }])
  })

  it('несёт название, реквизиты и id строк', async () => {
    const call = async (method: string) => {
      if (method === 'crm.item.list') return { result: { items: [{ id: 7, title: 'ООО Ромашка' }] } }
      if (method === 'crm.requisite.list') return { result: [{ ID: 30, ENTITY_ID: 7, NAME: 'Основной', PRESET_ID: 4 }] }
      if (method === 'crm.requisite.preset.list') return { result: [{ ID: 4, COUNTRY_ID: 4 }] }
      return { result: [{ ID: 50, ENTITY_ID: 30, RQ_ACC_NUM: 'BY11 ALFA 0001' }] }
    }
    const [c] = await findMyCompanyRequisites(call)
    expect(c).toEqual({
      companyId: '7', title: 'ООО Ромашка', accounts: ['BY11 ALFA 0001'],
      requisites: [{ id: '30', name: 'Основной', countryId: '4' }],
      details: [{ id: '50', requisiteId: '30', number: 'BY11 ALFA 0001', field: 'RQ_ACC_NUM' }]
    })
  })
})
