<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { PickedUser, useBankInvite } from '~/composables/useBankInvite'

// Оболочка мастера «Добавить подключение» (#797): на компьютере — окно (`B24Modal`), на телефоне —
// шторка снизу (`B24Drawer`). Шаги одни и те же (`BankConnectWizardSteps`).
// ⚠ Граница — `sm` (640 px), та же, что у остальной вёрстки: под ней окно по центру занимало бы
// экран целиком и прятало бы кнопки за экранную клавиатуру.
// ⚠ Обе оболочки модальные: ловушку фокуса держит сама b24ui (reka/vaul), начальный фокус ставят
// шаги — на заголовок шага. Возврат фокуса на кнопку, открывшую мастер, — здесь: кнопка снаружи
// оверлея, и сам он вернуть фокус ей не может.
type ConnectableProvider = 'alfa-by' | 'prior-by'
withDefaults(defineProps<{
  enabled: boolean
  invite: ReturnType<typeof useBankInvite>
  initialProvider?: ConnectableProvider
}>(), { initialProvider: 'alfa-by' })
const emit = defineEmits<{
  (e: 'open-chat', userId: string): void
  (e: 'sent', payload: { user: PickedUser, provider: ConnectableProvider }): void
}>()

const open = defineModel<boolean>('open', { default: false })
const mobile = ref(false)
let mq: MediaQueryList | null = null
function onMq() {
  mobile.value = !!mq?.matches
}
onMounted(() => {
  mq = typeof window.matchMedia === 'function' ? window.matchMedia('(max-width: 639px)') : null
  onMq()
  mq?.addEventListener?.('change', onMq)
})
onBeforeUnmount(() => mq?.removeEventListener?.('change', onMq))

/** Счётчик открытий — ключ шагов: каждое открытие монтирует их заново, то есть начинает с первого
 *  шага с чистым состоянием (банк, адресат, ошибка). Надёжнее ручного `reset()` через ref. */
const session = ref(0)
let returnTo: HTMLElement | null = null
watch(open, async (v) => {
  if (v) {
    session.value++
    returnTo = document.activeElement instanceof HTMLElement ? document.activeElement : null
    return
  }
  await nextTick()
  returnTo?.focus()
  returnTo = null
})
defineExpose({ mobile, session })
</script>

<template>
  <B24Drawer
    v-if="mobile"
    v-model:open="open"
    direction="bottom"
    title="Добавить подключение"
    data-testid="wizard-drawer"
  >
    <template #body>
      <BankConnectWizardSteps
        :key="session"
        :enabled="enabled"
        :invite="invite"
        :initial-provider="initialProvider"
        @open-chat="(id: string) => emit('open-chat', id)"
        @sent="(p: { user: PickedUser, provider: ConnectableProvider }) => emit('sent', p)"
        @close="open = false"
      />
    </template>
  </B24Drawer>
  <B24Modal
    v-else
    v-model:open="open"
    title="Добавить подключение"
    data-testid="wizard-modal"
  >
    <template #body>
      <BankConnectWizardSteps
        :key="session"
        :enabled="enabled"
        :invite="invite"
        :initial-provider="initialProvider"
        @open-chat="(id: string) => emit('open-chat', id)"
        @sent="(p: { user: PickedUser, provider: ConnectableProvider }) => emit('sent', p)"
        @close="open = false"
      />
    </template>
  </B24Modal>
</template>
