import { appendInitParams } from '@inth/sdk-schema/types';

export const MANIFEST_RUNTIME_LEVEL = 1;

export const withManifestLevel = (url: string): string =>
	appendInitParams(url, { manifestLevel: MANIFEST_RUNTIME_LEVEL });
