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
  ariaLabel: string
}>()
const emit = defineEmits<{ select: [value: T] }>()
</script>

<template>
  <div class="max-w-full overflow-x-auto scrollbar-transparent">
    <div
      role="group"
      :aria-label="ariaLabel"
      class="inline-flex flex-nowrap gap-0.5 rounded-lg bg-(--ui-color-design-tinted-na-bg) p-0.5"
    >
      <button
        v-for="o in options"
        :key="o.value"
        type="button"
        :aria-pressed="modelValue === o.value"
        class="inline-flex min-h-11 shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-3 text-sm sm:min-h-8 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-(--tai-focus,#4b3cd0)"
        :class="modelValue === o.value
          ? 'bg-(--ui-color-bg-content-primary) font-semibold text-(--ui-color-base-1) shadow-sm'
          : 'text-(--ui-color-base-2) hover:text-(--ui-color-base-1)'"
        @click="emit('select', o.value)"
      >
        {{ o.label }}<span
          v-if="o.count !== undefined"
          class="font-normal text-(--ui-color-base-3)"
        >{{ o.count }}</span>
      </button>
    </div>
  </div>
</template>
