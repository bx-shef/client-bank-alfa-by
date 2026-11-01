import { afterEach, describe, expect, it } from 'vitest'
import { nextTick } from 'vue'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import SectionExclusions from '~/components/settings/SectionExclusions.vue'
import { useChatSettings } from '~/composables/useChatSettings'
import { PopoverStub } from './helpers/popoverStub'

const mountSection = () => mountSuspended(SectionExclusions, { global: { stubs: { B24Popover: PopoverStub } } })

// Раздел «Исключения»: списки, любой из которых пропускает операцию ЦЕЛИКОМ.
//
// ⚠ Списка НАШИХ счетов здесь нет, и тест держит именно его ОТСУТСТВИЕ. Он дублировал «Паузу»
// подключения, причём хуже неё: гейт исключений стоит в `crm-sync`, то есть уже ПОСЛЕ похода в
// банк, а пауза останавливает опрос до него и не тратит лимит запросов. Последним оправданием
// оставалась файловая загрузка — отпало: файл выписки выгружается ПО ОДНОМУ счёту (шапка несёт
// один `^Acc=…^`), и тот, кто его грузит, сам выбирает, по какому. Вернуть поле «для симметрии
// с контрагентами» — первое, что придёт в голову следующему, поэтому запрет явный.
describe('SectionExclusions', () => {
  it('поля НАШИХ счетов нет — для своих счетов есть «Пауза» подключения', async () => {
    const wrapper = await mountSection()
    expect(wrapper.find('[data-testid="exclude-accounts"]').exists()).toBe(false)
    expect(wrapper.text(), 'вернулась подпись снятого поля').not.toContain('Свои счета')
  })

  it('остаются два списка: чужие счета и текст назначения', async () => {
    const wrapper = await mountSection()
    expect(wrapper.find('[data-testid="exclude-counterparty"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="exclude-patterns"]').exists()).toBe(true)
  })

  it('подпись чужих счетов называет сторону и примеры, а не безликое «по счетам»', async () => {
    // ⚠ Владелец, глядя на прежние подписи, спросил «зачем их два» — они отличались одним словом в
    // конце длинной строки, а плейсхолдер у обоих был «BY00...». Теперь сторона названа первой.
    const wrapper = await mountSection()
    const text = wrapper.text()
    expect(text).toContain('Чужие счета')
    expect(text, 'вернулась безликая подпись').not.toContain('Не загружать по счетам')
    const cp = wrapper.find('[data-testid="exclude-counterparty"] input').attributes('placeholder') ?? ''
    expect(cp).toMatch(/налогов|банк|эквайринг/i)
  })
})

// Чипы с подтверждением (#798): правило меняет, что попадёт в CRM, поэтому и удаление, и добавление
// спрашивают. Отмена обязана оставить всё как было — это и есть смысл подтверждения.
describe('SectionExclusions: подтверждения (#798)', () => {
  const rules = () => useChatSettings().settings.chat.rules
  afterEach(() => {
    rules().excludeCounterpartyAccounts = []
    rules().excludePurposePatterns = []
  })

  it('удаление: «Отмена» оставляет правило, «Убрать» удаляет', async () => {
    rules().excludeCounterpartyAccounts = ['BY12BELB0451', 'BY44BPSB0788']
    const w = await mountSection()
    await nextTick()
    expect(w.findAll('[data-testid="exclude-counterparty-chip"]')).toHaveLength(2)
    // Клик по ✕ открывает подтверждение.
    await w.findAll('[data-testid="exclude-counterparty-remove"]')[0]!.trigger('click')
    await nextTick()
    const confirm = w.find('[data-testid="exclude-counterparty-remove-confirm"]')
    expect(confirm.text()).toContain('Убрать из исключений?')
    expect(confirm.text()).toContain('со следующего опроса')
    await w.find('[data-testid="exclude-counterparty-remove-cancel"]').trigger('click')
    expect(rules().excludeCounterpartyAccounts).toEqual(['BY12BELB0451', 'BY44BPSB0788'])
    expect(w.find('[data-testid="exclude-counterparty-remove-confirm"]').exists()).toBe(false)
    w.findAllComponents(PopoverStub)[0]!.vm.$emit('update:open', true)
    await nextTick()
    await w.find('[data-testid="exclude-counterparty-remove-ok"]').trigger('click')
    expect(rules().excludeCounterpartyAccounts).toEqual(['BY44BPSB0788'])
  })

  it('добавление: «Отмена» не добавляет, «Добавить» — добавляет без дублей, формат прежний', async () => {
    rules().excludePurposePatterns = ['подотчёт']
    const w = await mountSection()
    const list = w.find('[data-testid="exclude-patterns"]')
    await list.find('input').setValue('  заработная плата ')
    await list.find('[data-testid="exclude-patterns-add"]').trigger('click')
    const confirm = w.find('[data-testid="exclude-patterns-add-confirm"]')
    expect(confirm.text()).toContain('не пойдут в CRM')
    expect(confirm.text()).toContain('Очистка')
    await w.find('[data-testid="exclude-patterns-add-cancel"]').trigger('click')
    expect(rules().excludePurposePatterns).toEqual(['подотчёт'])
    await list.find('[data-testid="exclude-patterns-add"]').trigger('click')
    await w.find('[data-testid="exclude-patterns-add-ok"]').trigger('click')
    expect(rules().excludePurposePatterns).toEqual(['подотчёт', 'заработная плата'])
  })

  it('дубль или пустое — подтверждение не открывается', async () => {
    rules().excludePurposePatterns = ['подотчёт']
    const w = await mountSection()
    const list = w.find('[data-testid="exclude-patterns"]')
    await list.find('input').setValue('подотчёт')
    await list.find('[data-testid="exclude-patterns-add"]').trigger('click')
    expect(w.find('[data-testid="exclude-patterns-add-confirm"]').exists()).toBe(false)
  })
})

describe('SectionExclusions: ввод правил (#798)', () => {
  const rules = () => useChatSettings().settings.chat.rules
  afterEach(() => {
    rules().excludeCounterpartyAccounts = []
    rules().excludePurposePatterns = []
  })

  it('Enter открывает подтверждение, а не добавляет сразу', async () => {
    const w = await mountSection()
    const box = w.find('[data-testid="exclude-patterns"]')
    await box.find('input').setValue('подотчёт')
    await box.find('input').trigger('keydown', { key: 'Enter' })
    expect(rules().excludePurposePatterns).toEqual([])
    await w.find('[data-testid="exclude-patterns-add-ok"]').trigger('click')
    expect(rules().excludePurposePatterns).toEqual(['подотчёт'])
  })

  it('счета через запятую становятся отдельными правилами', async () => {
    const w = await mountSection()
    const box = w.find('[data-testid="exclude-counterparty"]')
    await box.find('input').setValue('BY11, BY22; BY33')
    await box.find('[data-testid="exclude-counterparty-add"]').trigger('click')
    await w.find('[data-testid="exclude-counterparty-add-ok"]').trigger('click')
    expect(rules().excludeCounterpartyAccounts).toEqual(['BY11', 'BY22', 'BY33'])
  })

  it('смена списка СНАРУЖИ («Отмена», перечитывание) сбрасывает несохранённый черновик', async () => {
    const w = await mountSection()
    const input = () => w.find('[data-testid="exclude-counterparty"] input')
    await input().setValue('BY-ЧЕРНОВИК')
    rules().excludeCounterpartyAccounts = ['BY-СЕРВЕРНОЕ']
    await nextTick()
    await nextTick()
    expect((input().element as HTMLInputElement).value).toBe('')
  })
})

describe('SectionExclusions: настоящий B24Popover (#798)', () => {
  it('клик по ✕ открывает подтверждение в body', async () => {
    useChatSettings().settings.chat.rules.excludeCounterpartyAccounts = ['BY77']
    const w = await mountSuspended(SectionExclusions, { attachTo: document.body })
    await nextTick()
    await w.find('[data-testid="exclude-counterparty-remove"]').trigger('click')
    await new Promise(r => setTimeout(r, 0))
    await nextTick()
    expect(document.body.textContent).toContain('Убрать из исключений?')
    w.unmount()
    useChatSettings().settings.chat.rules.excludeCounterpartyAccounts = []
  })
})
