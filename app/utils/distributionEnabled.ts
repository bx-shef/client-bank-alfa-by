import type { PortalSettings } from './settings'

/** Включение только явным значением, в том числе для старых установок. */
export function distributionEnabled(value: unknown): boolean {
  return value === true || value === 'true'
}

export function settingsForImport(settings: PortalSettings, flag: unknown): PortalSettings {
  if (distributionEnabled(flag)) return settings
  return { ...settings, autoDistribute: false, recognition: { ...settings.recognition, matrices: [] } }
}
