// Гард #794: iris.css переопределяет переменные темы b24ui. Опечатка в имени не ругается —
// объявление просто не действует (так было с --ui-color-base-bg, #532). Сверяем каждое
// упомянутое имя --ui-*/--b24ui-* с установленным CSS b24ui.
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

function cssFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n)
    return statSync(p).isDirectory() ? cssFiles(p) : p.endsWith('.css') ? [p] : []
  })
}

describe('iris.css', () => {
  it('ссылается только на существующие переменные b24ui', () => {
    const iris = readFileSync('app/assets/css/iris.css', 'utf8')
    const used = new Set(iris.match(/--(?:ui|b24ui)-[a-z0-9-]+/g) ?? [])
    expect(used.size).toBeGreaterThan(0)
    const b24 = cssFiles('node_modules/@bitrix24/b24ui-nuxt/dist/runtime')
      .map(f => readFileSync(f, 'utf8')).join('\n')
    const missing = [...used].filter(n => !new RegExp(`${n}(?![a-z0-9-])`).test(b24))
    expect(missing).toEqual([])
  })
})
