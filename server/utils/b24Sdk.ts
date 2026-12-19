// Adapter: a per-portal Bitrix24 OAuth client (@bxshefby/b24jssdk) exposed as our
// `RestCall` (#191). The SDK ships a RestrictionManager — a PER-INSTANCE leaky-bucket
// rate limiter (default 2 req/s, burst 50) with adaptive delay and retry-backoff on
// QUERY_LIMIT_EXCEEDED / 429 / 5xx, enabled by default — this per-portal bucket IS the #191
// rate-limiter (B24 limits are per-portal; one big portal can't starve the others).
// This factory builds ONE client per call; the caller (`createPortalSdkResolver`,
// portalSdkResolver.ts) MEMOISES it per-portal for a short TTL so a whole crm-sync job shares
// one client (one rate-limiter bucket + one token load) — the SDK path's per-JOB memoisation
// (done, #191), the analogue of the `callRest` path's bind-once (lever-2). The client holds
// the refresh token in memory, so a process-lifetime cache would wedge on a stale token after
// a peer replica / keep-alive cron rotates it (invalid_grant forever); the resolver's TTL +
// evict-on-error rebuild from the current DB token, so a rotation is observed within the
// window (or on the next resolve after a failure). Token refresh is
// automatic; the SDK's `setCallbackRefreshAuth` hands us the new token so we persist it
// (via `updatePortalTokenSecrets` — UPDATE-only, so it cannot resurrect a purged portal, #510).
//
// STATUS — this IS the crm-sync hot-path transport (see server/queue/worker.ts /
// portalSdkResolver.ts); the former hand-rolled `callRest` resolver was retired once the SDK
// became the default. Trade-off (#191): the SDK's automatic refresh runs OUTSIDE our per-portal
// advisory lock (ensureAccessToken, #35), so at scale-out two concurrent same-portal refreshes
// can race the refresh-token rotation. We accept it the way ai-price-import does: the persist is
// UPDATE-only (`updatePortalTokenSecrets`) and each rebuild re-reads the DB token, so a lost
// race is a TRANSIENT job failure that BullMQ retries recover — not permanent cred corruption.
// The advisory lock still guards the PROACTIVE keep-alive cron (#175).
//
// This is a server-only module, so it uses the SDK the normal way: a value import and a
// real `new B24OAuth(...)` in `makePortalSdkCall`. The pure mapping helpers
// (`oauthParamsFromToken`/`tokenFromOAuthParams`) and the REST wrapper (`makeSdkRestCall`,
// which takes a STRUCTURAL client) stay unit-testable with a fake — no live portal needed.
// Typing the constructed client as `OAuthCallClient` also acts as the compile-time drift
// guard: if a `@bxshefby/b24jssdk` minor/patch (Dependabot) renames/removes `actions` or
// `setCallbackRefreshAuth`, `typecheck:server` fails at that assignment rather than only
// on the live smoke-test.

import { B24OAuth, ParamsFactory } from '@bxshefby/b24jssdk'
import type { AuthData, B24OAuthParams, B24OAuthSecret, CallbackRefreshAuth, CustomRefreshAuth } from '@bxshefby/b24jssdk'
import type { BatchCommand, RestBatch, RestCall } from './companyLookup'
import { getToken, markGrantRevoked, markSubscriptionEnded, updatePortalTokenSecrets, type PortalToken, type QueryFn } from './tokenStore'
import { assertPortalHost } from './b24Rest'
import { withDependencySpan } from './telemetrySpan'
import { firstPortalErrorCode, portalErrorCode, PortalRestError } from './portalError'
import { isGrantDead } from '../../app/utils/portalReaper'
import { isSubscriptionEnded, SUBSCRIPTION_ENDED_RE } from '../../app/utils/portalSubscription'

/** B24 OAuth server endpoint (constant — the SDK refreshes tokens against it). */
const B24_SERVER_ENDPOINT = 'https://oauth.bitrix.info/rest/'

/** The slice of a B24 OAuth client this adapter uses — structural so tests inject a fake
 *  and the real `B24OAuth` satisfies it (checked where the client is constructed). */
export interface OAuthCallClient {
  actions: {
    v2: {
      call: { make: (o: { method: string, params?: Record<string, unknown> }) => Promise<SdkAjaxResult> }
      batch: { make: (o: { calls: Array<[string, Record<string, unknown>]>, options?: Record<string, unknown> }) => Promise<SdkBatchResult> }
    }
  }
  setCallbackRefreshAuth: (cb: CallbackRefreshAuth) => void
  /** Override the OAuth refresh with a custom handler. The FRAME client (no server-side
   *  refresh token) sets this to hard-reject instead of POSTing an empty refresh_token to the
   *  OAuth server (see makeFrameRestCall). */
  setCustomRefreshAuth: (cb: CustomRefreshAuth) => void
  /** Auth manager — `refreshAuth()` forces a PROACTIVE token refresh through the SDK (POST to the
   *  OAuth server), firing the setCallbackRefreshAuth callback. Used by `sdkRefreshTransport` so the
   *  keep-alive cron's refresh (#175) goes through the SAME jssdk transport as everything else,
   *  while `ensureAccessToken` keeps its per-portal advisory lock (#35) around it. */
  auth: { refreshAuth: () => Promise<AuthData | false> }
  /** Tune the built-in RestrictionManager (rate-limit + retry). We use it to turn OFF the
   *  in-client network/5xx retry on our per-portal + frame clients (#123) — see disableSdkRetry.
   *  The SDK types this async (Promise<void>); we call it fire-and-forget because the retry
   *  config is applied synchronously (RestrictionManager.setConfig assigns `#config` before its
   *  first await), so `maxRetries`/`retryOnNetworkError` are in effect before the first call. */
  setRestrictionManagerParams: (params: Record<string, unknown>) => void
}

/** The bits of the SDK's batch `Result` we read: overall success + the data payload.
 *  `getData()` is typed `unknown` because the SDK's `CallBatchResult<T>` is a UNION
 *  (array / keyed-record / simple) — with ARRAY `calls` + `returnAjaxResult:true` it is
 *  `AjaxResult[]` at runtime, which `makeSdkBatchCall` coerces to. Typing it `unknown`
 *  keeps the structural drift-guard (the real `B24OAuth` must still satisfy this shape). */
export interface SdkBatchResult {
  isSuccess: boolean
  getErrorMessages: () => string[]
  /** Same purpose as on `SdkAjaxResult` (#572): the portal code lives on the error objects, not in
   *  the message. Optional for the same forward-compatibility reason. */
  getErrors?: () => Iterable<unknown>
  getData: () => unknown
}

/** Max commands per B24 batch request (hard API limit); larger fan-outs are chunked. */
export const SDK_BATCH_MAX = 50

/** The bits of the SDK's `AjaxResult` we read. NB: `getData()` returns ONLY
 *  `{ result, time }` — it DROPS the top-level `total`/`next` list-pagination siblings
 *  that the raw `callRest` envelope carries. `makeSdkRestCall` re-attaches them from
 *  `getTotal()`/`isMore()` so both transports hand list consumers the same shape (see
 *  there). `getTotal`/`isMore` are optional so a future SDK bump that drops the (already
 *  `@deprecated`) `getTotal()` degrades gracefully rather than failing to typecheck. */
export interface SdkAjaxResult {
  isSuccess: boolean
  getData: () => Record<string, unknown> | null | undefined
  getErrorMessages: () => string[]
  /** The error OBJECTS — the machine-readable portal code is read off them (#572).
   *  `getErrorMessages()` yields only `e.message`, which on a real portal error equals the
   *  description WITHOUT the code, so without this accessor `INVALID_ARG_VALUE` never reached the
   *  caller at all. Optional for the same reason as `getTotal`: a major SDK bump must not break
   *  typecheck. */
  getErrors?: () => Iterable<unknown>
  getTotal?: () => number
  isMore?: () => boolean
}

/** Map our stored `PortalToken` to the SDK's `B24OAuthParams`. `nowMs` is passed in
 *  (not read from the clock) so the mapping is pure/testable. Fields we don't persist
 *  are defaulted: `userId` (0 — used only for the SDK's admin-init, not REST calls),
 *  `scope` (from `opts` or empty), `status` (`'L'` local app). `expires` is seconds.
 *
 *  SSRF (#149): `domain` becomes the SDK's `clientEndpoint` (`https://<host>/rest/`) — the actual
 *  URL every REST call hits. This is the SINGLE chokepoint where that URL is built, for BOTH the
 *  stored-token path (`makePortalSdkClient`) and the frame path (`makeFrameRestCall`), so the
 *  allow-list gate lives here. The stored domain is written from an install event whose
 *  `member_id`/domain are client-controlled and only later bound; validating at USE-time (where
 *  the URL is formed) is defense-in-depth that no write path can bypass. `assertPortalHost`
 *  returns the CLEAN parsed host (no `x.bitrix24.by@evil.com` userinfo swap) and throws on a
 *  disallowed host. */
export function oauthParamsFromToken(token: PortalToken, opts: { nowMs: number, scope?: string }): B24OAuthParams {
  const domain = assertPortalHost(token.domain)
  return {
    applicationToken: token.applicationToken,
    userId: 0,
    memberId: token.memberId,
    accessToken: token.accessToken,
    refreshToken: token.refreshToken,
    expires: Math.floor(token.expiresAt / 1000),
    expiresIn: Math.max(0, Math.floor((token.expiresAt - opts.nowMs) / 1000)),
    scope: opts.scope ?? '',
    domain,
    clientEndpoint: `https://${domain}/rest/`,
    serverEndpoint: B24_SERVER_ENDPOINT,
    status: 'L' // EnumAppStatus.Local — not consulted for REST calls
  }
}

/** Map the SDK's refreshed `B24OAuthParams` back to our `PortalToken` for persistence.
 *  `applicationToken` is preserved from params (write-once in the store regardless). */
export function tokenFromOAuthParams(p: B24OAuthParams): PortalToken {
  return {
    memberId: p.memberId,
    domain: p.domain,
    accessToken: p.accessToken,
    refreshToken: p.refreshToken,
    expiresAt: p.expires * 1000,
    applicationToken: p.applicationToken
  }
}

/** Build the refresh callback the SDK invokes after it renews the access token —
 *  persists the fresh token to our store so the next job/instance starts current. */
export function buildRefreshPersist(save: (t: PortalToken) => Promise<void>): CallbackRefreshAuth {
  return async ({ b24OAuthParams }) => {
    await save(tokenFromOAuthParams(b24OAuthParams))
  }
}

/** Wrap a B24 OAuth client as our `RestCall`: run the (rate-limited, auto-retried)
 *  call and unwrap the REST envelope, or throw the SDK's error messages. Throwing (not
 *  returning an error object) keeps the contract our lookups rely on — a failed call
 *  fails the crm-sync job for a clean retry, same as the hand-rolled `callRest`.
 *  REACTIVE REFRESH is the SDK's, not ours: `AbstractHttp._makeRequestWithAuthRetry`
 *  (node_modules/@bxshefby/b24jssdk .../core/http/abstract-http.mjs) catches a `401` with
 *  code `expired_token`/`invalid_token` (its `_isAuthError`, the same predicate as our
 *  retired `isExpiredTokenError`), calls `refreshAuth()` and replays the request ONCE —
 *  concurrent 401s coalesce into a single in-flight refresh. So a clock-fresh-but-server-
 *  rejected token self-heals here instead of failing the job. This behaviour is the SDK's
 *  internal contract (verified against the pinned version); a major bump should re-verify it.
 *  NB (#78): the raw `callRest` carried an opt-in `[rest-timing]` line; it was retired with the
 *  #191 migration. The SDK's RestrictionManager exposes its own timing/queue stats — hook deep
 *  telemetry (Prometheus/bull-board, #78) into that rather than re-wrapping this call. */
/** Reconstruct our full REST envelope from an SDK `AjaxResult`. getData() returns a
 *  FROZEN `{ result, time }` and DROPS the top-level `total`/`next` list-pagination
 *  siblings that the raw `callRest` envelope carries and our list paginators read
 *  (`paymentLookup.dealListTotal` / `negativeStages.loadCategoryIds` do `Number(resp.total)`).
 *  Without re-attaching them, a >1-page list — a company with >50 deals, a portal with >50
 *  funnels — is SILENTLY truncated to the first page (a lost amount → manual/none; an overflow
 *  funnel's negative stages dropped → fail-open). Spread to unfreeze, then re-attach from the
 *  SDK's accessors. Attaching `total` on a non-list response is harmless (consumers ignore it);
 *  `getTotal()` returns 0 when absent, loop-equivalent to the raw `NaN`.
 *  `reattachNext` is CALL-PATH ONLY: on a single call `isMore()` is reliable (a non-paginated
 *  response has no `next` key → `isMore()` false). In a BATCH the SDK synthesizes `next: 0` on
 *  every row (abstract-processing sets `next = parseInt(result_next || '0')`), and
 *  `AjaxResult.isMore()` returns `isNumber(0) === true` — so `isMore()` is stuck true for every
 *  batched row. Reattaching `next` there would stamp a spurious "more pages" on single-page
 *  batched envelopes (a future batched `*.list` consumer paginating on `resp.next` would loop),
 *  so batch callers pass `false`. `total` has no such issue (0 both paths). */
function sdkEnvelope(res: SdkAjaxResult, reattachNext = true): Record<string, unknown> {
  const envelope = { ...(res.getData() ?? {}) } as Record<string, unknown>
  if (envelope.total === undefined && typeof res.getTotal === 'function') envelope.total = res.getTotal()
  if (reattachNext && envelope.next === undefined && typeof res.isMore === 'function' && res.isMore()) envelope.next = true
  return envelope
}

/**
 * Run the SDK call and, if its REACTIVE refresh reports a dead grant, record that (#574).
 *
 * ⚠ THIS is where a vanished portal is actually noticed first, and getting that wrong was the
 * central mistake in the first cut of #574. The mark used to live only in `ensureAccessToken`,
 * which has exactly ONE caller — the daily keep-alive — and whose selection window is
 * `[now-180d, now-177d)`. A portal that dies today would therefore be probed only during a
 * ~3-day window ~177 days later, so `PORTAL_REAP_DAYS=30` really meant "~207 days, if we happened
 * to probe in those three days".
 *
 * ⚠ Meanwhile the realistic dead portal is NOT quiet: its `bank_tokens` survive, the cron keeps
 * polling its accounts, and every resulting crm-sync job comes through here. So this path sees
 * the dead grant within a day — and it is also the path that has something worth protecting
 * (a portal that never connected a bank has no bank credentials to leak).
 *
 * ⚠ BEST EFFORT and never swallows: the original error is always rethrown. Marking is a side
 * note about the portal, not the outcome of the call.
 */
async function callAndWatchGrant(
  client: OAuthCallClient,
  method: string,
  params: Record<string, unknown>,
  opts: PortalCallOpts
): Promise<SdkAjaxResult> {
  try {
    const res = await client.actions.v2.call.make({ method, params })
    // ⚠ Подписка отдаётся и ФАКТОМ ОТКАЗА, и провалившимся результатом, поэтому проверяются оба
    // пути. Живой лог 2026-08-25 показал текст в сообщении задачи, а какой именно веткой он туда
    // пришёл — не наблюдалось; закрывать надо обе, иначе метка не встанет ровно в половине случаев.
    if (!res.isSuccess) await noteSubscription(res.getErrorMessages().join('; '), opts, params)
    return res
  } catch (e) {
    const { memberId, onGrantDead } = opts
    if (memberId && onGrantDead && isGrantDead(portalErrorCode(e))) {
      try {
        await onGrantDead(memberId)
      } catch {
        // A failed mark must not mask the portal error the caller is waiting for.
      }
    }
    await noteSubscription(e, opts, params)
    throw e
  }
}

/** Что мы умеем заметить попутно, вызывая портал хранимым токеном. */
export interface PortalCallOpts {
  memberId?: string
  /** Грант мёртв — приложение удалили в портале (#574). */
  onGrantDead?: (memberId: string) => Promise<void>
  /** Подписка на REST истекла — клиент не оплатил (#614). Портал ЖИВ, стирать его нельзя. */
  onSubscriptionEnded?: (memberId: string) => Promise<void>
}

/**
 * Несут ли параметры вызова ту же фразу, по которой мы опознаём мёртвую подписку.
 *
 * ⚠ Ошибаемся в сторону «несут»: несериализуемые параметры (циклическая ссылка) дают `true`, то
 * есть метка НЕ ставится. Пропущенная метка стоит суток отсрочки, ложная — отключения банка у
 * исправного портала.
 */
function echoesSubscriptionPhrase(params: Record<string, unknown>): boolean {
  try {
    return SUBSCRIPTION_ENDED_RE.test(JSON.stringify(params) ?? '')
  } catch {
    return true
  }
}

/**
 * Отметить истёкшую подписку, если отказ говорит именно о ней (#614).
 *
 * ⚠ ЛУЧШИЕ УСИЛИЯ и никогда не подменяет исходную ошибку: вызывающий ждёт отказа портала, а не
 * отказа нашей записи. Тот же контракт, что у `onGrantDead`.
 */
async function noteSubscription(
  reason: unknown, opts: PortalCallOpts, params: Record<string, unknown>
): Promise<void> {
  const { memberId, onSubscriptionEnded } = opts
  if (!memberId || !onSubscriptionEnded || !isSubscriptionEnded(reason)) return
  // ⚠ ЕСЛИ ЭТУ ФРАЗУ ОТПРАВИЛИ МЫ САМИ — увидеть её в ответе не значит ничего. Признак у нас
  // текстовый (машинного кода Bitrix24 на этот отказ не даёт), а часть параметров записи — текст
  // ПЛАТЕЛЬЩИКА: назначение платежа, имя контрагента. Отрази портал такое значение в описании
  // ошибки — и любой, кто перечислит рубль с нужным назначением, поставил бы чужому порталу метку
  // «подписка мертва», а через четверо суток тому отключило бы банк. Отражает ли Bitrix24
  // параметры в тексте отказа, мы НЕ замеряли; проверка стоит один `JSON.stringify` и делает
  // ответ на этот вопрос неважным.
  if (echoesSubscriptionPhrase(params)) return
  try {
    await onSubscriptionEnded(memberId)
  } catch {
    // см. выше
  }
}

export function makeSdkRestCall(client: OAuthCallClient, opts: PortalCallOpts = {}): RestCall {
  return (method, params) => withDependencySpan(
    // system/method/scope describe the SHAPE of the call; portal is hashed. Params (which can
    // carry account/amount/purpose in a filter) are NEVER attached — see telemetryAttributes.
    { system: 'bitrix24', operation: method, method, scope: method.split('.')[0], memberId: opts.memberId },
    async () => {
      const res = await callAndWatchGrant(client, method, params, opts)
      if (!res.isSuccess) {
        // ⚠ Throw WITH the portal code (#572). The old bare `new Error(messages)` dropped it for
        // good, leaving the parsing of a localized description as the only way to tell a SETTINGS
        // error («no such field») from a transport failure. The message text is unchanged, so
        // callers that log or match on it (`classifyProvisionError`) see exactly what they did.
        //
        // ⚠ This branch is NOT the main path for the #572 case: `INVALID_ARG_VALUE` is a HARD code
        // for the SDK, so `abstract-http.mjs` throws its own `AjaxError` before we ever get a failed
        // result (measured — see `portalError.ts`). It still matters for SOFT codes, and
        // `portalErrorCode` reads either shape.
        throw new PortalRestError(
          res.getErrorMessages().join('; ') || `B24 REST ${method} failed`,
          firstPortalErrorCode(res),
          method
        )
      }
      return sdkEnvelope(res)
    }
  )
}

/** Wrap a B24 OAuth client as our `RestBatch`: run many independent commands in as few
 *  round-trips as possible (chunked to `SDK_BATCH_MAX`) and return their envelopes IN ORDER.
 *  HALT-ON-ERROR: if the batch fails OR any single command fails, THROW — same fail-the-job
 *  contract as `makeSdkRestCall`, so a batched fan-out never silently drops a command (a failed
 *  `crm.status.list` must fail the job, not shrink the negative-stage set → fail-open). The
 *  SDK's per-instance RestrictionManager rate-limits the batch requests like single calls. */
export function makeSdkBatchCall(client: OAuthCallClient, opts: { memberId?: string } = {}): RestBatch {
  // One dependency span per logical batch (all chunks) — symmetric with the single-call path
  // (#78); `dep.op_count` carries the command count (shape, not content). No-op when off.
  return (calls: BatchCommand[]) => withDependencySpan(
    { system: 'bitrix24', operation: 'batch', method: 'batch', memberId: opts.memberId, opCount: calls.length },
    async () => {
      const out: Record<string, unknown>[] = []
      for (let i = 0; i < calls.length; i += SDK_BATCH_MAX) {
        const chunk = calls.slice(i, i + SDK_BATCH_MAX)
        const res = await client.actions.v2.batch.make({
          calls: chunk.map(c => [c.method, c.params ?? {}] as [string, Record<string, unknown>]),
          options: { isHaltOnError: true, returnAjaxResult: true }
        })
        // ⚠ Same contract as the single-call path (#572): a batch failure carries its portal code
        // too. Leaving a bare `Error` here would put two sibling throw sites under two different
        // guarantees — exactly the drift `portalError.ts` was written to end — and would silently
        // give `portalErrorCode(e) === ''` to any future batched consumer of the classifier.
        if (!res.isSuccess) throw new PortalRestError(res.getErrorMessages().join('; ') || 'B24 batch failed', firstPortalErrorCode(res), 'batch')
        // ARRAY calls + returnAjaxResult:true → getData() is an AjaxResult[] in input order
        // (the SDK's union type widens to `unknown`; coerce to the array form we requested).
        const rows = (res.getData() ?? []) as SdkAjaxResult[]
        // A command that itself failed is not `isSuccess` even when the batch envelope is —
        // surface it as a throw (halt-on-error semantics for the whole job).
        for (const row of rows) {
          if (!row.isSuccess) throw new PortalRestError(row.getErrorMessages().join('; ') || 'B24 batch command failed', firstPortalErrorCode(row), 'batch')
          out.push(sdkEnvelope(row, false)) // reattachNext:false — batch rows always carry next:0 (see sdkEnvelope)
        }
      }
      return out
    }
  )
}

/** I/O the portal-bound factory needs, injected for testability. The SDK client itself is
 *  NOT injected — this module owns `new B24OAuth(...)`; only its inputs (token store,
 *  creds, clock) come from the caller. */
export interface SdkPortalDeps {
  loadToken: (memberId: string) => Promise<PortalToken | null>
  saveToken: (token: PortalToken) => Promise<void>
  creds: B24OAuthSecret
  now: () => number
  scope?: string
  /** Record that this portal's grant is dead (#574). Optional: without it nothing changes except
   *  that the reaper stops being told — which is exactly the failure mode #574 started from, so
   *  the live wiring in `sdkPortalDeps` always provides it. */
  onGrantDead?: (memberId: string) => Promise<void>
  /** Подписка портала на REST истекла (#614). Та же необязательность и та же причина, что у `onGrantDead`. */
  onSubscriptionEnded?: (memberId: string) => Promise<void>
}

/** Error thrown when a FRAME token hits an auth error. Carries `invalid_token` so the shape
 *  matches what B24 itself returns for a rejected token — a rejected frame token is "invalid",
 *  not "expired, refresh me" (we hold no refresh token for it). */
export const FRAME_TOKEN_REJECTED = 'invalid_token: frame access token cannot be refreshed'

/** DISABLE the SDK's in-client retry on our per-portal + frame clients (#123, parity with
 *  ai-price-import). Keep the default leaky-bucket throttle (drainRate 2 / burst 50 — it
 *  PROACTIVELY prevents QUERY_LIMIT_EXCEEDED so no reactive retry is needed for rate limits; NB the
 *  bucket is PER-INSTANCE (per memoised job client), so that guarantee holds at the default
 *  concurrency 1 / single replica — at QUEUE_CONCURRENCY>1 or multi-replica the portal's server-side
 *  ~2 req/s is shared across buckets, and a residual QUERY_LIMIT_EXCEEDED then escalates to a
 *  (idempotent) BullMQ job retry instead of an in-SDK backoff),
 *  but `maxRetries:1` (one attempt, no retry) + `retryOnNetworkError:false`: a crm-sync job
 *  issues NON-IDEMPOTENT writes (`crm.activity.todo.add`, and the allocation mutations),
 *  and ANY in-SDK retry — after a client timeout OR a server 5xx, where the request may have
 *  already COMMITTED — would silently DUPLICATE the entity (Bitrix does not enforce
 *  originId/xmlId uniqueness, so the marker wouldn't stop a second row within one call). We let
 *  the whole BullMQ job fail and retry instead, where our writes ARE idempotent (crm-sync
 *  read-before-write by origin marker; the mutations pre-check applied state). Must spread the
 *  full default params — RestrictionManager.setConfig REPLACES the config wholesale, so a partial
 *  object would blank the rate-limit/operating-limit sections. Fire-and-forget is safe: the
 *  config assignment is synchronous (see setRestrictionManagerParams doc above). Shared by the
 *  crm-sync and frame clients (the frame client wants fail-fast too — one attempt → its custom
 *  hard-reject, no retry). */
function disableSdkRetry(client: OAuthCallClient): void {
  client.setRestrictionManagerParams({ ...ParamsFactory.getDefault(), maxRetries: 1, retryOnNetworkError: false })
}

/** Build a `RestCall` bound to one portal, backed by a per-portal `B24OAuth` instance
 *  (its own rate-limiter bucket) with refresh-persistence wired. `null` when the portal
 *  has no stored token (uninstalled / demo). This IS the crm-sync transport
 *  (portalSdkResolver.ts memoises it per portal per job).
 *  NB: the SDK refreshes REACTIVELY — on the first `expired_token`/401 it refreshes and
 *  retries, costing one extra round-trip on the first call after expiry (no pre-emptive
 *  refresh; the SDK handles it transparently). In-client network/5xx RETRY is disabled
 *  (`disableSdkRetry`, #123) so a committed-but-timed-out non-idempotent create can't be
 *  silently duplicated; the BullMQ job retry (idempotent) recovers instead. */
export async function makePortalSdkClient(memberId: string, deps: SdkPortalDeps): Promise<OAuthCallClient | null> {
  const token = await deps.loadToken(memberId)
  if (!token) return null
  // Typing the instance as OAuthCallClient is the drift guard: the real B24OAuth must
  // still expose the `actions` / `setCallbackRefreshAuth` shape this adapter relies on.
  const client: OAuthCallClient = new B24OAuth(oauthParamsFromToken(token, { nowMs: deps.now(), scope: deps.scope }), deps.creds)
  client.setCallbackRefreshAuth(buildRefreshPersist(deps.saveToken))
  disableSdkRetry(client)
  return client
}

export async function makePortalSdkCall(memberId: string, deps: SdkPortalDeps): Promise<RestCall | null> {
  const client = await makePortalSdkClient(memberId, deps)
  // `onGrantDead` is what makes the reaper's signal timely (#574) — see `callAndWatchGrant`.
  return client ? makeSdkRestCall(client, { memberId, onGrantDead: deps.onGrantDead, onSubscriptionEnded: deps.onSubscriptionEnded }) : null
}

/** Build a `RestCall` from an ad-hoc FRAME token (the `X-B24-Domain` + Bearer access token a
 *  UI iframe route presents), backed by a jssdk `B24OAuth` — so the frame-token routes go
 *  through the SAME SDK transport (rate-limiter, envelope, error contract) as crm-sync instead
 *  of the raw `$fetch` `callRest`.
 *
 *  SSRF: the domain is caller-supplied, so it is routed through `assertPortalHost` (the shared
 *  #149 gate) BEFORE the client is built — the SDK's `clientEndpoint` (`https://<host>/rest/`)
 *  can only be a real portal host, and the CLEAN parsed host is used (no userinfo-trick origin
 *  swap). Throws on a disallowed host, like `callRest` did — but NOTE this throw is SYNCHRONOUS
 *  (it happens while building the `RestCall`, before any promise is returned), whereas the raw
 *  `callRest` rejected a promise. Every current caller invokes this inside an `async` wrapper or
 *  a `try` (settingsHandler, the `validateFrame` closures, chat-search), so both forms are
 *  absorbed identically; a future caller relying on `.catch()` without a `try` would miss it.
 *
 *  NO REFRESH: a frame access token is short-lived but FRESH (the iframe just minted it), and we
 *  hold no refresh token for it, so `refreshToken` is empty and `expiresAt` is set ahead — the
 *  SDK won't pre-emptively refresh, and a single call succeeds. `creds` are only structurally
 *  required by the `B24OAuth` constructor (used solely on a refresh that never happens here). A
 *  new client per call is fine: these are low-frequency, user-triggered UI calls.
 *
 *  REJECTED TOKEN: if the frame token is actually rejected (401 `expired_token`/`invalid_token`),
 *  a HARD-REJECT via `setCustomRefreshAuth` throws `FRAME_TOKEN_REJECTED` immediately instead of
 *  the SDK POSTing an empty `refresh_token` to the OAuth server (a guaranteed-failing, wasted
 *  round-trip). #123-style retry is also disabled so it fails fast. Either way the caller's
 *  try/catch turns it into the same error response it already returns for a bad token. */
export function makeFrameClient(
  domain: string,
  accessToken: string,
  creds: B24OAuthSecret,
  opts: { now: () => number, scope?: string }
): OAuthCallClient {
  const host = assertPortalHost(domain) // SSRF gate + clean hostname (throws if not allow-listed)
  const nowMs = opts.now()
  const token: PortalToken = {
    memberId: '', domain: host, accessToken, refreshToken: '', applicationToken: '',
    expiresAt: nowMs + 3_600_000
  }
  const client: OAuthCallClient = new B24OAuth(oauthParamsFromToken(token, { nowMs, scope: opts.scope }), creds)
  // A frame token has no refresh path: any auth error is a hard rejection, not "refresh me".
  client.setCustomRefreshAuth(() => Promise.reject(new Error(FRAME_TOKEN_REJECTED)))
  disableSdkRetry(client)
  return client
}

export function makeFrameRestCall(...args: Parameters<typeof makeFrameClient>): RestCall {
  return makeSdkRestCall(makeFrameClient(...args))
}

// ── OAuth refresh transport (keep-alive cron, #175) ──────────────────────────────────────
// Force-refresh a portal's OAuth token THROUGH the SDK (`auth.refreshAuth()`) instead of the raw
// $fetch this module used to do — so the keep-alive refresh (#175) goes through the SAME jssdk
// transport as everything else. It stays wired as `ensureAccessToken`'s `postRefresh`, so the
// per-portal advisory lock + in-lock re-read + UPDATE-only persist (#35) still wrap it unchanged.
// (This is the deliberate exception to "all crm-sync REST is reactive-refresh-only": the idle
// keep-alive path needs the lock the SDK's own reactive refresh bypasses.)

/** Race a promise against a timeout, clearing the timer on either settle path (no dangling timer on
 *  the fast path). The SDK's refresh axios has NO timeout of its own, but the refresh runs INSIDE
 *  `ensureAccessToken`'s advisory lock holding a pooled pg connection — a hung OAuth server must not
 *  pin the lock. On timeout we reject (ensureAccessToken then releases the lock/connection).
 *  KNOWN EDGE (accepted, mirrors ai-price-import): the SDK's refresh axios exposes no abort signal,
 *  so the orphaned request is NOT cancelled. If the OAuth server was merely slow and the refresh
 *  SUCCEEDS server-side AFTER we timed out + rolled back, it has ROTATED the refresh token (issued a
 *  new one, invalidated the old) — but we discarded that response and kept the old (now dead) refresh
 *  token. That does NOT self-heal: subsequent ticks/reactive refreshes reuse the dead token → the
 *  portal's auth stays broken until a reinstall (a #35-class break, reintroduced only on this narrow
 *  path). The old raw ofetch path aborted the request on timeout, shrinking this window; the SDK
 *  gives us no equivalent. Accepted because it's LOW risk — the token endpoint answers well under a
 *  second, so a >15s-yet-successful refresh is a corner case, and it's the idle keep-alive path only —
 *  and the lock-safety is worth it. Follow-up: an operator-reauth path (cf. ai-price-import #132) or
 *  an abortable refresh would close it. Exported for the unit test. */
export function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`b24 oauth refresh: no response within ${ms}ms`)), ms)
    p.then(
      (v) => {
        clearTimeout(timer)
        resolve(v)
      },
      (e) => {
        clearTimeout(timer)
        reject(e)
      }
    )
  })
}

/** Map the SDK's refreshed params/authData → the raw `oauth/token` JSON shape our
 *  `parseRefreshResponse` (b24Oauth.ts) consumes. `captured` (from the setCallbackRefreshAuth
 *  callback) carries the fuller field set; `authData` (the refreshAuth return) is the fallback.
 *  `access_token`/`refresh_token` are left UNDEFINED when neither source has them (never coerced to
 *  '') — a malformed 200 must still fail `parseRefreshResponse`'s access_token guard and THROW,
 *  not persist blank credentials over a live portal (fail-closed, same as the old raw path). Pure. */
export function rawTokenFromRefresh(captured: B24OAuthParams | undefined, authData: AuthData | false): Record<string, unknown> {
  const a = authData || undefined
  return {
    access_token: captured?.accessToken ?? a?.access_token,
    refresh_token: captured?.refreshToken ?? a?.refresh_token,
    expires_in: captured?.expiresIn ?? a?.expires_in,
    member_id: captured?.memberId ?? a?.member_id,
    client_endpoint: captured?.clientEndpoint
  }
}

/** Build an `ensureAccessToken.postRefresh` backed by the SDK: given the form-encoded refresh body
 *  (`buildRefreshBody` → `grant_type/client_id/client_secret/refresh_token`), it drives a transient
 *  `B24OAuth.auth.refreshAuth()` and returns the raw token JSON `parseRefreshResponse` expects. The
 *  body is parsed back (rather than changing `ensureAccessToken`'s DI contract) so the pure refresh
 *  logic + its advisory-lock/re-read tests stay untouched. The transient client's `domain` is a
 *  placeholder — `refreshAuth` POSTs to `serverEndpoint` (oauth.bitrix.info), never the portal host.
 *  Bounded by `timeoutMs` (the refresh runs inside the advisory lock; see `withTimeout`). */
export function sdkRefreshTransport(opts: { timeoutMs?: number } = {}): (body: string) => Promise<unknown> {
  const timeoutMs = opts.timeoutMs ?? 15_000
  return async (body) => {
    const p = new URLSearchParams(body)
    const oauthParams: B24OAuthParams = {
      applicationToken: '', userId: 0, memberId: '', accessToken: '',
      refreshToken: p.get('refresh_token') ?? '',
      expires: 0, expiresIn: 0, scope: '',
      domain: 'oauth.bitrix.info',
      clientEndpoint: 'https://oauth.bitrix.info/rest/',
      serverEndpoint: B24_SERVER_ENDPOINT,
      status: 'L'
    }
    const client: OAuthCallClient = new B24OAuth(oauthParams, { clientId: p.get('client_id') ?? '', clientSecret: p.get('client_secret') ?? '' })
    // No `disableSdkRetry` here (unlike the per-portal / frame clients): `auth.refreshAuth` POSTs
    // via its own plain axios instance to the OAuth server, NOT through the RestrictionManager's
    // retry loop (that wraps `actions.v2.call.make` only), so there is no in-SDK retry to disable —
    // this is a single POST, bounded by `withTimeout` below.
    // Capture the refreshed params (fuller than the refreshAuth return); persistence stays with
    // ensureAccessToken (this callback only RECORDS — it must not double-write to the store).
    let captured: B24OAuthParams | undefined
    client.setCallbackRefreshAuth(async ({ b24OAuthParams }) => {
      captured = b24OAuthParams
    })
    // Dependency span (#78): the token refresh is its own external POST — trace its latency/
    // outcome under a named `dep bitrix24 oauth.refresh`. No memberId in the refresh body.
    const authData = await withDependencySpan(
      { system: 'bitrix24', operation: 'oauth.refresh', method: 'oauth.refresh' },
      () => withTimeout(client.auth.refreshAuth(), timeoutMs)
    )
    return rawTokenFromRefresh(captured, authData)
  }
}

/** Live env/infra a portal-bound SDK transport needs, so the wiring lives in ONE place
 *  (the crm-sync worker builds it once). `query` is the pg call; `clientId`/`clientSecret`
 *  are the app OAuth creds (`B24_CLIENT_ID/SECRET`); `now` is injectable for tests. */
export interface SdkInfra {
  query: QueryFn
  clientId: string
  clientSecret: string
  now: () => number
  scope?: string
}

/** Bind `SdkPortalDeps` (token load + refresh-persist + creds + clock) to the live token
 *  store. `saveToken` persists a reactively-refreshed token with `eventTs=0` — the store's
 *  persist is `updatePortalTokenSecrets` — UPDATE-only (#510), so it can never re-create the row
 *  of a portal that was uninstalled mid-refresh.
 *
 *  ⚠ This USED to be an upsert, and the gap it left was real: unlike `ensureAccessToken` this
 *  path has no lock and no in-lock deleted-row re-check, so an uninstall committing while the
 *  refresh POST was in flight left behind a dead token row for a portal that had removed us.
 *  Self-limiting (obsolete creds, and the tombstone blocks every later persist), but still an
 *  OAuth token we had no business keeping. UPDATE-only removes the case rather than narrowing
 *  it — and retires the guarded-INSERT follow-up the store comment used to anticipate. */
export function sdkPortalDeps(infra: SdkInfra): SdkPortalDeps {
  return {
    loadToken: memberId => getToken(infra.query, memberId),
    saveToken: async (token) => {
      // ⚠ THROWS when the row is gone, and that is the whole point — traced through the SDK
      // during review. `setCallbackRefreshAuth` runs INSIDE `AuthOAuthManager.refreshAuth()`, and
      // if this callback resolves, `refreshAuth()` hands back fresh authData and
      // `_makeRequestWithAuthRetry` immediately REPLAYS the original failed REST call with it.
      // So swallowing the `false` would mean: the portal uninstalled us mid-refresh, we correctly
      // declined to store the token — and then the SDK went ahead and wrote an activity / posted a
      // chat message / mutated an allocation in that client's CRM anyway. Not keeping their data
      // is only half of it; not acting in their portal after they threw us out is the other half.
      //
      // Throwing rejects `refreshAuth()`, the replay never happens, and the crm-sync job fails for
      // a clean BullMQ retry — the same "throw → clean retry" contract the rest of this module
      // already relies on (`makeSdkRestCall`, `makeSdkBatchCall`).
      if (!await updatePortalTokenSecrets(infra.query, token)) {
        throw new Error('portal was uninstalled mid-refresh — token NOT stored, aborting the call')
      }
    },
    creds: { clientId: infra.clientId, clientSecret: infra.clientSecret },
    now: infra.now,
    scope: infra.scope,
    onGrantDead: memberId => markGrantRevoked(infra.query, memberId, infra.now()),
    onSubscriptionEnded: memberId => markSubscriptionEnded(infra.query, memberId, infra.now())
  }
}
