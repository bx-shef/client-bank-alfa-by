// Connected bank accounts for the settings UI — list + disconnect (#404). Pure logic over
// injected I/O (DI), unit-testable without DB/B24; the thin routes
// (server/api/bank/accounts.get.ts, server/api/bank/disconnect.post.ts) wire live transports.
//
// Why this exists: after a successful connect the UI showed NOTHING — no bank, no account, no
// way to remove a wrong one. The data was already in `bank_tokens`; it just had no read path.
//
// Auth mirrors /api/bank/connect exactly, because this is the same capability seen from the other
// side: listing reveals which accounts a portal has bound, and disconnecting stops its imports.
//   1. portal key check (do we hold tokens for this domain at all)
//   2. frame-token validation against THAT domain — blocks X-B24-Domain spoofing
//   3. ADMIN gate — bank credentials are portal-wide, so only an admin sees or removes them
// Secrets NEVER leave: the list carries identity + freshness only (no access/refresh token).

import { BANK_LABELS } from '../../app/utils/bankLabels'
import { isPendingAccountKey } from '../../app/utils/bankAccountKey'
import type { BankAccountInfo } from './bankTokenStore'
import type { BankProviderId } from '../../app/types/statement'

export interface BankAccountsResult {
  status: number
  body: Record<string, unknown>
}

export interface BankAccountsDeps {
  /** member_id of the portal we hold tokens for, by domain; null if not installed. */
  memberIdByDomain: (domain: string) => Promise<string | null>
  /** Validate the frame token against `domain` (`profile`), returning the admin flag, or THROWING
   *  if the token isn't valid for that portal (blocks domain spoofing). */
  validateFrame: (domain: string, accessToken: string) => Promise<{ userId: string, isAdmin: boolean }>
}

export interface ListAccountsDeps extends BankAccountsDeps {
  list: (memberId: string) => Promise<BankAccountInfo[]>
}

export interface DisconnectDeps extends BankAccountsDeps {
  remove: (memberId: string, id: number, expectedAccountKey: string, actor: string) => Promise<'removed' | 'gone' | 'stale'>
  /**
   * След в журнале: КТО оборвал связь с банком (#641).
   *
   * ⚠ Асимметрия, которую этим и чинят: ОБРАТИМАЯ пауза (#576) писала в журнал имя нажавшего, а
   * НЕОБРАТИМОЕ отключение не писало ничего вовсе. Между ними разница не в пользу паузы: снятая
   * пауза возвращает импорт кликом, а стёртое подключение возвращает только повторный поход
   * ВЛАДЕЛЬЦА СЧЁТА в интернет-банк. Живой разбор 2026-08-26 упёрся ровно в это: строк
   * `bank_tokens` не осталось, а кто их убрал — в логе не было ни слова.
   *
   * ⚠ Пишется ТОЛЬКО на состоявшемся удалении: `gone` (двойной клик) и `stale` (список устарел)
   * ничего не оборвали, и запись о них превратила бы журнал в шум ровно того же вида, из-за
   * которого настоящую строку потом не найдут.
   *
   * ⚠ Необязательная: журнал не должен быть условием работоспособности действия.
   */
  audit?: (entry: BankDisconnectAudit) => void
}

/** Что записать о состоявшемся отключении. */
export interface BankDisconnectAudit {
  memberId: string
  userId: string
  provider: string
  /** Неизменяемый адрес строки `bank_tokens` (#517). Номера счёта тут НЕТ — лог живёт до
   *  вытеснения по объёму (#617), а для разбора хватает `id`. */
  id: number
}

/**
 * Текст записи об отключении — ЧИСТЫМ билдером, а не шаблоном внутри проводки роута.
 *
 * ⚠ Находка ревью тестировщика: пока строка собиралась инлайн, единственной её проверкой был
 * `toContain('подключение ОТКЛЮЧЕНО пользователем')` по исходнику. Мутация «поменять местами
 * `${provider}` и `${id}`» проходила зелёной — то есть сломать можно было ровно то, ради чего
 * запись и делается (какой банк и какую строку отключили), не уронив ни одного теста. У проекта
 * для этого есть устоявшийся приём (`buildOpLogLine`, `runSummaryLine`), он и применён.
 *
 * ⚠ Портал в открытом виде — как у соседней паузы того же канала: строка `portal_tokens` остаётся
 * жить, и довод «лог — единственный переживший след» (по которому хеширует уборщик) здесь не
 * работает.
 */
export function bankDisconnectAuditLine(e: BankDisconnectAudit): string {
  return `portal ${e.memberId}: ${e.provider} #${e.id} — подключение ОТКЛЮЧЕНО пользователем ${e.userId || '—'}`
    + ' (необратимо, нужен повторный вход в интернет-банк)'
}

export interface PausePollDeps extends BankAccountsDeps {
  setPaused: (memberId: string, id: number, expectedAccountKey: string, paused: boolean) => Promise<'updated' | 'gone' | 'stale'>
  /**
   * След в журнале: КТО остановил импорт (#576, находка ревью по безопасности).
   *
   * ⚠ Пауза — самый дешёвый способ незаметно остановить импорт клиента: в отличие от отключения,
   * она не требует повторной авторизации в банке и снаружи выглядит как «выписка перестала
   * приходить». Без записи бухгалтер видит «на паузе», но не знает, кто из коллег и когда её
   * поставил, — и выяснить это неоткуда. Собственной колонки аудита у нас нет, поэтому пишем хотя
   * бы строку в лог: этого хватает для разбора постфактум по `docs/OPERATIONS.md`.
   *
   * ⚠ Необязательная: логирование не должно быть условием работоспособности действия.
   */
  audit?: (entry: { memberId: string, userId: string, provider: string, id: number, paused: boolean }) => void
}

/**
 * Исход переименования. `busy` — не ошибка, а «строку сейчас держит обновление токена, повторите»
 * (#509): выбор счёта и обновление пишут в одну строку и сериализованы одним локом, а ждать его
 * можно меньше, чем длится сетевой POST к банку.
 */
export type RenameOutcome = 'renamed' | 'not-found' | 'conflict' | 'busy'

export interface AddAccountDeps extends BankAccountsDeps {
  add: (
    memberId: string, sourceId: number, expectedAccountKey: string, accountKey: string
  ) => Promise<'added' | 'gone' | 'stale' | 'conflict' | 'unmarked' | 'busy'>
}

export interface SetAccountDeps extends BankAccountsDeps {
  rename: (memberId: string, provider: BankProviderId, fromKey: string, toKey: string) => Promise<RenameOutcome>
}

export interface BankAccountsInput {
  accessToken: string
  domain: string
}

export interface DisconnectInput extends BankAccountsInput {
  provider: string
  accountKey: string
  /** Неизменяемый адрес строки (#517). `accountKey` едет рядом как ОЖИДАНИЕ вызывающего: он
   *  описывает, что было на экране, и расхождение означает «список устарел». */
  id: number
}

export interface PausePollInput extends DisconnectInput {
  /** `true` — приостановить автоопрос, `false` — возобновить. */
  paused: boolean
}

export interface AddAccountInput extends BankAccountsInput {
  /** Неизменяемый адрес ИСХОДНОЙ строки — подключения, к которому добавляем счёт (#517). */
  id: number
  /** Номер счёта исходной строки — ОЖИДАНИЕ вызывающего, как при удалении и паузе. */
  sourceAccountKey: string
  /** Номер добавляемого счёта. */
  accountKey: string
}

export interface SetAccountInput extends BankAccountsInput {
  provider: string
  /** Временный ключ подключения, которому назначаем счёт. */
  pendingKey: string
  /** Настоящий номер счёта. */
  accountKey: string
}

/** Тот же формат, что и на старте подключения (`isValidAccountKey`) — буквы и цифры. */
const ACCOUNT_KEY_RE = /^[A-Za-z0-9]{1,64}$/

/** Providers a client may name. Anything else is rejected before it reaches SQL — the value is
 *  caller-controlled and is used as a lookup key, so it gets an allowlist, not a cast. Derived from
 *  `BANK_LABELS` (a `Record<BankProviderId, string>`) rather than hand-listed: a hand-listed copy
 *  would silently go stale when a provider is added, and its stored rows would become undeletable
 *  from the UI (400 «unknown provider») with nothing failing at compile time. */
const KNOWN_PROVIDERS: readonly string[] = Object.keys(BANK_LABELS)

function isKnownProvider(v: string): v is BankProviderId {
  return KNOWN_PROVIDERS.includes(v)
}

/** Shared gate: portal installed + frame token proven for that portal + caller is an admin.
 *  Returns the resolved memberId, or the error result to hand straight back. */
async function authorize(deps: BankAccountsDeps, input: BankAccountsInput): Promise<{ memberId: string, userId: string } | { error: BankAccountsResult }> {
  const { accessToken, domain } = input
  if (!accessToken || !domain) {
    return { error: { status: 400, body: { error: 'frame auth (Bearer token + domain) required' } } }
  }
  const memberId = await deps.memberIdByDomain(domain)
  if (!memberId) return { error: { status: 409, body: { error: 'portal not installed (no key)' } } }

  let frame: { userId: string, isAdmin: boolean }
  try {
    frame = await deps.validateFrame(domain, accessToken)
  } catch {
    return { error: { status: 403, body: { error: 'invalid frame token for this portal' } } }
  }
  if (!frame.isAdmin) {
    return { error: { status: 403, body: { error: 'bank connections are administrator-only' } } }
  }
  return { memberId, userId: frame.userId }
}

/** List the caller portal's connected bank accounts (identity + freshness, no secrets). */
export async function handleListBankAccounts(deps: ListAccountsDeps, input: BankAccountsInput): Promise<BankAccountsResult> {
  const auth = await authorize(deps, input)
  if ('error' in auth) return auth.error

  const accounts = await deps.list(auth.memberId)
  // `memberId` is stripped: the client already knows its own portal, and echoing the internal id
  // into a browser response serves nothing.
  return {
    status: 200,
    body: {
      accounts: accounts.map(a => ({
        // Неизменяемый адрес строки (#517) — им браузер адресует «Отключить». Внутренним
        // идентификатором портала он не является: это порядковый номер строки в НАШЕЙ таблице,
        // осмысленный только вместе с уже доказанным `member_id`, поэтому отдавать его безопасно.
        id: a.id,
        provider: a.provider,
        accountKey: a.accountKey,
        connectedAt: a.connectedAt,
        expiresAt: a.expiresAt,
        hasRefresh: a.hasRefresh,
        // Срок согласия банка (#503). 0 — банк его не выдаёт (Альфа) либо подключение сделано до
        // этой правки; интерфейс тогда о согласии молчит, а не рисует прочерк.
        consentExpiresAt: a.consentExpiresAt,
        // Автоопрос приостановлен (#576) — подключение живо, токен продлевается, за выпиской не ходим.
        pollPaused: a.pollPaused,
        // ⚠ Когда мы последний раз ПЫТАЛИСЬ обновить токен (#488). Без него экран не может
        // отличить «банк отказал» от «продление ни разу не бралось за эту строку», а это
        // противоположные действия: в первом случае помогает переподключение, во втором оно
        // вернёт зелёный бейдж ровно на один срок жизни токена. Не секрет — это метка времени
        // НАШЕЙ попытки, ни номера, ни токена в ней нет.
        lastAttemptAt: a.lastAttemptAt,
        // ⚠ Отказ БАНКА в гранте (#713). Без него карточка не могла сказать «истекло» там, где
        // срок жизни refresh у нас не измерен (Приор), и мёртвое подключение месяцами выглядело
        // здоровым. Не секрет: метка времени чужого ОТВЕТА, ни номера, ни токена в ней нет.
        refreshRejectedAt: a.refreshRejectedAt,
        // ⚠ ГРАНТ ОБЯЗАТЕЛЕН В ОТВЕТЕ (#23, находка ревью). По нему интерфейс решает, показывать ли
        // «Добавить счёт»; не отдай мы его — поле пришло бы `undefined`, проверка `!== ''` дала бы
        // ИСТИНУ, и кнопка появилась бы ровно у тех подключений, которым сервер гарантированно
        // ответит отказом. Фикстуры компонентных тестов грант несут, поэтому промах был бы виден
        // только на живом портале. Сам грант не секрет: он ездит в authorize-URL.
        grantId: a.grantId
      }))
    }
  }
}

/**
 * Назначить счёт подключению, сделанному без него (#407): порядок «сначала банк, потом счёт»
 * оставляет строку под временным ключом, и этот вызов заменяет его на настоящий номер.
 * Переименовывать разрешено ТОЛЬКО временный ключ — иначе это была бы возможность подменить счёт
 * у живого подключения, то есть перенаправить чужие операции на другой номер.
 */
export async function handleSetBankAccount(deps: SetAccountDeps, input: SetAccountInput): Promise<BankAccountsResult> {
  const auth = await authorize(deps, input)
  if ('error' in auth) return auth.error

  const provider = input.provider?.trim() ?? ''
  const pendingKey = input.pendingKey?.trim() ?? ''
  const accountKey = input.accountKey?.trim() ?? ''
  if (!provider || !pendingKey || !accountKey) {
    return { status: 400, body: { error: 'provider, pendingKey and accountKey are required' } }
  }
  if (!isKnownProvider(provider)) return { status: 400, body: { error: 'unknown provider' } }
  if (!isPendingAccountKey(pendingKey)) {
    return { status: 400, body: { error: 'only a pending connection can be assigned an account' } }
  }
  if (!ACCOUNT_KEY_RE.test(accountKey)) {
    return { status: 400, body: { error: 'a valid account number is required' } }
  }

  const res = await deps.rename(auth.memberId, provider, pendingKey, accountKey)
  if (res === 'conflict') return { status: 409, body: { error: 'this account is already connected' } }
  if (res === 'not-found') return { status: 404, body: { error: 'pending connection not found' } }
  // ⚠ 503, а не 409: конфликт — это «так не будет никогда» (номер занят), а здесь «сейчас занято,
  // через несколько секунд пройдёт». Смешать их значит показать человеку тупик там, где нужен
  // повтор, — и наоборот, приучить повторять там, где повтор не поможет.
  if (res === 'busy') {
    return { status: 503, body: { error: 'connection is being refreshed right now, retry in a few seconds' } }
  }
  return { status: 200, body: { ok: true } }
}

/**
 * Добавить ЕЩЁ ОДИН счёт к существующему подключению банка (#23).
 *
 * ⚠ Зачем ручка вообще: согласие банк выдаёт на НАБОР счетов клиента, а строка у нас была одна на
 * счёт, и завести второй счёт можно было только повторным прохождением OAuth — то есть очередным
 * походом ВЛАДЕЛЬЦА СЧЁТА в интернет-банк. У клиента с шестью счетами это шесть походов за тем, на
 * что банк уже дал одно разрешение.
 *
 * ⚠ Новый счёт НЕ проверяется у банка на месте, и это осознанно: у нас нет дешёвого способа
 * спросить «покрывает ли согласие этот номер» — списки счетов отдаются одним запросом на банк и
 * стоят лимита. Ошибка тут дёшева и видна: несуществующий счёт просто не даст операций, а сверка
 * счетов (`/api/bank/matrix`) покажет его как «в банке такого нет».
 *
 * Адресация и разбор исходов — те же, что у отключения (#517) и паузы (#576): неизменяемый `id`
 * исходной строки плюс сверка её номера как ОЖИДАНИЯ вызывающего.
 */
export async function handleAddBankAccount(deps: AddAccountDeps, input: AddAccountInput): Promise<BankAccountsResult> {
  const auth = await authorize(deps, input)
  if ('error' in auth) return auth.error

  const id = Number(input.id)
  const sourceAccountKey = input.sourceAccountKey?.trim() ?? ''
  const accountKey = input.accountKey?.trim() ?? ''
  if (!Number.isInteger(id) || id <= 0) return { status: 400, body: { error: 'id is required' } }
  if (!sourceAccountKey) return { status: 400, body: { error: 'sourceAccountKey is required' } }
  if (!ACCOUNT_KEY_RE.test(accountKey)) {
    return { status: 400, body: { error: 'a valid account number is required' } }
  }
  // ⚠ Добавлять счёт к НЕЗАВЕРШЁННОМУ подключению нельзя: у него самого счёт ещё не выбран, и
  // «добавить второй» к строке без первого — это не добавление, а обходной путь мимо `set-account`,
  // который единственный умеет превращать временный ключ в настоящий.
  if (isPendingAccountKey(sourceAccountKey)) {
    return { status: 409, body: { error: 'choose the account of this connection first' } }
  }

  const res = await deps.add(auth.memberId, id, sourceAccountKey, accountKey)
  if (res === 'conflict') return { status: 409, body: { error: 'this account is already connected' } }
  if (res === 'gone') return { status: 404, body: { error: 'connection not found' } }
  if (res === 'stale') return { status: 409, body: { error: 'the list is out of date, refresh it' } }
  // ⚠ Подключения, заведённые ДО #23, гранта не несут, и делить им нечего: скопировать им токены
  // «просто так» значило бы завести вторую строку с той же парой, которую банк ротирует, — то есть
  // своими руками сделать то, от чего грант и защищает. Честный ответ — переподключить.
  if (res === 'unmarked') {
    return { status: 409, body: { error: 'this connection predates multi-account support, reconnect it first' } }
  }
  // ⚠ 503, а не 409: конфликт — «так не будет никогда», а здесь «сейчас занято, через несколько
  // секунд пройдёт» (строку держит обновление токена). Тот же разбор, что у `set-account` (#509).
  if (res === 'busy') {
    return { status: 503, body: { error: 'connection is being refreshed right now, retry in a few seconds' } }
  }
  return { status: 200, body: { ok: true } }
}

/**
 * Приостановить или возобновить АВТООПРОС одного подключения (#576).
 *
 * ⚠ Не путать с «Отключить». Отключение стирает грант, и вернуть его может только ВЛАДЕЛЕЦ СЧЁТА,
 * заново войдя в свой интернет-банк; пауза не трогает ни грант, ни продление токена — приложение
 * просто перестаёт ходить за выпиской. До этой ручки выбор был бинарным, и «слишком много операций»
 * лечилось единственным способом, который стоил повторной авторизации в банке.
 *
 * Адресация и разбор исходов — те же, что у отключения (#517): неизменяемый `id` плюс сверка номера
 * счёта как ОЖИДАНИЯ вызывающего.
 */
export async function handlePauseBankPoll(deps: PausePollDeps, input: PausePollInput): Promise<BankAccountsResult> {
  const auth = await authorize(deps, input)
  if ('error' in auth) return auth.error

  const provider = input.provider?.trim() ?? ''
  const accountKey = input.accountKey?.trim() ?? ''
  if (!provider || !accountKey) {
    return { status: 400, body: { error: 'provider and accountKey are required' } }
  }
  if (!isKnownProvider(provider)) return { status: 400, body: { error: 'unknown provider' } }
  const id = Number(input.id)
  // Та же верхняя граница, что у отключения, и по той же причине: `1e21` проходит `isInteger`, а в
  // `bigint`-параметр уезжает экспонентой и роняет запрос синтаксической ошибкой Postgres.
  if (!Number.isInteger(id) || id <= 0 || id > Number.MAX_SAFE_INTEGER) {
    return { status: 400, body: { error: 'a connection id is required' } }
  }
  // ⚠ Строго булев, без приведения. `paused: 'false'` из кривого клиента при мягкой проверке стало
  // бы `true` — то есть «возобновить» молча поставило бы на паузу, и человек искал бы причину
  // тишины в банке.
  if (typeof input.paused !== 'boolean') {
    return { status: 400, body: { error: 'paused must be a boolean' } }
  }

  const outcome = await deps.setPaused(auth.memberId, id, accountKey, input.paused)
  // ⚠ Пишем ТОЛЬКО состоявшееся изменение: строка про попытку, которая ничего не поменяла, разбор
  // постфактум не облегчает, а зашумляет — искать будут «кто выключил», а не «кто нажал мимо».
  if (outcome === 'updated') {
    deps.audit?.({ memberId: auth.memberId, userId: auth.userId, provider, id, paused: input.paused })
  }
  if (outcome === 'stale') {
    return { status: 409, body: { error: 'the connection changed since the list was loaded, reload it' } }
  }
  // ⚠ `gone` — 404, а НЕ идемпотентный успех, в отличие от отключения. Там «строки нет» и есть
  // желаемый исход, здесь же просили изменить состояние строки, которой нет: ответить успехом
  // значило бы показать в интерфейсе паузу, которой в базе не существует.
  if (outcome === 'gone') return { status: 404, body: { error: 'connection not found' } }
  return { status: 200, body: { paused: input.paused } }
}

/** Disconnect one account of the caller's portal. Idempotent — removing an already-gone account
 *  answers 200 `{removed:false}` rather than 404, so a double-click isn't an error. */
export async function handleDisconnectBankAccount(deps: DisconnectDeps, input: DisconnectInput): Promise<BankAccountsResult> {
  const auth = await authorize(deps, input)
  if ('error' in auth) return auth.error

  const provider = input.provider?.trim() ?? ''
  const accountKey = input.accountKey?.trim() ?? ''
  if (!provider || !accountKey) {
    return { status: 400, body: { error: 'provider and accountKey are required' } }
  }
  if (!isKnownProvider(provider)) {
    return { status: 400, body: { error: 'unknown provider' } }
  }
  const id = Number(input.id)
  // ⚠ Верхняя граница нужна, и не для красоты: `Number.isInteger(1e21)` — ИСТИНА, а `String(1e21)`
  // это «1e+21», то есть pg отдаст такое значение в `bigint`-параметр экспонентой, и Postgres
  // ответит синтаксической ошибкой. Без границы это необработанное исключение и 500 там, где
  // должен быть честный 400 (находка ревью безопасности).
  if (!Number.isInteger(id) || id <= 0 || id > Number.MAX_SAFE_INTEGER) {
    return { status: 400, body: { error: 'a connection id is required' } }
  }

  // ⚠ Адресуем по `id`, а не по номеру счёта. Номер МЕНЯЕТСЯ (выбор счёта переименовывает
  // `~pending:`-ключ), поэтому удаление по адресу из отрисованного списка не находило строку и
  // отвечало `200 {removed:false}` — тем же, что и честное «уже отключено». Снаружи это выглядело
  // успехом, а приложение продолжало ходить в банк клиента вопреки явному запрету.
  const outcome = await deps.remove(auth.memberId, id, accountKey, auth.userId)
  // ⚠ 409, а не тихий успех и не 404: строка ЕСТЬ, просто она уже не та, что была на экране.
  // Единственный честный ответ — «список устарел», потому что удалять по такому клику значит
  // снести подключение, которое за это время стало рабочим.
  if (outcome === 'stale') {
    return { status: 409, body: { error: 'the connection changed since the list was loaded, reload it' } }
  }
  // ⚠ `gone` остаётся УСПЕХОМ с `removed:false` — это идемпотентность из #404: двойной клик и
  // повтор из другой вкладки не ошибка. Теперь она означает ровно «строки нет», а не «мы не туда
  // посмотрели».
  if (outcome === 'removed') {
    deps.audit?.({ memberId: auth.memberId, userId: auth.userId, provider, id })
  }
  return { status: 200, body: { removed: outcome === 'removed' } }
}
