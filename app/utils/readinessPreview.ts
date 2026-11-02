// Прогресс экрана готовности и синтетический чек-лист для `?preview=1` (#809).
//
// ⚠ Вне портала серверных фактов нет, и карточка показывала только алерт «здесь предпросмотр» —
// то есть чек-лист с полосой прогресса из макета v2 не попадал ни в один снимок. Фикстура живёт в
// чистом модуле, чтобы её арифметику проверял тест (тот же приём, что `PREVIEW_BANK_MATRIX`).
// ⚠ Данные СИНТЕТИЧЕСКИЕ: превью уезжает в публичный JS-чанк и в эталоны снимков.

import type { ReadinessItem } from './setupReadiness'

export interface ReadinessProgress {
  done: number
  total: number
  /** Целые проценты 0..100 — ширина полосы. Пустой список — 0, а не деление на ноль. */
  percent: number
  /** «3 из 5» — подпись рядом с заголовком. */
  label: string
}

export function readinessProgress(items: readonly ReadinessItem[]): ReadinessProgress {
  const total = items.length
  const done = items.filter(i => i.ok).length
  const percent = total ? Math.round((done / total) * 100) : 0
  return { done, total, percent, label: `${done} из ${total}` }
}

/** Чек-лист предпросмотра: часть строк зелёная, часть красная — видны оба состояния. */
export const PREVIEW_READINESS: readonly ReadinessItem[] = [
  { key: 'my-company', title: 'Моя компания', ok: true, detail: 'счёт в реквизитах есть', hint: '' },
  { key: 'bank', title: 'Банк подключён', ok: false, detail: '1 подключение истекло', hint: 'Переподключите счёт в разделе «Подключение банка».' },
  { key: 'chat', title: 'Чат уведомлений', ok: true, detail: 'Бухгалтерия', hint: '' },
  { key: 'error-chat', title: 'Чат ошибок', ok: false, detail: 'не выбран', hint: 'Без него сообщения о неопознанных платежах не приходят никуда.' },
  { key: 'recognition', title: 'Карта распознавания', ok: true, detail: '2 маски', hint: '' },
  { key: 'smart-process', title: 'Смарт-процессы', ok: true, detail: 'созданы', hint: '' },
  { key: 'poll', title: 'Автоопрос', ok: true, detail: 'каждые 5 мин', hint: '' }
]
