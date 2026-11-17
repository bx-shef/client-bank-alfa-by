// util трогает DOM (document/navigator) — в node-tsconfig библиотеки dom нет, подключаем для типов
/// <reference lib="dom" />
import { afterEach, describe, expect, it, vi } from 'vitest'
import { copyToClipboard } from '../app/utils/clipboard'

// «Скопировать» во фрейме Битрикс24: navigator.clipboard там запрещён политикой фрейма,
// поэтому нужен запасной путь через textarea + execCommand. Окружение подменяем вручную (unit-проект — node).

interface FakeArea {
  value: string
  attrs: Record<string, string>
  style: { cssText: string }
  focused: boolean
  selected: boolean
  removed: boolean
  setAttribute: (k: string, v: string) => void
  focus: () => void
  select: () => void
  setSelectionRange: () => void
  remove: () => void
}

function setup(opts: { clipboard?: { writeText: (t: string) => Promise<void> }, exec: () => boolean }) {
  const created: FakeArea[] = []
  const focusBack = vi.fn()
  const doc = {
    body: { appendChild: vi.fn() },
    activeElement: { focus: focusBack },
    execCommand: vi.fn((cmd: string) => (cmd === 'copy' ? opts.exec() : false)),
    createElement: () => {
      const a: FakeArea = {
        value: '', attrs: {}, style: { cssText: '' }, focused: false, selected: false, removed: false,
        setAttribute(k, v) { this.attrs[k] = v },
        focus() { this.focused = true },
        select() { this.selected = true },
        setSelectionRange() {},
        remove() { this.removed = true }
      }
      created.push(a)
      return a
    }
  }
  vi.stubGlobal('document', doc)
  vi.stubGlobal('window', { getSelection: () => ({ removeAllRanges: vi.fn() }) })
  vi.stubGlobal('navigator', { clipboard: opts.clipboard })
  return { created, doc, focusBack }
}

afterEach(() => vi.unstubAllGlobals())

describe('copyToClipboard', () => {
  it('Clipboard API работает — запасной путь не нужен', async () => {
    let got = ''
    const { created } = setup({ clipboard: {
      writeText: async (t) => {
        got = t
      }
    }, exec: () => false })
    expect(await copyToClipboard('KEY-1')).toBe(true)
    expect(got).toBe('KEY-1')
    expect(created).toHaveLength(0)
  })

  it('Clipboard API запрещён фреймом — скрытое textarea и execCommand(copy)', async () => {
    const { created, doc, focusBack } = setup({
      clipboard: { writeText: () => Promise.reject(new Error('NotAllowedError')) },
      exec: () => true
    })
    expect(await copyToClipboard('KEY-2')).toBe(true)
    expect(doc.execCommand).toHaveBeenCalledWith('copy')
    expect(created[0]!.value).toBe('KEY-2')
    expect(created[0]!.attrs.readonly).toBe('')
    expect(created[0]!.removed).toBe(true) // значение в DOM не остаётся
    expect(focusBack).toHaveBeenCalled() // фокус вернулся на кнопку
  })

  it('navigator.clipboard нет совсем — тоже запасной путь', async () => {
    setup({ exec: () => true })
    expect(await copyToClipboard('KEY-3')).toBe(true)
  })

  it('оба пути отказали — false (интерфейс просит скопировать вручную)', async () => {
    const { created } = setup({ clipboard: { writeText: () => Promise.reject(new Error('x')) }, exec: () => false })
    expect(await copyToClipboard('KEY-4')).toBe(false)
    expect(created[0]!.removed).toBe(true)
  })

  it('execCommand бросает — false, не исключение, textarea убрано', async () => {
    const { created } = setup({
      exec: () => {
        throw new Error('x')
      }
    })
    expect(await copyToClipboard('KEY-5')).toBe(false)
    expect(created[0]!.removed).toBe(true)
  })

  it('на сервере (нет document) — false', async () => {
    vi.stubGlobal('document', undefined)
    expect(await copyToClipboard('KEY-6')).toBe(false)
  })
})
