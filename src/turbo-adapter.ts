import type { FrameElement } from "@hotwired/turbo";
import { pageTurbo } from "./page-turbo.ts";
import { turboActivity } from "./turbo-activity.ts";

/** What {@link connectTurbo} reports. */
export interface TurboCallbacks {
  /** A refresh has begun; the DOM is still as the reader sees it. May be called more than once per refresh. */
  refreshStarting(): void;
  /** The list element the server sent in this refresh, with its rows. */
  refreshList(next: Element): void;
}

/**
 * Reports Turbo's morph refreshes of `host`. Keeps Turbo from morphing `list` inside the
 * host; the rest of the host is morphed as usual.
 *
 * @returns A function that removes the listeners.
 */
export function connectTurbo(
  host: HTMLElement,
  list: HTMLElement,
  callbacks: TurboCallbacks,
): () => void {
  const listening = new AbortController();
  const { signal } = listening;
  host.addEventListener(
    "turbo:before-morph-element",
    (event) => {
      const { target } = event;
      if (target !== host && target !== list) return;
      // Turbo also asks before it removes an element, and has no new one then.
      const newElement = event.detail.newElement as Element | undefined;
      if (!newElement) return;
      callbacks.refreshStarting();
      if (target === host) return;
      event.preventDefault();
      callbacks.refreshList(newElement);
    },
    { signal },
  );
  return () => listening.abort();
}

/**
 * Calls `idle` whenever Turbo has ended something, and nothing is left that a refresh of
 * `host` would get in the way of. Has the package follow what Turbo does from now on.
 */
export function onTurboIdle(host: HTMLElement, idle: () => void, signal: AbortSignal): void {
  turboActivity().onChange(() => {
    // Turbo still holds a visit when it says that the page has loaded.
    queueMicrotask(() => {
      if (!signal.aborted && pageTurbo() && !isBusy(host)) idle();
    });
  }, signal);
}

/**
 * What became of a request for a refresh: once started, a signal that is aborted if the
 * refresh is canceled. `busy` when Turbo has to finish something first, so ask again when
 * it is idle; `impossible` without Turbo, in a disabled frame, or when the application
 * prevents the visit.
 */
export type RefreshRequest = AbortSignal | "busy" | "impossible";

/** The frame to reload for a new `host`, if any. Without Turbo it is an unknown element. */
function reloadableFrame(host: HTMLElement): FrameElement | null {
  const frame = host.closest<FrameElement>("turbo-frame[src]");
  return typeof frame?.reload === "function" ? frame : null;
}

/** Whether a refresh of `host` would get in the way of something Turbo is doing. */
function isBusy(host: HTMLElement): boolean {
  const frame = reloadableFrame(host);
  return frame ? turboActivity().isFrameBusy(frame) : turboActivity().isPageBusy;
}

/** Asks the server for a new `host`: through the closest frame that can reload, or else the page. */
export function requestRefresh(host: HTMLElement): RefreshRequest {
  const frame = reloadableFrame(host);
  const Turbo = pageTurbo();
  if (!frame && !Turbo) return "impossible";
  if (isBusy(host)) return "busy";
  if (frame) {
    void frame.reload();
    return turboActivity().frameSignal(frame) ?? "impossible";
  }
  // Turbo takes a replace visit to the same path for a page refresh. Its own
  // `session.refresh` does nothing on a page with a `<base>`.
  Turbo!.visit(location.href, { action: "replace", shouldCacheSnapshot: false });
  return turboActivity().visitSignal ?? "impossible";
}
