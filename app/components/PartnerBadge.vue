<script setup lang="ts">
// Партнёрский бейдж (палитра v2 лендинга, #801).
// Брендбук обязывает партнёров ставить логотип «Партнёр Битрикс24»
// вверху на заметном месте. Текстовая версия здесь — для production
// замените на официальный SVG из партнёрского кабинета.
</script>

<template>
  <a
    href="https://www.bitrix24.by/partners/"
    target="_blank"
    rel="noopener noreferrer"
    class="inline-flex items-center gap-2 px-3 py-1.5 rounded-md border transition"
    :class="[
      'border-(--tai-border-mine)',
      'bg-(--tai-accent-soft)',
      'hover:bg-(--tai-accent-soft)'
    ]"
    aria-label="Партнёр Битрикс24"
  >
    <span class="text-(--tai-accent) font-bold text-[14px] leading-none">Битрикс24</span>
    <span class="text-[10px] uppercase tracking-[0.14em] font-semibold text-(--tai-text-2)">Партнёр</span>
  </a>
</template>
