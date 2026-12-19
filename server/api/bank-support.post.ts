import { bankSupport } from '../utils/bankSupport'
import { bearerToken } from '../utils/settingsHandler'
import { frameRestCall } from '../utils/liveDeps'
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
    profile: async (host, auth) => (await frameRestCall(host, auth, 'profile', {}))?.result as { ADMIN?: unknown, ID?: unknown, NAME?: unknown, LAST_NAME?: unknown },
    licensed: member => checkBankLicense(member),
    request: fetch,
    env: process.env
  }, domain, token || '', body ?? {})
  setResponseStatus(event, result.status)
  return { ticket: result.ticket }
})
