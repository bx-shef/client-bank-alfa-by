import { decryptSecret, encryptSecret } from './secretCrypto'
import type { QueryFn } from './tokenStore'

export interface Consent {
  key: string
  by: string
  version: string
  at: number
}

export interface LicenseState {
  tag: string
  cert: string
  next: number
  pending?: boolean
  unavailable?: boolean
  sealed?: string
}

// Привязка внутри шифротекста исключает перенос секрета между строками порталов.
export function sealConsent(consent: Consent, member: string, domain: string) {
  return encryptSecret(JSON.stringify({ ...consent, member, domain }))
}

export function openConsent(state: LicenseState | null, member: string, domain: string): Consent | null {
  if (!state?.sealed) return null
  const value = JSON.parse(decryptSecret(state.sealed))
  if (value.member !== member || value.domain !== domain || !value.key || !value.version || !value.by) {
    throw new Error('license_binding')
  }
  return value
}

export async function portalLicense(query: QueryFn, member: string) {
  const [row] = await query('SELECT domain, bank_license, bank_legacy_import FROM portal_tokens WHERE member_id = $1', [member])
  if (!row) return null
  const domain = String(row.domain)
  const state = row.bank_license as LicenseState | null
  const legacy = row.bank_legacy_import === true && !state?.sealed
  try {
    return { domain, state, legacy, consent: openConsent(state, member, domain), damaged: false }
  } catch {
    // Старый секрет не используем. Администратор может заново активировать ключ.
    return { domain, state, legacy: false, consent: null, damaged: true }
  }
}
