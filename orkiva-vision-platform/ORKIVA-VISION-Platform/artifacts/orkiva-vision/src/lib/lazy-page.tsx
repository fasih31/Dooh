import { createElement, lazy, useState, type ComponentType } from "react";

/** A page whose code is downloaded when it is first needed, or earlier with preload(). */
export type LazyPage<P> = ((props: P) => ReturnType<typeof createElement>) & { preload: () => Promise<void> };

/**
 * Like React's lazy(), with two differences: preload() starts the download from the address, before the page is
 * drawn, and a page that is already here is drawn at once, without its loading line showing for a moment.
 */
export function lazyPage<M, P extends object>(load: () => Promise<M>, pick: (module: M) => ComponentType<P>): LazyPage<P> {
  let here: ComponentType<P> | null = null;
  let asked: Promise<ComponentType<P>> | null = null;
  // A failed download (a lost connection) is asked for again the next time.
  const get = () => (asked ??= load().then((module) => (here = pick(module))).catch((problem: unknown) => { asked = null; throw problem; }));
  // lazy() remembers a failure for good, so each try after one gets a fresh lazy component.
  let waiting = lazy(() => get().then((page) => ({ default: page })));
  const Page = (props: P) => {
    const [Shown] = useState<ComponentType<P>>(() => {
      if (here) return here;
      if (!asked) waiting = lazy(() => get().then((page) => ({ default: page })));
      return waiting as unknown as ComponentType<P>;
    });
    return createElement(Shown, props);
  };
  return Object.assign(Page, { preload: () => get().then(() => undefined) });
}
