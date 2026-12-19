import { afterEach, expect, it, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import ImportShareLink from '~/components/ImportShareLink.vue'

const state = vi.hoisted(() => ({ domain: 'portal.test', copy: vi.fn() }))
vi.mock('~/composables/useAppCode', () => ({ useAppCode: () => 'local.123' }))
vi.mock('~/composables/useFrameAuth', () => ({ frameAuth: () => ({ domain: state.domain, token: 'private' }) }))
vi.mock('~/utils/clipboard', () => ({ copyToClipboard: state.copy }))
afterEach(() => {
  state.domain = 'portal.test'
  state.copy.mockReset()
})

it.each([true, false])('показывает ссылку на импорт без токена и обрабатывает результат копирования %s', async (ok) => {
  state.copy.mockResolvedValue(ok)
  const wrapper = await mountSuspended(ImportShareLink)
  const url = 'https://portal.test/marketplace/view/local.123/?useRestVersion=Y&params[place]=app-import'
  expect(wrapper.find('input').exists()).toBe(false)
  await wrapper.get('button').trigger('click')
  await flushPromises()
  expect(state.copy).toHaveBeenCalledWith(url)
  expect(wrapper.find('input').exists()).toBe(!ok)
  if (!ok) expect(wrapper.get('input').element.value).toBe(url)
  expect(wrapper.get('[role="status"]').text()).toContain(ok ? 'скопирована' : 'вручную')
  wrapper.unmount()
})

it('не предлагает переслать адрес с подменой хоста', async () => {
  state.domain = 'portal.test@other.test'
  const wrapper = await mountSuspended(ImportShareLink)
  expect(wrapper.find('input').exists()).toBe(false)
  expect(wrapper.find('button').exists()).toBe(false)
  wrapper.unmount()
})
