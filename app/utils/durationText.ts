import { pluralRu } from '~/utils/importStatus'

/**
 * Длительность человеческой строкой: «сутки», «2 суток», «15 минут», «3 часа» (#797).
 * Сроки ссылок в тексте мастера берутся ОТСЮДА из тех же констант, что проверяет сервер
 * (`bankConnectTtl.ts`): число, написанное в тексте руками, разошлось бы с настоящим сроком молча.
 * Единица — крупнейшая, на которую срок делится нацело; иначе — минуты (округление вверх).
 */
export function humanDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return ''
  const DAY = 86_400_000
  const HOUR = 3_600_000
  if (ms % DAY === 0) {
    const n = ms / DAY
    return n === 1 ? 'сутки' : `${n} ${pluralRu(n, ['сутки', 'суток', 'суток'])}`
  }
  if (ms % HOUR === 0) {
    const n = ms / HOUR
    return `${n} ${pluralRu(n, ['час', 'часа', 'часов'])}`
  }
  const n = Math.ceil(ms / 60_000)
  return `${n} ${pluralRu(n, ['минуту', 'минуты', 'минут'])}`
}
