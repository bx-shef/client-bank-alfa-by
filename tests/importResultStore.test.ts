import { describe, expect, it } from 'vitest'
import type { QueryFn } from '../server/utils/tokenStore'
import type { ImportRunSummary } from '../app/types/importStatus'
import { deleteImportResultForPortal, getImportResult, getRecognitionMisconfig, markRecognitionMisconfig, saveImportResult, markBankFetch } from '../server/utils/importResultStore'

// Fake pg over an in-memory {member_id → row} map — exercises the store's SQL branches
// (SELECT/INSERT-upsert/DELETE) without a database.
function fakeStore() {
  const rows: Record<string, Record<string, unknown>> = {}
  const query: QueryFn = async (sql, params) => {
    const p = (params ?? []) as unknown[]
    if (sql.trimStart().startsWith('SELECT')) {
      const row = rows[String(p[0])]
      return row ? [row] : []
    }
    // ⚠ Записей ДВЕ, и подставная база обязана их различать — иначе она моделирует ровно ту
    // ошибку, от которой мы уходим: «любой INSERT перезаписывает всю строку».
    if (sql.includes('last_fetch_at')) {
      const prev = rows[String(p[0])] ?? {}
      rows[String(p[0])] = { ...prev, last_fetch_at: '2026-08-23T09:00:00.000Z', last_fetch_ops: p[1] }
      return []
    }
    if (sql.includes('recog_misconfig')) {
      const prev = rows[String(p[0])] ?? {}
      const reason = p[1] as string | null
      rows[String(p[0])] = {
        ...prev,
        recog_misconfig_at: reason == null ? 0 : 1724400000000,
        recog_misconfig_reason: reason
      }
      return []
    }
    if (sql.trimStart().startsWith('INSERT')) {
      const prev = rows[String(p[0])] ?? {}
      rows[String(p[0])] = {
        ...prev,
        state: p[1], last_sync_at: p[2], operations: p[3],
        activities_created: p[4], chat_notified: p[5], errors: JSON.parse(String(p[6]))
      }
      return []
    }
    if (sql.trimStart().startsWith('DELETE')) {
      Reflect.deleteProperty(rows, String(p[0]))
      return []
    }
    return []
  }
  return { query, rows }
}

const run = (over: Partial<ImportRunSummary> = {}): ImportRunSummary => ({
  state: 'ok', lastSyncAt: '2026-07-09T08:00:00.000Z', operations: 5,
  activitiesCreated: 3, chatNotified: 2, errors: [], ...over
})

describe('importResultStore', () => {
  it('returns null when no run recorded', async () => {
    const { query } = fakeStore()
    expect(await getImportResult(query, 'M')).toBeNull()
  })

  it('round-trips a saved run', async () => {
    const { query } = fakeStore()
    await saveImportResult(query, 'M', run())
    expect(await getImportResult(query, 'M')).toEqual({
      state: 'ok', lastSyncAt: '2026-07-09T08:00:00.000Z', operations: 5,
      activitiesCreated: 3, chatNotified: 2, errors: [],
      lastFetchAt: null, lastFetchOps: 0
    })
  })

  it('upserts — the latest run overwrites the previous (one row per portal)', async () => {
    const { query } = fakeStore()
    await saveImportResult(query, 'M', run({ operations: 5 }))
    await saveImportResult(query, 'M', run({ operations: 9, activitiesCreated: 7 }))
    const got = await getImportResult(query, 'M')
    expect(got).toMatchObject({ operations: 9, activitiesCreated: 7 })
  })

  it('keeps portals isolated by member_id', async () => {
    const { query } = fakeStore()
    await saveImportResult(query, 'A', run({ operations: 1 }))
    await saveImportResult(query, 'B', run({ operations: 2 }))
    expect((await getImportResult(query, 'A'))?.operations).toBe(1)
    expect((await getImportResult(query, 'B'))?.operations).toBe(2)
  })

  it('persists a null lastSyncAt and error list', async () => {
    const { query } = fakeStore()
    await saveImportResult(query, 'M', run({ state: 'error', lastSyncAt: null, errors: ['boom'] }))
    expect(await getImportResult(query, 'M')).toEqual({
      state: 'error', lastSyncAt: null, operations: 5, activitiesCreated: 3, chatNotified: 2, errors: ['boom'],
      lastFetchAt: null, lastFetchOps: 0
    })
  })

  it('coerces a corrupt stored state/errors defensively', async () => {
    const { query, rows } = fakeStore()
    rows.M = { state: 'garbage', last_sync_at: null, operations: 4, activities_created: 1, chat_notified: 0, errors: 'not-an-array' }
    expect(await getImportResult(query, 'M')).toEqual({
      state: 'never', lastSyncAt: null, operations: 4, activitiesCreated: 1, chatNotified: 0, errors: [],
      lastFetchAt: null, lastFetchOps: 0
    })
  })

  it('drops non-string entries from a stored errors array', async () => {
    const { query, rows } = fakeStore()
    rows.M = { state: 'error', last_sync_at: null, operations: 0, activities_created: 0, chat_notified: 0, errors: ['ok', 123, null, 'two'] }
    expect((await getImportResult(query, 'M'))?.errors).toEqual(['ok', 'two'])
  })

  it('deletes a portal row (uninstall purge)', async () => {
    const { query } = fakeStore()
    await saveImportResult(query, 'M', run())
    await deleteImportResultForPortal(query, 'M')
    expect(await getImportResult(query, 'M')).toBeNull()
  })
})

describe('отметка обращения к банку (#592)', () => {
  it('пустой забор НЕ затирает сводку прогона', async () => {
    // ⚠ Найдено ревью до выката. У портала ОДИН ряд, а счетов несколько: забор по второму счёту,
    // не принёсший операций, писал бы `operations: 0, state: ok, errors: []` поверх результата
    // первого — и баннер показывал бы «0 операций» о прогоне, который записал в CRM десятки дел.
    // Заодно стиралось бы состояние ошибки и щёлкала метка «последний импорт» на экране готовности.
    const { query } = fakeStore()
    await saveImportResult(query, 'M', run({ operations: 12, activitiesCreated: 9, state: 'ok' }))
    await markBankFetch(query, 'M', 0)
    const after = await getImportResult(query, 'M')
    expect(after?.operations, 'сводка прогона затёрта пустым забором').toBe(12)
    expect(after?.activitiesCreated).toBe(9)
    expect(after?.lastSyncAt).toBe('2026-07-09T08:00:00.000Z')
    expect(after?.lastFetchOps).toBe(0)
    expect(after?.lastFetchAt, 'обращение к банку не отмечено').toBeTruthy()
  })

  it('первый в жизни забор создаёт ряд — даже пустой', async () => {
    // Начать с пустого забора — обычное дело: подключились и сразу нажали «Забрать».
    const { query } = fakeStore()
    await markBankFetch(query, 'M', 3)
    const after = await getImportResult(query, 'M')
    expect(after?.lastFetchOps).toBe(3)
    expect(after?.operations, 'выдумали прогон, которого не было').toBe(0)
  })
})

describe('markRecognitionMisconfig / getRecognitionMisconfig (#595)', () => {
  it('непустая причина ставит признак, чистый прогон его сбрасывает', async () => {
    const { query } = fakeStore()
    await markRecognitionMisconfig(query, 'M', 'deal-field|field|Field not found')
    const set = await getRecognitionMisconfig(query, 'M')
    expect(set?.reason).toBe('deal-field|field|Field not found')
    expect(set?.at).toBeGreaterThan(0)

    // Portal починил карту → чистый прогон → признак гаснет сам.
    await markRecognitionMisconfig(query, 'M', null)
    expect(await getRecognitionMisconfig(query, 'M')).toBeNull()
  })

  it('пустая строка не считается признаком (эквивалент null)', async () => {
    const { query } = fakeStore()
    await markRecognitionMisconfig(query, 'M', '   ')
    expect(await getRecognitionMisconfig(query, 'M')).toBeNull()
  })

  it('не трогает сводку прогона — своя пара колонок', async () => {
    const { query } = fakeStore()
    await saveImportResult(query, 'M', run({ operations: 7, activitiesCreated: 5, state: 'ok' }))
    await markRecognitionMisconfig(query, 'M', 'smart-id|entity|not found')
    const after = await getImportResult(query, 'M')
    expect(after?.operations).toBe(7)
    expect(after?.activitiesCreated).toBe(5)
  })
})

describe('SQL-контракт: анти-воскрешение удалённого портала (#595, класс #505/#510)', () => {
  // ⚠ Оба писателя `import_result` несут `WHERE EXISTS (portal_tokens)`, чтобы задача, доехавшая до
  // воркера ПОСЛЕ ONAPPUNINSTALL, не воскресила строку удалённого портала. Подставная база это
  // условие не моделирует (пишет безусловно), поэтому мутация, снявшая клаузу, оставалась бы
  // зелёной — стережём САМ SQL, как `bankTokenStore.test.ts` стережёт свои WHERE.
  function captureSql() {
    const seen: string[] = []
    const query: QueryFn = async (sql) => {
      seen.push(sql)
      return []
    }
    return { query, seen }
  }

  it('markRecognitionMisconfig гейтит запись по наличию portal_tokens', async () => {
    const { query, seen } = captureSql()
    await markRecognitionMisconfig(query, 'M', 'deal-field|field|x')
    const sql = seen.join('\n')
    expect(sql).toContain('EXISTS (SELECT 1 FROM portal_tokens WHERE member_id = $1)')
    expect(sql).toContain('ON CONFLICT (member_id)')
  })

  it('markBankFetch тоже гейтит (тот же класс)', async () => {
    const { query, seen } = captureSql()
    await markBankFetch(query, 'M', 1)
    expect(seen.join('\n')).toContain('EXISTS (SELECT 1 FROM portal_tokens WHERE member_id = $1)')
  })
})

it('отличает ноль совпадений от отсутствия поиска', async () => {
  const { counterpartyStatus } = await import('../server/utils/importResultStore')
  const run = { processed: 5, skipped: 1, directionSkipped: 1, excluded: 1, nonPayment: 1, unreadableAmount: 1, unmatched: 0 }
  expect(counterpartyStatus(run)).toBeNull()
  expect(counterpartyStatus({ ...run, processed: 6, unmatched: 1 })).toBe(true)
  expect(counterpartyStatus({ ...run, processed: 7, unmatched: 1 })).toBe(false)
})
