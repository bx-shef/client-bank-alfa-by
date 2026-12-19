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
const failed = ref(false)
const link = ref('')

async function open(): Promise<void> {
  if (pending.value) return
  pending.value = true
  failed.value = false
  link.value = ''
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
    link.value = url.href
    // SDK может ждать закрытия слайдера бессрочно. Дадим открыть ту же статью напрямую.
    const result = await Promise.race([
      frame.slider.openPath(url, 950),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('slider timeout')), 10000)
      })
    ])
    failed.value = !result.isOpenAtNewWindow && !result.isClose
  } catch {
    failed.value = true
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
  <span
    v-if="failed"
    role="status"
    class="text-sm"
  >
    <a
      v-if="link"
      :href="link"
      target="_blank"
      rel="noopener noreferrer"
      class="underline"
    >
      Открыть статью в новой вкладке
    </a>
    <template v-else>
      Справка недоступна. Попросите администратора проверить базу «Импорт выписки в CRM» и права на чтение.
    </template>
  </span>
</template>
