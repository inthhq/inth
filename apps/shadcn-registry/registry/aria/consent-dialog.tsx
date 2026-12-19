"use client"

import * as React from "react"
import { useModel } from "@inth/react"
import {
  useConsentTextDirection,
  useHeadlessConsentUI,
  useIABPolicyGuard,
  useTranslations,
} from "@inth/react/headless"
import { XIcon } from "lucide-react"
import { DialogContext } from "react-aria-components"

import { ConsentBranding } from "@/components/inth/consent-branding"
import {
  ConsentPreferences,
  ConsentPreferencesActions,
} from "@/components/inth/consent-preferences"
import {
  Dialog,
  DialogClose,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { cn } from "@/lib/utils"

export function ConsentDialog({ className }: { className?: string }) {
  // Under an IAB policy the TCF preferences from <IABProvider> take over.
  // This throws if the app never loaded it.
  useIABPolicyGuard()
  const model = useModel()
  const { dialog, closeUI } = useHeadlessConsentUI()
  const { common, consentManagerDialog } = useTranslations()
  const dir = useConsentTextDirection()
  const descriptionId = React.useId()
  // shadcn's Dialog gives the inner React Aria dialog no props, so the
  // description reaches it through context.
  const dialogContext = React.useMemo(
    () => ({ "aria-describedby": descriptionId }),
    [descriptionId]
  )

  return (
    <DialogContext.Provider value={dialogContext}>
      {/* React Aria's Modal is always modal, so dialog.blocking only decides
          whether an outside click closes it. */}
      <Dialog
        isOpen={dialog.isVisible && model !== "iab"}
        dir={dir}
        isDismissable={!dialog.blocking}
        onOpenChange={(isOpen) => {
          if (!isOpen) closeUI()
        }}
        // The built-in close button has an untranslated label.
        showCloseButton={false}
        className={cn("max-h-[calc(100dvh-6rem)] grid-rows-1 sm:max-w-lg [&>[data-slot=dialog]]:min-h-0 [&>[data-slot=dialog]]:grid-rows-[auto_minmax(0,1fr)_auto]", className)}
      >
        <DialogHeader className="pe-8">
          <DialogTitle>{consentManagerDialog.title}</DialogTitle>
          <DialogDescription id={descriptionId}>
            {consentManagerDialog.description}
          </DialogDescription>
        </DialogHeader>
        {/* Leave room for the switches' wider hit areas inside the scroller. */}
        <ConsentPreferences className="-mx-3 max-h-[60vh] overflow-y-auto px-3" />
        <DialogFooter>
          <ConsentPreferencesActions className="flex-1" />
        </DialogFooter>
        <ConsentBranding className="absolute end-0 bottom-full mb-2" />
        <DialogClose
          variant="ghost"
          size="icon-sm"
          aria-label={common.close}
          className="absolute top-2 end-2"
        >
          <XIcon />
        </DialogClose>
      </Dialog>
    </DialogContext.Provider>
  )
}
