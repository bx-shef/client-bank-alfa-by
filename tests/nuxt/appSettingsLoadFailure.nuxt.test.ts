import { afterEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { reactive, ref } from 'vue'
import { defaultPortalSettings } from '~/utils/settings'

// `/app` при провале чтения настроек (#705). Прежде `loaded` поднимался и на отказе запроса, а
// настройки оставались дефолтными — настроенный портал получал вердикт «Приложение не
// настроено», и вдобавок весь рабочий экран прятался. Оба симптома описывают НАШЕ незнание, а
// не состояние портала.

const state = { loadFailed: true }

function mockSettings() {
  vi.doMock('~/composables/useChatSettings', () => ({
    useChatSettings: () => ({
      settings: reactive(defaultPortalSettings()),
      enabled: ref(true),
      loading: ref(false),
      saving: ref(false),
      savedOk: ref(false),
      loaded: ref(true),
      loadFailed: ref(state.loadFailed),
      error: ref(state.loadFailed ? 'Не удалось загрузить настройки' : ''),
      notifyOption: ref(undefined),
      errorOption: ref(undefined),
      chatFetcher: async () => ({ items: [], hasMore: false }),
      load: async () => {},
      save: async () => {}
    })
  }))
}

// В портале, рабочим экраном (не лаунчер): у фрейма есть НАШ `place`.
vi.mock('~/composables/useB24', async () => {
  const { makeMockB24 } = await import('./helpers/mockB24')
  return { useB24: () => makeMockB24({ isInit: () => true, sliderMode: true }) }
})

/** Роль и «нечего подключать» — для пустого старта (#805): админу там вердикт строкой про чат. */
function mockRole(isAdmin: boolean) {
  vi.doMock('~/composables/useIsAdmin', () => ({
    useIsAdmin: () => ({ inPortal: ref(true), isAdmin: ref(isAdmin), check: () => {} })
  }))
  vi.doMock('~/composables/useSetupStatus', () => ({
    useSetupStatus: () => ({
      status: ref({ connectedAccounts: 0, pendingAccounts: 0, pollEnabled: true, pollIntervalMin: 5, autoEraseDays: 5, lastRunMs: null }),
      inFrame: ref(true), loading: ref(false), loaded: ref(true), error: ref(''), load: async () => {}
    })
  }))
}

async function mountApp(route = '/app') {
  mockSettings()
  const AppPage = (await import('~/pages/app.vue')).default
  const wrapper = await mountSuspended(AppPage, { route })
  await flushPromises()
  return wrapper
}

afterEach(() => {
  vi.doUnmock('~/composables/useChatSettings')
  vi.doUnmock('~/composables/useIsAdmin')
  vi.doUnmock('~/composables/useSetupStatus')
  vi.resetModules()
  state.loadFailed = true
})

describe('/app: настройки прочитать не удалось (#705)', () => {
  it('говорит об отказе чтения, а не «приложение не настроено»', async () => {
    const wrapper = await mountApp()
    expect(wrapper.find('[data-testid="settings-load-failed"]').exists()).toBe(true)
    expect(wrapper.text()).not.toContain('Приложение не настроено')
    expect(wrapper.text()).not.toContain('Администратор портала завершает настройку')
    expect(wrapper.text()).not.toContain('Не выбран чат уведомлений')
  })

  it('провал чтения на пустом старте админа — строки про чат нет (#805)', async () => {
    mockRole(true)
    const wrapper = await mountApp('/app?preview=1&empty=1')
    expect(wrapper.find('[data-testid="empty-chat-warning"]').exists()).toBe(false)
  })

  it('ГАРД: рабочий экран не прячется', async () => {
    // Мутация «считать провал чтения ненастроенным порталом» вернула бы вердикт и увела бы
    // список операций со сводкой с экрана — это и есть проверяемое здесь.
    // Рабочий экран — список операций ЛИБО пустой старт (#795: без прогонов и операций список
    // заменён двумя действиями); оба живут в одной ветке, которую мутация и увела бы.
    const wrapper = await mountApp()
    expect(wrapper.text()).toMatch(/Контрагент и назначение|Операций пока нет/)
  })

  // Прочитанные настройки ненастроенного портала по-прежнему дают вердикт — по роли (#805), ниже.
  it('админ на пустом старте: вердикт — строка «Не выбран чат уведомлений», баннера нет (#805)', async () => {
    state.loadFailed = false
    mockRole(true)
    const wrapper = await mountApp('/app?preview=1&empty=1')
    expect(wrapper.find('[data-testid="empty-chat-warning"]').exists()).toBe(true)
    expect(wrapper.text()).not.toContain('Приложение не настроено')
  })

  it('не-админ: баннер «Приложение ещё настраивается», строки про чат нет', async () => {
    state.loadFailed = false
    mockRole(false)
    const wrapper = await mountApp('/app?preview=1&empty=1')
    expect(wrapper.text()).toContain('Приложение ещё настраивается')
    expect(wrapper.find('[data-testid="empty-chat-warning"]').exists()).toBe(false)
  })
})
