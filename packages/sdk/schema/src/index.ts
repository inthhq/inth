/**
 * @packageDocumentation
 * Framework-agnostic Valibot schemas for Inth consent management.
 *
 * For pure TypeScript types without Valibot runtime, import from '@inth/sdk/schema/types'
 */

// oxlint-disable oxc/no-barrel-file -- The @inth/sdk-schema package entry re-exports its API, domain, and shared modules.
export * from './api';
export type { UserConsent } from './api/v1';
export * from './domain';
export * from './shared';
