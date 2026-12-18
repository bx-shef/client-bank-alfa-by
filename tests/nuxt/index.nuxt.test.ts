import { describe, expect, it } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import IndexPage from '~/pages/index.vue'
import { LANDING_FEATURES, LANDING_TITLE, LANDING_HERO, LANDING_PRICING, LANDING_MARKET_URL } from '~/utils/landing'

describe('index landing page', () => {
  it('renders the app title and description', async () => {
    const wrapper = await mountSuspended(IndexPage)
    // Заголовок для выдачи (SEO) — в мете; на странице продукт называет подпись над h1 (#801).
    expect(LANDING_TITLE).toBeTruthy()
    expect(wrapper.text()).toContain(LANDING_HERO.eyebrow)
    expect(wrapper.find('h1').text()).toContain(LANDING_HERO.titleAccent)
  })

  it('renders one card per feature (guards against an empty v-for)', async () => {
    const wrapper = await mountSuspended(IndexPage)
    const cards = wrapper.findAll('[data-testid="feature-card"]')
    expect(cards).toHaveLength(LANDING_FEATURES.length)
    // Every feature's title must actually appear in its card.
    for (const feature of LANDING_FEATURES) {
      expect(wrapper.text()).toContain(feature.title)
    }
  })

  it('a secondary CTA links to the request form anchor (#brief)', async () => {
    const wrapper = await mountSuspended(IndexPage)
    // The form section carries id="brief"; the CTA must scroll there.
    expect(wrapper.find('#brief').exists()).toBe(true)
    const hrefs = wrapper.findAll('a').map(a => a.attributes('href'))
    expect(hrefs).toContain('#brief')
  })

  it('integrators block links to the partners page (/partners)', async () => {
    const wrapper = await mountSuspended(IndexPage)
    // Guards against silently dropping/renaming the partners entry point.
    const hrefs = wrapper.findAll('a').map(a => a.attributes('href'))
    expect(hrefs).toContain('/partners')
  })

  it('главная кнопка hero — установка из Маркета (#801), карточка цены ведёт туда же', async () => {
    const wrapper = await mountSuspended(IndexPage)
    const hero = wrapper.find('#hero')
    const primary = hero.findAll('a').find(a => a.text().includes(LANDING_HERO.installCta))
    expect(primary?.attributes('href')).toBe(LANDING_MARKET_URL)
    expect(wrapper.text()).toContain(LANDING_PRICING.app.title)
    const client = wrapper.find('[data-testid="pricing-client"]')
    expect(client.text()).toContain('400 BYN')
    expect(client.find('a').attributes('href')).toBe('#brief')
    const pricing = wrapper.find('[data-testid="pricing-app"]')
    expect(pricing.find('a').attributes('href')).toBe(LANDING_MARKET_URL)
  })
})
