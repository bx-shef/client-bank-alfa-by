<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import type { ImportRunSummary } from '~/types/importStatus'
import {
  formatRelativeTime, importStateMeta, pluralRu, pollPeriodLine, statusNextStep,
  type StatusSetupFacts
} from '~/utils/importStatus'
import { useManualPoll } from '~/composables/useManualPoll'

// Карточка статуса импорта на /app (#795, вместо полосы ImportStatusBanner): три вопроса —
// «когда был последний импорт», «как часто опрашиваем банк», «что сделать». Презентационная:
// данные отдаёт страница. Кнопка ручного опроса — только админу (сервер гейтит её тоже).
const props = withDefaults(defineProps<{
  status: ImportRunSummary
  setup: StatusSetupFacts
  canOpenSettings?: boolean
  /** Показывать ли «Опросить сейчас»: админ и есть подключённый счёт. */
  canPoll?: boolean
}>(), { canOpenSettings: true, canPoll: false })
const emit = defineEmits<{ openSettings: [] }>()

// `now` — только на клиенте: относительное время на пререндере расходилось бы с гидратацией.
const now = ref(0)
onMounted(() => {
  now.value = Date.now()
})

const meta = computed(() => importStateMeta(props.status.state))

const lastImport = computed(() => {
  const at = props.status.lastSyncAt
  if (!at) return 'Импорта ещё не было'
  const rel = now.value ? formatRelativeTime(at, now.value) : ''
  const n = props.status.operations
  const ops = n > 0 ? ` · ${n} ${pluralRu(n, ['операция', 'операции', 'операций'])}` : ''
  return `Последний импорт — ${rel}${ops}`
})
const absoluteTime = computed(() => props.status.lastSyncAt
  ? new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(props.status.lastSyncAt))
  : '')
const period = computed(() => pollPeriodLine(props.setup))
const step = computed(() => statusNextStep(props.status.state, props.setup))
const firstError = computed(() => props.status.state === 'error' ? props.status.errors[0] ?? '' : '')

const { poll, polling, message, error: pollError } = useManualPoll()
</script>

<template>
  <B24Card
    class="w-full"
    data-testid="import-status-card"
  >
    <div
      role="status"
      aria-live="polite"
      class="flex flex-col gap-2"
    >
      <div class="flex items-center justify-between gap-2">
        <h2 class="font-semibold">
          Импорт выписки
        </h2>
        <B24Badge
          :label="meta.label"
          :color="meta.color"
        />
      </div>
      <p class="text-sm">
        <span :title="absoluteTime">{{ lastImport }}</span>
      </p>
      <p
        v-if="period"
        class="text-sm text-(--ui-color-base-3)"
      >
        {{ period }}
      </p>
      <p
        v-if="firstError"
        class="text-sm"
      >
        {{ firstError }}
      </p>
      <p
        v-if="step"
        class="text-sm font-medium"
        data-testid="status-next-step"
      >
        {{ step }}
      </p>
    </div>
    <div
      v-if="(step && canOpenSettings) || canPoll"
      class="mt-3 flex flex-wrap gap-2"
    >
      <B24Button
        v-if="step && canOpenSettings"
        label="Открыть настройки"
        color="air-primary"
        class="min-h-11 sm:min-h-0"
        @click="emit('openSettings')"
      />
      <B24Button
        v-if="canPoll"
        label="Опросить сейчас"
        color="air-secondary-accent"
        :loading="polling"
        class="min-h-11 sm:min-h-0"
        data-testid="status-poll-now"
        @click="poll()"
      />
    </div>
    <p
      v-if="canPoll && (message || pollError)"
      class="mt-2 text-xs text-(--ui-color-base-3)"
      aria-live="polite"
    >
      {{ pollError || message }}
    </p>
  </B24Card>
</template>
