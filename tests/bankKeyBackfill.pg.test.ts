import { describe, expect, it } from 'vitest'
import pg from 'pg'
import { SCHEMA_SQL } from '../server/db/client'

// С изолированной тестовой БД: TEST_BANK_BACKFILL_POSTGRES=postgres://... pnpm test tests/bankKeyBackfill.pg.test.ts
const url = process.env.TEST_BANK_BACKFILL_POSTGRES

describe.skipIf(!url)('восстановление ключей на PostgreSQL', () => {
  it('восстанавливает только однозначный грант и идемпотентно повторяется', async () => {
    const client = new pg.Client({ connectionString: url })
    await client.connect()
    try {
      await client.query(`CREATE TEMP TABLE bank_tokens (
        member_id text, provider text, grant_id text, api_key_enc text, account_key text
      )`)
      await client.query(`INSERT INTO bank_tokens VALUES
        ('a','alfa','g','cipher-A','source'),('a','alfa','g','','target'),
        ('b','alfa','g','','other-portal'),('a','prior','g','','other-bank'),
        ('a','alfa','','cipher-X','empty-source'),('a','alfa','','','empty-target'),
        ('a','alfa','amb','cipher-1','amb-1'),('a','alfa','amb','cipher-2','amb-2'),
        ('a','alfa','amb','','amb-target')`)
      const match = SCHEMA_SQL.match(/WITH grant_keys AS \([\s\S]*?target\.api_key_enc = '';?/)
      expect(match).not.toBeNull()
      const first = await client.query(match![0])
      const second = await client.query(match![0])
      expect(first.rowCount).toBe(1)
      expect(second.rowCount).toBe(0)
      const rows = await client.query<{ account_key: string, api_key_enc: string }>('SELECT account_key, api_key_enc FROM bank_tokens')
      const keys = Object.fromEntries(rows.rows.map(r => [r.account_key, r.api_key_enc]))
      expect(keys.target).toBe('cipher-A')
      expect(keys.source).toBe('cipher-A')
      for (const name of ['other-portal', 'other-bank', 'empty-target', 'amb-target']) expect(keys[name]).toBe('')
    } finally {
      await client.end()
    }
  })
})
