<script setup lang="ts">
// Строка «подпись — поле» разделов настроек (#798): сетка 200 px подписи и поле до 320 px; на
// узком экране поле уходит под подпись. Поверх `B24FormField`, чтобы подпись, описание и связь
// поля с подписью (`for`/`aria-describedby`) остались штатными.
defineProps<{ label: string, description?: string }>()
</script>

<template>
  <B24FormField
    :label="label"
    :description="description"
    :b24ui="{
      root: 'grid gap-2 border-b border-(--ui-color-design-tinted-na-stroke) py-3 last:border-b-0 sm:grid-cols-[200px_minmax(0,320px)] sm:items-center sm:justify-between',
      wrapper: 'mb-0',
      container: 'w-full min-w-0'
    }"
  >
    <slot />
  </B24FormField>
</template>
