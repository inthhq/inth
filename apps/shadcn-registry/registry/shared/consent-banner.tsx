"use client"

import type { ComponentProps } from "react"
import { ConsentBanner as InthBanner } from "@inth/react"

import { cn } from "@/lib/utils"

// Customize the shadcn tokens here. Inth keeps the policy's layout, branding,
// legal links and choices together, including when settings reopen.
export function ConsentBanner({
  className,
  ...props
}: ComponentProps<typeof InthBanner> & { className?: string }) {
  return (
    <div
      data-slot="consent-banner"
      className={cn(
        "contents [--consent-card-radius:var(--radius-xl)]",
        "[--inth-surface:var(--card)] [--inth-surface-hover:var(--muted)]",
        "[--inth-border:var(--border)] [--inth-border-strong:var(--border)]",
        "[--inth-text:var(--card-foreground)] [--inth-text-muted:var(--muted-foreground)]",
        "[--inth-primary:var(--primary)] [--inth-text-on-primary:var(--primary-foreground)]",
        "[--inth-primary-text:var(--card-foreground)] [--inth-primary-tint:var(--muted)]",
        "[--inth-primary-hover:color-mix(in_oklab,var(--primary)_90%,var(--card))]",
        "[--inth-switch-track-off:var(--muted-foreground)] [--inth-switch-track-active:var(--primary)]",
        "[--inth-switch-thumb:var(--primary-foreground)]",
        className
      )}
    >
      <InthBanner {...props} />
    </div>
  )
}
