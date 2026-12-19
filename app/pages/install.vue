<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue'
import { useB24 } from '~/composables/useB24'
import {
  APP_SLIDER_PLACE_IMPORT, APP_URI_HANDLER_PATH, APP_URI_PLACE_PARAM,
  B24_ALL_BOUND_EVENTS, B24_CHAT_BOT, B24_EVENT_HANDLER_PATH, B24_PAYMENT_TRIGGER
} from '~/config/b24'
import { B24_EVENT_SYSTEM_USER } from '~/utils/b24Events'
import { buildAppUriLink } from '~/utils/appUriLink'
import { useAppCode } from '~/composables/useAppCode'
import { buildPlacementBindCall, isPlacementAlreadyBound } from '~/utils/b24PlacementRegister'
import { buildEventBindCalls, isBindableHandlerUrl, type EventBinding } from '~/utils/b24EventBind'
import { buildTriggerRegisterCall } from '~/utils/b24TriggerRegister'
import { installExtras } from '~/utils/installGuide'
import { installCall } from '~/utils/noteGuide'
import { buildBotRegisterCall, extractBotId } from '~/utils/b24BotRegister'
import { installVerdict, type BackendState } from '~/utils/installVerdict'
import { checkBackendKnowsPortal } from '~/composables/useBackendInstallCheck'
import { useProvisionDistribution } from '~/composables/useProvisionDistribution'
import { LANDING_TITLE, pageTitle } from '~/utils/landing'
import { useLogger } from '~/utils/logger'

const log = useLogger('install')

definePageMeta({ layout: 'portal' })

const b24Instance = useB24()
const isUseB24 = computed<boolean>(() => b24Instance.isInit())
const requiredScopes = b24Instance.getRequiredRights()

// Public URL the app is served from. In prod it comes from NUXT_PUBLIC_SITE_URL
// (build-arg); in dev it isn't known ahead of time, so derive it from the install
// URL by stripping the trailing `/install`. The backend events endpoint is same
// origin (`/api/*` proxied to backend), so the handler URL is appUrl + the path.
const stripTrailing = (u: string) => u.replace(/\/+$/, '')
const config = useRuntimeConfig()
const configuredSiteUrl = stripTrailing((config.public.siteUrl as string) || '')
const isDev = import.meta.env.DEV
const appUrl = isDev && typeof window !== 'undefined'
  ? stripTrailing(`${window.location.origin}${window.location.pathname.replace(/\/install\/?$/, '')}`)
  : configuredSiteUrl
const eventHandlerUrl = computed(() => `${appUrl}${B24_EVENT_HANDLER_PATH}`)
// Обработчик ССЫЛКИ на экраны приложения (`REST_APP_URI`, #19) — второй, параллельный вход, не
// имеющий отношения ни к событиям выше, ни к кнопкам внутри приложения. Разбор — docs/APP_LINKS.md.
const appUriHandlerUrl = computed(() => `${appUrl}${APP_URI_HANDLER_PATH}`)

// Служебная страница: пререндерится в статику и отдаётся публично, но в выдаче ей делать нечего —
// без `noindex` она уходила в индекс с мета-данными ЛЕНДИНГА (#425). Закрываем именно мета-тегом, а
// не `Disallow` в robots.txt: краулер, послушавший `Disallow`, страницу не скачает, не увидит
// `noindex` и вполне может показать голый URL по внешней ссылке.
useHead({
  title: pageTitle('Установка'),
  meta: [{ name: 'robots', content: 'noindex, nofollow' }]
})

const progressColor = ref<'air-primary' | 'air-primary-success' | 'air-primary-warning' | 'air-primary-alert'>('air-primary')
const progressValue = ref<null | number>(null)
// Non-empty while the last install attempt failed — drives the retry UI.
const installError = ref('')
// True while an install attempt is in flight — guards the Retry button.
const isRunning = ref(false)
const caption = ref('Инициализация…')
/** Установка дошла до installFinish — только тогда вердикт вообще имеет смысл. */
const finished = ref(false)
/** Видит ли backend наш портал (#413). До проверки — 'unknown': молчим, а не пугаем. */
const backendState = ref<BackendState>('unknown')
/** Идёт проверка серверной части. Пока идёт — вердикт НЕ показываем: иначе на секунды загорелось
 *  бы зелёное «Приложение установлено», которое потом схлопнулось бы в жёлтое. Для экрана, чья
 *  задача — доверие к вердикту, такой кадр хуже паузы. */
const checkingBackend = ref(false)
// Best-effort automation-trigger registration outcome (#79): '' = not attempted,
// 'ok' = registered, otherwise a short error string for the diagnostics panel.
const triggerRegistered = ref('')
// Best-effort chat-bot registration outcome (#496), same shape as the trigger above.
const botRegistered = ref('')
const localMode = useLocalMode()
const guideStatus = ref('')
/** Подписка на событие о служебном пользователе (`ONAPPUSERREADY`): '' — не пытались, 'ok',
 *  'уже подписано' или текст ошибки. ⚠ Это подписка, а не сам служебный пользователь: событие
 *  придёт после `installFinish`, и дошло ли оно, видно в логе backend, а не здесь. */
const systemUserEvent = ref('')
/** Регистрация точки `REST_APP_URI` (#19): '' — не пытались, 'ok', 'уже зарегистрирован' или текст
 *  ошибки. ⚠ «Уже зарегистрирован» — ШТАТНЫЙ исход переустановки, а не отказ: у точки одна
 *  регистрация, и повтор `placement.bind` всегда отвечает `ERROR_PLACEMENT_MAX_COUNT`. */
const placementBound = ref('')
/** Готовая ссылка «открыть ручную загрузку», собранная из кода приложения, который назвал САМ
 *  портал (`app.info` → `CODE`). ⚠ Зашить её нельзя: у тиражного приложения это символьный код из
 *  кабинета разработчика, у локального — `client_id`, и он свой на каждой установке. */
const appImportLink = ref('')
/**
 * Смарт-процессы приложения: '' — не пытались, 'ok' — на месте, иначе текст ошибки.
 *
 * ⚠ Заводится потому, что до сих пор их СОЗДАВАЛ ЧЕЛОВЕК — кнопкой в настройках, за флагом. А
 * смарт-процесс «Платежи» это не дополнительная возможность, а РЕЕСТР, в который пишется каждая
 * операция (#575): портал без него импортирует в пустоту, и заметно это лишь тем, что смарт-процесс
 * пуст при живом импорте — ровно тот симптом, с которого #575 и начался. Установка обязана
 * оставлять портал рабочим, а не наполовину настроенным.
 */
const spProvisioned = ref('')
const provisionSp = useProvisionDistribution()

interface InitData {
  appInfo?: { ID?: number, CODE?: string, VERSION?: string }
  scope?: string[]
  eventList?: EventBinding[]
}
const initData = ref<InitData>({})

/** Домен портала из рукопожатия SDK (вне фрейма — пусто). Нужен ссылке `REST_APP_URI` (#19):
 *  она живёт ВНУТРИ Битрикс24 и открывается его слайдером, поэтому хост у неё портальный, а не наш. */
function portalDomain(): string {
  if (!isUseB24.value) return ''
  const auth = b24Instance.getOrThrow().auth.getAuthData()
  return auth === false ? '' : (auth.domain || '')
}

const diagnostics = computed(() => {
  const granted = initData.value.scope ?? []
  const missing = requiredScopes.filter(s => !granted.includes(s))
  let domain = ''
  let memberId = ''
  if (isUseB24.value) {
    const auth = b24Instance.getOrThrow().auth.getAuthData()
    if (auth !== false) {
      domain = auth.domain
      memberId = auth.member_id || ''
    }
  }
  return {
    mode: isUseB24.value ? 'B24 frame' : 'Standalone (mock)',
    domain,
    // Shown on the diagnostics panel so operators can identify the portal (support/logs).
    memberId,
    targetOrigin: isUseB24.value ? b24Instance.targetOrigin() : '—',
    // Backend events handler the install script binds — surfaced so a misconfigured
    // (empty / relative) URL is obvious on the diagnostics panel.
    eventHandler: isUseB24.value ? (eventHandlerUrl.value || '—') : '—',
    appInfo: initData.value.appInfo,
    granted,
    missing,
    events: initData.value.eventList ?? [],
    // Best-effort automation-trigger registration (#79): '' hides the row.
    trigger: triggerRegistered.value,
    smartProcess: spProvisioned.value,
    // Best-effort chat-bot registration (#496): '' hides the row.
    bot: botRegistered.value,
    // Подписка на событие о служебном пользователе — пустое значение прячет строку, как у соседних.
    systemUserEvent: systemUserEvent.value,
    // Ссылка на экраны приложения (#19). Обе строки прячутся пустым значением, как соседние.
    appUri: placementBound.value,
    appImportLink: appImportLink.value
  }
})

// Вердикт установки (#410): «установилось» и «работает» — разные вещи. Раньше недовыданные права
// рисовались бейджами внутри СВЁРНУТОЙ диагностики, то есть их никто не видел, и портал спокойно
// жил с молча выключенными функциями (так и вскрылся #408).
const verdict = computed(() => installVerdict({
  finished: finished.value,
  missingScopes: diagnostics.value.missing,
  trigger: triggerRegistered.value,
  bot: botRegistered.value,
  smartProcess: spProvisioned.value,
  cardLayout: provisionSp.cardConfigured.value,
  backend: backendState.value
}))
// Раскрытие «Диагностики». ОБЯЗАТЕЛЬНО обычный ref под v-model, а не computed под :model-value:
// с односторонним биндингом аккордеон становится управляемым, эмит слушать некому — и панель
// перестаёт открываться даже кликом. Идентификатор элемента — его `value` ('diag'), а не индекс.
const diagOpen = ref<string[]>([])
watch(() => verdict.value.issues.length, (n) => {
  if (n > 0) diagOpen.value = ['diag'] // есть о чём говорить — показываем сразу
}, { immediate: true })

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

async function waitForB24(timeoutMs = 10000): Promise<boolean> {
  await b24Instance.init()
  const start = Date.now()
  while (!isUseB24.value && (Date.now() - start) < timeoutMs) {
    await sleep(100)
  }
  return isUseB24.value
}

/** Binds the server-event handlers to the backend endpoint: the app lifecycle events
 *  (ONAPPINSTALL/ONAPPUNINSTALL — ONAPPINSTALL carries the application_token + OAuth creds) AND
 *  the CRM deletion events (§9.2 ledger reconcile) in one batch (`B24_ALL_BOUND_EVENTS`). Must run
 *  BEFORE installFinish so the current install's ONAPPINSTALL is delivered. Idempotent: re-installs
 *  skip already-correct bindings and re-point stale ones (so this also back-fills the deletion
 *  bindings on a re-install of an app that predates them). */
async function bindEvents(): Promise<void> {
  const $b24 = b24Instance.getOrThrow()

  // A relative/empty handler URL would register a dead binding B24 could never
  // reach. Refuse rather than ship a broken portal (needs NUXT_PUBLIC_SITE_URL).
  if (!isBindableHandlerUrl(eventHandlerUrl.value)) {
    throw new Error(`Обработчик событий не абсолютный (${eventHandlerUrl.value || 'пусто'}). Задайте NUXT_PUBLIC_SITE_URL при сборке.`)
  }

  const existing = initData.value.eventList ?? []
  const { unbind, bind } = buildEventBindCalls(existing, B24_ALL_BOUND_EVENTS, eventHandlerUrl.value)

  // Best-effort cleanup of stale bindings — a missing one is fine, don't halt.
  if (unbind.length) await $b24.actions.v2.batch.make({ calls: unbind, options: { isHaltOnError: false } })

  // Bind the missing events. This is the whole point of the handler, so a failure
  // is fatal (surfaced as a retryable error) — a half-bound app never learns the token.
  if (bind.length) {
    const res = await $b24.actions.v2.batch.make({ calls: bind })
    if (!res.isSuccess) throw new Error(`event.bind не удался: ${res.getErrorMessages().join('; ')}`)
  }
}

/** Код, которым портал отвечает на незнакомое событие (список ошибок `event.bind`). Различаем по
 *  коду, а не по тексту: описание приходит на языке портала. */
const EVENT_NOT_FOUND = 'ERROR_EVENT_NOT_FOUND'

/** Коды ошибок ответа портала: `getErrors()` отдаёт ошибки с полем `code`, а `getErrorMessages()` —
 *  только описания. Читаем структурно и с защитой: у ответа может не быть метода. */
function errorCodes(res: { getErrors?: () => Iterable<Error> }): string[] {
  try {
    return [...(res.getErrors?.() ?? [])].map(e => String((e as { code?: unknown }).code ?? ''))
  } catch {
    return []
  }
}

/**
 * Что написать в диагностике об отказе подписки. Это не ошибка установки, поэтому слова «ошибка»
 * нет (оно пугало бы на исправной установке), зато названо, к чему отказ ведёт.
 *
 * ⚠ «Недоступно на этом портале» — ТОЛЬКО на код незнакомого события. Любой другой отказ (сеть,
 * права, сбой портала) ничего не говорит о самом портале, и утверждать про него обратное значило бы
 * соврать в диагностике (находка ревью #783).
 */
function systemUserUnavailable(codes: string[], portalAnswer: string): string {
  return codes.includes(EVENT_NOT_FOUND)
    ? `недоступно на этом портале — элементы будут на установившем (ответ портала: ${portalAnswer})`
    : `подписаться не удалось — элементы будут на установившем, пока подписки нет (ответ портала: ${portalAnswer})`
}

/**
 * Подписка на событие о служебном пользователе приложения (`ONAPPUSERREADY`): на него ставятся
 * элементы смарт-процессов (решение владельца 2026-09-29), а узнать его id можно только из события.
 *
 * ⚠ BEST-EFFORT и ОТДЕЛЬНО от `bindEvents`: там отказ роняет установку (без `ONAPPINSTALL` сервер
 * портала не узнает), здесь отказ ожидаем — незнакомое порталу событие по документации `event.bind`
 * даёт `ERROR_EVENT_NOT_FOUND` (не замерено), и ронять из-за этого установку нельзя: элементы просто
 * останутся на установившем, как и договорено.
 *
 * ⚠ Подписываемся сами, хотя портал обещает обработчик автоматически: куда идёт автоматический, не
 * сказано, и если на адрес установки, то есть на эту самую страницу, событие было бы «доставлено» без
 * следа. Подробнее — `docs/B24_EVENTS.md`, «Служебный пользователь приложения».
 *
 * ⚠ ЧУЖОЙ обработчик этого события НЕ снимаем, в отличие от `bindEvents` (находка ревью #783): им
 * может оказаться тот самый автоматический, которого документация обещает переносить вместе с
 * конфигурацией приложения, а снятие ничего не даёт — лишняя доставка безвредна (задача с тем же id
 * не ставится второй раз, запись — UPDATE того же значения).
 */
async function bindSystemUserEvent(): Promise<void> {
  const { bind } = buildEventBindCalls(initData.value.eventList ?? [], [B24_EVENT_SYSTEM_USER], eventHandlerUrl.value)
  try {
    const $b24 = b24Instance.getOrThrow()
    const call = bind[0]
    if (!call) {
      systemUserEvent.value = 'уже подписано'
      return
    }
    const res = await $b24.actions.v2.call.make({ method: call.method, params: call.params })
    systemUserEvent.value = res.isSuccess ? 'ok' : systemUserUnavailable(errorCodes(res), res.getErrorMessages().join('; '))
  } catch (error: unknown) {
    log.warning('подписка на событие о служебном пользователе не удалась', { error: String(error) })
    const code = String((error as { code?: unknown } | null)?.code ?? '')
    systemUserEvent.value = systemUserUnavailable([code], error instanceof Error ? error.message : String(error))
  }
}

/** Registers the app's «деньги пришли» automation trigger (#79) so a portal admin
 *  can attach it to an automation rule; the worker later fires the same CODE. Runs
 *  in the install iframe (application context — required by the method) and is
 *  BEST-EFFORT: unlike event.bind (which delivers the token), the trigger is a
 *  convenience for the auto-distribute feature, so a failure (non-admin installer,
 *  non-commercial plan, `crm.automation.*` unavailable) must NOT block the install —
 *  it is logged + surfaced in diagnostics, never thrown. `crm.automation.trigger.add`
 *  is idempotent (re-adding the same CODE just updates NAME) and can't be batched. */
async function registerTrigger(): Promise<void> {
  const call = buildTriggerRegisterCall(B24_PAYMENT_TRIGGER.code, B24_PAYMENT_TRIGGER.name)
  if (!call) return // fail-safe: never send a malformed registration
  try {
    const $b24 = b24Instance.getOrThrow()
    const res = await $b24.actions.v2.call.make({ method: call.method, params: call.params })
    triggerRegistered.value = res.isSuccess
      ? 'ok'
      : `ошибка: ${res.getErrorMessages().join('; ')}`
  } catch (error: unknown) {
    // Swallowed on purpose — the core install (token delivery) already succeeded.
    log.warning('триггер автоматизации не зарегистрировался', { error: String(error) })
    triggerRegistered.value = `ошибка: ${error instanceof Error ? error.message : String(error)}`
  }
}

/**
 * Зарегистрировать точку `REST_APP_URI` и собрать готовую ссылку на ручную загрузку (#19).
 *
 * BEST-EFFORT, как триггер и бот: ссылка — ВТОРОЙ вход в экраны приложения, первый (кнопки внутри
 * приложения) работает независимо и от этой регистрации не зависит вовсе. Значит её отказ не имеет
 * права ронять установку, которая уже доставила токен.
 *
 * ⚠ `ERROR_PLACEMENT_MAX_COUNT` — НЕ ОШИБКА, а «уже зарегистрировано»: у точки ровно одна
 * регистрация, поэтому на каждой переустановке повтор отвечает именно так. Показывать это красным
 * значило бы красить исправный портал в жёлтое на каждом переустановлении.
 *
 * ⚠ Метод НЕЛЬЗЯ класть в батч (`ERROR_BATCH_METHOD_NOT_ALLOWED`) и он требует контекста
 * приложения — оба ограничения те же, что у триггера, поэтому вызов standalone и только отсюда,
 * из iframe установки.
 */
async function registerAppUriPlacement(): Promise<void> {
  const call = buildPlacementBindCall(appUriHandlerUrl.value, 'Импорт выписки: экраны приложения')
  if (!call) {
    // Тот же fail-safe, что у привязки событий: без абсолютного адреса регистрировать нечего —
    // портал принял бы относительный и открывал бы СВОЮ страницу вместо нашей.
    placementBound.value = 'ошибка: не задан публичный адрес приложения'
    return
  }
  try {
    const $b24 = b24Instance.getOrThrow()
    const res = await $b24.actions.v2.call.make({ method: call.method, params: call.params })
    placementBound.value = res.isSuccess
      ? 'ok'
      : isPlacementAlreadyBound(res.getErrorMessages().join('; '))
        ? 'уже зарегистрирован'
        : `ошибка: ${res.getErrorMessages().join('; ')}`
  } catch (error: unknown) {
    if (isPlacementAlreadyBound(error)) {
      placementBound.value = 'уже зарегистрирован'
    } else {
      log.warning('обработчик ссылки не зарегистрировался', { error: String(error) })
      placementBound.value = `ошибка: ${error instanceof Error ? error.message : String(error)}`
    }
  }
  // Код приложения берётся из КОНФИГУРАЦИИ СБОРКИ (`useAppCode` → `NUXT_PUBLIC_B24_APP_CODE`), а не
  // из `app.info` → `CODE`: у тиражного приложения это символьный код Маркета, у локального —
  // `client_id`, и равенство второго полю `CODE` документация не обещает, а мы не замеряли. Цена
  // ошибки тихая — ссылка открывает ПУСТОЙ СЛАЙДЕР. Домен даёт рукопожатие SDK, лишнего вызова в
  // портал ссылка не стоит.
  //
  // ⚠ Что назвал САМ портал, видно рядом: строка «App:» в этой же диагностике печатает
  // `app.info` → `CODE`. Расхождение с кодом в ссылке — признак, что на клоне забыли переменную.
  // Предупреждения по этому расхождению НЕТ намеренно: у локального приложения `CODE` может
  // законно отличаться от `client_id`, и тревога срабатывала бы на исправной установке.
  appImportLink.value = buildAppUriLink(
    portalDomain(),
    useAppCode() ?? '',
    { [APP_URI_PLACE_PARAM]: APP_SLIDER_PLACE_IMPORT }
  ) ?? ''
}

/** Register the app's chat bot (#496) so messages arrive from the APP rather than from whoever
 *  owns the OAuth token. Best-effort, exactly like the trigger: registration is idempotent by
 *  `code`, and a portal that cannot host a bot (paid-plan REST, bot limit, or an old grant without
 *  the `imbot` scope) keeps getting messages the previous way — the worker falls back on its own.
 *  A failure here must never block an install that has already delivered its tokens. */
async function registerChatBot(): Promise<string | null> {
  const call = buildBotRegisterCall(B24_CHAT_BOT)
  if (!call) return null // fail-safe: never send a malformed registration
  try {
    const $b24 = b24Instance.getOrThrow()
    const res = await $b24.actions.v2.call.make({ method: call.method, params: call.params })
    botRegistered.value = res.isSuccess
      ? 'ok'
      : `ошибка: ${res.getErrorMessages().join('; ')}`
    return res.isSuccess ? extractBotId({ result: res.getData()?.result }) : null
  } catch (error: unknown) {
    log.warning('чат-бот не зарегистрировался', { error: String(error) })
    botRegistered.value = `ошибка: ${error instanceof Error ? error.message : String(error)}`
    return null
  }
}

/**
 * Создаёт (или проверяет) смарт-процессы приложения сразу на установке.
 *
 * ⚠ BEST-EFFORT, как триггер и бот: установка уже удалась и токены доставлены, поэтому отказ здесь
 * не имеет права её валить. Но, в отличие от них, отсутствие смарт-процессов — не косметика: без
 * СП «Платежи» реестр не ведётся вовсе, поэтому исход попадает в ВЕРДИКТ, а не только в диагностику.
 *
 * ⚠ Идемпотентно по построению (`provisionDistributionSp` — find-or-create + самолечение полей),
 * поэтому повторная установка ничего не задваивает, а недостающие колонки, наоборот, довозит.
 */
async function provisionSmartProcesses(): Promise<void> {
  try {
    await provisionSp.provision()
    spProvisioned.value = provisionSp.error.value ? `ошибка: ${provisionSp.error.value}` : 'ok'
  } catch (error: unknown) {
    log.warning('смарт-процессы не настроились', { error: String(error) })
    spProvisioned.value = `ошибка: ${error instanceof Error ? error.message : String(error)}`
  }
}

/** Runs the install flow. Surfaces failures as a retryable error state instead
 *  of throwing (a thrown error would leave the page stuck with no way out).
 */
async function runInstall() {
  if (isRunning.value) return
  isRunning.value = true
  installError.value = ''
  progressColor.value = 'air-primary'
  progressValue.value = null
  try {
    const ready = await waitForB24()

    if (!ready) {
      // Вне портала установка невозможна в принципе. Раньше здесь крутился фальшивый прогресс и
      // редирект на лендинг; теперь объяснение показывает общий `InPortalGate` (#414) — одна
      // заглушка на все страницы приложения вместо трёх разных поведений. Просто выходим.
      // Прогресс переводим в определённое состояние: иначе полоса крутилась бы вечно (видно под
      // `?preview=1`, где тело страницы рендерится).
      caption.value = 'Вне портала Bitrix24 — установка недоступна'
      progressColor.value = 'air-primary-warning'
      progressValue.value = 100
      return
    }

    const $b24 = b24Instance.getOrThrow()
    caption.value = 'Запрос данных портала…'
    await $b24.parent.setTitle('Установка приложения')

    // Read-only diagnostics: app metadata + granted scopes. We don't fetch the
    // user profile — it isn't shown and would only park PII in reactive state.
    const response = await $b24.actions.v2.batch.make({
      calls: {
        appInfo: { method: 'app.info' },
        scope: { method: 'scope' },
        eventList: { method: 'event.get' }
      }
    })
    // Батч мог отработать частично. Если `scope` не прочитан, судить о правах НЕЛЬЗЯ: пустой
    // список выглядел бы как «портал не выдал НИ ОДНОГО права» и давал бы громкий ложный вердикт
    // на успешной установке — ровно та ошибка, которую этот экран и должен устранять.
    if (!response.isSuccess) throw new Error(`Не удалось прочитать данные портала: ${response.getErrorMessages().join('; ')}`)
    initData.value = response.getData() as InitData

    // Register the backend event handlers before finishing — see bindEvents().
    caption.value = 'Регистрация обработчика событий…'
    await bindEvents()

    // Служебный пользователь приложения — ДО `installFinish`: событие о нём портал шлёт именно по
    // завершении установки, и подписка, сделанная позже, его не получит. Best-effort.
    await bindSystemUserEvent()

    // Register the app's automation trigger (best-effort, never blocks — see registerTrigger()).
    caption.value = 'Регистрация триггера автоматизации…'
    await registerTrigger()

    // Чат-бот (#496) — тоже best-effort и по той же причине: сообщения от приложения приятнее,
    // чем от случайного сотрудника, но ради них не стоит валить установку, которая уже удалась.
    caption.value = 'Регистрация чат-бота…'
    const botId = await registerChatBot()
    const note = localMode && !!initData.value.scope?.includes('note')
    if (botId || note) {
      caption.value = note ? 'Добавляем инструкции в Базу знаний…' : 'Настраиваем уведомления…'
      try {
        await installExtras(portalDomain(), installCall($b24), botId, note, eventHandlerUrl.value)
        if (note) guideStatus.value = 'Проверьте права чтения базы «Импорт выписки в CRM». Предоставьте доступ сотрудникам, которые работают с приложением.'
      } catch {
        guideStatus.value = note
          ? 'Проверьте настройки бота и базу «Импорт выписки в CRM». Если база уже создана, перед повторной установкой обратитесь в поддержку, чтобы избежать дубликата.'
          : 'Проверьте настройку бота и повторите установку.'
        log.warning(guideStatus.value)
      }
    }
    if (!guideStatus.value && localMode && !note) guideStatus.value = 'Для справки предоставьте приложению право «База знаний» и повторите установку.'

    // Обработчик ССЫЛКИ на экраны приложения (#19). Стоит последним из best-effort шагов: он
    // ничего не доставляет и ничего не открывает сам — лишь позволяет открыть приложение ссылкой
    // из чата, задачи или ленты. Подробности и ловушка со сменой адреса — docs/APP_LINKS.md.
    caption.value = 'Регистрация ссылки на экраны…'
    await registerAppUriPlacement()

    caption.value = 'Завершение установки…'
    progressColor.value = 'air-primary-success'
    // ⚠ НЕ 100: после `installFinish` идут ещё проверка серверной части (до ~16 с нарастающих
    // пауз) и провижининг смарт-процессов (~29 последовательных вызовов в портал, десятки секунд).
    // Полная полоса над надписью «Настройка смарт-процессов…» читается как «уже всё» и провоцирует
    // закрыть вкладку ровно там, где закрывать дороже всего: обратную связь об отказе после этого
    // взять негде.
    progressValue.value = 85
    await sleep(800)
    await $b24.installFinish()
    finished.value = true
    // Событие установки идёт мимо iframe — прямо на backend. Проверяем, что оно дошло, иначе
    // портал «установлен», а серверная часть о нём не знает и импорт не заработает (#413).
    caption.value = 'Проверка серверной части…'
    checkingBackend.value = true
    try {
      backendState.value = await checkBackendKnowsPortal()
    } finally {
      checkingBackend.value = false
    }
    // Смарт-процессы приложения — сразу, без похода в настройки.
    //
    // ⚠ ПОСЛЕ проверки серверной части, и порядок здесь несущий: провижининг идёт нашим маршрутом
    // на СОХРАНЁННОМ токене портала, а токен приносит событие `ONAPPINSTALL`, которое летит мимо
    // iframe. Пока backend не подтвердил, что знает портал, звать было бы нечего — получили бы 409
    // и записали ложную «ошибку» о том, что просто ещё не доехало.
    if (backendState.value === 'ok') {
      caption.value = 'Настройка смарт-процессов…'
      await provisionSmartProcesses()
    }
    progressValue.value = 100
    caption.value = 'Готово'
  } catch (error: unknown) {
    log.error('установка не завершилась', { error: String(error) })
    progressColor.value = 'air-primary-alert'
    installError.value = error instanceof Error ? error.message : String(error)
  } finally {
    isRunning.value = false
  }
}

onMounted(runInstall)
</script>

<!-- Установка возможна только внутри портала (#414) — снаружи страница показывает общую
     заглушку вместо фальшивого прогресса и редиректа. -->
<template>
  <InPortalGate>
    <!-- Вид v2 (#800): одна карточка «Установка» — прогресс, этапы с проблемами строками (у каждой
         проблемы своё действие) и итог. Логика вердикта (`installVerdict.ts`) не менялась. -->
    <div class="flex min-h-screen flex-col items-center justify-center p-4">
      <section class="flex w-full max-w-xl flex-col gap-4 rounded-2xl border border-(--ui-color-base-5) bg-(--ui-color-bg-content-primary) p-5 sm:p-6">
        <div>
          <h1 class="text-2xl font-semibold text-(--ui-color-base-1)">
            Установка
          </h1>
          <p class="text-sm text-(--ui-color-base-3)">
            {{ LANDING_TITLE }}
          </p>
        </div>

        <B24Progress
          v-model="progressValue"
          size="xs"
          animation="elastic"
          :color="progressColor"
          class="w-full"
        />

        <div
          v-if="installError"
          class="flex flex-col gap-2"
        >
          <p class="text-sm font-medium text-(--ui-color-base-1)">
            Ошибка установки
          </p>
          <p class="break-all text-xs text-(--ui-color-base-3)">
            {{ installError }}
          </p>
          <B24Button
            label="Повторить"
            color="air-primary"
            class="min-h-10 self-start"
            :disabled="isRunning"
            @click="runInstall"
          />
        </div>
        <p
          v-else
          class="text-sm text-(--ui-color-base-3)"
        >
          {{ caption }}
        </p>

        <!-- Вердикт (#410): «Готово» больше не означает «всё работает». Живая область: вердикт
           появляется асинхронно, и без неё скринридер о нём не сообщит. role="alert" сам по себе
           live (assertive) — явный aria-live="polite" ему противоречил (U4, #430).
           ⚠ Каждая проблема — своей строкой со своим действием (#800), итог — под ними. -->
        <div
          class="w-full"
          role="alert"
        >
          <div
            v-if="isUseB24 && !checkingBackend && verdict.level !== 'ok' && !isRunning && !installError"
            class="flex flex-col gap-3"
            data-testid="install-verdict"
          >
            <ul class="flex flex-col divide-y divide-(--ui-color-base-6) border-y border-(--ui-color-base-6)">
              <li
                v-for="(issue, n) in verdict.issues"
                :key="n"
                class="flex items-start gap-3 py-3"
                data-testid="install-issue"
              >
                <span
                  aria-hidden="true"
                  class="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-bold"
                  :class="verdict.level === 'failed'
                    ? 'bg-(--ui-color-design-tinted-alert-bg) text-(--ui-color-base-1)'
                    : 'bg-(--ui-color-design-tinted-warning-bg) text-(--ui-color-base-1)'"
                >!</span>
                <div class="min-w-0">
                  <p class="text-sm text-(--ui-color-base-1)">
                    {{ issue.title }}
                  </p>
                  <p
                    v-if="issue.action"
                    class="text-xs text-(--ui-color-base-2)"
                  >
                    {{ issue.action }}
                  </p>
                </div>
              </li>
            </ul>
            <B24Alert
              :color="verdict.level === 'failed' ? 'air-primary-alert' : 'air-primary-warning'"
              :title="verdict.title"
              class="w-full"
            />
          </div>

          <B24Alert
            v-else-if="isUseB24 && !checkingBackend && verdict.level === 'ok' && !isRunning && !installError"
            color="air-primary-success"
            :title="verdict.title"
            description="Все запрошенные права выданы. Дальше — настройте приложение: подключите банк и выберите чат для уведомлений."
            class="w-full"
            data-testid="install-verdict"
          />
        </div>

        <B24Alert
          v-if="guideStatus"
          color="air-primary-warning"
          :title="guideStatus"
          class="w-full"
        />

        <B24Accordion
          v-model="diagOpen"
          :items="[{ label: 'Диагностика', value: 'diag', slot: 'diag' }]"
          type="multiple"
          class="w-full"
        >
          <template #diag>
            <div class="flex flex-col gap-3 p-2 font-mono text-sm">
              <div class="grid grid-cols-1 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-x-3 gap-y-1">
                <span class="text-(--ui-color-base-3)">Режим:</span>
                <span>{{ diagnostics.mode }}</span>
                <span class="text-(--ui-color-base-3)">Домен:</span>
                <span>{{ diagnostics.domain || '—' }}</span>
                <span class="text-(--ui-color-base-3)">Код портала:</span>
                <span class="break-all">{{ diagnostics.memberId || '—' }}</span>
                <span class="text-(--ui-color-base-3)">Адрес портала:</span>
                <span class="break-all">{{ diagnostics.targetOrigin }}</span>
                <span class="text-(--ui-color-base-3)">Обработчик событий:</span>
                <span class="break-all">{{ diagnostics.eventHandler }}</span>
                <template v-if="guideStatus && localMode">
                  <span>База знаний:</span>
                  <span>{{ guideStatus }}</span>
                </template>
                <template v-if="diagnostics.trigger">
                  <span class="text-(--ui-color-base-3)">Триггер автоматизации:</span>
                  <span class="break-all">{{ diagnostics.trigger }}</span>
                </template>
                <template v-if="diagnostics.systemUserEvent">
                  <span class="text-(--ui-color-base-3)">Событие о служебном пользователе:</span>
                  <span class="break-all">{{ diagnostics.systemUserEvent }}</span>
                </template>
                <template v-if="diagnostics.smartProcess">
                  <span class="text-(--ui-color-base-3)">Смарт-процессы:</span>
                  <span class="break-all">{{ diagnostics.smartProcess }}</span>
                </template>
                <!-- Второй, параллельный вход в экраны приложения (#19): ссылка, которую можно
                     положить в чат, задачу или ленту. Показываем ЗДЕСЬ, в диагностике, а не на
                     рабочих экранах — это инструмент проверки, а не часть ручной загрузки: её
                     поведение не меняется от того, есть эта ссылка или нет.

                     ⚠ ПРОЧИТАТЬ ЭТИ ДВЕ СТРОКИ ЧЕЛОВЕК НЕ УСПЕВАЕТ, и ссылаться на них в
                     инструкции нельзя (эта ошибка тут уже была). Установка — сплошной проходящий
                     процесс: `installFinish` уводит портал на главный экран раньше, чем успеваешь
                     раскрыть свёрнутый блок. Строки остаются как справка тому, кто смотрит
                     установку с открытой консолью; человеку адрес собирают руками по двум частям —
                     код приложения из адресной строки портала + `?params[place]=…`,
                     см. docs/APP_LINKS.md §«Как открыть ссылку». -->
                <template v-if="diagnostics.appUri">
                  <span class="text-(--ui-color-base-3)">Обработчик ссылки:</span>
                  <span class="break-all">{{ diagnostics.appUri }}</span>
                </template>
                <template v-if="diagnostics.appImportLink">
                  <span class="text-(--ui-color-base-3)">Ссылка «Загрузить выписку»:</span>
                  <span
                    class="break-all"
                    data-testid="install-app-import-link"
                  >{{ diagnostics.appImportLink }}</span>
                </template>
                <template v-if="diagnostics.appInfo">
                  <span class="text-(--ui-color-base-3)">App:</span>
                  <span>{{ diagnostics.appInfo.CODE }} (id {{ diagnostics.appInfo.ID }}, v{{ diagnostics.appInfo.VERSION }})</span>
                </template>
              </div>

              <div
                v-if="diagnostics.granted.length || diagnostics.missing.length"
                class="flex flex-col gap-1"
              >
                <span class="text-(--ui-color-base-3)">Права:</span>
                <div class="flex flex-wrap gap-1">
                  <B24Badge
                    v-for="s in diagnostics.granted"
                    :key="`g-${s}`"
                    :label="s"
                    color="air-primary-success"
                    size="sm"
                  />
                  <B24Badge
                    v-for="s in diagnostics.missing"
                    :key="`m-${s}`"
                    :label="`${s} (нет)`"
                    color="air-primary-alert"
                    size="sm"
                  />
                </div>
              </div>

              <div class="flex flex-col gap-1">
                <span class="text-(--ui-color-base-3)">События:</span>
                <div
                  v-if="diagnostics.events.length === 0"
                  class="italic text-(--ui-color-base-3)"
                >
                  нет привязок
                </div>
                <ul
                  v-else
                  class="m-0 flex list-none flex-col gap-1 p-0"
                >
                  <li
                    v-for="(e, i) in diagnostics.events"
                    :key="i"
                    class="break-all"
                  >
                    <strong>{{ e.event }}</strong> → {{ e.handler }}
                  </li>
                </ul>
              </div>
            </div>
          </template>
        </B24Accordion>
      </section>
    </div>
  </InPortalGate>
</template>
