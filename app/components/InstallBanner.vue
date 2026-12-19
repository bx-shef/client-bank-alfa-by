<script setup lang="ts">
import { useB24 } from '~/composables/useB24'
import { useIsAdmin } from '~/composables/useIsAdmin'
import { collectionKey, guideComplete, guideTopics, guideVerified, installCall, missingCollection } from '~/utils/noteGuide'

defineProps<{ fromImport?: boolean }>()
const { getOrThrow } = useB24()
const { check, inPortal, isAdmin } = useIsAdmin()
const pending = ref(false)

onMounted(async () => {
  check()
  if (!inPortal.value) return
  try {
    const frame = getOrThrow()
    // Не загружаем остальные параметры приложения в кадр сотрудника.
    const keys = [collectionKey, ...Object.keys(guideTopics).map(key => 'cb_note_' + key)]
    const response = await frame.actions.v2.batch.make({
      calls: Object.fromEntries(keys.map(option => [option, { method: 'app.option.get', params: { option } }]))
    })
    const options = response.getData() as Record<string, unknown> | undefined
    if (!response.isSuccess || !options) return
    pending.value = isAdmin.value ? !await guideVerified(installCall(frame), options) : !guideComplete(options)
  } catch (error) {
    if (isAdmin.value && error instanceof Error && error.message === missingCollection) pending.value = true
    // Отказ чтения параметров не доказывает, что установка не завершена.
  }
})
</script>

<template>
  <B24Alert
    v-if="pending"
    color="air-primary-warning"
    orientation="vertical"
    title="Справка ещё не настроена"
    :description="isAdmin
      ? 'Добавьте инструкции по импорту в Базу знаний 2.0. Переустанавливать приложение не нужно.'
      : 'Администратор Битрикс24 может добавить инструкции в Базу знаний 2.0. Вы можете продолжать импорт выписок.'"
  >
    <template
      v-if="isAdmin"
      #actions
    >
      <B24Button
        color="air-primary"
        label="Завершить настройку"
        :to="fromImport ? '/finish-install?from=import' : '/finish-install'"
      />
    </template>
  </B24Alert>
</template>
