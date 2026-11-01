import { describe, expect, it } from 'vitest'
import { humanDuration } from '../app/utils/durationText'
import { BANK_KEY_GRANT_TTL_MS, CONNECT_STATE_TTL_MS } from '../app/utils/bankConnectTtl'

describe('humanDuration', () => {
  it('сутки, часы, минуты со склонением', () => {
    expect(humanDuration(86_400_000)).toBe('сутки')
    expect(humanDuration(2 * 86_400_000)).toBe('2 суток')
    expect(humanDuration(3 * 3_600_000)).toBe('3 часа')
    expect(humanDuration(15 * 60_000)).toBe('15 минут')
    expect(humanDuration(21 * 60_000)).toBe('21 минуту')
    expect(humanDuration(90_000)).toBe('2 минуты')
  })

  it('кривое значение — пустая строка, а не «NaN минут»', () => {
    expect(humanDuration(0)).toBe('')
    expect(humanDuration(Number.NaN)).toBe('')
  })

  // Тексты мастера читают именно эти константы: проверяем, что их строки осмысленны.
  it('сроки ссылок подключения', () => {
    expect(humanDuration(BANK_KEY_GRANT_TTL_MS)).toBe('сутки')
    expect(humanDuration(CONNECT_STATE_TTL_MS)).toBe('15 минут')
  })
})
