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
