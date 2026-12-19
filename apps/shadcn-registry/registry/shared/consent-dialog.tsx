"use client"

import { useEffect } from "react"
import { useModel, useTranslations } from "@inth/react"
import {
  useConsentTextDirection,
  useHeadlessConsentUI,
  useIABPolicyGuard,
} from "@inth/react/headless"
import { XIcon } from "lucide-react"

import { cn } from "@/lib/utils"
import { ConsentBranding } from "@/components/inth/consent-branding"
import {
  ConsentPreferences,
  ConsentPreferencesActions,
} from "@/components/inth/consent-preferences"
import { buttonVariants } from "@/components/ui/button"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"

export function ConsentDialog({ className }: { className?: string }) {
  // Under an IAB policy the TCF preferences from <IABProvider> take over.
  // This throws if the app never loaded it.
  useIABPolicyGuard()
  const model = useModel()
  const { dialog, closeUI } = useHeadlessConsentUI()
  const { common, consentManagerDialog } = useTranslations()
  const dir = useConsentTextDirection()
  const open = dialog.isVisible && model !== "iab"

  // Blocking preferences stay open on an outside click. Radix and Base UI
  // report that click as a close request, so onOpenChange ignores close
  // requests while blocking, and Escape and the close button call closeUI.
  // This listens on the document because the click can move focus out of
  // the dialog, and in the capture phase because Base UI stops Escape from
  // propagating when focus is inside.
  useEffect(() => {
    if (!open || !dialog.blocking) {
      return
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        closeUI()
      }
    }
    document.addEventListener("keydown", closeOnEscape, true)
    return () => document.removeEventListener("keydown", closeOnEscape, true)
  }, [open, dialog.blocking, closeUI])

  return (
    <Dialog
      open={open}
      // Non-blocking preferences don't trap focus or lock page scroll.
      modal={dialog.blocking}
      onOpenChange={(isOpen) => {
        if (!isOpen && !dialog.blocking) {
          closeUI()
        }
      }}
    >
      <DialogContent
        dir={dir}
        // The built-in close button has an untranslated label.
        showCloseButton={false}
        className={cn("max-h-[calc(100dvh-6rem)] grid-rows-[auto_minmax(0,1fr)_auto] sm:max-w-lg", className)}
      >
        <DialogHeader className="pe-8">
          <DialogTitle>{consentManagerDialog.title}</DialogTitle>
          <DialogDescription>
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
          aria-label={common.close}
          onClick={closeUI}
          className={cn(
            buttonVariants({ variant: "ghost", size: "icon-sm" }),
            "absolute top-2 end-2"
          )}
        >
          <XIcon />
        </DialogClose>
      </DialogContent>
    </Dialog>
  )
}
