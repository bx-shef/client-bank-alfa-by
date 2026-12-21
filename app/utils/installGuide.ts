import { collectionKey, guideBinding, guideVerified, guideTopics, missingCollection, type InstallCall } from './noteGuide'
import { FAQ, FAQ_INTRO } from './faq'
import { buildBotProfileUpdateCall } from './b24BotRegister'
import { B24_CHAT_BOT } from '../config/b24'
import { BOT_AVATAR_BASE64 } from '../config/botAvatar'

export const GUIDE_NAME = 'Импорт выписки в CRM'
type Data = Record<string, unknown>
const help = (...ids: string[]) => ids.map((id) => {
  const entry = FAQ.find(item => item.id === id)!
  return ['## ' + entry.question, ...entry.answer].join('\n\n')
}).join('\n\n')

/** Только публичная справка. В Note не попадают реквизиты, настройки и данные портала. */
export const articles = [
  {
    title: guideTopics.upload.title,
    markdown: [FAQ_INTRO,
      '1. Выгрузите выписку за нужный период в интернет-банке.\n2. Откройте «Загрузка выписки» в приложении и выберите файл. Сверьте операции в предпросмотре, нажмите «Записать в CRM» и дождитесь обработки. Проверьте результат обработки в CRM.\n3. Чтобы поручить импорт коллеге, на главной найдите «Импорт для сотрудника». Нажмите «Скопировать ссылку» и отправьте её в личный чат. Коллеге нужен доступ к приложению.',
      help(...guideTopics.upload.ids)].join('\n\n')
  },
  {
    title: guideTopics.bank.title,
    markdown: ['В настройках откройте «Подключение банка» → «Добавить подключение». Выберите банк и владельца счёта. Проверьте имя и нажмите «Отправить инструкцию». Не пересылайте ключи и пароли в чат.',
      'В разделе «Уведомления в чат» выберите чаты по названию и сохраните настройки. Для общего чата выберите его и для приходов, и для расходов. Без чата включённые направления продолжают обрабатываться в CRM. Для ошибок есть отдельное поле.',
      help(...guideTopics.bank.ids)].join('\n\n')
  },
  {
    title: guideTopics.crm.title,
    markdown: help(...guideTopics.crm.ids)
  },
  {
    title: guideTopics.errors.title,
    markdown: [help(...guideTopics.errors.ids),
      '## Как активировать лицензию',
      'Администратор открывает «Настройки → Лицензия», сверяет портал и читает соглашение. Введите ключ, отметьте согласие и нажмите «Активировать лицензию». Дождитесь статуса «Лицензия действует». Для замены нажмите «Сменить ключ».',
      '## Как обратиться в поддержку',
      'На главной или на странице загрузки откройте «Написать в поддержку». Укажите время, шаги и текст ошибки без банковских реквизитов. Проверьте почту для ответа и согласие на передачу данных. Не прикладывайте выписку, пароли или ключи. Сохраните номер S-. Если ответа нет, повторите в том же окне с тем же текстом и почтой.'].join('\n\n')
  }
]

// Отпечатки текстов из #850, #853, #855 и #856 до появления привязок по ID.
const previousTexts: Record<string, string[]> = {
  cb_note_upload: [
    '28ba08c401ced70255f73040304adb40ef47c91aca8955bb8947bf1fd083cc0c',
    '5e68ecfd0dda5a1f7b20adac92d615a4240784e545453a7033ad89f82530444b'
  ],
  cb_note_bank: [
    'ac6160118fb6a875bbc4ff7f24ecda43ce8a4555387bcbdfee3a56b3c7a9e429'
  ],
  cb_note_crm: [
    '280411e22bb9ecffd0f1fc268dc6d4e75f402a89b0b583ea179cc19baeca7364',
    'bc30798a4ca740ae6c8fb59f9f0ed896710e7e28f0149d571bf7482a856cf1f4'
  ],
  cb_note_errors: [
    '132379897f9f7d65892084d63ba69f3fa89b3a43e345f146af6df39f4db1a143',
    '94c358c3c110f715e1336fafa8b72d28e1e8d0a26a5ac586c480572e8b23dca1',
    'aa99809193cedad294708ae373cef3ed996c7071b16a503aff67bdb7c58c08c3'
  ]
}

async function revision(markdown: string) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(markdown))
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('')
}

/** Привязка к коллекции своей установки. Не ищем по общему названию и не переписываем клиентские статьи. */
export async function publishGuide(call: InstallCall, repair = false) {
  const options = await call('app.option.get', {})
  let collectionId = Number(options[collectionKey])
  let tree: Data = { items: [] }
  let create = !(collectionKey in options) || options[collectionKey] === 'retry'
  if (!create) {
    if (!Number.isSafeInteger(collectionId) || collectionId <= 0) throw new Error(collectionKey)
    try {
      tree = await call('note.document.tree.list', { collectionId })
    } catch (error) {
      // Только явное отсутствие коллекции. При потере доступа создавать вторую базу нельзя.
      if (repair || !(error instanceof Error) || error.message !== missingCollection) throw error
      create = true
    }
  }
  if (create) {
    // Если ответ потеряется, новая попытка должна остановиться до сверки с администратором.
    if (repair) await call('app.option.set', { options: { [collectionKey]: 'creating' } })
    const created = await call('note.collection.add', { fields: { name: GUIDE_NAME } }).catch(async (error) => {
      if (repair && error instanceof Error && error.message === 'creation-denied') {
        await call('app.option.set', { options: { [collectionKey]: 'retry' } })
      }
      throw error
    })
    collectionId = Number((created.item as Data)?.id)
    if (!Number.isSafeInteger(collectionId) || collectionId <= 0) throw new Error('note.collection.add')
    await call('app.option.set', { options: { [collectionKey]: String(collectionId) } })
  }
  if (!Array.isArray(tree.items) || tree.truncated || tree.items.some(item => typeof item?.title !== 'string')) throw new Error('note.document.tree.list')
  for (const article of articles) {
    const binding = guideBinding(options, collectionId, article.title)
    const bound = binding.id && tree.items.find(item => item.id === binding.id)
    const matches = tree.items.filter(item => item.title === article.title)
    if (!bound && matches.length > 1) throw new Error('ambiguous document')
    let id = (bound || matches[0])?.id
    const digest = await revision(article.markdown)
    if (!bound && !matches.length) {
      const added = await call('note.document.add', { fields: { collectionId, ...article } })
      id = (added.item as Data)?.id
    } else if (bound && binding.digest === digest && !binding.pending) {
      continue
    } else {
      if (!Number.isSafeInteger(id) || id <= 0) throw new Error('document')
      const { item } = await call('note.document.content.get', { id }) as { item: Data }
      if (item?.id !== id || typeof item.markdown !== 'string') throw new Error('document content')
      const current = await revision(item.markdown)
      if (item.lossless !== true || (current !== digest && !previousTexts[binding.key]?.includes(current)
        && !(bound && (binding.digest === current || binding.pending === current)))) {
        // Сохраняем привязку, но не считаем текст клиента поставленной версией.
        await call('app.option.set', { options: { [binding.key]: [collectionId, id, 'custom'].join(':') } })
        continue
      }
      if (current !== digest) {
        // Запоминаем обе редакции до запроса. При потере ответа любая из них допустима.
        await call('app.option.set', { options: { [binding.key]: [collectionId, id, current, digest].join(':') } })
        await call('note.document.content.edit', { id, edits: [{ old: item.markdown, new: article.markdown }] })
      }
    }
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error('document')
    await call('app.option.set', { options: { [binding.key]: [collectionId, id, digest].join(':') } })
  }
}

// Регистрация по code не меняет существующего бота. Включаем доставку событий и при переустановке.
async function subscribeBot(call: InstallCall, id: string, url: string) {
  if (!url.startsWith('https://')) throw new Error('HTTPS')
  const update = buildBotProfileUpdateCall(id, B24_CHAT_BOT, BOT_AVATAR_BASE64)
  if (!update) throw new Error('botId')
  const fields = { eventMode: 'webhook', webhookUrl: url }
  try {
    await call(update.method, { ...update.params, fields: { ...update.params.fields as Data, ...fields } })
  } catch {
    // Портал может отклонить картинку. События нужны и в этом случае.
    await call(update.method, { botId: Number(id), fields })
  }
}

/** Не задерживать обязательный installFinish из-за необязательной справки.
 * Web Locks сериализует вкладки одного портала в браузере. После тайм-аута
 * завершаем только сохранение отметки уже начатой операции. */
export async function installExtras(domain: string, call: InstallCall, botId: string | null, note: boolean, url: string) {
  let expired = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const bounded: InstallCall = (method, params) => {
    if (expired && method !== 'app.option.set') throw new Error('timeout')
    return call(method, params)
  }
  const run = async () => {
    const results = await Promise.allSettled([
      botId ? subscribeBot(bounded, botId, url) : undefined,
      note ? publishGuide(bounded) : undefined
    ])
    if (results.some(r => r.status === 'rejected')) throw new Error('setup')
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

// Доустановка внутри действующего приложения. Не запускает installFinish,
// регистрацию событий, создание смарт-процессов или настройку банков.
export async function finishGuide(domain: string, call: InstallCall) {
  const run = async () => {
    const profile = await call('profile', {})
    if (profile.ADMIN !== true) throw new Error('admin')
    const options = await call('app.option.get', {})
    if (await guideVerified(call, options)) return
    if (options[collectionKey] === 'creating') throw new Error('check-collection')
    const scopes = await call('scope', {})
    if (!Array.isArray(scopes) || !scopes.includes('note')) throw new Error('note-scope')
    await publishGuide(call, true)
    if (!await guideVerified(call, await call('app.option.get', {}))) throw new Error('incomplete')
  }
  const locks = globalThis.navigator?.locks
  return locks ? locks.request('bank-install-' + domain, run) : run()
}
