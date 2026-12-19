<script setup lang="ts">
import { frameAuth, frameAuthHeaders } from '~/composables/useFrameAuth'

interface Status {
  domain: string
  version: string
  configured: boolean
  renewable?: boolean
  damaged?: boolean
  active: boolean
  expires: number | null
  until: number | null
  accepted: string
  at: number | null
  pending: boolean
  required: boolean
}
const state = ref<Status>()
const busy = ref(false)
const key = ref('')
const accepted = ref(false)
const replacing = ref(false)
const error = ref('')
const toast = useToast()
const messages: Record<string, string> = {
  configuration: 'Проверьте домен портала и режим лицензирования на сервере приложения.',
  bound_elsewhere: 'Ключ привязан к другому порталу. Для переноса обратитесь в поддержку.',
  eula_version: 'Редакция соглашения изменилась. Обновите сведения и прочитайте новую редакцию.',
  expired: 'Срок лицензии истёк. Обратитесь за продлением.',
  revoked: 'Лицензия отозвана. Обратитесь в поддержку.',
  invalid: 'Проверьте ключ. Нужен ключ для shef.bankimport.'
}
const date = (seconds: number) => new Date(seconds * 1000).toLocaleDateString('ru-RU')
const needsKey = computed(() => !state.value?.configured || replacing.value)

function reset() {
  accepted.value = false
  key.value = ''
  replacing.value = false
  error.value = ''
}

async function run(action: 'status' | 'activate' | 'accept' | 'renew') {
  if (busy.value) return
  const auth = frameAuth()
  if (!auth) {
    error.value = 'Откройте настройки из Битрикс24 под учётной записью администратора.'
    return
  }
  const write = action === 'activate' || action === 'accept'
  if (write && (!accepted.value || !state.value?.version || (action === 'activate' && !key.value.trim()))) return
  busy.value = true
  error.value = ''
  try {
    const result = await $fetch<Status & { error?: string }>('/api/bank-license', {
      method: 'POST', headers: frameAuthHeaders(auth), retry: 0,
      body: { action, ...(write ? { accepted: true, version: state.value?.version } : {}),
        ...(action === 'activate' ? { key: key.value.trim() } : {}) }
    })
    if (result.error) {
      error.value = messages[result.error] || 'Не удалось подтвердить лицензию. Обновите сведения и попробуйте снова.'
      return
    }
    state.value = result
    reset()
    if (write) toast.add({ title: action === 'activate' ? 'Лицензия активирована' : 'Соглашение принято' })
  } catch (e) {
    error.value = (e as { status?: number }).status === 429 ? 'Слишком много попыток. Повторите через минуту.' : 'Нет доступа к лицензии. Проверьте права администратора и соединение с сервером.'
  } finally {
    busy.value = false
    accepted.value = false
    key.value = ''
    if (error.value) toast.add({ title: error.value })
  }
}
onMounted(() => run('status'))
</script>

<template>
  <div class="min-w-0 max-w-3xl space-y-4">
    <B24Card v-if="state">
      <div class="space-y-3">
        <ProseH3>{{ state.active ? 'Лицензия действует' : state.configured ? 'Лицензия не подтверждена' : 'Лицензия не активирована' }}</ProseH3>
        <p class="break-all">
          shef.bankimport · {{ state.domain }}
        </p>
        <p v-if="state.expires">
          Срок лицензии до {{ date(state.expires) }}
        </p>
        <p v-if="state.until">
          Сертификат действует до {{ date(state.until) }}. Обновляется автоматически при работе приложения.
        </p>
        <p v-if="state.accepted">
          Принята редакция от {{ state.accepted }}<span v-if="state.at">. Дата принятия — {{ date(state.at / 1000) }}</span>.
        </p>
        <p v-if="state.damaged">
          Прежняя привязка недоступна. Проверьте домен и повторно активируйте ключ. При переезде сначала согласуйте перенос с поддержкой.
        </p>
        <p v-else-if="!state.required">
          Сейчас импорт доступен без ключа. После активации для импорта потребуется действующая лицензия.
        </p>
        <p v-else-if="!state.active">
          Для импорта нужна действующая лицензия.
        </p>
        <a
          class="underline"
          href="https://license.bx-shef.by/eula/shef.bankimport"
          target="_blank"
          rel="noopener noreferrer"
        >Лицензионное соглашение{{ state.version ? ' от ' + state.version : '' }} ↗</a>
        <B24Button
          v-if="state.configured && !replacing"
          class="block"
          label="Сменить ключ"
          :disabled="busy"
          @click="reset(); replacing = true"
        />
      </div>
    </B24Card>
    <p
      v-if="error"
      role="alert"
    >
      {{ error }}
    </p>
    <p v-if="state && !state.version">
      Не удалось получить редакцию соглашения. Повторите запрос позже.
    </p>
    <B24Card v-else-if="state && (needsKey || state.pending)">
      <div
        class="space-y-4"
      >
        <B24FormField
          v-if="needsKey"
          label="Лицензионный ключ"
        >
          <B24Input
            v-model="key"
            type="password"
            autocomplete="off"
            class="w-full"
            :maxlength="256"
            :disabled="busy"
            @keydown.enter.prevent="run('activate')"
          />
        </B24FormField>
        <p v-else>
          Вышла новая редакция соглашения. Прочитайте её перед подтверждением.
        </p>
        <p>На сервер лицензий передаются ключ, домен портала, отпечаток установки, версия приложения, номер редакции и ваш идентификатор администратора. Выписки не передаются.</p>
        <B24Checkbox
          v-model="accepted"
          :disabled="busy"
          :label="'Принимаю лицензионное соглашение от ' + state.version + ' для портала ' + state.domain"
        />
        <div class="flex flex-wrap gap-2">
          <B24Button
            type="button"
            color="air-primary"
            :disabled="busy || !accepted || (needsKey && !key.trim())"
            :label="needsKey ? 'Активировать лицензию' : 'Принять новую редакцию'"
            @click="run(needsKey ? 'activate' : 'accept')"
          />
          <B24Button
            v-if="replacing"
            type="button"
            label="Отмена"
            :disabled="busy"
            @click="reset"
          />
        </div>
      </div>
    </B24Card>
    <B24Button
      color="air-tertiary"
      :loading="busy"
      :label="state?.renewable ? 'Обновить сертификат' : 'Обновить сведения'"
      @click="run(state?.renewable ? 'renew' : 'status')"
    />
  </div>
</template>
