import { randomUUID } from 'node:crypto'
import { withAdvisoryLock } from './dbLock'
import { encryptSecret } from './secretCrypto'
import { resolveTelegramConfig, sendTelegramAlert } from './telegramAlert'
import type { QueryFn } from './tokenStore'

export interface HostedRequest {
  member: string
  role: 'admin' | 'employee'
  idem: string
  domain: string
  id: number
  name: string
  email: string
  summary: string
  version: string
}

/** Вызывается внутри транзакции с блокировкой по порталу. Повтор не расходует квоту. */
export async function storeHosted(query: QueryFn, entry: HostedRequest) {
  const { member, role, idem, ...contact } = entry
  await query('DELETE FROM bank_support_inbox WHERE member_id=$1 AND idem=$2 AND created_at < now() - interval \'30 days\'', [member, idem])
  const [prior] = await query('SELECT ticket FROM bank_support_inbox WHERE member_id=$1 AND idem=$2', [member, idem])
  if (prior) return { status: 200, ticket: String(prior.ticket), created: false }
  const [quota] = await query(
    'SELECT count(*) AS used FROM bank_support_inbox WHERE member_id=$1 AND sender_role=$2 AND created_at > now() - interval \'24 hours\'',
    [member, role]
  )
  if (Number(quota?.used) >= 5) return { status: 429 }
  const ticket = 'B-' + randomUUID().replaceAll('-', '').slice(0, 16).toUpperCase()
  await query(
    'INSERT INTO bank_support_inbox (ticket, member_id, sender_role, idem, payload_enc) VALUES ($1,$2,$3,$4,$5)',
    [ticket, member, role, idem, encryptSecret(JSON.stringify(contact))]
  )
  return { status: 200, ticket, created: true }
}

/** Уведомление после фиксации транзакции, без контактов и текста заявки. */
export async function acceptHosted(entry: HostedRequest) {
  const result = await withAdvisoryLock('support:' + entry.member, query => storeHosted(query, entry))
  const cfg = resolveTelegramConfig()
  if (result.created && cfg) {
    await sendTelegramAlert(cfg, 'Новое обращение ' + result.ticket + ' по shef.bankimport', fetch, 3000).catch(() => {})
  }
  return { status: result.status, ticket: result.ticket }
}
