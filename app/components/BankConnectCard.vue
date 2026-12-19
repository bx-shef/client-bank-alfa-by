<script setup lang="ts">
import { computed, nextTick, onMounted, ref, useTemplateRef, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useB24 } from '~/composables/useB24'
import { useIsAdmin } from '~/composables/useIsAdmin'
import { frameAuth } from '~/composables/useFrameAuth'
import { useSetupStatus } from '~/composables/useSetupStatus'
import { PREVIEW_BANK_MATRIX, useBankMatrix } from '~/composables/useBankMatrix'
import { isPreviewQuery } from '~/utils/inPortalGate'
import { useBankInvite } from '~/composables/useBankInvite'
import { useSettingsSync } from '~/composables/useSettingsSync'
import { BANK_CONNECTED_COMMAND } from '~/utils/settingsSync'
import { contactDialogId, contactLabel } from '~/utils/bankContact'

// Online bank connect (stage 5, A7c). Admin picks the bank and starts the OAuth connect:
// POST /api/bank/connect (frame token) → the backend returns the bank authorize
// URL, which we open in a NEW TAB — opened SYNCHRONOUSLY in the click handler (a window.open after
// the fetch await would be popup-blocked), then pointed at the URL. The bank redirects to our
// callback (A7b-2), which saves the token. Gated on admin (connecting a bank binds credentials to
// the whole portal — the backend also enforces this). Outside the portal frame the card is a preview.
//
// Both banks are offered (A5b added Prior). A provider the server has no env config for is refused
// there with a clean 400 ("… недоступен"), so the picker never needs to know the deployment's config.
//
// Connections ACCUMULATE: the bank-token store is keyed (member_id, provider, account_key), so a
// portal can hold Alfa and Prior and several accounts of each at once — the picker connects ONE more
// account per run, it never replaces the previous one. Manual file upload (/import) is a separate
// path entirely and keeps working regardless. The copy below says so, because "подключить" reads
// like a single exclusive choice otherwise.
const { inPortal, isAdmin, check: checkAdmin } = useIsAdmin()
// ⚠ Своим `ref`, а не композаблом: от прежнего `useBankConnect` после снятия самостоятельного
// подключения оставался ровно этот однострочник, и композабл с именем «подключение банка», который
// ничего не подключает, вводил бы в заблуждение вернее, чем его отсутствие.
// Признак один: есть ли фрейм-токен. Нет — карточка это предпросмотр вне портала.
const enabled = ref(false)
function syncEnabled(): void {
  enabled.value = frameAuth() !== null
}
// ⚠ Тот же синглтон, что кормит экран готовности: `client_id` уже приезжает с ним, и второй
// запрос за одним значением был бы лишним обращением в портал на каждом открытии настроек.
const setup = useSetupStatus()

// The list is a child component; after a connect finishes we ask it to re-read. Without this the
// admin returns from the bank tab to a list that still says «пока ничего не подключено» — the exact
// complaint #404 is about, reproduced inside one session.
const connectedList = useTemplateRef<{ reload: () => Promise<void> }>('connectedList')

// Сверка счетов (#494) живёт ЗДЕСЬ, а не внутри блока, который её рисует: тот же ответ нужен и
// списку подключений выше — из него он делает кнопки «выбрать счёт» вместо поля ввода. Один запрос
// на два блока: он ходит в банк, и два запроса означали бы двойной поход плюс риск показать две
// половины экрана, противоречащие друг другу.
const route = useRoute()
const matrix = useBankMatrix()

// ⚠ Вне портала матрица пуста (нет фрейм-токена), поэтому блок сверки не попадал ни в один снимок
// и ни в один визуальный эталон. Под `?preview=1` подставляем синтетическую — ту же роль, что
// `PREVIEW_BANK_ACCOUNTS` играет для списка подключений.
//
// ⚠ Флаг читается из РОУТЕРА, а не из `window.location`: на гидратации пререндеренной страницы
// строка запроса пуста (#555).
//
// ⚠ И проверяется ДВАЖДЫ — реактивно и ещё раз после ответа сети. Вне портала `load()` выходит
// рано и без единого `await`, но ВНУТРИ портала он уходит в сеть и вернулся бы ПОСЛЕ подстановки,
// молча затерев фикстуру. Ровно эту гонку ревью нашло у соседнего списка; повторять её незачем.
const previewMatrix = computed(() => isPreviewQuery(route.query.preview))

function usePreviewMatrix(): void {
  matrix.rows.value = PREVIEW_BANK_MATRIX.rows
  matrix.providers.value = PREVIEW_BANK_MATRIX.providers
  matrix.companies.value = PREVIEW_BANK_MATRIX.companies
  // ⚠ Ошибку тоже гасим. Внутри портала запрос мог УЖЕ упасть (403 не-админу, 409 до конца
  // установки) к моменту, когда адрес со строкой запроса восстановился; без сброса экран рисовал
  // бы красное «Не удалось сверить счета с банком» ОДНОВРЕМЕННО с четырьмя синтетическими строками
  // — то есть заявлял бы и отказ, и его результат (находка ревью).
  matrix.error.value = ''
  matrix.loaded.value = true
}

watch(previewMatrix, (on) => {
  if (on) usePreviewMatrix()
}, { immediate: true })

/** ЕДИНСТВЕННАЯ точка перечитывания сверки — иначе один из трёх вызывающих однажды сходит в сеть
 *  мимо фикстуры и молча сотрёт её на экране предпросмотра (и в визуальном эталоне). */
async function reloadMatrix(): Promise<void> {
  if (previewMatrix.value) {
    usePreviewMatrix()
    return
  }
  await matrix.load()
  if (previewMatrix.value) usePreviewMatrix()
}

onMounted(reloadMatrix)
// Синглтон: повторный `load` на уже загруженном статусе — не второй запрос, а переиспользование.
onMounted(() => {
  void setup.load()
})

const adminChecked = ref(false)

/** The banks that have an online (OAuth) connect path. `manual` is file upload — not connectable,
 *  so the picker's type is the NARROWED union (a `manual` value can't be selected or sent). */
type ConnectableProvider = 'alfa-by' | 'prior-by'
/** Банк последней отправки — ВМЕСТЕ с адресатом (#797). Сервер помнит только адресата, поэтому
 *  банк известен лишь после отправки в этой сессии; без него «Ещё раз» не показываем — угадывать
 *  банк нельзя: у Альфы и Приора разные инструкции. */
const lastProvider = ref<ConnectableProvider | null>(null)

onMounted(async () => {
  await useB24().init().catch(() => {})
  // Let useB24 flip its ready flag on nextTick (isInit lags an un-awaited init).
  await nextTick()
  checkAdmin()
  syncEnabled() // resolve frame presence now so the preview note is correct before any click
  adminChecked.value = true
  // Запомненного адресата читаем ПОСЛЕ гейта админа: маршрут админский, и не-админу этот запрос
  // вернул бы 403 — шум в консоли на экране, где ему и так показано предупреждение.
  if (isAdmin.value) await invite.loadContact()

  // ⚠ ЖИВОЕ ОБНОВЛЕНИЕ, а не «обновите страницу»: владелец счёта вводит ключ на СВОЁМ экране, в
  // своём браузере, и у администратора здесь нет ни одного события, из которого он узнал бы об
  // этом. Сервер шлёт `bank.connected` в канал приложения сразу после записи подключения, и
  // открытая карточка перечитывает списки сама.
  // ⚠ Best-effort по построению: канал pull требует скоупа `pull`, и порталы, установленные до
  // его появления, живут со старым грантом до переустановки. Там подписка молча не сработает, а
  // подключение всё равно появится — при следующем открытии настроек.
  if (isAdmin.value) {
    useSettingsSync().subscribeCommand(BANK_CONNECTED_COMMAND, () => {
      void connectedList.value?.reload()
      void reloadMatrix()
      void setup.load()
    })
  }
})

// «Передать владельцу счёта» (#19) — второй, равноправный путь подключения, а не запасной.
// Администратор знает пароль от интернет-банка ДАЛЕКО НЕ ВСЕГДА: у Приора подтверждает доступ сам
// владелец счёта, у Альфы он же выпускает ключ API в своём кабинете. Раньше на это был только
// ручной обход — скопировать ссылку из поля и переслать мессенджером.
const invite = useBankInvite()
/** Подпись «в прошлый раз отправляли …» — пусто, если ещё никому. */
const lastContact = computed(() => contactLabel(invite.contact.value))

/** Мастер «Добавить подключение» (#797) — главное действие раздела. */
const wizardOpen = ref(false)
const wizardProvider = ref<ConnectableProvider>('alfa-by')
/** Алерты карточки отражают ТОЛЬКО действие, начатое с карточки («Ещё раз»), а не исход мастера:
 *  иначе после закрытия мастера под ним висело бы устаревшее «Отправили…» или чужая ошибка. */
const cardAction = ref(false)
function onHandOver(p: ConnectableProvider = 'alfa-by') {
  wizardProvider.value = p
  cardAction.value = false
  wizardOpen.value = true
}
/** «Переподключить» в строке: мастер с банком этой строки. Ручной загрузке переподключаться не к
 *  чему — такой строки здесь не бывает, но тип провайдера шире двух банков. */
function onReconnect(p: string) {
  if (p === 'alfa-by' || p === 'prior-by') onHandOver(p)
}
function onWizardSent(payload: { provider: ConnectableProvider }) {
  lastProvider.value = payload.provider
}

/** Что требует действия — сверху, до списков (#797). Числа уже есть в статусе готовности.
 *  ⚠ Не смогли прочитать статус — говорим об этом, а не прячем блок: «нечего чинить» и «не
 *  знаем» — разные вещи. */
const attention = computed(() => {
  if (setup.loaded.value && !setup.loadedOk.value) return ['не удалось проверить состояние подключений']
  const s = setup.status.value
  const parts: string[] = []
  if (s.unhealthyAccounts) parts.push(`нерабочих подключений: ${s.unhealthyAccounts} — нажмите «Переподключить» в строке`)
  if (s.pendingAccounts) parts.push(`без выбранного счёта: ${s.pendingAccounts} — укажите счёт в строке`)
  return parts
})
const attentionUnknown = computed(() => setup.loaded.value && !setup.loadedOk.value)

const chatOpenFailed = ref(false)
/** Кого открывать. ⚠ Пусто, пока никому не отправляли — открывать тогда нечего, и кнопка гаснет. */
const chatDialogId = computed(() => contactDialogId(invite.contact.value))

async function openChat(userId?: string) {
  chatOpenFailed.value = false
  // Из мастера приходит адресат только что отправленного сообщения; с кнопки карточки — запомненный.
  const id = userId ? contactDialogId({ userId }) : chatDialogId.value
  // Сужение типа. Достижимо только если снять `disabled` у кнопки — гардом это не называем.
  if (!id) {
    chatOpenFailed.value = true
    return
  }
  // ⚠ Штатный метод SDK, а не слайдер по портальному пути `/online/` (замечание владельца
  // 2026-09-17). Адрес мессенджера — деталь портала, а не наш контракт; метод описывает намерение
  // и переживает его смену.
  // ⚠ И АДРЕСАТ ПЕРЕДАЁТСЯ: без него метод открывает СПИСОК чатов (так сказано в документации), то
  // есть ровно то, от чего кнопка должна была избавить (замечание владельца 2026-09-17).
  // ⚠ Отказ ГОВОРИТ О СЕБЕ: вне фрейма просить некого, и молчание здесь неотличимо от сломанной
  // кнопки — ровно та жалоба, что уже была на «Скопировать».
  if (!await useB24().openMessenger(id)) chatOpenFailed.value = true
}

async function onHandOverAgain() {
  const c = invite.contact.value
  if (!c?.name?.trim() || !lastProvider.value) return
  cardAction.value = true
  await invite.send(lastProvider.value, { id: c.userId, name: c.name ?? '' })
}
</script>

<template>
  <!-- Withhold until the admin check resolves (no fail-open flash to a non-admin). -->
  <p
    v-if="!adminChecked"
    class="text-lg text-(--ui-color-base-3)"
    role="status"
    aria-live="polite"
    data-testid="checking"
  >
    Проверка доступа…
  </p>

  <!-- Non-admin in the portal: warning only. -->
  <B24Alert
    v-else-if="inPortal && !isAdmin"
    color="air-primary-warning"
    title="Подключение банка доступно только администратору"
    description="Онлайн-подключение привязывает доступ к банку ко всему порталу — начать его может только администратор Bitrix24."
    data-testid="admin-gate"
  />

  <B24Card
    v-else
    data-testid="bank-connect"
  >
    <template #header>
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h2 class="text-xl font-semibold">
          Банковские счета
        </h2>
        <!-- ОДНО главное действие раздела (#797). ⚠ Ведёт ТОЛЬКО к отправке инструкции владельцу
             счёта: самостоятельного подключения администратором нет (решение владельца 2026-09-17).
             Видна и вне портала — инертной, иначе предпросмотр остался бы без действия. -->
        <div class="flex flex-wrap items-start gap-2">
          <PollNowButton />
          <B24Button
            v-if="isAdmin || !inPortal"
            label="Добавить подключение"
            color="air-primary"
            class="min-h-11 sm:min-h-0"
            data-testid="hand-over-button"
            @click="onHandOver()"
          />
        </div>
      </div>
    </template>

    <div class="space-y-4">
      <!-- Что требует действия — первым экраном (#797). -->
      <B24Alert
        v-if="attention.length"
        :color="attentionUnknown ? 'air-secondary-accent-2' : 'air-primary-warning'"
        :title="attentionUnknown ? undefined : 'Требует действия'"
        :description="attention.join('; ') + '.'"
        data-testid="bank-attention"
      />

      <!-- ОДНА лёгкая пометка предпросмотра на раздел (#797), без сплошной заливки. -->
      <p
        v-if="!enabled"
        class="rounded-md border border-(--ui-color-design-tinted-na-stroke) px-3 py-2 text-base text-(--ui-color-base-3)"
        data-testid="preview-note"
      >
        Предпросмотр: подключение выполняется внутри портала Bitrix24.
      </p>

      <!-- Подключения строками; редкие действия — в меню «…» строки. -->
      <ConnectedBankAccounts
        ref="connectedList"
        :bank-accounts="matrix.bankAccounts.value"
        @changed="reloadMatrix()"
        @reconnect="onReconnect"
      />

      <!-- Длинное объяснение — за «Подробнее», а не на экране (#797). -->
      <p class="text-base text-(--ui-color-base-3)">
        Подключает владелец счёта: приложение отправит ему инструкцию в чат. Один счёт — один
        Bitrix24.
        <HelpLink
          anchor="one-portal"
          label="Подробнее"
        />
      </p>

      <!-- Сверка «наш счёт ↔ счёт в банке» (#494). -->
      <AccountMatrix
        :rows="matrix.rows.value"
        :providers="matrix.providers.value"
        :loading="matrix.loading.value"
        :loaded="matrix.loaded.value"
        :error="matrix.error.value"
        :companies="matrix.companies.value"
        @fixed="reloadMatrix()"
      />

      <!-- Последний адресат: повторить отправку или открыть с ним переписку. -->
      <div
        v-if="isAdmin || !inPortal"
        class="flex flex-col gap-2 border-t border-(--ui-color-base-6) pt-3"
        data-testid="hand-over-block"
      >
        <div class="flex flex-wrap items-center gap-2">
          <B24Button
            v-if="invite.contact.value?.name?.trim() && lastProvider"
            :disabled="!enabled || invite.sending.value"
            color="air-tertiary"
            class="min-h-11 sm:min-h-0"
            data-testid="hand-over-again"
            @click="onHandOverAgain"
          >
            Ещё раз: {{ lastContact }}
          </B24Button>
          <!-- ⚠ Открывает переписку С АДРЕСАТОМ, а не список чатов (`imOpenMessenger` без параметра
               показывает список). Гаснет, пока никому не отправляли. Откроется переписка ТЕКУЩЕГО
               пользователя с адресатом; само сообщение бота лежит в переписке бота с ним. -->
          <B24Button
            :disabled="!enabled || !chatDialogId"
            color="air-tertiary"
            class="min-h-11 sm:min-h-0"
            data-testid="open-chat"
            @click="openChat()"
          >
            Открыть чат
          </B24Button>
        </div>
        <B24Alert
          v-if="cardAction && invite.sentTo.value"
          color="air-primary-success"
          :description="`Отправили: ${invite.sentTo.value}. Инструкция ушла в чат.`"
          data-testid="hand-over-again-sent"
        />
        <B24Alert
          v-if="cardAction && invite.error.value"
          color="air-primary-alert"
          :description="invite.error.value"
        />
        <B24Alert
          v-if="chatOpenFailed"
          color="air-primary-warning"
          description="Не удалось открыть чат отсюда — откройте мессенджер портала вручную."
          data-testid="open-chat-failed"
        />
      </div>
    </div>

    <BankConnectWizard
      v-model:open="wizardOpen"
      :enabled="enabled"
      :invite="invite"
      :initial-provider="wizardProvider"
      @open-chat="openChat"
      @sent="onWizardSent"
    />
  </B24Card>
</template>
