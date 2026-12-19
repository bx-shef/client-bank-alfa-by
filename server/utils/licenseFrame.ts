import { frameRestCall, livePortalSdkCall } from './liveDeps'
import { getMemberIdByDomain } from './tokenStore'
import { dbQuery } from '../db/client'

export const licenseFrame = {
  member: (host: string) => getMemberIdByDomain(dbQuery, host),
  sameApp: async (member: string, host: string, auth: string) => {
    // Сверяем ID приложения в пределах одного портала, включая локальные установки.
    const call = await livePortalSdkCall(member)
    if (!call) return false
    const [installed, frame] = await Promise.all([call('app.info', {}), frameRestCall(host, auth, 'app.info')])
    const id = Number((installed.result as { ID?: unknown } | undefined)?.ID)
    return Number.isSafeInteger(id) && id > 0 && id === Number((frame.result as { ID?: unknown } | undefined)?.ID)
  },
  profile: async (host: string, auth: string) => (await frameRestCall(host, auth, 'profile', {}))?.result as { ADMIN?: unknown, ID?: unknown, NAME?: unknown, LAST_NAME?: unknown }
}
