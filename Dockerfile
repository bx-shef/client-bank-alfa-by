FROM node:22-alpine AS base
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable

FROM base AS deps
WORKDIR /app
COPY package.json pnpm-lock.yaml ./
# --frozen-lockfile: install exactly the committed lockfile (reproducible image,
# same as CI). --ignore-scripts: skip postinstall (`nuxt prepare`) — `nuxt
# generate` runs prepare itself in the builder stage.
RUN pnpm install --frozen-lockfile --ignore-scripts

FROM deps AS builder
WORKDIR /app
COPY . .
# Автор в подвале (runtimeConfig.public.author*). Необязательно: пусто ⇒ «ООО «БэИксШефБай»» со
# ссылкой на оффер. Умолчание — в `resolveAuthor` (app/utils/build.ts), а не в nuxt.config.ts (#758).
ARG NUXT_PUBLIC_AUTHOR_NAME
ENV NUXT_PUBLIC_AUTHOR_NAME=$NUXT_PUBLIC_AUTHOR_NAME
ARG NUXT_PUBLIC_AUTHOR_URL
ENV NUXT_PUBLIC_AUTHOR_URL=$NUXT_PUBLIC_AUTHOR_URL
# Public URL the app is served from — used by the Bitrix24 install handler to
# build absolute placement URLs (needed once placement.bind lands). Optional now.
ARG NUXT_PUBLIC_SITE_URL
ENV NUXT_PUBLIC_SITE_URL=$NUXT_PUBLIC_SITE_URL
# Git commit of this build — footer links to it. CI passes ${{ github.sha }}.
ARG NUXT_PUBLIC_COMMIT_SHA
ENV NUXT_PUBLIC_COMMIT_SHA=$NUXT_PUBLIC_COMMIT_SHA
# Content date for <lastmod> in sitemap.xml (#425). MUST be the COMMIT date, not `date -u`:
# wall-clock would re-advertise "today" on every re-deploy of an unchanged commit, and search
# engines devalue that. Empty → the element is simply omitted (a wrong lastmod is worse than none).
ARG NUXT_PUBLIC_BUILD_DATE
ENV NUXT_PUBLIC_BUILD_DATE=$NUXT_PUBLIC_BUILD_DATE
# Локальный режим форка/white-label (#39): NUXT_PUBLIC_LOCAL_MODE=1 запекается в статику и скрывает
# наши промо/брендинг-баннеры. Суть приложения не меняется. Пусто → обычный режим.
ARG NUXT_PUBLIC_LOCAL_MODE
ARG NUXT_PUBLIC_DISTRIBUTION_ENABLED
ENV NUXT_PUBLIC_LOCAL_MODE=$NUXT_PUBLIC_LOCAL_MODE
ENV NUXT_PUBLIC_DISTRIBUTION_ENABLED=$NUXT_PUBLIC_DISTRIBUTION_ENABLED
# ⚠ ВСЕ переменные `NUXT_PUBLIC_*` — BUILD-TIME, и добираться они обязаны СЮДА. Статику пишет
# `nuxt generate`, то есть значение запекается в артефакт; переменная, заданная только в `.env` на
# сервере, до сборки не доезжает и молча не делает НИЧЕГО. Ровно так и вышло с
# `NUXT_PUBLIC_REPO_URL`: она появилась в `nuxt.config.ts` и `.env.example`, но не здесь, поэтому
# «сборка <sha>» у клона по-прежнему вела в наш репозиторий. Каждый ключ `runtimeConfig.public`
# обязан иметь пару ARG/ENV в ОБОИХ builder-стадиях — это сторожит `tests/publicEnvBuildArgs.test.ts`.
# Незаданная переменная = пустая строка, и она ПЕРЕКРЫВАЕТ умолчание `nuxt.config.ts`. Поэтому
# умолчания там пустые, а запасные значения живут в функциях, которые конфиг читают (`resolveAuthor`,
# `resolveMetrikaId`, `resolveB24Form`, …): так с #701 на проде пропали форма заявок и цели Метрики.
# Непустое умолчание не пропустит `tests/nuxtConfigEnv.test.ts`.
ARG NUXT_PUBLIC_REPO_URL
ENV NUXT_PUBLIC_REPO_URL=$NUXT_PUBLIC_REPO_URL
# Код приложения НА ПОРТАЛЕ (#19): тиражное — символьный код Маркета, локальное — `client_id`.
# Им портал открывает наши экраны по ссылке `/marketplace/view/<код>/`; неверный код открывает
# пустой слайдер и ничего больше не сообщает.
ARG NUXT_PUBLIC_B24_APP_CODE
ENV NUXT_PUBLIC_B24_APP_CODE=$NUXT_PUBLIC_B24_APP_CODE
ARG NUXT_PUBLIC_METRIKA_ID
ENV NUXT_PUBLIC_METRIKA_ID=$NUXT_PUBLIC_METRIKA_ID
ARG NUXT_PUBLIC_B24_FORM_ID
ENV NUXT_PUBLIC_B24_FORM_ID=$NUXT_PUBLIC_B24_FORM_ID
ARG NUXT_PUBLIC_B24_FORM_SECRET
ENV NUXT_PUBLIC_B24_FORM_SECRET=$NUXT_PUBLIC_B24_FORM_SECRET
ARG NUXT_PUBLIC_B24_FORM_SCRIPT_URL
ENV NUXT_PUBLIC_B24_FORM_SCRIPT_URL=$NUXT_PUBLIC_B24_FORM_SCRIPT_URL
# Сборка упиралась в умолчание кучи Node (~2 ГБ) — heap out of memory (#797).
# Только сборочная стадия: в финальный образ переменная не попадает.
RUN NODE_OPTIONS=--max-old-space-size=4096 pnpm generate

# --- SEO guards on the ACTUAL built HTML (#425) -------------------------------------------------
# Unit tests assert the source; these assert the artefact, and that gap is exactly where the bug
# lived: the meta was «present» in code while `/app` still shipped the landing's og:title. Both
# checks are cheap and fail the build rather than ship a silent regression.
#
# Braces, NOT parentheses: `exit 1` inside `( … )` only leaves the subshell and the build continues.
RUN grep -oE '<meta[^>]*property="og:image"[^>]*>' .output/public/index.html \
      | grep -q 'content="https\?://' \
      || { echo 'SEO: og:image не абсолютный — превью ссылки будет пустым'; exit 1; }
# Список страниц берётся из `.output/service-routes.txt`, который пишет тот же генератор из
# `app/config/routes.ts` — хардкод здесь был бы третьей копией и молча не проверял бы новую страницу.
# Атрибуты матчим независимо от порядка: unhead их не сортирует и добавляет свои data-*.
# `; :` в конце тела цикла — потому что последняя команда `grep -q og:title` на УСПЕШНОМ пути
# возвращает 1 и уронила бы слой. Маскировать весь цикл (`done …; true`) нельзя: тогда пропажа
# самого `service-routes.txt` превратила бы гард в тихий no-op — отсюда явная проверка файла.
RUN test -s .output/service-routes.txt \
      || { echo 'SEO: service-routes.txt не сгенерирован — гард служебных страниц не работает'; exit 1; }
RUN while read -r r; do p="${r#/}"; [ -n "$p" ] || continue; \
      grep -qE '<meta[^>]*name="robots"[^>]*content="[^"]*noindex' ".output/public/$p/index.html" \
        || { echo "SEO: /$p не закрыт noindex — служебная страница уйдёт в индекс"; exit 1; }; \
      grep -q 'og:title' ".output/public/$p/index.html" \
        && { echo "SEO: /$p несёт og:title — мета лендинга протекла на служебную страницу"; exit 1; }; \
      :; done < .output/service-routes.txt
# JSON-LD должен быть РАЗБИРАЕМЫМ: битая структурированная разметка не «частично работает», её
# просто игнорируют — и мы об этом никогда не узнаем. Проверяем разбором, а не грепом.
RUN node -e "const fs=require('fs');const h=fs.readFileSync('.output/public/index.html','utf8');const m=h.match(/<script type=\"application\/ld\+json\"[^>]*>([\s\S]*?)<\/script>/);if(!m){console.error('SEO: на главной нет JSON-LD');process.exit(1)}const d=JSON.parse(m[1]);if(d['@type']!=='SoftwareApplication'){console.error('SEO: неожиданный @type '+d['@type']);process.exit(1)}"
# `404.html` — цель `error_page`. Если Nuxt перестанет его эмитить (смена пресета/версии), nginx
# уйдёт в цикл внутренних редиректов и начнёт отдавать 500 на КАЖДУЮ опечатку в адресе.
RUN test -s .output/public/404.html || { echo 'SEO: 404.html не сгенерирован — error_page уедет в цикл'; exit 1; }
# Сам документ — SPA-оболочка (страница ошибки рисуется на клиенте), поэтому `noindex` в него
# вписывает генератор. Пропади эта врезка — краулер получит документ вообще без мета-тегов, и
# заметить это по зелёной сборке было бы нечем.
RUN grep -q 'name="robots"' .output/public/404.html \
      || { echo 'SEO: 404.html без noindex — injectNoindex не отработал'; exit 1; }
RUN test -s .output/public/robots.txt || { echo 'SEO: robots.txt не сгенерирован'; exit 1; }
RUN grep -q '<loc>' .output/public/sitemap.xml || { echo 'SEO: sitemap.xml пуст'; exit 1; }
RUN test -s .output/public/llms.txt && ! grep -Eq '/(help|partners)(/|$)' .output/public/llms.txt \
      || { echo 'SEO: проверьте наличие llms.txt и ссылки на удалённые страницы'; exit 1; }

# Inject per-build sha256 CSP hashes for Nuxt's inline scripts into nginx.conf,
# so the served CSP needs no `script-src 'unsafe-inline'`. Writes in place.
RUN node scripts/csp-hashes.mjs .output/public nginx.conf nginx.conf

# Домены КОРОБОЧНОГО портала Bitrix24 в CSP (frame-ancestors + connect-src). Пусто —
# штатный облачный случай. Без этого приложение на своём домене открывается снаружи, но
# внутри коробочного портала показывает пустой фрейм: браузер режет и вложение, и вызовы.
# ⚠ Тому же списку место и на backend — переменная B24_SELFHOSTED_HOSTS (SSRF-гейт): здесь
# решение принимает браузер, там наш сервер, и одно другое не заменяет.
ARG B24_PORTAL_ORIGINS
RUN node scripts/csp-portal-origins.mjs "$B24_PORTAL_ORIGINS" nginx.conf nginx.conf

# --- Backend (separate service): Node server with the B24 webhook endpoint
# (/api/b24/events) + portal token store. Built from the SAME codebase via
# `nuxt build` (node-server preset), so it reuses the domain core. The static
# landing below is unaffected. Built only with `--target backend` (docker-compose);
# NOT the default stage — see the `runner` note. See docs/B24_EVENTS.md / docs/DEPLOY.md.
FROM deps AS builder-server
WORKDIR /app
COPY . .
ARG NUXT_PUBLIC_SITE_URL
ENV NUXT_PUBLIC_SITE_URL=$NUXT_PUBLIC_SITE_URL
# Declared (same as the static `builder` stage) so the CI deploy can pass the same
# build-args to both matrix targets without an "unused ARG" warning; the Nitro
# server would use them if it ever rendered the author footer.
ARG NUXT_PUBLIC_AUTHOR_NAME
ENV NUXT_PUBLIC_AUTHOR_NAME=$NUXT_PUBLIC_AUTHOR_NAME
ARG NUXT_PUBLIC_AUTHOR_URL
ENV NUXT_PUBLIC_AUTHOR_URL=$NUXT_PUBLIC_AUTHOR_URL
ARG NUXT_PUBLIC_COMMIT_SHA
ENV NUXT_PUBLIC_COMMIT_SHA=$NUXT_PUBLIC_COMMIT_SHA
ARG NUXT_PUBLIC_BUILD_DATE
ENV NUXT_PUBLIC_BUILD_DATE=$NUXT_PUBLIC_BUILD_DATE
# Локальный режим (#39) — симметрично статике: Nitro пререндерит те же страницы, флаг должен
# запечься одинаково в оба образа, иначе один показал бы промо, другой нет.
ARG NUXT_PUBLIC_LOCAL_MODE
ARG NUXT_PUBLIC_DISTRIBUTION_ENABLED
ENV NUXT_PUBLIC_LOCAL_MODE=$NUXT_PUBLIC_LOCAL_MODE
ENV NUXT_PUBLIC_DISTRIBUTION_ENABLED=$NUXT_PUBLIC_DISTRIBUTION_ENABLED
# Симметрично статике — по той же причине, что и `NUXT_PUBLIC_LOCAL_MODE` выше: Nitro пререндерит
# те же страницы, и разъехавшиеся значения дали бы два образа с разным содержимым одной страницы.
# ⚠ ВСЕ переменные `NUXT_PUBLIC_*` — BUILD-TIME, и добираться они обязаны СЮДА. Статику пишет
# `nuxt generate`, то есть значение запекается в артефакт; переменная, заданная только в `.env` на
# сервере, до сборки не доезжает и молча не делает НИЧЕГО. Ровно так и вышло с
# `NUXT_PUBLIC_REPO_URL`: она появилась в `nuxt.config.ts` и `.env.example`, но не здесь, поэтому
# «сборка <sha>» у клона по-прежнему вела в наш репозиторий. Каждый ключ `runtimeConfig.public`
# обязан иметь пару ARG/ENV в ОБОИХ builder-стадиях — это сторожит `tests/publicEnvBuildArgs.test.ts`.
# Незаданная переменная = пустая строка, и она ПЕРЕКРЫВАЕТ умолчание `nuxt.config.ts`. Поэтому
# умолчания там пустые, а запасные значения живут в функциях, которые конфиг читают (`resolveAuthor`,
# `resolveMetrikaId`, `resolveB24Form`, …): так с #701 на проде пропали форма заявок и цели Метрики.
# Непустое умолчание не пропустит `tests/nuxtConfigEnv.test.ts`.
ARG NUXT_PUBLIC_REPO_URL
ENV NUXT_PUBLIC_REPO_URL=$NUXT_PUBLIC_REPO_URL
# Код приложения НА ПОРТАЛЕ (#19): тиражное — символьный код Маркета, локальное — `client_id`.
# Им портал открывает наши экраны по ссылке `/marketplace/view/<код>/`; неверный код открывает
# пустой слайдер и ничего больше не сообщает.
ARG NUXT_PUBLIC_B24_APP_CODE
ENV NUXT_PUBLIC_B24_APP_CODE=$NUXT_PUBLIC_B24_APP_CODE
ARG NUXT_PUBLIC_METRIKA_ID
ENV NUXT_PUBLIC_METRIKA_ID=$NUXT_PUBLIC_METRIKA_ID
ARG NUXT_PUBLIC_B24_FORM_ID
ENV NUXT_PUBLIC_B24_FORM_ID=$NUXT_PUBLIC_B24_FORM_ID
ARG NUXT_PUBLIC_B24_FORM_SECRET
ENV NUXT_PUBLIC_B24_FORM_SECRET=$NUXT_PUBLIC_B24_FORM_SECRET
ARG NUXT_PUBLIC_B24_FORM_SCRIPT_URL
ENV NUXT_PUBLIC_B24_FORM_SCRIPT_URL=$NUXT_PUBLIC_B24_FORM_SCRIPT_URL
# Сборка упиралась в умолчание кучи Node (~2 ГБ) — heap out of memory (#797).
# Только сборочная стадия: в финальный образ переменная не попадает.
RUN NODE_OPTIONS=--max-old-space-size=4096 pnpm build
RUN pnpm exec esbuild scripts/support-inbox.mjs --bundle --platform=node --format=cjs --outfile=.output/support-inbox.cjs

FROM node:22-alpine AS backend
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000
# Nitro resolves `runtimeConfig.public.commitSha` from env at RUNTIME (unlike the
# static frontend, which bakes it into __NUXT__.config at generate time). So the
# final backend image must carry NUXT_PUBLIC_COMMIT_SHA, or /api/health + the footer
# fall back to 'dev' (#76). The build-arg already reaches this target from CI.
ARG NUXT_PUBLIC_COMMIT_SHA
ENV NUXT_PUBLIC_COMMIT_SHA=$NUXT_PUBLIC_COMMIT_SHA
# По той же причине и репозиторий сборки: `/api/health` отдаёт `commitUrl`, а Nitro читает
# `runtimeConfig.public` из окружения в РАНТАЙМЕ.
ARG NUXT_PUBLIC_REPO_URL
ENV NUXT_PUBLIC_REPO_URL=$NUXT_PUBLIC_REPO_URL
# И адрес приложения: по нему backend строит ссылки на КАРТИНКИ шагов в инструкции Альфы (#19).
# ⚠ Замерено 2026-09-19: `nuxt build` с `NUXT_PUBLIC_SITE_URL` в окружении кладёт в серверный
# бандл `"siteUrl": ""` — build-time значение в Nitro НЕ запекается (в отличие от статики, где
# оно уезжает в `__NUXT__.config`). Строка отсутствовала, и приглашение уходило без картинок,
# сообщая в лог «адрес приложения непригоден для ссылки», — при верно заданной переменной CI.
ARG NUXT_PUBLIC_SITE_URL
ENV NUXT_PUBLIC_SITE_URL=$NUXT_PUBLIC_SITE_URL
# И код приложения на портале: из него backend строит ссылку владельцу счёта на экран ключа
# (#19). Без строки на клоне ссылка уходила с запасным `shef.bankimport`, и экран ключа по ней
# не открывался.
ARG NUXT_PUBLIC_B24_APP_CODE
ENV NUXT_PUBLIC_B24_APP_CODE=$NUXT_PUBLIC_B24_APP_CODE
# Признак локальной сборки нужен для проверки окружения и защиты при старом оверлее без лицензии.
ARG NUXT_PUBLIC_LOCAL_MODE
ARG NUXT_PUBLIC_DISTRIBUTION_ENABLED
ENV NUXT_PUBLIC_LOCAL_MODE=$NUXT_PUBLIC_LOCAL_MODE
ENV NUXT_PUBLIC_DISTRIBUTION_ENABLED=$NUXT_PUBLIC_DISTRIBUTION_ENABLED
# Nitro's node-server output is self-contained (deps bundled) — copy only .output.
COPY --from=builder-server /app/.output ./.output
COPY THIRD-PARTY-NOTICES.md /app/THIRD-PARTY-NOTICES.md
# OTel bootstrap (#78): loaded via NODE_OPTIONS=--import BEFORE the app so auto-instrumentation
# can hook http/pg/ioredis at module load. Its deps must live OUTSIDE the Nitro bundle (the
# bundler breaks OTel's require hooks), so install just this small set here. Fully INERT unless
# OTEL_EXPORTER_OTLP_ENDPOINT is set (the file no-ops), so the default deploy is unchanged.
COPY otel.instrument.mjs /app/otel.instrument.mjs
COPY otel-preload-package.json ./package.json
RUN npm install --omit=dev --no-audit --no-fund && npm cache clean --force
# Absolute path: --import resolves relative to CWD, so an absolute path stays correct
# regardless of where node is launched from in the container.
# Quote the value: the ENV KEY=VALUE form treats a space as a second var separator, so the
# `--import <path>` value MUST be quoted or Docker errors ("can't find = in <path>").
ENV NODE_OPTIONS="--import /app/otel.instrument.mjs"
# Drop root: the node:alpine image ships an unprivileged `node` user (uid 1000). All build
# steps above ran as root (npm install, COPY); the runtime only READS world-readable /app and
# binds PORT 3000 (>1024, no privilege needed), so the server runs fine as `node`. Defense in
# depth — a code-exec bug in Nitro or a dependency no longer lands with root in the container.
USER node
EXPOSE 3000
CMD ["node", ".output/server/index.mjs"]

# nginx-unprivileged runs as the non-root `nginx` user and listens on :8080.
# MUST stay the LAST stage: it is the default `docker build` target, so the GHCR
# deploy (.github/workflows/ci.yml, no explicit --target) publishes the LANDING
# image, not the backend. CI also pins `target: runner` for clarity.
FROM nginx/nginx-unprivileged:1.31.11-alpine AS runner
COPY --from=builder /app/.output/public /usr/share/nginx/html
COPY THIRD-PARTY-NOTICES.md /usr/share/nginx/html/THIRD-PARTY-NOTICES.md
COPY --from=builder /app/nginx.conf /etc/nginx/conf.d/default.conf
# Shared backend-proxy directives, included by both /api/ locations (#100).
# `include snippets/proxy-backend.conf;` resolves relative to the nginx prefix (/etc/nginx).
COPY --from=builder /app/snippets/ /etc/nginx/snippets/
# Validate the FINAL config (CSP hashes already substituted in the builder stage)
# at build time, so a syntax error fails the image build / PR docker-build instead
# of surfacing only at deploy (#99). `proxy_pass $backend_upstream` + resolver defer
# DNS to request time, so `nginx -t` needs no running backend.
RUN nginx -t
EXPOSE 8080
CMD ["nginx", "-g", "daemon off;"]
