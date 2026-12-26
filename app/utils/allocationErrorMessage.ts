// Builds the ERROR-chat message for an allocation decision that needs a human
// (#109, PROCESSING.md §5): an `ambiguous` allocation (auto-allocated to the
// smallest-id target, but other targets also matched — heads-up) or a `manual`
// one (amount candidates exist but none matches exactly → manual queue). Pure:
// takes the normalized item + the pure `AllocationDecision`, returns the message
// string, or null when the decision needs no error notice (a clean `allocate` or
// `none`). Sent to the portal's error chat by server/utils/allocationErrorNotify.
//
// SECURITY: same guard as chatMessage.ts — the operation's counterparty name and
// purpose come from the bank statement (payer-controlled), and im.message.add
// renders BB-code, so every interpolated external field is passed through
// `neutralizeBb` before it reaches the message; our own `[b]` tags are added after.
// Target kind/id are CRM-internal (from our lookup, not payer text) — safe as-is.

import type { StatementItem } from '~/types/statement'
import type { AllocationCandidate, AllocationDecision } from '~/utils/allocation'
import { buildActivityTitle, neutralizeBb } from '~/utils/activity'
import { formatCounterpartyUnp } from '~/utils/chatMessage'

/** Human label per target kind (§2 taxonomy). Exhaustive over AllocationTargetKind. */
const KIND_RU: Record<AllocationCandidate['kind'], string> = {
  'invoice': 'смарт-счёт',
  'deal-payment': 'оплата сделки',
  'deal': 'сделка',
  'smart-process': 'смарт-процесс'
}

/** `смарт-счёт #123` — CRM-internal kind + id (not payer-controlled). */
function targetLabel(c: Pick<AllocationCandidate, 'kind' | 'id'>): string {
  return `${KIND_RU[c.kind] ?? c.kind} #${c.id}`
}

/**
 * Error-chat message for a decision that needs attention, or null for one that
 * doesn't (clean `allocate` / `none`):
 *
 *   [b]⚠️ Неоднозначное разнесение[/b]        (ambiguous)
 *   Приход 1 840,00 BYN от ООО Ромашка
 *   Разнесли на смарт-счёт #12 (минимальный id), но подошли и другие цели:
 *   • оплата сделки #34
 *   Проверьте вручную.
 *
 *   [b]⚠️ Не удалось разнести автоматически[/b]  (manual)
 *   …headline…
 *   Нет точного совпадения по сумме — в очередь ручного разбора. Кандидаты:
 *   • смарт-счёт #7
 */
export function buildAllocationErrorMessage(item: StatementItem, decision: AllocationDecision): string | null {
  const headline = neutralizeBb(buildActivityTitle(item))

  if (decision.action === 'allocate' && decision.ambiguous) {
    return [
      '[b]⚠️ Неоднозначное разнесение[/b]',
      headline,
      `УНП: ${formatCounterpartyUnp(item.counterparty.unp)}`,
      `Разнесли на ${targetLabel(decision.target)} (минимальный id), но подошли и другие цели:`,
      ...decision.alternatives.map(a => `• ${targetLabel(a)}`),
      'Проверьте вручную.'
    ].join('\n')
  }

  if (decision.action === 'manual') {
    return [
      '[b]⚠️ Не удалось разнести автоматически[/b]',
      headline,
      `УНП: ${formatCounterpartyUnp(item.counterparty.unp)}`,
      'Нет точного совпадения по сумме — в очередь ручного разбора. Кандидаты:',
      ...decision.candidates.map(c => `• ${targetLabel(c)}`)
    ].join('\n')
  }

  // A clean single-target `allocate` (no ambiguity) or `none` needs no error notice.
  return null
}

/**
 * Сообщение «номер распознан, но цель не найдена» (#421).
 *
 * Раньше этот случай молчал: сообщения в чат ошибок строились только внутри ветки «кандидаты есть»,
 * поэтому платёж с номером счёта в назначении, которому в CRM НИЧЕГО не соответствует (счёт удалён,
 * номер набран с опечаткой, элемент в отменённой стадии), проходил совершенно незаметно — дело
 * записывалось, а к чему его привязать, никто так и не узнавал. Для бухгалтера это неотличимо от
 * нормальной обработки, и расхождение всплывает только при сверке.
 *
 * `identifiers` — распознанные из назначения строки. Они ПОДКОНТРОЛЬНЫ ПЛАТЕЛЬЩИКУ (это фрагмент
 * назначения), поэтому идут через `neutralizeBb`, как и остальные внешние поля.
 */
export function buildUnresolvedMessage(
  item: StatementItem,
  identifiers: readonly string[],
  truncated = false
): string | null {
  if (!identifiers.length) return null
  const headline = neutralizeBb(buildActivityTitle(item))
  return [
    '[b]⚠️ Платёж не привязан: цель по распознанному номеру не найдена[/b]',
    headline,
    `УНП: ${formatCounterpartyUnp(item.counterparty.unp)}`,
    'В назначении распознаны номера, но подходящих счетов, сделок или заказов у этого клиента нет:',
    ...identifiers.map(id => `• ${neutralizeBb(id)}`),
    // Проверены не все номера — молчать об этом нельзя: неполный список читается как полный.
    ...(truncated ? ['Проверены не все распознанные номера — их в назначении слишком много.'] : []),
    'Проверьте номер в назначении и статус документа в CRM.'
  ].join('\n')
}

/**
 * Сообщение «настройка распознавания неверна» (#572).
 *
 * ⚠ До этого случай был НЕОТЛИЧИМ от сбоя портала. Имя поля для поиска сделки и номер
 * смарт-процесса задаёт администратор в «карте распознавания»; ошибся — портал отвечает отказом на
 * КАЖДУЮ операцию с распознанным номером. Ошибка летела наверх и роняла джобу, BullMQ повторял её
 * трижды с тем же исходом, а в логе это выглядело как отказ транспорта.
 *
 * ⚠ Сырой текст портала СЮДА НЕ ПОПАДАЕТ, и это правка по ревью. Первая редакция вставляла его
 * целиком — вместе с внутренним ключом вида (`deal-field`) и английским «Invalid filter: field
 * 'UF_CRM_NOPE' is not allowed in filter». Читает это сообщение БУХГАЛТЕР клиента, а не
 * разработчик: соседние билдеры в этом файле говорят по-русски и просят о действии, которое человек
 * может выполнить сам. Внутренние коды остаются в логе сервера, где их и ищут.
 *
 * ⚠ По той же причине адресат действия — АДМИНИСТРАТОР: настройки admin-only, и просить бухгалтера
 * «проверьте карту распознавания» значит отправить его туда, куда его не пустят.
 *
 * ⚠ Причина названа осторожно. `INVALID_ARG_VALUE` — общий код «неверный аргумент», а не
 * специальный «нет такого поля» (`portalError.ts`), поэтому «портал не принял» честнее, чем
 * «поля не существует»: второе иногда было бы уверенной неправдой.
 */
export function buildSettingsErrorMessage(reason: string): string | null {
  const parsed = parseSettingsReason(reason)
  if (!parsed) return null
  return [
    '[b]⚠️ Платежи не привязываются: настройка приложения не подходит порталу[/b]',
    `Приложение искало, к чему привязать платёж, и портал не принял запрос — ${parsed.what}.`,
    `Что делать: администратору портала открыть настройки приложения, раздел «Карта распознавания», и проверить ${parsed.fix}.`,
    'Пока это не исправлено, платежи записываются, но без привязки к счетам и сделкам.'
  ].join('\n')
}

/** Что именно портал не принял и что смотреть — по виду настройки, а не по тексту портала. */
interface SettingsProblem {
  what: string
  fix: string
}

/**
 * Разобрать структурную причину `<вид>|<field|entity>|<текст портала>` из `resolveConfigured`.
 *
 * ⚠ Разбираем СВОЮ строку, а не портальную: формат задаём мы, и он не зависит от языка портала.
 * Неизвестный/битый вход ⇒ `null` ⇒ сообщения нет: сказать «что-то не так с настройками» без
 * указания раздела значит потратить внимание человека впустую.
 */
function parseSettingsReason(reason: string): SettingsProblem | null {
  const [, param] = reason.split('|')
  if (param === 'field') {
    return {
      what: 'в CRM нет поля, указанного для поиска',
      fix: 'имя поля сделки или смарт-процесса — оно должно совпадать с заведённым в вашей CRM'
    }
  }
  if (param === 'entity') {
    return {
      what: 'указанный смарт-процесс не найден или не подходит',
      fix: 'номер смарт-процесса (поле «smart-entity») — возможно, он удалён или указан неверно'
    }
  }
  return null
}
