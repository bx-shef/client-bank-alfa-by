<script setup lang="ts">
import { useB24 } from '~/composables/useB24'
import { useIsAdmin } from '~/composables/useIsAdmin'
import { guideComplete, guideVerified, installCall } from '~/utils/noteGuide'

defineProps<{ fromImport?: boolean }>()
const { getOrThrow } = useB24()
const { check, inPortal, isAdmin } = useIsAdmin()
const pending = ref(false)

onMounted(async () => {
  check()
  if (!inPortal.value) return
  try {
    const call = installCall(getOrThrow())
    const options = await call('app.option.get', {})
    pending.value = isAdmin.value ? !await guideVerified(call, options) : !guideComplete(options)
  } catch {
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
