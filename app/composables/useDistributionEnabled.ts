import { distributionEnabled } from '~/utils/distributionEnabled'

export function useDistributionEnabled() {
  return distributionEnabled(useRuntimeConfig().public.distributionEnabled)
}
