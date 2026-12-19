import type { ReactNode } from "react"
import { InthProvider as InthSdkProvider } from "@inth/nextjs"
import { resolveConsent } from "@inth/nextjs/server"

import { ConsentBanner } from "@/components/inth/consent-banner"
import { InthToolbar } from "@/components/inth/inth-toolbar"

export function InthProvider({ children }: { children: ReactNode }) {
  return (
    // Not awaited: the page renders while consent resolves.
    <InthSdkProvider state={resolveConsent()}>
      {children}
      <ConsentBanner />
      <InthToolbar showWhen="after-consent" />
    </InthSdkProvider>
  )
}
