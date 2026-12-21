import { currentEula, licenseAdmin, licenseHost, manageLicense } from '../server/utils/licenseAdmin'
import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { bankLicenseAllows, validBankCertificate } from '../server/utils/bankLicense'
import { portalAllows } from '../server/utils/checkBankLicense'
import type { QueryFn } from '../server/utils/tokenStore'

const { privateKey, publicKey } = generateKeyPairSync('ed25519')
const kid = createHash('sha256').update(Buffer.from(publicKey.export({ format: 'jwk' }).x!, 'base64url')).digest('hex').slice(0, 8)
const domain = 'portal.example'
const env = { BANK_LICENSE_EULA_VERSION: 'v1', BANK_LICENSE_MODE: 'client', BANK_LICENSE_KEY: 'test', BANK_LICENSE_ACCEPTED_BY: '7', BANK_LICENSE_PORTAL: domain }
const fp = createHash('sha256').update('bxl-fp-v2|install|member|' + domain).digest('hex')
const now = Math.floor(Date.now() / 1000)

function certificate(overrides = {}) {
  const payload = { kid, v: 1, product: 'shef.bankimport', fp, domain, issued_at: now, expires_at: now + 1000, valid_until: now + 900, max_major: 1, ...overrides }
  const body = 'BXL1.' + Buffer.from(JSON.stringify(payload)).toString('base64url')
  return body + '.' + sign(null, Buffer.from(body), privateKey).toString('base64url')
}

describe('Лицензия импорта', () => {
  it('проверяет подпись и все ограничения сертификата', () => {
    const valid = (s: string) => validBankCertificate(s, fp, domain, now, publicKey)
    expect(valid(certificate())).toBe(true)
    expect(valid(certificate().slice(0, -5))).toBe(false)
    for (const changed of [{ product: 'other' }, { fp: 'other' }, { domain: 'other' }, { max_major: 0 }, { kid: 'wrong' }, { expires_at: now }, { valid_until: now }, { issued_at: now + 600 }]) {
      expect(valid(certificate(changed))).toBe(false)
    }
  })

  it('не активирует ключ без согласия или на чужом портале, Маркет работает отдельно', async () => {
    const query = vi.fn(async () => [{ domain: 'other.example' }])
    const request = vi.fn<typeof fetch>()
    expect(await portalAllows(async () => [{ domain, bank_legacy_import: true }], 'member', {})).toBe(true)
    expect(await portalAllows(async () => [{ domain }], 'member', { NUXT_PUBLIC_LOCAL_MODE: '1' })).toBe(false)
    expect(await bankLicenseAllows(query, 'member', { ...env, BANK_LICENSE_EULA_VERSION: '' }, request)).toBe(false)
    expect(await bankLicenseAllows(query, 'member', { ...env, BANK_LICENSE_ACCEPTED_BY: '' }, request)).toBe(false)
    expect(await bankLicenseAllows(query, 'member', env, request)).toBe(false)
    expect(request).not.toHaveBeenCalled()
  })

  it('активирует, кэширует, продлевает, переживает сбой сети и блокирует отзыв', async () => {
    let state = { next: 0, cert: '', tag: '' }
    const query: QueryFn = async (sql, params) => {
      if (sql.startsWith('UPDATE')) state = params![0] as typeof state
      return [{ domain, bank_license: state }]
    }
    const request = vi.fn<typeof fetch>().mockImplementation(async () => Response.json({ ok: true, certificate: certificate() }))
    const check = () => bankLicenseAllows(query, 'member', env, request, publicKey)
    expect(await check()).toBe(true)
    expect(await check()).toBe(true)
    expect(request).toHaveBeenCalledTimes(1)
    expect(request.mock.calls[0]![0]).toBe('https://license.bx-shef.by/api/v1/activate')
    expect(JSON.parse(String(request.mock.calls[0]![1]?.body))).toMatchObject({ fp, domain, fp_ver: 2, eula: { accepted: true, by: '7', version: 'v1' } })
    state.next = 0
    expect(await check()).toBe(true)
    expect(request.mock.calls[1]![0]).toBe('https://license.bx-shef.by/api/v1/renew')
    state.next = 0
    request.mockRejectedValueOnce(new Error('offline'))
    expect(await check()).toBe(true)
    state.cert = certificate({ fp: 'not-this-member' })
    request.mockRejectedValueOnce(new Error('offline'))
    expect(await check()).toBe(false)
    state.next = 0
    expect(await check()).toBe(true)
    state.next = 0
    request.mockResolvedValueOnce(Response.json({ ok: false, error: 'revoked' }, { status: 403 }))
    expect(await check()).toBe(false)
    expect(await check()).toBe(false)
    expect(state.cert).toBe('')
  })
})

it('не разрешает импорт при изменении записи портала за время активации', async () => {
  const query: QueryFn = async sql => sql.startsWith('UPDATE') ? [] : [{ domain, bank_license: null }]
  const request = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ ok: true, certificate: certificate() }))
  expect(await bankLicenseAllows(query, 'member', env, request, publicKey)).toBe(false)
  expect(request).toHaveBeenCalledOnce()
})

it('отличает временный сбой и его кэш от окончательного отказа лицензии', async () => {
  let state: { next: number } | undefined
  const query: QueryFn = async (sql, params) => {
    if (sql.startsWith('UPDATE')) state = params![0] as typeof state
    return [{ domain, bank_license: state }]
  }
  const request = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(new Response(null, { status: 403 }))
  const unavailable = vi.fn()
  const check = () => bankLicenseAllows(query, 'member', env, request, publicKey, unavailable)
  expect(await check()).toBe(false)
  expect(await check()).toBe(false)
  expect(unavailable).toHaveBeenCalledTimes(2)
  expect(request).toHaveBeenCalledOnce()
  state!.next = 0
  expect(await check()).toBe(false)
  expect(await check()).toBe(false)
  expect(unavailable).toHaveBeenCalledTimes(2)
})

it('licenseAdmin проверяет администратора и приложение, автор из профиля', async () => {
  const deps = { member: async () => 'member', profile: async () => ({ ADMIN: false, ID: 5 }), sameApp: async () => true }
  expect((await licenseAdmin(domain, 'T', deps)).status).toBe(403)
  deps.profile = async () => ({ ADMIN: true, ID: 5 })
  expect((await licenseAdmin(domain, 'T', { ...deps, sameApp: async () => false })).status).toBe(403)
  expect(await licenseAdmin(domain, 'T', deps)).toMatchObject({ status: 200, by: 'id 5 (portal.example)' })
})

it('сверяет редакцию с опубликованным документом и не подставляет её при ошибке', async () => {
  expect(await currentEula(async () => new Response('Версия 2026-12-19 · SHA-256 текста x'))).toBe('2026-12-19')
  expect(await currentEula(async () => new Response('готовится'))).toBe('')
})

it('согласие явно, ключ зашифрован, неудачная замена не меняет привязку и новая редакция принимается отдельно', async () => {
  vi.stubEnv('B24_TOKEN_ENC_KEY', '01'.repeat(32))
  try {
    let state: unknown = null
    const query: QueryFn = async (sql, params) => {
      if (sql.startsWith('UPDATE')) state = params![0]
      return [{ domain, bank_license: state }]
    }
    const request = vi.fn<typeof fetch>().mockImplementation(async () => Response.json({ ok: true, certificate: certificate() }))
    const run = (body: Record<string, unknown>, version = 'v1') => manageLicense(query, 'member', domain, 'id 7', body, version, {}, request, publicKey)
    const body = { action: 'activate', key: 'secret-test-license', version: 'v1', accepted: true }
    expect(await portalAllows(query, 'member', { BANK_LICENSE_REQUIRED: 'true' })).toBe(false)
    expect(await run({ ...body, accepted: false })).toHaveProperty('error')
    expect(await run(body, 'v2')).toHaveProperty('error')
    expect(request).not.toHaveBeenCalled()
    const result = await run(body)
    expect(result).toMatchObject({ active: true, accepted: 'v1', required: true })
    expect(JSON.stringify([result, state])).not.toContain(body.key)
    expect(JSON.stringify(result)).not.toContain('BXL1.')
    const saved = state
    request.mockResolvedValueOnce(Response.json({ error: 'bound_elsewhere' }, { status: 409 }))
    expect(await run({ ...body, key: 'different' })).toHaveProperty('error', 'bound_elsewhere')
    expect(state).toBe(saved)
    expect(await run({ action: 'status' }, 'v2')).toMatchObject({ pending: true })
    expect(await run({ action: 'accept', accepted: true, version: 'v2' }, 'v2')).toMatchObject({ accepted: 'v2' })
    expect(request.mock.calls[2]![0]).toContain('/accept')
    expect(JSON.parse(String(request.mock.calls[2]![1]!.body))).toMatchObject({ key: body.key, eula: { by: 'id 7', version: 'v2' } })
    expect(await portalAllows(query, 'other', {})).toBe(false)
    vi.stubEnv('B24_TOKEN_ENC_KEY_OLD', '01'.repeat(32))
    vi.stubEnv('B24_TOKEN_ENC_KEY', '02'.repeat(32))
    expect(await run({ action: 'renew' }, 'v2')).toMatchObject({ active: true })
    expect(request.mock.calls[3]![0]).toContain('/renew')
    expect(JSON.parse(String(request.mock.calls[3]![1]!.body))).not.toHaveProperty('eula')
    vi.stubEnv('B24_TOKEN_ENC_KEY_OLD', '')
    expect(await run({ action: 'status' }, 'v2')).toMatchObject({ active: true })
    vi.stubEnv('B24_TOKEN_ENC_KEY', '03'.repeat(32))
    expect(await run({ action: 'status' })).toMatchObject({ damaged: true, active: false })
    expect(await portalAllows(query, 'member', {})).toBe(false)
    expect(await run(body)).toMatchObject({ active: true })
    expect(await portalAllows(async () => [{ domain, bank_legacy_import: false }], 'member', {})).toBe(false)
  } finally {
    vi.unstubAllEnvs()
  }
})

it('продлевает действующую прежнюю установку без повторной отправки согласия', async () => {
  let state: unknown = null
  const query: QueryFn = async (sql, params) => {
    if (sql.startsWith('UPDATE')) state = params![0]
    return [{ domain, bank_license: state }]
  }
  const request = vi.fn<typeof fetch>().mockImplementation(async () => Response.json({ ok: true, certificate: certificate() }))
  expect(await bankLicenseAllows(query, 'member', env, request, publicKey)).toBe(true)
  const result = await manageLicense(query, 'member', domain, 'id 5', { action: 'renew' }, 'v1', env, request, publicKey)
  expect(result).toMatchObject({ renewable: true, active: true })
  expect(request.mock.calls[1]![0]).toContain('/renew')
  expect(JSON.parse(String(request.mock.calls[1]![1]!.body))).not.toHaveProperty('eula')
})

it('нормализует адрес портала перед поиском установки, не принимает посторонние части URL', () => {
  for (const raw of ['https://BEL.bitrix24.by/', 'Bel.Bitrix24.by:443', 'bel.bitrix24.by.']) expect(licenseHost(raw)).toBe('bel.bitrix24.by')
  for (const raw of ['bel.bitrix24.by@other.by', 'http://portal.test', 'portal.test/path', 'portal.test:8000']) expect(licenseHost(raw)).toBe('')
})
