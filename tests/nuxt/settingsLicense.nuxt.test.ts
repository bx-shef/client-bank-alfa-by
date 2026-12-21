import { afterEach, expect, it, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import SettingsLicense from '~/components/SettingsLicense.vue'

const refreshAuth = vi.hoisted(() => vi.fn(async () => true))
vi.mock('~/composables/useB24', () => ({ useB24: () => ({ getOrThrow: () => ({ auth: { refreshAuth } }) }) }))
vi.mock('~/composables/useFrameAuth', () => ({
  frameAuth: () => ({ token: 'T', domain: 'portal.test' }),
  frameAuthHeaders: () => ({ 'authorization': 'Bearer T', 'x-b24-domain': 'portal.test' })
}))

afterEach(() => vi.unstubAllGlobals())

it('ключ отправляется только с явным согласием, после активации поле исчезает', async () => {
  const status = { domain: 'portal.test', version: 'v1', configured: false }
  const post = vi.fn().mockResolvedValueOnce(status).mockResolvedValueOnce({ ...status, active: true, configured: true, accepted: 'v1' })
  vi.stubGlobal('$fetch', post)
  const w = await mountSuspended(SettingsLicense)
  await flushPromises()
  await w.get('input[type=password]').setValue('test-secret')
  expect(w.findAll('button').find(b => b.text().includes('Активировать'))!.attributes('disabled')).toBeDefined()
  await w.get('[role=checkbox]').trigger('click')
  await w.findAll('button').find(b => b.text().includes('Активировать'))!.trigger('click')
  await flushPromises()
  expect(post.mock.calls[1]![1].body).toEqual({ action: 'activate', accepted: true, version: 'v1', key: 'test-secret' })
  expect(w.text()).toContain('Лицензия действует')
  expect(w.find('input[type=password]').exists()).toBe(false)
  w.unmount()
})

it('новая редакция требует отдельного согласия, отклонённая замена не раскрывает ключ', async () => {
  const status = { domain: 'portal.test', version: 'v2', active: true, pending: true, configured: true, accepted: 'v1' }
  const post = vi.fn().mockResolvedValueOnce(status).mockResolvedValueOnce({ ...status, pending: false, accepted: 'v2' }).mockResolvedValueOnce({ error: 'invalid' })
  vi.stubGlobal('$fetch', post)
  const w = await mountSuspended(SettingsLicense)
  await flushPromises()
  const button = (name: string) => w.findAll('button').find(b => b.text().includes(name))!
  expect(button('Принять новую').attributes('disabled')).toBeDefined()
  await w.get('[role=checkbox]').trigger('click')
  await button('Принять новую').trigger('click')
  await flushPromises()
  expect(post.mock.calls[1]![1].body).toEqual({ action: 'accept', accepted: true, version: 'v2' })
  await button('Сменить ключ').trigger('click')
  await w.get('input[type=password]').setValue('wrong')
  await w.get('[role=checkbox]').trigger('click')
  await button('Активировать').trigger('click')
  await flushPromises()
  expect(w.text()).toContain('Проверьте ключ')
  expect(w.text()).toContain('Лицензия действует')
  expect((w.get('input[type=password]').element as HTMLInputElement).value).toBe('')
  w.unmount()
})

it('после 401 обновляет сессию ровно один раз и открывает ввод первого ключа', async () => {
  const post = vi.fn().mockRejectedValueOnce({ status: 401 }).mockResolvedValueOnce({ configured: false, version: 'v1', domain: 'portal.test' })
  vi.stubGlobal('$fetch', post)
  const w = await mountSuspended(SettingsLicense)
  await flushPromises()
  expect(refreshAuth).toHaveBeenCalled()
  expect(post.mock.calls.map(c => c[1].body)).toEqual([{ action: 'status' }, { action: 'status' }])
  expect(w.find('input[type=password]').exists()).toBe(true)
  w.unmount()
})

it('при отсутствии привязки объясняет причину, не зацикливается и не пишет данные', async () => {
  const post = vi.fn().mockRejectedValue({ status: 401, data: { error: 'frame_install' } })
  vi.stubGlobal('$fetch', post)
  const w = await mountSuspended(SettingsLicense)
  await flushPromises()
  expect(post).toHaveBeenCalledTimes(2)
  expect(w.text()).toContain('Не найдена установка')
  expect(w.find('input[type=password]').exists()).toBe(false)
  w.unmount()
})
