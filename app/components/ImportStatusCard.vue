<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import type { ImportRunSummary } from '~/types/importStatus'
import {
  formatRelativeTime, importStateMeta, pluralRu, pollPeriodLine, statusNextStep,
  type StatusSetupFacts
} from '~/utils/importStatus'
import { useManualPoll } from '~/composables/useManualPoll'

// Карточка статуса импорта на /app (#795, вместо полосы ImportStatusBanner): три вопроса —
// «когда был последний импорт», «как часто опрашиваем банк», «что сделать». Презентационная:
// данные отдаёт страница. «Опросить сейчас» — только админу при включённом автоопросе и
// подключённом счёте (сервер гейтит это ещё раз).
const props = withDefaults(defineProps<{
  status: ImportRunSummary
  setup: StatusSetupFacts
  canOpenSettings?: boolean
  canPoll?: boolean
}>(), { canOpenSettings: true, canPoll: false })
/** `polled` — исход забора дождались: страница перечитывает статус, иначе строка «последний
 *  импорт» оставалась бы прежней рядом с сообщением об успехе. */
const emit = defineEmits<{ openSettings: [], polled: [] }>()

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
// ⚠ Точное время — ВИДИМЫМ текстом в <time>, а не подсказкой `title` на нефокусируемом элементе:
// её не видят ни клавиатура, ни сенсорный экран (#795, ревью доступности).
const absoluteTime = computed(() => props.status.lastSyncAt
  ? new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(props.status.lastSyncAt))
  : '')
const period = computed(() => pollPeriodLine(props.setup))
const step = computed(() => statusNextStep(props.status.state, props.setup))
const firstError = computed(() => props.status.state === 'error' ? props.status.errors[0] ?? '' : '')

const { poll, polling, waiting, outcome, message, error: pollError } = useManualPoll()
// Дождались исхода — просим страницу перечитать статус.
watch(outcome, (v) => {
  if (v) emit('polled')
})
</script>

<template>
  <B24Card
    class="w-full"
    data-testid="import-status-card"
  >
    <div class="flex flex-col gap-2">
      <div class="flex items-center justify-between gap-2">
        <h2 class="font-semibold">
          Импорт выписки
        </h2>
        <B24Badge
          :label="meta.label"
          :color="meta.color"
        />
      </div>
      <!-- Озвучивается только строка импорта, а не вся карточка с заголовком и бейджем. -->
      <p
        class="text-sm"
        role="status"
        aria-live="polite"
      >
        {{ lastImport }}<template v-if="absoluteTime">
          <span class="text-(--ui-color-base-3)"> (<time :datetime="status.lastSyncAt ?? ''">{{ absoluteTime }}</time>)</span>
        </template>
      </p>
      <p
        v-if="period"
        class="text-sm text-(--ui-color-base-3)"
      >
        {{ period }}
      </p>
      <p
        v-if="firstError"
        class="text-sm text-(--tai-danger,#b42318)"
        role="alert"
      >
        Ошибка: {{ firstError }}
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
        :loading="polling || waiting"
        :disabled="polling || waiting"
        :aria-busy="polling || waiting"
        class="min-h-11 sm:min-h-0"
        data-testid="status-poll-now"
        @click="poll()"
      />
    </div>
    <template v-if="canPoll">
      <p
        v-if="pollError"
        class="mt-2 text-sm text-(--tai-danger,#b42318)"
        role="alert"
        data-testid="status-poll-error"
      >
        Ошибка: {{ pollError }}
      </p>
      <div
        role="status"
        aria-live="polite"
        class="mt-2 text-sm text-(--ui-color-base-3)"
      >
        <p v-if="waiting">
          Ждём ответа банка…
        </p>
        <p
          v-else-if="outcome"
          data-testid="status-poll-outcome"
        >
          {{ outcome }}
        </p>
        <p v-else-if="!pollError && message">
          {{ message }}
        </p>
      </div>
    </template>
  </B24Card>
</template>
