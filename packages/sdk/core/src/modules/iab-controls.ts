import type {
	ConsentActor,
	ConsentKernel,
	KernelIABAuthority,
} from '../consent-kernel.model';
import { sharedRegistry } from '../libs/shared-registry';

/** Who a save is attributed to, when not the visitor's own press. */
export interface IABSaveContext {
	/** Software made the choice for the visitor (`metadata.actor`). */
	actor?: ConsentActor;
	/** Software prepared it and the visitor confirmed (`metadata.preparedBy`). */
	preparedBy?: ConsentActor;
	/**
	 * `false` when the person approved only some grants: what they already
	 * held keeps its expiry and decisions.
	 *
	 * @internal
	 */
	renew?: false;
	/**
	 * Called with the choice this save committed, when it commits locally:
	 * never for a save the CMP dropped, nor for anyone else's.
	 *
	 * @internal
	 */
	onCommit?: (authority: KernelIABAuthority) => void;
}

/** Operations supplied by the provider's existing IAB module. */
export interface KernelIABControls {
	/**
	 * Wait for the public vendor list before applying selections.
	 * @returns A promise that resolves when the list is ready for selections.
	 */
	whenReady?: () => Promise<void>;
	setVendorConsent: (id: string | number, value: boolean) => void;
	setVendorLegitimateInterest: (id: string | number, value: boolean) => void;
	setPurposeConsent: (id: number, value: boolean) => void;
	setPurposeLegitimateInterest: (id: number, value: boolean) => void;
	/** Record an objection to processing purpose `id` under legitimate interest. */
	setPurposeObjection?: (id: number, objected: boolean) => void;
	setSpecialFeatureOptIn: (id: number, value: boolean) => void;
	/** Set consent for a Google ad tech provider (Additional Consent). */
	setAdTechProviderConsent?: (id: number, value: boolean) => void;
	acceptAll: () => void;
	rejectAll: () => void;
	save: (context?: IABSaveContext) => Promise<void>;
}

interface Registration {
	controls?: KernelIABControls;
	listeners: Set<() => void>;
}

// Shared by every copy of this module (see `libs/shared-registry.ts`).
const registrations = sharedRegistry(
	'iab-controls',
	() => new WeakMap<ConsentKernel, Registration>()
);

const registrationFor = (kernel: ConsentKernel): Registration => {
	let registration = registrations.get(kernel);
	if (!registration) {
		registration = { listeners: new Set() };
		registrations.set(kernel, registration);
	}
	return registration;
};

const notify = (registration: Registration): void => {
	for (const listener of registration.listeners) {
		try {
			listener();
		} catch {
			// Inspection must not interrupt the provider's lifecycle.
		}
	}
};

/**
 * Connects an IAB module to inspection tools without a second CMP instance.
 * @param controls - Operations owned by the module.
 * @returns Cleanup that removes only this registration.
 * @internal
 */
export const registerIABControls = (
	kernel: ConsentKernel,
	controls: KernelIABControls
): (() => void) => {
	const registration = registrationFor(kernel);
	registration.controls = controls;
	notify(registration);
	return () => {
		if (registration.controls === controls) {
			registration.controls = undefined;
			notify(registration);
		}
	};
};

/**
 * Reads the IAB operations already attached to a kernel.
 * @returns Its controls, or undefined before initialization/after disposal.
 */
export const getIABControls = (
	kernel: ConsentKernel
): KernelIABControls | undefined => registrations.get(kernel)?.controls;

/**
 * Observes IAB module registration and disposal, including lazy initialization.
 * @param listener - Called when the available controls change.
 */
export const subscribeIABControls = (
	kernel: ConsentKernel,
	listener: () => void
): (() => void) => {
	const registration = registrationFor(kernel);
	registration.listeners.add(listener);
	return () => registration.listeners.delete(listener);
};
