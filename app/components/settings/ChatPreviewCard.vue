<script setup lang="ts">
import { computed } from 'vue'
import { useChatSettings } from '~/composables/useChatSettings'
import { notifyDialogFor } from '~/utils/settings'
import { MOCK_STATEMENT } from '~/utils/mockStatement'
import { isExcludedOperation, shouldImportOperation } from '~/utils/statement'

// Живой предпросмотр правил чата — главная обратная связь настроек: единственное место, где видно
// последствия правил ДО сохранения.
//
// Адрес чата определяет уведомление, а исключения и направления — запись в CRM.
// ⚠ Причина «не импортируется» при этом РАЗНАЯ, и она называется: список исключений (плательщик)
// или выключенное направление (вид операции). Чинятся они в разных полях этой же формы, поэтому
// свести их в одну подпись — значит отправить человека искать не там.
//
// ⚠ Блок однажды уже был потерян при перестройке вёрстки, и вместе с ним умерли восемь тестов. Без
// него «Приходы/Расходы» и «Исключения» — три поля, эффект которых узнаёшь на живых платежах.

const { settings } = useChatSettings()

const preview = computed(() =>
  MOCK_STATEMENT.items.map(item => ({
    item,
    excluded: isExcludedOperation(item, settings.chat.rules),
    hasChat: !!notifyDialogFor(item.direction, settings),
    imported: shouldImportOperation(item, settings.chat.rules)
  }))
)
const importedCount = computed(() => preview.value.filter(r => r.imported).length)
/** Не импортируется ПО ЛЮБОЙ причине — и по исключениям, и по выключенному направлению (#44). */
const droppedCount = computed(() => preview.value.filter(r => !r.imported).length)
const previewSummary = computed(() => {
  const sent = preview.value.filter(r => r.imported && r.hasChat).length
  const base = `В чат попадёт ${sent} из ${preview.value.length} операций`
  return droppedCount.value > 0 ? `${base}, ${droppedCount.value} — не импортируется` : base
})
</script>

<template>
  <B24Card>
    <template #header>
      <h2 class="font-semibold">
        Что попадёт в чат
      </h2>
    </template>

    <p
      class="mb-3 text-lg text-(--ui-color-base-3)"
      aria-live="polite"
      data-testid="preview-summary"
    >
      {{ previewSummary }}
    </p>

    <!-- ⚠ Текст говорит про ПЕРЕНОС, а не только про чат (#44): при текущих правилах операция не
         попадёт ни в CRM, ни в чат, и обещать «просто не будет сообщений» — неправда. -->
    <B24Alert
      v-if="importedCount === 0"
      color="air-primary-warning"
      description="При текущих правилах ни одна операция не будет перенесена в CRM — и в чат ничего не попадёт."
    />

    <ul
      data-testid="preview-list"
      class="space-y-2"
    >
      <li
        v-for="row in preview"
        :key="row.item.docId"
        class="flex items-center justify-between gap-3 text-lg"
      >
        <span class="truncate">{{ row.item.counterparty.name }}</span>
        <B24Badge
          :label="row.imported ? (row.hasChat ? '→ в чат' : 'в CRM без чата') : row.excluded ? 'исключена' : 'направление выключено'"
          :color="row.imported ? 'air-primary-success' : 'air-primary-alert'"
          size="sm"
          class="shrink-0"
        />
      </li>
    </ul>
  </B24Card>
</template>
