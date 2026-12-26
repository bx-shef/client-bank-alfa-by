// Запуск из корня репозитория под Node 22 с --experimental-strip-types.
import { writeFileSync } from 'node:fs'
import { FAQ, FAQ_INTRO, FAQ_AGENT_PROMPT } from '../app/utils/faq.ts'

const groups = [
  ['Загрузка выписки и доступ', ['file-formats', 'volume', 'access']],
  ['Банки и счета', ['many-accounts', 'one-portal', 'pause-gap']],
  ['Контрагенты и реестр', ['my-company', 'no-client', 'exclusions', 'smart-process', 'registry-history']],
  ['Проверка результата и очистка', ['not-working', 'erased-returned', 'auto-erase']]
]
const parts = [
  '# Импорт выписки в CRM. Вопросы сотрудников',
  '> Last reviewed: 2026-12-26',
  '<!-- Источник ответов в app/utils/faq.ts. Обновить командой node --experimental-strip-types scripts/client-faq.mjs -->',
  FAQ_INTRO,
  'В Битрикс24 откройте базу знаний «Импорт выписки в CRM». Порядок действий и обращение в поддержку описаны в [инструкции сотрудникам](CLIENT_GUIDE.md).'
]
const entries = new Map(FAQ.map(item => [item.id, item]))
for (const [title, ids] of groups) {
  parts.push('## ' + title)
  for (const id of ids) {
    const entry = entries.get(id)
    if (!entry) throw new Error(id)
    parts.push('### ' + entry.question, ...entry.answer)
    entries.delete(id)
  }
}
if (entries.size) throw new Error([...entries.keys()].join(', '))
parts.push('## Для ИИ-помощника', 'Передайте помощнику этот документ с инструкцией ниже. Не добавляйте реальные выписки, токены или ключи.', '```text\n' + FAQ_AGENT_PROMPT + '\n```')
writeFileSync('docs/CLIENT_FAQ.md', parts.join('\n\n') + '\n')
