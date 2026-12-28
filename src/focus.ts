import { keyOf } from "./renderer.ts";

// What may take focus, not what does: each is tried. One list for recording a position
// in a row and for finding it again, so that both count alike.
const FOCUSABLE =
  "a[href], area[href], button, input, select, textarea, summary, iframe, " +
  "audio[controls], video[controls], [contenteditable], [tabindex]";

/** What has a `focus` method: an HTML, SVG or MathML element. */
type Focusable = Element & HTMLOrSVGElement;

/** Which element of which row has focus. */
export interface FocusRecord {
  key: string;
  /** Position among the row and its focusable descendants. */
  nth: number;
  element: Element;
}

/** The focused element, when it is in a row of `list`. */
export function captureFocus(list: HTMLElement): FocusRecord | null {
  const element = document.activeElement;
  const row = element && rowOf(list, element);
  if (!element || !row) return null;
  // Any element, as the one with focus need not be among them.
  const targets: readonly Element[] = focusTargets(row);
  return { key: keyOf(row), nth: targets.indexOf(element), element };
}

/**
 * Focuses what `record` describes, without scrolling.
 *
 * @param sameRow - False when `row` only stands in for the recorded one. Then the row is
 * focused, or the first element in it that takes focus when the row cannot.
 */
export function restoreFocus(row: HTMLElement, record: FocusRecord, sameRow: boolean): void {
  if (sameRow) {
    const targets = focusTargets(row);
    const kept = row.contains(record.element) ? (record.element as Focusable) : null;
    // What had focus, or what is in its place. If that no longer takes focus, as a button
    // that is now disabled, then the row or the first element in it that does.
    focusFirst([...new Set([kept ?? targets[record.nth] ?? row, ...targets])]);
  } else if (document.activeElement === record.element) {
    // Focus has left the list with its row, and stays there unless this row can hold it.
    focusFirst([row]);
  } else {
    focusRow(row);
  }
}

/** Focuses `row`, or the first element in it that takes focus when it cannot, without scrolling. */
export function focusRow(row: HTMLElement): void {
  focusFirst(focusTargets(row));
}

/**
 * Focuses the first of `targets` that takes focus. Trying is the only test that knows of
 * everything that keeps an element from it: `disabled`, `inert`, `display: none`, a
 * hidden input.
 */
function focusFirst(targets: readonly Focusable[]): void {
  for (const target of targets) {
    if (document.activeElement === target) {
      // Nothing to try on one that is losing focus.
      if (isLosingFocus(target)) continue;
      return;
    }
    if (takesFocus(target)) return;
  }
}

/**
 * Whether the browser is about to take focus from `element`. It still names an element
 * as the active one for a while after that has been disabled, hidden or made inert.
 */
function isLosingFocus(element: Element): boolean {
  // By the prototype, as in `takesFocus`: a form can have controls of these names.
  // oxlint-disable-next-line typescript/unbound-method -- called on `element` below
  const { matches, closest, checkVisibility } = Element.prototype;
  if (matches.call(element, ":disabled") || closest.call(element, "[inert]")) return true;
  // Not in every browser that the element runs in. Without the option, `visibility: hidden`
  // does not count; older browsers know it by its first name.
  const visibility = { visibilityProperty: true, checkVisibilityCSS: true };
  return checkVisibility?.call(element, visibility) === false;
}

/**
 * Tries to focus `target`, and answers whether it got focus, also when a listener has
 * passed focus on since, or given it back to what had it.
 */
function takesFocus(target: Focusable): boolean {
  const before = document.activeElement;
  let focused = false;
  const note = () => {
    focused = true;
  };
  // Not the methods as `target` has them: a form has its controls as properties, and one
  // named `focus` stands in the method's place. Other elements keep their own, as an
  // SVG element with a `tabindex` is no HTML element.
  // oxlint-disable-next-line typescript/unbound-method -- called on `target` below
  const { addEventListener, removeEventListener } = EventTarget.prototype;
  // oxlint-disable-next-line typescript/unbound-method -- called on `target` below
  const focus = target instanceof HTMLFormElement ? HTMLElement.prototype.focus : target.focus;
  addEventListener.call(target, "focus", note);
  try {
    focus.call(target, { preventScroll: true });
  } finally {
    removeEventListener.call(target, "focus", note);
  }
  // A document that has no focus itself moves it without an event. A listener cannot
  // have given it back then.
  return focused || document.activeElement !== before;
}

/** Keys of the rows of `list` that match `selector`. */
export function pinnedKeys(list: HTMLElement, selector: string): Set<string> {
  return new Set([...list.children].filter((row) => row.matches(selector)).map(keyOf));
}

/** The rows of a list that have to stay mounted. */
export class PinnedRows {
  selector: string;
  readonly #list: HTMLElement;
  #keys: ReadonlySet<string> = new Set();
  #held: string | null = null;

  constructor(list: HTMLElement, selector: string) {
    this.#list = list;
    this.selector = selector;
  }

  /** As of the last {@link PinnedRows.update}. */
  get keys(): ReadonlySet<string> {
    return this.#keys;
  }

  /** The row given to {@link PinnedRows.hold}, while that counts. */
  get held(): string | null {
    return this.#held;
  }

  /**
   * Pins a row that has no focus, though not because the reader left it, until focus
   * next enters the list. Null lets go of it. Counts from the next update.
   */
  hold(key: string | null): void {
    this.#held = key;
  }

  /** Works the pinned rows out from the DOM. Answers whether they have changed. */
  update(): boolean {
    const before = this.#keys;
    this.#keys = this.#read();
    return !sameKeys(before, this.#keys);
  }

  /**
   * Calls `onChange` when the pinned rows may no longer be what they were at the
   * last update.
   *
   * @param isHidden - Whether the list is not being shown.
   */
  observe(onChange: () => void, isHidden: () => boolean, signal: AbortSignal): void {
    const check = () => {
      if (!sameKeys(this.#keys, this.#read())) onChange();
    };
    this.#list.addEventListener(
      "focusin",
      () => {
        this.#held = null;
        check();
      },
      { signal },
    );
    this.#list.addEventListener(
      "focusout",
      ({ target, relatedTarget }) => {
        const key = keyOf(rowOf(this.#list, target as Node) ?? this.#list);
        if (isHidden() && this.#keys.has(key)) this.#held = key;
        // Focus moving inside the list is judged on arrival: in between, no row has
        // it, and a row that is only passed through would be updated.
        else if (!this.#list.contains(relatedTarget as Node | null)) check();
      },
      { signal },
    );
    const attributes = new MutationObserver(check);
    attributes.observe(this.#list, { attributes: true, subtree: true });
    signal.addEventListener("abort", () => attributes.disconnect());
  }

  #read(): Set<string> {
    const keys = pinnedKeys(this.#list, this.selector);
    if (this.#held !== null) keys.add(this.#held);
    return keys;
  }
}

function sameKeys(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  return a.size === b.size && [...a].every((key) => b.has(key));
}

function rowOf(list: HTMLElement, node: Node): HTMLElement | null {
  const row = [...list.children].find((candidate) => candidate.contains(node));
  return (row as HTMLElement | undefined) ?? null;
}

function focusTargets(row: HTMLElement): Focusable[] {
  return [row, ...row.querySelectorAll<Focusable>(FOCUSABLE)];
}
