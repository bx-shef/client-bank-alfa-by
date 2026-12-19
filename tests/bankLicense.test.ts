import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { bankLicenseAllows, validBankCertificate } from '../server/utils/bankLicense'
import { checkBankLicense } from '../server/utils/checkBankLicense'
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
    expect(await checkBankLicense('member', {})).toBe(true)
    expect(await checkBankLicense('member', { NUXT_PUBLIC_LOCAL_MODE: '1' })).toBe(false)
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
