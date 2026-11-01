import { parseRuleLines } from '~/utils/statement'

/**
 * Разбить ввод правила исключения на отдельные правила (#798). Счета режем по запятым, точкам с
 * запятой, пробелам и переводам строки — так их вставляют списком из выписки или таблицы. Фразы
 * назначения содержат пробелы, поэтому их режем только по строкам и точкам с запятой. Дальше — та
 * же нормализация, что у прежнего построчного поля (`parseRuleLines`: обрезка, без пустых и дублей).
 */
export function splitRuleInput(text: string, mode: 'account' | 'phrase'): string[] {
  const sep = mode === 'account' ? /[,;\s]+/ : /[;\r\n]+/
  return parseRuleLines(text.split(sep).join('\n'))
}
