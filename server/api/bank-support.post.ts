import { claimCooldownSlot } from '../queue/connection'
import { bankSupport } from '../utils/bankSupport'
import { bearerToken } from '../utils/settingsHandler'
import { licenseFrame } from '../utils/licenseFrame'
import { portalLicense } from '../utils/portalLicense'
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
    ...licenseFrame,
    storedKey: async member => (await portalLicense(dbQuery, member))?.consent?.key,
    licensed: member => checkBankLicense(member),
    authorizeHosted: digest => claimCooldownSlot('support-proof:' + digest, 45),
    request: fetch,
    env: process.env
  }, domain, token || '', body ?? {})
  setResponseStatus(event, result.status)
  return { ticket: result.ticket }
})
