import { destr } from 'destr'
import { isLocalMode } from '../../app/utils/localMode'
import { withAdvisoryLock } from './dbLock'
import { bankLicenseAllows } from './bankLicense'

/** Старый оверлей клиентской установки не должен превращать локальную сборку в Маркет.
 * Под одним локом на всех процессах читаем сертификат и при необходимости делаем один POST. */
export async function checkBankLicense(memberId: string, env = process.env, onUnavailable?: () => void): Promise<boolean> {
  if (!env.BANK_LICENSE_MODE && !env.BANK_LICENSE_KEY) return !isLocalMode(destr(env.NUXT_PUBLIC_LOCAL_MODE || ''))
  if (env.BANK_LICENSE_MODE !== 'client') return false
  return withAdvisoryLock('bank-license:' + memberId, query => bankLicenseAllows(query, memberId, env, undefined, undefined, onUnavailable))
}
