import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { ref } from 'vue'

const calls = vi.hoisted(() => ({ load: vi.fn(), chatEnabled: true }))
vi.mock('~/composables/useB24', async () => {
  const { makeMockB24 } = await import('./helpers/mockB24')
  return { useB24: () => makeMockB24({ isInit: () => true, sliderMode: true }) }
})
vi.mock('~/composables/useActivityImportMetrics', () => ({
  useActivityImportMetrics: () => ({ created: ref(7), loaded: ref(true), failed: ref(false), load: calls.load })
}))
vi.mock('~/composables/useRecentOperations', () => ({
  useRecentOperations: () => ({
    operations: ref([]), configured: ref(false), total: ref(null), truncated: ref(false),
    loading: ref(false), loaded: ref(true), error: ref(''), load: vi.fn()
  })
}))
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
    calls.load.mockClear()
  })
  it('показывает сводку и без настроенного чата', async () => {
    calls.chatEnabled = false
    const AppPage = (await import('~/pages/app.vue')).default
    const page = await mountSuspended(AppPage, { route: '/app' })
    await flushPromises()
    expect(page.find('[data-testid="activity-import-summary"]').text()).toContain('Создано дел: 7')
    expect(page.text()).toContain('Приложение ещё настраивается')
    calls.chatEnabled = true
  })

  it('при открытии загружает и показывает накопительный счётчик дел', async () => {
    const AppPage = (await import('~/pages/app.vue')).default
    const page = await mountSuspended(AppPage, { route: '/app' })
    await flushPromises()
    expect(page.text()).not.toContain('Приложение ещё настраивается')
    expect(calls.load).toHaveBeenCalled()
    expect(page.find('[data-testid="activity-import-summary"]').text()).toContain('Создано дел: 7')
    expect(page.text()).toContain('выбранный период на них не влияет')
  })
})
