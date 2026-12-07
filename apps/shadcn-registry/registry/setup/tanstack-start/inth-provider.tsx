import type { ReactNode } from "react"
import { createServerFn } from "@tanstack/react-start"
import {
  InthProvider as InthSdkProvider,
  type InthProviderProps,
} from "@inth/tanstack-start"
import {
  createConsentStateHandler,
  type ConsentState,
} from "@inth/tanstack-start/server"

import { ConsentBanner } from "@/components/inth/consent-banner"
import { ConsentDialog } from "@/components/inth/consent-dialog"
import { ConsentBannerTrigger } from "@/components/inth/consent-banner-trigger"

// Add consent-gated scripts here. The server function and the provider both
// read them, so the server's banner offers the same categories as the
// browser's. https://inth.com/docs/sdk/tanstack-start/scripts
const scripts: InthProviderProps["scripts"] = []

// Call from the root route's loader. Start's compiler finds server code by
// this call site, which is why it lives in your project and not in Inth.
export const getConsentState = createServerFn({ method: "GET" }).handler(
  createConsentStateHandler({ scripts })
)

export function InthProvider({
  state,
  children,
}: {
  state: ConsentState | Promise<ConsentState>
  children: ReactNode
}) {
  return (
    <InthSdkProvider state={state} scripts={scripts}>
      {children}
      <ConsentBanner />
      <ConsentDialog />
      <ConsentBannerTrigger showWhen="after-consent" />
    </InthSdkProvider>
  )
}
