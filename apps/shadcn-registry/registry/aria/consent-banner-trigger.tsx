"use client"

import {
  type ConsentBannerTriggerVisibility,
  useConsentBannerTrigger,
  useConsentLabels,
} from "@inth/react/headless"

import { ConsentBrandingMark } from "@/components/inth/consent-branding"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

export function ConsentBannerTrigger({
  className,
  showWhen,
}: {
  className?: string
  showWhen?: ConsentBannerTriggerVisibility
}) {
  const { isVisible, openDialog } = useConsentBannerTrigger({ showWhen })
  const { preferenceControls } = useConsentLabels()

  if (!isVisible) return null

  return (
    <Button
      variant="outline"
      size="icon-lg"
      aria-label={preferenceControls.preferences}
      onPress={openDialog}
      className={cn(
        "fixed end-4 bottom-4 z-40 rounded-full shadow-lg",
        className
      )}
    >
      <ConsentBrandingMark className="size-5" />
    </Button>
  )
}
