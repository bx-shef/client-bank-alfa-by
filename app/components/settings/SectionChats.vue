<script setup lang="ts">
import { computed } from 'vue'
import { useChatSettings } from '~/composables/useChatSettings'
import type { OperationDirection } from '~/types/statement'

// Раздел «Уведомления в чат» (#530): чат уведомлений, чат расходов, направления, чат ошибок.

const { settings, notifyOption, errorOption, debitOption, chatFetcher } = useChatSettings()

// Переключатели направлений — get/set поверх массива правил.
function directionModel(d: OperationDirection) {
  return computed<boolean>({
    get: () => (settings.chat.rules.directions ?? []).includes(d),
    set: (on) => {
      const set = new Set(settings.chat.rules.directions ?? [])
      if (on) set.add(d)
      else set.delete(d)
      settings.chat.rules.directions = [...set]
    }
  })
}
const notifyCredit = directionModel('credit')
const notifyDebit = directionModel('debit')
</script>

<template>
  <div class="space-y-4">
    <!-- ⚠ Это ГЕЙТ ЗАГРУЗКИ, а не фильтр оповещения (#44). Снятая галка означает, что операция не
         попадёт в CRM вовсе: ни дела, ни записи в смарт-процессе, ни сообщения в чат, ни строки в
         статистике. Подписи обязаны это говорить: прежде они звучали как «о чём писать в чат», и
         человек, снявший галку, не ожидал, что расходы перестанут переноситься.
         Карточки — по смыслу (#798): «что переносить» отдельно от «куда писать». -->
    <SettingsGroup
      title="Что переносить в CRM"
      hint="Выключенное направление не загружается совсем: ни дела, ни записи в смарт-процессе, ни сообщения в чат, ни строки в статистике. Действует на будущие операции всех банков и счетов; уже записанное остаётся в CRM."
    >
      <div class="space-y-3">
        <B24Switch
          v-model="notifyCredit"
          label="Приходы"
          description="переносить поступления на счёт"
          data-testid="notify-credit"
        />
        <B24Switch
          v-model="notifyDebit"
          label="Расходы"
          description="переносить списания со счёта"
          data-testid="notify-debit"
        />
      </div>
    </SettingsGroup>

    <SettingsGroup
      title="Куда писать в чат"
      hint="Поиск по названию чата, от 3 букв."
    >
      <SettingsRow
        label="Приходы — чат уведомлений"
        description="Уведомления о поступлениях на счёт."
      >
        <AsyncSearchSelect
          v-model="settings.chat.dialogId"
          :fetcher="chatFetcher"
          :selected-option="notifyOption"
          clearable
          placeholder="Начните вводить название чата"
          data-testid="notify-chat"
          @update:selected-option="(o: any) => (settings.chat.title = o?.label as string | undefined)"
        />
      </SettingsRow>
      <SettingsRow
        label="Расходы"
        description="Для общего чата выберите тот же чат, что и для приходов."
      >
        <AsyncSearchSelect
          v-model="settings.debitChat.dialogId"
          :fetcher="chatFetcher"
          :selected-option="debitOption"
          clearable
          placeholder="Выберите чат расходов"
          data-testid="debit-chat"
          @update:selected-option="(o: any) => (settings.debitChat.title = o?.label as string | undefined)"
        />
      </SettingsRow>
      <B24Alert
        v-if="notifyDebit && !settings.debitChat.dialogId"
        color="air-primary-warning"
        title="Чат расходов не выбран"
        description="Расходы попадут в CRM без уведомлений в чат."
        data-testid="debit-chat-missing"
      />
      <SettingsRow
        label="Ошибки"
        description="Чат ошибок импорта: сбои обработки и неопознанные платежи. Приложение пишет от своего имени."
      >
        <AsyncSearchSelect
          v-model="settings.errorChat.dialogId"
          :fetcher="chatFetcher"
          :selected-option="errorOption"
          clearable
          placeholder="Начните вводить название чата"
          data-testid="error-chat"
          @update:selected-option="(o: any) => (settings.errorChat.title = o?.label as string | undefined)"
        />
      </SettingsRow>
    </SettingsGroup>
  </div>
</template>
