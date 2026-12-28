import type { TurboVirtualListElement } from "turbo-virtual";

// The "Retry" button, for rows that failed to load. The list says when that happens, but
// not when they have loaded after all, so this watches for the last placeholder to go.

const loading = new MutationObserver(hideOnceLoaded);

const button = () => document.getElementById("retry");
const findList = () => document.querySelector<TurboVirtualListElement>("#list");

document.addEventListener("turbo-virtual:error", () => {
  loading.disconnect();
  const retry = button();
  if (retry) retry.hidden = false;
});

// On the document, so that it holds for the button of every body that Turbo brings.
document.addEventListener("click", (event) => {
  const list = findList();
  if (!list || !(event.target as Element).closest("#retry")) return;
  loading.observe(list, { childList: true, subtree: true });
  list.retry();
  // Nothing may be missing: rows in view that were only to be brought up to date.
  hideOnceLoaded();
});

// A refresh has the list ask again for all it needs, also for what had failed.
document.addEventListener("turbo:render", hide);
document.addEventListener("turbo:frame-render", hide);

function hideOnceLoaded(): void {
  // Only placeholders have no id.
  if (!findList()?.querySelector("[data-turbo-virtual-list] > :not([id])")) hide();
}

function hide(): void {
  loading.disconnect();
  const retry = button();
  if (!retry) return;
  // A button that is hidden loses the focus, and the reader their place in the page.
  if (retry === document.activeElement) document.getElementById("rows-answer")?.focus();
  retry.hidden = true;
}
