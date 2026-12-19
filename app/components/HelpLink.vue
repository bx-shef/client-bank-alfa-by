<script setup lang="ts">
import { useB24 } from '~/composables/useB24'
import { guidePath, installCall } from '~/utils/noteGuide'

defineOptions({ inheritAttrs: false })
const props = withDefaults(defineProps<{
  anchor?: string
  label?: string
}>(), { anchor: '', label: 'Что это значит?' })

const { getOrThrow } = useB24()
const pending = ref(false)
const toast = useToast()
let fallback = ''
function offerTab(link: string) {
  toast.add({
    title: 'Откройте статью в новой вкладке',
    duration: 10000,
    actions: [{ label: 'Открыть статью', onClick: () => window.open(link, '_blank', 'noopener,noreferrer') }]
  })
}

async function open(): Promise<void> {
  if (pending.value) return
  if (fallback) {
    offerTab(fallback)
    fallback = ''
    return
  }
  pending.value = true
  let link = ''
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const frame = getOrThrow()
    const path = await Promise.race([
      guidePath(installCall(frame), props.anchor),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('note timeout')), 10000)
      })
    ])
    clearTimeout(timer)
    const url = frame.slider.getUrl(path)
    link = url.href
    // SDK может ждать закрытия слайдера бессрочно. Дадим открыть ту же статью напрямую.
    const result = await Promise.race([
      frame.slider.openPath(url, 950),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), 10000)
      })
    ])
    // SDK отвечает при закрытии. Долгое чтение не ошибка. Запасной вариант — при повторном клике.
    if (!result) fallback = link
    else if (!result.isOpenAtNewWindow && !result.isClose) offerTab(link)
  } catch {
    if (link) offerTab(link)
    else toast.add({
      title: 'Справка недоступна',
      description: 'Попросите администратора проверить базу «Импорт выписки в CRM» и ваши права на чтение.',
      color: 'air-primary-alert',
      duration: 10000
    })
  } finally {
    clearTimeout(timer)
    pending.value = false
  }
}
</script>

<template>
  <button
    type="button"
    data-testid="help-link"
    :data-anchor="anchor"
    class="text-sm underline underline-offset-2 opacity-70 hover:opacity-100"
    :disabled="pending"
    :aria-busy="pending"
    v-bind="$attrs"
    @click="open"
  >
    {{ label }}
  </button>
</template>
