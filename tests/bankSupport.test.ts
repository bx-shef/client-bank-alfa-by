import { describe, expect, it, vi } from 'vitest'
import { bankSupport } from '../server/utils/bankSupport'

const domain = 'example.bitrix24.by'
const body = { id: '10000000-0000-4000-a000-000000000000', email: 'admin@example.org', message: 'Тест', consent: true }
function setup() {
  return {
    env: { ...process.env, BANK_LICENSE_MODE: 'client', BANK_LICENSE_KEY: 'test', BANK_LICENSE_PORTAL: domain },
    member: vi.fn(async () => 'member'),
    profile: vi.fn(async () => ({ ADMIN: true, ID: '17' })),
    licensed: vi.fn(async () => true),
    request: vi.fn<typeof fetch>()
  }
}

describe('bankSupport', () => {
  it('отсекает подмену портала, отсутствие согласия, прав и лицензии', async () => {
    const deps = setup()
    expect((await bankSupport(deps, 'other', 'token', body)).status).toBe(401)
    expect((await bankSupport(deps, domain, 'token', { ...body, consent: false })).status).toBe(400)
    expect((await bankSupport(deps, domain, 'token', { ...body, message: 'a'.repeat(2001) })).status).toBe(400)
    expect(deps.member).not.toHaveBeenCalled()
    deps.profile.mockResolvedValueOnce({ ADMIN: false, ID: '' })
    expect((await bankSupport(deps, domain, 'token', { ...body, ADMIN: true })).status).toBe(401)
    expect(deps.licensed).not.toHaveBeenCalled()
    deps.licensed.mockResolvedValueOnce(false)
    expect((await bankSupport(deps, domain, 'token', body)).status).toBe(402)
    deps.env.BANK_LICENSE_MODE = ''
    expect((await bankSupport(deps, domain, 'token', body)).status).toBe(404)
    expect(deps.request).not.toHaveBeenCalled()
  })

  it('сотрудник пишет от своего имени даже при подмене роли и автора в теле', async () => {
    const deps = setup()
    const profile = { ADMIN: false, ID: '21', NAME: 'Анна', LAST_NAME: 'Тест' }
    deps.profile.mockResolvedValueOnce(profile)
    deps.request.mockResolvedValueOnce(Response.json({ ok: true, ticket: 'S-261218-0002' }))
    expect((await bankSupport(deps, domain, 'token', { ...body, sender: { role: 'admin', id: 1, name: 'Чужое' } })).status).toBe(200)
    expect(JSON.parse(String(deps.request.mock.calls[0]![1]?.body)).sender)
      .toEqual({ role: 'employee', id: 21, name: 'Анна Тест', email: body.email })
  })

  it('повторяет обрыв с тем же ключом, без выписки и токена фрейма', async () => {
    const deps = setup()
    deps.request.mockRejectedValueOnce(new Error()).mockResolvedValueOnce(Response.json({ ok: true, ticket: 'S-261218-0001', duplicate: true }))
    const result = await bankSupport(deps, domain, 'frame-secret', { ...body, statement: 'raw-secret', archive: 'raw-secret' })
    expect(result).toEqual({ status: 200, ticket: 'S-261218-0001' })
    const [url, init] = deps.request.mock.calls[0]!
    expect(url).toBe('https://license.bx-shef.by/api/v1/support')
    expect(init?.redirect).toBe('error')
    expect(init?.body).toEqual(deps.request.mock.calls[1]![1]?.body)
    expect(init?.body).not.toContain('secret')
    const sent = JSON.parse(String(init?.body))
    expect(sent.sender).toEqual({ role: 'admin', id: 17, email: body.email })
    expect(sent.product).toBe('shef.bankimport')
    expect(sent.idempotency_key).toMatch(/^[a-f0-9]{64}$/)
    expect(Buffer.from(sent.archive, 'base64').toString()).toContain('README.txt')
  })

  it('не повторяет 429, не показывает чужое тело ошибки', async () => {
    const deps = setup()
    deps.request.mockResolvedValueOnce(new Response('secret', { status: 429 }))
    expect(await bankSupport(deps, domain, 'token', body)).toEqual({ status: 429 })
    expect(deps.request).toHaveBeenCalledTimes(1)
  })
})

it('повтор той же заявки в новом запросе сохраняет ключ, новая заявка получает другой', async () => {
  const deps = setup()
  deps.request.mockImplementation(async () => Response.json({ ok: true, ticket: 'S-261218-0001' }))
  for (const id of [body.id, body.id, '20000000-0000-4000-a000-000000000000']) {
    await bankSupport(deps, domain, 'token', { ...body, id })
  }
  const keys = deps.request.mock.calls.map(([, init]) => JSON.parse(String(init?.body)).idempotency_key)
  expect(keys).toHaveLength(3)
  expect(keys[0]).toBe(keys[1])
  expect(keys[2]).not.toBe(keys[0])
})
