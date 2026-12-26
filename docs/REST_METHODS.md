# Реестр методов Bitrix24 REST (что и где используем)

> Last reviewed: 2026-12-26

Единый учёт **всех** вызовов Bitrix24 REST в приложении: метод, его **версия/поколение**,
scope, транспорт (фрейм-SDK или серверный OAuth), файл-владелец, можно ли батчить, статус
(актуален / есть замена), назначение. Держим синхронно с кодом — при добавлении/замене метода
правим таблицу. Цель: быстро видеть поверхность интеграции и точечно мигрировать, когда Bitrix
депрекейтит метод.

> **Границы документа.** Только Bitrix24 REST. Банковский OAuth (Альфа `app/utils/alfaOauth.ts`,
> Приор `app/utils/priorOauth.ts` и dev-скрипты) — **не** Bitrix, сюда не входит (см. `docs/ALFA_API.md`,
> `docs/PRIOR_API.md`).

> **Про «версии».** Единого «REST v2/v3» у Bitrix нет — версионирование **помодульное и
> неровное**. Поэтому колонка «Поколение» — про сам метод, а не про API в целом:
> - **classic** — исторические методы (`crm.*`, `app.option.*`, `event.*`, `app.info`, `scope`) —
>   актуальны, массово используются, замен пока нет;
> - **im** — текущее поколение чат-методов модуля `im` (`im.message.add`, `im.recent.list`,
>   `im.search.chat.list`); старое поколение помечено в доке как «для предыдущей версии чата».
>   («im» здесь — наш ярлык поколения, не официальный термин Bitrix);
> - **v2-метод** — там, где Bitrix явно выпустил `*.v2.*` и депрекейтит старое (напр. `imbot.v2.*`);
>   например, для бота используются методы `imbot.v2.*`.
>
> Отдельно — **версия транспорта SDK** (`@bxshefby/b24jssdk`): фрейм-вызовы идём через
> `actions.v2.batch.make` / `actions.v2.call.make` (SDK 3.x). Это версия **обёртки вызова**, не метода
> (имя `actions.v2` не обозначает версию установленного пакета). Не путать с «поколением метода» выше.

### Возможность идемпотентной записи REST v3 (#661)

26 декабря 2026 года на тестовом облаке `b24-78941z.bitrix24.ru` проведена проба
GET без авторизации. Общие методы `crm.activity.todo.add`, `crm.item.add`,
`crm.item.list` и `crm.type.add` ответили HTTP 404
`BITRIX_REST_V3_EXCEPTION_METHODNOTFOUNDEXCEPTION`. В
[актуальной документации CRM REST 3.0](https://apidocs.bitrix24.ru/api-reference/crm/rest-v3/activities/crm-entity-activity-todo-add-rest-v3.html)
найдены отдельные методы для типа сущности. Методы `crm.company.activity.todo.add`,
`crm.deal.activity.todo.add`, `crm.lead.activity.todo.add`, `crm.contact.activity.todo.add`
ответили HTTP 401 `BITRIX_REST_V3_EXCEPTION_ACCESSDENIEDEXCEPTION`; так же ответил
контрольный `tasks.task.list`.

Авторизованный POST проверен через SDK 3.6.0 под администратором тестового облака:

- два последовательных запроса `crm.company.activity.todo.add` с одинаковым ключом и телом
  создали два разных дела (84, 86); вызов с тем же ключом и изменённым телом тоже успешен;
- в отдельном повторном опыте request interceptor подтвердил одинаковый заголовок в конфигурации обоих запросов
  Idempotency-Key в обоих POST; портал вновь создал два дела (90, 92);
- в обоих ответах второго опыта отсутствует возвращённый ключ, признак replay — false;
- независимый контроль через HTTP POST по документированному URL с Bearer-авторизацией (без SDK): обе строки имеют одинаковые ключ и тело, ответы HTTP 200 с разными ID 94 и 96; echo/replay отсутствуют.
- синтетические компании и все семь созданных дел удалены после прогона.

[Документация REST 3.0](https://apidocs.bitrix24.ru/api-reference/rest-v3.html#повторный-вызов-без-дублей)
описывает возврат сохранённого ответа и отказ при изменении тела. На тестовом портале
измеренный результат этому не соответствует. #661 остаётся приоритетной задачей:
перенос записи на REST v3 допускается после воспроизводимого подтверждения серверной
идемпотентности. Существующие транспорт, маркеры дедупликации и политика повторов сохранены.
Боевые порталы не использовались.

## Серверные вызовы (backend, OAuth-токен портала)

Идут **целиком через jssdk-транспорт** (`@bxshefby/b24jssdk`, `server/utils/b24Sdk.ts`) — сырой
`$fetch`-`callRest` ретайрнут (миграция #191/«всё на jssdk»). Два входа:
- **`crm-sync`** — per-portal `B24OAuth` из сохранённого токена (SDK-резолвер `portalSdkResolver.ts`,
  пер-JOB мемоизация клиента = один rate-limiter-бакет + один token-load на джобу);
- **UI-фрейм-роуты** (`settings`/`chat-settings`/`chat-search`/`import`/`import/status`/`import/batch`/`metrics*`) —
  `liveDeps.frameRestCall` → `makeFrameRestCall` (тот же SDK по фрейм-access-токену, за SSRF-гейтом
  `assertPortalHost`; refresh-токена нет — фрейм-токен свежий, рефреш не нужен).

`server/utils/b24Rest.ts` теперь несёт **только SSRF-гейт** (`assertPortalHost`, #149). SSRF-гейт
`isAllowedPortalHost` (allowlist хоста), rate-limiter и реактивный ретрай `expired_token` — общие для
обоих входов (у SDK). Личность серверных `crm-sync`-вызовов — **пользователь, установивший приложение**
(владелец сохранённого refresh-токена); фрейм-роуты действуют личностью вызывающего оператора (его
фрейм-токен). Права важны для `im.*` (см. ниже).

| Метод | Поколение | Scope | Файл-владелец | Батч | Статус / замена | Назначение |
|-------|-----------|-------|---------------|------|-----------------|------------|
| `app.option.get` | classic | — (app) | `server/utils/appSettings.ts`, `settingsHandler.ts` | да | актуален | Чтение настроек приложения (per-portal, per-app KV). |
| `app.option.set` | classic | — (app) | `settingsHandler.ts` | да | актуален | Запись настроек приложения (чат-настройки под `SETTINGS_KEY`, #16). **Admin-only (#182):** `handleWriteSetting` гейтит на `profile.ADMIN` (`verifyFrameAdmin`) до записи. |
| `imbot.v2.Bot.register` | **v2** | `imbot` | `app/pages/install.vue`, `server/utils/chatBotSend.ts` | нет | актуален | Регистрация чат-бота приложения (#496). ⚠ Пара `imbot.register`/`imbot.message.add` — УСТАРЕВШЕЕ поколение, в новом коде не использовать. Идемпотентен по `code` (повтор возвращает существующего бота), поэтому зовётся и на установке, и лениво воркером — своего дедупа не нужно. `botToken` под OAuth не шлём (он только для вебхуков), `eventMode` не задаём (умолчание `fetch` — боту, который только шлёт, колбэки не нужны). |
| `imbot.v2.Chat.Message.send` | **v2** | `imbot` | `server/utils/{chatBotSend,chatNotifyWrite,botJoin}.ts` | нет | актуален | Сообщение в чат ОТ ИМЕНИ ПРИЛОЖЕНИЯ (#496). ⚠ **Откат обязателен**: `ACCESS_DENIED` (REST только на коммерческих тарифах) и `BOT_LIMIT_EXCEEDED` — свойства портала клиента, и при них шлём через `im.message.add`. Чат ошибок — единственный канал до бухгалтера, замолчать там нельзя. |
| `imbot.v2.Bot.update` | **v2** | `imbot` | `server/utils/chatBotSend.ts` (+ билдер `app/utils/b24BotRegister.ts`) | нет | актуален | Имя и аватар бота (иконка приложения) — ОТДЕЛЬНЫМ вызовом после регистрации: регистрация идемпотентна и ничего не перезаписывает, а отказ по картинке внутри неё утащил бы весь вызов. Портал, отвергший картинку, не применяет ничего, поэтому отказ повторяется без аватара. |
| `im.chat.user.add` | im | `im` | `server/utils/chatBotSend.ts` (+ билдер `app/utils/b24BotRegister.ts`) | нет | актуален | Вступление бота в ГРУППОВОЙ чат — только по отказу `ACCESS_DENIED` на отправке (бот пишет лишь в чат, где состоит; замерено 2026-09-17), не заранее: вступление нужно раз на чат, а проактивный вызов стоил бы REST на каждое сообщение. В личный диалог не вступает — там членства нет. |
| `pull.application.event.add` | classic | `pull` | `server/utils/bankKeyDeps.ts` (ХРАНИМЫЙ токен, `bank.connected`); фреймом — `app/composables/useSettingsSync.ts` (`reload.options`) | нет | актуален | Событие в канал приложения: экран админа обновляет список подключений, когда владелец счёта ввёл ключ (#19), а открытые формы настроек перечитываются после сохранения. Лучшие усилия, отказ глотается. ⚠ Скоуп `pull` добавлен 2026-09-13 — ре-consent: на порталах, установленных раньше, событие молча не доходит. |
| `crm.requisite.bankdetail.list` | classic | `crm` | `server/utils/{companyLookup,myCompanyRequisites}.ts` | да | deprecated (совместимость REST 2.0) | Точный поиск счёта контрагента в обоих полях `RQ_ACC_NUM` и `RQ_IIK`; для своей компании — прежний порядок. Пагинация и сверка ответа; обратный ход — счета «моих компаний» для предусловия #493 и сверки #494. |
| `crm.type.list` | classic | `crm` | `server/utils/distributionSpProvision.ts` | отдельно | актуален | При настройке читаем страницы типов, находим существующие смарт-процессы по названию и сохраняем `id` и `entityTypeId`. |
| `crm.type.add` | classic | `crm` | `server/utils/distributionSpProvision.ts`, `app/config/distributionSp.ts` | отдельно | актуален | Создаём отсутствующий тип. Сначала реестр платежей, затем связанное распределение. |
| `crm.requisite.preset.list` | classic | `crm` | `server/utils/myCompanyRequisites.ts` | отдельно | актуален | Определяем страну по `PRESET_ID`. При отказе сверка счетов остаётся доступной без страны. |
| `crm.requisite.bankdetail.fields` | classic | `crm` | `server/utils/companyLookup.ts` | отдельно | deprecated | Формальное описание полей банковских реквизитов при подозрении на игнорируемый фильтр; подтверждает, какие поля поддерживаются. |
| `crm.requisite.list` | classic | `crm` | `server/utils/{companyLookup,myCompanyRequisites}.ts` | да | deprecated (совместимость REST 2.0) | По найденным ID реквизитов (`@ID`) определяем тип владельца и компанию; при отсутствии счёта — точный УНП `=RQ_INN`, `ENTITY_TYPE_ID=4`. Обратный ход — компания → её реквизиты (`ENTITY_ID`). |
| `crm.requisite.bankdetail.update` | classic | `crm` | `server/utils/requisiteFix.ts` | фрейм (админ) | актуален | #799: «Исправить в CRM» на сверке — пишет ТО поле (`RQ_ACC_NUM` или `RQ_IIK`), где лежал номер, = точный номер банка без пробелов; ответ обязан быть `result:true`. Только по явному подтверждению, только админ. Scope `crm` уже выдан — ре-consent не нужен. |
| `crm.requisite.bankdetail.add` | classic | `crm` | `server/utils/requisiteFix.ts` | фрейм (админ) | актуален | #799: «Добавить в CRM» — счёт к СУЩЕСТВУЮЩЕМУ реквизиту «моей компании» (`ENTITY_ID`, `COUNTRY_ID` из шаблона реквизита, `NAME`, `RQ_ACC_NUM`); ответ обязан быть числовым id. ⚠ НЕ ЗАМЕРЕНО: payload `bankdetail.add` на живом портале; сохраняет ли `update` с одним полем остальные; есть ли у фрейм-токена админа право ЗАПИСИ в реквизиты «моей компании» (право читать ≠ право писать). Выбор банка (имя/БИК) отложен. `crm.requisite.add` не используем: нужен `PRESET_ID` портала. |
| `crm.item.fields` | classic | `crm` | `server/api/setup-status.get.ts` | отдельно | актуален | Проверяет поля реестра платежей по `entityTypeId` при диагностике настроек. |
| `crm.item.list` | classic | `crm` | `server/utils/{invoiceLookup,companyLookup,itemByIdLookup,paymentLookup,myCompanyRequisites}.ts`, `app/utils/recentOperations.ts` (витрина `/app`) | да | актуален | Поиск смарт-счёта (`entityTypeId=31`) по номеру+компании (#109); фильтр «моей» компании (`entityTypeId=4`, `isMyCompany='Y'`, Этап C); резолв цели **по id+компании** (IDOR-скоуп, `itemByIdLookup`; стратегия `by-id`: invoice-id/deal-id/smart-id); **сделки компании** (`entityTypeId=2`, фильтр `companyId`) для company-пула оплат (`paymentLookup.findCompanyDealPayments`). Поля подтверждены на живом портале. **Витрина «Последние операции» (#5/#36/#42)** — реестр «Платежи» с `select:['*']`, `filter[>=\|<=<UF-поле даты операции>]` и `order` по тому же UF-полю: замерено 2026-08-26, что операторы диапазона по UF типа `date` работают и **включают обе границы**, сортировка по UF — тоже; `total` из конверта отвечает, влез ли период в страницу. **Названия компаний для «куда записано» (#795)** — один вызов на страницу витрины: `entityTypeId=4`, `filter['@id']` (оператор «входит в список» — по примеру в документации метода, на портале не замерено), `select:['id','title']`; лучшие усилия, отказ оставляет строки без имени. **Удаление компании (#817)** — реестр «Платежи» с `filter.companyId`, `select:['id','title','companyId']`, один вызов на событие удаления компании (`companyPaymentLookup.ts`); фильтр по `companyId` реестра на портале не замерен. |
| `crm.status.list` | classic | `crm` | `server/utils/stageLoader.ts` | да | актуален | Справочник стадий → множество «отрицательных» (`SEMANTICS='F'`/`EXTRA.SEMANTICS='failure'`) для фильтра целей (#109). `ENTITY_ID`: инвойс `SMART_INVOICE_STAGE_<catId>`, сделка `DEAL_STAGE`(воронка 0)/`DEAL_STAGE_<catId>`, смарт-процесс `DYNAMIC_<etid>_STAGE_<catId>` (всегда с реальным id категории). Подтверждено вживую: инвойс `DT31_11:D`, сделка `LOSE`/`APOLOGY`, смарт-процесс `DT1032_67:FAIL`. |
| `crm.category.list` | classic | `crm` | `server/utils/negativeStages.ts` | да | актуален | Список воронок (категорий) типа объекта (`entityTypeId`) → ids для перебора стадий (#109). Ответ `result.categories[].id`; дефолтная воронка сделок — `id:0` (`isDefault:'Y'`), валидна для `crm.status.list`. Строит **единый предикат `isNegativeStage`** на весь портал (объединение отрицательных стадий всех воронок инвойсов+сделок), раз на джобу. |
| `crm.item.payment.list` | classic | `crm` | `server/utils/paymentLookup.ts` | нет (`ERROR_BATCH_METHOD_NOT_ALLOWED`) | актуален | Оплаты **известной** сделки (`entityId`+`entityTypeId=2`) → кандидаты `deal-payment` (#109). Ответ — массив **прямо** в `result`; поля `id`/`accountNumber`/`paid`(`Y`/`N`)/`sum`/`currency` подтверждены вживую. Оплаченные (`paid='Y'`) в кандидаты не берём. Метод требует `entityId` (**известную** сделку); company-скоуп в нём не встроить (нет поля `companyId`). Резолв `order-number`/`payment-number` без известной сделки — **company-scoped обходом** `paymentLookup.findCompanyDealPayments` (сделки компании → их оплаты; «сделка проксирует заказ»), а **не** глобальным `sale.*`: `sale.order` не несёт связки со сделкой/компанией (`companyId=null`), привязать к плательщику нельзя (IDOR). **`order-id`** (id заказа, которого нет в crm-оплате) — исключение: `sale.payment.list` по `orderId` даёт id оплат заказа, которые пересекаются с company-пулом (см. ниже, #172). |
| `sale.payment.list` | classic | `sale` | `server/utils/saleLookup.ts` | нет (`ERROR_BATCH_METHOD_NOT_ALLOWED`) | актуален | **`order-id`→оплаты заказа** (#172): фильтр `orderId` → **массив id оплат** (`result.payments[]`, поля `id`/`orderId` подтверждены вживую — `crm.item.payment.list` `orderId` **не** отдаёт). **Список глобальный** (не company-scoped), поэтому вызывающий **обязан** пересечь ids с company-пулом (`filterByPaymentIds`) — это и держит IDOR. Пустой `orderId` → без вызова. |
| `crm.item.payment.pay` | classic | `crm` | `server/utils/allocationMutationWrite.ts` | нет (`ERROR_BATCH_METHOD_NOT_ALLOWED`) | актуален | **Мутация разнесения** (§2, #109): помечает оплату сделки «Оплачено» для цели `deal-payment`. Параметр только `id` (числовой), ответ `{result:true}`. За гейтом `autoDistribute` (default OFF); идемпотентный порядок mutation-before-fact. Подтверждён вживую (`pnpm mutate:test`). |
| `crm.item.update` | classic | `crm` | `server/utils/allocationMutationWrite.ts` (+ билдер `app/utils/allocationMutation.ts`) | нет (`ERROR_BATCH_METHOD_NOT_ALLOWED`) | актуален | **Мутация разнесения** (§2, #109): переводит смарт-счёт (`entityTypeId=31`) на «оплаченную» стадию `allocation.invoicePaidStageId` из настроек для цели `invoice`. Параметры `entityTypeId`/`id`/`fields.stageId`; ответ `{result:{item:{…}}}` (транспорт отдаёт полный конверт, applied-детект различает с `{result:true}` от `payment.pay`). За гейтом `autoDistribute` (default OFF) + непустой стадии (пустая ⇒ инвойс не трогаем). Подтверждён вживую (apply/revert стадии seed-счёта). |
| `crm.automation.trigger.execute` | classic | `crm` | `server/utils/allocationMutationWrite.ts` (+ билдер `app/utils/allocationMutation.ts`) | нет (`ERROR_BATCH_METHOD_NOT_ALLOWED`) | **подключён в hot-path (best-effort, #79); регистрация И firing live-verified** | **Триггер разнесения** (§2, #109): сигнал «деньги пришли» для trigger-целей `deal`/`smart-process`. Параметры **только** `CODE`+`OWNER_TYPE_ID`+`OWNER_ID` (доп. сумму/валюту метод не принимает; сверено с офдок); `OWNER_TYPE_ID`: сделка=2, смарт-процесс=его `entityTypeId`; `CODE` из `allocation.triggerCode` (маска `[a-z0-9.\-_]`). Ответ `{result:true}`. **Требует OAuth-контекста приложения** («Application context required» на webhook) + зарегистрированного `CODE` (`crm.automation.trigger.add` на установке). Проводка в hot-path — `applyTriggerDep`/`worker.ts` за гейтом `autoDistribute`+`triggerCode` (single-shot, best-effort). **Регистрация И firing подтверждены вживую** (`pnpm trigger:test --apply --fire`, `bel.bitrix24.by`: `{result:true}` на сделке `OWNER_TYPE_ID=2` и смарт-процессе). Осталось: реакция правила автоматизации на `CODE` — за админом портала. |
| `crm.documentgenerator.document.list` | classic | `documentgenerator` | `server/utils/documentLookup.ts` → `intentResolver.ts`/`worker.ts` | да | актуален | Мост-документ (#109, **wired в hot-path**): `document-number` → **массив** привязанных сущностей `{entityTypeId, entityId}[]` (фильтр `number`, ответ `result.documents[]`; номер **не** уникален по порталу → список). Гард: `doc.number` сверяется с запрошенным. **LIVE-VERIFIED** (`pnpm verify:109` #8): обратный `filter:{number}` работает, `entityTypeId`/`entityId` присутствуют. ⚠ **Live:** портал игнорирует `select` → ответ всегда несёт `*UrlMachine` (access-токен в URL); модуль читает только id-поля, сырой ответ не логируем. Scope **`documentgenerator`** (в `B24_REQUIRED_SCOPES`). Ref недоверенный → `intentResolver` рескоупит каждый по компании через `findCandidateById` (IDOR). |
| `crm.item.add` | classic | `crm` | `server/utils/{distributionLedgerWrite,paymentRegistryWrite}.ts` (+ билдер `app/utils/distributionLedger.ts`) | нет | актуален | Создание элемента смарт-процесса: **носитель платежа** (payment-СП) и **строка распределения** (dist-СП). С #575 носитель — это РЕЕСТР: он пишется на КАЖДУЮ операцию и несёт восемь полей выписки. Ответ `{result:{item:{id}}}`. ⚠ **Замерено 2026-08-22:** метод **молча игнорирует неизвестные UF-ключи** (элемент создаётся, значение отбрасывается, ошибки нет), поэтому СП, созданный версией до #575, продолжает работать без колонок реестра. ⚠ Там же замерено: строковое UF-поле приняло 5000 символов без обрезки, а `enumeration` с инлайновым списком значений НЕ годится (элементы списка не регистрируются, текст сохраняется как `0`). **Ответственный** (`assignedById`, решение владельца 2026-09-29) — служебный пользователь приложения (`ONAPPUSERREADY`), а где его нет — поле не передаётся: по документации метода умолчание — «пользователь, который вызывает метод», то есть владелец хранимого токена (установивший). Ставится только при создании. ⚠ Примет ли метод служебного пользователя и как его покажет карточка — не замерено; отказ создания кодом из документации метода (`CRM_FIELD_ERROR_VALUE_NOT_VALID` или `ACCESS_DENIED`) повторяет запись без поля. |
| `crm.item.get` | classic | `crm` | `server/utils/companyLookup.ts` (`readCompanyResponsible`) → `handlers.ts`/`worker.ts`; `scripts/{todo-activity-test,verify-registry-live}.ts` | нет | актуален | **Ответственный компании-владельца дела** (решение владельца 2026-09-29): `assignedById` компании, в которую пишется дело (клиента, а при фолбэке — моей), — **раз на компанию за прогон** `crm-sync`, не на операцию. По id — без фильтра и без сверки строки; отдаёт карточку ЦЕЛИКОМ (`select` у метода нет). ⚠ На отсутствующую или закрытую компанию БРОСАЕТ (`NOT_FOUND`/`ACCESS_DENIED`) — это обработано: дело уходит без ответственного, а не роняет пачку. Чтение элемента СП обратно в живой проверке реестра (#575). Именно чтение и доказывает, что колонка записалась: `crm.item.add` неизвестный ключ глотает молча, поэтому опечатка в имени поля не падает — значение просто исчезает. |
| `crm.item.details.configuration.get` / `crm.item.details.configuration.set` / `crm.item.details.configuration.forceCommonScopeForAll` | classic | `crm` | `server/utils/distributionSpProvision.ts` (+ билдеры `app/config/distributionSp.ts`) | нет | актуален | Раскладка карточки элемента реестра «Платежи» (#27): `get` со `scope:'C'` — что стоит сейчас (совпало с нашей по разделам и полям ⇒ больше ничего не зовём), иначе `set` со `scope:'C'` — общая раскладка, затем `forceCommonScopeForAll` переводит на неё всех. ⚠ **Замерено на коробке 2026-09-28** (`crm` 26.800.0): имена стандартных полей — имена РЕДАКТОРА карточки (`CLIENT`, `MYCOMPANY_ID`), а не `crm.item.fields` (`COMPANY_ID`/`CONTACT_ID` редактор не знает); `set` имена не сверяет и незнакомое СОХРАНЯЕТ, а карточка его просто не рисует; общая раскладка НЕ перебивает личную — после `set` активный режим пользователя остаётся личным, переводит только `forceCommonScopeForAll`, и он УДАЛЯЕТ личные раскладки этой карточки. Оба вызова — лучшие усилия, исход наружу флагом `cardConfigured`. |
| `userfieldconfig.add` / `userfieldconfig.list` / `userfieldconfig.delete` | classic | `userfieldconfig` | `server/utils/distributionSpProvision.ts` | да (`list`) | актуален | Провижининг пользовательских полей обоих СП: `list` — что уже есть, `add` — только недостающие (самолечение). ⚠ Имя поля и `entityId` берут **тип-id** СП (`CRM_<id>` / `UF_CRM_<id>_<postfix>`), а не `entityTypeId`. ⚠ Scope `userfieldconfig` — отдельное право (#408); у тестового вебхука его нет, поэтому живые проверки провижининга идут только по OAuth. `.delete` — только в дев-пробах, в проде не зовём. |
| `crm.activity.todo.add` | classic | `crm` | `server/utils/todoActivityWrite.ts` (+ билдер `app/utils/todoActivity.ts`) | нет | актуален | Запись операции **универсальным делом** (#495). Ответ `{result:{id}}`. Цвет по направлению, срок, дело НЕ закрывается. ⚠ Маркер `ORIGINATOR_ID`/`ORIGIN_ID` метод **НЕ принимает** — он ставится следующим вызовом. `responsibleId` — ответственный за компанию-владельца (2026-09-29); нет его — параметр не шлём, как раньше. ⚠ Ответственного метод **не проверяет**, сохраняет что дали (код коробки, crm 26.800.0; проба там записала 0), поэтому непригодное значение отсеивается у нас. Автором дела всегда остаётся владелец токена — параметра для автора у метода нет. |
| `crm.activity.add` | classic (помечен устаревшим) | `crm` | `server/utils/todoActivityWrite.ts` (+ билдер `app/utils/legacyActivity.ts`) | нет | запасной путь | **Запасной носитель (#722)** для порталов без `todo.add` (`ERROR_METHOD_NOT_FOUND`). Маркер принимает в том же вызове. `RESPONSIBLE_ID` обязателен: ответственный компании, а без него — владелец токена (`profile`). Тип «Встреча» (годных два — 1 и 2; 3–6 портал отверг) и голая привязка в `COMMUNICATIONS` — по замеру 2026-09-16. |
| `crm.activity.layout.blocks.set` | classic | `crm` | `server/utils/todoActivityWrite.ts` (+ билдер `app/utils/activityBlocks.ts`) | нет | актуален | **Таблица блоков на карточке дела (#729)** — только OAuth (контекст приложения) и только на универсальное дело; после маркера, лучшие усилия, не бросает. Системному делу не ставится: `This activity type is not supported for adding layout blocks` (замерено 2026-09-16). |
| `crm.currency.list` | classic | `crm` | `server/utils/todoActivityWrite.ts`; `scripts/seed-test-b24.mjs` | нет | актуален | Формат валют портала для суммы в заголовке и в блоке дела (#729): раз на портал на процесс, отказ не бросает — сумма тогда подписывается кодом валюты. |
| `crm.activity.get` | classic | `crm` | `scripts/{todo-activity-test,activity-inspect}.ts` | нет | актуален | Только дев-скрипты: живая проверка записи дела читает обратно ответственного, `activity-inspect` показывает владельца и привязки дела. |
| `crm.activity.update` | classic | `crm` | `server/utils/todoActivityWrite.ts` | нет | актуален | Ставит на созданное дело **маркер дедупа** + `DESCRIPTION_TYPE=3` (BB). Одним вызовом, потому что два стоили бы лишнего обращения на каждую операцию. ⚠ Между `todo.add` и этим вызовом дело существует БЕЗ маркера — окно закрыто компенсирующим удалением. |
| `crm.activity.delete` | classic | `crm` | `server/utils/{todoActivityWrite,eraseActivitiesWrite}.ts` | **да** (#576 п.4) | актуален | Сносит дело, которому не удалось поставить маркер: немаркированное дело хуже отсутствующего — дедуп не найдёт его никогда, и повтор положит рядом второе. **Плюс массовое стирание дел приложения** (#576 п.4): пачками до 50 через `batch`. ⚠ Замерено на живом портале 2026-08-22, что метод в БАТЧЕ **разрешён** — пробный вызов вернул ошибку КОМАНДЫ («Activity is not found»), а не `ERROR_BATCH_METHOD_NOT_ALLOWED`. Без этого 400 дел удалялись бы по одному при 2 req/s, то есть три минуты — не в HTTP-запросе, а в очереди. ⚠ Батч останавливается на первой упавшей команде, поэтому «сколько удалено» НЕ считается по отправленным командам, а измеряется разницей `total` до и после. |
| `crm.activity.list` | classic | `crm` | `server/utils/{activityMarkerLookup,eraseActivitiesWrite}.ts` | да | актуален | **Read-before-write дедуп (#259):** поиск дела по маркеру `filter[ORIGINATOR_ID][ORIGIN_ID]` (пара обязательна против ложного матча), `select[ID]` — есть → операция уже внесена, пропускаем. **Плюс перечисление СВОИХ дел для стирания** (#576 п.4, `eraseActivitiesWrite`): тот же `ORIGINATOR_ID` + диапазон `>=DEADLINE`/`<=DEADLINE`, страницы по 50 с `total`. ⚠ Замерено на живом портале 2026-08-22: диапазон по `DEADLINE` работает, `total` приходит — значит «сколько попадёт под удаление» показывается ДО удаления. ⚠ Возвращённый `ORIGINATOR_ID` перепроверяется В ОТВЕТЕ перед удалением: фильтр запроса это наш код, и его ошибка не должна означать удаление чужих дел. |
| `crm.activity.binding.add` / `crm.activity.binding.list` | classic | `crm` | `server/utils/activityBindingsWrite.ts` (+ чистый `app/utils/activityBindings.ts`) | **да** (`add`) | актуален | **Привязки дела к сущностям (#579, шаг 3):** дело несёт РОВНО ОДНУ пару владельца, поэтому связь с элементом реестра платежей, сущностью списания и второй компанией ставится этими вызовами. Поле `BINDINGS` помечено `isReadOnly` — через `crm.activity.update` его не поставить. ⚠ Замерено на живом портале 2026-08-22 (`pnpm verify:bindings --oauth`): **повторная привязка той же пары — ОШИБКА** `ACTIVITY_IS_ALREADY_BOUND`, поэтому после упавшего батча транспорт читает `.list` и ставит только недостающее, а не повторяет вслепую. ⚠ Там же замерено: **привязка к НЕСУЩЕСТВУЮЩЕЙ сущности отвечает `{result:true}`** — «вызов не упал» не доказывает ничего, единственная защита это валидация ссылок в чистом планировщике. ⚠ Пара ВЛАДЕЛЬЦА висит на деле сама, без нашего вызова, — её планировщик исключает. `.list` отвечает строками с ВЕРХНИМ регистром ключей (`ENTITY_TYPE_ID`/`ENTITY_ID`). |
| `im.message.add` | im | `im` | `server/utils/chatNotifyWrite.ts` (единственная точка отправки) | да | актуален | **ОТКАТ** для `imbot.v2.Chat.Message.send` (#496): шлёт от имени владельца токена, когда бот на портале недоступен. Все пять видов сообщений (импорт, ошибка разнесения, цель не найдена, клиент не определён, удаление сущности) идут через `postChatMessage` — маршрут выбирается в одном месте, иначе на одном портале часть сообщений была бы от приложения, а часть от коллеги. |
| `im.dialog.get` | im | `im` | `server/utils/chatSearch.ts` | **нет** | актуален | Название сохранённого чата по `DIALOG_ID` для пикера настроек (иначе в форме виден сырой `chat123`). Зовётся только когда названия нет ни в кэше настроек, ни в списке недавних. ⚠ Вход ограничен маской `chat<N>` (`isChatDialogId`): метод принимает ЛЮБОЙ `DIALOG_ID`, и числовой резолвил бы личный 1-1 диалог, который мы целью не предлагаем. |
| `im.search.chat.list` | im | `im` | `server/utils/chatSearch.ts` | **нет** | актуален | Поиск чата по названию/участникам для пикера (`FIND`≥3, `LIMIT`≤50, `OFFSET`; отдаёт `total`/`next`). |
| `im.recent.list` | im | `im` | `server/utils/chatSearch.ts` | нет | актуален | Дефолтный список пикера — последние групповые чаты (`SKIP_DIALOG=Y`, `OFFSET`/`LIMIT`). |
| `profile` | classic | — | `server/api/bank-support.post.ts` (для поддержки получаем ID, ADMIN, NAME и LAST_NAME), `server/api/import.post.ts`, `server/api/import/status.get.ts`, `server/api/import/batch.get.ts`, `server/api/import/metrics.get.ts`, `server/api/import/metrics-reset.post.ts`, `server/api/bank/send-link.post.ts`, `server/api/bank/accounts.get.ts`, `server/api/bank/disconnect.post.ts`, `server/api/bank/pause.post.ts`, `server/api/bank/set-account.post.ts`, `server/api/bank/matrix.get.ts`, `server/api/setup-status.get.ts`, `server/api/activities/erasable.get.ts`, `server/api/activities/erase.post.ts`, `server/api/app-rating.get.ts`, `server/api/app-rating.post.ts`, `server/api/feedback.post.ts`, `server/utils/settingsHandler.ts`, **`server/utils/subscriptionProbe.ts` (ХРАНИМЫЙ токен, не фрейм)**, **`server/utils/todoActivityWrite.ts` (ХРАНИМЫЙ токен: запасной ответственный системного дела, #722)** | нет | актуален | Валидация фрейм-токена (ручной импорт + `GET /api/import/status` + **итоги конкретных загрузок** `GET /api/import/batch` (#417 — роут ОПРАШИВАЕТСЯ, то есть тот же вектор усиления, что у статуса; закрыт nginx-зоной `import`) + метрики `#78` + отправка приглашения владельцу счёта `POST /api/bank/send-link` + **список/отключение счетов** `GET /api/bank/accounts`, `POST /api/bank/disconnect` (#404, admin-only) + **пауза автоопроса** `POST /api/bank/pause` (#576, admin-only) + **сверка счетов CRM↔банк** `GET /api/bank/matrix` (#494, admin-only) + **экран готовности** `GET /api/setup-status` (#409/#405, admin-only) + попап «оцените приложение» `GET/POST /api/app-rating` + канал обратной связи `POST /api/feedback` + **запись настроек** `chat-settings.post` через `verifyFrameAdmin`, #182 + **сброс метрик** `metrics-reset.post` (admin-only, #182 паритет)): успех доказывает, что токен принадлежит этому порталу (иначе B24 отвергает), блокирует спуфинг `X-B24-Domain`, + даёт id пользователя-инициатора **и флаг `ADMIN`** (базовый scope) — для гейта админа при отправке приглашения на подключение банка, **записи настроек** (#182: `autoDistribute`/карта распознавания/чат-цели скоуплены на весь портал → только админ) **и сброса метрик**. ⚠ **Транспорт у метода ДВА** (#614): все перечисленные выше, кроме двух помеченных, — фрейм-токен, а `subscriptionProbe.ts` зовёт тот же `profile` на ХРАНИМОМ токене портала, чтобы перед необратимым автоотключением банка переспросить «подписка правда мертва?». Выбран он потому, что есть у ЛЮБОГО портала и не зависит от настройки CRM; запрос идёт с ПУСТЫМИ параметрами намеренно — признак мёртвой подписки текстовый, и наш же текст, вернувшись эхом, подтвердил бы сам себя. Второй вызов на хранимом токене — `todoActivityWrite.ts`: запасной ответственный системного дела (#722), когда у компании своего нет; раз на портал на процесс. |

> **HTTP, не REST-метод:** OAuth-токен портала обновляем на `oauth/token` (endpoint Bitrix
> `oauth.bitrix.info/oauth/token/`) — это не REST-метод транспорта, а прямой запрос к token endpoint.
> Теперь он тоже идёт **через jssdk** (`sdkRefreshTransport` → `B24OAuth.auth.refreshAuth`, `b24Sdk.ts`),
> так что весь исходящий B24-трафик — один транспорт. Единственный его вызыватель — проактивный
> keep-alive-крон (`tokenKeepAlive.ts`→`ensureAccessToken.ts`, #175); вокруг рефреша `ensureAccessToken`
> держит per-portal **advisory-lock** (#35) — его SDK не даёт, поэтому лок остаётся на этом пути (крон
> идемпотентно рефрешит простаивающие порталы, реактивного ретрая-подстраховки у него нет). `b24Oauth.ts`
> оставляет только чистые `buildRefreshBody`/`parseRefreshResponse` (тело/разбор).
>
> **Одно осознанное исключение — install-verify (#162):** `verifyInstallMember.ts` (`rawOauthRefresh`)
> делает **один сырой POST** на тот же `oauth.bitrix.info/oauth/token/` при верификации установки, т.к.
> SDK-рефреш **выбрасывает** `member_id` из ответа, а привязка `member_id`→грант его требует. Хост
> **фиксирован** (не из клиентского ввода → нет SSRF), секреты в теле POST (не в URL), AbortSignal-таймаут,
> обёрнут в `withDependencySpan`. Это единственный сырой Bitrix-запрос; весь прочий B24-трафик — через jssdk.

## Планируется (следующие PR)

| Метод | Поколение | Scope | Назначение |
|-------|-----------|-------|------------|
| `crm.item.payment.add` (+`.product.add`) | classic | `crm` | Создать оплату + привязать товарную позицию (задаёт сумму). Используются в seed-скрипте для реальной оплаты сделки. |
| `sale.payment.update` `PAID=N` | classic | `sale` | **Сторно** оплаты (снятие «Оплачено»). Пока только в dev-скрипте `mutate:test --revert` (восстановление фикстуры); в рантайме приложения — при реализации отмены разнесения (§3). |

> **Важно про scope:** **отмена/удаление оплаченной оплаты** (`sale.payment.update PAID=N`, снятие блокировки «У заказа есть активные оплаты») требует scope **`sale`** — `crm`-only токен получает `insufficient_scope`. Учесть в правах приложения на этапе проводки оплат #109.

_Новые REST-методы добавляем сюда до внедрения, затем переносим наверх._

> **Тонкость идентичности (`im.*`) — важно.** `im.search.chat.list`/`im.recent.list` возвращают
> чаты, доступные **текущему пользователю** токена. Пикер (`/api/chat-search`) сейчас ходит по
> **фрейм-токену** — то есть по личности **оператора**, открывшего настройки. А уведомления шлёт
> воркер **серверным** токеном портала (личность **установщика**, `im.message.add`). Если настройщик
> ≠ установщик и установщик не состоит в выбранном чате — отправка молча не пройдёт (`notifyChat`
> глотает ошибку и логирует). В типовом случае (настраивает админ-установщик) совпадает. **Робастная
> развязка** (слать от имени **зарегистрированного бота**, либо искать/слать одной личностью через
> `member_id`-по-домену) — отдельный шаг; см. `docs/PROCESSING.md` §7 про бота. Ядро `chatSearch.ts`
> к личности нейтрально (работает над любым `RestCall`) — сменить транспорт роута можно точечно.

## Фрейм-вызовы (браузер, `@bxshefby/b24jssdk`, только установка + UI-хром)

Через `useB24()` → `B24Frame`. Личность — текущий пользователь портала в iframe. Данные/настройки
через фрейм **не** тянем (это делает backend по OAuth) — здесь только install-flow и UI-хром окна.

| Метод / вызов | Транспорт SDK | Файл | Назначение |
|---------------|---------------|------|------------|
| `event.bind` / `event.unbind` | `actions.v2.batch.make` | `app/pages/install.vue` (+ билдер `app/utils/b24EventBind.ts`) | Привязка `ONAPPINSTALL`/`ONAPPUNINSTALL` на `…/api/b24/events` (до `installFinish`). `ONAPPUSERREADY` (служебный пользователь, 2026-09-29) — ОТДЕЛЬНЫМ `actions.v2.call.make` и best-effort: незнакомое порталу событие по документации `event.bind` даёт `ERROR_EVENT_NOT_FOUND` (не замерено), и ронять из-за этого установку нельзя. Чужой обработчик этого события, в отличие от двух первых, не снимается. |
| `crm.automation.trigger.add` | `actions.v2.call.make` | `app/pages/install.vue`, `app/utils/b24TriggerRegister.ts` | Регистрация триггера оплаты при установке приложения. |
| `placement.bind` | `actions.v2.call.make` | `app/pages/install.vue`, `app/utils/b24PlacementRegister.ts` | Регистрирует обработчик `REST_APP_URI` для ссылок на экраны. Вне батча, повторная регистрация с `ERROR_PLACEMENT_MAX_COUNT` допустима. |
| `placement.unbind` | только билдер | `app/utils/b24PlacementRegister.ts` | Подготовка снятия обработчика при смене адреса. Установка автоматически его не снимает. |
| `event.get` | `actions.v2.batch.make` | `app/pages/install.vue` | Диагностика: текущие привязки событий. |
| `app.info` | `actions.v2.batch.make` | `app/pages/install.vue` | Диагностика: метаданные приложения. |
| `app.info` и `profile` | REST | `server/utils/licenseFrame.ts` | Сверка приложения и профиля перед управлением лицензией и обращением в поддержку. |
| `scope` | `actions.v2.batch.make` | `app/pages/install.vue` | Диагностика: выданные права. |
| `profile`, `scope` | `actions.v2.call.make` | `app/pages/finish-install.vue`, `app/utils/installGuide.ts` | Проверка администратора и права note перед добавлением справки. |
| `note.collection.add` | `actions.v3.call.make` | `app/utils/installGuide.ts` | Создание базы клиентской версии при наличии права `note`. |
| `note.document.tree.list` | `actions.v3.call.make` | `app/utils/installGuide.ts` | Сверка корневых статей перед добавлением. |
| `note.document.add` | `actions.v3.call.make` | `app/utils/installGuide.ts` | Публикация отсутствующих статей в Markdown. |
| `note.document.content.get` / `note.document.content.edit` | `actions.v3.call.make` | `app/utils/installGuide.ts` | Проверка сохранности Markdown и точная замена поставленного текста. |
| `app.option.get` / `app.option.set` | `actions.v2.call.make` | `app/utils/installGuide.ts` | Номер базы, ID документов и контрольные суммы опубликованных редакций. |
| `imbot.v2.Bot.update` | `actions.v2.call.make` | `app/utils/installGuide.ts` | Аватар и подписка на события через HTTPS. |
| `user.get` | `actions.v2.call.make` | `app/composables/useBankInvite.ts` | Имя выбранного сотрудника по ID при отсутствии подписи, право `user_brief`. |
| `installFinish` | SDK frame | `app/pages/install.vue` | Завершение установки. |
| `parent.setTitle` | SDK frame | `app/pages/install.vue`, `app/pages/app.vue`, `app/pages/import.vue` | Заголовок окна приложения в портале. |
| `parent.fitWindow` | SDK frame | `app/pages/install.vue`, `app/pages/app.vue`, `app/pages/import.vue` | Подгонка высоты iframe под контент. |
| `parent.imOpenMessenger` | SDK frame | `app/composables/useB24.ts` (`openMessenger`), кнопка «Открыть чат» в `app/components/BankConnectCard.vue` | Открыть мессенджер портала НА ПЕРЕПИСКЕ С АДРЕСАТОМ. ⚠ `dialogId` обязателен: без него портал открывает список чатов. |

## Точные сигнатуры

Параметры/ответы/ошибки методов — в официальной доке (через MCP `b24-dev-mcp`,
`bitrix-method-details`) и `apidocs.bitrix24.ru`. Здесь — только **карта использования**, не
дублируем сигнатуры (иначе разъедется).

> **TODO (drift-guard):** синка этого реестра с кодом сейчас держится на дисциплине. Стоит завести
> Vitest-гуард (грепает method-литералы в `server/`/`app/` и сверяет с таблицей) — как для других
> реестров репо (дедуп-ключи, i18n-паритет, md-штампы). Отдельная issue.
