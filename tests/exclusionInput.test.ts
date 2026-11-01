import { describe, expect, it } from 'vitest'
import { splitRuleInput } from '../app/utils/exclusionInput'

describe('splitRuleInput (#798)', () => {
  it('счета: запятые, точки с запятой, пробелы и строки разделяют, дубли убираются', () => {
    expect(splitRuleInput('BY11, BY22;BY33\nBY44  BY11', 'account')).toEqual(['BY11', 'BY22', 'BY33', 'BY44'])
  })
  it('фразы: пробелы остаются внутри, режем по строкам и точкам с запятой', () => {
    expect(splitRuleInput(' заработная плата ; между своими счетами\nподотчёт', 'phrase'))
      .toEqual(['заработная плата', 'между своими счетами', 'подотчёт'])
  })
  it('пустое — пустой список', () => {
    expect(splitRuleInput(' , ;\n', 'account')).toEqual([])
  })
})
