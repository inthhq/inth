'use client';

import type { ConsentBootDataProps } from './server-boot-data';

/**
 * Browser build of `#server-boot-data`: `ConsentBootData` never renders
 * `ServerBootData` in the browser, so browser bundles omit its module graph.
 *
 * @internal
 */
export const ServerBootData = (_props: ConsentBootDataProps) => null;
