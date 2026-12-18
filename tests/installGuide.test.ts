import { expect, it, vi } from 'vitest'
import { articles, greetInstaller, installCall, installExtras, publishGuide, type InstallCall } from '../app/utils/installGuide'

function portal() {
  const options: Record<string, string> = {}
  const pages: Record<string, unknown>[] = []
  const messages: Record<string, unknown>[] = []
  const call = vi.fn<InstallCall>(async (method, params) => {
    switch (method) {
      case 'app.option.get': return options
      case 'app.option.set': Object.assign(options, params.options)
        return {}
      case 'note.collection.add': return { item: { id: 27 } }
      case 'note.document.tree.list': return { items: pages, truncated: false }
      case 'note.document.add': pages.push(params.fields as Record<string, unknown>)
        return { item: { id: pages.length } }
      case 'profile': return { ADMIN: true, ID: '42' }
      case 'imbot.v2.Chat.Message.send': messages.push(params)
        return { id: 123 }
      default: throw new Error(method)
    }
  })
  return { call, pages, messages, options }
}

it('публикует четыре статьи, дополняет неполную установку, сохраняет правки клиента', async () => {
  const { call, pages } = portal()
  await publishGuide(call)
  expect(pages).toHaveLength(4)
  expect(pages.every(page => page.collectionId === 27)).toBe(true)
  expect(pages[0]?.markdown).toContain('Скопировать ссылку')
  pages[0]!.markdown = 'Наш текст'
  pages.pop()
  await publishGuide(call)
  expect(pages.map(page => page.title)).toEqual(articles.map(a => a.title))
  expect(pages[0]?.markdown).toBe('Наш текст')
  expect(call.mock.calls.filter(([m]) => m === 'note.collection.add')).toHaveLength(1)
})

it('не публикует поверх неполного дерева или при отказе в доступе', async () => {
  const { call, pages } = portal()
  call.mockResolvedValueOnce({ cb_note_collection: '8' }).mockResolvedValueOnce({ truncated: true, items: [] })
  await expect(publishGuide(call)).rejects.toThrow()
  call.mockResolvedValueOnce({ cb_note_collection: '8' }).mockRejectedValueOnce(new Error('denied'))
  await expect(publishGuide(call)).rejects.toThrow()
  expect(pages).toEqual([])
  expect(call.mock.calls.some(([m]) => m.endsWith('.add'))).toBe(false)
})

it('приветствие получает установивший администратор один раз, даже после повтора установки', async () => {
  const { call, messages } = portal()
  await greetInstaller(call, '11')
  await greetInstaller(call, '11')
  expect(messages).toEqual([{ botId: 11, dialogId: '42', fields: { message: expect.stringContaining('ошибках импорта'), urlPreview: false } }])
})

it('не пишет сотруднику или в групповой чат', async () => {
  const { call, messages } = portal()
  for (const profile of [{ ADMIN: false, ID: '42' }, { ADMIN: 'N', ID: '42' }, { ADMIN: true, ID: 'chat42' }]) {
    call.mockResolvedValueOnce({}).mockResolvedValueOnce(profile)
    await greetInstaller(call, '11')
  }
  expect(messages).toEqual([])
})

it('вызывает Note через v3, остальные методы через v2, учитывает ошибку SDK', async () => {
  const v3 = vi.fn(() => ({ isSuccess: true, getData: () => ({ result: { items: [] } }) }))
  const v2 = vi.fn(() => ({ isSuccess: false, getData: () => null }))
  const call = installCall({ actions: { v2: { call: { make: v2 } }, v3: { call: { make: v3 } } } } as never)
  await expect(call('note.document.tree.list', { collectionId: 1 })).resolves.toEqual({ items: [] })
  await expect(call('profile', {})).rejects.toThrow('profile')
  expect(v2).toHaveBeenCalledOnce()
  expect(v3).toHaveBeenCalledOnce()
})

it('повторно создаёт базу только при явном ответе о её удалении', async () => {
  const { call, pages, options } = portal()
  call.mockResolvedValueOnce({ cb_note_collection: '8' }).mockRejectedValueOnce(new Error('BITRIX_REST_V3_EXCEPTION_ENTITYNOTFOUNDEXCEPTION'))
  await publishGuide(call)
  expect(options.cb_note_collection).toBe('27')
  expect(pages).toHaveLength(4)
  expect(pages[0]?.markdown).toContain('Записать в CRM')
  expect(JSON.stringify(pages)).not.toContain('пришлите нам файл')
})

it('две вкладки с Web Locks создают одну базу и одно приветствие', async () => {
  let queue = Promise.resolve()
  const request = vi.fn((_key: string, run: () => Promise<void>) => (queue = queue.then(run)))
  vi.stubGlobal('navigator', { locks: { request } })
  try {
    const { call, pages, messages } = portal()
    await Promise.all([installExtras('test', call, '11', true), installExtras('test', call, '11', true)])
    expect(request).toHaveBeenCalledTimes(2)
    expect(pages).toHaveLength(4)
    expect(messages).toHaveLength(1)
  } finally {
    vi.unstubAllGlobals()
  }
})

it('прекращает ожидание зависшего Note и не запускает новые записи после тайм-аута', async () => {
  vi.useFakeTimers()
  try {
    const { call, pages } = portal()
    const pending = Promise.withResolvers<Record<string, unknown>>()
    call.mockReturnValueOnce(pending.promise)
    const check = expect(installExtras('test', call, null, true)).rejects.toThrow('timeout')
    await vi.advanceTimersByTimeAsync(15001)
    await check
    pending.resolve({})
    await vi.advanceTimersByTimeAsync(1)
    expect(pages).toHaveLength(0)
    expect(call).toHaveBeenCalledTimes(1)
  } finally {
    vi.useRealTimers()
  }
})
