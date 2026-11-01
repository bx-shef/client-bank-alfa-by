# Tools AI — адаптация под дизайн-систему «Эстетика + перелив»

> Last reviewed: 2026-10-30

Дизайн-система: **«Эстетика + перелив» (Iris)** — светлая, «воздушная» основа, тёмный текст, фирменный градиент-перелив (синий → фиолетовый → розовый → янтарный) только на рамках, акцентных кнопках, знаке ассистента и индикаторах; текст всегда на сплошном фоне. Один шрифт без засечек — Inter Tight.

Состав поставки:

| Файл | Что это |
|---|---|
| `tokens.css` | Токены: светлая (`:root`), тёмная (`html.shef-aip-dark`), мобильное приложение (`html.shef-aip-mobile`) |
| `components.css` | Общие компоненты `.tai-*` со всеми состояниями — эталон для переноса в `chat.css` / Vue-компоненты MCP |
| `spec.md` | Этот файл: 1 — токены, 2 — компоненты по снимкам, 3 — общие компоненты, 4 — вопросы и предложения |
| `mockups/png/` | Макеты PNG: `<имя снимка>__<ширина>-<тема>.png` |
| `mockups/html/` | Те же макеты в HTML — открываются в браузере, можно мерить в DevTools |
| `mockups/src/` | Исходные фрагменты макетов (разметка на классах `.tai-*`) |
| `mockups/_kit/` | Шрифты, иконки-заглушки, общие части, скрипт рендера |
| `index.html` | Галерея всех макетов с переключением темы и ширины |

Ширины макетов: помощник — 360, 420, 700 (окно), 1280 (страница), 360 (мобильное приложение); MCP — 1280 и 390. Каждая — в светлой и тёмной теме.

---

> **Версия 2 (2026-10-28).** Что изменилось относительно v1:
> 1. **Градиент «Ледяной неон»** (`#6E5BFF → #3FA9FF → #7CFFE4`) вместо фиолетово-розово-оранжевого (`#3E8BE8 → #7A4FE0 → #D45BC4 → #E8A93A`). Прежний повторял фирменный перелив Битрикс24 и в мелком размере путался с Instagram. Заливки под белым — тёмная половина `#4B3CD0 → #1F6FC8 → #137A78` (белый ≥ 4,5:1 на всём протяжении). Акцент — `#4B3CD0` / тёмная `#A9B4FF`.
> 2. **Знак «Василёк»** — семь ромбов-лепестков, режимы тонкий и заполненный. Заменяет четырёхлучевую звезду в знаке ассистента и Copilot там, где значок означает «AI-помощник». Файлы — `brand/`.
> 3. **Индикатор ожидания «Василёк»** — новый вариант **по умолчанию**, механика как у «Арнамента» (canvas, IN → HOLD → OUT, 2 с). «Арнамент» остаётся в списке. Код — `brand/indicator/`.
> 4. Палитра графиков, статусные цвета, нейтральные, шрифт, отступы, радиусы — **без изменений**.

## 1. Токены темы

Полный список — в `tokens.css`. Имена переменных — с префиксом `--tai-`, общим для помощника и MCP. В помощнике их можно объявить на корне окна (`.shef-aia`), чтобы не задевать портал.

### 1.1 Цвета

| Токен | Светлая | Тёмная | Назначение |
|---|---|---|---|
| `--tai-bg` | `#FBFAFD` | `#121118` | Фон окна/страницы |
| `--tai-bg-glow` | 3 радиальных пятна: `#ECE8FF`, `#E5F3FF`, `#E6FFFA` | те же оттенки, 10–16 % | Мягкие цветные пятна поверх фона (в мобильном — нет) |
| `--tai-surface` | `#FFFFFF` | `#1C1B24` | Карточки, поле ввода, слои, меню |
| `--tai-surface-2` | `#F6F5FA` | `#24232E` | Шапки таблиц, вложенные блоки, наведение строк |
| `--tai-surface-3` | `#EEECF4` | `#2D2B39` | Наведение значков, скелетоны, дорожки прогресса |
| `--tai-surface-glass` | `rgba(255,255,255,.85)` | `rgba(28,27,36,.85)` | Карточки-виджеты поверх фона |
| `--tai-overlay` | `rgba(20,18,30,.40)` | `rgba(0,0,0,.55)` | Затемнение под диалогом |
| `--tai-text` | `#1F1F23` | `#ECEBF2` | Основной текст |
| `--tai-text-2` | `#45454C` | `#C9C7D4` | Вторичный текст |
| `--tai-text-3` | `#5E5E68` | `#A3A1B0` | Слабый: время, подписи, дисклеймер, заголовки колонок |
| `--tai-text-disabled` | `#8C8A99` | `#6C6A7A` | Только отключённые элементы |
| `--tai-accent` | `#4B3CD0` | `#A9B4FF` | Акцент: наведение ссылок, активные значки, фокус |
| `--tai-accent-hover` | `#3E30B8` | `#C3CBFF` | Наведение на акцент |
| `--tai-accent-soft` | `#EFEDFF` | `rgba(110,91,255,.22)` | Фон выбранного пункта/пилюли |
| `--tai-accent-on-soft` | `#3E30B8` | `#D3D8FF` | Текст на `accent-soft` |
| `--tai-chip-text` / `--tai-chip-icon` | `#2E2A6B` / `#5A55E0` | `#E6EEFF` / `#A9B4FF` | Чипы-подсказки |
| `--tai-link-line` | `#2F86E0` | `#7CC6FF` | Подчёркивание ссылок |
| `--tai-focus` | `#4B3CD0` | `#A9B4FF` | Кольцо фокуса 2 px, отступ 3 px |
| `--tai-border` | `#E6E3EE` | `#2F2D3A` | Разделители, рамки карточек (декоративные) |
| `--tai-border-strong` | `#8E8A9E` | `#6E6A82` | Рамки полей и элементов управления (≥ 3:1) |
| `--tai-border-mine` | `#BFD2F7` | `#3A4A7A` | Пузырь сообщения сотрудника |
| `--tai-border-dash` | `#B8B4C4` | `#5A5670` | Пунктир статус-чипов «выключено» |
| `--tai-success` / `-bg` / `-icon` | `#1E7A3C` / `#E7F5EC` / `#2E9150` | `#6FD49A` / 18 % / `#6FD49A` | Успех |
| `--tai-warning` / `-bg` / `-icon` | `#8A5300` / `#FFF3DC` / `#B87A12` | `#F2B654` / 20 % / `#F2B654` | Предупреждение |
| `--tai-danger` / `-bg` / `-icon` | `#B42318` / `#FDECEA` / `#D23B2F` | `#FF8E85` / 20 % / `#FF8E85` | Ошибка |
| `--tai-info` / `-bg` / `-icon` | `#2A5FB0` / `#EAF1FD` / `#3E7BDB` | `#8DB8FF` / 20 % / `#8DB8FF` | Информация |

**Перелив (градиенты):**

| Токен | Значение | Где |
|---|---|---|
| `--tai-iris` | `90deg, #6E5BFF, #3FA9FF, #7CFFE4` | Рамки чипов-подсказок, поля ввода в фокусе, полоса активной вкладки, прогресс |
| `--tai-iris-soft` | тот же, 55 % | Рамка поля ввода, карточки приветствия, линия шагов размышлений |
| `--tai-iris-tint` (`-hover`) | `#F0EDFF → #EAF5FF → #EAFFF9` | Заливка чипов-подсказок, пустых состояний |
| `--tai-iris-fill` | `135deg, #4B3CD0, #1F6FC8 55%, #137A78` | Основная кнопка, «Отправить», включённый переключатель, номера шагов |
| `--tai-iris-mark` | `135deg, #6E5BFF, #3FA9FF 55%, #7CFFE4` | Знак ассистента |
| `--tai-iris-text` | `90deg, #4B3CD0, #1F6FC8, #0E7A74` (тёмная: `#A9A0FF, #7CC6FF, #8CFFE8`) | Имя «Помощник менеджера» над ответом, акцентные слова на посадочной |

**Мобильное приложение** (`html.shef-aip-mobile.shef-aip-dark`, основная тема): `--tai-bg #1A1A1C`, `--tai-surface #252528`, `--tai-surface-2 #2E2E32`, `--tai-surface-3 #38383D`, `--tai-border #34343A`, `--tai-border-strong #707078`, `--tai-text-3 #A5A5AE`; пятен фона нет; высота элементов управления 44 px. Фиолетовый подтон убран, чтобы окно не спорило с нативной палитрой приложения. Акцент тот же.

### 1.2 Палитра графиков

| # | Светлая | Тёмная | Контраст к фону (св. / тёмн.) |
|---|---|---|---|
| `--tai-chart-1` синий | `#3E7BDB` | `#6FA3FF` | 4.2 / 6.8 |
| `--tai-chart-2` фиолетовый | `#7A4FE0` | `#A98BFF` | 5.2 / 6.4 |
| `--tai-chart-3` янтарь | `#B8862A` | `#E3B04F` | 3.2 / 8.6 |
| `--tai-chart-4` бирюза | `#178A82` | `#3CC2B6` | 4.2 / 7.8 |
| `--tai-chart-5` маджента | `#C2459F` | `#F07CCF` | 4.5 / 6.9 |
| `--tai-chart-6` коралл | `#D2603F` | `#FF8A66` | 3.8 / 7.4 |
| `--tai-chart-7` индиго | `#4A4FB8` | `#8E92FF` | 6.8 / 6.3 |
| `--tai-chart-8` олива | `#6E7F2A` | `#AFC25A` | 4.4 / 8.7 |
| `--tai-chart-grid` / `--tai-chart-axis` | `#ECEAF2` / `#5E5E68` | `#2F2D3A` / `#A3A1B0` | сетка / подписи осей |

Все цвета серий ≥ 3:1 к фону (требование WCAG 1.4.11 к графике). Порядок подобран так, чтобы соседние серии различались и по светлоте — это важно при дейтеранопии. В графиках с двумя сериями используйте 1 и 3 (синий + янтарь). Красно-зелёных пар нет. Для amCharts: `am5.ColorSet` с `colors` из этих токенов (читать через `getComputedStyle`).

### 1.3 Индикатор ожидания

По умолчанию — **«Василёк»** (v2): семь лепестков вылетают из центра с перелётом волной по кругу, «дышат» и разлетаются, пока следующий цветок уже раскрывается. Цвета лепестков — 7 ступеней между `indicator-1` → `indicator-2` → `indicator-3`. Мелкий размер (20 px): масштаб лепестка не ниже 0,7, прозрачность не ниже 0,35 — лепестки не пропадают. Код варианта — `brand/indicator/cornflower-indicator.js`.


Форма, размер (20 px в строке) и анимация всех 11 вариантов, включая «Арнамент», не меняются. Меняются только цвета:

| Токен | Светлая | Тёмная | Где |
|---|---|---|---|
| `--tai-indicator-1` | `#5B47E8` | `#8C7BFF` | первый лепесток «Василька» / основной цвет варианта |
| `--tai-indicator-2` | `#2F86E0` | `#5FB8FF` | средний лепесток / второй цвет |
| `--tai-indicator-3` | `#1E9E9A` | `#7CFFE4` | последний лепесток / третий цвет |
| `--tai-indicator-track` | `#E6E3EE` | `#2F2D3A` | дорожка / неактивные элементы |

В `indicator.css` и `indicator.js` заменить литералы цветов на эти переменные. Неподвижный вариант при «уменьшить движение» уже есть (`indicator.css:72`), его нужно сохранить: индикатор показывается в полном цвете без анимации.

### 1.4 Шрифт

Семейство — `--tai-font: 'Inter Tight', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif`; моноширинный — `--tai-font-mono: 'JetBrains Mono', ui-monospace, …`. Файлы woff2 (латиница и кириллица, 400/500/600/700) лежат в `mockups/_kit/fonts/`. В модуль их нужно положить локально: Google Fonts в коробке может блокировать CSP.

| Токен | Размер / межстрочный | Где |
|---|---|---|
| `--tai-fs-11` | 11.5 / 16 | Время, подписи, бейджи, дисклеймер, статус-чипы |
| `--tai-fs-12` | 12.5 / 18 | Мелкий текст, подписи полей, размышления |
| `--tai-fs-13` | 13.5 / 20 | Кнопки, чипы, меню, таблицы, виджеты |
| `--tai-fs-14` | 14.5 / 23 | Текст ответа (1.6) — базовый |
| `--tai-fs-15` | 15.5 / 24 | Сообщение сотрудника, поле ввода |
| `--tai-fs-17` | 17 / 22 | Заголовок шапки, слоя, диалога, пустого состояния |
| `--tai-fs-20` | 20 / 26 | Заголовки разделов MCP |
| `--tai-fs-24` | 24 / 30 | Крупные числа KPI |
| `--tai-fs-32` | 32 / 38 | H1 страниц MCP |
| `--tai-fs-44` | 44 / 50 | Заголовок посадочной (1280) |

Начертания: 400 текст · 500 кнопки-значки, пункты меню, чипы · 600 заголовки, кнопки · 700 имя ассистента, крупные числа. Трекинг: −0.01em у заголовков ≥ 17 px; +0.06em у ПРОПИСНЫХ подписей.

### 1.5 Отступы, размеры, скругления, тени, движение

**Шкала отступов** (`--tai-sp-1…15`): 2 · 4 · 6 · 8 · 10 · 12 · 14 · 16 · 20 · 24 · 28 · 32 · 40 · 48 · 64.

**Размеры элементов:**
- `--tai-h-control-sm` 32 — значки-кнопки, малые кнопки;
- `--tai-h-control` 36 — кнопки, чипы, поля;
- `--tai-h-control-touch` 44 — цель нажатия на телефоне;
- `--tai-h-header` 64 — шапка окна;
- иконки 16 / 20 / 24.

На ширине < 400 px значки-кнопки и «Отправить» автоматически растут до 40 px, чипы — до 40 px высоты (контейнерный запрос в `components.css`).

| Скругление | px | Где |
|---|---|---|
| `--tai-r-xs` | 6 | Теги, бейджи |
| `--tai-r-sm` | 8 | Значки-кнопки, пункты меню |
| `--tai-r-md` | 10 | Кнопки, поля, знак ассистента |
| `--tai-r-lg` | 14 | Карточки, виджеты, таблицы, меню, алерты |
| `--tai-r-xl` | 20 | Поле ввода, слои, диалоги, карточка приветствия |
| `--tai-r-mine` | 20 20 6 20 | Пузырь сотрудника (острый угол к краю) |
| `--tai-r-pill` | 999 | Чипы, пилюли, статус-чипы, «Отправить» |

| Тень | Светлая | Где |
|---|---|---|
| `--tai-sh-1` | `0 1px 2px rgba(31,31,35,.04), 0 10px 28px -14px rgba(90,45,184,.18)` | Карточки, виджеты |
| `--tai-sh-2` | `0 14px 34px -16px rgba(122,79,224,.35)` | Поле ввода |
| `--tai-sh-3` | `0 2px 6px rgba(31,31,35,.06), 0 24px 48px -20px rgba(40,24,90,.30)` | Меню, всплывающие слои, диалоги |
| `--tai-sh-mine` | `0 6px 18px -12px rgba(90,45,184,.35)` | Пузырь сотрудника (в тёмной — нет) |
| `--tai-sh-fill` | `0 3px 8px -4px rgba(106,63,214,.5)` | Основная кнопка, «Отправить» |

В тёмной теме тени нейтрально-чёрные (см. `tokens.css`).

| Движение | Значение | Где |
|---|---|---|
| `--tai-dur-1` | 120 ms | Наведение, нажатие |
| `--tai-dur-2` | 200 ms | Меню, появление сообщения, переключатель |
| `--tai-dur-3` | 320 ms | Слои, диалоги |
| `--tai-ease-out` | `cubic-bezier(.2,.7,.2,1)` | Появление |
| `--tai-ease-in-out` | `cubic-bezier(.6,0,.4,1)` | Перемещения |
| `--tai-ease-emph` | `cubic-bezier(.3,1.3,.5,1)` | Лёгкий «подскок» чипов |

**Уменьшить движение** (`prefers-reduced-motion: reduce`): длительности становятся 0. Мерцание текста статуса заменяется статичным серым, курсор печати не мигает, скелетоны не переливаются. Индикатор ожидания показывается неподвижным.

### 1.6 Проверка контраста (WCAG 2.2 AA)

v2: акцент `#4B3CD0` на белом 7,4:1, на фоне 7,1:1; белый на заливке `#4B3CD0 / #1F6FC8 / #137A78` — 7,4 / 5,0 / 5,1:1; текст-градиент имени `#4B3CD0 / #1F6FC8 / #0E7A74` на фоне — 7,1 / 4,9 / 5,0:1; тёмная: акцент `#A9B4FF` 8,7:1, имя `#A9A0FF / #7CC6FF / #8CFFE8` — 8,2 / 10,2 / 15,7:1. Остальные пары v1 — без изменений.

Проверены все пары «текст/фон» и «элемент управления/фон» из токенов: 52 пары, не проходящих нет. Самые слабые пары (с запасом, но близко к порогу):

| Пара | Светлая | Тёмная |
|---|---|---|
| `text-3` на `surface-3` | 5.5:1 | 5.5:1 |
| `success` на `success-bg` | 4.8:1 | 7.6:1 |
| белый на `iris-fill`, начало градиента | 4.9:1 | — |
| `border-strong` на `surface` | 3.3:1 | 3.3:1 |
| `chart-3` на фоне | 3.2:1 | 8.6:1 |

Запрещено: `text-3` на цветных фонах (`*-bg`, `accent-soft`), белый текст на `--tai-iris` (янтарный конец градиента), текст поверх `--tai-bg-glow` без поверхности на ширине < 360.

---

## Иконки (`ui.icon-set`)

В макетах иконки нарисованы заглушками в стиле набора: контур 1.8, скруглённые концы. На каждую иконку есть **смысловой ключ** — в разметке это `data-i`, в спецификациях блоков ниже он же. При переносе каждый ключ заменяется иконкой `ui.icon-set`:

```js
new BX.UI.IconSet.Icon({ icon: BX.UI.IconSet.<Набор>.<КЛЮЧ>, size: 20, color: 'var(--tai-text-3)' })
// или CSS: <div class="ui-icon-set --<имя>" style="--ui-icon-set__icon-size:20px;--ui-icon-set__icon-color:var(--tai-text-3)"></div>
```

Имена сверены по двум источникам: по коду окна (`toolsai-assistant`, `chat/*.js` — `iconButton()`/`menuItem()`/`icon()`, класс `ui-icon-set --<имя>`) и по набору [`bitrix24/b24icons`](https://github.com/bitrix24/b24icons): `src/icons/outline` — префикс `o-`, `src/icons/solid` — префикс `so-`; размерные имена `*-s/-m/-l` — тоже из outline. В колонке «Источник»: **код** — имя уже используется в окне, **b24icons** — файл есть в наборе, в окне пока не используется.

Размеры:
- 20 — шапка, поле ввода, меню;
- 18 — значки-кнопки 32 px;
- 16 — кнопки и плашки виджетов;
- 14 — чипы;
- 12 — теги.

Цвет — `--ui-icon-set__icon-color: currentColor` от родителя.

| Ключ | Смысл | Где | Имя `ui.icon-set` | Источник |
|---|---|---|---|---|
| `spark` | Знак ассистента «Василёк» (заполненный) | Шапка, подпись ответа, приветствие, аватар роли по умолчанию | свой SVG `brand/svg/cornflower-solid.svg` (маской, `currentColor`) | v2 |
| `cornflowerOutline` | «Василёк» тонкий | Пункты меню «AI-помощник» в обычном состоянии | `brand/svg/cornflower-outline.svg` | v2 |
| `sparkles` | ИИ-действие, «Коротко от ИИ», пункт «Индикатор» | my-day, меню «…» | `o-ai-stars` | код (`agent.js:393`, `chat.js:1212`) |
| `calendar` | Мой день | Шапка, меню «…» | `o-calendar` | код (`chat.js:1183`) |
| `sessions` / `history` | Сеансы | Шапка, меню «…» | `o-chat-list` | код (`chat.js:1187`) |
| `more` | Ещё | Шапка | `more-m` | код (`chat.js:1193`) |
| `dots` | Ещё (вертикально) | Строки списков | `more-vertical-m` | b24icons |
| `trash` | Очистить диалог / удалить | Шапка, сеансы | `o-trashcan` | код (`chat.js:1270`, `sessions.js:208`) |
| `close` | Закрыть чат / слой | Шапка, слои | `cross-m` | код (`chat.js:1278`) |
| `close` (малый) | Убрать файл | Файлы в поле ввода | `cross-s` | код (`chat.js:2622`) |
| — | Убрать из очереди, забыть, «отменено» | Очередь, память, статусы | `so-cross` | код (`queue.js:136`) |
| `burger` | Сеансы (мобильная страница) | page-mobile | `o-hamburger-menu` | код (`page.js:102`) |
| `memory` | Память, «Запомнил» | Меню «…», remembered | `ai-reflection` | код (`chat.js:1204`, `sessions.js:392`) |
| `task` | Задачи (фон) | Меню «…», слой | `o-task-list` | код (`chat.js:1208`) |
| `pin` | В левое меню / закрепить / открепить | Меню «…», сеансы | `o-pin` / `so-pin` / `so-unpin` | код |
| `refresh` | Переподключить MCP, повторить, обновить | Меню «…», очередь, ошибки | `o-refresh` | код |
| `plus` | Добавить (узкое окно) | Поле ввода | `plus-m` | код (`chat.js:1433`) |
| `attach` | Приложить файл | Поле ввода, меню «+» | `o-attach` | код (`chat.js:1390`) |
| `disk` | Файлы Диска | Поле ввода, меню «+» | `o-cloud` | код (`chat.js:1395`) |
| `hourglass` | В фон; «в очереди» | Поле ввода, статус задачи | `o-hourglass` | код (`chat.js:1451`, `queue.js:18`) |
| `mic` | Диктовка вкл./выкл. | Поле ввода | `o-microphone-on` / `o-microphone-off` | код (`chat.js:2650`) |
| `send` | Отправить | Поле ввода | `arrow-top-m` | код (`chat.js:1350`) |
| `arrowUp` | Выше в очереди | Очередь | `arrow-top-s` | код (`queue.js:135`) |
| `arrowDown` | К последнему сообщению | chat-scroll-down | `arrow-down-s` | код (`widgets.js:585`) |
| `back` | Назад | Слои | `arrow-left-s` | код (`queue.js:245`) |
| `chevronDown` / `chevronRight` | Раскрыть / свернуть | Роль в шапке, размышления, статьи | `chevron-down-s` / `chevron-right-s` | код / b24icons |
| `copy` | Копировать ответ (после — галочка) | Действия под ответом | `o-copy` → `check-m` | код (`chat.js:3110`) |
| `like` / `dislike` | Полезно / не помогло | Действия под ответом | `o-like` / `o-dislike` | код (`chat.js:4322`) |
| `edit` | Изменить и отправить заново, переименовать | Ответ, сеансы, память, очередь | `edit-s` | код |
| `star` | Избранное (роли) | Диалог ролей | `o-favorite` | код (`chat.js:3443`) |
| `clock` | Недавние роли | Диалог ролей | `o-clock` | код (`roledialog.js:32`) |
| `folder` | Группа ролей | Диалог ролей | `o-folder` | код (`roledialog.js:45`) |
| `check` / `checkCircle` | Выполнено, готово | Карточка агента, очередь, score | `so-check` | код (`agent.js:27`) |
| `alert` | Ошибка | Карточка агента, очередь | `o-alert` | код |
| `warning` | Предупреждение | Квота, контекст | `o-alert-accent` | b24icons |
| `info` | Информация | Алерты | `o-info-circle` | b24icons |
| `help` | Справка «?», вопрос сервера | Слои, вопрос MCP | `o-question` | код (`queue.js:232`) |
| — | Ждёт подтверждения | Статус задачи | `o-stop-hand` | код (`queue.js:21`) |
| — | Агент (карточка инструмента) | agent-pending | `o-ai-robot` / только чтение — `o-search` | код (`agent.js:256, 332`) |
| `search` | Поиск | Чипы, поиск в слоях | `o-search` | код |
| `file` / `doc` | Файл, документ, статья | Файлы, widget-doc | `o-file` | код (`chat.js:70`, `widgets.js:941`) |
| `phone` | Звонок | widget-booking | `o-phone-up` | код (`widgets.js:1081`) |
| `phoneMissed` | Пропущенный звонок | widget-missedcall | `o-phone-in` | код (`widgets.js:661`) |
| `mail` | Письмо | widget-emaildraft | `o-mail` | код (`widgets.js:1177`) |
| `gift` | День рождения | widget-birthday | `o-gift` | код (`widgets.js:837`) |
| — | Срочно | Задачи, my-day | `o-fire` | код (`widgets.js:280`) |
| — | Тренд вверх / вниз | widget-kpi | `o-trend-up` / `o-trend-down` | код (`widgets.js:420`) |
| — | Пункт чек-листа | widget-score | `o-multichoice-on` / `o-multichoice-off` | код (`widgets.js:750`) |
| — | Звук диктовки | Меню «…» | `o-sound-on` | код (`chat.js:1218`) |
| `user` / `users` / `role` | Сотрудник, встреча, роль | Виджеты | `o-person` / `o-three-persons` / `o-copilot` | b24icons |
| `deal` / `company` | Сделка / компания | Виджеты | `o-my-deals` (или `crm` → `deal`) / `o-company` | b24icons |
| `funnel` | Воронка | widget-funnel | `o-filter-funnel` | b24icons |
| `chart` | График | Виджеты графиков | `o-graphs-diagram` | b24icons |
| `support` | Поддержка | widget-support | `o-headset` | b24icons |
| `timer` | SLA | widget-support | `o-timer` | b24icons |
| `sun` | Сегодня | widget-today | `o-sun` | b24icons |
| `compress` | Сжатая история | context-compressed | `collapse-s` | b24icons |
| `external` / `link` | Открыть / ссылка | MCP, ответы | `go-to-s` / `o-link` | b24icons |
| `key` | Разрешить доступ | Карточка доступа | `o-key` | b24icons |
| `lock` / `shield` | Нет прав / согласие | MCP | `lock-s` / `o-shield-checked` | b24icons |
| `server` / `module` / `tools` | Сервер / модули портала / инструменты | MCP | `o-server-settings` / `o-apps` / `o-main-tool` | b24icons |
| `globe` | Портал | MCP: вход | `o-earth` | b24icons |
| `settings` | Настройки | MCP | `o-settings` | b24icons |
| `logout` | Вход / выход | MCP: вход администратора | `o-log-in` / `o-log-out` | b24icons |
| `upload` | Запись пачкой | Пример вопроса подтверждения | `o-upload` | b24icons |
| `flag` | Этап / цель | Виджеты | `o-flag` | b24icons |
| `arnament` | Индикатор ожидания (в макетах — «Василёк» по умолчанию) | Ожидание, слой индикатора | **не заменять** иконкой — canvas модуля, `brand/indicator/` | — |

**Контекст CRM** (`shef-aia-pagectx`) — не иконка, а точка 7 px. Без контекста — одна точка, текст в подсказке (с 1.62.0). В макетах это статус-чип с точкой.

---

## 2. Компоненты по снимкам

Имя блока = имя снимка без суффиксов `-360`/`-dark`/`-1280`/`-390`/`-light`. Макеты: `mockups/png/<имя>__<ширина>-<тема>.png`, HTML — `mockups/html/` с тем же именем.

### 2.0 Каркас окна помощника (общий для экранов окна)

Повторяется на всех экранах окна. В блоках ниже он обозначен как «каркас окна».

- **Окно:** фон `bg-glow` поверх `bg`. Контейнерные запросы: < 400 px — узкий режим, ≥ 640 px — широкий.
- **Шапка** `.tai-head`:
  - высота 64, отступы 0 16 0 20, линия снизу `border`;
  - слева знак ассистента 32 (`iris-mark`, r 10);
  - заголовок роли 17/600 с шевроном 16 `text-3`, под ним подзаголовок 11.5 `text-3`;
  - справа значки-кнопки 32: Мой день (`o-calendar`) · Сеансы (`o-chat-list`) · «…» (`more-m`) · Очистить (`o-trashcan`) · Закрыть (`cross-m`);
  - на < 400 «Мой день» и «Сеансы» уходят в меню «…» (так и в `chat.js`), цели растут до 40.
- **Лента** `.tai-feed`: отступы 22 20 12 (на < 400 — 18 16 10, на ≥ 640 — 24 28 12), зазор 14.
- **Ответ ассистента:**
  - подпись: малый знак 24, имя «Помощник менеджера» 11.5/700 градиентом `iris-text`, время `text-3`;
  - текст 14.5/1.6 без пузыря, до 560 px;
  - под текстом действия 32 × 3–4: копировать · повторить (только у последнего ответа) · помогло · не помогло. Выбранная оценка — `is-on` (значок `accent`).
- **Сообщение сотрудника:**
  - пузырь справа до 86 % (на < 400 — 92 %), фон `surface`, рамка 1.5 `border-mine`, r `20 20 6 20`, тень `sh-mine`;
  - текст 15.5/1.55, отступы 12 16;
  - под пузырём «Вы · 15:15» 11.5 `text-3`.
- **Поле ввода:** композер из раздела 3.2; отступы обёртки 8 16 12. Нижняя строка:
  - ≥ 400: файл (`o-attach`) · Диск (`o-cloud`) · навыки (`o-copilot`) · контекст (точка) · квота · (пусто) · диктовка (`o-microphone-on`) · «В фон» (`o-hourglass`) · «Отправить» (`arrow-top-m`);
  - < 400: файл, Диск и навыки сворачиваются в «+» (меню `plus-menu`);
  - < 520: подпись «Без контекста» скрыта, остаётся значок с `aria-label`.
- **Дисклеймер:** 11.5 `text-3` по центру.
- **Тёмная тема:** те же токены, отдельной вёрстки нет. Мобильное приложение — класс `shef-aip-mobile`: цели 44, нет цветных пятен, нейтральный графит.

### 2.1 Переписка и состояния ответа

#### chat-conversation
**Снимки:** chat-conversation-360.png, chat-conversation-dark.png, chat-conversation.png
**Макеты:** `mockups/png/chat-conversation__360-light.png`, `mockups/png/chat-conversation__360-dark.png`, `mockups/png/chat-conversation__420-light.png`, `mockups/png/chat-conversation__420-dark.png`, `mockups/png/chat-conversation__700-light.png`, `mockups/png/chat-conversation__700-dark.png`
**Спецификация:**
- Каркас окна (шапка `.tai-head`, лента `.tai-feed`, композер); элементы ленты не сжимаются (`flex-shrink:0`).
- Сообщение помощника: `.tai-msg-meta` (аватар `.tai-mark--sm` 28, имя `--tai-iris-text` 700 `--tai-fs-11`, время `--tai-text-3`).
- Размышления: `.tai-reason__toggle` 28 px, `--tai-fs-12`/500 `--tai-text-3`, hover `--tai-surface-3`.
- Ответ `.tai-answer`: `--tai-fs-15`, lh 1.6, gap 10, max 560; списки отступ 20, gap 4.
- Статьи: раскрывашка + строка иконка doc 14 + ссылка `--tai-fs-13` (подчёркивание `--tai-link-line`).
- Действия `.tai-msg-actions`: `.tai-btn--icon` 32 (40 на 360), `--tai-text-3`; выбранное — `.is-on` → `--tai-accent`. У первого (не последнего) ответа три кнопки без «Повторить», у последнего — четыре (как на снимке).
- Пузырь `.tai-mine`: `--tai-surface`, рамка 1.5 `--tai-border-mine`, радиус `--tai-r-mine`, 12/16, `--tai-fs-15`; подпись `--tai-fs-11` `--tai-text-3`.
- Состояния: «Помогло» `.is-on`.
- Адаптив: 360 — поля ленты 16, кнопки 40, композер оставляет «+» вместо трёх значков; 700 — поля 28, ширина ответа ограничена 560.
**Иконки:** chevronRight/chevronDown — размышления/статьи; doc — статья; copy, refresh, like, dislike — действия; spark — аватар.
**Отличия от текущего вида:**
- Оценка выделяется цветом иконки `--tai-accent`, без заливки.
- Ссылка статьи — подчёркивание токеном `--tai-link-line`, иконка документа вместо маркера •.
- Ширина ответа ограничена 560 px на 700.

#### agent-pending
**Снимки:** agent-pending-360.png, agent-pending-dark.png, agent-pending.png
**Макеты:** `mockups/png/agent-pending__360-light.png`, `mockups/png/agent-pending__360-dark.png`, `mockups/png/agent-pending__420-light.png`, `mockups/png/agent-pending__420-dark.png`, `mockups/png/agent-pending__700-light.png`, `mockups/png/agent-pending__700-dark.png`
**Спецификация:**
- Каркас окна (шапка `.tai-head`, лента `.tai-feed`, композер); элементы ленты не сжимаются (`flex-shrink:0`).
- Карточка инструмента: `.tai-card.tai-card--flat`, отступ слева 36 px (под аватар), фон `--tai-surface`, рамка 1px `--tai-border`, радиус `--tai-r-lg`; тело `.tai-card__body` 14/16, gap 8.
- Значок: `.tai-widget__icon` 30×30, радиус 9, фон `--tai-accent-soft`, иконка 16 `--tai-accent`. Заголовок `.tai-card__title` `--tai-fs-14`/600.
- «Параметры»: `.tai-reason__toggle` (`--tai-fs-12`/500, `--tai-text-3`). Код: `.tai-code` моно 12.5, фон `--tai-surface-2`, рамка `--tai-border`, радиус `--tai-r-sm`, padding 8/10.
- Кнопки справа: «Отмена» `.tai-btn--secondary`, «Выполнить» `.tai-btn--primary` (перелив `--tai-iris-fill`), высота `--tai-h-control`, радиус `--tai-r-md`, `--tai-fs-13`/600.
- Состояния: «Выполнить» в фокусе — `box-shadow: var(--tai-focus-ring)`.
- Адаптив: 360 — заголовок карточки в 2–3 строки, JSON переносится (`pre-wrap`).
**Иконки:** calendar — значок инструмента; chevronDown — «Параметры».
**Отличия от текущего вида:**
- Порядок кнопок: вторичная слева, основная справа (как в системе); на снимке — «Выполнить» первая.
- Основная — перелив вместо синей заливки; радиус `--tai-r-md` вместо pill.
- Значок в плашке 30×30 `--tai-accent-soft`.
**Новый компонент:** `.tai-tool-card` = `.tai-card--flat` + `margin-left:36px` + body gap 8 + foot `display:flex;justify-content:flex-end;gap:8px`.

#### agent-pending-done
**Снимки:** agent-pending-done.png
**Макеты:** `mockups/png/agent-pending-done__360-light.png`, `mockups/png/agent-pending-done__360-dark.png`, `mockups/png/agent-pending-done__420-light.png`, `mockups/png/agent-pending-done__420-dark.png`, `mockups/png/agent-pending-done__700-light.png`, `mockups/png/agent-pending-done__700-dark.png`
**Спецификация:**
- Каркас окна (шапка `.tai-head`, лента `.tai-feed`, композер); элементы ленты не сжимаются (`flex-shrink:0`).
- Карточка инструмента: `.tai-card.tai-card--flat`, отступ слева 36 px (под аватар), фон `--tai-surface`, рамка 1px `--tai-border`, радиус `--tai-r-lg`; тело `.tai-card__body` 14/16, gap 8.
- Значок: `.tai-widget__icon` 30×30, радиус 9, фон `--tai-accent-soft`, иконка 16 `--tai-accent`. Заголовок `.tai-card__title` `--tai-fs-14`/600.
- «Параметры»: `.tai-reason__toggle` (`--tai-fs-12`/500, `--tai-text-3`). Код: `.tai-code` моно 12.5, фон `--tai-surface-2`, рамка `--tai-border`, радиус `--tai-r-sm`, padding 8/10.
- Итог: «Выполнено» `--tai-fs-14`/600 `--tai-success`, иконка checkCircle 14 `--tai-success-icon`, справа.
- Второе сообщение: «Размышления · шагов: 1» — `.tai-reason__toggle` свёрнут.
- Состояния: успех; кнопки скрыты.
- Адаптив: как agent-pending.
**Иконки:** calendar, chevronDown, checkCircle — «Выполнено»; chevronRight — размышления; copy, like, dislike, refresh.
**Отличия от текущего вида:**
- «✓» заменён на иконку checkCircle.
- Верх ленты: 2 чипа приветствия показаны отдельными `.tai-chip` (карточка прокручена).

#### agent-question
**Снимки:** agent-question-360.png, agent-question-dark.png, agent-question.png
**Макеты:** `mockups/png/agent-question__360-light.png`, `mockups/png/agent-question__360-dark.png`, `mockups/png/agent-question__420-light.png`, `mockups/png/agent-question__420-dark.png`, `mockups/png/agent-question__700-light.png`, `mockups/png/agent-question__700-dark.png`
**Спецификация:**
- Каркас окна (шапка `.tai-head`, лента `.tai-feed`, композер); элементы ленты не сжимаются (`flex-shrink:0`).
- Карточка вопроса: `.tai-card--flat` во всю ширину, рамка 1px `--tai-danger-icon` (необратимое действие); значок `.tai-widget__icon` с фоном `--tai-danger-bg`, иконка `--tai-danger-icon`.
- Текст `--tai-fs-14` lh 1.5; таймер `--tai-fs-12` `--tai-text-3` + иконка timer 14.
- Кнопки справа (`margin-left:auto`, при нехватке места переносятся под таймер): «Отмена» `.tai-btn--secondary`, «Выполнить» `.tai-btn--danger-solid` + `--tai-focus-ring`.
- Ожидание: `.tai-waiting` — «Арнамент» 20×20 + текст `.tai-shimmer-text` `--tai-fs-13`.
- Шапка: заголовок приглушён `--tai-text-3`. Отправка — `.tai-btn--send.is-stop` (иконка stop).
- Состояния: таймер 45 с; фокус на «Выполнить»; генерация.
- Адаптив: 360 — кнопки уходят второй строкой вправо.
**Иконки:** server — MCP-сервер; timer — таймер; arnament — ожидание; stop — кнопка остановки.
**Отличия от текущего вида:**
- Красная рамка карточки и красная плашка значка подчёркивают необратимость.
- Таймер с иконкой.
- Кнопка отправки показана как «стоп» во время ожидания (поведение текущего продукта — уточнить).

#### answer-cut
**Снимки:** answer-cut.png
**Макеты:** `mockups/png/answer-cut__360-light.png`, `mockups/png/answer-cut__360-dark.png`, `mockups/png/answer-cut__420-light.png`, `mockups/png/answer-cut__420-dark.png`, `mockups/png/answer-cut__700-light.png`, `mockups/png/answer-cut__700-dark.png`
**Спецификация:**
- Каркас окна (шапка `.tai-head`, лента `.tai-feed`, композер); элементы ленты не сжимаются (`flex-shrink:0`).
- Нумерованный список `.tai-answer ol`.
- Примечание: строка `--tai-fs-13` lh 1.5 `--tai-text-2`, иконка info 14 `--tai-text-3`, gap 8.
- Состояния: нейтральное предупреждение без цвета.
- Адаптив: перенос текста.
**Иконки:** info — примечание; copy, refresh, like, dislike.
**Отличия от текущего вида:**
- Добавлена нейтральная иконка info к примечанию.
- Цвет текста `--tai-text-2` вместо серого 3-го уровня (контраст).
**Новый компонент:** `.tai-answer-note` — `display:flex;gap:8px;font-size:var(--tai-fs-13);line-height:1.5;color:var(--tai-text-2)`; иконка 14 `--tai-text-3`.

#### background-notice
**Снимки:** background-notice.png
**Макеты:** `mockups/png/background-notice__360-light.png`, `mockups/png/background-notice__360-dark.png`, `mockups/png/background-notice__420-light.png`, `mockups/png/background-notice__420-dark.png`, `mockups/png/background-notice__700-light.png`, `mockups/png/background-notice__700-dark.png`
**Спецификация:**
- Каркас окна (шапка `.tai-head`, лента `.tai-feed`, композер); элементы ленты не сжимаются (`flex-shrink:0`).
- Подпись над полем: `.tai-above-input` (padding 8/12, радиус `--tai-r-md`, фон `--tai-surface-glass`, рамка `--tai-border`, `--tai-fs-12` `--tai-text-2`), иконка clock 16 `--tai-accent`.
- Лента `.is-top`.
- Адаптив: текст переносится.
**Иконки:** clock — фоновая задача.
**Отличия от текущего вида:**
- Уведомление в плашке вместо голого текста.
- Иконка часов.

#### chat-clear-confirm
**Снимки:** chat-clear-confirm.png
**Макеты:** `mockups/png/chat-clear-confirm__360-light.png`, `mockups/png/chat-clear-confirm__360-dark.png`, `mockups/png/chat-clear-confirm__420-light.png`, `mockups/png/chat-clear-confirm__420-dark.png`, `mockups/png/chat-clear-confirm__700-light.png`, `mockups/png/chat-clear-confirm__700-dark.png`
**Спецификация:**
- Каркас окна (шапка `.tai-head`, лента `.tai-feed`, композер); элементы ленты не сжимаются (`flex-shrink:0`).
- Полоса под шапкой: `.tai-alert.tai-alert--warning` во всю ширину, радиус 0, низ 1px `--tai-border`, фон `--tai-warning-bg`, иконка trash 18 `--tai-warning-icon`.
- Текст: «Очистить диалог?» 600 `--tai-text` + пояснение 400 `--tai-text-2`, `--tai-fs-13`.
- Кнопки `.tai-btn--sm` (`--tai-h-control-sm`): «Очистить» `.tai-btn--danger-solid`, «Отмена» `.tai-btn--secondary`.
- Ниже лента chat-conversation.
- Адаптив: 360 — текст в 2 строки.
**Иконки:** trash — полоса; остальные как chat-conversation.
**Отличия от текущего вида:**
- Вопрос выделен полужирным.
- Иконка корзины.
- Радиус кнопок `--tai-r-md`.

#### chat-rate-comment
**Снимки:** chat-rate-comment.png
**Макеты:** `mockups/png/chat-rate-comment__360-light.png`, `mockups/png/chat-rate-comment__360-dark.png`, `mockups/png/chat-rate-comment__420-light.png`, `mockups/png/chat-rate-comment__420-dark.png`, `mockups/png/chat-rate-comment__700-light.png`, `mockups/png/chat-rate-comment__700-dark.png`
**Спецификация:**
- Каркас окна (шапка `.tai-head`, лента `.tai-feed`, композер); элементы ленты не сжимаются (`flex-shrink:0`).
- Действия: «Не помогло» `.is-on` (`--tai-accent`).
- Форма: `.tai-textarea` min-h 44, flex 1 1 220, рамка 1.5 `--tai-border-strong`, радиус `--tai-r-md`, `--tai-fs-14`, плейсхолдер `--tai-text-3` (обычный шрифт); кнопка `.tai-btn--secondary.tai-btn--sm` «Отправить» справа, выравнивание по низу.
- Адаптив: на 360 кнопка переносится под поле (flex-wrap).
**Иконки:** dislike (is-on); остальные как chat-conversation.
**Отличия от текущего вида:**
- Плейсхолдер основным шрифтом вместо моноширинного.
- Поле растягивается на ширину ленты.

#### chat-reasoning-open
**Снимки:** chat-reasoning-open.png
**Макеты:** `mockups/png/chat-reasoning-open__360-light.png`, `mockups/png/chat-reasoning-open__360-dark.png`, `mockups/png/chat-reasoning-open__420-light.png`, `mockups/png/chat-reasoning-open__420-dark.png`, `mockups/png/chat-reasoning-open__700-light.png`, `mockups/png/chat-reasoning-open__700-dark.png`
**Спецификация:**
- Каркас окна (шапка `.tai-head`, лента `.tai-feed`, композер); элементы ленты не сжимаются (`flex-shrink:0`).
- Раскрытые размышления: `.tai-reason__steps` — левая линия 2px `--tai-iris-soft`, `--tai-fs-12` `--tai-text-2`, gap 8; шаги `.tai-step.is-done` (иконка 14 `--tai-success-icon`), «выполнено» `.tai-muted`.
- Кнопка «вниз»: `.tai-btn--icon` 36, круг, фон `--tai-surface`, рамка `--tai-border`, тень `--tai-sh-2`, абсолютно по центру, bottom 150.
- Адаптив: кнопка остаётся по центру над композером.
**Иконки:** chevronDown — раскрыто; search, task — шаги; arrowDown — к последнему.
**Отличия от текущего вида:**
- Линия шагов переливом вместо серой.
- Иконки шагов зелёные (выполнено).
- Кнопка «вниз» 36 вместо 30.
**Новый компонент:** `.tai-scroll-down` — `position:absolute;left:50%;transform:translateX(-50%);bottom:150px;width:36px;height:36px;border-radius:50%;background:var(--tai-surface);border:1px solid var(--tai-border);box-shadow:var(--tai-sh-2);color:var(--tai-text-2)`.

#### chat-scroll-down
**Снимки:** chat-scroll-down.png
**Макеты:** `mockups/png/chat-scroll-down__360-light.png`, `mockups/png/chat-scroll-down__360-dark.png`, `mockups/png/chat-scroll-down__420-light.png`, `mockups/png/chat-scroll-down__420-dark.png`, `mockups/png/chat-scroll-down__700-light.png`, `mockups/png/chat-scroll-down__700-dark.png`
**Спецификация:**
- Каркас окна (шапка `.tai-head`, лента `.tai-feed`, композер); элементы ленты не сжимаются (`flex-shrink:0`).
- Лента `.is-top`: приветствие, вопрос, начало ответа со свёрнутыми размышлениями.
- Кнопка «вниз» — см. новый компонент `.tai-scroll-down` (chat-reasoning-open).
- Адаптив: по центру на всех ширинах.
**Иконки:** arrowDown; chevronRight.
**Отличия от текущего вида:**
- Кнопка 36 с рамкой и тенью `--tai-sh-2`.

#### context-compressed
**Снимки:** context-compressed.png
**Макеты:** `mockups/png/context-compressed__360-light.png`, `mockups/png/context-compressed__360-dark.png`, `mockups/png/context-compressed__420-light.png`, `mockups/png/context-compressed__420-dark.png`, `mockups/png/context-compressed__700-light.png`, `mockups/png/context-compressed__700-dark.png`
**Спецификация:**
- Каркас окна (шапка `.tai-head`, лента `.tai-feed`, композер); элементы ленты не сжимаются (`flex-shrink:0`).
- Сводка: блок фон `--tai-surface-2`, радиус `--tai-r-md`, padding 10/14, gap 6, без рамки; заголовок `.tai-reason__toggle` (chevronDown + compress); текст `--tai-fs-12` lh 1.5 `--tai-text`.
- Композер: квота 22% — нейтральный `.tai-meta-chip` (пунктир `--tai-border-dash`).
- Адаптив: перенос текста.
**Иконки:** chevronDown, compress — сжатая история.
**Отличия от текущего вида:**
- Иконка compress вместо «архива».
- Индикаторы квоты/контекста — компонент композера (вторая обрезанная пилюля из снимка не воспроизводится).
**Новый компонент:** `.tai-summary` — `background:var(--tai-surface-2);border-radius:var(--tai-r-md);padding:10px 14px;display:flex;flex-direction:column;gap:6px`.
**Предложения по структуре:** Обрезанная пилюля справа в композере на снимке — признак переполнения; при нехватке места прятать подпись контекста (как сделано).

#### context-meter
**Снимки:** context-meter.png
**Макеты:** `mockups/png/context-meter__360-light.png`, `mockups/png/context-meter__360-dark.png`, `mockups/png/context-meter__420-light.png`, `mockups/png/context-meter__420-dark.png`, `mockups/png/context-meter__700-light.png`, `mockups/png/context-meter__700-dark.png`
**Спецификация:**
- Каркас окна (шапка `.tai-head`, лента `.tai-feed`, композер); элементы ленты не сжимаются (`flex-shrink:0`).
- Лента как chat-conversation (время 15:16/15:17).
- Квота 76%: `.tai-meta-chip.is-warn` — рамка `--tai-warning-icon`, текст `--tai-warning`, фон `--tai-warning-bg`, кольцо `.tai-ring` currentColor.
- Адаптив: на 360 подпись «Без контекста» скрыта.
**Иконки:** context, кольцо `.tai-ring` (не иконка).
**Отличия от текущего вида:**
- Предупреждение — янтарная заливка вместо только рамки.
- Знак «!» заменён кольцом-прогрессом.

#### dictation-on
**Снимки:** dictation-on-360.png, dictation-on-dark.png, dictation-on.png
**Макеты:** `mockups/png/dictation-on__360-light.png`, `mockups/png/dictation-on__360-dark.png`, `mockups/png/dictation-on__420-light.png`, `mockups/png/dictation-on__420-dark.png`, `mockups/png/dictation-on__700-light.png`, `mockups/png/dictation-on__700-dark.png`
**Спецификация:**
- Каркас окна (шапка `.tai-head`, лента `.tai-feed`, композер); элементы ленты не сжимаются (`flex-shrink:0`).
- Композер в фокусе `.is-focus` (рамка `--tai-iris`), текст `--tai-fs-15` `--tai-text`.
- Микрофон (запись): фон `--tai-accent-soft`, иконка `--tai-accent`, кольцо `0 0 0 2px var(--tai-info-icon)`, радиус `--tai-r-sm`.
- Адаптив: 360 — кнопка 40.
**Иконки:** mic — запись.
**Отличия от текущего вида:**
- Запись — заливка акцентом + голубое кольцо токеном.
**Новый компонент:** `.tai-btn--icon.is-recording` — `background:var(--tai-accent-soft);color:var(--tai-accent);box-shadow:0 0 0 2px var(--tai-info-icon)` (+ пульс кольца 1.2 с, отключается в reduced-motion).

#### streaming
**Снимки:** streaming.png
**Макеты:** `mockups/png/streaming__360-light.png`, `mockups/png/streaming__360-dark.png`, `mockups/png/streaming__420-light.png`, `mockups/png/streaming__420-dark.png`, `mockups/png/streaming__700-light.png`, `mockups/png/streaming__700-dark.png`
**Спецификация:**
- Каркас окна (шапка `.tai-head`, лента `.tai-feed`, композер); элементы ленты не сжимаются (`flex-shrink:0`).
- Ответ `.tai-answer.is-streaming` — каретка 8×16 `--tai-iris`, мигание.
- Ниже `.tai-waiting` с «Арнаментом».
- Без действий; отправка `.is-stop`; заголовок приглушён.
- Адаптив: перенос.
**Иконки:** arnament, stop.
**Отличия от текущего вида:**
- Каретка печати переливом.
- Текст статуса с мерцанием `.tai-shimmer-text`.

#### waiting-indicator
**Снимки:** waiting-indicator-360.png, waiting-indicator-dark.png, waiting-indicator.png
**Макеты:** `mockups/png/waiting-indicator__360-light.png`, `mockups/png/waiting-indicator__360-dark.png`, `mockups/png/waiting-indicator__420-light.png`, `mockups/png/waiting-indicator__420-dark.png`, `mockups/png/waiting-indicator__700-light.png`, `mockups/png/waiting-indicator__700-dark.png`
**Спецификация:**
- Каркас окна (шапка `.tai-head`, лента `.tai-feed`, композер); элементы ленты не сжимаются (`flex-shrink:0`).
- `.tai-waiting`: «Арнамент» 20×20 + «Смотрю данные портала…» `--tai-fs-13`, `.tai-shimmer-text`.
- Отправка `.is-stop`; заголовок `--tai-text-3`.
**Иконки:** arnament, stop.
**Отличия от текущего вида:**
- Мерцающий текст статуса.

#### waiting-status
**Снимки:** waiting-status.png
**Макеты:** `mockups/png/waiting-status__360-light.png`, `mockups/png/waiting-status__360-dark.png`, `mockups/png/waiting-status__420-light.png`, `mockups/png/waiting-status__420-dark.png`, `mockups/png/waiting-status__700-light.png`, `mockups/png/waiting-status__700-dark.png`
**Спецификация:**
- Каркас окна (шапка `.tai-head`, лента `.tai-feed`, композер); элементы ленты не сжимаются (`flex-shrink:0`).
- Как waiting-indicator; текст «Ищу в базе знаний…».
**Иконки:** arnament, stop.
**Отличия от текущего вида:**
- Как waiting-indicator.

#### remembered
**Снимки:** remembered.png
**Макеты:** `mockups/png/remembered__360-light.png`, `mockups/png/remembered__360-dark.png`, `mockups/png/remembered__420-light.png`, `mockups/png/remembered__420-dark.png`, `mockups/png/remembered__700-light.png`, `mockups/png/remembered__700-dark.png`
**Спецификация:**
- Каркас окна (шапка `.tai-head`, лента `.tai-feed`, композер); элементы ленты не сжимаются (`flex-shrink:0`).
- Строка памяти: `.tai-above-input` (фон `--tai-surface-glass`, рамка `--tai-border`, радиус `--tai-r-md`, `--tai-fs-12` `--tai-text-2`), иконка memory 16 `--tai-accent`, справа `.tai-btn--text.tai-btn--sm` «Забыть» (`--tai-accent`).
- Адаптив: текст в 2 строки на 360.
**Иконки:** memory — запомнено.
**Отличия от текущего вида:**
- Строка в плашке.
- «Забыть» — текстовая кнопка акцентом вместо серого текста.

#### skill-selected
**Снимки:** skill-selected.png
**Макеты:** `mockups/png/skill-selected__360-light.png`, `mockups/png/skill-selected__360-dark.png`, `mockups/png/skill-selected__420-light.png`, `mockups/png/skill-selected__420-dark.png`, `mockups/png/skill-selected__700-light.png`, `mockups/png/skill-selected__700-dark.png`
**Спецификация:**
- Каркас окна (шапка `.tai-head`, лента `.tai-feed`, композер); элементы ленты не сжимаются (`flex-shrink:0`).
- Чип навыка в композере (слот files): `.tai-tag--accent` высотой 28, pill, `--tai-fs-12`/500, иконка skill 12 + «Навык: Письмо после встречи» + `.tai-btn--icon` 22 close.
- Места для уточнения [имя], [дата]: фон `--tai-accent-soft`, текст `--tai-accent-on-soft`, радиус `--tai-r-xs`, padding 0 3.
- Композер `.is-focus`.
**Иконки:** skill — навык; close — снять.
**Отличия от текущего вида:**
- Плейсхолдеры подсвечены.
- Чип в стиле тега акцента.
**Новый компонент:** `.tai-slot` — `background:var(--tai-accent-soft);color:var(--tai-accent-on-soft);border-radius:var(--tai-r-xs);padding:0 3px`.

#### queue
**Снимки:** queue-360.png, queue-dark.png, queue.png
**Макеты:** `mockups/png/queue__360-light.png`, `mockups/png/queue__360-dark.png`, `mockups/png/queue__420-light.png`, `mockups/png/queue__420-dark.png`, `mockups/png/queue__700-light.png`, `mockups/png/queue__700-dark.png`
**Спецификация:**
- Каркас окна (шапка `.tai-head`, лента `.tai-feed`, композер); элементы ленты не сжимаются (`flex-shrink:0`).
- Панель очереди (слот above): фон `--tai-info-bg`, рамка `--tai-border`, радиус `--tai-r-md`, padding 8/8/6/12, `--tai-fs-12`; заголовок `--tai-text-2`; строки `--tai-text` + кнопки `.tai-btn--icon` 28 (иконки 14).
- Ожидание `.tai-waiting`, отправка `.is-stop`.
- Адаптив: 360 — строки переносятся, кнопки 40 (библиотека).
**Иконки:** edit — изменить; close — убрать; arrowDown повёрнут 180° — поднять (нет arrowUp); arnament, stop.
**Отличия от текущего вида:**
- Панель с рамкой.
- Кнопки строк 28 px.
**Новый компонент:** `.tai-queue` — `background:var(--tai-info-bg);border:1px solid var(--tai-border);border-radius:var(--tai-r-md);padding:8px 8px 6px 12px;font-size:var(--tai-fs-12)`; `.tai-queue__row` — `display:flex;align-items:center;gap:4px`.
**Предложения по структуре:** Добавить иконку arrowUp в icons.js.

#### files-attached
**Снимки:** files-attached.png
**Макеты:** `mockups/png/files-attached__360-light.png`, `mockups/png/files-attached__360-dark.png`, `mockups/png/files-attached__420-light.png`, `mockups/png/files-attached__420-dark.png`, `mockups/png/files-attached__700-light.png`, `mockups/png/files-attached__700-dark.png`
**Спецификация:**
- Каркас окна (шапка `.tai-head`, лента `.tai-feed`, композер); элементы ленты не сжимаются (`flex-shrink:0`).
- Файлы в слоте композера: `.tai-file` 40 px, радиус `--tai-r-md`, фон `--tai-surface-2`, рамка `--tai-border`; бейдж типа `.tai-file__icon` 26 (PDF `--tai-chart-5`, XLS `--tai-chart-3`, PNG `--tai-danger-icon`); имя `--tai-fs-12`/500, подпись 11 `--tai-text-3`; убрать — `.tai-btn--icon` 28 close.
- Состояния: готов (471 КБ); читается («читаю…»); ошибка `.is-error` — фон `--tai-danger-bg`, рамка `--tai-danger-icon`, подпись `--tai-danger`.
- Адаптив: чипы переносятся (flex-wrap).
**Иконки:** close — убрать файл.
**Отличия от текущего вида:**
- Двухстрочный чип (имя + статус) вместо однострочной пилюли.
- Заполнен бейдж типа файла (на снимке место пустое).
- Чтение — без анимации; рекомендуется `.tai-skel`/спиннер на бейдже.
**Предложения по структуре:** Для «читаю…» показывать `.tai-spinner` вместо бейджа.

#### files-in-message
**Снимки:** files-in-message.png
**Макеты:** `mockups/png/files-in-message__360-light.png`, `mockups/png/files-in-message__360-dark.png`, `mockups/png/files-in-message__420-light.png`, `mockups/png/files-in-message__420-dark.png`, `mockups/png/files-in-message__700-light.png`, `mockups/png/files-in-message__700-dark.png`
**Спецификация:**
- Каркас окна (шапка `.tai-head`, лента `.tai-feed`, композер); элементы ленты не сжимаются (`flex-shrink:0`).
- Пузырь `.tai-mine` с колонкой: текст + ряд `.tai-file` (без статуса и крестика), выравнивание вправо, gap 6.
- Адаптив: файлы переносятся.
**Иконки:** —(бейджи типов текстом).
**Отличия от текущего вида:**
- Файлы — карточки `.tai-file` вместо градиентных пилюль.
- Бейдж типа файла.

### 2.2 Пустые состояния, ошибки, справка, квота, роли

#### empty-welcome
**Снимки:** empty-welcome.png
**Макеты:** `mockups/png/empty-welcome__360-light.png`, `mockups/png/empty-welcome__360-dark.png`, `mockups/png/empty-welcome__420-light.png`, `mockups/png/empty-welcome__420-dark.png`, `mockups/png/empty-welcome__700-light.png`, `mockups/png/empty-welcome__700-dark.png`
**Спецификация:**
- Каркас окна (шапка, лента `.tai-feed.is-top`, композер).
- Карточка приветствия: `.tai-card--iris`, радиус `--tai-r-xl`, padding 18, gap 12; аватар роли `.tai-mark` 44×44 r14 с иконкой role 20; заголовок `--tai-fs-17`/600, подзаголовок `--tai-fs-13` `--tai-text-3`; контекст `--tai-fs-12` `--tai-text-2`; 3 `.tai-chip` столбиком (iris-рамка 2px, `--tai-iris-tint`, `--tai-fs-13`/500, min-h `--tai-h-control`).
- Композер: квота `.tai-meta-chip.is-warn` 85% (`--tai-warning-bg`/`--tai-warning`).
- Состояния: квота warn.
- Адаптив: 360 — заголовок и чипы переносятся, чипы min-h 40, «Навыки» и подпись «Без контекста» скрыты; 700 — поля ленты 28.
**Иконки:** sparkles, search, phone — чипы; role — аватар; help нет
**Отличия от текущего вида:**
- Аватар роли = `.tai-mark` (перелив) вместо круга-градиента.
- Чипы с иконками слева у всех трёх.
- Квота — пилюля с кольцом и процентом вместо «!»+кольцо.

#### empty-record
**Снимки:** empty-record.png
**Макеты:** `mockups/png/empty-record__360-light.png`, `mockups/png/empty-record__360-dark.png`, `mockups/png/empty-record__420-light.png`, `mockups/png/empty-record__420-dark.png`, `mockups/png/empty-record__700-light.png`, `mockups/png/empty-record__700-dark.png`
**Спецификация:**
- Как empty-welcome; отличается только текст контекста.
- Состояния: нет.
- Адаптив: как empty-welcome.
**Иконки:** как empty-welcome
**Отличия от текущего вида:**
- Как empty-welcome.

#### empty-access-connect
**Снимки:** empty-access-connect.png
**Макеты:** `mockups/png/empty-access-connect__360-light.png`, `mockups/png/empty-access-connect__360-dark.png`, `mockups/png/empty-access-connect__420-light.png`, `mockups/png/empty-access-connect__420-dark.png`, `mockups/png/empty-access-connect__700-light.png`, `mockups/png/empty-access-connect__700-dark.png`
**Спецификация:**
- Каркас окна + карточка приветствия (см. empty-welcome).
- Блок доступа (внутри карточки под чипами): padding 14, gap 8, радиус `--tai-r-lg`, рамка 1px `--tai-border-mine`, фон `--tai-iris-tint`. Заголовок `--tai-fs-13`/600 `--tai-text`; «?» — `.tai-btn--icon` 24×24 `--tai-text-3`; текст `--tai-fs-12` `--tai-text-2`.
- Кнопка «Разрешить доступ»: `.tai-btn--primary.tai-btn--sm` (h `--tai-h-control-sm`, `--tai-iris-fill`, белый `--tai-fs-12`/600, r `--tai-r-md`), иконка key.
- Состояния: квота warn.
- Адаптив: 360 — текст блока переносится, кнопка по ширине текста.
**Иконки:** help — «?» блока; key — кнопка доступа; + каркас
**Отличия от текущего вида:**
- Синяя плоская кнопка → перелив `--primary`.
- Блок доступа получает iris-тинт фон вместо белого.
- Добавлена иконка key в кнопке.
**Новый компонент:** `.tai-access { display:flex; flex-direction:column; gap:8px; padding:14px; border-radius:var(--tai-r-lg); border:1px solid var(--tai-border-mine); background:var(--tai-iris-tint); }` (+ `__title` 600 `--tai-fs-13`, `__text` `--tai-fs-12` `--tai-text-2`)

#### empty-access-install-admin
**Снимки:** empty-access-install-admin.png
**Макеты:** `mockups/png/empty-access-install-admin__360-light.png`, `mockups/png/empty-access-install-admin__360-dark.png`, `mockups/png/empty-access-install-admin__420-light.png`, `mockups/png/empty-access-install-admin__420-dark.png`, `mockups/png/empty-access-install-admin__700-light.png`, `mockups/png/empty-access-install-admin__700-dark.png`
**Спецификация:**
- Как empty-access-connect, без кнопки; ссылка «Настройки помощника → вкладка «Агент»» — `.tai-link` `--tai-fs-12` (подчёркивание `--tai-link-line`).
- Состояния: нет (квота warn).
- Адаптив: длинный текст 7→9 строк на 360.
**Иконки:** help; + каркас
**Отличия от текущего вида:**
- Синяя ссылка → базовая ссылка системы (текст + переливная подводка).
- Блок в iris-тинте.
**Новый компонент:** `.tai-access` (см. empty-access-connect)

#### empty-access-install-user
**Снимки:** empty-access-install-user.png
**Макеты:** `mockups/png/empty-access-install-user__360-light.png`, `mockups/png/empty-access-install-user__360-dark.png`, `mockups/png/empty-access-install-user__420-light.png`, `mockups/png/empty-access-install-user__420-dark.png`, `mockups/png/empty-access-install-user__700-light.png`, `mockups/png/empty-access-install-user__700-dark.png`
**Спецификация:**
- Как empty-access-install-admin, без ссылки и кнопки.
- Состояния: нет.
**Иконки:** help; + каркас
**Отличия от текущего вида:**
- Как empty-access-connect.
**Новый компонент:** `.tai-access`

#### error-answer
**Снимки:** error-answer.png
**Макеты:** `mockups/png/error-answer__360-light.png`, `mockups/png/error-answer__360-dark.png`, `mockups/png/error-answer__420-light.png`, `mockups/png/error-answer__420-dark.png`, `mockups/png/error-answer__700-light.png`, `mockups/png/error-answer__700-dark.png`
**Спецификация:**
- Каркас + приветствие + `<!--@mine-->` «Что горит сегодня?» · 15:17.
- Ошибка: `.tai-alert--danger` (фон `--tai-danger-bg`, r `--tai-r-lg`, padding 12/14, иконка alert 18 `--tai-danger-icon`, текст `--tai-fs-13`/500 `--tai-danger`), в `__actions` `.tai-btn--secondary.tai-btn--sm` «Повторить» с refresh.
- Состояния: ошибка.
- Адаптив: 360 — текст ошибки в 2 строки.
**Иконки:** alert — ошибка; refresh — «Повторить»
**Отличия от текущего вида:**
- Красный текст без подложки → алерт с фоном и иконкой.
- Кнопка внутри алерта, h 32, r `--tai-r-md`.
- Шапка — общий каркас (новый сеанс как framed «+»).

#### error-mcp-auth
**Снимки:** error-mcp-auth.png
**Макеты:** `mockups/png/error-mcp-auth__360-light.png`, `mockups/png/error-mcp-auth__360-dark.png`, `mockups/png/error-mcp-auth__420-light.png`, `mockups/png/error-mcp-auth__420-dark.png`, `mockups/png/error-mcp-auth__700-light.png`, `mockups/png/error-mcp-auth__700-dark.png`
**Спецификация:**
- Как error-answer; пузырь «Мои задачи»; в alert две кнопки gap 8: secondary «Повторить» + primary «Разрешить доступ» (key).
- Адаптив: на 360 кнопки переносятся (flex-wrap) в столбик.
**Иконки:** alert, refresh, key
**Отличия от текущего вида:**
- Кнопки больше не слеплены — зазор 8.
- Синяя → перелив.

#### error-no-access
**Снимки:** error-no-access.png
**Макеты:** `mockups/png/error-no-access__360-light.png`, `mockups/png/error-no-access__360-dark.png`, `mockups/png/error-no-access__420-light.png`, `mockups/png/error-no-access__420-dark.png`, `mockups/png/error-no-access__700-light.png`, `mockups/png/error-no-access__700-dark.png`
**Спецификация:**
- Шапка без роли: `.tai-mark` + заголовок «AI-помощник» (`.tai-head__title`), справа framed «…» (more) и close.
- `.tai-alert--danger` с текстом без кнопок.
- Композер: отправка `.tai-btn--send.is-disabled` (`--tai-surface-3`, `--tai-text-disabled`).
- Состояния: ошибка, отправка disabled.
**Иконки:** spark — логотип; more; close; alert
**Отличия от текущего вида:**
- Карточка ошибки → danger-алерт.
- Disabled-кнопка — нейтральный `--tai-surface-3`.

#### error-quota-exhausted
**Снимки:** error-quota-exhausted-360.png, error-quota-exhausted-dark.png, error-quota-exhausted.png
**Макеты:** `mockups/png/error-quota-exhausted__360-light.png`, `mockups/png/error-quota-exhausted__360-dark.png`, `mockups/png/error-quota-exhausted__420-light.png`, `mockups/png/error-quota-exhausted__420-dark.png`, `mockups/png/error-quota-exhausted__700-light.png`, `mockups/png/error-quota-exhausted__700-dark.png`
**Спецификация:**
- Как error-answer; alert с secondary «Изменить лимиты» (sliders) + «Повторить».
- Композер: квота `.tai-meta-chip.is-full` 100% (`--tai-danger-bg`/`--tai-danger`).
- Состояния: ошибка, квота исчерпана.
**Иконки:** alert, sliders — «Изменить лимиты», refresh
**Отличия от текущего вида:**
- Квотный чип переходит в danger при исчерпании (на снимке — warn «!»).
- Кнопки одной высоты (h-control-sm).

#### error-unavailable
**Снимки:** error-unavailable.png
**Макеты:** `mockups/png/error-unavailable__360-light.png`, `mockups/png/error-unavailable__360-dark.png`, `mockups/png/error-unavailable__420-light.png`, `mockups/png/error-unavailable__420-dark.png`, `mockups/png/error-unavailable__700-light.png`, `mockups/png/error-unavailable__700-dark.png`
**Спецификация:**
- Шапка: логотип + «AI-помощник» + только close.
- `.tai-alert--danger` 1 строка.
- Композер `.tai-composer.is-disabled` (`--tai-surface-2`, рамка `--tai-border`, без тени): «+», контекст, микрофон, отправка — is-disabled; без квоты. Сноска «Ответы AI…».
- Состояния: всё отключено.
**Иконки:** spark, close, alert, plus, context, mic, send
**Отличия от текущего вида:**
- Композер целиком в disabled-виде, а не только кнопка.
- Ошибка в алерте.

#### faq-layer
**Снимки:** faq-layer-360.png, faq-layer-dark.png, faq-layer.png
**Макеты:** `mockups/png/faq-layer__360-light.png`, `mockups/png/faq-layer__360-dark.png`, `mockups/png/faq-layer__420-light.png`, `mockups/png/faq-layer__420-dark.png`, `mockups/png/faq-layer__700-light.png`, `mockups/png/faq-layer__700-dark.png`
**Спецификация:**
- `.tai-layer` на всё окно (`--tai-surface`); шапка 56, разделитель `--tai-border`, заголовок `--tai-fs-15`/600, close — `.tai-btn--icon`.
- Тело padding 16, gap 10: абзац 1 `--tai-fs-13`/1.55 `--tai-text`, абзац 2 `--tai-text-2`.
- Адаптив: 360 — переносы, кнопка close 40×40.
**Иконки:** close
**Отличия от текущего вида:**
- Серый квадрат-крестик → прозрачная icon-кнопка.
- Высота шапки 52→56.

#### faq-over-layer
**Снимки:** faq-over-layer.png
**Макеты:** `mockups/png/faq-over-layer__360-light.png`, `mockups/png/faq-over-layer__360-dark.png`, `mockups/png/faq-over-layer__420-light.png`, `mockups/png/faq-over-layer__420-dark.png`, `mockups/png/faq-over-layer__700-light.png`, `mockups/png/faq-over-layer__700-dark.png`
**Спецификация:**
- Идентично faq-layer (нижний слой не виден).
**Иконки:** close
**Отличия от текущего вида:**
- Как faq-layer.

#### quota-card
**Снимки:** quota-card-360.png, quota-card-dark.png, quota-card.png
**Макеты:** `mockups/png/quota-card__360-light.png`, `mockups/png/quota-card__360-dark.png`, `mockups/png/quota-card__420-light.png`, `mockups/png/quota-card__420-dark.png`, `mockups/png/quota-card__700-light.png`, `mockups/png/quota-card__700-dark.png`
**Спецификация:**
- Поповер `.tai-menu` (абсолютно, left 12, над композером, w 300, max calc(100%-24)), padding 14, gap 10, `--tai-sh-3`, r `--tai-r-lg`.
- Заголовок `--tai-fs-13`/600; тексты `--tai-fs-11`/1.5 `--tai-text-2`; блоки «Сеанс/Неделя» — подзаголовок `--tai-fs-12`/600.
- Бары `.tai-progress` h4: сеанс — `--tai-iris` 34%; неделя — `.is-warn` (`--tai-warning-icon`) 85%, строка процента `--tai-warning`.
- Разделители 1px `--tai-border`; ссылка `.tai-link` `--tai-fs-12`.
- Квотный чип в композере `.is-warn.is-focus` (кольцо фокуса).
- Адаптив: 360 — та же ширина 300, перекрывает приветствие.
**Иконки:** нет новых (каркас)
**Отличия от текущего вида:**
- Голубой бар → перелив; оранжевый → `--tai-warning-icon`.
- Процент недели окрашен warning.
- Синяя ссылка → базовая ссылка.
**Предложения по структуре:** - Поповер квоты частый: стоит выделить `.tai-popover` (= `.tai-menu` с padding 14, gap 10, w 300).

#### roles-dialog
**Снимки:** roles-dialog-360.png, roles-dialog-dark.png, roles-dialog.png
**Макеты:** `mockups/png/roles-dialog__360-light.png`, `mockups/png/roles-dialog__360-dark.png`, `mockups/png/roles-dialog__420-light.png`, `mockups/png/roles-dialog__420-dark.png`, `mockups/png/roles-dialog__700-light.png`, `mockups/png/roles-dialog__700-dark.png`
**Спецификация:**
- `.tai-layer`; шапка: «Выбрать роль» `.tai-layer__title` (не растягивается), «?» help, close сразу после (как на снимке).
- Поиск `.tai-input.is-focus` в `.tai-input-wrap` с search (рамка `--tai-accent`, кольцо `--tai-accent-soft`), padding 12/16.
- Вкладка `.tai-tab.is-selected` «Недавние» с clock и `.tai-count` 1, подчёркивание `--tai-iris`.
- Строки `.tai-row.is-interactive`, r `--tai-r-lg`, padding 10/12: аватар `.tai-mark` круглый 32 с role; название `--tai-fs-14`/600, описание `--tai-fs-12` `--tai-text-2`; звезда `.tai-btn--icon` (у «Контроль руководителя» `.is-on` — `--tai-accent`).
- Выбранная: `.is-selected` (`--tai-accent-soft`) + inset-рамка 1px `--tai-border-mine`.
- Адаптив: 360 — описания в 2 строки, иконки 40×40.
**Иконки:** help, close, search, clock — вкладка, role — аватары, star — избранное
**Отличия от текущего вида:**
- Вкладка-чип серая → подчёркнутая вкладка с переливом.
- Фокус поля — accent + мягкое кольцо вместо двойной тёмной рамки.
- Иконка поиска в поле.
**Предложения по структуре:** - Закрыть стоит сразу за заголовком — лучше прижать вправо (как в других слоях).

### 2.3 Слои и меню

#### layer-disk
**Снимки:** layer-disk.png, layer-disk-360.png, layer-disk-dark.png
**Макеты:** `mockups/png/layer-disk__360-light.png` `mockups/png/layer-disk__360-dark.png` `mockups/png/layer-disk__420-light.png` `mockups/png/layer-disk__420-dark.png` `mockups/png/layer-disk__700-light.png` `mockups/png/layer-disk__700-dark.png` 
**Спецификация:**
- Каркас: Слой `.tai-layer`, шапка `.tai-layer__head` 56px, заголовок `.tai-layer__title` fs-17/600, «?» и «закрыть» — `.tai-btn--icon` 32px (40px на 360), тело `.tai-layer__body` padding 16, gap 12.
- Поиск: `.tai-input-group` = `.tai-input-wrap` (иконка search 16px, `.tai-input` 40px, r-md, border-strong 1.5px) + `.tai-btn--primary` «Найти» 40px.
- Пояснение: fs-12/lh-12, text-3.
- Список: `.tai-row` (min 44px, padding 8/16, разделитель border); иконка типа 32×32 r 7px (`.tai-file__icon` увеличенная), фон chart-4 PDF / chart-3 XLS / chart-1 DOC / chart-5 PPT / chart-6 JPG, текст белый 8.5px/700; название `.tai-row__title` fs-13/500; мета `.tai-row__sub` fs-11 text-3.
- Состояния: строки `.is-interactive` (hover surface-2); «Фото склада.jpg» — disabled: текст и мета text-disabled, плашка типа surface-3.
- Адаптив: на 360 пояснение переносится, иконки-кнопки 40px.
**Иконки:** search — поле; help — «?»; close — закрыть.
**Отличия от текущего вида:** пустое место слева заполнено цветной плашкой типа файла; «Найти» — перелив вместо синей; поле 40px с лупой; строки с разделителями.
**Новый компонент:** `.tai-file__icon--lg { width:32px; height:32px; border-radius:var(--tai-r-sm); }` и `.tai-row.is-disabled { color:var(--tai-text-disabled); cursor:not-allowed; } .tai-row.is-disabled .tai-row__sub{color:var(--tai-text-disabled)} .tai-row.is-disabled .tai-file__icon{background:var(--tai-surface-3);color:var(--tai-text-disabled)}`

#### layer-indicator
**Снимки:** layer-indicator.png, layer-indicator-360.png, layer-indicator-dark.png
**Макеты:** `mockups/png/layer-indicator__360-light.png` `mockups/png/layer-indicator__360-dark.png` `mockups/png/layer-indicator__420-light.png` `mockups/png/layer-indicator__420-dark.png` `mockups/png/layer-indicator__700-light.png` `mockups/png/layer-indicator__700-dark.png` 
**Спецификация:**
- Каркас: Слой `.tai-layer`, шапка `.tai-layer__head` 56px, заголовок `.tai-layer__title` fs-17/600, «?» и «закрыть» — `.tai-btn--icon` 32px (40px на 360), тело `.tai-layer__body` padding 16, gap 12, gap списка 8.
- Строка-вариант (радио): min 44px, padding 8/12, r-md, рамка 1.5px border, фон surface; название fs-13/600, колонка 150px; превью `.tai-waiting` (gap 10, fs-13, text-3), в одну строку с обрезкой.
- Превью: место 20×20. «Как у всех (по умолчанию)» и «Арнамент» — `<i data-i="arnament">` 20px без изменений формы; «Перелив текста» — `.tai-shimmer-text`; «Расшифровка» — font-mono, text, последние символы accent; остальные 9 — нейтральная заглушка 20×20 (r-xs, пунктир border-dash, подпись «20» 7px text-3) — живые превью встраиваются как есть.
- Состояния: выбран «Как у всех» — рамка accent, фон accent-soft, aria-checked. Hover — фон surface-2 (по аналогии с .tai-row).
- Адаптив: на 360 длинные превью обрезаются по ширине строки.
**Иконки:** arnament — превью п.1–2; help, close — шапка.
**Отличия от текущего вида:** выбранная строка — заливка accent-soft + рамка accent вместо тонкой тёмно-фиолетовой; рамки 1.5px, r-md; высота 44px (цель касания).
**Новый компонент:** `.tai-option { display:flex; align-items:center; gap:12px; min-height:44px; padding:8px 12px; border-radius:var(--tai-r-md); border:1.5px solid var(--tai-border); background:var(--tai-surface); } .tai-option.is-hover{background:var(--tai-surface-2)} .tai-option.is-selected{border-color:var(--tai-accent);background:var(--tai-accent-soft)}`
**Предложения по структуре:** «Как у всех (по умолчанию)» и «Арнамент» показывают одно и то же — можно пометить вариант по умолчанию тегом, не дублируя строку.

#### layer-memory
**Снимки:** layer-memory.png, layer-memory-360.png, layer-memory-dark.png
**Макеты:** `mockups/png/layer-memory__360-light.png` `mockups/png/layer-memory__360-dark.png` `mockups/png/layer-memory__420-light.png` `mockups/png/layer-memory__420-dark.png` `mockups/png/layer-memory__700-light.png` `mockups/png/layer-memory__700-dark.png` 
**Спецификация:**
- Каркас: Слой `.tai-layer`, шапка `.tai-layer__head` 56px, заголовок `.tai-layer__title` fs-17/600, «?» и «закрыть» — `.tai-btn--icon` 32px (40px на 360), тело `.tai-layer__body` padding 16, gap 12.
- Пояснение fs-12 text-3. Ввод: `.tai-textarea` min 60px (2 строки) + `.tai-btn--primary` «Запомнить» 40px, выравнивание по верху, gap 8.
- Счётчик «Фактов: 4 из 50» — `.tai-hint` fs-11 text-3.
- Список `.tai-row`, верхний разделитель border; текст fs-13/400 text; справа `.tai-btn--icon` edit и trash.
- Маркер «запомнил сам» у строк 2–3 — pin 14px accent перед текстом.
- Адаптив: на 360 строки 1 и 3 в 2 строки, плейсхолдер переносится.
**Иконки:** pin — маркер факта (ближайшая по смыслу к «закреплено/сам запомнил»); edit — редактировать; trash — забыть; help, close.
**Отличия от текущего вида:** действия — значки 32px с hover; маркер окрашен accent; кнопка — перелив.

#### layer-sessions
**Снимки:** layer-sessions.png, layer-sessions-360.png, layer-sessions-dark.png
**Макеты:** `mockups/png/layer-sessions__360-light.png` `mockups/png/layer-sessions__360-dark.png` `mockups/png/layer-sessions__420-light.png` `mockups/png/layer-sessions__420-dark.png` `mockups/png/layer-sessions__700-light.png` `mockups/png/layer-sessions__700-dark.png` 
**Спецификация:**
- Каркас: Слой `.tai-layer`, шапка `.tai-layer__head` 56px, заголовок `.tai-layer__title` fs-17/600, «?» и «закрыть» — `.tai-btn--icon` 32px (40px на 360), тело `.tai-layer__body` padding 16, gap 12.
- Ряд: `.tai-btn--primary` «+ Новый сеанс» (иконка plus) + `.tai-input-wrap` поиск (flex 1, min 160px, flex-wrap).
- «Выбрать несколько» — `.tai-btn--secondary.tai-btn--sm` с иконкой check.
- Список `.tai-row.is-interactive`: название fs-13/500, мета fs-11 text-3.
- Состояния: первая строка `.is-hover` (surface-2) с видимой кнопкой trash; на остальных кнопка появляется при наведении.
- Адаптив: на 360 поиск может уйти на новую строку (flex-wrap); на 420 в ряд.
**Иконки:** plus — новый сеанс; search — поиск; check — выбрать несколько (замена отсутствующей «чекбокс-список»); trash — удалить; help, close.
**Отличия от текущего вида:** кнопки 40/32px вместо 24px; поиск с лупой; hover-строка подсвечена.

#### layer-tasks
**Снимки:** layer-tasks.png, layer-tasks-360.png, layer-tasks-dark.png
**Макеты:** `mockups/png/layer-tasks__360-light.png` `mockups/png/layer-tasks__360-dark.png` `mockups/png/layer-tasks__420-light.png` `mockups/png/layer-tasks__420-dark.png` `mockups/png/layer-tasks__700-light.png` `mockups/png/layer-tasks__700-dark.png` 
**Спецификация:**
- Каркас: Слой `.tai-layer`, шапка `.tai-layer__head` 56px, заголовок `.tai-layer__title` fs-17/600, «?» и «закрыть» — `.tai-btn--icon` 32px (40px на 360), тело `.tai-layer__body` padding 16, gap 12.
- Пояснение fs-12 text-3; «Обновить» — `.tai-btn--secondary.tai-btn--sm` + refresh.
- Строка задачи: `.tai-row.is-interactive`, align start; заголовок fs-13/600; мета fs-11 с иконкой статуса 14px, gap 6.
- Статусы: выполняется — `.tai-spinner` 14px; в очереди — clock text-3 + кнопка close «Отменить»; готово — checkCircle success-icon; ошибка — alert danger-icon, мета danger, строка причины fs-12 danger + кнопка refresh «Повторить».
- Адаптив: на 360 заголовки переносятся на 2 строки.
**Иконки:** refresh — обновить/повторить; clock — в очереди; checkCircle — готово; alert — ошибка; close — отменить; help, close.
**Отличия от текущего вида:** статусы окрашены семантическими токенами; спиннер — `.tai-spinner`; строки с разделителями.

#### layer-task-detail
**Снимки:** layer-task-detail.png
**Макеты:** `mockups/png/layer-task-detail__360-light.png` `mockups/png/layer-task-detail__360-dark.png` `mockups/png/layer-task-detail__420-light.png` `mockups/png/layer-task-detail__420-dark.png` `mockups/png/layer-task-detail__700-light.png` `mockups/png/layer-task-detail__700-dark.png`  ; загрузка: `mockups/png/layer-task-detail-loading__360-light.png` `mockups/png/layer-task-detail-loading__360-dark.png` `mockups/png/layer-task-detail-loading__420-light.png` `mockups/png/layer-task-detail-loading__420-dark.png` `mockups/png/layer-task-detail-loading__700-light.png` `mockups/png/layer-task-detail-loading__700-dark.png` 
**Спецификация:**
- Каркас: Слой `.tai-layer`, шапка `.tai-layer__head` 56px, заголовок `.tai-layer__title` fs-17/600, «?» и «закрыть» — `.tai-btn--icon` 32px (40px на 360), тело `.tai-layer__body` padding 16, gap 12; в шапке без «?».
- «К задачам» — `.tai-btn--secondary.tai-btn--sm` + back, под карточкой (порядок как на снимке: содержимое, затем кнопка).
- Карточка `.tai-card.tai-card--flat` (r-lg, border): заголовок `.tai-h3` fs-15/600 «Поставить задачи по пропущенным звонкам за неделю»; мета fs-11 text-3 с clock «в очереди · сегодня 15:16»; подвал — `.tai-btn--secondary.tai-btn--sm` «Отменить» (close). Данные взяты из layer-tasks (на снимке карточка не успела загрузиться).
- Состояния: загрузка (фрагмент layer-task-detail-loading) — `.tai-spinner` 18px + `.tai-skel` полосы 16/16/12px (ширины 280max/70%/45%), кнопка-скелетон 110×30 r-md; aria-busy на теле.
**Иконки:** back — к задачам; clock — статус; close — отменить/закрыть.
**Отличия от текущего вида:** вместо одиночного серого значка — скелетон карточки.
**Предложения по структуре:** состав карточки задачи на снимке не виден — показан минимальный набор полей из списка; уточнить реальные поля (результат, шаги).

#### more-menu
**Снимки:** more-menu.png, more-menu-360.png, more-menu-dark.png
**Макеты:** `mockups/png/more-menu__360-light.png` `mockups/png/more-menu__360-dark.png` `mockups/png/more-menu__420-light.png` `mockups/png/more-menu__420-dark.png` `mockups/png/more-menu__700-light.png` `mockups/png/more-menu__700-dark.png` 
**Спецификация:**
- Фон: каркас окна (шапка, приветствие, композер).
- `.tai-menu` 230px, absolute top 60 / right 12, r-lg, sh-3; пункты `.tai-menu__item` 36px, иконка 18px text-3, текст fs-13/500; «?» — `.tai-btn--icon` 24px справа; разделитель `.tai-menu__sep` перед «В левое меню».
- Состояния: «Звук диктовки» включён — `.tai-menu__hint` «вкл» accent; кнопка «Ещё» в шапке активна (accent-soft / accent).
- Адаптив: на 360 меню прижато к правому краю окна, ширина та же.
**Иконки:** sun — Мой день; sessions — Сеансы; memory — Память; task — Задачи; indicator — Индикатор; mic — Звук диктовки (динамика нет); pin — В левое меню; plug — Переподключить MCP; help — «?».
**Отличия от текущего вида:** разделитель между настройками и служебными пунктами; «вкл» акцентом.

#### plus-menu
**Снимки:** plus-menu.png, plus-menu-360.png, plus-menu-dark.png
**Макеты:** `mockups/png/plus-menu__360-light.png` `mockups/png/plus-menu__360-dark.png` `mockups/png/plus-menu__420-light.png` `mockups/png/plus-menu__420-dark.png` `mockups/png/plus-menu__700-light.png` `mockups/png/plus-menu__700-dark.png` 
**Спецификация:**
- `.tai-menu` 220px над композером (absolute bottom 92 / left 24), перекрывает его; 3 пункта 36px + «?» 24px.
- Состояния: кнопка «+» в композере активна (accent-soft / accent).
- Адаптив: одинаково на всех ширинах (на 420 меню тоже показано — на исходном 420 его не было видно).
**Иконки:** attach — Файл; disk — Файлы Диска; skill — Навыки; help.
**Отличия от текущего вида:** тень sh-3, r-lg; активный «+».

#### prompts-menu
**Снимки:** prompts-menu.png, prompts-menu-360.png, prompts-menu-dark.png
**Макеты:** `mockups/png/prompts-menu__360-light.png` `mockups/png/prompts-menu__360-dark.png` `mockups/png/prompts-menu__420-light.png` `mockups/png/prompts-menu__420-dark.png` `mockups/png/prompts-menu__700-light.png` `mockups/png/prompts-menu__700-dark.png` 
**Спецификация:**
- Вуаль `.tai-scrim` (overlay), лист снизу на всю ширину, max-height 80%, фон surface, верхние углы r-xl, sh-3; грабер 40×4 border-strong r-pill.
- Заголовок fs-17/600 + «?»; пояснение fs-12 text-3, клавиши — `.tai-kbd`; поиск `.tai-input-wrap` 40px.
- Роль: `.tai-mark` 32px (role) + имя fs-13/600 accent + «Изменить роль» `.tai-link` fs-12 text-3; разделитель border.
- Группы: подзаголовок `.tai-caps` fs-11; пункты `.tai-menu__item` 32px, иконка 18px text-3, fs-13; `.tai-menu__sep` между группами.
- «Библиотека промптов» — `.tai-btn--text` (accent).
- Адаптив: на 360 пояснение переносится иначе; лист тот же.
**Иконки:** help; search; role — аватар роли; star — Избранные; mail — Письмо после встречи; list — Сделки без движения; calendar — План на день; phone — Разбор звонка.
**Отличия от текущего вида:** подзаголовки групп капсом; клавиши в рамках `.tai-kbd`; иконки промптов по смыслу вместо одинаковых серых.
**Новый компонент:** `.tai-sheet { position:absolute; left:0; right:0; bottom:0; max-height:80%; background:var(--tai-surface); border-radius:var(--tai-r-xl) var(--tai-r-xl) 0 0; box-shadow:var(--tai-sh-3); display:flex; flex-direction:column; } .tai-sheet__grab { width:40px; height:4px; border-radius:var(--tai-r-pill); background:var(--tai-border-strong); margin:8px auto 4px; }`

### 2.4 Виджеты — часть 1

#### widget-actions
**Снимки:** widget-actions.png, widget-actions-360.png, widget-actions-dark.png
**Макеты:** `mockups/png/widget-actions__360-light.png`, `mockups/png/widget-actions__360-dark.png`, `mockups/png/widget-actions__420-light.png`, `mockups/png/widget-actions__420-dark.png`, `mockups/png/widget-actions__700-light.png`, `mockups/png/widget-actions__700-dark.png`
**Спецификация:**
- Каркас окна (шапка, подпись помощника, вводная `.tai-answer` fs-14, ряд `@actions`, композер). Оболочка `.tai-widget`: фон surface-glass, рамка 1px border, радиус r-lg (14), тень sh-1; заголовок `.tai-widget__title` fs-14/600, отступ головы 12/16/0, тело 12/16/14, gap 10, текст fs-13/1.45.
- Список: `.tai-chips` колонкой, выравнивание влево, gap 8; каждая `.tai-chip` (min-h h-control, pad 6/14/6/12, r-pill, рамка 2px iris по фону iris-tint, текст chip-text fs-13/500, иконка 14px chip-icon).
- Состояния: hover — iris-tint-hover; active — сдвиг 1px; disabled — opacity .5.
- Адаптив: на 360 min-h 40px (библиотека); ширина по контенту, без растяжения.
**Иконки:** phone — «Перезвонить клиенту»; edit — «Написать письмо с КП»; calendar — «Назначить встречу»; search — «Найти похожие сделки»
**Отличия от текущего вида:**
- Пилюли-кнопки заменены на `.tai-chip` (единый вид подсказок-действий).
- Иконки 14px в цвете chip-icon вместо фиолетовых 12px.
- Виджет получил стандартную оболочку и тень.

#### widget-bars
**Снимки:** widget-bars.png, widget-bars-360.png, widget-bars-dark.png
**Макеты:** `mockups/png/widget-bars__360-light.png`, `mockups/png/widget-bars__360-dark.png`, `mockups/png/widget-bars__420-light.png`, `mockups/png/widget-bars__420-dark.png`, `mockups/png/widget-bars__700-light.png`, `mockups/png/widget-bars__700-dark.png`
**Спецификация:**
- Каркас окна (шапка, подпись помощника, вводная `.tai-answer` fs-14, ряд `@actions`, композер). Оболочка `.tai-widget`: фон surface-glass, рамка 1px border, радиус r-lg (14), тень sh-1; заголовок `.tai-widget__title` fs-14/600, отступ головы 12/16/0, тело 12/16/14, gap 10, текст fs-13/1.45.
- Строка: grid `minmax(96px,34%) 1fr auto`, gap 12, шаг строк 12; имя fs-13 text; значение tabular-nums, text-2, nowrap.
- Полоса: `.tai-progress` высота 8px, трек surface-3, заливка **var(--tai-chart-2)** (одна серия), r-pill; ширина = значение/максимум (64→100%, 51→80%, 38→59%, 22→34%).
- Доступность: секция `role="img"` + aria-label.
- Адаптив: колонка трека тянется; на 360 трек ~110px, на 700 ~360px.
**Иконки:** нет
**Отличия от текущего вида:**
- Трек и заливка на токенах (surface-3 / chart-2) вместо серого и тёмно-фиолетового.
- Высота полос 8, шаг строк ровный 12px.
- Колонка имён резиновая (минимум 96px).

#### widget-birthday
**Снимки:** widget-birthday.png, widget-birthday-360.png, widget-birthday-dark.png
**Макеты:** `mockups/png/widget-birthday__360-light.png`, `mockups/png/widget-birthday__360-dark.png`, `mockups/png/widget-birthday__420-light.png`, `mockups/png/widget-birthday__420-dark.png`, `mockups/png/widget-birthday__700-light.png`, `mockups/png/widget-birthday__700-dark.png`
**Спецификация:**
- Каркас окна (шапка, подпись помощника, вводная `.tai-answer` fs-14, ряд `@actions`, композер). Оболочка `.tai-widget`: фон surface-glass, рамка 1px border, радиус r-lg (14), тень sh-1; заголовок `.tai-widget__title` fs-14/600, отступ головы 12/16/0, тело 12/16/14, gap 10, текст fs-13/1.45.
- Голова: `.tai-avatar` 32px (surface-3, инициалы «ОК» 12/600, text-2) + имя-ссылка `.tai-widget__title` (подчёркивание link-line 1.5px) + `.tai-widget__sub` fs-11 text-3.
- Поле: `.tai-textarea` (min-h 88, pad 10/12, рамка 1.5px border-strong, r-md, fs-14, lh 1.6), resize vertical.
- Кнопки колонкой влево, gap 8: `.tai-btn--primary` («Отправить в чат», iris-fill, белый), `.tai-btn--secondary` («Сгенерировать заново»).
- Состояния: поле focus — рамка accent + кольцо 3px accent-soft; primary hover brightness 1.08; loading — спиннер на кнопке.
- Адаптив: подпись переносится; кнопки по контенту.
**Иконки:** send — «Отправить в чат»; refresh — «Сгенерировать заново» (в исходнике карандаш; refresh точнее по смыслу, edit — альтернатива)
**Отличия от текущего вида:**
- Пустой кремовый круг заменён аватаром с инициалами (если фото нет).
- Кнопки — прямоугольные r-md вместо пилюль.
- Поле — стандартный `.tai-textarea`.

#### widget-booking
**Снимки:** widget-booking.png, widget-booking-360.png, widget-booking-dark.png
**Макеты:** `mockups/png/widget-booking__360-light.png`, `mockups/png/widget-booking__360-dark.png`, `mockups/png/widget-booking__420-light.png`, `mockups/png/widget-booking__420-dark.png`, `mockups/png/widget-booking__700-light.png`, `mockups/png/widget-booking__700-dark.png`
**Спецификация:**
- Каркас окна (шапка, подпись помощника, вводная `.tai-answer` fs-14, ряд `@actions`, композер). Оболочка `.tai-widget`: фон surface-glass, рамка 1px border, радиус r-lg (14), тень sh-1; заголовок `.tai-widget__title` fs-14/600, отступ головы 12/16/0, тело 12/16/14, gap 10, текст fs-13/1.45.
- Заголовок `.tai-widget__title` fs-14/600.
- Строки `.tai-row` (pad 12/0, gap 12, разделитель 1px border): время 84px fs-13/600 tabular-nums; имя-ссылка fs-14/600; «исполнитель · услуга» text-3; телефон text-2 + теги; заметка text.
- Теги `.tai-tag` h22 r-xs fs-11/600: `--success` (success-bg/success) «подтверждена», «пришёл»; `--warning` (warning-bg/warning) «не подтверждена».
- Кнопка «Позвонить»: `.tai-btn--icon.tai-btn--icon-framed` 36px, r-md, рамка border, aria-label.
- Футер `.tai-widget__foot` с верхней линией border, pad 12/16/14: ссылка «Журнал записи» + текст.
- Адаптив: на 360 «услуга» переносится, кнопка 40px.
**Иконки:** phone — кнопка звонка в строках 1–2 (в исходнике пустой квадрат — смысл предположен)
**Отличия от текущего вида:**
- Разделитель «исполнитель   услуга» — средняя точка вместо двойного пробела.
- Круглая кнопка с пустым квадратом стала значковой кнопкой с телефоном.
- Бейджи — стандартные `.tai-tag` (r-xs, а не пилюля).
**Предложения по структуре:**
- Уточнить действие круглой кнопки (позвонить / подтвердить запись) — в исходнике иконка не отрисована.

#### widget-chart-area
**Снимки:** widget-chart-area.png, widget-chart-area-360.png, widget-chart-area-dark.png
**Макеты:** `mockups/png/widget-chart-area__360-light.png`, `mockups/png/widget-chart-area__360-dark.png`, `mockups/png/widget-chart-area__420-light.png`, `mockups/png/widget-chart-area__420-dark.png`, `mockups/png/widget-chart-area__700-light.png`, `mockups/png/widget-chart-area__700-dark.png`
**Спецификация:**
- Каркас окна (шапка, подпись помощника, вводная `.tai-answer` fs-14, ряд `@actions`, композер). Оболочка `.tai-widget`: фон surface-glass, рамка 1px border, радиус r-lg (14), тень sh-1; заголовок `.tai-widget__title` fs-14/600, отступ головы 12/16/0, тело 12/16/14, gap 10, текст fs-13/1.45.
- График: инлайн-SVG viewBox 320×160, width 100% (на 420 ≈ 346×173, на 360 ≈ 296×148 — подписи ≈10.6px, на 700 ≈ 626×313 — масштабируется; в коде лучше фиксировать шрифт 11.5px и пересчитывать viewBox по ширине). Поле построения x 34–312, y 10–136. Сетка — горизонтальные линии 1px **var(--tai-chart-grid)**; подписи осей **var(--tai-chart-axis)** 11.5px (fs-11), Y по правому краю с отступом 6, X по центру точки/группы на y 154.
- Под графиком строка: `.tai-legend` (маркер 10×10, радиус 3, fs-11 text-2, gap 6/14) + справа `.tai-btn--text.tai-btn--sm` «Таблица» (accent, hover accent-soft) с иконкой list.
- Серия «Лиды, лидов»: **var(--tai-chart-1)**; линия 2px, round-join; точки r 3.5 (Ø7) заливка chart-1, обводка 1.5px **var(--tai-surface)**; площадь — chart-1 с fill-opacity .14. Y 0/10/20/30/40; X «20.10», «22.10», «24.10», «26.10» (каждая 2-я из 7 точек).
- Адаптив: см. масштаб выше; легенда и «Таблица» переносятся при нехватке места.
**Иконки:** list — кнопка «Таблица»
**Отличия от текущего вида:**
- Цвета серии и сетки — токены chart-1 / chart-grid.
- «Таблица» — текстовая кнопка с иконкой вместо голой синей ссылки.
- Маркер легенды r 3.

#### widget-chart-column
**Снимки:** widget-chart-column.png, widget-chart-column-360.png, widget-chart-column-dark.png
**Макеты:** `mockups/png/widget-chart-column__360-light.png`, `mockups/png/widget-chart-column__360-dark.png`, `mockups/png/widget-chart-column__420-light.png`, `mockups/png/widget-chart-column__420-dark.png`, `mockups/png/widget-chart-column__700-light.png`, `mockups/png/widget-chart-column__700-dark.png`
**Спецификация:**
- Каркас окна (шапка, подпись помощника, вводная `.tai-answer` fs-14, ряд `@actions`, композер). Оболочка `.tai-widget`: фон surface-glass, рамка 1px border, радиус r-lg (14), тень sh-1; заголовок `.tai-widget__title` fs-14/600, отступ головы 12/16/0, тело 12/16/14, gap 10, текст fs-13/1.45.
- График: инлайн-SVG viewBox 320×160, width 100% (на 420 ≈ 346×173, на 360 ≈ 296×148 — подписи ≈10.6px, на 700 ≈ 626×313 — масштабируется; в коде лучше фиксировать шрифт 11.5px и пересчитывать viewBox по ширине). Поле построения x 34–312, y 10–136. Сетка — горизонтальные линии 1px **var(--tai-chart-grid)**; подписи осей **var(--tai-chart-axis)** 11.5px (fs-11), Y по правому краю с отступом 6, X по центру точки/группы на y 154.
- Под графиком строка: `.tai-legend` (маркер 10×10, радиус 3, fs-11 text-2, gap 6/14) + справа `.tai-btn--text.tai-btn--sm` «Таблица» (accent, hover accent-soft) с иконкой list.
- Серии: «Выиграно, сделок» **var(--tai-chart-1)**, «Проиграно, сделок» **var(--tai-chart-6)** (коралл вместо оранжевого — палитра). Столбец 26 ед. (≈28px на 420), зазор в группе 2, ширина группы 69.5; скругление сверху 3. Y 0/5/10/15; X «Петрова», «Смирнов», «Ким», «Орлов».
**Иконки:** list — «Таблица»
**Отличия от текущего вида:**
- Оранжевая серия → chart-6.
- Столбцы чуть уже (≈28px), группы по центру категорий.
- Токены сетки/подписей.

#### widget-chart-line
**Снимки:** widget-chart-line.png, widget-chart-line-360.png, widget-chart-line-dark.png
**Макеты:** `mockups/png/widget-chart-line__360-light.png`, `mockups/png/widget-chart-line__360-dark.png`, `mockups/png/widget-chart-line__420-light.png`, `mockups/png/widget-chart-line__420-dark.png`, `mockups/png/widget-chart-line__700-light.png`, `mockups/png/widget-chart-line__700-dark.png`
**Спецификация:**
- Каркас окна (шапка, подпись помощника, вводная `.tai-answer` fs-14, ряд `@actions`, композер). Оболочка `.tai-widget`: фон surface-glass, рамка 1px border, радиус r-lg (14), тень sh-1; заголовок `.tai-widget__title` fs-14/600, отступ головы 12/16/0, тело 12/16/14, gap 10, текст fs-13/1.45.
- График: инлайн-SVG viewBox 320×160, width 100% (на 420 ≈ 346×173, на 360 ≈ 296×148 — подписи ≈10.6px, на 700 ≈ 626×313 — масштабируется; в коде лучше фиксировать шрифт 11.5px и пересчитывать viewBox по ширине). Поле построения x 34–312, y 10–136. Сетка — горизонтальные линии 1px **var(--tai-chart-grid)**; подписи осей **var(--tai-chart-axis)** 11.5px (fs-11), Y по правому краю с отступом 6, X по центру точки/группы на y 154.
- Под графиком строка: `.tai-legend` (маркер 10×10, радиус 3, fs-11 text-2, gap 6/14) + справа `.tai-btn--text.tai-btn--sm` «Таблица» (accent, hover accent-soft) с иконкой list.
- Серии: «2026, тыс. ₽» **var(--tai-chart-1)** (рисуется поверх), «2025, тыс. ₽» **var(--tai-chart-6)**; линии 2px, точки Ø7 с обводкой surface 1.5px. 8 точек, шаг ≈37 ед. Y 0/200/400/600; X «Нед 36», «Нед 38», «Нед 40», «Нед 42».
**Иконки:** list — «Таблица»
**Отличия от текущего вида:**
- Оранжевая серия → chart-6.
- Точки с обводкой surface — читаются в пересечениях линий.
- Токены сетки/подписей.

#### widget-doc
**Снимки:** widget-doc.png, widget-doc-360.png, widget-doc-dark.png
**Макеты:** `mockups/png/widget-doc__360-light.png`, `mockups/png/widget-doc__360-dark.png`, `mockups/png/widget-doc__420-light.png`, `mockups/png/widget-doc__420-dark.png`, `mockups/png/widget-doc__700-light.png`, `mockups/png/widget-doc__700-dark.png`
**Спецификация:**
- Каркас окна (шапка, подпись помощника, вводная `.tai-answer` fs-14, ряд `@actions`, композер). Оболочка `.tai-widget`: фон surface-glass, рамка 1px border, радиус r-lg (14), тень sh-1; заголовок `.tai-widget__title` fs-14/600, отступ головы 12/16/0, тело 12/16/14, gap 10, текст fs-13/1.45.
- Без заголовка; `.tai-list` прямо в оболочке. Строка `.tai-row` pad 12/16, выравнивание top, разделитель border.
- Иконка `.tai-widget__icon` 30×30 r 9, accent-soft / accent, glyph 16.
- Заголовок-ссылка fs-14/600; мета `.tai-row__sub` fs-11 text-3; описание text-2 fs-13; теги `.tai-tag` (surface-2 / text-2, h22, r-xs), gap 6.
- Адаптив: длинный заголовок переносится, теги — flex-wrap.
**Иконки:** doc — иконка статьи
**Отличия от текущего вида:**
- Серый квадрат → плашка `.tai-widget__icon` с doc.
- Теги r-xs вместо пилюль.
- Заголовки fs-14 вместо ~18.

#### widget-donut
**Снимки:** widget-donut.png, widget-donut-360.png, widget-donut-dark.png
**Макеты:** `mockups/png/widget-donut__360-light.png`, `mockups/png/widget-donut__360-dark.png`, `mockups/png/widget-donut__420-light.png`, `mockups/png/widget-donut__420-dark.png`, `mockups/png/widget-donut__700-light.png`, `mockups/png/widget-donut__700-dark.png`
**Спецификация:**
- Каркас окна (шапка, подпись помощника, вводная `.tai-answer` fs-14, ряд `@actions`, композер). Оболочка `.tai-widget`: фон surface-glass, рамка 1px border, радиус r-lg (14), тень sh-1; заголовок `.tai-widget__title` fs-14/600, отступ головы 12/16/0, тело 12/16/14, gap 10, текст fs-13/1.45.
- Кольцо: SVG 120×120, r 51, толщина 18, начало с 12 ч по часовой; зазор между сегментами 2 ед. (просвет фона). Центр «306» 17px/700 text.
- Сегменты/легенда токенами: Сайт **chart-1**, Звонки **chart-6**, Telegram **chart-4**, Рекомендации **chart-3**, Выставки **chart-5**, Другое **chart-8**.
- Легенда: список колонкой, gap 5, маркер 10×10 r 3, fs-12 text-2.
- Раскладка: тело flex-row wrap, gap 14/20, кольцо слева, легенда справа.
- Адаптив: на 360 легенда уходит под кольцо, на 420/700 — рядом.
**Иконки:** нет
**Отличия от текущего вида:**
- Палитра сегментов на токенах chart-*.
- Зазоры — разрывом штриха, а не белой обводкой (работает в тёмной теме).
- Легенда справа от кольца при ширине ≥ 400.

#### widget-emaildraft
**Снимки:** widget-emaildraft.png, widget-emaildraft-360.png, widget-emaildraft-dark.png
**Макеты:** `mockups/png/widget-emaildraft__360-light.png`, `mockups/png/widget-emaildraft__360-dark.png`, `mockups/png/widget-emaildraft__420-light.png`, `mockups/png/widget-emaildraft__420-dark.png`, `mockups/png/widget-emaildraft__700-light.png`, `mockups/png/widget-emaildraft__700-dark.png`
**Спецификация:**
- Каркас окна (шапка, подпись помощника, вводная `.tai-answer` fs-14, ряд `@actions`, композер). Оболочка `.tai-widget`: фон surface-glass, рамка 1px border, радиус r-lg (14), тень sh-1; заголовок `.tai-widget__title` fs-14/600, отступ головы 12/16/0, тело 12/16/14, gap 10, текст fs-13/1.45.
- Голова: `.tai-widget__icon` (mail) + заголовок «Черновик письма».
- Поля: `.tai-kv` с колонками `auto 1fr`, gap 6/12; dt text-3, dd text, fs-13.
- Тело письма: фон surface-2, рамка 1px border, r-md, pad 12/14, абзацы gap 10, lh 1.55.
- Футер `.tai-widget__foot` вправо: `.tai-btn--secondary` «Открыть черновик», `.tai-btn--primary` «Отправить».
- Адаптив: на 360 кнопки переносятся (flex-wrap, выравнивание вправо), на 420/700 — в ряд.
**Иконки:** mail — голова; external — «Открыть черновик»; send — «Отправить»
**Отличия от текущего вида:**
- Иконка письма — в плашке accent-soft.
- Тело письма с рамкой border на surface-2.
- Кнопки r-md вместо пилюль.

#### widget-freeslots
**Снимки:** widget-freeslots.png, widget-freeslots-360.png, widget-freeslots-dark.png
**Макеты:** `mockups/png/widget-freeslots__360-light.png`, `mockups/png/widget-freeslots__360-dark.png`, `mockups/png/widget-freeslots__420-light.png`, `mockups/png/widget-freeslots__420-dark.png`, `mockups/png/widget-freeslots__700-light.png`, `mockups/png/widget-freeslots__700-dark.png`
**Спецификация:**
- Каркас окна (шапка, подпись помощника, вводная `.tai-answer` fs-14, ряд `@actions`, композер). Оболочка `.tai-widget`: фон surface-glass, рамка 1px border, радиус r-lg (14), тень sh-1; заголовок `.tai-widget__title` fs-14/600, отступ головы 12/16/0, тело 12/16/14, gap 10, текст fs-13/1.45.
- Сетка слотов: grid `repeat(auto-fill,minmax(104px,1fr))`, gap 8. Слот `.tai-pill` высота 36, текст fs-13/500 tabular-nums, рамка border-strong, surface, по центру.
- Состояния: hover surface-2; выбранный — `.is-selected` (accent-soft, рамка accent, текст accent-on-soft).
- Адаптив: 360 → 2–3 в ряд, 420 → 3, 700 → 5 в одну строку.
**Иконки:** нет
**Отличия от текущего вида:**
- Градиентные пилюли заменены нейтральным `.tai-pill` (выбор, а не подсказка).
- Слоты тянутся по сетке, одинаковой ширины.
- Явное состояние выбора.

### 2.5 Виджеты — часть 2

#### widget-funnel
**Снимки:** widget-funnel.png, widget-funnel-360.png, widget-funnel-dark.png
**Макеты:** `mockups/png/widget-funnel__360-light.png`, `mockups/png/widget-funnel__360-dark.png`, `mockups/png/widget-funnel__420-light.png`, `mockups/png/widget-funnel__420-dark.png`, `mockups/png/widget-funnel__700-light.png`, `mockups/png/widget-funnel__700-dark.png`
**Спецификация:**
- Каркас окна: шапка, лента (подпись помощника, ответ `.tai-answer`, виджет, `.tai-msg-actions`), композер. Виджет `.tai-widget` (фон surface-glass, рамка border, r-lg, sh-1); шапка `.tai-widget__head` 12/16/0, значок 30px r 9px accent-soft/accent, заголовок fs-14 600; тело 12/16/14, gap 10, fs-13.
- Полоса стадии: высота 36, r-sm, фон iris-tint, рамка border, отступы 0/12; ширина 100/82/64/54/48% (не меньше 150px), по центру; название fs-13, число 600.
- Переход: arrowDown 16px accent + % 600 accent-on-soft, « · от начала N%» text-3 fs-12.
- Футер `.tai-widget__foot`: «Итоговая конверсия: 13%» 600 fs-13.
- Состояния: нет. Адаптив: на 360 полосы держат пропорции; минимум 150px, чтобы текст не обрезался.
**Иконки:** funnel — значок шапки; arrowDown — переходы
**Отличия от текущего вида:**
- Градиент на полосах заменён на iris-tint с рамкой.
- Пропорции ширины чуть выровнены, чтобы подписи помещались.
- Добавлен значок шапки.

#### widget-kpi
**Снимки:** widget-kpi.png, widget-kpi-360.png, widget-kpi-dark.png
**Макеты:** `mockups/png/widget-kpi__360-light.png`, `mockups/png/widget-kpi__360-dark.png`, `mockups/png/widget-kpi__420-light.png`, `mockups/png/widget-kpi__420-dark.png`, `mockups/png/widget-kpi__700-light.png`, `mockups/png/widget-kpi__700-dark.png`
**Спецификация:**
- Каркас окна: шапка, лента (подпись помощника, ответ `.tai-answer`, виджет, `.tai-msg-actions`), композер. Виджет `.tai-widget` (фон surface-glass, рамка border, r-lg, sh-1); шапка `.tai-widget__head` 12/16/0, значок 30px r 9px accent-soft/accent, заголовок fs-14 600; тело 12/16/14, gap 10, fs-13.
- Сетка 2×2 (grid, gap 8). Плитка: padding 12, r-md, iris-tint, рамка border; значение fs-20 700 tabular; метка fs-13 text-2; подпись `.tai-delta` is-up/is-down (success/danger) или text-3 fs-11 (без тренда).
- Тренд: стрелка 16px в `.tai-delta` (вверх — arrowDown, повёрнутая на 180°), aria-label «рост»/«падение».
- Спарклайн: SVG 100%×24, линия chart-1 2px.
- Адаптив: 2 колонки на всех ширинах; на 360 значения не переносятся (nowrap).
**Иконки:** chart — шапка; arrowDown (в т.ч. повёрнутая) — тренд
**Отличия от текущего вида:**
- Цветные плашки тренда заменены стрелкой с цветом и формой.
- Подпись дельты окрашена по знаку.
- Значка arrowUp нет — используется arrowDown с поворотом (предлагаю добавить arrowUp).

#### widget-missedcall
**Снимки:** widget-missedcall.png, widget-missedcall-360.png, widget-missedcall-dark.png
**Макеты:** `mockups/png/widget-missedcall__360-light.png`, `mockups/png/widget-missedcall__360-dark.png`, `mockups/png/widget-missedcall__420-light.png`, `mockups/png/widget-missedcall__420-dark.png`, `mockups/png/widget-missedcall__700-light.png`, `mockups/png/widget-missedcall__700-dark.png`
**Спецификация:**
- Каркас окна: шапка, лента (подпись помощника, ответ `.tai-answer`, виджет, `.tai-msg-actions`), композер. Виджет `.tai-widget` (фон surface-glass, рамка border, r-lg, sh-1); шапка `.tai-widget__head` 12/16/0, значок 30px r 9px accent-soft/accent, заголовок fs-14 600; тело 12/16/14, gap 10, fs-13.
- Тело — строка: аватар 32px (`.tai-avatar`, danger-bg, значок phoneMissed danger-icon) + колонка gap 4.
- Заголовок fs-15 600; контакт fs-13; время text-3 fs-12; текст fs-13.
- Кнопки столбиком, выровнены по тексту: `.tai-btn--primary` «Перезвонить» (phone), `.tai-btn--secondary` «Открыть карточку» (external), `.tai-btn--secondary` «Подготовиться к звонку».
- Адаптив: без изменений.
**Иконки:** phoneMissed — аватар; phone, external — кнопки
**Отличия от текущего вида:**
- Пустой аватар заменён значком пропущенного звонка.
- Кнопки переведены в стандартные primary/secondary r-md.

#### widget-record
**Снимки:** widget-record.png, widget-record-360.png, widget-record-dark.png
**Макеты:** `mockups/png/widget-record__360-light.png`, `mockups/png/widget-record__360-dark.png`, `mockups/png/widget-record__420-light.png`, `mockups/png/widget-record__420-dark.png`, `mockups/png/widget-record__700-light.png`, `mockups/png/widget-record__700-dark.png`
**Спецификация:**
- Каркас окна: шапка, лента (подпись помощника, ответ `.tai-answer`, виджет, `.tai-msg-actions`), композер. Виджет `.tai-widget` (фон surface-glass, рамка border, r-lg, sh-1); шапка `.tai-widget__head` 12/16/0, значок 30px r 9px accent-soft/accent, заголовок fs-14 600; тело 12/16/14, gap 10, fs-13.
- Шапка: значок deal; заголовок-ссылка fs-15 600; подзаголовок text-3 fs-12; бейдж стадии `.tai-tag--info`.
- `.tai-kv` (ключи text-3, значения text, fs-13); сумма 600.
- Адаптив: колонка ключей minmax(90px,38%).
**Иконки:** deal — шапка
**Отличия от текущего вида:**
- Добавлен значок шапки.
- Бейдж стадии — `.tai-tag--info`.

#### widget-schedule
**Снимки:** widget-schedule.png, widget-schedule-360.png, widget-schedule-dark.png
**Макеты:** `mockups/png/widget-schedule__360-light.png`, `mockups/png/widget-schedule__360-dark.png`, `mockups/png/widget-schedule__420-light.png`, `mockups/png/widget-schedule__420-dark.png`, `mockups/png/widget-schedule__700-light.png`, `mockups/png/widget-schedule__700-dark.png`
**Спецификация:**
- Каркас окна: шапка, лента (подпись помощника, ответ `.tai-answer`, виджет, `.tai-msg-actions`), композер. Виджет `.tai-widget` (фон surface-glass, рамка border, r-lg, sh-1); шапка `.tai-widget__head` 12/16/0, значок 30px r 9px accent-soft/accent, заголовок fs-14 600; тело 12/16/14, gap 10, fs-13.
- Сетка: 40px на час, метки 11.5px chart-axis, ширина 40; линии 1px chart-grid.
- Событие: absolute, r-xs, слева полоса 3px chart-N, фон surface-2, padding 3/8; заголовок fs-12 600 с иконкой типа 13px; вторая строка fs-11 text-3, обрезается многоточием; пересечения — две колонки по 50%.
- Типы: встреча — users/chart-1, звонок — phone/chart-3, задача — task/chart-5, выезд — pin/chart-4.
- «Сейчас» 13:20: линия 2px danger-icon, точка 8px, aria-label.
- Под сеткой `.tai-legend` с иконками типов.
- Адаптив: на 360 длинные заголовки в двух колонках обрезаются многоточием.
**Иконки:** calendar — шапка; users, phone, task, pin — типы событий и легенда
**Отличия от текущего вида:**
- **Визуальное изменение (доступность):** тип события показан не только цветом, но и иконкой у заголовка
- добавлена легенда типов.
- Блоки событий на surface-2 вместо бледной заливки цвета.
- Шаг часа 40px вместо 44px.

#### widget-score
**Снимки:** widget-score.png, widget-score-360.png, widget-score-dark.png
**Макеты:** `mockups/png/widget-score__360-light.png`, `mockups/png/widget-score__360-dark.png`, `mockups/png/widget-score__420-light.png`, `mockups/png/widget-score__420-dark.png`, `mockups/png/widget-score__700-light.png`, `mockups/png/widget-score__700-dark.png`
**Спецификация:**
- Каркас окна: шапка, лента (подпись помощника, ответ `.tai-answer`, виджет, `.tai-msg-actions`), композер. Виджет `.tai-widget` (фон surface-glass, рамка border, r-lg, sh-1); шапка `.tai-widget__head` 12/16/0, значок 30px r 9px accent-soft/accent, заголовок fs-14 600; тело 12/16/14, gap 10, fs-13.
- Строка итога: `.tai-big` 72% цвет warning; справа подпись fs-12 text-2 и `.tai-progress.is-warn` (6px) на 72%.
- Резюме fs-13.
- Чек-лист: круглый маркер 22px `.tai-tag--success` + check или `.tai-tag--danger` + close, скрытый текст «выполнено/не выполнено»; пункт fs-13, пояснение fs-12 text-3.
- Адаптив: без изменений.
**Иконки:** star — шапка (ближайшая по смыслу к «оценке»); check, close — статусы пунктов
**Отличия от текущего вида:**
- **Визуальное изменение (доступность):** статус пункта показан не только цветом, но и знаком ✓/✕ и скрытым текстом.
- Прогресс 6px вместо 8px.

#### widget-support
**Снимки:** widget-support.png, widget-support-360.png, widget-support-dark.png
**Макеты:** `mockups/png/widget-support__360-light.png`, `mockups/png/widget-support__360-dark.png`, `mockups/png/widget-support__420-light.png`, `mockups/png/widget-support__420-dark.png`, `mockups/png/widget-support__700-light.png`, `mockups/png/widget-support__700-dark.png`
**Спецификация:**
- Каркас окна: шапка, лента (подпись помощника, ответ `.tai-answer`, виджет, `.tai-msg-actions`), композер. Виджет `.tai-widget` (фон surface-glass, рамка border, r-lg, sh-1); шапка `.tai-widget__head` 12/16/0, значок 30px r 9px accent-soft/accent, заголовок fs-14 600; тело 12/16/14, gap 10, fs-13.
- Строка: padding 10/0, разделитель border; бейдж SLA `.tai-tag` (минимум 108px, по центру) с иконкой: danger+alert «срок нарушен», warning+timer «на грани», success+checkCircle «в срок».
- Заголовок fs-14 600 (первый — ссылка); мета fs-12 text-3.
- Адаптив: колонка текста переносится, бейдж фиксированной ширины.
**Иконки:** support — шапка; alert, timer, checkCircle — статусы SLA
**Отличия от текущего вида:**
- **Визуальное изменение (доступность):** у статуса SLA появилась иконка, он различается не только цветом.
- Заголовок строки fs-14 вместо ~18px.

#### widget-table
**Снимки:** widget-table.png, widget-table-360.png, widget-table-dark.png
**Макеты:** `mockups/png/widget-table__360-light.png`, `mockups/png/widget-table__360-dark.png`, `mockups/png/widget-table__420-light.png`, `mockups/png/widget-table__420-dark.png`, `mockups/png/widget-table__700-light.png`, `mockups/png/widget-table__700-dark.png`
**Спецификация:**
- Каркас окна: шапка, лента (подпись помощника, ответ `.tai-answer`, виджет, `.tai-msg-actions`), композер. Виджет `.tai-widget` (фон surface-glass, рамка border, r-lg, sh-1); шапка `.tai-widget__head` 12/16/0, значок 30px r 9px accent-soft/accent, заголовок fs-14 600; тело 12/16/14, gap 10, fs-13.
- `.tai-table` во всю ширину тела (тело с отступами 12/0/4, у крайних ячеек 16px); шапка капсом fs-11 на surface-2; «Сумма» справа (num, nowrap). Названия всех трёх сделок — ссылки.
- Адаптив: «Согласование» больше не рвётся посреди слова (hyphens:auto, lang=ru); на 360 названия переносятся по словам.
**Иконки:** deal — шапка
**Отличия от текущего вида:**
- Исправлен разрыв слова «Согласование».
- Суммы выровнены вправо, моноширинные цифры.

#### widget-task
**Снимки:** widget-task.png, widget-task-360.png, widget-task-dark.png
**Макеты:** `mockups/png/widget-task__360-light.png`, `mockups/png/widget-task__360-dark.png`, `mockups/png/widget-task__420-light.png`, `mockups/png/widget-task__420-dark.png`, `mockups/png/widget-task__700-light.png`, `mockups/png/widget-task__700-dark.png`
**Спецификация:**
- Каркас окна: шапка, лента (подпись помощника, ответ `.tai-answer`, виджет, `.tai-msg-actions`), композер. Виджет `.tai-widget` (фон surface-glass, рамка border, r-lg, sh-1); шапка `.tai-widget__head` 12/16/0, значок 30px r 9px accent-soft/accent, заголовок fs-14 600; тело 12/16/14, gap 10, fs-13.
- Шапка: значок task, заголовок-ссылка fs-15; строка `.tai-tag` «в работе» + danger 600 fs-12 с clock «просрочена · сегодня 12:00».
- `.tai-kv` 3 строки (CRM — ссылка); описание fs-13.
- «Чек-лист: 2 из 3» — `.tai-caps`; пункты: `.tai-check.is-on` + зачёркнутый text-3, или пустой `.tai-check`; высота строки 28.
**Иконки:** task — шапка; clock — просрочка; check — флажки
**Отличия от текущего вида:**
- Просрочка помечена иконкой часов.
- Заголовок чек-листа капсом.

#### widget-tasks
**Снимки:** widget-tasks.png, widget-tasks-360.png, widget-tasks-dark.png
**Макеты:** `mockups/png/widget-tasks__360-light.png`, `mockups/png/widget-tasks__360-dark.png`, `mockups/png/widget-tasks__420-light.png`, `mockups/png/widget-tasks__420-dark.png`, `mockups/png/widget-tasks__700-light.png`, `mockups/png/widget-tasks__700-dark.png`
**Спецификация:**
- Каркас окна: шапка, лента (подпись помощника, ответ `.tai-answer`, виджет, `.tai-msg-actions`), композер. Виджет `.tai-widget` (фон surface-glass, рамка border, r-lg, sh-1); шапка `.tai-widget__head` 12/16/0, значок 30px r 9px accent-soft/accent, заголовок fs-14 600; тело 12/16/14, gap 10, fs-13.
- Пункт 1 (просрочен): padding 10/12, отступ −8 по бокам, r-md, danger-bg; иконка task danger-icon; ссылка 600; строка fs-12: danger 600 + исполнитель text-3; `.tai-tag` «в работе».
- Пункты 2–3: отступ слева 30 (по тексту), разделитель border; мета fs-12 + `.tai-tag` «ждёт выполнения»; ссылка на сделку / «Шаблон в Диске» fs-12.
**Иконки:** list — шапка; task — просроченный пункт
**Отличия от текущего вида:**
- Подсветка просрочки через danger-bg.
- Добавлен значок шапки.

#### widget-today
**Снимки:** widget-today.png, widget-today-360.png, widget-today-dark.png
**Макеты:** `mockups/png/widget-today__360-light.png`, `mockups/png/widget-today__360-dark.png`, `mockups/png/widget-today__420-light.png`, `mockups/png/widget-today__420-dark.png`, `mockups/png/widget-today__700-light.png`, `mockups/png/widget-today__700-dark.png`
**Спецификация:**
- Каркас окна: шапка, лента (подпись помощника, ответ `.tai-answer`, виджет, `.tai-msg-actions`), композер. Виджет `.tai-widget` (фон surface-glass, рамка border, r-lg, sh-1); шапка `.tai-widget__head` 12/16/0, значок 30px r 9px accent-soft/accent, заголовок fs-14 600; тело 12/16/14, gap 10, fs-13.
- Секции `.tai-caps`: «Горит: 2» цвет danger + flag 12px; «Остальное» text-3.
- Горящие: padding 10/12, r-md, danger-bg; иконка (task / phoneMissed) danger-icon; ссылка 600; тип fs-12 600 accent-on-soft; пояснение fs-12 danger.
- Остальное: строки padding 10/0 с разделителем; заголовок 600; тип fs-12 accent-on-soft; доп. строка text-3.
**Иконки:** flag — «Горит»; task, phoneMissed — горящие пункты
**Отличия от текущего вида:**
- Тип пункта у горящих показан иконкой.
- Шапка виджета без заголовка, как в оригинале.

#### my-day
**Снимки:** my-day.png, my-day-360.png, my-day-dark.png
**Макеты:** `mockups/png/my-day__360-light.png`, `mockups/png/my-day__360-dark.png`, `mockups/png/my-day__420-light.png`, `mockups/png/my-day__420-dark.png`, `mockups/png/my-day__700-light.png`, `mockups/png/my-day__700-dark.png`
**Спецификация:**
- Каркас окна: шапка, лента (подпись помощника, ответ `.tai-answer`, виджет, `.tai-msg-actions`), композер. Виджет `.tai-widget` (фон surface-glass, рамка border, r-lg, sh-1); шапка `.tai-widget__head` 12/16/0, значок 30px r 9px accent-soft/accent, заголовок fs-14 600; тело 12/16/14, gap 10, fs-13.
- Над виджетами строка: значок sun (`.tai-widget__icon`) + «Мой день» fs-17 600 + `.tai-btn--primary.tai-btn--sm` «Коротко от ИИ» (sparkles).
- Карточка «Встречи сегодня · 2»: `.tai-widget`, внутри рамка border r-md, сетка как в widget-schedule (36px на час).
- Карточка «Горящие задачи · 2 из 5»: внутренняя рамка, пункт danger-bg как в widget-tasks, низ уходит под композер.
- Кнопка «Прокрутить вниз»: `.tai-btn--icon` круглая, surface, sh-2, рамка border, по центру над композером, arrowDown.
- Композер — стандартный partial (в исходнике его значки нечитаемы).
**Иконки:** sun — «Мой день»; sparkles — «Коротко от ИИ»; users — тип события; task — задача; arrowDown — прокрутка
**Отличия от текущего вида:**
- Ярко-синяя кнопка заменена на primary-перелив.
- Композер приведён к стандартному.
- Иконка типа у событий.

**Новый компонент (общий для schedule и my-day):** `.tai-cal` — шкала дня.
```css
.tai-cal{position:relative;--hour:40px}
.tai-cal__hour{position:absolute;left:0;right:0;display:flex;gap:8px;align-items:center}
.tai-cal__hour span:first-child{width:40px;font-size:11.5px;color:var(--tai-chart-axis)}
.tai-cal__hour span:last-child{flex:1;height:1px;background:var(--tai-chart-grid)}
.tai-cal__event{position:absolute;padding:3px 8px;border-radius:var(--tai-r-xs);border-left:3px solid var(--c);background:var(--tai-surface-2);overflow:hidden}
.tai-cal__event-title{font:600 var(--tai-fs-12)/1.25 var(--tai-font);display:flex;gap:5px;align-items:center}
.tai-cal__now{position:absolute;left:44px;right:0;height:2px;background:var(--tai-danger-icon)}
```
**Предложения по структуре:** добавить в icons.js ключ `arrowUp` (для KPI); в schedule легенда типов — новый элемент, принять или убрать.

### 2.6 Отдельная страница и мобильное приложение

#### page-desktop
**Снимки:** page-desktop.png, page-desktop-dark.png
**Макеты:** `mockups/png/page-desktop__1280-light.png`, `mockups/png/page-desktop__1280-dark.png`
**Спецификация:**
- Каркас: `.tai-canvas` flex; слева колонка сеансов 280px, справа `.tai-chat` (фон прозрачный, глоу от холста). Шапка, лента и композер центруются: padding-inline `max(28px, (100% − 760px)/2)` → колонка контента 760px.
- Колонка сеансов: padding 16/12/12, gap 12, фон `--tai-surface-glass`, правая граница 1px `--tai-border`. Бренд: `.tai-mark--sm` + «AI-помощник» `.tai-iris-word` `--tai-fs-16`/700. «Новый чат» — `.tai-btn--secondary.tai-btn--block`, иконка слева, выравнивание влево.
- Группы: подзаголовок `.tai-caps` (`--tai-fs-11`/600, `--tai-text-3`), padding 12/10/4. Строки `.tai-list/.tai-row` без нижней границы, min-height 40, padding 6/10, радиус `--tai-r-md`, заголовок `.tai-row__title` `--tai-fs-13`/500 в одну строку с «…». Закреплённая строка — справа кнопка-значок 28px `pin`, цвет `--tai-accent`.
- Низ: «На портал» — `.tai-btn--text.tai-btn--sm`, `--tai-text-3`, иконка back.
- Шапка: каркас окна (`.tai-head`), без подзаголовка; на аватаре индикатор 9px `--tai-iris-fill` с обводкой 2px `--tai-surface`. Действия: memory, task, `--icon-framed` (sliders, активный режим), more.
- Лента и композер — каркас окна. Композер: слева plus/skill/sparkles, `.tai-meta-chip` (context, пунктир), `.tai-meta-chip.is-warn` (alert + `.tai-ring` 92%); справа mic, dots, send.
- Состояния: выбранный сеанс `.tai-row.is-selected` (`--tai-accent-soft`); hover `--tai-surface-2`; «Помогло» у 2-го ответа `is-on`; квота `is-warn`.
- Адаптив: только 1280; ниже — переход к page-mobile.
**Иконки:** spark — бренд/аватар; edit — Новый чат; pin — закреплено; back — На портал; memory — шапка и «запомнить»; task — задачи; sliders — режим (замена «развернуть», точной нет); more — меню; chevronDown/chevronRight — роль, размышление, статьи; doc — статья; copy/like/dislike — действия; plus, skill, sparkles (замена «диктовки?»), context (замена «⊘»), alert, mic, dots, send — композер.
**Отличия от текущего вида:** колонка 210→280px, лента 610→760px; выделение активного сеанса заливкой `--tai-accent-soft` (на снимке не видно — показано для «Сегодня»); подзаголовки групп капсом; квота — meta-chip warning вместо коричневой рамки; рамка композера — перелив библиотеки.
**Предложения по структуре:** третий левый значок композера неопределён (sparkles — заглушка); закрепление лучше показывать значком только у закреплённых, как сейчас.

#### page-desktop-empty
**Снимки:** page-desktop-empty.png
**Макеты:** `mockups/png/page-desktop-empty__1280-light.png`, `mockups/png/page-desktop-empty__1280-dark.png`
**Спецификация:**
- Как page-desktop; в шапке 3 действия (без «Ещё»), третий framed. Ни один сеанс не выбран.
- Лента `is-top`, padding-top 40; карточка приветствия `.tai-card--iris` радиус `--tai-r-xl`, padding 18, gap 12 (как партиал welcome), текст контекста «Общий чат: спрашивайте о работе в CRM, прошлые разговоры — в списке слева.»; чипы `.tai-chips` в ряд с переносом; иконка (search) только у второго, как в исходнике.
- Состояния: чипы — обычный вид.
**Иконки:** как page-desktop + search — второй чип.
**Отличия от текущего вида:** аватар 38→44 (`.tai-mark`, радиус 14); чипы с рамкой-переливом библиотеки, иконка только у второго (как в исходнике); заголовок `--tai-fs-17`.

#### page-mobile
**Снимки:** page-mobile.png, page-mobile-dark.png
**Макеты:** `mockups/png/page-mobile__360-dark.png`, `mockups/png/page-mobile__360-light.png`
**Спецификация:**
- Шапка 64px, padding 0/6/0/4: burger 44, `.tai-mark` с индикатором, заголовок с обрезкой «…», действия memory / sliders (framed) / more — все 44×44.
- Лента и композер — каркас окна (адаптив <400). Композер padding-inline 12; слева один plus с подложкой `--tai-accent-soft` / цвет `--tai-accent`, context, квота is-warn; справа mic, dots, send 44.
- Цели нажатия ≥44px: `<style>` во фрагменте поднимает `.tai-btn--icon`, `.tai-btn--send`, `.tai-chip` до 44px (в библиотеке 40).
- Состояния: like `is-on`, квота warn.
**Иконки:** burger — сеансы; остальные как page-desktop.
**Отличия от текущего вида:** иконки 20→44 цели; текст 14→`--tai-fs-14` библиотеки; тёмная тема основная.
**Новый компонент:** `.shef-aip-mobile .tai-btn--icon{--h:44px;min-width:44px} .shef-aip-mobile .tai-btn--send{--h:44px;width:44px} .shef-aip-mobile .tai-chip{min-height:44px} .shef-aip-mobile .tai-head{height:64px}` — модификатор мобильного приложения.

#### page-mobile-sessions
**Снимки:** page-mobile-sessions.png
**Макеты:** `mockups/png/page-mobile-sessions__360-dark.png`, `mockups/png/page-mobile-sessions__360-light.png`
**Спецификация:**
- Под вуалью — page-mobile в пустом состоянии (приветствие с чипами). Вуаль `.tai-scrim` (`--tai-overlay`), панель прижата влево.
- Панель 300px на всю высоту: фон `--tai-bg-glow, --tai-bg`, тень `--tai-sh-3`, padding-top 20; «Новый чат» `.tai-btn--lg` (44); строки min-height 44, кнопка pin 44; «На портал» нет (как в оригинале).
**Иконки:** spark, edit, pin.
**Отличия от текущего вида:** панель получила тень и границу; строки выше (44); подзаголовки капсом.
**Новый компонент:** `.tai-drawer{position:absolute;inset:0 auto 0 0;width:300px;background:var(--tai-bg-glow),var(--tai-bg);border-right:1px solid var(--tai-border);box-shadow:var(--tai-sh-3)}` (свёрстан инлайн).
**Предложения по структуре:** добавить явную кнопку закрытия панели (close 44) и «На портал» внизу — сейчас закрытие только тапом по вуали.

### 2.7 MCP-сервер

Общее: partial-ы `mcp-settings-shell`, `mcp-card`, `mcp-perm-alert`, `mcp-connect-cards` в `_kit/partials/`. В render.py имя partial разрешено с дефисом (`[\w-]+`).

#### 01-landing
**Снимки:** 01-landing-1280-light.png, 01-landing-1280-dark.png, 01-landing-390-light.png, 01-landing-390-dark.png
**Макеты:** `mockups/png/01-landing__1280-light.png`, `mockups/png/01-landing__1280-dark.png`, `mockups/png/01-landing__390-light.png`, `mockups/png/01-landing__390-dark.png`
**Спецификация:**
- Контейнер `.tai-container` (1120, поля 32 / 16 на 390), фон `.tai-page` (`--tai-bg-glow`, `--tai-bg`).
- Герой: без цветной плашки, H1 `--tai-fs-44`/700, вторая половина — `.tai-iris-word`; абзац `.tai-lead` `--tai-fs-17`, max 720; кнопка `.tai-btn--primary --lg` (44, `--tai-r-lg`) с иконкой; отступы 72/64.
- Секции: H2 `--tai-fs-24`/600, шаг между секциями 48, сетка 16.
- Шаги 1–4: `.tai-card` p20, `.tai-widget__icon` 30, заголовок `--tai-fs-17`/600, текст `.tai-lead` 14; между — стрелка 28 `--tai-accent`.
- Типовые задачи: `.tai-card` p18, цитата `--tai-text-3` 13, чипы инструментов `.tai-tag` + моно `--tai-font-mono` + рамка `--tai-border`.
- Безопасность: список в `.tai-card` p24, маркер — иконка shield `--tai-accent` 18.
- Стоимость: `.tai-card` p24, цена `.tai-h1` (32/700); «Годовая» — `.tai-card--iris`.
- Подвал: 13 `--tai-text-3`, верхняя граница `--tai-border`.
- Адаптив: 390 — все сетки в 1 колонку, стрелки шагов повёрнуты вниз (90°) между карточками, H1 `--tai-fs-32`.
- Состояния: см. выше; интерактив — стандартные состояния библиотеки.
**Иконки:** user, key, server, company — шаги 1–4; module, spark, sliders — три карточки; shield — пункты «Безопасность»; settings — кнопка героя; chevronRight — стрелки шагов.
**Отличия от текущего вида:**
- Синий герой-градиент заменён фоном-сиянием и переливом в заголовке.
- Карточки — стекло `--tai-surface-glass`, `--tai-r-lg`, иконки-значки.
- Стрелки «→» на 390 повёрнуты вниз (было «→» справа).
- Выделен тариф «Годовая» рамкой-переливом.
**Предложения по структуре:** - Стрелки шагов на 390 логичнее вниз (сделано визуально); по смыслу ничего не менялось.

#### 02-app-outside
**Снимки:** 02-app-outside-1280-light.png, -1280-dark, -390-light, -390-dark
**Макеты:** `mockups/png/02-app-outside__1280-light.png`, `mockups/png/02-app-outside__1280-dark.png`, `mockups/png/02-app-outside__390-light.png`, `mockups/png/02-app-outside__390-dark.png`
**Спецификация:**
- `.tai-alert--warning` (`--tai-warning-bg`, иконка `--tai-warning-icon`, заголовок `--tai-warning`), `--tai-r-lg`, p 12/14, поля 16, max 1120.
- Адаптив: на 390 текст переносится.
- Состояния: см. выше; интерактив — стандартные состояния библиотеки.
**Иконки:** warning — плашка.
**Отличия от текущего вида:**
- Белый текст на оранжевом заменён на мягкую плашку предупреждения (контраст токенами).

#### 03-app-home-preview
**Снимки:** 03-app-home-preview-1280-light/dark, -390-light/dark
**Макеты:** `mockups/png/03-app-home-preview__1280-light.png`, `mockups/png/03-app-home-preview__1280-dark.png`, `mockups/png/03-app-home-preview__390-light.png`, `mockups/png/03-app-home-preview__390-dark.png`
**Спецификация:**
- Колонка 896 (поля 16). Шапка 72: `.tai-mark` 32 + «MCP для Битрикс24» `--tai-fs-17`/600 + подпись 12 `--tai-text-3`; справа `.tai-btn--secondary` «Настройки».
- Плашка прав — partial `mcp-perm-alert` (`.tai-alert--warning`).
- Карточки — partial `mcp-card`: `.tai-card`, шапка p16/20, заголовок `--tai-fs-14`/600, подзаголовок 12 `--tai-text-3`, свёртка `.tai-btn--icon` (шеврон вверх), тело p16/20.
- «Адрес MCP-сервера»: `.tai-card--iris`, иконка server; сетка 5fr/7fr; поле `.tai-input` моно 12.5 с иконкой link + `.tai-btn--secondary` «Копировать».
- Код: `.tai-code` (моно 12.5, `--tai-surface-2`, `--tai-r-sm`), без переноса, горизонтальная прокрутка; inline-код — `--tai-surface-3`, r5.
- Заметки — 12 `--tai-text-3`.
- Адаптив: 390 — подпись над полем адреса, поле+кнопка в ряд, код обрезается/прокручивается.
- Состояния: см. выше; интерактив — стандартные состояния библиотеки.
**Иконки:** spark — логотип; settings — «Настройки»; warning — плашка прав; server — адрес; link — поле адреса; copy — «Копировать»; chevronDown (rot 180) — свёртка.
**Отличия от текущего вида:**
- Голубые текстовые кнопки → контурные `.tai-btn--secondary` с иконками.
- Карточка адреса выделена рамкой-переливом.
- Оранжевая заливка с белым текстом → `--tai-warning-bg`.

#### 04-app-settings-0-menu-open
**Снимки:** 04-app-settings-0-menu-open-390-light.png, -390-dark.png
**Макеты:** `mockups/png/04-app-settings-0-menu-open__1280-light.png`, `mockups/png/04-app-settings-0-menu-open__1280-dark.png`, `mockups/png/04-app-settings-0-menu-open__390-light.png`, `mockups/png/04-app-settings-0-menu-open__390-dark.png`
**Спецификация:**
- Каркас — partial `_kit/partials/mcp-settings-shell.html` (active, content=id `<template>`, menu=open): слева `.tai-sidenav` 248 (фон `--tai-surface-glass`, граница `--tai-border`, пункт 40, `--tai-r-md`, выбранный — `--tai-surface` + `--tai-sh-1`, иконка `--tai-accent`); справа верхняя полоса 64 (H1 `.tai-h2` 20/600, справа demo.bitrix24.by 13 `--tai-text-3`), тело p24/32, max 1040, gap 16; описание 13 `--tai-text-2`; плашка прав `mcp-perm-alert`.
- Строки полей `.mcp-setrow`: сетка 5fr/7fr, gap 32, p14 0, разделитель `--tai-border`; подпись 13/500, подсказка `.tai-hint`.
- Нижняя панель «Сохранить»/«Отмена»: sticky низ, `--tai-surface-glass` + blur, граница сверху; кнопки `.tai-btn--primary/.tai-btn--text` в `.is-disabled`.
- Адаптив: 390 — меню скрыто, в полосе слева `.tai-btn--icon-framed` burger (40), адрес портала скрыт, строки в одну колонку, поля 16.
- 390: выдвижная панель 300, `--tai-surface`, `--tai-sh-3`, p12; сверху `.tai-btn--icon-framed` close + «Настройки» `.tai-brand`; пункты `.tai-sidenav`, выбран «Доступ»; справа вуаль `--tai-overlay`.
- 1280: боковое меню каркаса (меню на десктопе всегда видно).
- Состояния: см. выше; интерактив — стандартные состояния библиотеки.
**Иконки:** close — закрыть; users, tools, module, license, plug — пункты меню.
**Отличия от текущего вида:**
- Сине-градиентная вуаль → нейтральная `--tai-overlay`.
- Пункты с иконками, выбранный — «поднятая» плашка.

#### 04-app-settings-1-access
**Снимки:** 04-app-settings-1-access-1280-light/dark, -390-light/dark
**Макеты:** `mockups/png/04-app-settings-1-access__1280-light.png`, `mockups/png/04-app-settings-1-access__1280-dark.png`, `mockups/png/04-app-settings-1-access__390-light.png`, `mockups/png/04-app-settings-1-access__390-dark.png`
**Спецификация:**
- Каркас — partial `_kit/partials/mcp-settings-shell.html` (active, content=id `<template>`, menu=open): слева `.tai-sidenav` 248 (фон `--tai-surface-glass`, граница `--tai-border`, пункт 40, `--tai-r-md`, выбранный — `--tai-surface` + `--tai-sh-1`, иконка `--tai-accent`); справа верхняя полоса 64 (H1 `.tai-h2` 20/600, справа demo.bitrix24.by 13 `--tai-text-3`), тело p24/32, max 1040, gap 16; описание 13 `--tai-text-2`; плашка прав `mcp-perm-alert`.
- Строки полей `.mcp-setrow`: сетка 5fr/7fr, gap 32, p14 0, разделитель `--tai-border`; подпись 13/500, подсказка `.tai-hint`.
- Нижняя панель «Сохранить»/«Отмена»: sticky низ, `--tai-surface-glass` + blur, граница сверху; кнопки `.tai-btn--primary/.tai-btn--text` в `.is-disabled`.
- Адаптив: 390 — меню скрыто, в полосе слева `.tai-btn--icon-framed` burger (40), адрес портала скрыт, строки в одну колонку, поля 16.
- Переключатель `.tai-switch.is-on` (36×20, перелив).
- Поле-селектор: `.tai-input` auto-высота ≥44, чипы `.tai-tag--accent` r-pill 26 с кнопкой close 20 (aria-label), «добавить» — `.tai-btn--text --sm` с plus.
- Состояния: см. выше; интерактив — стандартные состояния библиотеки.
**Иконки:** users — меню; close — снять чип; plus — «добавить».
**Отличия от текущего вида:**
- Синие контурные чипы → мягкие `--tai-accent-soft`.
- «+ добавить» — текстовая кнопка с иконкой.

#### 04-app-settings-2-groups
**Снимки:** 04-app-settings-2-groups-1280-light/dark, -390-light/dark
**Макеты:** `mockups/png/04-app-settings-2-groups__1280-light.png`, `mockups/png/04-app-settings-2-groups__1280-dark.png`, `mockups/png/04-app-settings-2-groups__390-light.png`, `mockups/png/04-app-settings-2-groups__390-dark.png`
**Спецификация:**
- Каркас — partial `_kit/partials/mcp-settings-shell.html` (active, content=id `<template>`, menu=open): слева `.tai-sidenav` 248 (фон `--tai-surface-glass`, граница `--tai-border`, пункт 40, `--tai-r-md`, выбранный — `--tai-surface` + `--tai-sh-1`, иконка `--tai-accent`); справа верхняя полоса 64 (H1 `.tai-h2` 20/600, справа demo.bitrix24.by 13 `--tai-text-3`), тело p24/32, max 1040, gap 16; описание 13 `--tai-text-2`; плашка прав `mcp-perm-alert`.
- Строки полей `.mcp-setrow`: сетка 5fr/7fr, gap 32, p14 0, разделитель `--tai-border`; подпись 13/500, подсказка `.tai-hint`.
- Нижняя панель «Сохранить»/«Отмена»: sticky низ, `--tai-surface-glass` + blur, граница сверху; кнопки `.tai-btn--primary/.tai-btn--text` в `.is-disabled`.
- Адаптив: 390 — меню скрыто, в полосе слева `.tai-btn--icon-framed` burger (40), адрес портала скрыт, строки в одну колонку, поля 16.
- 4 строки с `.tai-switch` (2 вкл., 2 выкл. — трек `--tai-border-strong`).
- Подсказки «Не работает: …» — тем же `.tai-hint` (как в оригинале).
- Состояния: см. выше; интерактив — стандартные состояния библиотеки.
**Иконки:** tools — меню.
**Отличия от текущего вида:**
- Переключатели в переливе.
**Предложения по структуре:** Подсказку «Не работает: у приложения нет права …» стоит красить `--tai-warning`.

#### 04-app-settings-3-modules
**Снимки:** 04-app-settings-3-modules-1280-light/dark, -390-light/dark
**Макеты:** `mockups/png/04-app-settings-3-modules__1280-light.png`, `mockups/png/04-app-settings-3-modules__1280-dark.png`, `mockups/png/04-app-settings-3-modules__390-light.png`, `mockups/png/04-app-settings-3-modules__390-dark.png`
**Спецификация:**
- Каркас — partial `_kit/partials/mcp-settings-shell.html` (active, content=id `<template>`, menu=open): слева `.tai-sidenav` 248 (фон `--tai-surface-glass`, граница `--tai-border`, пункт 40, `--tai-r-md`, выбранный — `--tai-surface` + `--tai-sh-1`, иконка `--tai-accent`); справа верхняя полоса 64 (H1 `.tai-h2` 20/600, справа demo.bitrix24.by 13 `--tai-text-3`), тело p24/32, max 1040, gap 16; описание 13 `--tai-text-2`; плашка прав `mcp-perm-alert`.
- Строки полей `.mcp-setrow`: сетка 5fr/7fr, gap 32, p14 0, разделитель `--tai-border`; подпись 13/500, подсказка `.tai-hint`.
- Нижняя панель «Сохранить»/«Отмена»: sticky низ, `--tai-surface-glass` + blur, граница сверху; кнопки `.tai-btn--primary/.tai-btn--text` в `.is-disabled`.
- Адаптив: 390 — меню скрыто, в полосе слева `.tai-btn--icon-framed` burger (40), адрес портала скрыт, строки в одну колонку, поля 16.
- `.tai-textarea` моно 12.5, min-h 112, значение shef.toolsai.mcp.tools.
- Состояния: см. выше; интерактив — стандартные состояния библиотеки.
**Иконки:** module — меню.
**Отличия от текущего вида:**
- Моноширинное значение в поле.

#### 04-app-settings-4-license
**Снимки:** 04-app-settings-4-license-1280-light/dark, -390-light/dark
**Макеты:** `mockups/png/04-app-settings-4-license__1280-light.png`, `mockups/png/04-app-settings-4-license__1280-dark.png`, `mockups/png/04-app-settings-4-license__390-light.png`, `mockups/png/04-app-settings-4-license__390-dark.png`
**Спецификация:**
- Каркас — partial `_kit/partials/mcp-settings-shell.html` (active, content=id `<template>`, menu=open): слева `.tai-sidenav` 248 (фон `--tai-surface-glass`, граница `--tai-border`, пункт 40, `--tai-r-md`, выбранный — `--tai-surface` + `--tai-sh-1`, иконка `--tai-accent`); справа верхняя полоса 64 (H1 `.tai-h2` 20/600, справа demo.bitrix24.by 13 `--tai-text-3`), тело p24/32, max 1040, gap 16; описание 13 `--tai-text-2`; плашка прав `mcp-perm-alert`.
- Строки полей `.mcp-setrow`: сетка 5fr/7fr, gap 32, p14 0, разделитель `--tai-border`; подпись 13/500, подсказка `.tai-hint`.
- Нижняя панель «Сохранить»/«Отмена»: sticky низ, `--tai-surface-glass` + blur, граница сверху; кнопки `.tai-btn--primary/.tai-btn--text` в `.is-disabled`.
- Адаптив: 390 — меню скрыто, в полосе слева `.tai-btn--icon-framed` burger (40), адрес портала скрыт, строки в одну колонку, поля 16.
- «Лицензия действует до 31.12.2026» — `.tai-alert--success` с checkCircle.
- «работает» — `.tai-tag--success`.
- «Обновить сертификат» — `.tai-btn--secondary` + refresh.
- Соглашение — `.tai-check` (выкл.) + ссылка `.tai a`.
- Ключ — `.tai-input` с иконкой key + `.tai-btn--primary.is-disabled` «Активировать».
- Нижней панели нет.
- Состояния: см. выше; интерактив — стандартные состояния библиотеки.
**Иконки:** license — меню; checkCircle, refresh, key.
**Отличия от текущего вида:**
- Зелёная заливка с белым текстом → мягкая плашка успеха.
- «работает» — бейдж.

#### 04-app-settings-5-connect
**Снимки:** 04-app-settings-5-connect-1280-light/dark, -390-light/dark
**Макеты:** `mockups/png/04-app-settings-5-connect__1280-light.png`, `mockups/png/04-app-settings-5-connect__1280-dark.png`, `mockups/png/04-app-settings-5-connect__390-light.png`, `mockups/png/04-app-settings-5-connect__390-dark.png`
**Спецификация:**
- Каркас — partial `_kit/partials/mcp-settings-shell.html` (active, content=id `<template>`, menu=open): слева `.tai-sidenav` 248 (фон `--tai-surface-glass`, граница `--tai-border`, пункт 40, `--tai-r-md`, выбранный — `--tai-surface` + `--tai-sh-1`, иконка `--tai-accent`); справа верхняя полоса 64 (H1 `.tai-h2` 20/600, справа demo.bitrix24.by 13 `--tai-text-3`), тело p24/32, max 1040, gap 16; описание 13 `--tai-text-2`; плашка прав `mcp-perm-alert`.
- Строки полей `.mcp-setrow`: сетка 5fr/7fr, gap 32, p14 0, разделитель `--tai-border`; подпись 13/500, подсказка `.tai-hint`.
- Нижняя панель «Сохранить»/«Отмена»: sticky низ, `--tai-surface-glass` + blur, граница сверху; кнопки `.tai-btn--primary/.tai-btn--text` в `.is-disabled`.
- Адаптив: 390 — меню скрыто, в полосе слева `.tai-btn--icon-framed` burger (40), адрес портала скрыт, строки в одну колонку, поля 16.
- Содержимое — те же 9 карточек, что в 03 (partial `mcp-connect-cards`), ширина контента каркаса. Нижней панели нет.
- Состояния: см. выше; интерактив — стандартные состояния библиотеки.
**Иконки:** plug — меню; остальное как 03.
**Отличия от текущего вида:**
- Как 03.

#### 05-oauth-consent
**Снимки:** 05-oauth-consent-1280.png, 05-oauth-consent-390.png
**Макеты:** `mockups/png/05-oauth-consent__1280-light.png`, `mockups/png/05-oauth-consent__1280-dark.png`, `mockups/png/05-oauth-consent__390-light.png`, `mockups/png/05-oauth-consent__390-dark.png`
**Спецификация:**
- **Новая тёмная тема** (в коде нет).
- Карточка по центру: `.tai-card--iris`, max 480, `--tai-r-xl`, `--tai-sh-3`, p32, gap 16.
- Логотип `.tai-mark` 48, `--tai-r-lg`, «AI» 17/700.
- H1 `--tai-fs-24`/700; абзац `.tai-lead`; строка про claude.ai — `.tai-alert--neutral` с shield, код `--tai-surface-3`.
- Поле `.tai-field` + `.tai-input` 44 с globe.
- `.tai-btn--primary --lg --block` (перенос текста разрешён), `.tai-btn--secondary --lg --block` «Отказать».
- Адаптив: 390 — поля 16, H1 в 2 строки.
- Состояния: см. выше; интерактив — стандартные состояния библиотеки.
**Иконки:** shield — строка про адрес ответа; globe — поле портала.
**Отличия от текущего вида:**
- Синяя кнопка → перелив; карточка с рамкой-переливом.
- Предупреждение «откажите» выделено нейтральной плашкой.
- Появилась тёмная тема.

#### 07-admin-login
**Снимки:** 07-admin-login-1280.png, 07-admin-login-390.png
**Макеты:** `mockups/png/07-admin-login__1280-light.png`, `mockups/png/07-admin-login__1280-dark.png`, `mockups/png/07-admin-login__390-light.png`, `mockups/png/07-admin-login__390-dark.png`
**Спецификация:**
- **Новая тёмная тема**.
- Колонка 768 (p48/32; 390 — 32/16), H1 `.tai-h1` (390 — 24).
- Абзац `.tai-lead`; форма в `.tai-card` p20: поле с globe (плейсхолдер моно 13), `.tai-btn--primary` «Войти через Битрикс24».
- Состояния: см. выше; интерактив — стандартные состояния библиотеки.
**Иконки:** globe — поле; logout (отражено) — вход.
**Отличия от текущего вида:**
- Голубая кнопка Битрикс → перелив.
- Форма в карточке, страница на фоне системы.
**Предложения по структуре:** Иконки «вход» нет — использован logout, зеркальный; нужна login.

#### 08-admin-denied
**Снимки:** 08-admin-denied-1280.png, 08-admin-denied-390.png
**Макеты:** `mockups/png/08-admin-denied__1280-light.png`, `mockups/png/08-admin-denied__1280-dark.png`, `mockups/png/08-admin-denied__390-light.png`, `mockups/png/08-admin-denied__390-dark.png`
**Спецификация:**
- **Новая тёмная тема**.
- H1 как 07; ошибка — `.tai-alert--danger` с lock: заголовок `--tai-danger` + ссылка «Открыть настройки заново» (`.tai a`).
- Состояния: см. выше; интерактив — стандартные состояния библиотеки.
**Иконки:** lock — плашка.
**Отличия от текущего вида:**
- Красный текст → плашка ошибки.

#### 09-admin-settings
**Снимки:** 09-admin-settings-1280.png, 09-admin-settings-390.png
**Макеты:** `mockups/png/09-admin-settings__1280-light.png`, `mockups/png/09-admin-settings__1280-dark.png`, `mockups/png/09-admin-settings__390-light.png`, `mockups/png/09-admin-settings__390-dark.png`
**Спецификация:**
- **Новая тёмная тема**.
- Колонка 768; каждый H2-раздел — `.tai-card` p20, H2 `.tai-h2`.
- Лицензия: `.tai-alert--danger` (не активирована), подсказки 13 `--tai-text-3`, поле с key, `.tai-check` + ссылка, `.tai-btn--primary` «Активировать ключ», свёртка `.tai-reason__toggle` «Переезд и ручной сертификат».
- «Что можно»: `.tai-list` из `.tai-row` с `.tai-check` (is-on/выкл.), пометка ПД — `.tai-row__sub`.
- Коды — inline моно `--tai-surface-3`; textarea `.tai-textarea` моно.
- Низ: `.tai-btn--primary` «Сохранить», `.tai-btn--secondary` logout «Выйти», подсказка 12.
- Адаптив: 390 — поля 16, строки переносятся.
- Состояния: см. выше; интерактив — стандартные состояния библиотеки.
**Иконки:** alert, key, check, chevronRight, logout.
**Отличия от текущего вида:**
- Браузерные чекбоксы/textarea → компоненты.
- Разделы в карточках, лицензия — плашкой ошибки.
**Предложения по структуре:** Страницу стоит свести к каркасу настроек приложения (04) — там то же самое с переключателями.

#### 10-admin-saved
**Снимки:** 10-admin-saved-1280.png, 10-admin-saved-390.png
**Макеты:** `mockups/png/10-admin-saved__1280-light.png`, `mockups/png/10-admin-saved__1280-dark.png`, `mockups/png/10-admin-saved__390-light.png`, `mockups/png/10-admin-saved__390-dark.png`
**Спецификация:**
- Как 09 + `.tai-alert--success` «Сохранено» под строкой портала; низ: «… Последнее сохранение: 2026-10-27 15:12 UTC, сотрудник 1.»
- Состояния: см. выше; интерактив — стандартные состояния библиотеки.
**Иконки:** checkCircle — «Сохранено».
**Отличия от текущего вида:**
- Зелёный текст → плашка успеха.

#### 11-elicitation
**Снимки:** — (снимка нет; тексты из index.md «Вопросы подтверждения»)
**Макеты:** `mockups/png/11-elicitation__1280-light.png`, `mockups/png/11-elicitation__1280-dark.png`, `mockups/png/11-elicitation__390-light.png`, `mockups/png/11-elicitation__390-dark.png`
**Спецификация:**
- **Рекомендация для клиентов MCP; вёрстка на стороне клиента** (у сервера UI нет). Новая тёмная тема.
- Форма `.tai-dialog` (r-xl, `--tai-sh-2`): значок `.tai-widget__icon` (удаление — `--tai-danger-bg`/`--tai-danger`), текст вопроса 14/1.55; примечание «не проверено» — `.tai-hint`.
- Флажок: строка-карточка p12, `--tai-r-md`, рамка `--tai-border-strong`; отмечен — рамка `--tai-accent` + `--tai-accent-soft`, `.tai-check.is-on`; заголовок `.tai-label` 13 + подсказка `.tai-hint`.
- Кнопки: «Отклонить» `.tai-btn--secondary`; «Отправить» — `.tai-btn--danger-solid` (удаление) / `.tai-btn--primary`, `.is-disabled` пока флажок не отмечен.
- Отказ клиента без elicitation — `.tai-alert--neutral`.
- Адаптив: grid auto-fit 340 → 1 колонка на 390.
- Состояния: см. выше; интерактив — стандартные состояния библиотеки.
**Иконки:** trash — удаление; upload — запись пачкой; check — флажок; info — клиент без elicitation.
**Отличия от текущего вида:**
- Новый фрагмент; подписи кнопок «Отклонить»/«Отправить» — условные, их даёт клиент.
**Предложения по структуре:** Нужна иконка «создать пачкой» (взята upload).

**Новый компонент:** `.tai-setrow` (сейчас `.mcp-setrow` в каркасе): `display:grid;grid-template-columns:minmax(0,5fr) minmax(0,7fr);gap:8px 32px;align-items:center;padding:14px 0;border-top:1px solid var(--tai-border)`; первая без границы; `@container (max-width:600px){grid-template-columns:1fr}`. `.tai-savebar`: `position:sticky;bottom:0;display:flex;justify-content:center;gap:8px;padding:14px 32px;border-top:1px solid var(--tai-border);background:var(--tai-surface-glass);backdrop-filter:blur(8px)`.

---

## 3. Общие компоненты

Эталон — `components.css`, лист со всеми состояниями — `mockups/png/components__1280-{light,dark}.png`. В коде состояния вешаются на псевдоклассы, а `.is-*` нужны только для макетов: `.is-hover` = `:hover`, `.is-active` = `:active`, `.is-focus` = `:focus-visible`, `.is-disabled` = `[disabled]` / `[aria-disabled=true]`.

**Общее для всех интерактивных элементов:**
- **Фокус с клавиатуры:** `outline: 2px solid var(--tai-focus); outline-offset: 3px`. `outline: none` без замены запрещён (сейчас так сделано в меню навыков и в файлах Диска).
- **Отключено:** фон `surface-3`, текст `text-disabled`, без тени, `cursor: not-allowed`. Полупрозрачность (`opacity`) для отключения не используется.
- **Цели нажатия:** на телефоне — не меньше 40 px. При ширине < 400 px это делает контейнерный запрос, в мобильном приложении — `--tai-h-control: 44px`.

### 3.1 Кнопки — `.tai-btn`

| Вариант | Класс | Обычное | Наведение | Нажато | Загрузка |
|---|---|---|---|---|---|
| Основная | `--primary` | фон `iris-fill`, текст белый 600 13.5, тень `sh-fill` | `brightness(1.08)` | `brightness(.94)`, сдвиг 1 px, без тени | текст скрыт, белый спиннер 16 |
| Второстепенная | `--secondary` | фон `surface`, рамка 1.5 `border-strong`, текст `text` | фон `surface-2`, рамка `text-3` | фон `surface-3` | спиннер акцентом |
| Текстовая | `--text` | без фона, текст `accent`, отступы 0 8 | фон `accent-soft`, текст `accent-on-soft` | то же, темнее | спиннер |
| Опасная | `--danger` / `--danger-solid` | рамка `danger-icon`, текст `danger` / заливка `danger-icon`, текст белый | фон `danger-bg` | — | — |
| Значок | `--icon` | 32×32, r 8, значок 18 `text-3` | фон `surface-3`, значок `text` | фон `accent-soft`, значок `accent` | — |
| Значок вкл. | `--icon.is-on` | значок `accent` (например, «Помогло») | | | |
| Значок в рамке | `--icon-framed` | 36×36, r 10, рамка `border`, фон `surface-glass` | | | |
| Отправить | `--send` | круг 32, `iris-fill`, стрелка 14 белая | | | `.is-stop` — квадрат «стоп», фон `text`, значок `surface` |

Размеры: 36 по умолчанию, `--sm` 32 (текст 12.5), `--lg` 44 (r 14), `--block` — на всю ширину. Иконка в кнопке — 16 px, зазор 8.

### 3.2 Поле ввода — `.tai-input`, `.tai-textarea`, композер `.tai-composer`

- **Поле:** высота 36, r 10, рамка 1.5 `border-strong`, фон `surface`, текст 14.5, плейсхолдер `text-3`.
  - Наведение: рамка `text-3`.
  - Фокус: рамка `accent` и кольцо 3 px `accent-soft`.
  - Ошибка: рамка `danger-icon`, кольцо `danger-bg`, под полем текст `danger` 11.5 со значком `alert`.
  - Отключено: фон `surface-2`, рамка `border`, текст `text-disabled`.
- **Подпись** `.tai-label` 12.5/600, **подсказка** `.tai-hint` 11.5 `text-3`, зазор 6. Значок поиска — 16 слева, отступ текста 34. Многострочное — минимум 88 px. Код/адрес — `.tai-code`, моноширинный 12.5 на `surface-2`.
- **Композер:** r 20, рамка 1.5 `iris-soft` (в фокусе — `iris`), фон `surface`, тень `sh-2`, отступы 12 12 8 16.
  - Ввод 15.5/1.5.
  - Нижняя строка (32 px): «+», навыки, статус-чипы контекста и квоты, пустое место, микрофон, «Отправить».
  - Отключено: фон `surface-2`, рамка `border`, без тени.
  - Дисклеймер 11.5 `text-3` по центру, отступ 8.

### 3.3 Меню — `.tai-menu`

- **Контейнер:** фон `surface`, рамка `border`, r 14, тень `sh-3`, внутренний отступ 6, ширина от 220.
- **Пункт:** высота 36 (на телефоне 44), r 8, значок 18 `text-3`, зазор 10, текст 13.5/500.
  - Наведение: `surface-3`.
  - Выбран: `accent-soft` + `accent-on-soft`, значок `accent`.
  - Отключён: `text-disabled`.
  - Опасный: `danger`.
- **Прочее:** горячая клавиша справа — 11.5 `text-3`; разделитель 1 px `border`, отступ 4 6; заголовок группы — ПРОПИСНЫЕ 11.5.
- **Появление:** 200 ms, `ease-out`, сдвиг 4 px вверх и прозрачность.

### 3.4 Всплывающий слой (лист поверх окна) — `.tai-layer`

- **Положение:** на всё окно, фон `surface`, въезд справа на 16 px за 320 ms.
- **Шапка:** 56 px — «Назад» (значок) · заголовок 17/600 · справа значки, например «?». Линия снизу `border`.
- **Тело:** отступ 16, зазор 12, прокрутка внутри.
- **Подвал:** по необходимости, кнопки справа, линия сверху.
- Слой поверх слоя (`faq-over-layer`) — тот же компонент, просто следующий по стеку.

### 3.5 Диалог — `.tai-scrim` + `.tai-dialog`

- **Затемнение:** `overlay`.
- **Окно:** до 400 px, r 20, тень `sh-3`, рамка `border`.
- **Заголовок:** 17/600, при необходимости со значком статуса 20.
- **Текст:** `text-2`.
- **Кнопки:** справа, зазор 8; на 360 переносятся в колонку на всю ширину. Подтверждение удаления — `--danger-solid`.

### 3.6 Карточка — `.tai-card`, виджет — `.tai-widget`

- **Контейнер:** фон `surface-glass`, рамка `border`, r 14, тень `sh-1`.
- **Шапка:** 12 16; значок-плашка 30×30 r 9 (`accent-soft` + значок `accent` 16), заголовок 14.5/600, подзаголовок 11.5 `text-3`, справа тег-статус.
- **Тело:** 14 16, зазор 10, пары «ключ — значение» `.tai-kv` (ключ `text-3`, колонка 38 %).
- **Подвал:** кнопки `--sm`, зазор 8.
- **Варианты:**
  - интерактивная карточка: при наведении рамка `border-strong`;
  - `--iris`: рамка 1.5 `iris-soft` — приветствие, карточка доступа;
  - `--flat`: без тени.

### 3.7 Вкладки — `.tai-tabs`, переключатель-сегменты — `.tai-segmented`

- **Вкладка:** высота 40, текст 13.5/500 `text-3`.
  - Наведение: `text` на `surface-2`.
  - Выбрана: `text` 600 и полоса 2.5 px `iris` снизу.
  - Счётчик — пилюля 11 px на `surface-3`.
  - При нехватке места — горизонтальная прокрутка.
- **Сегменты:** дорожка `surface-3` r 10, отступ 3; выбранный сегмент — `surface` с лёгкой тенью.

### 3.8 Переключатель, флажок, радио

- **Переключатель:** 36×20, выкл. `border-strong`, вкл. `iris-fill`, бегунок 16 белый. Отключён — прозрачность .45 вместе с подписью `text-disabled`. Вся строка с подписью — цель нажатия 44.
- **Флажок:** 18, r 5, рамка 1.5 `border-strong`; вкл. — фон `accent` и белая галочка 12.
- **Радио:** 18; вкл. — рамка 5 px `accent`.

### 3.9 Тег и чип

- **Чип-подсказка** `.tai-chip`. Это действие, по нажатию уходит вопрос.
  - Высота 36 (40 на телефоне), r pill, рамка 2 px `iris`, заливка `iris-tint`, текст `chip-text` 13.5/500, значок 14 `chip-icon`.
  - Наведение: `iris-tint-hover`. Нажато: сдвиг 1 px. Отключено: .5.
  - Длинный текст переносится, чип растягивается.
- **Пилюля** `.tai-pill` (выбор/фильтр): 30, рамка `border-strong`; выбрана — `accent-soft` + рамка `accent`.
- **Статус-чип** `.tai-meta-chip` (контекст, квота): 26, пунктир `border-dash`, текст 11.5 `text-3`. Состояние передаётся формой рамки и текстом, не только цветом:
  - `is-on` — сплошная `accent`;
  - `is-warn` — сплошная + `warning-bg`, значок `warning`;
  - `is-full` — `danger-bg`, значок `alert`.
- **Тег** `.tai-tag`: 22, r 6, 11.5/600; варианты `accent / success / warning / danger / info / new`. Значок 12 обязателен, если смысл передаётся цветом.

### 3.10 Таблица — `.tai-table`

- **Обёртка:** рамка `border`, r 14, тень `sh-1`, прокрутка по горизонтали внутри.
- **Заголовки:** ПРОПИСНЫЕ 11.5/600 `text-3` на `surface-2`.
- **Ячейки:** 10 14, текст 13.5, разделители `border`. Числа — справа, `tabular-nums`. Наведение строки — `surface-2`.

### 3.11 Пустое состояние — `.tai-empty`

- **Знак:** 56×56, r 18, заливка `iris-tint`, рамка `iris-soft`, значок 26 `accent`.
- **Текст:** заголовок 17/600, текст 13.5 `text-3`, до 320 px.
- **Действие:** одна кнопка `--secondary --sm`.
- Всё по центру, отступы 28 20.

### 3.12 Сообщение об ошибке и уведомления — `.tai-alert`

- **Блок:** r 14, отступ 12 14, значок 18 слева. Заголовок 600 цветом статуса, текст `text`, действия ниже — кнопки `--sm`.
- **Варианты:**

| Вариант | Фон | Значок | Где |
|---|---|---|---|
| `--danger` | `danger-bg` | `alert` | Ошибки |
| `--warning` | `warning-bg` | `warning` | Лимиты |
| `--success` | `success-bg` | `checkCircle` | Успех |
| по умолчанию | `info-bg` | `info` | Информация, «ушло в фон» |
| `--neutral` | `surface-2` | — | Нейтральное сообщение |

Ошибка ответа в ленте — тот же алерт, без отступа слева, сразу под подписью ассистента.

### 3.13 Загрузка

- **Спиннер:** 18, рамка 2 `border`, верх `accent`, 0.8 s.
- **Скелетон** `.tai-skel`: `surface-3 → surface-2`, перелив 1.6 s; при «уменьшить движение» — статичный.
- **Мерцающий текст статуса** `.tai-shimmer-text`: «Ищу в базе знаний…» — `text-3` с бликом `accent`.
- **Прогресс:** 6 px, дорожка `surface-3`, заливка `iris`; предупреждение `warning-icon`, исчерпан `danger-icon`.
- **Кольцо квоты** `.tai-ring`: 14 px, тот же цветовой смысл.

### 3.14 Знак ассистента и аватар

- **Знак** `.tai-mark`: 32×32, r 10, `iris-mark`, белая четырёхлучевая звезда 15, тень `sh-mark`. Малый — 24/8.
- **Аватар сотрудника** `.tai-avatar`: круг 32 (малый 24), фон `surface-3`, инициалы 600 `text-2` или фото.

---

## 4. Вопросы и предложения

В макеты эти пункты **не внесены**. Макеты сохраняют текущую структуру, и всё ниже — на решение.

### 4.1 Что нужно уточнить

1. **Иконки.** Имена сверены по коду окна и по [b24icons](https://github.com/bitrix24/b24icons), шапка и поле ввода в макетах приведены к реальному составу (`chat.js`). Остаётся подтвердить иконки MCP-приложения: в коде `toolsai-mcp` иконок `ui.icon-set` нет (b24ui), там стоят предложенные имена из b24icons.
2. **Круглая кнопка в виджете booking** — по коду это `o-phone-up` (позвонить), в макете так и сделано.
3. **Карточка задачи** (`layer-task-detail`). На снимке она пустая — снята во время загрузки. В макете стоит минимальный набор полей по слою «Задачи», а состояние загрузки показано отдельным макетом `layer-task-detail-loading`. Нужен реальный состав полей.
4. **Меню «+»** (`plus-menu`). На базовом снимке 420 меню не открыто, состав взят со снимка 360.
5. **`faq-over-layer`.** Нижний слой «Память» на снимке не виден, поэтому макет совпадает с `faq-layer`. Если нужен видимый «стек», добавим край нижнего слоя.
6. **Шрифт в мобильном приложении.** Inter Tight в окне или системный шрифт приложения? Токены позволяют любое: достаточно переопределить `--tai-font` в `html.shef-aip-mobile`.

### 4.2 Предложения по структуре ради дизайн-системы

1. **Цвет — не единственный носитель смысла (WCAG 1.4.1).** В макетах уже сделано визуальными средствами, без новых сущностей:
   - типы событий в `widget-schedule` и `my-day` — значок типа плюс легенда под шкалой (легенда — новый элемент, принять или убрать);
   - пункты `widget-score` — ✓/✕ и скрытый текст;
   - статусы SLA в `widget-support` — значки;
   - статус-чипы контекста и квоты — форма рамки и значок.

   Предложение: оставить подпись «Без контекста» видимой хотя бы от 520 px. Сейчас на узкой ширине остаётся только значок с `aria-label`.
2. **Индикатор: «Как у всех (по умолчанию)» и «Арнамент»** — две одинаковые строки в слое «Индикатор». Предлагаю одну строку «Арнамент» с тегом «по умолчанию».
3. **`/admin` MCP** дублирует настройки приложения (раздел «Доступ», группы). Предлагаю собрать его на том же каркасе с боковым меню. Тогда одна вёрстка, и тёмная тема появится и там: сейчас у `/admin` и экрана согласия её в коде нет, в макетах она нарисована как новая.
4. **Подсказки «Не работает: у приложения нет права …»** в MCP («Инструменты») сделать тегом `warning` со значком. Сейчас это серый текст, который легко пропустить.
5. **Мобильная панель сеансов:** добавить явную кнопку «Закрыть» (44 px) и пункт «На портал». Сейчас панель закрывается только касанием по затемнению.
6. **Диалог ролей:** кнопку «Закрыть» прижать вправо, как в остальных слоях.
7. **Читаемость в тёмной теме.** На исходных снимках в тёмной теме у части виджетов (funnel, schedule, kpi, my-day) белые блоки с невидимым текстом. В макетах это исправлено токенами — при переносе проверить, что в `widgets.js` не осталось литералов `#fff`.
8. **Литералы цветов в коде.** Аудит `chat.css` 1.61 нашёл десятки HEX и `rgba` в обход токенов, а в тёмной теме часть из них не переопределена. Предлагаю при переносе заменить все литералы на `--tai-*`, а в `indicator.css`/`indicator.js` — цвета на `--tai-indicator-1..3`.
9. **Файлы:** для статуса «читаю…» показывать спиннер, а не бейдж; тип файла (PDF/XLS/…) — плашкой 26×26 с подписью. Это уже в макетах.
10. **Графики amCharts:** брать цвета из `--tai-chart-1..8` через `getComputedStyle`, при смене темы пересоздавать `ColorSet`; подписи осей — фиксированные 11.5 px, а не масштабируемые вместе с SVG.

### 4.3 Принятые допущения (проверьте)

- Порядок кнопок в карточке агента сохранён как в продукте: «Выполнить | Отмена».
- Кнопка «Отправить» во время ожидания ответа остаётся «Отправить» (вопрос встаёт в очередь), как на снимках. Вид «Остановить» есть на листе компонентов, на случай если понадобится.
- Тексты, имена, суммы и даты в макетах — подставные данные со снимков. Где на снимке текст был обрезан (названия сеансов), он дописан по смыслу и в макетах всё равно обрезается многоточием.

## 5. Правила по итогам ревью макетов (shef.bankimport, 2026-10-30)

Выведены из 21 замечания владельца к макету «Импорт выписки». Обязательны для всех модулей линейки.

### 5.1 Скругления
- Пилюля (r 999) — только у кнопок и навигации. Бейдж, тег, чип-фильтр — r 6 (§3.9).
- Сегменты: дорожка r 10, сегмент внутри r 7 (дорожка минус отступ). Пилюля на сегментах при переносе даёт «овал» — запрещено.
- Сегменты на телефоне не переносятся: одна линия с горизонтальной прокруткой.

### 5.2 Телефон (390 px) — проверять каждый экран
- Ни один элемент не выходит за ширину; таблица шире экрана — либо прокрутка внутри обёртки, либо карточки.
- Список-таблица из 4+ колонок → на телефоне карточка: строка 1 — имя и число, строка 2 — статус, действие справа 44×44; второстепенная колонка скрывается.
- Поиск и фильтры в шапке карточки на телефоне уходят отдельной строкой во всю ширину.
- Строки таблиц — без переноса: длинное имя обрезается многоточием (max-width), бейдж и сумма — `nowrap`.
- Номера счетов, IBAN, суммы, коды — `nowrap`, и везде целиком (IBAN не сокращать).

### 5.3 Формы
- «Подпись слева / поле справа» не разносить по краям: поле сразу за подписью (сетка 200 px + до 320 px), иначе «дырки» справа. На телефоне — поле под подписью.
- Связанные поля одной группы — одинаковой ширины и на одной линии; переключатели и выбор чата — разными карточками по смыслу.
- Textarea для проверки текста — от 96 px высоты.
- Подтверждение необратимого — ввод слова «Удалить», не повтор данных.
- Удаление элемента из списка правил — подтверждение поповером «Убрать?» (Отмена / Убрать danger).
- Технические коды (код триггера, маски) не показывать как основное поле: переключатель с человеческим смыслом + «Дополнительно: свой код».

### 5.4 Деньги и направление
- Приход/расход различимы не только цветом: стрелка вверх/вниз + знак + подсказка. Приход — `success`, расход — `danger`.
- Графики: столбцы от нулевой линии, ось Y с подписями, сетка; приход вверх, расход вниз.

### 5.5 Действия
- Многошаговое действие («Добавить подключение») — кнопка → модальное окно (компьютер) / шторка снизу (телефон) с мастером по шагам.
- Исправление расхождения — в один клик: выбрал куда → заполнили и сохранили → ссылка «Открыть ↗» на результат.
- Банки показываются с логотипом; список счетов — с фильтром по счёту.

### 5.6 Технические ловушки вёрстки
- Имена служебных классов не пересекаются с компонентными (`.ph`/`.phd`, `.sw`, `.ck`, `.sec`) — каждое пересечение уже ломало макет.
- `max-width:0` для обрезки в ячейке работает только с `table-layout` и шириной колонки — проверять снимком на 1280 и 390.
