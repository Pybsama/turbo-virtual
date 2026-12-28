import { type Place, PlaceKeeper, readPlace } from "./place.ts";
import { Reveal, type RevealOptions } from "./reveal.ts";
import type { ListOptions, ListVirtualizer, Scroller } from "./scroller.ts";

/** What the reader does to scroll, or to act on what is in view. */
const TAKEOVERS = ["wheel", "touchstart", "pointerdown", "keydown"];

/** What {@link ReaderPosition} needs to know of the list. */
export interface ReaderPositionOptions {
  scroller: Scroller;
  list: HTMLElement;
  /** Whether the list opens, and is held, at its end. */
  opensAtEnd: () => boolean;
  /** The index of a row, or -1 when it is not in the list. */
  indexOf: (key: string) => number;
  isPlaceholder: (row: Element) => boolean;
  /** Whether any rows are on their way. */
  isLoading: () => boolean;
  /** Whether a row's content is held, and the order of the list is not known to be wrong. */
  isConfirmed: (key: string) => boolean;
  /** Whether a row's content cannot be had, or confirmed. */
  isUnavailable: (key: string) => boolean;
  /** Whether the order of the list is known to be wrong, so that no row can be confirmed. */
  isRefuted: () => boolean;
  /** Whether a refresh is to come that may change that. */
  isBeingRefreshed: () => boolean;
  /** Focuses a row, for a reveal that asks for it. */
  focusRow: (row: HTMLElement) => void;
  /** Ends all listening. */
  signal: AbortSignal;
}

/**
 * Where the reader is in the list, and the only one to scroll it: tells our own
 * scrolling from the reader's, holds the end of the list, and reveals rows.
 */
export class ReaderPosition {
  readonly #options: ReaderPositionOptions;
  readonly #scroller: Scroller;
  /** Null until {@link ReaderPosition.attach}. */
  #virtualizer: ListVirtualizer | null = null;
  readonly #place = new PlaceKeeper();
  /** Under way until settled; until then its row is the pending place. */
  #reveal: Reveal | null = null;
  /**
   * When the reveal was last called whose place may still be pending, on the clock of
   * `Event.timeStamp`; 0 after a release. Outlasts the reveal's promise, which settles as
   * soon as the row is there, while the place is held for as long as rows that can move
   * it are loading. Not set back when the place is reached: no event from before it can
   * come by then.
   */
  #revealedAt = 0;
  /** Where the scroller was when we last scrolled, rendered or noticed a scroll. */
  #settledAt = 0;
  /** Where the scroller was when the place was last recorded. */
  #recordedAt = 0;
  /** Whether virtual-core has scrolled while hidden, which a scroller ignores. */
  #scrollOwed = false;
  /** Tells virtual-core where the scroller is, ahead of the scroll event. */
  #reportOffset!: () => void;

  constructor(options: ReaderPositionOptions) {
    this.#options = options;
    this.#scroller = options.scroller;
    for (const type of TAKEOVERS) {
      this.#scroller.target.addEventListener(
        type,
        (event) => {
          if (!this.#isBeforeReveal(event)) this.release();
        },
        { passive: true, signal: options.signal },
      );
    }
  }

  /** The reader's place as last recorded. */
  get last(): Place | null {
    return this.#place.last;
  }

  /**
   * The place to {@link ReaderPosition.restore} after a change that is about to be made:
   * the one being restored already, or else the one in the DOM. Null for a reader at
   * the edge where the list opens, who stays there.
   */
  get current(): Place | null {
    const { pending, last, lastAtEdge } = this.#place;
    const virtualizer = this.#virtualizer;
    if (!virtualizer || this.isHidden) return pending ?? (lastAtEdge ? null : last);
    if (pending && !this.#hasReaderMoved()) return pending;
    if (this.isAtEdge) return null;
    // A morph that has changed what is above the list has moved the rows already.
    if (Math.abs(this.#scroller.offset - this.#recordedAt) <= 1) return last;
    return readPlace(this.#options.list, this.#scroller.top);
  }

  /** Whether the reader is at the edge where the list opens. */
  get isAtEdge(): boolean {
    const { lastAtEdge } = this.#place;
    if (!this.#virtualizer || this.isHidden) return lastAtEdge;
    return this.#isAtEdge(this.#virtualizer) || (lastAtEdge && !this.#hasMoved());
  }

  /** Whether there is no window to work out, as the scroller has no height. */
  get isHidden(): boolean {
    // Shown again, virtual-core has no window either until it hears of it.
    return this.#scroller.height === 0 || this.#virtualizer?.scrollRect?.height === 0;
  }

  /** The list's offset inside the scroller's content. */
  get scrollMargin(): number {
    return this.#scroller.offsetOf(this.#options.list);
  }

  /** How far the top edge of the visible area is below the top of the list. */
  get edge(): number {
    return this.#scroller.offset - this.scrollMargin;
  }

  /** The options with which virtual-core reads and writes the scroll offset. */
  get scrolling(): Pick<ListOptions, "scrollToFn" | "observeElementOffset"> {
    const { scrollToFn, observeElementOffset } = this.#scroller.options;
    return {
      scrollToFn: (offset, options, virtualizer) => {
        if (this.isHidden) {
          this.#scrollOwed = true;
          return;
        }
        // Not the scroller's `scroll-behavior`: positions on the way would read as
        // the reader's.
        scrollToFn(offset, { ...options, behavior: "instant" }, virtualizer);
        this.#scroller.noteListScroll();
        this.#settledAt = this.#scroller.offset;
      },
      observeElementOffset: (virtualizer, report) => {
        // Or its next correction, worked out from the old offset, would undo the scroll.
        this.#reportOffset = () => report(this.#scroller.offset, true);
        return observeElementOffset(virtualizer, (offset, isScrolling) => {
          // It also reads the offset some time after a scroll. A hidden scroller
          // answers 0 then, and is back in place when shown without an event.
          report(this.isHidden ? (virtualizer.scrollOffset ?? offset) : offset, isScrolling);
        });
      },
    };
  }

  /**
   * Starts following a virtualizer. Call before it attaches to the scroller: when its
   * own listener renders, it has to be known whether the reader has left the end.
   */
  attach(virtualizer: ListVirtualizer): void {
    this.#virtualizer = virtualizer;
    this.#scroller.target.addEventListener(
      "scroll",
      () => {
        if (this.isHidden) return;
        this.#noticeScroll(virtualizer);
        this.#record();
      },
      { passive: true, signal: this.#options.signal },
    );
  }

  /**
   * The scroll offset at which the last row meets the bottom of the viewport.
   * virtual-core's own end is the scroller's, and reads as left once rows are added.
   */
  endOffset(virtualizer: ListVirtualizer): number {
    const end = this.scrollMargin + virtualizer.getTotalSize();
    return Math.max(0, end - this.#scroller.height);
  }

  /** Starts revealing a row. Every render from now on brings it closer. */
  reveal(key: string, options: RevealOptions): Promise<HTMLElement | null> {
    // Or scrolling from before this call would read as the reader taking over.
    this.catchUp();
    this.release();
    this.#reveal = new Reveal(key, options, this.#options.focusRow);
    this.#revealedAt = performance.now();
    this.#place.pending = { key, offset: 0 };
    this.#scroller.startSeeking(this);
    return this.#reveal.promise;
  }

  /** Stops scrolling to a place: the reader or something newer goes first. */
  release(): void {
    const reveal = this.#reveal;
    if (this.#place.pending) this.#virtualizer?.cancelScroll();
    this.#place.release();
    this.#scroller.stopSeeking(this);
    this.#revealedAt = 0;
    this.#reveal = null;
    reveal?.settle(null);
  }

  /** Ends a reveal that nothing can come of any more. Also for a hidden list, which is not rendered. */
  settleHopeless(): void {
    if (!this.#reveal) return;
    const { isUnavailable, isRefuted, isBeingRefreshed } = this.#options;
    if (isBeingRefreshed()) return;
    if (isRefuted() || isUnavailable(this.#reveal.key)) this.release();
  }

  /** Brings the reader back to a place, over the next renders. Null leaves them be. */
  restore(place: Place | null): void {
    const { pending } = this.#place;
    // A reveal of a row that is still there goes on.
    if (pending && pending.key === place?.key) return;
    this.release();
    this.#place.pending = place;
    if (place) this.#scroller.startSeeking(this);
  }

  /**
   * Scrolls to about where the place being restored is, before a render. Rendering
   * the old offset first would unmount the rows in view when they have moved far.
   */
  approach(): void {
    const { pending } = this.#place;
    const virtualizer = this.#virtualizer;
    if (!pending || !virtualizer || this.isHidden) return;
    const before = this.#scroller.offset;
    this.#scrollToPlace(virtualizer, pending);
    // Without a scroll event to follow, virtual-core would go on as if scrolling.
    if (this.#scroller.offset !== before) this.#reportOffset();
  }

  /**
   * Takes in scrolling whose event may be still to come. Call before the list changes:
   * the end of the list is then no longer where the reader left it.
   */
  catchUp(): void {
    if (!this.#virtualizer || this.isHidden) return;
    if (this.#noticeScroll(this.#virtualizer)) this.#reportOffset();
  }

  /** Call at the start of a render, before the window is read. */
  beforeRender(virtualizer: ListVirtualizer): void {
    this.catchUp();
    if (this.#scrollOwed) {
      this.#scrollOwed = false;
      virtualizer.scrollToOffset(virtualizer.scrollOffset ?? 0);
    }
  }

  /** A row can scroll as it connects, before its height corrects the scroll offset. */
  beforeMeasure(): void {
    // While restoring a place, mounting rows can clamp the offset or move focus.
    // Neither means the reader has given up that place.
    if (!this.#place.pending && this.#hasMoved()) this.catchUp();
  }

  /** Scrolls to where the reader should be after a render, and records the place. */
  afterRender(virtualizer: ListVirtualizer, rows: ReadonlyMap<string, HTMLElement>): void {
    const place = this.#place;
    if (place.pending) {
      this.#seek(virtualizer, rows, place.pending);
    } else if (this.#options.opensAtEnd() && place.lastAtEdge && !this.#isAtEdge(virtualizer)) {
      virtualizer.scrollToOffset(this.endOffset(virtualizer));
    }
    this.#settledAt = this.#scroller.offset;
    this.#record();
    place.lastAtEdge = this.#isAtEdge(virtualizer);
    this.#settleReveal(virtualizer, rows);
  }

  /**
   * Whether `event` began before the reveal was called whose place is pending: the one
   * whose listener called it, or one that was already on its way. So it is not the
   * reader's answer to that reveal.
   */
  #isBeforeReveal(event: Event): boolean {
    // Both clocks are rounded alike, so an event of the same instant is no later. Without
    // a time there is nothing to tell by, and the event counts as the reader's.
    return event.timeStamp > 0 && event.timeStamp <= this.#revealedAt;
  }

  /** Whether the list's first row, or its last when held at its end, is at its edge. */
  #isAtEdge(virtualizer: ListVirtualizer): boolean {
    const { offset } = this.#scroller;
    if (!this.#options.opensAtEnd()) return offset <= virtualizer.options.scrollMargin + 1;
    return Math.abs(offset - this.endOffset(virtualizer)) <= 1;
  }

  #record(): void {
    this.#place.last = readPlace(this.#options.list, this.#scroller.top);
    this.#recordedAt = this.#scroller.offset;
  }

  /** Whether the reader has scrolled, and not another list in the same scroller. */
  #hasReaderMoved(): boolean {
    return this.#hasMoved() && !this.#scroller.isWhereListPutIt;
  }

  /** Whether someone else has scrolled since this was last noted. */
  #hasMoved(): boolean {
    return Math.abs(this.#scroller.offset - this.#settledAt) > 1;
  }

  /** Notes, and answers, whether someone else has scrolled since this was last noted. */
  #noticeScroll(virtualizer: ListVirtualizer): boolean {
    // An event for our own scrolling can come after the next resize: the end has
    // then moved, but the reader has not.
    const moved = this.#hasMoved();
    if (moved) {
      if (this.#hasReaderMoved()) {
        this.#scroller.noteReaderScroll();
        this.release();
      }
      this.#settledAt = this.#scroller.offset;
    }
    this.#place.lastAtEdge = this.#isAtEdge(virtualizer) || (this.#place.lastAtEdge && !moved);
    return moved;
  }

  /** Scrolls towards the pending place, or the last bit when its row is mounted. */
  #seek(
    virtualizer: ListVirtualizer,
    rows: ReadonlyMap<string, HTMLElement>,
    pending: Place,
  ): void {
    const { indexOf, isPlaceholder, isLoading, isConfirmed, isUnavailable } = this.#options;
    const row = rows.get(pending.key);
    if (!row || isPlaceholder(row)) {
      if (this.#reveal) {
        virtualizer.scrollToIndex(indexOf(pending.key), { align: this.#reveal.align });
        return;
      }
      this.#scrollToPlace(virtualizer, pending);
      // Its content will not come, so this is as close as it gets.
      if (isUnavailable(pending.key)) this.release();
      return;
    }
    const scroller = this.#scroller;
    if (this.#reveal) pending.offset = this.#reveal.offset(row, scroller.height);
    // A reveal of a row that is not confirmed goes on, as a refresh can still move it.
    const loading = isLoading() || (this.#reveal !== null && !isConfirmed(pending.key));
    const delta = this.#place.correction(rows, isPlaceholder, this.#scroller.top, loading);
    if (delta === 0) return;
    const before = scroller.offset;
    virtualizer.scrollBy(delta);
    // At the end of the scroller this is as close as it gets.
    if (scroller.offset === before && !loading) this.#place.pending = null;
  }

  /** Scrolls to where virtual-core has a place, which is exact once its rows are measured. */
  #scrollToPlace(virtualizer: ListVirtualizer, { key, offset }: Place): void {
    const [start] = virtualizer.getOffsetForIndex(this.#options.indexOf(key), "start") ?? [];
    if (start !== undefined) virtualizer.scrollToOffset(start + offset);
  }

  #settleReveal(virtualizer: ListVirtualizer, rows: ReadonlyMap<string, HTMLElement>): void {
    const reveal = this.#reveal;
    if (!reveal) return;
    const { isPlaceholder, isConfirmed } = this.#options;
    const row = rows.get(reveal.key);
    if (row && !isPlaceholder(row) && isConfirmed(reveal.key)) {
      this.#reveal = null;
      // virtual-core would go on for some frames, and undo what scrolls ahead of it in one.
      // Not before it knows where the scroller is, or a correction would undo our own scroll.
      if (Math.abs((virtualizer.scrollOffset ?? 0) - this.#scroller.offset) > 1) {
        this.#reportOffset();
      }
      virtualizer.cancelScroll();
      reveal.settle(row);
    } else {
      this.settleHopeless();
    }
  }
}
