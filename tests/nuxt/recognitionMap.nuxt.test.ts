import { describe, expect, it } from 'vitest'
import { reactive } from 'vue'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { IDENTIFIER_KIND_LABELS, MATRIX_PRESETS } from '~/utils/recognitionKinds'
import RecognitionMap from '~/components/RecognitionMap.vue'
import type { RecognitionSettings } from '~/utils/settings'

// Render/wiring test for the «карта сопоставления» editor. The recognition itself is covered
// in tests/purposeMatch.test.ts; here we check the form binds to the reactive model, adds/removes
// matrices, and the live preview runs the real recognizer.
function model(over: Partial<RecognitionSettings> = {}): RecognitionSettings {
  return reactive<RecognitionSettings>({ alphabet: 'cyrillic', matrices: [], configFields: {}, ...over })
}

describe('RecognitionMap', () => {
  it('renders the card, alphabet select, empty-state, add button and config-field rows', async () => {
    const wrapper = await mountSuspended(RecognitionMap, { props: { modelValue: model() } })
    expect(wrapper.find('[data-testid="recognition-map"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="recognition-alphabet"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="recognition-empty"]').exists()).toBe(true) // no matrices yet
    expect(wrapper.find('[data-testid="matrix-add"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="config-field-smart-entity"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="config-field-deal-field"]').exists()).toBe(true)
  })

  it('«Добавить матрицу» pushes a row into the model', async () => {
    const m = model()
    const wrapper = await mountSuspended(RecognitionMap, { props: { modelValue: m } })
    expect(wrapper.findAll('[data-testid="matrix-row"]')).toHaveLength(0)
    await wrapper.find('[data-testid="matrix-add"]').trigger('click')
    expect(m.matrices).toHaveLength(1)
    expect(wrapper.findAll('[data-testid="matrix-row"]')).toHaveLength(1)
  })

  it('remove drops the matrix from the model', async () => {
    const m = model({ matrices: [{ mask: 'СЧ-dddd', kind: 'invoice-number' }] })
    const wrapper = await mountSuspended(RecognitionMap, { props: { modelValue: m } })
    expect(wrapper.findAll('[data-testid="matrix-row"]')).toHaveLength(1)
    await wrapper.find('[data-testid="matrix-remove"]').trigger('click')
    expect(m.matrices).toHaveLength(0)
  })

  it('config field persists on input and CLEARS the key on blank (delete-on-blank)', async () => {
    const m = model()
    const wrapper = await mountSuspended(RecognitionMap, { props: { modelValue: m } })
    const input = wrapper.find('[data-testid="config-field-smart-entity"]')
    await input.setValue('1044')
    expect(m.configFields['smart-entity']).toBe('1044')
    // Blank ⇒ key removed entirely (resolver reads a missing key as "not configured").
    await input.setValue('   ')
    expect('smart-entity' in m.configFields).toBe(false)
  })

  it('a blank matrix note is stored as undefined, not an empty string', async () => {
    const m = model({ matrices: [{ mask: 'СЧ-dddd', kind: 'invoice-number', note: 'старый' }] })
    const wrapper = await mountSuspended(RecognitionMap, { props: { modelValue: m } })
    await wrapper.find('[aria-label="Комментарий"]').setValue('   ')
    expect(m.matrices[0]!.note).toBeUndefined()
  })

  it('live preview runs the real recognizer over the test purpose', async () => {
    const m = model({ matrices: [{ mask: 'СЧ-dddd', kind: 'invoice-number' }] })
    const wrapper = await mountSuspended(RecognitionMap, { props: { modelValue: m } })
    await wrapper.find('[data-testid="recognition-preview-input"]').setValue('Оплата по счёту СЧ-1042')
    const out = wrapper.find('[data-testid="recognition-preview-out"]')
    expect(out.text()).toContain('СЧ-1042')
  })

  it('«Добавить типовые» пушит пресеты В МОДЕЛЬ, подтверждает и больше не добавляет (#421)', async () => {
    // Мутация должна дойти до родительской модели (компонент правит `defineModel`), иначе шаблоны
    // «добавились» бы только на экране и пропали при сохранении.
    const m = model()
    const wrapper = await mountSuspended(RecognitionMap, { props: { modelValue: m } })
    await wrapper.find('[data-testid="matrix-presets"]').trigger('click')
    expect(m.matrices).toHaveLength(MATRIX_PRESETS.length)
    expect(wrapper.findAll('[data-testid="matrix-row"]')).toHaveLength(MATRIX_PRESETS.length)
    // Без явного подтверждения клик выглядит как «кнопка изменилась, и всё».
    expect(wrapper.find('[data-testid="matrix-presets-added"]').exists()).toBe(true)
    // Повторный клик не задвоил бы маски — кнопка выключена и говорит почему.
    expect(wrapper.find('[data-testid="matrix-presets"]').attributes('disabled')).toBeDefined()
    expect(wrapper.find('[data-testid="matrix-presets"]').text()).toContain('уже добавлены')
  })
})

describe('RecognitionMap: маски таблицей (#798)', () => {
  it('строки — в таблице с подписью, вид сущности показан по-русски, а не кодом', async () => {
    const wrapper = await mountSuspended(RecognitionMap, { props: { modelValue: model({ matrices: [{ mask: 'СЧ-d+', kind: 'invoice-number' }] }) } })
    const table = wrapper.find('[data-testid="matrix-table"]')
    expect(table.exists()).toBe(true)
    expect(table.find('caption').text()).toContain('Маски номеров')
    expect(table.findAll('[data-testid="matrix-row"]')).toHaveLength(1)
    const kind = table.find('[data-testid="matrix-kind"]').text()
    expect(kind).toContain(IDENTIFIER_KIND_LABELS['invoice-number'])
    expect(kind).not.toContain('invoice-number')
  })
})

describe('RecognitionMap: колонка «поле» и «Дополнительно» (#811)', () => {
  it('маска, которой не хватает поля, раскрывает «Дополнительно» и подсвечивает «не задано»', async () => {
    const recognition = model({ matrices: [{ mask: 'Д-d+', kind: 'deal-field' }] })
    const w = await mountSuspended(RecognitionMap, { props: { modelValue: recognition } })
    expect(w.find('[data-testid="matrix-field"]').text()).toBe('не задано')
    expect(w.find('[data-testid="recognition-advanced"]').attributes('open')).toBeDefined()
  })
  it('без нужды в полях «Дополнительно» свёрнуто, а поле — значением', async () => {
    const recognition = model({ matrices: [{ mask: 'Д-d+', kind: 'deal-field' }], configFields: { 'deal-field': 'UF_CRM_NUM' } })
    const w = await mountSuspended(RecognitionMap, { props: { modelValue: recognition } })
    expect(w.find('[data-testid="matrix-field"]').text()).toBe('UF_CRM_NUM')
    expect(w.find('[data-testid="recognition-advanced"]').attributes('open')).toBeUndefined()
  })
})
