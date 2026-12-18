import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { ref } from 'vue'

vi.mock('~/composables/useLocalMode', () => ({ useLocalMode: () => true }))
const calls = vi.hoisted(() => ({ load: vi.fn(), chatEnabled: true, error: '', hasCredit: false }))
vi.mock('~/composables/useB24', async () => {
  const { makeMockB24 } = await import('./helpers/mockB24')
  return { useB24: () => makeMockB24({ isInit: () => true, sliderMode: true }) }
})
vi.mock('~/composables/useActivityImportMetrics', () => ({
  useActivityImportMetrics: () => ({ created: ref(7), loaded: ref(true), failed: ref(false), load: calls.load })
}))
vi.mock('~/composables/useRecentOperations', async () => {
  const { MOCK_STATEMENT } = await import('~/utils/mockStatement')
  return {
    useRecentOperations: () => ({
      operations: ref(calls.hasCredit ? [MOCK_STATEMENT.items.find(i => i.direction === 'credit')!] : []), configured: ref(calls.hasCredit), total: ref(null), truncated: ref(false),
      loading: ref(false), loaded: ref(true), error: ref(calls.error), load: vi.fn()
    })
  }
})
vi.mock('~/composables/useIsAdmin', () => ({
  useIsAdmin: () => ({ inPortal: ref(true), isAdmin: ref(false), check: () => {} })
}))
vi.mock('~/composables/useChatSettings', async () => {
  const { defaultPortalSettings } = await import('~/utils/settings')
  return { useChatSettings: () => {
    const settings = defaultPortalSettings()
    settings.chat.dialogId = calls.chatEnabled ? 'chat1' : ''
    return { settings, loaded: ref(true), loadFailed: ref(false), load: vi.fn() }
  } }
})

describe('главная без реестра платежей', () => {
  beforeEach(() => {
    calls.hasCredit = false
    calls.error = ''
    calls.load.mockClear()
  })
  it('показывает сводку и без настроенного чата', async () => {
    calls.chatEnabled = false
    const AppPage = (await import('~/pages/app.vue')).default
    const page = await mountSuspended(AppPage, { route: '/app' })
    await flushPromises()
    expect(page.find('[data-testid="activity-import-summary"]').text()).toContain('Создано дел: 7')
    expect(page.text()).toContain('Уведомления в чат не настроены')
    expect(page.find('[data-testid="registry-missing"]').exists()).toBe(true)
    calls.chatEnabled = true
  })

  it('когда операции скрыты направлением, предлагает сбросить фильтр', async () => {
    calls.hasCredit = true
    const AppPage = (await import('~/pages/app.vue')).default
    const page = await mountSuspended(AppPage, { route: '/app' })
    await flushPromises()
    const debit = page.findAll('button').find(b => b.text().includes('Расходы'))
    await debit!.trigger('click')
    expect(page.get('[data-testid="operations-filter-empty"]').text()).toContain('Выберите «Все»')
    expect(page.text()).not.toContain('Выберите срок длиннее')
    page.unmount()
  })

  it('при отказе не показывает ни пустой период, ни совет создать реестр', async () => {
    calls.error = 'Ошибка запроса'
    const AppPage = (await import('~/pages/app.vue')).default
    const page = await mountSuspended(AppPage, { route: '/app' })
    await flushPromises()
    expect(page.text()).toContain('Не удалось загрузить операции')
    expect(page.text()).not.toContain('Пока пусто')
    expect(page.text()).not.toContain('Выберите срок длиннее')
    expect(page.find('[data-testid="registry-missing"]').exists()).toBe(false)
  })

  it('при открытии загружает и показывает накопительный счётчик дел', async () => {
    const AppPage = (await import('~/pages/app.vue')).default
    const page = await mountSuspended(AppPage, { route: '/app' })
    await flushPromises()
    expect(page.text()).not.toContain('Уведомления в чат не настроены')
    expect(page.get('[data-testid="registry-missing"]').text()).toContain('настроить смарт-процессы')
    expect(page.find('[data-testid="import-share"]').exists()).toBe(true)
    expect(page.text()).toContain('Написать в поддержку')
    expect(calls.load).toHaveBeenCalled()
    expect(page.find('[data-testid="activity-import-summary"]').text()).toContain('Создано дел: 7')
    expect(page.text()).toContain('выбранный период на них не влияет')
  })
})
