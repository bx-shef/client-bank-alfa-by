import { ApiVersion, type B24Frame } from '@bxshefby/b24jssdk'

export const collectionKey = 'cb_note_collection'
export const guideTopics = {
  upload: { title: 'Как загрузить выписку и передать ссылку коллеге', ids: ['file-formats', 'access', 'volume'] },
  bank: { title: 'Как подключить банк и настроить уведомления', ids: ['many-accounts', 'one-portal', 'pause-gap'] },
  crm: { title: 'Где искать платежи и как проверить контрагента', ids: ['smart-process', 'registry-history', 'my-company', 'no-client', 'exclusions'] },
  errors: { title: 'Что делать, если операции пропали или повторились', ids: ['not-working', 'erased-returned', 'auto-erase'] }
}

type Data = Record<string, unknown>
export type InstallCall = (method: string, params: Data) => Promise<Data>

export const missingCollection = 'BITRIX_REST_V3_EXCEPTION_ENTITYNOTFOUNDEXCEPTION'

export function installCall(frame: B24Frame): InstallCall {
  return async (method, params) => {
    const api = method.startsWith('note.') ? frame.actions.v3 : frame.actions.v2
    // Повтор POST после потери ответа создаст вторую базу или статью.
    // Только на время добавления в установочном фрейме ограничиваем v3 одной попыткой.
    const http = method === 'note.collection.add' || method === 'note.document.add'
      ? frame.getHttpClient(ApiVersion.v3)
      : undefined
    const previous = http?.getRestrictionManagerParams().maxRetries
    if (http) await http.setRestrictionManagerParams({ maxRetries: 1 })
    const send = async () => api.call.make<Data>({ method, params })
    const response = await send().finally(async () => {
      if (http && previous !== undefined) await http.setRestrictionManagerParams({ maxRetries: previous })
    })
    const result = response.getData()?.result
    if (!response.isSuccess || !result) {
      const errors = Array.from(response.getErrors?.() ?? [])
      if (errors.length === 1 && (errors[0] as { code?: unknown })?.code === missingCollection) throw new Error(missingCollection)
      if (method === 'note.collection.add' && errors.length === 1
        && (errors[0] as { code?: unknown })?.code === 'BITRIX_REST_V3_EXCEPTION_ACCESSDENIEDEXCEPTION') throw new Error('creation-denied')
      throw new Error(method)
    }
    return typeof result === 'object' ? result : {}
  }
}

export function guideBinding(options: Data, collectionId: number, title: string) {
  const topic = Object.entries(guideTopics).find(([, entry]) => entry.title === title)
  if (!topic) throw new Error('topic')
  const key = 'cb_note_' + topic[0]
  const raw = options[key]
  if (raw === undefined) return { key }
  const [collection, id, digest, pending] = String(raw).split(':')
  if (collection !== String(collectionId)) return { key }
  if (!Number.isSafeInteger(Number(id)) || Number(id) <= 0 || !digest) throw new Error(key)
  return { key, id: Number(id), digest, pending }
}

// Читаем только коллекцию этой установки с правами текущего сотрудника.
export async function guidePath(call: InstallCall, anchor: string): Promise<string> {
  const topic = anchor
    ? Object.values(guideTopics).find(item => item.ids.includes(anchor))
    : guideTopics.upload
  if (!topic) throw new Error('topic')
  const options = await call('app.option.get', {})
  const collectionId = Number(options[collectionKey])
  if (!Number.isSafeInteger(collectionId) || collectionId <= 0) throw new Error(collectionKey)
  const tree = await call('note.document.tree.list', { collectionId })
  if (!Array.isArray(tree.items) || tree.truncated) throw new Error('tree')
  const binding = guideBinding(options, collectionId, topic.title)
  const matches = tree.items.filter(item => binding.id ? item?.id === binding.id : item?.title === topic.title)
  const id = matches[0]?.id
  if (matches.length !== 1 || !Number.isSafeInteger(id) || id <= 0) throw new Error('document')
  return `/note/document/${id}/`
}

// Состояние общее для портала. Сотруднику не нужно право на чтение чужих статей,
// чтобы отличить незавершённую публикацию от ограничения доступа к готовой базе.
export function guideComplete(options: Data): boolean {
  const collection = Number(options[collectionKey])
  if (!Number.isSafeInteger(collection) || collection <= 0) return false
  const ids = new Set<number>()
  for (const topic of Object.values(guideTopics)) {
    let binding
    try {
      binding = guideBinding(options, collection, topic.title)
    } catch {
      return false
    }
    if (!binding.id || binding.pending || !/^(custom|[a-f0-9]{64})$/.test(binding.digest ?? '')) return false
    ids.add(binding.id)
  }
  return ids.size === Object.keys(guideTopics).length
}

export async function guideVerified(call: InstallCall, options: Data): Promise<boolean> {
  if (!guideComplete(options)) return false
  const collectionId = Number(options[collectionKey])
  const tree = await call('note.document.tree.list', { collectionId })
  const items = tree.items
  if (!Array.isArray(items) || tree.truncated) throw new Error('tree')
  const ids = new Set(items.map(item => item?.id))
  return Object.values(guideTopics).every(topic => ids.has(guideBinding(options, collectionId, topic.title).id))
}
