<script setup lang="ts">
// Строка «подпись — поле» разделов настроек (#798): поле занимает всю ширину под подписью. Поверх `B24FormField`, чтобы подпись, описание и связь
// поля с подписью (`for`/`aria-describedby`) остались штатными.
defineProps<{ label: string, description?: string }>()
</script>

<template>
  <B24FormField
    :label="label"
    :description="description"
    :b24ui="{
      root: 'flex min-w-0 flex-col gap-2 border-b border-(--ui-color-design-tinted-na-stroke) py-3 last:border-b-0',
      wrapper: 'mb-0',
      container: 'w-full min-w-0'
    }"
  >
    <slot />
  </B24FormField>
</template>
