import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { nextTick, reactive } from 'vue'
import BankConnectCard from '~/components/BankConnectCard.vue'
import BankConnectWizardSteps from '~/components/BankConnectWizardSteps.vue'
import BankConnectWizard from '~/components/BankConnectWizard.vue'
import AccountMatrix from '~/components/AccountMatrix.vue'
import { useBankInvite } from '~/composables/useBankInvite'

// Admin gate + render + connect interaction for the bank connect card (A7c). Drive it through a
// mocked useB24 (real SDK can't load in tests) and a mocked useFrameAuth (so `enabled` reflects
// in-portal). The gate is default-CLOSED — the card is withheld until the onMounted admin-check.
const mockState = { isInit: true, isAdmin: true }

// ⚠ `?preview=1` подставляет синтетическую сверку (`PREVIEW_BANK_MATRIX`). Компонент читает флаг из
// РОУТЕРА, а не из `window.location` (#555), поэтому мокаем именно роут. По умолчанию — пусто, то
// есть все прежние тесты идут прежним путём.
// ⚠ РЕАКТИВНЫЙ: гонка проверяется переключением флага ПОСЛЕ монтирования, а на голом объекте
// `computed` не пересчитался бы — тест «проверял» бы кэш и был бы зелёным при любом поведении.
const routeQuery = reactive<{ preview?: string }>({})
vi.mock('vue-router', async orig => ({
  ...(await orig<Record<string, unknown>>()),
  useRoute: () => ({ query: routeQuery })
}))

// Спаи кнопки «Открыть чат». СТАБИЛЬНЫЕ (объявлены здесь, а не внутри фабрики): `useB24()` зовётся
// на каждый вызов, и спай, созданный внутри, был бы новым при каждом обращении — тест ничего не
// увидел бы и остался бы зелёным.
const openMessengerSpy = vi.fn(async () => true)
const openPathSpy = vi.fn(async () => ({}))

vi.mock('~/composables/useB24', async () => {
  const { makeMockB24 } = await import('./helpers/mockB24')
  return {
    useB24: () => makeMockB24({
      isInit: () => mockState.isInit,
      isAdmin: mockState.isAdmin,
      openMessenger: openMessengerSpy,
      openPath: openPathSpy
    })
  }
})

// In-portal ⇒ a frame token exists (enabled=true, no preview note); standalone ⇒ null.
vi.mock('~/composables/useFrameAuth', () => ({
  frameAuth: () => (mockState.isInit ? { token: 'T', domain: 'd.bitrix24.by' } : null),
  frameAuthHeaders: () => ({ 'authorization': 'Bearer T', 'x-b24-domain': 'd.bitrix24.by' }),
  frameFetchError: (_e: unknown, f: string) => f
}))

// The card now also loads the connected-accounts list on mount (#404), so the $fetch mock must
// route BY URL rather than by call order — an order-based mock would hand the accounts request the
// connect response (and vice versa) depending on which fired first.
// Сверка счетов (#494) грузится тем же монтированием и ходит В БАНК, поэтому у неё свой ответ:
// иначе composable молча получал бы connect-ответ и тест был бы зелёным при любом поведении.
const matrixReply = { value: { rows: [] as unknown[], providers: [] as unknown[] } }
/**
 * Реализация мока ПО УМОЛЧАНИЮ, вынесенная в именованную функцию.
 *
 * ⚠ Несколько тестов ниже зовут `fetchMock.mockImplementation(...)` — а он подменяет реализацию
 * НАСОВСЕМ, не только на свой тест. Дальше происходило ровно то, о чём предупреждает комментарий
 * у самого мока: вызовы записывались, а отвечал на них чужой сценарий. Возвращать умолчание в
 * `beforeEach` можно только тогда, когда оно вообще существует отдельно от `vi.fn(...)`.
 */
const defaultFetchImpl = (url: string, _opts?: Record<string, unknown>) => {
  if (url === '/api/bank/accounts') return Promise.resolve({ accounts: [] })
  if (url === '/api/bank/matrix') return Promise.resolve(matrixReply.value)
  if (url === '/api/setup-status') return Promise.resolve({ alfaClientId: 'CID-FOR-CABINET' })
  // Запомненный адресат: кнопка «Открыть чат» открывает переписку ИМЕННО с ним, поэтому без него
  // проверять в ней нечего.
  if (url === '/api/bank/contact') return Promise.resolve({ contact: { userId: '12', name: 'Бухгалтер' } })
  // ⚠ Маршрутов самостоятельного подключения больше нет (решение владельца 2026-09-17), поэтому
  // умолчание пустое: любой неучтённый адрес — это запрос, которого карточка делать не должна.
  return Promise.resolve({})
}
const fetchMock = vi.fn(defaultFetchImpl)
vi.stubGlobal('$fetch', fetchMock)

// ⚠ ФАЙЛОВЫЙ, а не точечный. Часть тестов зовёт `vi.unstubAllGlobals()` (им нужен свой `window.open`),
// и вместе с ним отваливается стаб `$fetch`. Дальше происходило худшее, что может сделать тест: он
// оставался ЗЕЛЁНЫМ, но проверял не то. Компонент ловил любую ошибку и рисовал ОБЩЕЕ «Не удалось
// начать подключение», assert на наличие ошибки срабатывал — а серверного текста, ради которого
// тест написан, никто не читал, и запроса вообще не было. Чинить это после каждого
// `unstubAllGlobals()` по месту значит ждать, пока кто-нибудь допишет тест и забудет.
beforeEach(() => {
  vi.stubGlobal('$fetch', fetchMock)
})

afterEach(() => {
  delete routeQuery.preview
  fetchMock.mockClear()
  openMessengerSpy.mockClear()
  openPathSpy.mockClear()
  matrixReply.value = { rows: [], providers: [] }
  mockState.isInit = true
  mockState.isAdmin = true
})

async function mountSteps() {
  return mountSuspended(BankConnectWizardSteps, { props: { enabled: true, invite: useBankInvite() } })
}

async function mountReady() {
  const wrapper = await mountSuspended(BankConnectCard)
  await flushPromises()
  await nextTick()
  return wrapper
}

describe('BankConnectCard admin gate', () => {
  it('in portal + NOT admin → warning, card hidden', async () => {
    mockState.isInit = true
    mockState.isAdmin = false
    const wrapper = await mountReady()
    expect(wrapper.find('[data-testid="admin-gate"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="bank-connect"]').exists()).toBe(false)
  })

  it('in portal + admin → card with button, no account field, no warning, no preview note', async () => {
    mockState.isInit = true
    mockState.isAdmin = true
    const wrapper = await mountReady()
    expect(wrapper.find('[data-testid="admin-gate"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="bank-connect"]').exists()).toBe(true)
    // ⚠ The account-number field is GONE, asserted explicitly. It misled: the admin typed an
    // IBAN and the bank's page never asked about an account, so the field looked like it steered
    // the bank's consent when it only ever labelled our row. The account is chosen after
    // returning, from the connected list.
    expect(wrapper.find('[data-testid="account-input"]').exists()).toBe(false)
    // ⚠ ЕДИНСТВЕННЫЙ ПУТЬ — передать подключение владельцу счёта (решение владельца 2026-09-17).
    expect(wrapper.find('[data-testid="hand-over-button"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="open-chat"]').exists()).toBe(true)
    // ⚠ И ОТРИЦАНИЕ по всем трём снятым элементам сразу: кнопка подключения у обоих банков и поле
    // ключа API. Проверять только один из них значило бы разрешить вернуть остальные — а вернуть
    // их «для удобства администратора» и есть самое естественное движение следующего автора.
    for (const gone of ['connect-key-button', 'connect-button', 'api-key-input', 'authorize-link']) {
      expect(wrapper.find(`[data-testid="${gone}"]`).exists(), gone).toBe(false)
    }
    // In a real portal frame there IS a token → no "preview only" note.
    expect(wrapper.find('[data-testid="preview-note"]').exists()).toBe(false)
  })

  it('outside the portal (standalone) → card shown as preview (no token → preview note)', async () => {
    mockState.isInit = false
    mockState.isAdmin = false
    const wrapper = await mountReady()
    expect(wrapper.find('[data-testid="admin-gate"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="bank-connect"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="preview-note"]').exists()).toBe(true)
    // ⚠ Пометка ВИДИМАЯ (#809): у «Опросить сейчас» в шапке своя пометка только для скринридера,
    // и видимой на весь раздел остаётся эта — без класса `sr-only`.
    expect(wrapper.find('[data-testid="preview-note"]').classes()).not.toContain('sr-only')
  })
})

describe('«Открыть чат»', () => {
  it('зовёт штатный метод SDK, а не портальный путь слайдером', async () => {
    const wrapper = await mountReady()
    await wrapper.find('[data-testid="open-chat"]').trigger('click')
    await flushPromises()
    expect(openMessengerSpy).toHaveBeenCalledTimes(1)
    // ⚠ ОТРИЦАНИЕ — несущая половина теста. Раньше кнопка открывала портальный ПУТЬ `/online/`
    // слайдером, то есть самоделку вместо готового метода (замечание владельца 2026-09-17), и без
    // этой строки возврат к ней прошёл бы зелёным: положительная проверка ловит только «что-то
    // позвали», а адрес мессенджера — деталь портала, менять которую он вправе без предупреждения.
    expect(openPathSpy).not.toHaveBeenCalled()
  })

  // ⚠ ГЛАВНАЯ проверка этого блока (замер владельца 2026-09-17): первая редакция звала метод БЕЗ
  // аргумента, а без него портал открывает СПИСОК чатов — то есть кнопка делала ровно то, от чего
  // должна была избавить. Поэтому проверяется не «позвали», а ЧТО передали.
  it('передаёт адресата, а не открывает список чатов', async () => {
    const wrapper = await mountReady()
    await wrapper.find('[data-testid="open-chat"]').trigger('click')
    await flushPromises()
    expect(openMessengerSpy).toHaveBeenCalledWith(12)
    expect(openMessengerSpy).not.toHaveBeenCalledWith(undefined)
  })

  // Никому не отправляли ⇒ открывать нечего: кнопка гаснет, а не ведёт в пустоту.
  it('без запомненного адресата кнопка недоступна', async () => {
    fetchMock.mockImplementation((url: string) => (
      url === '/api/bank/contact' ? Promise.resolve({ contact: null }) : defaultFetchImpl(url)
    ))
    const wrapper = await mountReady()
    expect(wrapper.find('[data-testid="open-chat"]').attributes('disabled')).toBeDefined()
    fetchMock.mockImplementation(defaultFetchImpl)
  })

  it('портал не принял команду ⇒ говорим об этом, а не молчим', async () => {
    openMessengerSpy.mockResolvedValueOnce(false)
    const wrapper = await mountReady()
    expect(wrapper.find('[data-testid="open-chat-failed"]').exists()).toBe(false)
    await wrapper.find('[data-testid="open-chat"]').trigger('click')
    await flushPromises()
    // Молчащая кнопка неотличима от сломанной — ровно та жалоба, что уже была на «Скопировать».
    expect(wrapper.find('[data-testid="open-chat-failed"]').exists()).toBe(true)
  })
})

describe('выбор банка (пикер остался — он выбирает, ЧЬЮ инструкцию отправить; живёт в мастере, #797)', () => {
  it('предлагает оба банка', async () => {
    const w = await mountSteps()
    const picker = w.find('[data-testid="provider-picker"]')
    expect(picker.exists()).toBe(true)
    expect(picker.text()).toContain('Альфа')
    expect(picker.text()).toContain('Приор')
  })
})

const NO_SELF_CONNECT = ['connect-key-button', 'connect-button', 'api-key-input', 'authorize-link', 'account-input']
const sendOk = (url: string, opts?: Record<string, unknown>) => (
  url === '/api/bank/send-link' ? Promise.resolve({ sent: true }) : defaultFetchImpl(url, opts)
)
type W = Awaited<ReturnType<typeof mountSuspended>>
const curStep = (w: W) => w.find('[data-testid="wizard-steps"] [aria-current="step"]').text()
async function walkToSent(w: W) {
  await w.find('[data-testid="wizard-next"]').trigger('click')
  await w.find('[data-testid="wizard-pick"]').trigger('click')
  await flushPromises()
  await w.find('[data-testid="wizard-send"]').trigger('click')
  await flushPromises()
}
const wizardOf = (w: W) => w.findComponent(BankConnectWizard)

describe('раздел банка: главное действие и мастер (#797)', () => {
  it('ОДНО главное действие — «Добавить подключение»: открывает мастер и ничего не отправляет само', async () => {
    const w = await mountReady()
    const btn = w.find('[data-testid="hand-over-button"]')
    expect(btn.text()).toContain('Добавить подключение')
    expect(wizardOf(w).props('open')).toBe(false)
    await btn.trigger('click')
    await flushPromises()
    expect(wizardOf(w).props('open')).toBe(true)
    expect(fetchMock.mock.calls.some(c => c[0] === '/api/bank/send-link')).toBe(false)
  })

  it('шаги по порядку, отправка через send-link, отрицание самоподключения на КАЖДОМ шаге', async () => {
    fetchMock.mockImplementation(sendOk)
    const w = await mountSteps()
    const noSelf = () => NO_SELF_CONNECT.forEach(id => expect(w.find(`[data-testid="${id}"]`).exists(), id).toBe(false))
    expect(curStep(w)).toContain('Банк')
    noSelf()
    await w.find('[data-testid="wizard-next"]').trigger('click')
    expect(curStep(w)).toContain('Владелец счёта')
    noSelf()
    expect(w.find('[data-testid="wizard-send"]').attributes('disabled')).toBeDefined()
    await w.find('[data-testid="wizard-pick"]').trigger('click')
    await flushPromises()
    expect(w.find('[data-testid="wizard-user"]').text()).toContain('Ирина')
    const preview = w.find('[data-testid="wizard-preview"]').text()
    expect(preview).toContain('Ирина')
    expect(preview).toContain('сутки')
    expect(preview).not.toContain('снимк')
    await w.find('[data-testid="wizard-send"]').trigger('click')
    await flushPromises()
    const call = fetchMock.mock.calls.find(c => c[0] === '/api/bank/send-link')
    expect(call?.[1]).toMatchObject({ method: 'POST', body: { provider: 'alfa-by', userId: '7' } })
    expect(curStep(w)).toContain('Готово')
    noSelf()
    expect(w.find('[data-testid="wizard-heading"]').text()).toContain('Инструкция отправлена')
    expect(w.find('[data-testid="wizard-live"]').text()).toContain('инструкция отправлена')
    // Честная граница «Открыть чат» — на экране.
    expect(w.find('[data-testid="hand-over-sent"]').text()).toContain('вашу переписку')
    expect(w.find('[data-testid="hand-over-sent"]').text()).toContain('выбрать в нём счёт')
    expect(w.emitted('sent')?.[0]).toEqual([{ user: { id: '7', name: 'Ирина Ковалёва' }, provider: 'alfa-by' }])
    await w.find('[data-testid="wizard-open-chat"]').trigger('click')
    expect(w.emitted('open-chat')?.[0]).toEqual(['7'])
    await w.find('[data-testid="wizard-done"]').trigger('click')
    expect(w.emitted('close')).toBeTruthy()
    fetchMock.mockImplementation(defaultFetchImpl)
  })

  it('«Назад» возвращает к выбору банка', async () => {
    const w = await mountSteps()
    await w.find('[data-testid="wizard-next"]').trigger('click')
    await w.find('[data-testid="wizard-back"]').trigger('click')
    expect(curStep(w)).toContain('Банк')
  })

  it('отказ сервера оставляет на шаге владельца и называет причину', async () => {
    fetchMock.mockImplementation((url: string, opts?: Record<string, unknown>) => (
      url === '/api/bank/send-link' ? Promise.resolve({ sent: false, error: 'нет client_id' }) : defaultFetchImpl(url, opts)
    ))
    const w = await mountSteps()
    await walkToSent(w)
    expect(curStep(w)).toContain('Владелец')
    expect(w.find('[data-testid="hand-over-error"]').text()).toContain('нет client_id')
    fetchMock.mockImplementation(defaultFetchImpl)
  })

  it('прошлая ошибка не встречает на чистом шаге', async () => {
    const invite = useBankInvite()
    invite.error.value = 'старый отказ'
    const w = await mountSuspended(BankConnectWizardSteps, { props: { enabled: true, invite } })
    await w.find('[data-testid="wizard-next"]').trigger('click')
    expect(w.find('[data-testid="hand-over-error"]').exists()).toBe(false)
  })

  it('повторное открытие начинает с первого шага и с банка по умолчанию', async () => {
    const w = await mountSuspended(BankConnectWizard, { props: { enabled: true, invite: useBankInvite(), open: true } })
    await flushPromises()
    const s1 = (w.vm as unknown as { session: number }).session
    await w.setProps({ open: false })
    await w.setProps({ open: true })
    await flushPromises()
    // Ключ шагов — счётчик открытий: шаги монтируются заново, то есть с чистого состояния.
    expect((w.vm as unknown as { session: number }).session).toBe(s1 + 1)
  })

  it('«Переподключить» открывает мастер с банком этой строки', async () => {
    const w = await mountReady()
    w.findComponent({ name: 'ConnectedBankAccounts' }).vm.$emit('reconnect', 'prior-by')
    await flushPromises()
    expect(wizardOf(w).props('open')).toBe(true)
    expect(wizardOf(w).props('initialProvider')).toBe('prior-by')
    const steps = await mountSuspended(BankConnectWizardSteps, { props: { enabled: true, invite: useBankInvite(), initialProvider: 'prior-by' } })
    await steps.find('[data-testid="wizard-next"]').trigger('click')
    expect(steps.text()).toContain('Приорбанк')
  })

  it('«Открыть чат» из мастера открывает переписку с отправленным адресатом', async () => {
    const w = await mountReady()
    wizardOf(w).vm.$emit('open-chat', '7')
    await flushPromises()
    expect(openMessengerSpy).toHaveBeenCalledWith(7)
  })

  it('«Ещё раз» — только когда банк известен, и шлёт ИМЕННО его', async () => {
    fetchMock.mockImplementation(sendOk)
    const w = await mountReady()
    // Адресат с сервера есть, а банк — нет: угадывать нельзя, кнопки нет.
    expect(w.find('[data-testid="hand-over-again"]').exists()).toBe(false)
    wizardOf(w).vm.$emit('sent', { user: { id: '12', name: 'Бухгалтер' }, provider: 'prior-by' })
    await flushPromises()
    fetchMock.mockClear()
    await w.find('[data-testid="hand-over-again"]').trigger('click')
    await flushPromises()
    const call = fetchMock.mock.calls.find(c => c[0] === '/api/bank/send-link')
    expect(call?.[1]).toMatchObject({ body: { provider: 'prior-by', userId: '12' } })
    expect(w.find('[data-testid="hand-over-again-sent"]').exists()).toBe(true)
    fetchMock.mockImplementation(defaultFetchImpl)
  })

  it('исход мастера на карточке не показывается', async () => {
    fetchMock.mockImplementation(sendOk)
    const w = await mountReady()
    const invite = wizardOf(w).props('invite') as ReturnType<typeof useBankInvite>
    await invite.send('alfa-by', { id: '7', name: 'Ирина' })
    await flushPromises()
    expect(w.find('[data-testid="hand-over-again-sent"]').exists()).toBe(false)
    fetchMock.mockImplementation(defaultFetchImpl)
  })

  it('окно на компьютере, шторка снизу на телефоне', async () => {
    const orig = window.matchMedia
    for (const [narrow, expected, other] of [[false, 'wizard-modal', 'wizard-drawer'], [true, 'wizard-drawer', 'wizard-modal']] as const) {
      // Мок отвечает ПО ЗАПРОСУ: узкий экран совпадает только с запросом «max-width».
      window.matchMedia = ((q: string) => ({ matches: narrow && q.includes('max-width'), media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
      const w = await mountSuspended(BankConnectWizard, { props: { enabled: true, invite: useBankInvite() } })
      await nextTick()
      expect(w.findComponent({ name: narrow ? 'B24Drawer' : 'B24Modal' }).exists(), expected).toBe(true)
      expect(w.findComponent({ name: narrow ? 'B24Modal' : 'B24Drawer' }).exists(), other).toBe(false)
      w.unmount()
    }
    window.matchMedia = orig
  })
})

describe('BankConnectCard — сверка счетов внутри карточки (#494)', () => {
  it('карточка сама запрашивает сверку при открытии', async () => {
    await mountReady()
    expect(fetchMock.mock.calls.filter(c => c[0] === '/api/bank/matrix')).toHaveLength(1)
  })

  it('блок сверки отрисован, и проблемная строка видна с обеими сторонами', async () => {
    matrixReply.value = {
      rows: [{
        state: 'looks-same',
        crm: { companyId: '7', number: 'BY11 ALFA 0001' },
        bank: { number: 'BY11ALFA0001', provider: 'alfa-by' },
        connected: true
      }],
      providers: [{ provider: 'alfa-by', count: 1, error: null }]
    }
    const w = await mountReady()
    expect(w.find('[data-testid="account-matrix"]').exists()).toBe(true)
    expect(w.find('[data-testid="matrix-row-looks-same"]').exists()).toBe(true)
    expect(w.text()).toContain('BY11 ALFA 0001')
  })

  it('отказ банка доезжает до экрана отдельной тревогой', async () => {
    matrixReply.value = {
      rows: [],
      providers: [{ provider: 'alfa-by', count: 0, error: 'банк не ответил (503)' }]
    }
    const w = await mountReady()
    expect(w.find('[data-testid="matrix-provider-error-alfa-by"]').exists()).toBe(true)
  })

  it('сбой запроса сверки не роняет карточку — она остаётся на экране', async () => {
    fetchMock.mockImplementationOnce((url: string) => {
      if (url === '/api/bank/matrix') return Promise.reject(new Error('boom'))
      return Promise.resolve({ accounts: [] })
    })
    const w = await mountReady()
    expect(w.find('[data-testid="bank-connect"]').exists()).toBe(true)
  })
})

describe('BankConnectCard: синтетическая сверка под ?preview=1', () => {
  // ⚠ Вне портала матрица ВСЕГДА пуста (нет фрейм-токена), поэтому блок сверки не попадал ни в один
  // визуальный эталон. Фикстура закрывает эту дыру — и сама остаётся непроверенной, если её не
  // прикрыть здесь: находка ревью (у соседнего `ConnectedBankAccounts` теста тоже нет).

  it('фикстура рисуется, а сеть за ней не ходит', async () => {
    routeQuery.preview = '1'
    const w = await mountReady()
    expect(w.text()).toContain('BY00ALFA00000000000000000009')
    expect(fetchMock.mock.calls.filter(c => c[0] === '/api/bank/matrix')).toEqual([])
  })

  it('⚠ поздний ответ сети НЕ затирает фикстуру', async () => {
    // Гонка, ради которой `reloadMatrix()` перепроверяет флаг ПОСЛЕ `await`: на гидратации
    // пререндеренной страницы адрес восстанавливается позже монтирования (#555), поэтому запрос
    // успевает уйти и вернуться уже при активном превью. Без перепроверки экран схлопывался бы в
    // пустую сверку — и молча, потому что пустая сверка это законное состояние.
    type MatrixReply = { rows: unknown[], providers: unknown[] }
    let release: (v: MatrixReply) => void = () => {}
    const pending = new Promise<MatrixReply>(r => (release = r))
    fetchMock.mockImplementation((url: string) => {
      if (url === '/api/bank/accounts') return Promise.resolve({ accounts: [] })
      if (url === '/api/bank/matrix') return pending
      return Promise.resolve({})
    })
    const w = await mountReady()
    routeQuery.preview = '1'
    release({ rows: [], providers: [] })
    await flushPromises()
    await nextTick()
    expect(w.text()).toContain('BY00ALFA00000000000000000009')
  })

  it('⚠ упавший запрос не оставляет красную ошибку рядом с фикстурой', async () => {
    // Внутри портала сверка может честно отказать (403 не-админу, 409 до конца установки). Если
    // после этого включится превью, экран заявлял бы И отказ, И его результат разом.
    type MatrixReply = { rows: unknown[], providers: unknown[] }
    let reject: (e: unknown) => void = () => {}
    const pending = new Promise<MatrixReply>((_r, rj) => (reject = rj))
    fetchMock.mockImplementation((url: string) => {
      if (url === '/api/bank/accounts') return Promise.resolve({ accounts: [] })
      if (url === '/api/bank/matrix') return pending
      return Promise.resolve({})
    })
    const w = await mountReady()
    routeQuery.preview = '1'
    reject(new Error('403'))
    await flushPromises()
    await nextTick()
    expect(w.find('[data-testid="matrix-error"]').exists()).toBe(false)
    expect(w.text()).toContain('BY00ALFA00000000000000000009')
  })
})

describe('BankConnectCard — запись реквизита (#799)', () => {
  it('событие fixed от сверки перечитывает матрицу', async () => {
    const w = await mountReady()
    const before = fetchMock.mock.calls.filter(c => c[0] === '/api/bank/matrix').length
    w.findComponent(AccountMatrix).vm.$emit('fixed')
    await flushPromises()
    expect(fetchMock.mock.calls.filter(c => c[0] === '/api/bank/matrix').length).toBe(before + 1)
  })
})
