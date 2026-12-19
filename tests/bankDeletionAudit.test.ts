import { expect, it, vi } from 'vitest'
import { readFileSync, globSync } from 'node:fs'
import { deleteWithAudit, deletionAlerts, deliverDeletions } from '../server/utils/bankDeletionAudit'
import { portalHash } from '../server/utils/telemetryAttributes'

it('записывает только удалённые подключения и не сохраняет номер счёта или ID сотрудника', async () => {
  const query = vi.fn(async (_sql: string, _params?: unknown[]) => [])
  await deleteWithAudit(query, 'portal', 'admin', { id: 5, key: 'IBAN' }, 'employee')
  const [sql, params] = query.mock.calls[0]!
  expect(sql).toContain('account_key = $3 RETURNING id, provider')
  expect(sql.split('INSERT INTO')[1]).not.toMatch(/account_key|member_id|token/)
  expect(params).toEqual(['portal', 5, 'IBAN', portalHash('portal'), 'admin', portalHash('portal:employee')])
})

it('не допускает обхода журнала удалений в серверном коде', () => {
  const writers = globSync('server/**/*.ts').filter(f => /delete\s+from\s+bank_tokens\b/i.test(readFileSync(f, 'utf8')))
  expect(writers).toEqual(['server/utils/bankDeletionAudit.ts'])
})

it('молчит при явном отключении и предупреждает при автоматическом, в том числе при пустом флоте', () => {
  const entry = { portal: portalHash('one'), total: 2 }
  for (const reason of ['admin', 'operator', 'uninstall'] as const) {
    expect(deletionAlerts([{ ...entry, reason }], [])).toEqual([])
  }
  for (const reason of ['expired', 'subscription', 'pending', 'grant-dead'] as const) {
    expect(deletionAlerts([{ ...entry, reason }], [])[0]?.queue).toBe(reason)
  }
  const rows = ['one', 'two', 'three'].map(p => ({ portal: portalHash(p), reason: 'expired' as const, total: 1 }))
  const members = Array.from({ length: 12 }, (_, i) => String(i))
  expect(deletionAlerts(rows, [...members, 'one']).map(a => a.queue)).toEqual(['expired', 'mass'])
  expect(deletionAlerts(rows, [...members, 'other']).map(a => a.queue)).toEqual(['expired'])
})

it('подтверждает только доставленную партию, новые события той же причины не теряются', async () => {
  const push = vi.fn().mockResolvedValueOnce(false).mockResolvedValue(true)
  const query = vi.fn().mockResolvedValue([])
  for (const audit_id of [1, 1, 2]) {
    query.mockResolvedValueOnce([{ audit_id, deleted_at: '2026-09-10T13:00:00Z', portal_hash: 'hash', reason: 'expired' }])
    await deliverDeletions(query, [], push, vi.fn())
  }
  expect(push).toHaveBeenCalledTimes(3)
  expect(push).toHaveBeenCalledWith(expect.stringContaining('2026-09-10T13:00:00'))
  expect(query.mock.calls.filter(([sql]) => sql.includes('SET notified_at')).map(([, ids]) => ids)).toEqual([[[1]], [[2]]])
})
