import {
  defaultRangeExtractor,
  elementScroll,
  observeElementOffset,
  observeElementRect,
  Virtualizer,
  type Range,
  type VirtualizerOptions,
} from "@tanstack/virtual-core";
import { PinnedRows } from "./focus.ts";
import { HttpPageSource } from "./http-page-source.ts";
import { KeyList } from "./key-list.ts";
import { observeLayout } from "./observe-layout.ts";
import type { PageSource } from "./page-loader.ts";
import { type Place, PlaceKeeper, readPlace } from "./place.ts";
import { Renderer } from "./renderer.ts";
import { Reveal, type RevealOptions } from "./reveal.ts";
import { RowHeights } from "./row-height.ts";
import { RowPages } from "./row-pages.ts";

const OVERSCAN = 5;
const DEFAULT_PIN = ":focus-within, [data-turbo-virtual-pin]";
/** What the reader does to scroll, or to act on what is in view. */
const TAKEOVERS = ["wheel", "touchstart", "pointerdown", "keydown"];

type ListVirtualizer = Virtualizer<HTMLElement, HTMLElement, string>;

/**
 * `<turbo-virtual-list>`: windows the rows of a server-rendered list. Only rows
 * near the viewport are in the DOM; the rest are fetched in pages from `src`.
 */
export class TurboVirtualListElement extends HTMLElement {
  static observedAttributes: string[] = ["keys", "version", "src", "pin"];

  #customSource: PageSource | null = null;
  #httpSource: PageSource | null = null;

  // Set by #start and valid until #stop.
  #list!: HTMLElement;
  #renderer!: Renderer;
  #pages!: RowPages;
  #pins!: PinnedRows;
  #keys = new KeyList();
  /** Aborted by #stop; null while the element leaves its markup alone. */
  #running: AbortController | null = null;
  #heights!: RowHeights;
  /** Null until the scroller has a height. */
  #virtualizer: ListVirtualizer | null = null;

  #place = new PlaceKeeper();
  /** Under way until settled; until then its row is the pending place. */
  #reveal: Reveal | null = null;
  /** Where the scroller was when we last scrolled, rendered or noticed a scroll. */
  #settledAt = 0;
  /** Whether virtual-core has scrolled while hidden, which a scroller ignores. */
  #scrollOwed = false;
  /** Tells virtual-core where the scroller is, ahead of the scroll event. */
  #reportOffset!: () => void;
  #rendering = false;
  #renderAgain = false;

  #connected = false;
  #attributesQueued = false;
  #srcChanged = false;

  /** Replace the page source. Defaults to {@link HttpPageSource} on `src`. */
  get source(): PageSource | null {
    return this.#customSource ?? this.#httpSource;
  }

  set source(source: PageSource | null) {
    this.#customSource = source;
    if (!this.#running) return;
    this.#pages.markStale();
    this.#render();
  }

  /** The reader's place as last recorded. */
  get place(): Place | null {
    return this.#place.last;
  }

  /**
   * Scrolls to a row and waits until its content is mounted.
   *
   * @returns The row, or null when it is not in the list, could not be loaded, or
   * something else came first: the reader, another call, a new `src`.
   */
  reveal(key: string, options: RevealOptions = {}): Promise<HTMLElement | null> {
    if (!this.#running || !this.#keys.has(key)) return Promise.resolve(null);
    // Or scrolling from before this call would read as the reader taking over.
    if (this.#virtualizer && !this.#isHidden() && this.#noticeScroll(this.#virtualizer)) {
      this.#reportOffset();
    }
    this.#release();
    const reveal = new Reveal(key, options);
    this.#reveal = reveal;
    this.#place.pending = { key, offset: 0 };
    this.#render();
    if (this.#isHidden()) this.#renderWhenShown(this.#running.signal);
    return reveal.promise;
  }

  connectedCallback(): void {
    this.#connected = true;
    this.#start();
  }

  disconnectedCallback(): void {
    this.#connected = false;
    this.#stop();
  }

  attributeChangedCallback(name: string): void {
    // Until then, connectedCallback is still to come and reads them all.
    if (!this.#connected) return;
    this.#srcChanged ||= name === "src";
    if (this.#attributesQueued) return;
    // `keys` and `version` change together; act once, when both are in.
    this.#attributesQueued = true;
    queueMicrotask(() => {
      const restart = this.#srcChanged || !this.#virtualizer;
      this.#attributesQueued = false;
      this.#srcChanged = false;
      if (!this.#connected) return;
      if (restart) {
        this.#stop();
        this.#start();
      } else {
        const attributes = this.#attempt(() => this.#readAttributes());
        if (!attributes) return;
        this.#pins.selector = attributes.pin;
        this.#applyKeys(attributes.keys);
      }
    });
  }

  /** The element that scrolls. */
  get #scroller(): HTMLElement {
    return this;
  }

  #isHidden(): boolean {
    // Shown again, virtual-core has no window either until it hears of it.
    return this.#scroller.clientHeight === 0 || this.#virtualizer?.scrollRect?.height === 0;
  }

  get #opensAtEnd(): boolean {
    return this.getAttribute("anchor") === "end";
  }

  // ---- Lifecycle -----------------------------------------------------------

  #start(): void {
    const markup = this.#attempt(() => this.#readMarkup());
    if (!markup) return;
    const { list, renderer, keys, pin, src } = markup;

    this.#list = list;
    this.#renderer = renderer;
    this.#keys = keys;
    this.#pins = new PinnedRows(list, pin);
    this.#place = new PlaceKeeper();
    this.#httpSource = src;
    this.#pages = new RowPages({
      source: { load: (...request) => this.source!.load(...request) },
      pageSize: this.#number("page-size", 32),
      keys,
      onChange: () => this.#render(),
    });
    this.#running = new AbortController();
    const { signal } = this.#running;

    const restored = renderer.clear();
    this.#pages.add([...list.children].map((row) => ({ key: row.id, html: row.outerHTML })));
    // A snapshot can be older than the server's rows.
    if (restored) this.#pages.markStale();

    list.style.boxSizing = "border-box";
    this.#scroller.style.overflowAnchor = "none";
    this.#layoutChanged(signal);
    observeLayout(this, this.#scroller, list, () => this.#layoutChanged(signal), signal);
    this.#pins.observe(
      () => this.#render(),
      () => this.#isHidden(),
      signal,
    );
    for (const type of TAKEOVERS) {
      this.#scroller.addEventListener(type, () => this.#release(), { passive: true, signal });
    }
  }

  #stop(): void {
    if (!this.#running) return;
    this.#running.abort();
    this.#running = null;
    this.#release();
    this.#virtualizer = null;
    this.#pages.reset();
  }

  /** Checks everything the element needs before it touches the DOM. */
  #readMarkup() {
    const { keys, pin } = this.#readAttributes();
    const src = this.getAttribute("src");
    if (!src) throw new TypeError("The src attribute is required");
    const list = this.querySelector<HTMLElement>(":scope > [data-turbo-virtual-list]");
    if (!list) throw new TypeError("A child with data-turbo-virtual-list is required");
    const renderer = new Renderer(
      list,
      this.querySelector<HTMLTemplateElement>(":scope > template[data-turbo-virtual-placeholder]"),
    );
    if ([...list.children].some((row) => row.id === "" && !renderer.isPlaceholder(row))) {
      throw new TypeError("Every row needs an id");
    }
    return { list, renderer, keys, pin, src: new HttpPageSource(src) };
  }

  /** The attributes that can change without starting over. */
  #readAttributes(): { keys: KeyList; pin: string } {
    const keys = KeyList.parse(this.getAttribute("keys"));
    const pin = this.getAttribute("pin") ?? DEFAULT_PIN;
    // Throws when it is not a selector.
    this.matches(pin);
    return { keys, pin };
  }

  /** Answers null, and says why on the console, when `read` throws. */
  #attempt<T>(read: () => T): T | null {
    try {
      return read();
    } catch (error) {
      console.error("turbo-virtual-list:", (error as Error).message, this);
      return null;
    }
  }

  #number(attribute: string, fallback: number): number {
    const value = Number.parseInt(this.getAttribute(attribute) ?? "", 10);
    return value > 0 ? value : fallback;
  }

  #layoutChanged(signal: AbortSignal): void {
    if (this.#virtualizer) this.#render();
    // Without a height there is no window to work out, nor an offset to open at.
    else if (!this.#isHidden()) this.#open(signal);
  }

  /** For a list hidden so briefly that no observer of its size takes note. */
  #renderWhenShown(signal: AbortSignal): void {
    // Its first report comes as soon as there is a size.
    const shown = new ResizeObserver(() => {
      shown.disconnect();
      this.#layoutChanged(signal);
    });
    shown.observe(this.#scroller);
    signal.addEventListener("abort", () => shown.disconnect());
  }

  #open(signal: AbortSignal): void {
    const heights = (this.#heights = new RowHeights());
    const virtualizer: ListVirtualizer = new Virtualizer(this.#options());
    virtualizer.shouldAdjustScrollPositionOnItemSizeChange = (item) =>
      heights.movesReader(item, virtualizer);
    // Before virtual-core's own listener, which renders: by then it has to be
    // known whether the reader has left the end.
    this.#scroller.addEventListener(
      "scroll",
      () => {
        if (this.#isHidden()) return;
        this.#noticeScroll(virtualizer);
        this.#place.last = readPlace(this.#list, this.#scrollerTop());
      },
      { passive: true, signal },
    );
    signal.addEventListener("abort", virtualizer._didMount());
    // Attaches to the scroller. Rendering waits until it has: with no window
    // yet, a render would throw away the rows the server sent.
    virtualizer._willUpdate();
    this.#virtualizer = virtualizer;
    this.#render();
  }

  // ---- Window --------------------------------------------------------------

  #options(): VirtualizerOptions<HTMLElement, HTMLElement, string> {
    const { keys } = this.#keys;
    const estimate = this.#number("estimate", 88);
    return {
      count: keys.length,
      // A new function each time: virtual-core rebuilds its layout by identity.
      getItemKey: (index) => keys[index]!,
      estimateSize: () => estimate,
      overscan: OVERSCAN,
      scrollMargin: this.#scrollMargin(),
      getScrollElement: () => this.#scroller,
      rangeExtractor: this.#rangeExtractor(),
      scrollToFn: (offset, options, virtualizer) => {
        if (this.#isHidden()) {
          this.#scrollOwed = true;
          return;
        }
        // Not the scroller's `scroll-behavior`: positions on the way would read as
        // the reader's.
        elementScroll(offset, { ...options, behavior: "instant" }, virtualizer);
        this.#settledAt = this.#scroller.scrollTop;
      },
      observeElementRect,
      observeElementOffset: (virtualizer, report) => {
        // Or its next correction, worked out from the old offset, would undo the scroll.
        this.#reportOffset = () => report(this.#scroller.scrollTop, true);
        return observeElementOffset(virtualizer, (offset, isScrolling) => {
          // It also reads the offset some time after a scroll. A hidden scroller
          // answers 0 then, and is back in place when shown without an event.
          report(this.#isHidden() ? (virtualizer.scrollOffset ?? offset) : offset, isScrolling);
        });
      },
      measureElement: (row, _entry, virtualizer) => this.#heights.measure(row, virtualizer),
      onChange: () => this.#render(),
      ...(this.#opensAtEnd && {
        anchorTo: "end",
        // So that the first render already mounts the last rows.
        initialOffset: (virtualizer) => this.#endOffset(virtualizer),
      }),
    };
  }

  /**
   * Adds the pinned rows to the visible ones. A new function each time:
   * virtual-core works the range out again by identity.
   */
  #rangeExtractor(): (range: Range) => number[] {
    const pinned = [...this.#pins.keys]
      .map((key) => this.#keys.indexOf(key))
      .filter((index) => index !== -1);
    return (range) =>
      [...new Set([...defaultRangeExtractor(range), ...pinned])].toSorted((a, b) => a - b);
  }

  /** The top edge of the scroller's visible area, in client coordinates. */
  #scrollerTop(): number {
    return this.#scroller.getBoundingClientRect().top + this.#scroller.clientTop;
  }

  /** The list's offset inside the scroller's content. */
  #scrollMargin(): number {
    const top = this.#list.getBoundingClientRect().top;
    return top - this.#scrollerTop() + this.#scroller.scrollTop;
  }

  /**
   * The scroll offset at which the last row meets the bottom of the viewport.
   * virtual-core's own end is the scroller's, and reads as left once rows are added.
   */
  #endOffset(virtualizer: ListVirtualizer): number {
    const end = this.#scrollMargin() + virtualizer.getTotalSize();
    return Math.max(0, end - this.#scroller.clientHeight);
  }

  /** Whether the list's first row, or its last with `anchor="end"`, is at its edge. */
  #isAtEdge(virtualizer: ListVirtualizer): boolean {
    const { scrollTop } = this.#scroller;
    if (!this.#opensAtEnd) return scrollTop <= virtualizer.options.scrollMargin + 1;
    return Math.abs(scrollTop - this.#endOffset(virtualizer)) <= 1;
  }

  /** Takes over a new order or membership of rows. */
  #applyKeys(keys: KeyList): void {
    this.#keys = keys;
    const { pending } = this.#place;
    if (pending && !keys.has(pending.key)) this.#release();
    this.#pages.replaceKeys(keys);
    this.#virtualizer?.setOptions(this.#options());
    this.#render();
  }

  /** Brings the DOM in line with the window. Safe to call at any time. */
  #render(): void {
    const virtualizer = this.#virtualizer;
    // Hidden, there is no window to work out, so the rows stay as they are.
    if (!virtualizer || this.#isHidden()) return;
    // Measuring and scrolling report changes while a render is under way.
    this.#renderAgain = true;
    if (this.#rendering) return;
    this.#rendering = true;
    try {
      while (this.#renderAgain) {
        this.#renderAgain = false;
        const rows = this.#renderWindow(virtualizer);
        if (this.#renderAgain) continue;
        this.#pages.want(virtualizer.getVirtualItems().map((item) => item.index));
        this.#keepPlace(virtualizer, rows);
      }
    } finally {
      this.#rendering = false;
    }
  }

  #renderWindow(virtualizer: ListVirtualizer): Map<string, HTMLElement> {
    // The event for it may be still to come.
    if (this.#noticeScroll(virtualizer)) this.#reportOffset();
    if (this.#scrollOwed) {
      this.#scrollOwed = false;
      virtualizer.scrollToOffset(virtualizer.scrollOffset ?? 0);
    }
    // Before a row can be evicted.
    if (this.#pins.update()) {
      virtualizer.setOptions({ ...virtualizer.options, rangeExtractor: this.#rangeExtractor() });
    }
    const scrollMargin = this.#scrollMargin();
    // Not for noise in the fractions, as each change rebuilds the layout.
    if (Math.abs(scrollMargin - virtualizer.options.scrollMargin) > 0.5) {
      virtualizer.setOptions({ ...virtualizer.options, scrollMargin });
    }
    const { rows, removed } = this.#renderer.render(
      virtualizer.getVirtualItems(),
      virtualizer.getTotalSize(),
      virtualizer.options.scrollMargin,
      (key) => this.#pages.get(key),
      (key) => this.#pins.keys.has(key),
    );
    this.#pages.evicted(removed);

    virtualizer.measureElement(null);
    for (const row of rows.values()) {
      if (this.#renderer.isPlaceholder(row)) continue;
      virtualizer.measureElement(row);
      // While scrolling, that leaves the height for later. In normal flow it counts
      // already, and a place corrected against the DOM would be corrected again.
      const height = this.#heights.measure(row, virtualizer);
      virtualizer.resizeItem(virtualizer.indexFromElement(row), height);
    }
    virtualizer._willUpdate();
    return rows;
  }

  // ---- Place ---------------------------------------------------------------

  /** Notes, and answers, whether someone else has scrolled since this was last noted. */
  #noticeScroll(virtualizer: ListVirtualizer): boolean {
    // An event for our own scrolling can come after the next resize: the end has
    // then moved, but the reader has not.
    const moved = Math.abs(this.#scroller.scrollTop - this.#settledAt) > 1;
    if (moved) {
      this.#release();
      this.#settledAt = this.#scroller.scrollTop;
    }
    this.#place.lastAtEdge = this.#isAtEdge(virtualizer) || (this.#place.lastAtEdge && !moved);
    return moved;
  }

  /** Scrolls to where the reader should be after a render, and records the place. */
  #keepPlace(virtualizer: ListVirtualizer, rows: Map<string, HTMLElement>): void {
    const place = this.#place;
    if (place.pending) {
      this.#seek(virtualizer, rows, place.pending);
    } else if (this.#opensAtEnd && place.lastAtEdge && !this.#isAtEdge(virtualizer)) {
      virtualizer.scrollToOffset(this.#endOffset(virtualizer));
    }
    this.#settledAt = this.#scroller.scrollTop;
    place.last = readPlace(this.#list, this.#scrollerTop());
    place.lastAtEdge = this.#isAtEdge(virtualizer);
    this.#settleReveal(rows);
  }

  /** Scrolls towards the pending place, or the last bit when its row is mounted. */
  #seek(virtualizer: ListVirtualizer, rows: Map<string, HTMLElement>, pending: Place): void {
    const row = rows.get(pending.key);
    if (!row || this.#renderer.isPlaceholder(row)) {
      const align = this.#reveal?.align ?? "start";
      virtualizer.scrollToIndex(this.#keys.indexOf(pending.key), { align });
      return;
    }
    const scroller = this.#scroller;
    if (this.#reveal) pending.offset = this.#reveal.offset(row, scroller.clientHeight);
    const { loading } = this.#pages;
    const delta = this.#place.correction(
      rows,
      (candidate) => this.#renderer.isPlaceholder(candidate),
      this.#scrollerTop(),
      loading,
    );
    if (delta === 0) return;
    const before = scroller.scrollTop;
    virtualizer.scrollBy(delta);
    // At the end of the scroller this is as close as it gets.
    if (scroller.scrollTop === before && !loading) this.#place.pending = null;
  }

  #settleReveal(rows: Map<string, HTMLElement>): void {
    const reveal = this.#reveal;
    if (!reveal) return;
    const row = rows.get(reveal.key);
    if (row && !this.#renderer.isPlaceholder(row)) {
      this.#reveal = null;
      reveal.settle(row);
    } else if (this.#pages.unavailable(reveal.key)) {
      this.#release();
    }
  }

  /** Stops scrolling to a place: the reader or something newer goes first. */
  #release(): void {
    const reveal = this.#reveal;
    if (this.#place.pending) this.#virtualizer?.cancelScroll();
    this.#place.release();
    this.#reveal = null;
    reveal?.settle(null);
  }
}
