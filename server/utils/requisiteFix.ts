// POST /api/bank/requisite-fix — исправить счёт в реквизитах «моей компании» из экрана сверки (#799).
// Чистое ядро над инъектируемым вводом-выводом (DI); тонкий роут подключает живые транспорты.
//
// ⚠ ЭТО ЗАПИСЬ В CRM КЛИЕНТА. Решение владельца 2026-11-01: только после явного нажатия
// «Записать» (подтверждение живёт в интерфейсе) и только администратором портала. Здесь —
// вторая половина: сервер НЕ ДОВЕРЯЕТ ничему, что прислал браузер, кроме намерения.
//   • гейт тот же, что у `/api/bank/*`: портал установлен → фрейм-токен доказан для ЭТОГО домена
//     → `profile.ADMIN`;
//   • id реквизита / строки банковского реквизита ПЕРЕЧИТЫВАЮТСЯ из CRM: годится только тот, что
//     принадлежит компании `isMyCompany='Y'` этого портала. Иначе подделанный id превратил бы
//     экран сверки в способ переписать счёт в реквизитах ЛЮБОЙ компании CRM;
//   • номер — без пробелов, валидный ключ счёта и РОВНО тот, что сейчас отдаёт подключённый банк.
//     Записать то, что банк не называл, значит вписать в реквизит выдумку, по которой поиск потом
//     уверенно найдёт «нашу компанию» для чужих платежей.
//
// ТРАНСПОРТ — фрейм-токен администратора, а не сохранённый токен портала: той же рукой сверка
// читает реквизиты (`bankMatrix.ts`) и пишет настройки `handleWriteSetting`. Запись остаётся в
// пределах прав человека, который только что доказал, что он админ, и в истории изменений CRM
// автором стоит он, а не приложение.
//
// ⚠ НЕ ЗАМЕРЕНО на живом портале (2026-11-01):
//   • примет ли портал `crm.requisite.bankdetail.add` с таким набором полей
//     (`ENTITY_ID`, `COUNTRY_ID` реквизита, `NAME`, номер);
//   • сохраняет ли `crm.requisite.bankdetail.update` с ОДНИМ полем остальные поля строки;
//   • есть ли у фрейм-токена админа право ЗАПИСИ в реквизиты «моей компании» — право читать их
//     (сверка) права писать не доказывает. Отказ портала здесь честно станет 502.

import { normalizeForCompare } from '../../app/utils/bankAccountMatrix'
import type { BankSideProviderResult } from './bankAccountList'
import type { MyCompanyAccounts } from './myCompanyRequisites'
import { isValidAccountKey } from './bankConnectStart'
import { sanitizeForLog } from './logSanitize'

export interface RequisiteFixResult {
  status: number
  body: Record<string, unknown>
}

export interface RequisiteFixDeps {
  memberIdByDomain: (domain: string) => Promise<string | null>
  validateFrame: (domain: string, accessToken: string) => Promise<{ userId: string, isAdmin: boolean }>
  /** «Мои компании» с реквизитами и id строк — АВТОРИТЕТНОЕ перечитывание, не данные клиента. */
  myCompanies: (domain: string, accessToken: string) => Promise<MyCompanyAccounts[]>
  /** Что сейчас отдают подключённые банки. */
  bankSide: (memberId: string) => Promise<BankSideProviderResult[]>
  /** REST-вызов фрейм-токеном администратора. */
  call: (domain: string, accessToken: string, method: string, params: Record<string, unknown>) => Promise<Record<string, unknown>>
  /** Журнал отказов портала (текст санитизируется здесь). */
  log?: (msg: string) => void
}

export interface RequisiteFixInput {
  accessToken: string
  domain: string
  action: string
  account: string
  /** `update`: id строки банковского реквизита. */
  bankDetailId?: string
  /** `add`: id реквизита, к которому добавляется счёт. */
  requisiteId?: string
  /** `add`: название банковского реквизита (необязательно). */
  name?: string
}

/** Название по умолчанию для нового банковского реквизита. */
export const DEFAULT_BANK_DETAIL_NAME = 'Расчётный счёт'
export const BANK_SILENT_TEXT = 'Банк сейчас не прислал этот счёт — подтвердить номер нечем. Обновите сверку; '
  + 'если банк по-прежнему молчит, проверьте подключение выше'
export const MAX_NAME = 100
const ID_RE = /^[1-9]\d{0,17}$/

export async function handleRequisiteFix(deps: RequisiteFixDeps, input: RequisiteFixInput): Promise<RequisiteFixResult> {
  const accessToken = input.accessToken?.trim() ?? ''
  const domain = input.domain?.trim() ?? ''
  if (!accessToken || !domain) {
    return { status: 400, body: { error: 'нет авторизации портала: откройте настройки внутри Битрикс24' } }
  }
  const action = input.action
  if (action !== 'update' && action !== 'add') {
    return { status: 400, body: { error: 'неизвестное действие' } }
  }
  // ⚠ Номер НЕ «причёсываем»: пробел внутри — отказ, а не тихая чистка. Записываем ровно то, что
  // сверим с банком ниже, — иначе проверка и запись описывали бы разные строки.
  const account = typeof input.account === 'string' ? input.account : ''
  if (!isValidAccountKey(account)) {
    return { status: 400, body: { error: 'номер счёта должен быть без пробелов: только латинские буквы и цифры' } }
  }
  const bankDetailId = (input.bankDetailId ?? '').trim()
  const requisiteId = (input.requisiteId ?? '').trim()
  if (action === 'update' && !ID_RE.test(bankDetailId)) {
    return { status: 400, body: { error: 'не указан банковский реквизит' } }
  }
  if (action === 'add' && !ID_RE.test(requisiteId)) {
    return { status: 400, body: { error: 'не указан реквизит' } }
  }
  const name = (input.name ?? '').trim().slice(0, MAX_NAME) || DEFAULT_BANK_DETAIL_NAME

  const memberId = await deps.memberIdByDomain(domain)
  if (!memberId) return { status: 409, body: { error: 'приложение не установлено на этом портале (нет ключа)' } }
  let frame: { userId: string, isAdmin: boolean }
  try {
    frame = await deps.validateFrame(domain, accessToken)
  } catch {
    return { status: 403, body: { error: 'токен портала не подтвердился — обновите страницу' } }
  }
  if (!frame.isAdmin) {
    return { status: 403, body: { error: 'исправлять реквизиты может только администратор портала' } }
  }

  let companies: MyCompanyAccounts[]
  try {
    companies = await deps.myCompanies(domain, accessToken)
  } catch {
    return { status: 502, body: { error: 'не удалось прочитать реквизиты «моих компаний» в CRM' } }
  }

  // ⚠ Одинаковый отказ на «чужой» и «несуществующий» id: разные ответы рассказывали бы, какие id
  // в CRM существуют.
  const notMine = { status: 403, body: { error: 'это не реквизит вашей компании — обновите сверку' } }
  let companyId: string
  let updateField: 'RQ_ACC_NUM' | 'RQ_IIK' = 'RQ_ACC_NUM'
  let countryId = ''
  if (action === 'update') {
    const owner = companies.find(c => c.details?.some(d => d.id === bankDetailId))
    const detail = owner?.details?.find(d => d.id === bankDetailId)
    if (!owner || !detail) return notMine
    // Исправление «записан иначе» — только когда это ТОТ ЖЕ счёт, записанный иначе. Иначе кнопка
    // стала бы способом заменить один счёт компании другим.
    if (normalizeForCompare(detail.number) !== normalizeForCompare(account)) {
      return { status: 409, body: { error: 'в реквизите записан другой счёт — исправление не применимо, обновите сверку' } }
    }
    if (detail.number === account) {
      return { status: 200, body: { ok: true, changed: false, companyId: owner.companyId } }
    }
    companyId = owner.companyId
    updateField = detail.field ?? 'RQ_ACC_NUM'
  } else {
    const owner = companies.find(c => c.requisites?.some(r => r.id === requisiteId))
    if (!owner) return notMine
    countryId = owner.requisites?.find(r => r.id === requisiteId)?.countryId ?? ''
    // Тот же счёт уже есть в реквизитах (в любом написании) — добавление дало бы дубль.
    if (companies.some(c => c.accounts.some(n => normalizeForCompare(n) === normalizeForCompare(account)))) {
      return { status: 409, body: { error: 'этот счёт уже есть в реквизитах «моих компаний» — обновите сверку' } }
    }
    companyId = owner.companyId
  }

  // Банк обязан назвать этот номер буква в букву. Молчащий банк — не подтверждение: отказ.
  const bankSilent = { status: 409, body: { error: BANK_SILENT_TEXT } }
  let providers: BankSideProviderResult[]
  try {
    providers = await deps.bankSide(memberId)
  } catch {
    return bankSilent
  }
  // ⚠ Строгое `===`: номер записывается ровно так, как его назвал банк.
  if (!providers.some(p => p.accounts.some(a => a.number === account))) return bankSilent

  const notConfirmed = { status: 502, body: { error: 'портал не подтвердил запись реквизита' } }
  try {
    if (action === 'update') {
      const res = await deps.call(domain, accessToken, 'crm.requisite.bankdetail.update', {
        id: Number(bankDetailId),
        // Пишем ТО поле, из которого номер прочитан: иначе в строке остались бы два счёта.
        fields: { [updateField]: account }
      })
      if (res?.result !== true) {
        deps.log?.(`bankdetail.update не подтверждён: ${sanitizeForLog(JSON.stringify(res ?? null))}`)
        return notConfirmed
      }
    } else {
      const res = await deps.call(domain, accessToken, 'crm.requisite.bankdetail.add', {
        fields: {
          ENTITY_ID: Number(requisiteId),
          ...(countryId ? { COUNTRY_ID: Number(countryId) } : {}),
          NAME: name,
          RQ_ACC_NUM: account
        }
      })
      const raw = res?.result
      const id = typeof raw === 'number' || (typeof raw === 'string' && /^\d+$/.test(raw)) ? Number(raw) : NaN
      if (!Number.isInteger(id) || id <= 0) {
        deps.log?.(`bankdetail.add не вернул id: ${sanitizeForLog(JSON.stringify(res ?? null))}`)
        return notConfirmed
      }
    }
  } catch (e) {
    deps.log?.(`запись реквизита отклонена: ${sanitizeForLog((e as Error)?.message ?? String(e))}`)
    return notConfirmed
  }
  return { status: 200, body: { ok: true, changed: true, companyId } }
}
