import { describe, expect, it, vi } from 'vitest'
import { companyPaymentListParams, findPaymentForCompany } from '../server/utils/companyPaymentLookup'

// #817: связь удалённой компании с платежом доказывается элементом реестра «Платежи».

describe('findPaymentForCompany', () => {
  it('один вызов crm.item.list с фильтром по companyId и минимальным select', async () => {
    const call = vi.fn(async (_m: string, _p: Record<string, unknown>) => ({ result: { items: [{ id: 45, title: 'Приход', companyId: 7 }] } }))
    expect(await findPaymentForCompany(1044, '7', call)).toEqual({ id: '45', title: 'Приход' })
    expect(call).toHaveBeenCalledOnce()
    expect(call.mock.calls[0]![0]).toBe('crm.item.list')
    expect(call.mock.calls[0]![1]).toEqual(companyPaymentListParams(1044, '7'))
    expect(companyPaymentListParams(1044, '7')).toMatchObject({ entityTypeId: 1044, filter: { companyId: 7 }, select: ['id', 'title', 'companyId'] })
  })

  it('ссылок нет → null', async () => {
    expect(await findPaymentForCompany(1044, '7', async () => ({ result: { items: [] } }))).toBeNull()
  })

  it('проигнорированный фильтр (чужая компания в ответе) → null, а не ложная связь', async () => {
    expect(await findPaymentForCompany(1044, '7', async () => ({ result: { items: [{ id: 1, title: 'x', companyId: 8 }, { id: 2, title: 'y' }] } }))).toBeNull()
  })

  it('кривой id → null без вызова', async () => {
    const call = vi.fn(async () => ({}))
    expect(await findPaymentForCompany(1044, 'abc', call)).toBeNull()
    expect(await findPaymentForCompany(1044, '0', call)).toBeNull()
    expect(call).not.toHaveBeenCalled()
  })

  it('ошибка транспорта пробрасывается', async () => {
    await expect(findPaymentForCompany(1044, '7', async () => {
      throw new Error('down')
    })).rejects.toThrow(/down/)
  })
})
