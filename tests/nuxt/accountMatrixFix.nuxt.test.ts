import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import AccountMatrix from '~/components/AccountMatrix.vue'
import type { MatrixRow } from '~/utils/bankAccountMatrix'

// «Исправить в CRM» / «Добавить в CRM» на сверке (#799). Это ЗАПИСЬ в CRM клиента, поэтому главное
// здесь — отрицания: без второго нажатия запроса нет, «Отмена» не шлёт ничего.

vi.mock('~/composables/useFrameAuth', async (orig) => {
  const m = await orig<typeof import('~/composables/useFrameAuth')>()
  return { ...m, frameAuth: () => ({ accessToken: 't', domain: 'p.bitrix24.by' }), frameAuthHeaders: () => ({}) }
})

const fetchMock = vi.fn()
beforeEach(() => {
  fetchMock.mockReset()
  fetchMock.mockResolvedValue({ ok: true, companyId: '7' })
  vi.stubGlobal('$fetch', fetchMock)
})

const looksSame: MatrixRow = {
  state: 'looks-same',
  crm: { companyId: '7', number: 'BY11 ALFA 0001', bankDetailId: '50', companyTitle: 'ООО Ромашка' },
  bank: { number: 'BY11ALFA0001', provider: 'alfa-by' },
  connected: true
}
const bankOnly: MatrixRow = { state: 'bank-only', bank: { number: 'BY22ALFA0002', provider: 'alfa-by' }, connected: false }
const companies = [{ companyId: '7', title: 'ООО Ромашка', requisites: [{ id: '30', name: 'Основной' }] }]

function mount(rows: MatrixRow[]) {
  return mountSuspended(AccountMatrix, { props: { rows, providers: [], loading: false, loaded: true, error: '', companies } })
}

describe('AccountMatrix — запись в CRM (#799)', () => {
  it('«Исправить в CRM» без подтверждения ничего не шлёт; подтверждение называет номер и компанию', async () => {
    const w = await mount([looksSame])
    await w.find('[data-testid="matrix-fix-update"]').trigger('click')
    await flushPromises()
    expect(fetchMock).not.toHaveBeenCalled()
    const confirm = w.find('[data-testid="matrix-fix-confirm"]')
    expect(confirm.text()).toContain('BY11ALFA0001')
    expect(confirm.text()).toContain('ООО Ромашка')
  })

  it('«Отмена» не отправляет запрос', async () => {
    const w = await mount([looksSame])
    await w.find('[data-testid="matrix-fix-update"]').trigger('click')
    await w.find('[data-testid="matrix-fix-cancel"]').trigger('click')
    await flushPromises()
    expect(fetchMock).not.toHaveBeenCalled()
    expect(w.find('[data-testid="matrix-fix-confirm"]').exists()).toBe(false)
  })

  it('«Записать» шлёт update и просит перечитать сверку; итог со ссылкой на компанию', async () => {
    const w = await mount([looksSame])
    await w.find('[data-testid="matrix-fix-update"]').trigger('click')
    await w.find('[data-testid="matrix-fix-submit"]').trigger('click')
    await flushPromises()
    expect(fetchMock).toHaveBeenCalledWith('/api/bank/requisite-fix', expect.objectContaining({
      method: 'POST', body: { action: 'update', account: 'BY11ALFA0001', bankDetailId: '50' }
    }))
    expect(w.emitted('fixed')).toHaveLength(1)
    expect(w.find('[data-testid="matrix-fixed"]').text()).toContain('исправлено в CRM')
    expect(w.find('[data-testid="matrix-fixed-open"]').exists()).toBe(true)
  })

  it('ошибка показывается, сверка не перечитывается', async () => {
    fetchMock.mockRejectedValue(Object.assign(new Error('x'), { data: { error: 'это не реквизит вашей компании' }, statusCode: 403 }))
    const w = await mount([looksSame])
    await w.find('[data-testid="matrix-fix-update"]').trigger('click')
    await w.find('[data-testid="matrix-fix-submit"]').trigger('click')
    await flushPromises()
    expect(w.find('[data-testid="matrix-fix-error"]').exists()).toBe(true)
    expect(w.emitted('fixed')).toBeUndefined()
  })

  it('«Добавить в CRM»: форма → подтверждение → add; без подтверждения запроса нет', async () => {
    const w = await mount([bankOnly])
    await w.find('[data-testid="matrix-fix-add"]').trigger('click')
    await w.find('[data-testid="matrix-add-next"]').trigger('click')
    await flushPromises()
    expect(fetchMock).not.toHaveBeenCalled()
    expect(w.find('[data-testid="matrix-fix-confirm"]').text()).toContain('ООО Ромашка')
    await w.find('[data-testid="matrix-fix-submit"]').trigger('click')
    await flushPromises()
    expect(fetchMock).toHaveBeenCalledWith('/api/bank/requisite-fix', expect.objectContaining({
      body: { action: 'add', account: 'BY22ALFA0002', requisiteId: '30', name: '' }
    }))
    expect(w.emitted('fixed')).toHaveLength(1)
  })
})
