/**
 * `createConsentSession` as `@inth/sdk/session` exports it: with the legacy
 * record readers bundled in, so a session created directly reads a shared
 * domain's subject cookie as it is created, as it always has.
 *
 * The session kernel, which every framework's engine builds on, imports the
 * session from `./session` instead and loads the readers only when a legacy
 * name holds something (`legacy-read/legacy-readers.ts`). A bundler drops
 * this module from an engine that never imports it.
 *
 * @packageDocumentation
 */
import { legacyReaders } from './legacy-read/legacy-readers';
import * as readers from './legacy-read/record-storage.store';
import { createConsentSession as createSession } from './session';
import type { ConsentSession, ConsentSessionOptions } from './session';

/**
 * Creates a contract-2 consent session.
 *
 * @param options - The session's options; `contract` must be `2`.
 */
export const createConsentSession = function createConsentSession(
	options: ConsentSessionOptions
): ConsentSession {
	legacyReaders.module ??= readers;
	return createSession(options);
};
