import { afterEach, expect, it, vi } from 'vitest'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import SettingsLicense from '~/components/SettingsLicense.vue'

const refreshAuth = vi.hoisted(() => vi.fn(async () => true))
vi.mock('~/composables/useB24', () => ({ useB24: () => ({ getOrThrow: () => ({ auth: { refreshAuth } }) }) }))
vi.mock('~/composables/useFrameAuth', () => ({
  frameAuth: () => ({ token: refreshAuth.mock.calls.length ? 'fresh' : 'T', domain: 'portal.test' }),
  frameAuthHeaders: ({ token }: { token: string }) => ({ 'authorization': 'Bearer ' + token, 'x-b24-domain': 'portal.test' })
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

const frame = vi.hoisted(() => vi.fn())
const responseStatus = vi.hoisted(() => vi.fn())
mockNuxtImport('setResponseStatus', () => responseStatus)
const installed = vi.hoisted(() => vi.fn())
vi.mock('../../server/utils/liveDeps', () => ({ frameRestCall: frame, livePortalSdkCall: async () => installed }))
vi.mock('../../server/utils/tokenStore', () => ({ getMemberIdByDomain: async () => 'member' }))
vi.mock('../../server/queue/connection', () => ({}))
vi.mock('../../server/utils/dbLock', () => ({ withAdvisoryLock: async () => ({ configured: false, version: 'v1', domain: 'portal.test' }) }))

async function licenseEndpoint() {
  vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
  vi.stubGlobal('setHeader', vi.fn())
  vi.stubGlobal('readBody', async () => ({ action: 'status' }))
  vi.stubGlobal('fetch', async () => Response.json({}))
  const handler = (await import('../../server/api/bank-license.post')).default
  return vi.fn(async (_url: string, options: { headers: Record<string, string>, body: unknown }) => {
    responseStatus.mockClear()
    vi.stubGlobal('getHeader', (_event: unknown, name: string) => name === 'content-length' ? '19' : options.headers[name])
    const data = await handler({} as Parameters<typeof handler>[0])
    const status = responseStatus.mock.calls[0]?.[1] ?? 200
    if (status !== 200) throw Object.assign(new Error(), { status, data })
    return data
  })
}

it.each(['profile', 'app.info'])('отказ фрейма на %s проходит через обработчик до обновления сессии', async (method) => {
  const { FRAME_TOKEN_REJECTED } = await import('../../server/utils/b24Sdk')
  refreshAuth.mockClear()
  installed.mockResolvedValue({ result: { ID: 8 } })
  frame.mockImplementation(async (_host, _auth, name) => {
    if (_auth === 'T' && method === name) {
      throw new Error(FRAME_TOKEN_REJECTED)
    }
    return { result: { ID: 8, ADMIN: true } }
  })
  const post = await licenseEndpoint()
  vi.stubGlobal('$fetch', post)
  const w = await mountSuspended(SettingsLicense)
  await flushPromises()
  expect(refreshAuth).toHaveBeenCalledOnce()
  expect(post.mock.calls.map(c => c[1].headers.authorization)).toEqual(['Bearer T', 'Bearer fresh'])
  await expect(post.mock.results[0]!.value).rejects.toMatchObject({ status: 401, data: { error: 'frame_token' } })
  expect(post.mock.calls.map(c => c[1].body)).toEqual([{ action: 'status' }, { action: 'status' }])
  expect(w.find('input[type=password]').exists()).toBe(true)
  w.unmount()
})

it('не показывает ключ сотруднику и не обновляет его сессию', async () => {
  refreshAuth.mockClear()
  frame.mockResolvedValue({ result: { ID: 8, ADMIN: false } })
  const post = await licenseEndpoint()
  vi.stubGlobal('$fetch', post)
  const w = await mountSuspended(SettingsLicense)
  await flushPromises()
  await expect(post.mock.results[0]!.value).rejects.toMatchObject({ status: 403 })
  expect(w.find('input[type=password]').exists()).toBe(false)
  expect(refreshAuth).not.toHaveBeenCalled()
  w.unmount()
})

it('не повторяет активацию после 401', async () => {
  refreshAuth.mockClear()
  const post = vi.fn().mockResolvedValueOnce({ configured: false, version: 'v1', domain: 'portal.test' }).mockRejectedValue({ status: 401 })
  vi.stubGlobal('$fetch', post)
  const w = await mountSuspended(SettingsLicense)
  await flushPromises()
  await w.get('input[type=password]').setValue('test-secret')
  await w.get('[role=checkbox]').trigger('click')
  await w.findAll('button').find(b => b.text().includes('Активировать'))!.trigger('click')
  await flushPromises()
  expect(post).toHaveBeenCalledTimes(2)
  expect(refreshAuth).not.toHaveBeenCalled()
  w.unmount()
})

it('сохраняет отказ чужому приложению и отличает сбой серверной авторизации', async () => {
  const post = await licenseEndpoint()
  frame.mockResolvedValue({ result: { ID: 8, ADMIN: true } })
  installed.mockResolvedValueOnce({ result: { ID: 9 } }).mockRejectedValueOnce(new Error('invalid_token'))
  const options = { headers: { 'authorization': 'Bearer T', 'x-b24-domain': 'portal.test' }, body: { action: 'status' } }
  await expect(post('', options)).rejects.toMatchObject({ status: 403 })
  await expect(post('', options)).rejects.toMatchObject({ status: 503 })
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
