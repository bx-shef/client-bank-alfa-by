import { describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { resolveCompanyTitles } from '../server/utils/recentOperationsTitles'
import type { ShownOperation } from '../app/utils/recentOperations'

// Названия компаний для «куда записано» (#795). Вынесено из роута после ревью #803: пропуск
// подстановки в роуте проходил весь набор зелёным.

function op(crm: ShownOperation['crm']): ShownOperation {
  return {
    account: 'BY01', docId: 'd', direction: 'credit', amount: 1, currency: 'BYN', purpose: '',
    acceptDate: '2026-11-01', counterparty: { name: '', unp: '', account: '' }, crm
  }
}

describe('resolveCompanyTitles', () => {
  it('подставляет названия, сопоставляя числовой id ответа со строковым', async () => {
    const call = vi.fn(async () => ({ result: { items: [{ id: 7, title: 'ООО Ромашка' }] } }))
    const out = await resolveCompanyTitles(call, [op({ kind: 'client', companyId: '7', companyName: '' }), op({ kind: 'unmatched' })])
    expect(out.map(o => o.crm)).toEqual([
      { kind: 'client', companyId: '7', companyName: 'ООО Ромашка' },
      { kind: 'unmatched' }
    ])
    expect(call).toHaveBeenCalledTimes(1)
  })

  it('нет опознанных плательщиков — в портал не ходим', async () => {
    const call = vi.fn(async () => ({}))
    await resolveCompanyTitles(call, [op({ kind: 'unmatched' }), op(undefined)])
    expect(call).not.toHaveBeenCalled()
  })

  it('портал отказал — операции остаются, просто без имён', async () => {
    const call = vi.fn(async () => {
      throw new Error('ACCESS_DENIED')
    })
    const out = await resolveCompanyTitles(call, [op({ kind: 'client', companyId: '7', companyName: '' })])
    expect(out).toHaveLength(1)
    expect(out[0]!.crm).toEqual({ kind: 'client', companyId: '7', companyName: '' })
  })

  it('роут подставляет названия через эту функцию', () => {
    const route = readFileSync(join(import.meta.dirname, '..', 'server/api/import/operations.get.ts'), 'utf8')
    expect(route).toMatch(/operations\s*=\s*await resolveCompanyTitles\(call,/)
  })
})
