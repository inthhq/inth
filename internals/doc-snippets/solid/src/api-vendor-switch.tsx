// #region docs:api-vendor-switch title="src/x-pixel-switch.tsx"
import { useVendorAllowed, useVendorDraft } from '@inth/solid';

export const XPixelSwitch = () => {
	const draft = useVendorDraft();
	// Whether X Pixel may run right now, after the last save.
	const allowed = useVendorAllowed('x-pixel');

	return (
		<fieldset>
			<label>
				<input
					type="checkbox"
					checked={draft().vendors['x-pixel'] ?? true}
					onChange={(event) =>
						draft().setVendor('x-pixel', event.currentTarget.checked)
					}
				/>
				X Pixel
			</label>
			<button
				type="button"
				onClick={() => {
					void draft().save();
				}}
			>
				Save
			</button>
			<p>X Pixel {allowed() ? 'may run' : 'is blocked'}.</p>
		</fieldset>
	);
};
// #endregion docs:api-vendor-switch
