// Resolve a CRM company from a statement counterparty's settlement account.
//
// Bitrix24 stores a company's bank accounts on its REQUISITE's BANK DETAILS:
//   company ──(requisite)──> crm.requisite ──(bank detail)──> crm.requisite.bankdetail
// A bank detail's ENTITY_ID points at the requisite it belongs to; a requisite's
// ENTITY_TYPE_ID/ENTITY_ID point at the CRM object (company = 4). So the lookup is:
//   1. crm.requisite.bankdetail.list  filter {=RQ_ACC_NUM: acc}  → requisite ids (ENTITY_ID)
//   2. crm.requisite.list  filter {@ID: [ids]} (verify owner type)  → company id (ENTITY_ID)
//
// Belarusian portals often keep the account in RQ_IIK (ИИК) rather than RQ_ACC_NUM,
// so the counterparty lookup checks both fields; the my-company lookup retains the
// RQ_ACC_NUM-first fallback. If no counterparty matches, exact RQ_INN is checked. Everything here is
// pure over an injected `call(method, params)` so it unit-tests without the network.
//
// Two entry points share steps 1–2: `findCounterpartyCompany` (the counterparty by
// their account, then UNP if no company matches) and `findMyCompanyByAccount` (OUR company by OUR account — Этап C,
// same resolution + an `isMyCompany='Y'` filter). «My company» is a Company with
// `isMyCompany='Y'` (confirmed live), not a separate entity. `readCompanyResponsible` then reads
// the responsible of whichever company the activity goes to — the activity is put on that person.

import { portalUserId } from '../../app/utils/portalUser'
import { normalizeStatementTaxId } from '../../app/utils/statement'
import { portalErrorCode } from './portalError'
import { useServerLogger } from './serverLogger'

const log = useServerLogger('activity')

/** CRM entity type id for a Company (Lead=1, Deal=2, Contact=3, Company=4). */
export const CRM_ENTITY_TYPE_COMPANY = 4

/** Bank-detail fields that may hold the account number, tried in order. */
export const ACCOUNT_FIELDS = ['RQ_ACC_NUM', 'RQ_IIK'] as const

/** A REST caller bound to one portal (host + fresh access token already applied).
 *  CONTRACT: it MUST throw/reject on a transport or REST error. List responses are also validated. */
export type RestCall = (method: string, params: Record<string, unknown>) => Promise<Record<string, unknown>>

/** One command in a batch: a method + its params (like a single `RestCall`). */
export interface BatchCommand { method: string, params?: Record<string, unknown> }

/** A batched REST caller bound to one portal: run many independent commands in ONE
 *  round-trip and return their envelopes IN THE SAME ORDER as the input. Same error
 *  CONTRACT as `RestCall` — it MUST throw/reject if the batch fails OR any single command
 *  in it fails (halt-on-error), so a caller that would fail the job on a sequential error
 *  fails identically on a batched one (no silent per-command miss). Used to collapse an
 *  independent-call fan-out (e.g. per-funnel `crm.status.list`) into one request (#191). */
export type RestBatch = (calls: BatchCommand[]) => Promise<Record<string, unknown>[]>

/** Normalize an account for matching: trim and drop internal whitespace. B24
 *  stores accounts without spaces; statements sometimes group digits. */
export function normalizeAccount(account: string): string {
  return account.replace(/\s+/g, '').trim()
}

/** Pull the `ENTITY_ID` list out of a `*.list` REST response (as strings).
 *  Tolerates a missing/!array `result` and rows without the field. */
export function extractEntityIds(resp: Record<string, unknown>): string[] {
  const rows = resp?.result
  if (!Array.isArray(rows)) return []
  const ids: string[] = []
  for (const row of rows) {
    const id = (row as Record<string, unknown>)?.ENTITY_ID
    if (id !== undefined && id !== null && `${id}` !== '') ids.push(`${id}`)
  }
  return ids
}

/** Bank-detail filter for one account field (e.g. `{ '=RQ_ACC_NUM': '...' }`). Selects the field
 *  itself alongside `ENTITY_ID` so the caller can VERIFY each returned row (see
 *  `matchingEntityIds` — the filter alone cannot be trusted to have applied). */
export function bankDetailFilter(account: string, field: string): Record<string, unknown> {
  return { filter: { [`=${field}`]: account }, select: ['ID', 'ENTITY_ID', field], order: { ID: 'ASC' } }
}

/**
 * The `ENTITY_ID`s of rows whose `field` value REALLY equals the searched account.
 *
 * ⚠ This exists because the B24 filter cannot be trusted to have filtered — measured live on a
 * portal, not inferred:
 *   - an UNKNOWN filter field is silently IGNORED and the list returns EVERY row. With the raw
 *     `extractEntityIds` that turned «search by account» into «the portal's first company» the moment
 *     a field name drifted (typo, API rename) — the payment lands on the WRONG company's card with
 *     a green log, and with `autoDistribute` armed the mutation would follow it.
 *   - a `%` in the VALUE acts as a wildcard (`%30120A%` matched live). The counterparty account
 *     comes from the statement — on the manual path from a FILE an employee uploaded — and
 *     `normalizeAccount` strips only whitespace, so a malformed value reaches the filter as-is.
 *
 * Comparison is case-insensitive on the normalized forms: the live filter matches
 * case-insensitively (`by11…` found `BY11…`), so a case-only difference is a match B24 already
 * makes today and must not be dropped. A row whose value differs beyond case/whitespace is NOT a
 * match for OUR question, whatever the filter thought.
 */
export function matchingEntityIds(resp: Record<string, unknown>, field: string, account: string): string[] {
  const want = normalizeAccount(account).toUpperCase()
  const rows = resp?.result
  if (!Array.isArray(rows) || want === '') return []
  const ids: string[] = []
  for (const row of rows) {
    const r = row as Record<string, unknown>
    const value = r?.[field]
    // A MISSING field is not a match (fail-closed: select asks for it explicitly, a response
    // without it is off-contract). A present non-string scalar is COERCED, not rejected — the
    // sibling readers of these same fields (`extractEntityIds` here, `myCompanyRequisites.ts`)
    // already tolerate B24 returning numbers, and rejecting one would silently drop a REAL match.
    if (value === undefined || value === null) continue
    const text = typeof value === 'string' ? value : `${value}`
    if (normalizeAccount(text).toUpperCase() !== want) continue
    const id = r?.ENTITY_ID
    if (id !== undefined && id !== null && `${id}` !== '') ids.push(`${id}`)
  }
  return ids
}

/** Запрашиваем все найденные ID реквизитов: тип владельца проверяем в ответе.
 *  Иначе контакт и неполный ответ по компании становятся неразличимыми. */
export function requisiteFilter(requisiteIds: string[]): Record<string, unknown> {
  return { filter: { '@ID': requisiteIds }, select: ['ID', 'ENTITY_TYPE_ID', 'ENTITY_ID'], order: { ID: 'ASC' } }
}

/** `crm.item.list` params to keep only the «my company» rows among `companyIds`.
 *  `isMyCompany='Y'` is the flag that marks a Company as one of our own (Этап C). */
export function myCompanyFilter(companyIds: string[]): Record<string, unknown> {
  return { entityTypeId: CRM_ENTITY_TYPE_COMPANY, filter: { id: companyIds, isMyCompany: 'Y' }, select: ['id'] }
}

/** Pull the `id`s out of a `crm.item.list` response (`{result:{items:[{id}]}}`),
 *  tolerating a missing/!array `items`. Distinct from `extractEntityIds`, which
 *  reads the upper-cased `ENTITY_ID` of the requisite/bank-detail list methods. */
export function extractItemIds(resp: Record<string, unknown>): string[] {
  const items = (resp?.result as Record<string, unknown> | undefined)?.items
  if (!Array.isArray(items)) return []
  const ids: string[] = []
  for (const row of items) {
    const id = (row as Record<string, unknown>)?.id
    if (id !== undefined && id !== null && `${id}` !== '') ids.push(`${id}`)
  }
  return ids
}

/** Читаем все страницы REST 2.0. SDK может вернуть next=true вместо смещения.
 *  Некорректный ответ или зацикленная пагинация — ошибка, а не отсутствие совпадения. */
async function readListRows(
  method: string,
  params: Record<string, unknown>,
  call: RestCall,
  checkPage?: (items: Record<string, unknown>[], hasMore: boolean, firstPage: boolean) => Promise<boolean>
): Promise<Record<string, unknown>[]> {
  const rows: Record<string, unknown>[] = []
  let offset = 0
  let expectedTotal: number | undefined
  const seenIds = new Set<string>()
  for (let page = 0; page < 1000; page++) {
    const resp = await call(method, { ...params, ...(offset ? { start: offset } : {}) })
    if (!Array.isArray(resp.result) || Object.hasOwn(resp, 'error')) {
      throw new Error(`Некорректный ответ ${method}`)
    }
    const items = resp.result as Record<string, unknown>[]
    rows.push(...items)
    const total = Number(resp.total)
    // SDK может опустить total или вернуть 0 на последующих страницах. Не забываем уже известное число строк.
    if (Number.isSafeInteger(total) && total > 0) {
      if (expectedTotal !== undefined && expectedTotal !== total) throw new Error(`Некорректная пагинация ${method}`)
      expectedTotal = total
    }
    if (expectedTotal !== undefined && rows.length > expectedTotal) throw new Error(`Некорректная пагинация ${method}`)
    const hasNext = resp.next !== undefined && resp.next !== null && resp.next !== false
    const hasMore = hasNext || (expectedTotal !== undefined && rows.length < expectedTotal)
    // Если точный фильтр вернул посторонние строки и ещё страницы, не сканируем всю CRM.
    if (checkPage && !await checkPage(items, hasMore, offset === 0)) {
      if (offset) throw new Error(`Некорректная пагинация ${method}`)
      return []
    }
    if (offset || hasMore) {
      for (const row of items) {
        const id = String(row?.ID ?? '')
        if (!/^[1-9]\d*$/.test(id) || seenIds.has(id)) throw new Error(`Некорректная пагинация ${method}`)
        seenIds.add(id)
      }
    }
    if (!hasMore) return rows
    const next = resp.next === true || !hasNext ? offset + items.length : Number(resp.next)
    if (!items.length || !Number.isSafeInteger(next) || next !== offset + items.length) {
      throw new Error(`Некорректная пагинация ${method}`)
    }
    offset = next
  }
  throw new Error(`Не завершена пагинация ${method}`)
}

// Кэш только отрицательного результата формальной проверки на срок жизни REST-клиента портала.
const unsupportedAccountFields = new WeakMap<RestCall, Set<string>>()

/** Формальное описание полей запрашивается только при подозрении на игнорируемый фильтр.
 *  Отсутствующее поле подтверждаем метаданными, а ошибка API не становится промахом. */
async function bankDetailPageMatches(
  items: Record<string, unknown>[], hasMore: boolean, firstPage: boolean, field: string, account: string, call: RestCall
): Promise<boolean> {
  if (!items.length) return true
  const missingField = items.some(row => !row || !Object.hasOwn(row, field))
  if (firstPage && missingField && items.every(row => !row || !Object.hasOwn(row, field))) {
    const resp = await call('crm.requisite.bankdetail.fields', {})
    const fields = resp.result
    if (Object.hasOwn(resp, 'error') || !fields || typeof fields !== 'object' || Array.isArray(fields)
      || !Object.hasOwn(fields, 'ENTITY_ID')) throw new Error('Некорректный ответ crm.requisite.bankdetail.fields')
    if (!Object.hasOwn(fields, field)) {
      const unsupported = unsupportedAccountFields.get(call) ?? new Set<string>()
      unsupported.add(field)
      unsupportedAccountFields.set(call, unsupported)
      return false
    }
  }
  if (missingField) throw new Error('Некорректный ответ crm.requisite.bankdetail.list')
  const matches = items.filter(row => normalizeAccount(String(row[field] ?? '')).toUpperCase() === account.toUpperCase())
  if (matches.some(row => !/^[1-9]\d*$/.test(String(row.ENTITY_ID ?? '')))) {
    throw new Error('Некорректный ID банковского реквизита')
  }
  if (hasMore && matches.length !== items.length) throw new Error('Некорректная пагинация или фильтр crm.requisite.bankdetail.list')
  return true
}

/** Все компании со счётом. Для контрагента проверяем оба исторически поддерживаемых
 *  поля, чтобы дубликат в другом поле не делал выбор произвольным. Поиск нашей
 *  компании сохраняет прежний приоритет RQ_ACC_NUM → RQ_IIK. */
export async function resolveCompanyIdsByAccount(account: string, call: RestCall, allFields = false): Promise<string[] | null> {
  const acc = normalizeAccount(account)
  // Запрос с шаблоном может привести к полному сканированию CRM.
  if (!acc || /[%_*]/.test(acc)) return []

  const requisiteIds = new Set<string>()
  for (const field of ACCOUNT_FIELDS) {
    if (unsupportedAccountFields.get(call)?.has(field)) continue
    const rows = await readListRows('crm.requisite.bankdetail.list', bankDetailFilter(acc, field), call,
      (items, hasMore, firstPage) => bankDetailPageMatches(items, hasMore, firstPage, field, acc, call))
    for (const id of matchingEntityIds({ result: rows }, field, acc)) requisiteIds.add(id)
    if (requisiteIds.size && !allFields) break
  }

  const ids = [...requisiteIds]
  const companies = new Set<string>()
  for (let i = 0; i < ids.length; i += 50) {
    const chunk = ids.slice(i, i + 50)
    const expected = new Set(chunk)
    const rows = await readListRows('crm.requisite.list', requisiteFilter(chunk), call, async (items, hasMore) => {
      if (hasMore && items.some(row => !expected.has(String(row?.ID ?? '')))) {
        throw new Error('Некорректная пагинация или фильтр crm.requisite.list')
      }
      return true
    })
    const received = new Set<string>()
    for (const row of rows) {
      if (!/^[1-9]\d*$/.test(String(row?.ID ?? ''))) throw new Error('Некорректный ID реквизита')
      if (!expected.has(String(row.ID))) continue
      received.add(String(row.ID))
      const type = String(row.ENTITY_TYPE_ID ?? '')
      if (!/^[1-9]\d*$/.test(type)) throw new Error('Некорректный тип владельца реквизита')
      if (type !== String(CRM_ENTITY_TYPE_COMPANY)) continue
      const companyId = String(row.ENTITY_ID ?? '')
      if (!/^[1-9]\d*$/.test(companyId)) throw new Error('Некорректный ID компании реквизита')
      companies.add(companyId)
    }
    if (received.size !== expected.size && allFields) {
      // После удаления компании B24 может оставлять банковский реквизит без доступного владельца.
      // Успешный, но неполный список не подтверждает ни уникальность, ни отсутствие счёта.
      log.warning('Неполный ответ crm.requisite.list по найденным реквизитам; контрагент не определён')
      return null
    }
  }
  return [...companies]
}

/** Однозначный поиск контрагента по расчётному счёту. */
export async function findCompanyByAccount(account: string, call: RestCall): Promise<string | null> {
  const companies = await resolveCompanyIdsByAccount(account, call, true)
  return companies?.length === 1 ? companies[0]! : null
}

/** УНП организации Беларуси — девять цифр, без произвольных преобразований.
 *  ИНН других форматов и пустые значения не подходят для резервного поиска. */
function normalizeUnp(unp: string): string | null {
  const value = normalizeStatementTaxId(unp)
  return /^[1-9]\d{8}$/.test(value) ? value : null
}

/** Счёт имеет приоритет. Если по счёту несколько компаний, УНП не разрешает
 *  неоднозначность: платёж остаётся неопределённым. Только при полном отсутствии
 *  совпадений по счёту ищем точный УНП в реквизитах компании. */
export async function findCounterpartyCompany(account: string, unp: string, call: RestCall): Promise<string | null> {
  const companies = await resolveCompanyIdsByAccount(account, call, true)
  if (companies === null) return null
  if (companies.length) return companies.length === 1 ? companies[0]! : null

  const value = normalizeUnp(unp)
  if (!value) return null
  const rows = await readListRows('crm.requisite.list', {
    filter: { 'ENTITY_TYPE_ID': CRM_ENTITY_TYPE_COMPANY, '=RQ_INN': value },
    select: ['ID', 'ENTITY_TYPE_ID', 'ENTITY_ID', 'RQ_INN'],
    order: { ID: 'ASC' }
  }, call, async (items, hasMore) => {
    if (hasMore && items.some(row => String(row?.RQ_INN ?? '').trim() !== value)) {
      throw new Error('Некорректная пагинация или фильтр поиска по УНП')
    }
    return true
  })
  const matches = new Set<string>()
  for (const row of rows) {
    if (!row || !Object.hasOwn(row, 'RQ_INN')) throw new Error('Некорректный ответ поиска по УНП')
    if (String(row.RQ_INN ?? '').trim() !== value) continue
    const type = String(row.ENTITY_TYPE_ID ?? '')
    if (!/^[1-9]\d*$/.test(type)) throw new Error('Некорректный тип владельца реквизита')
    if (type !== String(CRM_ENTITY_TYPE_COMPANY)) continue
    const id = String(row.ENTITY_ID ?? '')
    if (!/^[1-9]\d*$/.test(id)) throw new Error('Некорректный ID компании реквизита')
    matches.add(id)
  }
  return matches.size === 1 ? [...matches][0]! : null
}

/**
 * Find MY company (`isMyCompany='Y'`) for OUR settlement account — Этап C
 * (docs/PROCESSING.md §2): resolve the companies that own the account, then keep
 * only the one flagged as ours. Returns the first my-company id, or `null` when the
 * account resolves to no company or to only client companies (not ours) — the
 * caller treats a `null` here as «моя компания не найдена» → error chat (§5).
 * Skips the extra REST call when step 1–2 found nothing. Transport errors propagate.
 *
 * NB (open, docs/PROCESSING.md §8): if OUR account somehow resolves to more than one
 * `isMyCompany` company, we currently take the first SILENTLY — the cost of a wrong
 * "my company" (it sets the owner / where the deal is written) is higher than for a
 * counterparty, so the crm-sync wiring should decide whether to escalate that to the
 * error chat. Also, "our account" is near-constant per portal — the wiring should
 * cache this lookup rather than re-run 3 REST calls for every operation in a batch.
 */
export async function findMyCompanyByAccount(account: string, call: RestCall): Promise<string | null> {
  const companyIds = await resolveCompanyIdsByAccount(account, call)
  if (!companyIds?.length) return null
  const mine = await call('crm.item.list', myCompanyFilter(companyIds))
  return extractItemIds(mine)[0] ?? null
}

/**
 * Portal answers that REFUSE this read for good. Not a reason to hold the payment back: the activity
 * is still written — without a responsible, exactly as before the owner's decision below.
 *
 * ⚠ Why not propagate these like every other error: a throw here fails the whole crm-sync job, and
 * a PERMANENT refusal would fail it on every retry — every later operation of the batch, other
 * clients included, would never be written (found in review of #780). `ERROR_METHOD_NOT_FOUND` is
 * the realistic one — an old box without the universal `crm.item.*` API, the same class of portal
 * the #722 fallback carrier exists for. For `ACCESS_DENIED`/`NOT_FOUND` the activity write that
 * follows most likely fails the same way; degrading here just does not make it worse.
 * Everything else — network, limits, 5xx — still propagates: a clean retry beats an activity on
 * the wrong person.
 */
const RESPONSIBLE_READ_REFUSALS = new Set(['ACCESS_DENIED', 'NOT_FOUND', 'ERROR_METHOD_NOT_FOUND'])

/**
 * The company's responsible user (`assignedById`) — the activity is put on that person (owner's
 * decision 2026-09-29; the why and the price live in CLAUDE.md, «Универсальное дело»).
 *
 * `crm.item.get`: read by id — no filter, no row to verify. It THROWS on a missing or unreadable
 * company; a definite refusal degrades to `null` (see `RESPONSIBLE_READ_REFUSALS`), anything else
 * propagates and the job retries. `null` also means «no usable responsible» (`portalUserId`: the
 * portal stores whatever it is given, so a bad value must stop here) — then no responsible is sent,
 * exactly as before, and the log says so: the activity's marker makes the write final.
 * A deactivated user is NOT filtered out — the activity follows the company.
 */
export async function readCompanyResponsible(companyId: string, call: RestCall): Promise<number | null> {
  const id = Number(companyId)
  if (!Number.isInteger(id) || id <= 0) return null
  let resp: Record<string, unknown>
  try {
    resp = await call('crm.item.get', { entityTypeId: CRM_ENTITY_TYPE_COMPANY, id })
  } catch (e) {
    const code = portalErrorCode(e).toUpperCase()
    if (!RESPONSIBLE_READ_REFUSALS.has(code)) throw e
    log.warning(`компания ${id}: портал не дал прочитать ответственного (${code}) — дело уйдёт без него`)
    return null
  }
  const item = (resp?.result as Record<string, unknown> | undefined)?.item as Record<string, unknown> | undefined
  const responsible = portalUserId(item?.assignedById)
  // ⚠ Not silent: an empty or off-contract answer is indistinguishable from «nobody is responsible»,
  // and the activity written without one stays that way — its marker makes the write final.
  if (responsible === null) log.warning(`компания ${id}: ответственный не прочитан из ответа портала — дело уйдёт без него`)
  return responsible
}
