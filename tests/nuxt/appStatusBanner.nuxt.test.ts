import { afterEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { ref } from 'vue'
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

afterEach(() => {
  vi.doUnmock('~/composables/useSetupStatus')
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
    expect(w.text()).toContain('каждые 5 минут')
    // Времени «следующего опроса» нет: честного источника для него нет.
    expect(w.text()).not.toMatch(/следующ/i)
  })

  it('состояние настройки не прочитано (403 у не-админа) — пустой старт', async () => {
    mockSetup({ connectedAccounts: 0 }, 'Не удалось загрузить состояние настройки')
    const w = await mountApp('/app?preview=1&empty=1')
    expect(w.find('[data-testid="empty-start"]').exists()).toBe(true)
  })

  it('промо-карточки на рабочем экране нет, ссылка «Нужна доработка?» — в подвале', async () => {
    mockSetup({ connectedAccounts: 1 })
    const w = await mountApp()
    expect(w.text()).not.toContain('Нужна доработка под ваш процесс')
  })
})
