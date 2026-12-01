import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { StatementItem } from '../app/types/statement'
import {
  ACTIVITY_DELETE_METHOD, ACTIVITY_UPDATE_METHOD, TODO_ACTIVITY_ADD_METHOD
} from '../app/utils/todoActivity'
import { ACTIVITY_BLOCKS_SET_METHOD } from '../app/utils/activityBlocks'
import { ACTIVITY_LIST_METHOD } from '../server/utils/activityMarkerLookup'
import { extractTodoActivityId, resetCurrencyCache, resetMarkerProof, writeTodoActivityViaRest } from '../server/utils/todoActivityWrite'

// Универсальное дело не принимает маркер в том же вызове, которым создаётся (#495) — маркер и
// тип описания живут только в `crm.activity.update`. Значит между вызовами есть окно, в котором
// дело существует БЕЗ маркера, а такое дело невидимо для дедупа навсегда: повтор заведёт второе,
// а первое останется висеть. Здесь закреплена компенсация — упавший update сносит сироту.

function item(over: Partial<StatementItem> = {}): StatementItem {
  return {
    account: 'A', docId: 'D1', direction: 'credit', amount: 10, currency: 'BYN',
    purpose: 'p', counterparty: { name: 'C', unp: '1', account: 'BY1' },
    acceptDate: '2026-08-15T00:00:00.000Z', ...over
  }
}

describe('extractTodoActivityId', () => {
  it('читает обе формы ответа портала', () => {
    // Ошибиться тут — тихо: null читается как «ничего не записано», маркер не ставится,
    // и каждый опрос создаёт дело заново.
    expect(extractTodoActivityId({ result: { id: 55 } })).toBe('55')
    expect(extractTodoActivityId({ result: 55 })).toBe('55')
  })

  it('нечисловой/пустой id — null, а не «успех»', () => {
    expect(extractTodoActivityId({ result: {} })).toBeNull()
    expect(extractTodoActivityId({ result: '' })).toBeNull()
    expect(extractTodoActivityId({ result: { id: 'abc' } })).toBeNull()
    expect(extractTodoActivityId({})).toBeNull()
  })
})

describe('writeTodoActivityViaRest', () => {
  it('создаёт дело, СРАЗУ ставит маркер и вешает блоки карточки', async () => {
    const calls: string[] = []
    const call = vi.fn(async (method: string) => {
      calls.push(method)
      return method === TODO_ACTIVITY_ADD_METHOD ? { result: { id: 7 } } : { result: true }
    })
    await expect(writeTodoActivityViaRest(item(), '42', call)).resolves.toBe('7')
    // ⚠ Блоки (#729) — ТРЕТЬИМ и строго ПОСЛЕ маркера: до него дело ещё может быть удалено
    // компенсацией, и оформлять нечего.
    expect(calls).toEqual([TODO_ACTIVITY_ADD_METHOD, ACTIVITY_UPDATE_METHOD, ACTIVITY_BLOCKS_SET_METHOD])
  })

  it('ответственный компании уходит в todo.add; без него параметра нет вовсе (решение 2026-09-29)', async () => {
    const sent: Record<string, unknown>[] = []
    const call = vi.fn(async (method: string, params: Record<string, unknown>) => {
      if (method === TODO_ACTIVITY_ADD_METHOD) sent.push(params)
      return method === TODO_ACTIVITY_ADD_METHOD ? { result: { id: 7 } } : { result: true }
    })
    await writeTodoActivityViaRest(item(), '42', call, undefined, undefined, undefined, undefined, 17)
    await writeTodoActivityViaRest(item(), '42', call)
    expect(sent[0]).toMatchObject({ ownerId: 42, responsibleId: 17 })
    // ⚠ Отсутствие — не `responsibleId: undefined` и не 0: портал ответственного не проверяет и
    // сохранил бы что дали (замер коробки), то есть дело осталось бы вовсе без ответственного.
    expect('responsibleId' in sent[1]!).toBe(false)
  })

  it('ЗАГОЛОВОК дела подписывает сумму справочником ПОРТАЛА, а не своим (#729)', async () => {
    // ⚠ Мутационно проверено: без этого случая «уронить справочник по дороге до заголовка»
    // проходило зелёным — блоки-то формат получали, и расхождение было видно только на живой
    // карточке, где заголовок печатал «10,00 BYN» над таблицей с «10,00 руб.».
    resetCurrencyCache()
    let title = ''
    const call = vi.fn(async (method: string, params: Record<string, unknown>) => {
      if (method === 'crm.currency.list') {
        return { result: [{ CURRENCY: 'BYN', FORMAT_STRING: '# руб.', DECIMALS: 2 }] }
      }
      if (method === TODO_ACTIVITY_ADD_METHOD) {
        title = String((params as { title?: unknown }).title ?? '')
        return { result: { id: 7 } }
      }
      // Маркер обязан находиться: иначе самопроверка снесёт дело и до заголовка дело не дойдёт.
      if (method === ACTIVITY_LIST_METHOD) return { result: [{ ID: 7 }] }
      return { result: true }
    })
    resetMarkerProof()
    await writeTodoActivityViaRest(item(), '42', call, undefined, 'M')
    expect(title).toContain('10,00 руб.')
    expect(title).not.toContain('BYN')
    resetCurrencyCache()
  })

  it('закрытое дело — ОТДЕЛЬНЫМ вызовом после маркера; его отказ НЕ удаляет дело и не роняет запись', async () => {
    // ⚠ В вызове маркера закрытия быть не должно: отказ маркера компенсируется удалением дела,
    // и портал, не принявший закрытие, терял бы каждую операцию.
    const seen: { method: string, params: Record<string, unknown> }[] = []
    const call = vi.fn(async (method: string, params: Record<string, unknown>) => {
      seen.push({ method, params })
      if (method === ACTIVITY_UPDATE_METHOD && (params.fields as Record<string, unknown>).COMPLETED) throw new Error('nope')
      return method === TODO_ACTIVITY_ADD_METHOD ? { result: { id: 7 } } : { result: true }
    })
    await expect(writeTodoActivityViaRest(item(), '42', call, undefined, undefined, undefined, undefined, undefined, true)).resolves.toBe('7')
    const updates = seen.filter(c => c.method === ACTIVITY_UPDATE_METHOD).map(c => c.params.fields as Record<string, unknown>)
    expect(updates[0]).not.toHaveProperty('COMPLETED')
    expect(updates.at(-1)).toEqual({ COMPLETED: 'Y' })
    expect(seen.some(c => c.method === ACTIVITY_DELETE_METHOD)).toBe(false)
  })

  it('по умолчанию дело открыто — вызова закрытия нет', async () => {
    const seen: Record<string, unknown>[] = []
    const call = vi.fn(async (method: string, params: Record<string, unknown>) => {
      seen.push(params)
      return method === TODO_ACTIVITY_ADD_METHOD ? { result: { id: 7 } } : { result: true }
    })
    await writeTodoActivityViaRest(item(), '42', call)
    expect(JSON.stringify(seen)).not.toContain('COMPLETED')
  })

  it('отказ блоков НЕ роняет запись — операция уже зачтена дедупом', async () => {
    // ⚠ Проброс отменил бы обработку всей оставшейся пачки, ничего не починив: повтор упрётся
    // в маркер и до блоков не дойдёт. Тот же довод, что у привязок дела (#579).
    const call = vi.fn(async (method: string) => {
      if (method === ACTIVITY_BLOCKS_SET_METHOD) throw new Error('blocks refused')
      return method === TODO_ACTIVITY_ADD_METHOD ? { result: { id: 7 } } : { result: true }
    })
    await expect(writeTodoActivityViaRest(item(), '42', call)).resolves.toBe('7')
  })

  it('маркер ставится на СОЗДАННОЕ дело и несёт тип описания', async () => {
    const seen: Record<string, unknown>[] = []
    const call = vi.fn(async (method: string, params: Record<string, unknown>) => {
      seen.push({ method, params })
      return method === TODO_ACTIVITY_ADD_METHOD ? { result: { id: 9 } } : { result: true }
    })
    await writeTodoActivityViaRest(item(), '42', call)
    const update = seen[1] as { params: { id: number, fields: Record<string, unknown> } }
    expect(update.params.id).toBe(9)
    expect(update.params.fields).toMatchObject({ ORIGIN_ID: 'A|D1', DESCRIPTION_TYPE: 3 })
  })

  it('⚠ упавший update СНОСИТ сироту и пробрасывает ИСХОДНУЮ ошибку', async () => {
    // Дело без маркера хуже отсутствующего: дедуп его не найдёт никогда, и повтор задачи
    // положит рядом второе. Поэтому откатываем и падаем — BullMQ повторит с чистого места.
    const calls: string[] = []
    const call = vi.fn(async (method: string) => {
      calls.push(method)
      if (method === TODO_ACTIVITY_ADD_METHOD) return { result: { id: 11 } }
      if (method === ACTIVITY_UPDATE_METHOD) throw new Error('update boom')
      return { result: true }
    })
    await expect(writeTodoActivityViaRest(item(), '42', call)).rejects.toThrow('update boom')
    expect(calls).toEqual([TODO_ACTIVITY_ADD_METHOD, ACTIVITY_UPDATE_METHOD, ACTIVITY_DELETE_METHOD])
  })

  it('если и удаление не вышло — всё равно виден ИСХОДНЫЙ отказ, а сирота названа в логе', async () => {
    // Ошибка удаления не объясняет, что произошло; объясняет первая. Но про сироту сказать надо,
    // иначе дубль появится «сам по себе» через сутки.
    // ⚠ Ловим ПОТОК, а не `console.error`: с #529 строка уходит в `process.stdout` через
    // обработчик логгера, и шпион на консоли молчал бы, оставляя тест зелёным ни о чём.
    const chunks: string[] = []
    const err = vi.spyOn(process.stdout, 'write').mockImplementation((c: unknown) => {
      chunks.push(String(c))
      return true
    })
    const call = vi.fn(async (method: string) => {
      if (method === TODO_ACTIVITY_ADD_METHOD) return { result: { id: 12 } }
      throw new Error(method === ACTIVITY_UPDATE_METHOD ? 'update boom' : 'delete boom')
    })
    await expect(writeTodoActivityViaRest(item(), '42', call)).rejects.toThrow('update boom')
    expect(err.mock.calls.flat().join(' ')).toContain('12')
    err.mockRestore()
  })

  it('портал не вернул id → null и НИКАКИХ дальнейших вызовов', async () => {
    // Ставить маркер не на что, сносить нечего. Вызывающий посчитает операцию незаписанной
    // и повторит на следующем опросе — прежний контракт.
    const calls: string[] = []
    const call = vi.fn(async (method: string) => {
      calls.push(method)
      return { result: {} }
    })
    await expect(writeTodoActivityViaRest(item(), '42', call)).resolves.toBeNull()
    expect(calls).toEqual([TODO_ACTIVITY_ADD_METHOD])
  })

  it('отказ САМОГО создания пробрасывается без попытки чистки', async () => {
    const call = vi.fn(async () => {
      throw new Error('add boom')
    })
    await expect(writeTodoActivityViaRest(item(), '42', call)).rejects.toThrow('add boom')
    expect(call).toHaveBeenCalledTimes(1)
  })
})

describe('маркер проверяется на деле, а не на слово (#495)', () => {
  // Компенсирующее удаление закрывает update, который УПАЛ. Оно не закрывает update, который
  // отчитался успехом, а поле не поставил — и это отказ молчаливый, полный и неограниченный:
  // следующий прогон не найдёт маркер, и каждая операция будет записываться заново, каждый опрос,
  // вечно, в CRM клиента. Юнит-тесты этого исключить не могут (они не знают, что реальный портал
  // делает с этими полями), поэтому код проверяет сам — один раз на портал на процесс.
  beforeEach(resetMarkerProof)
  /** Ретрай проверки не должен тратить реальные секунды в тестах. */
  const noSleep = async () => {}

  const subject = item({ docId: 'v1' })

  function calls(markerFound: boolean) {
    const seen: string[] = []
    const call = async (method: string) => {
      seen.push(method)
      if (method === TODO_ACTIVITY_ADD_METHOD) return { result: { id: 77 } }
      if (method === ACTIVITY_LIST_METHOD) return { result: markerFound ? [{ ID: 77 }] : [] }
      return { result: true }
    }
    return { call, seen }
  }

  it('лаг индексации не хоронит здоровый портал: со второй попытки маркер найден', async () => {
    // «Не нашлось сразу» и «не ставится» — разные факты, и бросать джобу заслуживает только второй.
    // Одноразовая проверка провалила бы ПЕРВУЮ джобу каждого исправного портала.
    let listCalls = 0
    const call = async (method: string) => {
      if (method === TODO_ACTIVITY_ADD_METHOD) return { result: { id: 77 } }
      if (method === ACTIVITY_LIST_METHOD) {
        listCalls += 1
        return { result: listCalls >= 2 ? [{ ID: 77 }] : [] }
      }
      return { result: true }
    }
    expect(await writeTodoActivityViaRest(subject, '5', call, undefined, 'M1', noSleep)).toBe('77')
    expect(listCalls).toBe(2)
  })

  it('маркер находится — запись успешна, проверка больше не повторяется', async () => {
    const { call, seen } = calls(true)
    expect(await writeTodoActivityViaRest(subject, '5', call, undefined, 'M1', noSleep)).toBe('77')
    expect(seen.filter(m => m === ACTIVITY_LIST_METHOD)).toHaveLength(1)

    // Второй платёж того же портала проверку уже не платит.
    await writeTodoActivityViaRest(item({ docId: 'v2' }), '5', call, undefined, 'M1', noSleep)
    expect(seen.filter(m => m === ACTIVITY_LIST_METHOD)).toHaveLength(1)
  })

  it('маркер НЕ находится — падаем громко И сносим за собой дело', async () => {
    // Без сноса каждая попытка BullMQ оставляла бы по одному ненаходимому делу: джоба падает,
    // ретрай не находит маркер, пишет заново, снова падает. Ограниченно числом попыток — но ноль
    // лучше, чем «немного», а если маркер на самом деле стоял и мы его просто не прочитали,
    // удаление тоже безвредно: повторный прогон создаст дело заново.
    const { call, seen } = calls(false)
    await expect(writeTodoActivityViaRest(subject, '5', call, undefined, 'M1', noSleep))
      .rejects.toThrow(/marker/i)
    expect(seen).toContain(ACTIVITY_DELETE_METHOD)
  })

  it('каждый портал проверяется отдельно — поведение может отличаться', async () => {
    const { call, seen } = calls(true)
    await writeTodoActivityViaRest(subject, '5', call, undefined, 'M1', noSleep)
    await writeTodoActivityViaRest(subject, '5', call, undefined, 'M2', noSleep)
    expect(seen.filter(m => m === ACTIVITY_LIST_METHOD)).toHaveLength(2)
  })

  it('без portalId проверки нет — смоук-скрипт и старые вызовы работают как раньше', async () => {
    const { call, seen } = calls(false)
    expect(await writeTodoActivityViaRest(subject, '5', call)).toBe('77')
    expect(seen).not.toContain(ACTIVITY_LIST_METHOD)
  })
})
