import { expect, it } from 'vitest'
import { settingsForImport } from '~/utils/distributionEnabled'
import { defaultPortalSettings } from '~/utils/settings'

it.each([undefined, 'false', false, '', '1', 'invalid'])('отключает распределение при %s, сохраняя настройки реестра', (flag) => {
  const stored = defaultPortalSettings()
  stored.autoDistribute = true
  stored.recognition.matrices.push({ mask: '123', kind: 'deal-id' })
  stored.recognition.configFields = { 'payment-sp': '1042', 'payment-sp-id': '42' }
  const effective = settingsForImport(stored, flag)
  expect(effective.autoDistribute).toBe(false)
  expect(effective.recognition.matrices).toEqual([])
  expect(effective.recognition.configFields).toEqual(stored.recognition.configFields)
  expect(stored.recognition.matrices).toHaveLength(1)
  expect(settingsForImport(stored, 'true').autoDistribute).toBe(true)
})
