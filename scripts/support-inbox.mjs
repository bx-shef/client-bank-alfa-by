// Только из консоли сервера. По умолчанию не выводим контакты и описание.
import { Client } from 'pg'
import { decryptSecret } from '../server/utils/secretCrypto.ts'

async function main(ticket) {
  if (ticket && !/^B-[A-F0-9]{16}$/.test(ticket)) throw new Error('invalid ticket')
  const db = new Client({ connectionString: process.env.DATABASE_URL })
  await db.connect()
  try {
    const result = ticket
      ? await db.query('SELECT payload_enc FROM bank_support_inbox WHERE ticket=$1 AND created_at >= now() - interval \'30 days\'', [ticket])
      : await db.query('SELECT ticket, created_at, sender_role FROM bank_support_inbox WHERE created_at >= now() - interval \'30 days\' ORDER BY created_at DESC')
    if (ticket && !result.rowCount) throw new Error('not found')
    // JSON экранирует управляющие символы из пользовательского текста.
    const data = ticket ? JSON.parse(decryptSecret(result.rows[0].payload_enc)) : result.rows
    process.stdout.write(JSON.stringify(data, null, 2) + '\n')
  } finally {
    await db.end()
  }
}

main(process.argv[2]).catch(() => {
  process.stderr.write('Не удалось прочитать обращения. Проверьте номер, срок хранения, доступ к БД и ключ.\n')
  process.exitCode = 1
})
