<script setup lang="ts">
import { shortSha, commitUrl } from '~/utils/build'

// Уведомления о сторонних open-source компонентах (Apache-2.0 ECharts NOTICE,
// OFL-шрифты, BSD zrender и пр.) — обязательная атрибуция. Файл отдаётся САМИМ
// сайтом (public/ → бандл), чтобы уведомление ехало вместе с артефактом (Apache §4 /
// OFL требуют, чтобы лицензия сопровождала код и шрифты), а не только ссылкой на GitHub.
const licensesUrl = '/THIRD_PARTY_NOTICES.txt'

// Реквизиты компании. Ссылки на реквизиты/политику ведут на основной сайт
// offer.bx-shef.by (у этого лендинга нет своих /legal, /privacy).
const { public: { commitSha, repoUrl } } = useRuntimeConfig()

const legal = {
  short: 'ООО «БэИксШефБай»',
  unp: 'УНП 194058497',
  email: 'offer@bx-shef.by',
  city: 'Минск, Беларусь'
}

interface ToolLink {
  id: string
  label: string
  href: string
}

// Бесплатные мини-инструменты — крючок/доверие, держим вне зоны конверсии.
const tools: ToolLink[] = [
  { id: 'currency', label: 'Конвертер валют', href: 'https://currency-converter.bx-shef.by/' },
  { id: 'bbcode', label: 'BBCode ↔ Markdown', href: 'https://bx-shef.github.io/app-convert-bbocode-md/' }
]

const sha = computed(() => shortSha(commitSha as string))
const shaHref = computed(() => commitUrl(commitSha as string, repoUrl as string))
</script>

<template>
  <div class="grid gap-6 py-8 sm:grid-cols-3 text-sm text-(--tai-text-3)">
    <div class="flex flex-col items-start gap-2">
      <strong>Разработчик</strong>
      <!-- `data-testid` — якорь для маски визуальных регресс-тестов (#3): год берётся из системных
           часов, то есть 1 января все снимки лендинга покраснели бы по календарной причине. -->
      <span data-testid="footer-year">© {{ new Date().getFullYear() }} {{ legal.short }}</span>
      <span class="font-mono">{{ legal.unp }}</span>
      <span>{{ legal.city }}</span>
    </div>
    <div class="flex flex-col items-start gap-2">
      <strong>Контакты и документы</strong>
      <a href="https://license.bx-shef.by/eula/shef.bankimport">Лицензионное соглашение</a>
      <a href="https://license.bx-shef.by/offer/shef.bankimport">Публичная оферта</a>
      <a
        :href="`mailto:${legal.email}`"
        class="hover:text-(--tai-text) hover:underline"
      >{{ legal.email }}</a>
      <a
        href="https://offer.bx-shef.by/legal"
        target="_blank"
        rel="noopener noreferrer"
        class="hover:text-(--tai-text) hover:underline"
      >Реквизиты</a>
      <a
        href="https://offer.bx-shef.by/privacy"
        target="_blank"
        rel="noopener noreferrer"
        class="hover:text-(--tai-text) hover:underline"
      >Политика конфиденциальности</a>
      <button
        type="button"
        data-cookie-settings
        class="hover:text-(--tai-text) hover:underline"
      >
        Настройки cookie
      </button>
      <a
        :href="licensesUrl"
        target="_blank"
        rel="noopener noreferrer"
        class="hover:text-(--tai-text) hover:underline"
      >Открытый код</a>
      <a
        :href="shaHref"
        target="_blank"
        rel="noopener noreferrer"
        class="font-mono text-(--tai-text-3) hover:text-(--tai-text) hover:underline"
      >сборка {{ sha || 'dev' }}</a>
    </div>
    <div class="flex flex-col items-start gap-2 pt-1">
      <span class="font-bold">Бесплатные инструменты</span>
      <a
        v-for="t in tools"
        :key="t.id"
        :href="t.href"
        target="_blank"
        rel="noopener noreferrer"
        class="font-mono hover:text-(--tai-text) hover:underline"
      >{{ t.label }}</a>
    </div>
  </div>
</template>
