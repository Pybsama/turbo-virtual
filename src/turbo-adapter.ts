import type { FrameElement } from "@hotwired/turbo";
import { pageTurbo, turboActivity } from "./turbo-activity.ts";

/** What {@link connectTurbo} reports. */
export interface TurboCallbacks {
  /** A refresh has begun; the DOM is still as the reader sees it. May be called more than once per refresh. */
  refreshStarting(): void;
  /** Rows the server sent for the list in this refresh, as HTML. */
  refreshRows(html: string[]): void;
  /** Turbo has ended something, and nothing is left that a refresh would get in the way of. */
  idle(): void;
}

/**
 * Reports Turbo's morph refreshes of `host`, and when Turbo has become idle. Keeps Turbo
 * from morphing `list` inside the host; the rest of the host is morphed as usual.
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
      callbacks.refreshRows([...newElement.children].map((row) => row.outerHTML));
    },
    { signal },
  );
  turboActivity.onChange(() => {
    // Turbo still holds a visit when it says that the page has loaded.
    queueMicrotask(() => {
      if (!signal.aborted && pageTurbo() && !isBusy(host)) callbacks.idle();
    });
  }, signal);
  return () => listening.abort();
}

/**
 * What became of a request for a refresh: `busy` when Turbo has to finish something first,
 * so ask again when it is idle; `impossible` without Turbo or in a disabled frame.
 */
export type RefreshRequest = "started" | "busy" | "impossible";

/** The frame to reload for a new `host`, if any. Without Turbo it is an unknown element. */
function reloadableFrame(host: HTMLElement): FrameElement | null {
  const frame = host.closest<FrameElement>("turbo-frame[src]");
  return typeof frame?.reload === "function" ? frame : null;
}

/** Whether a refresh of `host` would get in the way of something Turbo is doing. */
function isBusy(host: HTMLElement): boolean {
  const frame = reloadableFrame(host);
  return frame ? turboActivity.isFrameBusy(frame) : turboActivity.isPageBusy;
}

/** Asks the server for a new `host`: through the closest frame that can reload, or else the page. */
export function requestRefresh(host: HTMLElement): RefreshRequest {
  const frame = reloadableFrame(host);
  const Turbo = pageTurbo();
  if (!frame && !Turbo) return "impossible";
  if (isBusy(host)) return "busy";
  if (frame) {
    void frame.reload();
    // One that is disabled does not load.
    return turboActivity.isFrameBusy(frame) ? "started" : "impossible";
  }
  // Turbo takes a replace visit to the same path for a page refresh. Its own
  // `session.refresh` does nothing on a page with a `<base>`.
  Turbo!.visit(location.href, { action: "replace", shouldCacheSnapshot: false });
  return "started";
}
