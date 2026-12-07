"use client"

import type { ReactNode } from "react"
import type { InthProviderOptions } from "@inth/react"
import { InthProvider as InthSdkProvider } from "@inth/react"

import { ConsentBanner } from "@/components/inth/consent-banner"
import { ConsentDialog } from "@/components/inth/consent-dialog"
import { ConsentBannerTrigger } from "@/components/inth/consent-banner-trigger"

const options: InthProviderOptions = {
  // Your Inth project URL. The provider asks it for each visitor's policy.
  projectUrl: import.meta.env.VITE_INTH_PROJECT_URL as string,
}

export function InthProvider({ children }: { children: ReactNode }) {
  return (
    <InthSdkProvider options={options}>
      {children}
      <ConsentBanner />
      <ConsentDialog />
      <ConsentBannerTrigger showWhen="after-consent" />
    </InthSdkProvider>
  )
}
