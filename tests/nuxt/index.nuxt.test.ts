import { describe, expect, it } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import IndexPage from '~/pages/index.vue'
import { LANDING_FEATURES, LANDING_TITLE, LANDING_HERO, LANDING_PRICING } from '~/utils/landing'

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

  it('предлагает заявку без ссылок на партнёров и Маркет', async () => {
    const wrapper = await mountSuspended(IndexPage)
    const hrefs = wrapper.findAll('a').map(a => a.attributes('href'))
    expect(hrefs).not.toContain('/partners')
    expect(hrefs).not.toContainEqual(expect.stringMatching(/\/apps\/app\//))
    expect(wrapper.find('#hero a[href="#brief"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="pricing-client"]').text()).toContain(LANDING_PRICING.client.price)
    expect(wrapper.get('[data-testid="pricing-trial"]').text()).toContain('15 дней')
    expect(wrapper.get('#pricing').text()).toContain('400 BYN')
    expect(wrapper.findAll('#pricing a[href="#brief"]')).toHaveLength(2)
    expect(wrapper.text()).not.toContain('Дистрибьютор')
    expect(wrapper.text()).not.toMatch(/Интеграторам Bitrix24|Условия для партнёров|подписк[аи] Маркета/i)
  })
})
