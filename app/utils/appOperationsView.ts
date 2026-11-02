// Чистые решения списка «Операции» на /app (#805): фильтр по нашему реквизиту, валюта в шапке
// колонки и подпись пагинации. Вынесено из страницы, чтобы каждое из трёх «не соврать» проверялось
// вызовом, а не скриншотом.

/** Минимум, который нужен решениям: наш счёт, валюта и (необязательно) подпись нашего банка. */
export interface OwnAccountOp {
  account: string
  currency: string
  ownBank?: string
}

export interface AccountFilterOption {
  /** Номер счёта как он лежит в реестре — ключ отбора. */
  value: string
  label: string
  count: number
}

/** «…0001» — короткая форма номера: полный IBAN в чипе занял бы всю строку, а последних четырёх
 *  знаков хватает, чтобы отличить свои счета друг от друга. */
export function shortAccount(account: string): string {
  const a = account.replace(/\s+/g, '')
  return a.length > 4 ? `…${a.slice(-4)}` : a
}

/**
 * Варианты фильтра «Реквизит» по УЖЕ ЗАГРУЖЕННОМУ списку. Один счёт (или ни одного) ⇒ пусто: фильтр
 * из одного варианта ничего не отбирает и только занимает строку.
 * ⚠ Банк называется, только если реестр его записал; угадывать по номеру не берёмся.
 * ⚠ Операции без счёта (элементы до #575) варианта не образуют — назвать их нечем.
 */
export function accountFilterOptions(items: readonly OwnAccountOp[]): AccountFilterOption[] {
  const map = new Map<string, AccountFilterOption>()
  for (const it of items) {
    const acc = it.account.trim()
    if (!acc) continue
    const cur = map.get(acc)
    if (cur) {
      cur.count++
      continue
    }
    const bank = it.ownBank?.trim()
    map.set(acc, { value: acc, label: bank ? `${bank} · ${shortAccount(acc)}` : shortAccount(acc), count: 1 })
  }
  return map.size > 1 ? [...map.values()] : []
}

/** Валюта для шапки «Сумма, BYN» — только если она ОДНА у всех показанных строк; иначе `''`, и
 *  валюта остаётся в каждой строке (убрать её при смешанных валютах значило бы соврать о суммах). */
export function sharedCurrency(items: readonly OwnAccountOp[]): string {
  let cur = ''
  for (const it of items) {
    const c = it.currency.trim()
    if (!c) return ''
    if (!cur) cur = c
    else if (c !== cur) return ''
  }
  return cur
}

/** «1–20 из 64»; пустой список — `''`. */
export function pageRangeCaption(page: number, perPage: number, total: number): string {
  if (total <= 0) return ''
  const from = (page - 1) * perPage + 1
  const to = Math.min(page * perPage, total)
  return `${from}–${to} из ${total}`
}
