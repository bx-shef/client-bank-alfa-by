import { runInNewContext } from 'node:vm'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { B24_FORM_HOST_ALLOWLIST } from '~/utils/b24Form'

// public/b24-form.html can't import the ES module, so it re-implements the same
// host allowlist + id/secret regex inline. This drift guard fails CI if the two
// enforcement points fall out of sync (same rationale as the OAuth cores, #45).
const html = readFileSync(
  fileURLToPath(new URL('../public/b24-form.html', import.meta.url)),
  'utf8'
)

describe('public/b24-form.html guard parity', () => {
  it('embeds every host from B24_FORM_HOST_ALLOWLIST', () => {
    for (const host of B24_FORM_HOST_ALLOWLIST) {
      expect(html).toContain(`'${host}'`)
    }
  })

  it('embeds the same id/secret regex as b24Form.ts', () => {
    expect(html).toContain('/^[a-zA-Z0-9_-]+$/')
  })

  it('enforces https + the inline/<id>/<secret> shape and never trusts the raw query', () => {
    expect(html).toContain('u.protocol !== \'https:\'')
    expect(html).toContain('parts[0] !== \'inline\'')
  })
})

it('передаёт в форму метки теста и оставляет в Referer только разрешённые константы', () => {
  const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1]
  const properties: Record<string, string> = {}
  const listeners = new Map<string, (event: unknown) => void>()
  let safeUrl = ''
  const marker = { setAttribute() {}, parentNode: { insertBefore() {} } }
  runInNewContext(script!, {
    URL,
    URLSearchParams,
    location: { search: '?script=https://cdn-ru.bitrix24.by/b37817748/crm/form/loader_5.js&form=inline/5/8i8drp&product=shef.bankimport&type=trial&extra=private' },
    history: { replaceState: (_data: unknown, _title: string, url: string) => { safeUrl = url } },
    document: { head: { appendChild() {} }, body: { appendChild() {} }, createElement: () => marker, addEventListener() {} },
    window: { addEventListener: (name: string, fn: (event: unknown) => void) => listeners.set(name, fn) }
  })
  listeners.get('b24:form:init')?.({ detail: { object: {
    setProperty(key: string, value: string) { properties[key] = value }
  } } })
  expect(properties).toEqual({ product: 'shef.bankimport', param_product: 'shef.bankimport', type: 'trial', param_type: 'trial' })
  expect(safeUrl).toBe('/b24-form.html?product=shef.bankimport&type=trial')
})
