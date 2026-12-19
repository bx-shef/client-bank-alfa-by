<script setup lang="ts">
// «Карта сопоставления» — UI editor for payment-purpose recognition (#109, PROCESSING.md §4).
// Binds to the shared reactive `RecognitionSettings` (matrices + alphabet + configFields) via
// v-model; the parent SettingsForm persists on explicit Save. Replaces hand-editing the
// `app.option` JSON. Uses b24ui (B24Card/B24Select/B24Input/B24Button/B24FormField/B24Badge).
// The server still defensively coerces/clamps everything (parsePortalSettings, DoS caps) — this
// form is convenience, not the source of trust.
import { computed, ref } from 'vue'
import type { Alphabet, IdentifierKind, RecognizedId } from '~/utils/purposeMatch'
import { recognizeByMatrices } from '~/utils/purposeMatch'
import type { RecognitionSettings } from '~/utils/settings'
import { ALPHABET_ITEMS, CONFIG_FIELD_ROWS, IDENTIFIER_KIND_ITEMS, IDENTIFIER_KIND_LABELS, blankMatrix, matrixFieldSummary, missingPresets } from '~/utils/recognitionKinds'

const recognition = defineModel<RecognitionSettings>({ required: true })
defineProps<{ disabled?: boolean }>()

// Stable per-row key for the matrix v-for: keyed by the matrix OBJECT identity (a WeakMap),
// not the array index — so deleting a row doesn't reuse the input instance of the row below
// (index keys glitch focus/IME on a splice-able editable list). No stored-data pollution: the
// id lives only in this client map, never in the persisted matrix. `Math.random` is avoided
// (SSR-hydration-safe) — a plain monotone counter.
let keySeq = 0
const rowKeys = new WeakMap<object, number>()
function rowKey(m: object): number {
  const existing = rowKeys.get(m)
  if (existing !== undefined) return existing
  const k = keySeq++
  rowKeys.set(m, k)
  return k
}

function addMatrix() {
  recognition.value.matrices.push(blankMatrix())
}
/** Добавить типовые шаблоны (#421) — только те, которых ещё нет: повторный клик не должен плодить
 *  одинаковые маски (они дают дубли распознавания). */
const presetsAdded = ref(0)
function addPresets() {
  const rows = missingPresets(recognition.value.matrices)
  recognition.value.matrices.push(...rows)
  // Без явного подтверждения клик выглядит так: кнопка пропала, что-то мигнуло выше. Для экранного
  // диктора не происходит вообще ничего.
  presetsAdded.value = rows.length
}
const presetsLeft = computed(() => missingPresets(recognition.value.matrices).length)

function removeMatrix(index: number) {
  recognition.value.matrices.splice(index, 1)
}

/** configFields get/set with delete-on-blank (an empty value must NOT persist a blank key —
 *  the resolver treats a missing key as "not configured", a blank string is noise). */
function configField(key: string): string {
  return recognition.value.configFields[key] ?? ''
}
function setConfigField(key: string, value: string) {
  const v = value.trim()
  // Rebuild without the key rather than `delete` (dynamic-delete is lint-blocked, and a
  // reassign cleanly triggers reactivity + the parent's deep-watch autosave). Blank ⇒ key
  // absent (the resolver reads a missing key as "not configured"; a blank string is noise).
  const next: Record<string, string> = {}
  for (const [k, val] of Object.entries(recognition.value.configFields)) {
    if (k !== key) next[k] = val
  }
  if (v) next[key] = v
  recognition.value.configFields = next
}

/**
 * Раскрыт ли блок «Дополнительно» (#811). Он свёрнут, пока ничего в нём не требуется: алфавит и
 * имена полей трогают редко. Но если хоть одна маска ссылается на НЕЗАДАННОЕ поле — раскрыт сразу:
 * спрятать ровно то, без чего маска не работает, значило бы повторить ошибку аккордеона (#530).
 */
const advancedNeeded = computed(() =>
  recognition.value.matrices.some(m => matrixFieldSummary(m.kind, recognition.value.configFields)?.missing)
)

// Live preview — run the REAL recognizer over a test purpose so the admin sees what their
// matrices actually extract (kind + value). Pure, client-side, no I/O.
const previewText = ref('')
const previewIds = computed<RecognizedId[]>(() =>
  previewText.value.trim()
    ? recognizeByMatrices(previewText.value, recognition.value.matrices, recognition.value.alphabet)
    : []
)
</script>

<template>
  <B24Card data-testid="recognition-map">
    <template #header>
      <h2 class="font-semibold">
        Карта сопоставления (распознавание платежей)
      </h2>
    </template>

    <p class="mb-4 text-sm text-(--ui-color-base-3)">
      Как из назначения платежа извлечь номер счёта/заказа и понять, к какой сущности CRM его отнести.
      Маска: <code class="font-mono">d</code> — цифра, остальные символы — как есть
      (напр. <code class="font-mono">СЧ-dddd</code>, <code class="font-mono">BOPC-ddd/dd</code>).
    </p>

    <!-- Маски номеров (#811, макет v2): заголовок таблицы несёт оба действия — «Добавить типовые»
         и «+ Маска», а не кнопки под списком: на длинной карте они уезжали за сгиб. -->
    <div class="mb-2 flex flex-wrap items-center justify-between gap-2">
      <div class="text-sm font-medium">
        Маски номеров ({{ recognition.matrices.length }})
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <!-- На пустой карте это САМОЕ полезное действие, поэтому оно не тише соседнего «+ Маска»:
             заполнить карту с нуля вручную админ не может, не зная синтаксиса маски. -->
        <B24Button
          color="air-secondary-accent-1"
          size="sm"
          class="min-h-11 sm:min-h-0"
          :disabled="disabled || presetsLeft === 0"
          data-testid="matrix-presets"
          @click="addPresets"
        >
          {{ presetsLeft > 0 ? `Добавить типовые (${presetsLeft})` : 'Типовые уже добавлены' }}
        </B24Button>
        <B24Button
          color="air-tertiary-no-accent"
          size="sm"
          class="min-h-11 sm:min-h-0"
          :disabled="disabled"
          data-testid="matrix-add"
          @click="addMatrix"
        >
          + Маска
        </B24Button>
      </div>
    </div>
    <p
      v-if="recognition.matrices.length === 0"
      class="mb-3 text-sm text-(--ui-color-base-3)"
      data-testid="recognition-empty"
    >
      Масок нет — распознавание не сработает. Добавьте хотя бы одну.
    </p>
    <!-- Маски таблицей (#798, колонки по #811): маска (с комментарием под ней) — куда — поле. Технический код вида
         (`IdentifierKind`) на экран не выходит: в выпадающем списке только русские подписи. На
         390 px строка складывается в карточку с подписями в ячейках. -->
    <table
      v-if="recognition.matrices.length"
      class="mb-3 block w-full text-sm sm:table"
      role="table"
      aria-label="Маски распознавания"
      data-testid="matrix-table"
    >
      <caption class="sr-only">
        Маски номеров: маска, куда относится номер, нужное поле
      </caption>
      <thead class="hidden sm:table-header-group">
        <tr class="text-left text-xs text-(--ui-color-base-3)">
          <th
            scope="col"
            role="columnheader"
            class="py-2 pe-2 font-medium"
          >
            Маска
          </th>
          <th
            scope="col"
            role="columnheader"
            class="py-2 pe-2 font-medium"
          >
            Куда
          </th>
          <th
            scope="col"
            role="columnheader"
            class="py-2 pe-2 font-medium"
          >
            Поле
          </th>
          <th
            scope="col"
            role="columnheader"
            class="py-2 font-medium"
          >
            <span class="sr-only">Действия</span>
          </th>
        </tr>
      </thead>
      <tbody
        role="rowgroup"
        class="block sm:table-row-group"
      >
        <tr
          v-for="(m, i) in recognition.matrices"
          :key="rowKey(m)"
          role="row"
          class="flex flex-col gap-2 border-t border-(--ui-color-design-tinted-na-stroke) py-2 sm:table-row"
          data-testid="matrix-row"
        >
          <td
            role="cell"
            class="sm:py-2 sm:pe-2 sm:align-top"
          >
            <span class="text-xs text-(--ui-color-base-3) sm:hidden">Маска</span>
            <B24Input
              :model-value="m.mask"
              placeholder="СЧ-d+"
              :disabled="disabled"
              size="sm"
              class="w-full font-mono sm:w-40"
              aria-label="Маска"
              @update:model-value="v => (m.mask = String(v))"
            />
            <B24Input
              :model-value="m.note ?? ''"
              placeholder="комментарий, необязательно"
              :disabled="disabled"
              size="xs"
              class="mt-1 w-full sm:w-40"
              aria-label="Комментарий"
              @update:model-value="v => (m.note = String(v).trim() || undefined)"
            />
          </td>
          <td
            role="cell"
            class="sm:py-2 sm:pe-2 sm:align-top"
          >
            <span class="text-xs text-(--ui-color-base-3) sm:hidden">Куда</span>
            <B24Select
              :model-value="m.kind"
              :items="IDENTIFIER_KIND_ITEMS"
              :disabled="disabled"
              size="sm"
              class="w-full sm:w-64"
              aria-label="Что это за номер"
              data-testid="matrix-kind"
              @update:model-value="v => (m.kind = v as IdentifierKind)"
            />
          </td>
          <td
            role="cell"
            class="sm:py-2 sm:pe-2 sm:align-top"
          >
            <span class="text-xs text-(--ui-color-base-3) sm:hidden">Поле</span>
            <!-- Колонка «поле» (#811): какое настроенное поле нужно этому виду номера. Значения
                 правятся в «Дополнительно» ниже — одно поле на портал, а не на маску, поэтому
                 редактировать его в каждой строке значило бы показывать N копий одной настройки. -->
            <span
              v-if="matrixFieldSummary(m.kind, recognition.configFields)"
              class="block py-1.5 font-mono text-xs"
              :class="matrixFieldSummary(m.kind, recognition.configFields)?.missing ? 'text-(--tai-danger)' : 'text-(--tai-text-2)'"
              data-testid="matrix-field"
            >{{ matrixFieldSummary(m.kind, recognition.configFields)?.text }}</span>
            <span
              v-else
              class="block py-1.5 text-xs text-(--tai-text-2)"
            >не нужно</span>
          </td>
          <td
            role="cell"
            class="sm:py-2 sm:align-top"
          >
            <B24Button
              color="air-tertiary-no-accent"
              size="sm"
              class="min-h-11 sm:min-h-0"
              :disabled="disabled"
              :aria-label="`Удалить маску ${m.mask || 'без текста'}`"
              data-testid="matrix-remove"
              @click="removeMatrix(i)"
            >
              Удалить
            </B24Button>
          </td>
        </tr>
      </tbody>
    </table>
    <p
      v-if="presetsAdded > 0"
      role="status"
      aria-live="polite"
      class="mt-2 text-xs text-(--ui-color-base-3)"
      data-testid="matrix-presets-added"
    >
      Добавлено шаблонов: {{ presetsAdded }}. Проверьте их и сохраните настройки — маски можно
      отредактировать.
    </p>

    <!-- Live preview: run the real recognizer over a test purpose. -->
    <div
      class="mt-5"
      data-testid="recognition-check"
    >
      <B24FormField
        label="Проверить на назначении"
        description="Найденные номера появятся ниже чипами."
      >
        <B24Input
          v-model="previewText"
          placeholder="Оплата по счёту СЧ-1042 за услуги"
          size="sm"
          class="w-full"
          aria-label="Тестовое назначение"
          data-testid="recognition-preview-input"
        />
      </B24FormField>
      <div
        class="mt-2 flex flex-wrap items-center gap-2 text-sm"
        aria-live="polite"
        data-testid="recognition-preview-out"
      >
        <template v-if="previewText.trim() && previewIds.length === 0">
          <span class="text-(--ui-color-base-3)">Ничего не распознано.</span>
        </template>
        <B24Badge
          v-for="(r, i) in previewIds"
          :key="i"
          color="air-primary-success"
          size="sm"
        >
          {{ IDENTIFIER_KIND_LABELS[r.kind] }}: {{ r.value }}
        </B24Badge>
      </div>
    </div>
    <!-- «Дополнительно» (#811): алфавит и «Настроенные поля» — свёрнуто под таблицей. Макет v2
         показывает только маски и проверку; поля при этом НЕЛЬЗЯ убрать — без них виды «по полю»
         и «смарт-процесс» не работают. Раскрыто, если маске не хватает поля (`advancedNeeded`). -->
    <details
      class="mt-5 rounded-md border border-(--tai-border) p-3"
      :open="advancedNeeded"
      data-testid="recognition-advanced"
    >
      <summary class="min-h-11 cursor-pointer text-sm font-medium sm:min-h-0">
        Дополнительно: алфавит и настроенные поля
      </summary>
      <div class="mt-3">
        <B24FormField
          label="Алфавит распознавания"
          class="mb-4"
        >
          <template #description>
            Кир/лат гомоглифы (<code class="font-mono">ВОРС</code>↔<code class="font-mono">BOPC</code>) сводятся к выбранному алфавиту.
          </template>
          <B24Select
            :model-value="recognition.alphabet"
            :items="ALPHABET_ITEMS"
            :disabled="disabled"
            size="sm"
            class="w-full min-w-0"
            aria-label="Алфавит распознавания"
            data-testid="recognition-alphabet"
            @update:model-value="v => (recognition.alphabet = v as Alphabet)"
          />
        </B24FormField>
      </div>
      <div class="mb-2 text-sm font-medium">
        Настроенные поля
      </div>
      <div class="space-y-3">
        <B24FormField
          v-for="row in CONFIG_FIELD_ROWS"
          :key="row.key"
          :label="row.label"
        >
          <template #description>
            {{ row.hint }}
          </template>
          <B24Input
            :model-value="configField(row.key)"
            :disabled="disabled"
            size="sm"
            class="w-full min-w-0 font-mono text-base"
            :aria-label="row.label"
            :data-testid="`config-field-${row.key}`"
            @update:model-value="v => setConfigField(row.key, String(v))"
          />
        </B24FormField>
      </div>
    </details>
  </B24Card>
</template>
