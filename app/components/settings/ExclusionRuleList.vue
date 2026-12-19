<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import { splitRuleInput } from '~/utils/exclusionInput'
import { groupAccountForDisplay } from '~/utils/accountGroups'

// Список правил исключения чипами (#798) — замена построчному полю. Формат хранения прежний:
// массив строк, тот же, что давал `parseRuleLines` из текстового поля.
// ⚠ И добавление, и удаление ПОДТВЕРЖДАЮТСЯ: правило меняет, что попадёт в CRM, а последствия
// неочевидны — удалённое правило вернёт операции в CRM и в чат со следующего опроса, добавленное
// перестанет переносить новые, но НЕ уберёт уже записанное (это делает «Очистка»).
// ⚠ Подтверждение только клиентское: сохраняет по-прежнему общая кнопка формы.
// ⚠ Фокус: всплывашка `B24Popover` открывается от своего триггера и возвращает фокус ему же; после
// удаления чипа (триггер исчез) фокус уводим на кнопку добавления, а не в начало страницы.
const props = defineProps<{
  label: string
  hint: string
  placeholder: string
  addLabel: string
  /** Существительное для текста подтверждения: «счёт», «слово». */
  noun: string
  mono?: boolean
  /** Как резать вставленный текст: счета — по запятым, точкам с запятой, пробелам и строкам;
   *  фразы — только по строкам и точкам с запятой (в них есть пробелы). */
  split: 'account' | 'phrase'
  testid: string
}>()
const model = defineModel<string[]>({ default: () => [] })

/** Подпись чипа: счета — группами по четыре (только показ, хранится как было, #811). */
function chipText(rule: string): string {
  return props.split === 'account' ? groupAccountForDisplay(rule) : rule
}

const removing = ref<string | null>(null)
function askRemove(rule: string, open: boolean) {
  removing.value = open ? rule : null
}
/** Обёртка поля ввода и кнопки добавления: фокус после удаления/добавления — в поле. */
const addBtn = ref<HTMLElement | null>(null)
async function focusInput() {
  await nextTick()
  addBtn.value?.querySelector<HTMLElement>('input')?.focus()
}
/** Изменение модели этим компонентом — не повод стирать черновик (см. watch ниже). */
let localChange = false
function setModel(v: string[]) {
  localChange = true
  model.value = v
}
async function confirmRemove(rule: string) {
  setModel(model.value.filter(r => r !== rule))
  removing.value = null
  await focusInput()
}

const draft = ref('')
const adding = ref(false)
/** Что добавится: та же нормализация, что у прежнего текстового поля (обрезка, без пустых и дублей). */
function draftRules(): string[] {
  return splitRuleInput(draft.value, props.split).filter(r => !model.value.includes(r))
}
function askAdd() {
  if (draftRules().length) adding.value = true
}
async function confirmAdd() {
  setModel([...model.value, ...draftRules()])
  draft.value = ''
  adding.value = false
  await focusInput()
}
// Несохранённый черновик в поле сбрасывается, когда список сменился СНАРУЖИ — «Отмена» или
// перечитывание настроек: раздел живёт под `KeepAlive`, и иначе отменённый ввод пережил бы отмену.
watch(model, () => {
  if (localChange) {
    localChange = false
    return
  }
  draft.value = ''
  adding.value = false
  removing.value = null
})
</script>

<template>
  <div
    class="space-y-2"
    :data-testid="testid"
  >
    <div>
      <div class="text-lg font-medium">
        {{ label }}
      </div>
      <p class="text-base text-(--ui-color-base-3)">
        {{ hint }} Можно по одному или через {{ split === 'account' ? 'запятую' : 'точку с запятой' }}.
      </p>
    </div>
    <!-- Чипы и поле ввода — в ОДНОЙ строке (#811, макет v2): поле продолжает ряд правил. -->
    <div class="flex flex-wrap items-center gap-2">
      <ul
        v-if="model.length"
        class="flex flex-wrap gap-2"
        :aria-label="label"
      >
        <li
          v-for="rule in model"
          :key="rule"
          class="flex min-w-0 max-w-full items-center gap-1 rounded-md bg-(--ui-color-design-tinted-na-bg) ps-2 text-base"
          :data-testid="`${testid}-chip`"
        >
          <span
            class="min-w-0 break-all"
            :class="mono ? 'font-mono' : ''"
          >{{ chipText(rule) }}</span>
          <B24Popover
            :open="removing === rule"
            :content="{ collisionPadding: 16 }"
            :b24ui="{ content: 'border border-(--ui-color-base-5) shadow-lg' }"
            @update:open="(v: boolean) => askRemove(rule, v)"
          >
            <B24Button
              label="✕"
              :aria-label="`Убрать из исключений: ${rule}`"
              color="air-tertiary-no-accent"
              size="xs"
              class="min-h-11 min-w-11 justify-center sm:min-h-0 sm:min-w-0"
              :data-testid="`${testid}-remove`"
            />
            <template #content>
              <div
                class="max-w-72 space-y-2 p-3 text-lg"
                :data-testid="`${testid}-remove-confirm`"
              >
                <p class="font-semibold">
                  Убрать из исключений?
                </p>
                <p class="text-base text-(--ui-color-base-3)">
                  Операции с «{{ rule }}» перестанут пропускаться: со следующего опроса или загрузки
                  файла они могут снова попасть в CRM.
                </p>
                <div class="flex justify-end gap-2">
                  <B24Button
                    label="Отмена"
                    color="air-tertiary-no-accent"
                    size="sm"
                    class="min-h-11 sm:min-h-0"
                    :data-testid="`${testid}-remove-cancel`"
                    @click="removing = null"
                  />
                  <B24Button
                    label="Убрать"
                    color="air-primary-alert"
                    size="sm"
                    class="min-h-11 sm:min-h-0"
                    :data-testid="`${testid}-remove-ok`"
                    @click="confirmRemove(rule)"
                  />
                </div>
              </div>
            </template>
          </B24Popover>
        </li>
      </ul>
      <div
        ref="addBtn"
        class="flex flex-wrap items-center gap-2"
      >
        <B24Input
          v-model="draft"
          :placeholder="placeholder"
          class="min-w-40 flex-1 sm:w-64 sm:flex-none"
          :class="mono ? 'font-mono text-base' : 'text-base'"
          :aria-label="`${label}: новое правило`"
          @keydown.enter.prevent="askAdd"
        />
        <B24Popover
          :open="adding"
          :content="{ collisionPadding: 16 }"
          :b24ui="{ content: 'border border-(--ui-color-base-5) shadow-lg' }"
          @update:open="(v: boolean) => { if (!v) adding = false }"
        >
          <B24Button
            :label="addLabel"
            color="air-secondary-accent"
            size="sm"
            class="min-h-11 sm:min-h-0"
            :data-testid="`${testid}-add`"
            @click="askAdd"
          />
          <template #content>
            <div
              class="max-w-72 space-y-2 p-3 text-lg"
              :data-testid="`${testid}-add-confirm`"
            >
              <p class="font-semibold">
                Добавить {{ noun }} в исключения?
              </p>
              <p class="text-base text-(--ui-color-base-3)">
                Новые такие операции не пойдут в CRM. Уже записанные дела останутся — их убирает
                раздел «Очистка».
              </p>
              <div class="flex justify-end gap-2">
                <B24Button
                  label="Отмена"
                  color="air-tertiary-no-accent"
                  size="sm"
                  class="min-h-11 sm:min-h-0"
                  :data-testid="`${testid}-add-cancel`"
                  @click="adding = false"
                />
                <B24Button
                  label="Добавить"
                  color="air-primary"
                  size="sm"
                  class="min-h-11 sm:min-h-0"
                  :data-testid="`${testid}-add-ok`"
                  @click="confirmAdd"
                />
              </div>
            </div>
          </template>
        </B24Popover>
      </div>
    </div>
  </div>
</template>
