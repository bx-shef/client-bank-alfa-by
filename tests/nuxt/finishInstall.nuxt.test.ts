import { afterEach, expect, it, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import Banner from '~/components/InstallBanner.vue'
import Finish from '~/pages/finish-install.vue'

const state = { admin: true, profile: true, scope: true }
let options: Record<string, string> = {}
const batch = vi.fn(async ({ calls }) => ({
  isSuccess: true,
  getData: () => Object.fromEntries(Object.keys(calls).map(key => [key, options[key] ?? null]))
}))
const call = vi.fn(async ({ method, params }) => {
  let result: unknown
  switch (method) {
    case 'app.option.get': result = { ...options }
      break
    case 'app.option.set': Object.assign(options, params.options)
      result = true
      break
    case 'profile': result = { ADMIN: state.profile }
      break
    case 'scope': result = state.scope ? ['note'] : ['crm']
      break
    case 'note.collection.add': result = { item: { id: 12 } }
      break
    case 'note.document.tree.list': result = { items: call.mock.calls.flatMap(([c], index) => c.method === 'note.document.add' ? [{ id: index + 1 }] : []) }
      break
    case 'note.document.add': result = { item: { id: call.mock.calls.length } }
      break
    default: throw new Error(method)
  }
  return { isSuccess: true, getData: () => ({ result }) }
})
vi.mock('~/composables/useB24', async () => {
  const { makeMockB24 } = await import('./helpers/mockB24')
  return { useB24: () => makeMockB24({ isInit: () => true, isAdmin: state.admin, batchMake: batch, callMake: call }) }
})

afterEach(() => {
  state.admin = state.profile = state.scope = true
  options = {}
  batch.mockClear()
  call.mockClear()
})

it('сотрудник видит только баннер, прямой переход не открывает настройку', async () => {
  state.admin = false
  const banner = await mountSuspended(Banner)
  await flushPromises()
  expect(banner.text()).toContain('Справка ещё не настроена')
  expect(banner.find('a,button').exists()).toBe(false)
  const page = await mountSuspended(Finish)
  await flushPromises()
  expect(page.text()).toContain('Настройка доступна администратору')
  expect(call).not.toHaveBeenCalled()
  expect(batch).toHaveBeenCalledOnce()
  const keys = ['cb_note_collection', 'cb_note_upload', 'cb_note_bank', 'cb_note_crm', 'cb_note_errors']
  expect(batch.mock.calls[0]![0].calls).toEqual(Object.fromEntries(keys.map(option => [option, { method: 'app.option.get', params: { option } }])))
})

it('проверяет роль ещё раз непосредственно перед записью', async () => {
  const page = await mountSuspended(Finish)
  await flushPromises()
  state.profile = false
  await page.get('button').trigger('click')
  await flushPromises()
  expect(page.text()).toContain('Настройка доступна администратору')
  expect(options).toEqual({})
})

it('объясняет отсутствие note и не меняет права', async () => {
  state.scope = false
  const page = await mountSuspended(Finish)
  await flushPromises()
  await page.get('button').trigger('click')
  await flushPromises()
  expect(page.text()).toContain('(note)')
  expect(options).toEqual({})
})

it('создаёт четыре статьи по кнопке, после возврата баннера нет', async () => {
  const banner = await mountSuspended(Banner)
  await flushPromises()
  expect(banner.get('a').attributes('href')).toContain('/finish-install')
  const page = await mountSuspended(Finish)
  await flushPromises()
  expect(options).toEqual({})
  await page.get('button').trigger('click')
  await vi.waitFor(() => expect(page.text()).toContain('Справка настроена'))
  expect(call.mock.calls.filter(([c]) => c.method === 'note.document.add')).toHaveLength(4)
  const after = await mountSuspended(Banner)
  await flushPromises()
  expect(after.text()).toBe('')
})
