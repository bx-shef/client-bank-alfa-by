// Per-portal, per-account BANK OAuth token store (Alfa/Prior online fetch, stage 5).
// Pure over an injected `QueryFn` (the pg call), so it is unit-testable without a
// database — same shape as the Bitrix24 portal token store (`tokenStore.ts`). The
// refresh token is encrypted at rest (AES-256-GCM, reusing `secretCrypto`); the access
// token is short-lived and stored in clear.
//
// Unlike the B24 portal token (one per portal, write-once application_token, tombstone
// ordering guard) a bank token is:
//   - MANY per portal — a portal connects one or more bank accounts, keyed by
//     `(member_id, provider, account_key)`. `account_key` is the "my company" scope the
//     legacy app used (`MC_CL_BNK_API_<myCompanyId>`) or the account number the consent
//     covers — the caller decides; the store treats it as an opaque key.
//   - fully UPDATE-able — bank OAuth rotates the refresh token on every refresh, so there
//     is no write-once field and no tombstone (a re-connect simply overwrites).
// The bank apiKey/secret is NEVER stored in app.option (readable in any app-admin
// context) — it lives here, encrypted. SQL schema: `SCHEMA_SQL` in server/db/client.ts
// (applied idempotently on boot by server/plugins/migrate.ts).

import { decryptSecret, encryptSecret } from './secretCrypto'
import type { QueryFn } from './tokenStore'
import type { BankProviderId } from '../../app/types/statement'
import { useServerLogger } from './serverLogger'

const log = useServerLogger('bank-keepalive')

/** A connected bank account's persisted OAuth state (refresh in clear here; encrypted
 *  in the DB). One row per `(memberId, provider, accountKey)`. */
export interface BankToken {
  memberId: string
  /** Bank provider id (`alfa-by` / `prior-by`). */
  provider: BankProviderId
  /** The scope key the token covers — the "my company" id or account number. Opaque. */
  accountKey: string
  accessToken: string
  refreshToken: string
  /** Absolute epoch ms when the access token expires. */
  expiresAt: number
  /**
   * Epoch ms when the BANK'S CONSENT lapses (#503; Prior grants one, Alfa does not). `0`/absent —
   * unknown, which is NOT the same as expired: see the schema comment in `db/client.ts`.
   *
   * ⚠ Written by the OAuth callback only. A token refresh must leave it alone — refreshing a token
   * says nothing about the consent behind it, and overwriting it with a default would quietly erase
   * the only date the bank ever gave us.
   */
  consentExpiresAt?: number
  /**
   * Идентификатор ГРАНТА банка, общий для всех счетов одного подключения (#23-#25).
   *
   * Согласие банк выдаёт на НАБОР счетов клиента, поэтому одно прохождение OAuth должно давать
   * столько строк, сколько счетов админ выбрал. Общий грант — единственный способ сделать это
   * безопасно: банк РОТИРУЕТ refresh при каждом обновлении, и две независимые строки с одной и той
   * же парой сожгли бы токен друг друга (первая обновилась — у второй на руках мёртвый refresh).
   * Поэтому обновление сериализуется ЛОКОМ ПО ГРАНТУ и пишет ротированную пару во все его строки.
   *
   * ⚠ Пустая строка — «грант не размечен» (подключения, заведённые до этой правки), и это НЕ
   * признак общности: сравнение по пустому значению склеило бы все старые строки портала в один
   * грант и разослало бы им чужие токены. Всякое сравнение обязано нести `<> ''`.
   */
  grantId?: string
  /**
   * Ключ API клиента для Password Grant у Альфы (#488). Пусто — подключение живёт на прежнем
   * OAuth-гранте либо это не Альфа.
   *
   * ⚠ Секрет наравне с `client_secret`, и ОПАСНЕЕ refresh: тот ротируется при каждом обмене, то
   * есть утёкший стареет сам, а ключ бессрочен и годен, пока клиент не отзовёт его в своём
   * кабинете. Наружу не отдаётся никогда — ни в списке подключений, ни в логе, ни в тексте ошибки.
   */
  apiKey?: string
}

/**
 * Upsert a connected bank account's tokens (refresh encrypted before storage). Keyed by
 * `(member_id, provider, account_key)` — a re-connect simply overwrites the row (bank OAuth
 * rotates the refresh token every refresh, so no write-once). Atomic at the row level via the
 * single upsert.
 *
 * ⚠ THIS CREATES A CONNECTION. A token refresh must use `updateBankTokenSecrets` (UPDATE-only) —
 * see its docblock: the INSERT semantics here carry the power to resurrect a disconnected account,
 * and that power belongs only to the OAuth callback, where a human just authorised us at the bank.
 */
export async function saveBankToken(query: QueryFn, token: BankToken): Promise<void> {
  await query(
    `INSERT INTO bank_tokens
       (member_id, provider, account_key, access_token, refresh_token_enc, expires_at,
      consent_expires_at, grant_id, api_key_enc, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, now())
     ON CONFLICT (member_id, provider, account_key) DO UPDATE SET
       access_token       = EXCLUDED.access_token,
       refresh_token_enc  = EXCLUDED.refresh_token_enc,
       expires_at         = EXCLUDED.expires_at,
       -- НЕИЗВЕСТНОЕ НЕ ЗАТИРАЕТ ИЗВЕСТНОЕ. 0 значит «даты нет», и при переподключении счёта
       -- (ответ банка без expirationDate — транзиентная аномалия) прямое присваивание стёрло бы
       -- реальный срок, который мы уже знали: подключение осталось бы живым, но предупреждение
       -- «согласие истекает через неделю» пропало бы до следующего удачного цикла.
       consent_expires_at = CASE WHEN EXCLUDED.consent_expires_at > 0
                                 THEN EXCLUDED.consent_expires_at
                                 ELSE bank_tokens.consent_expires_at END,
       -- Тем же правилом, что и срок согласия: неизвестное не затирает известное. Переподключение
       -- без гранта (старый вызывающий) не должно РАСКЛЕИВАТЬ уже размеченное подключение — иначе
       -- счета одного согласия снова начали бы обновляться каждый со своей копией refresh.
       grant_id           = CASE WHEN EXCLUDED.grant_id <> ''
                                 THEN EXCLUDED.grant_id
                                 ELSE bank_tokens.grant_id END,
       -- Тем же правилом: пустой ключ НЕ затирает сохранённый. Подключение по ключу и добавление
       -- счёта к нему идут одним upsert'ом, а второе ключа не несёт — присваивай мы его прямо,
       -- добавление счёта стирало бы ключ, и переиздание пары становилось бы невозможным ровно у
       -- того подключения, которое только что расширили.
       api_key_enc        = CASE WHEN EXCLUDED.api_key_enc <> ''
                                 THEN EXCLUDED.api_key_enc
                                 ELSE bank_tokens.api_key_enc END,
       updated_at         = now()`,
    // ⚠ An EMPTY refresh token is stored as a LITERAL empty string — NOT encrypted, and NOT SQL
    // NULL. Encrypting '' yields a perfectly non-empty blob (`iv:tag:` with an empty ciphertext
    // part), which made the `has_refresh` probe below answer TRUE for an account that has no refresh
    // token at all. That is precisely the Prior case — the bank may return no refresh_token and the
    // callback stores '' on purpose — so the UI showed «подключено» while the account could never be
    // refreshed, and the truth surfaced an hour later as a stalled import.
    //
    // ⚠ NULL would be the tidier spelling and is WRONG here on two counts: the column is
    // `TEXT NOT NULL DEFAULT ''` (server/db/client.ts) so the INSERT would raise 23502 and the
    // callback — which has no try/catch — would 500 AFTER the bank's single-use code was already
    // spent; and `rowToBankToken` would then decrypt `String(null)` = 'null' and throw «failed to
    // decrypt refresh» on every poll, a message that reads like a compromised key. Empty string
    // keeps both paths honest without touching the column type. (The schema script does support
    // idempotent `ALTER … ADD COLUMN IF NOT EXISTS` — see `consent_expires_at` — but changing an
    // EXISTING column's nullability on a live table is a different and far riskier operation.)
    [token.memberId, token.provider, token.accountKey, token.accessToken,
      token.refreshToken ? encryptSecret(token.refreshToken) : '', token.expiresAt,
      token.consentExpiresAt ?? 0, token.grantId ?? '',
      // ⚠ Пустой ключ — ЛИТЕРАЛЬНАЯ пустая строка, а не шифротекст: шифрование '' даёт непустой
      // блоб, и проверка «есть ли ключ» отвечала бы «да» подключению, у которого его нет. Ровно на
      // этом уже обожглись с refresh — разбор в комментарии ниже.
      token.apiKey ? encryptSecret(token.apiKey) : '']
  )
}

/**
 * Persist REFRESHED tokens of an existing connection. UPDATE-only: with no such row it writes
 * nothing and answers `false` (#505).
 *
 * ⚠ WHY THIS IS SEPARATE FROM `saveBankToken`. The refresh takes a per-account advisory lock and
 * re-reads the row inside it — but an advisory lock does not hold back unrelated DML, and a
 * `DELETE` is exactly that. The order that actually happens: the refresh re-reads the row → goes
 * to the bank (POST up to 15 s) → the admin hits «Отключить», the `DELETE` runs and commits → the
 * refresh returns and saves through `INSERT … ON CONFLICT`, **recreating the row**. A connection
 * the person had just deliberately removed went on living and being polled. For a bank connection
 * «disconnect» means «stop reaching into my bank», so a silent resurrection breaks precisely what
 * the button was pressed for.
 *
 * ⚠ WHY THIS RATHER THAN A LOCK ON THE DELETE. A lock in the disconnect route would cover that
 * route only, while the same INSERT also resurrects a row during app removal
 * (`deleteBankTokensForPortal` on `ONAPPUNINSTALL`) — i.e. we would keep the bank credentials of a
 * portal that removed us, and there is nowhere to put the lock there (one DELETE wipes every
 * account of the portal at once). UPDATE-only closes both with a single rule, needing neither a
 * second lock nor a tombstone table with its sweep. It also avoids the lock's own cost:
 * `lock_timeout` is 10 s while the bank POST runs up to 15 s, so «Отключить» could have failed
 * outright just for landing behind someone else's refresh. Operation order does not matter here:
 * deleted before our UPDATE — it finds no row; after — the delete takes the row away. Same ending.
 *
 * ⚠ The power to create a connection stays with `saveBankToken`, i.e. with the OAuth callback,
 * where a human has just authenticated at the bank. The rotated refresh is therefore lost for a
 * disconnected account only — nobody will use it, and reconnecting issues a fresh grant.
 *
 * `updated_at` is re-stamped: keep-alive picks renewal candidates by it (#489).
 */
export async function updateBankTokenSecrets(query: QueryFn, token: BankToken): Promise<boolean> {
  const rows = await query(
    // ⚠ ЗАПИСЬ ИДЁТ ВО ВСЕ СЧЕТА ГРАНТА, а не только в тот, по которому нас позвали (#23). Банк
    // ротирует refresh при каждом обновлении: обнови мы одну строку, у остальных счетов того же
    // согласия на руках остался бы СГОРЕВШИЙ refresh, и они умерли бы по одному на своих тиках —
    // молча, ночью, с симптомом «подключение вдруг перестало работать» (#489).
    //
    // ⚠ ЯКОРЬ — ГРАНТ, А НЕ СТРОКА СЧЁТА (находка ревью по гонкам). Первая версия искала строку по
    // `account_key` и от неё шла к сёстрам; тогда «Отключить» этот счёт, пока идёт обновление,
    // убивало ПОДКЛЮЧЕНИЕ ЦЕЛИКОМ: `DELETE` коммитился за время POST (до 15 с), якорь исчезал,
    // UPDATE не находил ничего, и все остальные счета оставались с refresh, который банк уже
    // заменил. То есть кнопка, задуманная как безопасный способ убрать ОДИН счёт (#24/#25),
    // хоронила все шесть. Грант приходит параметром — вызывающий держит его в токене, — поэтому
    // исчезновение одной строки больше ничего не значит.
    //
    // ⚠ `<> ''` обязательна: пустой грант это «не размечено», а не «общий» (см. `grantId`), и такое
    // подключение по-прежнему адресуется своим номером счёта.
    `UPDATE bank_tokens
        SET access_token        = $4,
            refresh_token_enc   = $5,
            expires_at          = $6,
            -- ⚠ Успех СБРАСЫВАЕТ отметку отказа банка (#713), и делает это ТЕМ ЖЕ оператором, что
            -- пишет свежую пару: иначе самолечение Альфы ключом API чинило бы подключение, а
            -- карточка продолжала бы звать человека переподключать то, что уже работает.
            refresh_rejected_at = 0,
            updated_at          = now()
      WHERE member_id = $1 AND provider = $2
        AND CASE WHEN $7 <> '' THEN grant_id = $7 ELSE account_key = $3 END
      RETURNING member_id`,
    // An empty refresh is a LITERAL empty string — not NULL, not ciphertext — for exactly the
    // reasons spelled out in `saveBankToken` (encrypting '' yields a non-empty blob, which makes
    // the `has_refresh` probe answer true for an account that cannot be refreshed at all).
    [token.memberId, token.provider, token.accountKey, token.accessToken,
      token.refreshToken ? encryptSecret(token.refreshToken) : '', token.expiresAt,
      token.grantId ?? '']
  )
  // ⚠ `false` теперь означает «от подключения не осталось НИ ОДНОЙ строки», а не «отключили тот
  // счёт, по которому нас позвали». Это и есть правильный смысл: ротированную пару некуда деть
  // только тогда, когда убрали всё подключение.
  return rows.length > 0
}

/**
 * Отметить ПОПЫТКУ обновления — независимо от того, удалась она или нет (#489).
 *
 * ⚠ Намеренно НЕ трогает `updated_at`: та колонка означает «когда мы последний раз держали свежую
 * пару», и по ней считается возраст токена. Проштампуй её при неудаче — и возраст сбросится, а
 * подключение будет выглядеть свежим ровно тогда, когда оно ломается.
 *
 * ⚠ Без этой метки неудачная попытка неотличима от отсутствия попытки. Именно поэтому подключение,
 * которое мы объявили мёртвым по СВОИМ часам, раньше не пробовали больше НИКОГДА: третьего
 * варианта не существовало — либо не трогать, либо долбить отозванный грант каждый тик. Метка даёт
 * третий: пробовать редко, и дать банку последнее слово.
 *
 * ⚠ ШТАМПУЕТСЯ ВЕСЬ ГРАНТ, а не одна строка (#23, находка ревью). Обновление тоже идёт по гранту,
 * и асимметрия здесь возвращала бы ровно ту долбёжку, ради запрета которой колонка заведена:
 * планировщик берёт из гранта ОДНУ строку, а какую именно — не определено (счета гранта несут
 * одинаковый `updated_at`, его проставляет один и тот же UPDATE). На следующем тике первой могла
 * оказаться другая строка того же гранта, с нулевой меткой, и отозванный грант получал запрос
 * каждый тик — по разу на счёт, то есть тем чаще, чем больше счетов у клиента.
 *
 * ⚠ Пустой грант не группирует — тем же правилом, что и везде: он значит «не размечено», а не
 * «общий», и склейка по нему разослала бы метку чужим подключениям портала.
 */
/**
 * Что нужно `markBankRefreshAttempt`, чтобы найти строку: грант (а при пустом гранте — счёт).
 *
 * ⚠ УЖЕ, чем `BankAccountRef`, и намеренно: отметку ставят ДВА пути продления (#488), и у второго —
 * `ensureBankToken` — на руках `BankToken`, у которого нет и не должно быть `pollPaused` (пауза
 * относится к опросу, а не к токену). Требовать здесь полный `BankAccountRef` значило бы заставить
 * вызывающего выдумать поле, которое эта функция не читает, — а выдуманное поле однажды прочтут.
 */
export type BankAttemptRef = Pick<BankAccountRef, 'memberId' | 'provider' | 'accountKey'> & { grantId?: string }

export async function markBankRefreshAttempt(
  query: QueryFn,
  ref: BankAttemptRef,
  nowMs: number
): Promise<void> {
  await query(
    // Якорь — грант, ровно по тому же доводу, что у `updateBankTokenSecrets`: строку счёта могли
    // отключить между отбором и штампом, и тогда метка не легла бы никуда.
    `UPDATE bank_tokens
        SET last_attempt_at = $4
      WHERE member_id = $1 AND provider = $2
        AND CASE WHEN $5 <> '' THEN grant_id = $5 ELSE account_key = $3 END`,
    [ref.memberId, ref.provider, ref.accountKey, nowMs, ref.grantId ?? '']
  )
}

/**
 * Отметить ОПРЕДЕЛЁННЫЙ отказ банка в продлении (#713). UPDATE-only, пишет РОВНО ОДНУ колонку.
 *
 * ⚠ Зовётся НЕ на всякую неудачу, а только когда банк назвал грант негодным (`invalid_grant` и
 * родня). Сетевой обрыв, 5xx и таймаут сюда НЕ попадают: по ним нельзя отличить «грант мёртв» от
 * «мы не дозвонились», а цена ошибки несимметрична — ложное «истекло» отправляет ВЛАДЕЛЬЦА СЧЁТА в
 * интернет-банк за тем, что не ломалось.
 *
 * ⚠ Якорь — ГРАНТ, по тому же доводу, что у `updateBankTokenSecrets` и `markBankRefreshAttempt`:
 * refresh общий на все счета подключения, значит и отказ по нему общий. Пометить одну строку
 * значило бы оставить сёстрам вид здоровых при том же мёртвом гранте.
 */
export async function markBankRefreshRejected(
  query: QueryFn,
  ref: BankAttemptRef,
  nowMs: number
): Promise<void> {
  await query(
    `UPDATE bank_tokens
        SET refresh_rejected_at = $4
      WHERE member_id = $1 AND provider = $2
        AND CASE WHEN $5 <> '' THEN grant_id = $5 ELSE account_key = $3 END`,
    [ref.memberId, ref.provider, ref.accountKey, nowMs, ref.grantId ?? '']
  )
}

/** Map a DB row to a `BankToken`, decrypting the refresh blob. Throws if it can't be
 *  decrypted (wrong key / tampering) — a corrupt row must fail loud, not silently. */
function rowToBankToken(row: Record<string, unknown>): BankToken {
  // ⚠ «No refresh token» is a VALID state, not a corrupt row: Prior may not issue one, and we then
  // store a literal '' (see saveBankToken). Decrypting that would throw — turning a bank that simply
  // withheld a refresh token into a permanent per-poll failure whose message («failed to decrypt»)
  // points at the encryption key instead. Absent/empty is passed through as ''; `ensureBankToken`
  // already handles it (warns, returns the token as-is, lets the caller fail honestly on an expired
  // access token) and `has_refresh` shows the admin that reconnecting is needed.
  const enc = row.refresh_token_enc
  let refreshToken = ''
  if (enc !== null && enc !== undefined && enc !== '') {
    try {
      refreshToken = decryptSecret(String(enc))
    } catch {
      throw new Error(`bankTokenStore: failed to decrypt refresh for memberId=${String(row.member_id)} provider=${String(row.provider)}`)
    }
  }
  // ⚠ Ключ API — тем же правилом, что и refresh: пустое значение это ВАЛИДНОЕ состояние (все
  // подключения, заведённые до Password Grant, и весь Приор), а не порченая строка. Расшифровка ''
  // бросила бы, превратив обычное подключение в вечную ошибку про ключ шифрования.
  const encKey = row.api_key_enc
  let apiKey = ''
  if (encKey !== null && encKey !== undefined && encKey !== '') {
    try {
      apiKey = decryptSecret(String(encKey))
    } catch {
      throw new Error(`bankTokenStore: failed to decrypt api key for memberId=${String(row.member_id)} provider=${String(row.provider)}`)
    }
  }
  return {
    memberId: String(row.member_id),
    provider: String(row.provider) as BankProviderId,
    accountKey: String(row.account_key),
    accessToken: String(row.access_token),
    refreshToken,
    apiKey,
    expiresAt: Number(row.expires_at),
    // ⚠ Читать ОБЯЗАТЕЛЬНО, хотя SELECT колонку и так тянет: без этой строки `getBankToken` молча
    // отдавал бы токен без срока согласия, а `saveBankToken` при переподключении получил бы
    // `undefined` → 0 → «дата неизвестна». То есть знание о сроке терялось бы на каждом
    // round-trip, и предупреждение «согласие истекает» просто не появлялось бы (#503).
    consentExpiresAt: Number(row.consent_expires_at ?? 0),
    // По той же причине, что и срок согласия выше: не прочитаешь — и `ensureBankToken` возьмёт лок
    // по СЧЁТУ вместо гранта, то есть счета одного согласия снова начнут обновляться параллельно.
    grantId: String(row.grant_id ?? '')
  }
}

/**
 * Банк и грант строки по её неизменяемому `id` (#23/#517) — без загрузки и расшифровки токенов.
 *
 * Нужен добавлению счёта: лок берётся ПО ГРАНТУ, а грант надо знать до лока. `null` — строки нет.
 * Секретов не читает по тому же доводу, что и `getBankGrantId` ниже.
 */
export async function getBankRowGrant(
  query: QueryFn, memberId: string, id: number
): Promise<{ provider: BankProviderId, grantId: string } | null> {
  const rows = await query(
    `SELECT provider, grant_id FROM bank_tokens WHERE member_id = $1 AND id = $2`,
    [memberId, id]
  )
  const r = rows[0]
  return r ? { provider: r.provider as BankProviderId, grantId: String(r.grant_id ?? '') } : null
}

/**
 * Прочитать ТОЛЬКО грант подключения (#23) — без загрузки и расшифровки токенов.
 *
 * ⚠ Отдельная функция, а не `getBankToken(...).grantId`, по двум причинам (находка ревью по
 * безопасности). Во-первых, `rowToBankToken` РАСШИФРОВЫВАЕТ refresh: разворачивать банковский
 * секрет в память процесса ради чтения ключа группировки незачем — путь выбора счёта секретов не
 * касался вовсе. Во-вторых, он на неудаче БРОСАЕТ, и строка с неразбираемым шифротекстом (смена
 * `B24_TOKEN_ENC_KEY`, повреждение) сделала бы выбор счёта невыполнимым: исключение улетело бы
 * мимо ветки «занято» наружу как 500, и админ не смог бы ни довести подключение до рабочего, ни
 * прочитать причину — при том, что в списке такая строка видна (он секретов не читает специально).
 *
 * `''` — строки нет либо грант не размечен; и то, и другое даёт прежний лок по счёту.
 */
export async function getBankGrantId(
  query: QueryFn, memberId: string, provider: BankProviderId, accountKey: string
): Promise<string> {
  const rows = await query(
    `SELECT grant_id FROM bank_tokens WHERE member_id = $1 AND provider = $2 AND account_key = $3`,
    [memberId, provider, accountKey]
  )
  return rows[0] ? String(rows[0].grant_id ?? '') : ''
}

/** Load one connected account's tokens (decrypting refresh), or `null` if not connected. */
export async function getBankToken(query: QueryFn, memberId: string, provider: BankProviderId, accountKey: string): Promise<BankToken | null> {
  const rows = await query(
    // ⚠ `api_key_enc` выбирается ЗДЕСЬ и больше нигде: этот читатель кормит продление, которому
    // ключ нужен для переиздания пары. Списки подключений (`listBankAccountInfoForPortal` и
    // соседи) его не выбирают намеренно — они уходят на экран и в операторскую консоль.
    `SELECT member_id, provider, account_key, access_token, refresh_token_enc, expires_at, consent_expires_at,
            grant_id, api_key_enc
       FROM bank_tokens WHERE member_id = $1 AND provider = $2 AND account_key = $3`,
    [memberId, provider, accountKey]
  )
  return rows[0] ? rowToBankToken(rows[0]) : null
}

/** List every connected bank account of a portal (decrypting each refresh). Feeds the
 *  poll planner (which accounts to fetch) once the account registry lands. Ordered by
 *  provider+account for a stable result. RESILIENT: a single undecryptable/corrupt row is
 *  skipped+logged (not thrown), so one tampered account can't deny polling of the healthy
 *  ones — unlike `getBankToken` (a specific requested account fails loud). */
export async function listBankTokensForPortal(query: QueryFn, memberId: string): Promise<BankToken[]> {
  const rows = await query(
    `SELECT member_id, provider, account_key, access_token, refresh_token_enc, expires_at, consent_expires_at,
            grant_id
       FROM bank_tokens WHERE member_id = $1 ORDER BY provider, account_key`,
    [memberId]
  )
  const out: BankToken[] = []
  for (const row of rows) {
    try {
      out.push(rowToBankToken(row))
    } catch (e) {
      log.warning(`bankTokenStore: skip corrupt row member=${memberId} provider=${String(row.provider)} account=${String(row.account_key)}: ${(e as Error)?.message}`)
    }
  }
  return out
}

/** Identity of one connected bank account — NO secrets. The real poll planner (A6) only
 *  needs which (portal, provider, account) to fetch; the worker loads+decrypts the token
 *  itself per job (`getBankToken`/`ensureBankToken`). */
export interface BankAccountRef {
  memberId: string
  provider: BankProviderId
  accountKey: string
  /**
   * Автоопрос на этом подключении приостановлен (#576).
   *
   * ⚠ Читает это ТОЛЬКО планировщик опроса (`accountsForPolling`). Продление токена
   * (`bankTokenKeepAlive`, #489) идёт своей выборкой и паузу не видит — намеренно: иначе
   * поставленное на паузу подключение умерло бы за ночь, и человеку пришлось бы заново входить в
   * интернет-банк за тем, что он всего лишь притормозил.
   */
  pollPaused: boolean
  /**
   * Грант подключения (#23) — по нему адресуется штамп попытки обновления и берётся лок.
   *
   * ⚠ Необязателен: `BankAccountRef` собирают и планировщик опроса, и тесты, а группировка по
   * гранту нужна только пишущим путям. Отсутствует ⇒ прежняя адресация по номеру счёта.
   */
  grantId?: string
}

/** Enumerate EVERY connected bank account across ALL portals (A6 registry) for the real
 *  poll planner. Identity only — no decryption, so a corrupt/undecryptable refresh_token
 *  can't hide a healthy account from polling (the worker fails loud per-job if the token is
 *  bad). Ordered for a stable plan. */
export async function listAllBankAccounts(query: QueryFn): Promise<BankAccountRef[]> {
  const rows = await query(
    `SELECT member_id, provider, account_key, poll_paused FROM bank_tokens ORDER BY member_id, provider, account_key`,
    []
  )
  return rows.map(r => ({
    memberId: String(r.member_id),
    provider: r.provider as BankProviderId,
    accountKey: String(r.account_key),
    pollPaused: r.poll_paused === true,
    grantId: String(r.grant_id ?? '')
  }))
}

/** One portal's connected bank accounts — identity only (no refresh decryption; the manual
 *  poll (#54) only needs which accounts to fetch, not their tokens). Member-scoped. */
export async function listBankAccountsForPortal(query: QueryFn, memberId: string): Promise<BankAccountRef[]> {
  const rows = await query(
    `SELECT member_id, provider, account_key, poll_paused FROM bank_tokens WHERE member_id = $1 ORDER BY provider, account_key`,
    [memberId]
  )
  return rows.map(r => ({
    memberId: String(r.member_id),
    provider: r.provider as BankProviderId,
    accountKey: String(r.account_key),
    pollPaused: r.poll_paused === true,
    grantId: String(r.grant_id ?? '')
  }))
}

/** One connected account as the UI sees it — identity + freshness, NEVER a secret (#404).
 *  `connectedAt` is the row's `updated_at` (set on connect AND on every refresh, so it reads
 *  as "last known good"), `expiresAt` lets the UI say whether the access token is still fresh. */
export interface BankAccountInfo extends BankAccountRef {
  /**
   * Неизменяемый адрес строки (#517). `accountKey` МЕНЯЕТСЯ — выбор счёта переименовывает
   * `~pending:`-ключ в настоящий номер, — поэтому по нему нельзя адресовать удаление: браузер
   * держит адрес, которого уже нет, и «Отключить» тихо не находит строку.
   */
  id: number
  /** Epoch ms of the last successful connect/refresh. */
  connectedAt: number
  /** Epoch ms the access token expires at. */
  expiresAt: number
  /** Whether a refresh token is stored at all — empty means «reconnect required» (Prior may
   *  return no refresh_token, and we store it empty rather than failing the connect). */
  hasRefresh: boolean
  /**
   * Epoch ms когда мы последний раз ПЫТАЛИСЬ обновить токен, чем бы попытка ни кончилась (#489).
   * `0` — не пробовали ни разу.
   *
   * ⚠ Не путать с `connectedAt`: тот означает «когда мы последний раз ДЕРЖАЛИ свежую пару» и
   * растёт только при успехе. Без отдельной метки неудачная попытка неотличима от отсутствия
   * попытки — а из этих двух состояний следуют противоположные решения.
   */
  lastAttemptAt: number
  /**
   * Epoch ms, когда банк ОПРЕДЕЛЁННО отверг продление этого гранта (#713). `0` — не отвергал.
   *
   * ⚠ Авторитет тот же, что у `consentExpiresAt`: это ответ БАНКА, а не наша оценка по часам.
   * Поэтому он объявляет подключение мёртвым даже там, где срок жизни refresh у нас не измерен, —
   * то есть у Приора, где иначе мёртвая строка вечно числилась бы «пора обновить».
   */
  refreshRejectedAt: number
  /** Epoch ms the BANK'S CONSENT lapses (#503). `0` — unknown (Alfa grants none), not expired. */
  consentExpiresAt: number
  /** Грант банка, общий для счетов одного подключения (#23). `''` — подключение не размечено
   *  (заведено до этой правки); интерфейс по нему группирует счета в одно «подключение». */
  grantId: string
}

/** One portal's connected accounts WITH freshness, for the settings UI (#404). Deliberately does
 *  NOT decrypt: the UI must never receive token material, and a corrupt row still has to be
 *  listable (otherwise a bad row would be invisible and thus impossible to disconnect). */
export async function listBankAccountInfoForPortal(query: QueryFn, memberId: string): Promise<BankAccountInfo[]> {
  const rows = await query(
    // `NOT LIKE '%:'` catches rows written BEFORE the fix above: the blob is `iv:tag:ciphertext`,
    // so an encrypted empty secret ends with a bare colon. Without this clause every pre-existing
    // «no refresh token» row would keep claiming it has one until the account is reconnected — and
    // the badge exists exactly to tell the admin that reconnecting is needed.
    `SELECT id, member_id, provider, account_key, expires_at, updated_at, consent_expires_at, last_attempt_at, refresh_rejected_at,
            poll_paused, grant_id,
            (refresh_token_enc IS NOT NULL AND refresh_token_enc <> ''
             AND refresh_token_enc NOT LIKE '%:') AS has_refresh
       FROM bank_tokens WHERE member_id = $1 ORDER BY provider, account_key`,
    [memberId]
  )
  return rows.map(r => ({
    id: Number(r.id),
    memberId: String(r.member_id),
    provider: r.provider as BankProviderId,
    accountKey: String(r.account_key),
    // node-pg hands back a Date for TIMESTAMPTZ; String(Date) then re-parsing that human form is
    // implementation-defined and drops milliseconds — take the Date directly when we have one.
    connectedAt: r.updated_at instanceof Date ? r.updated_at.getTime() : Date.parse(String(r.updated_at)),
    // ⚠ `0` = не пробовали ни разу. Отличать это от «пробовали и не вышло» обязательно: первое
    // значит «дай шанс немедленно», второе — «подожди, прежде чем снова тратить лимит банка».
    lastAttemptAt: Number(r.last_attempt_at ?? 0),
    refreshRejectedAt: Number(r.refresh_rejected_at ?? 0),
    expiresAt: Number(r.expires_at),
    hasRefresh: r.has_refresh === true,
    consentExpiresAt: Number(r.consent_expires_at ?? 0),
    grantId: String(r.grant_id ?? ''),
    pollPaused: r.poll_paused === true
  }))
}

/**
 * Одна строка по неизменяемому `id`, со свежестью и БЕЗ расшифровки токенов (#599).
 *
 * ⚠ БЕЗ member-скоупа намеренно: адресуется оператором из `/api/ops/*` (сессия оператора, не
 * фрейм-токен портала), который действует по всем порталам — `member_id` берётся ИЗ строки, а не
 * сверяется. Секретов не выбирает (как и соседи): оператору они не нужны и не должны покидать сервер.
 */
export async function getBankAccountInfoById(query: QueryFn, id: number): Promise<BankAccountInfo | null> {
  const rows = await query(
    `SELECT id, member_id, provider, account_key, expires_at, updated_at, consent_expires_at, last_attempt_at, refresh_rejected_at,
            poll_paused, grant_id,
            (refresh_token_enc IS NOT NULL AND refresh_token_enc <> ''
             AND refresh_token_enc NOT LIKE '%:') AS has_refresh
       FROM bank_tokens WHERE id = $1`,
    [id]
  )
  const r = rows[0]
  if (!r) return null
  return {
    id: Number(r.id),
    memberId: String(r.member_id),
    provider: r.provider as BankProviderId,
    accountKey: String(r.account_key),
    connectedAt: r.updated_at instanceof Date ? r.updated_at.getTime() : Date.parse(String(r.updated_at)),
    lastAttemptAt: Number(r.last_attempt_at ?? 0),
    refreshRejectedAt: Number(r.refresh_rejected_at ?? 0),
    expiresAt: Number(r.expires_at),
    hasRefresh: r.has_refresh === true,
    consentExpiresAt: Number(r.consent_expires_at ?? 0),
    grantId: String(r.grant_id ?? ''),
    pollPaused: r.poll_paused === true
  }
}

/** EVERY connected account across ALL portals, with freshness — the keep-alive scan (#489).
 *  Same projection as `listBankAccountInfoForPortal` (identity + `updated_at` + `expires_at` +
 *  `has_refresh`), just without the member filter, and deliberately WITHOUT decryption: the scan
 *  decides *whom* to refresh, and only the chosen rows are loaded with their secrets.
 *
 *  ⚠ `bank_tokens` holds one row per connected account, not per operation — this is tens of rows
 *  on a busy install, not thousands. Selecting all of them and filtering in a pure function is
 *  cheaper to reason about (and to test) than a per-provider `CASE` cutoff in SQL, because the
 *  refresh lifetime differs by bank and is the thing most likely to be corrected later. */

export async function listAllBankAccountInfo(query: QueryFn): Promise<BankAccountInfo[]> {
  const rows = await query(
    `SELECT id, member_id, provider, account_key, expires_at, updated_at, consent_expires_at, last_attempt_at, refresh_rejected_at,
            poll_paused, grant_id,
            (refresh_token_enc IS NOT NULL AND refresh_token_enc <> ''
             AND refresh_token_enc NOT LIKE '%:') AS has_refresh
       -- ⚠ id вторым ключом ОБЯЗАТЕЛЕН (#23, находка ревью): счета одного гранта несут одинаковый
       -- updated_at — его проставляет один и тот же UPDATE, — а порядок ничьей в PostgreSQL не
       -- определён и зависит от физического порядка в куче, который меняется при каждой записи.
       -- Без него планировщик выбирал бы из гранта то одну строку, то другую, и решения, принятые
       -- по метке ПЕРВОЙ строки, дрейфовали бы от тика к тику без единой видимой причины.
       FROM bank_tokens ORDER BY updated_at ASC, id ASC`,
    []
  )
  return rows.map(r => ({
    id: Number(r.id),
    memberId: String(r.member_id),
    provider: r.provider as BankProviderId,
    accountKey: String(r.account_key),
    connectedAt: r.updated_at instanceof Date ? r.updated_at.getTime() : Date.parse(String(r.updated_at)),
    // ⚠ `0` = не пробовали ни разу. Отличать это от «пробовали и не вышло» обязательно: первое
    // значит «дай шанс немедленно», второе — «подожди, прежде чем снова тратить лимит банка».
    lastAttemptAt: Number(r.last_attempt_at ?? 0),
    refreshRejectedAt: Number(r.refresh_rejected_at ?? 0),
    expiresAt: Number(r.expires_at),
    hasRefresh: r.has_refresh === true,
    consentExpiresAt: Number(r.consent_expires_at ?? 0),
    grantId: String(r.grant_id ?? ''),
    pollPaused: r.poll_paused === true
  }))
}

/** Disconnect ONE account (#404). Member-scoped in the WHERE clause — a portal can only ever
 *  delete its own row, even if the caller forges provider/account. Idempotent: deleting an
 *  already-gone row returns false rather than erroring. */
export async function deleteBankToken(query: QueryFn, memberId: string, provider: BankProviderId, accountKey: string): Promise<boolean> {
  const rows = await query(
    `DELETE FROM bank_tokens WHERE member_id = $1 AND provider = $2 AND account_key = $3 RETURNING member_id`,
    [memberId, provider, accountKey]
  )
  return rows.length > 0
}

/**
 * Удалить подключение по НЕИЗМЕНЯЕМОМУ адресу, сверив, что строка не изменилась под пользователем
 * (#517). Три исхода, и все три различимы только благодаря `id`:
 *   `removed` — удалили;
 *   `gone`    — строки нет: честная идемпотентность (двойной клик, уже отключили);
 *   `stale`   — строка есть, но её `account_key` уже НЕ тот, что видел нажавший.
 *
 * ⚠ Раньше удаление адресовалось ключом счёта, а он меняется: выбор счёта переименовывает
 * `~pending:`-ключ в настоящий номер. DELETE по адресу из отрисованного списка не находил строку и
 * отвечал ровно тем же `200 {removed:false}`, что и честное «уже отключено» — то есть приложение
 * рапортовало успех, продолжая ходить в банк клиента вопреки явному запрету. Различить два случая
 * по ключу нельзя в принципе, отсюда `id`.
 *
 * ⚠ `stale` — ОТКАЗ, а не «удалим всё равно». Между отрисовкой и кликом строка могла стать другой
 * сущностью: админ жал «убрать незавершённое», а к этому моменту счёт уже выбрали, и подключение
 * стало рабочим. Удалять по такому клику значит снести настроенный доступ вместо мусора.
 *
 * Member-scoped в самом WHERE: чужую строку не тронуть, даже подделав `id`.
 */
export async function deleteBankTokenById(
  query: QueryFn, memberId: string, id: number, expectedAccountKey: string
): Promise<'removed' | 'gone' | 'stale'> {
  // ⚠ СНАЧАЛА УДАЛЕНИЕ, потом диагностика — и это не перестановка ради красоты. Обратный порядок
  // (сперва прочитать ключ, потом удалить) оставляет окно МЕЖДУ двумя запросами: если в него
  // попадает `renameBankTokenAccount` — а кнопки «выбрать счёт» и «Отключить» стоят в одной строке
  // интерфейса, — то DELETE со старым ключом промахивается, и ноль строк читается как «уже
  // отключено». То есть функция сама создавала бы ту же ложь про успех, ради устранения которой
  // написана, только окно сжалось бы с «сколько провисела вкладка» до одного round-trip к БД.
  // Воспроизведено на живом Postgres (ревью).
  //
  // Здесь же правильность обеспечивает ОДИН оператор: DELETE держит блокировку строки на время
  // выполнения, поэтому «ключ совпал» и «строка удалена» происходят неразделимо. Разрыва, в
  // который можно вклиниться, не остаётся.
  const rows = await query(
    `DELETE FROM bank_tokens WHERE member_id = $1 AND id = $2 AND account_key = $3 RETURNING member_id`,
    [memberId, id, expectedAccountKey]
  )
  if (rows.length > 0) return 'removed'
  // Ноль строк — теперь только ДИАГНОСТИКА: различить «строки нет» и «строка есть, но другая».
  // Её собственная гонка безобидна: она уже ничего не меняет, только выбирает текст ответа.
  const found = await query(
    `SELECT account_key FROM bank_tokens WHERE member_id = $1 AND id = $2`,
    [memberId, id]
  )
  return found.length > 0 ? 'stale' : 'gone'
}

/**
 * Поставить автоопрос подключения на паузу или снять её (#576).
 *
 * Адресуется тем же НЕИЗМЕНЯЕМЫМ `id` и с той же сверкой ключа, что и удаление (#517), и по той же
 * причине: `account_key` меняется, когда админ выбирает счёт, поэтому адрес из отрисованного списка
 * может описывать уже другое подключение. Исходы те же три и различимы только благодаря `id`:
 *   `updated` — переключили;
 *   `gone`    — строки нет (отключили, пока смотрели);
 *   `stale`   — строка есть, но её `account_key` уже НЕ тот, что видел нажавший.
 *
 * ⚠ `stale` — отказ, а не «переключим всё равно»: за это время подключение из незавершённого могло
 * стать рабочим, и пауза легла бы не на то, на что смотрел человек.
 *
 * ⚠ `updated_at` НЕ штампуется — намеренно, тем же правилом, что у `renameBankTokenAccount`.
 * Колонка означает «когда мы последний раз держали свежую пару токенов», по ней keep-alive (#489)
 * выбирает, кого продлевать. Перевести её вперёд нажатием паузы значило бы выкинуть подключение из
 * очереди продления — то есть пауза убивала бы токен, ровно то, что issue запрещает.
 *
 * Member-scoped в самом WHERE: чужую строку не тронуть, даже подделав `id`.
 */
export async function setBankPollPaused(
  query: QueryFn, memberId: string, id: number, expectedAccountKey: string, paused: boolean
): Promise<'updated' | 'gone' | 'stale'> {
  const rows = await query(
    `UPDATE bank_tokens SET poll_paused = $4
      WHERE member_id = $1 AND id = $2 AND account_key = $3 RETURNING member_id`,
    [memberId, id, expectedAccountKey, paused]
  )
  if (rows.length > 0) return 'updated'
  const found = await query(
    `SELECT account_key FROM bank_tokens WHERE member_id = $1 AND id = $2`,
    [memberId, id]
  )
  return found.length > 0 ? 'stale' : 'gone'
}

/** Переименовать ключ счёта у подключения (#407): подключились без счёта → выбрали счёт.
 *  Member-scoped в обоих условиях, поэтому чужую строку не тронуть даже подделав provider/ключи.
 *  Занятый номер НЕ перезаписывается (иначе молча затёрли бы живой токен другого счёта): сперва
 *  проверка, а на случай гонки двух одновременных привязок — перехват нарушения первичного ключа
 *  `(member_id, provider, account_key)`. Без него проигравший получил бы 500 вместо честного 409
 *  (реальный сценарий — двойной клик по кнопке привязки). */
export async function renameBankTokenAccount(
  query: QueryFn, memberId: string, provider: BankProviderId, fromKey: string, toKey: string
): Promise<'renamed' | 'not-found' | 'conflict'> {
  const taken = await query(
    `SELECT 1 FROM bank_tokens WHERE member_id = $1 AND provider = $2 AND account_key = $3`,
    [memberId, provider, toKey]
  )
  if (taken.length > 0) return 'conflict'
  let rows: Record<string, unknown>[]
  try {
    // ⚠ ЭТОТ UPDATE ОБЯЗАН ИДТИ ПОД ЛОКОМ ОБНОВЛЕНИЯ ТОКЕНА (#509) — его берёт `makeLockedRename`,
    // и `QueryFn` сюда приходит уже из-под лока. Сама функция лок не берёт намеренно: она чистая
    // над инъектируемым `QueryFn` и тестируется без БД. Позвать её напрямую с `dbQuery` — значит
    // сменить `account_key`, пока обновляющая сторона ищет строку по старому: она не найдёт её,
    // ничего не создаст (правильно, #505), и ротированный банком refresh пропадёт. Роут стережёт
    // `tests/bankRefreshLock.test.ts`.
    // ⚠ `updated_at` НЕ трогаем, хотя раньше трогали. Это переименование метки, а не получение
    // новой пары токенов: сам токен здесь не меняется ни на байт. С тех пор как `updated_at` стал
    // часами СВЕЖЕСТИ ТОКЕНА (keep-alive #489 и бейдж состояния решают по нему), его сброс здесь
    // означал бы вот что: админ авторизовался утром, вернулся к вкладке через семь часов и вписал
    // номер — и десятичасовой токен, которому осталось три часа, начинает считаться
    // свежесозданным. Обновление придёт на восьмом часу от ПЕРЕИМЕНОВАНИЯ, то есть на пятнадцатом
    // от выдачи, когда банк давно его забыл. Ровно та ночная смерть, от которой keep-alive и
    // написан, только заходящая с другой стороны.
    rows = await query(
      `UPDATE bank_tokens SET account_key = $4
        WHERE member_id = $1 AND provider = $2 AND account_key = $3
        RETURNING member_id`,
      [memberId, provider, fromKey, toKey]
    )
  } catch (e) {
    // 23505 = unique_violation: между проверкой и UPDATE этот номер занял параллельный запрос.
    if ((e as { code?: string })?.code === '23505') return 'conflict'
    throw e
  }
  return rows.length > 0 ? 'renamed' : 'not-found'
}

/**
 * Исход добавления счёта к уже существующему подключению (#23).
 *   `added`     — счёт заведён и делит грант с исходной строкой;
 *   `gone`      — исходной строки нет (подключение отключили, пока смотрели на список);
 *   `stale`     — строка есть, но её `account_key` уже НЕ тот, что видел нажавший;
 *   `conflict`  — такой счёт у портала в этом банке уже подключён;
 *   `unmarked`  — у исходной строки нет гранта (подключение заведено до #23), делить нечего.
 */
export type AddAccountOutcome = 'added' | 'gone' | 'stale' | 'conflict' | 'unmarked'

/**
 * Добавить ЕЩЁ ОДИН счёт к существующему подключению банка (#23): согласие банка покрывает набор
 * счетов клиента, поэтому второй, третий и шестой счёт не требуют повторного входа владельца в
 * интернет-банк — им нужна лишь своя строка под тем же грантом.
 *
 * Адресуется тем же НЕИЗМЕНЯЕМЫМ `id` и с той же сверкой `account_key`, что удаление (#517) и
 * пауза (#576), и по той же причине: ключ меняется при выборе счёта, поэтому адрес из отрисованного
 * списка может описывать уже другое подключение.
 *
 * ⚠ ВЫЗЫВАЕТСЯ ПОД ГРАНТОВЫМ ЛОКОМ (`makeLockedAddAccount`), и это не перестраховка. Первая версия
 * шла без лока, рассуждая, что исходная строка только читается, а пишется новая, за которую никто
 * не борется. Рассуждение неверно при read committed (находка ревью по гонкам): `INSERT … SELECT`
 * не блокируется на НЕЗАКОММИЧЕННОМ `UPDATE` обновления — он читает предыдущую версию строки.
 * Последовательность: обновление уже получило от банка новую пару и выполнило свой UPDATE, но не
 * закоммитилось; в это окно наша вставка читает СТАРУЮ видимую версию и копирует в новую строку
 * refresh, который банк уже отозвал, — со штампом `now()`, то есть выглядящий самым свежим в
 * гранте. Дальше задача опроса нового счёта предъявит банку сожжённый токен, а у банков со
 * стандартной проверкой повторного использования это отзывает грант ЦЕЛИКОМ.
 *
 * Сама функция лок не берёт намеренно: она чистая над инъектируемым `QueryFn` и тестируется без БД.
 * Обход ловится структурно (`tests/bankRefreshLock.test.ts`).
 *
 * ⚠ `updated_at` новой строки — `now()`, а НЕ копия исходного. Колонка означает «когда мы последний
 * раз держали свежую пару», и пара здесь ровно та же, что у исходной строки, — но её возраст мы
 * знаем как раз по исходной. Копировать чужой штамп было бы честнее, однако keep-alive обновляет
 * грант ЦЕЛИКОМ по самой старой его строке, поэтому лишний свежий штамп ничего не сдвигает, а
 * простая `now()` не даёт новой строке выглядеть протухшей раньше, чем у неё вообще была попытка.
 */
export async function addBankAccountToGrant(
  query: QueryFn, memberId: string, sourceId: number, expectedAccountKey: string, accountKey: string
): Promise<AddAccountOutcome> {
  const src = await query(
    `SELECT account_key, grant_id, provider FROM bank_tokens WHERE member_id = $1 AND id = $2`,
    [memberId, sourceId]
  )
  const row = src[0]
  if (!row) return 'gone'
  if (String(row.account_key) !== expectedAccountKey) return 'stale'
  // Пустой грант — «не размечено», а не «общий»: разделить нечего, и подставить сюда пустую строку
  // значило бы склеить с ней все прочие неразмеченные подключения портала (см. `grantId`).
  if (String(row.grant_id ?? '') === '') return 'unmarked'
  if (String(row.account_key) === accountKey) return 'conflict'

  try {
    const rows = await query(
      // INSERT … SELECT: секреты копируются ВНУТРИ базы и ни на шаг не покидают её — расшифровывать
      // и перешифровывать их в процессе не требуется, поэтому и незачем.
      //
      // ⚠ `api_key_enc` КОПИРУЕТСЯ ОБЯЗАТЕЛЬНО (замерено 2026-11-20, клиентский репозиторий). Ключ API
      // — единственное, что переиздаёт пару БЕЗ человека, когда банк завершил сессию
      // (`ensureBankToken.reissue` берёт его из СВОЕЙ строки). Без копии добавленный счёт самолечиться
      // не мог: банк отвечал `invalid_grant: User session not alive`, а ключа в строке не было, хотя
      // у соседней строки того же гранта он лежал.
      `INSERT INTO bank_tokens
         (member_id, provider, account_key, access_token, refresh_token_enc, expires_at,
          consent_expires_at, grant_id, api_key_enc, last_attempt_at, poll_paused, updated_at)
       SELECT member_id, provider, $3, access_token, refresh_token_enc, expires_at,
              consent_expires_at, grant_id, api_key_enc, 0, false, now()
         FROM bank_tokens WHERE member_id = $1 AND id = $2
       RETURNING member_id`,
      [memberId, sourceId, accountKey]
    )
    // Ноль строк — исходную удалили между чтением и вставкой. Это `gone`, а не молчаливый успех.
    return rows.length > 0 ? 'added' : 'gone'
  } catch (e) {
    // 23505 = unique_violation по (member_id, provider, account_key): такой счёт уже подключён.
    if ((e as { code?: string })?.code === '23505') return 'conflict'
    throw e
  }
}

/** Delete ALL of a portal's bank tokens on ONAPPUNINSTALL (a removed app keeps no data).
 *  Idempotent. Returns the number of rows removed (for logging). */
export async function deleteBankTokensForPortal(query: QueryFn, memberId: string): Promise<number> {
  const rows = await query(`DELETE FROM bank_tokens WHERE member_id = $1 RETURNING member_id`, [memberId])
  return rows.length
}
