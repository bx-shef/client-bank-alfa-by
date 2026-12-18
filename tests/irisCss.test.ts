// Гард #794: iris.css переопределяет переменные и классы темы b24ui. Опечатка в имени не ругается —
// объявление просто не действует (так было с несуществующим токеном фона, #532).
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

function cssFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n)
    return statSync(p).isDirectory() ? cssFiles(p) : p.endsWith('.css') ? [p] : []
  })
}

const iris = readFileSync('app/assets/css/iris.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
const b24 = cssFiles('node_modules/@bxshefby/b24ui-nuxt/dist/runtime')
  .map(f => readFileSync(f, 'utf8')).join('\n')
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&')

describe('iris.css', () => {
  it('переопределяет только переменные, которые b24ui сам объявляет', () => {
    const declared = new Set([...iris.matchAll(/(--(?:ui|b24ui)-[a-z0-9-]+)\s*:/g)].map(m => m[1]!))
    expect(declared.size).toBeGreaterThan(0)
    const missing = [...declared].filter(n => !new RegExp(`${esc(n)}\\s*:`).test(b24))
    expect(missing).toEqual([])
  })

  it('читает только существующие переменные b24ui', () => {
    const used = new Set(iris.match(/--(?:ui|b24ui)-[a-z0-9-]+/g) ?? [])
    const missing = [...used].filter(n => !new RegExp(`${esc(n)}(?![a-z0-9-])`).test(b24))
    expect(missing).toEqual([])
  })

  it('опирается на классы, которые b24ui действительно выпускает', () => {
    for (const cls of ['.ui-btn', '.--style-filled', '.base-mode']) {
      expect(iris).toContain(cls)
      expect(b24).toMatch(new RegExp(`${esc(cls)}(?![a-z0-9-])`))
    }
  })
})
