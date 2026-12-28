import type { TurboVirtualListElement } from "turbo-virtual";

// The forms and buttons that change the list on the server. No import of Turbo: a
// page without it has such buttons too.

/** The buttons whose form is about to be submitted. */
const waiting = new WeakSet<HTMLButtonElement>();

// On the document, so that it holds for every body that Turbo brings. Turbo reads the
// fields of a form after this, and leaves a submission alone once it is prevented.
document.addEventListener("submit", (event) => {
  const form = event.target as HTMLFormElement;
  if (!form.matches("[data-change]")) return;
  const problem = form.matches("[data-top-message]") ? nameTopMessage(form) : "";
  if (problem) event.preventDefault();
  const line = document.getElementById("change-status");
  if (line) line.textContent = problem;
});

document.addEventListener("click", (event) => {
  const button = (event.target as Element).closest<HTMLButtonElement>("button[data-submit-after]");
  if (!button || waiting.has(button)) return;
  waiting.add(button);
  setTimeout(() => {
    waiting.delete(button);
    // Does nothing if the reader has gone to another page. The focus stays where it is.
    button.form?.requestSubmit();
  }, Number(button.dataset["submitAfter"]));
});

/** How a page without a frame gets the list that the server has now. */
let bringList = async (): Promise<boolean> => false;

/** Sets that. Each entry has its own way, as only one of them has Turbo. */
export function setBringList(bring: () => Promise<boolean>): void {
  bringList = bring;
}

document.addEventListener("click", async (event) => {
  const button = (event.target as Element).closest<HTMLButtonElement>("button[data-fetch]");
  if (!button) return;
  const path = button.dataset["fetch"]!;
  const outcome = await post(path);
  // The reader may have gone to another page, whose status line and frame are not for this.
  if (!button.isConnected) return;
  say(SAID[outcome]);
  // "Release held rows" leaves the list as it is. A reload would ask for the rows in view
  // again, and the server would hold those too.
  if (outcome === "refused" || !path.startsWith("/mailbox/")) return;
  const frame = document.querySelector<Frame>("turbo-frame#mailbox");
  if (outcome === "made") {
    // Where the list is not in a frame, the page goes on showing the old order.
    const isCurrent = frame && (await reload(frame));
    if (isCurrent === false && button.isConnected) say(NOT_SHOWN);
    return;
  }
  // The change may have been made, and a second try would then make another. So the reader
  // gets to see the list as it is, and is told so only once it is there.
  const isCurrent = frame ? await reload(frame) : await bringList();
  if (isCurrent && button.isConnected) say(`${SAID.unknown} The list below shows what it has now.`);
});

/** What became of a change: it is unknown when no answer came, as only that may be lost. */
type Outcome = "made" | "refused" | "unknown";

const SAID: Record<Outcome, string> = {
  made: "",
  refused: "The server did not make the change.",
  unknown: "No answer from the server.",
};

const NOT_SHOWN =
  "The change was made, but the list could not be loaded. Reload the page to see it.";

/** Asks the server for a change. */
async function post(path: string): Promise<Outcome> {
  try {
    const headers = { Accept: "application/json" };
    return (await fetch(path, { method: "POST", headers })).ok ? "made" : "refused";
  } catch {
    return "unknown";
  }
}

type Frame = HTMLElement & { reload(): Promise<void> };

/** Ends the wait for the reload before this one. */
let endLast = () => {};

/**
 * Has the frame load its own URL again. It morphs what comes, as it has `refresh="morph"`:
 * that is what keeps the reader's place. Answers whether the list came, or null when a
 * later reload has replaced this one: that one then answers for the list.
 */
function reload(frame: Frame): Promise<boolean | null> {
  // Turbo cancels a reload that is still under way, and its promise then never settles.
  endLast();
  return new Promise((resolve) => {
    const listeners = new AbortController();
    const { signal } = listeners;
    const end = (hasCome: boolean | null) => {
      listeners.abort();
      resolve(hasCome);
    };
    endLast = () => end(null);
    // Only this event says that the list came. The attribute `complete` does not, as Turbo
    // sets it for an answer without the frame too.
    frame.addEventListener("turbo:frame-render", () => end(true), { signal });
    // For such an answer, an error page say, Turbo would put "Content missing" in place of
    // the list. The old list is of more use.
    frame.addEventListener("turbo:frame-missing", (event) => event.preventDefault(), { signal });
    // The promise resolves also when nothing came, but after the event when the list did.
    frame.reload().then(
      () => end(false),
      () => end(false),
    );
  });
}

function say(text: string): void {
  // The basic page has only the line of its form.
  const line = document.getElementById("change-status") ?? document.getElementById("go-to-status");
  if (line) line.textContent = text;
}

/**
 * Writes the message at the top of the view into the form, and the version of the order
 * that the reader sees. Answers why not when there is none to act on.
 */
function nameTopMessage(form: HTMLFormElement): string {
  const list = document.querySelector<TurboVirtualListElement>("#list")!;
  if (list.stale) return "This list is out of date.";
  // The place can be a placeholder's: a message that the reader has not seen.
  const key = list.place?.key;
  const row = key === undefined ? null : document.getElementById(key);
  if (!row || !list.contains(row)) return "Wait for the rows to load.";
  const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement;
  field("id").value = row.id;
  field("version").value = list.getAttribute("version")!;
  return "";
}
