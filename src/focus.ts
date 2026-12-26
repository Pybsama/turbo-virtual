import { keyOf } from "./renderer.ts";

const FOCUSABLE =
  "a[href], area[href], button, input, select, textarea, summary, iframe, [contenteditable], [tabindex]";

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
  return (
    row && { key: keyOf(row), nth: focusTargets(row).indexOf(element as HTMLElement), element }
  );
}

/**
 * Focuses what `record` describes, without scrolling.
 *
 * @param sameRow - False when `row` only stands in for the recorded one; then the
 * row itself is focused.
 */
export function restoreFocus(row: HTMLElement, record: FocusRecord, sameRow: boolean): void {
  let target: Element = row;
  if (sameRow) {
    target = row.contains(record.element) ? record.element : (focusTargets(row)[record.nth] ?? row);
  }
  if (document.activeElement !== target) {
    (target as HTMLElement).focus({ preventScroll: true });
  }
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

function focusTargets(row: HTMLElement): HTMLElement[] {
  return [row, ...row.querySelectorAll<HTMLElement>(FOCUSABLE)];
}
