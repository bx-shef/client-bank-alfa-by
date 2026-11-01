import { afterEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { ref } from 'vue'
import OperationList from '~/components/OperationList.vue'
import type { StatementItem } from '~/types/statement'

// Канал отзывов серверный; здесь он включён мокой, иначе виджет в раскрытой строке не рисуется
// вовсе и проверять было бы нечего.
const feedback = { submit: vi.fn(async () => true), rated: new Set<string>() }
vi.mock('~/composables/useFeedback', () => ({
  useFeedback: () => ({
    enabled: ref(true),
    ensureEnabled: vi.fn(async () => {}),
    submit: feedback.submit,
    alreadyRated: (k?: string) => !!k && feedback.rated.has(k),
    rememberRated: (k?: string) => {
      if (k) feedback.rated.add(k)
    }
  })
}))

afterEach(() => {
  feedback.submit = vi.fn(async () => true)
  feedback.rated.clear()
})

function op(over: Partial<StatementItem>): StatementItem {
  return {
    account: 'BY00', docId: 'd1', direction: 'credit', amount: 100, currency: 'BYN',
    purpose: 'Тест', counterparty: { name: 'ООО «Тест»', unp: '1', account: 'BY11' },
    acceptDate: '2026-06-27T10:00:00.000Z', ...over
  }
}

describe('OperationList', () => {
  it('shows a calm empty state when there are no operations', async () => {
    const wrapper = await mountSuspended(OperationList, { props: { items: [] } })
    expect(wrapper.text()).toContain('Пока пусто')
  })

  it('renders a row per operation with counterparty and a signed, coloured amount', async () => {
    const items = [
      op({ docId: 'c1', direction: 'credit', amount: 320.5, counterparty: { name: 'ИП Петров', unp: '2', account: 'BY22' } }),
      op({ docId: 'd1', direction: 'debit', amount: 540, counterparty: { name: 'ООО Бизнес', unp: '3', account: 'BY33' } })
    ]
    const wrapper = await mountSuspended(OperationList, { props: { items } })
    const text = wrapper.text()
    expect(text).toContain('ИП Петров')
    expect(text).toContain('ООО Бизнес')
    // credit is signed +, debit signed − (U+2212), both with the currency
    expect(text).toContain('+320,50 BYN')
    expect(text).toContain('−540,00 BYN')
  })

  // #795: строка витрины говорит, куда записан платёж; у предпросмотра разбора поля нет — и строки нет.
  it('показывает, куда записан платёж, и молчит у предпросмотра', async () => {
    const items = [
      { ...op({ docId: 'a' }), crm: { kind: 'client' as const, companyId: '7', companyName: 'ООО Ромашка' } },
      { ...op({ docId: 'b' }), crm: { kind: 'unmatched' as const } },
      op({ docId: 'c' })
    ]
    const wrapper = await mountSuspended(OperationList, { props: { items } })
    const lines = wrapper.findAll('[data-testid="operation-landing"]').map(w => w.text().replace(/\s+/g, ' ').trim())
    // Третья линия есть у ВСЕХ строк страницы (иначе высоты разъедутся), у строки без данных — пустая.
    expect(lines).toEqual(['→ Записано в ООО Ромашка', 'Плательщик не опознан', ''])
    // Стрелка скрыта от скринридера, вслух звучит «Записано в».
    expect(wrapper.find('[data-testid="operation-landing"] [aria-hidden="true"]').text()).toBe('→')
  })

  it('заглушки несут третью линию, когда её несут строки — высота страницы не прыгает', async () => {
    const shown = [{ ...op({ docId: 'a' }), crm: { kind: 'unmatched' as const } }]
    const withLanding = await mountSuspended(OperationList, { props: { items: shown, reserveRows: 3 } })
    const plain = await mountSuspended(OperationList, { props: { items: [op({ docId: 'a' })], reserveRows: 3 } })
    const linesPerFiller = (w: typeof plain) => w.findAll('[aria-hidden="true"].flex').map(f => f.findAll('p').length)
    expect(linesPerFiller(withLanding)).toEqual([4, 4])
    expect(linesPerFiller(plain)).toEqual([3, 3])
  })

  it('groups operations by day (a header per distinct date)', async () => {
    const items = [
      op({ docId: 'a', acceptDate: '2026-06-27T09:00:00.000Z' }),
      op({ docId: 'b', acceptDate: '2026-06-26T09:00:00.000Z' })
    ]
    const wrapper = await mountSuspended(OperationList, { props: { items } })
    const text = wrapper.text()
    expect(text).toContain('27 июня')
    expect(text).toContain('26 июня')
  })
})

describe('OperationList — отзыв о КОНКРЕТНОМ платеже (#499)', () => {
  it('виджет появляется в раскрытой строке и несёт поля именно этого платежа', async () => {
    const item = op({
      docId: 'c9', direction: 'credit', amount: 777.5, currency: 'BYN',
      purpose: 'Оплата по счёту СЧ-42',
      counterparty: { name: 'ООО Ромашка', unp: '191234567', account: 'BY00BANK0001' }
    })
    const wrapper = await mountSuspended(OperationList, { props: { items: [item] } })
    // Строка свёрнута: виджета ещё нет — сто виджетов в списке это сто раз «не нажимайте меня».
    expect(wrapper.find('[data-testid="feedback-widget"]').exists()).toBe(false)

    await wrapper.find('button').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="feedback-widget"]').exists()).toBe(true)

    await wrapper.find('[data-testid="feedback-up"]').trigger('click')
    await flushPromises()
    const [, , context] = feedback.submit.mock.calls[0] as unknown as [string, string | undefined, Record<string, unknown>]
    expect(context.place).toBe('операция')
    expect(context.operation).toMatchObject({
      direction: 'credit',
      amount: 777.5,
      currency: 'BYN',
      purpose: 'Оплата по счёту СЧ-42',
      counterparty: 'ООО Ромашка',
      counterpartyAccount: 'BY00BANK0001',
      counterpartyUnp: '191234567'
    })
    // `kind` — про то, на чём запуталась ПРОГРАММА; в отзыве человека его быть не должно.
    expect(context.operation).not.toHaveProperty('kind')
  })
})

// ── Контрагент без имени (#700) ─────────────────────────────────────────────────────────────────
// ⚠ Имя контрагента есть НЕ во всех форматах выписки: у звёздочного (Паритетбанк) его нет вовсе.
// Без фолбэка главная (жирная) строка была бы пустой у КАЖДОГО платежа такой выписки — и в
// предпросмотре `/import`, и в «Последних операциях» на `/app`, — то есть экран читался бы как
// «приложение не дотянуло данные», а не как «банк имени не прислал».
describe('OperationList: контрагент без имени', () => {
  const noName: StatementItem = {
    account: 'BY10DEMO30120000000000933001',
    docId: '2026-08-04|4504691',
    direction: 'debit',
    amount: 18.28,
    currency: 'BYN',
    purpose: 'Комиссионное вознаграждение',
    acceptDate: '2026-08-04',
    counterparty: { name: '', unp: '190000001', account: 'BY80DEMO81010000000000933008' }
  }

  it('называет контрагента его счётом — по нему приложение и ищет компанию', async () => {
    const w = await mountSuspended(OperationList, { props: { items: [noName] } })
    expect(w.text()).toContain('BY80DEMO81010000000000933008')
    expect(w.text()).not.toContain('Контрагент не указан')
  })

  it('без имени и без счёта говорит прямо, а не показывает пустую строку', async () => {
    const bare = { ...noName, counterparty: { ...noName.counterparty, account: '' } }
    const w = await mountSuspended(OperationList, { props: { items: [bare] } })
    expect(w.text()).toContain('Контрагент не указан')
  })

  it('имя, если оно есть, по-прежнему главнее счёта', async () => {
    const named = { ...noName, counterparty: { ...noName.counterparty, name: 'ООО «Ромашка»' } }
    const w = await mountSuspended(OperationList, { props: { items: [named] } })
    expect(w.text()).toContain('ООО «Ромашка»')
    expect(w.text()).not.toContain('BY80DEMO81010000000000933008')
  })
})
