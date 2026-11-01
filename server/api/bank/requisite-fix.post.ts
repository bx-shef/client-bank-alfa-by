// POST /api/bank/requisite-fix — исправить/добавить счёт в реквизитах «моей компании» (#799).
// Фрейм-токен + X-B24-Domain, admin-only. Тонкий ввод-вывод над `server/utils/requisiteFix.ts` —
// почему фрейм-токен админа, а не сохранённый токен, и что проверяется, разобрано там.

import { handleRequisiteFix, type RequisiteFixDeps } from '../../utils/requisiteFix'
import { findMyCompanyRequisites } from '../../utils/myCompanyRequisites'
import { listBankSideAccounts } from '../../utils/bankAccountList'
import { bankSideDeps } from '../../utils/bankSideDeps'
import { BANK_REFRESH_LOCK_WAIT } from '../../utils/dbLock'
import { bearerToken } from '../../utils/settingsHandler'
import { frameRestCall } from '../../utils/liveDeps'
import { getMemberIdByDomain } from '../../utils/tokenStore'
import { withFrameRouteSpan } from '../../utils/frameRouteSpan'
import { httpOutcomeForStatus } from '../../utils/telemetryAttributes'
import { dbQuery } from '../../db/client'
import { useServerLogger } from '../../utils/serverLogger'

const log = useServerLogger('bank-connect')

function liveDeps(): RequisiteFixDeps {
  return {
    memberIdByDomain: domain => getMemberIdByDomain(dbQuery, domain),
    validateFrame: async (domain, accessToken) => {
      const res = await frameRestCall(domain, accessToken, 'profile', {})
      const result = res?.result as { ID?: unknown, ADMIN?: unknown } | undefined
      return { userId: result?.ID != null ? String(result.ID) : '', isAdmin: result?.ADMIN === true }
    },
    myCompanies: (domain, accessToken) =>
      findMyCompanyRequisites((method, params) => frameRestCall(domain, accessToken, method, params)),
    bankSide: memberId => listBankSideAccounts(memberId, bankSideDeps(BANK_REFRESH_LOCK_WAIT)),
    call: (domain, accessToken, method, params) => frameRestCall(domain, accessToken, method, params),
    log: msg => log.warning(msg)
  }
}

type Raw = { action?: unknown, account?: unknown, bankDetailId?: unknown, requisiteId?: unknown, name?: unknown }
const str = (v: unknown) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '')

export default defineEventHandler(async (event) => {
  const token = bearerToken(getHeader(event, 'authorization'))
  const domain = (getHeader(event, 'x-b24-domain') || '').trim()
  const raw = await readBody<Raw>(event).catch(() => ({} as Raw))
  return withFrameRouteSpan(
    { name: 'http.bank-requisite-fix.post', method: 'POST', op: 'bank.requisite.fix', domain },
    async (span) => {
      const { status, body } = await handleRequisiteFix(liveDeps(), {
        accessToken: token,
        domain,
        action: str(raw?.action),
        account: str(raw?.account),
        bankDetailId: str(raw?.bankDetailId),
        requisiteId: str(raw?.requisiteId),
        name: str(raw?.name)
      })
      span.outcome = httpOutcomeForStatus(status)
      setResponseStatus(event, status)
      return body
    }
  )
})
