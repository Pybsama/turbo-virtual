import type { VirtualItem } from "@tanstack/virtual-core";
import type { ListVirtualizer } from "./scroller.ts";

/** Measures rows for virtual-core, and says which changes in height move the reader. */
export class RowHeights {
  /** The height each row had when it was last laid out. */
  readonly #heights = new WeakMap<Element, number>();
  /** The row measured last. */
  #last: Element | null = null;
  /** Whether that row had not been measured before. */
  #isFirst = false;

  /**
   * A row's height with its fraction. virtual-core rounds, which is lost in absolute
   * layout, but in normal flow adds up over the mounted rows to a blank tail.
   */
  measure(row: HTMLElement, virtualizer: ListVirtualizer): number {
    const known = this.#heights.get(row);
    this.#last = row;
    this.#isFirst = known === undefined;
    // In a hidden list every row measures 0, which would lose the reader's place. A
    // row hidden by itself really has no height.
    if (row.parentElement?.getClientRects().length === 0) {
      return known ?? virtualizer.options.estimateSize(virtualizer.indexFromElement(row));
    }
    const rounded = row.offsetHeight;
    const exact = row.getBoundingClientRect().height;
    // Further apart only when the row is transformed, which layout ignores.
    const height = Math.abs(exact - rounded) < 1 ? exact : rounded;
    this.#heights.set(row, height);
    return height;
  }

  /** Whether `action` has measured `row`. */
  isMeasuredBy(action: () => void, row: HTMLElement): boolean {
    this.#last = null;
    action();
    return this.#last === row;
  }

  /**
   * Whether to scroll along with a change in the height of the row measured last.
   * This is virtual-core's own rule, except that it leaves out rows above a reader
   * who scrolls up, or whom a correction has just moved up. In normal flow those
   * push the reader away like any other.
   */
  movesReader({ start, end }: VirtualItem<string>, virtualizer: ListVirtualizer): boolean {
    const offset = virtualizer.scrollOffset ?? 0;
    // Until a row is measured, its estimated height is what the reader scrolled past.
    return this.#isFirst ? start < offset : end <= offset;
  }
}
