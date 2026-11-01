<script setup lang="ts">
import ArrowRightLIcon from '@bitrix24/b24icons-vue/outline/ArrowRightLIcon'
import {
  PARTNERS_TITLE,
  PARTNERS_DESCRIPTION,
  PARTNERS_META_DESCRIPTION,
  PARTNERS_MODEL,
  PARTNERS_LADDER,
  PARTNERS_SPLIT,
  PARTNERS_LIMITS,
  PARTNERS_BRIEF
} from '~/utils/partners'
import { pageTitle } from '~/utils/landing'
import { B24_BOOKING_URL } from '~/utils/booking'

definePageMeta({ layout: 'landing' })

useCardGlow()
const { reachGoal } = useMetrikaGoal()

// Свой полный SEO-набор (#425). Раньше страница задавала только title/description, а `og:title`
// и `og:image` доставались из корневого `app.vue` — при шаринге `/partners` превью показывало
// текст ГЛАВНОЙ. Теперь набор один и тот же для всех публичных страниц.
usePublicPageSeo({
  route: '/partners',
  title: pageTitle(PARTNERS_TITLE),
  description: PARTNERS_META_DESCRIPTION
})

const ladder = PARTNERS_LADDER
const model = PARTNERS_MODEL
</script>

<template>
  <div>
    <!-- HERO -->
    <section
      id="hero"
      class="hero-fade-in relative overflow-hidden px-[22px] lg:px-8 pt-[80px] sm:pt-[120px] pb-[48px] sm:pb-[64px]"
    >
      <HeroGraph
        rgb="201, 130, 255"
        :photo="false"
      />
      <div class="relative z-10 max-w-[1080px] mx-auto flex flex-col items-start gap-5">
        <div class="text-xs uppercase tracking-[0.18em] text-(--tai-text-3) font-mono">
          Партнёрам
        </div>
        <h1 class="text-4xl sm:text-6xl lg:text-7xl font-bold leading-[1.05] tracking-tight text-(--tai-text)">
          Интеграторам <span class="text-(--tai-accent)">Bitrix24</span>
        </h1>
        <p class="text-lg sm:text-xl max-w-[640px] text-(--tai-text-2) leading-relaxed">
          {{ PARTNERS_DESCRIPTION }}
        </p>

        <div class="flex flex-wrap items-center gap-3">
          <B24Button
            label="Обсудить сотрудничество"
            href="#partner-brief"
            :external="true"
            :no-rel="true"
            color="air-primary"
            size="xl"
            @click="reachGoal('partner_cta')"
          >
            <template #trailing>
              <ArrowRightLIcon class="size-5" />
            </template>
          </B24Button>
          <B24Button
            label="Назначить созвон"
            :to="B24_BOOKING_URL"
            target="_blank"
            rel="noopener noreferrer"
            color="air-secondary-no-accent"
            size="xl"
            @click="reachGoal('partner_booking')"
          />
        </div>

        <div class="mt-6 flex flex-wrap items-center gap-x-6 gap-y-2 text-(--tai-text-2)">
          <template
            v-for="(m, i) in model"
            :key="m"
          >
            <span class="font-mono text-sm tracking-tight">{{ m }}</span>
            <span
              v-if="i < model.length - 1"
              class="size-1 rounded-full bg-(--tai-border-strong)"
            />
          </template>
        </div>
      </div>
    </section>

    <!-- ЛЕСТНИЦА ПРОДАЖ -->
    <section class="px-[22px] lg:px-8 py-[56px] sm:py-[72px]">
      <div class="max-w-[1080px] mx-auto">
        <div class="max-w-[720px] mb-10 sm:mb-12">
          <h2 class="text-3xl sm:text-4xl font-bold tracking-tight text-(--tai-text) mb-4">
            Что можно продать клиенту
          </h2>
          <p class="text-lg text-(--tai-text-2)">
            Партнёр продаёт весь пакет от своего имени; платную часть выполняем мы.
          </p>
        </div>

        <div class="overflow-x-auto rounded-2xl border border-(--tai-border)">
          <table class="w-full text-left border-collapse">
            <thead>
              <tr class="text-xs uppercase tracking-[0.1em] font-mono text-(--tai-text-3)">
                <th class="p-4 font-medium">
                  Уровень
                </th>
                <th class="p-4 font-medium">
                  Что получает клиент
                </th>
                <th class="p-4 font-medium">
                  Кто делает
                </th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="row in ladder"
                :key="row.level"
                class="border-t border-(--tai-border) align-top"
              >
                <td class="p-4 font-bold text-(--tai-text) whitespace-nowrap">
                  {{ row.level }}
                </td>
                <td class="p-4 text-sm text-(--tai-text-2)">
                  {{ row.client }}
                </td>
                <td class="p-4 whitespace-nowrap">
                  <span
                    class="inline-block text-xs font-bold px-2.5 py-1 rounded-md"
                    :class="row.paid === 'market'
                      ? 'bg-(--tai-surface-2) text-(--tai-text-2)'
                      : 'bg-(--tai-accent-soft) text-(--tai-text)'"
                  >{{ row.who }}</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </section>

    <!-- РАЗДЕЛЕНИЕ РАБОТ -->
    <section class="px-[22px] lg:px-8 py-[56px] sm:py-[72px]">
      <div class="max-w-[1080px] mx-auto">
        <div class="max-w-[720px] mb-10 sm:mb-12">
          <h2 class="text-3xl sm:text-4xl font-bold tracking-tight text-(--tai-text) mb-4">
            Кто что делает
          </h2>
          <p class="text-lg text-(--tai-text-2)">
            Всё глубже базовой настройки Marketplace-версии — на нас.
          </p>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-5">
          <div
            data-glow-card
            class="rounded-2xl border border-(--tai-border) bg-(--tai-surface) p-6"
          >
            <h3 class="text-xl font-bold text-(--tai-text) mb-3">
              Партнёр — сам
            </h3>
            <ul class="flex flex-col gap-2">
              <li
                v-for="item in PARTNERS_SPLIT.partner"
                :key="item"
                class="text-sm sm:text-base text-(--tai-text-2) leading-relaxed pl-4 relative"
              >
                <span
                  aria-hidden="true"
                  class="absolute left-0 text-(--tai-text-3)"
                >·</span>{{ item }}
              </li>
            </ul>
          </div>
          <div
            data-glow-card
            class="rounded-2xl border border-(--tai-border-mine) bg-(--tai-accent-soft) p-6"
          >
            <h3 class="text-xl font-bold text-(--tai-text) mb-3">
              Мы — субподряд
            </h3>
            <ul class="flex flex-col gap-2">
              <li
                v-for="item in PARTNERS_SPLIT.us"
                :key="item"
                class="text-sm sm:text-base text-(--tai-text-2) leading-relaxed pl-4 relative"
              >
                <span
                  aria-hidden="true"
                  class="absolute left-0 text-(--tai-accent)"
                >·</span>{{ item }}
              </li>
            </ul>
          </div>
        </div>

        <!-- Границы обещаний -->
        <div class="mt-5 rounded-2xl border-l-2 border-(--tai-warning-icon) bg-(--tai-warning-bg) p-6">
          <div class="text-xs uppercase tracking-[0.14em] font-mono text-(--tai-warning) mb-2">
            Границы обещаний
          </div>
          <p class="text-base text-(--tai-text) leading-relaxed">
            {{ PARTNERS_LIMITS }}
          </p>
        </div>
      </div>
    </section>

    <!-- МИНИ-БРИФ -->
    <section class="px-[22px] lg:px-8 py-[56px] sm:py-[72px]">
      <div class="max-w-[1080px] mx-auto">
        <div class="max-w-[720px] mb-10 sm:mb-12">
          <h2 class="text-3xl sm:text-4xl font-bold tracking-tight text-(--tai-text) mb-4">
            Что нужно, чтобы передать проект
          </h2>
          <p class="text-lg text-(--tai-text-2)">
            Короткий бриф на клиента — и мы подхватываем платную часть.
          </p>
        </div>
        <div class="rounded-2xl border border-(--tai-border) bg-(--tai-surface) p-6 sm:p-8">
          <ul class="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-3">
            <li
              v-for="item in PARTNERS_BRIEF"
              :key="item"
              class="text-sm sm:text-base text-(--tai-text-2) leading-relaxed pl-4 relative"
            >
              <span
                aria-hidden="true"
                class="absolute left-0 text-(--tai-accent)"
              >·</span>{{ item }}
            </li>
          </ul>
        </div>
      </div>
    </section>

    <!-- ФОРМА -->
    <section
      id="partner-brief"
      class="px-[22px] lg:px-8 py-[56px] sm:py-[80px]"
    >
      <div class="max-w-[900px] mx-auto">
        <div class="rounded-3xl border border-(--tai-border) bg-(--tai-surface) py-8 sm:p-12">
          <h2 class="text-3xl sm:text-4xl font-bold tracking-tight text-(--tai-text) mb-3 px-8 sm:px-0">
            Обсудить сотрудничество
          </h2>
          <p class="text-lg text-(--tai-text-2) mb-8 px-8 sm:px-0">
            Оставьте заявку — расскажем про условия субподряда и ответим в течение рабочего дня.
          </p>
          <BriefForm />
        </div>
      </div>
    </section>

    <MobileBriefCta
      brief-id="partner-brief"
      label="Обсудить сотрудничество"
      goal="partner_sticky_cta"
    />
  </div>
</template>
