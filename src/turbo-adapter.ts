/** The part of `window.Turbo` that this package uses. */
interface Turbo {
  morphElements?(current: Element, next: Element): void;
  navigator?: { currentVisit?: object };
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
}

/**
 * Reports Turbo's morph refreshes of `host`, and keeps Turbo from morphing `list`
 * inside it. The rest of the host is morphed as usual.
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
  host.addEventListener("turbo:before-morph-element", beforeMorph);
  return () => host.removeEventListener("turbo:before-morph-element", beforeMorph);
}

/** Asks the server for a new `host`: through the closest frame that can reload, or else the page. */
export function requestRefresh(host: HTMLElement): void {
  const frame = host.closest<HTMLElement & { reload?(): Promise<void> }>("turbo-frame[src]");
  // Without Turbo it is an unknown element.
  if (frame?.reload) {
    void frame.reload();
    return;
  }
  const Turbo = pageTurbo();
  // A visit under way renders the page in any case, and ours would cancel it.
  if (Turbo?.navigator?.currentVisit) return;
  // Turbo takes a replace visit to the same path for a page refresh. Its own
  // `session.refresh` does nothing on a page with a `<base>`.
  Turbo?.visit(location.href, { action: "replace", shouldCacheSnapshot: false });
}
