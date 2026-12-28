/** Where in the viewport to put a revealed row. */
export type RevealAlign = "start" | "center" | "end";

/** Configuration of a reveal. */
export interface RevealOptions {
  /** Default `start`. */
  align?: RevealAlign;
  /** Whether to focus the row once it is there, or the first element in it that takes focus. */
  focus?: boolean;
}

/** One call to reveal a row, until its promise is settled. */
export class Reveal {
  readonly key: string;
  readonly align: RevealAlign;
  readonly promise: Promise<HTMLElement | null>;
  /** Null when the row is not to be focused. */
  readonly #focusRow: ((row: HTMLElement) => void) | null;
  #resolve!: (row: HTMLElement | null) => void;

  /** @param focusRow - Focuses a row, for when the options ask for that. */
  constructor(
    key: string,
    { align = "start", focus = false }: RevealOptions,
    focusRow: (row: HTMLElement) => void,
  ) {
    this.key = key;
    this.align = align;
    this.#focusRow = focus ? focusRow : null;
    this.promise = new Promise((resolve) => {
      this.#resolve = resolve;
    });
  }

  /** Px that `row` has to sit above the top of a viewport of `height` px. */
  offset(row: HTMLElement, height: number): number {
    if (this.align === "start") return 0;
    const spare = height - row.getBoundingClientRect().height;
    if (this.align === "end") return -spare;
    // Fails to compile when there is another alignment to tell apart.
    this.align satisfies "center";
    return -spare / 2;
  }

  /** Call once, with null when the row will not be shown. */
  settle(row: HTMLElement | null): void {
    try {
      if (row) this.#focusRow?.(row);
    } catch (error) {
      // The row is there all the same, and the caller waits for it.
      reportError(error);
    }
    this.#resolve(row);
  }
}
