import { describe, expect, it, vi } from 'vitest'
import { handleRequisiteFix, type RequisiteFixDeps, type RequisiteFixInput } from '../server/utils/requisiteFix'
import { findMyCompanyRequisites } from '../server/utils/myCompanyRequisites'

const COMPANIES = [{
  companyId: '7',
  title: 'ООО Ромашка',
  accounts: ['BY11 ALFA 0001'],
  requisites: [{ id: '30', name: 'Основной' }],
  details: [{ id: '50', requisiteId: '30', number: 'BY11 ALFA 0001' }]
}]

function deps(over: Partial<RequisiteFixDeps> = {}) {
  const call = vi.fn(async () => ({ result: true }))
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
    expect(call).toHaveBeenCalledWith('p.bitrix24.by', 't', 'crm.requisite.bankdetail.add', { fields: { ENTITY_ID: 30, NAME: 'Расчётный счёт', RQ_ACC_NUM: 'BY22ALFA0002' } })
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

describe('findMyCompanyRequisites', () => {
  it('несёт название, реквизиты и id строк', async () => {
    const call = async (method: string) => {
      if (method === 'crm.item.list') return { result: { items: [{ id: 7, title: 'ООО Ромашка' }] } }
      if (method === 'crm.requisite.list') return { result: [{ ID: 30, ENTITY_ID: 7, NAME: 'Основной' }] }
      return { result: [{ ID: 50, ENTITY_ID: 30, RQ_ACC_NUM: 'BY11 ALFA 0001' }] }
    }
    const [c] = await findMyCompanyRequisites(call)
    expect(c).toEqual({
      companyId: '7', title: 'ООО Ромашка', accounts: ['BY11 ALFA 0001'],
      requisites: [{ id: '30', name: 'Основной' }],
      details: [{ id: '50', requisiteId: '30', number: 'BY11 ALFA 0001' }]
    })
  })
})
