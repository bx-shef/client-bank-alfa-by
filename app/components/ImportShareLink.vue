<script setup lang="ts">
import { nextTick, onUnmounted, ref } from 'vue'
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
const visible = ref(false)
const copied = ref(false)
let reset: ReturnType<typeof setTimeout> | undefined
onUnmounted(() => clearTimeout(reset))

async function copy() {
  if (!url) return
  clearTimeout(reset)
  copied.value = await copyToClipboard(url)
  if (copied.value) {
    feedback.value = 'Ссылка скопирована'
    reset = setTimeout(() => {
      copied.value = false
      feedback.value = ''
    }, 2000)
  } else {
    visible.value = true
    await nextTick()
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
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div class="min-w-0 flex-1 basis-72">
        <h2 class="font-semibold">
          Импорт для сотрудника
        </h2>
        <p
          v-if="url"
          class="mt-1 text-lg text-(--ui-color-base-3)"
        >
          Отправьте ссылку коллеге в личный чат. Для загрузки выписки ему нужен доступ к приложению.
        </p>
      </div>
      <B24FieldGroup
        v-if="url"
        no-split
        size="sm"
      >
        <B24Button
          color="air-secondary-accent"
          label="Скопировать ссылку"
          :icon="copied ? 'i-bx24-outline-circle-check' : 'i-bx24-outline-copy'"
          :b24ui="{ leadingIcon: [copied ? 'text-(--ui-color-accent-main-success)' : 'text-(--ui-btn-color)'] }"
          @click="copy"
        />
        <B24DropdownMenu
          :items="[{ label: visible ? 'Скрыть ссылку' : 'Показать ссылку', avatar: { icon: 'i-bx24-outline-link' }, onSelect: () => { visible = !visible } }]"
          :content="{ side: 'bottom', align: 'end', sideOffset: 4 }"
        >
          <B24Button
            color="air-secondary-accent"
            use-dropdown
            aria-label="Действия со ссылкой"
          />
        </B24DropdownMenu>
      </B24FieldGroup>
    </div>
    <template v-if="url">
      <input
        v-if="visible"
        ref="field"
        readonly
        :value="url"
        aria-label="Ссылка на загрузку выписки"
        class="mt-2 w-full min-w-0 rounded-md border border-(--ui-color-design-tinted-na-stroke) px-3 py-2 text-lg"
        @click="field?.select()"
      >
      <p
        role="status"
        :class="copied || !visible ? 'sr-only' : 'mt-1 text-lg'"
      >
        {{ feedback }}
      </p>
    </template>
    <p v-else>
      {{ code ? 'Не удалось определить адрес портала. Откройте приложение заново.' : 'Ссылка недоступна. Попросите администратора указать код приложения при сборке.' }}
    </p>
  </section>
</template>
