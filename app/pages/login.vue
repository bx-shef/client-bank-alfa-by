<script setup lang="ts">
// Operator login page (public, outside Bitrix24). Posts credentials to
// /api/auth/login; on success the server sets a signed HttpOnly session cookie and
// we return to `?redirect=` (default /queues). On b24ui so it themes with the rest
// (light/dark). Ported from the Procure AI auth model. See docs/AUTH.md.
import { pageTitle } from '~/utils/landing'

// `operator` layout wraps the page in <B24App> → b24ui components + colorMode (light/dark) work.
definePageMeta({ layout: 'operator' })

const route = useRoute()
const { login } = useAuth()

// Tab title from the single source (pageTitle → "<section> — <app name>").
useHead({
  title: pageTitle('Вход'),
  meta: [{ name: 'robots', content: 'noindex, nofollow' }]
})

const user = ref('operator')
const password = ref('')
const error = ref('')
const busy = ref(false)

const redirect = computed(() => safeRedirect(route.query.redirect))

async function submit() {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    await login(user.value, password.value)
    await navigateTo(redirect.value)
  } catch (e) {
    // Status → message mapping is pure and unit-tested in app/utils/loginError.ts
    // (harness-safe, #84); auto-imported by Nuxt.
    error.value = loginErrorMessage(e)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <main class="flex min-h-screen items-center justify-center px-4 py-10">
    <B24Card class="w-full max-w-md">
      <!-- Вид v2 (#800): заголовок без иконки, ошибка строкой под полями, широкая кнопка. -->
      <template #header>
        <h1 class="text-2xl font-semibold text-(--ui-color-base-1)">
          Вход оператора
        </h1>
        <p class="text-sm text-(--ui-color-base-3)">
          Для сотрудников · импорт выписки из клиент-банка
        </p>
      </template>

      <form
        class="flex flex-col gap-4"
        @submit.prevent="submit"
      >
        <B24FormField label="Логин">
          <B24Input
            v-model="user"
            autocomplete="username"
            name="username"
            class="w-full"
          />
        </B24FormField>
        <B24FormField label="Пароль">
          <B24Input
            v-model="password"
            type="password"
            autocomplete="current-password"
            name="password"
            autofocus
            required
            class="w-full"
          />
        </B24FormField>

        <!-- aria-live region: a screen reader announces the login error when it appears. -->
        <div aria-live="assertive">
          <p
            v-if="error"
            class="text-sm text-(--ui-color-base-1)"
            data-testid="login-error"
          >
            Ошибка: {{ error }}
          </p>
        </div>

        <B24Button
          type="submit"
          color="air-primary"
          block
          size="lg"
          class="min-h-10"
          :loading="busy"
          :label="busy ? 'Вход…' : 'Войти'"
        />
      </form>
    </B24Card>
  </main>
</template>
