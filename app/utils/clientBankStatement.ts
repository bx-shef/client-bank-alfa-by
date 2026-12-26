// Normalize a parsed Belarusian client-bank text export (`***** ^Type=`) into our
// provider-agnostic StatementItem[]. Pure — no I/O — so it is shared by the
// frontend and the future backend, and unit-tested against the anonymized
// fixtures (tests/clientBankStatement.test.ts). This is the `manual` (hand-
// uploaded file) provider, and the file-based path for `prior-by` — the SAME
// text format backs both (issue #19).
//
// Pipeline: decode CP1251 → `parseClientBankText` (format parser) → `normalizeClientBank`
// (this file). The parse+decode step is the "fetch" for a manual upload; this
// normalizer is the provider's `StatementNormalizer` (raw = the parsed struct).

import type { ClientBankParsed, ClientBankRow } from '~/types/clientBankText'
import { normalizeStatementTaxId } from '~/utils/statement'
import type { NormalizeContext, OperationDirection, StatementItem, StatementNormalizer, StatementParty } from '~/types/statement'

/** A `dd.mm.yyyy` or `dd.mm.yyyy hh:mm:ss` client-bank date → ISO 8601, or `''`
 * when unparseable. Time (if present) is kept as a local wall-clock ISO string
 * (`2023-09-28T10:19:04`) — the statement carries no timezone; the backend
 * stamps the portal TZ when it writes the CRM activity (see issue #10). */
export function clientBankDateToIso(value: string | undefined): string {
  const raw = (value ?? '').trim()
  if (!raw) return ''
  const m = raw.match(/^(\d{2})\.(\d{2})\.(\d{4})(?:\s+(\d{2}:\d{2}:\d{2}))?$/)
  if (!m) return ''
  const [, dd, mm, yyyy, time] = m
  return `${yyyy}-${mm}-${dd}${time ? `T${time}` : ''}`
}

/** First non-empty value among the given keys, trimmed. */
function firstOf(row: ClientBankRow, keys: readonly string[]): string {
  for (const k of keys) {
    const v = (row[k] ?? '').trim()
    if (v) return v
  }
  return ''
}

/** Parse a client-bank money string (`"50.00"`) to a finite, non-negative
 * number; `0` on empty/garbage (never lets NaN leak downstream). */
function money(value: string): number {
  const n = Number.parseFloat(value)
  return Number.isFinite(n) ? Math.abs(n) : 0
}

const ALPHA3 = /^[A-Z]{3}$/

/**
 * Whether a Belarusian own-account (so its statement defaults to `BYN` when no
 * currency marker is present). Covers BOTH the IBAN form (`BY…`) and the legacy
 * 13-digit numeric form (e.g. `3013212016013`) that real Альфа/Приор `Type=4`
 * exports still use — the IBAN-only check missed those, leaving every operation
 * without a currency (issue #19). A Russian 20-digit account (`40702810…`) does
 * not match, so the 1C-exchange path is unaffected.
 *
 * HEURISTIC, not a validator: the bare 13-digit test is a loose net (a foreign
 * 13-digit account would be misclassified `BYN`). Acceptable because it only fires
 * as a currency FALLBACK — when the statement carries no explicit currency marker
 * — inside our Belarus-focused `manual`/`prior-by` path.
 */
export function isBelarusianAccount(account: string): boolean {
  const acc = account.trim()
  return acc.toUpperCase().startsWith('BY') || /^\d{13}$/.test(acc)
}

/**
 * ISO 4217 numeric currency code → alpha code. The `Type=3`/`Type=5` «за день»
 * exports carry the account currency as a numeric `CurrCode` (e.g. `933`), not an
 * alpha marker. Wired into `detectStatementCurrency` (issue #169) — a real foreign
 * «за день» sample (RUB `CurrCode=643`) confirmed the rows DO carry a separate
 * `…Q` field (`CreQ`/`DebQ`), so once the currency resolves foreign the existing
 * `…Q` amount handling in `normalizeClientBankRow` takes the account-currency
 * amount, not the BYN equivalent.
 */
const NUMERIC_CURRENCY: Readonly<Record<string, string>> = {
  933: 'BYN', 840: 'USD', 978: 'EUR', 643: 'RUB', 156: 'CNY',
  985: 'PLN', 826: 'GBP', 980: 'UAH', 398: 'KZT', 756: 'CHF', 392: 'JPY'
}

/** Map an ISO 4217 numeric currency code (`"933"`) to its alpha code (`"BYN"`),
 * or `undefined` for empty/unknown input. See `NUMERIC_CURRENCY` (issue #73).
 * The input reaches here from an untrusted uploaded file (`CurrCode`), so the
 * lookup is `hasOwn`-guarded: a prototype key (`"__proto__"`, `"constructor"`,
 * `"toString"`) must yield `undefined`, not the inherited object/function that a
 * plain `obj[key]` would return (type confusion — the value must stay a string). */
export function currencyFromNumericCode(code: string | undefined): string | undefined {
  if (!code) return undefined
  const key = code.trim()
  return Object.hasOwn(NUMERIC_CURRENCY, key) ? NUMERIC_CURRENCY[key] : undefined
}

/**
 * Currency of the whole statement (national vs foreign). Precedence:
 * 1. explicit alpha-3 markers — `I3` file-level, then header `I1` (e.g. `Type=600`);
 * 2. the caller-supplied `ctx.currency` (also alpha-3);
 * 3. numeric ISO code — `CurrCode`, then a numeric `I3`/`I1` (the only marker on
 *    foreign `Type=3`/`Type=5` «за день» exports, e.g. `643`=RUB, issue #169);
 * 4. a Belarusian own-account defaults to `BYN`.
 * `''` if undetermined — the caller (UI) must block the import then, per issue #19.
 * A numeric code beats the account heuristic so a foreign «за день» statement on a
 * `BY…` valuta account resolves to its real currency, not BYN. A per-row `I2`
 * marker can still override this for a single row (see normalizeClientBankRow).
 */
export function detectStatementCurrency(parsed: ClientBankParsed, ctxCurrency?: string): string {
  const out = parsed.OUT_PARAM
  const marker = (v: string | undefined): string | undefined => (v && ALPHA3.test(v) ? v : undefined)
  return marker(out.unrouted.I3)
    ?? marker(out.header.I1)
    ?? marker(ctxCurrency)
    ?? currencyFromNumericCode(out.header.CurrCode)
    ?? currencyFromNumericCode(out.unrouted.I3)
    ?? currencyFromNumericCode(out.header.I1)
    ?? (isBelarusianAccount(parsed.GENERAL.ACC) ? 'BYN' : '')
}

/**
 * Stable per-operation id for the dedup key `account|docId`. Prefers the explicit
 * `DocID`; when the export omits it (real `Type=4` files do — every row would
 * otherwise collapse to `account|`, breaking dedup, issue #19) falls back to the
 * document-number + date identity (`Num|DocDate`), mirroring how the 1C exchange
 * format itself identifies a document ("account + type + date + number").
 */
export function rowDocId(row: ClientBankRow): string {
  // Prefer a truly unique per-operation id: `DocID` (classic exports) or
  // `OperationID` (the Type=4 "за период" Alfa export). Only when neither is
  // present fall back to `Num|DocDate` — `Num` is NOT unique across different
  // operations in Type 4 (two payments can share a Num), so the fallback alone
  // caused dedup collisions that dropped real operations (issue #73).
  const explicit = firstOf(row, ['DocID', 'OperationID'])
  if (explicit) return explicit
  const num = (row.Num ?? '').trim()
  const date = (row.DocDate ?? '').trim()
  return num || date ? `${num}|${date}` : ''
}

/** SWIFT/BIC shape: 6 letters (bank + country) + 2 alnum (location) + optional
 * 3 alnum (branch). Guards the `Code` alias below — some exports reuse `Code`
 * for a non-BIC value (e.g. a numeric currency code), which must not be taken
 * as a BIC (issue #75). */
const BIC_RE = /^[A-Za-z]{6}[A-Za-z0-9]{2}(?:[A-Za-z0-9]{3})?$/

// Debit/credit field chains. A FOREIGN-currency statement carries BOTH the
// account-currency (foreign) amount in the `…Q` field AND the BYN equivalent in
// the plain field — so the foreign amount is taken STRICTLY from `…Q` (never a
// fallback to the plain field, which would mislabel a BYN value with the foreign
// currency). A national (BYN) statement has the amount in the plain field, with
// `…Q` a rare fallback. Direction is always read from the plain fields (the `…Q`
// side can be 0 on a revaluation row).
// NOTE (#169): the foreign-vs-national split is confirmed against a REAL foreign
// «за день» statement (RUB `Type=5`): the row carried `CreQ`=account-currency
// amount and `Cre`=BYN equivalent, and the `…Q` side is what we keep. If a foreign
// row ever ships without a `…Q` field the amount is 0 here (under-reported, but the
// currency stays truthful) rather than a mislabeled BYN equivalent.
const DEBIT_PLAIN = ['Db', 'Deb', 'DebQ'] as const
const CREDIT_PLAIN = ['Cre', 'Credit', 'CreQ'] as const
const DEBIT_FOREIGN = ['DebQ'] as const
const CREDIT_FOREIGN = ['CreQ'] as const
// Цепочки для выписки, где валюта счёта лежит в ОБЫЧНОМ поле (Альфа `Type=6`). Отката на `…Q`
// здесь НЕТ намеренно — он подставил бы BYN-эквивалент под ярлыком валюты счёта, то есть ровно
// ту ошибку, ради которой эти цепочки и заведены. Нет поля ⇒ сумма 0 ⇒ строка отбрасывается и
// видна в счётчике, а не уезжает в CRM неверным числом.
const DEBIT_ACCOUNT = ['Db', 'Deb'] as const
const CREDIT_ACCOUNT = ['Cre', 'Credit'] as const

/**
 * Где у ВАЛЮТНОЙ выписки лежит сумма В ВАЛЮТЕ СЧЁТА — в `…Q` или в обычном поле.
 *
 * ⚠ ОТВЕТ ЗАВИСИТ ОТ БАНКА, И ОН ПРОТИВОПОЛОЖНЫЙ. Замерено 2026-09-19 на боевых выписках:
 *   • Приорбанк/ВПСК (`Type=600`, `Type=5`): `DebQ=55200.00` INR при `Deb=1729.20` BYN —
 *     то есть `…Q` это валюта счёта, а обычное поле BYN-эквивалент (#169);
 *   • Альфа-Банк (`Type=6`): `Deb=560.00` USD при `DebQ=1619.86` BYN, и шапка говорит то же
 *     прямым текстом — `RestIn=3300.00` (остаток в USD) против `RestInQ=9591.78` (он же в BYN).
 *     Здесь всё наоборот.
 *
 * ⚠ ЦЕНА ПРОМАХА НЕСИММЕТРИЧНА И МОЛЧАЛИВА: до этой правки единственный настоящий платёж той
 * выписки записывался как «1619.86 USD» вместо «560.00 USD» — втрое завышено, в CRM выглядит
 * достоверным числом, и опровергнуть его человеку нечем, кроме похода в банк.
 *
 * ⚠ ПРИЗНАКА ДВА, И ТРЕБУЮТСЯ ОБА (решение владельца 2026-09-19). `Type` — это СТАНДАРТ формата,
 * общий на многие банки: завтра `Type=6` выпустит кто-то ещё со своей семантикой, и правило,
 * стоящее на одном номере типа, молча начнёт врать про чужой файл. Поэтому к нему добавлен
 * СТРУКТУРНЫЙ признак — отсутствие `I3`: у обоих замеренных «Q = валюта счёта» файлов он есть
 * (`I3=INR`, `I3=643`), у альфовского нет вовсе.
 *
 * ⚠ Правило НАРОЧНО УЗКОЕ и выключено по умолчанию: «обычное поле» требует СОВПАДЕНИЯ обоих
 * признаков, всё остальное — включая незнакомый тип и незнакомый банк — остаётся на прежнем,
 * замеренном поведении. Ошибиться в эту сторону дёшево (сумма 0 ⇒ строка отбрасывается и видна
 * в счётчике), в обратную — нет.
 */
export function plainFieldHoldsAccountCurrency(parsed: ClientBankParsed): boolean {
  const type = (parsed.GENERAL.TYPE ?? '').trim()
  if (type !== ALFA_CURRENCY_TYPE) return false
  const out = parsed.OUT_PARAM
  const inp = parsed.IN_PARAM
  const hasI3 = Boolean(out.unrouted.I3 ?? out.header.I3 ?? inp.unrouted.I3 ?? inp.header.I3)
  return !hasI3
}

/** Тип валютной выписки Альфа-Банка. Сам по себе НИЧЕГО не решает — см. `plainFieldHoldsAccountCurrency`. */
const ALFA_CURRENCY_TYPE = '6'

/**
 * Map one parsed operation row to a StatementItem. `account` is our own account
 * (the file's `GENERAL.ACC` or a caller override); `statementCurrency` is the
 * detected file currency. Income/expense: a positive debit → расход (`debit`),
 * otherwise приход (`credit`) — the reference importer's rule.
 */
export function normalizeClientBankRow(
  row: ClientBankRow,
  account: string,
  statementCurrency: string,
  plainIsAccountCurrency: boolean
): StatementItem {
  const rowCurrency = ALPHA3.test((row.I2 ?? '').trim()) ? row.I2!.trim() : statementCurrency
  // ⚠ `plainIsAccountCurrency` — ОБЯЗАТЕЛЬНЫЙ параметр, а не необязательный со значением `false`:
  // забытая проводка обязана не собираться, а не тихо вернуть прежний уверенно-неверный ответ.
  const takeQ = rowCurrency !== '' && rowCurrency !== 'BYN' && !plainIsAccountCurrency

  // ⚠ НАПРАВЛЕНИЕ по-прежнему читается из ОБЫЧНЫХ полей, и на альфовской выписке это несущее:
  // у строки переоценки обычные поля нулевые ОБА, то есть направления у неё нет по смыслу —
  // она и не должна становиться операцией (её отсеивает нулевая сумма ниже).
  const debitPlain = money(firstOf(row, DEBIT_PLAIN))
  const direction: OperationDirection = debitPlain > 0 ? 'debit' : 'credit'
  const debitChain = takeQ ? DEBIT_FOREIGN : plainIsAccountCurrency ? DEBIT_ACCOUNT : DEBIT_PLAIN
  const creditChain = takeQ ? CREDIT_FOREIGN : plainIsAccountCurrency ? CREDIT_ACCOUNT : CREDIT_PLAIN
  const amount = direction === 'debit'
    ? money(firstOf(row, debitChain))
    : money(firstOf(row, creditChain))

  // Payment purpose is split across Nazn/Nazn2 (a long value continues into the
  // second field mid-word) — concatenate verbatim, no separator, matching the
  // source importer.
  const purpose = `${row.Nazn ?? ''}${row.Nazn2 ?? ''}`.trim()

  // `bank` (counterparty bank NAME) is intentionally unset: the client-bank text
  // format carries only the counterparty bank BIC (`Cod`, or `Code` in the Type=4
  // export), not its name — unlike Alfa/Prior, whose APIs return the name. Only a
  // BIC-shaped token is accepted: `Code` is overloaded (e.g. `Code=156`, a numeric
  // currency code on Type=600 rows) and must not leak in as a bank id (#75).
  const bicCandidate = firstOf(row, ['Cod', 'Code'])
  const bic = BIC_RE.test(bicCandidate) ? bicCandidate : ''
  const counterparty: StatementParty = {
    name: (row.KorName ?? '').trim(),
    unp: normalizeStatementTaxId(row.KorUNP ?? row.UNNRec ?? ''),
    account: (row.Acc ?? '').trim(),
    ...(bic ? { bic } : {})
  }

  const acceptDate = clientBankDateToIso(row.OpDate)
  const operDate = clientBankDateToIso(row.DocDate)

  return {
    account,
    docId: rowDocId(row),
    ...(row.Num ? { docNum: row.Num.trim() } : {}),
    direction,
    amount,
    currency: rowCurrency,
    purpose,
    counterparty,
    acceptDate,
    // Only when the operation date differs from the acceptance date.
    ...(operDate && operDate !== acceptDate.slice(0, 10) ? { operDate } : {}),
    ...(row.Opr ? { operCodeName: row.Opr.trim() } : {})
  }
}

/**
 * Normalize a whole parsed statement into StatementItem[]. `ctx.account`
 * overrides the file's own account (`GENERAL.ACC`); `ctx.currency` seeds the
 * currency detection when the file carries no marker. Only `OUT_PARAM` rows are
 * operations (`IN_PARAM` is the request echo).
 */
export function normalizeClientBankStatement(parsed: ClientBankParsed, ctx: NormalizeContext): StatementItem[] {
  return normalizeClientBankRows(parsed, ctx).items
}

/**
 * То же, но с РАЗБИВКОЙ отброшенных строк — форма `parseManualStatement`, как у звёздочного
 * формата.
 *
 * ⚠ Строки с НУЛЕВОЙ суммой в валюте счёта отбрасываются и считаются в `nonPayment`. Замерено на
 * боевой валютной выписке Альфы: 22 строки из 23 — «Переоценка входящего остатка», то есть
 * пересчёт BYN-эквивалента валютного остатка. Денег по счёту не двигалось, направления у такой
 * записи нет (оба обычных поля нулевые), привязать её к счёту или сделке нельзя (разнесение
 * сверяет СУММУ) — а в CRM это 22 дела и 22 сообщения в чат за месяц по ОДНОМУ счёту. То же
 * решение и по той же причине уже принято для Паритетбанка, см. `normalizeParitetRows`.
 * ⚠ Считаем, а не молчим: «разобрано 1 из 23» без объяснения читается как потеря выписки.
 * ⚠ `unreadable` здесь всегда 0 — у этого формата нет строки, которую мы отвергали бы как
 * нечитаемую (направление выводится всегда, дата необязательна). Поле есть ради ОДНОЙ формы
 * результата у всех форматов, а не потому, что случай возможен.
 */
export function normalizeClientBankRows(
  parsed: ClientBankParsed,
  ctx: NormalizeContext
): { items: StatementItem[], nonPayment: number, unreadable: number } {
  const account = ctx.account || parsed.GENERAL.ACC || ''
  const currency = detectStatementCurrency(parsed, ctx.currency)
  const plainIsAccountCurrency = plainFieldHoldsAccountCurrency(parsed)
  const items: StatementItem[] = []
  let nonPayment = 0
  for (const row of parsed.OUT_PARAM.items) {
    const item = normalizeClientBankRow(row, account, currency, plainIsAccountCurrency)
    if (item.amount === 0) {
      nonPayment += 1
      continue
    }
    items.push(item)
  }
  return { items, nonPayment, unreadable: 0 }
}

/** The `manual` / client-bank-text implementation of the unified
 * `StatementNormalizer` contract (`raw, ctx → StatementItem[]`), where `raw` is
 * the `parseClientBankText` output. See app/types/statement.ts. */
export const normalizeClientBank: StatementNormalizer<ClientBankParsed> = normalizeClientBankStatement
