<script setup lang="ts" generic="T extends string">
// Сегментированный переключатель (#805): период и направление на /app.
//
// ⚠ Свой, а не `B24Tabs`: вкладки по смыслу переключают ПАНЕЛИ (role=tab + tabpanel), а здесь
// панель одна — меняется отбор. Кнопки с `aria-pressed` честнее для скринридера.
// ⚠ На узком экране ряд НЕ переносится, а прокручивается вбок: перенос давал две-три строки
// кнопок, которые съедали первый экран телефона.
defineProps<{
  options: readonly { value: T, label: string, count?: number }[]
  modelValue: T
  groupLabel: string
}>()
// Контраст (PAGE_GUIDE §9), токены v2: --tai-text-2 на дорожке --tai-surface-2 — 8.77 (светлая) /
// 9.3 (тёмная); выбранный --tai-text на --tai-surface — 16.4 / 14.6. Счётчик — тот же text-2: base-3
// на дорожке был бы ниже порога.
const emit = defineEmits<{ select: [value: T] }>()
</script>

<template>
  <div class="max-w-full overflow-x-auto scrollbar-transparent">
    <div
      role="group"
      :aria-label="groupLabel"
      class="inline-flex flex-nowrap gap-0.5 rounded-lg bg-(--tai-surface-2) p-0.5"
    >
      <button
        v-for="o in options"
        :key="o.value"
        type="button"
        :aria-pressed="modelValue === o.value"
        class="inline-flex min-h-11 shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-3 text-sm sm:min-h-8 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-(--tai-focus,#4b3cd0)"
        :class="modelValue === o.value
          ? 'bg-(--tai-surface) font-semibold text-(--tai-text) shadow-sm'
          : 'text-(--tai-text-2) hover:text-(--tai-text)'"
        @click="emit('select', o.value)"
      >
        {{ o.label }}<template v-if="o.count !== undefined">
          {{ ' ' }}<span class="font-normal text-(--tai-text-2)">{{ o.count }}</span>
        </template>
      </button>
    </div>
  </div>
</template>
