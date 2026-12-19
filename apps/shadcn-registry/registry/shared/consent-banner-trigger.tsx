"use client"

import type { ComponentProps } from "react"
import { ConsentBannerTrigger as InthTrigger } from "@inth/react"

import { cn } from "@/lib/utils"

// Keep Inth's accessible name, privacy icon and draggable position.
export function ConsentBannerTrigger({
  className,
  ...props
}: ComponentProps<typeof InthTrigger>) {
  return (
    <InthTrigger
      {...props}
      className={cn(
        "border-border bg-card text-card-foreground hover:bg-accent",
        className
      )}
    />
  )
}
