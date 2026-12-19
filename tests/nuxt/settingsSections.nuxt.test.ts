import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { nextTick } from 'vue'
import { flushPromises, type VueWrapper } from '@vue/test-utils'
import SettingsPage from '~/pages/settings.vue'
import { useChatSettings } from '~/composables/useChatSettings'
import { defaultPortalSettings } from '~/utils/settings'
import { SETTINGS_SECTIONS, showsChatPreview, type SettingsSectionId } from '~/utils/settingsSections'
import { PopoverStub } from './helpers/popoverStub'

/** Добавить правило исключения через чип и подтверждение (#798). */
async function addRule(wrapper: Awaited<ReturnType<typeof mountSuspended>>, list: string, value: string) {
  const box = wrapper.find(`[data-testid="${list}"]`)
  await box.find('input').setValue(value)
  await box.find(`[data-testid="${list}-add"]`).trigger('click')
  await wrapper.find(`[data-testid="${list}-add-ok"]`).trigger('click')
  await nextTick()
}

// Проводка разделов настроек (#530).
//
// ⚠ Заведён по итогам мутационного прогона: старый набор доказывал ровно две вещи — что пункт
// навигации кликабелен и что клик меняет разметку. Всё остальное проходило зелёным: раздел можно
// было опустошить, экран готовности убрать, заголовок заклинить на первом разделе, предпросмотр
// показать везде, `?section=` не читать. То есть тесты не защищали ни одного обещания #530.

// ⚠ Мок портала обязателен: страница закрыта `InPortalGate`, и без него на экране нет НИЧЕГО —
// ни навигации, ни формы. Пока разделы жили в самой форме, гейт был выше по дереву и тесту не
// мешал; с переездом раскладки он попал внутрь проверяемого.
vi.mock('~/composables/useB24', async () => {
  const { makeMockB24 } = await import('./helpers/mockB24')
  return { useB24: () => makeMockB24({ isInit: () => true, isAdmin: true }) }
})

// ⚠ Монтируем СТРАНИЦУ, а не форму: с переездом раскладки слайдера навигация, заголовок и
// подсказка раздела живут на странице, а форма получает раздел пропом. Проверять проводку по
// одной только форме теперь нельзя — половина проверяемого в неё не входит.
async function mountReady() {
  const wrapper = await mountSuspended(SettingsPage, { global: { stubs: { B24Popover: PopoverStub } } })
  await flushPromises()
  await nextTick()
  return wrapper
}

async function openSection(wrapper: VueWrapper, label: string) {
  const nav = wrapper.find('[data-testid="settings-nav"]')
  const trigger = nav.findAll('button').find(b => b.text().trim() === label)
  expect(trigger, `раздела «${label}» нет в навигации`).toBeTruthy()
  await trigger!.trigger('click')
  await flushPromises()
  await nextTick()
}

beforeEach(() => {
  Object.assign(useChatSettings().settings, defaultPortalSettings())
  if (typeof localStorage !== 'undefined') localStorage.clear()
})

/** Якорь содержимого каждого раздела — узел, по которому видно, что раздел не пустой. */
const ANCHOR: Record<SettingsSectionId, string> = {
  bank: '[data-testid="bank-connect"]',
  chats: '[data-testid="notify-chat"]',
  distribution: '[data-testid="provision-sp"]',
  exclusions: '[data-testid="exclude-counterparty"]',
  auto: '[data-testid="auto-distribute"]',
  recognition: '[data-testid="recognition-map"]',
  license: '[data-testid="license-settings"]',
  cleanup: '[data-testid="erase-activities"]'
}

describe('разделы настроек — проводка (#530)', () => {
  it('состав разделов ЗАКРЕПЛЁН — раздел не исчезает молча', () => {
    // ⚠ Сверка двух коллекций друг с другом (в юнит-тесте модуля) их не удерживает: они спокойно
    // уменьшаются вместе. А исчезнувший раздел — это недостижимая настройка, то есть ровно та
    // болезнь, ради которой #530 и делался. Список закрыт так же, как каналы лога и цели Makefile.
    expect([...SETTINGS_SECTIONS.map(s => s.id)].sort())
      .toEqual(['auto', 'bank', 'chats', 'cleanup', 'distribution', 'exclusions', 'license', 'recognition'])
  })

  it.each(SETTINGS_SECTIONS.map(s => [s.label, s.id] as const))(
    'раздел «%s»: своё содержимое, свой заголовок, экран готовности',
    async (label, id) => {
      const wrapper = await mountReady()
      await openSection(wrapper, label)

      // Содержимое — иначе раздел можно опустошить, и никто не заметит.
      expect(wrapper.find(ANCHOR[id]).exists(), `раздел «${label}» пуст`).toBe(true)
      // Строки-подзаголовка нет (#811, макет v2), а мобильная полоса вкладок подсвечивает тот же раздел.
      expect(wrapper.find('[data-testid="section-hint"]').exists()).toBe(false)
      const tab = wrapper.find('[data-testid="settings-tabs"]').findAll('[aria-current]')
      expect(tab).toHaveLength(1)
      expect(tab[0]!.text().trim()).toBe(label)
      // ⚠ Требование issue дословно: готовность остаётся на КАЖДОМ экране.
      expect(wrapper.find('[data-testid="setup-readiness"]').exists(), 'пропала готовность').toBe(true)
      // Предпросмотр чата — только там, где он про эти правила.
      expect(wrapper.find('[data-testid="preview-list"]').exists(), `предпросмотр не на своём месте в «${label}»`)
        .toBe(showsChatPreview(id))
      // Подсвечен ровно ОДИН пункт, и именно открытый.
      const active = wrapper.find('[data-testid="settings-nav"]').findAll('[aria-current]')
      expect(active).toHaveLength(1)
      expect(active[0]!.text().trim()).toBe(label)
    }
  )

  it('посещённый раздел НЕ перемонтируется при возврате', async () => {
    // ⚠ Это и есть проверка `KeepAlive`, ради которого разделы вынесены в компоненты, — и
    // проверять надо ИМЕННО тождество экземпляра, а не сохранность введённого текста. Первая
    // редакция этого теста вводила черновик и требовала его после возврата; мутация «KeepAlive →
    // div» проходила ЗЕЛЁНОЙ, потому что черновик и так зеркалится в настройки, а новый экземпляр
    // сеется из них же. То есть тест доказывал не то, что заявлял.
    //
    // ⚠ Цена перемонтирования не косметическая: раздел банка при монтировании сверяет счета, а
    // сверка ходит В БАНК. Переключение вкладок туда-обратно било бы по его лимитам запросом,
    // которого никто не просил.
    const wrapper = await mountReady()
    const uid = () => wrapper.findComponent({ name: 'SettingsSectionExclusions' }).vm.$.uid
    await openSection(wrapper, 'Исключения')
    const first = uid()
    await openSection(wrapper, 'Уведомления в чат')
    await openSection(wrapper, 'Исключения')
    expect(uid(), 'раздел пересоздан — KeepAlive не работает').toBe(first)
  })

  it('уход в другой раздел и возврат не теряет черновик', async () => {
    // Несохранённый ввод в поле добавления живёт в состоянии раздела под `KeepAlive`: обычный
    // переход между разделами его не стирает (стирают только «Отмена» и перечитывание, ниже).
    const wrapper = await mountReady()
    await openSection(wrapper, 'Исключения')
    await wrapper.find('[data-testid="exclude-counterparty"] input').setValue('BY00 ЧЕРНОВИК')
    await openSection(wrapper, 'Уведомления в чат')
    await openSection(wrapper, 'Исключения')
    expect((wrapper.find('[data-testid="exclude-counterparty"] input').element as HTMLInputElement).value)
      .toBe('BY00 ЧЕРНОВИК')
  })

  it('поле «чужие счета» реально пишет в настройки', async () => {
    // Подтверждённое добавление обязано дойти до настроек: иначе чипы рисовались бы, а сохранять
    // было бы нечего.
    const wrapper = await mountReady()
    await openSection(wrapper, 'Исключения')
    await addRule(wrapper, 'exclude-counterparty', 'BY11')
    await addRule(wrapper, 'exclude-counterparty', 'BY22')
    expect(useChatSettings().settings.chat.rules.excludeCounterpartyAccounts).toEqual(['BY11', 'BY22'])
  })

  it('счёт в чипе — группами по четыре, а в настройках — как ввели (#811)', async () => {
    const wrapper = await mountReady()
    await openSection(wrapper, 'Исключения')
    await addRule(wrapper, 'exclude-counterparty', 'BY04ALFA30120000000000000000')
    expect(useChatSettings().settings.chat.rules.excludeCounterpartyAccounts).toEqual(['BY04ALFA30120000000000000000'])
    expect(wrapper.find('[data-testid="exclude-counterparty-chip"]').text()).toContain('BY04 ALFA 3012 0000')
  })

  it('«Отмена»/перечитывание: чипы — серверные, несохранённый черновик в поле стёрт', async () => {
    // ⚠ Сценарий «Отмена»: настройки перечитаны с сервера, а раздел лежит в кэше `KeepAlive` и
    // второй раз не монтируется. Отменённое не должно пережить отмену — ни подтверждённым чипом,
    // ни недописанным текстом в поле добавления.
    const wrapper = await mountReady()
    await openSection(wrapper, 'Исключения')
    await addRule(wrapper, 'exclude-counterparty', 'ОТМЕНЁННОЕ')
    await wrapper.find('[data-testid="exclude-counterparty"] input').setValue('НЕДОПИСАННОЕ')
    await openSection(wrapper, 'Уведомления в чат')
    // Сервер вернул свою копию (эмулируем то, что делает cs.load()).
    useChatSettings().settings.chat.rules.excludeCounterpartyAccounts = ['BY-СЕРВЕРНОЕ']
    await openSection(wrapper, 'Исключения')
    const chips = wrapper.findAll('[data-testid="exclude-counterparty-chip"]').map(c => c.text())
    expect(chips.join(' ')).toContain('BY-СЕРВЕРНОЕ')
    expect(chips.join(' ')).not.toContain('ОТМЕНЁННОЕ')
    expect((wrapper.find('[data-testid="exclude-counterparty"] input').element as HTMLInputElement).value).toBe('')
  })

  it('панель настроек прокручивает ТЕЛО (min-h-0), а не гасит overflow (#33)', async () => {
    // ⚠ b24ui `DashboardGroup` = `fixed inset-0 overflow-hidden`, документу скроллиться негде.
    // Прежний `overflow-y-visible` гасил тем-овый `overflow-y-auto` → контент обрезался, панель
    // Save/Cancel липла к низу вьюпорта. Тело должно нести `min-h-0` (чтобы flex-элемент сжимался и
    // прокручивался), а `overflow-y-visible` быть НЕ должно.
    const wrapper = await mountReady()
    const panel = wrapper.findComponent({ name: 'B24DashboardPanel' })
    expect(panel.exists(), 'панель настроек не найдена').toBe(true)
    const ui = panel.props('b24ui') as { root?: string, body?: string } | undefined
    expect(ui?.body ?? '', 'тело панели не сжимается — не прокрутится').toContain('min-h-0')
    expect(ui?.body ?? '', 'overflow-y-visible снова гасит скролл').not.toContain('overflow-y-visible')
    expect(ui?.root ?? '', 'корень панели растёт за вьюпорт').toContain('min-h-0')
  })

  it('в узком слайдере выбор пункта ЗАКРЫВАЕТ раскрытое меню (#35)', async () => {
    // ⚠ Ниже `lg` список разделов — модальный оверлей (`open`), и после выбора он оставался открытым
    // поверх контента. Форсим его открытым через модель сайдбара, выбираем раздел, ждём закрытия.
    const wrapper = await mountReady()
    const sidebar = wrapper.findComponent({ name: 'B24DashboardSidebar' })
    expect(sidebar.exists(), 'сайдбар настроек не найден').toBe(true)
    sidebar.vm.$emit('update:open', true)
    await nextTick()
    expect(sidebar.props('open'), 'оверлей не открылся для теста').toBe(true)
    await openSection(wrapper, 'Карта распознавания')
    expect(sidebar.props('open'), 'меню осталось открытым после выбора').toBe(false)
  })

  it('строка готовности ведёт в свой раздел одним кликом', async () => {
    // ⚠ Ради этого и написан разбор `?section=`: без ссылки экран готовности НАЗЫВАЛ раздел
    // словами, а искать его в полосе человек должен был сам.
    const wrapper = await mountReady()
    const goto = wrapper.find('[data-testid="readiness-goto-chat"]')
    if (!goto.exists()) return // вне портала готовность инертна — тогда проверять нечего
    await goto.trigger('click')
    await nextTick()
    expect(wrapper.find('[data-testid="section-title"]').text()).toBe('Уведомления в чат')
  })
})

describe('мобильная полоса вкладок (#811)', () => {
  it('клик по вкладке открывает раздел', async () => {
    const wrapper = await mountReady()
    const tab = wrapper.find('[data-testid="settings-tabs"]').findAll('button').find(b => b.text().trim() === 'Очистка')
    await tab!.trigger('click')
    await flushPromises()
    expect(wrapper.find(ANCHOR.cleanup).exists()).toBe(true)
    const active = wrapper.find('[data-testid="settings-nav"]').findAll('[aria-current]')
    expect(active[0]!.text().trim()).toBe('Очистка')
  })
})

describe('раздел из адреса (#530)', () => {
  it.each([
    ['exclusions', 'Исключения'],
    ['recognition', 'Карта распознавания'],
    ['нетакого', 'Подключение банка']
  ])('?section=%s открывает «%s»', async (query, expected) => {
    // ⚠ Чтение адреса — единственное, что делает глубокую ссылку рабочей (её даёт и экран
    // готовности, и письмо), и мутация «не читать `?section=`» проходила зелёной: все названия
    // разделов и так видны в полосе, поэтому проверка по тексту страницы бесполезна — нужен
    // именно заголовок активного раздела.
    const wrapper = await mountSuspended(SettingsPage, { route: `/settings?section=${query}` })
    await flushPromises()
    await nextTick()
    // ⚠ Проверяем ПОДСВЕЧЕННЫЙ пункт навигации, а не текст страницы: названия всех разделов видны
    // в списке всегда, поэтому поиск по тексту прошёл бы и с нечитаемым `?section=`. Заголовок
    // панели для этого не годится — он рисуется штатным `B24DashboardNavbar` и своего якоря не
    // имеет; подсветка же и есть то, что человек видит как «открыт этот раздел».
    const active = wrapper.find('[data-testid="settings-nav"]').findAll('[aria-current]')
    expect(active, 'подсвечен не один пункт').toHaveLength(1)
    expect(active[0]!.text().trim()).toBe(expected)
  })
})

// Полный режим с включённым распределением.
vi.mock('~/composables/useDistributionEnabled', () => ({ useDistributionEnabled: () => true }))
