import { destr } from 'destr'
import { isLocalMode } from '../../app/utils/localMode'
import { withAdvisoryLock } from './dbLock'
import { bankLicenseAllows, bankPortalHost } from './bankLicense'
import { portalLicense, type Consent } from './portalLicense'
import type { QueryFn } from './tokenStore'

export function isHostedLicense(env: NodeJS.ProcessEnv) {
  return !env.BANK_LICENSE_MODE && !env.BANK_LICENSE_KEY && !env.BANK_LICENSE_PORTAL && !isLocalMode(destr(env.NUXT_PUBLIC_LOCAL_MODE || ''))
}

export function licenseEnv(env: NodeJS.ProcessEnv, domain: string, consent: Consent) {
  return { ...env, BANK_LICENSE_MODE: 'client', BANK_LICENSE_PORTAL: domain,
    BANK_LICENSE_KEY: consent.key, BANK_LICENSE_ACCEPTED_BY: consent.by, BANK_LICENSE_EULA_VERSION: consent.version }
}

export async function portalAllows(query: QueryFn, member: string, env: NodeJS.ProcessEnv, onUnavailable?: () => void) {
  const portal = await portalLicense(query, member)
  if (!portal || portal.damaged) return false
  const hosted = isHostedLicense(env)
  if (!hosted && (env.BANK_LICENSE_MODE !== 'client' || bankPortalHost(env.BANK_LICENSE_PORTAL || '') !== bankPortalHost(portal.domain))) return false
  if (hosted && !portal.consent) return portal.legacy && env.BANK_LICENSE_REQUIRED !== 'true'
  const config = portal.consent ? licenseEnv(env, portal.domain, portal.consent) : env
  return bankLicenseAllows(query, member, config, undefined, undefined, onUnavailable)
}

export async function checkBankLicense(memberId: string, env = process.env, onUnavailable?: () => void): Promise<boolean> {
  return withAdvisoryLock('bank-license:' + memberId, query => portalAllows(query, memberId, env, onUnavailable))
}
