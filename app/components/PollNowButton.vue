<script setup lang="ts">
import { nextTick, onMounted, ref } from 'vue'
import { useB24 } from '~/composables/useB24'
import { useIsAdmin } from '~/composables/useIsAdmin'
import { useManualPoll } from '~/composables/useManualPoll'

// Manual «Опросить сейчас» (#54): an admin-only button that triggers an immediate bank poll of the
// portal's connected accounts (for testing/debugging — not to wait for the cron). POST /api/poll-now
// (frame token); the backend enforces the feature flag, admin gate and per-portal cooldown. Gated on
// admin here too (no fail-open flash). Outside the portal frame it's a preview. Mirrors
// BankConnectCard's admin/preview handling.
const { inPortal, isAdmin, check: checkAdmin } = useIsAdmin()
const { poll, syncEnabled, polling, error, message, enabled, outcome, waiting } = useManualPoll()

const adminChecked = ref(false)

onMounted(async () => {
  await useB24().init().catch(() => {})
  await nextTick()
  checkAdmin()
  syncEnabled()
  adminChecked.value = true
})
</script>

<template>
  <!-- Withhold until the admin check resolves (no fail-open flash to a non-admin). -->
  <p
    v-if="!adminChecked"
    class="text-sm text-(--ui-color-base-3)"
    role="status"
    aria-live="polite"
    data-testid="poll-checking"
  >
    Проверка доступа…
  </p>

  <!-- Non-admin in the portal: nothing to show (manual poll is an admin/operator action). -->
  <template v-else-if="inPortal && !isAdmin" />

  <!-- ⚠ Кнопкой в ШАПКЕ раздела банка, а не отдельной карточкой внизу (#809, макет v2): действие
       про подключённые счета и живёт рядом с ними. Гейт админа и кулдаун прежние — их держат
       `useManualPoll` и сервер. Исход — короткой строкой под кнопкой, справа в шапке. -->
  <div
    v-else
    class="flex flex-col items-end gap-1"
    data-testid="poll-now"
  >
    <!-- ⚠ Кнопка заблокирована и на время ОЖИДАНИЯ исхода, а не только запроса: `polling` гаснет
         сразу после ответа сервера, и второе нажатие запускало бы второй цикл ожидания поверх первого. -->
    <B24Button
      :loading="polling || waiting"
      :disabled="polling || waiting"
      :aria-busy="polling || waiting"
      color="air-tertiary"
      class="min-h-11 sm:min-h-0"
      title="Немедленный опрос подключённых счетов, не дожидаясь планового. Частота ограничена — повтор через короткую паузу."
      data-testid="poll-button"
      @click="poll()"
    >
      Опросить сейчас
    </B24Button>

    <!-- Видимую пометку предпросмотра на весь раздел несёт `BankConnectCard` (держит тест
         `bankConnectCard.nuxt.test.ts`); здесь — только для скринридера, у кнопки. -->
    <span
      v-if="!enabled"
      class="sr-only"
      data-testid="poll-preview-note"
    >Опрос выполняется внутри портала Bitrix24. Здесь — предпросмотр.</span>

    <div
      role="alert"
      aria-live="assertive"
    >
      <p
        v-if="error"
        class="max-w-xs text-right text-xs text-(--ui-color-red-80) dark:text-(--ui-color-red-50)"
        data-testid="poll-error"
      >
        {{ error }}
      </p>
    </div>
    <!-- ⚠ Исход прогона обязателен: без него кнопка отвечала «опрос запущен» и замолкала, и
         отличить «банк вернул ноль» от «кнопка не работает» человек не мог. -->
    <div
      role="status"
      aria-live="polite"
      class="max-w-xs text-right text-xs text-(--ui-color-base-3)"
    >
      <p
        v-if="waiting"
        data-testid="poll-waiting"
      >
        Ждём ответа банка…
      </p>
      <p
        v-else-if="outcome"
        data-testid="poll-outcome"
      >
        {{ outcome }}
      </p>
      <p
        v-else-if="!error && message"
        data-testid="poll-message"
      >
        {{ message }}
      </p>
    </div>
    <!-- ⚠ Забора за конкретный день здесь НЕТ (#19): он в строке подключения, у действия есть адрес. -->
  </div>
</template>
