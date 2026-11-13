<script setup lang="ts">
import { ru } from '@bitrix24/b24ui-nuxt/locale'
import GitHubIcon from '@bitrix24/b24icons-vue/social/GitHubIcon'
import Bitrix24Icon from '@bitrix24/b24icons-vue/common-service/Bitrix24Icon'
import ContactDetailsIcon from '@bitrix24/b24icons-vue/outline/ContactDetailsIcon'
import ReceiptIcon from '@bitrix24/b24icons-vue/outline/ReceiptIcon'
import OpenBookIcon from '@bitrix24/b24icons-vue/main/OpenBookIcon'
import ThemeIcon from '@bitrix24/b24icons-vue/outline/ThemeIcon'
import CodeIcon from '@bitrix24/b24icons-vue/common-service/CodeIcon'
import AppsIcon from '@bitrix24/b24icons-vue/solid/AppsIcon'
import DeveloperResourcesIcon from '@bitrix24/b24icons-vue/solid/DeveloperResourcesIcon'
import LogInIcon from '@bitrix24/b24icons-vue/outline/LogInIcon'
import HomeIcon from '@bitrix24/b24icons-vue/outline/HomeIcon'
import HandshakeIcon from '@bitrix24/b24icons-vue/outline/HandshakeIcon'
import { LANDING_HERO, LANDING_MARKET_URL } from '~/utils/landing'
import { useLocalMode } from '~/composables/useLocalMode'

// Оболочка публичного лендинга: шапка + подвал + визитка. С #801 — на палитре приложения v2
// «Ледяной неон» (светлая), а не на тёмной теме offer.bx-shef.by: один визуальный язык.
// Тему форсирует только этот layout, in-portal страницы живут в своей light/dark-auto.
const cardOpen = ref(false)
// Локальный режим форка (#39): скрывает визитку ООО «БэИксШефБай» (наш брендинг).
const localMode = useLocalMode()
const { reachGoal } = useMetrikaGoal()

// Порядок: сначала аудитории сайта (Клиентам/Партнёрам — внутренние страницы,
// дают переключаться между двумя частями лендинга), затем где взять продукт
// (Маркет), затем справка (Документация/Реквизиты), служебный вход — последним.
const navItems = [
  [
    {
      label: 'Клиентам',
      icon: HomeIcon,
      to: '/'
    },
    {
      label: 'Партнёрам',
      icon: HandshakeIcon,
      to: '/partners'
    },
    {
      // ⚠ Справка — ПУБЛИЧНАЯ страница и стоит в верхней навигации намеренно: ссылку на неё дают
      // в карточке Маркета, и человек, у которого что-то не работает, должен находить её до
      // установки приложения, а не только внутри портала.
      label: 'Справка',
      icon: OpenBookIcon,
      to: '/help'
    },
    {
      label: 'В Маркете Bitrix24',
      icon: Bitrix24Icon,
      to: LANDING_MARKET_URL,
      target: '_blank'
    },
    {
      label: 'Документация',
      icon: OpenBookIcon,
      children: [
        { label: 'b24ui', icon: ThemeIcon, to: 'https://bitrix24.github.io/b24ui/', target: '_blank' },
        { label: 'b24jssdk', icon: CodeIcon, to: 'https://bitrix24.github.io/b24jssdk/', target: '_blank' },
        { label: 'b24icons', icon: AppsIcon, to: 'https://bitrix24.github.io/b24icons/', target: '_blank' },
        { label: 'REST API', icon: DeveloperResourcesIcon, to: 'https://apidocs.bitrix24.ru/', target: '_blank' }
      ]
    },
    {
      label: 'Реквизиты',
      icon: ReceiptIcon,
      to: 'https://offer.bx-shef.by/legal',
      target: '_blank'
    },
    {
      // Служебная зона операторов (вход для сотрудников → /queues и т.д.).
      label: 'Операторам',
      icon: LogInIcon,
      to: '/login'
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
        <!-- Главная кнопка лендинга (#801) — установка из Маркета; НАШ листинг, в локальном режиме скрыта (#39). -->
        <B24Button
          v-if="!localMode"
          :label="LANDING_HERO.installCta"
          :to="LANDING_MARKET_URL"
          target="_blank"
          rel="noopener noreferrer"
          color="air-primary"
          size="sm"
          class="hidden sm:inline-flex"
          @click="reachGoal('market_header_click')"
        />
        <!-- Визитка ООО «БэИксШефБай» — НАШ брендинг; в локальном режиме форка кнопка скрыта (#39). -->
        <B24Button
          v-if="!localMode"
          aria-label="Визитка"
          color="air-tertiary-no-accent"
          :icon="ContactDetailsIcon"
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

    <B24Separator :icon="Bitrix24Icon" />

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
          :icon="GitHubIcon"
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
