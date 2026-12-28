import { focusRow } from "./focus.ts";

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
  readonly #focus: boolean;
  /** When it was called, on the clock of `Event.timeStamp`. */
  readonly #calledAt = performance.now();
  #resolve!: (row: HTMLElement | null) => void;

  constructor(key: string, { align = "start", focus = false }: RevealOptions) {
    this.key = key;
    this.align = align;
    this.#focus = focus;
    this.promise = new Promise((resolve) => {
      this.#resolve = resolve;
    });
  }

  /**
   * Whether `event` began before this was called: the one whose listener called it, or
   * one that was already on its way. So it is not the reader's answer to this reveal.
   */
  isAfter(event: Event): boolean {
    // Both clocks are rounded alike, so an event of the same instant is no later. Without
    // a time there is nothing to tell by, and the event counts as the reader's.
    return event.timeStamp > 0 && event.timeStamp <= this.#calledAt;
  }

  /** Px that `row` has to sit above the top of a viewport of `height` px. */
  offset(row: HTMLElement, height: number): number {
    if (this.align === "start") return 0;
    const spare = height - row.getBoundingClientRect().height;
    return this.align === "end" ? -spare : -spare / 2;
  }

  /** Call once, with null when the row will not be shown. */
  settle(row: HTMLElement | null): void {
    if (this.#focus && row) focusRow(row);
    this.#resolve(row);
  }
}
