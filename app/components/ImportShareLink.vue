<script setup lang="ts">
import { ref } from 'vue'
import { APP_SLIDER_PLACE_IMPORT, APP_URI_PLACE_PARAM } from '~/config/b24'
import { useAppCode } from '~/composables/useAppCode'
import { frameAuth } from '~/composables/useFrameAuth'
import { buildAppUriLink } from '~/utils/appUriLink'
import { copyToClipboard } from '~/utils/clipboard'

// Компонент монтируется после рукопожатия. Ссылка открывается под учётной записью получателя.
const domain = frameAuth()?.domain ?? ''
const code = useAppCode()
const url = buildAppUriLink(domain, code ?? '', { [APP_URI_PLACE_PARAM]: APP_SLIDER_PLACE_IMPORT })
const feedback = ref('')
const field = ref<HTMLInputElement>()
async function copy() {
  if (!url) return
  if (await copyToClipboard(url)) {
    feedback.value = 'Ссылка скопирована'
  } else {
    field.value?.select()
    feedback.value = 'Скопируйте выделенную ссылку вручную'
  }
}
</script>

<template>
  <section
    class="my-3 min-w-0 rounded-lg border border-(--ui-color-design-tinted-na-stroke) p-4"
    data-testid="import-share"
  >
    <h2 class="font-semibold">
      Ссылка на импорт для сотрудника
    </h2>
    <template v-if="url">
      <p class="my-2 text-sm text-(--ui-color-base-3)">
        Отправьте ссылку коллеге в личный чат. Он откроет загрузку выписки под своей учётной записью Битрикс24. Нужен доступ к приложению.
      </p>
      <div class="flex flex-col gap-2 sm:flex-row">
        <input
          ref="field"
          readonly
          :value="url"
          aria-label="Ссылка на загрузку выписки"
          class="min-w-0 flex-1 rounded-md border border-(--ui-color-design-tinted-na-stroke) px-3 py-2 text-sm"
          @click="field?.select()"
        >
        <B24Button
          color="air-secondary-accent"
          label="Скопировать ссылку"
          @click="copy"
        />
      </div>
      <p role="status">
        {{ feedback }}
      </p>
    </template>
    <p v-else>
      {{ code ? 'Не удалось определить адрес портала. Откройте приложение заново.' : 'Ссылка недоступна. Попросите администратора указать код приложения при сборке.' }}
    </p>
  </section>
</template>
