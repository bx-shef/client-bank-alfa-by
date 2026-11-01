<script setup lang="ts">
import { START_YEAR, copyrightYears } from '~/utils/landing'
import { resolveAuthor } from '~/utils/build'
import BuildSha from '~/components/BuildSha.vue'

/** `devLink` — ссылка «Нужна доработка?» на рабочем экране /app (#795): заменила промо-карточку,
 *  которая занимала место рядом со статусом. НАШ cross-sell, в локальном режиме форка скрыта (#39). */
const props = defineProps<{ devLink?: boolean }>()
const localMode = useLocalMode()
const showDevLink = computed(() => props.devLink && !localMode)

// Shared footer: author + a link to the exact build commit.
const { public: { authorName, authorUrl } } = useRuntimeConfig()
// The config keys are empty on purpose; the default lives in resolveAuthor (#758).
const author = resolveAuthor(authorName, authorUrl)

const years = copyrightYears(START_YEAR, new Date().getFullYear())

// No URL ⇒ plain text: a menu item without `to` renders as a <button> that does nothing.
const items = author.url ? [{ label: author.name, to: author.url, target: '_blank' }] : []
</script>

<template>
  <B24Footer class="w-full border-t border-default">
    <template #left>
      <ProseP
        small
        accent="less"
        data-testid="footer-year"
      >
        Copyright © {{ years }}
      </ProseP>
    </template>

    <B24NavigationMenu
      v-if="items.length"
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
      <a
        v-if="showDevLink"
        href="https://offer.bx-shef.by/#brief"
        target="_blank"
        rel="noopener"
        class="text-xs underline decoration-dashed underline-offset-2 me-3"
        data-testid="footer-dev-link"
      >Нужна доработка?</a>
      <BuildSha />
    </template>
  </B24Footer>
</template>
