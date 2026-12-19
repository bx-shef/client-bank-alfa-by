import { createHash } from 'node:crypto'
import { B24_CHAT_BOT } from '../../app/config/b24'
import { appTokenVerdict } from '../../app/utils/b24Events'
import { buildBotSendCall } from '../../app/utils/b24BotRegister'
import type { RestCall } from './companyLookup'

export const BOT_GREETING = 'Здравствуйте! Я бот «Импорт выписки». Сообщаю о поступлениях, расходах и ошибках импорта в CRM. Администратор выбирает чаты в настройках приложения, в разделе «Уведомления в чат». Команд нет, на сообщения я не отвечаю. Инструкции доступны в разделе «Справка» приложения. Не отправляйте сюда выписки, ключи или пароли.'

interface JoinDeps {
  token: (member: string) => Promise<string>
  claim: (key: string, seconds: number) => Promise<boolean>
  portal: (member: string) => Promise<RestCall | null>
  resolve: (member: string, call: RestCall, expectedId: string) => Promise<string | null>
}

/** Только приглашение нашего бота. Не используем вложенные OAuth-данные или URL из события. */
export async function handleBotJoin(payload: Record<string, unknown>, deps: JoinDeps): Promise<number> {
  if (payload.event !== 'ONIMBOTV2JOINCHAT') return 200
  const auth = payload.auth as Record<string, unknown> | undefined
  const data = payload.data as Record<string, unknown> | undefined
  const bot = data?.bot as Record<string, unknown> | undefined
  const member = String(auth?.member_id ?? '').trim()
  const dialog = String(data?.dialogId ?? '')
  const id = String(bot?.id ?? '')
  if (bot?.code !== B24_CHAT_BOT.code) return 200
  if (!member || !/^(?:chat)?[1-9]\d*$/.test(dialog) || !/^[1-9]\d*$/.test(id)) return 400
  const verdict = appTokenVerdict({
    isInstall: false,
    incoming: typeof auth?.application_token === 'string' ? auth.application_token : '',
    storedToken: await deps.token(member)
  })
  if (verdict !== 'accept') return verdict === 'unconfigured' ? 503 : 403

  // Уведомления онлайн. Не рассылать приветствия по старым запросам после истечения ключа Redis.
  const ts = Number(payload.ts)
  const age = Math.floor(Date.now() / 1000) - ts
  if (!Number.isSafeInteger(ts) || age > 300 || age < -60) return 400
  const call = await deps.portal(member)
  if (!call) return 503
  if (await deps.resolve(member, call, id) !== id) return 403
  const key = createHash('sha256').update(JSON.stringify([member, id, dialog, ts])).digest('hex')
  if (!await deps.claim('bot-join:' + key, 361)) return 200
  const send = buildBotSendCall(id, dialog, BOT_GREETING)
  if (!send) return 400
  // Бот уже приглашён. Не вступать заново и не отправлять от имени сотрудника при отказе.
  await call(send.method, send.params)
  return 200
}
