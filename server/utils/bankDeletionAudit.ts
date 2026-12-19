import type { QueryFn } from './tokenStore'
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
    FROM bank_deletion_audit WHERE deleted_at >= now() - interval '90 days' ORDER BY deleted_at DESC, connection_id DESC LIMIT 30`)
  return rows.map(r => ({
    portal: String(r.portal_hash), provider: String(r.provider), connection: String(r.connection_id),
    reason: reasons[r.reason as Reason] ?? 'Неизвестная причина', actor: r.actor_hash, at: r.deleted_at
  }))
}

type Group = { portal: string, reason: Reason, total: number }

export function deletionAlerts(rows: Group[], members: string[], day?: string[]) {
  const affected = new Set(day ?? rows.filter(r => automatic.includes(r.reason)).map(r => r.portal))
  const fleet = new Set([...members.map(portalHash), ...affected])
  const out: { queue: string, text: string }[] = []
  for (const reason of automatic) {
    const events = rows.filter(r => r.reason === reason)
    if (!events.length) continue
    const total = events.reduce((n, r) => n + r.total, 0)
    const portals = new Set(events.map(r => r.portal)).size
    out.push({ queue: reason, text: `${reasons[reason]}. Удалено подключений: ${total}, порталов: ${portals}.` })
  }
  if (out.length && affected.size >= 3 && affected.size / fleet.size >= 0.2) {
    out.push({ queue: 'mass', text: `СРОЧНО. Автоматическое отключение банков за сутки на ${affected.size} из ${fleet.size} порталов.` })
  }
  return out
}

// Событие удаления необратимо. Оно не должно закрываться сообщением о восстановлении.
// Конкурирующие процессы не заберут одну партию. При сбое повторим через пять минут.
export async function deliverDeletions(query: QueryFn, members: string[], push: (text: string) => Promise<boolean>, warn: (text: string) => void, url?: string | null) {
  const rows = await query(`WITH oldest AS (
    SELECT min(deleted_at) AS start_at FROM bank_deletion_audit
    WHERE notified_at IS NULL AND reason = ANY($1::text[])
      AND (claimed_at IS NULL OR claimed_at < now() - interval '5 minutes')
      AND deleted_at >= now() - interval '90 days'
  ), batch AS (
    SELECT audit_id FROM bank_deletion_audit
    WHERE notified_at IS NULL AND reason = ANY($1::text[])
      AND (claimed_at IS NULL OR claimed_at < now() - interval '5 minutes')
      AND deleted_at >= (SELECT start_at FROM oldest)
      AND deleted_at < (SELECT start_at FROM oldest) + interval '24 hours'
    ORDER BY deleted_at, audit_id LIMIT 1000 FOR UPDATE SKIP LOCKED
  )
  UPDATE bank_deletion_audit a SET claimed_at = now() FROM batch
  WHERE a.audit_id = batch.audit_id RETURNING a.audit_id, a.portal_hash, a.reason, a.deleted_at`, [automatic])
  if (!rows.length) return
  const times = rows.map(r => new Date(String(r.deleted_at)).getTime())
  const start = new Date(Math.min(...times)).toISOString()
  const end = new Date(Math.max(...times)).toISOString()
  const day = await query(`SELECT DISTINCT portal_hash FROM bank_deletion_audit
    WHERE deleted_at > (SELECT max(deleted_at) FROM bank_deletion_audit WHERE audit_id = ANY($2::bigint[])) - interval '24 hours'
      AND deleted_at <= (SELECT max(deleted_at) FROM bank_deletion_audit WHERE audit_id = ANY($2::bigint[]))
      AND reason = ANY($1::text[])`, [automatic, rows.map(r => r.audit_id)])
  const alerts = deletionAlerts(rows.map(r => ({ portal: String(r.portal_hash), reason: r.reason as Reason, total: 1 })),
    members, day.map(r => String(r.portal_hash)))
  const text = ['⚠️ shef.bankimport. Автоматические отключения банков', start === end ? start : `${start} — ${end}`, ...alerts.map(a => a.text), url ?? 'Проверьте журнал на /queues.'].join('\n')
  warn(text)
  if (await push(text)) {
    await query('UPDATE bank_deletion_audit SET notified_at = now() WHERE audit_id = ANY($1::bigint[])', [rows.map(r => r.audit_id)])
  }
}
