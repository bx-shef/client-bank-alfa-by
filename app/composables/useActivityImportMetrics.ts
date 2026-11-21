import { ref } from 'vue'
import { frameAuth, frameAuthHeaders } from '~/composables/useFrameAuth'

/** Счётчик создаваемых дел — накопительный, с момента последнего сброса. */
export function useActivityImportMetrics() {
  const created = ref<number | null>(null)
  const loaded = ref(false)
  const failed = ref(false)
  let sequence = 0

  async function load(): Promise<void> {
    const current = ++sequence
    const auth = frameAuth()
    if (!auth) return
    try {
      const data = await $fetch<{ counters: Record<string, number> }>('/api/import/metrics', { headers: frameAuthHeaders(auth) })
      if (current !== sequence) return
      const value = data.counters.created
      created.value = typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null
      failed.value = false
    } catch {
      if (current !== sequence) return
      created.value = null
      failed.value = true
    } finally {
      if (current === sequence) loaded.value = true
    }
  }
  return { created, loaded, failed, load }
}
