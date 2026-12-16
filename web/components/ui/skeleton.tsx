// shadcn's Skeleton with a shimmer (a soft light sweeping across) instead of a pulse: the one way Taskdesk shows that
// content is on its way. No spinners (docs/ui.md, "Loading and motion"). `line` for a line of text, `block` for a box,
// `circle` for an avatar or icon. SkeletonRows draws a list or settings group that is loading; screen-specific layouts
// live in `web/skeletons.tsx` and reuse the screen's own CSS classes so future UI adjustments carry through.
import type { ComponentProps } from "react";
import { cn } from "../../lib/utils.ts";

export type SkeletonLeading = "none" | "dot" | "circle" | "icon" | "check";
export type SkeletonTrailing = "none" | "value" | "switch" | "badge" | "button" | "time" | "chevron";

// Realistic proportions: title is always wider than its subtitle/meta line.
const TITLE_W = ["sk-w-4", "sk-w-3", "sk-w-5", "sk-w-4", "sk-w-3", "sk-w-5"] as const;
const META_W = ["sk-w-2", "sk-w-1", "sk-w-3", "sk-w-2", "sk-w-1", "sk-w-2"] as const;

export function Skeleton({ className, shape = "line", ...props }: ComponentProps<"span"> & { shape?: "line" | "block" | "circle" }) {
  return <span data-slot="skeleton" aria-hidden="true" className={cn("td-shimmer block", shape === "line" && "h-3 w-full rounded-2xs", shape === "block" && "h-10 w-full rounded-sm", shape === "circle" && "size-6 rounded-full", className)} {...props} />;
}

function LeadingSlot({ kind }: { kind: SkeletonLeading }) {
  if (kind === "none") return null;
  if (kind === "dot") return <Skeleton shape="circle" className="sk-dot" />;
  if (kind === "check") return <Skeleton shape="circle" className="sk-check" />;
  if (kind === "icon") return <Skeleton shape="block" className="sk-icon" />;
  return <Skeleton shape="circle" className="sk-circle" />;
}

function TrailingSlot({ kind }: { kind: SkeletonTrailing }) {
  if (kind === "none") return null;
  if (kind === "switch") return <Skeleton shape="block" className="sk-switch" />;
  if (kind === "badge") return <Skeleton shape="block" className="sk-badge" />;
  if (kind === "button") return <Skeleton shape="block" className="sk-btn" />;
  if (kind === "time") return <Skeleton className="sk-time" />;
  if (kind === "chevron") return <Skeleton shape="block" className="sk-chev" />;
  return <Skeleton className="sk-val" />;
}

export type SkeletonRowsProps = {
  rows?: number;
  label?: string;
  meta?: boolean;
  className?: string;
  /** `"settings"` uses real `.set-row.mrow` rows with hairline dividers and a trailing control slot. */
  variant?: "list" | "settings";
  leading?: SkeletonLeading;
  trailing?: SkeletonTrailing;
  divided?: boolean;
};

/** A loading list or settings group: rows whose title is wider than its meta, with optional leading/trailing slots. */
export function SkeletonRows({
  rows = 3,
  label = "Loading",
  meta = true,
  className,
  variant = "list",
  leading = "none",
  trailing = variant === "settings" ? "value" : "none",
  divided = variant === "settings",
}: SkeletonRowsProps) {
  if (variant === "settings") {
    return (
      <div data-slot="skeleton-rows" role="status" aria-label={label} aria-busy="true" className={cn("sk-list divided", className)}>
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="set-row mrow td-skel">
            <LeadingSlot kind={leading} />
            <div className="set-label sk-row-main">
              <Skeleton className={cn("sk-title", TITLE_W[i % TITLE_W.length])} />
              {meta && <Skeleton className={cn("sk-meta", META_W[i % META_W.length])} />}
            </div>
            {trailing !== "none" && (
              <div className="set-value sk-row-trail">
                <TrailingSlot kind={trailing} />
              </div>
            )}
          </div>
        ))}
      </div>
    );
  }
  return (
    <div data-slot="skeleton-rows" role="status" aria-label={label} aria-busy="true" className={cn("sk-list", divided && "divided", className)}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="sk-row td-skel">
          <LeadingSlot kind={leading} />
          <div className="sk-row-main">
            <Skeleton className={cn("sk-title", TITLE_W[i % TITLE_W.length])} />
            {meta && <Skeleton className={cn("sk-meta", META_W[i % META_W.length])} />}
          </div>
          {trailing !== "none" && (
            <div className="sk-row-trail">
              <TrailingSlot kind={trailing} />
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

/** Settings rows inside a `.mgroup` card: reuses `.set-row.mrow` with hairline dividers and a trailing control. */
export function SetRowsSkeleton({
  rows = 3,
  label = "Loading",
  meta = true,
  leading = "none",
  trailing = "value",
  className,
}: Omit<SkeletonRowsProps, "variant" | "divided">) {
  return <SkeletonRows variant="settings" rows={rows} label={label} meta={meta} leading={leading} trailing={trailing} className={className} />;
}
