import { computed } from 'vue';
import type { Ref } from 'vue';

import { useConsentKernelContext } from './use-consent-kernel';

export interface RequestRegion {
	region?: string;
	country?: string;
}

export const useRequestRegion =
	function useRequestRegion(): Ref<RequestRegion> {
		const context = useConsentKernelContext();
		return computed(() => ({
			country:
				context.init.value?.location?.countryCode ??
				context.snapshot.value.location?.countryCode ??
				context.snapshot.value.overrides.country,
			region:
				context.init.value?.location?.regionCode ??
				context.snapshot.value.location?.regionCode ??
				context.snapshot.value.overrides.region,
		}));
	};
