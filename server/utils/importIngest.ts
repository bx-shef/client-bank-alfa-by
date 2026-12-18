// Manual-import ingest — pure logic over injected I/O (DI), so it is unit-testable
// without the network or a DB. The route (server/api/import.post.ts) is thin I/O.
//
// Flow: browser POSTs the RAW file (single parse authority is the server) with the
// B24 frame token. We (1) gate the file (extension + size), (2) resolve the portal
// we hold tokens for by its domain — absent ⇒ app not installed ⇒ reject ("no key",
// like the worker's packet-reject rule), (3) validate the frame token actually works
// against that domain (blocks domain spoofing — a token from another portal fails),
// then enqueue a file-parse packet carrying the file. The worker parses + hands off
// to crm-sync. See docs/PROCESSING.md §0.

import { decodeUploadText, validateUploadFile } from '../../app/utils/importUpload'
import { normalizeManualStatement, parseManualPdf } from '../../app/utils/manualImport'
import type { PdfLoader } from '../../app/utils/pdfExtract'
import { extractPdfPages, looksLikePdf } from '../../app/utils/pdfExtract'
import type { StatementItem } from '../../app/types/statement'
import type { ParseJob } from '../queue/topology'
import { MY_COMPANY_GATE_MESSAGE, type MyCompanyGate } from './myCompanyRequisites'

export interface IngestResult {
  status: number
  body: Record<string, unknown>
}

/** Injected side-effects (live wiring in server/api/import.post.ts). */
export interface IngestDeps {
  /** Validate the frame token against `domain` via a cheap REST call; resolves the
   *  initiating user id, or THROWS if the token isn't valid for that portal. */
  validateFrame: (domain: string, accessToken: string) => Promise<string>
  /** Check the license only after frame authentication. */
  licenseAllows: (memberId: string) => Promise<boolean>
  /** member_id of the portal we hold tokens for, by domain; null if not installed. */
  memberIdByDomain: (domain: string) => Promise<string | null>
  /** Enqueue the parse packet (no-op → false when Redis is absent). */
  enqueueParse: (job: ParseJob) => Promise<boolean>
  /** Content hash (sha256 hex) for the idempotent job id. */
  hash: (bytes: Uint8Array) => string
  /** Портал имеет компанию «моя» с расчётным счётом (#493). Тот же контракт, что у
   *  `bankConnectStart`: fail-open при невозможности спросить, отсутствие депа ⇒ нет гейта.
   *
   *  ⚠ Ручной импорт гейтим по той же причине, что и подключение банка, хотя цена ошибки тут
   *  меньше: файл разберётся, предпросмотр покажет операции, кнопка отработает — и не создаст
   *  ничего. Сотрудник при этом уверен, что импорт прошёл: интерфейс сказал «принято». Отказать
   *  с объяснением честнее, чем принять и промолчать. */
  myCompanyGate?: (domain: string, accessToken: string) => Promise<MyCompanyGate>
  /** Отметить загрузку принятой (#417), чтобы UI мог опросить её итог. Best-effort: сбой учёта
   *  не должен отменять уже принятый файл — тогда сотрудник потерял бы импорт из-за мелочи. */
  markQueued?: (memberId: string, batchId: string, fileName: string, userId: string) => Promise<void>
}

export interface IngestInput {
  accessToken: string
  domain: string
  fileName: string
  bytes: Uint8Array
}

/**
 * Accept one uploaded statement file for async import. Returns 202 + a `batchId`
 * (the content hash) on success — the actual parse + CRM write happen in the worker
 * (fire-and-forget; the UI shows the operation count from its own preview). The file
 * is NOT parsed here — the server re-parses authoritatively in the worker.
 */
export async function handleImportUpload(deps: IngestDeps, input: IngestInput): Promise<IngestResult> {
  const { accessToken, domain, fileName, bytes } = input
  if (!accessToken || !domain) {
    return { status: 400, body: { error: 'frame auth (Bearer token + domain) required' } }
  }
  // File gate first (cheapest): extension allowlist + size cap (.txt/.csv, ≤2МБ).
  const invalid = validateUploadFile(fileName, bytes.byteLength)
  if (invalid) return { status: 400, body: { error: invalid } }

  // Portal key check — do we hold tokens for this domain's portal? Absent ⇒ the app
  // was never installed / already uninstalled ⇒ nowhere to write ⇒ reject (§0).
  const memberId = await deps.memberIdByDomain(domain)
  if (!memberId) return { status: 409, body: { error: 'portal not installed (no key)' } }

  // Prove the frame token really belongs to THIS portal (a token minted for another
  // portal fails against this domain) — otherwise a caller could spoof X-B24-Domain.
  let userId: string
  try {
    userId = await deps.validateFrame(domain, accessToken)
  } catch {
    return { status: 403, body: { error: 'invalid frame token for this portal' } }
  }

  if (!await deps.licenseAllows(memberId)) {
    return { status: 402, body: { error: 'Для импорта нужна действующая лицензия. Обратитесь к администратору портала.', reason: 'license_required' } }
  }

  // «Моя компания» с расчётным счётом — предусловие (#493). Иначе файл разберётся, операции
  // покажутся, кнопка отработает — и не создастся ничего, а сотрудник будет уверен, что импорт
  // прошёл: интерфейс сказал «принято». Отказать с объяснением честнее, чем принять и промолчать.
  if (deps.myCompanyGate) {
    let gate: MyCompanyGate = 'ok'
    try {
      gate = await deps.myCompanyGate(domain, accessToken)
    } catch {
      // Спросить не смогли — пропускаем: заблокировать исправный портал из-за нашей же неудачи
      // хуже, чем пропустить настроенный неверно (тот чинится на экране готовности).
    }
    if (gate !== 'ok') {
      return { status: 409, body: { error: MY_COMPANY_GATE_MESSAGE[gate], reason: gate } }
    }
  }

  const fileHash = deps.hash(bytes)
  const job: ParseJob = {
    memberId,
    providerId: 'manual',
    fileName,
    contentBase64: bytesToBase64(bytes),
    fileHash,
    userId: userId || undefined
  }
  const enqueued = await deps.enqueueParse(job)
  if (!enqueued) return { status: 503, body: { error: 'import queue unavailable' } }
  // Отметка ставится ПОСЛЕ постановки в очередь: иначе при недоступной очереди осталась бы
  // строка «принято», которую ничто и никогда не завершит.
  if (deps.markQueued) {
    try {
      await deps.markQueued(memberId, fileHash, fileName, userId)
    } catch {
      // Учёт — удобство отображения, а не условие импорта.
    }
  }
  return { status: 202, body: { accepted: true, batchId: fileHash } }
}

/** Decode a base64 statement (carried in the parse packet) and parse it into operations.
 *  Used by the worker's `parseFile` transport; pure + testable.
 *  ⚠ Декодирует ТЕМ ЖЕ `decodeUploadText`, что и браузер (#700): вторая копия правила «какая тут
 *  кодировка» разошлась бы молча — превью на экране показывало бы верный текст, а в CRM уезжал бы
 *  мусор (или наоборот), и списали бы это на банк.
 *  ⚠ PDF (#737) идёт ДРУГОЙ веткой — он бинарный, и декодировать его текстом нечем. Загрузчик
 *  pdf.js инъектируется (в воркере это `loadPdfOnServer`): без него разбор PDF честно отказывает,
 *  а не отдаёт пустой список операций на файле с платежами. */
export async function parseManualFileBase64(
  contentBase64: string,
  loadPdf?: PdfLoader
): Promise<StatementItem[]> {
  const bytes = base64ToBytes(contentBase64)
  // ⚠ PDF опознаётся по ПЕРВЫМ БАЙТАМ, а не по имени файла: имя приходит от человека, а попытка
  // прочитать бинарный PDF как текст даёт «формат не распознан» — то есть отказ, указывающий не
  // на ту причину.
  if (looksLikePdf(bytes)) {
    if (!loadPdf) throw new Error('Разбор PDF на сервере не настроен')
    return parseManualPdf(await extractPdfPages(bytes, loadPdf), { account: '' }).items
  }
  return normalizeManualStatement(decodeUploadText(bytes), { account: '' })
}

/** base64 ↔ bytes without assuming a browser/Node global beyond what both provide.
 *  The ingest + worker run in Node (Buffer available); guarded for safety. */
function bytesToBase64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('base64')
}
function base64ToBytes(b64: string): Uint8Array {
  return new Uint8Array(Buffer.from(b64, 'base64'))
}
