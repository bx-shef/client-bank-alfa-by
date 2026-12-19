import { beforeEach, expect, it, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import HelpLink from '~/components/HelpLink.vue'
import { guideTopics } from '~/utils/noteGuide'

const { getOrThrow, openPath, tree } = vi.hoisted(() => ({
  getOrThrow: vi.fn(), openPath: vi.fn(), tree: vi.fn()
}))
vi.mock('~/composables/useB24', () => ({ useB24: () => ({ getOrThrow }) }))

beforeEach(() => {
  vi.resetAllMocks()
  const ok = (result: unknown) => ({ isSuccess: true, getData: () => ({ result }) })
  tree.mockResolvedValue(ok({ items: [
    { title: guideTopics.crm.title, id: 123 },
    { title: guideTopics.upload.title, id: 456 }
  ] }))
  getOrThrow.mockReturnValue({
    actions: {
      v2: { call: { make: async () => ok({ cb_note_collection: '27' }) } },
      v3: { call: { make: tree } }
    },
    slider: { getUrl: (path: string) => new URL(path, 'https://portal.example'), openPath }
  })
  openPath.mockResolvedValue({ isClose: true, isOpenAtNewWindow: false })
})

async function click(anchor = '') {
  const w = await mountSuspended(HelpLink, { props: { anchor } })
  await w.get('button').trigger('click')
  await flushPromises()
  return w
}

it('открывает статью по теме на текущем портале', async () => {
  const w = await click('exclusions')
  expect(tree).toHaveBeenCalledWith({ method: 'note.document.tree.list', params: { collectionId: 27 } })
  expect(openPath).toHaveBeenCalledWith(new URL('https://portal.example/note/document/123/'), 950)
  expect(w.find('[role="status"]').exists()).toBe(false)
})

it('при отказе слайдера оставляет прямую ссылку на вводную статью', async () => {
  openPath.mockRejectedValue(new Error('slider'))
  const w = await click()
  expect(w.get('a').attributes('href')).toBe('https://portal.example/note/document/456/')
})

it('при отсутствии доступа объясняет, к кому обратиться', async () => {
  tree.mockRejectedValue(new Error('access'))
  const w = await click('my-company')
  expect(w.text()).toContain('администратора')
  expect(w.find('a').exists()).toBe(false)
  expect(openPath).not.toHaveBeenCalled()
})

it('при молчании портала возвращает кнопку и ссылку на ту же статью', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  try {
    openPath.mockReturnValue(new Promise(() => {}))
    const w = await click('exclusions')
    await vi.advanceTimersByTimeAsync(10000)
    expect(w.get('button').attributes('disabled')).toBeUndefined()
    expect(w.get('a').attributes('href')).toBe('https://portal.example/note/document/123/')
  } finally {
    vi.useRealTimers()
  }
})
