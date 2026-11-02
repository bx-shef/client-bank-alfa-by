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
      <!-- Подписи по макету v2 (#811) — «Приходы / Расходы / Ошибки» — и это честно ровно потому,
           что модель такая и есть: чат уведомлений получает приходы (и расходы, пока чат расходов
           пуст), чат расходов необязателен, чат ошибок отдельный. Описания называют запасное
           поведение, иначе «Приходы». Подпись несёт и «чат уведомлений» — так это поле называют экран
           готовности и баннер на /app, админ должен узнать одно поле по обоим названиям. Иначе «Приходы» читались бы как «только приходы, расходы — никуда». Очистка
           выбора — штатный крестик `clearable` у каждого поля. -->
      <SettingsRow
        label="Приходы — чат уведомлений"
        description="Сюда же расходы, если чат расходов не выбран."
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
      <!-- Отдельный чат расходов (решение владельца 2026-10-08). Необязательный: пустой значит
           «расходы туда же, куда приходы», поэтому прежние настройки работают как раньше. -->
      <SettingsRow
        label="Расходы"
        description="Необязательно. Пусто — расходы идут в чат приходов."
      >
        <AsyncSearchSelect
          v-model="settings.debitChat.dialogId"
          :fetcher="chatFetcher"
          :selected-option="debitOption"
          clearable
          placeholder="Тот же чат, что для уведомлений"
          data-testid="debit-chat"
          @update:selected-option="(o: any) => (settings.debitChat.title = o?.label as string | undefined)"
        />
      </SettingsRow>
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
