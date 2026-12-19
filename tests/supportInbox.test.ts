import { afterEach, expect, it, vi } from 'vitest'
import { storeHosted } from '../server/utils/supportInbox'
import { decryptSecret } from '../server/utils/secretCrypto'
import type { QueryFn } from '../server/utils/tokenStore'

const entry = { member: 'member', role: 'employee' as const, idem: 'hash', domain: 'test.example', id: 7, name: 'Тест', email: 'test@example.org', summary: 'Вопрос', version: '1.0.0' }
afterEach(() => vi.unstubAllEnvs())

it('повтор возвращает прежний номер даже при исчерпанной квоте', async () => {
  const query = vi.fn<QueryFn>().mockResolvedValueOnce([]).mockResolvedValueOnce([{ ticket: 'B-1' }])
  expect(await storeHosted(query, entry)).toEqual({ status: 200, ticket: 'B-1', created: false })
  expect(query).toHaveBeenCalledTimes(2)
  expect(query).toHaveBeenNthCalledWith(1, expect.stringContaining('30 days'), [entry.member, entry.idem])
})

it('ограничивает обращения по порталу и роли', async () => {
  const query = vi.fn<QueryFn>().mockResolvedValueOnce([]).mockResolvedValueOnce([]).mockResolvedValueOnce([{ used: '5' }])
  expect(await storeHosted(query, entry)).toEqual({ status: 429 })
  expect(query).toHaveBeenLastCalledWith(expect.stringContaining('24 hours'), [entry.member, entry.role])
})

it('записывает только шифротекст и выдаёт номер после сохранения', async () => {
  vi.stubEnv('B24_TOKEN_ENC_KEY', 'ab'.repeat(32))
  const query = vi.fn<QueryFn>().mockResolvedValueOnce([]).mockResolvedValueOnce([]).mockResolvedValueOnce([{ used: '4' }]).mockResolvedValueOnce([])
  expect(await storeHosted(query, entry)).toMatchObject({ status: 200, created: true, ticket: expect.stringMatching(/^B-[A-F0-9]{16}$/) })
  const args = query.mock.calls[3]![1]!
  expect(JSON.stringify(args)).not.toContain(entry.email)
  expect(JSON.parse(decryptSecret(String(args[4])))).toMatchObject({ email: entry.email, summary: entry.summary })
})
