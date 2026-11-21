import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('~/composables/useFrameAuth', () => ({
  frameAuth: () => ({ token: 'T', domain: 'portal.example' }),
  frameAuthHeaders: () => ({ 'authorization': 'Bearer T', 'x-b24-domain': 'portal.example' })
}))
const fetchMock = vi.fn()
vi.stubGlobal('$fetch', fetchMock)
afterEach(() => fetchMock.mockReset())

describe('счётчик созданных дел', () => {
  it('загружает данные портала и не подменяет отсутствующее значение нулём', async () => {
    const { useActivityImportMetrics } = await import('~/composables/useActivityImportMetrics')
    fetchMock.mockResolvedValueOnce({ counters: { created: 8 } }).mockResolvedValueOnce({ counters: {} })
    const metrics = useActivityImportMetrics()
    await metrics.load()
    expect(fetchMock).toHaveBeenCalledWith('/api/import/metrics', expect.objectContaining({ headers: expect.objectContaining({ 'x-b24-domain': 'portal.example' }) }))
    expect(metrics.created.value).toBe(8)
    await metrics.load()
    expect(metrics.created.value).toBeNull()
    expect(metrics.failed.value).toBe(false)
  })

  it('сообщает об ошибке и не оставляет старые данные', async () => {
    const { useActivityImportMetrics } = await import('~/composables/useActivityImportMetrics')
    fetchMock.mockResolvedValueOnce({ counters: { created: 8 } }).mockRejectedValueOnce(new Error('сеть'))
    const metrics = useActivityImportMetrics()
    await metrics.load()
    await metrics.load()
    expect(metrics.created.value).toBeNull()
    expect(metrics.failed.value).toBe(true)
    expect(metrics.loaded.value).toBe(true)
  })
})
