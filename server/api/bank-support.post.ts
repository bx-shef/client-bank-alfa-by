import { acceptHosted } from '../utils/supportInbox'
import { bankSupport } from '../utils/bankSupport'
import { bearerToken } from '../utils/settingsHandler'
import { frameRestCall, livePortalSdkCall } from '../utils/liveDeps'
import { getMemberIdByDomain } from '../utils/tokenStore'
import { checkBankLicense } from '../utils/checkBankLicense'
import { dbQuery } from '../db/client'

export default defineEventHandler(async (event) => {
  const token = bearerToken(getHeader(event, 'authorization'))
  const domain = (getHeader(event, 'x-b24-domain') || '').trim().toLowerCase()
  if (Number(getHeader(event, 'content-length')) > 16384 || ((await readRawBody(event, false))?.length ?? 0) > 16384) {
    setResponseStatus(event, 413)
    return {}
  }
  const body = await readBody<Record<string, unknown>>(event).catch(() => null)
  const result = await bankSupport({
    member: host => getMemberIdByDomain(dbQuery, host),
    sameApp: async (member, host, auth) => {
      // Сверяем ID приложения в пределах одного портала, включая локальные установки.
      const call = await livePortalSdkCall(member)
      if (!call) return false
      const [installed, frame] = await Promise.all([call('app.info', {}), frameRestCall(host, auth, 'app.info')])
      const id = Number((installed.result as { ID?: unknown } | undefined)?.ID)
      return Number.isSafeInteger(id) && id > 0 && id === Number((frame.result as { ID?: unknown } | undefined)?.ID)
    },
    profile: async (host, auth) => (await frameRestCall(host, auth, 'profile', {}))?.result as { ADMIN?: unknown, ID?: unknown, NAME?: unknown, LAST_NAME?: unknown },
    licensed: member => checkBankLicense(member),
    acceptHosted,
    request: fetch,
    env: process.env
  }, domain, token || '', body ?? {})
  setResponseStatus(event, result.status)
  return { ticket: result.ticket }
})
