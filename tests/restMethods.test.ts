import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'

const rows = readFileSync('docs/REST_METHODS.md', 'utf8').split('\n').filter(line => line.startsWith('| `'))

it('методы Битрикс24 из строковых литералов приложения перечислены в реестре (#781)', () => {
  const names = new Set<string>()
  for (const dir of ['app', 'server']) {
    for (const file of readdirSync(dir, { recursive: true, encoding: 'utf8' })) {
      if (!/\.(vue|ts)$/.test(file)) continue
      const source = readFileSync(join(dir, file), 'utf8')
      for (const match of source.matchAll(/['"]((?:profile|scope)|(?:crm|note|im|imbot|app|user|event|placement|pull|userfieldconfig|department|tasks|disk|bizproc)(?:\.\w+)+)['"]/g)) {
        if (match[1] !== 'app.options') names.add(match[1]!) // источник события синхронизации настроек
      }
    }
  }
  const fields = rows.map(line => line.split('|')[1]!.toLowerCase())
  expect([...names].filter(name => !fields.some(field => field.includes('`' + name.toLowerCase() + '`')))).toEqual([])
  expect(rows.filter(line => ![6, 9].includes(line.split(/(?<!\\)\|/).length))).toEqual([])
})
