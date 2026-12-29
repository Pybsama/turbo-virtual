import { keyOf } from "./renderer.ts";
import type { Scroller } from "./scroller.ts";

/** Where the reader is: a row, and how far it is scrolled past. */
export interface Place {
  key: string;
  /** Px the row's top sits above the scroller's top edge. */
  offset: number;
}

/** Scrollers round to whole pixels, which leaves up to half of one. */
export const TOLERANCE = 0.5;

/** Reads the top visible row from the DOM, placeholders included. */
export function readPlace(list: HTMLElement, scroller: Scroller): Place | null {
  const { top: edge, zoom } = scroller;
  for (const row of list.children) {
    const { top, bottom } = row.getBoundingClientRect();
    if ((bottom - edge) / zoom > TOLERANCE) return { key: keyOf(row), offset: (edge - top) / zoom };
  }
  return null;
}
