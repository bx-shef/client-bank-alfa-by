// Названия компаний для подписи «куда записано» в «Последних операциях» (#795).
//
// ⚠ Вынесено из роута (`server/api/import/operations.get.ts`) ради проверяемости: внутри
// `defineEventHandler` эту логику не вызвать из теста, и пропуск подстановки названий проходил
// весь набор зелёным (замер ревью #803).

import type { RestCall } from './companyLookup'
import { extractListItems } from './distributionLedgerWrite'
import {
  buildCompanyTitlesCall,
  landingCompanyIds,
  withCompanyNames,
  type ShownOperation
} from '../../app/utils/recentOperations'

/**
 * Подставить названия компаний в операции страницы. Один вызов на страницу; нет опознанных
 * плательщиков — вызова нет вовсе.
 *
 * ⚠ ЛУЧШИЕ УСИЛИЯ: отказ портала не отнимает у бухгалтера сами операции — строки остаются без
 * имени («компания в CRM»).
 * ⚠ Если портал проигнорирует фильтр `@id` (на портале не замерено), вернётся первая страница
 * компаний: имена подставятся только тем, чей id в ней есть, — пропуски, но не ложные имена,
 * потому что сопоставление идёт по id.
 */
export async function resolveCompanyTitles(call: RestCall, ops: readonly ShownOperation[]): Promise<ShownOperation[]> {
  const ids = landingCompanyIds(ops)
  if (ids.length === 0) return [...ops]
  const titles = new Map<string, string>()
  try {
    const t = buildCompanyTitlesCall(ids)
    for (const c of extractListItems(await call(t.method, t.params))) {
      if (c.id != null && typeof c.title === 'string') titles.set(String(c.id), c.title)
    }
  } catch { /* названий нет — строки покажут «компания в CRM» */ }
  return withCompanyNames(ops, titles)
}
