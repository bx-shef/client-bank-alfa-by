import { vi } from 'vitest'
import type { B24Frame, Result } from '@bxshefby/b24jssdk'
import type { useB24 } from '~/composables/useB24'

export interface MockB24Options {
  /** Whether a B24 frame is present (default true). `false` = standalone mode. */
  isInit?: () => boolean
  /** Whether the current portal user is an admin (`$b24.auth.isAdmin`, default true). */
  isAdmin?: boolean
  /** Stable spy for `$b24.installFinish()` (so a test can assert it was called). */
  installFinish?: ReturnType<typeof vi.fn>
  /** Stable spy for `$b24.parent.setTitle()`. */
  setTitle?: ReturnType<typeof vi.fn>
  /** Lets a test make `$b24.actions.v2.batch.make()` reject (error/retry path). */
  batchMake?: ReturnType<typeof vi.fn>
  /** Stable spy for `$b24.actions.v2.call.make()` (single REST call, e.g. the
   *  automation-trigger registration on install, #79). */
  callMake?: ReturnType<typeof vi.fn>
  /** Стабильный спай для `$b24.slider.openPath()`. */
  openPath?: ReturnType<typeof vi.fn>
  /** Стабильный спай для `$b24.slider.openSliderAppPage()` — открытие своего экрана слайдером. */
  openSliderAppPage?: ReturnType<typeof vi.fn>
  /** PLACEMENT_OPTIONS фрейма. `{ place: 'app-options' }` = мы сами открыты слайдером настроек. */
  placementOptions?: Record<string, unknown>
  /** Признак SDK «мы сами открыты в слайдере» (#15) — второй к нашему `place`. */
  sliderMode?: boolean
  /** Стабильный спай для `openAppSlider()` — чем страница открывает вторичный экран. */
  openAppSlider?: ReturnType<typeof vi.fn>
  /** Стабильный спай для `closeSlider()` — чем вторичный экран закрывает себя. */
  closeSlider?: ReturnType<typeof vi.fn>
  /** Стабильный спай для `openMessenger()` — чем карточка банка открывает мессенджер портала.
   *  По умолчанию «портал команду принял»; тест отказа подменяет на `false`. */
  openMessenger?: ReturnType<typeof vi.fn>
  /** `dialog.selectUser` — по умолчанию выбирает «Ирина Ковалёва» (id 7). */
  selectUser?: ReturnType<typeof vi.fn>
  /** Права, которые приложение ЗАПРАШИВАЕТ (`getRequiredRights`). Нужны тесту вердикта установки:
   *  «недовыданное право» вычисляется как запрошенное минус выданное порталом. */
  requiredRights?: string[]
  /**
   * Фрейм-токен. По умолчанию его НЕТ — см. предупреждение ниже.
   *
   * ⚠ Задавать только вместе с моком `$fetch`: с токеном `frameAuth()` перестаёт отдавать `null`,
   * и всё, что ходит на backend по фрейм-токену (проверка серверной части, провижининг
   * смарт-процессов), пойдёт в сеть по-настоящему.
   */
  accessToken?: string
  /**
   * Рукопожатие завершилось, а реактивный флаг ещё нет: `get()` уже отдаёт фрейм, `isInit()` — ещё
   * `false`. Ровно так ведёт себя настоящий `useB24` между `await init()` и ближайшим `nextTick`
   * (#775): код, читающий только `isInit()` в этот момент, принимает портал за «снаружи».
   */
  isInitLags?: boolean
}

/**
 * Typed fake of `useB24()`'s return for component tests, which can't load the
 * real Bitrix24 SDK. The `ReturnType<typeof useB24>` annotation makes TypeScript
 * fail here if the composable's surface changes — so the mock can't drift from
 * the real API silently.
 */
export function makeMockB24(opts: MockB24Options = {}): ReturnType<typeof useB24> {
  const ok = { isSuccess: true } as unknown as Result
  // Minimal B24Frame fake — only what install.vue / the in-portal pages touch.
  const frame = {
    // ⚠ По умолчанию БЕЗ `access_token`: `frameAuth()` тогда отдаёт null, и всё, что ходит на
    // backend по фрейм-токену (проверка серверной части #413, провижининг смарт-процессов),
    // выходит ДО `$fetch`. Тесту, которому этот путь и нужен, токен задаётся явно через
    // `accessToken` — и там же обязан быть мок `$fetch`, иначе тест пойдёт в сеть под фейковыми
    // таймерами.
    auth: {
      getAuthData: () => ({ domain: 'example.bitrix24.by', ...(opts.accessToken ? { access_token: opts.accessToken } : {}) }),
      isAdmin: opts.isAdmin ?? true
    },
    parent: { setTitle: opts.setTitle ?? vi.fn(async () => {}), fitWindow: vi.fn(async () => {}) },
    getHttpClient: () => ({
      getRestrictionManagerParams: () => ({ maxRetries: 3 }),
      setRestrictionManagerParams: async () => {}
    }),
    actions: { v3: { call: { make: opts.callMake } }, v2: {
      batch: { make: opts.batchMake ?? vi.fn(async () => ({ getData: () => ({}) })) },
      call: { make: opts.callMake ?? vi.fn(async () => ({ isSuccess: true, getData: () => ({ result: true }), getErrorMessages: () => [] as string[] })) }
    } },
    installFinish: opts.installFinish ?? vi.fn(async () => {}),
    // `getUrl` строит АБСОЛЮТНЫЙ адрес портала — относительный путь резолвился бы на домен
    // приложения и вёл в 404 (живая находка). Мок повторяет это поведение, чтобы тест ловил регресс.
    slider: {
      getUrl: (path = '/') => new URL(path, 'https://example.bitrix24.by'),
      openPath: opts.openPath ?? vi.fn(async () => ({})),
      openSliderAppPage: opts.openSliderAppPage ?? vi.fn(async () => ({}))
    },
    // Штатный диалог выбора сотрудника (мастер подключения банка, #797).
    dialog: { selectUser: opts.selectUser ?? vi.fn(async () => ({ id: 7, name: 'Ирина Ковалёва' })) },
    // `place`, с которым портал открыл фрейм. По умолчанию пусто — обычная страница приложения.
    placement: { options: opts.placementOptions ?? {} }
  } as unknown as B24Frame
  const inFrame = () => opts.isInit?.() ?? true
  return {
    init: vi.fn(async () => ok),
    // `get()` обязан следовать за `isInit()`: в реальном `useB24` синглтон и реактивный флаг
    // описывают одно и то же состояние. Мок, возвращающий фрейм «снаружи», делал бы standalone-
    // ветки непроверяемыми — а `InPortalGate` читает именно `get()` (флаг выставляется в nextTick).
    get: () => (inFrame() ? frame : undefined),
    getOrThrow: () => frame,
    placementPlace: () => {
      const p = (opts.placementOptions ?? {}).place
      return typeof p === 'string' && p ? p : undefined
    },
    // Произвольный параметр ссылки (#19) — из того же набора PLACEMENT_OPTIONS, что и `place`.
    placementParam: (key: string) => {
      const v = (opts.placementOptions ?? {})[key]
      return typeof v === 'string' && v ? v : undefined
    },
    // ⚠ По умолчанию НЕ слайдер: тесты, которым это неважно, должны видеть обычный фрейм. Тест
    // пусковой страницы (#15) задаёт признак явно — иначе ветка лаунчера не проверялась бы.
    isSliderMode: () => opts.sliderMode === true,
    openAppSlider: (opts.openAppSlider ?? vi.fn(async () => true)) as unknown as ReturnType<typeof useB24>['openAppSlider'],
    closeSlider: (opts.closeSlider ?? vi.fn(async () => {})) as unknown as ReturnType<typeof useB24>['closeSlider'],
    openMessenger: (opts.openMessenger ?? vi.fn(async () => true)) as unknown as ReturnType<typeof useB24>['openMessenger'],
    set: () => ok,
    isInit: () => inFrame() && !opts.isInitLags,
    targetOrigin: () => 'https://example.bitrix24.by',
    // Пусто по умолчанию (большинству тестов права не важны). Тест вердикта установки ЗАДАЁТ их
    // явно: с пустым списком «недовыданных прав» не бывает, и degraded-ветка не проверялась бы.
    getRequiredRights: () => opts.requiredRights ?? []
  }
}
