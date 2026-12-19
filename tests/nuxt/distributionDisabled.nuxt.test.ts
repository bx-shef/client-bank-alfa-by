import { expect, it, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import SettingsPage from '~/pages/settings.vue'
import { useChatSettings } from '~/composables/useChatSettings'

vi.mock('~/composables/useB24', async () => {
  const { makeMockB24 } = await import('./helpers/mockB24')
  return { useB24: () => makeMockB24({ isInit: () => true, isAdmin: true }) }
})

it.each(['auto', 'recognition'])('по умолчанию скрывает %s и журнал, сохраняет реестр', async (id) => {
  const wrapper = await mountSuspended(SettingsPage, { route: '/settings?section=' + id })
  await flushPromises()
  const nav = wrapper.get('[data-testid="settings-nav"]')
  expect(nav.get('[aria-current]').text()).toContain('Подключение банка')
  expect(nav.text()).not.toMatch(/Авто-проведение|Карта распознавания/)
  useChatSettings().settings.recognition.configFields = { 'payment-sp': '1042', 'payment-sp-id': '42' }
  await nav.findAll('button').find(b => b.text().includes('Смарт-процессы'))!.trigger('click')
  await flushPromises()
  expect(wrapper.find('[data-testid="provision-ready"]').exists()).toBe(true)
  expect(wrapper.text()).not.toContain('Распределение платежей')
  wrapper.unmount()
})
