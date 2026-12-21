import { afterEach, expect, it, vi } from 'vitest'
import { supportProof } from '../server/utils/supportProof'

const redis = vi.hoisted(() => ({ set: vi.fn(), del: vi.fn(), disconnect: vi.fn() }))
vi.mock('ioredis', () => ({ Redis: class {
  set = redis.set
  del = redis.del
  disconnect = redis.disconnect
} }))
vi.mock('../server/queue/connection', () => ({ redisUrl: () => 'redis://localhost' }))
const digest = 'a'.repeat(64)
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.resetAllMocks()
})

it('callback подтверждает выдачу один раз и сообщает о недоступности Redis', async () => {
  vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
  const header = vi.fn()
  vi.stubGlobal('setHeader', header)
  vi.stubGlobal('getHeader', vi.fn().mockReturnValueOnce('63').mockReturnValue('64'))
  vi.stubGlobal('readRawBody', vi.fn().mockResolvedValueOnce(digest.toUpperCase()).mockResolvedValue(digest))
  vi.stubGlobal('createError', (error: unknown) => error)
  vi.stubGlobal('sendNoContent', (_event: unknown, code: number) => code)
  redis.del.mockResolvedValueOnce(1).mockResolvedValueOnce(0).mockRejectedValueOnce(new Error())
  const handler = (await import('../server/api/support-proof.post')).default
  const event = {} as Parameters<typeof handler>[0]
  await expect(handler(event)).rejects.toMatchObject({ statusCode: 400 })
  await expect(handler(event)).rejects.toMatchObject({ statusCode: 403 })
  await expect(handler(event)).resolves.toBe(204)
  await expect(handler(event)).rejects.toMatchObject({ statusCode: 403 })
  await expect(handler(event)).rejects.toMatchObject({ statusCode: 503 })
  expect(header).toHaveBeenCalledWith(event, 'Cache-Control', 'no-store')
})

it.each(['issue', 'consume'] as const)('ограничивает ожидание Redis для %s', async (action) => {
  vi.useFakeTimers()
  const pending = new Promise(() => {})
  redis.set.mockReturnValue(pending)
  redis.del.mockReturnValue(pending)
  const check = expect(supportProof(digest, action)).rejects.toThrow('timeout')
  await vi.advanceTimersByTimeAsync(1500)
  await check
  expect(redis.disconnect).toHaveBeenCalledOnce()
})

it('разрешает только одно подтверждение точного хеша', async () => {
  redis.set.mockResolvedValue('OK')
  redis.del.mockResolvedValueOnce(1).mockResolvedValueOnce(0)
  expect(await supportProof(digest, 'issue')).toBe(true)
  expect(redis.set).toHaveBeenCalledWith('cooldown:support-proof:' + digest, '1', 'EX', 45, 'NX')
  expect(await supportProof(digest.toUpperCase(), 'consume')).toBe(false)
  expect(await supportProof(digest, 'consume')).toBe(true)
  expect(await supportProof(digest, 'consume')).toBe(false)
  expect(redis.del).toHaveBeenCalledWith('cooldown:support-proof:' + digest)
})
