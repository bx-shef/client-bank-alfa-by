import { afterEach, expect, it, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import BankSupport from '~/components/BankSupport.vue'

vi.mock('~/composables/useFrameAuth', () => ({
  frameAuth: () => ({ token: 'T', domain: 'portal.test' }),
  frameAuthHeaders: () => ({ 'authorization': 'Bearer T', 'x-b24-domain': 'portal.test' })
}))

afterEach(() => vi.unstubAllGlobals())

it('отправляет только с согласия и сохраняет номер запроса до подтверждения', async () => {
  const wrapper = await mountSuspended(BankSupport)
  const post = vi.fn().mockRejectedValueOnce({ status: 429 }).mockRejectedValueOnce({ status: 503 })
    .mockResolvedValueOnce({ ticket: 'B-local' }).mockResolvedValueOnce({ ticket: 'S-261218-0001' })
  vi.stubGlobal('$fetch', post)
  await wrapper.get('input[type="email"]').setValue('a@example.org')
  await wrapper.get('textarea').setValue('Тест')
  await wrapper.get('form').trigger('submit')
  expect(post).not.toHaveBeenCalled()
  await wrapper.get('[role="checkbox"]').trigger('click')
  await wrapper.get('form').trigger('submit')
  await flushPromises()
  expect(wrapper.get('[role="alert"]').text()).toContain('лимит')
  for (const attempt of [1, 2]) {
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(wrapper.get('[role="alert"]').text()).toContain('Повторите')
    expect(post.mock.calls[attempt]![1].body).toEqual(post.mock.calls[0]![1].body)
  }
  await wrapper.get('form').trigger('submit')
  await flushPromises()
  expect(post.mock.calls[0]![0]).toBe('/api/bank-support')
  expect(post.mock.calls[0]![1].body).toEqual(post.mock.calls[3]![1].body)
  expect(wrapper.text()).toContain('S-261218-0001')
  expect(wrapper.find('form').exists()).toBe(false)
  wrapper.unmount()
})
