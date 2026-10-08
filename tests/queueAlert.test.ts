import { describe, expect, it } from 'vitest'
import {
  FAILURE_PERSIST_MS, holdTransientFailures,
  DEFAULT_STALL_BUDGET_MS, FAILURE_ALERT_THRESHOLD, STALL_BUDGET_MS,
  evaluateQueueHealth, stallBudgetMs, type QueueHealthInput
} from '../server/utils/queueAlert'
import { QUEUE_NAMES } from '../server/queue/topology'

// Alerting core (#426, port from ai-price-import). What these tests protect is not the arithmetic —
// it is the two failure modes the design exists to avoid: a green screen during a total outage, and
// a channel so noisy nobody reads it when it finally matters.

const q = (over: Partial<QueueHealthInput> & { queue: string }): QueueHealthInput => ({
  oldestPendingAgeMs: null, pending: 0, recentFailures: 0, ...over
})

const MIN = 60_000

describe('evaluateQueueHealth', () => {
  it('healthy pipeline produces no alerts', () => {
    expect(evaluateQueueHealth([q({ queue: 'crm-sync', pending: 900, oldestPendingAgeMs: 30_000 })])).toEqual([])
  })

  it('an unreadable queue is reported — never rendered as empty-and-healthy', () => {
    // The most dangerous lie in the whole design: stats.ts answers a dead Redis with zeros, so a
    // total outage would otherwise look like an idle, healthy pipeline.
    const out = evaluateQueueHealth([q({ queue: 'crm-sync', unreadable: true })])
    expect(out).toHaveLength(1)
    expect(out[0]!.kind).toBe('unreadable')
  })

  it('unreadable suppresses the other verdicts (no data ⇒ no invented judgement)', () => {
    const out = evaluateQueueHealth([q({ queue: 'crm-sync', unreadable: true, oldestPendingAgeMs: 99 * 60 * MIN, recentFailures: 50 })])
    expect(out.map(a => a.kind)).toEqual(['unreadable'])
  })

  it('stall fires on the oldest job age, not on backlog size (a quiet queue can stall too)', () => {
    const out = evaluateQueueHealth([q({ queue: 'crm-sync', pending: 1, oldestPendingAgeMs: 25 * MIN })])
    expect(out.map(a => a.kind)).toEqual(['stalled'])
    expect(out[0]!.text).toContain('crm-sync')
  })

  it('a big but FRESH backlog is silent (draining normally is not a fault)', () => {
    expect(evaluateQueueHealth([q({ queue: 'crm-sync', pending: 5000, oldestPendingAgeMs: 60_000 })])).toEqual([])
  })

  it('failing fires at the threshold and is NOT also reported as a stall', () => {
    const out = evaluateQueueHealth([q({ queue: 'file-parse', recentFailures: FAILURE_ALERT_THRESHOLD })])
    expect(out.map(a => a.kind)).toEqual(['failing'])
  })

  it('below the threshold stays silent', () => {
    expect(evaluateQueueHealth([q({ queue: 'file-parse', recentFailures: FAILURE_ALERT_THRESHOLD - 1 })])).toEqual([])
  })

  it('a stalled AND failing queue reports both (different actions)', () => {
    const out = evaluateQueueHealth([q({ queue: 'crm-sync', oldestPendingAgeMs: 25 * MIN, pending: 4, recentFailures: 9 })])
    expect(out.map(a => a.kind)).toEqual(['stalled', 'failing'])
  })

  it('long ages read as hours, not as «380 мин»', () => {
    const out = evaluateQueueHealth([q({ queue: 'bank-fetch', pending: 3, oldestPendingAgeMs: 7 * 60 * MIN })])
    expect(out[0]!.text).toContain('7 ч')
  })

  it('declines the Russian counts — «1 задача ждёт», not «1 задач ждут»', () => {
    // Caught by the live smoke, not by a unit test: the alert text is the whole product here, and
    // a message that reads as machine output is one the reader trusts less.
    const one = evaluateQueueHealth([q({ queue: 'crm-sync', pending: 1, oldestPendingAgeMs: 25 * MIN })])
    expect(one[0]!.text).toContain('1 задача ждёт')
    const few = evaluateQueueHealth([q({ queue: 'crm-sync', pending: 3, oldestPendingAgeMs: 25 * MIN })])
    expect(few[0]!.text).toContain('3 задачи ждут')
    const many = evaluateQueueHealth([q({ queue: 'crm-sync', pending: 11, oldestPendingAgeMs: 25 * MIN })])
    expect(many[0]!.text).toContain('11 задач ждут')
    // 21, not 1: the failing rule only fires at FAILURE_ALERT_THRESHOLD (3), so the singular form
    // is reachable only at 21/31/… — which is exactly the case a naive «${n} задач» gets wrong.
    expect(evaluateQueueHealth([q({ queue: 'crm-sync', recentFailures: 21 })])[0]!.text).toContain('21 задача исчерпала')
    expect(evaluateQueueHealth([q({ queue: 'crm-sync', recentFailures: 5 })])[0]!.text).toContain('5 задач исчерпали')
    expect(evaluateQueueHealth([q({ queue: 'crm-sync', recentFailures: 3 })])[0]!.text).toContain('3 задачи исчерпали')
  })
})

describe('per-queue stall budgets (#426 — the domain divergence from the source port)', () => {
  it('EVERY queue has a FINITE budget — «покрыта» не должно означать «невидима»', () => {
    // Слабая версия этого теста проверяла лишь наличие ключа, а `null` её удовлетворял — то есть
    // очередь могла «пройти проверку» и при этом быть полностью невидимой для правила простоя.
    // Ровно так и случилось с `trigger-fire`: правило выключено, а при мёртвом воркере не
    // срабатывает и правило падений (некому исчерпывать попытки) — очередь выпадала из алертинга.
    for (const name of QUEUE_NAMES) {
      const budget = STALL_BUDGET_MS[name]
      expect(budget, `у очереди ${name} нет бюджета простоя`).not.toBeUndefined()
      expect(budget, `очередь ${name} освобождена от правила простоя — она станет невидимой при мёртвом воркере`).not.toBeNull()
      expect(budget!).toBeGreaterThan(0)
    }
  })

  it('trigger-fire: 34-часовой backoff молчит, мёртвый воркер — нет (#79)', () => {
    // Задача ждёт в `delayed`, пока админ портала зарегистрирует CODE: 12 попыток по 60с·2^(n-1)
    // дают ~34 ч штатного ожидания. Бюджет обязан быть ВЫШЕ этой лестницы, но конечным.
    const ladderMs = 60_000 * (2 ** 11 - 1)
    expect(stallBudgetMs('trigger-fire')!).toBeGreaterThan(ladderMs)
    expect(evaluateQueueHealth([q({ queue: 'trigger-fire', pending: 2, oldestPendingAgeMs: ladderMs })])).toEqual([])
    const dead = evaluateQueueHealth([q({ queue: 'trigger-fire', pending: 2, oldestPendingAgeMs: 60 * 60 * MIN })])
    expect(dead.map(a => a.kind)).toEqual(['stalled'])
  })

  it('feedback-post: бюджет выше собственной лестницы ретраев (8 попыток, ~64 мин)', () => {
    const ladderMs = 30_000 * (2 ** 7 - 1)
    expect(stallBudgetMs('feedback-post')!).toBeGreaterThan(ladderMs)
  })

  it('граница бюджета: ровно на бюджете ещё молчим, на миллисекунду позже — тревога', () => {
    const budget = stallBudgetMs('crm-sync')!
    expect(evaluateQueueHealth([q({ queue: 'crm-sync', pending: 1, oldestPendingAgeMs: budget })])).toEqual([])
    expect(evaluateQueueHealth([q({ queue: 'crm-sync', pending: 1, oldestPendingAgeMs: budget + 1 })]).map(a => a.kind)).toEqual(['stalled'])
  })

  it('trigger-fire всё равно репортит FAILING — исчерпание 12 попыток стоит знать', () => {
    const out = evaluateQueueHealth([q({ queue: 'trigger-fire', recentFailures: 5 })])
    expect(out.map(a => a.kind)).toEqual(['failing'])
  })

  it('bank-fetch tolerates a long sweep — the poller is rate-capped BY DESIGN (A8)', () => {
    // A flat 20-minute threshold (the source's single constant) would page constantly at
    // marketplace scale, where a full sweep legitimately takes hours.
    expect(evaluateQueueHealth([q({ queue: 'bank-fetch', pending: 400, oldestPendingAgeMs: 90 * MIN })])).toEqual([])
    expect(evaluateQueueHealth([q({ queue: 'bank-fetch-prior', pending: 400, oldestPendingAgeMs: 90 * MIN })])).toEqual([])
  })

  it('…but a bank queue that is truly dead still surfaces eventually', () => {
    const out = evaluateQueueHealth([q({ queue: 'bank-fetch', pending: 400, oldestPendingAgeMs: 8 * 60 * MIN })])
    expect(out.map(a => a.kind)).toEqual(['stalled'])
  })

  it('feedback-post tolerates its ~1h retry backoff but not a full stall', () => {
    expect(evaluateQueueHealth([q({ queue: 'feedback-post', pending: 1, oldestPendingAgeMs: 70 * MIN })])).toEqual([])
    const out = evaluateQueueHealth([q({ queue: 'feedback-post', pending: 1, oldestPendingAgeMs: 3 * 60 * MIN })])
    expect(out.map(a => a.kind)).toEqual(['stalled'])
  })

  it('fast paths keep the tight budget — a stalled b24-events means portals lose tokens silently', () => {
    const out = evaluateQueueHealth([q({ queue: 'b24-events', pending: 1, oldestPendingAgeMs: 25 * MIN })])
    expect(out.map(a => a.kind)).toEqual(['stalled'])
  })

  it('an unknown queue gets a generous but NON-null default (never invisible to alerting)', () => {
    expect(stallBudgetMs('some-future-queue')).toBe(DEFAULT_STALL_BUDGET_MS)
    const out = evaluateQueueHealth([q({ queue: 'some-future-queue', pending: 1, oldestPendingAgeMs: 3 * 60 * MIN })])
    expect(out.map(a => a.kind)).toEqual(['stalled'])
  })
})

// Решение владельца 2026-10-08: разовый внешний сбой (Приорбанк отвечал таймаутом/`500`, портал не
// ответил ночью) приносил пару «⚠️ / ✅» ровно через час. Опрос и запись в CRM объявляются, только
// если падают ДВА ЧАСА ПОДРЯД; остальные очереди и виды тревог — как прежде.
describe('holdTransientFailures — опрос и запись в CRM ждут два часа', () => {
  const H = 60 * MIN
  const failing = (queue: string) => ({ kind: 'failing' as const, queue, text: `очередь «${queue}»: 6 задач исчерпали все попытки за последний час` })

  it('первый замер — тишина, но отсчёт пошёл', () => {
    const r = holdTransientFailures([failing('bank-fetch-prior')], {}, 0)
    expect(r.alerts).toEqual([])
    expect(r.since).toEqual({ 'bank-fetch-prior': 0 })
  })

  it('замеренный всплеск (условие держится час) — тишина', () => {
    const r = holdTransientFailures([failing('bank-fetch-prior')], { 'bank-fetch-prior': 0 }, H)
    expect(r.alerts).toEqual([])
  })

  it('два часа подряд — тревога, и в ней сказано, сколько падает', () => {
    for (const q of ['bank-fetch', 'bank-fetch-prior', 'crm-sync']) {
      const r = holdTransientFailures([failing(q)], { [q]: 0 }, 2 * H)
      expect(r.alerts.map(a => a.queue)).toEqual([q])
      expect(r.alerts[0]!.text).toContain('падают подряд уже больше 2 ч')
    }
  })

  it('один здоровый замер сбрасывает отсчёт — «подряд» значит подряд', () => {
    const healthy = holdTransientFailures([], { 'crm-sync': 0 }, 90 * MIN)
    expect(healthy.since).toEqual({})
    const again = holdTransientFailures([failing('crm-sync')], healthy.since, 2 * H)
    expect(again.alerts).toEqual([])
  })

  it('прочие очереди и прочие виды тревог — сразу, как раньше', () => {
    const stalled = { kind: 'stalled' as const, queue: 'crm-sync', text: 'не разгребается' }
    const r = holdTransientFailures([failing('b24-events'), stalled], {}, 0)
    expect(r.alerts.map(a => `${a.kind}:${a.queue}`)).toEqual(['failing:b24-events', 'stalled:crm-sync'])
    expect(FAILURE_PERSIST_MS['b24-events']).toBeUndefined()
  })
})
