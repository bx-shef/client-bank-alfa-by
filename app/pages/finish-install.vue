<script setup lang="ts">
import { useB24 } from '~/composables/useB24'
import { useIsAdmin } from '~/composables/useIsAdmin'
import { finishGuide, GUIDE_NAME } from '~/utils/installGuide'
import { collectionKey, guideVerified, installCall, missingCollection } from '~/utils/noteGuide'
import { pageTitle } from '~/utils/landing'

definePageMeta({ layout: 'portal' })
useHead({
  title: pageTitle('Завершение настройки'),
  meta: [{ name: 'robots', content: 'noindex, nofollow' }]
})

const b24 = useB24()
const route = useRoute()
const { check, inPortal, isAdmin } = useIsAdmin()
const state = ref<'checking' | 'denied' | 'ready' | 'working' | 'done' | 'error'>('checking')
const noBinding = ref(true)
const errorText = ref('')
const fromImport = computed(() => route.query.from === 'import')

function fail(error: unknown) {
  const code = error instanceof Error ? error.message : ''
  if (code === 'admin') {
    state.value = 'denied'
    return
  }
  if (code === missingCollection) {
    errorText.value = 'Битрикс24 не нашёл привязанную базу. Проверьте её наличие и права доступа с поддержкой. Приложение не создаст вторую базу.'
    state.value = 'error'
    return
  }
  errorText.value = code === 'note-scope'
    ? 'В настройках прав приложения Битрикс24 разрешите доступ к Базе знаний 2.0 (note). Сохраните изменения и снова откройте приложение.'
    : code === 'check-collection'
      ? 'Не удалось подтвердить создание базы. Проверьте, появилась ли она на портале, и обратитесь в поддержку для сверки. Повторно создавать базу не будем.'
      : 'Проверьте доступ приложения к Базе знаний 2.0 и ваши права на редактирование. Повторите попытку. Если ошибка останется, обратитесь в поддержку.'
  state.value = 'error'
}

onMounted(async () => {
  try {
    await b24.init()
    await nextTick()
    check()
    if (!inPortal.value || !isAdmin.value) {
      state.value = 'denied'
      return
    }
    const call = installCall(b24.getOrThrow())
    if ((await call('profile', {})).ADMIN !== true) throw new Error('admin')
    const options = await call('app.option.get', {})
    noBinding.value = !(collectionKey in options) || options[collectionKey] === 'retry'
    if (options[collectionKey] === 'creating') throw new Error('check-collection')
    state.value = await guideVerified(call, options) ? 'done' : 'ready'
  } catch (error) {
    fail(error)
  }
})

async function finish() {
  if (state.value !== 'ready' && state.value !== 'error') return
  state.value = 'working'
  try {
    check()
    if (!inPortal.value || !isAdmin.value) throw new Error('admin')
    const frame = b24.getOrThrow()
    const auth = frame.auth.getAuthData()
    if (!auth || !auth.domain) throw new Error('auth')
    await finishGuide(auth.domain, installCall(frame))
    state.value = 'done'
  } catch (error) {
    fail(error)
  }
}
</script>

<template>
  <InPortalGate>
    <main class="mx-auto flex max-w-3xl flex-col gap-5 px-4 py-6">
      <h1 class="text-2xl font-semibold">
        Завершение настройки
      </h1>
      <div aria-live="polite">
        <p v-if="state === 'checking'">
          Проверяем права и состояние справки…
        </p>
        <B24Alert
          v-else-if="state === 'denied' || !isAdmin"
          color="air-primary-warning"
          title="Настройка доступна администратору Битрикс24"
          description="Попросите администратора завершить настройку справки. Импорт выписок остаётся доступным."
        />
        <B24Card v-else-if="state === 'done'">
          <div class="space-y-4">
            <B24Alert
              color="air-primary-success"
              title="Справка настроена"
              :description="`Проверьте, что сотрудники могут читать базу «${GUIDE_NAME}». Права доступа не менялись.`"
            />
            <HelpLink label="Открыть справку" />
          </div>
        </B24Card>
        <B24Card v-else>
          <div class="space-y-4">
            <h2 class="text-xl font-semibold">
              База знаний 2.0
            </h2>
            <p>В базе «{{ GUIDE_NAME }}» появятся четыре инструкции по загрузке выписок, подключению банков, поиску платежей и решению проблем.</p>
            <p>Сохраним ваши правки в статьях. Подключения банков, настройки CRM и лицензия останутся без изменений.</p>
            <p v-if="noBinding && state !== 'working'">
              Перед запуском проверьте список баз на портале. Если «{{ GUIDE_NAME }}» уже есть, обратитесь в поддержку для привязки существующей базы.
            </p>
            <p>Запускайте настройку с одного устройства. Дождитесь завершения, прежде чем закрыть окно.</p>
            <B24Alert
              v-if="state === 'error'"
              color="air-primary-alert"
              title="Не удалось завершить настройку"
              :description="errorText"
            />
            <B24Button
              color="air-primary"
              :label="state === 'working' ? 'Настраиваем справку…' : state === 'error' ? 'Повторить проверку' : 'Добавить справку'"
              :loading="state === 'working'"
              :disabled="state === 'working'"
              @click="finish"
            />
          </div>
        </B24Card>
      </div>
      <B24Button
        v-if="state !== 'working'"
        class="self-start"
        color="air-tertiary-no-accent"
        icon="i-bx24-outline-arrow-left-m"
        :to="fromImport ? '/import' : '/app'"
        :label="fromImport ? 'К загрузке выписки' : 'К сводке операций'"
      />
    </main>
  </InPortalGate>
</template>
