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
  LANDING_QUESTIONS,
  LANDING_PRICING,
  LANDING_DEMO,
  LANDING_BANK_CONNECT,
  LANDING_FORMATS
} from '~/utils/landing'
import { B24_BOOKING_URL } from '~/utils/booking'
import { useLocalMode } from '~/composables/useLocalMode'

definePageMeta({ layout: 'landing' })

// SEO лендинга живёт ЗДЕСЬ, а не в корневом `app.vue` (#425): корень применяется и к служебным
// страницам, и они уносили в выдачу мету главной. Полный набор (canonical, og:url, og:site_name,
// og:locale и twitter) собирает общий композабл.
usePublicPageSeo({
  route: '/',
  title: LANDING_TITLE,
  description: LANDING_META_DESCRIPTION,
  softwareApplication: true
})

const { reachGoal } = useMetrikaGoal()
const localMode = useLocalMode()
// Вид v2 (#801): общие классы карточек и подписей — одной строкой, чтобы секции не разъехались.
const CARD = 'bank-card rounded-2xl border border-(--tai-border) bg-(--tai-surface) p-6'
const EYEBROW = 'text-xs font-semibold uppercase tracking-[0.12em] text-(--tai-accent) mb-2'
const H2 = 'text-2xl sm:text-3xl font-bold tracking-tight text-(--tai-text)'
</script>

<template>
  <div class="bank">
    <!-- HERO -->
    <section
      id="hero"
      class="hero-fade-in px-[22px] lg:px-8 pt-[56px] sm:pt-[88px] pb-[48px] sm:pb-[72px]"
    >
      <div class="max-w-[1120px] mx-auto flex flex-col lg:flex-row lg:items-center gap-10 lg:gap-12">
        <div class="flex flex-col items-start gap-5 flex-1 lg:max-w-[580px]">
          <div class="flex flex-wrap items-center gap-3">
            <span :class="EYEBROW">{{ LANDING_HERO.eyebrow }}</span>
            <PartnerBadge />
          </div>

          <h1 class="text-4xl sm:text-5xl font-bold leading-[1.08] tracking-tight text-(--tai-text)">
            {{ LANDING_HERO.titleLead }}
            <span
              class="block bg-clip-text text-transparent"
              style="background-image: var(--tai-iris-text)"
            >{{ LANDING_HERO.titleAccent }}</span>
          </h1>

          <p class="text-lg max-w-[540px] text-(--tai-text-2) leading-relaxed">
            {{ LANDING_HERO.lead }}
          </p>

          <div class="flex flex-wrap items-center gap-3">
            <B24Button
              :label="localMode ? 'Оставить заявку' : 'Тест 15 дней'"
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
      <div class="max-w-[1120px] mx-auto mt-10 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-(--tai-text-3)">
        <span class="font-semibold text-(--tai-text-2)">Банки и форматы:</span>
        <span
          v-for="f in LANDING_FORMATS"
          :key="f"
        >{{ f }}</span>
      </div>
    </section>

    <!-- БЫЛО → СТАЛО (на месте цифр макета: «0 мин» и др. помечены «сверить» и не публикуются). -->
    <section class="px-[22px] lg:px-8 py-[40px] sm:py-[56px]">
      <div class="max-w-[1120px] mx-auto grid gap-4 md:grid-cols-2">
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
      <div class="max-w-[1120px] mx-auto">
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
      <div class="max-w-[1120px] mx-auto">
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
            :href="B24_BOOKING_URL"
            target="_blank"
            rel="noopener noreferrer"
            :external="true"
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
      <div class="max-w-[1120px] mx-auto">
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
      <div class="max-w-[1120px] mx-auto">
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

    <section
      v-if="!localMode"
      id="pricing"
    >
      <div
        id="price"
        class="wrap"
      >
        <h2>Цена</h2>
        <p class="lead">
          Годовая лицензия на один портал Битрикс24. Базовая цена для резидентов Беларуси без НДС.
        </p>
        <div class="plans">
          <article
            v-for="(plan, key) in LANDING_PRICING"
            :key="key"
            :data-testid="'pricing-' + key"
            class="bank-card plan"
            :class="{ annual: key === 'client' }"
          >
            <span class="tag">{{ plan.tag }}</span>
            <h3>{{ plan.title }}</h3>
            <div class="amount">
              {{ plan.price }} <small>{{ plan.period }}</small>
            </div>
            <p>{{ plan.text }}</p>
            <a
              href="#brief"
              class="cta"
              @click="reachGoal('pricing_brief_click')"
            >{{ plan.cta }}</a>
          </article>
        </div>
        <p class="mt-6">
          Стандартная установка и первичная настройка входят в тест. Дополнительные работы согласуем отдельно. Итоговая стоимость и налоги указаны в счёте. <a
            class="underline"
            href="https://license.bx-shef.by/offer/shef.bankimport"
          >Публичная оферта</a>
        </p>
      </div>
    </section>
    <section id="faq">
      <div class="wrap">
        <h2>Вопросы</h2>
        <details
          v-for="[question, answer] in LANDING_QUESTIONS"
          :key="question"
        >
          <summary>{{ question }}</summary>
          <p>{{ answer }}</p>
        </details>
      </div>
    </section>
    <section id="brief">
      <div class="wrap final">
        <div>
          <h2>{{ localMode ? 'Оставить заявку' : 'Попробуйте на своей выписке' }}</h2>
          <template v-if="!localMode">
            <p class="lead">
              Оставьте контакты. Мы уточним организацию и адрес портала, поможем оформить заявку и подключить банк.
            </p>
            <ul class="list-disc pl-5 mb-6">
              <li>15 дней бесплатного тестирования</li>
              <li>Установка на вашем сервере</li>
              <li>Альфа-Банк и Приорбанк онлайн или импорт из файла</li>
            </ul>
            <a
              class="underline"
              :href="B24_BOOKING_URL"
              target="_blank"
              rel="noopener noreferrer"
              @click="reachGoal('booking_click')"
            >Назначить созвон</a>
          </template>
        </div>
        <div class="request">
          <h3>{{ localMode ? 'Заявка' : 'Заявка на тест' }}</h3>
          <BriefForm />
        </div>
      </div>
    </section>
    <MobileBriefCta />
  </div>
</template>

<style scoped>
.bank { color: var(--tai-text); background: var(--tai-bg); line-height: 1.55; overflow-wrap: anywhere; }
.bank > section { padding: 72px 20px; scroll-margin-top: 76px; }
.bank #hero { padding-block: 64px 56px; background: var(--tai-bg-glow); }
.bank > section:nth-child(even), .bank #brief { background-color: var(--tai-surface-2); }
.wrap { max-width: 1120px; margin: auto; scroll-margin-top: 88px; }
.bank h1 { font-size: clamp(32px, 5vw, 56px); line-height: 1.06; letter-spacing: -.03em; }
.bank h2 { font-size: clamp(26px, 3.4vw, 38px); font-weight: 700; line-height: 1.12; letter-spacing: -.02em; margin-bottom: 16px; }
.bank h3 { font-size: 19px; font-weight: 700; }
.bank .bank-card { background-color: var(--tai-surface); border: 1px solid var(--tai-border); border-radius: 20px; padding: 22px; box-shadow: var(--tai-sh-1); }
.bank-card p, details p { color: var(--tai-text-2); font-size: 15px; }
.lead, .bank #hero p:first-of-type { font-size: clamp(17px, 2vw, 20px); color: var(--tai-text-2); }
.lead { margin-bottom: 30px; }
.bank #hero a, .cta { display:inline-flex; align-items:center; justify-content:center; border-radius:999px; min-height:48px; padding: 0 24px; font-weight:600; font-size:16px; }
.cta { color: var(--tai-accent-on-soft); border:1px solid var(--tai-border-strong); margin-top:auto; }
.annual .cta, .bank #hero a[href="#brief"] { background:var(--tai-iris-fill); color:white; box-shadow:var(--tai-sh-fill); border:0; }
.cta:hover { filter:brightness(.94); }
.plans, .final { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:14px; }
#price { max-width: 840px; }
.plan { display:flex; flex-direction:column; gap:14px; }
.plan p { margin-bottom:10px; }
.bank .annual { border:2px solid transparent; background:linear-gradient(white,white) padding-box,linear-gradient(105deg,#6455ff,#42baff,#74ffe2) border-box; }
.tag { background:var(--tai-accent-soft); color:var(--tai-accent-on-soft); border-radius:99px; padding:3px 10px; font-size:12px; font-weight:600; }
.amount { font-size:32px; font-weight:700; margin:8px 0; }
.amount small { font-size:14px; font-weight:500; color:var(--tai-text-3); }
#faq h2 { margin-bottom: 32px; }
#faq details { max-width: 820px; border-bottom: 1px solid var(--tai-border); }
#faq summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 24px;
  padding: 18px 10px 18px 0;
  list-style: none;
  cursor: pointer;
  font-size: 17px;
  font-weight: 600;
}
#faq summary::-webkit-details-marker { display: none; }
#faq summary::after {
  content: "";
  flex: none;
  width: 7px;
  height: 7px;
  border: solid var(--tai-accent);
  border-width: 0 1.5px 1.5px 0;
  transform: translateY(-2px) rotate(45deg);
}
#faq details[open] summary::after { transform: translateY(2px) rotate(225deg); }
@media (prefers-reduced-motion: no-preference) {
  #faq summary::after { transition: transform .2s; }
}
#faq summary:focus:not(:focus-visible) { outline: none; }
#faq summary:focus-visible { outline: 2px solid var(--tai-accent); outline-offset: 3px; }
#faq details p { margin: 0 0 18px; max-width: 75ch; }
.final { background:var(--tai-iris-fill); color:white; border-radius:28px; padding:44px; gap:32px; }
.final h2, .final a, .final .lead { color:white; }
.request { background:white; color:var(--tai-text); border-radius:20px; padding:20px; min-width:0; }
@media(max-width: 800px) {
  .bank > section, .bank #hero { padding:42px 18px; }
  .plans, .final { grid-template-columns:minmax(0,1fr); }
  .final { padding:24px 14px 14px; }
  .request { padding:14px 4px; }
  .request h3 { padding-left:14px; }
}
</style>
