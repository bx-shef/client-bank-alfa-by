import { describe, expect, it, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { ref } from 'vue'
import StatementUpload from '~/components/StatementUpload.vue'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import ImportPreviewTable from '~/components/ImportPreviewTable.vue'
import { decodeAndParse } from '~/utils/importUpload'
import { splitByDirection } from '~/utils/statement'

const fixture = (rel: string) => join(import.meta.dirname, '..', 'fixtures', rel)

/** Уронить файл в дропзону: компонент читает `dataTransfer.files`, другого входа у него нет. */
async function drop(wrapper: Awaited<ReturnType<typeof mountSuspended>>, name: string, bytes: Buffer) {
  const file = new File([new Uint8Array(bytes)], name, { type: 'text/plain' })
  await wrapper.find('[data-testid="dropzone"]').trigger('drop', { dataTransfer: { files: [file] } })
  // Разбор пакета уходит в макрозадачи (между файлами стоит yield) — даём им отработать.
  for (let i = 0; i < 5; i++) await new Promise(r => setTimeout(r))
  await wrapper.vm.$nextTick()
}

// Канал отзывов серверный — включаем мокой, иначе виджеты не рисуются и проверять нечего.
vi.mock('~/composables/useFeedback', () => ({
  useFeedback: () => ({
    enabled: ref(true),
    ensureEnabled: vi.fn(async () => {}),
    submit: vi.fn(async () => true),
    alreadyRated: () => false,
    rememberRated: () => {}
  })
}))

// Отправку в портал мокаем: шаг «Запись» обязан загораться только на УСПЕШНОМ ответе.
const submitFiles = vi.hoisted(() => vi.fn(async () => ({ ok: true, message: 'ok', batchIds: [] as string[] })))
vi.mock('~/composables/useImport', () => ({ useImport: () => ({ submitFiles }) }))

const currentStep = (w: Awaited<ReturnType<typeof mountSuspended>>) =>
  w.find('[data-testid="import-steps"] [aria-current="step"]').text()

// Render/wiring test. The parse itself (windows-1251 decode → operations, dedup,
// validation) is covered on real fixtures in tests/importUpload.test.ts; the
// drag-drop parse flow is verified visually (screenshots with a fixture file).
describe('StatementUpload', () => {
  it('renders the dropzone and pick button, no preview before any file', async () => {
    const wrapper = await mountSuspended(StatementUpload)
    expect(wrapper.find('[data-testid="dropzone"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="pick"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="file-input"]').exists()).toBe(true)
    // No results yet → no file list, no summary, no clear button.
    expect(wrapper.find('[data-testid="file-list"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="summary"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="clear"]').exists()).toBe(false)
  })

  // ⚠ #44: предпросмотр обязан показывать то, что ПОПАДЁТ В CRM. Первая редакция правки читала
  // настройки, но никто их не ЗАГРУЖАЛ — синглтон на фрейме `/import` свежий (форма настроек тут
  // не монтируется), поэтому `directions` навсегда оставались дефолтом, фильтр был мёртв, а строка
  // «Не будут загружены» не появлялась никогда. Проверяем именно ЗАПРОС настроек: тест, который
  // подсовывает значения в синглтон напрямую, обошёл бы отсутствующий `load()` и дал ложное зелёное.
  it('запрашивает настройки портала — иначе фильтр направлений мёртв (#44)', async () => {
    const { useChatSettings } = await import('~/composables/useChatSettings')
    const singleton = useChatSettings()
    const spy = vi.spyOn(singleton, 'load').mockResolvedValue(undefined)
    try {
      await mountSuspended(StatementUpload)
      expect(spy, 'без load() настройки остаются дефолтными и фильтр не работает').toHaveBeenCalled()
    } finally {
      spy.mockRestore()
    }
  })

  it('the file input accepts only .txt and allows multiple', async () => {
    const wrapper = await mountSuspended(StatementUpload)
    const input = wrapper.find('[data-testid="file-input"]')
    expect(input.attributes('accept')).toContain('.txt')
    expect(input.attributes('multiple')).toBeDefined()
  })

  it('без загрузок блок «Результат обработки» не рисуется, а восстановление ключей инертно', async () => {
    // `onMounted` поднимает ключи из sessionStorage (#417). Вне портала фрейм-токена нет, опрос
    // не идёт, и мусор в хранилище не должен ронять монтирование.
    sessionStorage.setItem('cba.import.batches', '{"не":"массив"}')
    const wrapper = await mountSuspended(StatementUpload)
    expect(wrapper.find('[data-testid="batch-results"]').exists()).toBe(false)
  })

  /**
   * ⚠ «Не удалось разобрать» обязано означать РОВНО «ни один файл не разобрался». Блок висел
   * `v-else-if` на предпросмотре, поэтому выписка целиком из выключенного настройкой направления
   * (#44) давала пустой предпросмотр — и приложение показывало предупреждение о формате рядом с
   * зелёным «разобрано: 2» и строкой «выключены расходы», отправляя человека чинить исправный
   * файл вместо настройки. Найдено владельцем на боевом портале.
   */
  it('выключенное направление — это не «не удалось разобрать» (#44)', async () => {
    const { useChatSettings } = await import('~/composables/useChatSettings')
    const singleton = useChatSettings()
    const spy = vi.spyOn(singleton, 'load').mockResolvedValue(undefined)
    const before = singleton.settings.chat.rules.directions
    singleton.settings.chat.rules.directions = ['credit'] // расходы выключены
    try {
      const wrapper = await mountSuspended(StatementUpload)
      await drop(wrapper, 'debits.txt', readFileSync(fixture('paritet/settlement-byn.txt')))

      // ⚠ Отсекло ВСЁ — значит это не примечание мелким шрифтом, а единственное объяснение пустого
      // экрана, и подано оно должно быть заметно (иначе «приложение молча съело файл»).
      const skipped = wrapper.find('[data-testid="skipped-by-direction"]')
      expect(skipped.exists(), 'пропуск по настройке обязан быть назван').toBe(true)
      expect(skipped.text(), 'случай «не поедет ничего» обязан звучать громче примечания').toContain('Записывать нечего')
      expect(skipped.text(), 'человеку надо сказать, ГДЕ это чинится').toContain('Уведомления в чат')

      expect(wrapper.find('[data-testid="all-failed"]').exists(), 'разобранный файл не «не удалось разобрать»').toBe(false)
      // ⚠ И не вторым сообщением рядом: «платежей в файле нет» здесь ЛОЖЬ — они есть, их отсекла
      // настройка, и два объяснения одного экрана спорили бы друг с другом.
      expect(wrapper.find('[data-testid="parsed-but-empty"]').exists(), 'причина одна и она уже названа').toBe(false)
    } finally {
      singleton.settings.chat.rules.directions = before
      spy.mockRestore()
    }
  })

  /**
   * ⚠ Правка развела «не разобрали» и «нечего показать», но между ними осталась третья дыра
   * (находка ревью): файл ПРОЧИТАН, операций в нём ноль, настройка ни при чём — и экран молчал,
   * оставляя один бейдж «разобрано: 0». Это то же прочтение «файл пропал», полученное с другой
   * стороны, поэтому случай назван вслух отдельной веткой.
   */
  it('прочитали, а платежей нет — говорим об этом, а не молчим', async () => {
    const wrapper = await mountSuspended(StatementUpload)
    const empty = '1CClientBankExchange\r\nВерсияФормата=1.03\r\nКодировка=Windows\r\nКонецФайла\r\n'
    await drop(wrapper, 'empty.txt', Buffer.from(empty, 'latin1'))

    expect(wrapper.find('[data-testid="parsed-but-empty"]').exists(), 'пустая выписка обязана объясниться').toBe(true)
    expect(wrapper.find('[data-testid="all-failed"]').exists(), 'формат-то как раз понят').toBe(false)
  })

  it('нераспознанный формат называет строка файла — общего алерта нет (#796)', async () => {
    const wrapper = await mountSuspended(StatementUpload)
    await drop(wrapper, 'garbage.txt', Buffer.from('это не выписка\nвообще\n', 'utf8'))
    expect(wrapper.find('[data-testid="all-failed"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="file-list"]').text()).toContain('garbage.txt')
  })

  it('шаги: Файлы → Проверка → Запись только после успешной отправки (#796)', async () => {
    const wrapper = await mountSuspended(StatementUpload)
    expect(currentStep(wrapper)).toContain('Файлы')
    await drop(wrapper, 'alfa.txt', readFileSync(fixture('client-bank/demo-type4-alfa.txt')))
    expect(currentStep(wrapper)).toContain('Проверка')
    await wrapper.find('[data-testid="write-crm"]').trigger('click')
    for (let i = 0; i < 3; i++) await new Promise(r => setTimeout(r))
    expect(submitFiles).toHaveBeenCalled()
    expect(currentStep(wrapper)).toContain('Запись')
    expect(wrapper.find('[data-testid="write-crm"]').attributes('disabled'), 'повторная отправка после успеха не нужна').toBeDefined()
  })

  it('чипы считают направления, список следует фильтру, кнопка — всегда полный итог (#796)', async () => {
    const bytes = readFileSync(fixture('paritet/settlement-rub.txt'))
    const { credits, debits } = splitByDirection(decodeAndParse(bytes))
    const total = credits.length + debits.length
    expect(credits.length && debits.length, 'фикстуре нужны оба направления').toBeTruthy()

    const wrapper = await mountSuspended(StatementUpload)
    await drop(wrapper, 'paritet.txt', bytes)
    const chip = (label: string) => wrapper.findAll('button').find(b => b.text().startsWith(label))!
    expect(chip('Приходы').text()).toBe(`Приходы (${credits.length})`)
    expect(chip('Расходы').text()).toBe(`Расходы (${debits.length})`)
    const rows = () => (wrapper.findComponent(ImportPreviewTable).props('items') as unknown[]).length

    await chip('Приходы').trigger('click')
    expect(rows()).toBe(credits.length)
    const write = wrapper.find('[data-testid="write-crm"]')
    expect(write.text(), 'уходит файл целиком, а не отфильтрованное').toContain(String(total))
    expect(write.attributes('aria-label')).toMatch(new RegExp(`^Записать в CRM: ${total} операци`))
    await chip('Расходы').trigger('click')
    expect(rows()).toBe(debits.length)
    await chip('Все').trigger('click')
    expect(rows()).toBe(total)

    // Опознания в предпросмотре нет — и фильтра по нему тоже.
    expect(wrapper.text()).not.toContain('найдена')
    expect(wrapper.text()).not.toContain('не опознана')
  })

  it('без разбора и без итога виджетов отзыва нет — спрашивать не о чем (#499)', async () => {
    // Виджет «разбор» появляется только когда что-то разобралось, виджет «загрузка» — только когда
    // карточка итога вообще есть. Пустой экран не должен спрашивать «результат помог?».
    sessionStorage.removeItem('cba.import.batches')
    const wrapper = await mountSuspended(StatementUpload)
    expect(wrapper.findAllComponents({ name: 'FeedbackWidget' })).toHaveLength(0)
  })

  it('плитки итогов вместо графика, ✕ убирает файл из выборки (#807)', async () => {
    const bytes = readFileSync(fixture('paritet/settlement-rub.txt'))
    const wrapper = await mountSuspended(StatementUpload)
    await drop(wrapper, 'paritet.txt', bytes)
    expect(wrapper.find('[data-testid="import-tiles"]').exists()).toBe(true)
    expect(wrapper.findComponent({ name: 'ImportStatsChart' }).exists(), 'график живёт на /app').toBe(false)
    const rowCount = wrapper.findAll('[data-testid="preview-row"]').length
    expect(rowCount).toBeGreaterThan(0)
    expect(rowCount).toBeLessThanOrEqual(20)
    await wrapper.find('[data-testid="remove-file"]').trigger('click')
    await wrapper.vm.$nextTick()
    expect(wrapper.find('[data-testid="file-list"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="write-crm"]').exists()).toBe(false)
  })

  it('✕ во втором файле: в CRM уходит только оставшийся; ✕ гаснет на отправке и после успеха (#807)', async () => {
    const wrapper = await mountSuspended(StatementUpload)
    const files = [
      new File([new Uint8Array(readFileSync(fixture('paritet/settlement-rub.txt')))], 'a.txt', { type: 'text/plain' }),
      new File([new Uint8Array(readFileSync(fixture('client-bank/demo-type4-alfa.txt')))], 'b.txt', { type: 'text/plain' })
    ]
    await wrapper.find('[data-testid="dropzone"]').trigger('drop', { dataTransfer: { files } })
    for (let i = 0; i < 8; i++) await new Promise(r => setTimeout(r))
    await wrapper.vm.$nextTick()
    expect(wrapper.findAll('[data-testid="remove-file"]')).toHaveLength(2)
    await wrapper.findAll('[data-testid="remove-file"]')[0]!.trigger('click')
    await wrapper.vm.$nextTick()
    expect(wrapper.find('[data-testid="file-list"]').text()).toContain('b.txt')
    expect(wrapper.find('[data-testid="file-list"]').text()).not.toContain('a.txt')

    let release!: () => void
    submitFiles.mockImplementationOnce(() => new Promise((res) => {
      release = () => res({ ok: true, message: 'ok', batchIds: [] })
    }))
    submitFiles.mockClear()
    await wrapper.find('[data-testid="write-crm"]').trigger('click')
    await wrapper.vm.$nextTick()
    const sent = (submitFiles.mock.calls[0] as unknown as [File[]])[0]
    expect(sent.map(f => f.name)).toEqual(['b.txt'])
    expect(wrapper.find('[data-testid="remove-file"]').attributes('disabled'), 'на отправке').toBeDefined()
    release()
    for (let i = 0; i < 3; i++) await new Promise(r => setTimeout(r))
    await wrapper.vm.$nextTick()
    expect(wrapper.find('[data-testid="remove-file"]').attributes('disabled'), 'после успеха').toBeDefined()
  })

  it('пагинация предпросмотра: >20 строк — вторая страница, фильтр сбрасывает на первую (#807)', async () => {
    const items = Array.from({ length: 25 }, (_, n) => ({
      account: 'BY00TEST', docId: String(n), direction: n % 2 ? 'debit' : 'credit', amount: n + 1,
      currency: 'BYN', purpose: `p${n}`, counterparty: { name: `C${n}`, account: '' }, acceptDate: '2026-01-01'
    }))
    const wrapper = await mountSuspended(ImportPreviewTable, { props: { items } as never })
    expect(wrapper.findAll('[data-testid="preview-row"]')).toHaveLength(20)
    expect(wrapper.find('[data-testid="preview-range"]').text()).toBe('1–20 из 25')
    const next = wrapper.findAll('button').find(b => b.text() === '2')!
    await next.trigger('click')
    await wrapper.vm.$nextTick()
    expect(wrapper.findAll('[data-testid="preview-row"]')).toHaveLength(5)
    await wrapper.setProps({ items: items.slice(0, 22) } as never)
    expect(wrapper.find('[data-testid="preview-range"]').text()).toBe('1–20 из 22')
  })
})
