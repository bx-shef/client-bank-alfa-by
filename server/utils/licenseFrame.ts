import { frameRestCall, livePortalSdkCall } from './liveDeps'
import { getMemberIdByDomain } from './tokenStore'
import { dbQuery } from '../db/client'
import { FRAME_TOKEN_REJECTED } from './b24Sdk'
import { portalErrorCode } from './portalError'

export class FrameTokenRejected extends Error {}
export class FrameAccessDenied extends Error {}

async function frameCall(host: string, auth: string, method: string) {
  try {
    return await frameRestCall(host, auth, method, {})
  } catch (error) {
    if (error instanceof Error && error.message === FRAME_TOKEN_REJECTED) throw new FrameTokenRejected()
    if (portalErrorCode(error) === 'ACCESS_DENIED') throw new FrameAccessDenied()
    throw error
  }
}

export const licenseFrame = {
  member: (host: string) => getMemberIdByDomain(dbQuery, host),
  sameApp: async (member: string, host: string, auth: string) => {
    // Сверяем ID приложения в пределах одного портала, включая локальные установки.
    const frame = await frameCall(host, auth, 'app.info')
    const call = await livePortalSdkCall(member)
    if (!call) throw new Error('Portal credentials unavailable')
    const installed = await call('app.info', {})
    const id = Number((installed.result as { ID?: unknown } | undefined)?.ID)
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error('Invalid installed application ID')
    return id === Number((frame.result as { ID?: unknown } | undefined)?.ID)
  },
  profile: async (host: string, auth: string) => (await frameCall(host, auth, 'profile')).result as { ADMIN?: unknown, ID?: unknown, NAME?: unknown, LAST_NAME?: unknown }
}
