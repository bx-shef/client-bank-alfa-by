// Live wiring for B24 REST from the UI/diagnostic routes — everything goes through the
// jssdk transport (`b24Sdk.ts`), no raw `$fetch`. One module owns the env creds.
//
//  - `frameRestCall` — drop-in for the retired raw `callRest`: a REST method called with a
//    FRAME access token (Authorization: Bearer + X-B24-Domain), backed by `makeFrameRestCall`
//    (SSRF-gated jssdk client). Same signature/contract as `callRest` (throws on B24 error).
//  - `livePortalSdkCall` — a per-portal SDK `RestCall` from the STORED token, for server-side
//    work that acts AS the portal (distribution provision/ledger/recompute, worker), not as the
//    frame caller.

import { randomUUID } from 'node:crypto'
import { dbQuery } from '../db/client'
import { useServerLogger } from './serverLogger'
import { makeFrameClient, makeFrameRestCall, makePortalSdkCall, makePortalSdkClient, makeSdkBatchCall, makeSdkRestCall, sdkPortalDeps } from './b24Sdk'
import type { RestBatch, RestCall } from './companyLookup'
import type { SingleFlightLeaseDeps } from './singleFlightLease'

/** App-OAuth creds. For `frameRestCall` they are only structurally needed (a fresh frame
 *  token never refreshes); for `livePortalSdkCall` they drive the SDK's reactive refresh. */
function creds() {
  return { clientId: process.env.B24_CLIENT_ID ?? '', clientSecret: process.env.B24_CLIENT_SECRET ?? '' }
}

/** Call a REST method with a frame access token through the jssdk transport. Drop-in for the
 *  retired raw `callRest(host, accessToken, method, params)` — same signature and throw-on-error
 *  contract; the SSRF host gate lives in `makeFrameRestCall`. */
export function frameSettingsBatch(host: string, accessToken: string) {
  const client = makeFrameClient(host, accessToken, creds(), { now: Date.now })
  return makeSdkBatchCall(client)([{ method: 'profile', params: {} }, { method: 'app.option.get', params: {} }])
}

export function frameRestCall(
  host: string,
  accessToken: string,
  method: string,
  params: Record<string, unknown> = {}
): Promise<Record<string, unknown>> {
  return makeFrameRestCall(host, accessToken, creds(), { now: Date.now })(method, params)
}

/** A per-portal SDK `RestCall` from the STORED token (loaded by memberId), or null when the
 *  portal isn't installed. For server-side diagnostics/actions that use the portal's own OAuth
 *  token (with the SDK's reactive refresh), not the frame caller's token. */
export function livePortalSdkCall(memberId: string): Promise<RestCall | null> {
  return makePortalSdkCall(memberId, sdkPortalDeps({
    query: dbQuery,
    clientId: process.env.B24_CLIENT_ID ?? '',
    clientSecret: process.env.B24_CLIENT_SECRET ?? '',
    now: Date.now
  }))
}

/**
 * Батч-транспорт на ХРАНИМОМ токене портала — пара к `livePortalSdkCall` (#576 п.4).
 *
 * ⚠ Заведён потому, что стирание дел удаляет их СОТНЯМИ: по одному это 2 запроса в секунду, то
 * есть минуты, и такая работа не помещается в HTTP-запрос. Замерено на живом портале, что
 * `crm.activity.delete` в батче РАЗРЕШЁН (пробный вызов вернул ошибку команды, а не
 * `ERROR_BATCH_METHOD_NOT_ALLOWED`), поэтому пачками по 50 это секунды.
 *
 * ⚠ Батч останавливается на первой упавшей команде (`isHaltOnError: true`) — здесь это НЕ
 * недостаток: вызывающий (`eraseActivities`) трактует падение чанка как «дальше не идём» и берёт
 * итог у портала, а не из своей арифметики.
 */
export async function livePortalSdkBatch(memberId: string): Promise<RestBatch | null> {
  return (await livePortalSdk(memberId))?.batch ?? null
}

/**
 * ОДИН клиент портала, дающий и одиночные вызовы, и батч (#576 п.4, находка ревью).
 *
 * ⚠ Заведён потому, что вызвать `livePortalSdkCall` и `livePortalSdkBatch` подряд — значит поднять
 * ДВА независимых клиента на один портал, а вместе с ними два независимых ведра лимитера и две
 * загрузки токена. Это прямо перечит правилу, ради которого сделан `createPortalSdkResolver`:
 * одна единица работы — один клиент, одно ведро. Практическая цена не теоретическая: суммарный
 * темп к порталу выходит за 2 запроса в секунду, а если один клиент обновит токен на полпути,
 * второй продолжит со старым и начнёт получать `expired_token` — посреди НЕОБРАТИМОГО удаления.
 */
export async function livePortalSdk(memberId: string): Promise<{ call: RestCall, batch: RestBatch } | null> {
  const client = await makePortalSdkClient(memberId, sdkPortalDeps({
    query: dbQuery,
    clientId: process.env.B24_CLIENT_ID ?? '',
    clientSecret: process.env.B24_CLIENT_SECRET ?? '',
    now: Date.now
  }))
  if (!client) return null
  return { call: makeSdkRestCall(client, { memberId }), batch: makeSdkBatchCall(client, { memberId }) }
}

/**
 * Живая проводка аренды single-flight (#538): короткий запрос через общий пул + случайный токен
 * снятия. `dbQuery` берёт соединение и отдаёт его сразу, поэтому долгая REST-цепочка операции
 * идёт БЕЗ занятого слота пула — в отличие от advisory-лока, который держал его всё время.
 */
export function liveLeaseDeps(): SingleFlightLeaseDeps {
  return {
    query: dbQuery,
    newToken: () => randomUUID(),
    // Потеря аренды посреди работы — единственный след того, что исключительность нарушилась;
    // без него разбор «откуда взялись два смарт-процесса» упирается в пустоту.
    onLeaseLost: key => useServerLogger('queue').warning(`аренда потеряна посреди работы: ${key}`)
  }
}
