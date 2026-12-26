import { afterEach, describe, expect, it, vi } from 'vitest'
import type { BankProviderId, OperationDirection, StatementItem } from '../app/types/statement'
import {
  handleCrmSyncJob, handleEventJob, handleFetchJob, handleParseJob, type HandlerDeps, MAX_BACKFILLS_PER_RUN, MAX_DEFERRED_WRITES_PER_RUN, MAX_UNRESOLVED_NOTICES } from '../server/queue/handlers'
import {
  DEMO_ACCOUNT_PREFIX, POLLABLE_PROVIDERS, accountsForPolling, buildDemoFetchJobs, cronIntervalMs,
  demoDelayMs, demoItems, demoTickMs, isDemoAccount, planFetches, pollWindow
} from '../server/queue/cron'
import { provisionalAccountKey } from '../app/utils/bankAccountKey'
import { dedupKey } from '../app/utils/statement'
import { buildChatMessage } from '../app/utils/chatMessage'
import { buildUnmatchedMessage } from '../app/utils/unmatchedNotice'
import { runSummaryLine } from '../app/utils/opLogPolicy'
import type { CrmSyncJob, FetchJob } from '../server/queue/topology'
import type { ActivitySettings, ChatSettings, ChatTarget, PortalSettings, RecognitionSettings } from '../app/utils/settings'
import { defaultActivitySettings } from '../app/utils/settings'
import type { RecognitionIntent } from '../app/utils/recognitionIntent'
import { resolveIntentsForOp, type IntentResolution } from '../server/utils/intentResolver'
import { findCompanyByAccount, findCounterpartyCompany, findMyCompanyByAccount, type RestCall } from '../server/utils/companyLookup'
import { findInvoicesByNumber } from '../server/utils/invoiceLookup'
import { metricsFromSummary } from '../server/utils/metricsStore'

function item(docId: string, direction: 'credit' | 'debit' = 'credit', purpose = 'p'): StatementItem {
  return {
    account: 'A', docId, direction, amount: 10, currency: 'BYN', purpose,
    counterparty: { name: 'C', unp: '1', account: 'BY1' }, acceptDate: '2026-07-01T00:00:00.000Z'
  }
}

/** Options to shape the fake CRM-side behaviour for a test. */
interface FakeOpts {
  batch?: StatementItem[]
  /** company id returned by findCompany (default 'CO'); null = unmatched. */
  company?: string | null
  /** my-company id returned by findMyCompany (default null = my company not found either). */
  myCompany?: string | null
  /** ответственный по id компании (решение владельца 2026-09-29); нет записи ⇒ null. */
  responsibles?: Record<string, number | null>
  /** чтение ответственного падает — проверяем, что дело при этом не пишется. */
  responsibleThrows?: boolean
  /** dedup keys already written (getActivityId returns a stored id for these). */
  alreadyWritten?: Set<string>
  /** #45: дозаливка колонок реестра падает (проверяем, что пачка при этом не рушится). */
  backfillThrows?: boolean
  /** #45: какой исход возвращает дозаливка (по умолчанию 'filled'). */
  backfillOutcome?: 'filled' | 'already' | 'created'
  /** chat settings; default announces both directions. null ⇒ getPortalSettings
   *  returns null (settings unavailable — chat AND recognition off). */
  chat?: ChatSettings | null
  /** recognition settings; default = no matrices (recognition off). */
  recognition?: RecognitionSettings
  /** what resolveIntents returns (one resolution per intent); default []. */
  resolve?: IntentResolution[]
  /** negative-stage predicate returned by loadNegativeStagePredicate; default null
   *  (unavailable → resolution proceeds unfiltered). */
  negativeStage?: ((stageId: string) => boolean) | null
  /** error-chat target; default { dialogId: '' } (off). Set a dialogId to enable error notices. */
  errorChat?: ChatTarget
  /** что возвращает bindActivity (#579); по умолчанию — все привязки встали. */
  bindOutcome?: { bound: number, failed: number }
  /** autoDistribute gate (§2 mutation slice); default false (fact-only). */
  autoDistribute?: boolean
  /** настройки дела (#843); по умолчанию — ответственный компании, дело открыто. */
  activity?: ActivitySettings
  /** allocation-mutation config (§2/#79), e.g. `{ invoicePaidStageId, triggerCode }`; default {}. */
  allocation?: { invoicePaidStageId?: string, triggerCode?: string }
  /** what isTargetApplied returns (true = amount target already paid/settled in B24 → skip
   *  the amount mutation, Фаза A); default false. */
  alreadyApplied?: boolean
  /** what applyAllocation returns (true = portal write applied); default true. */
  applied?: boolean
  /** what applyTrigger returns (true = trigger fired); default true (#79). Maps to the TriggerOutcome
   *  union: true → 'fired', false → 'retry'. Use `triggerOutcome` to force a specific outcome. */
  triggerFired?: boolean
  /** force applyTrigger's TriggerOutcome directly ('fired' | 'skip' | 'retry'); overrides triggerFired (#79). */
  triggerOutcome?: 'fired' | 'skip' | 'retry'
  /** what writeLedger returns (true = a new distribution row was created); default true (§9.1). */
  ledgerCreated?: boolean
  /** what hasTriggerFact returns (true = SP-ledger marker exists → skip TRIGGER fire); default false (§9.3 #6). */
  triggerFactExists?: boolean
  /** what writeTriggerFact returns (true = a new trigger marker row was created); default true (§9.3 #6). */
  triggerRowCreated?: boolean
  /** make writeActivity THROW on its first call only, then succeed (C2 double-fire regression). */
  writeActivityFailFirst?: boolean
  /** Отдельный чат расходов (2026-10-08); по умолчанию не выбран. */
  debitChat?: { dialogId: string }
}

/** Recording fake deps; fetchStatement/parseFile return the given batch. By default
 *  findCompany matches a company and writeActivity mints a sequential activity id. */
function fakeDeps(opts: FakeOpts | StatementItem[] = {}): { deps: HandlerDeps, calls: Record<string, unknown[]> } {
  const o: FakeOpts = Array.isArray(opts) ? { batch: opts } : opts
  const batch = o.batch ?? []
  const company = o.company === undefined ? 'CO' : o.company
  const written = new Map<string, string>() // dedupKey → activityId (persistent dedup)
  for (const k of o.alreadyWritten ?? []) written.set(k, `pre-${k}`)
  let nextId = 1
  // default chat: a target set + both directions → every created op is announced
  // (keeps pre-gating chat assertions valid; gating is exercised by its own tests).
  const chat = o.chat === undefined
    ? { dialogId: 'chat1', rules: { directions: ['credit', 'debit'] as OperationDirection[] } }
    : o.chat
  const recognition: RecognitionSettings = o.recognition ?? { alphabet: 'cyrillic', matrices: [], configFields: {} }
  // null chat ⇒ getPortalSettings returns null (settings unavailable); else a full blob.
  const errorChat = o.errorChat ?? { dialogId: '' }
  const debitChat = o.debitChat ?? { dialogId: '' }
  const settings: PortalSettings | null = chat === null ? null : { chat, errorChat, debitChat, recognition, allocation: o.allocation ?? {}, autoDistribute: o.autoDistribute ?? false, autoEraseActivities: false, activity: o.activity ?? defaultActivitySettings() }
  const calls: Record<string, unknown[]> = { crm: [], activity: [], chat: [], chatTo: [], del: [], save: [], find: [], findMy: [], activityNote: [], settings: [], recognized: [], resolve: [], resolvedLog: [], negStage: [], negStageSmart: [], allocLog: [], errChat: [], unresolvedChat: [], settingsChat: [], unmatchedNotify: [], unmatchedClaim: [], unmatchedSummary: [], allocApplied: [], allocApply: [], trigApply: [], trigEnqueue: [], activityFails: [], responsible: [], activityResponsible: [], activityCompleted: [], ledger: [], trigHas: [], trigRec: [], opLog: [], registry: [], backfill: [], bind: [], regRetry: [], bindRetry: [], sysUser: [] }
  const negativeStage = o.negativeStage === undefined ? null : o.negativeStage
  const deps: HandlerDeps = {
    fetchStatement: async () => batch,
    parseFile: async () => batch,
    findCompany: async (it, memberId) => {
      calls.find.push([it.docId, memberId])
      return company
    },
    findMyCompany: async (it, memberId) => {
      calls.findMy.push([it.docId, memberId])
      return o.myCompany ?? null
    },
    findCompanyResponsible: async (_it, companyId, memberId) => {
      calls.responsible.push([companyId, memberId])
      if (o.responsibleThrows) throw new Error('portal did not answer crm.item.get')
      return o.responsibles?.[companyId] ?? null
    },
    writeActivity: async (it, companyId, memberId, note, _providerId, responsibleId, completed) => {
      calls.activityResponsible.push([it.docId, companyId, responsibleId ?? null])
      calls.activityCompleted.push(completed === true)
      if (o.writeActivityFailFirst && calls.activityFails.length === 0) {
        calls.activityFails.push(it.docId)
        throw new Error('transient configurable.add failure')
      }
      if (!companyId) return null // no company → no owner → nothing written
      const id = `act-${nextId++}`
      // configurable.add stamps the ORIGINATOR_ID/ORIGIN_ID marker atomically with the
      // activity — model that by persisting the REAL dedup key here (getActivityId reads it).
      // Must be dedupKey(it), not raw `account|docId` — they diverge for a blank docId (C1).
      written.set(dedupKey(it), id)
      calls.activity.push([it.docId, companyId, memberId, id])
      calls.activityNote.push([it.docId, companyId, note ?? null]) // #91 reason-block capture
      return id
    },
    backfillRegistry: async (it, companyId, memberId, provider, paymentSp) => {
      calls.backfill.push([it.docId, companyId, memberId, provider, paymentSp.entityTypeId])
      if (o.backfillThrows) throw new Error('portal refused the backfill update')
      return o.backfillOutcome ?? 'filled'
    },
    writePaymentRegistry: async (it, companyId, memberId, provider, paymentSp) => {
      calls.registry.push([it.docId, companyId, memberId, provider, paymentSp.entityTypeId])
      // ⚠ ЧИСЛОВОЙ id, как отдаёт настоящий `crm.item.add`: привязки дела (#579) отбраковывают
      // нечисловой, и символическая заглушка молча выключила бы половину проверок.
      return `${100 + calls.registry.length}`
    },
    enqueueRegistryRetry: async (it, companyId, memberId, provider, paymentSp) => {
      calls.regRetry.push([it.docId, companyId, memberId, provider, paymentSp.entityTypeId])
    },
    enqueueBindRetry: async (activityId, refs, memberId) => {
      calls.bindRetry.push([activityId, refs.map(r => `${r.entityTypeId}:${r.entityId}`), memberId])
    },
    bindActivity: async (activityId, refs, memberId) => {
      calls.bind.push([activityId, refs.map(r => `${r.entityTypeId}:${r.entityId}`), memberId])
      return o.bindOutcome ?? { bound: refs.length, failed: 0 }
    },
    getPortalSettings: async (memberId) => {
      calls.settings.push(memberId)
      return settings
    },
    onRecognized: (it, intents: RecognitionIntent[], memberId) => {
      calls.recognized.push([it.docId, intents.map(i => `${i.kind}:${i.value}:${i.route.strategy}`), memberId])
    },
    resolveIntents: async (intents, companyId, memberId, isNegativeStage, configFields) => {
      calls.resolve.push([companyId, intents.map(i => i.kind), memberId, isNegativeStage ? 'staged' : 'unfiltered', configFields])
      return o.resolve ?? []
    },
    loadNegativeStagePredicate: async (memberId, smartEntityTypeId) => {
      calls.negStage.push(memberId)
      calls.negStageSmart.push(smartEntityTypeId ?? null)
      return negativeStage
    },
    onResolved: (it, resolutions, memberId) => {
      calls.resolvedLog.push([it.docId, resolutions.map(r => `${r.kind}:${r.status}:${r.candidates.length}`), memberId])
    },
    onAllocationDecision: (it, decision, triggerTargets, memberId) => {
      const tag = decision.action === 'allocate' ? `allocate:${decision.target.id}:${decision.ambiguous ? 'amb' : 'one'}` : decision.action
      calls.allocLog.push([it.docId, tag, triggerTargets, memberId])
    },
    onOperation: (it, outcome, memberId) => {
      calls.opLog.push([it.docId, outcome.owner, outcome.recognized, outcome.activityId, memberId])
    },
    notifyChat: async (it, dialogId, memberId) => {
      calls.chat.push([it.docId, memberId])
      calls.chatTo.push([it.docId, dialogId])
    },
    isTargetApplied: async (it, target, memberId, applyOpts) => {
      calls.allocApplied.push([it.docId, target.kind, target.id, memberId, applyOpts?.invoicePaidStageId])
      return o.alreadyApplied ?? false
    },
    applyAllocation: async (it, target, memberId, applyOpts) => {
      // Capture the 4th `opts` arg too — the invoice-stage mutation is driven by
      // `opts.invoicePaidStageId` reaching this dep from `settings.allocation`.
      calls.allocApply.push([it.docId, target.kind, target.id, memberId, applyOpts?.invoicePaidStageId])
      return o.applied ?? true
    },
    applyTrigger: async (it, target, memberId, code) => {
      // Capture entityTypeId too, so a handler-level smart-process test can prove the FULL
      // candidate (not a stripped {kind,id}) reaches applyTrigger — the #79 OWNER_TYPE_ID wire.
      calls.trigApply.push([it.docId, target.kind, target.id, memberId, code, target.entityTypeId])
      return o.triggerOutcome ?? (o.triggerFired === false ? 'retry' : 'fired')
    },
    enqueueTriggerRetry: async (it, target, memberId, code) => {
      // Durable retry (#79): the handler calls this on a 'retry' outcome. Capture for assertions.
      calls.trigEnqueue.push([it.docId, target.kind, target.id, memberId, code, target.entityTypeId])
    },
    writeLedger: async (it, target, companyId, memberId, etids) => {
      calls.ledger.push([it.docId, target.kind, target.id, companyId, memberId, etids.paymentSp.entityTypeId, etids.distributionSp.entityTypeId])
      return o.ledgerCreated ?? true
    },
    hasTriggerFact: async (it, target, memberId, etids) => {
      calls.trigHas.push([it.docId, target.kind, target.id, memberId, etids.paymentSp.entityTypeId, etids.distributionSp.entityTypeId])
      return o.triggerFactExists ?? false
    },
    writeTriggerFact: async (it, target, companyId, memberId, etids) => {
      calls.trigRec.push([it.docId, target.kind, target.id, companyId, memberId, etids.paymentSp.entityTypeId, etids.distributionSp.entityTypeId])
      return o.triggerRowCreated ?? true
    },
    notifyUnresolved: async (it, identifiers, dialogId, memberId, truncated) => {
      calls.unresolvedChat.push([it.docId, identifiers, dialogId, memberId, truncated])
    },
    notifySettingsError: async (reason, dialogId, memberId, account) => {
      calls.settingsChat.push([reason, dialogId, memberId, account])
    },
    notifyError: async (it, decision, dialogId, memberId) => {
      calls.errChat.push([it.docId, decision.action, dialogId, memberId])
    },
    notifyUnmatched: async (it, dialogId, recordedToMyCompany, memberId) => {
      calls.unmatchedNotify.push([it.docId, recordedToMyCompany, dialogId, memberId])
    },
    // ⚠ Умолчание фикстуры — «про эту операцию ещё не говорили» (#696): так поведение совпадает с
    // тем, что было до свёртки, и старые ожидания остаются осмысленными. Тесты про саму память
    // подменяют эту функцию своей.
    claimUnmatchedNotice: async (memberId, key, account) => {
      calls.unmatchedClaim.push([memberId, key, account])
      return true
    },
    notifyUnmatchedSummary: async (summary, dialogId, memberId, account) => {
      calls.unmatchedSummary.push([summary, dialogId, memberId, account])
    },
    getActivityId: async (_memberId, key) => written.get(key) ?? null,
    savePortal: async (job) => {
      calls.save.push(job.memberId)
    },
    saveSystemUser: async (claim, opts) => {
      calls.sysUser.push([claim, opts])
      return 'saved'
    },
    deletePortal: async (m, eventTs) => {
      calls.del.push([m, eventTs])
    },
    enqueueCrmSync: async (job) => {
      calls.crm.push(job)
      return true
    }
  }
  return { deps, calls }
}

const CREDS = { accessToken: 'A', refreshTokenEnc: 'ENC', expiresAt: 1, applicationToken: 'T' }

describe('handleEventJob', () => {
  it('deletes portal data on uninstall (always)', async () => {
    const { deps, calls } = fakeDeps()
    const r = await handleEventJob({ memberId: 'M', domain: 'd', kind: 'ONAPPUNINSTALL', ts: '1' }, deps)
    expect(r).toEqual({ kind: 'ONAPPUNINSTALL', cleaned: true, registered: false })
    // deletePortal receives the parsed event ts (Number('1')||0 = 1) for the #77 tombstone.
    expect(calls.del).toEqual([['M', 1]])
    expect(calls.save).toEqual([])
  })
  it('registers the portal on install (persists credentials)', async () => {
    const { deps, calls } = fakeDeps()
    const r = await handleEventJob({ memberId: 'M', domain: 'd', kind: 'ONAPPINSTALL', ts: '1', credentials: CREDS }, deps)
    expect(r).toEqual({ kind: 'ONAPPINSTALL', cleaned: false, registered: true })
    expect(calls.save).toEqual(['M'])
    expect(calls.del).toEqual([])
  })
  it('does not register an install job missing credentials', async () => {
    const { deps, calls } = fakeDeps()
    const r = await handleEventJob({ memberId: 'M', domain: 'd', kind: 'ONAPPINSTALL', ts: '1' }, deps)
    expect(r.registered).toBe(false)
    expect(calls.save).toEqual([])
  })

  // Служебный пользователь приложения (ONAPPUSERREADY): заявка уходит в `saveSystemUser` ровно той
  // формы, что построил роут, а признак последней попытки доезжает от воркера.
  it('передаёт заявку о служебном пользователе и признак последней попытки', async () => {
    const { deps, calls } = fakeDeps()
    const r = await handleEventJob(
      { memberId: 'M', domain: 'd', kind: 'ONAPPUSERREADY', ts: '1', systemUser: { userId: 512, appTokenHash: 'h' } },
      deps,
      { finalAttempt: true }
    )
    expect(r).toEqual({ kind: 'ONAPPUSERREADY', cleaned: false, registered: false, systemUser: 'saved' })
    expect(calls.sysUser).toEqual([[{ memberId: 'M', userId: 512, appTokenHash: 'h' }, { finalAttempt: true }]])
    expect(calls.save).toEqual([])
    expect(calls.del).toEqual([])
  })
  it('по умолчанию попытка не последняя', async () => {
    const { deps, calls } = fakeDeps()
    await handleEventJob({ memberId: 'M', domain: 'd', kind: 'ONAPPUSERREADY', ts: '1', systemUser: { userId: 7, appTokenHash: 'h' } }, deps)
    expect(calls.sysUser).toEqual([[{ memberId: 'M', userId: 7, appTokenHash: 'h' }, { finalAttempt: false }]])
  })
  it('битая задача без systemUser ничего не пишет', async () => {
    const { deps, calls } = fakeDeps()
    const r = await handleEventJob({ memberId: 'M', domain: 'd', kind: 'ONAPPUSERREADY', ts: '1' }, deps)
    expect(r).toEqual({ kind: 'ONAPPUSERREADY', cleaned: false, registered: false })
    expect(calls.sysUser).toEqual([])
  })
})

describe('handleFetchJob / handleParseJob → crm-sync', () => {
  const fetchJob: FetchJob = { memberId: 'M', providerId: 'alfa-by', account: 'ACC', dateFrom: '2026-07-01', dateTo: '2026-07-31' }
  it('новый опрос Приорбанка ставит признак безопасной нормализации УНП', async () => {
    const { deps, calls } = fakeDeps([item('d1')])
    await handleFetchJob({ ...fetchJob, providerId: 'prior-by' }, deps)
    expect((calls.crm[0] as CrmSyncJob).priorTaxIdValidated).toBe(2)
  })

  it('chains a non-empty batch onto crm-sync with a window+CONTENT batchId', async () => {
    const { deps, calls } = fakeDeps([item('d1'), item('d2')])
    const r = await handleFetchJob(fetchJob, deps)
    expect(r).toEqual({ fetched: 2, chained: true })
    const batchId = (calls.crm[0] as CrmSyncJob).batchId
    expect(batchId).toMatch(/^ACC:2026-07-01:2026-07-31:[0-9a-f]{16}$/)
    expect((calls.crm[0] as CrmSyncJob).source).toBe('fetch')
  })
  it('SAME operations → SAME batchId (a re-poll of unchanged data is a cheap dedup no-op)', async () => {
    const a = fakeDeps([item('d1'), item('d2')])
    const b = fakeDeps([item('d1'), item('d2')])
    await handleFetchJob(fetchJob, a.deps)
    await handleFetchJob(fetchJob, b.deps)
    expect((b.calls.crm[0] as CrmSyncJob).batchId).toBe((a.calls.crm[0] as CrmSyncJob).batchId)
  })
  it('NEW operation → NEW batchId, so a same-window re-poll actually reaches CRM', async () => {
    // The window alone is constant for a whole UTC day, and crm-sync RETAINS completed jobs — so a
    // window-only id would silently discard every re-poll (bank polled, data thrown away). The
    // content hash is what makes a late-posted operation get through.
    const before = fakeDeps([item('d1')])
    const after = fakeDeps([item('d1'), item('d2')])
    await handleFetchJob(fetchJob, before.deps)
    await handleFetchJob(fetchJob, after.deps)
    expect((after.calls.crm[0] as CrmSyncJob).batchId).not.toBe((before.calls.crm[0] as CrmSyncJob).batchId)
  })
  it('is order-independent (a bank reordering rows is not a change)', async () => {
    const a = fakeDeps([item('d1'), item('d2')])
    const b = fakeDeps([item('d2'), item('d1')])
    await handleFetchJob(fetchJob, a.deps)
    await handleFetchJob(fetchJob, b.deps)
    expect((b.calls.crm[0] as CrmSyncJob).batchId).toBe((a.calls.crm[0] as CrmSyncJob).batchId)
  })
  it('does not chain an empty batch', async () => {
    const { deps, calls } = fakeDeps([])
    expect(await handleFetchJob(fetchJob, deps)).toEqual({ fetched: 0, chained: false })
    expect(calls.crm).toEqual([])
  })

  it('пачка уходит ТОЛЬКО опрашивавшему порталу', async () => {
    // ⚠ Раздача соседям по совпадению НОМЕРА счёта (#615) снята 2026-09-10: она требовала
    // подтверждения счёта САМИМ банком (введённый руками номер доказательством не является —
    // иначе админ чужого портала вписал бы ваш IBAN и получил бы вашу выписку в свою CRM), а
    // боевая Альфа счёт среди своих не называла, и раздача не включалась ни разу.
    const { deps, calls } = fakeDeps({ batch: [item('d1')] })
    await handleFetchJob(fetchJob, deps)
    expect((calls.crm as CrmSyncJob[]).map(j => j.memberId)).toEqual(['M'])
  })

  it('MANUAL upload reaches the SP-ledger exactly like a bank poll (#404 follow-up check)', async () => {
    // A manual /import upload и опрос банка сходятся в ОДНОЙ crm-sync-джобе; ничего в конвейере не
    // ветвится по providerId. Этот тест фиксирует именно это: то же распознавание → разнесение →
    // строка dist-СП. Иначе «ручной импорт не попадает в смарт-процесс» стало бы тихой регрессией.
    const spCfg: RecognitionSettings = {
      alphabet: 'cyrillic',
      matrices: [{ mask: 'СЧ-dddd', kind: 'invoice-number' }],
      configFields: { 'payment-sp': '1044', 'payment-sp-id': '44', 'distribution-sp': '1046', 'distribution-sp-id': '46' }
    }
    const resolved: IntentResolution = {
      kind: 'invoice-number', value: 'СЧ-0001', status: 'resolved',
      candidates: [{ kind: 'invoice', id: '7', amount: 10, currency: 'BYN' }]
    }
    const op = item('d1', 'credit', 'оплата по счёту СЧ-0001')
    const { deps, calls } = fakeDeps({ batch: [op], recognition: spCfg, resolve: [resolved] })

    // Пройти ВЕСЬ путь ручной загрузки: parse-джоба сама формирует crm-sync-джобу.
    await handleParseJob(
      { memberId: 'M', providerId: 'manual', fileName: 'vypiska.txt', contentBase64: 'AAAA', fileHash: 'HASH' },
      deps
    )
    const chained = calls.crm[0] as CrmSyncJob
    expect(chained.providerId).toBe('manual')
    expect(chained.manualTaxIdValidated).toBe(true)
    expect(chained.source).toBe('parse')

    const r = await handleCrmSyncJob(chained, deps)
    expect(r).toMatchObject({ resolved: 1, allocatable: 1, allocated: 1 })
    // Строка в СП распределения записана — с той же целью, что и при банковском опросе.
    expect(calls.ledger).toHaveLength(1)
  })

  it('parse uses the file hash as batchId', async () => {
    const { deps, calls } = fakeDeps([item('d1')])
    const r = await handleParseJob({ memberId: 'M', providerId: 'manual', fileName: 'k.txt', contentBase64: 'AAAA', fileHash: 'HASH' }, deps)
    expect(r).toEqual({ parsed: 1, chained: true })
    expect((calls.crm[0] as CrmSyncJob).batchId).toBe('HASH')
  })
})

describe('handleCrmSyncJob', () => {
  const job = (items: StatementItem[]): CrmSyncJob => ({
    memberId: 'M', providerId: 'alfa-by', source: 'fetch', batchId: 'b', items
  })

  it('#575 реестр: элемент СП пишется для КАЖДОЙ операции, даже когда клиент не опознан', async () => {
    // ⚠ Суть #575. До правки элемент появлялся только внутри ветки «разнесено», то есть требовал и
    // опознанного клиента, и найденной цели. На портале, где плательщиков нет в CRM (замерено: 366
    // счетов, ноль совпадений), это условие не выполняется никогда — СП оставался пуст при
    // работающем импорте, и ничего об этом не говорило.
    const spCfg: RecognitionSettings = {
      alphabet: 'cyrillic', matrices: [],
      configFields: { 'payment-sp': '1044', 'payment-sp-id': '44', 'distribution-sp': '1046', 'distribution-sp-id': '46' }
    }
    const { deps, calls } = fakeDeps({ company: null, myCompany: '9', recognition: spCfg })
    await handleCrmSyncJob(job([item('no-client')]), deps)
    expect(calls.registry).toHaveLength(1)
    // Клиент не опознан ⇒ в элемент едет null, а НЕ фолбэк «моя компания»: иначе чужой платёж был
    // бы подписан нашей собственной компанией.
    expect(calls.registry[0]).toEqual(['no-client', null, 'M', 'alfa-by', 1044])
    // Дело при этом всё равно записано в мою компанию — реестр его не заменяет.
    expect(calls.activity).toHaveLength(1)
  })

  // ⚠ #45: дедуп-гейт стоит РАНЬШЕ записи реестра, поэтому портал, обновивший смарт-процесс уже
  // после импорта, не мог заполнить историю НИКОГДА — колонки появлялись только у операций,
  // которых ещё нет в CRM. На живом портале это стоило владельцу ручного удаления дел и элементов.
  // Чинит повторная ЗАГРУЗКА ФАЙЛА — ровно тот путь, что назван человеку в сообщениях (#43).
  describe('#45 дозаливка колонок реестра у уже записанной операции', () => {
    const spCfg: RecognitionSettings = {
      alphabet: 'cyrillic', matrices: [],
      configFields: { 'payment-sp': '1044', 'payment-sp-id': '44', 'distribution-sp': '1046', 'distribution-sp-id': '46' }
    }
    const parseJob = (items: StatementItem[]): CrmSyncJob => ({
      memberId: 'M', providerId: 'alfa-by', source: 'parse', batchId: 'b', items
    })

    it('ручная загрузка дозаполняет операцию, отсеянную дедупом', async () => {
      const { deps, calls } = fakeDeps({ company: '77', recognition: spCfg, alreadyWritten: new Set([dedupKey(item('old'))]) })
      const r = await handleCrmSyncJob(parseJob([item('old')]), deps)
      expect(r.skipped, 'операция всё так же отсеяна — второго дела быть не должно').toBe(1)
      expect(calls.activity, 'дело НЕ создаётся повторно').toHaveLength(0)
      expect(calls.backfill).toEqual([['old', '77', 'M', 'alfa-by', 1044]])
      expect(r.registryBackfilled).toBe(1)
    })

    // ⚠ Несущее ограничение: окно автоопроса намеренно нахлёстывается, и сквозь дедуп на каждом
    // тике проходят все вчерашние операции. Безусловная дозапись стоила бы лишнего вызова на
    // каждую из них каждые несколько минут — навсегда, ради состояния, случающегося однажды.
    it('АВТООПРОС не платит за дозаливку — деп не зовут вовсе', async () => {
      const { deps, calls } = fakeDeps({ recognition: spCfg, alreadyWritten: new Set([dedupKey(item('old'))]) })
      const r = await handleCrmSyncJob(job([item('old')]), deps) // source: 'fetch'
      expect(r.skipped).toBe(1)
      expect(calls.backfill, 'опрос не должен трогать историю реестра').toHaveLength(0)
      expect(r.registryBackfilled).toBe(0)
    })

    it('без смарт-процесса дозаливать нечего — деп не зовут', async () => {
      const { deps, calls } = fakeDeps({ alreadyWritten: new Set([dedupKey(item('old'))]) }) // без configFields
      await handleCrmSyncJob(parseJob([item('old')]), deps)
      expect(calls.backfill).toHaveLength(0)
    })

    // ⚠ КАП: файл несёт сотни операций, а очередь `crm-sync` идёт по одной задаче — без потолка
    // один портал занимал бы её десятки минут. Остаток обязан быть НАЗВАН, иначе оборванная на
    // середине дозаливка выглядит законченной и человек не догадается повторить загрузку.
    it('дозаливка ограничена капом за прогон, остаток посчитан', async () => {
      const many = Array.from({ length: MAX_BACKFILLS_PER_RUN + 2 }, (_, i) => item(`old-${i}`))
      const { deps, calls } = fakeDeps({
        company: '77',
        recognition: spCfg,
        alreadyWritten: new Set(many.map(dedupKey))
      })
      const r = await handleCrmSyncJob(parseJob(many), deps)
      expect(calls.backfill, 'сверх капа в портал не ходим').toHaveLength(MAX_BACKFILLS_PER_RUN)
      expect(r.registryBackfilled).toBe(MAX_BACKFILLS_PER_RUN)
      expect(r.registryBackfillSkipped, 'остаток назван — нужна ещё одна загрузка').toBe(2)
    })

    it('отказ дозаливки не роняет пачку — считается отдельно от registryFailed', async () => {
      const { deps } = fakeDeps({
        recognition: spCfg,
        alreadyWritten: new Set([dedupKey(item('old'))]),
        backfillThrows: true
      })
      const r = await handleCrmSyncJob(parseJob([item('old')]), deps)
      expect(r.registryBackfillFailed).toBe(1)
      expect(r.registryFailed, 'это ДРУГОЙ отказ: там элемент не создан вовсе').toBe(0)
      expect(r.processed).toBe(1)
    })
  })

  it('#575 реестр не пишется, когда смарт-процесс не провижинен', async () => {
    // «Кое-где нет смарт-процессов» (владелец) — там деградируем до одного дела, а не падаем.
    const { deps, calls } = fakeDeps({ company: null, myCompany: '9' })
    const r = await handleCrmSyncJob(job([item('no-sp')]), deps)
    expect(calls.registry).toEqual([])
    expect(calls.activity).toHaveLength(1)
    // ⚠ И это НЕ отказ. Без проверки счётчика тест проходил и когда гейт `ledgerPaymentRef` снимали
    // вовсе: вызов тогда падал внутри и уходил в `catch`, `calls.registry` оставался пуст — то есть
    // «не пишем, потому что нечего» было неотличимо от «пытались и не смогли».
    expect(r.registryFailed).toBe(0)
  })

  it('#575 реестр пишется ДО дела — иначе его сбой навсегда пропускает операцию', async () => {
    // ⚠ Порядок несущий и противоположен порядку оповещений. Дедуп-гейт наверху цикла ищет маркер
    // ДЕЛА: если реестр писать после дела и он упадёт, джоба уйдёт в ретрай, гейт найдёт маркер и
    // сделает `continue` — элемент не появится никогда, молча. Обратный порядок безопасен, потому
    // что запись элемента идемпотентна по тому же ключу.
    const order: string[] = []
    const { deps } = fakeDeps({
      recognition: { alphabet: 'cyrillic', matrices: [], configFields: { 'payment-sp': '1044', 'payment-sp-id': '44', 'distribution-sp': '1046', 'distribution-sp-id': '46' } }
    })
    const origRegistry = deps.writePaymentRegistry!
    const origActivity = deps.writeActivity
    deps.writePaymentRegistry = async (...a) => {
      order.push('registry')
      return origRegistry(...a)
    }
    deps.writeActivity = async (...a) => {
      order.push('activity')
      return origActivity(...a)
    }
    const origLedger = deps.writeLedger!
    deps.writeLedger = async (...a) => {
      order.push('ledger')
      return origLedger(...a)
    }
    await handleCrmSyncJob(job([item('order-check')]), deps)
    expect(order[0]).toBe('registry')
    expect(order.at(-1)).toBe('activity')
  })

  it('#575 разнесение НЕ обгоняет реестр: элемент создаётся с полями, а не голым', async () => {
    // ⚠ Тест с ОБЩИМ состоянием, а не с двумя независимыми фейками, и это несущее различие.
    // `writeLedgerAllocation` зовёт тот же `ensurePaymentElement`, но БЕЗ полей реестра, а тот при
    // найденном маркере не дописывает ничего. Пока фейки независимы, оба «успешны» и промах не
    // виден вовсе; здесь они делят один склад элементов с той же семантикой «кто первым создал,
    // тот и записал». ⚠ Ветка разнесения обязана РЕАЛЬНО сработать — иначе тест зелен при любом
    // порядке (проверено мутацией: без совпавшей цели он проходит и с прежним, сломанным кодом).
    const elements = new Map<string, { registry: boolean }>()
    const ensure = (marker: string, withRegistry: boolean) => {
      if (!elements.has(marker)) elements.set(marker, { registry: withRegistry })
      return marker
    }
    const spMatrix: RecognitionSettings = {
      alphabet: 'cyrillic',
      matrices: [{ mask: 'СЧ-dddd', kind: 'invoice-number' }],
      configFields: { 'payment-sp': '1044', 'payment-sp-id': '44', 'distribution-sp': '1046', 'distribution-sp-id': '46' }
    }
    const exact: IntentResolution[] = [{
      kind: 'invoice-number', value: 'СЧ-0001', status: 'resolved',
      candidates: [{ kind: 'invoice', id: '7', amount: 10, currency: 'BYN' }]
    }]
    const { deps, calls } = fakeDeps({ recognition: spMatrix, resolve: exact })
    deps.writePaymentRegistry = async o => ensure(dedupKey(o), true)
    deps.writeLedger = async (o) => {
      ensure(dedupKey(o), false)
      return true
    }
    const op = item('d1', 'credit', 'счет СЧ-0001')
    const r = await handleCrmSyncJob(job([op]), deps)
    expect(r.allocated).toBe(1) // ветка разнесения действительно отработала
    expect(calls.ledger.length + 1).toBeGreaterThan(0)
    expect(elements.get(dedupKey(op))).toEqual({ registry: true })
  })

  it('#575 отказ реестра НЕ отменяет дело: операция записана, отказ посчитан', async () => {
    // ⚠ Асимметрия с `writeLedger` (тот пробрасывает) намеренная и несущая. Реестр зовётся на
    // КАЖДУЮ операцию, поэтому проброс отменил бы всю пачку на первой же плохой — операции до неё
    // остались бы с делами, операции после не получили бы ничего, и на каждом ретрае повторялось бы
    // то же. Бухгалтер увидел бы импорт, вставший на середине без объяснения.
    const { deps, calls } = fakeDeps({
      recognition: { alphabet: 'cyrillic', matrices: [], configFields: { 'payment-sp': '1044', 'payment-sp-id': '44', 'distribution-sp': '1046', 'distribution-sp-id': '46' } }
    })
    deps.writePaymentRegistry = async () => {
      throw new Error('SP удалён на портале')
    }
    const r = await handleCrmSyncJob(job([item('a'), item('b')]), deps)
    expect(calls.activity).toHaveLength(2)
    expect(r.created).toBe(2)
    expect(r.registryFailed).toBe(2)
  })

  it('#575 отказ реестра ВИДЕН в строке итога прогона — иначе пустой СП вернулся бы молча', () => {
    const line = runSummaryLine('M', {
      processed: 3, landed: 3, created: 3, unmatched: 0, unresolved: 0, misconfigured: 0, recognized: 0,
      skipped: 0, excluded: 0, directionSkipped: 0, registryFailed: 2
    }, 'notable')
    expect(line).toContain('2 без записи в реестр')
    const clean = runSummaryLine('M', {
      processed: 3, landed: 3, created: 3, unmatched: 0, unresolved: 0, misconfigured: 0, recognized: 0,
      skipped: 0, excluded: 0, directionSkipped: 0, registryFailed: 0
    }, 'notable')
    expect(clean).not.toContain('реестр')
  })

  it('dedupes within the batch and writes+remembers+notifies per unique op', async () => {
    const { deps, calls } = fakeDeps({ debitChat: { dialogId: 'chat1' } })
    const r = await handleCrmSyncJob(
      job([item('d1', 'credit'), item('d1', 'credit'), item('d2', 'debit')]), // d1 duplicated
      deps
    )
    expect(r).toEqual({ processed: 2, landed: 2, created: 2, notified: 2, skipped: 0, excluded: 0, directionSkipped: 0, nonPayment: 0, unreadableAmount: 0, registryFailed: 0, registryBackfilled: 0, registryBackfillFailed: 0, registryBackfillSkipped: 0, bindingsFailed: 0, unmatched: 0, unresolved: 0, misconfigured: 0, recognized: 0, resolved: 0, allocatable: 0, ambiguous: 0, manual: 0, allocated: 0, distributed: 0, ledgerWritten: 0, credits: 1, debits: 1 })
    expect(calls.activity).toEqual([['d1', 'CO', 'M', 'act-1'], ['d2', 'CO', 'M', 'act-2']])
    // All three CRM ops receive the portal memberId ('M').
    expect(calls.find).toEqual([['d1', 'M'], ['d2', 'M']])
    expect(calls.chat).toEqual([['d1', 'M'], ['d2', 'M']])
  })

  // Решение владельца 2026-10-08: приходы и расходы — в разные чаты. Чат расходов необязателен.
  it('расход уходит в чат расходов, приход — в общий', async () => {
    const { deps, calls } = fakeDeps({ debitChat: { dialogId: 'chat-debit' } })
    await handleCrmSyncJob(job([item('d1', 'credit'), item('d2', 'debit')]), deps)
    expect(calls.chatTo).toEqual([['d1', 'chat1'], ['d2', 'chat-debit']])
  })

  it.each(['parse', 'fetch'] as const)('%s: пустой чат расходов не меняет запись в CRM, общий выбирают явно', async (source) => {
    for (const dialogId of ['', 'chat1']) {
      const { deps, calls } = fakeDeps({ debitChat: { dialogId } })
      const batch = job([item('d1', 'credit'), item('d2', 'debit')])
      const result = await handleCrmSyncJob({ ...batch, source }, deps)
      expect(result.created).toBe(2)
      expect(calls.chatTo).toEqual(dialogId ? [['d1', 'chat1'], ['d2', 'chat1']] : [['d1', 'chat1']])
    }
  })

  it('общий чат не выбран, чат расходов выбран — объявляются только расходы', async () => {
    const { deps, calls } = fakeDeps({
      chat: { dialogId: '', rules: { directions: ['credit', 'debit'] as OperationDirection[] } },
      debitChat: { dialogId: 'chat-debit' }
    })
    await handleCrmSyncJob(job([item('d1', 'credit'), item('d2', 'debit')]), deps)
    expect(calls.chatTo).toEqual([['d2', 'chat-debit']])
  })

  it('is idempotent across job redelivery (round-trip through the B24 marker)', async () => {
    const { deps, calls } = fakeDeps() // the fake persists the marker across calls
    const j = job([item('d1'), item('d2')])
    const first = await handleCrmSyncJob(j, deps)
    expect(first).toMatchObject({ created: 2, notified: 2, skipped: 0, excluded: 0, directionSkipped: 0, nonPayment: 0, unreadableAmount: 0, registryFailed: 0, registryBackfilled: 0, registryBackfillFailed: 0, registryBackfillSkipped: 0, bindingsFailed: 0, unmatched: 0 })
    // Redeliver the SAME job: every op now carries a marker → all skipped, no side effects.
    const second = await handleCrmSyncJob(j, deps)
    expect(second).toEqual({ processed: 2, landed: 0, created: 0, notified: 0, skipped: 2, excluded: 0, directionSkipped: 0, nonPayment: 0, unreadableAmount: 0, registryFailed: 0, registryBackfilled: 0, registryBackfillFailed: 0, registryBackfillSkipped: 0, bindingsFailed: 0, unmatched: 0, unresolved: 0, misconfigured: 0, recognized: 0, resolved: 0, allocatable: 0, ambiguous: 0, manual: 0, allocated: 0, distributed: 0, ledgerWritten: 0, credits: 2, debits: 0 })
    expect(calls.activity).toHaveLength(2) // still just the first run's two writes
    expect(calls.chat).toHaveLength(2) // no re-notify on redelivery
    expect(calls.find).toHaveLength(2) // skipped ops don't even reach findCompany
  })

  it('skips ops already written (B24 marker dedup) — no re-write, no re-notify', async () => {
    const { deps, calls } = fakeDeps({ alreadyWritten: new Set(['A|d1']) })
    const r = await handleCrmSyncJob(job([item('d1'), item('d2')]), deps)
    expect(r).toEqual({ processed: 2, landed: 1, created: 1, notified: 1, skipped: 1, excluded: 0, directionSkipped: 0, nonPayment: 0, unreadableAmount: 0, registryFailed: 0, registryBackfilled: 0, registryBackfillFailed: 0, registryBackfillSkipped: 0, bindingsFailed: 0, unmatched: 0, unresolved: 0, misconfigured: 0, recognized: 0, resolved: 0, allocatable: 0, ambiguous: 0, manual: 0, allocated: 0, distributed: 0, ledgerWritten: 0, credits: 2, debits: 0 })
    // d1 was skipped BEFORE findCompany: only d2 hit findCompany/writeActivity/chat.
    expect(calls.find).toEqual([['d2', 'M']])
    expect(calls.chat).toEqual([['d2', 'M']])
    expect(calls.activity).toEqual([['d2', 'CO', 'M', 'act-1']])
  })

  it('counts unmatched ops (no company, no my-company) and does NOT remember or notify them', async () => {
    // errorChat off (default) → no notice; myCompany null (default) → nothing written.
    const { deps, calls } = fakeDeps({ company: null })
    const r = await handleCrmSyncJob(job([item('d1'), item('d2')]), deps)
    // The confused-op sample (#FEEDBACK) rides on the summary — split it out so the counter check
    // stays strict, then assert it captured the first unmatched op.
    const { sample, ...counters } = r
    expect(counters).toEqual({ processed: 2, landed: 0, created: 0, notified: 0, skipped: 0, excluded: 0, directionSkipped: 0, nonPayment: 0, unreadableAmount: 0, registryFailed: 0, registryBackfilled: 0, registryBackfillFailed: 0, registryBackfillSkipped: 0, bindingsFailed: 0, unmatched: 2, unresolved: 0, misconfigured: 0, recognized: 0, resolved: 0, allocatable: 0, ambiguous: 0, manual: 0, allocated: 0, distributed: 0, ledgerWritten: 0, credits: 2, debits: 0 })
    expect(sample?.kind).toBe('unmatched')
    expect(calls.activity).toEqual([]) // nothing written → no marker → retried on redelivery
    expect(calls.chat).toEqual([])
    expect(calls.unmatchedNotify).toEqual([]) // error chat off → no notice
  })

  it('UNMATCHED client but MY company found → writes to my company with reason + error-chat notice (#91)', async () => {
    const { deps, calls } = fakeDeps({ company: null, myCompany: 'MY', errorChat: { dialogId: 'err' } })
    const r = await handleCrmSyncJob(job([item('d1', 'credit')]), deps)
    // Payment NOT lost: recorded (created:1) AND flagged unmatched (payer unknown).
    // ⚠ `landed: 0` здесь — ЦЕНТРАЛЬНЫЙ инвариант #498, и проверять его надо именно тут, на
    // проводке. Дело записано, но клиент НЕ опознан, поэтому приземлением это не считается: иначе
    // построчный лог замолчал бы ровно про главный симптом ненастроенного портала. Мутационная
    // проверка ревью показала, что без этой строки правка `landedCleanly`, засчитывающая
    // my-company, не роняет НИ ОДНОГО из тестов этого файла — инвариант держался только
    // изолированным юнит-тестом чистой функции, то есть проводка была не защищена.
    expect(r).toMatchObject({ processed: 1, created: 1, unmatched: 1, notified: 0, landed: 0 })
    // Written to MY company (not a client), carrying the reason note.
    expect(calls.activity).toEqual([['d1', 'MY', 'M', 'act-1']])
    const note = (calls.activityNote as [string, string, string | null][])[0]
    expect(note[1]).toBe('MY')
    expect(note[2]).toContain('Клиент не определён')
    // Reported to the ERROR chat (recorded=true), and NOT to the normal chat.
    expect(calls.unmatchedNotify).toEqual([['d1', true, 'err', 'M']])
    expect(calls.chat).toEqual([])
  })

  it('UNMATCHED client AND no MY company → nothing written, error-chat notice recorded=false (§5)', async () => {
    const { deps, calls } = fakeDeps({ company: null, myCompany: null, errorChat: { dialogId: 'err' } })
    const r = await handleCrmSyncJob(job([item('d1', 'credit')]), deps)
    expect(r).toMatchObject({ created: 0, unmatched: 1 })
    expect(calls.activity).toEqual([]) // nothing written (no owner) → retried once requisites exist
    expect(calls.unmatchedNotify).toEqual([['d1', false, 'err', 'M']])
  })

  it('matched-client op is NOT reported to the error chat as unmatched (and carries no reason note)', async () => {
    const { deps, calls } = fakeDeps({ company: 'CO', myCompany: 'MY', errorChat: { dialogId: 'err' } })
    await handleCrmSyncJob(job([item('d1', 'credit')]), deps)
    expect(calls.activity).toEqual([['d1', 'CO', 'M', 'act-1']]) // to the CLIENT, not my company
    // ⚠ Поиск «моей компании» здесь ТЕПЕРЬ БЫВАЕТ — его зовут привязки дела (#579), потому что
    // дело обязано связывать обе стороны платежа. Инвариант этого теста в другом: опознанный
    // клиент остаётся ВЛАДЕЛЬЦЕМ записи и не получает блока-причины, то есть фолбэк «в мою
    // компанию» не срабатывает. Проверять «не искали» значило бы держать здесь чужое обещание.
    expect(calls.activityNote).toEqual([['d1', 'CO', null]])
    expect(calls.unmatchedNotify).toEqual([])
    expect((calls.activityNote as [string, string, string | null][])[0]![2]).toBeNull() // no note on the client write
  })

  it('my-company fallback WRITE + a normal client create in ONE batch — both write, counters do not leak (#91)', async () => {
    const { deps, calls } = fakeDeps({ myCompany: 'MY', errorChat: { dialogId: 'err' } })
    deps.findCompany = async it => (it.docId === 'd1' ? 'CO' : null) // d1 client found, d2 unmatched
    const r = await handleCrmSyncJob(job([item('d1', 'credit'), item('d2', 'credit')]), deps)
    // ⚠ `created: 2, landed: 1` в одной пачке — самая наглядная форма инварианта (#498): записали
    // ДВА дела, а приземлилась ОДНА операция, потому что вторая ушла в мою компанию. Счётчики,
    // совпадающие во всех остальных тестах, здесь расходятся, и перестановка полей местами или
    // засчитывание фолбэка ломает ровно этот тест.
    expect(r).toMatchObject({ processed: 2, created: 2, unmatched: 1, notified: 1, credits: 2, landed: 1 })
    expect(calls.activity).toEqual([['d1', 'CO', 'M', 'act-1'], ['d2', 'MY', 'M', 'act-2']])
    expect(calls.unmatchedNotify).toEqual([['d2', true, 'err', 'M']]) // only the fallback op
    expect(calls.chat).toEqual([['d1', 'M']]) // only the matched client op reaches the normal chat
  })

  it('redelivery of a my-company fallback op → dedup-skipped: no re-write, no re-notify, no re-lookup (#91 «не долбит REST»)', async () => {
    const { deps, calls } = fakeDeps({ company: null, myCompany: 'MY', errorChat: { dialogId: 'err' } })
    const j = job([item('d1', 'credit')])
    const first = await handleCrmSyncJob(j, deps)
    expect(first).toMatchObject({ created: 1, unmatched: 1, credits: 1 })
    const second = await handleCrmSyncJob(j, deps) // redelivery — marker now in B24
    expect(second).toMatchObject({ processed: 1, created: 0, skipped: 1, unmatched: 0 })
    expect(calls.activity).toHaveLength(1) // written once, not twice
    expect(calls.unmatchedNotify).toHaveLength(1) // notified once
    expect(calls.findMy).toHaveLength(1) // my-company looked up once — dedup skip precedes it
  })

  it('a pre-written unmatched op is dedup-skipped BEFORE findMy / notifyUnmatched fire', async () => {
    const { deps, calls } = fakeDeps({ company: null, myCompany: 'MY', errorChat: { dialogId: 'err' }, alreadyWritten: new Set(['A|d1']) })
    const r = await handleCrmSyncJob(job([item('d1', 'credit')]), deps)
    expect(r).toMatchObject({ skipped: 1, created: 0, unmatched: 0 })
    expect(calls.findMy).toEqual([])
    expect(calls.unmatchedNotify).toEqual([])
  })

  it('my company found but error chat OFF → writes to my company, sends NO notice', async () => {
    const { deps, calls } = fakeDeps({ company: null, myCompany: 'MY' }) // errorChat default off
    const r = await handleCrmSyncJob(job([item('d1', 'credit')]), deps)
    expect(r).toMatchObject({ created: 1, unmatched: 1 })
    expect(calls.activity).toEqual([['d1', 'MY', 'M', 'act-1']])
    expect(calls.unmatchedNotify).toEqual([]) // notice gated by errorChat.dialogId
  })

  // ─── Свёртка потока «клиент не определён» (#696) ───────────────────────────────────────────────

  /** Неопознанные операции с РАЗНЫМИ счетами контрагентов — список счетов в итоге и есть его смысл. */
  function unmatchedOps(n: number): StatementItem[] {
    return Array.from({ length: n }, (_, i) => ({
      ...item(`d${i + 1}`, 'credit'),
      counterparty: { name: 'C', unp: '1', account: `BY${i + 1}` }
    }))
  }

  it('больше пяти неопознанных за прогон → пять поштучно и ОДИН итог со счетами остальных', async () => {
    const { deps, calls } = fakeDeps({ company: null, myCompany: 'MY', errorChat: { dialogId: 'err' } })
    const r = await handleCrmSyncJob(job(unmatchedOps(8)), deps)
    // ⚠ Счётчик `unmatched` капом НЕ ограничен — метрика обязана остаться честной.
    expect(r).toMatchObject({ processed: 8, unmatched: 8 })
    expect(calls.unmatchedNotify).toHaveLength(5)
    expect(calls.unmatchedSummary).toHaveLength(1)
    const [summary, dialogId, memberId, account] = calls.unmatchedSummary[0] as [
      { hidden: number, hiddenUnrecorded: number, counterparties: { account: string, unp: string }[] }, string, string, string
    ]
    expect(summary).toEqual({ hidden: 3, hiddenUnrecorded: 0, counterparties: ['BY6', 'BY7', 'BY8'].map(account => ({ account, unp: '1' })) })
    expect([dialogId, memberId, account]).toEqual(['err', 'M', 'A'])
  })

  it('ровно пять неопознанных → итог НЕ шлётся (прятать было нечего)', async () => {
    const { deps, calls } = fakeDeps({ company: null, myCompany: 'MY', errorChat: { dialogId: 'err' } })
    await handleCrmSyncJob(job(unmatchedOps(5)), deps)
    expect(calls.unmatchedNotify).toHaveLength(5)
    expect(calls.unmatchedSummary).toEqual([])
  })

  it('про операцию уже говорили в прошлом прогоне → молчим совсем: ни поштучно, ни итогом', async () => {
    // ⚠ Это ГЛАВНЫЙ дефект #696: у операции без владельца нет маркера дела, поэтому верхний дедуп
    // её не отсекает и она приходит в чат снова при каждом изменении пачки.
    // ⚠ `myCompany: null` — именно у таких операций нет маркера, и только им нужна память.
    const { deps, calls } = fakeDeps({ company: null, myCompany: null, errorChat: { dialogId: 'err' } })
    deps.claimUnmatchedNotice = async () => false
    const r = await handleCrmSyncJob(job(unmatchedOps(8)), deps)
    expect(r).toMatchObject({ unmatched: 8 }) // метрика по-прежнему честная
    expect(calls.unmatchedNotify).toEqual([])
    expect(calls.unmatchedSummary).toEqual([])
  })

  it('«моя компания» не найдена → итог сообщает, что скрытые НЕ записаны в CRM', async () => {
    const { deps, calls } = fakeDeps({ company: null, myCompany: null, errorChat: { dialogId: 'err' } })
    await handleCrmSyncJob(job(unmatchedOps(7)), deps)
    const [summary] = calls.unmatchedSummary[0] as [{ hidden: number, hiddenUnrecorded: number }]
    expect(summary).toMatchObject({ hidden: 2, hiddenUnrecorded: 2 })
  })

  it('заявка берётся по КЛЮЧУ ДЕДУПА операции, а не по порталу', async () => {
    const { deps, calls } = fakeDeps({ company: null, myCompany: null, errorChat: { dialogId: 'err' } })
    await handleCrmSyncJob(job(unmatchedOps(3)), deps)
    expect(calls.unmatchedClaim).toEqual([['M', 'A|d1', 'A'], ['M', 'A|d2', 'A'], ['M', 'A|d3', 'A']])
  })

  it('операция ЛЕГЛА в «мою компанию» → памяти не берём вовсе: её отсечёт маркер дела', async () => {
    // ⚠ Лишний ключ здесь не просто мусор: админу советуют завести контрагента и УДАЛИТЬ дело,
    // чтобы операция переписалась, — и заявка заставила бы нас молчать ровно на этом повторе.
    const { deps, calls } = fakeDeps({ company: null, myCompany: 'MY', errorChat: { dialogId: 'err' } })
    await handleCrmSyncJob(job(unmatchedOps(3)), deps)
    expect(calls.unmatchedNotify).toHaveLength(3)
    expect(calls.unmatchedClaim).toEqual([])
  })

  it('пачка упала ПОСЛЕ свёртки → заявки на свёрнутых не сожжены, и повтор объявляет их', async () => {
    // ⚠ Находка панели ревью (2026-09-15). Итог отправляется ПОСЛЕ цикла, поэтому заявка, взятая на
    // свёрнутую операцию внутри цикла, пережила бы падение любой СЛЕДУЮЩЕЙ операции пачки: джоба
    // падает, итог не уходит, а на повторе те же операции получают `false` — и о них не сказано бы
    // НИКОГДА. Поэтому свёрнутые заявляются вплотную к отправке.
    const claimed = new Set<string>()
    const { deps, calls } = fakeDeps({ company: null, myCompany: null, errorChat: { dialogId: 'err' } })
    deps.claimUnmatchedNotice = async (memberId, key, account) => {
      calls.unmatchedClaim.push([memberId, key, account])
      if (claimed.has(key)) return false
      claimed.add(key)
      return true
    }
    const ops = [...unmatchedOps(8), item('d9', 'credit')]
    const writeActivity = deps.writeActivity
    deps.writeActivity = async (it, companyId, memberId, note) => {
      if (it.docId === 'd9') throw new Error('поздняя операция пачки упала')
      return writeActivity(it, companyId, memberId, note)
    }

    await expect(handleCrmSyncJob(job(ops), deps)).rejects.toThrow('поздняя операция')
    expect(calls.unmatchedNotify).toHaveLength(5) // поштучные ушли и заявлены
    expect(calls.unmatchedSummary).toEqual([]) // итог не ушёл — джоба упала раньше
    // ⚠ Несущее: заявок ровно пять, на свёрнутые d6..d8 их не брали.
    expect(calls.unmatchedClaim).toHaveLength(5)

    // Повтор той же джобы (BullMQ), теперь без падения.
    deps.writeActivity = writeActivity
    await handleCrmSyncJob(job(ops), deps)
    // ⚠ Несущее — НИ ОДНА операция не потеряна. Форма при этом меняется, и это нормально: заявки
    // d1..d5 сожжены, поэтому на повторе они молчат, кап освобождается, и прежде свёрнутые d6..d8
    // получают место в нём и уходят ПОШТУЧНО, а не итогом.
    const announced = calls.unmatchedNotify.map(c => (c as [string])[0])
    expect(announced).toEqual(['d1', 'd2', 'd3', 'd4', 'd5', 'd6', 'd7', 'd8', 'd9'])
  })

  it('чат ошибок ВЫКЛЮЧЕН → ни поштучно, ни итогом, ни заявок — даже когда операций много', async () => {
    const { deps, calls } = fakeDeps({ company: null, myCompany: null }) // errorChat по умолчанию off
    const r = await handleCrmSyncJob(job(unmatchedOps(8)), deps)
    expect(r).toMatchObject({ unmatched: 8 }) // метрика честная и без чата
    expect(calls.unmatchedNotify).toEqual([])
    expect(calls.unmatchedSummary).toEqual([])
    expect(calls.unmatchedClaim).toEqual([])
  })

  it('у скрытой операции пустой счёт контрагента → УНП остаётся в списке', async () => {
    const { deps, calls } = fakeDeps({ company: null, myCompany: null, errorChat: { dialogId: 'err' } })
    const ops = unmatchedOps(8).map((it, i) => (
      i >= 5 && i !== 6 ? { ...it, counterparty: { ...it.counterparty, account: '  ' } } : it
    ))
    await handleCrmSyncJob(job(ops), deps)
    const [summary] = calls.unmatchedSummary[0] as [{ hidden: number, counterparties: { account: string, unp: string }[] }]
    // Скрыты три (d6..d8), но счёт есть только у d7 — пустые в список не идут, а СЧИТАЮТСЯ.
    expect(summary).toMatchObject({ hidden: 3, counterparties: [{ account: '', unp: '1' }, { account: 'BY7', unp: '1' }] })
  })

  it('часть скрытых записана в «мою компанию», часть нет → в итоге оба числа', async () => {
    // ⚠ Смешанный случай `0 < hiddenUnrecorded < hidden` до сих пор проверялся только на чистом
    // билдере: фикстура отдаёт одну «мою компанию» на всю пачку, и сборка счётчика по операциям
    // не проверялась вовсе (находка панели ревью).
    // ⚠ «Моя компания» кэшируется ПО НАШЕМУ СЧЁТУ на прогон, поэтому разводить операции надо
    // счётом, а не docId — иначе первый же ответ достаётся всей пачке и смешанного случая не выйдет.
    const { deps, calls } = fakeDeps({ company: null, myCompany: 'MY', errorChat: { dialogId: 'err' } })
    deps.findMyCompany = async it => (it.account === 'B' ? null : 'MY')
    const ops = unmatchedOps(8).map((it, i) => (i === 6 ? { ...it, account: 'B' } : it))
    await handleCrmSyncJob(job(ops), deps)
    const [summary] = calls.unmatchedSummary[0] as [{ hidden: number, hiddenUnrecorded: number }]
    expect(summary).toMatchObject({ hidden: 3, hiddenUnrecorded: 1 })
  })

  it('handles a mixed batch: one skipped, one new, one unmatched (counters do not leak)', async () => {
    // d1 pre-written (skip); d2 matches a company (create); d3 has no company (unmatched).
    const { deps, calls } = fakeDeps({
      alreadyWritten: new Set(['A|d1']),
      company: null // default no-match…
    })
    // …but let d2 match: override findCompany to match only d2.
    deps.findCompany = async it => (it.docId === 'd2' ? 'CO' : null)
    const r = await handleCrmSyncJob(job([item('d1', 'credit'), item('d2', 'credit'), item('d3', 'debit')]), deps)
    const { sample, ...counters } = r // sample (d3, unmatched) split out so the counter check stays strict
    expect(counters).toEqual({ processed: 3, landed: 1, created: 1, notified: 1, skipped: 1, excluded: 0, directionSkipped: 0, nonPayment: 0, unreadableAmount: 0, registryFailed: 0, registryBackfilled: 0, registryBackfillFailed: 0, registryBackfillSkipped: 0, bindingsFailed: 0, unmatched: 1, unresolved: 0, misconfigured: 0, recognized: 0, resolved: 0, allocatable: 0, ambiguous: 0, manual: 0, allocated: 0, distributed: 0, ledgerWritten: 0, credits: 2, debits: 1 })
    expect(sample?.kind).toBe('unmatched')
    expect(calls.activity).toEqual([['d2', 'CO', 'M', 'act-1']])
    expect(calls.chat).toEqual([['d2', 'M']])
  })

  it('resolves portal settings ONCE per job, not per operation (#16 нюанс 1)', async () => {
    const { deps, calls } = fakeDeps()
    await handleCrmSyncJob(job([item('d1'), item('d2'), item('d3')]), deps)
    expect(calls.settings).toEqual(['M']) // one read feeds chat + recognition for the batch
  })

  it('no announcement when no chat target is set (empty dialogId)', async () => {
    const { deps, calls } = fakeDeps({ chat: { dialogId: '', rules: { directions: ['credit'] } } })
    const r = await handleCrmSyncJob(job([item('d1', 'credit')]), deps)
    expect(r).toMatchObject({ created: 1, notified: 0 }) // written, but NOT notified (no target)
    expect(calls.chat).toEqual([]) // written, but not announced
  })

  it('no announcement when chat settings are null (unavailable)', async () => {
    const { deps, calls } = fakeDeps({ chat: null })
    await handleCrmSyncJob(job([item('d1', 'credit')]), deps)
    expect(calls.chat).toEqual([])
  })

  // ⚠ #44: СМЫСЛ НАСТРОЙКИ ИЗМЕНЁН (решение владельца 2026-08-26). Прежде эта проверка закрепляла
  // обратное — «направление гейтит ТОЛЬКО оповещение, расход всё равно пишется». Человек читает
  // снятую галку «Расходы» как «не тащить их в CRM», и теперь так и работает: ни дела, ни элемента
  // смарт-процесса, ни чата, ни строки в статистике.
  it('снятая галка направления не переносит операцию ВООБЩЕ — #44', async () => {
    const dir = fakeDeps({ chat: { dialogId: 'c', rules: { directions: ['credit'] } } })
    const dr = await handleCrmSyncJob(job([item('d1', 'credit'), item('d2', 'debit')]), dir.deps)
    // Приход прошёл целиком; расход не дошёл никуда и посчитан СВОИМ счётчиком.
    expect(dr).toMatchObject({ created: 1, notified: 1, directionSkipped: 1, excluded: 0 })
    expect(dir.calls.chat).toEqual([['d1', 'M']])
    expect(dir.calls.activity.map(c => (c as unknown[])[0]), 'дело только по приходу').toEqual(['d1'])
    // ⚠ Ни одного REST по выключенному направлению: гейт стоит до поиска компании.
    expect(dir.calls.find.map(c => (c as unknown[])[0])).toEqual(['d1'])
  })

  it('оба направления включены — переносим всё (дефолт после #44)', async () => {
    const both = fakeDeps({ chat: { dialogId: 'c', rules: { directions: ['credit', 'debit'] } } })
    const r = await handleCrmSyncJob(job([item('d1', 'credit'), item('d2', 'debit')]), both.deps)
    expect(r).toMatchObject({ created: 2, notified: 1, directionSkipped: 0 })
  })

  it('excluded counterparty → op skipped ENTIRELY: no company lookup, no activity, no chat (PROCESSING §2 A2)', async () => {
    // item.counterparty.account = 'BY1' (see item()); excludeCounterpartyAccounts:['BY1'] skips it.
    // ⚠ Списка НАШИХ счетов больше нет (снят 2026-08-23): он дублировал «Паузу» подключения и был
    // хуже неё — этот гейт срабатывает уже ПОСЛЕ похода в банк.
    const acc = fakeDeps({ chat: { dialogId: 'c', rules: { directions: ['credit'], excludeCounterpartyAccounts: ['BY1'] } } })
    const r = await handleCrmSyncJob(job([item('d1', 'credit')]), acc.deps)
    // Full shape: only `excluded` and the приход/расход split move; nothing produced.
    expect(r).toEqual({ processed: 1, landed: 0, created: 0, notified: 0, skipped: 0, excluded: 1, directionSkipped: 0, nonPayment: 0, unreadableAmount: 0, registryFailed: 0, registryBackfilled: 0, registryBackfillFailed: 0, registryBackfillSkipped: 0, bindingsFailed: 0, unmatched: 0, unresolved: 0, misconfigured: 0, recognized: 0, resolved: 0, allocatable: 0, ambiguous: 0, manual: 0, allocated: 0, distributed: 0, ledgerWritten: 0, credits: 1, debits: 0 })
    expect(acc.calls.find).toEqual([]) // never even looked up the company
    expect(acc.calls.activity).toEqual([]) // NO CRM activity written
    expect(acc.calls.chat).toEqual([]) // NO chat
  })

  it('excluded COUNTERPARTY account → op skipped entirely (#562)', async () => {
    // ⚠ Третья ветка гейта — единственная, что читает ВЛОЖЕННОЕ поле (`item.counterparty.account`),
    // а не поле верхнего уровня. Юнит-тест `isExcludedOperation` работает на своей фикстуре и
    // расхождения формы `StatementItem` не увидел бы; здесь через гейт идёт настоящая операция.
    const cp = fakeDeps({ chat: { dialogId: 'c', rules: { directions: ['credit'], excludeCounterpartyAccounts: ['BY1'] } } })
    const r = await handleCrmSyncJob(job([item('d1', 'credit')]), cp.deps)
    expect(r).toEqual({ processed: 1, landed: 0, created: 0, notified: 0, skipped: 0, excluded: 1, directionSkipped: 0, nonPayment: 0, unreadableAmount: 0, registryFailed: 0, registryBackfilled: 0, registryBackfillFailed: 0, registryBackfillSkipped: 0, bindingsFailed: 0, unmatched: 0, unresolved: 0, misconfigured: 0, recognized: 0, resolved: 0, allocatable: 0, ambiguous: 0, manual: 0, allocated: 0, distributed: 0, ledgerWritten: 0, credits: 1, debits: 0 })
    expect(cp.calls.find).toEqual([]) // компанию не искали вовсе
    expect(cp.calls.activity).toEqual([]) // дела нет
    expect(cp.calls.chat).toEqual([]) // и в чат не ушло
  })

  it('НАШ счёт в списке контрагентских — НЕ исключает (#562: списки не взаимозаменяемы)', async () => {
    // ⚠ Ради этого поля и разведены два списка: номер, вписанный «выключить плательщика», не должен
    // однажды совпасть с нашим счётом и молча выключить весь его поток. Проверяем встречное
    // направление — наш счёт 'A' в контрагентском списке обязан не сработать.
    const wrong = fakeDeps({ chat: { dialogId: 'c', rules: { directions: ['credit'], excludeCounterpartyAccounts: ['A'] } } })
    const r = await handleCrmSyncJob(job([item('d1', 'credit')]), wrong.deps)
    expect(r).toMatchObject({ processed: 1, excluded: 0, created: 1 })
  })

  it('excluded purpose substring → op skipped entirely (no activity, counted excluded)', async () => {
    // item.purpose = 'p' (see item()); excludePurposePatterns:['p'] must skip the whole op.
    const pur = fakeDeps({ chat: { dialogId: 'c', rules: { directions: ['credit'], excludePurposePatterns: ['p'] } } })
    const r = await handleCrmSyncJob(job([item('d1', 'credit')]), pur.deps)
    expect(r).toEqual({ processed: 1, landed: 0, created: 0, notified: 0, skipped: 0, excluded: 1, directionSkipped: 0, nonPayment: 0, unreadableAmount: 0, registryFailed: 0, registryBackfilled: 0, registryBackfillFailed: 0, registryBackfillSkipped: 0, bindingsFailed: 0, unmatched: 0, unresolved: 0, misconfigured: 0, recognized: 0, resolved: 0, allocatable: 0, ambiguous: 0, manual: 0, allocated: 0, distributed: 0, ledgerWritten: 0, credits: 1, debits: 0 })
    expect(pur.calls.activity).toEqual([])
    expect(pur.calls.chat).toEqual([])
  })

  it('mixed batch: excluded op skipped while a non-excluded op in the SAME batch processes normally', async () => {
    // Exclude only d1's counterparty. d1's payer is 'BY1' (excluded); d2 gets a different payer.
    const mix = fakeDeps({ chat: { dialogId: 'c', rules: { directions: ['credit'], excludeCounterpartyAccounts: ['BY1'] } } })
    const d1 = item('d1', 'credit') // payer 'BY1' → excluded
    const d2 = { ...item('d2', 'credit'), counterparty: { name: 'C2', unp: '2', account: 'BY2' } } // → processed
    const r = await handleCrmSyncJob(job([d1, d2]), mix.deps)
    expect(r).toMatchObject({ processed: 2, created: 1, excluded: 1, unmatched: 0 })
    // Only the non-excluded op reached company lookup / activity / chat.
    expect(mix.calls.find).toEqual([['d2', 'M']])
    expect(mix.calls.activity).toEqual([['d2', 'CO', 'M', 'act-1']])
    expect(mix.calls.chat).toEqual([['d2', 'M']])
  })

  // Recognition intent slice (§4, #109): recognize identifiers in the purpose by the
  // portal's matrices and route each. LOG-ONLY — does not change created/unmatched.
  const invoiceMatrix: RecognitionSettings = {
    alphabet: 'cyrillic', configFields: {}, matrices: [{ mask: 'СЧ-dddd', kind: 'invoice-number' }]
  }

  it('#501 проверяет сопоставление, цели, оповещения и метрики на одной синтетической пачке', async () => {
    const pay = (id: string, ourAccount: string, payerAccount: string, purpose?: string): StatementItem => {
      const payment = item(id, 'credit', purpose)
      return { ...payment, account: ourAccount, counterparty: { ...payment.counterparty, account: payerAccount } }
    }
    const payments = [
      pay('found', 'OUR', 'CLIENT', 'Оплата по счету СЧ-1234'),
      pay('fallback', 'OUR', 'UNKNOWN'),
      pay('no-owner', 'NO-OUR', 'UNKNOWN'),
      pay('no-target', 'OUR', 'CLIENT', 'Оплата по счету СЧ-5678')
    ]
    const invoiceQueries: unknown[] = []
    const call: RestCall = async (method, params) => {
      const filter = params.filter as Record<string, unknown>
      switch (method) {
        case 'crm.requisite.bankdetail.list':
          return { result: [
            { ENTITY_ID: '11', RQ_ACC_NUM: 'CLIENT' },
            { ENTITY_ID: '12', RQ_ACC_NUM: 'OUR' }
          ].filter(row => row.RQ_ACC_NUM === filter['=RQ_ACC_NUM']) }
        case 'crm.requisite.list':
          return { result: [
            { ID: '11', ENTITY_TYPE_ID: '4', ENTITY_ID: '42' },
            { ID: '12', ENTITY_TYPE_ID: '4', ENTITY_ID: '43' }
          ].filter(row => Array.isArray(filter['@ID']) && filter['@ID'].includes(row.ID)) }
        case 'crm.item.list':
          if (params.entityTypeId === 4) {
            expect(filter).toMatchObject({ id: ['43'], isMyCompany: 'Y' })
            return { result: { items: [{ id: 43 }] } }
          }
          expect(params.entityTypeId).toBe(31)
          expect(filter.companyId).toBe('42')
          invoiceQueries.push(filter)
          return {
            result: {
              items: filter.accountNumber === 'СЧ-1234'
                ? [{ id: 7, opportunity: 10, currencyId: 'BYN', stageId: 'DT31_11:N' }]
                : []
            }
          }
        default:
          throw new Error(`Неожиданный REST-вызов: ${method}`)
      }
    }
    const unexpectedLookup = async (): Promise<never> => {
      throw new Error('Неожиданный поиск цели')
    }
    const { deps, calls } = fakeDeps({ recognition: invoiceMatrix, errorChat: { dialogId: 'err' }, autoDistribute: false })
    deps.findCompany = payment => findCompanyByAccount(payment.counterparty.account, call)
    deps.findMyCompany = payment => findMyCompanyByAccount(payment.account, call)
    deps.resolveIntents = (intents, companyId, _memberId, isNegativeStage, configFields) => resolveIntentsForOp(
      intents,
      { companyId, isNegativeStage, configFields },
      call,
      {
        findInvoicesByNumber,
        findCandidateById: unexpectedLookup,
        findCandidateByField: unexpectedLookup,
        findCompanyDealPayments: unexpectedLookup,
        findOrderPaymentIds: unexpectedLookup,
        findDocumentEntities: unexpectedLookup
      }
    )

    const summary = await handleCrmSyncJob(job(payments), deps)

    expect(invoiceQueries).toEqual([
      { accountNumber: 'СЧ-1234', companyId: '42' },
      { accountNumber: 'СЧ-5678', companyId: '42' }
    ])
    expect(calls.activity).toEqual([
      ['found', '42', 'M', 'act-1'],
      ['fallback', '43', 'M', 'act-2'],
      ['no-target', '42', 'M', 'act-3']
    ])
    expect(calls.chatTo).toEqual([['found', 'chat1'], ['no-target', 'chat1']])
    expect(calls.activityNote).toContainEqual(['fallback', '43', expect.stringContaining('Клиент не определён')])
    expect(calls.unmatchedNotify).toEqual([
      ['fallback', true, 'err', 'M'],
      ['no-owner', false, 'err', 'M']
    ])
    expect(calls.unresolvedChat).toEqual([['no-target', ['СЧ-5678'], 'err', 'M', false]])
    expect(calls.allocApply).toEqual([])
    expect(calls.trigApply).toEqual([])
    expect(metricsFromSummary(summary)).toMatchObject({
      processed: 4, created: calls.activity.length, notified: calls.chatTo.length,
      recognized: 2, resolved: 1, unmatched: 2, unresolved: 1, allocated: 0, distributed: 0
    })
  })

  it('#863/#869: счёт приоритетен, УНП — резерв, неоднозначность остаётся проблемой, повтор не создаёт дубли', async () => {
    const pay = (docId: string, account: string, unp: string) => ({
      ...item(docId), counterparty: { name: 'Тест', account, unp }
    })
    const payments = [
      pay('account', 'ACC', '190123456'),
      pay('unp', 'MISSING', '190123456'),
      pay('ambiguous', 'DUP', '190123456'),
      pay('no-unp', 'MISSING', '')
    ]
    const call: RestCall = async (method, params) => {
      const filter = params.filter as Record<string, unknown>
      if (method === 'crm.requisite.bankdetail.list') {
        const rows = [
          { ENTITY_ID: '11', RQ_ACC_NUM: 'ACC' },
          { ENTITY_ID: '11', RQ_ACC_NUM: 'DUP' },
          { ENTITY_ID: '12', RQ_ACC_NUM: 'DUP' }
        ]
        return { result: rows.filter(row => row.RQ_ACC_NUM === filter['=RQ_ACC_NUM']) }
      }
      if (method === 'crm.requisite.list') {
        const rows = [
          { ID: '11', ENTITY_TYPE_ID: '4', ENTITY_ID: '42', RQ_INN: '190000001' },
          { ID: '12', ENTITY_TYPE_ID: '4', ENTITY_ID: '43', RQ_INN: '190123456' }
        ]
        return { result: Array.isArray(filter['@ID'])
          ? rows.filter(row => (filter['@ID'] as string[]).includes(row.ID))
          : rows.filter(row => row.RQ_INN === filter['=RQ_INN']) }
      }
      throw new Error(`Неожиданный метод: ${method}`)
    }
    const { deps, calls } = fakeDeps({ myCompany: 'MY', errorChat: { dialogId: 'err' }, autoDistribute: false })
    deps.findCompany = payment => findCounterpartyCompany(payment.counterparty.account, payment.counterparty.unp, call)
    const texts: string[] = []
    const errors: string[] = []
    const notifyChat = deps.notifyChat
    deps.notifyChat = async (...args) => {
      texts.push(buildChatMessage(args[0]))
      await notifyChat(...args)
    }
    const notifyUnmatched = deps.notifyUnmatched
    deps.notifyUnmatched = async (...args) => {
      errors.push(buildUnmatchedMessage(args[0], args[2]))
      await notifyUnmatched(...args)
    }
    const first = await handleCrmSyncJob(job(payments), deps)
    expect(first).toMatchObject({ created: 4, unmatched: 2, notified: 2 })
    expect(calls.activity.map(row => (row as unknown[]).slice(0, 2))).toEqual([
      ['account', '42'], ['unp', '43'], ['ambiguous', 'MY'], ['no-unp', 'MY']
    ])
    expect(texts).toHaveLength(2)
    expect(texts.every(text => text.includes('УНП: 190123456'))).toBe(true)
    expect(errors[0]).toContain('УНП: 190123456')
    expect(errors[1]).toContain('УНП: не указан')
    await handleCrmSyncJob(job(payments), deps)
    expect(calls.activity).toHaveLength(4)
    expect(texts).toHaveLength(2)
    expect(errors).toHaveLength(2)
    expect(calls.allocApply).toEqual([])
  })

  it('старый ручной пакет не использует извлечённые цифры как УНП; новый парсер разрешает поиск', async () => {
    const { deps, calls } = fakeDeps({ myCompany: 'MY', errorChat: { dialogId: 'err' }, autoDistribute: false })
    const base = { ...item('manual-old'), counterparty: { name: 'Тест', account: '', unp: '190123456' } }
    deps.findCompany = async payment => payment.counterparty.unp === '190123456' ? 'CO' : null
    await handleCrmSyncJob({ ...job([base]), providerId: 'manual', source: 'parse' }, deps)
    expect(calls.activity[0]).toEqual(expect.arrayContaining(['manual-old', 'MY']))
    await handleCrmSyncJob({ ...job([{ ...base, docId: 'manual-new' }]), providerId: 'manual', source: 'parse', manualTaxIdValidated: true }, deps)
    expect(calls.activity[1]).toEqual(expect.arrayContaining(['manual-new', 'CO']))
  })

  it('старый Prior-пакет не использует личный ID как УНП; новый пакет использует налоговый номер', async () => {
    const { deps, calls } = fakeDeps({ myCompany: 'MY', errorChat: { dialogId: 'err' }, autoDistribute: false })
    const base = { ...item('prior-old'), counterparty: { name: 'Тест', account: '', unp: '190123456' } }
    deps.findCompany = async payment => payment.counterparty.unp === '190123456' ? 'CO' : null
    await handleCrmSyncJob({ ...job([base]), providerId: 'prior-by' }, deps)
    expect(calls.activity[0]).toEqual(expect.arrayContaining(['prior-old', 'MY']))
    await handleCrmSyncJob({ ...job([{ ...base, docId: 'prior-v1' }]), providerId: 'prior-by', priorTaxIdValidated: true }, deps)
    expect(calls.activity[1]).toEqual(expect.arrayContaining(['prior-v1', 'MY']))
    await handleCrmSyncJob({ ...job([{ ...base, docId: 'prior-new' }]), providerId: 'prior-by', priorTaxIdValidated: 2 }, deps)
    expect(calls.activity[2]).toEqual(expect.arrayContaining(['prior-new', 'CO']))
  })

  it('recognizes an identifier and reports its routed intent (log-only)', async () => {
    const { deps, calls } = fakeDeps({ recognition: invoiceMatrix })
    const r = await handleCrmSyncJob(job([item('d1', 'credit', 'Оплата по счету СЧ-1234')]), deps)
    expect(r.recognized).toBe(1)
    expect(r).toMatchObject({ created: 1, unmatched: 0 }) // recognition does not alter the write path
    expect(calls.recognized).toEqual([['d1', ['invoice-number:СЧ-1234:by-number'], 'M']])
  })

  it('does not recognize when no matrix matches → recognized 0, no intent reported', async () => {
    const { deps, calls } = fakeDeps({ recognition: invoiceMatrix })
    const r = await handleCrmSyncJob(job([item('d1', 'credit', 'просто перевод без номера')]), deps)
    expect(r.recognized).toBe(0)
    expect(calls.recognized).toEqual([])
  })

  it('recognition off (no matrices) → never calls onRecognized', async () => {
    const { deps, calls } = fakeDeps() // default recognition = empty matrices
    const r = await handleCrmSyncJob(job([item('d1', 'credit', 'Оплата по счету СЧ-1234')]), deps)
    expect(r.recognized).toBe(0)
    expect(calls.recognized).toEqual([])
  })

  it('settings unavailable (null) → recognition off too', async () => {
    const { deps, calls } = fakeDeps({ chat: null })
    const r = await handleCrmSyncJob(job([item('d1', 'credit', 'Оплата по счету СЧ-1234')]), deps)
    expect(r.recognized).toBe(0)
    expect(calls.recognized).toEqual([])
  })

  // «Номер распознан, а цели в CRM нет» (#421). До этого случай МОЛЧАЛ: сообщения в чат ошибок
  // строились только внутри ветки «кандидаты есть», поэтому платёж со счётом, которого в CRM уже
  // нет (удалён, опечатка в номере, отменённая стадия), проходил незаметно — дело записано,
  // привязки нет, расхождение всплывает только при сверке.
  it('распознали номер, кандидатов нет → счётчик unresolved и сообщение в чат ошибок', async () => {
    const { deps, calls } = fakeDeps({
      recognition: invoiceMatrix,
      company: 'CO',
      errorChat: { dialogId: 'err' },
      resolve: [{ kind: 'invoice-number', value: 'СЧ-1234', status: 'resolved', candidates: [] }]
    })
    const r = await handleCrmSyncJob(job([item('d1', 'credit', 'Оплата по счету СЧ-1234')]), deps)
    expect(r.unresolved).toBe(1)
    expect(r.resolved).toBe(0)
    expect(calls.unresolvedChat).toEqual([['d1', ['СЧ-1234'], 'err', 'M', false]])
  })

  // #572 — «карта распознавания настроена неверно». Отдельный статус от `unsupported` («не искали»)
  // и от `resolved` («искали, не нашли»): портал прямо сказал, что такого поля нет.
  it('портал отверг фильтр → счётчик misconfigured и ОДНО сообщение на прогон', async () => {
    // ⚠ Три операции, а сообщение обязано быть одно: причина у них общая (админ указал поле,
    // которого нет), и по сообщению на операцию чат ошибок залило бы одинаковыми строками.
    const { deps, calls } = fakeDeps({
      recognition: invoiceMatrix,
      company: 'CO',
      errorChat: { dialogId: 'err' },
      resolve: [{ kind: 'deal-field', value: 'СЧ-1234', status: 'misconfigured', candidates: [], reason: 'deal-field|field|Invalid filter' }]
    })
    const r = await handleCrmSyncJob(job([
      item('d1', 'credit', 'Оплата по счету СЧ-1234'),
      item('d2', 'credit', 'Оплата по счету СЧ-1234'),
      item('d3', 'credit', 'Оплата по счету СЧ-1234')
    ]), deps)
    expect(r.misconfigured, 'считаем ОПЕРАЦИИ, а не резолюции').toBe(3)
    expect(calls.settingsChat).toHaveLength(1)
    expect((calls.settingsChat[0] as unknown[])[1], 'ушло в чат ОШИБОК').toBe('err')
  })

  it('неверная настройка НЕ считается «искали и не нашли»', async () => {
    // ⚠ Иначе бухгалтер получил бы совет «проверьте номер и статус документа» — то есть пошёл бы
    // искать несуществующую проблему в платеже, тогда как чинится это на экране настроек.
    const { deps, calls } = fakeDeps({
      recognition: invoiceMatrix,
      company: 'CO',
      errorChat: { dialogId: 'err' },
      resolve: [{ kind: 'deal-field', value: 'СЧ-1234', status: 'misconfigured', candidates: [], reason: 'deal-field|field|x' }]
    })
    const r = await handleCrmSyncJob(job([item('d1', 'credit', 'Оплата по счету СЧ-1234')]), deps)
    expect(r.unresolved).toBe(0)
    expect(calls.unresolvedChat).toEqual([])
  })

  it('платёж РАЗНЕСЛО по рабочей матрице — счётчик молчит, а сообщение всё равно уходит', async () => {
    // ⚠ Найдено ревью. У портала может быть две матрицы: рабочая и сломанная. Платёж при этом
    // привязывается ПРАВИЛЬНО, а счётчик срабатывал бы по сломанной — и строка лога вместе с
    // пожизненной метрикой утверждали бы «N платежей ушли без привязки» про привязанные платежи.
    // ⚠ Сообщение при этом обязано уйти: оно про НАСТРОЙКУ, а не про исход конкретной операции.
    const { deps, calls } = fakeDeps({
      recognition: invoiceMatrix,
      company: 'CO',
      errorChat: { dialogId: 'err' },
      resolve: [
        { kind: 'invoice-number', value: 'СЧ-1234', status: 'resolved', candidates: [{ kind: 'invoice', id: '9', amount: 10, currency: 'BYN' }] },
        { kind: 'deal-field', value: 'СЧ-1234', status: 'misconfigured', candidates: [], reason: 'deal-field|field|x' }
      ]
    })
    const r = await handleCrmSyncJob(job([item('d1', 'credit', 'Оплата по счету СЧ-1234')]), deps)
    expect(r.misconfigured, 'платёж приземлился — потерей не считаем').toBe(0)
    expect(r.resolved).toBe(1)
    expect(calls.settingsChat, 'но про сломанную матрицу сказать обязаны').toHaveLength(1)
  })

  it('без чата ошибок неверная настройка всё равно СЧИТАЕТСЯ', async () => {
    const { deps, calls } = fakeDeps({
      recognition: invoiceMatrix,
      company: 'CO',
      resolve: [{ kind: 'deal-field', value: 'СЧ-1234', status: 'misconfigured', candidates: [], reason: 'deal-field|field|x' }]
    })
    const r = await handleCrmSyncJob(job([item('d1', 'credit', 'Оплата по счету СЧ-1234')]), deps)
    expect(r.misconfigured).toBe(1)
    expect(calls.settingsChat).toEqual([])
  })

  it('без чата ошибок случай всё равно СЧИТАЕТСЯ — иначе он исчезнет и из метрик', async () => {
    const { deps, calls } = fakeDeps({
      recognition: invoiceMatrix,
      company: 'CO',
      resolve: [{ kind: 'invoice-number', value: 'СЧ-1234', status: 'resolved', candidates: [] }]
    })
    const r = await handleCrmSyncJob(job([item('d1', 'credit', 'Оплата по счету СЧ-1234')]), deps)
    expect(r.unresolved).toBe(1)
    expect(calls.unresolvedChat).toEqual([])
  })

  it('кандидаты найдены → это НЕ unresolved', async () => {
    const { deps, calls } = fakeDeps({
      recognition: invoiceMatrix,
      company: 'CO',
      errorChat: { dialogId: 'err' },
      resolve: [{ kind: 'invoice-number', value: 'СЧ-1234', status: 'resolved', candidates: [{ kind: 'invoice', id: '7', amount: 10, currency: 'BYN' }] }]
    })
    const r = await handleCrmSyncJob(job([item('d1', 'credit', 'Оплата по счету СЧ-1234')]), deps)
    expect(r.unresolved).toBe(0)
    expect(calls.unresolvedChat).toEqual([])
  })

  it('«вид не настроен» (unsupported) — НЕ «цель не найдена»', async () => {
    // В CRM по такому номеру никто ничего не искал: сообщение «подходящих счетов нет» было бы
    // ложью, а совет «проверьте статус документа» отправил бы бухгалтера искать несуществующую
    // проблему вместо настройки карты.
    const { deps, calls } = fakeDeps({
      recognition: invoiceMatrix,
      company: 'CO',
      errorChat: { dialogId: 'err' },
      resolve: [{ kind: 'invoice-number', value: 'СЧ-1234', status: 'unsupported', candidates: [] }]
    })
    const r = await handleCrmSyncJob(job([item('d1', 'credit', 'Оплата по счету СЧ-1234')]), deps)
    expect(r.unresolved).toBe(0)
    expect(calls.unresolvedChat).toEqual([])
  })

  it('не пересылает «цель не найдена» при повторной доставке джобы', async () => {
    // Сообщение стоит ПОСЛЕ записи маркера, поэтому редоставка отсекается верхним гейтом skip —
    // у чата собственного дедупа нет.
    const { deps, calls } = fakeDeps({
      recognition: invoiceMatrix,
      company: 'CO',
      errorChat: { dialogId: 'err' },
      resolve: [{ kind: 'invoice-number', value: 'СЧ-1234', status: 'resolved', candidates: [] }]
    })
    const j = job([item('d1', 'credit', 'Оплата по счету СЧ-1234')])
    await handleCrmSyncJob(j, deps)
    const second = await handleCrmSyncJob(j, deps)
    expect(second.unresolved).toBe(0)
    expect(calls.unresolvedChat).toHaveLength(1)
  })

  it('чат не заливается: сообщений на прогон не больше капа, а СЧЁТЧИК честен', async () => {
    // Это состояние НАСТРОЙКИ, а не отдельного платежа: кривая маска даёт его на всех операциях,
    // и выписка на сотни строк вылилась бы в сотни одинаковых сообщений.
    const ops = Array.from({ length: MAX_UNRESOLVED_NOTICES + 4 }, (_, i) => item(`d${i}`, 'credit', 'Оплата по счету СЧ-1234'))
    const { deps, calls } = fakeDeps({
      recognition: invoiceMatrix,
      company: 'CO',
      errorChat: { dialogId: 'err' },
      resolve: [{ kind: 'invoice-number', value: 'СЧ-1234', status: 'resolved', candidates: [] }]
    })
    const r = await handleCrmSyncJob(job(ops), deps)
    expect(r.unresolved).toBe(ops.length)
    expect(calls.unresolvedChat).toHaveLength(MAX_UNRESOLVED_NOTICES)
  })

  it('counts recognized per OPERATION, not per identifier (≥2 matches → recognized 1, one report)', async () => {
    const twoKinds: RecognitionSettings = {
      alphabet: 'cyrillic', configFields: {},
      matrices: [{ mask: 'СЧ-dddd', kind: 'invoice-number' }, { mask: 'Д-dd', kind: 'deal-id' }]
    }
    const { deps, calls } = fakeDeps({ recognition: twoKinds })
    const r = await handleCrmSyncJob(job([item('d1', 'credit', 'счет СЧ-1234 по сделке Д-77')]), deps)
    expect(r.recognized).toBe(1) // one op, though two identifiers matched
    expect(calls.recognized).toHaveLength(1) // onRecognized fired ONCE with both intents
    expect((calls.recognized[0] as unknown[])[1]).toEqual([
      'invoice-number:СЧ-1234:by-number', 'deal-id:Д-77:by-id'
    ])
  })

  it('recognizes an unmatched op too (recognition is independent of company match)', async () => {
    const { deps } = fakeDeps({ recognition: invoiceMatrix, company: null })
    const r = await handleCrmSyncJob(job([item('d1', 'credit', 'счет СЧ-1234')]), deps)
    expect(r).toMatchObject({ unmatched: 1, created: 0, recognized: 1 })
  })

  it('reports intent for every unique op with a match, independent of the dedup skip', async () => {
    // d1 already written (skip path) — recognition still runs on it (it's about the op).
    const { deps, calls } = fakeDeps({ recognition: invoiceMatrix, alreadyWritten: new Set(['A|d1']) })
    const r = await handleCrmSyncJob(job([
      item('d1', 'credit', 'счет СЧ-0001'), item('d2', 'credit', 'счет СЧ-0002')
    ]), deps)
    expect(r).toMatchObject({ skipped: 1, created: 1, recognized: 2 })
    expect(calls.recognized.map(c => (c as unknown[])[0])).toEqual(['d1', 'd2'])
  })

  // Intent RESOLUTION slice (§4 → #109 lookup wired into crm-sync). LOG/COUNT only —
  // no allocation written. Gated behind the dedup skip + a matched company.
  const hit: IntentResolution[] = [
    { kind: 'invoice-number', value: 'СЧ-0001', status: 'resolved', candidates: [{ kind: 'invoice', id: '7', amount: 100, currency: 'BYN' }] }
  ]

  it('resolves recognized intents for a matched op (scoped to the company) and counts a hit', async () => {
    const { deps, calls } = fakeDeps({ recognition: invoiceMatrix, resolve: hit })
    const r = await handleCrmSyncJob(job([item('d1', 'credit', 'счет СЧ-0001')]), deps)
    expect(r).toMatchObject({ recognized: 1, resolved: 1, created: 1 })
    expect(calls.resolve).toEqual([['CO', ['invoice-number'], 'M', 'unfiltered', {}]]) // companyId + intent kinds + (no predicate → unfiltered) + configFields (default {})
    expect(calls.resolvedLog).toEqual([['d1', ['invoice-number:resolved:1'], 'M']])
  })

  it('does not increment resolved when no candidate is found (resolution ran, empty)', async () => {
    const empty: IntentResolution[] = [{ kind: 'invoice-number', value: 'СЧ-0001', status: 'resolved', candidates: [] }]
    const { deps, calls } = fakeDeps({ recognition: invoiceMatrix, resolve: empty })
    const r = await handleCrmSyncJob(job([item('d1', 'credit', 'счет СЧ-0001')]), deps)
    expect(r).toMatchObject({ recognized: 1, resolved: 0 })
    expect(calls.resolve).toHaveLength(1) // still attempted
    expect(calls.resolvedLog).toHaveLength(1)
  })

  it('does NOT resolve an unmatched op (no company → no IDOR scope)', async () => {
    const { deps, calls } = fakeDeps({ recognition: invoiceMatrix, resolve: hit, company: null })
    const r = await handleCrmSyncJob(job([item('d1', 'credit', 'счет СЧ-0001')]), deps)
    expect(r).toMatchObject({ recognized: 1, resolved: 0, unmatched: 1 })
    expect(calls.resolve).toEqual([]) // never called without a company
  })

  it('does NOT resolve an op skipped by persistent dedup (no re-query on redelivery)', async () => {
    const { deps, calls } = fakeDeps({ recognition: invoiceMatrix, resolve: hit, alreadyWritten: new Set(['A|d1']) })
    const r = await handleCrmSyncJob(job([item('d1', 'credit', 'счет СЧ-0001')]), deps)
    expect(r).toMatchObject({ recognized: 1, resolved: 0, skipped: 1 })
    expect(calls.resolve).toEqual([]) // skipped before findCompany/resolveIntents
  })

  it('does not resolve when recognition found nothing (no intents → no lookup)', async () => {
    const { deps, calls } = fakeDeps({ recognition: invoiceMatrix, resolve: hit })
    const r = await handleCrmSyncJob(job([item('d1', 'credit', 'без номера')]), deps)
    expect(r).toMatchObject({ recognized: 0, resolved: 0, created: 1 })
    expect(calls.resolve).toEqual([])
  })

  it('counts resolved ONCE per op even when several intents (or candidates) match', async () => {
    // two intents, only one yields a candidate → resolved += 1 (per op, not per hit).
    const mixed: IntentResolution[] = [
      { kind: 'invoice-number', value: 'СЧ-0001', status: 'resolved', candidates: [{ kind: 'invoice', id: '7', amount: 100, currency: 'BYN' }, { kind: 'invoice', id: '8', amount: 100, currency: 'BYN' }] },
      { kind: 'deal-id', value: '55', status: 'resolved', candidates: [] }
    ]
    const twoKinds: RecognitionSettings = {
      alphabet: 'cyrillic', configFields: {},
      matrices: [{ mask: 'СЧ-dddd', kind: 'invoice-number' }, { mask: 'Д-dd', kind: 'deal-id' }]
    }
    const { deps } = fakeDeps({ recognition: twoKinds, resolve: mixed })
    const r = await handleCrmSyncJob(job([item('d1', 'credit', 'счет СЧ-0001 по сделке Д-55')]), deps)
    expect(r.recognized).toBe(1)
    expect(r.resolved).toBe(1) // one op, though two intents + two candidates
  })

  it('caps the intents sent to REST at MAX_RESOLVED_INTENTS_PER_OP (payer-controlled purpose)', async () => {
    // mask `dd` + a purpose with >10 distinct 2-digit numbers → >10 recognized intents.
    const twoDigit: RecognitionSettings = { alphabet: 'cyrillic', configFields: {}, matrices: [{ mask: 'dd', kind: 'deal-id' }] }
    const purpose = Array.from({ length: 20 }, (_, i) => String(10 + i)).join(' ') // 10..29 → 20 distinct
    const { deps, calls } = fakeDeps({ recognition: twoDigit, resolve: [] })
    await handleCrmSyncJob(job([item('d1', 'credit', purpose)]), deps)
    const sentKinds = (calls.resolve[0] as unknown[])[1] as string[]
    expect(sentKinds.length).toBe(10) // capped, though 20 were recognized
  })

  // Negative-stage filtering slice (§2, #109): the predicate (union of invoice + deal
  // fail/lost stages) is loaded ONCE per job and threaded into resolveIntents.
  it('threads the negative-stage predicate into resolveIntents when available', async () => {
    const { deps, calls } = fakeDeps({ recognition: invoiceMatrix, resolve: hit, negativeStage: () => false })
    await handleCrmSyncJob(job([item('d1', 'credit', 'счет СЧ-0001')]), deps)
    expect((calls.resolve[0] as unknown[])[3]).toBe('staged') // predicate passed through
    expect(calls.negStage).toEqual(['M'])
    expect(calls.negStageSmart).toEqual([null]) // no smart-entity configured → null forwarded
  })

  // Handler→loader wiring (#109 SP negative-stage slice): the configured smart-process
  // entityTypeId (configFields['smart-entity'], parsed) must reach loadNegativeStagePredicate
  // so the predicate can also exclude a lost SP element. Pins the parse+forward seam.
  it('forwards the parsed smart-entity entityTypeId into loadNegativeStagePredicate', async () => {
    const withSmart: RecognitionSettings = {
      alphabet: 'cyrillic', configFields: { 'smart-entity': '1032' },
      matrices: [{ mask: 'СЧ-dddd', kind: 'invoice-number' }]
    }
    const { deps, calls } = fakeDeps({ recognition: withSmart, resolve: hit, negativeStage: () => false })
    await handleCrmSyncJob(job([item('d1', 'credit', 'счет СЧ-0001')]), deps)
    expect(calls.negStageSmart).toEqual([1032]) // parsed to a positive int and forwarded
  })

  it('forwards null when smart-entity is blank/non-numeric (fail-closed, SP not loaded)', async () => {
    const badSmart: RecognitionSettings = {
      alphabet: 'cyrillic', configFields: { 'smart-entity': 'abc' },
      matrices: [{ mask: 'СЧ-dddd', kind: 'invoice-number' }]
    }
    const { deps, calls } = fakeDeps({ recognition: badSmart, resolve: hit, negativeStage: () => false })
    await handleCrmSyncJob(job([item('d1', 'credit', 'счет СЧ-0001')]), deps)
    expect(calls.negStageSmart).toEqual([null])
  })

  // §4 by-config-field: the portal's configFields map must reach resolveIntents so the
  // deal-field lookup knows which CRM field to search (handler→worker plumbing).
  it('threads the portal configFields into resolveIntents (deal-field lookup, §4)', async () => {
    const withField: RecognitionSettings = {
      alphabet: 'cyrillic', matrices: [{ mask: 'СЧ-dddd', kind: 'invoice-number' }],
      configFields: { 'deal-field': 'UF_CRM_PAY_NO' }
    }
    const { deps, calls } = fakeDeps({ recognition: withField, resolve: hit })
    await handleCrmSyncJob(job([item('d1', 'credit', 'счет СЧ-0001')]), deps)
    expect((calls.resolve[0] as unknown[])[4]).toEqual({ 'deal-field': 'UF_CRM_PAY_NO' }) // forwarded verbatim
  })

  it('loads the negative-stage predicate AT MOST ONCE per job (memoized across ops)', async () => {
    const { deps, calls } = fakeDeps({ recognition: invoiceMatrix, resolve: hit, negativeStage: () => false })
    await handleCrmSyncJob(job([
      item('d1', 'credit', 'счет СЧ-0001'), item('d2', 'credit', 'счет СЧ-0002'), item('d3', 'credit', 'счет СЧ-0003')
    ]), deps)
    expect(calls.resolve).toHaveLength(3) // all three ops resolved
    expect(calls.negStage).toEqual(['M']) // predicate loaded once, reused
  })

  it('does not load the negative-stage predicate when no op resolves (lazy, no company)', async () => {
    // no company → resolution gated off → predicate never loaded (saves the REST calls).
    const { deps, calls } = fakeDeps({ recognition: invoiceMatrix, resolve: hit, company: null })
    await handleCrmSyncJob(job([item('d1', 'credit', 'счет СЧ-0001')]), deps)
    expect(calls.resolve).toEqual([])
    expect(calls.negStage).toEqual([]) // never called — nothing to filter
  })

  it('does not load the negative-stage predicate when a matched op recognizes nothing (lazy gate)', async () => {
    // company matches but the purpose yields no intent → the `intents.length > 0` half of
    // the gate holds it off (guards against a regression that loads on company-match alone).
    const { deps, calls } = fakeDeps({ recognition: invoiceMatrix, resolve: hit })
    await handleCrmSyncJob(job([item('d1', 'credit', 'без номера счета')]), deps)
    expect(calls.resolve).toEqual([])
    expect(calls.negStage).toEqual([])
  })

  it('memoizes a NULL predicate too — loaded once per job, every op unfiltered', async () => {
    // the fragile path: a null (unavailable) result must be memoized, not re-fetched per op.
    const { deps, calls } = fakeDeps({ recognition: invoiceMatrix, resolve: hit, negativeStage: null })
    await handleCrmSyncJob(job([
      item('d1', 'credit', 'счет СЧ-0001'), item('d2', 'credit', 'счет СЧ-0002'), item('d3', 'credit', 'счет СЧ-0003')
    ]), deps)
    expect(calls.resolve).toHaveLength(3)
    expect(calls.negStage).toEqual(['M']) // loaded ONCE despite null, not per-op
    expect((calls.resolve as unknown[][]).every(c => c[3] === 'unfiltered')).toBe(true)
  })

  it('resolves unfiltered when the predicate is unavailable (null → no stage filtering)', async () => {
    const { deps, calls } = fakeDeps({ recognition: invoiceMatrix, resolve: hit, negativeStage: null })
    await handleCrmSyncJob(job([item('d1', 'credit', 'счет СЧ-0001')]), deps)
    expect((calls.resolve[0] as unknown[])[3]).toBe('unfiltered')
    expect(calls.negStage).toEqual(['M']) // attempted once, returned null
  })

  // Allocation DECISION slice (§2, #109). resolveAllocation over the resolved candidates;
  // amount targets (invoice/deal-payment) match by exact amount+currency, trigger targets
  // (deal/smart-process) fire unconditionally. LOG/COUNT only — nothing is written.
  const invAt = (id: string, amount: number): IntentResolution => ({
    kind: 'invoice-number', value: 'СЧ-0001', status: 'resolved',
    candidates: [{ kind: 'invoice', id, amount, currency: 'BYN' }]
  })
  // SP-provisioned invoice matrix: the durable allocation record is the dist-СП row (§9.3 #6 —
  // Postgres allocation_fact retired), so the amount-WRITE tests below provision both SPs and
  // assert the ledger write (`calls.ledger`) instead of the old Postgres `recordAllocation`.
  const invoiceMatrixSp: RecognitionSettings = { ...invoiceMatrix, configFields: { 'payment-sp': '1044', 'payment-sp-id': '44', 'distribution-sp': '1046', 'distribution-sp-id': '46' } }

  it('counts an exact amount match as allocatable (allocate to that target)', async () => {
    // op amount is 10 BYN (item helper); candidate amount 10 → exact.
    const { deps, calls } = fakeDeps({ recognition: invoiceMatrix, resolve: [invAt('7', 10)] })
    const r = await handleCrmSyncJob(job([item('d1', 'credit', 'счет СЧ-0001')]), deps)
    expect(r).toMatchObject({ resolved: 1, allocatable: 1, ambiguous: 0, manual: 0 })
    expect(calls.allocLog).toEqual([['d1', 'allocate:7:one', 0, 'M']])
  })

  it('flags ambiguous when >1 distinct target matches (allocate to smallest id)', async () => {
    const two: IntentResolution[] = [{
      kind: 'invoice-number', value: 'СЧ-0001', status: 'resolved',
      candidates: [{ kind: 'invoice', id: '9', amount: 10, currency: 'BYN' }, { kind: 'invoice', id: '5', amount: 10, currency: 'BYN' }]
    }]
    const { deps, calls } = fakeDeps({ recognition: invoiceMatrix, resolve: two })
    const r = await handleCrmSyncJob(job([item('d1', 'credit', 'счет СЧ-0001')]), deps)
    expect(r).toMatchObject({ allocatable: 1, ambiguous: 1, manual: 0 })
    expect(calls.allocLog).toEqual([['d1', 'allocate:5:amb', 0, 'M']]) // smallest id, flagged ambiguous
  })

  it('counts amount candidates with no exact match as manual (partial/group payment)', async () => {
    const { deps, calls } = fakeDeps({ recognition: invoiceMatrix, resolve: [invAt('7', 100)] }) // 100 ≠ op 10
    const r = await handleCrmSyncJob(job([item('d1', 'credit', 'счет СЧ-0001')]), deps)
    expect(r).toMatchObject({ allocatable: 0, ambiguous: 0, manual: 1 })
    expect(calls.allocLog).toEqual([['d1', 'manual', 0, 'M']])
  })

  it('a trigger target (deal) is allocatable unconditionally, bypassing amount match', async () => {
    const dealMatrix: RecognitionSettings = { alphabet: 'cyrillic', configFields: {}, matrices: [{ mask: 'Д-dd', kind: 'deal-id' }] }
    const trig: IntentResolution[] = [{ kind: 'deal-id', value: '55', status: 'resolved', candidates: [{ kind: 'deal', id: '3', amount: 0, currency: '' }] }]
    const { deps, calls } = fakeDeps({ recognition: dealMatrix, resolve: trig })
    const r = await handleCrmSyncJob(job([item('d1', 'credit', 'сделка Д-55')]), deps)
    expect(r).toMatchObject({ allocatable: 1, ambiguous: 0, manual: 0 })
    expect(calls.allocLog).toEqual([['d1', 'none', 1, 'M']]) // no amount target, 1 trigger fires
  })

  it('does not decide allocation when nothing resolved (no candidates)', async () => {
    const empty: IntentResolution[] = [{ kind: 'invoice-number', value: 'СЧ-0001', status: 'resolved', candidates: [] }]
    const { deps, calls } = fakeDeps({ recognition: invoiceMatrix, resolve: empty })
    const r = await handleCrmSyncJob(job([item('d1', 'credit', 'счет СЧ-0001')]), deps)
    expect(r).toMatchObject({ resolved: 0, allocatable: 0, manual: 0 })
    expect(calls.allocLog).toEqual([]) // no candidates → no allocation decision
  })

  it('mixed op: exact amount match AND a trigger → allocatable once (trigger not double-counted)', async () => {
    const mixed: IntentResolution[] = [{
      kind: 'invoice-number', value: 'СЧ-0001', status: 'resolved',
      candidates: [{ kind: 'invoice', id: '7', amount: 10, currency: 'BYN' }, { kind: 'deal', id: '3', amount: 0, currency: '' }]
    }]
    const { deps, calls } = fakeDeps({ recognition: invoiceMatrix, resolve: mixed })
    const r = await handleCrmSyncJob(job([item('d1', 'credit', 'счет СЧ-0001')]), deps)
    expect(r).toMatchObject({ allocatable: 1, ambiguous: 0, manual: 0 }) // NOT 2
    expect(calls.allocLog).toEqual([['d1', 'allocate:7:one', 1, 'M']]) // triggerTargets=1 logged alongside
  })

  it('mixed op: NO amount match but a trigger fires → allocatable, manual stays 0 (trigger overrides)', async () => {
    const mixed: IntentResolution[] = [{
      kind: 'invoice-number', value: 'СЧ-0001', status: 'resolved',
      candidates: [{ kind: 'invoice', id: '7', amount: 100, currency: 'BYN' }, { kind: 'deal', id: '3', amount: 0, currency: '' }]
    }]
    const { deps, calls } = fakeDeps({ recognition: invoiceMatrix, resolve: mixed })
    const r = await handleCrmSyncJob(job([item('d1', 'credit', 'счет СЧ-0001')]), deps)
    expect(r).toMatchObject({ allocatable: 1, manual: 0 }) // trigger wins over manual
    expect(calls.allocLog).toEqual([['d1', 'manual', 1, 'M']]) // amount decision is manual, +1 trigger
  })

  it('currency mismatch (right amount, wrong currency) → manual', async () => {
    const wrongCur: IntentResolution[] = [{
      kind: 'invoice-number', value: 'СЧ-0001', status: 'resolved',
      candidates: [{ kind: 'invoice', id: '7', amount: 10, currency: 'USD' }] // op is 10 BYN
    }]
    const { deps, calls } = fakeDeps({ recognition: invoiceMatrix, resolve: wrongCur })
    const r = await handleCrmSyncJob(job([item('d1', 'credit', 'счет СЧ-0001')]), deps)
    expect(r).toMatchObject({ allocatable: 0, manual: 1 })
    expect(calls.allocLog).toEqual([['d1', 'manual', 0, 'M']])
  })

  it('a deal-payment amount target routes through resolveAllocation (exact match)', async () => {
    const pay: IntentResolution[] = [{
      kind: 'payment-number', value: '1/2', status: 'resolved',
      candidates: [{ kind: 'deal-payment', id: '4', amount: 10, currency: 'BYN', dealId: '2', accountNumber: '1/2' }]
    }]
    const payMatrix: RecognitionSettings = { alphabet: 'cyrillic', configFields: {}, matrices: [{ mask: 'd/d', kind: 'payment-number' }] }
    const { deps, calls } = fakeDeps({ recognition: payMatrix, resolve: pay })
    const r = await handleCrmSyncJob(job([item('d1', 'credit', 'оплата 1/2')]), deps)
    expect(r).toMatchObject({ allocatable: 1, ambiguous: 0, manual: 0 })
    expect(calls.allocLog).toEqual([['d1', 'allocate:4:one', 0, 'M']])
  })

  it('invoice + deal-payment of the SAME deal collapse to one target (not ambiguous)', async () => {
    const same: IntentResolution[] = [{
      kind: 'invoice-number', value: 'СЧ-0001', status: 'resolved',
      candidates: [
        { kind: 'invoice', id: '7', amount: 10, currency: 'BYN', dealId: '2' },
        { kind: 'deal-payment', id: '4', amount: 10, currency: 'BYN', dealId: '2' }
      ]
    }]
    const { deps, calls } = fakeDeps({ recognition: invoiceMatrix, resolve: same })
    const r = await handleCrmSyncJob(job([item('d1', 'credit', 'счет СЧ-0001')]), deps)
    expect(r).toMatchObject({ allocatable: 1, ambiguous: 0 }) // invoice preferred, payment collapsed
    expect(calls.allocLog).toEqual([['d1', 'allocate:7:one', 0, 'M']])
  })

  it('accumulates allocation counters across a multi-op batch (allocate + manual + ambiguous)', async () => {
    const { deps, calls } = fakeDeps({ recognition: invoiceMatrix })
    // per-op resolutions keyed by the recognized value (each op has a distinct number).
    deps.resolveIntents = async (intents) => {
      const v = intents[0]?.value
      if (v === 'СЧ-0001') return [invAt('7', 10)] // exact → allocatable
      if (v === 'СЧ-0002') return [invAt('7', 100)] // no exact → manual
      return [{ // two distinct exact matches → ambiguous
        kind: 'invoice-number', value: v!, status: 'resolved',
        candidates: [{ kind: 'invoice', id: '9', amount: 10, currency: 'BYN' }, { kind: 'invoice', id: '5', amount: 10, currency: 'BYN' }]
      }]
    }
    const r = await handleCrmSyncJob(job([
      item('d1', 'credit', 'счет СЧ-0001'), item('d2', 'credit', 'счет СЧ-0002'), item('d3', 'credit', 'счет СЧ-0003')
    ]), deps)
    expect(r).toMatchObject({ resolved: 3, allocatable: 2, ambiguous: 1, manual: 1 })
    expect(calls.allocLog).toEqual([
      ['d1', 'allocate:7:one', 0, 'M'], ['d2', 'manual', 0, 'M'], ['d3', 'allocate:5:amb', 0, 'M']
    ])
  })

  it('propagates a resolveIntents error (fails the job before writeActivity)', async () => {
    const { deps, calls } = fakeDeps({ recognition: invoiceMatrix })
    deps.resolveIntents = async () => {
      throw new Error('QUERY_LIMIT_EXCEEDED')
    }
    await expect(handleCrmSyncJob(job([item('d1', 'credit', 'счет СЧ-0001')]), deps)).rejects.toThrow('QUERY_LIMIT_EXCEEDED')
    expect(calls.activity).toEqual([]) // never reached writeActivity for this op
  })

  // Allocation WRITE slice (#184, §9.3 #6): a decided `allocate` writes the durable dist-СП
  // distribution row (the allocation fact), and an ambiguous/manual outcome posts a notice to
  // the error chat. `allocated` counts a freshly-created row (writeLedger.created).
  it('writes the dist-СП row for a decided allocate and counts it', async () => {
    const { deps, calls } = fakeDeps({ recognition: invoiceMatrixSp, resolve: [invAt('7', 10)] })
    const r = await handleCrmSyncJob(job([item('d1', 'credit', 'счет СЧ-0001')]), deps)
    expect(r.allocated).toBe(1)
    expect(calls.ledger).toEqual([['d1', 'invoice', '7', 'CO', 'M', 1044, 1046]]) // durable fact = SP row
  })

  it('does not double-count when the row already existed (redelivery, idempotent by marker)', async () => {
    const { deps, calls } = fakeDeps({ recognition: invoiceMatrixSp, resolve: [invAt('7', 10)], ledgerCreated: false })
    const r = await handleCrmSyncJob(job([item('d1', 'credit', 'счет СЧ-0001')]), deps)
    expect(r.allocated).toBe(0) // row already present → not re-counted
    expect(calls.ledger).toHaveLength(1) // but the (idempotent) write was still invoked
  })

  it('writes the smallest-id target AND posts a heads-up on an ambiguous allocation', async () => {
    const two: IntentResolution[] = [{
      kind: 'invoice-number', value: 'СЧ-0001', status: 'resolved',
      candidates: [{ kind: 'invoice', id: '9', amount: 10, currency: 'BYN' }, { kind: 'invoice', id: '5', amount: 10, currency: 'BYN' }]
    }]
    const { deps, calls } = fakeDeps({ recognition: invoiceMatrixSp, resolve: two, errorChat: { dialogId: 'errchat' } })
    const r = await handleCrmSyncJob(job([item('d1', 'credit', 'счет СЧ-0001')]), deps)
    expect(r).toMatchObject({ ambiguous: 1, allocated: 1 })
    expect(calls.ledger).toEqual([['d1', 'invoice', '5', 'CO', 'M', 1044, 1046]]) // smallest id written
    expect(calls.errChat).toEqual([['d1', 'allocate', 'errchat', 'M']]) // ambiguous decision is action=allocate
  })

  it('posts a manual allocation notice to the error chat and writes no row', async () => {
    const { deps, calls } = fakeDeps({ recognition: invoiceMatrixSp, resolve: [invAt('7', 100)], errorChat: { dialogId: 'errchat' } })
    const r = await handleCrmSyncJob(job([item('d1', 'credit', 'счет СЧ-0001')]), deps)
    expect(r).toMatchObject({ manual: 1, allocated: 0 })
    expect(calls.ledger).toEqual([]) // no allocate → no row
    expect(calls.errChat).toEqual([['d1', 'manual', 'errchat', 'M']])
  })

  it('does not post an error notice when no error chat is configured (default off)', async () => {
    const { deps, calls } = fakeDeps({ recognition: invoiceMatrix, resolve: [invAt('7', 100)] }) // manual outcome
    await handleCrmSyncJob(job([item('d1', 'credit', 'счет СЧ-0001')]), deps)
    expect(calls.errChat).toEqual([]) // errorChat.dialogId '' → off
  })

  it('does NOT re-post the error notice on a job redelivery (notice sits after the dedup marker)', async () => {
    // The error notice is emitted AFTER writeActivity stamps the marker (im.message.add has no
    // dedup). A redelivered job (same op, marker already in B24) is skipped at the top gate before
    // reaching the notice — so a job-level retry (more frequent with SDK in-client retry off, #123)
    // can't double-post. Run the SAME job twice through the SAME deps (shared marker store).
    const { deps, calls } = fakeDeps({ recognition: invoiceMatrix, resolve: [invAt('7', 100)], errorChat: { dialogId: 'errchat' } })
    const j = job([item('d1', 'credit', 'счет СЧ-0001')])
    await handleCrmSyncJob(j, deps) // first run: manual outcome → one notice + marker written
    expect(calls.errChat).toEqual([['d1', 'manual', 'errchat', 'M']])
    const r2 = await handleCrmSyncJob(j, deps) // redelivery: getActivityId finds the marker → op skipped
    expect(r2).toMatchObject({ skipped: 1 })
    expect(calls.errChat).toEqual([['d1', 'manual', 'errchat', 'M']]) // STILL one — not re-posted
  })

  it('writes a clean single-target allocate WITHOUT an error notice', async () => {
    const { deps, calls } = fakeDeps({ recognition: invoiceMatrixSp, resolve: [invAt('7', 10)], errorChat: { dialogId: 'errchat' } })
    await handleCrmSyncJob(job([item('d1', 'credit', 'счет СЧ-0001')]), deps)
    expect(calls.ledger).toEqual([['d1', 'invoice', '7', 'CO', 'M', 1044, 1046]])
    expect(calls.errChat).toEqual([]) // clean allocate → no heads-up
  })

  it('a trigger-only allocatable op records no fact and posts no notice (v1: amount-target facts only)', async () => {
    const dealMatrix: RecognitionSettings = { alphabet: 'cyrillic', configFields: {}, matrices: [{ mask: 'Д-dd', kind: 'deal-id' }] }
    const trig: IntentResolution[] = [{ kind: 'deal-id', value: '55', status: 'resolved', candidates: [{ kind: 'deal', id: '3', amount: 0, currency: '' }] }]
    const { deps, calls } = fakeDeps({ recognition: dealMatrix, resolve: trig, errorChat: { dialogId: 'errchat' } })
    const r = await handleCrmSyncJob(job([item('d1', 'credit', 'сделка Д-55')]), deps)
    expect(r).toMatchObject({ allocatable: 1, allocated: 0 })
    expect(calls.errChat).toEqual([]) // allocatable (not ambiguous/manual) → no notice
  })

  it('accumulates `allocated` across a batch, counting only freshly-created rows (idempotent)', async () => {
    const { deps, calls } = fakeDeps({ recognition: invoiceMatrixSp })
    deps.resolveIntents = async () => [invAt('7', 10)] // every op → exact allocate
    let n = 0
    // first op writes a fresh row (created:true), second finds it already present (false).
    deps.writeLedger = async (it, target, companyId, memberId, etids) => {
      calls.ledger.push([it.docId, target.kind, target.id, companyId, memberId, etids.paymentSp.entityTypeId, etids.distributionSp.entityTypeId])
      return n++ === 0
    }
    const r = await handleCrmSyncJob(job([item('d1', 'credit', 'счет СЧ-0001'), item('d2', 'credit', 'счет СЧ-0002')]), deps)
    expect(r.allocated).toBe(1) // only the fresh row counted
    expect(calls.ledger).toHaveLength(2) // both attempted
  })

  // Mutation slice (§2, #109): the `autoDistribute` gate marks a deal-payment target paid.
  const payMatrix: RecognitionSettings = {
    alphabet: 'cyrillic', configFields: {}, matrices: [{ mask: 'ОП-dddd', kind: 'payment-number' }]
  }
  // deal-payment candidate matching the op amount (10 BYN) → exact allocate.
  const payAt = (id: string): IntentResolution => ({
    kind: 'payment-number', value: 'ОП-0001', status: 'resolved',
    candidates: [{ kind: 'deal-payment', id, amount: 10, currency: 'BYN' }]
  })
  // SP-provisioned payment matrix: the durable allocation record is the dist-СП row (§9.3 #6).
  const payMatrixSp: RecognitionSettings = { ...payMatrix, configFields: { 'payment-sp': '1044', 'payment-sp-id': '44', 'distribution-sp': '1046', 'distribution-sp-id': '46' } }

  it('autoDistribute OFF (default): writes the dist-СП row but performs NO portal mutation', async () => {
    const { deps, calls } = fakeDeps({ recognition: payMatrixSp, resolve: [payAt('42')] })
    const r = await handleCrmSyncJob(job([item('d1', 'credit', 'оплата ОП-0001')]), deps)
    expect(r.allocated).toBe(1)
    expect(r.distributed).toBe(0)
    expect(calls.ledger).toEqual([['d1', 'deal-payment', '42', 'CO', 'M', 1044, 1046]]) // durable fact = SP row
    expect(calls.allocApply).toEqual([]) // no mutation
    expect(calls.allocApplied).toEqual([]) // amount pre-check only runs when gate is on
  })

  it('autoDistribute ON: pays the deal-payment then writes the row (distributed counted)', async () => {
    const { deps, calls } = fakeDeps({ recognition: payMatrixSp, resolve: [payAt('42')], autoDistribute: true })
    const r = await handleCrmSyncJob(job([item('d1', 'credit', 'оплата ОП-0001')]), deps)
    expect(r.allocated).toBe(1)
    expect(r.distributed).toBe(1)
    expect(calls.allocApplied).toEqual([['d1', 'deal-payment', '42', 'M', undefined]]) // B24-state pre-check (Фаза A)
    expect(calls.allocApply).toEqual([['d1', 'deal-payment', '42', 'M', undefined]]) // portal mutation applied
    expect(calls.ledger).toEqual([['d1', 'deal-payment', '42', 'CO', 'M', 1044, 1046]]) // row written AFTER
  })

  it('autoDistribute ON but target already applied in B24: skips re-pay, still writes the row (Фаза A reconcile)', async () => {
    // Crash-window reconcile: a prior run paid but may have crashed before the row. isTargetApplied
    // reads paid=Y → skip the pay, but STILL write the durable row (accounting/reversal) — a fresh
    // row here bumps `allocated` (not `distributed`, since nothing was applied THIS run).
    const { deps, calls } = fakeDeps({ recognition: payMatrixSp, resolve: [payAt('42')], autoDistribute: true, alreadyApplied: true })
    const r = await handleCrmSyncJob(job([item('d1', 'credit', 'оплата ОП-0001')]), deps)
    expect(r.distributed).toBe(0) // nothing paid this run
    expect(r.allocated).toBe(1) // row written (durable audit/reversal record)
    expect(calls.allocApplied).toEqual([['d1', 'deal-payment', '42', 'M', undefined]]) // B24 state checked
    expect(calls.allocApply).toEqual([]) // never re-paid
    expect(calls.ledger).toEqual([['d1', 'deal-payment', '42', 'CO', 'M', 1044, 1046]]) // row written
  })

  it('autoDistribute ON, already applied AND row already exists: fully idempotent (no counters bump)', async () => {
    // Normal redelivery where the row was already written: writeLedger returns created:false →
    // nothing double-counts, no re-pay. (The activity marker usually `continue`s this earlier; this
    // pins the allocation-block idempotency directly.)
    const { deps, calls } = fakeDeps({ recognition: payMatrixSp, resolve: [payAt('42')], autoDistribute: true, alreadyApplied: true, ledgerCreated: false })
    const r = await handleCrmSyncJob(job([item('d1', 'credit', 'оплата ОП-0001')]), deps)
    expect(r.allocated).toBe(0)
    expect(r.distributed).toBe(0)
    expect(calls.allocApply).toEqual([]) // never re-paid
    expect(calls.ledger).toHaveLength(1) // idempotent write still invoked, returned created:false
  })

  it('autoDistribute ON, unsupported target (applied=false): writes the row, distributed not bumped', async () => {
    // Real worker returns applied=false for a non-deal-payment target (e.g. invoice stage
    // w/o config); the durable row is still written so it is not re-attempted.
    const { deps, calls } = fakeDeps({ recognition: invoiceMatrixSp, resolve: [invAt('7', 10)], autoDistribute: true, applied: false })
    const r = await handleCrmSyncJob(job([item('d1', 'credit', 'счет СЧ-0001')]), deps)
    expect(r.allocated).toBe(1)
    expect(r.distributed).toBe(0)
    expect(calls.allocApply).toEqual([['d1', 'invoice', '7', 'M', undefined]]) // attempted
    expect(calls.ledger).toEqual([['d1', 'invoice', '7', 'CO', 'M', 1044, 1046]]) // row still written
  })

  it('autoDistribute ON, portal mutation throws: no row written (clean retry)', async () => {
    const { deps, calls } = fakeDeps({ recognition: payMatrixSp, resolve: [payAt('42')], autoDistribute: true })
    deps.applyAllocation = async () => {
      throw new Error('QUERY_LIMIT_EXCEEDED')
    }
    await expect(handleCrmSyncJob(job([item('d1', 'credit', 'оплата ОП-0001')]), deps)).rejects.toThrow('QUERY_LIMIT_EXCEEDED')
    expect(calls.ledger).toEqual([]) // mutation ran BEFORE the row → nothing persisted
  })

  it('autoDistribute ON, mutation applied but row write lost the race (created=false): counters stay 0', async () => {
    // Narrow TOCTOU: isTargetApplied saw not-applied, applyAllocation paid, but writeLedger reported
    // the row already existed (a concurrent job won). Neither counter bumps even though a portal
    // write happened — pins the `if (writeLedger.created) { …; if (applied) }` nesting.
    const { deps, calls } = fakeDeps({ recognition: payMatrixSp, resolve: [payAt('42')], autoDistribute: true, ledgerCreated: false })
    const r = await handleCrmSyncJob(job([item('d1', 'credit', 'оплата ОП-0001')]), deps)
    expect(r.allocated).toBe(0)
    expect(r.distributed).toBe(0)
    expect(calls.allocApply).toEqual([['d1', 'deal-payment', '42', 'M', undefined]]) // mutation still attempted
    expect(calls.ledger).toHaveLength(1) // write attempted, returned created:false
  })

  it('autoDistribute ON, mixed batch: distributed is a strict subset of allocated', async () => {
    // d1 → deal-payment (applied true → distributed), d2 → invoice (unsupported → applied false).
    const bothMatrices: RecognitionSettings = {
      alphabet: 'cyrillic', configFields: { 'payment-sp': '1044', 'payment-sp-id': '44', 'distribution-sp': '1046', 'distribution-sp-id': '46' }, matrices: [{ mask: 'ОП-dddd', kind: 'payment-number' }, { mask: 'СЧ-dddd', kind: 'invoice-number' }]
    }
    const { deps, calls } = fakeDeps({ recognition: bothMatrices, autoDistribute: true })
    // applyAllocation mirrors the real worker: deal-payment pays; invoice w/o a configured
    // stage is unsupported (opts.invoicePaidStageId is undefined here → no invoice mutation).
    deps.applyAllocation = async (it, target, memberId, applyOpts) => {
      calls.allocApply.push([it.docId, target.kind, target.id, memberId, applyOpts?.invoicePaidStageId])
      return target.kind === 'deal-payment'
    }
    deps.resolveIntents = async intents => (intents[0]?.kind === 'payment-number' ? [payAt('42')] : [invAt('7', 10)])
    const r = await handleCrmSyncJob(job([item('d1', 'credit', 'оплата ОП-0001'), item('d2', 'credit', 'счет СЧ-0001')]), deps)
    expect(r.allocated).toBe(2) // both facts recorded
    expect(r.distributed).toBe(1) // only the deal-payment actually paid (subset of allocated)
    expect(calls.allocApply).toEqual([['d1', 'deal-payment', '42', 'M', undefined], ['d2', 'invoice', '7', 'M', undefined]])
  })

  it('autoDistribute ON + configured invoice stage: the stage reaches applyAllocation opts and the invoice is distributed', async () => {
    // The invoice-stage mutation is armed by settings.allocation.invoicePaidStageId — assert it
    // threads through to applyAllocation, and that a supported invoice write bumps `distributed`.
    const { deps, calls } = fakeDeps({
      recognition: invoiceMatrixSp, resolve: [invAt('7', 10)], autoDistribute: true,
      allocation: { invoicePaidStageId: 'DT31_11:P' }
    })
    // Mirror the real worker: with a configured stage, the invoice mutation IS applied.
    deps.applyAllocation = async (it, target, memberId, applyOpts) => {
      calls.allocApply.push([it.docId, target.kind, target.id, memberId, applyOpts?.invoicePaidStageId])
      return target.kind === 'invoice' && !!applyOpts?.invoicePaidStageId
    }
    const r = await handleCrmSyncJob(job([item('d1', 'credit', 'счет СЧ-0001')]), deps)
    expect(r.allocated).toBe(1)
    expect(r.distributed).toBe(1) // configured stage → invoice write applied
    expect(calls.allocApply).toEqual([['d1', 'invoice', '7', 'M', 'DT31_11:P']]) // stage threaded through
  })

  // Trigger slice (#79): a deal trigger target fires the portal automation trigger.
  // SP provisioned (payment-sp/distribution-sp) → trigger dedup/record run on the SP-ledger
  // marker (§9.3 #6): `hasTriggerFact` pre-check + `writeTriggerFact` record (Postgres retired).
  const dealMatrix: RecognitionSettings = {
    alphabet: 'cyrillic', configFields: { 'payment-sp': '1044', 'payment-sp-id': '44', 'distribution-sp': '1046', 'distribution-sp-id': '46' }, matrices: [{ mask: 'Д-dd', kind: 'deal-id' }]
  }
  const dealAt = (id: string): IntentResolution => ({
    kind: 'deal-id', value: 'Д-55', status: 'resolved',
    candidates: [{ kind: 'deal', id, amount: 0, currency: 'BYN' }]
  })

  it('autoDistribute ON + triggerCode: fires the deal trigger, records the SP marker, distributed counted (#79/§9.3 #6)', async () => {
    const { deps, calls } = fakeDeps({ recognition: dealMatrix, resolve: [dealAt('77')], autoDistribute: true, allocation: { triggerCode: 'cbatest_pay' } })
    const r = await handleCrmSyncJob(job([item('d1', 'credit', 'оплата Д-55')]), deps)
    expect(r.allocated).toBe(1)
    expect(r.distributed).toBe(1)
    expect(calls.trigHas).toEqual([['d1', 'deal', '77', 'M', 1044, 1046]]) // SP-marker pre-check (not Postgres)
    expect(calls.trigApply).toEqual([['d1', 'deal', '77', 'M', 'cbatest_pay', undefined]]) // fired with the CODE
    expect(calls.trigRec).toEqual([['d1', 'deal', '77', 'CO', 'M', 1044, 1046]]) // SP marker row recorded AFTER
  })

  it('autoDistribute ON + triggerCode: a SMART-PROCESS target reaches applyTrigger WITH its entityTypeId (#79 wire)', async () => {
    // Pins the handler→applyTrigger join for smart-process: the full candidate (incl.
    // entityTypeId, needed as OWNER_TYPE_ID) must reach applyTrigger, not a stripped {kind,id}.
    const smartMatrix: RecognitionSettings = {
      alphabet: 'cyrillic', configFields: { 'smart-entity': '1032', 'payment-sp': '1044', 'payment-sp-id': '44', 'distribution-sp': '1046', 'distribution-sp-id': '46' }, matrices: [{ mask: 'СП-dd', kind: 'smart-id' }]
    }
    const smartAt: IntentResolution = {
      kind: 'smart-id', value: 'СП-90', status: 'resolved',
      candidates: [{ kind: 'smart-process', id: '9', amount: 0, currency: 'BYN', entityTypeId: 1032 }]
    }
    const { deps, calls } = fakeDeps({ recognition: smartMatrix, resolve: [smartAt], autoDistribute: true, allocation: { triggerCode: 'cbatest_pay' } })
    const r = await handleCrmSyncJob(job([item('d1', 'credit', 'оплата СП-90')]), deps)
    expect(r.distributed).toBe(1)
    // entityTypeId 1032 is the 6th element — proves the full candidate survived to applyTrigger.
    expect(calls.trigApply).toEqual([['d1', 'smart-process', '9', 'M', 'cbatest_pay', 1032]])
    expect(calls.trigRec).toEqual([['d1', 'smart-process', '9', 'CO', 'M', 1044, 1046]]) // SP marker row recorded
  })

  it('autoDistribute ON but NO triggerCode configured: does NOT fire the trigger (#79)', async () => {
    const { deps, calls } = fakeDeps({ recognition: dealMatrix, resolve: [dealAt('77')], autoDistribute: true })
    await handleCrmSyncJob(job([item('d1', 'credit', 'оплата Д-55')]), deps)
    expect(calls.trigApply).toEqual([])
  })

  it('autoDistribute OFF + triggerCode set: does NOT fire the trigger (opt-in gate) (#79)', async () => {
    const { deps, calls } = fakeDeps({ recognition: dealMatrix, resolve: [dealAt('77')], allocation: { triggerCode: 'cbatest_pay' } })
    await handleCrmSyncJob(job([item('d1', 'credit', 'оплата Д-55')]), deps)
    expect(calls.trigApply).toEqual([])
  })

  it('autoDistribute ON + triggerCode, SP marker already exists: skips re-fire AND re-record (idempotent) (#79/§9.3 #6)', async () => {
    const { deps, calls } = fakeDeps({ recognition: dealMatrix, resolve: [dealAt('77')], autoDistribute: true, allocation: { triggerCode: 'cbatest_pay' }, triggerFactExists: true })
    const r = await handleCrmSyncJob(job([item('d1', 'credit', 'оплата Д-55')]), deps)
    expect(r.distributed).toBe(0)
    expect(calls.trigHas).toEqual([['d1', 'deal', '77', 'M', 1044, 1046]]) // pre-check saw the marker
    expect(calls.trigApply).toEqual([]) // never re-fired
    expect(calls.trigRec).toEqual([]) // never re-recorded
  })

  it('autoDistribute ON + triggerCode, two intents → SAME deal: fires ONCE (distinct dedup) (#79)', async () => {
    const twoToSameDeal: IntentResolution[] = [
      { kind: 'deal-id', value: 'Д-55', status: 'resolved', candidates: [{ kind: 'deal', id: '77', amount: 0, currency: 'BYN' }] },
      { kind: 'deal-id', value: 'Д-55', status: 'resolved', candidates: [{ kind: 'deal', id: '77', amount: 0, currency: 'BYN' }] }
    ]
    const { deps, calls } = fakeDeps({ recognition: dealMatrix, resolve: twoToSameDeal, autoDistribute: true, allocation: { triggerCode: 'cbatest_pay' } })
    const r = await handleCrmSyncJob(job([item('d1', 'credit', 'оплата Д-55')]), deps)
    expect(r.distributed).toBe(1)
    expect(calls.trigApply).toEqual([['d1', 'deal', '77', 'M', 'cbatest_pay', undefined]]) // deduped → one fire
  })

  it('autoDistribute ON + triggerCode, applyTrigger "retry": NO fact, job succeeds, DURABLE RETRY enqueued (#79)', async () => {
    // The un-fired path is now 'retry' (a transient / not-yet-registered miss). The handler writes no
    // fact and the job still completes (a non-fire never fails the batch), but it ALSO hands the miss to
    // the durable-retry queue so the «деньги пришли» signal self-heals with backoff instead of being lost.
    const { deps, calls } = fakeDeps({ recognition: dealMatrix, resolve: [dealAt('77')], autoDistribute: true, allocation: { triggerCode: 'cbatest_pay' }, triggerFired: false })
    const r = await handleCrmSyncJob(job([item('d1', 'credit', 'оплата Д-55')]), deps)
    expect(r.allocated).toBe(0) // no fire → no fact
    expect(r.distributed).toBe(0)
    expect(r.created).toBe(1) // job still succeeds — an un-fired trigger does not fail the batch
    expect(calls.trigApply).toEqual([['d1', 'deal', '77', 'M', 'cbatest_pay', undefined]]) // attempted once
    expect(calls.trigRec).toEqual([]) // no SP marker persisted (nothing fired yet)
    expect(calls.trigEnqueue).toEqual([['d1', 'deal', '77', 'M', 'cbatest_pay', undefined]]) // durable retry enqueued
  })

  it('C2: writeActivity fails → trigger NOT fired; the retry fires it exactly once (no double-fire)', async () => {
    // The fire is deferred past the dedup-marker write. Without SPs provisioned there is no
    // durable trigger fact, so firing BEFORE writeActivity meant: transient configurable.add
    // failure → BullMQ retry → second fire of the client's «деньги пришли» automation.
    const noSpMatrix: RecognitionSettings = { alphabet: 'cyrillic', configFields: {}, matrices: [{ mask: 'Д-dd', kind: 'deal-id' }] }
    const { deps, calls } = fakeDeps({
      recognition: noSpMatrix, resolve: [dealAt('77')], autoDistribute: true,
      allocation: { triggerCode: 'cbatest_pay' }, writeActivityFailFirst: true
    })
    const j = job([item('d1', 'credit', 'оплата Д-55')])
    await expect(handleCrmSyncJob(j, deps)).rejects.toThrow('transient') // first delivery fails at writeActivity
    expect(calls.trigApply).toEqual([]) // trigger NOT fired before the marker
    const r = await handleCrmSyncJob(j, deps) // BullMQ redelivery — writeActivity now succeeds
    expect(r.created).toBe(1)
    expect(calls.trigApply).toHaveLength(1) // fired exactly once, on the delivery that landed the marker
  })

  it('операция без движения денег НЕ становится делом и считается отдельно (#735)', async () => {
    // ⚠ Тест ПЕРЕПИСАН: прежде он закреплял обратное — «дело всё равно пишется, человек увидит
    // артефакт». Замер боевой валютной выписки Альфы это опроверг: таких строк там 22 из 23 за
    // месяц по одному счёту («Переоценка входящего остатка»), то есть «увидит» означало 22 дела
    // «Приход 0,00 USD», которые бухгалтеру нужно закрыть руками.
    const { deps, calls } = fakeDeps({ recognition: dealMatrix, resolve: [dealAt('77')], autoDistribute: true, allocation: { triggerCode: 'cbatest_pay' } })
    const zero = { ...item('d1', 'credit', 'оплата Д-55'), amount: 0 }
    const r = await handleCrmSyncJob(job([zero]), deps)
    expect(r.created).toBe(0)
    expect(calls.crm).toEqual([]) // ни одного REST: гейт стоит до похода в портал
    expect(calls.resolve).toEqual([])
    expect(calls.trigApply).toEqual([])
    expect(r.nonPayment).toBe(1)
    expect(r.unreadableAmount).toBe(0) // штатная запись банка, а не наш дефект разбора
  })

  it('отрицательная сумма считается ОТДЕЛЬНО от нулевой — это наш дефект разбора (#735)', async () => {
    // Направление у нас отдельным полем, поэтому минус в сумме не «расход», а признак того, что мы
    // неверно прочли файл или ответ банка. Слить его с «без движения денег» значило бы записать
    // собственную ошибку в штатные записи банка и никогда её не увидеть.
    const { deps } = fakeDeps({})
    const negative = { ...item('d1', 'credit', 'оплата'), amount: -5 }
    const r = await handleCrmSyncJob(job([negative]), deps)
    expect(r.created).toBe(0)
    expect(r.unreadableAmount).toBe(1)
    expect(r.nonPayment).toBe(0)
  })

  it('копейки ниже цента отбрасываются как нулевые, а не пишутся делом «0,00» (#735)', async () => {
    // Округление ДО сравнения с нулём: 0,004 проходит «> 0» и даёт дело «Приход 0,00».
    const { deps } = fakeDeps({})
    const dust = { ...item('d1', 'credit', 'оплата'), amount: 0.004 }
    const r = await handleCrmSyncJob(job([dust]), deps)
    expect(r.created).toBe(0)
    expect(r.nonPayment).toBe(1)
  })

  it('autoDistribute ON + triggerCode, applyTrigger "skip" (demo/malformed): NO fact, NO retry enqueued (#79)', async () => {
    // 'skip' means a durable retry cannot help (demo account or a malformed CODE) — the handler must
    // NOT enqueue a retry (which would burn attempts pointlessly).
    const { deps, calls } = fakeDeps({ recognition: dealMatrix, resolve: [dealAt('77')], autoDistribute: true, allocation: { triggerCode: 'cbatest_pay' }, triggerOutcome: 'skip' })
    const r = await handleCrmSyncJob(job([item('d1', 'credit', 'оплата Д-55')]), deps)
    expect(r.allocated).toBe(0)
    expect(r.distributed).toBe(0)
    expect(calls.trigApply).toHaveLength(1) // attempted once
    expect(calls.trigRec).toEqual([]) // no fact
    expect(calls.trigEnqueue).toEqual([]) // 'skip' → NOT re-queued
  })

  it('autoDistribute ON + triggerCode, fired but SP marker row lost the race (created=false): counters stay 0 (#79/§9.3 #6)', async () => {
    // TOCTOU on the trigger path: hasTriggerFact saw no marker, the trigger FIRED, but the idempotent
    // row write reported the marker already existed (a concurrent job won). Neither counter bumps.
    const { deps, calls } = fakeDeps({ recognition: dealMatrix, resolve: [dealAt('77')], autoDistribute: true, allocation: { triggerCode: 'cbatest_pay' }, triggerRowCreated: false })
    const r = await handleCrmSyncJob(job([item('d1', 'credit', 'оплата Д-55')]), deps)
    expect(r.allocated).toBe(0)
    expect(r.distributed).toBe(0)
    expect(calls.trigApply).toEqual([['d1', 'deal', '77', 'M', 'cbatest_pay', undefined]]) // fired
    expect(calls.trigRec).toHaveLength(1) // record attempted, returned false
  })

  it('autoDistribute ON + triggerCode but SP NOT provisioned: fires (single-shot) with NO SP dedup/record (§9.3 #6)', async () => {
    // Without both SP etids the trigger still fires (best-effort), but there is no durable SP marker
    // to check or write — the SP deps are NOT called; cross-run dedup falls to the activity marker.
    const noSpDeal: RecognitionSettings = { alphabet: 'cyrillic', configFields: {}, matrices: [{ mask: 'Д-dd', kind: 'deal-id' }] }
    const { deps, calls } = fakeDeps({ recognition: noSpDeal, resolve: [dealAt('77')], autoDistribute: true, allocation: { triggerCode: 'cbatest_pay' } })
    const r = await handleCrmSyncJob(job([item('d1', 'credit', 'оплата Д-55')]), deps)
    expect(r.distributed).toBe(1) // fired + counted (fallback recorded=true)
    expect(calls.trigApply).toEqual([['d1', 'deal', '77', 'M', 'cbatest_pay', undefined]])
    expect(calls.trigHas).toEqual([]) // SP dedup skipped (not provisioned)
    expect(calls.trigRec).toEqual([]) // SP record skipped (not provisioned)
  })

  it('autoDistribute ON + triggerCode, two DISTINCT deals: fires the trigger for EACH (#79)', async () => {
    const twoDeals: IntentResolution[] = [
      { kind: 'deal-id', value: 'Д-55', status: 'resolved', candidates: [{ kind: 'deal', id: '77', amount: 0, currency: 'BYN' }] },
      { kind: 'deal-id', value: 'Д-56', status: 'resolved', candidates: [{ kind: 'deal', id: '88', amount: 0, currency: 'BYN' }] }
    ]
    const { deps, calls } = fakeDeps({ recognition: dealMatrix, resolve: twoDeals, autoDistribute: true, allocation: { triggerCode: 'cbatest_pay' } })
    const r = await handleCrmSyncJob(job([item('d1', 'credit', 'оплата Д-55 Д-56')]), deps)
    expect(r.distributed).toBe(2) // distinct kind:id → the loop iterates and fires each
    expect(calls.trigApply).toEqual([['d1', 'deal', '77', 'M', 'cbatest_pay', undefined], ['d1', 'deal', '88', 'M', 'cbatest_pay', undefined]])
    expect(calls.trigRec).toEqual([['d1', 'deal', '77', 'CO', 'M', 1044, 1046], ['d1', 'deal', '88', 'CO', 'M', 1044, 1046]])
  })

  it('autoDistribute ON + triggerCode, ONE op resolves to BOTH an amount invoice AND a deal trigger: both fire, both counted (#79)', async () => {
    // The amount `allocate` block and the trigger block are independent: an op can carry an
    // amount target (invoice, exact-match → applyAllocation) AND a trigger target (deal →
    // applyTrigger). The invoice writes the dist-СП distribution row (amount path); the deal
    // writes the dist-СП marker row (trigger path). Both are SP-ledger rows now (§9.3 #6). Both bump.
    const mixMatrix: RecognitionSettings = {
      alphabet: 'cyrillic', configFields: { 'payment-sp': '1044', 'payment-sp-id': '44', 'distribution-sp': '1046', 'distribution-sp-id': '46' },
      matrices: [{ mask: 'СЧ-dddd', kind: 'invoice-number' }, { mask: 'Д-dd', kind: 'deal-id' }]
    }
    const { deps, calls } = fakeDeps({
      recognition: mixMatrix, autoDistribute: true, allocation: { triggerCode: 'cbatest_pay', invoicePaidStageId: 'DT31_11:P' }
    })
    deps.resolveIntents = async () => [invAt('7', 10), dealAt('77')]
    deps.applyAllocation = async (it, target, memberId, applyOpts) => {
      calls.allocApply.push([it.docId, target.kind, target.id, memberId, applyOpts?.invoicePaidStageId])
      return target.kind === 'invoice' && !!applyOpts?.invoicePaidStageId
    }
    const r = await handleCrmSyncJob(job([item('d1', 'credit', 'счет СЧ-0007 оплата Д-55')]), deps)
    expect(r.allocated).toBe(2) // invoice fact + deal-trigger fact
    expect(r.distributed).toBe(2) // invoice mutation applied + deal trigger fired
    expect(calls.allocApply).toEqual([['d1', 'invoice', '7', 'M', 'DT31_11:P']]) // amount path
    expect(calls.trigApply).toEqual([['d1', 'deal', '77', 'M', 'cbatest_pay', undefined]]) // trigger path
    expect(calls.ledger).toEqual([['d1', 'invoice', '7', 'CO', 'M', 1044, 1046]]) // amount row (SP-ledger)
    expect(calls.trigRec).toEqual([['d1', 'deal', '77', 'CO', 'M', 1044, 1046]]) // trigger marker (SP-ledger)
  })

  it('autoDistribute ON + ambiguous deal-payment: pays the smallest-id target AND posts the heads-up', async () => {
    const two: IntentResolution[] = [{
      kind: 'payment-number', value: 'ОП-0001', status: 'resolved',
      candidates: [{ kind: 'deal-payment', id: '9', amount: 10, currency: 'BYN' }, { kind: 'deal-payment', id: '5', amount: 10, currency: 'BYN' }]
    }]
    const { deps, calls } = fakeDeps({ recognition: payMatrixSp, resolve: two, autoDistribute: true, errorChat: { dialogId: 'errchat' } })
    const r = await handleCrmSyncJob(job([item('d1', 'credit', 'оплата ОП-0001')]), deps)
    expect(r).toMatchObject({ ambiguous: 1, allocated: 1, distributed: 1 })
    expect(calls.allocApply).toEqual([['d1', 'deal-payment', '5', 'M', undefined]]) // smallest id paid
    expect(calls.errChat).toEqual([['d1', 'allocate', 'errchat', 'M']]) // ambiguous still notifies
  })
})

describe('handleCrmSyncJob — SP-ledger write at allocate (§9.1)', () => {
  const job = (items: StatementItem[]): CrmSyncJob => ({ memberId: 'M', providerId: 'alfa-by', source: 'fetch', batchId: 'b', items })
  const invMatrix: RecognitionSettings = { alphabet: 'cyrillic', configFields: {}, matrices: [{ mask: 'СЧ-dddd', kind: 'invoice-number' }] }
  // recognition WITH both SP ids provisioned in configFields → carrier = smart-process.
  const provisioned: RecognitionSettings = { ...invMatrix, configFields: { 'payment-sp': '1044', 'payment-sp-id': '44', 'distribution-sp': '1046', 'distribution-sp-id': '46' } }
  const invAt = (id: string, amount: number): IntentResolution => ({
    kind: 'invoice-number', value: 'СЧ-0007', status: 'resolved', candidates: [{ kind: 'invoice', id, amount, currency: 'BYN' }]
  })

  it('autoDistribute ON + SP provisioned + exact match → writes the ledger (ledgerWritten bumps)', async () => {
    const { deps, calls } = fakeDeps({ recognition: provisioned, resolve: [invAt('7', 10)], autoDistribute: true, allocation: { invoicePaidStageId: 'DT31_11:P' } })
    const r = await handleCrmSyncJob(job([item('d1', 'credit', 'счёт СЧ-0007')]), deps)
    expect(r.ledgerWritten).toBe(1)
    expect(calls.ledger).toEqual([['d1', 'invoice', '7', 'CO', 'M', 1044, 1046]]) // company + both etids threaded
    expect(calls.allocApply).toHaveLength(1) // ledger write must NOT suppress the gated portal mutation
  })

  it('autoDistribute OFF but SP provisioned → ledger IS written (dedup fact), portal mutation is NOT applied (§9.3 #6)', async () => {
    const { deps, calls } = fakeDeps({ recognition: provisioned, resolve: [invAt('7', 10)], autoDistribute: false })
    const r = await handleCrmSyncJob(job([item('d1', 'credit', 'счёт СЧ-0007')]), deps)
    // The distribution-fact record (ledger row) is decoupled from the autoDistribute gate: it is
    // written whenever the SP-ledger is provisioned. Only the portal mutation stays gated OFF.
    expect(r.ledgerWritten).toBe(1)
    expect(calls.ledger).toEqual([['d1', 'invoice', '7', 'CO', 'M', 1044, 1046]])
    expect(calls.allocApply).toEqual([]) // applyAllocation (payment.pay / invoice stage) NOT called
  })

  it('SP NOT provisioned (no configFields) → no ledger write even with autoDistribute ON; mutation still counts distributed, allocated stays 0 (§9.3 #6 no-SP path)', async () => {
    const { deps, calls } = fakeDeps({ recognition: invMatrix, resolve: [invAt('7', 10)], autoDistribute: true })
    const r = await handleCrmSyncJob(job([item('d1', 'credit', 'счёт СЧ-0007')]), deps)
    expect(r.ledgerWritten).toBe(0)
    expect(calls.ledger).toEqual([])
    // No SP ⇒ no durable per-target fact: the applied mutation bumps `distributed`, but `allocated`
    // stays 0 (op-level idempotency is the B24 activity marker). Pins the `else if (applied)` branch.
    expect(calls.allocApply).toEqual([['d1', 'invoice', '7', 'M', undefined]]) // mutation applied
    expect(r.distributed).toBe(1)
    expect(r.allocated).toBe(0)
  })

  it('idempotent redelivery (row already existed) → writeLedger called but ledgerWritten stays 0', async () => {
    const { deps, calls } = fakeDeps({ recognition: provisioned, resolve: [invAt('7', 10)], autoDistribute: true, ledgerCreated: false })
    const r = await handleCrmSyncJob(job([item('d1', 'credit', 'счёт СЧ-0007')]), deps)
    expect(r.ledgerWritten).toBe(0) // no NEW row
    expect(calls.ledger).toHaveLength(1) // but the (idempotent) write was still invoked
  })
})

describe('cron helpers', () => {
  it('cronIntervalMs floors bad input to a sane default', () => {
    expect(cronIntervalMs(2)).toBe(120_000)
    expect(cronIntervalMs(0)).toBe(300_000)
    expect(cronIntervalMs(Number.NaN)).toBe(300_000)
  })
  it('demoTickMs is seconds-based, floored to 1s, default 5s', () => {
    expect(demoTickMs(3)).toBe(3_000)
    expect(demoTickMs(0)).toBe(5_000) // bad → default 5s
    expect(demoTickMs(Number.NaN)).toBe(5_000)
    expect(demoTickMs(0.4)).toBe(1_000) // floor to 1s
  })
  it('demoDelayMs clamps to [0,5000], default 600', () => {
    expect(demoDelayMs(600)).toBe(600)
    expect(demoDelayMs(0)).toBe(0) // 0 disables the pause
    expect(demoDelayMs(-100)).toBe(0)
    expect(demoDelayMs(99_999)).toBe(5_000)
    expect(demoDelayMs(Number.NaN)).toBe(600)
  })
  it('planFetches yields one job per (portal, account); empty when no accounts', () => {
    expect(planFetches([], '2026-07-01', '2026-07-01')).toEqual([])
    const jobs = planFetches(
      [{ memberId: 'M', providerId: 'alfa-by', accounts: ['A1', 'A2'] }], '2026-07-01', '2026-07-02'
    )
    expect(jobs.map(j => j.account)).toEqual(['A1', 'A2'])
  })
  it('planFetches attaches epoch to every job when given (A10 per-tick re-fetch)', () => {
    const jobs = planFetches([{ memberId: 'M', providerId: 'alfa-by', accounts: ['A1'] }], '2026-07-01', '2026-07-02', 'tick9')
    expect(jobs[0]!.epoch).toBe('tick9')
    // omitted → no epoch key at all (base job-id stays stable)
    expect(planFetches([{ memberId: 'M', providerId: 'alfa-by', accounts: ['A1'] }], '2026-07-01', '2026-07-02')[0]!.epoch).toBeUndefined()
  })
  /** Обычное (не приостановленное) подключение — фикстура для планировщика опроса. */
  const live = (memberId: string, provider: BankProviderId, accountKey: string) => (
    { memberId, provider, accountKey, pollPaused: false }
  )

  it('accountsForPolling groups by portal+provider, dedups, filters non-pollable + demo (A6)', () => {
    const out = accountsForPolling([
      live('M1', 'alfa-by', 'A1'),
      live('M1', 'alfa-by', 'A1'), // dup → collapsed
      live('M1', 'alfa-by', 'A2'),
      live('M2', 'alfa-by', 'B1'),
      live('M1', 'prior-by', 'P1'), // prior is pollable (own queue)
      live('M1', 'alfa-by', `${DEMO_ACCOUNT_PREFIX}x`), // demo → dropped
      live('M1', 'manual', 'U1') // no online fetch → dropped
    ])
    expect(out).toEqual([
      { memberId: 'M1', providerId: 'alfa-by', accounts: ['A1', 'A2'] },
      { memberId: 'M2', providerId: 'alfa-by', accounts: ['B1'] },
      { memberId: 'M1', providerId: 'prior-by', accounts: ['P1'] } // own portal+provider group
    ])
    expect(POLLABLE_PROVIDERS.has('alfa-by')).toBe(true)
    expect(POLLABLE_PROVIDERS.has('prior-by')).toBe(true)
    expect(POLLABLE_PROVIDERS.has('manual')).toBe(false)
    expect(accountsForPolling([])).toEqual([])
  })

  it('НЕ опрашивает подключение без выбранного счёта (#407)', () => {
    // У банка нет такого «номера»: задача падала бы на каждом тике вечно, сжигая общий лимит
    // запросов (у Приора одна задача ~10 запросов) и забивая лог. Ждём привязки счёта.
    const out = accountsForPolling([
      live('M', 'alfa-by', provisionalAccountKey('n1')),
      live('M', 'alfa-by', 'BY01ALFA')
    ])
    expect(out).toEqual([{ memberId: 'M', providerId: 'alfa-by', accounts: ['BY01ALFA'] }])
  })
  it('#576 приостановленное подключение НЕ опрашивается', () => {
    const out = accountsForPolling([
      { ...live('M', 'alfa-by', 'BY01ALFA'), pollPaused: true },
      live('M', 'alfa-by', 'BY02ALFA')
    ])
    expect(out).toEqual([{ memberId: 'M', providerId: 'alfa-by', accounts: ['BY02ALFA'] }])
  })

  it('#576 пауза на ВСЕХ счетах портала убирает портал из плана целиком', () => {
    // ⚠ Не то же, что «ноль счетов»: строки в базе есть, токены продлеваются, подключение живо —
    // просто ходить за выпиской не надо. Пустой план здесь и есть правильный исход.
    const out = accountsForPolling([
      { ...live('M', 'alfa-by', 'BY01ALFA'), pollPaused: true },
      { ...live('M', 'prior-by', 'BY02PJCB'), pollPaused: true }
    ])
    expect(out).toEqual([])
  })

  it('pollWindow returns [today-lookback, today] as ISO YYYY-MM-DD', () => {
    const now = new Date('2026-07-17T09:30:00.000Z')
    expect(pollWindow(now, 0)).toEqual({ dateFrom: '2026-07-17', dateTo: '2026-07-17' })
    expect(pollWindow(now, 1)).toEqual({ dateFrom: '2026-07-16', dateTo: '2026-07-17' })
    expect(pollWindow(now, 3)).toEqual({ dateFrom: '2026-07-14', dateTo: '2026-07-17' })
  })
  it('pollWindow is UTC (pins the contract at a late-UTC boundary, not server-local)', () => {
    // 23:30Z is already the NEXT day in any UTC+ server local time — a refactor to local-date
    // slicing would return 2026-07-18 here. Lock the UTC behaviour.
    const lateUtc = new Date('2026-07-17T23:30:00.000Z')
    expect(pollWindow(lateUtc, 0).dateTo).toBe('2026-07-17')
    expect(pollWindow(lateUtc, 1)).toEqual({ dateFrom: '2026-07-16', dateTo: '2026-07-17' })
  })
  it('isDemoAccount flags only DEMO- accounts (the live CRM gate)', () => {
    expect(isDemoAccount('DEMO-t1-1')).toBe(true)
    expect(isDemoAccount(`${DEMO_ACCOUNT_PREFIX}x`)).toBe(true)
    expect(isDemoAccount('BY13REAL')).toBe(false)
    expect(isDemoAccount('')).toBe(false)
  })
  it('buildDemoFetchJobs makes N demo jobs, demoItems emits ops only for demo accounts', () => {
    const jobs = buildDemoFetchJobs('demo-portal', 3, '2026-07-01', 't1')
    expect(jobs).toHaveLength(3)
    expect(jobs[0]!.account.startsWith(DEMO_ACCOUNT_PREFIX)).toBe(true)
    expect(demoItems(jobs[0]!)).toHaveLength(2)
    // a non-demo account yields nothing (real transport is stage 3/5)
    expect(demoItems({ ...jobs[0]!, account: 'BY-real' })).toEqual([])
  })
  it('different ticks produce distinct accounts (so each tick enqueues fresh jobs)', () => {
    const a = buildDemoFetchJobs('demo-portal', 2, '2026-07-01', 't1')
    const b = buildDemoFetchJobs('demo-portal', 2, '2026-07-01', 't2')
    expect(a.map(j => j.account)).not.toEqual(b.map(j => j.account))
  })
})

describe('producers no-op without Redis', () => {
  const saved = process.env.REDIS_URL
  afterEach(() => {
    vi.resetModules()
    if (saved === undefined) delete process.env.REDIS_URL
    else process.env.REDIS_URL = saved
  })
  it('return false and never touch the queue when REDIS_URL is unset', async () => {
    delete process.env.REDIS_URL
    const { enqueueEvent, enqueueFetch } = await import('../server/queue/producers')
    expect(await enqueueEvent({ memberId: 'M', domain: 'd', kind: 'ONAPPINSTALL', ts: '1' })).toBe(false)
    expect(await enqueueFetch({ memberId: 'M', providerId: 'manual', account: 'A', dateFrom: 'x', dateTo: 'y' })).toBe(false)
  })
})

describe('per-op observation (onOperation) — видимость операции, которая не нашла НИЧЕГО', () => {
  // Мотив теста, а не только его предмет: до `onOperation` операция без компании не порождала НИ
  // ОДНОЙ строки лога. `onRecognized` требует распознанного номера, `onResolved`/`onAllocationDecision`
  // — найденной компании; операция, провалившаяся на первом же шаге, не доходила ни до одного из них.
  // На живом портале это дало сводку «117 обработано, 117 не опознано» и ноль сведений о том, ЧТО
  // именно не опозналось. Здесь закреплено, что теперь такая операция отчитывается — и отчитывается
  // ровно тем полем, по которому её чинят.
  const job = (items: StatementItem[]): CrmSyncJob => ({
    memberId: 'M', providerId: 'alfa-by', source: 'fetch', batchId: 'b', items
  })

  it('компания клиента найдена → owner=client + id созданного дела', async () => {
    const { deps, calls } = fakeDeps()
    await handleCrmSyncJob(job([item('d1')]), deps)
    expect(calls.opLog).toEqual([['d1', 'client', 0, 'act-1', 'M']])
  })

  it('клиент не найден, моя компания есть → owner=my-company (виден именно ФОЛБЭК, а не «нашли»)', async () => {
    const { deps, calls } = fakeDeps({ company: null, myCompany: 'MY' })
    await handleCrmSyncJob(job([item('d1')]), deps)
    expect(calls.opLog).toEqual([['d1', 'my-company', 0, 'act-1', 'M']])
  })

  it('ни клиента, ни моей компании → owner=none, дела нет — ЕДИНСТВЕННАЯ строка про эту операцию', async () => {
    // Тот самый случай с живого портала. Проверяем не только свою строку, но и МОЛЧАНИЕ остальных
    // каналов: если однажды сюда доедет ещё один лог, тест не должен это скрыть.
    const { deps, calls } = fakeDeps({ company: null, myCompany: null })
    const r = await handleCrmSyncJob(job([item('d1')]), deps)
    expect(r).toMatchObject({ processed: 1, created: 0, unmatched: 1 })
    expect(calls.opLog).toEqual([['d1', 'none', 0, null, 'M']])
    expect(calls.recognized).toEqual([])
    expect(calls.resolvedLog).toEqual([])
    expect(calls.allocLog).toEqual([])
  })

  it('несёт число распознанных идентификаторов — ноль на живом портале значит «матрицы не описывают его нумерацию»', async () => {
    const recognition: RecognitionSettings = { alphabet: 'cyrillic', configFields: {}, matrices: [{ mask: 'СЧ-dddd', kind: 'invoice-number' }] }
    const { deps, calls } = fakeDeps({ batch: [], company: null, myCompany: null, recognition })
    await handleCrmSyncJob(job([item('d1', 'credit', 'оплата по счёту СЧ-1234')]), deps)
    expect(calls.opLog).toEqual([['d1', 'none', 1, null, 'M']])
  })

  it('исключённая операция НЕ отчитывается — она не обрабатывалась, а строка соврала бы об обратном', async () => {
    const chat: ChatSettings = { dialogId: 'chat1', rules: { directions: ['credit', 'debit'], excludeCounterpartyAccounts: ['BY1'] } }
    const { deps, calls } = fakeDeps({ chat })
    const r = await handleCrmSyncJob(job([item('d1')]), deps)
    expect(r).toMatchObject({ excluded: 1, processed: 1 })
    expect(calls.opLog).toEqual([])
  })

  it('дедуп-пропуск при повторной доставке НЕ отчитывается второй раз', async () => {
    // Иначе повторная доставка джобы выглядела бы в логе как повторная запись платежа.
    const { deps, calls } = fakeDeps()
    const j = job([item('d1')])
    await handleCrmSyncJob(j, deps)
    await handleCrmSyncJob(j, deps)
    expect(calls.opLog).toEqual([['d1', 'client', 0, 'act-1', 'M']])
  })

  it('колбэк НЕОБЯЗАТЕЛЬНЫЙ — проводка без него работает как прежде', async () => {
    // `onOperation` добавлен опциональным ровно затем, чтобы существующие сборки deps не ломались;
    // если он однажды станет обязательным по факту (вызов без `?.`), это упадёт здесь: rest-спред
    // УДАЛЯЕТ ключ, поэтому прямой вызов дал бы `undefined(...)` → TypeError наружу из хендлера.
    const { deps } = fakeDeps()
    const { onOperation: _drop, ...withoutObserver } = deps
    const r = await handleCrmSyncJob(job([item('d1')]), withoutObserver)
    expect(r).toMatchObject({ processed: 1, created: 1 })
  })

  it('writeActivity бросает → на упавшей доставке НЕ отчитываемся, на успешной — ровно один раз', async () => {
    // Док колбэка говорит «сразу после writeActivity, НЕЗАВИСИМО от результата», и быстрый читатель
    // может понять это как «в том числе на исключении». Не так: `await` бросает раньше вызова.
    // Разница существенная — иначе лог утверждал бы, что операция обработана, а записи нет.
    const { deps, calls } = fakeDeps({ writeActivityFailFirst: true })
    const j = job([item('d1')])
    await expect(handleCrmSyncJob(j, deps)).rejects.toThrow('transient')
    expect(calls.opLog).toEqual([])
    await handleCrmSyncJob(j, deps) // повторная доставка BullMQ
    expect(calls.opLog).toEqual([['d1', 'client', 0, 'act-1', 'M']])
  })

  it('пакет с РАЗНЫМИ исходами — по строке на операцию, в порядке обработки', async () => {
    // Живой пакет именно такой (в инциденте было 117 операций), а все прочие тесты блока — на одну.
    const { deps, calls } = fakeDeps({ company: null, myCompany: 'MY' })
    // d2 подменяем на «клиент найден», чтобы в одном пакете сошлись все три исхода.
    const base = deps.findCompany
    deps.findCompany = async (it, m) => (it.docId === 'd2' ? 'CO' : base(it, m))
    // ⚠ Третья операция идёт по ДРУГОМУ нашему счёту, и это не декорация: «моя компания» ищется
    // ПО СЧЁТУ, поэтому ответ на неё запоминается на прогон (#579 — иначе пачка из сотни строк
    // одного счёта дала бы сотню одинаковых поисков по три вызова каждый). Подмена по `docId`
    // описывала бы поведение, которого у портала нет: у одного счёта не может быть двух ответов.
    const myBase = deps.findMyCompany
    deps.findMyCompany = async (it, m) => (it.account === 'BY-OTHER' ? null : myBase(it, m))
    const d3 = { ...item('d3'), account: 'BY-OTHER' }
    await handleCrmSyncJob(job([item('d1'), item('d2'), d3]), deps)
    expect(calls.opLog).toEqual([
      ['d1', 'my-company', 0, 'act-1', 'M'],
      ['d2', 'client', 0, 'act-2', 'M'],
      ['d3', 'none', 0, null, 'M']
    ])
  })

  it('распознанные номера считаются и на пути с найденной компанией', async () => {
    // Единственный другой тест на `recognized` идёт по ветке «компании нет» — ветки независимы,
    // и то, что они сочетаются, до сих пор ничем не подтверждалось.
    const recognition: RecognitionSettings = { alphabet: 'cyrillic', configFields: {}, matrices: [{ mask: 'СЧ-d+', kind: 'invoice-number' }] }
    const { deps, calls } = fakeDeps({ recognition })
    await handleCrmSyncJob(job([item('d1', 'credit', 'оплата по счёту СЧ-1234')]), deps)
    expect(calls.opLog).toEqual([['d1', 'client', 1, 'act-1', 'M']])
  })

  it('owner и activityId РАСХОДЯТСЯ: компания найдена, а запись не состоялась', async () => {
    // Ради этого `owner` и живёт рядом с `activityId`: «мы знаем, чья это операция, но ничего не
    // записалось» — реальное состояние (например, токен портала потерян между поиском и записью),
    // и лог обязан показывать его как таковое, а не как «ничьё».
    const { deps, calls } = fakeDeps()
    deps.writeActivity = async () => null
    await handleCrmSyncJob(job([item('d1')]), deps)
    expect(calls.opLog).toEqual([['d1', 'client', 0, null, 'M']])
  })
})

describe('#579 привязки дела к сущностям CRM', () => {
  const job = (items: StatementItem[]): CrmSyncJob => ({ memberId: 'M', providerId: 'alfa-by', source: 'fetch', batchId: 'b', items })

  // ⚠ Шаг 3 согласованного процесса (PROCESSING.md, Этап D). Дело несёт РОВНО ОДНУ пару владельца,
  // поэтому связь с реестром платежей, сущностью списания и второй компанией существует только
  // через отдельные вызовы. Промах здесь ТИХИЙ: дело записано, карточка выглядит нормально, и то,
  // что из платежа некуда дойти, замечают месяцем позже при сверке.

  const spConfig = {
    'payment-sp': '1044', 'payment-sp-id': '44', 'distribution-sp': '1046', 'distribution-sp-id': '46'
  }
  const spMatrix: RecognitionSettings = {
    alphabet: 'cyrillic',
    matrices: [{ mask: 'СЧ-dddd', kind: 'invoice-number' }],
    configFields: spConfig
  }

  it('сущность списания и вторая компания привязаны; элемент реестра и владелец — нет', async () => {
    const exact: IntentResolution[] = [{
      kind: 'invoice-number', value: 'СЧ-0001', status: 'resolved',
      candidates: [{ kind: 'invoice', id: '7', amount: 10, currency: 'BYN' }]
    }]
    // ⚠ id — ЧИСЛОВЫЕ, как на живом портале: планировщик отбраковывает нечисловой id намеренно
    // (портал принимает любой `entityId` молча, и «CO» повесило бы платёж в никуда), поэтому
    // символические заглушки здесь проверяли бы не то.
    const { deps, calls } = fakeDeps({ recognition: spMatrix, resolve: exact, company: '5', myCompany: '9' })
    const r = await handleCrmSyncJob(job([item('d1', 'credit', 'счет СЧ-0001')]), deps)
    expect(r.bindingsFailed).toBe(0)
    expect(calls.bind).toHaveLength(1)
    const [activityId, refs] = calls.bind[0] as [string, string[], string]
    expect(activityId).toBe('act-1')
    // 4:9 — моя компания, 31:7 — смарт-счёт (сущность списания).
    // ⚠ Порядок значим: потолок режет ХВОСТ, поэтому первыми идут ссылки, которых ровно по одной,
    // а цели списания (их число задаёт назначение платежа, то есть плательщик) — последними.
    // ⚠ Компании-владельца (4:5) быть НЕ должно: портал держит эту пару сам, а повторная привязка
    // отвечает ошибкой.
    // ⚠ Элемента реестра (1044:…) быть НЕ должно: привязка ДИНАМИЧЕСКОГО типа перехватывает
    // владельца дела — замерено на живом портале, дело становится «принадлежащим» смарт-процессу,
    // и в списке дел колонка «Клиент» показывает «Импорт выписки: платежи #45» вместо плательщика.
    // Вернуть владельца нечем: `crm.activity.update` отвечает «Fields is not specified».
    expect(refs).toEqual(['4:9', '31:7'])
  })

  it('«моя компания» ищется и для ОПОЗНАННОГО клиента — иначе связь односторонняя', async () => {
    // ⚠ Раньше `findMyCompany` звали только когда клиент не опознан. Для привязок она нужна
    // всегда: дело обязано связывать обе стороны платежа.
    const { deps, calls } = fakeDeps({ recognition: spMatrix, company: '5', myCompany: '9' })
    await handleCrmSyncJob(job([item('d1'), item('d2')]), deps)
    // ⚠ И ровно ОДИН раз на прогон: поиск это три вызова в портал, а счёт у пачки один.
    expect(calls.findMy).toHaveLength(1)
    const refs = (calls.bind[1] as [string, string[], string])[1]
    expect(refs).toContain('4:9')
  })

  it('отказ привязок НЕ отменяет дело и считается отдельно от реестра', async () => {
    // ⚠ Дело важнее связи: привязки ставятся ПОСЛЕ маркера, поэтому проброс отменил бы обработку
    // всей оставшейся пачки, ничего не починив — повтор упёрся бы в маркер и прошёл мимо.
    const { deps, calls } = fakeDeps({ recognition: spMatrix, company: '5', myCompany: '9', bindOutcome: { bound: 0, failed: 2 } })
    const r = await handleCrmSyncJob(job([item('a'), item('b')]), deps)
    expect(calls.activity).toHaveLength(2)
    expect(r.created).toBe(2)
    // ⚠ ДВЕ, а не четыре: единица счёта — ОПЕРАЦИЯ (у одной их до `MAX_ACTIVITY_BINDINGS`), иначе
    // в строке итога рядом с `registryFailed` стояли бы числа в разных единицах.
    expect(r.bindingsFailed).toBe(2)
    expect(r.registryFailed).toBe(0)
  })

  it('бросивший транспорт тоже не роняет пачку', async () => {
    const { deps, calls } = fakeDeps({ recognition: spMatrix, company: '5', myCompany: '9' })
    deps.bindActivity = async () => {
      throw new Error('портал молчит')
    }
    const r = await handleCrmSyncJob(job([item('a'), item('b')]), deps)
    expect(calls.activity).toHaveLength(2)
    expect(r.created).toBe(2)
    expect(r.bindingsFailed).toBeGreaterThan(0)
  })

  it('нечего привязывать — вызова нет', async () => {
    // Клиент не опознан, «моей компании» нет, реестра нет: дело не пишется вовсе, и звать
    // привязки не по чему.
    const { deps, calls } = fakeDeps({ company: null, myCompany: null })
    await handleCrmSyncJob(job([item('a')]), deps)
    expect(calls.bind).toHaveLength(0)
  })

  it('без смарт-процессов дело всё равно вяжется к обеим компаниям', async () => {
    // ⚠ Портал без провижининга — обычное состояние, и связь «клиент ↔ моя компания» там
    // единственная, какую вообще можно поставить. Пропустив вызов, мы отдали бы ему пустую карточку.
    const { deps, calls } = fakeDeps({ company: '5', myCompany: '9' })
    await handleCrmSyncJob(job([item('a')]), deps)
    expect(calls.bind).toHaveLength(1)
    expect((calls.bind[0] as [string, string[], string])[1]).toEqual(['4:9'])
  })

  it('триггер-цель вяжется и при ВЫКЛЮЧЕННОМ авто-проведении', async () => {
    // ⚠ Мутационный прогон показал, что это решение не защищал ни один тест: гейт `autoDistribute`
    // можно было накинуть и на привязки, оставив набор зелёным. А он гейтит МУТАЦИЮ портала —
    // привязка ничего не меняет, и спрятать её на портале, где платежи разбирают руками, значит
    // спрятать связь там, где она нужнее всего.
    const dealTarget: IntentResolution[] = [{
      kind: 'deal-id', value: '77', status: 'resolved',
      candidates: [{ kind: 'deal', id: '77', amount: 0, currency: 'BYN' }]
    }]
    const { deps, calls } = fakeDeps({
      recognition: spMatrix, resolve: dealTarget, company: '5', myCompany: '9', autoDistribute: false
    })
    await handleCrmSyncJob(job([item('d1', 'credit', 'счет СЧ-0001')]), deps)
    expect((calls.bind[0] as [string, string[], string])[1]).toContain('2:77')
  })

  it('«моя компания» отказала — дело и пачка целы, отказ посчитан', async () => {
    // ⚠ Настоящий дефект, найденный ревью: поиск «моей компании» ПРОБРАСЫВАЕТ ошибки транспорта
    // (так задумано на его первом месте вызова — там он идёт ДО маркера). Здесь он идёт ПОСЛЕ,
    // поэтому непойманный бросок уронил бы джобу с уже записанным делом: остаток пачки не
    // обработан, а привязки этой операции потеряны навсегда и даже не посчитаны.
    const { deps, calls } = fakeDeps({ recognition: spMatrix, company: '5', myCompany: '9' })
    deps.findMyCompany = async () => {
      throw new Error('портал ответил 502')
    }
    const r = await handleCrmSyncJob(job([item('a'), item('b')]), deps)
    expect(calls.activity, 'пачка оборвалась на первой операции').toHaveLength(2)
    expect(r.created).toBe(2)
    expect(r.bindingsFailed, 'потеря привязок не посчитана').toBe(2)
  })

  it('много целей списания НЕ вытесняют «мою компанию» из плана', async () => {
    // ⚠ Число целей задаёт НАЗНАЧЕНИЕ ПЛАТЕЖА, то есть плательщик. При обратном порядке пяти
    // распознанных номеров хватало, чтобы выбить «мою компанию» за потолок — привязку, которую
    // согласованный процесс требует всегда. Отказом это не считалось бы и в лог не попало.
    const many: IntentResolution[] = Array.from({ length: 8 }, (_, i) => ({
      kind: 'deal-id' as const, value: `${i + 1}`, status: 'resolved' as const,
      candidates: [{ kind: 'deal' as const, id: `${i + 1}`, amount: 0, currency: 'BYN' }]
    }))
    const { deps, calls } = fakeDeps({ recognition: spMatrix, resolve: many, company: '5', myCompany: '9' })
    await handleCrmSyncJob(job([item('d1', 'credit', 'счет СЧ-0001')]), deps)
    const refs = (calls.bind[0] as [string, string[], string])[1]
    expect(refs, 'вытеснена «моя компания»').toContain('4:9')
    expect(refs.length).toBeLessThanOrEqual(6)
  })

  it('#585 упавшие привязки уходят в долговременную дозапись — списком ЦЕЛИКОМ', async () => {
    // ⚠ Ставим весь список, а не «те, что упали»: транспорт не говорит, какие именно, а воркер всё
    // равно читает `binding.list` и ставит только недостающее. Повторная привязка той же пары —
    // ошибка, поэтому слепой повтор был бы хуже отсутствия ретрая.
    const { deps, calls } = fakeDeps({
      recognition: spMatrix, company: '5', myCompany: '9', bindOutcome: { bound: 1, failed: 1 }
    })
    const r = await handleCrmSyncJob(job([item('a')]), deps)
    expect(r.bindingsFailed).toBe(1)
    expect(calls.bindRetry).toHaveLength(1)
    const [activityId, refs] = calls.bindRetry[0] as [string, string[], string]
    expect(activityId).toBe('act-1')
    expect(refs).toEqual((calls.bind[0] as [string, string[], string])[1])
  })

  it('#585 удавшиеся привязки НЕ ставят задачу', async () => {
    const { deps, calls } = fakeDeps({ recognition: spMatrix, company: '5', myCompany: '9' })
    await handleCrmSyncJob(job([item('a')]), deps)
    expect(calls.bindRetry).toHaveLength(0)
  })

  it('#585 отказ ПОСТАНОВКИ задачи не роняет пачку', async () => {
    // Постановка — это починка. Уронив ею обработку, мы разменяли бы связь одной операции на
    // импорт всех остальных.
    const { deps, calls } = fakeDeps({
      recognition: spMatrix, company: '5', myCompany: '9', bindOutcome: { bound: 0, failed: 2 }
    })
    deps.enqueueBindRetry = async () => {
      throw new Error('Redis лёг')
    }
    const r = await handleCrmSyncJob(job([item('a'), item('b')]), deps)
    expect(calls.activity).toHaveLength(2)
    expect(r.bindingsFailed).toBe(2)
  })

  it('#578 упавшая запись реестра уходит в долговременную дозапись', async () => {
    const { deps, calls } = fakeDeps({
      recognition: { alphabet: 'cyrillic', matrices: [], configFields: spConfig }, company: '5'
    })
    deps.writePaymentRegistry = async () => {
      throw new Error('СП удалён на портале')
    }
    const r = await handleCrmSyncJob(job([item('a'), item('b')]), deps)
    expect(r.registryFailed).toBe(2)
    expect(calls.regRetry).toHaveLength(2)
    expect((calls.regRetry[0] as unknown[])[4], 'потерян смарт-процесс, в который писать').toBe(1044)
  })

  it('#578 отказ ПОСТАНОВКИ задачи не роняет пачку', async () => {
    const { deps, calls } = fakeDeps({
      recognition: { alphabet: 'cyrillic', matrices: [], configFields: spConfig }, company: '5'
    })
    deps.writePaymentRegistry = async () => {
      throw new Error('СП удалён на портале')
    }
    deps.enqueueRegistryRetry = async () => {
      throw new Error('Redis лёг')
    }
    const r = await handleCrmSyncJob(job([item('a'), item('b')]), deps)
    expect(calls.activity).toHaveLength(2)
    expect(r.registryFailed).toBe(2)
  })

  it('отказ поиска «моей компании» не уносит ОСТАЛЬНЫЕ привязки', async () => {
    // ⚠ Найдено ревью. `findMyCompany` пробрасывает ошибки транспорта — так и задумано на его
    // первом месте вызова (он идёт ДО маркера, и бросок означает чистый повтор). Здесь он ПОСЛЕ
    // маркера, и прежняя редакция теряла из-за его блипа ВСЕ привязки операции разом, включая
    // элемент реестра и сущность списания, которые известны и без него.
    const exact: IntentResolution[] = [{
      kind: 'invoice-number', value: 'СЧ-0001', status: 'resolved',
      candidates: [{ kind: 'invoice', id: '7', amount: 10, currency: 'BYN' }]
    }]
    const { deps, calls } = fakeDeps({ recognition: spMatrix, resolve: exact, company: '5', myCompany: '9' })
    deps.findMyCompany = async () => {
      throw new Error('портал ответил 502')
    }
    const r = await handleCrmSyncJob(job([item('d1', 'credit', 'счет СЧ-0001')]), deps)
    // Остальное привязано прямо сейчас…
    expect(calls.bind, 'привязки не поставлены вовсе').toHaveLength(1)
    expect((calls.bind[0] as [string, string[], string])[1]).toContain('31:7')
    // …но операция помечена как потерявшая привязку: «мою компанию» мы так и не узнали, ретраить
    // нечего, и молчание выдавало бы одностороннюю связь за полную.
    expect(r.bindingsFailed).toBe(1)
    expect(calls.bindRetry, 'ретраить нечего — ссылка неизвестна').toHaveLength(0)
  })

  it('#578 системный отказ НЕ превращается в усилитель нагрузки: потолок задач на прогон', async () => {
    // ⚠ Отказ реестра почти всегда системный (СП удалён, право отозвано), то есть падает КАЖДАЯ
    // операция. Без потолка выписка на сотни строк заводила бы задачу на каждую, по 8 попыток — в
    // тот же пер-портальный лимитер, где живут опрос и продление токена. Различать «постоянный» и
    // «транзиентный» по ТЕКСТУ ошибки нельзя: через SDK доезжает только локализованная строка.
    const { deps, calls } = fakeDeps({
      recognition: { alphabet: 'cyrillic', matrices: [], configFields: spConfig }, company: '5'
    })
    deps.writePaymentRegistry = async () => {
      throw new Error('СП удалён на портале')
    }
    const many = Array.from({ length: MAX_DEFERRED_WRITES_PER_RUN + 10 }, (_, i) => item(`op-${i}`))
    const r = await handleCrmSyncJob(job(many), deps)
    // Считаем ВСЕ отказы — оператор видит настоящий масштаб…
    expect(r.registryFailed).toBe(many.length)
    // …а задач ставим не больше потолка.
    expect(calls.regRetry).toHaveLength(MAX_DEFERRED_WRITES_PER_RUN)
  })

  it('#579 отказ привязок ВИДЕН в строке итога и отдельно от реестра', () => {
    const line = runSummaryLine('M', {
      processed: 3, landed: 3, created: 3, unmatched: 0, unresolved: 0, misconfigured: 0, recognized: 0,
      skipped: 0, excluded: 0, directionSkipped: 0, registryFailed: 1, bindingsFailed: 2
    }, 'notable')
    expect(line).toContain('1 без записи в реестр')
    expect(line).toContain('2 без привязок')
    const clean = runSummaryLine('M', {
      processed: 3, landed: 3, created: 3, unmatched: 0, unresolved: 0, misconfigured: 0, recognized: 0,
      skipped: 0, excluded: 0, directionSkipped: 0, bindingsFailed: 0
    }, 'notable')
    expect(clean, 'ноль не должен превращаться в шум').not.toContain('без привязок')
  })
})

// Решение владельца 2026-09-29: «ответственного ставь — ответственного клиента, то есть если за
// компанию отвечает Вася — то и дело на Васе». То же правило стояло в PROCESSING.md §2 и раньше, а в
// билдере даже было поле под него — но его никто не заполнял, и все дела ложились на владельца
// токена, то есть на того, кто установил приложение.
describe('ответственный дела — ответственный за компанию', () => {
  const job = (items: StatementItem[]): CrmSyncJob => ({
    memberId: 'M', providerId: 'alfa-by', source: 'fetch', batchId: 'b', items
  })

  it('клиент опознан ⇒ дело на ответственного клиента, и спрашиваем его один раз на пачку', async () => {
    const { deps, calls } = fakeDeps({ company: 'CO', responsibles: { CO: 17 } })
    await handleCrmSyncJob(job([item('d1'), item('d2')]), deps)
    expect(calls.activityResponsible).toEqual([['d1', 'CO', 17], ['d2', 'CO', 17]])
    // ⚠ Одна компания — один запрос: без памяти выписка на сотни строк дала бы сотни одинаковых.
    expect(calls.responsible).toEqual([['CO', 'M']])
  })

  it('две компании в одной пачке ⇒ у каждого дела СВОЙ ответственный', async () => {
    // ⚠ Мутация «ключ памяти — константа» проходила все тесты выше (находка ревью #780): там в пачке
    // одна компания. Здесь неверный ключ отдал бы платёж клиента А ответственному клиента Б.
    const { deps, calls } = fakeDeps({ responsibles: { CA: 11, CB: 22 } })
    deps.findCompany = async it => (it.docId.startsWith('a') ? 'CA' : 'CB')
    await handleCrmSyncJob(job([item('a1'), item('b1'), item('a2')]), deps)
    expect(calls.activityResponsible).toEqual([['a1', 'CA', 11], ['b1', 'CB', 22], ['a2', 'CA', 11]])
    expect(calls.responsible).toEqual([['CA', 'M'], ['CB', 'M']])
  })

  it('клиент и фолбэк «в мою компанию» в одной пачке — у каждой компании свой ответственный', async () => {
    // Обычная боевая пачка: часть плательщиков опознана, часть нет (находка QA панели #780).
    const { deps, calls } = fakeDeps({ myCompany: 'MY', responsibles: { CO: 17, MY: 3 } })
    deps.findCompany = async it => (it.docId === 'd1' ? 'CO' : null)
    await handleCrmSyncJob(job([item('d1'), item('d2'), item('d3')]), deps)
    expect(calls.activityResponsible).toEqual([['d1', 'CO', 17], ['d2', 'MY', 3], ['d3', 'MY', 3]])
    expect(calls.responsible).toEqual([['CO', 'M'], ['MY', 'M']])
  })

  it('«у компании нет ответственного» тоже запоминается на прогон', async () => {
    const { deps, calls } = fakeDeps({ company: 'CO' })
    await handleCrmSyncJob(job([item('d1'), item('d2')]), deps)
    expect(calls.responsible).toEqual([['CO', 'M']])
  })

  it('клиент не опознан ⇒ ответственный МОЕЙ компании — в неё и пишется дело (PROCESSING.md §2 C.2)', async () => {
    const { deps, calls } = fakeDeps({ company: null, myCompany: 'MY', responsibles: { MY: 3 } })
    await handleCrmSyncJob(job([item('d1')]), deps)
    expect(calls.activityResponsible).toEqual([['d1', 'MY', 3]])
  })

  it('записать некуда ⇒ ответственного не спрашиваем вовсе', async () => {
    const { deps, calls } = fakeDeps({ company: null, myCompany: null })
    await handleCrmSyncJob(job([item('d1')]), deps)
    expect(calls.responsible).toEqual([])
  })

  it('у компании нет ответственного ⇒ дело уходит без него, как до этой правки', async () => {
    const { deps, calls } = fakeDeps({ company: 'CO' })
    await handleCrmSyncJob(job([item('d1')]), deps)
    expect(calls.activityResponsible).toEqual([['d1', 'CO', null]])
  })

  it('чтение ответственного упало ⇒ джоба падает ДО любых записей (чистый повтор)', async () => {
    // ⚠ Дело без ответственного здесь хуже повтора: оно легло бы на владельца токена, и никто бы не
    // узнал, что это сбой, а не правило. Постоянный отказ портала сюда не доходит — его
    // `readCompanyResponsible` превращает в «без ответственного».
    //
    // ⚠ И ДО реестра (находка ревью #780): чтение стоит сразу после поиска клиента, раньше
    // побочных эффектов. После проведённой оплаты повтор уже не чистый — `isTargetApplied`
    // пропустит мутацию, и `distributed` за операцию не посчитается. Разнесение идёт после реестра,
    // поэтому пустой реестр доказывает и его.
    const spCfg: RecognitionSettings = {
      alphabet: 'cyrillic', matrices: [],
      configFields: { 'payment-sp': '1044', 'payment-sp-id': '44', 'distribution-sp': '1046', 'distribution-sp-id': '46' }
    }
    const { deps, calls } = fakeDeps({ company: 'CO', responsibleThrows: true, recognition: spCfg })
    await expect(handleCrmSyncJob(job([item('d1')]), deps)).rejects.toThrow('crm.item.get')
    expect(calls.registry).toEqual([])
    expect(calls.activity).toEqual([])
  })

  it('повторная доставка после сбоя чтения — ровно одно дело и на верном ответственном', async () => {
    // Это и есть обещанный «безопасный повтор»: упавшая доставка не оставила дела, а следующая
    // записала его один раз и туда, куда надо.
    const { deps, calls } = fakeDeps({ company: 'CO', responsibles: { CO: 17 } })
    const lookup = deps.findCompanyResponsible
    let failedOnce = false
    deps.findCompanyResponsible = async (...a) => {
      if (!failedOnce) {
        failedOnce = true
        throw new Error('portal did not answer crm.item.get')
      }
      return lookup(...a)
    }
    const j = job([item('d1')])
    await expect(handleCrmSyncJob(j, deps)).rejects.toThrow('crm.item.get')
    await handleCrmSyncJob(j, deps)
    expect(calls.activity).toHaveLength(1)
    expect(calls.activityResponsible).toEqual([['d1', 'CO', 17]])
  })

  it('память — на прогон: следующий прогон спрашивает заново (ответственного переназначают)', async () => {
    const { deps, calls } = fakeDeps({ company: 'CO', responsibles: { CO: 17 } })
    await handleCrmSyncJob(job([item('d1')]), deps)
    await handleCrmSyncJob(job([item('d2')]), deps)
    expect(calls.responsible).toEqual([['CO', 'M'], ['CO', 'M']])
  })

  it('#843: режим «сотрудник» — его id на все дела, ответственного компании не читаем вовсе', async () => {
    const { deps, calls } = fakeDeps({ company: 'CO', responsibles: { CO: 17 }, activity: { responsibleMode: 'user', responsibleUserId: 42, completed: false } })
    await handleCrmSyncJob(job([item('d1'), item('d2')]), deps)
    expect(calls.responsible).toEqual([])
    expect(calls.activityResponsible).toEqual([['d1', 'CO', 42], ['d2', 'CO', 42]])
  })

  it('#843: «сотрудник» действует и на фолбэк в мою компанию', async () => {
    const { deps, calls } = fakeDeps({ company: null, myCompany: 'MY', responsibles: { MY: 5 }, activity: { responsibleMode: 'user', responsibleUserId: 42, completed: false } })
    await handleCrmSyncJob(job([item('d1')]), deps)
    expect(calls.responsible).toEqual([])
    expect(calls.activityResponsible).toEqual([['d1', 'MY', 42]])
  })

  it('#843: закрытие дела — настройка; по умолчанию открыто', async () => {
    const a = fakeDeps({ company: 'CO' })
    await handleCrmSyncJob(job([item('d1')]), a.deps)
    expect(a.calls.activityCompleted).toEqual([false])
    const b = fakeDeps({ company: 'CO', activity: { responsibleMode: 'company', responsibleUserId: null, completed: true } })
    await handleCrmSyncJob(job([item('d1')]), b.deps)
    expect(b.calls.activityCompleted).toEqual([true])
  })

  it('уже записанная операция ответственного не спрашивает — повторный опрос не платит за него', async () => {
    const { deps, calls } = fakeDeps({ company: 'CO', responsibles: { CO: 17 }, alreadyWritten: new Set([dedupKey(item('d1'))]) })
    await handleCrmSyncJob(job([item('d1')]), deps)
    expect(calls.responsible).toEqual([])
  })
})
