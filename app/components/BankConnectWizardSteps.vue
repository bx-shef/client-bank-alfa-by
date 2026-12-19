<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { BANK_LABELS } from '~/utils/bankLabels'
import { BANK_KEY_GRANT_TTL_MS, CONNECT_STATE_TTL_MS } from '~/utils/bankConnectTtl'
import { humanDuration } from '~/utils/durationText'
import type { PickedUser, useBankInvite } from '~/composables/useBankInvite'

// Шаги мастера «Добавить подключение» (#797) — БЕЗ оболочки окна. Оболочку (окно на компьютере,
// шторка снизу на телефоне) выбирает `BankConnectWizard`; шаги вынесены отдельно, чтобы их можно
// было проверить, не открывая оверлей, который телепортируется в `body`.
// ⚠ Логика подключения прежняя: выбрать банк → выбрать владельца счёта штатным диалогом портала →
// `POST /api/bank/send-link`. Самостоятельного подключения администратором здесь НЕТ и не будет
// (решение владельца 2026-09-17): шаги ведут только к отправке инструкции владельцу счёта.
// ⚠ Сброс к началу — ПЕРЕМОНТИРОВАНИЕМ: оболочка ключует компонент счётчиком открытий, поэтому
// каждое открытие начинается с чистого состояния без ручного «reset» через ref.
type ConnectableProvider = 'alfa-by' | 'prior-by'

const props = withDefaults(defineProps<{
  /** Есть фрейм-токен. Нет — предпросмотр: шаги видны, отправка недоступна. */
  enabled: boolean
  invite: ReturnType<typeof useBankInvite>
  /** Банк, выбранный заранее — «Переподключить» в строке подключения. */
  initialProvider?: ConnectableProvider
}>(), { initialProvider: 'alfa-by' })
const emit = defineEmits<{
  (e: 'open-chat', userId: string): void
  (e: 'sent', payload: { user: PickedUser, provider: ConnectableProvider }): void
  (e: 'close'): void
}>()

const PROVIDERS = [
  { value: 'alfa-by' as const, label: BANK_LABELS['alfa-by'] },
  { value: 'prior-by' as const, label: BANK_LABELS['prior-by'] }
]

const STEPS = ['Банк', 'Владелец счёта', 'Готово'] as const
const step = ref(0)
const provider = ref<ConnectableProvider>(props.initialProvider)
const user = ref<PickedUser | null>(null)
/** Ошибку композабла показываем только после действия В ЭТОМ открытии мастера — иначе отказ
 *  прошлой попытки встречал бы человека на чистом шаге. */
const acted = ref(false)
/** Диалог портала открыт — второй клик не открывает второй. */
const picking = ref(false)

const bankLabel = computed(() => BANK_LABELS[provider.value])
const bankHint = computed(() => provider.value === 'alfa-by'
  ? 'Ключ API выпускает владелец счёта в Альфа Бизнес Онлайн и вводит на своём экране. Администратор ключ не видит.'
  : 'Доступ подтверждает владелец счёта на странице входа Приорбанка по ссылке из инструкции.')
/** Краткое содержание, а не дословный текст: текст собирает сервер, копия здесь разошлась бы с
 *  ним молча. Сроки — из тех же констант, что проверяет сервер. ⚠ Не обещаем снимков кабинета (они
 *  уходят не всегда) и не называем отправителя: при отказе бота сообщение уходит от имени
 *  администратора. */
const preview = computed(() => {
  const who = user.value?.name || 'Сотрудник'
  return provider.value === 'alfa-by'
    ? `${who} получит в чат пошаговую инструкцию и ссылку на экран ввода ключа. Ссылка действует ${humanDuration(BANK_KEY_GRANT_TTL_MS)}.`
    : `${who} получит в чат инструкцию и ссылку на страницу входа Приорбанка. Ссылка действует около ${humanDuration(CONNECT_STATE_TTL_MS)} с момента отправки.`
})

async function pick() {
  if (picking.value) return
  picking.value = true
  acted.value = true
  try {
    const u = await props.invite.pickUser()
    if (u) user.value = u
  } finally {
    picking.value = false
  }
}

async function send() {
  if (!user.value?.name.trim()) return
  acted.value = true
  if (await props.invite.send(provider.value, user.value)) {
    emit('sent', { user: user.value, provider: provider.value })
    step.value = 2
  }
}

// Фокус — на заголовок нового шага: иначе после «Дальше» он остаётся на исчезнувшей кнопке.
const heading = ref<HTMLElement | null>(null)
async function focusHeading() {
  await nextTick()
  heading.value?.focus()
}
watch(step, focusHeading)
// Начальный фокус — тоже на заголовок: окно и шторка открываются с фокусом внутри (их ловушка
// фокуса держит его там), а не на кнопке закрытия.
onMounted(focusHeading)
const stepTitle = computed(() => step.value === 0
  ? 'Выберите банк'
  : step.value === 1 ? 'Кому отправить инструкцию' : 'Инструкция отправлена')
</script>

<template>
  <div
    class="space-y-4"
    data-testid="wizard"
  >
    <ol
      class="flex flex-wrap items-center gap-2 text-sm"
      aria-label="Шаги подключения"
      data-testid="wizard-steps"
    >
      <li
        v-for="(label, i) in STEPS"
        :key="label"
        class="flex items-center gap-2"
        :aria-current="i === step ? 'step' : undefined"
      >
        <span
          class="flex size-6 items-center justify-center rounded-full text-xs font-semibold"
          :class="i === step
            ? 'bg-(--ui-color-design-filled-bg) text-(--ui-color-design-filled-content)'
            : i < step ? 'bg-(--ui-color-design-tinted-na-bg) text-(--ui-color-base-1)' : 'border border-(--ui-color-base-4) text-(--ui-color-base-3)'"
          aria-hidden="true"
        >{{ i < step ? '✓' : i + 1 }}</span>
        <span :class="i === step ? 'font-semibold' : 'text-(--ui-color-base-3)'">{{ label }}<span
          v-if="i < step"
          class="sr-only"
        > (выполнено)</span></span>
      </li>
    </ol>

    <!-- Заголовок шага получает фокус при смене шага; живая область объявляет шаг. -->
    <h3
      ref="heading"
      tabindex="-1"
      class="font-semibold outline-none"
      data-testid="wizard-heading"
    >
      {{ stepTitle }}{{ step === 2 && user?.name ? `: ${user.name}` : '' }}
    </h3>
    <p
      class="sr-only"
      role="status"
      aria-live="polite"
      data-testid="wizard-live"
    >
      Шаг {{ step + 1 }} из {{ STEPS.length }}: {{ step === 2 ? `инструкция отправлена${user?.name ? ` — ${user.name}` : ''}` : stepTitle }}
    </p>

    <!-- Шаг 1: банк. Пикер выбирает, ЧЬЮ инструкцию отправить — у банков она разная. -->
    <template v-if="step === 0">
      <B24RadioGroup
        v-model="provider"
        legend="Банк"
        color="air-primary"
        :items="PROVIDERS"
        data-testid="provider-picker"
      />
      <p class="text-sm text-(--ui-color-base-3)">
        {{ bankHint }}
      </p>
      <div class="flex justify-end">
        <B24Button
          label="Дальше"
          color="air-primary"
          class="min-h-11 sm:min-h-0"
          data-testid="wizard-next"
          @click="step = 1"
        />
      </div>
    </template>

    <!-- Шаг 2: владелец счёта — штатный диалог портала + краткое содержание сообщения. -->
    <template v-else-if="step === 1">
      <p class="text-sm text-(--ui-color-base-3)">
        {{ bankLabel }}. {{ bankHint }}
      </p>
      <div class="flex flex-wrap items-center gap-2">
        <span
          v-if="user"
          class="text-sm"
          data-testid="wizard-user"
        >{{ user.name.trim() || 'Имя недоступно. Выберите сотрудника заново' }}</span>
        <B24Button
          :label="user ? 'Выбрать другого' : 'Выбрать сотрудника'"
          color="air-secondary-no-accent"
          class="min-h-11 sm:min-h-0"
          :loading="picking"
          :disabled="!enabled || picking"
          data-testid="wizard-pick"
          @click="pick"
        />
      </div>
      <div
        class="rounded-lg border border-(--ui-color-design-tinted-na-stroke) p-3 text-sm"
        data-testid="wizard-preview"
      >
        <p class="mb-1 text-xs text-(--ui-color-base-3)">
          Кратко о сообщении в чат
        </p>
        {{ preview }}
      </div>
      <p
        v-if="!enabled"
        class="text-xs text-(--ui-color-base-3)"
      >
        Отправка выполняется внутри портала Bitrix24. Здесь — предпросмотр.
      </p>
      <B24Alert
        v-if="acted && invite.error.value"
        color="air-primary-alert"
        :description="invite.error.value"
        data-testid="hand-over-error"
      />
      <div class="flex justify-between gap-2">
        <B24Button
          label="Назад"
          color="air-tertiary-no-accent"
          class="min-h-11 sm:min-h-0"
          data-testid="wizard-back"
          @click="step = 0"
        />
        <B24Button
          label="Отправить инструкцию"
          color="air-primary"
          class="min-h-11 sm:min-h-0"
          :loading="invite.sending.value"
          :disabled="!enabled || !user?.name.trim() || invite.sending.value"
          data-testid="wizard-send"
          @click="send"
        />
      </div>
    </template>

    <!-- Шаг 3: готово. ⚠ Не обещаем «появится само»: после подключения администратору ещё нужно
         выбрать счёт в списке. -->
    <template v-else>
      <div
        class="space-y-2 text-sm"
        data-testid="hand-over-sent"
      >
        <p>
          Инструкция ушла в чат. Когда владелец счёта закончит, подключение появится в списке —
          останется выбрать в нём счёт.
        </p>
        <!-- ⚠ Честная граница (CLAUDE.md, «Открыть чат»): откроется ВАША переписка с получателем,
             а сообщение бота лежит в переписке бота с ним. -->
        <p class="text-xs text-(--ui-color-base-3)">
          «Открыть чат» откроет вашу переписку с получателем. Если инструкцию доставил бот
          приложения, само сообщение лежит в переписке получателя с ботом, а не в вашей.
        </p>
      </div>
      <div class="flex justify-between gap-2">
        <B24Button
          label="Открыть чат"
          color="air-secondary-no-accent"
          class="min-h-11 sm:min-h-0"
          data-testid="wizard-open-chat"
          @click="user && emit('open-chat', user.id)"
        />
        <B24Button
          label="Готово"
          color="air-primary"
          class="min-h-11 sm:min-h-0"
          data-testid="wizard-done"
          @click="emit('close')"
        />
      </div>
    </template>
  </div>
</template>
