import { afterEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { reactive, ref } from 'vue'
import { defaultPortalSettings } from '~/utils/settings'
import type { SetupStatus } from '~/composables/useSetupStatus'

// Карточка статуса и пустой старт на /app (#795, бывшая полоса #528).
// ⚠ `/api/setup-status` admin-only и не-админу отвечает 403: «нам не дали посмотреть» и
// «подключать нечего» — разные вещи, но в обоих случаях без прогонов показываем пустой старт.

const DEFAULTS: SetupStatus = {
  connectedAccounts: 0,
  pendingAccounts: 0,
  pollEnabled: true,
  pollIntervalMin: 5,
  autoEraseDays: 5,
  lastRunMs: null
}

function mockSetup(status: Partial<SetupStatus>, error = '') {
  vi.doMock('~/composables/useSetupStatus', () => ({
    useSetupStatus: () => ({
      status: ref({ ...DEFAULTS, ...status }),
      inFrame: ref(true),
      loading: ref(false),
      loaded: ref(true),
      error: ref(error),
      load: async () => {}
    })
  }))
}

async function mountApp(route = '/app?preview=1') {
  const AppPage = (await import('~/pages/app.vue')).default
  return mountSuspended(AppPage, { route })
}

/** Не-админ в портале. Настройки прочитаны и чат выбран — иначе вместо рабочего экрана был бы
 *  вердикт «не настроено». */
function mockNonAdmin() {
  vi.doMock('~/composables/useIsAdmin', () => ({
    useIsAdmin: () => ({ inPortal: ref(true), isAdmin: ref(false), check: () => {} })
  }))
  const base = defaultPortalSettings()
  base.chat.dialogId = 'chat1'
  vi.doMock('~/composables/useChatSettings', () => ({
    useChatSettings: () => ({
      settings: reactive(base),
      enabled: ref(true),
      loading: ref(false),
      saving: ref(false),
      savedOk: ref(false),
      loaded: ref(true),
      loadFailed: ref(false),
      error: ref(''),
      notifyOption: ref(undefined),
      errorOption: ref(undefined),
      chatFetcher: async () => ({ items: [], hasMore: false }),
      load: async () => {},
      save: async () => {}
    })
  }))
}

afterEach(() => {
  vi.doUnmock('~/composables/useSetupStatus')
  vi.doUnmock('~/composables/useIsAdmin')
  vi.doUnmock('~/composables/useChatSettings')
  vi.doUnmock('~/composables/useLocalMode')
  vi.resetModules()
})

describe('статус импорта на /app', () => {
  it('без операций и без счетов — пустой старт с двумя действиями, без «Ещё не запускалась»', async () => {
    mockSetup({ connectedAccounts: 0 })
    const w = await mountApp('/app?preview=1&empty=1')
    expect(w.find('[data-testid="empty-start"]').exists()).toBe(true)
    expect(w.find('[data-testid="empty-upload"]').exists()).toBe(true)
    expect(w.find('[data-testid="empty-connect-bank"]').exists()).toBe(true)
    expect(w.find('[data-testid="import-status-card"]').exists()).toBe(false)
  })

  it('подключён счёт — карточка статуса с периодом опроса, а не пустой старт', async () => {
    mockSetup({ connectedAccounts: 1 })
    const w = await mountApp('/app?preview=1&empty=1')
    expect(w.find('[data-testid="empty-start"]').exists()).toBe(false)
    expect(w.text()).toContain('Автоопрос: каждые 5 минут')
    // Времени «следующего опроса» нет: честного источника для него нет.
    expect(w.text()).not.toMatch(/следующ/i)
  })

  it('состояние настройки не прочитано (403 у не-админа) — пустой старт', async () => {
    mockSetup({ connectedAccounts: 0 }, 'Не удалось загрузить состояние настройки')
    const w = await mountApp('/app?preview=1&empty=1')
    expect(w.find('[data-testid="empty-start"]').exists()).toBe(true)
  })

  it('не-админ: в пустом старте только «Загрузить выписку», без совета подключить банк', async () => {
    mockSetup({ connectedAccounts: 0 }, 'Нет доступа')
    mockNonAdmin()
    const w = await mountApp('/app?preview=1&empty=1')
    expect(w.find('[data-testid="empty-upload"]').exists()).toBe(true)
    expect(w.find('[data-testid="empty-connect-bank"]').exists()).toBe(false)
    expect(w.text()).not.toContain('Подключите банк')
  })

  it('«Опросить сейчас» — админу при подключённом счёте и включённом автоопросе', async () => {
    mockSetup({ connectedAccounts: 1 })
    expect((await mountApp()).find('[data-testid="status-poll-now"]').exists()).toBe(true)
  })

  it('«Опросить сейчас» нет без счёта, при выключенном автоопросе и у не-админа', async () => {
    mockSetup({ connectedAccounts: 0 })
    expect((await mountApp()).find('[data-testid="status-poll-now"]').exists()).toBe(false)
    vi.resetModules()
    mockSetup({ connectedAccounts: 1, pollEnabled: false })
    expect((await mountApp()).find('[data-testid="status-poll-now"]').exists()).toBe(false)
    vi.resetModules()
    mockSetup({ connectedAccounts: 1 })
    mockNonAdmin()
    expect((await mountApp()).find('[data-testid="status-poll-now"]').exists()).toBe(false)
  })

  it('промо-карточки на рабочем экране нет, ссылка «Нужна доработка?» — в подвале', async () => {
    mockSetup({ connectedAccounts: 1 })
    const w = await mountApp()
    // Фраза осталась ровно одна — подписью ссылки в подвале (#805), промо-карточки с ней нет.
    expect(w.text().split('Нужна доработка под ваш процесс').length - 1).toBe(1)
    expect(w.find('[data-testid="footer-dev-link"]').exists()).toBe(true)
  })

  it('в локальном режиме ссылки «Нужна доработка?» нет', async () => {
    mockSetup({ connectedAccounts: 1 })
    vi.doMock('~/composables/useLocalMode', () => ({ useLocalMode: () => true }))
    const w = await mountApp()
    expect(w.find('[data-testid="footer-dev-link"]').exists()).toBe(false)
  })

  it('плитки сводки берут цвета токенов с запасным значением', async () => {
    mockSetup({ connectedAccounts: 1 })
    const html = (await mountApp()).html()
    expect(html).toContain('text-(--tai-success,#059669)')
    expect(html).toContain('text-(--tai-danger,#e11d48)')
  })
})
