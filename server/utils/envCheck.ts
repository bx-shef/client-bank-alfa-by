// Backend env validation — pure, unit-testable (no side effects). A startup
// plugin (server/plugins/envCheck.ts) logs the result at boot so a misconfigured
// deploy is obvious immediately, instead of failing deep inside a request handler.
//
// Motivated by a real prod trap: B24_TOKEN_ENC_KEY the wrong length (e.g. a truncated
// paste → 31 bytes) → refresh-token encryption throws and the install can't store its token.
// (The other historical trap — a CHANGE_ME B24_APPLICATION_TOKEN rejecting every install — went
// away with the variable itself, #757.)

import { resolveOpLogMode } from '../../app/utils/opLogPolicy'
import { destr } from 'destr'
import { isLocalMode } from '../../app/utils/localMode'
import { isPriorRequestTypInvalid } from './priorJwt'
import { Buffer } from 'node:buffer'
import { resolveTelegramConfig, telegramConfigAttempted } from './telegramAlert'
import { normalizeAuthorizeBase, normalizeBankApiBase, sameOrigin } from '../../app/utils/bankGatewayUrl'

const KEY_BYTES = 32

/** Whether two env-encoded keys decode to the same bytes (hex vs base64 spelling included). */
function sameKeyBytes(a: string, b: string): boolean {
  try {
    const decode = (v: string) => (/^[0-9a-fA-F]{64}$/.test(v) ? Buffer.from(v, 'hex') : Buffer.from(v, 'base64'))
    return decode(a).equals(decode(b))
  } catch {
    return false
  }
}

/** Injected probes for the few checks that need more than `env`. Keeps `checkBackendEnv` pure. */
export interface EnvProbes {
  /** Whether the path is a readable, non-empty FILE. Wired to node:fs by the startup plugin. */
  caBundleReadable?: (path: string) => boolean
}

export interface EnvReport {
  /** Misconfigurations that break token receipt/storage (loud console.error). */
  errors: string[]
  /** Non-fatal gaps — event receipt works, but some later feature won't (warn). */
  warnings: string[]
}

/** Decode the enc key the same way secretCrypto.loadEncKey does (hex64 or base64). */
function encKeyBytes(raw: string): number {
  const buf = /^[0-9a-fA-F]{64}$/.test(raw) ? Buffer.from(raw, 'hex') : Buffer.from(raw, 'base64')
  return buf.length
}

/**
 * Validate the backend's environment. Returns errors + warnings; never throws
 * (so it's safe to call at boot without crash-looping the container).
 */
export function checkBackendEnv(env: NodeJS.ProcessEnv = process.env, probes: EnvProbes = {}): EnvReport {
  const errors: string[] = []
  const warnings: string[] = []

  // --- Token encryption key: required, must decode to exactly 32 bytes. ---
  const key = (env.B24_TOKEN_ENC_KEY ?? '').trim()
  if (!key) {
    errors.push('B24_TOKEN_ENC_KEY не задан — refresh-токены не зашифровать, установка не сохранит токен. Сгенерируйте: openssl rand -hex 32')
  } else {
    const n = encKeyBytes(key)
    if (n !== KEY_BYTES) {
      errors.push(`B24_TOKEN_ENC_KEY должен декодироваться в ${KEY_BYTES} байта (сейчас ${n}). Нужно 64 hex-символа или base64 32 байт: openssl rand -hex 32`)
    }
  }

  // --- Previous encryption key (rotation). When set it must be valid AND different: a malformed
  // one silently kills the second decryption attempt (the runtime skips it with a warning, so this
  // log line is the only loud signal), and an identical one usually means the rotation was started
  // but the new key was never put in. Compared BYTE-WISE, not as strings: the same key written as
  // hex in one variable and base64 in the other is still the same key.
  const oldKey = (env.B24_TOKEN_ENC_KEY_OLD ?? '').trim()
  if (oldKey) {
    const n = encKeyBytes(oldKey)
    if (n !== KEY_BYTES) {
      errors.push(`B24_TOKEN_ENC_KEY_OLD задан, но должен декодироваться в ${KEY_BYTES} байта (сейчас ${n}) — иначе токены, зашифрованные прежним ключом, не прочитаются`)
    } else if (sameKeyBytes(oldKey, key)) {
      warnings.push('B24_TOKEN_ENC_KEY_OLD совпадает с B24_TOKEN_ENC_KEY — ротация не начата, переменную можно убрать')
    }
  }

  // --- Postgres: the token store needs it. ---
  if (!(env.DATABASE_URL ?? '').trim()) {
    errors.push('DATABASE_URL не задан — хранилище токенов портала недоступно.')
  }

  // --- Operator session signing key (#242 P1): in production a set operator password
  //     with no SESSION_SECRET means the session zone is fail-closed (session.ts no
  //     longer derives the key from the password), so operators can't sign in. Error. ---
  const isProd = (env.NODE_ENV ?? '') === 'production'
  const hasOpPass = !!(env.PUBLIC_PAGE_BASIC_AUTH_PASS ?? '').trim()
  const hasSessionSecret = !!(env.SESSION_SECRET ?? '').trim()
  if (isProd && !hasOpPass) {
    errors.push('PUBLIC_PAGE_BASIC_AUTH_PASS не задан в проде — служебная зона оператора (/queues, /api/ops/*) ЗАКРЫТА (fail-closed): без пароля туда не пускают никого, включая владельца. Задайте пароль и SESSION_SECRET.')
  }
  if (isProd && hasOpPass && !hasSessionSecret) {
    errors.push('SESSION_SECRET не задан в проде при заданном пароле оператора — ключ подписи cookie больше НЕ выводится из пароля (защита от офлайн-брутфорса), поэтому вход в служебную зону не работает (fail-closed). Задайте независимый ключ: openssl rand -hex 32')
  }

  // --- OAuth app creds: needed for access-token refresh, app.option, and the install-time
  //     member_id binding (#162). Since #757 the binding is the only install authentication, so
  //     without the creds installs are REFUSED (503). Still a warning, not an error: the VM runbook
  //     brings the stack up before the local app exists (docs/DEPLOY_BITRIXVM.md), and at that
  //     stage empty creds are the expected state, not a fault. ---
  const hasClientId = !!(env.B24_CLIENT_ID ?? '').trim()
  const hasClientSecret = !!(env.B24_CLIENT_SECRET ?? '').trim()
  if (!hasClientId || !hasClientSecret) {
    warnings.push('B24_CLIENT_ID/B24_CLIENT_SECRET не заданы — установка приложения будет отклонена (503: её подлинность проверяется только через OAuth, #162/#757), не будут работать и refresh access-токена, и настройка app.option.')
  }

  // --- Redis: without it the queue is off and event persistence degrades to the
  //     synchronous fallback in the webhook (no async pipeline: no follow-up jobs,
  //     no cron fan-out). Not fatal (installs still persist), so: warning. ---
  if (!(env.REDIS_URL ?? '').trim()) {
    warnings.push('REDIS_URL не задан — очередь выключена; приём событий деградирует до синхронной записи в webhook (без асинхронного пайплайна — воркеры/крон не работают).')
  }

  // --- Диагностический флаг: раскрывает НАЗНАЧЕНИЕ ПЛАТЕЖА в логе операций. Включается на
  //     калибровку матриц и должен выключаться обратно — но откат ручной, а признака «флаг
  //     всё ещё включён» нигде нет: назначения просто продолжают писаться, и заметить это
  //     можно, лишь читая сам лог, то есть уже постфактум. Одна строка при старте делает
  //     забытый флаг видимым там, где оператор и так смотрит. ---
  if ((env.STATEMENT_DEBUG_LOG ?? '').trim() === '1') {
    warnings.push('STATEMENT_DEBUG_LOG=1 — НАЗНАЧЕНИЯ ПЛАТЕЖЕЙ и НОМЕРА СЧЕТОВ обеих сторон пишутся в лог (осознанное послабление docs/PRIVACY.md §Логи на время калибровки; логи ротируются по объёму, не по сроку — #617). Выключите обратно, когда матрицы настроены.')
  }
  // --- Тот же класс забытого флага, но у объёма (#498). `all` возвращает строку `[op]` на КАЖДУЮ
  //     операцию — ровно тот режим, при котором замер дал четыре часа истории логов вместо
  //     нескольких суток. Включают его на калибровочный прогон вместе с флагом выше и так же
  //     забывают выключить, а снаружи это выглядит просто «логи стали большими». ⚠ `off`
  //     предупреждается ОТДЕЛЬНО и по другой причине: он не шумит, а МОЛЧИТ — гасит строки
  //     неприземлившихся операций, то есть единственную диагностику ненастроенного портала, и
  //     тогда «в логе пусто» читается как «всё хорошо». ---
  // ⚠ Режим разбирает `resolveOpLogMode`, а НЕ своя копия `.trim().toLowerCase()` + список
  //     литералов. Копия здесь была, и ревью верно назвало её будущим расхождением: изменится
  //     набор режимов в политике — этот файл узнает об этом никогда, и предупреждения начнут
  //     описывать поведение, которого нет. Заодно исчезает целый класс разночтений («ALL» с
  //     пробелами, регистр, мусор) — они теперь разбираются ровно там же, где в рантайме. ---
  const opLogMode = resolveOpLogMode(env.STATEMENT_OP_LOG)
  if (opLogMode === 'all') {
    warnings.push('STATEMENT_OP_LOG=all — строка [op] пишется на КАЖДУЮ операцию (режим калибровки). При потоке платежей это сжимает историю логов до часов; верните notable, когда матрицы настроены.')
  }
  if (opLogMode === 'off') {
    warnings.push('STATEMENT_OP_LOG=off — построчный лог операций ВЫКЛЮЧЕН ПОЛНОСТЬЮ, включая неприземлившиеся платежи. Пустой лог перестаёт означать «всё хорошо»: диагностировать ненастроенный портал будет нечем.')
  }

  // --- Уровень логирования (#529). ⚠ Прецедент рядом: за строго МЕНЕЕ опасный STATEMENT_OP_LOG
  //     предупреждение уже есть, а `LOG_LEVEL=ERROR` уносит больше — `[fetch]`, итог `[crm-sync]`
  //     и всё, что рантбук велит читать. Молча это заметить нельзя: логи не пустые, в них просто
  //     нет ровно тех строк, по которым диагностируют. ---
  const logLevel = (env.LOG_LEVEL ?? '').trim().toUpperCase()
  if (logLevel === 'ERROR' || logLevel === 'CRITICAL' || logLevel === 'ALERT' || logLevel === 'EMERGENCY') {
    warnings.push(`LOG_LEVEL=${logLevel} — из логов исчезают [fetch], итог [crm-sync] и остальные информационные строки, по которым ведётся диагностика (docs/OPERATIONS.md). Диагностировать прогон будет нечем; верните INFO.`)
  }

  // --- Локальный режим форка (#39). Флаг фронтовый (build-time, запекается в статику), но бэк
  //     проверяет его СИММЕТРИЧНО: образы статики и Nitro собираются вместе, и рассинхрон
  //     («статика с промо, backend думает, что режим локальный») — ровно тот класс тихой ошибки,
  //     что и забытый флаг. ⚠ Задан, но НЕ распознан как включение — самый опасный случай: значение
  //     есть, оператор думает, что промо скрыты, а `isLocalMode` вернул false (fail-safe в сторону
  //     показа), и билд ушёл с нашим брендингом. При старом оверлее локальная сборка также закрывает импорт.
  //     ⚠ Значение — через `destr`, как его видит сборка фронта: иначе `"1"` в кавычках или `1.0`
  //     здесь давали бы предупреждение, а статика при этом была бы локальной. ---
  if (env.BANK_LICENSE_MODE === 'client' || isLocalMode(destr(env.NUXT_PUBLIC_LOCAL_MODE || ''))) {
    if (env.BANK_LICENSE_MODE !== 'client' || !env.BANK_LICENSE_KEY?.trim() || !env.BANK_LICENSE_PORTAL?.trim()
      || !env.BANK_LICENSE_EULA_VERSION?.trim() || !env.BANK_LICENSE_ACCEPTED_BY?.trim()) {
      warnings.push('license_required — проверьте оверлей BitrixVM и переменные BANK_LICENSE_*. Импорт закрыт.')
    }
  }

  const localModeRaw = (env.NUXT_PUBLIC_LOCAL_MODE ?? '').trim()
  if (localModeRaw && !isLocalMode(destr(localModeRaw))) {
    warnings.push(`NUXT_PUBLIC_LOCAL_MODE="${localModeRaw}" не распознан как включение — локальный режим НЕ активен, промо/брендинг-баннеры остаются. Чтобы включить, задайте 1/true/yes/on (иначе оставьте пустым).`)
  }

  if (isLocalMode(destr(localModeRaw)) && !(env.NUXT_PUBLIC_B24_APP_CODE ?? '').trim()) {
    warnings.push('NUXT_PUBLIC_B24_APP_CODE не задан для локального режима: ссылки на приложение не создаются. Задайте client_id локального приложения при сборке образа.')
  }

  // --- Bank online-fetch OAuth creds (stage 5): each bank needs ALL of
  //     <PREFIX>_CLIENT_ID/_CLIENT_SECRET/_TOKEN_URL to refresh its token (bankCredsFromEnv).
  //     A HALF-configured bank silently disables its online fetch (only a runtime warn),
  //     so surface a partial config at boot. Absent entirely = feature off, no warning. ---
  const priorMethodRaw = (env.PRIOR_OAUTH_AUTH_METHOD ?? '').trim()
  const priorUsesJwt = priorMethodRaw === 'private_key_jwt'
  for (const [prefix, bank] of [['ALFA_OAUTH', 'Альфа'], ['PRIOR_OAUTH', 'Приор']] as const) {
    // Under private_key_jwt the client secret never travels (the signed assertion authenticates
    // us) and the bank may not issue one — so it is not part of the required set there (#444).
    const parts = prefix === 'PRIOR_OAUTH' && priorUsesJwt
      ? [`${prefix}_CLIENT_ID`, `${prefix}_TOKEN_URL`]
      : [`${prefix}_CLIENT_ID`, `${prefix}_CLIENT_SECRET`, `${prefix}_TOKEN_URL`]
    const set = parts.filter(k => !!(env[k] ?? '').trim())
    if (set.length > 0 && set.length < parts.length) {
      const missing = parts.filter(k => !(env[k] ?? '').trim())
      // ⚠ НЕ «опрос отключён»: `bankCredsFromEnv` вернёт null, но `ensureBankToken` тогда отдаёт
      // сохранённый токен как есть (с warn), и опрос идёт, пока access-токен жив. Говорить
      // «отключён» — значит противоречить соседнему предупреждению про TOKEN_URL и заставлять
      // оператора гадать, какое из двух верно; обновить токен действительно нельзя.
      warnings.push(`Банк ${bank}: заданы не все OAuth-креды (нет ${missing.join('/')}) — ОБНОВИТЬ токен ${bank} нечем, опрос встанет, как только истечёт текущий (нужны все: ${parts.join(', ')}).`)
    }
  }

  // --- Prior client-auth method (#444). Two states are dangerous enough to name at boot, because
  //     both surface only as opaque 401s from the bank, far from the cause:
  //     1) a TYPO in the method — silently coerced to the sandbox-only Basic;
  //     2) private_key_jwt selected but its key material incomplete — the refresh job then throws
  //        per account, and connect answers 502, with nothing at startup hinting why. ---
  if (priorMethodRaw && priorMethodRaw !== 'client_secret_basic' && !priorUsesJwt) {
    warnings.push(`PRIOR_OAUTH_AUTH_METHOD="${priorMethodRaw}" не распознан — используется client_secret_basic (только для тестовой среды банка). Допустимые значения: client_secret_basic, private_key_jwt.`)
  }
  if (priorUsesJwt) {
    const jwtParts = ['PRIOR_OAUTH_PRIVATE_KEY', 'PRIOR_OAUTH_KID', 'PRIOR_OAUTH_AUDIENCE']
    const missing = jwtParts.filter(k => !(env[k] ?? '').trim())
    if (missing.length > 0) {
      warnings.push(`PRIOR_OAUTH_AUTH_METHOD=private_key_jwt, но нет ${missing.join('/')} — подпись client_assertion невозможна: подключение Приора вернёт 502, обновление токена будет падать по каждому счёту.`)
    }
  }
  // #449. The value was rejected and replaced by the default — the connect still WORKS, but the
  // hardening the operator believes they switched on is absent. Silence here is precisely the case
  // where a defence counts as enabled while being off, so we say it at boot.
  if (isPriorRequestTypInvalid(env)) {
    warnings.push(`PRIOR_OAUTH_REQUEST_TYP="${(env.PRIOR_OAUTH_REQUEST_TYP ?? '').trim()}" не похож на media-type — значение ПРОИГНОРИРОВАНО, authorize-JWT подписывается прежним typ="JWT". Развода с client_assertion (#449) НЕТ. Ожидается токен вида oauth-authz-req+jwt.`)
  }

  // --- Crypto-gateway addressing (#455). `PRIOR_OAUTH_API_BASE` and `PRIOR_OAUTH_TOKEN_URL` are
  //     INDEPENDENT variables and nothing ties them together: move one onto the gateway, forget the
  //     other, and token refresh keeps quietly talking to the old host — the import then stops with
  //     what looks like an ordinary refresh failure. Same for a base that points at an internal
  //     gateway with no public authorize origin: the connect flow dies with NO server-side error. ---
  const priorApiBase = (env.PRIOR_OAUTH_API_BASE ?? '').trim()
  const priorTokenUrl = (env.PRIOR_OAUTH_TOKEN_URL ?? '').trim()
  // ⚠ DIFFERENT addresses here are NOT an error by themselves: the bank splits its APIs, and the
  // BY-crypto `:9345` requirement is scoped to the authorization server (`Open-banking-authorize`),
  // not to the resource `Open-banking`. So «token through the gateway, resources on the public
  // host» is a legitimate production shape, and warning about it would train the operator to scroll
  // past warnings. What IS dangerous is a HALF-DONE migration: one variable moved inside the
  // network, the other left outside by oversight — the split then follows nobody's intent.
  // «Internal» is recognised the same way as below: usable as a backend origin, unusable as a
  // public one.
  const isInternal = (v: string) => !!normalizeBankApiBase(v) && !normalizeAuthorizeBase(v)
  for (const [name, value] of Object.entries({ PRIOR_OAUTH_API_BASE: priorApiBase, PRIOR_OAUTH_TOKEN_URL: priorTokenUrl })) {
    if (isInternal(value) && new URL(value).protocol === 'https:') {
      warnings.push(`${name}: внутренний HTTPS. Штатный крипто-шлюз Приора слушает http://. Проверьте схему, если не используете собственный TLS-прокси.`)
    }
  }
  if (priorApiBase && priorTokenUrl && !sameOrigin(priorApiBase, priorTokenUrl)
    && isInternal(priorApiBase) !== isInternal(priorTokenUrl)) {
    warnings.push('PRIOR_OAUTH_API_BASE и PRIOR_OAUTH_TOKEN_URL: одна переменная указывает внутрь сети (крипто-шлюз), вторая — наружу. Похоже на незавершённый перевод Приора на шлюз: проверьте, что через шлюз идёт именно то, что должно, а остальное осталось на публичном хосте осознанно.')
  }
  // The nastiest shape of the same split: API_BASE set, TOKEN_URL absent. Connect and the code
  // exchange build their URL from API_BASE and never look at TOKEN_URL, so the whole setup passes —
  // the admin connects the account, the first statements arrive, everything is green. Only the
  // REFRESH reads TOKEN_URL, so the failure lands an hour later, on token expiry, as a generic
  // «cannot refresh» with no link back to the missing variable. Warn at boot, where it is cheap.
  if (priorApiBase && !priorTokenUrl) {
    warnings.push('PRIOR_OAUTH_API_BASE задан, а PRIOR_OAUTH_TOKEN_URL — нет. Подключение и первая выписка пройдут (они строят адрес из API_BASE), но ОБНОВЛЕНИЕ токена читает только TOKEN_URL — опрос Приора встанет через час, когда истечёт первый токен.')
  }
  const priorApiBaseOk = !!normalizeBankApiBase(priorApiBase)
  if (priorApiBase && !priorApiBaseOk) {
    warnings.push('PRIOR_OAUTH_API_BASE непригоден: нужен https:// либо http:// на ВНУТРЕННИЙ адрес (localhost / имя docker-сервиса / приватная сеть) — так работает крипто-шлюз. http:// на публичный хост отправил бы токен открытым текстом.')
  }
  const priorAuthorizeBase = (env.PRIOR_OAUTH_AUTHORIZE_BASE ?? '').trim()
  if (priorAuthorizeBase && !normalizeAuthorizeBase(priorAuthorizeBase)) {
    warnings.push('PRIOR_OAUTH_AUTHORIZE_BASE непригоден: это публичный адрес банка, который открывает БРАУЗЕР администратора — нужен https:// и не внутренний хост.')
  }
  // Gated on a VALID api base: a broken one already got its own (accurate) warning above, and
  // saying «указывает на внутренний адрес» about `http://api.priorbank.by` or about garbage would
  // send the operator looking for a gateway that isn't there. Once the base IS valid, the only way
  // it can fail as an authorize origin is that it points inside our network — so the wording holds.
  if (!priorAuthorizeBase && priorApiBaseOk && !normalizeAuthorizeBase(priorApiBase)) {
    warnings.push('PRIOR_OAUTH_API_BASE указывает на внутренний адрес, а PRIOR_OAUTH_AUTHORIZE_BASE не задан — подключение Приора отключено: страницу авторизации браузеру открыть будет негде.')
  }

  // --- Telegram alert channel (#426). Not configured = OFF, and that is a normal deployment,
  //     so silence. But a channel that was ATTEMPTED and does not parse is the dangerous state:
  //     the operator believes they are being watched while every alert is dropped — precisely the
  //     failure this channel exists to prevent. Hence: warn only when they clearly meant to. ---
  if (telegramConfigAttempted(env) && !resolveTelegramConfig(env)) {
    const bad = [
      (env.TELEGRAM_ALERT_BOT_TOKEN ?? '').trim() ? null : 'TELEGRAM_ALERT_BOT_TOKEN пуст',
      (env.TELEGRAM_ALERT_CHAT_ID ?? '').trim() ? null : 'TELEGRAM_ALERT_CHAT_ID пуст'
    ].filter(Boolean)
    warnings.push(`Телеграм-канал оповещений задан частично или неверно (${bad.length ? bad.join('; ') : 'значения не проходят проверку формата'}) — канал ВЫКЛЮЧЕН, аварии очередей уйдут только в лог и на /queues. Токен бота: «<цифры>:<строка>», chat id: число (у группы отрицательное) или @имя_канала.`)
  }

  // --- Extra CA bundle. Node carries its OWN root list and it is NOT the host's: Alfa-Bank's
  //     PRODUCTION endpoint chains to `AAA Certificate Services`, a root Node's bundled list does
  //     not have. Measured 2026-08-14 — `curl` and `openssl` on the very same machine succeeded
  //     while every call from the container died with SELF_SIGNED_CERT_IN_CHAIN. The deployment
  //     answers that by mounting the host trust store and pointing NODE_EXTRA_CA_CERTS at it.
  //
  //     SET-BUT-UNREADABLE is the state worth shouting about, and it is the likely one: a bind
  //     mount whose host path does not exist gets silently created as a DIRECTORY, and Node then
  //     falls back to its built-ins WITHOUT failing. The symptom surfaces much later and in the
  //     wrong place — one specific bank «просто не отвечает» — long after anyone remembers
  //     touching a volume. Unset is NOT warned about: most deployments never need it.
  const caBundle = (env.NODE_EXTRA_CA_CERTS ?? '').trim()
  if (caBundle && probes.caBundleReadable && !probes.caBundleReadable(caBundle)) {
    warnings.push(`NODE_EXTRA_CA_CERTS=${caBundle} — файл не читается или пуст. Node молча продолжит со ВСТРОЕННЫМИ корнями, и банк, чья цепочка требует хостовой корень, будет отвечать «fetch failed» (SELF_SIGNED_CERT_IN_CHAIN). Проверьте, что на хосте есть /etc/ssl/certs/ca-certificates.crt (пакет ca-certificates) или задайте HOST_CA_BUNDLE.`)
  }

  return { errors, warnings }
}
