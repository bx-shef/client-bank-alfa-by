import { createHash, createPublicKey, verify } from 'node:crypto'
import { openConsent, sealConsent, type Consent, type LicenseState } from './portalLicense'
import type { QueryFn } from './tokenStore'

// Лицензионная версия продукта ведётся отдельно от версии оболочки Nuxt.
const major = 1
const product = 'shef.bankimport'
const server = 'https://license.bx-shef.by/api/v1/'
const sha = (s: string) => createHash('sha256').update(s).digest('hex')
// Открытый Ed25519 сервера лицензий, тот же kid, что в Tools AI MCP.
const publicKey = createPublicKey({
  format: 'jwk',
  key: { kty: 'OKP', crv: 'Ed25519', x: Buffer.from('hgUplPT/yQXutIb3OUiJfTFGIns6lsIvI586SqC/zwU=', 'base64').toString('base64url') }
})

export function bankPortalHost(value: string): string {
  return value.trim().toLowerCase().replace(/\.$/, '').replace(/^www\./, '')
}

/** BXL1 проверяется и при получении, и при каждом чтении из БД. */
export function validBankCertificate(cert: string, fp: string, domain: string, now: number, key = publicKey): boolean {
  try {
    const [prefix, body, sig, extra] = cert.split('.')
    if (prefix !== 'BXL1' || !body || !sig || extra !== undefined) return false
    if (!verify(null, Buffer.from('BXL1.' + body), key, Buffer.from(sig, 'base64url'))) return false
    const p = JSON.parse(Buffer.from(body, 'base64url').toString())
    const kid = createHash('sha256').update(Buffer.from(key.export({ format: 'jwk' }).x!, 'base64url')).digest('hex').slice(0, 8)
    return p.v === 1 && p.kid === kid && p.product === product && p.fp === fp && bankPortalHost(p.domain) === domain
      && Number.isSafeInteger(p.issued_at) && p.issued_at <= now + 300
      && Number.isSafeInteger(p.valid_until) && p.valid_until > now
      && (p.expires_at === null || (Number.isSafeInteger(p.expires_at) && p.expires_at > now))
      && (p.max_major === null || (Number.isInteger(p.max_major) && p.max_major >= major))
  } catch {
    return false
  }
}

export function bankIdentity(memberId: string, portal: string) {
  const domain = bankPortalHost(portal)
  return { product, domain, fp: sha('bxl-fp-v2|install|' + memberId + '|' + domain), version: `${major}.0.0` }
}

/** Клиентский стек обслуживает один портал. Маркет использует собственную подписку.
 * Домен берём только из установленного портала, сверяем с настройкой владельца до активации. */
export async function bankLicenseAllows(query: QueryFn, memberId: string, env = process.env, request = fetch, verifier = publicKey, onUnavailable?: () => void,
  manual?: { action: 'activate' | 'accept', consent: Consent, fail: (code: string) => void }, forceRenew = false
): Promise<boolean> {
  const version = env.BANK_LICENSE_EULA_VERSION?.trim()
  const key = env.BANK_LICENSE_KEY?.trim()
  const by = env.BANK_LICENSE_ACCEPTED_BY?.trim()
  const identity = bankIdentity(memberId, env.BANK_LICENSE_PORTAL || '')
  const { domain, fp } = identity
  if (env.BANK_LICENSE_MODE !== 'client' || !version || !key || !by || !domain || !memberId) return false
  const tag = sha(JSON.stringify([key, fp, version, by]))
  const [row] = await query('SELECT domain, bank_license FROM portal_tokens WHERE member_id = $1', [memberId])
  if (!row || bankPortalHost(String(row.domain)) !== domain) return false
  const saved = row.bank_license as LicenseState | null
  const cache = saved?.tag === tag ? saved : null
  const now = () => Math.floor(Date.now() / 1000)
  const valid = (cert: string) => validBankCertificate(cert, fp, domain, now(), verifier)
  if (!manual && !forceRenew && cache && cache.next > now() && (!cache.cert || valid(cache.cert))) {
    if (!cache.cert && cache.unavailable) onUnavailable?.()
    return !!cache.cert
  }

  const action = manual?.action ?? (forceRenew || cache?.cert || saved?.sealed ? 'renew' : 'activate')
  const consent = manual?.consent ?? openConsent(saved, memberId, String(row.domain))
  const sealed = consent ? sealConsent(consent, memberId, String(row.domain)) : undefined
  const payload = { ...identity, key, fp_ver: 2,
    ...(action !== 'renew' ? { eula: { accepted: true, by, version } } : {}) }
  let cert = ''
  let retry: boolean
  let pending = cache?.pending ?? false
  try {
    const res = await request(server + action, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload),
      redirect: 'error', signal: AbortSignal.timeout(5000)
    })
    retry = res.status >= 500 || res.status === 429
    if (manual && !res.ok) {
      const error = await res.json().catch(() => null)
      manual.fail(retry ? 'unavailable' : ['eula_version', 'bound_elsewhere', 'expired', 'revoked'].includes(error?.error) ? error.error : 'invalid')
      return false
    }
    if (res.ok) {
      const data = await res.json() as { ok: boolean, certificate?: string, eula_pending?: unknown }
      pending = !!data.eula_pending
      if (data.ok && data.certificate && valid(data.certificate)) cert = data.certificate
    }
  } catch {
    retry = true
  }
  if (manual && (!cert || pending)) {
    manual.fail(pending ? 'eula_version' : 'unavailable')
    return false
  }
  // Сбой сети не обрывает действующий сертификат. Явный отказ сбрасывает кэш.
  if (retry && cache && valid(cache.cert)) cert = cache.cert
  const state = { sealed, sealedAt: sealed ? Date.now() : undefined, tag, cert, pending, unavailable: retry && !cert, next: now() + (!cert ? 60 : retry ? 3600 : 86400) }
  const updated = await query(
    'UPDATE portal_tokens SET bank_license = $1, bank_legacy_import = false WHERE member_id = $2 AND domain = $3 AND bank_license IS NOT DISTINCT FROM $4::jsonb RETURNING member_id',
    [state, memberId, row.domain, saved ?? null]
  )
  if (updated.length && (state.unavailable || (forceRenew && retry))) onUnavailable?.()
  return updated.length > 0 && !!cert && valid(cert)
}
