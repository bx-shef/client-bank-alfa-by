import { afterEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import IndexPage from '~/pages/index.vue'
import LandingLayout from '~/layouts/landing.vue'
import { LANDING_HERO, LANDING_MARKET_URL } from '~/utils/landing'

// Локальный режим форка (#39) на лендинге v2 (#801): листинг Маркета — НАШ, поэтому на клоне
// кнопок Маркета нет ни в hero, ни в шапке, а главной кнопкой hero становится заявка.

const local = vi.hoisted(() => ({ value: false }))
vi.mock('~/composables/useLocalMode', () => ({ useLocalMode: () => local.value }))

afterEach(() => {
  local.value = false
})

const marketLinks = (hrefs: (string | undefined)[]) => hrefs.filter(h => h === LANDING_MARKET_URL)

describe('лендинг в локальном режиме (#39/#801)', () => {
  it('обычный режим — главная кнопка hero ведёт в Маркет', async () => {
    const w = await mountSuspended(IndexPage)
    const hero = w.find('#hero')
    expect(marketLinks(hero.findAll('a').map(a => a.attributes('href')))).toHaveLength(1)
    expect(hero.text()).toContain(LANDING_HERO.installCta)
  })

  it('локальный режим — в hero нет Маркета, есть кнопка заявки', async () => {
    local.value = true
    const w = await mountSuspended(IndexPage)
    const hero = w.find('#hero')
    const hrefs = hero.findAll('a').map(a => a.attributes('href'))
    expect(marketLinks(hrefs)).toHaveLength(0)
    expect(hrefs).toContain('#brief')
    expect(w.text()).not.toContain(LANDING_HERO.installCta)
    expect(w.find('[data-testid="pricing-client"]').exists()).toBe(false)
  })

  it('шапка: кнопка «Установить из Маркета» есть в обычном режиме и скрыта в локальном', async () => {
    const normal = await mountSuspended(LandingLayout)
    expect(normal.text()).toContain(LANDING_HERO.installCta)
    local.value = true
    const fork = await mountSuspended(LandingLayout)
    expect(fork.text()).not.toContain(LANDING_HERO.installCta)
  })
})
