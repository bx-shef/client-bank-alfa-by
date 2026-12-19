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
      throw new Error(method)
    }
    return typeof result === 'object' ? result : {}
  }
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
  const matches = tree.items.filter(item => item?.title === topic.title)
  const id = matches[0]?.id
  if (matches.length !== 1 || !Number.isSafeInteger(id) || id <= 0) throw new Error('document')
  return `/note/document/${id}/`
}
