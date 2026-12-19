import { expect, it, vi } from 'vitest'
import { readFileSync, globSync } from 'node:fs'
import { deleteWithAudit, deletionAlerts } from '../server/utils/bankDeletionAudit'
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
