import { afterEach, describe, expect, it } from 'vitest'
import { nextTick } from 'vue'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import ActivitySettingsCard from '~/components/settings/ActivitySettingsCard.vue'
import { useChatSettings } from '~/composables/useChatSettings'
import { defaultActivitySettings } from '~/utils/settings'

// Карточка «Дело по операции» (#843): ответственный и состояние дела.
describe('ActivitySettingsCard', () => {
  afterEach(() => {
    useChatSettings().settings.activity = defaultActivitySettings()
  })

  it('по умолчанию — ответственный компании, поле сотрудника скрыто', async () => {
    const wrapper = await mountSuspended(ActivitySettingsCard)
    expect(wrapper.text()).toContain('Дело по операции')
    expect(wrapper.find('[data-testid="activity-pick-user"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="activity-state"]').exists()).toBe(true)
  })

  it('режим «сотрудник» показывает выбранного по имени, без имени — по id', async () => {
    const { settings } = useChatSettings()
    settings.activity = { responsibleMode: 'user', responsibleUserId: 17, responsibleUserName: 'Вася', completed: false }
    const wrapper = await mountSuspended(ActivitySettingsCard)
    expect(wrapper.find('[data-testid="activity-responsible-user"]').text()).toContain('Вася')
    delete settings.activity.responsibleUserName
    await nextTick()
    expect(wrapper.find('[data-testid="activity-responsible-user"]').text()).toContain('id 17')
  })

  it('режим «сотрудник» без выбора честно говорит, что пока — ответственный компании', async () => {
    useChatSettings().settings.activity = { responsibleMode: 'user', responsibleUserId: null, completed: false }
    const wrapper = await mountSuspended(ActivitySettingsCard)
    expect(wrapper.find('[data-testid="activity-responsible-user"]').text()).toContain('Не выбран')
  })
})
