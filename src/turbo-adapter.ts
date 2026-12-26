/** The part of `window.Turbo` that this package uses. */
interface Turbo {
  morphElements?(current: Element, next: Element): void;
  navigator?: { currentVisit?: object | null; formSubmission?: { state?: string } | null };
  visit(url: string, options: { action: "replace"; shouldCacheSnapshot: boolean }): void;
}

/** `window.Turbo`, when the page runs Turbo. */
export function pageTurbo(): Turbo | undefined {
  return (window as { Turbo?: Turbo }).Turbo;
}

/** What {@link connectTurbo} reports. */
export interface TurboCallbacks {
  /** A refresh has begun; the DOM is still as the reader sees it. May be called more than once per refresh. */
  refreshStarting(): void;
  /** Rows the server sent for the list in this refresh, as HTML. */
  refreshRows(html: string[]): void;
  /** A visit or form submission has ended, and no other is under way. */
  idle(): void;
}

/**
 * Whether a visit or a form submission of the page is under way, which a new visit would
 * cancel. Both are undocumented; should Turbo drop them, it counts as idle.
 */
function isBusy({ navigator }: Turbo): boolean {
  const { currentVisit, formSubmission } = navigator ?? {};
  // Turbo keeps a submission that has ended.
  const isSubmitting = formSubmission?.state != null && formSubmission.state !== "stopped";
  return currentVisit != null || isSubmitting;
}

/** Whether Turbo is yet to render the page that a form submission was answered with. */
function bringsPage(submitEnd: Event): boolean {
  const { success, fetchResponse } = (
    submitEnd as CustomEvent<{ success?: boolean; fetchResponse?: { contentType?: string | null } }>
  ).detail;
  // Turbo gives no `success` for a response that it rejects.
  return success !== undefined && fetchResponse?.contentType?.startsWith("text/html") === true;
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
  const beforeMorph = (event: Event) => {
    const { target } = event;
    if (target !== host && target !== list) return;
    const { newElement } = (event as CustomEvent<{ newElement?: Element }>).detail;
    // Turbo also asks before it removes an element, and has no new one then.
    if (!newElement) return;
    callbacks.refreshStarting();
    if (target === host) return;
    event.preventDefault();
    callbacks.refreshRows([...newElement.children].map((row) => row.outerHTML));
  };
  const listening = new AbortController();
  const { signal } = listening;
  host.addEventListener("turbo:before-morph-element", beforeMorph, { signal });

  const reportIdle = () => {
    // Turbo still holds the visit when it says that the page has loaded.
    queueMicrotask(() => {
      const Turbo = pageTurbo();
      if (!signal.aborted && Turbo && !isBusy(Turbo)) callbacks.idle();
    });
  };
  document.addEventListener("turbo:load", reportIdle, { signal });
  // A rejected form is rendered without a visit, so no load follows.
  document.addEventListener("turbo:render", reportIdle, { signal });
  document.addEventListener(
    "turbo:submit-end",
    (event) => {
      if (!bringsPage(event)) reportIdle();
    },
    { signal },
  );
  return () => listening.abort();
}

/**
 * What became of a request for a refresh: `busy` when Turbo has to finish something first,
 * so ask again when it is idle; `impossible` without Turbo.
 */
export type RefreshRequest = "started" | "busy" | "impossible";

/** Asks the server for a new `host`: through the closest frame that can reload, or else the page. */
export function requestRefresh(host: HTMLElement): RefreshRequest {
  const frame = host.closest<HTMLElement & { reload?(): Promise<void> }>("turbo-frame[src]");
  // Without Turbo it is an unknown element.
  if (frame?.reload) {
    void frame.reload();
    return "started";
  }
  const Turbo = pageTurbo();
  if (!Turbo) return "impossible";
  if (isBusy(Turbo)) return "busy";
  // Turbo takes a replace visit to the same path for a page refresh. Its own
  // `session.refresh` does nothing on a page with a `<base>`.
  Turbo.visit(location.href, { action: "replace", shouldCacheSnapshot: false });
  return "started";
}
