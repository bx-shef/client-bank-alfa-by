import type { QueryFn } from './tokenStore'
import { bankIdentity, bankLicenseAllows, bankPortalHost, validBankCertificate } from './bankLicense'
import { isHostedLicense, licenseEnv } from './checkBankLicense'
import { portalLicense } from './portalLicense'

// В старых фреймах домен может прийти в форме HTTPS-адреса.
// Не принимаем произвольные пути, учётные данные или нестандартные порты.
export function licenseHost(raw: string) {
  const host = raw.trim().toLowerCase().replace(/^https:\/\//, '').replace(/\/$/, '').replace(/:443$/, '').replace(/\.$/, '')
  return /^[a-z0-9][a-z0-9.-]+[a-z0-9]$/.test(host) ? host : ''
}

export async function licenseAdmin(domain: string, token: string, deps: {
  member: (host: string) => Promise<string | null>
  profile: (host: string, auth: string) => Promise<{ ADMIN?: unknown, ID?: unknown } | undefined>
  sameApp: (member: string, host: string, auth: string) => Promise<boolean>
}) {
  if (!token || !domain || domain !== licenseHost(domain)) return { status: 401 }
  const member = await deps.member(domain)
  if (!member) return { status: 401 }
  const profile = await deps.profile(domain, token)
  if (!profile || profile.ADMIN !== true) return { status: 403 }
  const id = Number(profile.ID)
  if (!Number.isSafeInteger(id) || id <= 0 || !await deps.sameApp(member, domain, token)) return { status: 403 }
  return { status: 200, member, by: `id ${id} (${domain})` }
}

// Публичный документ содержит номер редакции. При изменении разметки не угадываем версию.
export async function currentEula(request = fetch) {
  try {
    const response = await request('https://license.bx-shef.by/eula/shef.bankimport', {
      redirect: 'error', signal: AbortSignal.timeout(5000)
    })
    if (response.ok) return (await response.text()).match(/Версия\s+([a-zA-Z0-9._-]{1,64})\s+·\s+SHA-256 текста/)?.[1] || ''
  } catch { /* Статус сертификата доступен и без сети. */ }
  return ''
}

export async function manageLicense(query: QueryFn, member: string, domain: string, by: string,
  body: Record<string, unknown>, version: string, env = process.env, request = fetch,
  verifier?: import('node:crypto').KeyObject) {
  const hosted = isHostedLicense(env)
  if (!hosted && (env.BANK_LICENSE_MODE !== 'client' || bankPortalHost(env.BANK_LICENSE_PORTAL || '') !== bankPortalHost(domain))) return { error: 'configuration' }
  let portal = await portalLicense(query, member)
  if (!portal || portal.domain !== domain) return { error: 'configuration' }
  const action = body.action
  if (portal.damaged && action !== 'activate') {
    if (action !== 'status') return { error: 'configuration' }
    return { domain, version, configured: false, required: true, active: false, damaged: true }
  }
  const legacyRenew = !!(portal.state?.cert && env.BANK_LICENSE_KEY && env.BANK_LICENSE_ACCEPTED_BY && env.BANK_LICENSE_EULA_VERSION)
  if (action === 'renew') {
    if (!portal.consent && !legacyRenew) return { error: 'configuration' }
    let offline = false
    await bankLicenseAllows(query, member, portal.consent ? licenseEnv(env, domain, portal.consent) : env, request, verifier,
      () => { offline = true }, undefined, true)
    if (offline) return { error: 'unavailable' }
    portal = await portalLicense(query, member)
    if (!portal || portal.domain !== domain) return { error: 'configuration' }
  } else if (action !== 'status') {
    if (action !== 'activate' && action !== 'accept') return { error: 'invalid' }
    if (!version || body.version !== version || body.accepted !== true) return { error: 'eula_version' }
    const key = action === 'accept' ? portal.consent?.key || env.BANK_LICENSE_KEY?.trim() : typeof body.key === 'string' && body.key.trim()
    if (!key || key.length > 256 || /\s/.test(key)) return { error: 'invalid' }
    const consent = { key, by, version, at: Date.now() }
    let error = 'unavailable'
    const ok = await bankLicenseAllows(query, member, licenseEnv(env, domain, consent), request, verifier, undefined,
      { action, consent, fail: (code) => { error = code } })
    if (!ok) return { error }
    portal = await portalLicense(query, member)
    if (!portal || portal.domain !== domain) return { error: 'configuration' }
  }
  const { state, consent } = portal
  const identity = bankIdentity(member, domain)
  const active = !!state?.cert && validBankCertificate(state.cert, identity.fp, identity.domain, Math.floor(Date.now() / 1000), verifier)
  const payload = active ? JSON.parse(Buffer.from(state!.cert.split('.')[1]!, 'base64url').toString()) : null
  const accepted = consent?.version || (state?.cert && env.BANK_LICENSE_EULA_VERSION) || ''
  return {
    domain, version, active, renewable: !!consent || legacyRenew, expires: payload?.expires_at ?? null, until: payload?.valid_until ?? null,
    accepted, at: consent?.at ?? null, pending: !!state?.pending || !!(accepted && version && accepted !== version),
    configured: !!consent || !!env.BANK_LICENSE_KEY, required: !hosted || !portal.legacy || env.BANK_LICENSE_REQUIRED === 'true'
  }
}
