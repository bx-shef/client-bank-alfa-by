<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useChatSettings } from '~/composables/useChatSettings'
import { B24_PAYMENT_TRIGGER } from '~/config/b24'
import { isCanonicalTriggerCode, triggerCodeError } from '~/utils/triggerCodeSwitch'

// Раздел «Авто-проведение оплат» (#530): мутационный гейт §2.

const { settings } = useChatSettings()

// Стадия оплаченного счёта: простая строка поверх необязательного вложенного поля. Пусто ⇒ ключ
// удаляем, чтобы сохранённый блоб оставался минимальным (сервер читает это как «стадию не трогаем»).
const invoicePaidStageModel = computed<string>({
  get: () => settings.allocation.invoicePaidStageId ?? '',
  set: (v) => {
    const s = v.trim()
    if (s) settings.allocation.invoicePaidStageId = s
    else delete settings.allocation.invoicePaidStageId
  }
})

// Код триггера (#79) — свободным полем «Дополнительно» (свой код на своё правило). Пусто ⇒ ключ
// удалён ⇒ гейт воркера `autoDistribute && triggerCode` выключен.
const triggerCodeModel = computed<string>({
  get: () => settings.allocation.triggerCode ?? '',
  set: (v) => {
    const s = v.trim()
    if (s) settings.allocation.triggerCode = s
    else delete settings.allocation.triggerCode
  }
})
const paymentTrigger = B24_PAYMENT_TRIGGER

// Переключатель «Сигнал роботам» (#798) вместо поля кода: включён ⇔ код равен КАНОНИЧЕСКОМУ.
// ⚠ Свой код показывает переключатель ВЫКЛЮЧЕННЫМ, а «Дополнительно» — раскрытым: переключатель
// говорит про наш триггер, и «включено» на чужом коде было бы неправдой. Включение заменяет свой
// код каноническим (это и есть «сигнал нашему триггеру»); выключение удаляет код.
// ⚠ Включение поверх СВОЕГО кода молча его не заменяет: спрашиваем «Заменить / Оставить свой»
// (`confirmReplace`). Заменённый свой код помним до конца сессии и возвращаем при выключении —
// иначе один случайный клик стирал бы настройку, которую админ вписывал руками.
const hasCustomCode = computed(() =>
  !!settings.allocation.triggerCode && !isCanonicalTriggerCode(settings.allocation.triggerCode))
const confirmReplace = ref(false)
const replacedCustom = ref<string | null>(null)
const signalModel = computed<boolean>({
  get: () => isCanonicalTriggerCode(settings.allocation.triggerCode),
  set: (on) => {
    if (on) {
      if (hasCustomCode.value) {
        confirmReplace.value = true
        return
      }
      settings.allocation.triggerCode = paymentTrigger.code
      return
    }
    if (replacedCustom.value) settings.allocation.triggerCode = replacedCustom.value
    else delete settings.allocation.triggerCode
    replacedCustom.value = null
  }
})
function doReplace() {
  replacedCustom.value = settings.allocation.triggerCode ?? null
  settings.allocation.triggerCode = paymentTrigger.code
  confirmReplace.value = false
}
// Свой код ⇒ «Дополнительно» раскрыто. Следим за признаком, а не читаем его один раз при
// монтировании: раздел живёт под `KeepAlive`, и «Отмена» или перечитывание настроек меняют код без
// повторного монтирования.
const advancedOpen = ref(false)
watch(hasCustomCode, (v) => {
  if (v) advancedOpen.value = true
  else confirmReplace.value = false
}, { immediate: true })
const codeError = computed(() => triggerCodeError(settings.allocation.triggerCode))
</script>

<template>
  <div class="space-y-4">
    <B24Alert
      v-if="settings.autoDistribute"
      color="air-primary-warning"
      title="Приложение будет изменять данные в CRM"
      description="При включённой опции приложение само проводит однозначно распознанные оплаты. Если не уверены — оставьте выключенным: тогда приложение только фиксирует, к чему относится платёж, ничего не меняя в портале."
      data-testid="auto-distribute-warning"
    />
    <B24Card>
      <B24Switch
        v-model="settings.autoDistribute"
        label="Автоматически отмечать оплату в CRM"
        description="Платёж однозначно распознан по номеру — оплата помечается «оплачено», счёт уходит на оплаченную стадию."
        data-testid="auto-distribute"
      />
      <template v-if="settings.autoDistribute">
        <div class="mt-3">
          <SettingsRow
            label="Стадия оплаченного счёта"
            description="Напр. DT31_11:P. Пусто — стадию счёта не меняем."
          >
            <B24Input
              v-model="invoicePaidStageModel"
              placeholder="DT31_11:P"
              class="w-full font-mono text-base"
              data-testid="invoice-paid-stage"
            />
          </SettingsRow>
        </div>
        <div
          class="mt-3 space-y-3 border-t border-(--ui-color-design-tinted-na-stroke) pt-3"
          data-testid="trigger-code-field"
        >
          <B24Switch
            v-model="signalModel"
            label="Сигнал роботам «Платёж получен»"
            description="Когда оплата найдена в сделке или смарт-процессе, приложение запускает триггер. Что делать дальше — решают ваши роботы."
            data-testid="trigger-signal"
          />
          <div
            v-if="confirmReplace"
            class="space-y-2 rounded-md border border-(--ui-color-design-tinted-na-stroke) p-3 text-base"
            role="alert"
            data-testid="trigger-replace-confirm"
          >
            <p>
              Сейчас задан свой код «{{ settings.allocation.triggerCode }}». Заменить его на
              «{{ paymentTrigger.code }}»? Выключив сигнал, вы вернёте свой код.
            </p>
            <div class="flex flex-wrap gap-2">
              <B24Button
                label="Заменить"
                color="air-primary"
                size="sm"
                class="min-h-11 sm:min-h-0"
                data-testid="trigger-replace-ok"
                @click="doReplace"
              />
              <B24Button
                label="Оставить свой"
                color="air-tertiary-no-accent"
                size="sm"
                class="min-h-11 sm:min-h-0"
                data-testid="trigger-replace-cancel"
                @click="confirmReplace = false"
              />
            </div>
          </div>
          <!-- ⚠ Зарегистрирован ли триггер на портале, интерфейс не знает (регистрация идёт на
               установке, best-effort, и её исход сюда не доезжает) — поэтому не выдумываем бейдж,
               а говорим, где проверить. -->
          <div class="rounded-md border border-(--ui-color-design-tinted-na-stroke) p-3 text-base">
            <p class="text-(--ui-color-base-3)">
              Приложение регистрирует триггер «{{ paymentTrigger.name }}» при установке. Проверить
              можно в роботах: он должен быть в списке триггеров.
            </p>
            <ol class="mt-2 list-decimal space-y-1 ps-5">
              <li>Откройте CRM → Сделки (или смарт-процесс) → Роботы и триггеры.</li>
              <li>Добавьте триггер «{{ paymentTrigger.name }}» на нужную стадию.</li>
              <li>
                При следующей найденной оплате приложение подаст сигнал. Сам триггер только переводит
                стадию — что произойдёт дальше, зависит от роботов на этой стадии.
              </li>
            </ol>
          </div>
          <B24Collapsible
            v-model:open="advancedOpen"
            :unmount-on-hide="false"
          >
            <B24Button
              color="air-tertiary-no-accent"
              size="sm"
              class="min-h-11 sm:min-h-0"
              data-testid="trigger-advanced"
            >
              Дополнительно: свой код триггера
              <span aria-hidden="true">{{ advancedOpen ? '▴' : '▾' }}</span>
            </B24Button>
            <template #content>
              <div class="pt-2">
                <SettingsRow
                  label="Код триггера"
                  :description="`Канонический — ${paymentTrigger.code}. Свой код — для своего триггера; переключатель выше тогда выключен.`"
                >
                  <B24Input
                    v-model="triggerCodeModel"
                    :placeholder="paymentTrigger.code"
                    class="w-full font-mono text-base"
                    :aria-invalid="codeError ? true : undefined"
                    data-testid="trigger-code"
                  />
                </SettingsRow>
                <p
                  v-if="codeError"
                  class="text-base text-(--tai-danger)"
                  role="alert"
                  data-testid="trigger-code-error"
                >
                  {{ codeError }}
                </p>
                <p
                  v-else-if="hasCustomCode"
                  class="text-base text-(--ui-color-base-3)"
                  data-testid="trigger-code-custom"
                >
                  Задан свой код — сигнал пойдёт в него, а не в «{{ paymentTrigger.name }}».
                </p>
              </div>
            </template>
          </B24Collapsible>
        </div>
      </template>
    </B24Card>
    <SettingsActivitySettingsCard />
  </div>
</template>
