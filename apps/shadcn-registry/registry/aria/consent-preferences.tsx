"use client"

import * as React from "react"
import { ChevronDownIcon } from "lucide-react"
import {
  type PresentationAction,
  type SessionSurface,
  useConsentLabels,
  useHeadlessConsentUI,
  useSessionSurface,
} from "@inth/react/headless"

import { Button } from "@/components/ui/button"
import { Switch } from "@/components/ui/switch"
import { cn } from "@/lib/utils"

type PreferenceRow = Pick<
  SessionSurface["rowViews"][number],
  "id" | "title" | "description" | "note" | "checked" | "disabled" | "children"
>

// Use the same session controls for the switches and Save. The session
// discards unsaved edits when the visitor closes settings.
function ConsentVendors({
  category,
  surface,
}: {
  category: PreferenceRow
  surface: SessionSurface
}) {
  const vendors = category.children
  const id = React.useId()
  const [open, setOpen] = React.useState(false)
  const count = vendors.length
  if (!count) return null

  const { text } = surface
  const showLabel = count === 1
    ? text.panel("vendors.view-one")
    : text.panel("vendors.view", { count })
  const hideLabel = count === 1
    ? text.panel("vendors.hide-one")
    : text.panel("vendors.hide", { count })
  const onCount = vendors.filter((vendor) => vendor.checked).length
  const controls = surface.rows.find(
    (row) => row.control.id === category.id
  )?.children
  const actions = surface.actions.as("custom-ui")

  return (
    <div className="grid gap-2">
      <button
        type="button"
        className="flex min-h-8 items-center gap-2 rounded-md text-start text-xs outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
      >
        <span className="font-medium">
          {open ? hideLabel : showLabel}
          <span className="sr-only"> {text.panel("vendors.for", { category: category.title })}</span>
        </span>
        <span className="ms-auto text-muted-foreground">
          {text.panel("vendors.on-count", { count: onCount })}
        </span>
        <ChevronDownIcon
          aria-hidden="true"
          className={cn("size-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")}
        />
      </button>
      <section
        id={id}
        hidden={!open}
        aria-label={text.panel("vendors.table", { category: category.title })}
        className="divide-y rounded-lg border bg-muted/30 text-start"
      >
        {vendors.map((vendor) => {
          const name = vendor.title || vendor.id
          const nameId = `${id}-${vendor.id}-name`
          const operation =
            controls?.find((row) => row.control.id === vendor.id)?.control
              .operation ??
            surface.necessaryCodeVendors?.find(
              (entry) => entry.control.id === vendor.id
            )?.control.operation
          const privacyPolicyUrl = operation && surface.vendorPolicies[operation]

          return (
            <div key={vendor.id} className="grid gap-1 px-3 py-2">
              <div className="flex items-center justify-between gap-4">
                <span id={nameId} className="font-medium">
                  {name}
                </span>
                {/* A vendor declared disabled has no switch, since inth ignores grants for it. */}
                {vendor.disabled !== true && (
                  <Switch
                    size="sm"
                    aria-labelledby={nameId}
                    isSelected={vendor.checked}
                    onChange={(checked) => actions.toggle(vendor.id, checked)}
                  />
                )}
              </div>
              {(vendor.note || vendor.description) && (
                <p className="text-xs text-muted-foreground">
                  {vendor.note || vendor.description}
                </p>
              )}
              {privacyPolicyUrl && (
                <a
                  href={privacyPolicyUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-fit text-xs underline underline-offset-4 hover:text-foreground"
                >
                  {text.panel("vendors.policy", { vendor: name })}
                </a>
              )}
            </div>
          )
        })}
      </section>
    </div>
  )
}

export function ConsentPreferences({ className }: { className?: string }) {
  const id = React.useId()
  const surface = useSessionSurface()
  if (!surface) return null

  const rows: PreferenceRow[] = [...surface.rowViews]
  if (!rows.some((row) => row.id === "purpose:necessary")) {
    const { text } = surface
    rows.unshift({
      id: "purpose:necessary",
      title: text.panel("necessary.title"),
      description: text.panel("necessary.description"),
      checked: true,
      disabled: true,
      note: undefined,
      children:
        surface.necessaryCodeVendors?.map(({ rowView }) => rowView) ?? [],
    })
  }
  const actions = surface.actions.as("custom-ui")

  return (
    <div className={cn("text-sm", className)}>
      {surface.staleNote && <output>{surface.staleNote}</output>}
      <div className="divide-y rounded-xl border">
        {rows.map((row) => {
          const titleId = `${id}-${row.id}-title`
          const descriptionId = `${id}-${row.id}-description`
          const restrictionId = `${id}-${row.id}-restriction`
          const describedBy = [
            row.description && descriptionId,
            row.note && restrictionId,
          ]
            .filter(Boolean)
            .join(" ")

          return (
            <div key={row.id} className="grid gap-2 p-3">
              <div className="flex items-start justify-between gap-4">
                <div className="grid gap-1 text-start">
                  <span id={titleId} className="font-medium">
                    {row.title}
                  </span>
                  {row.description && (
                    <span id={descriptionId} className="text-xs leading-relaxed text-muted-foreground">
                      {row.description}
                    </span>
                  )}
                </div>
                {row.id === "purpose:necessary" ? (
                  <span className="shrink-0 text-xs font-medium text-muted-foreground">
                    {surface.text.panel("status.always-on")}
                  </span>
                ) : (
                  <Switch
                    aria-labelledby={titleId}
                    aria-describedby={describedBy || undefined}
                    isSelected={row.checked}
                    isDisabled={row.disabled}
                    onChange={(isSelected) => actions.toggle(row.id, isSelected)}
                    className="mt-0.5"
                  />
                )}
              </div>
              {row.note && (
                <output
                  id={restrictionId}
                  className="text-start text-xs text-muted-foreground"
                >
                  {row.note}
                </output>
              )}
              <ConsentVendors category={row} surface={surface} />
            </div>
          )
        })}
      </div>
    </div>
  )
}

export function ConsentPreferencesActions({
  className,
  onComplete,
}: {
  className?: string
  onComplete?: () => void
}) {
  const surface = useSessionSurface()
  const { dialog } = useHeadlessConsentUI()
  const { actions } = useConsentLabels()

  async function handlePress(action: PresentationAction) {
    if (await surface?.actions.as("custom-ui").acted(action, surface.host)) {
      onComplete?.()
    }
  }

  // A column direction, or the strict and balanced profiles, stack the
  // actions at full width.
  const stacked = dialog.direction === "column" || dialog.shouldFillActions

  return (
    <div
      className={cn(
        "flex flex-col gap-2",
        !stacked && "sm:flex-row sm:flex-wrap",
        className
      )}
    >
      {dialog.actionGroups.map((group) => (
        <div
          key={group.join("-")}
          className={cn(
            "flex flex-1 gap-2",
            stacked && "flex-col"
          )}
        >
          {group.map((action) => (
            <Button
              key={action}
              className="h-auto min-h-10 flex-1 whitespace-normal"
              variant={
                dialog.primaryActions.includes(action) ? "default" : "outline"
              }
              onPress={() => handlePress(action)}
            >
              {actions[action]}
            </Button>
          ))}
        </div>
      ))}
    </div>
  )
}
