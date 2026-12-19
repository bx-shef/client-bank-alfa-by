<script setup lang="ts">
import { computed, ref } from 'vue'
import { useB24 } from '~/composables/useB24'
import { useChatSettings } from '~/composables/useChatSettings'
import { portalUserId } from '~/utils/portalUser'

// Дело по операции (решение владельца 2026-12-01, #843): кто ответственный и открыто ли дело.
// ⚠ Сервер коэрсит блок сам (`cleanActivitySettings`): режим «сотрудник» без id сохранится как
// «ответственный за компанию» — поэтому без выбранного сотрудника интерфейс прямо об этом говорит.

const { settings } = useChatSettings()
const b24 = useB24()
const pickError = ref('')

const modeItems = [
  { label: 'Ответственный за компанию', value: 'company' },
  { label: 'Выбранный сотрудник', value: 'user' }
]
const modeModel = computed<string>({
  get: () => settings.activity.responsibleMode,
  set: (v) => { settings.activity.responsibleMode = v === 'user' ? 'user' : 'company' }
})
const userLabel = computed(() => {
  const a = settings.activity
  if (a.responsibleUserId === null) return ''
  return a.responsibleUserName ? `${a.responsibleUserName} (id ${a.responsibleUserId})` : `Сотрудник id ${a.responsibleUserId}`
})
const stateModel = computed<string>({
  get: () => (settings.activity.completed ? 'closed' : 'open'),
  set: (v) => { settings.activity.completed = v === 'closed' }
})

async function pickUser() {
  pickError.value = ''
  try {
    await b24.init()
    const frame = b24.get()
    if (!frame) {
      pickError.value = 'Выбор сотрудника доступен только внутри портала Bitrix24'
      return
    }
    const selected = await frame.dialog.selectUser()
    if (!selected) return
    const id = portalUserId(selected.id)
    if (id === null) {
      pickError.value = 'Портал вернул непригодный id сотрудника'
      return
    }
    settings.activity.responsibleUserId = id
    const name = String(selected.name ?? '').trim()
    if (name) settings.activity.responsibleUserName = name
    else delete settings.activity.responsibleUserName
  } catch (e) {
    pickError.value = e instanceof Error ? e.message : 'Не удалось открыть выбор сотрудника'
  }
}
</script>

<template>
  <div data-testid="activity-settings">
    <SettingsGroup
      title="Дело по операции"
      hint="На каждую операцию выписки приложение создаёт дело в компании. Настройки действуют на будущие дела."
    >
      <SettingsRow
        label="Ответственный"
        description="По умолчанию — ответственный за компанию, в которую пишется дело."
      >
        <B24RadioGroup
          v-model="modeModel"
          :items="modeItems"
          data-testid="activity-responsible-mode"
        />
      </SettingsRow>
      <SettingsRow
        v-if="settings.activity.responsibleMode === 'user'"
        label="Сотрудник"
        description="Ставится ответственным на все дела."
      >
        <div class="space-y-2">
          <p
            class="text-lg"
            data-testid="activity-responsible-user"
          >
            {{ userLabel || 'Не выбран — пока будет ответственный за компанию' }}
          </p>
          <B24Button
            :label="userLabel ? 'Выбрать другого' : 'Выбрать сотрудника'"
            color="air-secondary-accent"
            size="sm"
            class="min-h-11 sm:min-h-0"
            data-testid="activity-pick-user"
            @click="pickUser"
          />
          <p
            v-if="pickError"
            class="text-base text-(--tai-danger)"
            role="alert"
          >
            {{ pickError }}
          </p>
        </div>
      </SettingsRow>
      <SettingsRow
        label="Состояние дела"
        description="Открытое дело висит в текущих делах и напоминает о платеже; закрытое — только запись в истории."
      >
        <B24RadioGroup
          v-model="stateModel"
          :items="[{ label: 'Открытое', value: 'open' }, { label: 'Закрытое', value: 'closed' }]"
          data-testid="activity-state"
        />
      </SettingsRow>
    </SettingsGroup>
  </div>
</template>
