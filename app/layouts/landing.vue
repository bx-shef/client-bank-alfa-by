<script setup lang="ts">
import { ru } from '@bxshefby/b24ui-nuxt/locale'
import { useLocalMode } from '~/composables/useLocalMode'

// Оболочка публичного лендинга: шапка + подвал + визитка. С #801 — на палитре приложения v2
// «Ледяной неон» (светлая), а не на тёмной теме offer.bx-shef.by: один визуальный язык.
// Тему форсирует только этот layout, in-portal страницы живут в своей light/dark-auto.
const cardOpen = ref(false)
// Локальный режим форка (#39): скрывает визитку ООО «БэИксШефБай» (наш брендинг).
const localMode = useLocalMode()

const navItems = [
  [
    {
      label: 'Главная',
      icon: 'i-bx24-outline-home',
      to: '/'
    },
    { label: 'Демо', active: false, to: '/#demo' },
    ...(!localMode ? [{ label: 'Цены', icon: 'i-bx24-outline-receipt', active: false, to: '/#price' }] : []),
    { label: 'Вопросы', active: false, to: '/#faq' },
    {
      label: 'Документация',
      icon: 'i-bx24-main-open-book',
      children: [
        { label: 'b24ui', icon: 'i-bx24-outline-theme', to: 'https://b24-ui.bx-shef.by/', target: '_blank' },
        { label: 'b24jssdk', icon: 'i-bx24-common-service-code', to: 'https://b24-js-sdk.bx-shef.by/', target: '_blank' },
        { label: 'b24icons', icon: 'i-bx24-solid-apps', to: 'https://b24-icons.bx-shef.by/', target: '_blank' },
        { label: 'REST API', icon: 'i-bx24-solid-developer-resources', to: 'https://apidocs.bitrix24.ru/', target: '_blank' },
        ...(!localMode ? [{ label: 'Реквизиты', icon: 'i-bx24-outline-receipt', to: 'https://offer.bx-shef.by/legal', target: '_blank' }] : [])
      ]
    }
  ]
]

// Светлая тема v2 только для документа лендинга: флаг `data-force-light` уважает theme-init в
// app.vue, палитра — класс `iris-shell` на <body> (как в AppShell: оверлеи b24ui телепортируются в
// body, мимо контейнера).
useHead({
  htmlAttrs: {
    'class': 'light',
    'data-force-light': 'true'
  },
  bodyAttrs: { class: 'iris-shell' },
  meta: [
    { name: 'theme-color', content: '#FBFAFD' }
  ]
})
</script>

<template>
  <B24App
    :locale="ru"
    class="landing-shell"
  >
    <B24Header>
      <template #left>
        <NuxtLink
          to="/"
          class="flex items-center gap-3"
        >
          <AppLogo class="w-auto h-[40px] shrink-0" />
        </NuxtLink>
      </template>

      <B24NavigationMenu :items="navItems" />

      <template #right>
        <a
          v-if="!localMode"
          class="trial-link"
          href="#brief"
        >Тест 15 дней</a>
        <!-- Визитка ООО «БэИксШефБай» — НАШ брендинг; в локальном режиме форка кнопка скрыта (#39). -->
        <B24Button
          v-if="!localMode"
          aria-label="Визитка"
          color="air-tertiary-no-accent"
          icon="i-bx24-outline-contact-details"
          size="sm"
          @click="() => { cardOpen = true }"
        />
      </template>
      <template #body>
        <B24NavigationMenu
          :items="navItems"
          orientation="vertical"
        />
      </template>
    </B24Header>

    <B24Main>
      <slot />
    </B24Main>

    <B24Separator icon="i-bx24-common-service-bitrix24" />

    <B24Footer>
      <template #left>
        <SiteFooter />
      </template>
      <template #right>
        <B24Button
          to="https://github.com/IgorShevchik"
          target="_blank"
          rel="noopener noreferrer"
          aria-label="GitHub"
          color="air-tertiary-no-accent"
          icon="i-bx24-social-github"
          size="sm"
        />
      </template>
    </B24Footer>

    <ClientOnly>
      <BusinessCardModal
        v-if="!localMode"
        :open="cardOpen"
        @close="cardOpen = false"
      />
    </ClientOnly>
  </B24App>
</template>

<style scoped>
.trial-link { background:var(--tai-iris-fill); color:white; border-radius:999px; padding:9px 16px; font-size:14px; font-weight:600; white-space:nowrap; }
@media(max-width: 640px) { .trial-link { display:none; } }
</style>
