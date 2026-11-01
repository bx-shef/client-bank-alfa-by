<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue'
import type { useBankInvite } from '~/composables/useBankInvite'

// Оболочка мастера «Добавить подключение» (#797): на компьютере — окно (`B24Modal`), на телефоне —
// шторка снизу (`B24Drawer`). Шаги одни и те же (`BankConnectWizardSteps`).
// ⚠ Граница — `sm` (640 px), та же, что у остальной вёрстки: под ней окно по центру занимало бы
// экран целиком и прятало бы кнопки за экранную клавиатуру.
defineProps<{ enabled: boolean, invite: ReturnType<typeof useBankInvite> }>()
const emit = defineEmits<{ (e: 'open-chat', userId: string): void }>()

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

const steps = useTemplateRef<{ reset: () => void }>('steps')
/** Каждое открытие — с первого шага: прошлый адресат и отправка к новому подключению не относятся. */
watch(open, async (v) => {
  if (!v) return
  await nextTick()
  steps.value?.reset()
})
defineExpose({ mobile })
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
        ref="steps"
        :enabled="enabled"
        :invite="invite"
        @open-chat="(id: string) => emit('open-chat', id)"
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
        ref="steps"
        :enabled="enabled"
        :invite="invite"
        @open-chat="(id: string) => emit('open-chat', id)"
        @close="open = false"
      />
    </template>
  </B24Modal>
</template>
