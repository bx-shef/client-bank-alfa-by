# client-bank-alfa-by

> Last reviewed: 2026-12-19

Приложение Bitrix24 для импорта выписки из клиент-банка: онлайн из Альфа-Банка Беларусь
и Приорбанка или вручную из файла поддерживаемого формата. Nuxt 4 (SSG); публичная страница — лендинг.

> **Статус:** приложение работает: ручная загрузка выписки, запись операций в CRM,
> уведомления и онлайн-подключение банков. Ручное распределение оплат не реализовано (#568).
> Актуальный срез — [`docs/project-map.md`](docs/project-map.md), что осталось —
> [`docs/REFACTOR_PLAN.md`](docs/REFACTOR_PLAN.md), эксплуатация — [`docs/OPERATIONS.md`](docs/OPERATIONS.md).

## Что это

Выписка из банка попадает в Bitrix24 сама. Приложение забирает операции — онлайн из
Альфа-Банка Беларусь и Приорбанка либо из файла выписки, который бухгалтер загружает руками, —
находит компанию-плательщика по расчётному счёту, пишет операцию делом в её карточку CRM,
отправляет уведомления в выбранные чаты. Авто-проведение выключено по умолчанию.

Кому: бухгалтеру (видит платежи в CRM, а не в клиент-банке), администратору портала (настраивает),
интегратору (ставит клиентам).

```
Банк (OAuth/файл) ──▶ backend: Nitro + Postgres + Redis (очереди) ──▶ Bitrix24 (REST)
                          ▲                                              │
                          └──────── iframe-UI приложения ◀───────────────┘
```

## Установка на сервере клиента

[Инструкция для сотрудников и администратора](docs/CLIENT_GUIDE.md) · [14 вопросов и ответов](docs/CLIENT_FAQ.md) · [План запуска и отката](docs/CLIENT_VERSION.md) · [BitrixVM](docs/DEPLOY_BITRIXVM.md).
Лицензия на портал стоит 400 BYN в год без НДС. Для обновления клиентской установки сначала подготовьте
ключ и домен портала. Публикация в Маркете не планируется.
[Требования Битрикс24](docs/project-map.md#цель) сохраняются в стандарте приёмки.

При установке клиентской версии дайте приложению право «База знаний» (`note`), чтобы добавить четыре статьи в Битрикс24. Без Note импорт продолжит работать, а при попытке открыть справку сотрудник увидит подсказку обратиться к администратору. Пригласите бота «Импорт выписки» в тестовый чат и проверьте приветствие.

Интерфейс использует `@bxshefby/b24ui-nuxt`, `@bxshefby/icons-json` и JS SDK 3
(`@bxshefby/b24jssdk` и Nuxt-модуль). Для проверки нужны Node.js 22.22.3+, 24.15+ или 26+ и pnpm из `packageManager`.

## Быстрый старт

**Только фронт** (лендинг, страницы приложения, компоненты) — backend не нужен:

```bash
corepack enable && pnpm install
pnpm dev            # http://localhost:3000
```

Страницы приложения (`/app`, `/import`, `/install`) вне портала Bitrix24 закрыты заглушкой —
открывайте их с `?preview=1`, это штатный обход для разработки и скриншотов.

**Фронт + backend** (очереди, БД, API):

```bash
cp .env.example .env

# 1. Дописать в .env три строки. Postgres и Redis поднимаются локально, поэтому адреса —
#    localhost; ключ шифрования обязателен, без него не стартует даже compose:
cat >> .env <<'ENV'
DATABASE_URL=postgres://app:app@localhost:5432/app
REDIS_URL=redis://localhost:6379
ENV
echo "B24_TOKEN_ENC_KEY=$(openssl rand -hex 32)" >> .env

# 2. Поднять зависимости (порты открыты только на 127.0.0.1) и запустить дев-сервер:
docker compose up -d db redis
pnpm dev
```

Проверка: `curl localhost:3000/api/ready` → `{"ready":true,"status":"ok","checks":{"db":true,"redis":true}}`
(`status:"degraded"` = жив Postgres, но не Redis; `"down"` = нет Postgres).

**Что потрогать дальше** — маршрут чтения кода, разбор реального файла выписки без портала и словарь
доменных терминов: [`docs/ONBOARDING.md`](docs/ONBOARDING.md).

## Документация

| Документ | О чём |
|---|---|
| [`CLAUDE.md`](./CLAUDE.md) | карта модулей и конвенции (основной справочник) |
| [`docs/ONBOARDING.md`](docs/ONBOARDING.md) | маршрут чтения кода + словарь терминов |
| [`docs/README.md`](docs/README.md) | индекс всех документов |
| [`CHANGELOG.md`](CHANGELOG.md) | что менялось по версиям, чем отличается релиз |
| [`docs/PROCESSING.md`](docs/PROCESSING.md) | целевая логика обработки платежей |
| [`docs/DEPLOY.md`](docs/DEPLOY.md) · [`docs/OPERATIONS.md`](docs/OPERATIONS.md) | деплой и эксплуатация |
| [`docs/PRIVACY.md`](docs/PRIVACY.md) | что храним и как чистим |

## Требования

- **Node.js** по полю `engines` в `package.json`
- **pnpm** (через corepack; версия закреплена в `packageManager` в `package.json`)
- **Docker** — для локальных Postgres и Redis (нужен только при работе с backend)
- **Chromium** — для `pnpm screenshot` (в этом окружении предустановлен)

## Команды

```bash
corepack enable      # активирует pnpm нужной версии
pnpm install         # установка зависимостей
pnpm dev             # дев-сервер
pnpm lint            # ESLint
pnpm typecheck       # vue-tsc ×4: app + server + node (tests, скрипты, vitest.config — tsconfig.node.json)
                     #            + визуальные тесты и playwright.config (tsconfig.visual.json)
pnpm test            # Vitest (unit + nuxt)
pnpm check           # lint + typecheck + test одной командой (это же гоняет CI)
pnpm generate        # сборка статики (SSG) → .output/public
```

## Разработка

- **В `main` не пушим — только через Pull Request с зелёным CI.** Настройка защиты `main`
  (ruleset `protect-main`) — в [`docs/REPO_SETUP_CHECKLIST.md`](docs/REPO_SETUP_CHECKLIST.md).
- Перед пушем прогоняй `pnpm check` (или `bash scripts/check-app.sh`) — это же гоняет CI.
- Инструкции для AI-агентов и детали архитектуры — в [`CLAUDE.md`](./CLAUDE.md).

## Деплой

Статика собирается в Docker-образ (`nginx/nginx-unprivileged`) и публикуется в GHCR; на сервере
её подхватывает Watchtower за общим nginx-proxy (TLS — Let's Encrypt). Конвейер CI/CD и шаги на
сервере — в [`docs/DEPLOY.md`](docs/DEPLOY.md). Локальная проверка образа: `docker compose up --build`.

## Лицензия

Права принадлежат ООО «БэИксШефБай», см. [LICENSE](./LICENSE).
