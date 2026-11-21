<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import SettingsIcon from '@bitrix24/b24icons-vue/outline/SettingsIcon'
import UploadFileIcon from '@bitrix24/b24icons-vue/outline/UploadFileIcon'
import { splitByDirection } from '~/utils/statement'
import { SETTINGS_LOAD_FAILED_TITLE } from '~/utils/settingsLoadFailure'
import type { OperationDirection, StatementItem } from '~/types/statement'
import { useB24 } from '~/composables/useB24'
import { useImportStatus } from '~/composables/useImportStatus'
import { useSetupStatus } from '~/composables/useSetupStatus'
import { useRecentOperations } from '~/composables/useRecentOperations'
import { useActivityImportMetrics } from '~/composables/useActivityImportMetrics'
import { useSliderRedirect } from '~/composables/useSliderRedirect'
import { useIsAdmin } from '~/composables/useIsAdmin'
import { useChatSettings } from '~/composables/useChatSettings'
import { useSettingsSync } from '~/composables/useSettingsSync'
import { pageTitle } from '~/utils/landing'
import { emptyImportSummary, pluralRu } from '~/utils/importStatus'
import type { ImportRunSummary } from '~/types/importStatus'
import { useLogger } from '~/utils/logger'
import type { ShownOperation } from '~/utils/recentOperations'
import { accountFilterOptions, pageRangeCaption, sharedCurrency } from '~/utils/appOperationsView'
import { isPreviewQuery } from '~/utils/inPortalGate'
import {
  OPERATION_PERIOD_PRESETS, DEFAULT_OPERATION_PERIOD, operationPeriodRange, operationPeriodCaption,
  todayIsoDay, isValidDayRange, type OperationPeriodPreset, type DayRange
} from '~/utils/operationPeriod'
import {
  APP_SLIDER_PLACE_IMPORT,
  APP_SLIDER_PLACE_MAIN,
  APP_SLIDER_PLACE_SETTINGS,
  APP_SLIDER_WIDTH,
  APP_SLIDER_SETTINGS_WIDTH
} from '~/config/b24'
import {
  appLaunchMode, canAutoOpenMain, MAIN_SLIDER_MARK_KEY, type AppLaunchMode
} from '~/utils/appLaunchMode'

const log = useLogger('app')

// In-portal page: `portal` layout wraps it in <B24App> so b24ui theming/colorMode
// work inside the iframe; standalone (direct URL) it just renders the same UI.
definePageMeta({ layout: 'portal' })

// Служебная страница: пререндерится в статику и отдаётся публично, но в выдаче ей делать нечего —
// без `noindex` она уходила в индекс с мета-данными ЛЕНДИНГА (#425). Закрываем именно мета-тегом, а
// не `Disallow` в robots.txt: краулер, послушавший `Disallow`, страницу не скачает, не увидит
// `noindex` и вполне может показать голый URL по внешней ссылке.
useHead({
  title: pageTitle('Выписка по счёту'),
  meta: [{ name: 'robots', content: 'noindex, nofollow' }]
})

// Операции приходят с backend (фид #5); до него список пуст — честное пустое состояние.
//
// ⚠ ДЕМО-НАБОР ВИДЕН ТОЛЬКО ПО `?preview=1` — тому же штатному обходу, на котором держатся
// скриншоты и визуальные тесты. Он существует, чтобы вёрстку длинного списка было на чём смотреть;
// в портале его быть не должно, иначе бухгалтер увидит чужие платежи и решит, что импорт уже
// работает. Флаг читается ИЗ РОУТЕРА, а не из `window.location`: на гидратации пререндеренной
// страницы строка запроса пуста.
const PREVIEW_ITEMS: StatementItem[] = [
  {
    account: 'BY10DEMO30120000000000000001',
    docId: 'DEMO00000001',
    docNum: '2101',
    direction: 'debit',
    amount: 120.0,
    currency: 'BYN',
    purpose: 'Вознаграждение за расчётно-кассовое обслуживание за май 2026 г. Без НДС.',
    counterparty: {
      name: 'ЗАО \'ДЕМО-БАНК\'',
      unp: '190000003',
      account: 'BY22DEMO30120000000000000012',
      bic: 'DEMOBY2X'
    },
    acceptDate: '2026-06-02',
    operCodeName: '6'
  },
  {
    account: 'BY10DEMO30120000000000000001',
    docId: 'DEMO00000002',
    docNum: '2102',
    direction: 'debit',
    amount: 45.5,
    currency: 'BYN',
    purpose: 'Комиссия за ведение счёта за май 2026 г. Без НДС.',
    counterparty: {
      name: 'ЗАО \'ДЕМО-БАНК\'',
      unp: '190000003',
      account: 'BY22DEMO30120000000000000012',
      bic: 'DEMOBY2X'
    },
    acceptDate: '2026-06-02',
    operCodeName: '6'
  },
  {
    account: 'BY10DEMO30120000000000000001',
    docId: 'DEMO00000003',
    docNum: '311',
    direction: 'credit',
    amount: 4800.0,
    currency: 'BYN',
    purpose: 'Оплата по счёту СЧ-1001 от 01.06.2026 за услуги внедрения. Без НДС.',
    counterparty: {
      name: 'ОБЩЕСТВО С ОГРАНИЧЕННОЙ ОТВЕТСТВЕННОСТЬЮ "РОМАШКА"',
      unp: '190000001',
      account: 'BY23DEMO30120000000000000003',
      bic: 'DEMOBY2X'
    },
    acceptDate: '2026-06-03',
    operCodeName: '1'
  },
  {
    account: 'BY10DEMO30120000000000000001',
    docId: 'DEMO00000004',
    docNum: '2103',
    direction: 'debit',
    amount: 980.0,
    currency: 'BYN',
    purpose: 'Оплата по счёту СЧ-2001 от 02.06.2026 за офисную технику. В т.ч. НДС 20%.',
    counterparty: {
      name: 'ООО "ТОРГОВЫЙ ДОМ"',
      unp: '190000002',
      account: 'BY24DEMO30120000000000000004',
      bic: 'DEMOBY2X'
    },
    acceptDate: '2026-06-03',
    operCodeName: '1'
  },
  {
    account: 'BY10DEMO30120000000000000001',
    docId: 'DEMO00000005',
    docNum: '2104',
    direction: 'debit',
    amount: 310.75,
    currency: 'BYN',
    purpose: 'Оплата услуг связи и интернета за май 2026 г. по договору Д-100 от 10.01.2024. В т.ч. НДС 20%.',
    counterparty: {
      name: 'ООО СЕТЕВАЯ КОМПАНИЯ',
      unp: '190000004',
      account: 'BY25DEMO30120000000000000005',
      bic: 'DEMOBY2X'
    },
    acceptDate: '2026-06-04',
    operCodeName: '1'
  },
  {
    account: 'BY10DEMO30120000000000000001',
    docId: 'DEMO00000006',
    docNum: '2105',
    direction: 'debit',
    amount: 60.0,
    currency: 'BYN',
    purpose: 'Вознаграждение за перевод денежных средств. Без НДС.',
    counterparty: {
      name: 'ЗАО \'ДЕМО-БАНК\'',
      unp: '190000003',
      account: 'BY22DEMO30120000000000000012',
      bic: 'DEMOBY2X'
    },
    acceptDate: '2026-06-04',
    operCodeName: '6'
  },
  {
    account: 'BY10DEMO30120000000000000001',
    docId: 'DEMO00000007',
    docNum: '312',
    direction: 'credit',
    amount: 1500.0,
    currency: 'BYN',
    purpose: 'Оплата по счёту СЧ-1002 от 03.06.2026 за сопровождение портала. Без НДС.',
    counterparty: {
      name: 'ООО "БИЗНЕС-ЦЕНТР"',
      unp: '190000005',
      account: 'BY26DEMO30120000000000000006',
      bic: 'DEMOBY2X'
    },
    acceptDate: '2026-06-05',
    operCodeName: '1'
  },
  {
    account: 'BY10DEMO30120000000000000001',
    docId: 'DEMO00000008',
    docNum: '2106',
    direction: 'debit',
    amount: 250.0,
    currency: 'BYN',
    purpose: 'Перевод денежных средств в рамках одного юридического лица. Без НДС.',
    counterparty: {
      name: 'ИП ИВАНОВ И. И.',
      unp: '190000006',
      account: 'BY27DEMO30120000000000000007',
      bic: 'DEMOBY2X'
    },
    acceptDate: '2026-06-05',
    operCodeName: '1'
  },
  {
    account: 'BY10DEMO30120000000000000001',
    docId: 'DEMO00000009',
    docNum: '2107',
    direction: 'debit',
    amount: 1740.0,
    currency: 'BYN',
    purpose: 'Подоходный налог с заработной платы за май 2026 г. по сроку уплаты 08.06.2026.',
    counterparty: {
      name: 'ГЛАВНОЕ УПРАВЛЕНИЕ МИНФИНА (ДЕМО)',
      unp: '190000007',
      account: 'BY28DEMO30120000000000000008',
      bic: 'DEMOBY2X'
    },
    acceptDate: '2026-06-08',
    operCodeName: '1'
  },
  {
    account: 'BY10DEMO30120000000000000001',
    docId: 'DEMO00000010',
    docNum: '2108',
    direction: 'debit',
    amount: 2320.0,
    currency: 'BYN',
    purpose: 'Взносы на государственное социальное страхование за май 2026 г.',
    counterparty: {
      name: 'ГЛАВНОЕ УПРАВЛЕНИЕ МИНФИНА (ДЕМО)',
      unp: '190000007',
      account: 'BY28DEMO30120000000000000008',
      bic: 'DEMOBY2X'
    },
    acceptDate: '2026-06-08',
    operCodeName: '1'
  },
  {
    account: 'BY10DEMO30120000000000000001',
    docId: 'DEMO00000011',
    docNum: '2109',
    direction: 'debit',
    amount: 96.0,
    currency: 'BYN',
    purpose: 'Страховые взносы от несчастных случаев на производстве за май 2026 г.',
    counterparty: {
      name: 'ФИЛИАЛ СТРАХОВЩИКА (ДЕМО)',
      unp: '190000008',
      account: 'BY29DEMO30120000000000000009',
      bic: 'DEMOBY2X'
    },
    acceptDate: '2026-06-08',
    operCodeName: '1'
  },
  {
    account: 'BY10DEMO30120000000000000001',
    docId: 'DEMO00000012',
    docNum: '2110',
    direction: 'debit',
    amount: 3200.0,
    currency: 'BYN',
    purpose: 'Аванс (заработная плата) за июнь 2026 г. по списку 7 от 09.06.2026 согласно договору Д-200 от 04.01.2021.',
    counterparty: {
      name: 'ИП ИВАНОВ И. И.',
      unp: '190000006',
      account: 'BY27DEMO30120000000000000007',
      bic: 'DEMOBY2X'
    },
    acceptDate: '2026-06-09',
    operCodeName: '1'
  },
  {
    account: 'BY10DEMO30120000000000000001',
    docId: 'DEMO00000013',
    docNum: '2111',
    direction: 'debit',
    amount: 35.0,
    currency: 'BYN',
    purpose: 'Вознаграждение за зачисление денежных средств на счета физических лиц за 09.06.2026. Без НДС.',
    counterparty: {
      name: 'ЗАО \'ДЕМО-БАНК\'',
      unp: '190000003',
      account: 'BY22DEMO30120000000000000012',
      bic: 'DEMOBY2X'
    },
    acceptDate: '2026-06-09',
    operCodeName: '6'
  },
  {
    account: 'BY10DEMO30120000000000000001',
    docId: 'DEMO00000014',
    docNum: '2112',
    direction: 'debit',
    amount: 640.0,
    currency: 'BYN',
    purpose: 'Оплата по счёту СЧ-2002 от 09.06.2026 за расходные материалы. В т.ч. НДС 20%.',
    counterparty: {
      name: 'ООО "ТОРГОВЫЙ ДОМ"',
      unp: '190000002',
      account: 'BY24DEMO30120000000000000004',
      bic: 'DEMOBY2X'
    },
    acceptDate: '2026-06-10',
    operCodeName: '1'
  },
  {
    account: 'BY10DEMO30120000000000000001',
    docId: 'DEMO00000015',
    docNum: '2113',
    direction: 'debit',
    amount: 88.2,
    currency: 'BYN',
    purpose: 'Оплата по акту А-500 от 31.05.2026 за хостинг. В т.ч. НДС 20%.',
    counterparty: {
      name: 'ООО СЕТЕВАЯ КОМПАНИЯ',
      unp: '190000004',
      account: 'BY25DEMO30120000000000000005',
      bic: 'DEMOBY2X'
    },
    acceptDate: '2026-06-10',
    operCodeName: '1'
  },
  {
    account: 'BY10DEMO30120000000000000001',
    docId: 'DEMO00000016',
    docNum: '313',
    direction: 'credit',
    amount: 2600.0,
    currency: 'BYN',
    purpose: 'Оплата по счёту СЧ-1003 от 09.06.2026 за доработку CRM. Без НДС.',
    counterparty: {
      name: 'ОБЩЕСТВО С ОГРАНИЧЕННОЙ ОТВЕТСТВЕННОСТЬЮ "РОМАШКА"',
      unp: '190000001',
      account: 'BY23DEMO30120000000000000003',
      bic: 'DEMOBY2X'
    },
    acceptDate: '2026-06-11',
    operCodeName: '1'
  },
  {
    account: 'BY10DEMO30120000000000000001',
    docId: 'DEMO00000017',
    docNum: '2114',
    direction: 'debit',
    amount: 150.0,
    currency: 'BYN',
    purpose: 'Вознаграждение за обслуживание по пакету услуг «Пакет Демо» за 6 месяц 2026 г. Без НДС.',
    counterparty: {
      name: 'ЗАО \'ДЕМО-БАНК\'',
      unp: '190000003',
      account: 'BY22DEMO30120000000000000012',
      bic: 'DEMOBY2X'
    },
    acceptDate: '2026-06-11',
    operCodeName: '6'
  },
  {
    account: 'BY10DEMO30120000000000000001',
    docId: 'DEMO00000018',
    docNum: '2115',
    direction: 'debit',
    amount: 420.0,
    currency: 'BYN',
    purpose: 'Оплата по счёту СЧ-2003 от 12.06.2026 за канцелярские товары. В т.ч. НДС 20%.',
    counterparty: {
      name: 'ООО "ТОРГОВЫЙ ДОМ"',
      unp: '190000002',
      account: 'BY24DEMO30120000000000000004',
      bic: 'DEMOBY2X'
    },
    acceptDate: '2026-06-15',
    operCodeName: '1'
  },
  {
    account: 'BY10DEMO30120000000000000001',
    docId: 'DEMO00000019',
    docNum: '2116',
    direction: 'debit',
    amount: 12.6,
    currency: 'BYN',
    purpose: 'Вознаграждение за предоставление услуги уведомления по электронной почте в июне 2026 г. Без НДС.',
    counterparty: {
      name: 'ЗАО \'ДЕМО-БАНК\'',
      unp: '190000003',
      account: 'BY22DEMO30120000000000000012',
      bic: 'DEMOBY2X'
    },
    acceptDate: '2026-06-15',
    operCodeName: '6'
  },
  {
    account: 'BY10DEMO30120000000000000001',
    docId: 'DEMO00000020',
    docNum: '2117',
    direction: 'debit',
    amount: 1980.0,
    currency: 'BYN',
    purpose: 'Оплата по счёту СЧ-3001 от 15.06.2026 за аренду серверного оборудования. В т.ч. НДС 20%.',
    counterparty: {
      name: 'ООО СЕТЕВАЯ КОМПАНИЯ',
      unp: '190000004',
      account: 'BY25DEMO30120000000000000005',
      bic: 'DEMOBY2X'
    },
    acceptDate: '2026-06-16',
    operCodeName: '1'
  },
  {
    account: 'BY10DEMO30120000000000000001',
    docId: 'DEMO00000021',
    docNum: '314',
    direction: 'credit',
    amount: 7300.0,
    currency: 'BYN',
    purpose: 'Оплата по счёту СЧ-1004 от 16.06.2026 за работы по обновлению сервисного ПО портала b24.demo-client.by согласно договору Д-300 от 05.10.2020.',
    counterparty: {
      name: 'ООО "БИЗНЕС-ЦЕНТР"',
      unp: '190000005',
      account: 'BY26DEMO30120000000000000006',
      bic: 'DEMOBY2X'
    },
    acceptDate: '2026-06-17',
    operCodeName: '1'
  },
  {
    account: 'BY10DEMO30120000000000000001',
    docId: 'DEMO00000022',
    docNum: '2118',
    direction: 'debit',
    amount: 530.4,
    currency: 'BYN',
    purpose: 'Оплата по акту А-501 от 16.06.2026 за доставку. В т.ч. НДС 20%.',
    counterparty: {
      name: 'ООО "ТОРГОВЫЙ ДОМ"',
      unp: '190000002',
      account: 'BY24DEMO30120000000000000004',
      bic: 'DEMOBY2X'
    },
    acceptDate: '2026-06-17',
    operCodeName: '1'
  },
  {
    account: 'BY10DEMO30120000000000000001',
    docId: 'DEMO00000023',
    docNum: '2119',
    direction: 'debit',
    amount: 74.0,
    currency: 'BYN',
    purpose: 'Вознаграждение за расчётно-кассовое обслуживание. Без НДС.',
    counterparty: {
      name: 'ЗАО \'ДЕМО-БАНК\'',
      unp: '190000003',
      account: 'BY22DEMO30120000000000000012',
      bic: 'DEMOBY2X'
    },
    acceptDate: '2026-06-18',
    operCodeName: '6'
  },
  {
    account: 'BY10DEMO30120000000000000001',
    docId: 'DEMO00000024',
    docNum: '2120',
    direction: 'debit',
    amount: 3200.0,
    currency: 'BYN',
    purpose: 'Заработная плата за июнь 2026 г. по списку 8 от 22.06.2026 согласно договору Д-200 от 04.01.2021.',
    counterparty: {
      name: 'ИП ИВАНОВ И. И.',
      unp: '190000006',
      account: 'BY27DEMO30120000000000000007',
      bic: 'DEMOBY2X'
    },
    acceptDate: '2026-06-22',
    operCodeName: '1'
  },
  {
    account: 'BY10DEMO30120000000000000001',
    docId: 'DEMO00000025',
    docNum: '2121',
    direction: 'debit',
    amount: 860.0,
    currency: 'BYN',
    purpose: 'Возврат излишне перечисленных средств по счёту СЧ-1001 от 01.06.2026. Без НДС.',
    counterparty: {
      name: 'ОБЩЕСТВО С ОГРАНИЧЕННОЙ ОТВЕТСТВЕННОСТЬЮ "РОМАШКА"',
      unp: '190000001',
      account: 'BY23DEMO30120000000000000003',
      bic: 'DEMOBY2X'
    },
    acceptDate: '2026-06-23',
    operCodeName: '1'
  },
  {
    account: 'BY10DEMO30120000000000000001',
    docId: 'DEMO00000026',
    docNum: '2122',
    direction: 'debit',
    amount: 205.3,
    currency: 'BYN',
    purpose: 'Оплата по счёту СЧ-3002 от 23.06.2026 за техническую поддержку. В т.ч. НДС 20%.',
    counterparty: {
      name: 'ООО СЕТЕВАЯ КОМПАНИЯ',
      unp: '190000004',
      account: 'BY25DEMO30120000000000000005',
      bic: 'DEMOBY2X'
    },
    acceptDate: '2026-06-24',
    operCodeName: '1'
  }
]

/** Превью раскладывает демо-набор на ДВА синтетических счёта, чтобы фильтр «Реквизит» (#805) было
 *  на чём смотреть; банк — подпись, как её пишет реестр. */
const PREVIEW_SECOND_ACCOUNT = 'BY20DEMO30120000000000000002'
const PREVIEW_SHOWN: ShownOperation[] = PREVIEW_ITEMS.map((it, i) =>
  i % 3 === 2 ? { ...it, account: PREVIEW_SECOND_ACCOUNT, ownBank: 'Приорбанк' } : { ...it, ownBank: 'Альфа-Банк' })

const route = useRoute()
// «Последние операции» (#5/#36): в портале — реальный фид из реестра «Платежи» (`useRecentOperations`),
// под `?preview=1` — синтетический демо-набор для скриншотов и визуальных тестов. Раньше в портале
// список был жёстко пуст, хотя реестр в настройках уже показывал те же операции своим endpoint'ом.
const {
  operations: recentOps, total: recentTotal, truncated: recentTruncated,
  loading: recentLoading, loaded: recentLoaded, error: recentError, load: loadRecentOps
} = useRecentOperations()

const {
  created: activitiesCreated, loaded: activityMetricsLoaded,
  failed: activityMetricsFailed, load: loadActivityCounters
} = useActivityImportMetrics()

// ── Период показа (#42) ────────────────────────────────────────────────────────────────────────
// ⚠ Витрина брала последние записи реестра БЕЗ привязки к датам и без единого слова о том, за какой
// это срок — а «Сводка по операциям» над списком считалась по тому же набору, то есть числа тоже
// были «за неизвестно что». Поэтому селектор и ПОДПИСЬ появляются вместе.
const period = ref<OperationPeriodPreset>(DEFAULT_OPERATION_PERIOD)
const customFrom = ref('')
const customTo = ref('')

/**
 * «Сегодня» для расчёта периода.
 *
 * ⚠ Под `?preview=1` день ФИКСИРОВАН, и это не удобство, а два требования сразу. Первое: подпись
 * периода попадает в визуальные эталоны, а настоящая дата меняется каждые сутки — джоба краснела бы
 * ежедневно, и «красное не по делу» кончается тем, что тест отключают. Второе: демо-набор
 * синтетический и датирован июнем, поэтому под сегодняшней подписью он показывал бы операции
 * ЗАВЕДОМО НЕ ТОГО срока — ровно та ложь, ради устранения которой задача и заведена.
 * Значение — последний день демо-набора, поэтому месячное умолчание накрывает его целиком.
 */
const PREVIEW_TODAY = '2026-06-24'
const previewMode = computed(() => isPreviewQuery(route.query.preview))
function periodToday(): string {
  return previewMode.value ? PREVIEW_TODAY : todayIsoDay()
}

/** Период, ВЫБРАННЫЙ в контролах. Это ещё не то, что на экране. */
const pickedRange = computed<DayRange>(() =>
  operationPeriodRange(period.value, periodToday(), { from: customFrom.value, to: customTo.value })
)
// ⚠ Подпись описывает ПРИМЕНЁННЫЙ период, а не выбранный. Иначе она обгоняла бы данные: клик по
// «Диапазон» с пустыми границами (запрос при этом намеренно не уходит) мгновенно писал бы «за всё
// время» над месячным списком, а каждое переключение пресета на секунду подписывало бы старые
// операции новым сроком — ровно та ложь, ради запрета которой сервер отвечает 400 на кривую границу.
const appliedRange = ref<DayRange>(operationPeriodRange(DEFAULT_OPERATION_PERIOD, periodToday()))
const periodCaption = computed(() => operationPeriodCaption(appliedRange.value))

/**
 * Готов ли выбранный период к запросу.
 *
 * ⚠ У произвольного диапазона требуем ОБЕ границы. Пустой диапазон означает «за всё время», то
 * есть один клик по вкладке (или кнопка «Сбросить» в поле) молча просил бы весь реестр портала; а
 * выбор в календаре проходит через промежуточное состояние с одной границей, и без этого условия
 * каждый выбор периода стоил бы лишнего тяжёлого запроса с чужим сроком. Готовые пресеты —
 * всегда полные, у них границы считает код.
 */
const periodReady = computed(() =>
  period.value !== 'custom'
    ? true
    : Boolean(customFrom.value && customTo.value) && isValidDayRange(pickedRange.value)
)
/** Диапазон выбран задом наперёд — это состояние ввода, а не ошибка: подсказываем и ждём. */
const periodReversed = computed(() =>
  period.value === 'custom' && Boolean(customFrom.value && customTo.value) && !isValidDayRange(pickedRange.value)
)

/** Перезапросить фид под выбранный период. Вне портала (`?preview=1`) инертно — там демо-набор. */
function reloadForPeriod(): void {
  if (!periodReady.value) return
  page.value = 1
  appliedRange.value = pickedRange.value
  void loadRecentOps(appliedRange.value)
  void loadActivityCounters()
}

function setPeriod(p: OperationPeriodPreset): void {
  period.value = p
  reloadForPeriod()
}

watch([customFrom, customTo], () => {
  if (period.value === 'custom') reloadForPeriod()
})

// ⚠ Признак превью на ПРЕРЕНДЕРЕННОЙ странице появляется ПОЗЖЕ монтирования: Nuxt восстанавливает
// отложенный адрес на `app:suspense:resolve`, то есть после `onMounted` (#555). Поэтому применённый
// период нельзя снять один раз — иначе под `?preview=1` подпись остаётся с НАСТОЯЩИМ днём, а
// эталоны визуальных тестов краснеют каждые сутки (замерено на собранной статике: список июньский,
// подпись августовская — ровно та ложь, ради устранения которой задача заведена).
watch(previewMode, () => {
  appliedRange.value = pickedRange.value
})

/** Число операций периода со склонением — «В периоде 1 операция», а не «1 операций». */
const totalLabel = computed(() =>
  `${recentTotal.value ?? 0} ${pluralRu(recentTotal.value ?? 0, ['операция', 'операции', 'операций'])}`
)

// `?preview=1&empty=1` — пустой старт без портала (#795): иначе увидеть его глазами и в тестах негде,
// превью всегда несёт синтетический набор операций.
const previewEmpty = computed(() => previewMode.value && route.query.empty === '1')
const items = computed<ShownOperation[]>(() => (previewMode.value ? (previewEmpty.value ? [] : PREVIEW_SHOWN) : recentOps.value))

/** Фильтр по НАШЕМУ реквизиту (#805) — поверх уже загруженного списка, без запроса. При обрезке
 *  страницей реестра он отбирает только из загруженного, и об этом говорит та же подпись обрезки. */
const accountOptions = computed(() => accountFilterOptions(items.value))
const accountFilter = ref('')
watch(accountOptions, (opts) => {
  if (accountFilter.value && !opts.some(o => o.value === accountFilter.value)) {
    accountFilter.value = ''
    page.value = 1
  }
})
function setAccount(a: string): void {
  accountFilter.value = a
  page.value = 1
}
const byAccount = computed(() =>
  accountFilter.value ? items.value.filter(i => i.account.trim() === accountFilter.value) : items.value)
const byDirection = computed(() => splitByDirection(byAccount.value))

// Filter chips (labels keep the "(N)" counts). Default "all" shows everything.
type Filter = 'all' | OperationDirection
const filter = ref<Filter>('all')
const chips = computed(() => [
  { value: 'all' as Filter, label: 'Все', count: byAccount.value.length },
  { value: 'credit' as Filter, label: 'Приходы', count: byDirection.value.credits.length },
  { value: 'debit' as Filter, label: 'Расходы', count: byDirection.value.debits.length }
])
const shown = computed(() =>
  filter.value === 'all' ? byAccount.value : byAccount.value.filter(i => i.direction === filter.value)
)
/** «Сумма, BYN» — только если валюта одна у всех показанных строк (иначе она остаётся в строках). */
const headerCurrency = computed(() => sharedCurrency(shown.value))

// Pagination (renders only when it overflows a page).
const perPage = 10
const page = ref(1)
watch(() => shown.value.length, (length) => {
  page.value = Math.min(page.value, Math.max(1, Math.ceil(length / perPage)))
})
const paged = computed(() => shown.value.slice((page.value - 1) * perPage, page.value * perPage))
const pageCaption = computed(() => pageRangeCaption(page.value, perPage, shown.value.length))
function setFilter(f: Filter) {
  filter.value = f
  page.value = 1
}

// Вторичные экраны открываются НАСТОЯЩИМ слайдером портала (`openSliderAppPage({ place })`), а не
// нашим `B24Slideover`: портал рисует свой оверлей поверх работы, с родной шапкой и поведением, и
// экран не делит вьюпорт с этой страницей. Прежний вывод «слайдер портала для своей страницы не
// годится» относился к `slider.openPath` (он открывает ПОРТАЛЬНЫЙ путь → 404); `openSliderAppPage`
// переоткрывает НАШ адрес и передаёт `place`, по которому глобальный мидлвар уводит свежий фрейм на
// нужный маршрут.
//
// Фолбэк обычной навигацией обязателен: вне портала слайдера нет вовсе, а внутри портал может
// отказать во вложенном слайдере — экран всё равно должен открыться.
async function openSettings(): Promise<void> {
  const opened = await b24.openAppSlider(APP_SLIDER_PLACE_SETTINGS, {
    // Настройки шире общей ширины (#34): двухколоночный экран, нужен десктопный `lg`-режим (>1024).
    width: APP_SLIDER_SETTINGS_WIDTH,
    title: 'Настройки'
  })
  if (!opened) await navigateTo('/settings')
}

async function openImport(): Promise<void> {
  const opened = await b24.openAppSlider(APP_SLIDER_PLACE_IMPORT, {
    width: APP_SLIDER_WIDTH,
    title: 'Загрузка выписки'
  })
  if (!opened) await navigateTo('/import')
}

// CRM записывает счётчик позднее ответа банка; обновляем его, пока экран открыт.
// Это также работает при нескольких счетах, где событие ручного опроса не приходит.
let metricsTimer: ReturnType<typeof setInterval> | undefined
onMounted(() => {
  if (!previewMode.value) metricsTimer = setInterval(() => {
    if (document.visibilityState === 'visible' && inPortal.value && !previewMode.value && !isLauncher.value && !leavingToSlider.value) void loadActivityCounters()
  }, 60_000)
})
onUnmounted(() => {
  if (metricsTimer) clearInterval(metricsTimer)
})

// Import status (demo until the backend poller, #5). Client fetches on mount.
const { status: liveStatus, loaded: statusLoaded, failed: statusFailed, refresh } = useImportStatus()
async function refreshDashboard(): Promise<void> {
  await Promise.all([refresh(), loadActivityCounters(), loadRecentOps(appliedRange.value)])
}
// Превью (#795): синтетическая сводка с ФИКСИРОВАННОЙ меткой от PREVIEW_TODAY — эталоны снимков
// обязаны быть детерминированными; при `empty=1` — «прогонов не было».
const PREVIEW_STATUS: ImportRunSummary = {
  state: 'ok', lastSyncAt: `${PREVIEW_TODAY}T09:15:00Z`, operations: 4,
  activitiesCreated: 4, chatNotified: 1, errors: []
}
// Подменяем только ПУСТУЮ живую сводку: вне портала она пуста всегда, а тесты, подсунувшие свою
// сводку, должны видеть её, а не синтетику.
const status = computed<ImportRunSummary>(() =>
  previewMode.value && liveStatus.value.state === 'never'
    ? (previewEmpty.value ? emptyImportSummary() : PREVIEW_STATUS)
    : liveStatus.value)

// Admin gate (drives which setup banner shows). Resolved after useB24().init().
const { inPortal, isAdmin, check: checkAdmin } = useIsAdmin()
// Кнопка «Настройки» и действие «Проверить настройки» — только тому, кто может настраивать (#775):
// не-админ попадал в отказ «Настройки доступны только администратору».
// ⚠ До проверки — скрыты: `useIsAdmin` закрыт по умолчанию, и иначе кнопка мелькала бы у не-админа.
// ⚠ Вне портала (`?preview=1`, визуальные эталоны) — видны: админа там не спросить.
const adminChecked = ref(false)
const canOpenSettings = computed(() => adminChecked.value && (!inPortal.value || isAdmin.value))

// Chat settings (shared singleton with the SettingsForm on /settings). Subscribe to the
// cross-instance reload pull so a save in another open instance re-reads live. MUST run
// SYNCHRONOUSLY in setup — after an `await` the active effect scope is lost and
// onScopeDispose (inside subscribeReload) wouldn't bind → the pull client would leak.
// Best-effort; no-op if the portal pull server / frame is unavailable.
const chatSettings = useChatSettings()
useSettingsSync().subscribeReload(() => void chatSettings.load())

// «Настроено» = a notification chat is chosen (its dialogId is non-empty). That is the
// minimal switch that turns the pipeline on, so it gates the setup banner.
/**
 * Пусковая страница или рабочий экран (#15).
 *
 * `launcher` — базовый фрейм портала (прямая ссылка, пункт левого меню). Он открывает главную
 * СЛАЙДЕРОМ и сам не поднимает ничего: иначе опрос статуса, чтение настроек и pull-подписка
 * крутились бы в ДВУХ фреймах разом — в базовом и в открытом им слайдере.
 * До `init()` считаем рабочим экраном: вне портала лаунчер был бы тупиком (открывать слайдер нечем).
 */
const launch = ref<AppLaunchMode>('work')
const isLauncher = computed(() => launch.value === 'launcher')
/** Портал отказал в слайдере — показываем кнопку, а не мёртвую страницу. */
const sliderFailed = ref(false)

const configured = computed(() => chatSettings.settings.chat.dialogId !== '')
// Settings are «ready» to decide the view: outside the portal there's nothing to load;
// inside, only once chatSettings.load() has resolved. Gating on this avoids a flash of the
// "not configured" banner while the fetch is still in flight for an already-configured portal.
// ⚠ ЛАУНЧЕР ГАСИТ ОБЕ ВЕТКИ РАЗОМ (#15), и гейт стоит ЗДЕСЬ, а не в шаблоне. Ветки связаны цепочкой
// `v-if`/`v-else-if`: погаси мы в шаблоне только первую, вторая перехватила бы её и показала рабочий
// экран ровно там, где его быть не должно. Один источник решения — одно поведение.
const settingsReady = computed(() => !isLauncher.value && (!inPortal.value || chatSettings.loaded.value))
// Show the setup banner only inside the portal, after settings loaded, when not configured.
// Standalone/dev (no frame) is neither blocked nor nagged — it renders the empty operations view.
// ⚠ Провал ЧТЕНИЯ настроек — не «не настроено» (#705). `loaded` поднимается и на отказе
// запроса, а настройки остаются дефолтными, поэтому настроенный портал получал вердикт
// «Приложение не настроено» (админу) / «Администратор завершает настройку» (остальным), и
// вдобавок `v-else-if="settingsReady"` прятал весь рабочий экран — операции, сводку, полосу
// статуса. Тот же принцип уже записан для полосы статуса при 403 от `/api/setup-status`:
// «нам не дали посмотреть» и «настраивать нечего» — разные вещи.
const settingsFailed = computed(() => inPortal.value && chatSettings.loadFailed.value)
/** Чат прочитан и не выбран. Только по УСПЕШНО прочитанным настройкам: при сбое чтения (#705)
 *  «не выбран» было бы утверждением о том, чего мы не видели. Вне портала (превью) — по дефолтам. */
const chatMissing = computed(() => !configured.value
  && (inPortal.value ? chatSettings.loaded.value && !settingsFailed.value : previewMode.value))
const showSetupBanner = computed(() =>
  !isLauncher.value && inPortal.value && chatSettings.loaded.value
  && !settingsFailed.value && !configured.value
  // Пустой старт админа (#805) сам говорит «Не выбран чат уведомлений» строкой над карточкой —
  // большой баннер «Приложение не настроено» спрятал бы оба его действия.
  && !(canOpenSettings.value && showEmptyStart.value))

// Карточка статуса и пустой старт (#795).
// ⚠ Пустой старт — только когда ТОЧНО нечего показывать: прогонов не было, операций нет и
// подключённых счетов нет. `/api/setup-status` admin-only и не-админу отвечает 403, поэтому
// «нет счетов» и «нам не дали посмотреть» — разные вещи; не-админ без прогонов видит пустой старт
// с одной кнопкой «Загрузить файл» (подключать банк ему всё равно нельзя).
const setup = useSetupStatus()
const setupKnown = computed(() => setup.loaded.value && setup.error.value === '')
// ⚠ Решение принимается ПО ПЕРВОЙ загрузке операций, а не по выбранному периоду: иначе смена
// срока на пустой прятала бы выбор периода у портала, у которого данные есть в других сроках.
// И только по ПРОЧИТАННЫМ данным: пока что-то грузится — не показываем ни пустой старт, ни
// карточку, иначе у портала с историей мелькал бы «Операций пока нет» (#705: «не прочитали» и
// «пусто» — разные вещи). Сбой чтения операций или настроек — показываем ошибку, а не пустоту.
const firstOpsEmpty = ref<boolean | null>(null)
watch(recentLoaded, (v) => {
  if (v && firstOpsEmpty.value === null) firstOpsEmpty.value = recentError.value === '' && recentOps.value.length === 0
})
const statusReady = computed(() => previewMode.value || (statusLoaded.value && !statusFailed.value))
const opsKnownEmpty = computed(() => previewMode.value ? items.value.length === 0 : firstOpsEmpty.value === true)
// Настройка: прочитана с нулём счетов ЛИБО не прочитана (403 у не-админа) — но не «ещё грузится».
const setupSaysNothing = computed(() => previewMode.value
  ? (setup.loaded.value ? (setup.error.value !== '' || setup.status.value.connectedAccounts === 0) : true)
  : setup.loaded.value && (setup.error.value !== '' || setup.status.value.connectedAccounts === 0))
const showEmptyStart = computed(() =>
  !settingsFailed.value && statusReady.value && status.value.state === 'never'
  && opsKnownEmpty.value && setupSaysNothing.value
  && (previewMode.value || (activityMetricsLoaded.value && !activityMetricsFailed.value && !activitiesCreated.value)))
const showStatusCard = computed(() => statusReady.value && !showEmptyStart.value)
const setupFacts = computed(() => ({
  known: setupKnown.value,
  connectedAccounts: setup.status.value.connectedAccounts,
  pendingAccounts: setup.status.value.pendingAccounts,
  unhealthyAccounts: setup.status.value.unhealthyAccounts ?? 0,
  pollEnabled: setup.status.value.pollEnabled,
  pollIntervalMin: setup.status.value.pollIntervalMin
}))
// «Опросить сейчас» — админу и при подключённом счёте; сервер гейтит это ещё раз.
const canPoll = computed(() => canOpenSettings.value && setupKnown.value && setup.status.value.pollEnabled
  && setup.status.value.connectedAccounts > 0)

const b24 = useB24()
// Мобильное приложение Bitrix24 определяем механизмом b24ui (`useDevice()` → платформа
// `bitrix-mobile`, её ставит плагин платформы по UA), а не JS SDK. Скрытие — через `v-if`,
// поэтому оно не зависит от темы.
const { isBitrixMobile } = useDevice()

// ⚠ Портал открывает слайдер по НАШЕМУ адресу, то есть по дороге к настройкам этот экран
// монтируется всегда — а редирект уезжает лишь на готовности приложения. Пока он не случился,
// страница обязана молчать: её `onMounted` не отменяется уходом, и вернувшийся позже
// `setTitle('Выписка по счёту')` перекрыл бы уже поставленный заголовок «Настройки», а
// `fitWindow()` подогнал бы высоту слайдера под вёрстку, которой на экране нет. Плюс три
// холостых запроса (у не-админа один — заведомый 403) и вспышка чужого экрана.
const leavingToSlider = computed(() => useSliderRedirect().target.value !== null)

/** Отметка предыдущего автооткрытия в этой вкладке — страховка от бесконечного открытия. */
function lastMainSliderAt(): number | null {
  try {
    const raw = window.sessionStorage?.getItem(MAIN_SLIDER_MARK_KEY)
    return raw ? Number(raw) : null
  } catch {
    return null
  }
}

/**
 * Открыть главную слайдером.
 *
 * ⚠ Отметку ставим ТОЛЬКО на успехе: иначе портал, где слайдеры вообще не открываются, съедал бы ею
 * право на автооткрытие — и повторная загрузка страницы в пределах окна оставляла бы человека на
 * пусковой странице с нерабочей кнопкой и без рабочего экрана.
 */
async function openMain(): Promise<boolean> {
  const opened = await b24.openAppSlider(APP_SLIDER_PLACE_MAIN, {
    width: APP_SLIDER_WIDTH, title: 'Банковские выписки'
  })
  sliderFailed.value = !opened
  if (opened) {
    try {
      window.sessionStorage?.setItem(MAIN_SLIDER_MARK_KEY, String(Date.now()))
    } catch { /* приватный режим — без отметки, страховка от цикла просто не сработает */ }
  }
  return opened
}

onMounted(async () => {
  if (leavingToSlider.value) return
  // ⚠ Порядок важен: `refresh()` авторизуется фрейм-токеном, а он доступен только ПОСЛЕ `init()`.
  // Раньше статус запрашивался первым и всегда упирался в «нет токена» — баг маскировался
  // демо-моком, а с его удалением (#415) полоса статуса навсегда показывала бы «не запускалась».
  await b24.init()
  // Сразу после рукопожатия: признак админа приходит в нём же и читается синхронно, а ждать
  // `refresh()` значило бы показывать кнопку настроек с задержкой в сетевой запрос.
  checkAdmin()
  adminChecked.value = true
  if (!b24.isInit()) return
  // ⚠ `?preview=1` — рабочий экран, а не лаунчер. Флаг это дев-обход для разработки, скриншотов и
  // визуальных тестов: он существует ровно ради того, чтобы показать НАСТОЯЩИЙ экран без портала.
  // Открой мы под ним слайдер (а вне портала он и не откроется), приёмка увидела бы пустую пусковую
  // страницу вместо работы. Гейт `InPortalGate` этот же флаг пропускает, и здесь та же дверь.
  launch.value = isPreviewQuery(route.query.preview)
    ? 'work'
    : appLaunchMode({
        inFrame: b24.isInit(),
        place: b24.placementPlace(),
        sliderMode: b24.isSliderMode(),
        isMobile: isBitrixMobile.value
      })
  if (launch.value === 'launcher') {
    // Автооткрытие — не чаще раза в окно (страховка от цикла); кнопку человек всегда нажмёт сам.
    if (!canAutoOpenMain(lastMainSliderAt(), Date.now())) return
    if (await openMain()) return
    // Слайдер не открылся — не оставляем человека на мёртвой странице, работаем как раньше.
    launch.value = 'work'
  }
  await refresh()
  // «Последние операции» (#36) — реальный фид из реестра «Платежи». Не в критическом пути (список
  // может дорисоваться после `fitWindow`, как и статус): его отсутствие не должно задерживать
  // заголовок/подгонку фрейма.
  // ⚠ Период пересчитываем ЗДЕСЬ, а не только в `setup`: страница пререндерится, и вычисленный на
  // сборке день попал бы в статику — вкладка, открытая через сутки, спрашивала бы вчерашний срок.
  appliedRange.value = pickedRange.value
  void loadRecentOps(appliedRange.value)
  void loadActivityCounters()
  // Load chat settings so the setup banner reflects the real configured state.
  await chatSettings.load()
  // Только для решения «показывать ли полосу статуса», поэтому НЕ в критическом пути:
  // ждать его перед `setTitle`/`fitWindow` значило бы держать фрейм без заголовка и
  // неподогнанным всё время запроса (а у не-админа он ещё и заведомо 403).
  void setup.load()
  try {
    const $b24 = b24.getOrThrow()
    await $b24.parent.setTitle('Выписка по счёту')
    await $b24.parent.fitWindow()
  } catch (e) {
    log.warning('не удалось вызвать parent-методы портала', { error: String(e) })
  }
})

// ⚠ Список операций приходит фидом АСИНХРОННО, уже после `fitWindow` в `onMounted` (#36, находка
// ревью): раньше список в портале был всегда пуст и высота не менялась, теперь он дорисовывается и
// фрейм остаётся коротким. Переподгоняем окно, когда число операций изменилось. Best-effort и только
// в портале (`fitWindow` вне фрейма бросает — глотаем).
watch(() => [items.value.length, activityMetricsLoaded.value, activityMetricsFailed.value, activitiesCreated.value, showSetupBanner.value, recentLoaded.value, settingsReady.value], async () => {
  await nextTick()
  if (!b24.isInit() || isLauncher.value || leavingToSlider.value) return
  try {
    await b24.getOrThrow().parent.fitWindow()
  } catch { /* вне портала fitWindow недоступен — не мешаем */ }
})
</script>

<!-- Пока фрейм уезжает на экран слайдера (`leavingToSlider`), не рисуем вообще ничего: этот
     экран никто не открывал, портал лишь переоткрыл по нему приложение.
     Страница осмысленна только внутри портала: снаружи нет фрейм-токена, а значит ни настроек,
     ни статуса, ни записи в CRM (#414). `?preview=1` — обход для разработки и скриншотов. -->
<template>
  <InPortalGate v-if="!leavingToSlider">
    <B24DashboardPanel
      id="home"
      :b24ui="{ body: 'p-4 sm:pt-0 scrollbar-transparent flex flex-col gap-4' }"
    >
      <!-- ⚠ В МОБИЛЬНОМ ПРИЛОЖЕНИИ шапки нет вовсе. Заголовок там дублирует нативный заголовок
           экрана приложения, а две кнопки рядом с ним не помещаются: на 375 px они выдавливали
           название до «Бан!». Настройки в мобильном скрыты по той же причине, что и у соседнего
           `ai-price-import` — это десктопная работа администратора, а не то, ради чего открывают
           приложение с телефона. Определяем через `useDevice()` b24ui (платформа
           `bitrix-mobile` из UA), а не через SDK. -->
      <!-- ⚠ В режиме ЛАУНЧЕРА (#38) шапки нет вовсе: заголовок и кнопки «Загрузить выписку»/
           «Настройки» относятся к РАБОЧЕМУ экрану, а он открыт слайдером поверх. На пусковой
           странице они вели бы во второй фрейм того же приложения (удвоение опроса/подписок) и
           путали бы — экран лаунчера это только «окно открыто, вот путь обратно». -->
      <template
        v-if="!isBitrixMobile && !isLauncher"
        #header
      >
        <!-- ⚠ На узком экране (#805) шапка ПЕРЕНОСИТСЯ: полный заголовок «Банковские выписки» —
             первой строкой, кнопки под ним, и «Загрузить выписку» сохраняет подпись. Прежде
             заголовок урезали до «Выписки», а подпись кнопки прятали: в одну строку на 375 px не
             помещалось ни то, ни другое. -->
        <B24DashboardNavbar
          :toggle="false"
          title="Банковские выписки"
          :b24ui="{ root: 'max-sm:h-auto max-sm:flex-wrap max-sm:py-3 max-sm:gap-y-3', left: 'max-sm:w-full', title: 'max-sm:text-[22px]' }"
        >
          <template #right>
            <!-- Подпись у «Загрузить выписку» есть всегда (#805); у «Настроек» ниже `sm` — только
                 иконка с `aria-label`. -->
            <B24Button
              :icon="UploadFileIcon"
              color="air-primary"
              size="sm"
              aria-label="Загрузить выписку"
              label="Загрузить выписку"
              class="min-h-11 sm:min-h-0"
              @click="openImport"
            />

            <B24Button
              v-if="canOpenSettings"
              :icon="SettingsIcon"
              color="air-secondary-no-accent"
              size="sm"
              aria-label="Настройки"
              data-testid="open-settings"
              class="min-h-11 min-w-11 sm:min-h-0 sm:min-w-0"
              @click="openSettings"
            >
              <span class="hidden sm:inline">Настройки</span>
            </B24Button>
          </template>
        </B24DashboardNavbar>
      </template>
      <template #body>
        <!-- ПУСКОВАЯ СТРАНИЦА (#15): приложение открыли прямой ссылкой или пунктом левого меню.
             Рабочий экран здесь НЕ поднимаем — он уже открыт слайдером поверх, и держать его в двух
             фреймах значило бы удвоить опрос статуса, чтение настроек и pull-подписку к порталу
             клиента. Кнопка нужна, чтобы был путь обратно после закрытия слайдера. -->
        <!-- ⚠ Оформление по образцу InPortalGate-outside (#38): центрированный экран с заголовком
             первого уровня и описанием. Это единственное, что видно на пусковой странице, поэтому
             оно должно читаться как самостоятельный экран, а не как строчка над пустотой. -->
        <div
          v-if="launch === 'launcher'"
          class="mx-auto flex max-w-lg flex-col items-center justify-center gap-1 px-4 py-10 text-center"
          role="status"
          data-testid="app-launcher"
        >
          <ProseH1 class="mb-0 text-2xl">
            Выписки открываются в отдельном окне
          </ProseH1>
          <ProseP accent="less">
            Окно открывается поверх портала. Не открылось или вы его закрыли —
            нажмите «Открыть выписки».
          </ProseP>
          <ProseP
            v-if="sliderFailed"
            accent="less"
            class="text-(--ui-color-accent-main-alert)"
          >
            Окно открыть не удалось. Попробуйте ещё раз или обновите страницу.
          </ProseP>
          <div class="mt-1 flex flex-wrap items-center justify-center gap-2">
            <B24Button
              color="air-primary"
              label="Открыть выписки"
              data-testid="app-launcher-open"
              @click="() => { void openMain() }"
            />
          </div>
        </div>

        <!-- Ручная загрузка в мобильном — ОТДЕЛЬНОЙ кнопкой в теле, а не в шапке: шапки там нет,
             а загрузка файла с телефона — ровно то, ради чего приложение и открывают в дороге. -->
        <B24Button
          v-if="isBitrixMobile && !isLauncher"
          :icon="UploadFileIcon"
          color="air-primary"
          size="md"
          label="Загрузить выписку"
          block
          @click="openImport"
        />

        <!-- Настройки прочитать не удалось: говорим именно это и рабочий экран НЕ прячем (#705).
             Отдельная строка, а не ветка `v-if`/`v-else-if` с вердиктом: она сообщает о нашем
             незнании, а список операций и полоса статуса от настроек не зависят вовсе. -->
        <B24Alert
          v-if="settingsFailed"
          color="air-primary-alert"
          :title="SETTINGS_LOAD_FAILED_TITLE"
          description="Показаны значения по умолчанию. Обновите страницу — если не помогает, попробуйте позже."
          class="mb-5"
          data-testid="settings-load-failed"
        />

        <!-- App not configured yet (no notification chat chosen). Admins get a call-to-action
           with a shortcut to the settings; everyone else is told an admin is setting it up. -->
        <template v-if="showSetupBanner">
          <B24Alert
            v-if="isAdmin"
            color="air-primary-warning"
            title="Приложение не настроено"
            description="Выберите чат для уведомлений в настройках — после этого приложение начнёт присылать операции и записывать их в CRM."
            class="mb-5"
          />
          <B24Button
            v-if="isAdmin"
            label="Открыть настройки"
            color="air-primary"
            class="mb-5"
            @click="openSettings"
          />
          <B24Alert
            v-else
            color="air-secondary-accent"
            title="Приложение ещё настраивается"
            description="Администратор портала завершает настройку. Импорт выписок станет доступен после этого."
            class="mb-5"
          />
          <B24Card
            v-if="!previewMode && recentLoaded && activityMetricsLoaded && !activityMetricsFailed"
            class="w-full mb-5"
            data-testid="activity-import-summary"
          >
            <h2 class="text-lg font-semibold">
              Сводка импорта
            </h2>
            <p class="mt-2">
              {{ activitiesCreated === null ? 'Нет данных о созданных делах' : `Создано дел: ${activitiesCreated}` }}
            </p>
            <p class="mt-2 text-sm text-(--ui-color-base-3)">
              Накопительные счётчики с последнего сброса; выбранный период на них не влияет. При сбое записи счётчики могут быть неполными.
            </p>
          </B24Card>
          <B24Alert
            v-if="!previewMode && recentLoaded && activityMetricsFailed"
            color="air-primary-warning"
            title="Не удалось загрузить сводку импорта"
            class="w-full mb-5"
          />
        </template>

        <!-- Real operations view (empty until the backend feed, #5). Shown once settings are
           ready and the app is configured; hidden while unconfigured (setup banner) or while
           the in-portal settings fetch is still resolving (avoids a flash either way). -->
        <template v-else-if="settingsReady">
          <!-- ⚠ Полоса статуса и карточка доработок живут СНАРУЖИ ветки «есть операции»: список
               в портале пуст до бэкенд-фида (#5), и внутри неё они не показались бы НИКОГДА —
               то есть настроенный портал остался бы и без статуса импорта, и без кнопки
               «Проверить настройки», ради которой полоса и заведена. -->
          <div class="flex flex-col lg:flex-row items-start justify-between gap-4">
            <!-- ⚠ Период — В ЗАГОЛОВКЕ сводки, а не только над списком ниже: задача заведена ровно
                 потому, что числа над списком были «за неизвестно что», и селектор без подписи
                 ЗДЕСЬ оставил бы дефект на месте, добавив ощущение, что он исправлен. -->
            <ImportStatsChart
              v-if="items.length"
              :items="items"
              :title="`Сводка по операциям ${periodCaption}`"
              :note="recentTruncated ? `Показаны не все: в периоде ${totalLabel}, портал отдал последние ${recentOps.length}.` : ''"
              class="w-full"
            />
            <B24Card
              v-if="!previewMode && recentLoaded && (items.length === 0 || activitiesCreated !== null) && activityMetricsLoaded && !activityMetricsFailed"
              class="w-full"
              data-testid="activity-import-summary"
            >
              <h2 class="text-lg font-semibold">
                Сводка импорта
              </h2>
              <p class="mt-2">
                {{ activitiesCreated === null ? 'Нет данных о созданных делах' : `Создано дел: ${activitiesCreated}` }}
              </p>
              <p class="mt-2 text-sm text-(--ui-color-base-3)">
                Накопительные счётчики с последнего сброса; выбранный период на них не влияет. При сбое записи счётчики могут быть неполными.
                Суммы и список операций могут быть доступны в реестре «Платежи».
              </p>
            </B24Card>
            <B24Alert
              v-if="!previewMode && recentLoaded && activityMetricsFailed"
              color="air-primary-warning"
              title="Не удалось загрузить сводку импорта"
              class="w-full"
            />
            <!-- На телефоне карточка статуса — ПЕРВОЙ (макет #795): сводка длинная, и ответ на «живо
                 ли» уезжал бы за экран. -->
            <div
              v-if="showStatusCard"
              class="order-first w-full lg:order-none lg:max-w-105 shrink-0 flex flex-col gap-4"
            >
              <!-- Карточка статуса (#795): последний импорт · период опроса · что сделать. -->
              <ImportStatusCard
                :status="status"
                :setup="setupFacts"
                :can-open-settings="canOpenSettings"
                :can-poll="canPoll"
                @open-settings="openSettings"
                @polled="refreshDashboard"
              />
            </div>
          </div>
          <!-- Пустой старт (#795): импорта не было и подключать нечего (или не-админу не видно) —
               вместо «Ещё не запускалась» два действия. «Подключить банк» — только админу:
               не-админа настройки встретили бы отказом. -->
          <B24Alert
            v-if="showEmptyStart && chatMissing && canOpenSettings"
            color="air-primary-warning"
            title="Не выбран чат уведомлений"
            description="Без него приложение не может сообщить об оплате."
            :actions="[{ label: 'Выбрать чат', color: 'air-secondary-no-accent', size: 'sm', onClick: () => { void openSettings() } }]"
            orientation="horizontal"
            data-testid="empty-chat-warning"
          />
          <B24Card
            v-if="showEmptyStart"
            data-testid="empty-start"
          >
            <div class="flex flex-col items-center py-6 text-center">
              <h2 class="text-lg font-semibold">
                Операций пока нет
              </h2>
              <!-- Не-админу «подключите банк» не говорим: подключать ему нельзя, совет вёл бы в отказ. -->
              <p class="mt-1 max-w-md text-sm text-(--ui-color-base-3)">
                {{ canOpenSettings
                  ? 'Подключите банк, и выписка будет приходить сама. Или загрузите файл выписки вручную.'
                  : 'Операции появятся после первого импорта. Файл выписки можно загрузить вручную.' }}
              </p>
              <div class="mt-4 flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
                <B24Button
                  v-if="canOpenSettings"
                  :icon="SettingsIcon"
                  label="Подключить банк"
                  color="air-primary"
                  class="min-h-11 justify-center sm:min-h-0"
                  data-testid="empty-connect-bank"
                  @click="openSettings"
                />
                <B24Button
                  :icon="UploadFileIcon"
                  label="Загрузить выписку"
                  :color="canOpenSettings ? 'air-secondary-accent' : 'air-primary'"
                  class="min-h-11 justify-center sm:min-h-0"
                  data-testid="empty-upload"
                  @click="openImport"
                />
              </div>
            </div>
          </B24Card>
          <!-- Operations, styled like the "Последние операции" view. При пустом старте карточка
               списка не рисуется: пустой список под «Операций пока нет» повторял бы то же самое. -->
          <B24Card v-if="!showEmptyStart">
            <template #header>
              <div class="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <h2
                  class="font-semibold"
                  data-testid="operations-heading"
                >
                  Операции
                </h2>
                <!-- ⚠ Подпись периода — не украшение: без неё список и сводка над ним не отвечают
                     на первый вопрос бухгалтера «а это за какой срок?». -->
                <span class="text-xs text-(--ui-color-base-3)">{{ periodCaption }}</span>
              </div>
            </template>

            <!-- Период показа (#42) и направление — сегментами в одну строку (#805). Отбор периода
                 идёт по ДАТЕ ОПЕРАЦИИ, а не по времени записи. -->
            <div class="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
              <SegmentedControl
                :options="OPERATION_PERIOD_PRESETS"
                :model-value="period"
                group-label="Период показа операций"
                @select="(v: string) => setPeriod(v as OperationPeriodPreset)"
              />
              <SegmentedControl
                :options="chips"
                :model-value="filter"
                group-label="Направление операций"
                @select="(v: string) => setFilter(v as Filter)"
              />
            </div>
            <!-- Реквизит (#805): только когда в загруженном списке больше одного нашего счёта. -->
            <div
              v-if="accountOptions.length"
              class="mt-3 flex items-center gap-2"
              data-testid="account-filter"
            >
              <span class="shrink-0 text-xs text-(--ui-color-base-3)">Реквизит:</span>
              <SegmentedControl
                :options="[{ value: '', label: 'Все' }, ...accountOptions.map(o => ({ value: o.value, label: o.label }))]"
                :model-value="accountFilter"
                group-label="Наш счёт"
                class="min-w-0"
                @select="setAccount"
              />
            </div>
            <B24FormField
              v-if="period === 'custom'"
              label="Свой период"
              hint="Нужны обе границы — иначе запрос ушёл бы за весь реестр"
              class="mt-3 max-w-90"
            >
              <DayRangeField
                v-model:from="customFrom"
                v-model:to="customTo"
              />
            </B24FormField>
            <div aria-live="polite">
              <B24Alert
                v-if="periodReversed"
                color="air-primary-alert"
                title="Начало периода позже конца"
                description="Поправьте границы — до этого список не обновляется."
                class="mt-3"
              />
              <!-- ⚠ Отказ обязан быть ВИДЕН: список при нём очищается, и без сообщения пустой экран
                   под подписью периода читался бы как «за этот срок платежей не было». -->
              <B24Alert
                v-else-if="recentError"
                color="air-primary-alert"
                title="Не удалось загрузить операции"
                :description="recentError"
                class="mt-3"
              />
              <!-- Портал отдаёт фиксированную страницу реестра: длинный период в неё не влезает, и
                   молчать об этом нельзя — иначе сводка выдаёт обрезок за весь период. Обрезку
                   считает СЕРВЕР по сырой странице (маппер отбрасывает битые элементы, и сравнение
                   с длиной списка объявляло бы обрезку там, где её нет). -->
              <p
                v-else-if="recentTruncated"
                class="mt-3 text-xs text-(--ui-color-base-3)"
              >
                В периоде {{ totalLabel }} — загружены последние {{ recentOps.length }}. Более короткий срок покажет остальные; весь реестр целиком — в смарт-процессе «Платежи».{{ accountOptions.length ? ' Фильтр по реквизиту отбирает только из загруженных.' : '' }}
              </p>
            </div>

            <!-- Column header -->
            <div class="mt-4 flex items-center justify-between border-b border-(--ui-color-design-tinted-na-stroke) pb-2 text-xs text-(--ui-color-base-3)">
              <span>Контрагент и назначение</span>
              <span data-testid="amount-header">{{ headerCurrency ? `Сумма, ${headerCurrency}` : 'Сумма' }}</span>
            </div>

            <!-- `reserve-rows` держит высоту страницы: последняя страница короче, и без резерва
                 кнопки пагинации прыгали вверх под курсором. -->
            <!-- ⚠ Пустое состояние называет ПЕРИОД: умолчание «появятся после первой
                 синхронизации» на портале с полугодом импорта читается как поломка, хотя причина —
                 выбранный срок. Пока грузим — молчим о причинах вовсе. -->
            <OperationList
              :items="paged"
              :currency-in-header="headerCurrency !== ''"
              :reserve-rows="shown.length > perPage ? perPage : 0"
              :empty-title="recentLoading ? 'Загружаем…' : (status.state === 'never' ? '' : 'За выбранный период операций нет')"
              :empty-hint="recentLoading ? 'Спрашиваем портал за выбранный период.' : (status.state === 'never' ? '' : `Показано ${periodCaption}. Выберите срок длиннее, если ждёте более ранние операции.`)"
            />

            <!-- Пагинация с подписью «1–10 из N» (#805). N — загруженное: при обрезке страницей
                 реестра выше уже сказано, что в периоде больше. -->
            <div
              v-if="shown.length"
              class="mt-4 flex flex-wrap items-center justify-between gap-2"
            >
              <span
                class="text-xs text-(--ui-color-base-3)"
                data-testid="page-caption"
              >{{ pageCaption }}</span>
              <B24Pagination
                v-if="shown.length > perPage"
                v-model:page="page"
                :total="shown.length"
                :items-per-page="perPage"
                :b24ui="{ item: 'min-h-11 sm:min-h-0', first: 'min-h-11 sm:min-h-0', prev: 'min-h-11 sm:min-h-0', next: 'min-h-11 sm:min-h-0', last: 'min-h-11 sm:min-h-0' }"
              />
            </div>
          </B24Card>
        </template>
      </template>

      <template #footer>
        <BuildFooter
          app
          dev-link
        />
      </template>
    </B24DashboardPanel>
  </InPortalGate>
</template>
