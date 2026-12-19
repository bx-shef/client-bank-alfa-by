import { describe, expect, it, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { defineComponent, h } from 'vue'
import { LANDING_QUESTIONS } from '~/utils/landing'
import { injectHead } from '#imports'
// `@unhead/vue` объявлен devDependency ровно ради этого импорта: пакет и так приезжает с Nuxt,
// но без явной строки в package.json TypeScript его не резолвит.
import { renderSSRHead } from '@unhead/vue/server'
import { LANDING_PUBLISHER, LANDING_SITE_URL } from '~/utils/seo'

// Композабл — самый заметный артефакт SEO-фичи (#425) и при этом единственное место, где набор
// мета-тегов существует целиком. Юнит-тесты покрывают ядро (`canonicalUrl`/`ogImageUrl`), а
// «правильно ли им воспользовались» до этого не проверял никто: можно было поменять местами
// title и description или вовсе снести twitter-набор при зелёных тестах.

/** Собранные теги — рендером самого unhead, а не из `document.head`: в тестовой среде DOM-плагин
 *  голову не наполняет, и проверка молча смотрела бы в пустоту. Именно рендером, а не обходом
 *  внутренних структур: `resolveTags()` убрали в Nuxt 4.5, и тест сломался бы на минорном апгрейде. */
async function mountWithSeo(opts: Parameters<typeof usePublicPageSeo>[0]) {
  let head: ReturnType<typeof injectHead>
  const Page = defineComponent({
    setup() {
      usePublicPageSeo(opts)
      head = injectHead()
      return () => h('div')
    }
  })
  const wrapper = await mountSuspended(Page)
  const { headTags } = await renderSSRHead(head!)
  wrapper.unmount()
  return headTags
}

const local = vi.hoisted(() => ({ value: false }))
vi.mock('~/composables/useLocalMode', () => ({ useLocalMode: () => local.value }))

const base = {
  route: '/',
  title: 'Заголовок страницы',
  description: 'Описание страницы для выдачи.'
}

describe('usePublicPageSeo', () => {
  it('canonical и og:url — один и тот же абсолютный адрес маршрута', async () => {
    const head = await mountWithSeo(base)
    const expected = `${LANDING_SITE_URL}/`
    expect(head).toContain(`rel="canonical"`)
    expect(head).toContain(expected)
    const og = head.match(/<meta[^>]*property="og:url"[^>]*>/)?.[0] ?? ''
    expect(og).toContain(expected)
  })

  it('og:site_name — ИЗДАТЕЛЬ, а не заголовок (иначе карточка печатает одну фразу дважды)', async () => {
    const head = await mountWithSeo(base)
    const tag = head.match(/<meta[^>]*property="og:site_name"[^>]*>/)?.[0] ?? ''
    expect(tag).toContain(LANDING_PUBLISHER)
    expect(tag).not.toContain(base.title)
  })

  it('заголовок и описание не перепутаны местами в og/twitter', async () => {
    const head = await mountWithSeo(base)
    for (const key of ['og:title', 'twitter:title']) {
      expect(head.match(new RegExp(`<meta[^>]*"${key}"[^>]*>`))?.[0]).toContain(base.title)
    }
    for (const key of ['og:description', 'twitter:description']) {
      expect(head.match(new RegExp(`<meta[^>]*"${key}"[^>]*>`))?.[0]).toContain(base.description)
    }
  })

  it('og:image абсолютный — относительный скрейперы выбрасывают, превью будет пустым', async () => {
    const head = await mountWithSeo(base)
    const tag = head.match(/<meta[^>]*property="og:image"[^>]*content="([^"]*)"/)?.[1] ?? ''
    expect(tag).toBe(`${LANDING_SITE_URL}/og.png?v=2`)
  })

  it('twitter-набор на месте — без него ссылка в X разворачивается голой строкой', async () => {
    const head = await mountWithSeo(base)
    expect(head).toContain('summary_large_image')
    expect(head).toMatch(/twitter:image/)
  })

  it('JSON-LD появляется ТОЛЬКО по флагу — на каждой странице он размывал бы сигнал', async () => {
    expect(await mountWithSeo(base)).not.toContain('application/ld+json')

    const head = await mountWithSeo({ ...base, route: '/', softwareApplication: true })
    const raw = head.match(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/)?.[1] ?? ''
    const data = JSON.parse(raw) as Record<string, unknown>
    expect(data['@type']).toBe('SoftwareApplication')
    expect(data.url).toBe(`${LANDING_SITE_URL}/`)
    expect(data.image).toBe(`${LANDING_SITE_URL}/og.png?v=2`)
    expect(data.offers).toMatchObject({ price: 400, priceCurrency: 'BYN', eligibleRegion: 'BY' })
    expect(data.alternateName).toBe('shef.bankimport')
    const blocks = Array.from(head.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/g), m => JSON.parse(m[1]!))
    expect(blocks.find(b => b['@type'] === 'FAQPage')?.mainEntity).toEqual(
      LANDING_QUESTIONS.map(([name, text]) => ({
        '@type': 'Question', name, 'acceptedAnswer': { '@type': 'Answer', 'text': text }
      }))
    )
    expect(head).toContain(`property="og:image:secure_url" content="${LANDING_SITE_URL}/og.png?v=2"`)
    expect(head).toContain(`type="text/markdown" href="${LANDING_SITE_URL}/index.md"`)
    expect((data.publisher as Record<string, unknown>).name).toBe(LANDING_PUBLISHER)
  })

  it('в клиентской копии скрытая цена отсутствует и в разметке', async () => {
    local.value = true
    try {
      const head = await mountWithSeo({ ...base, softwareApplication: true })
      expect(head).toContain('SoftwareApplication')
      expect(head).not.toContain('"offers"')
    } finally {
      local.value = false
    }
  })
})
