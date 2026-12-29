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
