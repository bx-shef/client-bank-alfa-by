import { incrementWithTtl, queueEnabled } from '../queue/connection'
import { bearerToken } from '../utils/settingsHandler'
import { FrameAccessDenied, FrameTokenRejected, licenseFrame } from '../utils/licenseFrame'
import { currentEula, licenseAdmin, licenseHost, manageLicense } from '../utils/licenseAdmin'
import { withAdvisoryLock } from '../utils/dbLock'

export default defineEventHandler(async (event) => {
  setHeader(event, 'Cache-Control', 'no-store')
  const fail = (status: number, error = 'unavailable') => {
    setResponseStatus(event, status)
    return { error }
  }
  try {
    const domain = licenseHost(getHeader(event, 'x-b24-domain') || '')
    const token = bearerToken(getHeader(event, 'authorization'))
    if (!token) return fail(401, 'frame_token')
    if (!domain) return fail(401, 'frame_domain')
    const length = Number(getHeader(event, 'content-length'))
    if (!Number.isSafeInteger(length) || length <= 0) return fail(411)
    if (length > 2048) return fail(413)
    const body = await readBody<Record<string, unknown>>(event).catch(() => null)
    if (!body || !['status', 'activate', 'accept', 'renew'].includes(String(body.action))) return fail(400)
    const admin = await licenseAdmin(domain, token, licenseFrame)
    if (!admin.member || !admin.by) return fail(admin.status, admin.status === 401 ? 'frame_install' : 'frame_admin')
    if (body.action !== 'status' && queueEnabled()) {
      const window = Math.floor(Date.now() / 60000)
      if (await incrementWithTtl(`license:${admin.member}:${window}`, 120) > 4
        || await incrementWithTtl(`license:manual:${window}`, 120) > 12) return fail(429)
    }
    const version = await currentEula()
    const { member, by } = admin
    return await withAdvisoryLock('bank-license:' + member, query => manageLicense(query, member, domain, by, body, version))
  } catch (error) {
    if (error instanceof FrameTokenRejected) return fail(401, 'frame_token')
    if (error instanceof FrameAccessDenied) return fail(403, 'frame_admin')
    return fail(503)
  }
})
