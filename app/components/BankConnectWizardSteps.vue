<script setup lang="ts">
import { computed, ref } from 'vue'
import { BANK_LABELS } from '~/utils/bankLabels'
import type { PickedUser, useBankInvite } from '~/composables/useBankInvite'

// Шаги мастера «Добавить подключение» (#797) — БЕЗ оболочки окна. Оболочку (окно на компьютере,
// шторка снизу на телефоне) выбирает `BankConnectWizard`; шаги вынесены отдельно, чтобы их можно
// было проверить, не открывая оверлей, который телепортируется в `body`.
// ⚠ Логика подключения прежняя: выбрать банк → выбрать владельца счёта штатным диалогом портала →
// `POST /api/bank/send-link`. Самостоятельного подключения администратором здесь НЕТ и не будет
// (решение владельца 2026-09-17): шаги ведут только к отправке инструкции владельцу счёта.
const props = defineProps<{
  /** Есть фрейм-токен. Нет — предпросмотр: шаги видны, отправка недоступна. */
  enabled: boolean
  invite: ReturnType<typeof useBankInvite>
}>()
const emit = defineEmits<{
  (e: 'open-chat', userId: string): void
  (e: 'close'): void
}>()

const PROVIDERS = [
  { value: 'alfa-by' as const, label: BANK_LABELS['alfa-by'] },
  { value: 'prior-by' as const, label: BANK_LABELS['prior-by'] }
]
type ConnectableProvider = (typeof PROVIDERS)[number]['value']

const STEPS = ['Банк', 'Владелец счёта', 'Готово'] as const
const step = ref(0)
const provider = ref<ConnectableProvider>('alfa-by')
const user = ref<PickedUser | null>(null)
/** Ошибку композабла показываем только после действия В ЭТОМ открытии мастера — иначе отказ
 *  прошлой попытки встречал бы человека на чистом шаге. */
const acted = ref(false)

const bankLabel = computed(() => BANK_LABELS[provider.value])
/** Чем занят владелец счёта у выбранного банка — коротко, подробности придут в самой инструкции. */
const bankHint = computed(() => provider.value === 'alfa-by'
  ? 'Ключ API выпускает владелец счёта в Альфа Бизнес Онлайн и вводит на своём экране. Администратор ключ не видит.'
  : 'Доступ подтверждает владелец счёта на странице входа Приорбанка по ссылке из инструкции.')
/** Предпросмотр — СУТЬ сообщения, а не дословный текст: его собирает сервер, и копия здесь
 *  разошлась бы с ним молча. Поэтому подпись прямо называет это кратким содержанием. */
const preview = computed(() => provider.value === 'alfa-by'
  ? `${user.value?.name || 'Сотрудник'} получит пошаговую инструкцию со снимками кабинета Альфа Бизнес Онлайн и ссылку на экран ввода ключа. Ссылка действует сутки.`
  : `${user.value?.name || 'Сотрудник'} получит инструкцию и ссылку на страницу входа Приорбанка. Ссылка действует около 15 минут с момента отправки.`)

async function pick() {
  acted.value = true
  const u = await props.invite.pickUser()
  if (u) user.value = u
}

async function send() {
  if (!user.value) return
  acted.value = true
  if (await props.invite.send(provider.value, user.value)) step.value = 2
}

/** Сбросить мастер к началу — зовёт оболочка при каждом открытии. */
function reset() {
  step.value = 0
  user.value = null
  acted.value = false
}
defineExpose({ reset })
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
        > (выполнено)</span><span
          v-else-if="i === step"
          class="sr-only"
        > (текущий шаг)</span></span>
      </li>
    </ol>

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
        <span class="text-sm font-medium">Кому отправить инструкцию:</span>
        <span
          v-if="user"
          class="text-sm"
          data-testid="wizard-user"
        >{{ user.name || `сотрудник #${user.id}` }}</span>
        <B24Button
          :label="user ? 'Выбрать другого' : 'Выбрать сотрудника'"
          color="air-secondary-no-accent"
          class="min-h-11 sm:min-h-0"
          :disabled="!enabled"
          data-testid="wizard-pick"
          @click="pick"
        />
      </div>
      <div
        class="rounded-lg bg-(--ui-color-design-tinted-na-bg) p-3 text-sm"
        data-testid="wizard-preview"
      >
        <p class="mb-1 text-xs text-(--ui-color-base-3)">
          Кратко о сообщении в чат от «Импорт выписки»
        </p>
        {{ preview }}
      </div>
      <B24Alert
        v-if="!enabled"
        color="air-primary"
        description="Отправка выполняется внутри портала Bitrix24. Здесь — предпросмотр."
      />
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
          :disabled="!enabled || !user || invite.sending.value"
          data-testid="wizard-send"
          @click="send"
        />
      </div>
    </template>

    <!-- Шаг 3: готово. «Открыть чат» — с ЭТИМ адресатом, а не список чатов. -->
    <template v-else>
      <div
        class="text-center"
        data-testid="hand-over-sent"
      >
        <p class="font-semibold">
          Инструкция отправлена{{ user?.name ? `: ${user.name}` : '' }}
        </p>
        <p class="mt-1 text-sm text-(--ui-color-base-3)">
          Когда владелец счёта закончит, подключение появится в списке само. Окно можно закрыть.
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
