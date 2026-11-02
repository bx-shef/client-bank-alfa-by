<script setup lang="ts">
// Manual statement upload (P4, slice 1): drop one or more statement files, parse
// them IN THE BROWSER (deterministic — no backend/AI), and preview the operations.
// Reuses the tested parser (importUpload → manualImport) and the OperationList
// component. Writing the parsed batch to CRM is a later slice (file-parse queue).
import { computed, onMounted, ref } from 'vue'
import UploadFileIcon from '@bitrix24/b24icons-vue/outline/UploadFileIcon'
import {
  ACCEPTED_EXTENSIONS,
  MAX_UPLOAD_FILES,
  UPLOAD_FORMATS_LINE,
  decodeUploadText,
  dedupItems,
  deferToEventLoop,
  processUploadBatch,
  type UploadItemResult
} from '~/utils/importUpload'
import { loadPdfInBrowser } from '~/utils/pdfjsClient'
import { isDirectionEnabled, splitByDirection } from '~/utils/statement'
import { MAX_FILE_EMBED } from '~/utils/feedback'
import { useImport, type ImportOutcome } from '~/composables/useImport'
import { useImportBatches } from '~/composables/useImportBatches'
import { useLocalMode } from '~/composables/useLocalMode'
import { useChatSettings } from '~/composables/useChatSettings'
import { pluralRu } from '~/utils/importStatus'
import { batchStateLabel, summaryMessage, totalsOf } from '~/utils/importBatchView'
import { computeImportStats } from '~/utils/importStats'

// Локальный режим форка (#39): скрывает попап «оцените приложение» (наш листинг Маркета).
const localMode = useLocalMode()

const results = ref<UploadItemResult[]>([])
// Raw files kept aligned 1:1 with `results` (same truncated batch order) so we can
// POST the ORIGINAL bytes — the server is the single parse authority (re-parses).
const batchFiles = ref<File[]>([])
const truncated = ref(0)
const dragOver = ref(false)
const busy = ref(false)
const submitting = ref(false)
const submitResult = ref<ImportOutcome | null>(null)
const fileInput = ref<HTMLInputElement | null>(null)
// Flips true after a successful «Записать в CRM» — the moment the user has clearly benefited, so the
// «оцените приложение» modal (AppRatingModal) can ask. The show decision is server-throttled; this
// only nudges the check. Inert outside a portal.
const ratingTrigger = ref(false)
// Decoded text + name of the first successfully-parsed file — offered (opt-in) to the feedback
// widget so an employee can attach the statement to a 👎 issue for reproduction (#198). Recomputed
// on each batch; empty when nothing parsed. Decode matches the parser (кодировка определяется).
const feedbackFileName = ref('')
const feedbackFileText = ref('')
// Monotonic token so a superseded batch's async decode can't clobber a newer batch's state.
let procSeq = 0

// Combined, de-duped operations across all successfully parsed files.
const parsedItems = computed(() => dedupItems(results.value.flatMap(r => r.items)))

// ⚠ Предпросмотр показывает ровно то, что ПОПАДЁТ В CRM (#44). Снятая галка «Приходы»/«Расходы» —
// гейт загрузки, а не фильтр оповещения: такая операция не создаст ни дела, ни элемента
// смарт-процесса. Показывать её в предпросмотре значило бы обещать запись, которой не будет.
// ⚠ Настройки читаются из того же синглтона, что и форма настроек; вне портала он инертен и
// отдаёт дефолты (оба направления), поэтому предпросмотр там показывает всё.
const chatSettings = useChatSettings()
const skippedByDirection = computed(() =>
  parsedItems.value.filter(i => !isDirectionEnabled(i, chatSettings.settings.chat.rules)))
const allItems = computed(() =>
  parsedItems.value.filter(i => isDirectionEnabled(i, chatSettings.settings.chat.rules)))
/** Какие направления выключены — называем словами, а не «часть операций». */
const skippedDirectionLabel = computed(() => {
  const dirs = new Set(skippedByDirection.value.map(i => i.direction))
  const names = [...(dirs.has('credit') ? ['приходы'] : []), ...(dirs.has('debit') ? ['расходы'] : [])]
  return names.join(' и ')
})
const okCount = computed(() => results.value.filter(r => r.ok).length)
// Строки, которые разобрались, но платежами не являются или не прочитались (#700): по ним экран
// обязан объясниться — иначе «разобрано: 0» остаётся единственным, что человек видит.
const nonPaymentCount = computed(() => results.value.reduce((n, r) => n + (r.nonPayment ?? 0), 0))
const unreadableCount = computed(() => results.value.reduce((n, r) => n + (r.unreadable ?? 0), 0))
/** Файлы прочитаны, но показывать нечего И настройка тут ни при чём. */
const parsedButEmpty = computed(() =>
  okCount.value > 0 && !allItems.value.length && !skippedByDirection.value.length)
const emptyReason = computed(() => {
  if (unreadableCount.value) {
    return `Строки в файле есть, но прочитать их не удалось: ${unreadableCount.value}. `
      + 'Похоже, формат выгрузки отличается — пришлите файл нам, разберём.'
  }
  if (nonPaymentCount.value) {
    return `Все строки файла — служебные (${nonPaymentCount.value}): переоценка, сальдо и подобное. `
      + 'Платёжных операций в нём нет.'
  }
  return 'Файл прочитан, но платёжных операций в нём нет — возможно, выгрузка сделана за период без движений.'
})
const errCount = computed(() => results.value.filter(r => !r.ok).length)
const totals = computed(() => splitByDirection(allItems.value))
// Плитки итогов (#807) вместо графика: сумма — ПО ВАЛЮТАМ, а не одна на всё (рубли и доллары не
// складываются). График остался на /app, где смотрят динамику по дням.
const money = new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const byCurrency = computed(() => computeImportStats(allItems.value).byCurrency)
const incomeLine = computed(() => byCurrency.value.filter(c => c.incomeCount)
  .map(c => `${money.format(c.income)} ${c.currency}`).join(' · ') || '0')
const expenseLine = computed(() => byCurrency.value.filter(c => c.expenseCount)
  .map(c => `−${money.format(c.expense)} ${c.currency}`).join(' · ') || '0')

// Шаги «Файлы → Проверка → Запись» (#796) — ВЫВОДЯТСЯ из состояния, а не хранятся: второй источник
// правды о том, где человек, разошёлся бы с тем, что он видит на экране.
const STEPS = ['Файлы', 'Проверка', 'Запись'] as const
// «Запись» загорается только на УСПЕШНОЙ отправке: отказ оставляет человека на проверке.
const step = computed(() => submitResult.value?.ok ? 2 : allItems.value.length ? 1 : 0)
const writeAriaLabel = computed(() => `Записать в CRM: ${allItems.value.length} `
  + pluralRu(allItems.value.length, ['операция', 'операции', 'операций']))

// Фильтр предпросмотра (#796). Только то, что разбор в браузере знает честно — направление.
// «Найдена / не опознана» из макета требует поиска в CRM, которого у предпросмотра нет: показать
// его значило бы выдумать результат опознания до записи.
type PreviewFilter = 'all' | 'credit' | 'debit'
const previewFilter = ref<PreviewFilter>('all')
const previewChips = computed(() => [
  { value: 'all' as const, label: `Все (${allItems.value.length})` },
  { value: 'credit' as const, label: `Приходы (${totals.value.credits.length})` },
  { value: 'debit' as const, label: `Расходы (${totals.value.debits.length})` }
])
const previewItems = computed(() => previewFilter.value === 'credit'
  ? totals.value.credits
  : previewFilter.value === 'debit' ? totals.value.debits : allItems.value)
// Files that parsed OK (aligned with results) — those we send to CRM.
const okFiles = computed(() => batchFiles.value.filter((_, i) => results.value[i]?.ok))
// «После записи» (#807): только счётчики, которые уже хранит строка загрузки (PRIVACY.md — ни
// счетов, ни имён плательщиков в import_batch нет, и списка неопознанных поэтому тоже нет).
const batchTotals = computed(() => totalsOf(batches.results.value))

const { submitFiles } = useImport()
// Итог обработки КОНКРЕТНОЙ загрузки (#417): раньше страница отвечала «принято» и замолкала,
// хотя запись в CRM идёт в фоне и её исход сотруднику как раз и нужен.
const batches = useImportBatches()
const batchSummary = computed(() => summaryMessage(batches.results.value))
// Перезагрузка вкладки не должна стирать исход: обработка идёт в фоне, ключи лежат в
// sessionStorage, поэтому вернувшийся сотрудник видит результат, а не «принято» из ниоткуда.
onMounted(() => {
  void batches.restore()
  // ⚠ БЕЗ ЭТОГО ФИЛЬТР МЁРТВ (#44, находка ревью). Синглтон настроек на фрейме `/import` свежий:
  // форма настроек тут не монтируется, а слайдер открывает `/import` отдельным фреймом. Без
  // загрузки `settings.chat.rules` навсегда остаются дефолтом (оба направления), и предпросмотр
  // показывал бы операции, которые в CRM не поедут, — ровно тот разрыв, который правка закрывает.
  // Best-effort: вне портала запрос инертен, и предпросмотр честно показывает всё.
  void chatSettings.load()
})

async function processFiles(files: File[]) {
  if (!files.length) return
  const seq = ++procSeq
  busy.value = true
  submitResult.value = null
  previewFilter.value = 'all'
  // Pass RAW files so processUploadBatch computes `truncated` (files beyond the cap).
  // batchFiles slices to the same cap → stays index-aligned with out.results.
  const out = await processUploadBatch(files, deferToEventLoop, loadPdfInBrowser)
  if (seq !== procSeq) return // a newer drop superseded this batch — don't clobber its state
  results.value = out.results
  batchFiles.value = files.slice(0, MAX_UPLOAD_FILES)
  truncated.value = out.truncated
  // Cache the first OK file's decoded text for the (opt-in) feedback attach (#198). Cap to
  // MAX_FILE_EMBED so only what could ever be embedded travels over the wire (not the full ≤2 МБ).
  const firstOk = batchFiles.value.find((_, i) => out.results[i]?.ok)
  if (firstOk) {
    feedbackFileName.value = firstOk.name
    try {
      const text = decodeUploadText(await firstOk.arrayBuffer())
      if (seq !== procSeq) return // superseded during the async decode
      feedbackFileText.value = text.slice(0, MAX_FILE_EMBED)
    } catch {
      feedbackFileText.value = '' // can't decode → just don't offer the attach
    }
  } else {
    feedbackFileName.value = ''
    feedbackFileText.value = ''
  }
  busy.value = false
}

async function writeToCrm() {
  submitting.value = true
  batches.reset()
  submitResult.value = await submitFiles(okFiles.value, allItems.value.length)
  submitting.value = false
  // Ключи есть и у частичного отказа (часть файлов приняли) — их итог всё равно доедет.
  if (submitResult.value.batchIds.length) void batches.track(submitResult.value.batchIds)
  // A successful CRM write is the «benefited» moment → let the rating modal ask (server-throttled).
  if (submitResult.value?.ok) ratingTrigger.value = true
}

function onDrop(e: DragEvent) {
  dragOver.value = false
  processFiles(Array.from(e.dataTransfer?.files ?? []))
}
function onInput(e: Event) {
  processFiles(Array.from((e.target as HTMLInputElement).files ?? []))
}
/** Убрать один файл из выборки (#807): результаты и сырые файлы держатся индекс-в-индекс,
 *  поэтому удаляются вместе; предпросмотр пересчитывается сам (dedupItems по оставшимся). */
function removeFile(index: number) {
  procSeq++ // незавершённый разбор не должен вернуть удалённый файл
  busy.value = false
  const removedName = batchFiles.value[index]?.name
  results.value = results.value.filter((_, i) => i !== index)
  batchFiles.value = batchFiles.value.filter((_, i) => i !== index)
  submitResult.value = null
  if (!results.value.length) return clearAll()
  // Вложение к отзыву было из удалённого файла — не предлагаем его больше.
  if (removedName && removedName === feedbackFileName.value) {
    feedbackFileName.value = ''
    feedbackFileText.value = ''
  }
}
function clearAll() {
  results.value = []
  batchFiles.value = []
  truncated.value = 0
  submitResult.value = null
  previewFilter.value = 'all'
  feedbackFileName.value = ''
  feedbackFileText.value = ''
  if (fileInput.value) fileInput.value.value = ''
}
</script>

<template>
  <div class="space-y-6">
    <!-- Шаги (#796): только индикатор, не навигация — шаг задаёт состояние, а не клик. -->
    <ol
      class="flex flex-wrap items-center gap-2 text-sm"
      aria-label="Шаги загрузки"
      data-testid="import-steps"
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
        <span
          v-if="i < STEPS.length - 1"
          class="text-(--ui-color-base-4)"
          aria-hidden="true"
        >→</span>
      </li>
    </ol>
    <!-- Dropzone -->
    <div
      class="rounded-2xl border-2 border-dashed p-8 text-center transition-colors"
      :class="dragOver
        ? 'border-(--ui-color-accent-main-primary) bg-(--ui-color-design-tinted-na-bg)'
        : 'border-(--ui-color-base-4)'"
      data-testid="dropzone"
      @dragover.prevent="dragOver = true"
      @dragleave.prevent="dragOver = false"
      @drop.prevent="onDrop"
    >
      <UploadFileIcon
        class="mx-auto mb-2 size-10 text-(--ui-color-base-3)"
        aria-hidden="true"
      />
      <!-- Заголовок и одна короткая строка: на 390 px перечень кодов формата переносился бы
           по строкам. Банки — текстом, без логотипов (решение владельца, #802). -->
      <p class="mb-1 font-medium">
        Перетащите файл выписки сюда
      </p>
      <p class="text-sm text-(--ui-color-base-3)">
        {{ UPLOAD_FORMATS_LINE }} · {{ ACCEPTED_EXTENSIONS.join(', ') }}
      </p>
      <div class="mt-4 flex items-center justify-center gap-3">
        <B24Button
          label="Выбрать файлы"
          color="air-primary"
          :loading="busy"
          class="min-h-11 sm:min-h-0"
          data-testid="pick"
          @click="fileInput?.click()"
        />
        <B24Button
          v-if="results.length || batchFiles.length"
          label="Очистить"
          color="air-secondary-no-accent"
          class="min-h-11 sm:min-h-0"
          data-testid="clear"
          @click="clearAll()"
        />
      </div>
      <input
        ref="fileInput"
        type="file"
        :accept="ACCEPTED_EXTENSIONS.join(',')"
        multiple
        class="hidden"
        data-testid="file-input"
        @change="onInput"
      >
    </div>

    <!-- Too many files dropped at once -->
    <B24Alert
      v-if="truncated > 0"
      color="air-primary-warning"
      title="Взяты не все файлы"
      :description="`За один раз обрабатываем не больше ${MAX_UPLOAD_FILES} файлов. Остальные (${truncated}) пропущены — загрузите их отдельно.`"
      data-testid="truncated"
    />

    <!-- Results block. NOT a live region itself (U3, #430): wrapping the whole block in
         role=status made SR re-announce the entire file list + preview on every change and
         nested the alerts inside a live region. Only the one-line summary below is live. -->
    <div class="space-y-6">
      <!-- Per-file results -->
      <ul
        v-if="results.length"
        class="space-y-2"
        data-testid="file-list"
      >
        <li
          v-for="(r, i) in results"
          :key="`${r.name}:${i}`"
          class="flex items-start justify-between gap-3 rounded-lg border border-(--ui-color-base-4) px-3 py-2 text-sm"
        >
          <span class="min-w-0 flex-1 break-words">
            {{ r.name }}
            <span
              v-if="!r.ok"
              class="block text-(--ui-color-accent-main-alert)"
            >{{ r.error }}</span>
          </span>
          <B24Badge
            v-if="r.ok"
            :label="`разобрано: ${r.items.length}`"
            color="air-primary-success"
            size="sm"
            class="mt-0.5 shrink-0"
          />
          <!-- ⚠ Строки, которые НЕ стали операциями, обязаны быть названы: без этого выписка из
               44 строк показывает «разобрано: 9», и это читается как потеря данных. Причины
               разведены — служебные записи банка это норма, а «не смогли прочитать» повод нам
               сообщить. -->
          <B24Badge
            v-if="r.ok && r.nonPayment"
            :label="`не платежи: ${r.nonPayment}`"
            color="air-primary-copilot"
            size="sm"
            class="mt-0.5 shrink-0"
          />
          <B24Badge
            v-if="r.ok && r.unreadable"
            :label="`не распознано: ${r.unreadable}`"
            color="air-primary-alert"
            size="sm"
            class="mt-0.5 shrink-0"
          />
          <B24Button
            label="✕"
            color="air-tertiary-no-accent"
            size="sm"
            :aria-label="`Удалить файл ${r.name}`"
            class="min-h-11 min-w-11 shrink-0 justify-center sm:min-h-0 sm:min-w-0"
            data-testid="remove-file"
            @click="removeFile(i)"
          />
        </li>
      </ul>

      <!-- Summary + combined preview. The summary line is the ONE live region here — a short,
           stable sentence a screen reader can announce without flooding (U3). -->
      <!-- ⚠ Пропущенные по настройке НАЗЫВАЮТСЯ (#44), и строка стоит СНАРУЖИ блока «есть операции»
           (находка ревью). Внутри него она не показалась бы в самом важном случае: выписка целиком
           из выключенного направления даёт пустой `allItems`, и файл исчезал бы МОЛЧА — ровно то
           прочтение «приложение потеряло операции», ради которого объяснение и написано. -->
      <!-- ⚠ Когда настройка отсекла ВСЁ, это не примечание, а единственное объяснение пустого
           экрана: предпросмотра и кнопки записи под ним не будет. Мелкая серая строка на этом
           месте читается как «приложение молча съело файл», поэтому случай разведён по подаче. -->
      <B24Alert
        v-if="skippedByDirection.length && !allItems.length"
        color="air-primary-warning"
        title="Записывать нечего"
        :description="`Все операции файла (${skippedByDirection.length}) — ${skippedDirectionLabel}, `
          + 'а они выключены в настройках, раздел «Уведомления в чат».'"
        data-testid="skipped-by-direction"
      />
      <p
        v-else-if="skippedByDirection.length"
        class="text-sm text-(--ui-color-base-3)"
        data-testid="skipped-by-direction"
      >
        Не попадут в CRM: {{ skippedByDirection.length }}
        {{ pluralRu(skippedByDirection.length, ['операция', 'операции', 'операций']) }} —
        в настройках выключены {{ skippedDirectionLabel }} (раздел «Уведомления в чат»).
      </p>

      <!-- ⚠ Разобрали, но показать нечего, и настройка ни при чём (#700). Без этой ветки экран
           оставался с одним бейджем «разобрано: 0» и молчал — то же прочтение «файл пропал»,
           только полученное с другой стороны. Вернуть сюда `allItems` нельзя: ровно это и было
           исходным дефектом. -->
      <B24Alert
        v-if="parsedButEmpty"
        color="air-primary-copilot"
        title="Платежей в файле нет"
        :description="emptyReason"
        data-testid="parsed-but-empty"
      />

      <template v-if="allItems.length">
        <p
          role="status"
          aria-live="polite"
          class="text-sm text-(--ui-color-base-3)"
          data-testid="summary"
        >
          Файлов: {{ okCount }}{{ errCount ? ` (ошибок: ${errCount})` : '' }} ·
          операций: {{ allItems.length }} ·
          приходов: {{ totals.credits.length }} · расходов: {{ totals.debits.length }}
        </p>

        <!-- Плитки итогов (#807). Цвет сумм — text-grade токены (PAGE_GUIDE §9), не заливки. -->
        <div
          class="grid gap-3 sm:grid-cols-3"
          data-testid="import-tiles"
        >
          <div class="rounded-xl border border-(--ui-color-base-4) p-4">
            <p class="text-sm text-(--ui-color-base-3)">
              Операций к записи
            </p>
            <p class="text-2xl font-semibold tabular-nums">
              {{ allItems.length }}
            </p>
            <p class="text-xs text-(--ui-color-base-3)">
              из {{ okCount }} {{ pluralRu(okCount, ['файла', 'файлов', 'файлов']) }}
            </p>
          </div>
          <div class="rounded-xl border border-(--ui-color-base-4) p-4">
            <p class="text-sm text-(--ui-color-base-3)">
              Приходы
            </p>
            <p class="break-words text-2xl font-semibold tabular-nums text-(--ui-color-green-95) dark:text-(--ui-color-accent-main-success)">
              {{ incomeLine }}
            </p>
            <p class="text-xs text-(--ui-color-base-3)">
              {{ totals.credits.length }} шт.
            </p>
          </div>
          <div class="rounded-xl border border-(--ui-color-base-4) p-4">
            <p class="text-sm text-(--ui-color-base-3)">
              Расходы
            </p>
            <p class="break-words text-2xl font-semibold tabular-nums text-(--ui-color-red-80) dark:text-(--ui-color-red-50)">
              {{ expenseLine }}
            </p>
            <p class="text-xs text-(--ui-color-base-3)">
              {{ totals.debits.length }} шт.
            </p>
          </div>
        </div>

        <B24Card>
          <template #header>
            <h2 class="font-semibold">
              Предпросмотр операций
            </h2>
          </template>
          <div
            role="group"
            aria-label="Направление операций"
            class="mb-3 flex flex-wrap items-center gap-2"
          >
            <B24Button
              v-for="c in previewChips"
              :key="c.value"
              :label="c.label"
              :color="previewFilter === c.value ? 'air-primary' : 'air-tertiary-no-accent'"
              :aria-pressed="previewFilter === c.value"
              size="sm"
              class="min-h-11 sm:min-h-0"
              @click="previewFilter = c.value"
            />
          </div>
          <ImportPreviewTable :items="previewItems" />
        </B24Card>

        <!-- Панель записи (#796) прилипает при прокрутке страницы, где это возможно: в портале
             высоту фрейма подгоняет fitWindow, и прокручивается уже страница портала.
             ⚠ Панель — прямой потомок блока результатов, а не обёртки кнопки: `sticky` держится
             только в пределах родителя, и в маленькой обёртке не липла бы вовсе. Число — все
             разобранные операции (фильтр выше только для просмотра: уходит файл целиком). -->
        <div
          class="sticky bottom-0 z-10 flex flex-col gap-2 border-t border-(--ui-color-base-4) rounded-b-lg bg-(--ui-color-bg-content-primary) py-3 sm:flex-row sm:items-center sm:gap-3"
          data-testid="write-bar"
        >
          <B24Button
            :label="`Записать в CRM · ${allItems.length}`"
            color="air-primary"
            :loading="submitting"
            :disabled="submitting || busy || !!submitResult?.ok"
            :aria-label="writeAriaLabel"
            class="min-h-11 justify-center sm:min-h-0"
            data-testid="write-crm"
            @click="writeToCrm()"
          />
          <span class="text-xs text-(--ui-color-base-3)">
            Операции разобраны в браузере; файлы уйдут в портал, запись в CRM пойдёт в фоне.
          </span>
        </div>
        <!-- Запас под липкой панелью (#807): последнюю строку предпросмотра панель не накрывает. -->
        <div
          class="h-4"
          aria-hidden="true"
        />
        <div class="flex flex-col gap-3">
          <B24Alert
            v-if="submitResult"
            :color="submitResult.ok ? 'air-primary-success' : 'air-primary-alert'"
            :title="submitResult.ok ? 'Отправлено' : 'Не отправлено'"
            :description="submitResult.message"
            data-testid="submit-result"
          />
        </div>
      </template>

      <!-- Отказ разбора называет строка файла выше — единственный источник; отдельный общий
           алерт дублировал её и вдобавок предлагал не все форматы. -->
      <!-- Реальный исход обработки (#417). НЕ под гейтом предпросмотра: после перезагрузки вкладки
           предпросмотра нет (он живёт только в памяти), а итог как раз и нужен — иначе восстановление
           ключей из sessionStorage опрашивало бы сервер в невидимую разметку. -->
      <B24Card
        v-if="batches.results.value.length || batches.polling.value || batches.timedOut.value"
        data-testid="batch-results"
      >
        <template #header>
          <h2 class="font-semibold">
            Результат обработки
          </h2>
        </template>

        <ul class="space-y-2 text-sm">
          <li
            v-for="r in batches.results.value"
            :key="r.batchId"
            class="flex flex-wrap items-center justify-between gap-2"
          >
            <span class="min-w-0 flex-1 break-words">{{ r.fileName || 'файл без имени' }}</span>
            <!-- Состояние несёт БЕЙДЖ, а не только цвет текста: иначе «ошибка» и «записано» в ч/б
                 и для дальтоника неотличимы. -->
            <B24Badge
              :label="batchStateLabel(r)"
              :color="r.state === 'error' ? 'air-primary-alert' : r.state === 'queued' ? 'air-secondary-accent' : 'air-primary-success'"
              size="sm"
            />
          </li>
        </ul>

        <p
          v-if="batchSummary"
          class="mt-3 text-sm text-(--ui-color-base-3)"
        >
          {{ batchSummary }}
        </p>
        <p
          v-else-if="batches.polling.value"
          class="mt-3 text-sm text-(--ui-color-base-3)"
        >
          Обрабатываем загрузку…
        </p>

        <!-- «После записи» (#807): неопознанных называем ЧИСЛОМ и говорим, что делать. Списка
             плательщиков нет: строка загрузки по PRIVACY.md хранит только счётчики. -->
        <p
          v-if="batchSummary && batchTotals.unmatched"
          class="mt-3 text-sm"
          data-testid="batch-unmatched"
        >
          Плательщик не опознан: {{ batchTotals.unmatched }}
          {{ pluralRu(batchTotals.unmatched, ['операция', 'операции', 'операций']) }}.
          Добавьте их счета в реквизиты компаний — следующие оплаты найдут компанию сами.
        </p>

        <!-- Опрос сдался по времени. Молча замереть здесь нельзя — это ровно тот молчащий импорт,
             который #417 и чинит, только на три минуты позже. -->
        <template v-if="batches.timedOut.value">
          <B24Alert
            color="air-primary-warning"
            title="Обработка занимает дольше обычного"
            description="Запись в CRM продолжается в фоне — страницу можно закрыть, результат появится в делах компании. Или проверьте ещё раз."
            class="mt-3"
          />
          <B24Button
            label="Проверить ещё раз"
            color="air-secondary-no-accent"
            size="sm"
            class="mt-3"
            @click="batches.retry()"
          />
        </template>

        <!-- Отзыв стоит здесь, у ИТОГА, а не только под разбором (#499): «разобралось» и
             «записалось» — разные события, и жалуются обычно на второе. Файл к отзыву прикладывается
             по галке в 👎-панели, как и ниже.
             ⚠ Только когда итог УЖЕ есть: карточка показывается и во время опроса, и спрашивать
             «результат помог?» рядом со строкой «обрабатываем загрузку…» — это вопрос о том, чего
             человек ещё не видел. -->
        <FeedbackWidget
          v-if="!batches.polling.value"
          :file-name="feedbackFileName"
          :file-text="feedbackFileText"
          place="загрузка"
          class="mt-4"
        />
      </B24Card>
    </div>

    <!-- Feedback on the PARSE result (docs/FEEDBACK.md, channel «сотрудник»): 👍/👎 + optional
         comment; on 👎 the employee may opt in to attach the statement file to the private issue
         (#198). Renders only when the channel is enabled server-side and something parsed. -->
    <FeedbackWidget
      v-if="okCount"
      :file-name="feedbackFileName"
      :file-text="feedbackFileText"
      place="разбор"
      class="mt-4"
    />

    <!-- «Оцените приложение» — surfaces (server-throttled) after a successful CRM write; inert
         outside a portal. В локальном режиме форка (#39) скрыт: попап про НАШ листинг Маркета. -->
    <AppRatingModal
      v-if="!localMode"
      :trigger="ratingTrigger"
    />
  </div>
</template>
