import type { QueryFn } from './tokenStore'
import type { QueueAlert } from './queueAlert'
import { portalHash } from './telemetryAttributes'

const reasons = {
  'admin': 'Отключил администратор',
  'operator': 'Отключил оператор',
  'uninstall': 'Приложение удалено',
  'grant-dead': 'Потерян доступ к порталу',
  'subscription': 'Истекла подписка',
  'expired': 'Удалено нерабочее подключение',
  'pending': 'Истёк срок выбора счёта'
}
type Reason = keyof typeof reasons
const automatic: Reason[] = ['grant-dead', 'subscription', 'expired', 'pending']

// Один оператор SQL. При ошибке журнала удаление также откатывается.
// Условие выбирается только из фиксированных вариантов, ключ счёта в журнал не попадает.
export function deleteWithAudit(query: QueryFn, memberId: string, reason: Reason,
  target: { id: number, key: string } | { provider: string, key: string } | null, actor?: string) {
  const condition = !target
    ? ''
    : 'id' in target
      ? ' AND id = $2 AND account_key = $3'
      : ' AND provider = $2 AND account_key = $3'
  const params = target ? [memberId, 'id' in target ? target.id : target.provider, target.key] : [memberId]
  const n = params.length
  return query(`WITH removed AS (
    DELETE FROM bank_tokens WHERE member_id = $1${condition} RETURNING id, provider
  )
  INSERT INTO bank_deletion_audit (portal_hash, provider, connection_id, reason, actor_hash)
  SELECT $${n + 1}, provider, id, $${n + 2}, $${n + 3} FROM removed RETURNING connection_id`,
  [...params, portalHash(memberId), reason, actor ? portalHash(memberId + ':' + actor) : null])
}

export async function recentDeletions(query: QueryFn) {
  const rows = await query(`SELECT portal_hash, provider, connection_id, reason, actor_hash, deleted_at
    FROM bank_deletion_audit ORDER BY deleted_at DESC, connection_id DESC LIMIT 30`)
  return rows.map(r => ({
    portal: String(r.portal_hash), provider: String(r.provider), connection: String(r.connection_id),
    reason: reasons[r.reason as Reason] ?? 'Неизвестная причина', actor: r.actor_hash, at: r.deleted_at
  }))
}

export async function deletionCounts(query: QueryFn) {
  const rows = await query(`SELECT portal_hash, reason, count(*) AS total FROM bank_deletion_audit
    WHERE deleted_at >= now() - interval '24 hours' AND reason = ANY($1::text[])
    GROUP BY portal_hash, reason`, [automatic])
  return rows.map(r => ({ portal: String(r.portal_hash), reason: r.reason as Reason, total: Number(r.total) }))
}

export function deletionAlerts(rows: Awaited<ReturnType<typeof deletionCounts>>, members: string[]): QueueAlert[] {
  const affected = new Set(rows.filter(r => automatic.includes(r.reason)).map(r => r.portal))
  if (!affected.size) return []
  const fleet = new Set([...members.map(portalHash), ...affected])
  const out: QueueAlert[] = []
  for (const reason of automatic) {
    const events = rows.filter(r => r.reason === reason)
    if (!events.length) continue
    const total = events.reduce((n, r) => n + r.total, 0)
    out.push({ kind: 'bank-removed', queue: reason, text: `${reasons[reason]}. За сутки удалено подключений: ${total}, порталов: ${events.length}. Проверьте журнал на /queues.` })
  }
  if (affected.size >= 3 && affected.size / fleet.size >= 0.2) {
    out.push({ kind: 'bank-removed', queue: 'mass', text: `СРОЧНО. Автоматическое отключение банков за сутки на ${affected.size} из ${fleet.size} порталов. Проверьте причины в /queues.` })
  }
  return out
}
