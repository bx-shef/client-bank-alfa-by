import type { OperationDirection, StatementItem } from '~/types/statement'
import { round2 } from '~/utils/money'

// Pure statement logic — income/expense classification, idempotency key, and
// the chat-notification filter. No I/O; fully unit-tested and reusable by the
// backend poller.

/**
 * Map Alfa's raw operation type to our direction (`C`redit / everything else =
 * `debit`). Alfa-specific; other providers (Prior, manual) supply their own
 * mapping. Unknown/empty values fall back to `debit` by design.
 */
export function directionFromOperType(operType: string | undefined): OperationDirection {
  return (operType ?? '').trim().toUpperCase() === 'C' ? 'credit' : 'debit'
}

/**
 * Stable idempotency key for one operation: `account|docId`. Used to avoid
 * creating duplicate CRM activities / chat messages for the same payment.
 *
 * ⚠ Empty `docId` is NOT collapsed to `account|`. Some providers/formats leave the document id
 * blank (the normalizers already fall back `DocID → OperationID → Num|DocDate`, but that too can
 * come out empty). If every blank-docId operation shared the key `account|`, the within-batch
 * dedup and the B24 marker lookup would both treat them as ONE payment — silently dropping every
 * operation of that account after the first. So a blank docId falls back to a content signature
 * (amount, currency, date, direction, purpose, counterparty account) — distinct payments stay
 * distinct while a re-run of the SAME payment still yields the SAME key (idempotency holds). Two
 * genuinely identical same-day payments with no doc id still collapse — unavoidable when the bank
 * gives nothing to tell them apart, and far rarer than the account-wide collapse this prevents.
 *
 * The signature is HASHED (fnv-1a 64-bit, fixed 16 hex chars), not concatenated raw: the key
 * becomes the B24 activity ORIGIN_ID (varchar(255)) and the SP-ledger marker — an unbounded
 * payer-controlled purpose would silently truncate there, and the exact-match marker lookup
 * (`findActivityByMarker`) would then never find it, re-creating the activity on every redelivery.
 * Fields are length-prefixed before hashing, so a payer-controlled `¦` can't splice two different
 * operations into one signature. Pure JS (BigInt) — `dedupKey` also runs in the browser preview.
 */
export function dedupKey(
  item: Pick<StatementItem, 'account' | 'docId'>
    & Partial<Pick<StatementItem, 'amount' | 'currency' | 'acceptDate' | 'direction' | 'purpose' | 'counterparty'>>
): string {
  const docId = (item.docId ?? '').trim()
  if (docId) return `${item.account}|${docId}`
  const sig = [item.amount, item.currency, item.acceptDate, item.direction, item.purpose, item.counterparty?.account]
    .map(v => String(v ?? '').trim())
    .map(v => `${v.length}:${v}`) // length-prefix — no field-boundary splicing via crafted content
    .join('')
  return `${item.account}|~sig:${fnv1a64Hex(sig)}`
}

/** FNV-1a 64-bit over UTF-16 code units, as 16 hex chars. Deterministic, dependency-free and
 *  browser-safe (no node:crypto) — used only to bound the blank-docId dedup signature. */
function fnv1a64Hex(s: string): string {
  const PRIME = 0x100000001B3n
  const MASK = 0xFFFFFFFFFFFFFFFFn
  let h = 0xCBF29CE484222325n
  for (let i = 0; i < s.length; i++) {
    h ^= BigInt(s.charCodeAt(i))
    h = (h * PRIME) & MASK
  }
  return h.toString(16).padStart(16, '0')
}

/** Split items into incoming (credit) and outgoing (debit) buckets. */
export function splitByDirection(items: readonly StatementItem[]): {
  credits: StatementItem[]
  debits: StatementItem[]
} {
  const credits: StatementItem[] = []
  const debits: StatementItem[] = []
  for (const item of items) {
    (item.direction === 'credit' ? credits : debits).push(item)
  }
  return { credits, debits }
}

/** Rules controlling which operations are processed and announced.
 *  Two DIFFERENT scopes live here (PROCESSING.md §2 A2):
 *  - `excludePurposePatterns` / `excludeCounterpartyAccounts` — a **processing** exclusion: a matching
 *    operation is skipped ENTIRELY (no CRM activity, no allocation, no chat). See
 *    `isExcludedOperation`.
 *  - `directions` — **ТОЖЕ гейт загрузки** (#44): операция выключенного направления не переносится
 *    НИКУДА — ни дела, ни элемента смарт-процесса, ни чата, ни строки в статистике. См.
 *    `isDirectionEnabled`. ⚠ Прежде это был фильтр ТОЛЬКО чата («записываем, но молчим»); смысл
 *    сменён решением владельца 2026-08-26, потому что «не показывать расходы» человек понимает как
 *    «не тащить их в CRM». Отличие от исключений — в ПРИЧИНЕ: там «этот плательщик не нужен»,
 *    здесь «этот вид операций не переносим», и чинятся они в разных полях настроек. */
export interface ChatNotifyRules {
  /** Направления, которые переносим в CRM. По умолчанию — ОБА (импорт выписки обязан переносить её
   * целиком; сузить — осознанный выбор администратора). Пустой массив — законное «не переносить
   * ничего» и сохраняется как есть. */
  directions?: OperationDirection[]
  /** Case-insensitive `purpose` substrings that EXCLUDE the op from processing entirely. */
  excludePurposePatterns?: string[]
  /**
   * COUNTERPARTY account numbers whose operations are EXCLUDED from processing entirely (#562).
   *
   * ⚠ Речь именно о ПЛАТЕЛЬЩИКЕ: налоговая, банк с его комиссиями, эквайринг — контрагенты,
   * которых в CRM не будет ни при каком развитии событий, а дела от них затапливают карточку
   * «моей компании» (замерено: 500 дел за шесть суток, все — фолбэк).
   *
   * ⚠ Симметричного списка НАШИХ счетов здесь нет намеренно (решение владельца, 2026-08-23): он
   * дублировал «Паузу» подключения, причём хуже неё — этот гейт стоит в `crm-sync`, то есть уже
   * ПОСЛЕ похода в банк, а пауза останавливает опрос до него и не тратит лимит запросов. Его
   * единственным оправданием оставалась файловая загрузка, но файл выписки выгружается ПО ОДНОМУ
   * счёту (проверено по фикстурам), и тот, кто его грузит, сам выбирает, по какому.
   */
  excludeCounterpartyAccounts?: string[]
}

/**
 * Whether an operation is EXCLUDED from processing entirely (PROCESSING.md §2 A2): its
 * counterparty account is listed in `excludeCounterpartyAccounts`, or its `purpose` contains an
 * `excludePurposePatterns` substring (case-insensitive). An excluded op is skipped whole —
 * NO CRM activity, NO allocation, NO chat. This is stronger than the chat `directions`
 * filter, which only silences the announcement. Pure.
 */
export function isExcludedOperation(
  item: Pick<StatementItem, 'account' | 'purpose'> & { counterparty?: Pick<StatementItem['counterparty'], 'account'> },
  rules: ChatNotifyRules = {}
): boolean {
  // Счёт КОНТРАГЕНТА (#562). Сравнение ТОЧНОЕ: «похожий» номер — другой номер.
  // ⚠ Пустой счёт контрагента не матчится никогда — иначе пустая строка в правиле выключила бы
  // все операции, у которых банк не сообщил счёт плательщика.
  const cp = (item.counterparty?.account ?? '').trim()
  if (cp !== '' && rules.excludeCounterpartyAccounts?.some(acc => acc.trim() === cp)) return true
  const purpose = item.purpose.toLowerCase()
  return rules.excludePurposePatterns?.some(p => p.trim() !== '' && purpose.includes(p.toLowerCase())) ?? false
}

/** Split a textarea value into a clean list: one item per line, trimmed, no
 * blanks or duplicates. Used to edit the exclusion lists. */
export function parseRuleLines(text: string): string[] {
  const seen = new Set<string>()
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (line) seen.add(line)
  }
  return [...seen]
}

/**
 * Направления, включённые по умолчанию — ОБА (#44).
 *
 * ⚠ Раньше здесь стоял только `credit`, и это было безопасно, пока переключатели управляли лишь
 * ЧАТОМ: молчаливый по умолчанию чат — разумная осторожность. Теперь та же настройка решает, будет
 * ли операция ЗАГРУЖЕНА вовсе, и прежний дефолт означал бы, что свежеустановленное приложение молча
 * не переносит расходы — половину выписки, без единого слова на экране. Импорт выписки по умолчанию
 * обязан переносить выписку целиком; сузить это админ может сам и осознанно.
 */
const DEFAULT_DIRECTIONS: OperationDirection[] = ['credit', 'debit']

/**
 * Разрешено ли направление операции настройками портала (#44).
 *
 * ⚠ Это ГЕЙТ ЗАГРУЗКИ, а не фильтр оповещения. Снятая галка «Расходы» означает: расход не попадает
 * НИКУДА — ни дела, ни элемента смарт-процесса, ни сообщения в чат, ни строки в статистике. Прежде
 * направление фильтровало только чат, а запись шла всё равно; решение владельца (2026-08-26)
 * сделало настройку сквозной, потому что «не показывать расходы» человек и понимает как «не
 * тащить их в CRM».
 * ⚠ Галка ОДНА на все подключённые банки и счета — пер-банковской настройки направления нет.
 */
export function isDirectionEnabled(item: StatementItem, rules: ChatNotifyRules = {}): boolean {
  return (rules.directions ?? DEFAULT_DIRECTIONS).includes(item.direction)
}

/**
 * Загружаем ли операцию вообще (#44) — единый гейт входа.
 *
 * Ложь по ЛЮБОЙ из двух причин: направление выключено настройкой или операция попала в исключения
 * (счёт контрагента / подстрока назначения). Исход одинаков — операция не переносится никуда.
 */
export function shouldImportOperation(item: StatementItem, rules: ChatNotifyRules = {}): boolean {
  return isDirectionEnabled(item, rules) && !isExcludedOperation(item, rules)
}

/**
 * Whether an operation should be announced to the chat, given the rules.
 *
 * ⚠ Совпадает с гейтом загрузки (#44): всё, что загружено, идёт и в чат — отдельного «загрузить, но
 * не оповещать» в модели больше нет. Функция сохранена как ИМЯ СМЫСЛА для предпросмотра настроек
 * («что попадёт в чат») и для вызывающих, которым важен именно чат; в `crm-sync` операция с
 * выключенным направлением до неё не доходит вовсе — её отсекает `shouldImportOperation`.
 */
export function shouldNotifyChat(item: StatementItem, rules: ChatNotifyRules = {}): boolean {
  return shouldImportOperation(item, rules)
}

/**
 * Исход проверки суммы операции — ПОСЛЕДНИЙ рубеж перед записью в CRM (#735).
 *
 * ⚠ ИСХОДА ТРИ, а не два, и это решение владельца 2026-09-21: нулевая сумма и отрицательная
 * означают РАЗНОЕ и чинятся в разных местах.
 *   • `non-payment` — денег по счёту не двигалось. Это ШТАТНАЯ запись банка: на боевой валютной
 *     выписке Альфы таких было 22 строки из 23 («Переоценка входящего остатка»). Дела из них
 *     («Приход 0,00 USD») бухгалтеру нужно закрывать руками, привязать их не к чему — разнесение
 *     сверяет СУММУ, — а направления у такой записи нет по смыслу.
 *   • `unreadable` — отрицательная либо нечитаемая сумма. Денежной операции с такой суммой не
 *     бывает: направление у нас отдельным полем, поэтому минус означает, что МЫ неверно прочли
 *     файл или ответ банка. Смешать её с первой значило бы записать наш дефект в «штатные записи
 *     банка» и никогда его не увидеть.
 *
 * ⚠ Округляем ДО сравнения с нулём (та же ловушка, что в `normalizeParitetRows`): сумма 0,004
 * проходит проверку «> 0» и становится делом «Приход 0,00», то есть ровно тем нулевым делом,
 * которого правило не допускает.
 * ⚠ Проверка финитности идёт по СЫРОМУ числу: `round2` приводит нечитаемое к нулю, и `NaN`
 * попал бы в «служебные записи банка» вместо «мы не поняли строку».
 */
export type AmountVerdict = 'ok' | 'non-payment' | 'unreadable'

export function amountVerdict(item: StatementItem): AmountVerdict {
  const raw = item.amount
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 'unreadable'
  const amount = round2(raw)
  if (amount < 0) return 'unreadable'
  return amount === 0 ? 'non-payment' : 'ok'
}

/** Убираем только известный префикс налогового номера.
 *  Произвольный текст сохраняем: нельзя превращать испорченный идентификатор в УНП для поиска. */
export function normalizeStatementTaxId(raw: string | undefined): string {
  const value = (raw ?? '').trim()
  const stripped = value.replace(/^(?:УНП|ИНН|UNP|INN)\s*[:=]?\s*/i, '')
  return /^\d+$/.test(stripped) ? stripped : value
}
