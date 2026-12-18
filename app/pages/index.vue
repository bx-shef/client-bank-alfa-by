<script setup lang="ts">
import {
  LANDING_TITLE,
  LANDING_META_DESCRIPTION,
  LANDING_HERO,
  LANDING_FLOW,
  LANDING_PAIN_RESULT,
  LANDING_STEPS,
  LANDING_FEATURES,
  LANDING_SECURITY,
  LANDING_CASE,
  LANDING_PRICING,
  LANDING_INTEGRATORS,
  LANDING_DEMO,
  LANDING_BANK_CONNECT,
  LANDING_FORMATS,
  LANDING_MARKET_URL
} from '~/utils/landing'
import { B24_BOOKING_URL } from '~/utils/booking'
import { useLocalMode } from '~/composables/useLocalMode'

definePageMeta({ layout: 'landing' })

// SEO лендинга живёт ЗДЕСЬ, а не в корневом `app.vue` (#425): корень применяется и к служебным
// страницам, и они уносили в выдачу мету главной. Полный набор (canonical, og:url, og:site_name,
// og:locale, twitter) собирает общий композабл — половину набора легко забыть, что с `/partners`
// и случилось.
usePublicPageSeo({
  route: '/',
  title: LANDING_TITLE,
  description: LANDING_META_DESCRIPTION,
  softwareApplication: true
})

const { reachGoal } = useMetrikaGoal()
// Локальный режим форка (#39): листинг Маркета — НАШ; на клоне кнопки Маркета скрыты, и главной
// становится заявка.
const localMode = useLocalMode()

// Вид v2 (#801): общие классы карточек и подписей — одной строкой, чтобы секции не разъехались.
const CARD = 'rounded-2xl border border-(--tai-border) bg-(--tai-surface) p-6'
const EYEBROW = 'text-xs font-semibold uppercase tracking-[0.12em] text-(--tai-accent) mb-2'
const H2 = 'text-2xl sm:text-3xl font-bold tracking-tight text-(--tai-text)'
</script>

<template>
  <div>
    <!-- HERO (вид v2, #801): заголовок с перелив-акцентом, ОДНА главная кнопка — установка из
         Маркета; демо и заявка — второстепенные. Справа — схема пути платежа (синтетика). -->
    <section
      id="hero"
      class="hero-fade-in px-[22px] lg:px-8 pt-[56px] sm:pt-[88px] pb-[48px] sm:pb-[72px]"
    >
      <div class="max-w-[1080px] mx-auto flex flex-col lg:flex-row lg:items-center gap-10 lg:gap-12">
        <div class="flex flex-col items-start gap-5 flex-1 lg:max-w-[580px]">
          <div class="flex flex-wrap items-center gap-3">
            <span :class="EYEBROW">{{ LANDING_HERO.eyebrow }}</span>
            <PartnerBadge />
          </div>

          <h1 class="text-4xl sm:text-5xl font-bold leading-[1.08] tracking-tight text-(--tai-text)">
            {{ LANDING_HERO.titleLead }}
            <span
              class="bg-clip-text text-transparent"
              style="background-image: var(--tai-iris-text)"
            >{{ LANDING_HERO.titleAccent }}</span>
          </h1>

          <p class="text-lg max-w-[540px] text-(--tai-text-2) leading-relaxed">
            {{ LANDING_HERO.lead }}
          </p>

          <div class="flex flex-wrap items-center gap-3">
            <B24Button
              v-if="!localMode"
              :label="LANDING_HERO.installCta"
              :to="LANDING_MARKET_URL"
              target="_blank"
              rel="noopener noreferrer"
              color="air-primary"
              size="lg"
              @click="reachGoal('market_click')"
            />
            <B24Button
              v-else
              label="Оставить заявку"
              href="#brief"
              :external="true"
              :no-rel="true"
              color="air-primary"
              size="lg"
              @click="reachGoal('cta_hero')"
            />
            <B24Button
              :label="LANDING_HERO.demoCta"
              href="#demo"
              :external="true"
              :no-rel="true"
              color="air-tertiary-accent"
              size="lg"
              @click="reachGoal('demo_open')"
            />
          </div>

          <a
            v-if="!localMode"
            href="#pricing"
            class="font-medium text-(--tai-accent) hover:underline"
          >На своём сервере · {{ LANDING_PRICING.client.price }} ↓</a>
          <p class="text-sm text-(--tai-text-3)">
            {{ LANDING_HERO.otherBanks }}
          </p>
        </div>

        <ol
          class="flex-1 flex flex-col gap-2 lg:max-w-[440px] w-full"
          aria-label="Путь платежа: выписка, карточка компании, чат"
        >
          <template
            v-for="(f, i) in LANDING_FLOW"
            :key="f.title"
          >
            <li :class="[CARD, 'p-4 flex items-start gap-3 shadow-sm']">
              <span
                aria-hidden="true"
                class="size-8 shrink-0 rounded-lg bg-(--tai-accent-soft) text-(--tai-accent) flex items-center justify-center text-sm font-bold"
              >{{ i + 1 }}</span>
              <div class="flex-1 min-w-0">
                <div class="text-sm font-semibold text-(--tai-text)">
                  {{ f.title }}
                </div>
                <div class="text-xs text-(--tai-text-3)">
                  {{ f.text }}
                </div>
              </div>
              <span
                v-if="f.badge"
                class="shrink-0 rounded-md px-2 py-0.5 text-xs font-semibold bg-(--tai-success-bg) text-(--tai-success)"
              >{{ f.badge }}</span>
            </li>
            <li
              v-if="i < LANDING_FLOW.length - 1"
              aria-hidden="true"
              class="text-center text-(--tai-text-3) text-xs leading-none"
            >
              ↓
            </li>
          </template>
        </ol>
      </div>

      <!-- Банки и форматы — текстом, без логотипов (решение владельца, #802). -->
      <div class="max-w-[1080px] mx-auto mt-10 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-(--tai-text-3)">
        <span class="font-semibold text-(--tai-text-2)">Банки и форматы:</span>
        <span
          v-for="f in LANDING_FORMATS"
          :key="f"
        >{{ f }}</span>
      </div>
    </section>

    <!-- БЫЛО → СТАЛО (на месте цифр макета: «0 мин» и др. помечены «сверить» и не публикуются). -->
    <section class="px-[22px] lg:px-8 py-[40px] sm:py-[56px]">
      <div class="max-w-[1080px] mx-auto grid gap-4 md:grid-cols-2">
        <div :class="CARD">
          <div :class="EYEBROW">
            Было
          </div>
          <p class="text-base text-(--tai-text-2) leading-relaxed">
            {{ LANDING_PAIN_RESULT.before }}
          </p>
        </div>
        <div
          :class="CARD"
        >
          <div class="text-xs font-semibold uppercase tracking-[0.12em] text-(--tai-success) mb-2">
            Стало
          </div>
          <p class="text-base text-(--tai-text) leading-relaxed">
            {{ LANDING_PAIN_RESULT.after }}
          </p>
        </div>
      </div>
    </section>

    <!-- КАК ЭТО РАБОТАЕТ -->
    <section class="px-[22px] lg:px-8 py-[40px] sm:py-[56px]">
      <div class="max-w-[1080px] mx-auto">
        <div :class="EYEBROW">
          Как это работает
        </div>
        <h2 :class="[H2, 'mb-8']">
          Три шага — от выписки до платежа в CRM
        </h2>
        <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div
            v-for="(s, i) in LANDING_STEPS"
            :key="s.step"
            :class="CARD"
          >
            <span
              aria-hidden="true"
              class="mb-3 size-7 rounded-full bg-(--tai-accent) text-(--tai-text-inverse) flex items-center justify-center text-sm font-bold"
            >{{ i + 1 }}</span>
            <div class="font-semibold text-(--tai-text) mb-1">
              {{ s.title }}
            </div>
            <div class="text-sm text-(--tai-text-3) leading-relaxed">
              {{ s.text }}
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- ДЕМО -->
    <section
      id="demo"
      class="px-[22px] lg:px-8 py-[40px] sm:py-[56px]"
    >
      <div class="max-w-[1080px] mx-auto">
        <div :class="EYEBROW">
          Демо
        </div>
        <h2 :class="[H2, 'mb-3']">
          {{ LANDING_DEMO.title }}
        </h2>
        <p class="text-base text-(--tai-text-2) max-w-[720px] mb-6">
          {{ LANDING_DEMO.subtitle }}
        </p>
        <!-- Онлайн-подключение к банкам — названия текстом, без логотипов (#802). -->
        <div class="grid gap-4 sm:grid-cols-2 mb-6">
          <div
            v-for="bank in LANDING_BANK_CONNECT"
            :key="bank.name"
            data-testid="bank-connect"
            :class="CARD"
          >
            <span class="inline-block rounded-full px-3 py-1 text-xs font-medium mb-3 bg-(--tai-accent-soft) text-(--tai-accent-on-soft)">{{ bank.tag }}</span>
            <h3 class="text-lg font-semibold text-(--tai-text) mb-1">
              {{ bank.name }}
            </h3>
            <p class="text-sm text-(--tai-text-3) leading-relaxed">
              {{ bank.text }}
            </p>
          </div>
        </div>

        <LandingDemo />
        <p class="mt-4 text-sm text-(--tai-text-3)">
          {{ LANDING_DEMO.note }}
        </p>

        <!-- Посыл про доработку — НАШ cross-sell, в локальном режиме скрыт (#39). -->
        <div
          v-if="!localMode"
          :class="[CARD, 'mt-6 flex flex-col sm:flex-row sm:items-center gap-4 sm:gap-6']"
        >
          <p class="text-base text-(--tai-text-2) leading-relaxed flex-1">
            {{ LANDING_DEMO.customDev }}
          </p>
          <B24Button
            :label="LANDING_DEMO.customDevCta"
            href="#brief"
            :external="true"
            :no-rel="true"
            color="air-secondary-accent"
            size="lg"
            class="shrink-0"
            @click="reachGoal('demo_custom_dev')"
          />
        </div>
      </div>
    </section>

    <!-- БЕЗОПАСНОСТЬ -->
    <section class="px-[22px] lg:px-8 py-[40px] sm:py-[56px]">
      <div class="max-w-[1080px] mx-auto">
        <div :class="EYEBROW">
          Безопасность и данные
        </div>
        <h2 :class="[H2, 'mb-8']">
          Выписка — под вашим контролем
        </h2>
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div
            v-for="item in LANDING_SECURITY"
            :key="item.title"
            :class="CARD"
          >
            <h3 class="font-semibold text-(--tai-text) mb-1">
              {{ item.title }}
            </h3>
            <p class="text-sm text-(--tai-text-3) leading-relaxed">
              {{ item.description }}
            </p>
          </div>
        </div>
      </div>
    </section>

    <!-- ПОЧЕМУ МЫ -->
    <section class="px-[22px] lg:px-8 py-[40px] sm:py-[56px]">
      <div class="max-w-[1080px] mx-auto">
        <div :class="EYEBROW">
          Почему мы
        </div>
        <h2 :class="[H2, 'mb-8']">
          Импорт приложением, внедрение — под ваши процессы
        </h2>
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div
            v-for="feature in LANDING_FEATURES"
            :key="feature.title"
            data-testid="feature-card"
            :class="CARD"
          >
            <h3 class="font-semibold text-(--tai-text) leading-tight mb-2">
              {{ feature.title }}
            </h3>
            <p class="text-sm text-(--tai-text-3) leading-relaxed">
              {{ feature.description }}
            </p>
          </div>
        </div>
      </div>
    </section>

    <!-- КЕЙС — блок оставлен под реальные данные; цифр нет намеренно (#802). -->
    <section class="px-[22px] lg:px-8 py-[40px] sm:py-[56px]">
      <div :class="[CARD, 'max-w-[1080px] mx-auto p-7 sm:p-8 flex flex-col md:flex-row md:items-center gap-6']">
        <div class="flex-1">
          <div :class="EYEBROW">
            {{ LANDING_CASE.eyebrow }}
          </div>
          <h2 :class="[H2, 'mb-3']">
            {{ LANDING_CASE.title }}
          </h2>
          <p class="text-base text-(--tai-text-2) leading-relaxed">
            {{ LANDING_CASE.text }}
          </p>
        </div>
        <div class="md:w-[340px] rounded-xl border border-(--tai-border) bg-(--tai-surface-2) p-4">
          <div class="text-sm font-semibold text-(--tai-text)">
            {{ LANDING_CASE.chatTitle }}
          </div>
          <div class="text-xs text-(--tai-text-3)">
            {{ LANDING_CASE.chatText }}
          </div>
        </div>
      </div>
    </section>

    <!-- Условия для Маркета и сервера клиента. -->
    <section
      id="pricing"
      class="px-[22px] lg:px-8 py-[40px] sm:py-[56px]"
    >
      <div class="max-w-[1080px] mx-auto">
        <div :class="EYEBROW">
          Цены
        </div>
        <h2 :class="[H2, 'mb-8']">
          {{ LANDING_PRICING.title }}
        </h2>
        <div class="grid gap-4 md:grid-cols-2">
          <!-- Карточка листинга Маркета — НАШ промо-канал, в локальном режиме скрыта (#39). -->
          <div
            v-if="!localMode"
            data-testid="pricing-app"
            :class="[CARD, 'flex flex-col items-start gap-3']"
          >
            <span class="rounded-full px-3 py-1 text-xs font-medium bg-(--tai-accent-soft) text-(--tai-accent-on-soft)">{{ LANDING_PRICING.app.tag }}</span>
            <h3 class="text-xl font-semibold text-(--tai-text)">
              {{ LANDING_PRICING.app.title }}
            </h3>
            <p class="text-sm text-(--tai-text-3)">
              {{ LANDING_PRICING.app.text }}
            </p>
            <B24Button
              :label="LANDING_HERO.installCta"
              :to="LANDING_MARKET_URL"
              target="_blank"
              rel="noopener noreferrer"
              color="air-primary"
              @click="reachGoal('market_card_click')"
            />
          </div>
          <div
            v-if="!localMode"
            data-testid="pricing-client"
            :class="[CARD, 'flex flex-col items-start gap-3 ring-1 ring-(--tai-accent)']"
          >
            <span class="rounded-full px-3 py-1 text-xs font-medium bg-(--tai-accent-soft) text-(--tai-accent-on-soft)">{{ LANDING_PRICING.client.tag }}</span>
            <h3 class="text-3xl font-bold text-(--tai-text)">
              {{ LANDING_PRICING.client.price }}
            </h3>
            <p class="text-sm text-(--tai-text-2)">
              {{ LANDING_PRICING.client.text }}
            </p>
            <B24Button
              label="Запросить лицензию"
              href="#brief"
              :external="true"
              :no-rel="true"
              color="air-primary"
              @click="reachGoal('pricing_brief_click')"
            />
          </div>
          <div :class="[CARD, 'flex flex-col items-start gap-3', 'md:col-span-2']">
            <span class="rounded-full px-3 py-1 text-xs font-medium bg-(--tai-surface-2) text-(--tai-text-2)">{{ LANDING_PRICING.service.tag }}</span>
            <h3 class="text-xl font-semibold text-(--tai-text)">
              {{ LANDING_PRICING.service.title }}
            </h3>
            <p class="text-sm text-(--tai-text-3)">
              {{ LANDING_PRICING.service.text }}
            </p>
            <B24Button
              :label="LANDING_PRICING.service.cta"
              href="#brief"
              :external="true"
              :no-rel="true"
              color="air-secondary-accent"
              @click="reachGoal('pricing_brief_click')"
            />
          </div>
        </div>
      </div>
    </section>

    <!-- ИНТЕГРАТОРАМ -->
    <section class="px-[22px] lg:px-8 py-[40px] sm:py-[56px]">
      <div :class="[CARD, 'max-w-[1080px] mx-auto p-7 sm:p-8']">
        <h2 :class="[H2, 'mb-3']">
          Интеграторам Bitrix24
        </h2>
        <p class="text-base text-(--tai-text-2) max-w-3xl leading-relaxed mb-5">
          {{ LANDING_INTEGRATORS }}
        </p>
        <B24Button
          label="Условия для партнёров"
          to="/partners"
          color="air-secondary-accent"
          @click="reachGoal('partners_open')"
        >
          <template #trailing>
            <B24Icon
              name="i-bx24-outline-arrow-right-l"
              class="size-5"
            />
          </template>
        </B24Button>
      </div>
    </section>

    <!-- ФОРМА ЗАЯВКИ -->
    <section
      id="brief"
      class="px-[22px] lg:px-8 py-[40px] sm:py-[64px]"
    >
      <div :class="[CARD, 'max-w-[1080px] mx-auto p-0 sm:p-0 grid gap-6 md:grid-cols-2 overflow-hidden']">
        <div class="p-7 sm:p-10 flex flex-col justify-center gap-3">
          <h2 :class="H2">
            Нужна доработка или внедрение?
          </h2>
          <p class="text-base text-(--tai-text-2)">
            Ответим в течение рабочего дня. Интеграторам —
            <NuxtLink
              to="/partners"
              class="text-(--tai-accent) underline decoration-(--tai-link-line) underline-offset-2"
            >условия партнёрства</NuxtLink>.
          </p>
          <div>
            <B24Button
              label="Назначить созвон"
              :to="B24_BOOKING_URL"
              target="_blank"
              rel="noopener noreferrer"
              color="air-tertiary-accent"
              @click="reachGoal('booking_click')"
            />
          </div>
        </div>
        <div class="p-4 sm:p-6 bg-(--tai-surface-2)">
          <BriefForm />
        </div>
      </div>
    </section>

    <MobileBriefCta />
  </div>
</template>
