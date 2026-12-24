# Деплой (фронтенд-лендинг + backend B24)

> Last reviewed: 2026-12-24

Фронтенд — статика (`nuxt generate`), раздаётся nginx. На сервере BX-SHEF основная схема —
**GHCR + Watchtower за статическим nginx**, TLS — Certbot webroot. Для клиентских
серверов предусмотрены самостоятельные варианты ниже.

> **Эксплуатация после запуска** (health, диагностика очередей, типовые сбои, сломанный выпуск, эскалация) —
> отдельный runbook [`OPERATIONS.md`](OPERATIONS.md) (#246). Здесь — только как *развернуть*.

> **Альтернативный таргет — Битрикс24 Вайбкод Black Hole** (закрытый Bitrix-Cloud VM, деплой по
> REST, приложение одним Nitro-процессом на :3000): [`DEPLOY_VIBECODE.md`](DEPLOY_VIBECODE.md).
>
> **Ещё один таргет — виртуальная машина Битрикс24 клиента** (приложение рядом с порталом,
> nginx машины терминирует TLS и проксирует в docker, обновления опросом git):
> [`DEPLOY_BITRIXVM.md`](DEPLOY_BITRIXVM.md).
> Артефакты (`deploy/vibecode-deploy.sh`, workflow) — **opt-in**, основной путь не трогают.

Backend (приём событий Б24 + хранилище токенов; дальше — OAuth Альфы, опрос, дела/чат) —
**отдельный docker-сервис** того же репозитория (`Dockerfile` target `backend`, `nuxt build`)
за тем же proxy, рядом — Postgres. Контракт и env — [`B24_EVENTS.md`](B24_EVENTS.md).

## Backend + база (docker-compose)

`docker compose up` (локально) поднимает сервисы: `app` (статика лендинга, nginx, `:8081`),
`backend` (node-сервер, эндпоинт `/api/b24/events`, `:3210→3000`), `db` (Postgres, том `pgdata`)
и `redis` (BullMQ-очереди, том `redisdata`). Перед стартом — `.env` (шаблон `.env.example`):
`B24_TOKEN_ENC_KEY` (обязателен, `openssl rand -hex 32`), `POSTGRES_PASSWORD`.
Переменной `B24_APPLICATION_TOKEN` в окружении **нет** (#757, решение владельца 2026-09-27).
Подлинность события установки держит привязка к OAuth-гранту (#162): поддельный `ONAPPINSTALL` обязан
принести действующий refresh-токен НАШЕГО `client_id` для заявленного `member_id`. `application_token`
каждого портала приходит в `ONAPPINSTALL` и сохраняется write-once, следующие события сверяются с ним
([`B24_EVENTS.md`](B24_EVENTS.md) §брокер). Строка `B24_APPLICATION_TOKEN=` в старом `.env` ни на что не
влияет — compose её больше не передаёт, её можно удалить.

⚠ Троттлинг зоны `import` вешается **отдельным exact-match блоком на каждый роут**
(`= /api/import`, `= /api/import/status`, `= /api/import/batch`, `= /api/import/metrics*`):
`= /api/import` — точное совпадение и подпути **не** покрывает, поэтому забытый роут провалился бы
в незадросселированный `location /api/`.
`REDIS_URL` compose проставляет сам (внутренний сервис `redis`). Схема
`portal_tokens` создаётся на старте backend (`server/plugins/migrate.ts`). `redis` и `db` host-портов
не публикуют и сидят на изолированных сетях (`queuenet`/`dbnet`, `internal: true`) — наружу не смотрят.

**Очереди (BullMQ), роли и масштабирование.** Роль контейнера решается env
(`QUEUE_WORKERS`/`QUEUE_CRON`, чистый `server/queue/runtime.ts`). В **проде** (`docker-compose.prod.yml`)
роли разведены: `backend` = API + крон (`QUEUE_WORKERS=0`), отдельный сервис **`worker`** тянет очереди
(`QUEUE_CRON=0`, `RUN_MIGRATION=0`) и **масштабируется** — `docker compose up -d --scale worker=N` (все
реплики на одном Redis, каждый джоб уходит ровно одному воркеру). `QUEUE_CONCURRENCY` — параллелизм внутри
воркера. **Локально** (`docker-compose.yml`) один backend делает всё (дефолт). Детали — [`QUEUES.md`](QUEUES.md) «Масштабирование».
⚠ **`QUEUE_WORKERS=0` на backend требует живого `worker`-сервиса.** Иначе события/импорты enqueue'ятся
(Redis жив), но никем не обрабатываются — **встают молча** (синхронный фолбэк ловит только *недоступный*
Redis, не отсутствие воркера). Поэтому compose поднимать **целиком** (`docker compose -f docker-compose.prod.yml up -d`),
а не править руками только env backend; после деплоя проверить сток очередей (`/queues` / `make queue-stats`).
Событийный воркер (`b24-events`) и крон — на backend (единственный инстанс, порядок install/uninstall); реплики `worker` тянут только fetch/parse/crm-sync.
`DEMO_LOAD_N>0` включает демонстрацию: крон каждые `CRON_INTERVAL_MIN` минут кладёт
столько синтетических fetch-джобов, чтобы поток шёл `bank-fetch → crm-sync`. **Смотреть поток
сейчас:** `make queue-stats` (счётчики очередей прямо из Redis: redis-cli внутри контейнера, токен не
нужен). В проде после
подключения реального опроса выставить `DEMO_LOAD_N=0`. Полноценная телеметрия — **OpenTelemetry**
(#78, `docs/OBSERVABILITY.md`): app-side инструментирование сделано (DEFAULT OFF); приёмная станция (коллектор + ClickHouse + Grafana) собрана в [`telemetry-station/`](../telemetry-station/README.md) и разворачивается отдельно.

**Один домен, три роли-контейнера (прод).** `docker-compose.prod.yml` поднимает `app` + `backend` + `worker` + `db` + `redis`.
Наружу (за общим reverse proxy) смотрит только `app`: nginx отдаёт статику лендинга/UI, а `location /api/`
проксирует в `backend:3000` по внутренней docker-сети `internal`. Поэтому **одного домена достаточно**:
`https://<DOMAIN>/` — лендинг/UI, `https://<DOMAIN>/api/b24/events` — обработчик событий Б24
(без CORS, тот же origin). `backend` и `db` host-портов не публикуют. Образы — **два** в GHCR
(`…/client-bank-alfa-by` — nginx-статика, `…/client-bank-alfa-by-backend` — node), оба обновляет
Watchtower.
⚠ Крипто-шлюз к проду Приорбанка мы больше НЕ собираем и НЕ публикуем: он живёт в
[bx-shef/bee2-tls-gateway](https://github.com/bx-shef/bee2-tls-gateway) и выпускает свой образ.
Сервис в нашем compose закомментирован и тянет его по ЯВНОМУ тегу, а не `latest` — TLS-терминатор
на платёжном пути не должен молча обновляться под Watchtower.

> **Требование к внешнему прокси (для rate-limit логина, #64).** `app` восстанавливает
> реальный IP клиента из `X-Forwarded-For` (`real_ip`, доверяя приватным диапазонам), и на
> этом IP строится `limit_req` для `POST /api/auth/login`. Это безопасно только если внешний
> reverse proxy **дописывает** реальный peer-IP в конец `X-Forwarded-For`
> (`proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;`), а не пробрасывает
> клиентский заголовок как есть: тогда крайний
> правый (недоверенный) адрес — настоящий клиент, и подделать его нельзя. Если прокси
> настроить на проброс сырого XFF, атакующий сможет распылить брутфорс по фейковым IP и обойти
> лимит. Стандартный образ append'ит — менять эту настройку нельзя.
>
> **`X-Forwarded-Proto` (для `Secure`-cookie логина, #242 P2).** TLS терминируется на внешнем
> nginx, а `app` видит только plain http на :8080, поэтому `Secure`-флаг сессионной cookie
> оператора (`server/api/auth/login.post.ts` `isSecure`) выводится из `X-Forwarded-Proto`. Внутренний
> `app`-nginx **сохраняет** значение внешнего прокси (map `$forwarded_proto` в `nginx.conf`, фолбэк на
> `$scheme` при отсутствии — для локального compose без edge), а не перетирает его на `http`. Требование
> к внешнему прокси: он должен ставить `X-Forwarded-Proto https` для HTTPS-запросов. Требование
> доверия совпадает с XFF: `app`/`backend` наружу не опубликованы, дотянуться
> до них можно только через edge.

## Конвейер CI/CD (`.github/workflows/ci.yml`)

| Триггер | Что бежит |
|---|---|
| Pull request → `main` | `ci` (lint → test → typecheck → generate) + `visual` + `docker-build` (matrix `runner`+`backend`, сборка обоих образов, **без** push) |
| Push в `main` | только `deploy` (проверки уже прошли на PR, bx-shef/toolsai#312) (matrix: push `runner`→`…/client-bank-alfa-by`, `backend`→`…/client-bank-alfa-by-backend`) |

- Обе матрицы идут с `fail-fast: false`: сборка одного образа не должна отменять сборку
  другого — иначе диагностика падения на PR обрывается на первом же таргете.

- `deploy` не ждёт `ci`: проверки идут на PR (`ci` — required check), на push в `main` не повторяются.
- Push в GHCR — встроенным `GITHUB_TOKEN` (`packages: write`), без отдельного секрета.
- Watchtower на сервере опрашивает реестр (~5 мин) и подменяет контейнер на свежий `:latest`.
- Ручной редеплой без code-commit — `workflow_dispatch` на `main` (перечитывает репо-переменные/секреты).
- Сторонние actions запинены на commit SHA (issue #2); SHA обновляет Dependabot
  (экосистема `github-actions`) по комментарию `# vX.Y.Z`.

> **Репо-переменные (GitHub → Settings → Secrets and variables → Actions → Variables)** пекутся во фронт
> на сборке как build-args. **`NUXT_PUBLIC_SITE_URL` в проде обязателен** (`https://<DOMAIN>`) — иначе
> фронт печёт пустой `siteUrl`, и `/install` откажется биндить события (относительный URL). Также
> `NUXT_PUBLIC_AUTHOR_NAME`/`NUXT_PUBLIC_AUTHOR_URL` (подвал). Незаданная переменная = пустое значение,
> без ошибки сборки — проверить можно в `window.__NUXT__.config.public` на задеплоенной странице.
> ⚠ Пустое значение перекрывает умолчание `nuxt.config.ts` (замерено), поэтому умолчаний там нет
> вовсе, а запасные значения подставляет код, который конфиг читает: автор — «ООО «БэИксШефБай»» →
> `offer.bx-shef.by` (`resolveAuthor`, #758), форма заявок и счётчик Метрики — наши вне локального
> режима (`resolveB24Form`, `resolveMetrikaId`). До 2026-09-27 из-за этого на проде с #701 вместо
> формы заявок висела заглушка «Слот под CRM-форму» и не уходили цели Метрики.
>
> **`docker-compose.prod.yml` на сервере обновляется вручную** — Watchtower подменяет только образы, не
> compose-файл. После изменений в compose (новые сервисы/переменные, напр. redis #48, `B24_APPLICATION_TOKEN`
> `:?`→`:-` #53, **сервис `worker` + `QUEUE_WORKERS=0` на backend** — вводить оба **вместе**, иначе очереди
> встанут молча; **`TELEGRAM_ALERT_*` на сервисе `backend`** #426 — их надо и добавить в `.env` на
> сервере, и пробросить в compose, иначе переменные просто не доедут в контейнер и канал оповещений
> молча останется выключенным) синхронизировать файл на сервере руками, иначе `docker compose up`
> падёт на устаревшем.

> **`NUXT_PUBLIC_BUILD_DATE`** (#425) — build-arg, а не серверная переменная: дата коммита для
> `<lastmod>` в `sitemap.xml`, CI подставляет её сам (`git show -s --format=%cs`). На сервере ей
> делать нечего — статика уже запечена в образ; в `.env` и в compose добавлять НЕ надо. Пусто ⇒
> элемент `<lastmod>` просто опускается (неверная дата хуже отсутствующей).
>
> **После первого выката** пройдите чек-лист [`SEO.md`](SEO.md): robots/sitemap доступны, служебные
> страницы закрыты, несуществующий адрес отдаёт 404, превью ссылки в мессенджерах не пустое.

## Образ

Multi-stage `Dockerfile`: `node:22-alpine` (сборка `pnpm generate`) → `nginx/nginx-unprivileged` с тегом из стадии `runner` в [Dockerfile](../Dockerfile)
(раздача статики). Образ non-root, слушает `:8080`.

`scripts/csp-hashes.mjs` на этапе сборки считает sha256-хэши inline-скриптов Nuxt из собранного
HTML и подставляет в `nginx.conf` (плейсхолдер `__CSP_SCRIPT_HASHES__`) — так CSP отдаётся
**без** `script-src 'unsafe-inline'`.

## nginx (`nginx.conf`)

- `:8080`, `absolute_redirect off` (за TLS-проксей — иначе редиректы утекают `http://host:8080`
  и ловят Mixed-Content внутри HTTPS-iframe Б24).
- `error_page 405 =200 $uri` — Б24 открывает in-portal-страницы POST'ом; статик-хендлер nginx
  отдал бы `405`, поэтому переотдаём ту же пререндеренную HTML (серверной логики на запрос нет).
- CSP: `frame-ancestors`/`connect-src` разрешают облачные домены Б24 (раздельные wildcard по TLD —
  `*.bitrix24.ru`, `*.bitrix24.by`, `*.bitrix24.com` и др.; CSP не поддерживает двойной `*.bitrix24.*`) и backend
  (`bank-import.bx-shef.by`). **Self-hosted порталы** на своём домене добавляют origin в оба списка вручную.

## Прод (на сервере)

Фактическая инфраструктура BX-SHEF проверена 24.12.2026.

- Edge — контейнер `proxy` (`nginx:1.31.10-alpine`), Docker-публикация 80/443. Источник
  действующего контура на сервере — `/home/bitrix/b24-proxy/docker-compose.proxy.yml`,
  `conf.d/*.conf` и `renew-certs.sh`. Отдельный Git-репозиторий этого контура там не
  обнаружен. Согласование ссылок общей инфраструктуры ведётся в
  [currency-converter #216](https://github.com/bx-shef/currency-converter/issues/216).
- Сеть `proxy-net` связывает edge и `client-bank-alfa-by:8080`. Vhost Bank Import
  находится в `conf.d/default.conf`. Новые домены добавляются отдельным файлом
  (проверенный пример — `token-gauge.conf`). Статический nginx не читает
  `VIRTUAL_HOST`/ `LETSENCRYPT_HOST`, эти переменные сохранены для альтернативного автоматического прокси.
- TLS — Certbot HTTP-01 webroot. Тома `b24-ui_html` (webroot `/usr/share/nginx/html`),
  `b24_letsencrypt` (состояние Certbot), `b24-ui_certs` (сертификаты nginx).
  `renew-certs.sh` запускается по понедельникам в 04:17 из crontab владельца контура
  и продлевает сертификаты с остатком не более 30 дней.
- Watchtower — один на хосте, `/home/bitrix/watchtower/watchtower.compose.yml`.
  Обновляет контейнеры по меткам; у Bank Import своего Watchtower нет.

Замер: `nginx -t` успешен; HTTP → HTTPS 301; сертификат Let’s Encrypt действителен
до 24.01.2027; HTTPS главной и `/api/ready` — 200, DB/Redis доступны, app/backend/worker
healthy. Действующий vhost использует Docker DNS `127.0.0.11` и upstream
`client-bank-alfa-by:8080`. Глобальные карты дописывают peer-IP к `X-Forwarded-For`
и передают `X-Forwarded-Proto` с фолбэком на схему (на HTTPS без входящего заголовка — https).
Действующая карта сохраняет входящий X-Forwarded-Proto, поэтому при прямом публичном запросе с подставленным заголовком она не гарантирует передачу фактической схемы. Влияние на Secure-cookie в таком запросе не измерялось. Это расхождение с договорённостью о доверии к публичному edge; отдельно согласуйте проверку и коррекцию общего контура с его администратором. Этот регламент фиксирует состояние сервера без его изменения. Для новых vhost на публичном TLS-edge протокол задаётся явно.

### Добавление домена на общем сервере BX-SHEF

Выполняет администратор общей инфраструктуры, согласовав домен и upstream. Это
пример нового домена, повторно применять к действующему Bank Import не нужно.

1. Проверьте DNS A/AAAA, доступность upstream в `proxy-net`, отсутствие конфликта
   имени vhost и слушателей. Сохраните копию изменяемого конфига вне `conf.d`.
   Не запускайте второй edge на 80/443, второй Watchtower или отдельный Certbot-демон.
2. Добавьте HTTP-блок в `/home/bitrix/b24-proxy/conf.d/<новый-домен>.conf`.
   В примерах замените `bank-app.example.by` на согласованный домен.

```nginx
server {
    listen 80;
    server_name bank-app.example.by;
    location ^~ /.well-known/acme-challenge/ {
        root /usr/share/nginx/html;
        try_files $uri =404;
    }
    location / { return 404; }
}
```

   `docker exec proxy nginx -t && docker exec proxy nginx -s reload`.
   Для контрольного HTTP-запроса временно положите тестовый файл в webroot
   `b24-ui_html` по пути `.well-known/acme-challenge/`, затем удалите только его.
3. Выпустите сертификат через существующие тома Certbot. Замените обе переменные,
   сначала проверка dry-run, затем выпуск (при любой ошибке остановиться):

```bash
DOMAIN=bank-app.example.by
MAIL=admin@example.by
docker run --rm -v b24_letsencrypt:/etc/letsencrypt \
  -v b24-ui_html:/usr/share/nginx/html certbot/certbot certonly \
  --webroot -w /usr/share/nginx/html -d "$DOMAIN" --cert-name "$DOMAIN" \
  --non-interactive --agree-tos --email "$MAIL" --dry-run

docker run --rm -v b24_letsencrypt:/etc/letsencrypt \
  -v b24-ui_html:/usr/share/nginx/html certbot/certbot certonly \
  --webroot -w /usr/share/nginx/html -d "$DOMAIN" --cert-name "$DOMAIN" \
  --non-interactive --agree-tos --email "$MAIL"

docker run --rm -v b24_letsencrypt:/le:ro -v b24-ui_certs:/certs alpine \
  sh -ec 'umask 077; cp "/le/live/$1/fullchain.pem" "/certs/$1.crt"; cp "/le/live/$1/privkey.pem" "/certs/$1.key"; cp "/le/live/$1/chain.pem" "/certs/$1.chain.pem"' sh "$DOMAIN"
```

   Ключ остаётся на сервере. HTTPS-блок добавляйте только после появления сертификата.
4. В HTTP-блоке замените location / на `location / { return 301 https://$host$request_uri; }`
   и добавьте HTTPS-блок в тот же отдельный файл (заменить домен и upstream):

```nginx
server {
    listen 443 ssl;
    http2 on;
    server_name bank-app.example.by;
    ssl_certificate /etc/nginx/certs/bank-app.example.by.crt;
    ssl_certificate_key /etc/nginx/certs/bank-app.example.by.key;
    ssl_session_tickets off;
    resolver 127.0.0.11 valid=10s ipv6=off;
    location / {
        set $up "client-bank-alfa-by:8080";
        proxy_pass http://$up;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection $proxy_connection;
        proxy_set_header X-Forwarded-Host $host;
        proxy_set_header X-Forwarded-Port $server_port;
    }
}
```

   `$proxy_connection` определена в общей карте `default.conf`; сохраните применимые
   общие настройки действующего vhost. После проверки синтаксиса и reload:

```bash
docker exec proxy nginx -t && docker exec proxy nginx -s reload
curl -fsS "https://$DOMAIN/" -o /dev/null
curl -fsS "https://$DOMAIN/api/ready" # для Bank Import: ready=true, db/redis=true
curl -sS -o /dev/null -w '%{http_code} %{redirect_url}\n' "http://$DOMAIN/"
openssl s_client -connect "$DOMAIN:443" -servername "$DOMAIN" </dev/null 2>/dev/null |
  openssl x509 -noout -subject -issuer -dates
```

   Проверьте прежний Bank Import и его readiness. `docker compose ps` показывает
   состояние контейнеров, readiness — зависимостей, `nginx -t` — синтаксис edge.
5. Добавьте имя нового домена в список DOMAINS существующего `renew-certs.sh`:
   скрипт добавляет суффикс `.bx-shef.by`, для другой зоны адаптацию согласуйте
   с администратором. Сверьте `crontab -l`, затем `renew.log` и дату сертификата
   после следующего запуска. Скрипт публикует fullchain/key/chain в том nginx,
   проверяет конфигурацию и делает reload. Его ручной полный запуск затронет
   все домены контура, поэтому ради одного нового домена он не требуется.
6. Если конфигурация или проверка не прошли, восстановите сохранённый файл либо
   уберите только новый vhost из `conf.d`, выполните `docker exec proxy nginx -t && docker exec proxy nginx -s reload`
   и проверьте прежние HTTPS-адреса. Не удаляйте общие тома сертификатов.
   Это откат конфигурации edge; выпуск приложения исправляется новым коммитом
   по [OPERATIONS.md](OPERATIONS.md).

GHCR-пакеты собственного контура могут быть публичными. Для приватных образов
нужны авторизация с `read:packages` и доступ Watchtower (см. ниже). Крипто-шлюз,
если включён, имеет отдельный образ `ghcr.io/bx-shef/bee2-tls-gateway`.

### ⚠ После выката #496: права приложения изменились (ре-consent)

В `B24_REQUIRED_SCOPES` добавлен **`imbot`** — без него сообщения в чаты идут от имени владельца
OAuth-токена, а не приложения. Скоуп относится к правам, которые портал выдаёт **при установке**,
поэтому **уже установленные порталы его не получат**: старый грант останется прежним, и бот на них
не появится.

Что это значит на практике:

- Импорт, запись дел, опрос банков — **работают как раньше**, скоуп аддитивен и ничего не гейтит.
- Сообщения в чаты продолжают **доходить**: при отказе бота работает откат на прежний метод. Меняется
  только подпись.
- Чтобы появился бот, портал должен **переустановить приложение**, подтвердив запрошенные права.
  Это владельческое действие, кодом не закрывается.
- В карточке локального приложения на портале список прав тоже нужно обновить — иначе повторная
  установка выдаст тот же старый набор (`docs/B24_EVENTS.md`, шаг «Регистрация локального приложения»).
- ⚠ Решение «бота нет» кэшируется в памяти процесса. После переустановки на портале перезапустите
  `worker`, иначе бот подхватится только со следующим рестартом.

Диагностика — `docs/OPERATIONS.md`, строка «Сообщения в чат приходят от имени сотрудника».

### Развёртывание (минимальный набор)

На сервере в рантайме нужны только **два файла из репо + `.env`** (исходник и `.git` не нужны —
образ самодостаточный в GHCR). Репозиторий публичный, поэтому тянем файлы напрямую:

```bash
mkdir -p /home/bitrix/bank-import && cd /home/bitrix/bank-import

# 1. два файла из репо
curl -fsSL -O https://raw.githubusercontent.com/bx-shef/client-bank-alfa-by/main/docker-compose.prod.yml
curl -fsSL -O https://raw.githubusercontent.com/bx-shef/client-bank-alfa-by/main/Makefile

# 2. .env (DNS A-запись DOMAIN должна указывать на сервер; TLS и vhost создаются отдельно на статическом edge)
cat > .env <<'EOF'
DOMAIN=bank-import.bx-shef.by
LETSENCRYPT_EMAIL=you@example.com
# backend + Postgres (обязательны в проде):
POSTGRES_PASSWORD=<openssl rand -hex 24>   # URL-safe: без @ : / ? # (уходит в DSN как есть)
B24_TOKEN_ENC_KEY=<openssl rand -hex 32>
# Служебная зона оператора (/queues, /api/ops/*). ⚠ ОБЯЗАТЕЛЬНО В ПРОДЕ: пустой пароль means
# «вход выключен», и `operatorAllowed` пропускает ВСЕХ — зона окажется открыта миру
# (nginx на /api/ops/* ничего не закрывает). См. docs/AUTH.md.
PUBLIC_PAGE_BASIC_AUTH_PASS=<openssl rand -hex 24>
SESSION_SECRET=<openssl rand -hex 32>
# OAuth-приложение Б24. ⚠ ОБЯЗАТЕЛЬНЫ: без пары установка отклоняется (503 — её подлинность
# проверяется только через OAuth, #757), не работают refresh access-токена и keep-alive
# (простаивающий портал теряет авторизацию на 180-й день).
B24_CLIENT_ID=<из карточки приложения>
B24_CLIENT_SECRET=<из карточки приложения>
EOF

# 3. поднять app + backend + worker + db + redis (образы из GHCR; обновления подхватит Watchtower).
#    ⚠ `worker` обязателен: backend идёт с QUEUE_WORKERS=0, без воркера очереди молча встанут.
make prod-up
```

URL приёма событий приложения — `https://<DOMAIN>/api/b24/events` (тот же домен, проксируется
nginx в backend). Он указывается **один раз** — в форме регистрации приложения (обработчик
`ONAPPINSTALL`/`ONAPPUNINSTALL`), это же ваш домен из `NUXT_PUBLIC_SITE_URL`. Per-portal вручную
ничего вводить не нужно; прочие обработчики (`event.bind`) приложение регистрирует само при установке
(URL строится из env). Итого в папке — только `docker-compose.prod.yml`,
`Makefile`, `.env`. Обновить эти два файла
позже — повторить `curl` из шага 1 (в минимальном варианте `git pull` недоступен; образ обновляется
через Watchtower независимо от папки).

Обёртки `Makefile`: полный список — **`make help`**, он же единственный, который не устаревает.
⚠ Перечислять цели здесь мы перестали намеренно: список успел разойтись с `Makefile` дважды, и
читатель узнавал о целях позже, чем они появлялись. Начинать всегда с **`make self-update`** —
`Makefile` кладётся на сервер один раз и сам не обновляется, поэтому новых целей там нет, пока их
не подтянуть; порядок и разбор ошибки `No rule to make target 'self-update'` —
[`OPERATIONS.md`](OPERATIONS.md).

Цели, зовущие скрипты (`doctor`, `queue-stats`, `poll-check`, `prior-probe`, `prior-switch`),
скачивают их с GitHub во временный файл — репозитория в этой папке нет, а сами скрипты в образ не
кладутся.

> Альтернатива: `git clone` репозитория в папку — тогда обновление `compose`/`Makefile` одним
> `git pull`, ценой лишних файлов (~400 КБ). На рантайм не влияет.

Локальная проверка образа (в клоне репо): `make build-local` = `docker compose up --build` —
раздаёт на `:8081` (порт уведён с `:80`, чтобы не конфликтовать с локальным `currency-converter`).

## Проверка каркаса на двух порталах (изоляция доступов)

Цель — убедиться, что доступы и настройки **не пересекаются** между разными Bitrix24.

1. Установить приложение на **портал A** и **портал B** (событие `ONAPPINSTALL` → backend сохранит
   токены каждого портала отдельной строкой в `portal_tokens`, ключ — `member_id`).
2. В настройках приложения (`/app` → шестерёнка → слайдер портала со страницей `/settings`) каждого портала выбрать **разные**
   чаты уведомлений и сохранить. UI шлёт на backend **фрейм-токен** портала (заголовки
   `Authorization: Bearer` + `X-B24-Domain`), а не `member_id` — B24 сам скоупит токен к порталу
   вызывающего, так что дотянуться до чужого `app.option` из браузера нельзя (настройки хранятся
   в `app.option` под ключом `SETTINGS_KEY`, отдельным пространством на каждый портал).
3. Открыть настройки на каждом портале заново — каждый показывает **свой** выбранный чат и никогда
   чужой. Строки токенов в `portal_tokens` — раздельные по `member_id` (`member_id` виден в
   диагностике `/install` или в логах backend при установке: `[b24-events] INFO: ONAPPINSTALL member_id=…`).
4. Деинсталляция (`ONAPPUNINSTALL`) стирает строку портала и его `app.option`-настройки — после неё
   портал начинает с чистого листа.
5. Служебный пользователь приложения (с 2026-09-29, [`B24_EVENTS.md`](B24_EVENTS.md), «Как
   проверить на портале»): строка диагностики `/install` «Событие о служебном пользователе»
   показывает только ПОДПИСКУ; доставку и запись видно в логах **`backend`** (не `worker` —
   обработчик событий живёт на крон-инстансе): строка `[b24-events]` «служебный пользователь
   записан (id N)» либо отказ сверки. На каждом портале новые элементы «Платежи» встают на СВОЕГО
   служебного пользователя (или на установившего, если события не было), но не на пользователя
   соседнего.

## Если reverse proxy / Watchtower ещё не стоят

Это альтернативный вариант для нового независимого сервера. Для клиентской копии
сначала выберите схему из [CLIENT_VERSION.md](CLIENT_VERSION.md): свой GHCR, лицензия,
свои банковские регистрации. На выделенной Linux-ВМ возможен nginx хоста с клиентским
оверлеем и loopback.

На существующем хосте сначала проверьте слушателей и сеть:

```bash
docker network ls | grep proxy-net
docker ps --format '{{.Names}}\t{{.Image}}\t{{.Ports}}'
ss -lnt | grep -E ':(80|443)[[:space:]]'
```

Если прокси уже работает, интегрируйте приложение в него. Для Docker-edge подключите
его к `proxy-net`, либо настройте выбранную внешнюю сеть. Если сети нет, создайте её один раз:

```bash
docker network create proxy-net
```

Для нового пустого хоста с **автоматическим** Docker-edge допустим альтернативный
`currency-converter/docker-compose.nginxproxy.yml` (nginx-proxy + acme-companion).
Он использует `VIRTUAL_HOST`, `VIRTUAL_PORT`, `LETSENCRYPT_HOST` и
`LETSENCRYPT_EMAIL` для автоматической маршрутизации и TLS. Проверьте DNS,
настройки выбранного прокси и доступность HTTPS. Этот compose не является
актуальным источником инфраструктуры BX-SHEF.

Если выбран Watchtower для основного compose и его ещё нет, один экземпляр на хосте:

```bash
docker run -d --name watchtower --restart unless-stopped \
  -e DOCKER_API_VERSION=1.47 \
  -v /var/run/docker.sock:/var/run/docker.sock \
  containrrr/watchtower:1.7.1 --interval 300 --cleanup --label-enable
```

Он обновляет приложения с `com.centurylinklabs.watchtower.enable=true`. Без него
базовый production обновляется вручную по [OPERATIONS.md](OPERATIONS.md).
С клиентским оверлеем и git-poll-автообновлением не используйте Watchtower для тех же
контейнеров. Клиентский администратор сопровождает собственный прокси, сертификаты и Docker.

## Если репозиторий приватный

При приватном репо анонимный `curl` к `raw.githubusercontent.com` и `docker pull` без логина не
сработают — нужен GitHub PAT (`read:packages` для образа; для файлов — также `repo`/`contents:read`).

⚠ Это же ломает **`make doctor` и `make queue-stats`**: они тем же анонимным `curl` качают скрипт
из `scripts/`. Отказ громкий (`curl -f` → ненулевой код, `make` обрывает цель — вчерашний скрипт не
подхватится), но диагностики не будет ровно тогда, когда она нужна. Вариант на этот случай — держать
`prod-doctor.sh`/`queue-stats.sh` рядом с `compose` (тем же `git clone` с токеном из шага 1) и звать
их напрямую, `bash ./prod-doctor.sh`.

**1. Файлы `compose`/`Makefile`** — `git clone` через согласованный SSH-доступ или копия вручную:
```bash
git clone git@github.com:bx-shef/client-bank-alfa-by.git /home/bitrix/bank-import
# или со своей машины: scp docker-compose.prod.yml Makefile bitrix@<SERVER>:/home/bitrix/bank-import/
```

**2. Логин в GHCR на сервере** (чтобы тянуть образ):
```bash
echo <PAT> | docker login ghcr.io -u <github-user> --password-stdin
make prod-up
```
Креды сохранятся в `/home/bitrix/.docker/config.json` (если на хосте нет credential-helper'а).

**3. Watchtower** должен уметь тянуть приватный образ — на существующем сервере добавьте
docker-config в его действующий compose и примените конфигурацию в согласованное окно.
Для нового независимого хоста пример отдельного контейнера (если Watchtower ещё нет):
```bash
docker run -d --name watchtower --restart unless-stopped \
  -e DOCKER_API_VERSION=1.47 \
  -v /var/run/docker.sock:/var/run/docker.sock \
  -v /home/bitrix/.docker/config.json:/config.json:ro \
  containrrr/watchtower:1.7.1 --interval 300 --cleanup --label-enable
```

> **Проще — сделать GHCR-пакет публичным**, оставив сам репозиторий приватным: видимость пакета
> настраивается отдельно (`github.com/orgs/bx-shef/packages` → пакет → Package settings → Change
> visibility → Public). Тогда ни логин, ни монтирование кредов не нужны — приватным остаётся только
> исходный код, а тянуть образ можно анонимно.

## Build-args (необязательные)

| Arg / env | Назначение |
|---|---|
| `NUXT_PUBLIC_AUTHOR_NAME` / `NUXT_PUBLIC_AUTHOR_URL` | автор в подвале (пусто — «ООО «БэИксШефБай»» → `offer.bx-shef.by`, #758) |
| `NUXT_PUBLIC_METRIKA_ID` | счётчик Яндекс.Метрики на лендинге (пусто — наш вне локального режима, в локальном — нет; `0` или нецифры — выключен, #758) |
| `NUXT_PUBLIC_B24_FORM_*` | CRM-форма заявок на лендинге (пусто — наша вне локального режима, в локальном — заглушка, #758) |
| `DOMAIN` | домен приложения; на статическом edge указывается в vhost |
| `LETSENCRYPT_EMAIL` | контакт для альтернативного acme-companion; статический edge использует Certbot |

В CI автор берётся из `vars.NUXT_PUBLIC_AUTHOR_*` (repo variables), не из секретов — это не секреты.
