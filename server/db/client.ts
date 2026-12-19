// Lazy Postgres client for the portal token store. A single pooled connection
// per process, created on first use from `DATABASE_URL`. `dbQuery` adapts pg's
// result to the `QueryFn` shape the token store expects (rows array). Server-only
// (never imported by client/SSG code), so `pg` stays out of the browser bundle.

import { Pool } from 'pg'
import type { QueryFn } from '../utils/tokenStore'
import { useServerLogger } from '../utils/serverLogger'

const log = useServerLogger('pg')

/** Schema for the backend tables. `CREATE TABLE IF NOT EXISTS` — safe to run on
 * every boot (see server/plugins/migrate.ts). `application_token` defaults to ''
 * so the write-once `COALESCE(NULLIF(...))` upsert works on a fresh row.
 *
 * Activity dedup is NOT a table anymore (#259): crm-sync writes a CONFIGURABLE activity
 * carrying an ORIGINATOR_ID/ORIGIN_ID marker and searches that marker before writing, so
 * Bitrix24 itself is the dedup record (no {dedupKey → activityId} map to keep).
 *
 * `allocation_fact` was the persistent «платёж → сущность» allocation record (#109) —
 * RETIRED (§9.3 #6): idempotency/audit/сторно now live entirely on the distributions
 * smart-process (marker + `status` on the dist-СП row). The table is dropped on boot
 * (`DROP TABLE IF EXISTS` below) so a previously-provisioned DB is cleaned up.
 *
 * `bank_tokens` holds a portal's connected BANK OAuth tokens (Alfa/Prior online fetch,
 * stage 5): many per portal, keyed `(member_id, provider, account_key)`, refresh
 * encrypted at rest — see server/utils/bankTokenStore.ts. Purged on ONAPPUNINSTALL. */
export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS portal_tokens (
  member_id          TEXT PRIMARY KEY,
  domain             TEXT NOT NULL,
  access_token       TEXT NOT NULL,
  refresh_token_enc  TEXT NOT NULL,
  expires_at         BIGINT NOT NULL,
  application_token  TEXT NOT NULL DEFAULT '',
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE portal_tokens ADD COLUMN IF NOT EXISTS bank_license JSONB;
-- Только установки, существовавшие до выпуска формы, могут работать без ключа.
ALTER TABLE portal_tokens ADD COLUMN IF NOT EXISTS bank_legacy_import BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE portal_tokens ALTER COLUMN bank_legacy_import SET DEFAULT false;

CREATE TABLE IF NOT EXISTS bank_deletion_audit (
  audit_id BIGSERIAL PRIMARY KEY,
  claimed_at TIMESTAMPTZ,
  notified_at TIMESTAMPTZ,
  portal_hash TEXT NOT NULL,
  provider TEXT NOT NULL,
  connection_id BIGINT NOT NULL,
  reason TEXT NOT NULL,
  actor_hash TEXT,
  deleted_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS bank_deletion_time ON bank_deletion_audit (deleted_at DESC);

CREATE TABLE IF NOT EXISTS bank_support_inbox (
  ticket TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES portal_tokens(member_id) ON DELETE CASCADE,
  sender_role TEXT NOT NULL,
  idem TEXT NOT NULL,
  payload_enc TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (member_id, idem)
);
CREATE INDEX IF NOT EXISTS bank_support_created ON bank_support_inbox (created_at);

-- Ordering-guard tombstone (#77): deleted_ts = B24 event ts in SECONDS. Only needs to outlive a
-- late/retried install for the SAME uninstall (hours), so rows older than TOMBSTONE_TTL_DAYS (~30d,
-- a months-old tombstone can no longer be raced) are swept — see server/utils/tombstoneSweep.ts.
CREATE TABLE IF NOT EXISTS portal_tombstone (
  member_id   TEXT PRIMARY KEY,
  deleted_ts  BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS import_result (
  member_id          TEXT PRIMARY KEY,
  state              TEXT NOT NULL DEFAULT 'never',
  last_sync_at       TIMESTAMPTZ,
  operations         INTEGER NOT NULL DEFAULT 0,
  activities_created INTEGER NOT NULL DEFAULT 0,
  chat_notified      INTEGER NOT NULL DEFAULT 0,
  errors             JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS import_batch (
  member_id   TEXT NOT NULL,
  batch_id    TEXT NOT NULL,
  -- Кто загрузил. Ключ загрузки — sha256 ФАЙЛА, то есть не секрет: тот же файл даёт тот же ключ
  -- у любого сотрудника портала. Без владельца коллега, имеющий такую же выписку, читал бы имя
  -- файла и счётчики чужой загрузки (и перетирал бы подпись в её карточке).
  user_id     TEXT NOT NULL DEFAULT '',
  state       TEXT NOT NULL DEFAULT 'queued',
  file_name   TEXT NOT NULL DEFAULT '',
  operations  INTEGER NOT NULL DEFAULT 0,
  created     INTEGER NOT NULL DEFAULT 0,
  notified    INTEGER NOT NULL DEFAULT 0,
  unmatched   INTEGER NOT NULL DEFAULT 0,
  error       TEXT NOT NULL DEFAULT '',
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (member_id, batch_id)
);

CREATE TABLE IF NOT EXISTS metrics_counter (
  member_id    TEXT NOT NULL,
  name         TEXT NOT NULL,
  value        BIGINT NOT NULL DEFAULT 0,
  PRIMARY KEY (member_id, name)
);

CREATE TABLE IF NOT EXISTS bank_tokens (
  member_id          TEXT NOT NULL,
  provider           TEXT NOT NULL,
  account_key        TEXT NOT NULL,
  access_token       TEXT NOT NULL DEFAULT '',
  refresh_token_enc  TEXT NOT NULL DEFAULT '',
  expires_at         BIGINT NOT NULL DEFAULT 0,
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (member_id, provider, account_key)
);

CREATE TABLE IF NOT EXISTS portal_app_rating (
  member_id   TEXT PRIMARY KEY,
  prompted_at TIMESTAMPTZ,
  opened_at   TIMESTAMPTZ,
  reviewed    BOOLEAN NOT NULL DEFAULT false,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Consent expiry for banks that grant one (Prior, #503). ADDED SEPARATELY on purpose: the table
-- above is CREATE TABLE IF NOT EXISTS, so on an existing installation it is a no-op and a new
-- column written inside it would never appear. ADD COLUMN IF NOT EXISTS is idempotent, so this
-- stays safe on every boot — the same posture as the rest of this script.
-- (⚠ No backticks anywhere in this string: it is a JS template literal, and one would end it.)
--
-- ⚠ 0 means «unknown», NOT «expired»: Alfa grants no consent at all, and Prior connections made
-- before this change have no stored date. Reading 0 as expiry would declare every one of them dead
-- and send people into their internet bank for something that works.
ALTER TABLE bank_tokens ADD COLUMN IF NOT EXISTS consent_expires_at BIGINT NOT NULL DEFAULT 0;

-- КЛЮЧ API клиента для Password Grant (#488), зашифрован тем же ключом, что и refresh.
-- Пусто -- подключение живёт на прежнем OAuth-гранте либо это не Альфа.
--
-- ⚠ Ключ у КАЖДОГО КЛИЕНТА СВОЙ: его генерирует владелец счёта в своём кабинете Альфа Бизнес
-- Онлайн под наш client_id и им же может заблокировать или отозвать. Поэтому место ключа -- строка
-- подключения, а не переменная окружения: один ключ на весь флот открывал бы счета одного клиента
-- всем остальным.
--
-- ⚠ Он ОПАСНЕЕ refresh-токена, хотя лежит рядом: refresh ротируется при каждом обмене, то есть
-- утёкший стареет сам, а ключ БЕССРОЧНЫЙ и годен, пока клиент его не отзовёт.
--
-- ⚠ Заводится потому, что Code Grant у Альфы измеренно непригоден без человека: цепочка refresh
-- живёт ровно 10 часов от авторизации, и не продлевается ни своевременным обновлением, ни
-- обращениями к API (замерено дважды, граница совпала до минуты). С постоянным ключом мёртвая
-- цепочка переиздаётся сама.
ALTER TABLE bank_tokens ADD COLUMN IF NOT EXISTS api_key_enc TEXT NOT NULL DEFAULT '';

-- Неизменяемый адрес строки подключения (#517). Первичный ключ таблицы — (member_id, provider,
-- account_key), но сам account_key МЕНЯЕТСЯ: выбор счёта переименовывает временный ~pending:-ключ
-- в настоящий номер. Значит браузер, отрисовавший список минуту назад, держит адрес, которого уже
-- нет, и его «Отключить» тихо не находит строку — отвечая ровно тем же 200 {removed:false}, что и
-- честная идемпотентность двойного клика. Различить их по ключу невозможно в принципе.
--
-- (⚠ Обратных кавычек здесь нет НИ ОДНОЙ: это JS-шаблонная строка, и любая из них её оборвёт.
-- Ровно на этом уже спотыкались дважды, и SQL при этом ломается не в базе, а в парсере TS.)
--
-- ⚠ id НЕ становится первичным ключом и не заменяет тройку как идентичность: она используется
-- примерно в двадцати файлах, и переезд на суррогат — отдельная работа. Здесь id решает ровно одну
-- задачу: дать удалению адрес, который не может протухнуть.
--
-- BIGSERIAL на существующей таблице заполняет значения сразу; уникальность держит индекс ниже.
ALTER TABLE bank_tokens ADD COLUMN IF NOT EXISTS id BIGSERIAL;

-- Отметка ПОСЛЕДНЕГО ОБРАЩЕНИЯ К БАНКУ, отдельно от сводки прогона (#592).
-- ⚠ Отдельные колонки, а не запись в last_sync_at/operations: у портала один ряд на все счета,
-- и забор, не принёсший операций, затирал бы содержательный результат соседнего счёта — «0 операций»
-- о прогоне, который записал в CRM десятки дел. Здесь же хранится только «когда мы в последний раз
-- спросили банк и сколько он отдал», и на сводку прогона это не влияет.
ALTER TABLE import_result ADD COLUMN IF NOT EXISTS last_fetch_at TIMESTAMPTZ;
ALTER TABLE import_result ADD COLUMN IF NOT EXISTS last_fetch_ops INTEGER NOT NULL DEFAULT 0;
  -- Последний прогон упёрся в неверную карту распознавания (#595). Раньше это уходило РАЗОВЫМ
  -- сообщением в чат и нигде не оседало — открыв настройки назавтра, админ видел зелёный экран
  -- готовности при по-прежнему сломанной карте. Persistent-признак: метка времени наблюдения +
  -- структурированная причина (форма what|param|detail из intentResolver). Ноль/NULL = чисто.
  -- ⚠ Состояние НАБЛЮДЕНИЯ, а не настройка: живёт у нас, а не в app.option; чистый прогон его
  -- сбрасывает (portal починил карту → строка снова зелёная), поэтому пишется на КАЖДОМ прогоне.
ALTER TABLE import_result ADD COLUMN IF NOT EXISTS all_unmatched BOOLEAN;
ALTER TABLE import_result ADD COLUMN IF NOT EXISTS recog_misconfig_at BIGINT NOT NULL DEFAULT 0;
ALTER TABLE import_result ADD COLUMN IF NOT EXISTS recog_misconfig_reason TEXT;
  -- Когда мы последний раз ПЫТАЛИСЬ обновить токен, независимо от исхода (#489).
  -- ⚠ Это не то же, что updated_at: тот означает «когда мы последний раз ДЕРЖАЛИ свежую пару» и
  -- штампуется только успехом. Без отдельной метки неудачная попытка неотличима от отсутствия
  -- попытки, и подключение, которое мы объявили мёртвым по своим часам, пришлось бы либо не
  -- пробовать никогда (так и было — оно умирало окончательно), либо долбить каждый тик.
  ALTER TABLE bank_tokens ADD COLUMN IF NOT EXISTS last_attempt_at BIGINT NOT NULL DEFAULT 0;
-- Пауза АВТООПРОСА на подключении (#576). Выбор был бинарным: либо опрос идёт, либо счёт надо
-- отключать — а отключение это потеря OAuth-гранта и повторный вход ВЛАДЕЛЬЦА СЧЁТА в интернет-банк.
--
-- ⚠ Пауза висит на СТРОКЕ ПОДКЛЮЧЕНИЯ, а не в настройках портала (app.option), и это не мелочь:
-- планировщик опроса уже читает эти строки на каждом тике, поэтому фильтр по ним стоит НОЛЬ
-- дополнительного ввода-вывода. Настройка в app.option означала бы REST-вызов в портал на каждый
-- портал на каждом тике — и отказ этого вызова пришлось бы как-то трактовать: «читать не смогли,
-- опрашивать или нет?». Оба ответа плохие.
--
-- ⚠ Гранулярность — СЧЁТ, а не портал, потому что «пауза портала» = пауза каждого его счёта, а
-- обратное неверно: у клиента может быть один шумный счёт и один нужный.
--
-- ⚠ Продления токена пауза НЕ касается (#489): keep-alive читает строки своей выборкой
-- (listAllBankAccountInfo) и фильтр опроса (accountsForPolling) не проходит вовсе. Иначе
-- поставленное на паузу подключение умерло бы за ночь — ровно та беда, от которой пауза спасает.
ALTER TABLE bank_tokens ADD COLUMN IF NOT EXISTS poll_paused BOOLEAN NOT NULL DEFAULT false;

-- ОТКАЗ БАНКА в продлении — ЕГО ответ, а не наша оценка по часам (#713).
--
-- ⚠ Заведена потому, что без неё мёртвое подключение Приора выглядело ЗДОРОВЫМ. Срок жизни его
-- refresh у нас не измерен (BANK_REFRESH_TTL_MEASURED['prior-by'] = false), и по доброму умыслу
-- «не хоронить по догадке» connectionHealth отдавал такому подключению 'due' — «пора обновить» —
-- ЛЮБОГО возраста. А 'due' не входит в NEEDS_HUMAN_HEALTH, поэтому молчали ВСЕ три поверхности
-- разом: тревога оператору, консоль /queues и экран готовности портала. Замер 2026-09-15: девять
-- отказов банка за 12 часов при выводе «unhealthy: 0».
--
-- ⚠ Метка НЕ выводится из last_attempt_at > updated_at, хотя соблазн велик: попытка отмечается ДО
-- похода в банк, поэтому такой разрыв даёт и наш собственный обрыв связи, и упавший банк, и
-- крах процесса между отметкой и успехом. Сказать по нему «подключение истекло» значит отправить
-- ВЛАДЕЛЬЦА СЧЁТА в интернет-банк за тем, что не ломалось. Сюда пишет только ОПРЕДЕЛЁННЫЙ отказ
-- гранта (invalid_grant и родня) — то же по авторитету, что consent_expires_at: ответ банка.
--
-- ⚠ 0 — «банк не отвергал», а не «отверг в эпоху». Успешное обновление СБРАСЫВАЕТ метку тем же
-- оператором, которым пишет свежую пару (updateBankTokenSecrets): иначе самолечение Альфы ключом
-- API чинило бы подключение, а карточка продолжала бы звать человека переподключать.
ALTER TABLE bank_tokens ADD COLUMN IF NOT EXISTS refresh_rejected_at BIGINT NOT NULL DEFAULT 0;

-- ОДИН ГРАНТ БАНКА — НЕСКОЛЬКО СЧЕТОВ (#23-#25). Согласие банка выдаётся на НАБОР счетов клиента,
-- а строка у нас была одна на счёт, и каждая несла собственную копию refresh-токена. Скопировать
-- строку «чтобы добавить второй счёт» нельзя: банк РОТИРУЕТ refresh при каждом обновлении, поэтому
-- две строки с одним и тем же refresh убили бы друг друга — первая обновилась, вторая пошла со
-- сгоревшим и получила отказ. Симптом ночной и молчаливый, ровно как в #489.
--
-- Поэтому счета одного подключения делят grant_id: обновление берёт лок ПО ГРАНТУ и записывает
-- ротированную пару СРАЗУ ВО ВСЕ строки гранта, а keep-alive обновляет грант один раз, а не по
-- разу на счёт.
--
-- ⚠ Пустая строка — «грант не размечен» (строки, подключённые до этой правки). Это НЕ общий грант:
-- сравнивать их между собой по пустому значению значило бы объявить все старые подключения портала
-- одним грантом и разослать им чужие токены. Поэтому всякое сравнение по гранту требует «не пусто».
ALTER TABLE bank_tokens ADD COLUMN IF NOT EXISTS grant_id TEXT NOT NULL DEFAULT '';

-- Восстановление ранее добавленных счетов (#836). Только один непротиворечивый шифротекст
-- внутри конкретных портала, банка и непустого гранта. Неоднозначные гранты не меняем.
WITH grant_keys AS (
  SELECT member_id, provider, grant_id, MIN(api_key_enc) AS api_key_enc
    FROM bank_tokens
   WHERE grant_id <> '' AND api_key_enc <> ''
   GROUP BY member_id, provider, grant_id
  HAVING COUNT(DISTINCT api_key_enc) = 1
)
UPDATE bank_tokens AS target SET api_key_enc = grant_keys.api_key_enc
  FROM grant_keys
 WHERE target.member_id = grant_keys.member_id
   AND target.provider = grant_keys.provider
   AND target.grant_id = grant_keys.grant_id
   AND target.grant_id <> '' AND target.api_key_enc = '';

CREATE UNIQUE INDEX IF NOT EXISTS bank_tokens_id_key ON bank_tokens (id);

-- Когда грант портала ПЕРВЫЙ раз ответил «мёртв» (#574). Ноль — такого не было.
--
-- ⚠ Нужна отдельная колонка, а не вывод по updated_at: у портала с мёртвым грантом обновление
-- никогда не проходит, поэтому updated_at навсегда застывает на последней УДАЧНОЙ паре, и отличить
-- «отказали месяц назад» от «отказали вчера» по нему нельзя. Без этой отметки уборщик мог бы только
-- гадать по возрасту токена — то есть стирать по признаку, который есть и у живого простаивающего
-- клиента.
--
-- ⚠ Отсчёт от ПЕРВОГО отказа: если писать каждый раз, срок отодвигался бы каждым тиком и портал не
-- был бы стёрт никогда — уборщик выглядел бы рабочим и не работал. Любое удачное обновление
-- обнуляет отметку, иначе один транзиентный отказ приговаривал бы портал навсегда.
ALTER TABLE portal_tokens ADD COLUMN IF NOT EXISTS grant_revoked_at BIGINT NOT NULL DEFAULT 0;

-- Когда подписка портала на REST API Bitrix24 ПЕРВЫЙ раз ответила «истекла» (#614). Ноль — жива.
--
-- ⚠ Отдельная колонка, а не переиспользование grant_revoked_at: сигналы РАЗНЫЕ и следствия разные.
-- invalid_grant значит «приложение удалили» и ведёт к стиранию портала через месяц (#574);
-- Subscription has been ended значит «клиент не оплатил» — портал жив, приложение на месте, и
-- через четыре дня мы отключаем только БАНКОВСКИЕ подключения, ничего не стирая.
--
-- ⚠ Отсчёт от ПЕРВОГО отказа, снятие при первом успехе. Отдельного счётчика «сколько ошибок
-- подряд» не нужно: срок в четыре дня сам служит порогом, а блип снимется следующим удачным
-- вызовом задолго до отсечки.
ALTER TABLE portal_tokens ADD COLUMN IF NOT EXISTS subscription_ended_at BIGINT NOT NULL DEFAULT 0;

-- id служебного пользователя приложения в портале (событие ONAPPUSERREADY). Ноль — не знаем.
--
-- ⚠ Решение владельца 2026-09-29: элементы смарт-процессов — на служебного пользователя, а где его
-- нет, на установившего. Ноль и есть «нет»: локальному приложению событие не приходит никогда,
-- портал, установленный раньше этой правки, нам его не доставлял, а портал без такого события не
-- пришлёт его вовсе.
--
-- ⚠ Здесь, а не в app.option: колонку читает воркер на каждой записи элемента, а поход в портал за
-- настройкой стоил бы REST-вызова там, где хватает строки, которую мы и так держим. И пишет её не
-- админ формой, а сам портал событием, — к настройкам клиента она отношения не имеет.
--
-- ⚠ Храним ТОЛЬКО id. Долгоживущую авторизацию служебного пользователя событие тоже приносит, и её
-- мы не берём: нам нужен ответственный, а не ещё один вечный ключ к порталу клиента.
ALTER TABLE portal_tokens ADD COLUMN IF NOT EXISTS system_user_id BIGINT NOT NULL DEFAULT 0;

-- Аренда «одна операция на портал» БЕЗ удержания соединения (#538). Провижининг СП и пересчёт
-- распределения раньше держали advisory-лок, то есть соединение из пула, всё время своей
-- REST-цепочки — минуты, ни разу не обратившись к базе. Пул общий (10), и десяток одновременных
-- операций с РАЗНЫХ порталов выедал его целиком, роняя readiness-пробу и приём событий установки.
--
-- (⚠ Обратных кавычек здесь нет НИ ОДНОЙ: это JS-шаблонная строка, и любая из них её оборвёт.)
--
-- ⚠ Строк не больше, чем порталов на число таких операций: просроченная не копится, её
-- перезаписывает следующий же захват под тем же ключом. Свипа поэтому нет.
CREATE TABLE IF NOT EXISTS single_flight_lease (
  key         TEXT PRIMARY KEY,
  token       TEXT NOT NULL,
  expires_at  TIMESTAMPTZ NOT NULL
);

-- Retired table (§9.3 #6): allocation idempotency/audit moved to the distributions
-- smart-process (marker + status). Idempotent DROP cleans up a previously-provisioned DB.
DROP TABLE IF EXISTS allocation_fact;
`

let pool: Pool | undefined

/** The shared pg pool. Throws if `DATABASE_URL` is unset — the backend needs a DB. */
export function getPool(): Pool {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set')
  if (!pool) {
    // `max` gives headroom now that a token refresh holds a connection across the B24
    // OAuth POST (see server/utils/dbLock.ts). `connectionTimeoutMillis` makes callers
    // fail fast (retryable) instead of blocking forever if the pool is momentarily
    // drained by concurrent refreshes — so one slow portal can't silently stall all DB work.
    pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      max: 10,
      connectionTimeoutMillis: 10_000
    })
    // Without an `error` listener, an error on an idle client (e.g. the DB drops
    // the connection) crashes the whole Node process. Log and keep serving.
    pool.on('error', err => log.error(`idle client error: ${err.message}`))
  }
  return pool
}

/** `QueryFn` over the pool — returns the rows array. */
export const dbQuery: QueryFn = async (sql, params) => {
  const res = await getPool().query(sql, params as unknown[])
  return res.rows as Record<string, unknown>[]
}
