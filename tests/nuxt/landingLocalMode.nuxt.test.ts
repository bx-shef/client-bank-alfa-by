import { afterEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import IndexPage from '~/pages/index.vue'
import LandingLayout from '~/layouts/landing.vue'

const local = vi.hoisted(() => ({ value: false }))
vi.mock('~/composables/useLocalMode', () => ({ useLocalMode: () => local.value }))

afterEach(() => {
  local.value = false
})

describe('публичный лендинг в обоих режимах', () => {
  for (const mode of [false, true]) {
    it(`не предлагает установку из Маркета (localMode=${mode})`, async () => {
      local.value = mode
      const page = await mountSuspended(IndexPage)
      const layout = await mountSuspended(LandingLayout)
      expect(layout.text()).toContain('shef.bankimport')
      for (const wrapper of [page, layout]) {
        expect(wrapper.findAll('a').map(a => a.attributes('href'))).not.toContainEqual(expect.stringMatching(/\/apps\/app\//))
        expect(wrapper.text()).not.toMatch(/Установить из Маркета|В Маркете Bitrix24|Операторам|Партнёрам|Справка/)
        for (const path of ['/help', '/partners', '/login', '/queues']) {
          expect(wrapper.find(`a[href="${path}"]`).exists()).toBe(false)
        }
      }
      expect(page.find('#hero a[href="#brief"]').exists()).toBe(true)
    })
  }
})
