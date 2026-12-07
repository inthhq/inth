import { defineConsentConfig } from "c15t/next";

// The fixture's mock backend (see package.json) stands in for the hosted
// project at https://benchmarks-inth.inth.app. It replays that project's
// manifest from backend/manifest.json, recorded on November 30, 2026.
export const backendURL = "http://127.0.0.1:4501";

export default defineConsentConfig({ backendURL });
