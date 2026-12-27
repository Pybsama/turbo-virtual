// The entry of the page without Turbo. Nothing here may import Turbo, nor a module that
// does. The styles come first, as in main.ts.
import "./playground.css";
import "turbo-virtual";
import { setBringList } from "./controls.ts";
import "./go-to.ts";
import "./retry.ts";
import { startStatus } from "./status.ts";

startStatus();

// Read and not assumed: Turbo stays in a window that it was once loaded in.
const hasTurbo = "Turbo" in window;
document.getElementById("has-turbo")!.textContent = hasTurbo ? "yes" : "no";
document.getElementById("reload")!.hidden = !hasTurbo;

let latest = 0;

/**
 * Loads the order that the server has now and sets it on the list. Answers whether it did,
 * or null when a later call has come first: that one then answers for the list.
 */
async function loadOrder(): Promise<boolean | null> {
  // Two answers can arrive in either order, and the older one must not win.
  const call = ++latest;
  try {
    const response = await fetch("/order?list=mailbox");
    if (!response.ok) throw new Error(`The server answered ${response.status}.`);
    const { keys, version } = (await response.json()) as { keys: string; version: string };
    if (call !== latest) return null;
    showOrder(keys, version);
    return true;
  } catch {
    return call === latest ? false : null;
  }
}

/** Puts an order into the page: on the list, and in the count that the server wrote. */
function showOrder(keys: string, version: string): void {
  const list = document.getElementById("list")!;
  // Nothing in between that waits: the element takes both as one refresh.
  list.setAttribute("keys", keys);
  list.setAttribute("version", version);
  // The element looks after its rows only. With Turbo, the morph brings the new count.
  const count = keys.split(" ").filter(Boolean).length;
  document.getElementById("count")!.textContent = count.toLocaleString("en-US");
}

setBringList(async () => (await loadOrder()) === true);

document.getElementById("load-order")!.addEventListener("click", async () => {
  const isLoaded = await loadOrder();
  if (isLoaded === null) return;
  const line = document.getElementById("change-status")!;
  line.textContent = isLoaded ? "" : "The new order could not be loaded.";
});
