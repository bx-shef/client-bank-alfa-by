/**
 * Копирование текста в буфер обмена.
 *
 * Зачем два пути: приложение открыто во фрейме Битрикс24, а там `navigator.clipboard` часто запрещён
 * политикой фрейма (permissions policy) — кнопка «Скопировать» молчала бы. Поэтому: сначала Clipboard API,
 * при отказе (или если его нет) — запасной путь: скрытое `textarea` и `execCommand('copy')`.
 * Запасной путь вызывается сразу после отказа, пока жест клика ещё действует.
 * Тот же приём, что в `public/b24/common.js` сервера лицензий (bx-shef/license-server#113).
 *
 * Возвращает успех; при `false` интерфейс просит выделить значение и скопировать вручную.
 */
export async function copyToClipboard(text: string): Promise<boolean> {
  if (typeof document === 'undefined') return false // сервер (SSR) — копировать некуда
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // фрейм без clipboard-write — запасной путь ниже
  }
  return legacyCopy(text)
}

function legacyCopy(text: string): boolean {
  const previous = document.activeElement as HTMLElement | null
  const area = document.createElement('textarea')
  area.value = text
  // readonly — чтобы на телефоне не выезжала клавиатура; 16px — чтобы iOS не увеличивал страницу
  area.setAttribute('readonly', '')
  area.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;font-size:16px;pointer-events:none;'
  document.body.appendChild(area)
  let ok = false
  try {
    area.focus({ preventScroll: true })
    area.select()
    area.setSelectionRange(0, text.length)
    ok = document.execCommand('copy')
  } catch {
    // execCommand бросил — считаем, что не скопировано
  } finally {
    // значение в DOM не остаётся, фокус возвращается на кнопку
    area.remove()
    try {
      window.getSelection?.()?.removeAllRanges()
      previous?.focus?.({ preventScroll: true })
    } catch {
      // без фокуса — не страшно
    }
  }
  return ok
}
