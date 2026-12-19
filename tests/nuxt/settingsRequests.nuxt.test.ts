import { expect, it, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { defineComponent, h } from 'vue'
import SettingsForm from '~/components/SettingsForm.vue'
import { provideSettingsOverview } from '~/composables/useSettingsOverview'
import { defaultPortalSettings } from '~/utils/settings'

vi.mock('~/composables/useB24', async () => {
  const { makeMockB24 } = await import('./helpers/mockB24')
  return { useB24: () => makeMockB24({ isInit: () => true, isAdmin: true, accessToken: 'test' }) }
})

it('открытие раздела банка читает настройки одним запросом и оставляет матрицу отдельной', async () => {
  const fetch = vi.fn(async (url: string) => {
    if (url === '/api/setup-status') return {
      invite: { contact: null }, settings: defaultPortalSettings(), chats: [], feedback: { enabled: false },
      bank: { accounts: [] }, setup: { spFieldNames: ['ID'], connectedAccounts: 1 }
    }
    return { rows: [], items: [] }
  })
  vi.stubGlobal('$fetch', fetch)
  try {
    const host = defineComponent({
      setup() {
        provideSettingsOverview()
        return () => h(SettingsForm, { section: 'bank' })
      }
    })
    const wrapper = await mountSuspended(host)
    await flushPromises()
    await flushPromises()
    const urls = fetch.mock.calls.map(([url]) => url)
    expect(urls.filter(url => url !== '/api/bank/matrix')).toEqual(['/api/setup-status'])
    expect(urls).toContain('/api/bank/matrix')
    expect(urls.length).toBe(2)
    expect(fetch).toHaveBeenCalledWith('/api/setup-status', expect.objectContaining({ query: { overview: '1', fields: '1' } }))
    wrapper.unmount()
  } finally {
    vi.unstubAllGlobals()
  }
})
