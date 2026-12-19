import { describe, expect, it, vi } from 'vitest'
import { createSettingsOverview } from '../../app/composables/useSettingsOverview'

describe('первое открытие настроек', () => {
  it('объединяет параллельные и последовательные чтения только внутри одного фрейма', async () => {
    const request = vi.fn(async () => ({ setup: { spFieldNames: ['ID'] }, bank: { accounts: [] } }))
    const initial = createSettingsOverview(request as never)
    const admin = { domain: 'test.example', token: 'one' }
    const both = await Promise.all([initial(admin), initial(admin)])
    expect(both[0]?.setup.spFieldNames).toEqual(['ID'])
    expect((await initial(admin)).bank.accounts).toEqual([])
    expect(request).toHaveBeenCalledTimes(1)
    await initial({ ...admin, token: 'two' })
    await initial({ ...admin, domain: 'other.example' })
    expect(request).toHaveBeenCalledTimes(3)
  })
})
