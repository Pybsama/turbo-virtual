import { rowOf } from "./focus.ts";
import { keyOf } from "./renderer.ts";

/** The rows of a list that have to stay mounted, and those that have to stay as they are. */
export class PinnedRows {
  selector: string;
  readonly #list: HTMLElement;
  #keys: ReadonlySet<string> = new Set();
  #held: string | null = null;

  constructor(list: HTMLElement, selector: string) {
    this.#list = list;
    this.selector = selector;
  }

  /** The rows the window has to keep in the DOM, as of the last {@link PinnedRows.update}. */
  get staysMounted(): ReadonlySet<string> {
    return this.#keys;
  }

  /** Whether a row's content must be left alone. So far, for every row that stays mounted. */
  staysAsIs(key: string): boolean {
    return this.#keys.has(key);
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

/** Keys of the rows of `list` that match `selector`. */
function pinnedKeys(list: HTMLElement, selector: string): Set<string> {
  return new Set([...list.children].filter((row) => row.matches(selector)).map(keyOf));
}

function sameKeys(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  return a.size === b.size && [...a].every((key) => b.has(key));
}
