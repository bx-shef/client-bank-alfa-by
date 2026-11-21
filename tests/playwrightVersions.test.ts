import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

// CLI и тестовые хуки должны использовать один экземпляр Playwright: иначе визуальный набор
// не регистрируется и падает до первого снимка.
describe('версии Playwright', () => {
  it('фиксирует CLI и тестовый пакет на одной версии', () => {
    const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { devDependencies: Record<string, string> }
    expect(pkg.devDependencies.playwright).toMatch(/^\d+\.\d+\.\d+$/)
    expect(pkg.devDependencies.playwright).toBe(pkg.devDependencies['@playwright/test'])
  })
})
