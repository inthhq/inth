import { defineConsentConfig } from "@inth/nextjs";

// The fixture's mock backend (see package.json) stands in for the hosted
// Inth project, so the build and every visit stay on this machine.
export const projectUrl = "http://127.0.0.1:4502";

export default defineConsentConfig({ projectUrl });
