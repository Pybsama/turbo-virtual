import { keyOf } from "./renderer.ts";

/** Where the reader is: a row, and how far it is scrolled past. */
export interface Place {
  key: string;
  /** Px the row's top sits above the scroller's top edge. */
  offset: number;
}

/** Scrollers round to whole pixels, which leaves up to half of one. */
export const TOLERANCE = 0.5;

/**
 * Reads the top visible row from the DOM, placeholders included.
 *
 * @param scrollerTop - The scroller's top edge in client coordinates.
 */
export function readPlace(list: HTMLElement, scrollerTop: number): Place | null {
  for (const row of list.children) {
    const { top, bottom } = row.getBoundingClientRect();
    if (bottom > scrollerTop + TOLERANCE) return { key: keyOf(row), offset: scrollerTop - top };
  }
  return null;
}

/** Remembers the reader's place, and works out how to get back to one. */
export class PlaceKeeper {
  /** Recorded after every render and on every scroll event. */
  last: Place | null = null;
  /** Whether the reader was at the anchor edge after the last render or scroll. */
  lastAtEdge = true;
  /** A restore in progress. */
  pending: Place | null = null;

  /**
   * Px to scroll by so that `pending` is exact, or 0. Clears `pending` when the row
   * is real, in place, and nothing is loading that could still move it.
   */
  correction(
    rows: ReadonlyMap<string, HTMLElement>,
    isPlaceholder: (row: Element) => boolean,
    scrollerTop: number,
    loading: boolean,
  ): number {
    const { pending } = this;
    const row = pending && rows.get(pending.key);
    if (!pending || !row || isPlaceholder(row)) return 0;
    const delta = row.getBoundingClientRect().top - scrollerTop + pending.offset;
    if (Math.abs(delta) > TOLERANCE) return delta;
    if (!loading) this.pending = null;
    return 0;
  }

  /** Gives up the restore, as the reader has taken over. */
  release(): void {
    this.pending = null;
  }
}
