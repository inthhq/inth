"use client"

import type { ReactNode } from "react"
import type { InthProviderOptions } from "@inth/react"
import { InthProvider as InthSdkProvider } from "@inth/react"

import { ConsentBanner } from "@/components/inth/consent-banner"
import { InthToolbar } from "@/components/inth/inth-toolbar"

const options: InthProviderOptions = {
  // Your Inth project URL. The provider asks it for each visitor's policy.
  projectUrl: import.meta.env.VITE_INTH_PROJECT_URL as string,
}

export function InthProvider({ children }: { children: ReactNode }) {
  return (
    <InthSdkProvider options={options}>
      {children}
      <ConsentBanner />
      <InthToolbar showWhen="after-consent" />
    </InthSdkProvider>
  )
}
