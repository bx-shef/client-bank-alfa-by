import type { B24Frame } from '@bxshefby/b24jssdk'
import { FAQ, FAQ_INTRO } from './faq'
import { buildBotSendCall } from './b24BotRegister'

export const GUIDE_NAME = 'Импорт выписки в CRM'
const collectionKey = 'cb_note_collection'
const welcomeKey = 'cb_bot_welcome'
const help = (...ids: string[]) => ids.map((id) => {
  const entry = FAQ.find(item => item.id === id)!
  return ['## ' + entry.question, ...entry.answer].join('\n\n')
}).join('\n\n')

/** Только публичная справка. В Note не попадают реквизиты, настройки и данные портала. */
export const articles = [
  {
    title: 'Как загрузить выписку и передать ссылку коллеге',
    markdown: [FAQ_INTRO,
      '1. Выгрузите выписку за нужный период в интернет-банке.\n2. Откройте «Загрузка выписки» в приложении и выберите файл. Сверьте операции в предпросмотре, нажмите «Записать в CRM» и дождитесь обработки. Проверьте результат обработки в CRM.\n3. Чтобы поручить импорт коллеге, на главной найдите «Ссылка на импорт для сотрудника». Нажмите «Скопировать ссылку» и отправьте её в личный чат. Коллеге нужен доступ к приложению.',
      help('file-formats', 'access', 'volume')].join('\n\n')
  },
  {
    title: 'Как подключить банк и настроить уведомления',
    markdown: ['В настройках откройте «Подключение банка» → «Добавить подключение». Выберите банк и владельца счёта. Проверьте имя и нажмите «Отправить инструкцию». Не пересылайте ключи и пароли в чат.',
      'В разделе «Уведомления в чат» выберите чаты по названию и сохраните настройки. Для общего чата выберите его и для приходов, и для расходов. Без чата включённые направления продолжают обрабатываться в CRM. Для ошибок есть отдельное поле.',
      help('many-accounts', 'one-portal', 'pause-gap')].join('\n\n')
  },
  {
    title: 'Где искать платежи и как проверить контрагента',
    markdown: help('smart-process', 'registry-history', 'my-company', 'no-client', 'exclusions')
  },
  {
    title: 'Что делать, если операции пропали или повторились',
    markdown: [help('not-working', 'erased-returned', 'auto-erase'),
      '## Как обратиться в поддержку',
      'На главной или на странице загрузки откройте «Написать в поддержку». Укажите время, шаги и текст ошибки без банковских реквизитов. Проверьте почту для ответа и согласие на передачу данных. Не прикладывайте выписку, пароли или ключи.'].join('\n\n')
  }
]

type Data = Record<string, unknown>
export type InstallCall = (method: string, params: Data) => Promise<Data>

const missingCollection = 'BITRIX_REST_V3_EXCEPTION_ENTITYNOTFOUNDEXCEPTION'

export function installCall(frame: B24Frame): InstallCall {
  return async (method, params) => {
    const api = method.startsWith('note.') ? frame.actions.v3 : frame.actions.v2
    const response = await api.call.make<Data>({ method, params })
    const result = response.getData()?.result
    if (!response.isSuccess || !result) {
      const errors = Array.from(response.getErrors?.() ?? [])
      if (errors.length === 1 && (errors[0] as { code?: unknown })?.code === missingCollection) throw new Error(missingCollection)
      throw new Error(method)
    }
    return result
  }
}

/** Привязка к коллекции своей установки. Не ищем по общему названию и не переписываем клиентские статьи. */
export async function publishGuide(call: InstallCall) {
  const options = await call('app.option.get', {})
  let collectionId = Number(options[collectionKey])
  let tree: Data = { items: [] }
  let create = !(collectionKey in options)
  if (!create) {
    if (!Number.isSafeInteger(collectionId) || collectionId <= 0) throw new Error(collectionKey)
    try {
      tree = await call('note.document.tree.list', { collectionId })
    } catch (error) {
      // Только явное отсутствие коллекции. При потере доступа создавать вторую базу нельзя.
      if (!(error instanceof Error) || error.message !== missingCollection) throw error
      create = true
    }
  }
  if (create) {
    const created = await call('note.collection.add', { fields: { name: GUIDE_NAME } })
    collectionId = Number((created.item as Data)?.id)
    if (!Number.isSafeInteger(collectionId) || collectionId <= 0) throw new Error('note.collection.add')
    await call('app.option.set', { options: { [collectionKey]: String(collectionId) } })
  }
  if (!Array.isArray(tree.items) || tree.truncated || tree.items.some(item => typeof item?.title !== 'string')) throw new Error('note.document.tree.list')
  const titles = new Set(tree.items.map(item => item.title))
  for (const article of articles) {
    if (!titles.has(article.title)) await call('note.document.add', { fields: { collectionId, ...article } })
  }
}

export const greeting = 'Здравствуйте! Я бот «Импорт выписки». Сообщаю о поступлениях, расходах и ошибках импорта в CRM. Откройте приложение, чтобы загрузить выписку. В настройках выберите отдельные чаты для уведомлений и ошибок. Я не читаю ответы. Не отправляйте мне выписки, ключи или пароли.'

/** Пишем только установившему администратору, один раз на зарегистрированного бота. */
export async function greetInstaller(call: InstallCall, botId: string) {
  const options = await call('app.option.get', {})
  if (String(options[welcomeKey]) === botId) return
  const profile = await call('profile', {})
  const recipient = String(profile.ID ?? '')
  if (!new Set<unknown>([true, 'Y', 1, '1']).has(profile.ADMIN) || !/^[1-9]\d*$/.test(recipient)) return
  const send = buildBotSendCall(botId, recipient, greeting)
  if (!send) return
  await call(send.method, send.params)
  await call('app.option.set', { options: { [welcomeKey]: botId } })
}

/** Не задерживать обязательный installFinish из-за необязательной справки.
 * Web Locks сериализует вкладки одного портала в браузере. После тайм-аута
 * завершаем только сохранение отметки уже начатой операции. */
export async function installExtras(domain: string, call: InstallCall, botId: string | null, note: boolean) {
  let expired = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const bounded: InstallCall = (method, params) => {
    if (expired && method !== 'app.option.set') throw new Error('timeout')
    return call(method, params)
  }
  const run = async () => {
    if (botId) await greetInstaller(bounded, botId).catch(() => console.warn('Не удалось отправить приветствие бота'))
    if (note) await publishGuide(bounded)
  }
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      expired = true
      reject(new Error('timeout'))
    }, 15000)
  })
  try {
    const locks = globalThis.navigator?.locks
    await Promise.race([locks ? locks.request('bank-install-' + domain, run) : run(), limit])
  } finally {
    clearTimeout(timer)
  }
}
