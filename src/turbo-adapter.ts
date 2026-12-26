/** The element as {@link connectTurbo} sees it. */
export interface TurboHost {
  readonly list: HTMLElement;
  /** A refresh has begun; the DOM is still as the reader sees it. May be called more than once per refresh. */
  refreshStarting(): void;
  /** Rows the server sent for the list in this refresh, as HTML. */
  refreshRows(html: string[]): void;
}

/**
 * Reports Turbo's morph refreshes to `host`, and keeps Turbo from morphing its list.
 * The rest of the host is morphed as usual.
 *
 * @returns A function that removes the listeners.
 */
export function connectTurbo(host: HTMLElement & TurboHost): () => void {
  const beforeMorph = (event: Event) => {
    const { target } = event;
    if (target !== host && target !== host.list) return;
    const { newElement } = (event as CustomEvent<{ newElement?: Element }>).detail;
    // Turbo also asks before it removes an element, and has no new one then.
    if (!newElement) return;
    host.refreshStarting();
    if (target === host) return;
    event.preventDefault();
    host.refreshRows([...newElement.children].map((row) => row.outerHTML));
  };
  host.addEventListener("turbo:before-morph-element", beforeMorph);
  return () => host.removeEventListener("turbo:before-morph-element", beforeMorph);
}
