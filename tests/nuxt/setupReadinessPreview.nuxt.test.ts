import { describe, expect, it, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { nextTick } from 'vue'
import SetupReadinessCard from '~/components/SetupReadinessCard.vue'

// ?preview=1 вне портала (#809): синтетический чек-лист обязан быть ПОМЕЧЕН — иначе «5 из 7»
// читается как настоящее состояние портала.

vi.mock('vue-router', async orig => ({
  ...(await orig<Record<string, unknown>>()),
  useRoute: () => ({ query: { preview: '1' } })
}))
vi.mock('~/composables/useFrameAuth', () => ({
  frameAuth: () => null,
  frameAuthHeaders: () => ({}),
  frameFetchError: (_e: unknown, f: string) => f
}))
vi.stubGlobal('$fetch', vi.fn(() => Promise.resolve({})))

describe('SetupReadinessCard — предпросмотр', () => {
  it('показывает чек-лист с видимой пометкой «пример» и счётчиком', async () => {
    const w = await mountSuspended(SetupReadinessCard)
    await flushPromises()
    await nextTick()
    const mark = w.find('[data-testid="readiness-preview-example"]')
    expect(mark.exists()).toBe(true)
    expect(mark.classes()).not.toContain('sr-only')
    expect(mark.text()).toContain('Пример')
    expect(w.find('[data-testid="readiness-count"]').text()).toBe('4 из 6')
    expect(w.text()).not.toContain('Карта распознавания')
    // Полоса декоративная — число уже озвучено текстом.
    expect(w.find('[data-testid="readiness-progress"]').attributes('aria-hidden')).toBe('true')
  })
})
