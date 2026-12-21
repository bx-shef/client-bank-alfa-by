import { supportProof } from '../utils/supportProof'
import { licenseHost } from '../utils/licenseAdmin'
import { bankSupport } from '../utils/bankSupport'
import { bearerToken } from '../utils/settingsHandler'
import { licenseFrame } from '../utils/licenseFrame'
import { portalLicense } from '../utils/portalLicense'
import { checkBankLicense } from '../utils/checkBankLicense'
import { dbQuery } from '../db/client'

export default defineEventHandler(async (event) => {
  const token = bearerToken(getHeader(event, 'authorization'))
  const domain = licenseHost(getHeader(event, 'x-b24-domain') || '')
  if (Number(getHeader(event, 'content-length')) > 16384 || ((await readRawBody(event, false))?.length ?? 0) > 16384) {
    setResponseStatus(event, 413)
    return {}
  }
  const body = await readBody<Record<string, unknown>>(event).catch(() => null)
  const result = await bankSupport({
    ...licenseFrame,
    storedKey: async (member) => {
      const portal = await portalLicense(dbQuery, member)
      if (!portal || portal.damaged || portal.domain !== domain) throw new Error('Portal license unavailable')
      return portal.consent?.key
    },
    licensed: member => checkBankLicense(member),
    authorizeHosted: digest => supportProof(digest, 'issue').catch(() => false),
    request: fetch,
    env: process.env
  }, domain, token || '', body ?? {})
  setResponseStatus(event, result.status)
  return { ticket: result.ticket }
})
