import { describe, expect, it } from 'vitest'
import { isCanonicalTriggerCode, triggerCodeError } from '../app/utils/triggerCodeSwitch'
import { B24_PAYMENT_TRIGGER } from '../app/config/b24'

describe('переключатель «Сигнал роботам» (#798)', () => {
  it('включён только на каноническом коде — с учётом регистра и пробелов, как у сервера', () => {
    expect(isCanonicalTriggerCode(B24_PAYMENT_TRIGGER.code)).toBe(true)
    expect(isCanonicalTriggerCode(`  ${B24_PAYMENT_TRIGGER.code.toUpperCase()} `)).toBe(true)
    expect(isCanonicalTriggerCode('my_trigger')).toBe(false)
    expect(isCanonicalTriggerCode('')).toBe(false)
    expect(isCanonicalTriggerCode(undefined)).toBe(false)
  })

  it('ошибка маски — только для непустого кода не по маске', () => {
    expect(triggerCodeError('')).toBe('')
    expect(triggerCodeError('my.trigger-1_x')).toBe('')
    expect(triggerCodeError('MY_TRIGGER')).toBe('') // сервер приведёт к нижнему регистру
    expect(triggerCodeError('мой триггер')).not.toBe('')
  })
})
