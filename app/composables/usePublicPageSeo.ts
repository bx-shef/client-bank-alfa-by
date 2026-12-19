import { LANDING_PUBLISHER, canonicalUrl, ldJson, ogImageUrl } from '~/utils/seo'
import { LANDING_TITLE, LANDING_QUESTIONS, LANDING_PRICING } from '~/utils/landing'

/**
 * Полный SEO-набор публичной страницы (#425): title/description, canonical, OpenGraph, Twitter.
 *
 * Композабл, а не копипаста на каждой странице, по двум причинам. Во-первых, набор большой и
 * «забыть половину» — норма: у прежней страницы партнёров так и было, страница задавала только title/description,
 * а `og:title`/`og:image` подтягивались из корневого `app.vue`, то есть при шаринге показывался
 * текст ГЛАВНОЙ. Во-вторых, `canonical` и `og:url` обязаны быть согласованы между собой и с
 * маршрутом — разъехавшись, они начинают спорить друг с другом.
 *
 * ⚠ Вызывать ТОЛЬКО на публичных страницах (`PUBLIC_ROUTES`). Служебные должны нести `robots:
 * noindex` и никакой соц-меты: это дубли лендинга в выдаче.
 */
export function usePublicPageSeo(opts: {
  /** Маршрут страницы, ровно как в `PUBLIC_ROUTES` (`/`). */
  route: string
  title: string
  /** Короткое описание для выдачи — ~150–160 символов, иначе обрежется на полуслове. */
  description: string
  /** Добавить JSON-LD `SoftwareApplication` (только главная — приложение одно). */
  softwareApplication?: boolean
}): void {
  const localMode = useLocalMode()
  const canonical = canonicalUrl(opts.route)
  const ogImage = ogImageUrl()

  useHead({
    link: [
      { rel: 'canonical', href: canonical },
      { rel: 'alternate', type: 'text/markdown', href: canonicalUrl('/index.md') }
    ]
  })

  useSeoMeta({
    title: opts.title,
    description: opts.description,
    ogTitle: opts.title,
    ogDescription: opts.description,
    ogType: 'website',
    ogUrl: canonical,
    // Имя издателя, а НЕ заголовок: иначе карточка шаринга печатает одну фразу дважды.
    ogSiteName: LANDING_PUBLISHER,
    ogLocale: 'ru_RU',
    ogImage,
    ogImageSecureUrl: ogImage,
    ogImageWidth: 1200,
    ogImageHeight: 630,
    ogImageType: 'image/png',
    ogImageAlt: opts.title,
    twitterCard: 'summary_large_image',
    twitterTitle: opts.title,
    twitterDescription: opts.description,
    twitterImage: ogImage,
    twitterImageAlt: opts.title
  }, { tagPriority: 15 })

  // Структурированные данные (#425). Только на главной: карточка описывает ПРИЛОЖЕНИЕ, и повторять
  // её на каждой странице — размывать сигнал.
  //
  // ⚠ CSP: `application/ld+json` — это data-блок, а не скрипт: браузер его не исполняет, `script-src`
  // к нему не применяется, и хеш в allow-list не нужен. `scripts/csp-hashes.mjs` его тоже намеренно
  // пропускает (регексп исключает `type=*json*`) — иначе allow-list пух бы без пользы. Проверено на
  // собранной странице.
  if (opts.softwareApplication) {
    useHead({
      script: [{
        type: 'application/ld+json',
        // Экранируем `<` сами. Проверено: unhead 2.x и так заменяет `</script` перед вставкой, то
        // есть это ВТОРОЙ рубеж, а не единственный. Держим его потому, что защита живёт в чужой
        // зависимости и держится на её реализации: мажорный апгрейд или переход на другой способ
        // вставки снимут её молча, а цена собственной гарантии — нулевая. `\u003c` — валидный
        // JSON-эскейп, парсеры schema.org его понимают.
        innerHTML: ldJson({
          '@context': 'https://schema.org',
          '@type': 'SoftwareApplication',
          'name': LANDING_TITLE,
          'description': opts.description,
          'url': canonical,
          'image': ogImage,
          'applicationCategory': 'BusinessApplication',
          'operatingSystem': 'Bitrix24',
          'inLanguage': 'ru',
          'alternateName': 'shef.bankimport',
          'publisher': { '@type': 'Organization', 'name': LANDING_PUBLISHER, 'url': 'https://offer.bx-shef.by/' },
          'offers': localMode
            ? undefined
            : {
                '@type': 'Offer',
                'name': 'Годовая лицензия на один портал',
                'price': LANDING_PRICING.client.amount,
                'priceCurrency': 'BYN',
                'eligibleRegion': 'BY',
                'url': canonical + '#price'
              }
        })
      }, {
        type: 'application/ld+json',
        innerHTML: ldJson({
          '@context': 'https://schema.org',
          '@type': 'FAQPage',
          'url': canonical + '#faq',
          'mainEntity': LANDING_QUESTIONS.map(([name, text]) => ({
            '@type': 'Question', name, 'acceptedAnswer': { '@type': 'Answer', 'text': text }
          }))
        })
      }]
    })
  }
}
