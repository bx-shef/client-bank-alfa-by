// GET /api/import/operations — «Последние операции» портала для главного экрана (#5/#36). Читает
// элементы смарт-процесса «Платежи» (реестр #575) и разворачивает их в StatementItem. Auth = B24
// frame token + X-B24-Domain (member-scoped, НЕ admin — витрина для любого сотрудника). Чтение SP
// идёт на СТОРЕДНОМ OAuth-токене портала (как /api/distribution/ledger), тонкий I/O над чистым
// хендлером (server/utils/recentOperationsHandler.ts).

import { handleRecentOperations, type RecentOperationsDeps } from '../../utils/recentOperationsHandler'
import { bearerToken } from '../../utils/settingsHandler'
import { frameRestCall, livePortalSdkCall } from '../../utils/liveDeps'
import { extractListItems } from '../../utils/distributionLedgerWrite'
import { pickAppOption } from '../../utils/appSettings'
import { getMemberIdByDomain } from '../../utils/tokenStore'
import { withSpan } from '../../utils/telemetrySpan'
import { portalHash, httpOutcomeForStatus } from '../../utils/telemetryAttributes'
import { withFrameRouteSpan } from '../../utils/frameRouteSpan'
import { dbQuery } from '../../db/client'
import { paymentSpRef } from '../../../app/config/distributionSp'
import { SETTINGS_KEY, parsePortalSettings } from '../../../app/utils/settings'
import { buildRecentOperationsListCall, mapRecentOperations } from '../../../app/utils/recentOperations'
import { resolveCompanyTitles } from '../../utils/recentOperationsTitles'

function liveDeps(): RecentOperationsDeps {
  return {
    memberIdByDomain: domain => getMemberIdByDomain(dbQuery, domain),
    validateFrame: async (domain, accessToken) => {
      const res = await frameRestCall(domain, accessToken, 'profile', {})
      const result = res?.result as { ID?: unknown } | undefined
      return result?.ID != null ? String(result.ID) : ''
    },
    loadOperations: async (memberId, range) => {
      const call = await livePortalSdkCall(memberId)
      if (!call) throw new Error('portal SDK unavailable')
      const cf = parsePortalSettings(pickAppOption(await call('app.option.get', {}), SETTINGS_KEY)).recognition.configFields
      const paymentRef = paymentSpRef(cf)
      if (!paymentRef) return null // СП «Платежи» не создан → витрина покажет пустое состояние
      return withSpan('recent-ops-read', { 'portal.hash': portalHash(memberId) }, async () => {
        const listCall = buildRecentOperationsListCall(paymentRef, range)
        const res = await call(listCall.method, listCall.params)
        // `total` — сколько операций в ПЕРИОДЕ; страницу задаёт портал, и без этого числа витрина
        // выдавала бы обрезок за весь период (#42). Портал не сообщил ⇒ `null`, а не 0: ноль
        // означал бы «в периоде пусто» при непустом списке на экране.
        const raw = extractListItems(res)
        const total = typeof res?.total === 'number' ? res.total : null
        // ⚠ Обрезка считается по СЫРОЙ странице, до маппинга: маппер отбрасывает элементы без
        // валидной суммы, и сравнение с длиной результата объявляло бы обрезку из-за одного
        // испорченного руками элемента — с советом, который не помог бы никогда.
        // «Куда записано» (#795): названия компаний одним запросом на страницу, лучшие усилия.
        const operations = await resolveCompanyTitles(call, mapRecentOperations(raw, paymentRef))
        return {
          operations,
          total,
          truncated: total !== null && total > raw.length
        }
      })
    }
  }
}

export default defineEventHandler(async (event) => {
  const token = bearerToken(getHeader(event, 'authorization'))
  const domain = (getHeader(event, 'x-b24-domain') || '').trim()
  return withFrameRouteSpan(
    { name: 'http.import-operations.get', method: 'GET', op: 'import.operations', domain },
    async (span) => {
      const q = getQuery(event)
      const range = { from: String(q.from ?? '').trim(), to: String(q.to ?? '').trim() }
      const { status, body } = await handleRecentOperations(liveDeps(), { accessToken: token, domain, range })
      span.outcome = httpOutcomeForStatus(status)
      setResponseStatus(event, status)
      return body
    }
  )
})
