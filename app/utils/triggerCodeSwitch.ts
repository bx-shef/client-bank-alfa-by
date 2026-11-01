import { B24_PAYMENT_TRIGGER } from '~/config/b24'

// Переключатель «Сигнал роботам» поверх кода триггера (#798). Чистые правила — чтобы крайние
// случаи (регистр, пробелы, свой код, мусор) проверялись тестом, а не глазами.

/** Маска кода у Bitrix24 — та же, что проверяет `parsePortalSettings` при сохранении. */
const TRIGGER_CODE_MASK = /^[a-z0-9.\-_]+$/

/** Код совпадает с каноническим? Сравнение после обрезки и приведения к нижнему регистру — так
 *  же его нормализует сервер, иначе «CBA_PAYMENT_RECEIVED» показывал бы переключатель выключенным,
 *  а сохранялся бы каноническим. */
export function isCanonicalTriggerCode(code: string | undefined): boolean {
  return (code ?? '').trim().toLowerCase() === B24_PAYMENT_TRIGGER.code
}

/** Текст ошибки для своего кода или пусто. ⚠ Сервер молча ВЫБРОСИТ код не по маске, то есть сигнал
 *  перестанет уходить без единого сообщения — поэтому говорим об этом до сохранения. */
export function triggerCodeError(code: string | undefined): string {
  const c = (code ?? '').trim().toLowerCase()
  if (!c || TRIGGER_CODE_MASK.test(c)) return ''
  return 'Код может содержать только латинские буквы, цифры, точку, дефис и подчёркивание — иначе он не сохранится.'
}
