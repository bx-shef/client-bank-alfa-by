import { describe, expect, it } from 'vitest'
import { PREVIEW_READINESS, readinessProgress } from '../app/utils/readinessPreview'

describe('readinessProgress (#809)', () => {
  it('считает выполненные и проценты', () => {
    const p = readinessProgress([
      { key: 'bank', title: '', ok: true, detail: '', hint: '' },
      { key: 'chat', title: '', ok: false, detail: '', hint: '' },
      { key: 'poll', title: '', ok: true, detail: '', hint: '' }
    ])
    expect(p).toEqual({ done: 2, total: 3, percent: 67, label: '2 из 3' })
  })

  it('пустой список — 0 %, без деления на ноль', () => {
    expect(readinessProgress([])).toEqual({ done: 0, total: 0, percent: 0, label: '0 из 0' })
  })

  it('фикстура показывает ОБА состояния и уникальные ключи', () => {
    expect(PREVIEW_READINESS.some(i => i.ok)).toBe(true)
    expect(PREVIEW_READINESS.some(i => !i.ok)).toBe(true)
    expect(new Set(PREVIEW_READINESS.map(i => i.key)).size).toBe(PREVIEW_READINESS.length)
    // У красной строки обязано быть действие — иначе превью документировало бы тупик.
    for (const i of PREVIEW_READINESS.filter(x => !x.ok)) expect(i.hint).not.toBe('')
  })
})
