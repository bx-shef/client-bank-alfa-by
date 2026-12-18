import { describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  handleImportUpload,
  parseManualFileBase64,
  type IngestDeps
} from '../server/utils/importIngest'
import { MAX_UPLOAD_BYTES } from '../app/utils/importUpload'
import type { ParseJob } from '../server/queue/topology'

function fixtureB64(rel: string): string {
  const bytes = readFileSync(fileURLToPath(new URL(`./fixtures/${rel}`, import.meta.url)))
  return bytes.toString('base64')
}

/** Deps that succeed by default; override per test. Captures the enqueued job. */
function fakeDeps(over: Partial<IngestDeps> = {}): { deps: IngestDeps, enqueued: ParseJob[] } {
  const enqueued: ParseJob[] = []
  const deps: IngestDeps = {
    validateFrame: async () => 'user-42',
    licenseAllows: async () => true,
    memberIdByDomain: async () => 'MEMBER-1',
    enqueueParse: async (job) => {
      enqueued.push(job)
      return true
    },
    hash: () => 'HASH',
    ...over
  }
  return { deps, enqueued }
}

const bytes = new TextEncoder().encode('some file bytes')
const input = { accessToken: 'tok', domain: 'p.bitrix24.by', fileName: 'export.txt', bytes }

describe('handleImportUpload', () => {
  it('accepts a valid upload → 202, enqueues a scoped manual parse job', async () => {
    const { deps, enqueued } = fakeDeps()
    const r = await handleImportUpload(deps, input)
    expect(r.status).toBe(202)
    expect(r.body).toMatchObject({ accepted: true, batchId: 'HASH' })
    expect(enqueued).toHaveLength(1)
    expect(enqueued[0]).toMatchObject({
      memberId: 'MEMBER-1', providerId: 'manual', fileName: 'export.txt', fileHash: 'HASH', userId: 'user-42'
    })
    // The file rides in the packet, base64-encoded (no separate store).
    expect(Buffer.from(enqueued[0]!.contentBase64, 'base64').toString()).toBe('some file bytes')
  })

  it('rejects missing frame auth → 400', async () => {
    const { deps } = fakeDeps()
    expect((await handleImportUpload(deps, { ...input, accessToken: '' })).status).toBe(400)
    expect((await handleImportUpload(deps, { ...input, domain: '' })).status).toBe(400)
  })

  it('rejects a bad extension / empty / oversize before any I/O → 400, no enqueue', async () => {
    const memberIdByDomain = vi.fn()
    const { deps, enqueued } = fakeDeps({ memberIdByDomain })
    expect((await handleImportUpload(deps, { ...input, fileName: 'scan.xlsx' })).status).toBe(400)
    expect((await handleImportUpload(deps, { ...input, bytes: new Uint8Array(0) })).status).toBe(400)
    // Oversize is checked on the RAW bytes, BEFORE base64 / portal lookup / REST.
    const big = await handleImportUpload(deps, { ...input, bytes: new Uint8Array(MAX_UPLOAD_BYTES + 1) })
    expect(big.status).toBe(400)
    expect(enqueued).toHaveLength(0)
    expect(memberIdByDomain).not.toHaveBeenCalled()
  })

  it('rejects when the portal is not installed (no key) → 409, no enqueue', async () => {
    const validateFrame = vi.fn()
    const { deps, enqueued } = fakeDeps({ memberIdByDomain: async () => null, validateFrame })
    const r = await handleImportUpload(deps, input)
    expect(r.status).toBe(409)
    expect(enqueued).toHaveLength(0)
    // We reject on the missing key BEFORE spending a REST validation call.
    expect(validateFrame).not.toHaveBeenCalled()
  })

  it('rejects a frame token that is not valid for this portal → 403', async () => {
    const boom = async () => {
      throw new Error('B24 REST profile failed')
    }
    const { deps, enqueued } = fakeDeps({ validateFrame: boom })
    const r = await handleImportUpload(deps, input)
    expect(r.status).toBe(403)
    expect(enqueued).toHaveLength(0)
  })

  it('surfaces an unavailable queue → 503', async () => {
    const { deps } = fakeDeps({ enqueueParse: async () => false })
    expect((await handleImportUpload(deps, input)).status).toBe(503)
  })
})

// ⚠ ЦЕНТРАЛЬНОЕ УТВЕРЖДЕНИЕ #700 И ЕГО ЕДИНСТВЕННЫЙ ЗАМОК. Воркер обязан декодировать файл ТЕМ ЖЕ
// правилом, что и браузер; вернуть здесь жёсткий `windows-1251` — и разбор CP866-выписки останется
// структурно верным (звёздочки, цифры и счета лежат в ASCII), а назначение платежа уедет мусором в
// CRM клиента. Замерено: до этого теста такая мутация проходила ВЕСЬ юнит-прогон зелёной — то есть
// инвариант был заявлен в комментариях и коммите, но не держался ничем.
describe('parseManualFileBase64: воркер декодирует ТЕМ ЖЕ правилом, что и браузер (#700)', () => {
  it('CP866-выписка доезжает до воркера с читаемым назначением', async () => {
    const items = await parseManualFileBase64(fixtureB64('paritet/settlement-byn.txt'))
    expect(items).toHaveLength(2)
    expect(items[0]!.purpose).toContain('Комиссионное вознаграждение')
    expect(items[0]!.currency).toBe('BYN')
  })

  it('CP1251-выписка по-прежнему читается верно — правило не сломало прежние форматы', async () => {
    const items = await parseManualFileBase64(fixtureB64('client-bank/demo-prior-byn.txt'))
    expect(items.length).toBeGreaterThan(0)
    expect(items.some(i => /[А-Яа-я]/.test(i.purpose))).toBe(true)
  })
})

describe('parseManualFileBase64 (real fixtures, windows-1251)', () => {
  it('parses a client-bank text export carried as base64', async () => {
    const items = await parseManualFileBase64(fixtureB64('client-bank/demo-prior-byn.txt'))
    expect(items.length).toBeGreaterThan(0)
    expect(items[0]).toHaveProperty('direction')
  })

  it('parses a 1CClientBankExchange export carried as base64', async () => {
    const items = await parseManualFileBase64(fixtureB64('1c-exchange/demo-1c.txt'))
    expect(items.length).toBeGreaterThan(0)
  })

  it('parses a Type=4 «за период» Альфа export through the base64 round-trip (no mojibake)', async () => {
    const items = await parseManualFileBase64(fixtureB64('client-bank/demo-type4-alfa.txt'))
    expect(items.length).toBeGreaterThan(1)
    expect(JSON.stringify(items)).not.toContain('�')
  })

  it('throws on an unrecognized format', async () => {
    const b64 = Buffer.from('not a statement').toString('base64')
    await expect(parseManualFileBase64(b64)).rejects.toThrow(/Неизвестный формат/)
  })

  // ⚠ PDF без загрузчика обязан ОТКАЗАТЬ, а не отдать пустой список: воркер — единственный
  // авторитет разбора, и «0 операций» на файле с платежами выглядит как пустая выписка банка.
  it('PDF без загрузчика pdf.js — честный отказ, а не пустой разбор (#737)', async () => {
    const b64 = Buffer.from('%PDF-1.4\n%fake').toString('base64')
    await expect(parseManualFileBase64(b64)).rejects.toThrow(/Разбор PDF/)
  })

  it('отметка «принято» ставится ПОСЛЕ постановки в очередь', async () => {
    // Иначе при недоступной очереди осталась бы строка «принято», которую ничто и никогда не
    // завершит — сотрудник ждал бы итога вечно.
    const markQueued = vi.fn(async () => {})
    const { deps } = fakeDeps({ enqueueParse: async () => false, markQueued })
    const res = await handleImportUpload(deps, input)
    expect(res.status).toBe(503)
    expect(markQueued).not.toHaveBeenCalled()
  })

  it('сбой учёта НЕ отменяет уже принятый файл', async () => {
    const markQueued = vi.fn(async () => {
      throw new Error('db down')
    })
    const { deps } = fakeDeps({ markQueued })
    const res = await handleImportUpload(deps, input)
    expect(res.status).toBe(202)
  })
})

// Гейт «моей компании» (#493) — проводка, а не чистый классификатор. Ревью нашло, что проверялся
// только чистый `myCompanyGate`, а САМА развилка в роуте — нет: рефакторинг мог бы молча вывернуть
// её наизнанку, и ни один тест не покраснел бы. А цена ошибки высокая в обе стороны: пропустить
// платежи в никуда или отказать порталу, который настроен нормально.
describe('handleImportUpload — предусловие «моя компания» (#493)', () => {
  it('нет компании, отмеченной «моей» → 409 с объяснением и причиной', async () => {
    const { deps, enqueued } = fakeDeps({ myCompanyGate: async () => 'no-company' })
    const r = await handleImportUpload(deps, input)
    expect(r.status).toBe(409)
    expect(r.body.reason).toBe('no-company')
    expect(String(r.body.error)).toContain('Моя компания')
    expect(enqueued).toHaveLength(0) // файл не принят — обрабатывать его некуда
  })

  it('компания есть, но без расчётного счёта → своя причина (чинится на другом экране)', async () => {
    const { deps } = fakeDeps({ myCompanyGate: async () => 'no-account' })
    const r = await handleImportUpload(deps, input)
    expect(r.status).toBe(409)
    expect(r.body.reason).toBe('no-account')
  })

  it('всё настроено → загрузка принимается как обычно', async () => {
    const { deps, enqueued } = fakeDeps({ myCompanyGate: async () => 'ok' })
    expect((await handleImportUpload(deps, input)).status).toBe(202)
    expect(enqueued).toHaveLength(1)
  })

  it('CRM не ответила → загрузка ПРОХОДИТ (fail-open): «не смогли спросить» ≠ «не настроено»', async () => {
    const { deps, enqueued } = fakeDeps({
      myCompanyGate: async () => {
        throw new Error('rest down')
      }
    })
    expect((await handleImportUpload(deps, input)).status).toBe(202)
    expect(enqueued).toHaveLength(1)
  })

  it('гейт спрашивают ТОЛЬКО после проверки токена — иначе это бесплатный вызов в чужой портал', async () => {
    let asked = false
    const { deps } = fakeDeps({
      validateFrame: async () => {
        throw new Error('bad token')
      },
      myCompanyGate: async () => {
        asked = true
        return 'ok'
      }
    })
    const r = await handleImportUpload(deps, input)
    expect(r.status).toBe(403)
    expect(asked).toBe(false)
  })
})

it('отказывает до постановки файла в очередь без лицензии', async () => {
  const { deps, enqueued } = fakeDeps({ licenseAllows: async () => false })
  expect(await handleImportUpload(deps, input)).toMatchObject({ status: 402, body: { reason: 'license_required' } })
  expect(enqueued).toHaveLength(0)
})
