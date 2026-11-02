// Есть ли в НАШЕМ реестре платежей (СП «Платежи», #575) элемент, ссылающийся на компанию (#817).
//
// ⚠ Зачем. Событие удаления компании приходит на ЛЮБУЮ компанию портала, и раньше в чат ошибок
// уходило «Удалена компания #N, связанная с платежом» на каждую — то есть утверждение о связи,
// которую никто не проверял. Теперь сообщение идёт только когда связь доказана элементом реестра.
//
// ⚠ Проверяем только `companyId`: реестр пишет лишь клиента (`writePaymentRegistryViaRest`),
// `mycompanyId` в элементы реестра не ставится вовсе — фильтр по нему не нашёл бы ничего.
// ⚠ Дела (наш `ORIGINATOR_ID`) НЕ проверяем: к моменту события портал уже удаляет дела удалённой
// компании вместе с ней, и их отсутствие не доказывало бы отсутствие связи.
// ⚠ Стоимость — ОДИН вызов `crm.item.list` с фильтром и минимальным `select`; страница портала не
// задаётся (параметра лимита у метода нет), берём первый элемент свежим сверху.

import type { RestCall } from './companyLookup'

/** Элемент реестра, через который доказана связь. `title` — текст плательщика, не экранирован. */
export interface LinkedPayment {
  id: string
  title: string
}

/** Параметры `crm.item.list`: элементы реестра с этим клиентом, свежие сверху, только id+title+companyId. */
export function companyPaymentListParams(paymentSpEtid: number, companyId: string): Record<string, unknown> {
  return {
    entityTypeId: paymentSpEtid,
    filter: { companyId: Number(companyId) },
    select: ['id', 'title', 'companyId'],
    order: { id: 'DESC' }
  }
}

/**
 * Первый элемент реестра, ссылающийся на компанию, либо `null`. Некорректный id (не положительное
 * целое) ⇒ `null` без вызова: фильтр `companyId: NaN` портал мог бы проигнорировать и вернуть весь
 * реестр, то есть «связь» с любым платежом. Ошибка транспорта пробрасывается (повтор джобы).
 */
export async function findPaymentForCompany(paymentSpEtid: number, companyId: string, call: RestCall): Promise<LinkedPayment | null> {
  if (!/^[1-9]\d{0,17}$/.test(String(companyId))) return null
  const resp = await call('crm.item.list', companyPaymentListParams(paymentSpEtid, companyId)) as { result?: { items?: unknown } } | null
  const items = Array.isArray(resp?.result?.items) ? resp!.result!.items as Array<Record<string, unknown>> : []
  for (const it of items) {
    // ⚠ Вторая граница: элемент обязан нести ИМЕННО эту компанию В ОТВЕТЕ — проигнорированный
    // фильтр иначе объявил бы связь с чужим платежом. Нет поля в ответе ⇒ связь не доказана.
    if (String(it.companyId ?? '') !== String(companyId)) continue
    const id = it.id
    if (id === undefined || id === null || String(id) === '') continue
    return { id: String(id), title: typeof it.title === 'string' ? it.title : '' }
  }
  return null
}
