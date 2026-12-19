"use client"

import { lazy, Suspense } from "react"
import type { ConsentBannerTriggerToolbarProps } from "@inth/react"

import { cn } from "@/lib/utils"

// The toolbar renders in a portal. Load it after the app entry so Vite
// builds with older Inth releases have initialized React DOM first.
const Toolbar = lazy(async () => {
  const { ConsentBannerTriggerToolbar } = await import("@inth/react")
  return { default: ConsentBannerTriggerToolbar }
})

export function InthToolbar({
  className,
  ...props
}: ConsentBannerTriggerToolbarProps) {
  return (
    <Suspense fallback={null}>
      <Toolbar
        {...props}
        className={cn(
          "[--inth-surface:var(--card)] [--inth-surface-hover:var(--muted)]",
          "[--inth-border:var(--border)] [--inth-text:var(--card-foreground)]",
          "[--inth-primary:var(--card)] [--inth-text-on-primary:var(--card-foreground)]",
          "[--inth-primary-hover:var(--muted)]",
          // The SDK also uses the button fill for focus and the open DevTools icon.
          "[&>button:focus-visible]:outline-current! [&>button:focus-visible]:rounded-[inherit]!",
          "[&>button[aria-expanded=true]]:text-inherit!",
          className
        )}
      />
    </Suspense>
  )
}
