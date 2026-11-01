import { ref } from 'vue'
import { frameAuth, frameAuthHeaders as authHeaders, frameFetchError } from '~/composables/useFrameAuth'

// Запись счёта в реквизиты «моей компании» из сверки (#799). Только по явному «Записать» в
// интерфейсе; авторитет — сервер (`/api/bank/requisite-fix`), он перечитывает CRM и банк сам.

export type RequisiteFixRequest
  = | { action: 'update', account: string, bankDetailId: string }
    | { action: 'add', account: string, requisiteId: string, name: string }

export function useRequisiteFix() {
  const busy = ref(false)
  const error = ref('')

  /** Возвращает id компании при успехе, иначе `null` (текст — в `error`). */
  async function submit(req: RequisiteFixRequest): Promise<string | null> {
    const a = frameAuth()
    if (!a) {
      error.value = 'Записать в CRM можно только внутри портала.'
      return null
    }
    busy.value = true
    error.value = ''
    try {
      const res = await $fetch<{ companyId?: string }>('/api/bank/requisite-fix', {
        method: 'POST',
        headers: authHeaders(a),
        body: req,
        // Запись: повтор на сбое мог бы задвоить добавленный реквизит.
        retry: 0
      })
      return res?.companyId ? String(res.companyId) : ''
    } catch (e) {
      error.value = frameFetchError(e, 'Не удалось записать реквизит в CRM')
      return null
    } finally {
      busy.value = false
    }
  }

  return { busy, error, submit }
}
