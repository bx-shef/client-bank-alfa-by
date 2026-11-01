/** Single source of truth for the landing copy — used by both app.vue (SEO/head)
 * and index.vue (visible hero), so the title/description can't drift apart.
 * Content follows issue #110 (marketing brief) verbatim. */
export const LANDING_TITLE = 'Импорт выписки клиент-банка в Bitrix24'
/**
 * Описание ДЛЯ ВЫДАЧИ — короткое (#425).
 *
 * Короткое намеренно: на странице под hero свой абзац (`LANDING_HERO.lead`), а в
 * `<meta name="description">` практический предел ~150–160 символов, и всё сверх обрезается на
 * полуслове. Раньше в мету уходил тот же 265-символьный текст — в выдаче он выглядел оборванным.
 * Длину стережёт тест.
 */
export const LANDING_META_DESCRIPTION
  = 'Выписка Альфа-Банка Беларуси и Приорбанка в Bitrix24: контрагент, оплата, стадии и уведомления — онлайн или файлом.'

/** Hero лендинга v2 (#801, макет docs/design/v2/bankimport-landing.html). Заголовок разбит на две
 *  части: вторая рисуется перелив-текстом. `LANDING_TITLE` остаётся заголовком для выдачи (SEO). */
export const LANDING_HERO = {
  eyebrow: 'Приложение для Битрикс24',
  titleLead: 'Оплаты из Альфа-Банка и Приорбанка',
  titleAccent: 'сами появляются в CRM',
  lead: 'Платёж находит компанию и счёт, менеджер получает сообщение в чат. Бухгалтеру не нужно ничего переносить руками.',
  installCta: 'Установить из Маркета',
  demoCta: 'Попробовать на своей выписке',
  otherBanks: 'Другие банки и 1С — через файл выписки.'
} as const

/** Иллюстрация пути платежа в hero: выписка → карточка компании → чат. ⚠ Данные СИНТЕТИЧЕСКИЕ
 *  (компания и сумма выдуманы) — это схема, а не выписка клиента. */
export const LANDING_FLOW: readonly { title: string, text: string, badge?: string }[] = [
  { title: 'Альфа-Банк · поступление', text: 'ООО «Бизнес-Центр» · Оплата по счёту СЧ-1002', badge: '+18 450,00 BYN' },
  { title: 'Карточка компании', text: 'Дело «Оплата получена» · Счёт СЧ-1002 → Оплачен', badge: 'записано' },
  { title: 'Чат «Оплаты»', text: 'Поступила оплата 18 450,00 BYN от ООО «Бизнес-Центр»' }
]

/** «Выписка — под вашим контролем» (макет, блок безопасности). Только проверяемые утверждения. */
export const LANDING_SECURITY: readonly LandingFeature[] = [
  { title: 'Только чтение', description: 'Приложение читает выписку и не создаёт платежей в банке.' },
  { title: 'Ключ у владельца счёта', description: 'Доступ к банку подтверждает владелец счёта. Администратор портала ключ банка не видит.' },
  { title: 'Отключение в один клик', description: 'Доступ к счёту отключается в настройках приложения.' },
  { title: 'Демо без сервера', description: 'Файл в демо разбирается прямо в браузере и никуда не отправляется.' }
]

/** Блок кейса (макет «Дистрибьютор»). ⚠ Цифр и результатов здесь НЕТ намеренно: в макете они
 *  помечены «сверить», реальный кейс владелец добавит позже. Пока — честная заглушка. */
export const LANDING_CASE = {
  eyebrow: 'На практике',
  title: 'Дистрибьютор, два счёта в двух банках',
  text: 'Подробный разбор внедрения с цифрами готовим вместе с клиентом и опубликуем здесь. Хотите такой же результат у себя — оставьте заявку.',
  chatTitle: 'Чат «Оплаты»',
  chatText: 'Сообщение о каждом поступлении — в рабочем чате портала.'
} as const

/** «Приложение и внедрение» (макет, цены). Сумм нет: тариф — в карточке Маркета. */
export const LANDING_PRICING = {
  title: 'Приложение и внедрение',
  app: { tag: 'Приложение', title: 'По подписке Маркета Битрикс24', text: 'Тариф — в карточке приложения в Маркете.' },
  service: { tag: 'Отдельная услуга', title: 'Внедрение и доработка', text: 'Настройка под ваши процессы, другие банки, свой сервер — по заявке.', cta: 'Оставить заявку' }
} as const

/** Bitrix24 Market listing code (slug) — the single source of truth reused by the
 *  landing promo URL and the in-portal «оцените приложение» modal (marketDetailPath). */
export const LANDING_MARKET_CODE = 'shef.bankimport'

/** Marketplace listing (import-only hook). */
export const LANDING_MARKET_URL = `https://www.bitrix24.ru/apps/app/${LANDING_MARKET_CODE}/`

/** Copy for the «Приложение для Bitrix24» promo card (→ <AppInBitrixCard>). Agreed
 * with the owner and mirrored in docs/POSITIONING.md. The card links to the free
 * Marketplace listing (LANDING_MARKET_URL) and carries a mobile QR of it. */
export const LANDING_MARKET_PROMO = {
  eyebrow: 'Приложение для Bitrix24',
  title: 'Импорт выписки прямо в Bitrix24',
  text: 'Выписка из клиент-банка попадает в CRM автоматически: контрагент, оплата, стадии сделки, уведомления — не выходя из портала.',
  cta: 'Открыть в Маркете Bitrix24'
} as const

/** Browser-tab title for an in-portal page: "<section> — <app name>". Keeps the
 * brand suffix in one place so per-page `useHead` titles can't drift. */
export function pageTitle(section: string): string {
  return `${section} — ${LANDING_TITLE}`
}

// ⚠ `ogImageUrl` переехал в `app/utils/seo.ts` (#425) и изменил поведение. Здесь он возвращал
// ОТНОСИТЕЛЬНЫЙ `/og.png` при пустом `siteUrl` — «нормально для локального превью», но в проде
// переменная сборки не доехала, и ссылку месяцами шарили без картинки: скрейперы относительные
// пути не резолвят. Новая версия абсолютна всегда. Держать здесь одноимённую функцию нельзя ещё и
// технически: `app/utils/**` авто-импортится в один неймспейс, и два экспорта конфликтуют.

/** Year the project started — left edge of the footer copyright range. */
export const START_YEAR = 2026

/** «Боль → результат» pair (section 2). */
export interface PainResult {
  before: string
  after: string
}

export const LANDING_PAIN_RESULT: PainResult = {
  before: 'бухгалтер вручную переносит платёжки из клиент-банка и сверяет, кто оплатил.',
  after: 'выписка загружается сама, платёж привязывается к контрагенту и попадает в вашу CRM, а ответственный менеджер сразу видит поступление в чате.'
}

/** A numbered step in «Как это работает» (section 3). */
export interface LandingStep {
  step: string
  title: string
  text: string
}

export const LANDING_STEPS: readonly LandingStep[] = [
  {
    step: '01',
    title: 'Забираем выписку',
    text: 'Онлайн из Альфа/Приора (портал может быть в любой стране) или файлом любой стандартной выгрузки (клиент-банк, 1С).'
  },
  {
    step: '02',
    title: 'Находим контрагента',
    text: 'По расчётному счёту автоматически подтягивается компания в CRM.'
  },
  {
    step: '03',
    title: 'Отражаем платёж',
    text: 'Платёж привязывается к сделке / счёту / заказу и уведомляет ответственного менеджера в чат. Автоматическое закрытие настраивается под ваши процессы.'
  }
]

/** A single selling point shown on the landing page («Почему мы», section 4). */
export interface LandingFeature {
  title: string
  description: string
}

/** Static content for the landing — the app's value props. */
export const LANDING_FEATURES: readonly LandingFeature[] = [
  {
    title: 'Онлайн-доступ к белорусским банкам',
    description: 'Читаем выписку Альфа-Банка Беларусь и Приорбанка онлайн — портал Bitrix24 может быть в любой стране. Плюс файлы клиент-банк и 1С.'
  },
  {
    title: 'Поддержим ваш формат',
    description: 'Нужного формата нет — пришлите образец выписки, и мы добавим поддержку. Главное, чтобы формат был распространённым.'
  },
  {
    title: 'Обработка под ваши процессы',
    description: 'Не коробочный импорт «как получится», а обработка под ваши регламенты: распределение оплат, стадии, уведомления, исключения. Приходы и расходы, а не только поступления.'
  },
  {
    title: 'Контрагент по расчётному счёту',
    description: 'Компания в CRM находится по номеру счёта из выписки — работает для белорусских компаний, где нет КПП.'
  },
  {
    title: 'Внедряем в ваш контур',
    description: 'Берём ваш git, ставим на ваш сервер, настраиваем что нужно. Данные и доступы к банку не уходят наружу — без зависимости от чужого облака.'
  },
  {
    title: 'Для компаний из РФ с бизнесом в РБ',
    description: 'Проверяйте платежи ваших белорусских офисов прямо в своём Bitrix24 — движение по счетам «дочки» в единой CRM.'
  }
]

/** «Попробуйте сами» demo block — attach a file / run a bank sandbox sample and
 *  see what the app extracts. Copy is intentionally simple (owner refines later). */
export const LANDING_DEMO = {
  title: 'Попробуйте на своей выписке',
  subtitle: 'Прикрепите файл выписки клиент-банка — прямо в браузере покажем, что мы из неё вытащим: операции, контрагентов, суммы и распознанные номера счетов/заказов.',
  note: 'Разбор идёт локально в браузере — сам файл не загружается на наши серверы. Это демонстрация: на боевом портале те же данные автоматически уходят в вашу CRM.',
  /** Dropzone hint (references the file cap in the component). */
  hint: 'Файл разбирается прямо в браузере — сам файл не загружается на сервер.',
  /** Privacy warning shown near the dropzone: think about what you upload. */
  privacyWarning: 'Подумайте, что загружаете: для примера хватит тестовой или обезличенной выписки. Демо показывает разобранные данные на экране — не раскрывайте лишнюю чувствительную информацию (реальные счета, суммы, контрагентов).',
  /** Mandatory custom-dev message under the demo (owner-required). */
  customDev: 'Это только демонстрация разбора. Реальную обработку — привязку к сделкам, стадии, уведомления и поддержку любого вашего формата — дорабатываем под ваши процессы и разворачиваем на вашем сервере: ваш git, ваш контур, как вам нужно.',
  /** CTA label for the custom-dev message (scrolls to the brief form). */
  customDevCta: 'Обсудить доработку',
  /** Shown when a file could not be parsed at all. */
  parseError: 'Не удалось разобрать файл. Ожидается стандартная выписка клиент-банка: 1CClientBankExchange, «***** ^Type=», звёздочный «*0*…» (Паритетбанк), CSV-выгрузка Приорбанка / Альфа-Банка или PDF МБАНКа / Бакай Банка.',
  /** Shown when a file parsed but held no operations. */
  noOperations: 'В файле не найдено операций.'
} as const

/** Online bank-connection info cards shown in the demo section (replace the old
 *  interactive sandbox buttons). Pure content — accent maps to styles in index.vue. */
export interface BankConnect {
  name: string
  tag: string
  text: string
  accent: 'cyan' | 'green'
}

export const LANDING_BANK_CONNECT: readonly BankConnect[] = [
  {
    name: 'Альфа-Банк Беларусь',
    tag: 'Онлайн · автоматически',
    text: 'Выписка по счетам приходит в Bitrix24 автоматически — без файлов и ручной выгрузки. Портал может быть в любой стране.',
    accent: 'cyan'
  },
  {
    name: 'Приорбанк',
    tag: 'Онлайн · автоматически',
    text: 'Операции по счетам подтягиваются в Bitrix24 автоматически через Open Banking. Приход и расход — сразу в CRM.',
    accent: 'green'
  }
]

/** Downloadable sample statements for the demo — the user grabs one and uploads it
 *  (or loads it in one click). Served from public/samples/ as-is — ⚠ кодировка у примеров РАЗНАЯ
 *  (звёздочный пример в CP866), поэтому файл читается байтами, а не как текст. */
export interface DemoSample {
  label: string
  url: string
  name: string
}

export const LANDING_DEMO_SAMPLES: readonly DemoSample[] = [
  // ⚠ Формат назван у ОБОИХ чипов банка, и пара стоит рядом (находка ревью). «Альфа-Банк» против
  // «Альфа-Банк CSV» выбрать нельзя: про свой файл человек слова «CSV» чаще всего не знает (в
  // интернет-банке кнопка называется «Выгрузить»), а у второго чипа формат не назван вовсе — и
  // два чипа одного банка, разнесённые по краям списка, читаются как разные банки.
  { label: 'Альфа-Банк (текст)', url: '/samples/vypiska-alfa.txt', name: 'vypiska-alfa.txt' },
  { label: 'Альфа-Банк (CSV)', url: '/samples/vypiska-alfa-csv.csv', name: 'vypiska-alfa-csv.csv' },
  { label: 'Приорбанк (текст)', url: '/samples/vypiska-prior.txt', name: 'vypiska-prior.txt' },
  { label: 'Приорбанк (CSV)', url: '/samples/vypiska-prior-csv.csv', name: 'vypiska-prior-csv.csv' },
  { label: 'Паритетбанк', url: '/samples/vypiska-paritet.txt', name: 'vypiska-paritet.txt' },
  { label: '1С', url: '/samples/vypiska-1c.txt', name: 'vypiska-1c.txt' }
]

/** «Интеграторам Bitrix24» block (section 5). */
export const LANDING_INTEGRATORS
  = 'Забирайте коннектор белорусских банков в свой арсенал: ставьте клиентам сами, а установку в контур клиента и настройку под процессы отдавайте нам — работаем субподрядом.'

/** Banks/formats chips shown under the hero. */
export const LANDING_FORMATS: readonly string[] = [
  'Альфа-Банк Беларусь',
  'Приорбанк',
  'Паритетбанк',
  'клиент-банк',
  '1С',
  'ваш формат — по запросу'
]

/**
 * Render a copyright span: a single year, or a `start–current` range when the
 * project has been running for more than one calendar year.
 */
export function copyrightYears(startYear: number, currentYear: number): string {
  return currentYear > startYear ? `${startYear}–${currentYear}` : `${startYear}`
}
