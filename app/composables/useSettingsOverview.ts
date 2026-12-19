import { hasInjectionContext, inject, provide, type InjectionKey } from 'vue'
import { frameAuthHeaders, type FrameAuth } from './useFrameAuth'
import type { SetupStatus } from './useSetupStatus'
import type { ConnectedBankAccount } from './useBankAccounts'
import type { PortalSettings } from '~/utils/settings'

interface Overview {
  setup: Partial<SetupStatus>
  bank: { accounts: ConnectedBankAccount[] }
  settings: PortalSettings
  chats: { value: string, label: string }[]
  feedback: { enabled: boolean }
}

type Load = (auth: FrameAuth) => Promise<Overview>
const key: InjectionKey<Load> = Symbol('settings-overview')

// Один снимок на первое открытие слайдера. Матрица банка сохраняет свой лимит nginx.
export function createSettingsOverview(fetch: Load): Load {
  let current: { domain: string, token: string, result: Promise<Overview> } | undefined
  return (a) => {
    if (!current || current.domain !== a.domain || current.token !== a.token) {
      current = { ...a, result: fetch(a) }
    }
    return current.result
  }
}

export function provideSettingsOverview() {
  provide(key, createSettingsOverview(a => $fetch<Overview>('/api/setup-status', {
    headers: frameAuthHeaders(a), query: { overview: '1', fields: '1' }, retry: 0
  })))
}

// Повторные действия и обновление по фокусу читают свежие данные.
export function useInitialOverview() {
  let load = hasInjectionContext() ? inject(key, null) : null
  return (a: FrameAuth) => {
    const first = load
    load = null
    return first?.(a)
  }
}
