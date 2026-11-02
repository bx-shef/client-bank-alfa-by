<script setup lang="ts">
import { computed, ref, useTemplateRef } from 'vue'
import { CalendarDate, getLocalTimeZone, today } from '@internationalized/date'
import CalendarIcon from '@bitrix24/b24icons-vue/outline/CalendarIcon'
import { isIsoDay, toIsoDay } from '~/utils/dayValue'

// Период из двух дней одним полем (#592), штатная пара `B24InputDate range` + `B24Calendar range`
// (пример «As a date range picker» в документации b24ui).
//
// ⚠ Одно поле вместо двух — не косметика. Два отдельных календаря показывали два одинаковых месяца
// рядом, и по ним нельзя было увидеть ПЕРИОД: человек выбирал начало, терял его из виду, выбирал
// конец в соседнем календаре и получал перевёрнутый период, о котором узнавал из предупреждения
// внизу. Диапазон в одном календаре подсвечивает выбранное между границами и перевёрнутым быть не
// может по построению.
//
// ⚠ Наружу — по-прежнему ДВЕ строки `ГГГГ-ММ-ДД` (или пустые). Пустая граница у очистки значит
// «с самого начала» / «по сегодня», и это настоящая настройка, а не «ещё не выбрал»: свести её к
// обязательному диапазону значило бы решить за человека, с какого дня стирать.

const from = defineModel<string>('from', { default: '' })
const to = defineModel<string>('to', { default: '' })

const inputDate = useTemplateRef<{ inputsRef?: { $el?: HTMLElement }[] }>('inputDate')

function toCalendar(iso: string): CalendarDate | undefined {
  if (!isIsoDay(iso)) return undefined
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number]
  return new CalendarDate(y, m, d)
}

function toIso(v: CalendarDate | undefined): string {
  return v ? toIsoDay({ year: v.year, month: v.month, day: v.day }) : ''
}

const value = computed({
  // ⚠ Именно `undefined`, а не `null`: незаполненную границу диапазона `DateRange` описывает
  // отсутствием значения, и `null` тип не принимает.
  get: () => ({ start: toCalendar(from.value), end: toCalendar(to.value) }),
  set: (v) => {
    from.value = toIso(v?.start as CalendarDate | undefined)
    to.value = toIso(v?.end as CalendarDate | undefined)
  }
})

const calendarOpen = ref(false)

/**
 * Выбор в календаре периода: записать и закрыть окно ПОСЛЕ ВТОРОЙ границы.
 *
 * ⚠ Не после первой: у периода клика два, и закрытие по первому не дало бы выбрать конец —
 * поведение «как у select» здесь означает «закрылось, когда выбор завершён», а не «закрылось по
 * первому клику».
 */
function pickRange(v: { start?: unknown, end?: unknown } | null): void {
  const start = v?.start as CalendarDate | undefined
  const end = v?.end as CalendarDate | undefined
  value.value = { start, end }
  if (start && end) calendarOpen.value = false
}

/** Будущее выбрать нельзя: дел, созданных завтра, не бывает. */
const maxValue = computed(() => today(getLocalTimeZone()))
const filled = computed(() => from.value !== '' || to.value !== '')

// Сброс обеих границ. Отдельной функцией просто ради читаемости шаблона — присваивание моделей
// прямо в обработчике тоже работает (проверено мутацией).
function clear(): void {
  from.value = ''
  to.value = ''
}
</script>

<template>
  <!-- ⚠ На телефоне поле, кнопка календаря и «Очистить» — не ниже 44 px (#811): общий компонент
       забора за день и очистки, палец по 32-пиксельной цели промахивается. С `sm` — прежний размер. -->
  <div class="flex items-center gap-2">
    <B24InputDate
      ref="inputDate"
      v-model="value"
      range
      :max-value="maxValue"
      size="sm"
      locale="ru"
      :b24ui="{ base: 'min-h-11 sm:min-h-0' }"
      data-testid="day-range-input"
    >
      <template #trailing>
        <B24Popover
          v-model:open="calendarOpen"
          :reference="inputDate?.inputsRef?.[0]?.$el"
        >
          <B24Button
            color="air-tertiary-no-accent"
            size="sm"
            :icon="CalendarIcon"
            aria-label="Выбрать период в календаре"
            class="min-h-11 min-w-11 justify-center px-0 sm:min-h-0 sm:min-w-0"
            data-testid="day-range-calendar-open"
          />

          <template #content>
            <B24Calendar
              :model-value="value"
              class="p-2"
              range
              locale="ru"
              :number-of-months="2"
              :max-value="maxValue"
              data-testid="day-range-calendar"
              @update:model-value="pickRange"
            />
          </template>
        </B24Popover>
      </template>
    </B24InputDate>

    <B24Button
      v-if="filled"
      size="xs"
      color="air-tertiary-no-accent"
      class="min-h-11 sm:min-h-0"
      data-testid="day-range-clear"
      @click="clear"
    >
      Очистить
    </B24Button>
  </div>
</template>
