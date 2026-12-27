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
