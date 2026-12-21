<script setup lang="ts">
import { ref } from 'vue'
import { frameAuth, frameAuthHeaders } from '~/composables/useFrameAuth'

const message = ref('')
const email = ref('')
const consent = ref(false)
const sending = ref(false)
const ticket = ref('')
const error = ref('')
let requestId = ''

async function send() {
  if (sending.value || !consent.value || !message.value.trim() || !email.value.trim()) return
  const auth = frameAuth()
  if (!auth) {
    error.value = 'Откройте приложение из Битрикс24.'
    return
  }
  error.value = ''
  sending.value = true
  try {
    requestId ||= crypto.randomUUID()
    const result = await $fetch<{ ticket: string }>('/api/bank-support', {
      method: 'POST', headers: frameAuthHeaders(auth), retry: 0,
      body: { id: requestId, message: message.value, email: email.value, consent: consent.value }
    })
    if (!result.ticket || !/^S-\d{6}-\d{4,}$/.test(result.ticket)) throw new Error()
    ticket.value = result.ticket
    requestId = ''
    message.value = email.value = ''
    consent.value = false
  } catch (e) {
    const status = (e as { status?: number }).status
    error.value = status === 429
      ? 'Достигнут лимит обращений. Повторите позже.'
      : status === 402
        ? 'Проверьте лицензию клиентской версии.'
        : status === 403
          ? 'Проверьте доступ к приложению на портале.'
          : status === 400
            ? 'Проверьте адрес и текст обращения.'
            : 'Не удалось подтвердить приём. Повторите отправку в этом окне.'
  } finally {
    sending.value = false
  }
}
</script>

<template>
  <details class="my-4 rounded-lg border border-gray-300 p-4">
    <summary class="cursor-pointer font-semibold">
      Написать в поддержку
    </summary>
    <div
      v-if="ticket"
      class="mt-3 space-y-3"
      role="status"
    >
      <p>Обращение {{ ticket }} принято. Сохраните номер для переписки.</p>
      <B24Button
        label="Новое обращение"
        @click="ticket = ''"
      />
    </div>
    <form
      v-else
      class="mt-3 max-w-2xl space-y-3"
      @submit.prevent="send"
    >
      <label class="block">Электронная почта для ответа
        <B24Input
          v-model="email"
          type="email"
          class="mt-1 w-full"
          required
          :maxlength="200"
          :disabled="sending"
        />
      </label>
      <label class="block">Что произошло?
        <B24Textarea
          v-model="message"
          required
          :rows="4"
          :maxlength="2000"
          class="mt-1 w-full"
          :disabled="sending"
          aria-describedby="support-warning"
        />
      </label>
      <p>Если форма недоступна, позвоните в поддержку по номеру +375 29 736-01-26.</p>
      <p id="support-warning">
        Не указывайте реквизиты, данные платежей, пароли и ключи. Выписки и журналы не прикладываются.
      </p>
      <B24Checkbox
        v-model="consent"
        :disabled="sending"
        label="Разрешаю передать на сервер лицензий разработчика текст обращения, почту, имя, фамилию, ID, роль, домен, идентификатор установки, версию и данные лицензии при её наличии для обработки обращения."
      />
      <p
        v-if="error"
        role="alert"
      >
        {{ error }}
      </p>
      <B24Button
        type="submit"
        label="Отправить обращение"
        :loading="sending"
        :disabled="sending || !consent || !message.trim() || !email.trim()"
      />
    </form>
  </details>
</template>
