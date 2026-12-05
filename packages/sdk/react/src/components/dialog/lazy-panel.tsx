'use client';

/**
 * The internal Privacy Choices dialog as a lazy component. Public apps draw
 * settings in `ConsentBanner`; this module remains internal for conformance
 * and unit tests and lives apart from the package's other lazy components so
 * their bundles never carry the dialog's chunk.
 *
 * @internal
 */

import { importChunk } from '@inth/sdk/runtime/import-chunk';
import { showConsentSurface } from '@inth/sdk/surface-actions';
import { useEffect, useRef } from 'react';
import type { ComponentType } from 'react';

import { OptOutConfirmationView } from '../../aggregate-components';
import { importDialog } from '../../deferred/schedule-deferred-engine';
import { useActiveUI, useModel, useSnapshot } from '../../hooks';
import { matchesSessionModels } from '../../hooks/session-model-match.model';
import { useIABPolicyGuard } from '../../hooks/use-iab-policy-guard';
import {
	useHasOptOutConfirmationHost,
	useOptOutConfirmationOpen,
} from '../../hooks/use-opt-out';
import { useIdleDialogWarming } from '../../use-idle-dialog-warming';
import { useKernel } from '../../use-kernel';
import { createDeferredModule } from '../../utils/create-deferred-module';
import { registerDialogChunkWarmer } from '../../warm-dialog-chunk';
import type { ConsentDialogTriggerProps } from '../panel-trigger';
import type { ConsentDialogProps } from './panel.model';

/**
 * The dialog, in a chunk of its own with its stylesheet, loaded when it
 * opens or when something warms it.
 */
const dialogModule = createDeferredModule(
	async () => (await importDialog()).dialog
);
const LazyDialogBody = dialogModule.component(
	(module) => module.ConsentDialogBody
);

const triggerModule = createDeferredModule(() =>
	importChunk(
		() => import('../panel-trigger'),
		(module) =>
			typeof module.ConsentDialogTrigger === 'function' ? module : undefined
	)
);
const LazyConsentDialogTrigger = triggerModule.component(
	(module) => module.ConsentDialogTrigger
);

/**
 * Mounted `ConsentDialog`s, so warming loads the dialog only on a page that
 * can open it. A warm request before any dialog mounts waits for one.
 */
let mountedDialogs = 0;
let warmRequested = false;

registerDialogChunkWarmer(() => {
	warmRequested = true;
	if (mountedDialogs > 0) {
		void dialogModule.preload();
	}
});

/** Count this dialog while it is mounted, and warm it if asked. */
const useWarmableDialog = function useWarmableDialog(): void {
	useEffect(() => {
		mountedDialogs += 1;
		if (warmRequested) {
			void dialogModule.preload();
		}
		return () => {
			mountedDialogs -= 1;
		};
	}, []);
};

const resolveTriggerProps = (
	showTrigger: ConsentDialogProps['showTrigger']
): ConsentDialogTriggerProps | null => {
	if (showTrigger === true) {
		return {};
	}
	return showTrigger ? showTrigger : null;
};

const canDialogShow = (
	{ models, open }: ConsentDialogProps,
	snapshot: ReturnType<typeof useSnapshot>,
	model: ReturnType<typeof useModel>
): boolean => matchesSessionModels(models, snapshot, model) && open !== false;

const LazyConsentDialog = (props: ConsentDialogProps) => {
	useIABPolicyGuard();
	const kernel = useKernel();
	const snapshot = useSnapshot();
	const activeUI = useActiveUI();
	const confirmationOpen = useOptOutConfirmationOpen();
	const hasStandaloneConfirmation = useHasOptOutConfirmationHost();
	useWarmableDialog();
	useIdleDialogWarming(activeUI === 'banner');
	const model = useModel();
	const embeddedConfirmation = confirmationOpen && !hasStandaloneConfirmation;
	const dialogCanShow = canDialogShow(props, snapshot, model);
	const adoptConfirmation = embeddedConfirmation && dialogCanShow;
	useEffect(() => {
		if (!adoptConfirmation) {
			return;
		}
		showConsentSurface(kernel, 'dialog');
	}, [adoptConfirmation, kernel]);
	const triggerProps = resolveTriggerProps(props.showTrigger);
	const dialogOpen = props.open === true || activeUI === 'dialog';
	const pendingFocusCancelRef = useRef<(() => void) | null>(null);
	useEffect(
		() => () => {
			pendingFocusCancelRef.current?.();
			pendingFocusCancelRef.current = null;
		},
		[]
	);
	return (
		<>
			{triggerProps ? <LazyConsentDialogTrigger {...triggerProps} /> : null}
			{embeddedConfirmation && !dialogCanShow ? (
				// This dialog does not open under the model, or the host keeps it
				// closed, so the confirmation shows on its own.
				<OptOutConfirmationView
					embedded
					noStyle={props.noStyle}
					disableAnimation={props.disableAnimation}
					scrollLock={props.scrollLock}
					trapFocus={props.trapFocus}
				/>
			) : null}
			{dialogOpen ? (
				<LazyDialogBody
					open={props.open}
					noStyle={props.noStyle}
					disableAnimation={props.disableAnimation}
					models={props.models}
					uiSource={props.uiSource}
					legalLinks={props.legalLinks}
					focusCleanupRef={pendingFocusCancelRef}
				/>
			) : null}
		</>
	);
};

/**
 * The consent dialog ("Your Privacy Choices"). Its code and stylesheet load
 * when it opens, or earlier when something warms it.
 */
export const ConsentDialog: ComponentType<ConsentDialogProps> =
	LazyConsentDialog;
