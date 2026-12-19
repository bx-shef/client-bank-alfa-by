import { createHash } from 'node:crypto'
import { bankIdentity, bankPortalHost } from './bankLicense'

// /support требует ZIP. В нём только фиксированный README.txt, без файлов установки.
const archive = 'UEsDBBQAAAAAAAAAIQBUsOulMwAAADMAAAAKAAAAUkVBRE1FLnR4dHNoZWYuYmFua2ltcG9ydDogbWVzc2FnZSBvbmx5LiBObyBkaWFnbm9zdGljIGZpbGVzLlBLAQIUAxQAAAAAAAAAIQBUsOulMwAAADMAAAAKAAAAAAAAAAAAAACAAQAAAABSRUFETUUudHh0UEsFBgAAAAABAAEAOAAAAFsAAAAAAA=='

interface SupportDeps {
  member: (domain: string) => Promise<string | null>
  profile: (domain: string, token: string) => Promise<{ ADMIN?: unknown, ID?: unknown, NAME?: unknown, LAST_NAME?: unknown } | undefined>
  licensed: (memberId: string) => Promise<boolean>
  request: typeof fetch
  env: NodeJS.ProcessEnv
}

export async function bankSupport(deps: SupportDeps, domain: string, token: string, body: Record<string, unknown>) {
  const { env } = deps
  const key = env.BANK_LICENSE_KEY?.trim()
  if (env.BANK_LICENSE_MODE !== 'client' || !key) return { status: 404 }
  if (!token || !domain || bankPortalHost(domain) !== bankPortalHost(env.BANK_LICENSE_PORTAL || '')) return { status: 401 }
  const summary = typeof body.message === 'string' ? body.message.trim() : ''
  const email = typeof body.email === 'string' ? body.email.trim() : ''
  if (body.consent !== true || !summary || summary.length > 2000 || email.length > 200
    || !/^[^\s@<>[\]]+@[^\s@<>[\]]+\.[^\s@<>[\]]+$/.test(email)
    || typeof body.id !== 'string' || !/^[a-f0-9-]{36}$/i.test(body.id)) return { status: 400 }
  const member = await deps.member(domain)
  if (!member) return { status: 401 }
  const profile = await deps.profile(domain, token).catch(() => undefined)
  if (!profile || !['string', 'number'].includes(typeof profile.ID)) return { status: 401 }
  const id = Number(profile.ID)
  if (!Number.isSafeInteger(id) || id <= 0 || id >= 2 ** 31) return { status: 401 }
  // Автор и квота определяются только ответом портала на profile.
  const role = profile.ADMIN === true ? 'admin' : 'employee'
  const name = [profile.NAME, profile.LAST_NAME].filter(v => typeof v === 'string').join(' ').trim().slice(0, 200)
  if (!await deps.licensed(member)) return { status: 402 }
  const identity = bankIdentity(member, domain)
  const idem = createHash('sha256').update(JSON.stringify([identity.product, id, body.id, email, summary])).digest('hex')
  const payload = JSON.stringify({
    ...identity, key, module: identity.product, versions: { [identity.product]: identity.version },
    sender: { role, id, email, ...(name ? { name } : {}) }, summary, archive, idempotency_key: idem
  })
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await deps.request('https://license.bx-shef.by/api/v1/support', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: payload,
        redirect: 'error', signal: AbortSignal.timeout(5000)
      })
      if (res.status >= 500) continue
      if (!res.ok) return { status: res.status === 429 ? 429 : 502 }
      const data = await res.json() as { ok?: boolean, ticket?: unknown }
      if (data.ok === true && typeof data.ticket === 'string' && /^S-\d{6}-\d{4,}$/.test(data.ticket)) {
        return { status: 200, ticket: data.ticket }
      }
      return { status: 502 }
    } catch {
      // При потере ответа повтор с тем же ключом вернёт номер ранее принятой заявки.
    }
  }
  return { status: 503 }
}
