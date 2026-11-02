<script setup lang="ts">
import { START_YEAR, copyrightYears } from '~/utils/landing'
import { resolveAuthor } from '~/utils/build'
import BuildSha from '~/components/BuildSha.vue'

/** `devLink` — ссылка «Нужна доработка?» на рабочем экране /app (#795): заменила промо-карточку,
 *  которая занимала место рядом со статусом. НАШ cross-sell, в локальном режиме форка скрыта (#39). */
/** `app` — подвал рабочего экрана /app по макету v2 (#805): слева «Импорт выписки · приложение для
 *  Битрикс24», справа «Справка» (слайдером портала). Ссылка на сборку остаётся — по ней маскируются
 *  визуальные тесты. */
const props = defineProps<{ devLink?: boolean, app?: boolean }>()
const localMode = useLocalMode()
const showDevLink = computed(() => props.devLink && !localMode)

// Общий подвал: автор и ссылка на коммит сборки.
const { public: { authorName, authorUrl } } = useRuntimeConfig()
// Ключи конфига пустые намеренно: умолчание живёт в resolveAuthor (#758).
const author = resolveAuthor(authorName, authorUrl)

const years = copyrightYears(START_YEAR, new Date().getFullYear())

// Без адреса — простой текст: пункт меню без `to` рендерится кнопкой, которая ничего не делает.
const items = author.url ? [{ label: author.name, to: author.url, target: '_blank' }] : []
</script>

<template>
  <B24Footer class="w-full border-t border-default">
    <template #left>
      <ProseP
        v-if="app"
        small
        accent="less"
        data-testid="footer-app-name"
      >
        Импорт выписки · приложение для Битрикс24
      </ProseP>
      <ProseP
        v-else
        small
        accent="less"
        data-testid="footer-year"
      >
        Copyright © {{ years }}
      </ProseP>
    </template>

    <template v-if="app" />
    <B24NavigationMenu
      v-else-if="items.length"
      :items="items"
      variant="link"
    />
    <ProseP
      v-else
      small
      accent="less"
      data-testid="footer-author"
    >
      {{ author.name }}
    </ProseP>

    <template #right>
      <HelpLink
        v-if="app"
        label="Справка"
        class="me-3 inline-flex min-h-11 items-center text-xs! sm:min-h-6"
        data-testid="footer-help"
      />
      <a
        v-if="showDevLink"
        href="https://offer.bx-shef.by/#brief"
        target="_blank"
        rel="noopener"
        class="me-3 inline-flex min-h-11 items-center text-xs underline decoration-dashed underline-offset-2 sm:min-h-6 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--tai-focus,#4b3cd0)"
        data-testid="footer-dev-link"
      >Нужна доработка под ваш процесс?<span class="sr-only"> (откроется в новой вкладке)</span></a>
      <BuildSha />
    </template>
  </B24Footer>
</template>
