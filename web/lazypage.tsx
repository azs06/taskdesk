// Pages that only show when the person opens them (Settings sections, the live browser, the welcome tour, Hire a Bot)
// load with their first opening instead of with the app: the start bundle was over 3 MB. Each keeps its own Suspense,
// so a call site stays a plain <Page .../>. An update that removed an older chunk reloads the page (main.tsx).
import { Suspense, lazy, type ComponentType, type JSX, type ReactNode } from "react";
import { HireBotSkeleton, ModelsPageSkeleton, SettingsPageSkeleton, UsageSkeleton } from "./skeletons.tsx";

export type PageSkeletonKind = "settings" | "models" | "usage" | "hire";

/** Shimmering page skeleton shown while a lazy-loaded page chunk downloads (docs/ui.md, "Loading and motion"). */
export function PageSkeleton({ label, kind = "settings" }: { label?: string; kind?: PageSkeletonKind } = {}) {
  if (kind === "models") return <ModelsPageSkeleton label={label} />;
  if (kind === "usage") return <UsageSkeleton label={label} />;
  if (kind === "hire") return <HireBotSkeleton label={label} />;
  return <SettingsPageSkeleton label={label} />;
}

export type LazyPage<P extends object> = ((props: P) => JSX.Element) & { preload: () => void };

export function lazyPage<P extends object>(load: () => Promise<ComponentType<P>>, fallback?: ReactNode): LazyPage<P> {
  let pending: Promise<{ default: ComponentType<P> }> | null = null;
  const loadOnce = () => (pending ??= load().then((c) => ({ default: c })));
  const Page = lazy(loadOnce);
  const Lazy = ((props: P) => (
    <Suspense fallback={fallback ?? <PageSkeleton />}>
      <Page {...(props as P & JSX.IntrinsicAttributes)} />
    </Suspense>
  )) as LazyPage<P>;
  Lazy.preload = () => {
    void loadOnce().catch(() => {
      pending = null;
    });
  };
  return Lazy;
}
