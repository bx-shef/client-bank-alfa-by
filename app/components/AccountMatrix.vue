<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import {
  bankSideIncomplete, type MatrixCompany, matrixIsClean, matrixProblems, matrixStateLabel, providerErrorDescription,
  uncheckedNumbers, type MatrixRow
} from '~/utils/bankAccountMatrix'
import type { MatrixProviderStatus } from '~/composables/useBankMatrix'
import { BANK_LABELS } from '~/utils/bankLabels'
import { pluralRu } from '~/utils/importStatus'
import { useRequisiteFix } from '~/composables/useRequisiteFix'
import { usePortalSlider } from '~/composables/usePortalSlider'

// «Наш счёт ↔ счёт в банке» (#494) — the screen that answers «почему платежи не приземляются».
//
// The first live run produced «117 обработано, 0 создано» with a perfectly healthy transport: the
// account number typed at connect time did not match the requisite in CRM. Nothing anywhere said
// so. This block puts both sides next to each other, so a mismatch is visible before the first
// statement arrives instead of being inferred from a counter afterwards.
//
// ⚠ WHY WORKING ROWS ARE COLLAPSED, NOT HIDDEN. A screen that lists everything buries the one line
// that matters; a screen that shows only problems makes the admin doubt it ran at all. So problems
// render as full rows with an instruction, and matches collapse into one quiet line of counting.
//
// PRESENTATIONAL ON PURPOSE: the data comes from the parent card, which shares ONE `/api/bank/matrix`
// call with the connected-accounts list above (that list turns the bank side into pickable chips).
// Fetching here as well would ask the bank twice per render and could show the two blocks
// disagreeing with each other.

const props = defineProps<{
  rows: MatrixRow[]
  providers: MatrixProviderStatus[]
  loading: boolean
  loaded: boolean
  error: string
  /** «Мои компании» с реквизитами — варианты для «Добавить в CRM» (#799). */
  companies?: MatrixCompany[]
}>()

const emit = defineEmits<{ fixed: [] }>()

// ─── Исправление в CRM (#799) ────────────────────────────────────────────────────────────────
// ⚠ ЗАПИСЬ В CRM КЛИЕНТА — только после ЯВНОГО «Записать» (решение владельца 2026-11-01). Каждое
// действие двухшаговое: кнопка открывает подтверждение, называющее номер и компанию, и лишь
// второе нажатие уходит на сервер. «Отмена» не отправляет ничего. Сервер всё равно проверяет
// сам — номер, принадлежность реквизита и что банк этот номер называет.
const fix = useRequisiteFix()
const slider = usePortalSlider()
/** Строка, для которой открыто подтверждение/форма. */
const activeKey = ref('')
/** `add`: шаг формы — сначала выбор, затем подтверждение. */
const addConfirm = ref(false)
const addForm = reactive({ companyId: '', requisiteId: '', name: '' })
/** Исправленные строки: после перечитывания строка уходит из расхождений, итог показываем отдельно. */
const fixedNotes = ref<Array<{ number: string, companyId: string }>>([])

function rowKey(r: MatrixRow): string {
  return `${r.state}|${r.crm?.number ?? ''}|${r.bank?.number ?? ''}`
}
const companyOptions = computed(() => (props.companies ?? []).map(c => ({ label: c.title || `Компания #${c.companyId}`, value: c.companyId })))
const requisiteOptions = computed(() => {
  const c = (props.companies ?? []).find(x => x.companyId === addForm.companyId)
  return (c?.requisites ?? []).map(r => ({ label: r.name || `Реквизит #${r.id}`, value: r.id }))
})
const addCompanyTitle = computed(() => companyOptions.value.find(o => o.value === addForm.companyId)?.label ?? '')

function canUpdate(r: MatrixRow): boolean {
  return r.state === 'looks-same' && !!r.crm?.bankDetailId && !!r.bank?.number
}
function canAdd(r: MatrixRow): boolean {
  return r.state === 'bank-only' && !!r.bank?.number
}
function openAction(r: MatrixRow): void {
  activeKey.value = rowKey(r)
  addConfirm.value = false
  fix.error.value = ''
  const first = props.companies?.[0]
  addForm.companyId = first?.companyId ?? ''
  addForm.requisiteId = first?.requisites[0]?.id ?? ''
  addForm.name = ''
}
function cancelAction(): void {
  activeKey.value = ''
  addConfirm.value = false
  fix.error.value = ''
}
function onCompanyChange(v: string): void {
  addForm.companyId = v
  addForm.requisiteId = (props.companies ?? []).find(c => c.companyId === v)?.requisites[0]?.id ?? ''
}
async function confirmUpdate(r: MatrixRow): Promise<void> {
  if (fix.busy.value || !canUpdate(r)) return
  const companyId = await fix.submit({ action: 'update', account: r.bank!.number, bankDetailId: r.crm!.bankDetailId! })
  if (companyId === null) return
  fixedNotes.value.push({ number: r.bank!.number, companyId: companyId || r.crm!.companyId })
  activeKey.value = ''
  emit('fixed')
}
async function confirmAdd(r: MatrixRow): Promise<void> {
  if (fix.busy.value || !canAdd(r) || !addForm.requisiteId) return
  const companyId = await fix.submit({ action: 'add', account: r.bank!.number, requisiteId: addForm.requisiteId, name: addForm.name })
  if (companyId === null) return
  fixedNotes.value.push({ number: r.bank!.number, companyId: companyId || addForm.companyId })
  activeKey.value = ''
  addConfirm.value = false
  emit('fixed')
}
function companyPath(id: string): string {
  return `/crm/company/details/${id}/`
}
async function openCompany(e: MouseEvent, id: string): Promise<void> {
  // Внутри портала — слайдер поверх, снаружи — обычная ссылка (если адрес известен).
  if (!slider.inFrame()) return
  e.preventDefault()
  await slider.openPath(companyPath(id))
}

const clean = computed(() => matrixIsClean(props.rows))
// ⚠ НЕ `state !== 'matched'`: строка `unchecked` означает «банк не ответил, мы не спрашивали», и в
// списке проблем она предлагала бы чинить исправный реквизит — ровно то, от чего этот экран лечит.
const problems = computed(() => matrixProblems(props.rows))
const unchecked = computed(() => props.rows.filter(r => r.state === 'unchecked'))

// ⚠ Непроверенные СВОРАЧИВАЕМ в абзац, а не рисуем карточками: инструкции у них нет — чинить
// нечего, — а полный список карточек на исправном портале читался бы как авария. При этом в счётчик
// «сходятся» они тоже не попадают: за них мы не ручаемся.
//
// ⚠ НО НОМЕРА НАЗЫВАЕМ. Первая редакция сворачивала их в голое число, и это был тот же дефект,
// вывернутый наизнанку: отказ банка бывает ПОСТОЯННЫМ (мёртвый грант, банк не настроен на этом
// сервере), и тогда счёт исчезал с экрана НАВСЕГДА. Ровно так спрятался бы реквизит с опечаткой,
// ради которого экран и написан («117 обработано, 0 создано»): второй банк молчит вечно, первый
// счёт не назвал, а экран сообщает «проверить не удалось» и не показывает, ЧТО именно.
//
// ⚠ Пояснение берётся из подписи состояния, а не пишется здесь вторым текстом: иначе юнит-тест
// сторожил бы строку, которой админ не видит, а видел бы админ строку, которую не сторожит никто
// (находка ревью).
const uncheckedNote = computed(() => {
  const n = unchecked.value.length
  const { shown, more } = uncheckedNumbers(props.rows)
  const tail = more ? `${shown.join(', ')} и ещё ${more}` : shown.join(', ')
  const which = tail ? ` (${tail})` : ''
  return `${n} ${pluralRu(n, ['счёт', 'счёта', 'счетов'])} проверить не удалось${which}. `
    + matrixStateLabel('unchecked').hint
})

// ⚠ Было «Остальные 1 — сходятся»: при одной строке фраза читается как обрывок и выглядит
// ошибкой склонения (замечание владельца). Считаем словами и склоняем общим `pluralRu` — тем же,
// что и везде, а не ручным `=== 1` в шаблоне: ручной суррогат уже давал «5 портала(ов)».
const matchedCount = computed(() => props.rows.filter(r => r.state === 'matched').length)
const matchedNote = computed(() => {
  // ⚠ Считаем `matched`, а НЕ «всё, что не проблема»: прежняя арифметика (`длина минус проблемы`)
  // засчитала бы `unchecked` в «сходятся», то есть поручилась бы за строки, которых никто не
  // проверял, — тем же способом, каким `crm-only` уверенно врал про молчащий банк.
  const n = matchedCount.value
  return n === 1
    ? 'Ещё один счёт сходится.'
    : `Ещё ${n} ${pluralRu(n, ['счёт сходится', 'счёта сходятся', 'счетов сходятся'])}.`
})
const providerErrors = computed(() => props.providers.filter(p => p.error))
/** Хотя бы один подключённый банк в этот прогон не ответил — сторона банка НЕПОЛНА.
 *  ⚠ ТЕМ ЖЕ предикатом, что и на сервере (`bankIncomplete` в `bankMatrix.ts`): написанные порознь,
 *  строки и надпись над ними однажды описали бы разные миры. */
const bankSilent = computed(() => bankSideIncomplete(props.providers))

// ⚠ Те же два over-claim'а, что и в строках, только в сводках. Молчащий банк мог держать счёт,
// которого нет в реквизитах (`bank-only` — самая дорогая строка экрана), а мы бы уже написали
// «всё сходится» / «ни один банк не сообщил о своих». Утверждение о ПОЛНОТЕ мы вправе делать
// только когда ответили все, поэтому обе сводки в этом случае говорят про неполноту вслух.
const cleanNote = computed(() => bankSilent.value
  ? `Расхождений не найдено: ${props.rows.length}. Но один из банков сейчас не ответил — его `
  + 'счета в сверку не вошли. Повторите через несколько секунд.'
  : `Всё сходится: ${props.rows.length} — счета в реквизитах совпадают с тем, что отдаёт банк.`)
const emptyNote = computed(() => bankSilent.value
  ? 'В реквизитах «моих компаний» нет расчётных счетов, а банк сейчас не ответил, какие счета '
  + 'покрывает согласие. Добавьте счёт в реквизиты своей компании и повторите сверку.'
  : 'Сверять пока нечего: в реквизитах «моих компаний» нет расчётных счетов, и ни один банк не '
    + 'сообщил о своих. Добавьте счёт в реквизиты своей компании и подключите банк.')

function providerLabel(id: string): string {
  return BANK_LABELS[id as keyof typeof BANK_LABELS] ?? id
}

/** Colour follows severity, not decoration: `bank-only` money lands nowhere, `looks-same` looks
 *  correct and is not, `crm-only` is often perfectly fine (another bank, not connected yet). */
function stateColor(state: MatrixRow['state']) {
  if (state === 'bank-only') return 'air-primary-alert' as const
  if (state === 'looks-same') return 'air-primary-warning' as const
  return 'air-secondary-accent' as const
}
</script>

<template>
  <section
    class="space-y-3"
    data-testid="account-matrix"
  >
    <div class="flex items-baseline gap-3 flex-wrap">
      <h3 class="text-sm font-semibold">
        Сверка счетов: CRM ↔ банк
      </h3>
      <!-- ⚠ Самый частый вопрос («почему дела в моей компании») отвечается именно этим экраном, и
           ссылка обязана быть ЗДЕСЬ: в общем оглавлении справки её ищет тот, кто уже догадался,
           что смотреть надо сюда. -->
      <HelpLink
        anchor="my-company"
        label="Почему дела попадают в «мою компанию»?"
      />
      <!-- Счётчики-пилюли (#797): «сходятся / расходятся» — сводка до чтения строк. -->
      <span
        v-if="loaded && rows.length"
        class="ms-auto flex gap-2"
        data-testid="matrix-pills"
      >
        <B24Badge
          color="air-primary-success"
          size="sm"
          :label="`сходятся ${matchedCount}`"
        />
        <B24Badge
          v-if="problems.length"
          color="air-primary-warning"
          size="sm"
          :label="`расходятся ${problems.length}`"
        />
      </span>
    </div>

    <p
      v-if="loading && !loaded"
      class="text-sm text-(--ui-color-base-3)"
      role="status"
      aria-live="polite"
    >
      Сверяем…
    </p>

    <div
      role="alert"
      aria-live="assertive"
    >
      <B24Alert
        v-if="error"
        color="air-primary-alert"
        :description="error"
        data-testid="matrix-error"
      />
    </div>

    <!-- Отказ конкретного банка показываем ОТДЕЛЬНО от строк: пустой ответ из-за сбоя нельзя
         рисовать как «банк не отдаёт ни одного счёта» — админ пойдёт править исправные реквизиты. -->
    <B24Alert
      v-for="p in providerErrors"
      :key="p.provider"
      color="air-primary-warning"
      :description="providerErrorDescription(providerLabel(p.provider), { error: p.error!, asked: p.asked, failed: p.failed })"
      :data-testid="`matrix-provider-error-${p.provider}`"
    />

    <p
      v-if="loaded && !rows.length && !error"
      class="text-sm text-(--ui-color-base-3)"
      data-testid="matrix-empty"
    >
      {{ emptyNote }}
    </p>

    <!-- ⚠ Зелёный — только когда ответили ВСЕ банки: цвет здесь читается как «можно не смотреть». -->
    <p
      v-else-if="loaded && clean && rows.length"
      :class="bankSilent ? 'text-(--ui-color-base-3)' : 'text-(--ui-color-accent-main-success)'"
      class="text-sm"
      data-testid="matrix-clean"
    >
      {{ cleanNote }}
    </p>

    <!-- Итог записи в CRM (#799): строка после перечитывания уходит из расхождений. -->
    <p
      v-for="n in fixedNotes"
      :key="n.number"
      class="text-sm"
      data-testid="matrix-fixed"
    >
      <span class="font-mono break-all">{{ n.number }}</span> — исправлено в CRM.
      <a
        v-if="n.companyId"
        :href="slider.resolveUrl(companyPath(n.companyId)) ?? undefined"
        target="_blank"
        rel="noopener"
        class="underline"
        data-testid="matrix-fixed-open"
        @click="openCompany($event, n.companyId)"
      >Открыть реквизит ↗</a>
    </p>

    <!-- Таблица с колонкой «Что сделать» (#797). На 390 px шапка прячется, а строка складывается в
         карточку (подписи колонок — внутри ячеек), иначе 28-значные номера дали бы горизонтальную
         прокрутку. Исправление — двухшаговое, с подтверждением (#799). -->
    <table
      v-if="problems.length"
      role="table"
      class="block w-full text-xs sm:table"
      aria-label="Расхождения счетов: реквизиты CRM и счета банка"
      data-testid="matrix-problems"
    >
      <caption class="sr-only">
        Расхождения счетов: реквизиты CRM, счета банка и что сделать
      </caption>
      <thead class="hidden sm:table-header-group">
        <tr class="text-left text-(--ui-color-base-3)">
          <th
            scope="col"
            role="columnheader"
            class="py-2 pe-2 font-medium"
          >
            В реквизитах CRM
          </th>
          <th
            scope="col"
            role="columnheader"
            class="py-2 pe-2 font-medium"
          >
            Отдаёт банк
          </th>
          <th
            scope="col"
            role="columnheader"
            class="py-2 font-medium"
          >
            Что сделать
          </th>
        </tr>
      </thead>
      <tbody
        role="rowgroup"
        class="block sm:table-row-group"
      >
        <tr
          v-for="(r, i) in problems"
          :key="`${r.state}-${r.crm?.number ?? ''}-${r.bank?.number ?? ''}-${i}`"
          role="row"
          class="flex flex-col gap-1 border-t border-(--ui-color-design-tinted-na-stroke) py-2 sm:table-row"
          :data-testid="`matrix-row-${r.state}`"
        >
          <td
            role="cell"
            class="min-w-0 break-all font-mono sm:py-2 sm:pe-2 sm:align-top sm:break-normal sm:whitespace-nowrap"
          >
            <span class="text-(--ui-color-base-3) sm:hidden">В реквизитах CRM: </span>{{ r.crm?.number || '—' }}
          </td>
          <td
            role="cell"
            class="min-w-0 break-all font-mono sm:py-2 sm:pe-2 sm:align-top sm:break-normal sm:whitespace-nowrap"
          >
            <span class="text-(--ui-color-base-3) sm:hidden">Отдаёт банк: </span>{{ r.bank?.number || '—' }}
          </td>
          <td
            role="cell"
            class="sm:py-2 sm:align-top"
          >
            <span class="text-(--ui-color-base-3) sm:hidden">Что сделать: </span>
            <div class="flex flex-wrap items-center gap-2">
              <B24Badge
                :color="stateColor(r.state)"
                size="xs"
                :label="matrixStateLabel(r.state).title"
              />
              <B24Badge
                v-if="r.connected"
                color="air-secondary-accent"
                size="xs"
                label="подключён"
              />
            </div>
            <p class="mt-1 text-(--ui-color-base-3)">
              {{ matrixStateLabel(r.state).hint }}
            </p>

            <!-- «Записан иначе» → исправить на номер банка (#799). Два шага: кнопка → подтверждение. -->
            <template v-if="canUpdate(r)">
              <B24Button
                v-if="activeKey !== rowKey(r)"
                class="mt-2 min-h-11 sm:min-h-0"
                size="xs"
                color="air-secondary-accent"
                label="Исправить в CRM"
                data-testid="matrix-fix-update"
                @click="openAction(r)"
              />
              <div
                v-else
                class="mt-2 space-y-2 rounded border border-(--ui-color-design-tinted-na-stroke) p-2"
                data-testid="matrix-fix-confirm"
              >
                <p>
                  Записать «<span class="font-mono break-all">{{ r.bank!.number }}</span>» в реквизит
                  компании «{{ r.crm!.companyTitle || `#${r.crm!.companyId}` }}»?
                </p>
                <div class="flex flex-wrap gap-2">
                  <B24Button
                    class="min-h-11 sm:min-h-0"
                    size="xs"
                    color="air-tertiary"
                    label="Отмена"
                    data-testid="matrix-fix-cancel"
                    :disabled="fix.busy.value"
                    @click="cancelAction"
                  />
                  <B24Button
                    class="min-h-11 sm:min-h-0"
                    size="xs"
                    color="air-primary"
                    label="Записать"
                    data-testid="matrix-fix-submit"
                    :loading="fix.busy.value"
                    @click="confirmUpdate(r)"
                  />
                </div>
              </div>
            </template>

            <!-- «Нет в реквизитах» → добавить в реквизит «моей компании» (#799). Только СУЩЕСТВУЮЩИЙ
                 реквизит: новый реквизит требует шаблона (PRESET_ID) портала, а его выбор вслепую —
                 риск записать реквизит не той страны; создать реквизит — в карточке компании. -->
            <template v-else-if="canAdd(r)">
              <B24Button
                v-if="activeKey !== rowKey(r)"
                class="mt-2 min-h-11 sm:min-h-0"
                size="xs"
                color="air-secondary-accent"
                label="Добавить в CRM"
                data-testid="matrix-fix-add"
                @click="openAction(r)"
              />
              <div
                v-else
                class="mt-2 space-y-2 rounded border border-(--ui-color-design-tinted-na-stroke) p-2"
                data-testid="matrix-add-form"
              >
                <template v-if="!requisiteOptions.length && !companyOptions.length">
                  <p>
                    Нет ни одной «моей компании». Отметьте компанию своей в CRM и обновите сверку.
                  </p>
                </template>
                <template v-else-if="!addConfirm">
                  <label class="block">
                    <span class="text-(--ui-color-base-3)">Компания</span>
                    <B24Select
                      :model-value="addForm.companyId"
                      :items="companyOptions"
                      class="w-full"
                      data-testid="matrix-add-company"
                      @update:model-value="(v: unknown) => onCompanyChange(String(v ?? ''))"
                    />
                  </label>
                  <label class="block">
                    <span class="text-(--ui-color-base-3)">Реквизит</span>
                    <B24Select
                      v-model="addForm.requisiteId"
                      :items="requisiteOptions"
                      class="w-full"
                      data-testid="matrix-add-requisite"
                    />
                  </label>
                  <p
                    v-if="!requisiteOptions.length"
                    class="text-(--tai-danger)"
                  >
                    У компании нет реквизита — создайте его в карточке компании, затем обновите сверку.
                  </p>
                  <label class="block">
                    <span class="text-(--ui-color-base-3)">Название банковского реквизита</span>
                    <B24Input
                      v-model="addForm.name"
                      placeholder="Расчётный счёт"
                      class="w-full"
                      data-testid="matrix-add-name"
                    />
                  </label>
                  <div class="flex flex-wrap gap-2">
                    <B24Button
                      class="min-h-11 sm:min-h-0"
                      size="xs"
                      color="air-tertiary"
                      label="Отмена"
                      data-testid="matrix-fix-cancel"
                      @click="cancelAction"
                    />
                    <B24Button
                      class="min-h-11 sm:min-h-0"
                      size="xs"
                      color="air-primary"
                      label="Записать в CRM"
                      data-testid="matrix-add-next"
                      :disabled="!addForm.requisiteId"
                      @click="addConfirm = true"
                    />
                  </div>
                </template>
                <template v-else>
                  <p data-testid="matrix-fix-confirm">
                    Записать «<span class="font-mono break-all">{{ r.bank!.number }}</span>» в реквизит
                    компании «{{ addCompanyTitle }}»?
                  </p>
                  <div class="flex flex-wrap gap-2">
                    <B24Button
                      class="min-h-11 sm:min-h-0"
                      size="xs"
                      color="air-tertiary"
                      label="Отмена"
                      data-testid="matrix-fix-cancel"
                      :disabled="fix.busy.value"
                      @click="cancelAction"
                    />
                    <B24Button
                      class="min-h-11 sm:min-h-0"
                      size="xs"
                      color="air-primary"
                      label="Записать"
                      data-testid="matrix-fix-submit"
                      :loading="fix.busy.value"
                      @click="confirmAdd(r)"
                    />
                  </div>
                </template>
              </div>
            </template>
            <p
              v-if="activeKey === rowKey(r) && fix.error.value"
              role="alert"
              class="mt-1 text-(--tai-danger)"
              data-testid="matrix-fix-error"
            >
              {{ fix.error.value }}
            </p>
          </td>
        </tr>
      </tbody>
    </table>

    <!-- «Проверить не удалось» — отдельной тихой строкой, ОТДЕЛЬНО от «сходятся»: ручаться за
         строку, которую никто не проверял, значит повторить исходную ошибку с другой стороны. -->
    <p
      v-if="loaded && unchecked.length"
      class="text-xs text-(--ui-color-base-3)"
      data-testid="matrix-unchecked-count"
    >
      {{ uncheckedNote }}
    </p>

    <p
      v-if="loaded && matchedCount && (problems.length || unchecked.length)"
      class="text-xs text-(--ui-color-base-3)"
      data-testid="matrix-matched-count"
    >
      {{ matchedNote }}
    </p>
  </section>
</template>
