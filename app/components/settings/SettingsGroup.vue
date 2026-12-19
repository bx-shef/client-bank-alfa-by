<script setup lang="ts">
// Карточка группы настроек по смыслу (#798): заголовок + короткая подсказка, внутри — строки
// `SettingsRow` и переключатели.
defineProps<{ title: string, hint?: string }>()
</script>

<template>
  <B24Card>
    <h3 class="font-semibold">
      {{ title }}
    </h3>
    <p
      v-if="hint"
      class="mt-0.5 text-base text-(--ui-color-base-3)"
    >
      {{ hint }}
    </p>
    <div class="mt-2">
      <slot />
    </div>
  </B24Card>
</template>
