<script setup lang="ts">
// Предпросмотр ручной загрузки таблицей (#807): контрагент и назначение, НАШ счёт, сумма — с
// пагинацией. Колонка «наш счёт» нужна потому, что в одну загрузку уходят выписки разных счетов.
// ⚠ Колонки «Компания в CRM» из макета НЕТ: опознание требует поиска в CRM, которого у
// предпросмотра нет, — показать его значило бы выдумать результат до записи.
// ⚠ На узком экране (< sm) строка складывается карточкой, а не прокручивается вбок: 28-значный
// IBAN в колонке на 390 px сделал бы таблицу шире экрана.
import { computed, ref, watch } from 'vue'
import type { StatementItem } from '~/types/statement'

const props = defineProps<{ items: StatementItem[] }>()

const PER_PAGE = 20
const page = ref(1)
// Смена набора (фильтр, новый файл, удалённый файл) возвращает на первую страницу: иначе
// осталась бы страница, которой в новом наборе может не быть.
watch(() => props.items, () => {
  page.value = 1
})

const pageItems = computed(() => props.items.slice((page.value - 1) * PER_PAGE, page.value * PER_PAGE))
const rangeLabel = computed(() => {
  if (!props.items.length) return ''
  const from = (page.value - 1) * PER_PAGE + 1
  const to = Math.min(page.value * PER_PAGE, props.items.length)
  return `${from}–${to} из ${props.items.length}`
})

const money = new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const dateFmt = new Intl.DateTimeFormat('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' })
function day(iso: string): string {
  const t = Date.parse(iso)
  return Number.isNaN(t) ? iso : dateFmt.format(t)
}
// Цвет суммы — text-grade токены из OperationList (контраст — docs/PAGE_GUIDE.md §9: green-95
// 6.83 на hover-фоне, red-80 в светлой; в тёмной accent-success / red-50 4.86). Цвет не единственный
// носитель: знак и слово направления (sr-only) остаются.
function tint(i: StatementItem): string {
  return i.direction === 'credit'
    ? 'text-(--ui-color-green-95) dark:text-(--ui-color-accent-main-success)'
    : 'text-(--ui-color-red-80) dark:text-(--ui-color-red-50)'
}
function amount(i: StatementItem): string {
  return `${i.direction === 'credit' ? '+' : '−'}${money.format(i.amount)} ${i.currency}`
}
function name(i: StatementItem): string {
  return i.counterparty.name || i.counterparty.account || 'Контрагент не указан'
}
</script>

<template>
  <div data-testid="preview-table">
    <div
      class="hidden grid-cols-[minmax(0,1fr)_14rem_9rem] gap-3 border-b border-(--ui-color-base-4) px-2 pb-2 text-xs text-(--ui-color-base-3) sm:grid"
      aria-hidden="true"
    >
      <span>Контрагент и назначение</span>
      <span>Наш счёт</span>
      <span class="text-right">Сумма</span>
    </div>
    <ul>
      <li
        v-for="(i, n) in pageItems"
        :key="`${i.account}|${i.docId}|${n}`"
        class="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 border-b border-(--ui-color-base-5) px-2 py-2.5 text-sm sm:grid-cols-[minmax(0,1fr)_14rem_9rem]"
        data-testid="preview-row"
      >
        <div class="min-w-0">
          <p class="truncate font-medium">
            {{ name(i) }}
          </p>
          <p class="line-clamp-2 break-words text-xs text-(--ui-color-base-3)">
            {{ day(i.operDate || i.acceptDate) }} · {{ i.purpose || 'назначение не указано' }}
          </p>
        </div>
        <span
          class="col-span-2 row-start-2 break-all font-mono text-xs text-(--ui-color-base-3) sm:col-span-1 sm:col-start-2 sm:row-start-1 sm:self-center"
        ><span class="sm:sr-only">Наш счёт: </span>{{ i.account || '—' }}</span>
        <span
          class="col-start-2 row-start-1 whitespace-nowrap text-right font-semibold tabular-nums sm:col-start-3 sm:self-center"
          :class="tint(i)"
        ><span class="sr-only">{{ i.direction === 'credit' ? 'Приход' : 'Расход' }} </span>{{ amount(i) }}</span>
      </li>
    </ul>
    <div
      v-if="items.length"
      class="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm text-(--ui-color-base-3)"
    >
      <span data-testid="preview-range">{{ rangeLabel }}</span>
      <B24Pagination
        v-if="items.length > PER_PAGE"
        v-model:page="page"
        :total="items.length"
        :items-per-page="PER_PAGE"
        :b24ui="{ item: 'min-h-11 sm:min-h-0', first: 'min-h-11 sm:min-h-0', prev: 'min-h-11 sm:min-h-0', next: 'min-h-11 sm:min-h-0', last: 'min-h-11 sm:min-h-0' }"
      />
    </div>
  </div>
</template>
