import { describe, expect, it } from 'vitest'
import { addBankAccountToGrant } from '../server/utils/bankTokenStore'
import type { QueryFn } from '../server/utils/tokenStore'

// Добавленный к гранту счёт обязан получить и КЛЮЧ API исходной строки (2026-11-20).
//
// Ключ — единственное, что переиздаёт пару банка без человека (`ensureBankToken.reissue` берёт его
// из своей строки). Копия без ключа оставляла второй счёт без самолечения: банк завершал сессию
// (`invalid_grant: User session not alive`), а ключа в строке не было, хотя у соседней строки того же
// гранта он лежал. Сверка счетов у такого подключения падала с оранжевой плашкой.

describe('addBankAccountToGrant: ключ API', () => {
  it('копирует api_key_enc вместе с токенами, внутри базы', async () => {
    const sqls: string[] = []
    const q: QueryFn = async (sql: string) => {
      sqls.push(sql)
      if (sql.includes('SELECT account_key, grant_id, provider')) {
        return [{ account_key: 'BY01', grant_id: 'G1', provider: 'alfa-by' }]
      }
      return [{ member_id: 'm1' }]
    }
    expect(await addBankAccountToGrant(q, 'm1', 5, 'BY01', 'BY02')).toBe('added')
    const insert = sqls.find(s => s.includes('INSERT INTO bank_tokens'))!
    // и в списке колонок, и в SELECT — иначе колонок и значений станет поровну лишь случайно
    expect(insert.match(/api_key_enc/g)?.length).toBe(2)
    expect(insert).toContain('refresh_token_enc')
  })
})
