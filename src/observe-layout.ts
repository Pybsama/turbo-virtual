/**
 * Calls `onChange` when the scroller changes size, or when anything beside the
 * list in `host` does, is added or is removed: that moves the list.
 */
export function observeLayout(
  host: HTMLElement,
  scroller: HTMLElement,
  list: HTMLElement,
  onChange: () => void,
  signal: AbortSignal,
): void {
  const sizes = new ResizeObserver(onChange);
  const observeSizes = () => {
    sizes.disconnect();
    sizes.observe(scroller);
    // Not the list itself, which every render resizes.
    for (const child of host.children) if (child !== list) sizes.observe(child);
  };
  // Observing again reports once, also when a child has only been removed.
  const children = new MutationObserver(observeSizes);
  children.observe(host, { childList: true });
  observeSizes();
  signal.addEventListener("abort", () => {
    sizes.disconnect();
    children.disconnect();
  });
}
