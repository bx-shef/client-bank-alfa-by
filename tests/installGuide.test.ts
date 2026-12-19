import { expect, it, vi } from 'vitest'
import { FAQ, FAQ_AGENT_PROMPT, FAQ_INTRO } from '../app/utils/faq'
import { articles, finishGuide, installExtras, publishGuide } from '../app/utils/installGuide'
import { guidePath, installCall, type InstallCall } from '../app/utils/noteGuide'

function portal() {
  const options: Record<string, string> = {}
  const pages: Record<string, unknown>[] = []
  const call = vi.fn<InstallCall>(async (method, params) => {
    switch (method) {
      case 'app.option.get': return options
      case 'app.option.set': Object.assign(options, params.options)
        return {}
      case 'note.collection.add': return { item: { id: 27 } }
      case 'note.document.tree.list': return { items: pages, truncated: false }
      case 'note.document.add': pages.push({ ...params.fields as Record<string, unknown>, id: pages.length + 1 })
        return { item: { id: pages.length } }
      case 'note.document.content.get': return { item: { ...pages[Number(params.id) - 1], lossless: true } }
      case 'note.document.content.edit': {
        const page = pages[Number(params.id) - 1]!
        const [edit] = params.edits as [{ old: string, new: string }]
        if (page.markdown !== edit.old) throw new Error('changed')
        page.markdown = edit.new
        return {}
      }
      case 'imbot.v2.Bot.update': return {}
      default: throw new Error(method)
    }
  })
  return { call, pages, options }
}

it('передаёт в Note вводный текст и каждый ответ FAQ ровно один раз без инструкции для ИИ', async () => {
  const { call, pages } = portal()
  await publishGuide(call)
  const texts = pages.map(page => String(page.markdown))
  const guide = texts.join('\n\n')
  expect(guide).toContain(FAQ_INTRO)
  expect(guide).not.toContain(FAQ_AGENT_PROMPT)
  const sections = texts.flatMap(text => text.split(/^## /m).slice(1))
  for (const { id, question, answer } of FAQ) {
    const matches = sections.filter(section => section.startsWith(question + '\n'))
    expect(matches, id).toHaveLength(1)
    expect(matches[0]?.trim(), id).toBe([question, ...answer].join('\n\n'))
  }
})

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

it('две вкладки с Web Locks создают одну базу', async () => {
  let queue = Promise.resolve()
  const request = vi.fn((_key: string, run: () => Promise<void>) => (queue = queue.then(run)))
  vi.stubGlobal('navigator', { locks: { request } })
  try {
    const { call, pages } = portal()
    await Promise.all([installExtras('test', call, '11', true, 'https://bank.test/api/b24/events'), installExtras('test', call, '11', true, 'https://bank.test/api/b24/events')])
    expect(request).toHaveBeenCalledTimes(2)
    expect(pages).toHaveLength(4)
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
    const check = expect(installExtras('test', call, null, true, '')).rejects.toThrow('timeout')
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

it('каждая подсказка ведёт именно к статье со своим ответом', async () => {
  const { call, pages } = portal()
  await publishGuide(call)
  pages.forEach((page, i) => {
    page.id = i + 1
  })
  for (const entry of FAQ) {
    const index = pages.findIndex(page => String(page.markdown).includes(entry.question))
    expect(await guidePath(call, entry.id)).toBe(`/note/document/${index + 1}/`)
  }
  await expect(guidePath(call, '../settings')).rejects.toThrow()
  pages.push({ ...pages[0], id: 99 })
  expect(await guidePath(call, '')).toBe('/note/document/1/')
  pages.pop()
  pages[0]!.id = '../settings'
  await expect(guidePath(call, '')).rejects.toThrow()
})

it.each([
  ['BITRIX_REST_V3_EXCEPTION_ENTITYNOTFOUNDEXCEPTION', true],
  ['BITRIX_REST_V3_EXCEPTION_ACCESSDENIEDEXCEPTION', false]
] as const)('обрабатывает ответ SDK о коллекции %s', async (code, deleted) => {
  const { call, options, pages } = portal()
  options.cb_note_collection = '8'
  const make = async ({ method, params }: { method: string, params: Record<string, unknown> }) => {
    if (method === 'note.document.tree.list') {
      return { isSuccess: false, getData: () => null, getErrors: () => [{ code }] }
    }
    const result = await call(method, params)
    return { isSuccess: true, getData: () => ({ result }) }
  }
  const api = { call: { make } }
  const setRestrictionManagerParams = vi.fn(async () => {})
  const getHttpClient = () => ({ getRestrictionManagerParams: () => ({ maxRetries: 3 }), setRestrictionManagerParams })
  const publish = publishGuide(installCall({ getHttpClient, actions: { v2: api, v3: api } } as never))
  if (deleted) await publish
  else await expect(publish).rejects.toThrow('note.document.tree.list')
  expect(options.cb_note_collection).toBe(deleted ? '27' : '8')
  expect(pages).toHaveLength(deleted ? 4 : 0)
  if (deleted) {
    expect(setRestrictionManagerParams).toHaveBeenNthCalledWith(1, { maxRetries: 1 })
    expect(setRestrictionManagerParams).toHaveBeenLastCalledWith({ maxRetries: 3 })
  }
})

it('сохраняет переименование и правки, доставляет новую редакцию по ID', async () => {
  const { call, pages } = portal()
  await publishGuide(call)
  const article = articles[0]!
  const original = article.markdown
  pages[0]!.title = 'Наша инструкция'
  try {
    article.markdown += ' Новое'
    await publishGuide(call)
    expect(pages[0]?.markdown).toBe(article.markdown)
    expect(await guidePath(call, '')).toBe('/note/document/1/')
    pages[0]!.markdown = 'Редакция клиента'
    article.markdown += ' Ещё'
    await publishGuide(call)
    expect(pages[0]?.markdown).toBe('Редакция клиента')
    expect(pages).toHaveLength(4)
  } finally {
    article.markdown = original
  }
})

it('обновляет старую установку и продолжает после потери подтверждения записи', async () => {
  const { call, pages, options } = portal()
  await publishGuide(call)
  delete options.cb_note_upload
  const article = articles[0]!
  const original = article.markdown
  try {
    article.markdown = 'Обновление 1'
    await publishGuide(call)
    expect(pages[0]?.markdown).toBe(article.markdown)
    article.markdown = 'Обновление 2'
    let changed = false
    await expect(publishGuide(async (method, params) => {
      if (method === 'app.option.set' && changed) throw new Error('timeout')
      if (method === 'note.document.content.edit') changed = true
      return call(method, params)
    })).rejects.toThrow('timeout')
    article.markdown = 'Обновление 3'
    await publishGuide(call)
    expect(pages[0]?.markdown).toBe(article.markdown)
    expect(pages).toHaveLength(4)
  } finally {
    article.markdown = original
  }
})

it('после потери ответа при создании базы не создаёт вторую', async () => {
  const { call, options } = portal()
  const interrupted: InstallCall = async (method, params) => {
    if (method === 'profile') return { ADMIN: true }
    if (method === 'scope') return ['note'] as unknown as Record<string, unknown>
    const response = await call(method, params)
    if (method === 'note.collection.add') throw new Error('timeout')
    return response
  }
  await expect(finishGuide('portal', interrupted)).rejects.toThrow('timeout')
  expect(options.cb_note_collection).toBe('creating')
  await expect(finishGuide('portal', interrupted)).rejects.toThrow('check-collection')
  expect(call.mock.calls.filter(([method]) => method === 'note.collection.add')).toHaveLength(1)
})

it('после явного запрета создания можно повторить, сверяет фактическое наличие статей', async () => {
  const { call, options, pages } = portal()
  let deny = true
  const admin: InstallCall = async (method, params) => {
    if (method === 'profile') return { ADMIN: true }
    if (method === 'scope') return ['note'] as unknown as Record<string, unknown>
    if (method === 'note.collection.add' && deny) throw new Error('creation-denied')
    return call(method, params)
  }
  await expect(finishGuide('portal', admin)).rejects.toThrow('creation-denied')
  expect(options.cb_note_collection).toBe('retry')
  deny = false
  await finishGuide('portal', admin)
  expect(pages).toHaveLength(4)
  pages.pop()
  await finishGuide('portal', admin)
  expect(pages).toHaveLength(4)
  expect(call.mock.calls.filter(([method]) => method === 'note.collection.add')).toHaveLength(1)
})

it('распознаёт только явный отказ REST v3 в создании базы', async () => {
  const make = vi.fn(() => ({
    isSuccess: false,
    getData: () => null,
    getErrors: () => [{ code: 'BITRIX_REST_V3_EXCEPTION_ACCESSDENIEDEXCEPTION' }]
  }))
  const call = installCall({ actions: { v3: { call: { make } } }, getHttpClient: () => undefined } as never)
  await expect(call('note.collection.add', {})).rejects.toThrow('creation-denied')
})
