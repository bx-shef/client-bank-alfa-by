// Поиск по списку подключённых счетов (#809, макет v2: поле «Номер счёта или банк» в шапке).
//
// ⚠ Номер сравнивается БЕЗ пробелов и без регистра: IBAN копируют из реквизитов с пробелами
// («BY20 ALFA 3012 …»), а в хранилище он без них — посимвольное сравнение не нашло бы ничего.
// ⚠ Временный ключ (`~pending:…`) служебный: по нему не ищем, такая строка находится по банку.

import { isPendingAccountKey } from './bankAccountKey'

export interface SearchableBankAccount {
  provider: string
  accountKey: string
}

function squash(v: string): string {
  return v.replace(/\s+/g, '').toLowerCase()
}

/** Отбор строк по запросу. Пустой запрос — весь список, как есть. */
export function filterBankAccounts<T extends SearchableBankAccount>(
  accounts: readonly T[],
  query: string,
  labels: Readonly<Record<string, string>>
): T[] {
  const q = squash(query ?? '')
  if (!q) return [...accounts]
  return accounts.filter((a) => {
    const label = squash(labels[a.provider] ?? a.provider)
    if (label.includes(q)) return true
    return !isPendingAccountKey(a.accountKey) && squash(a.accountKey).includes(q)
  })
}

/** Подпись счётчика в шапке: «3» без поиска, «1 из 3» — когда список отфильтрован. */
export function bankAccountsCounter(shown: number, total: number, query: string): string {
  return squash(query ?? '') ? `${shown} из ${total}` : String(total)
}
