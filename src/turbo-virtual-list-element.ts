import {
  elementScroll,
  observeElementOffset,
  observeElementRect,
  Virtualizer,
  type VirtualizerOptions,
} from "@tanstack/virtual-core";
import { HttpPageSource } from "./http-page-source.ts";
import { KeyList } from "./key-list.ts";
import { PageLoader, type Page, type PageSource } from "./page-loader.ts";
import { Renderer } from "./renderer.ts";
import { RowCache } from "./row-cache.ts";

const OVERSCAN = 5;
const PAGES_CACHED = 10;

type ListVirtualizer = Virtualizer<HTMLElement, HTMLElement, string>;

/**
 * A row's height with its fraction. virtual-core rounds, which is lost in absolute
 * layout, but in normal flow adds up over the mounted rows to a blank tail.
 */
function heightOf(row: HTMLElement): number {
  const rounded = row.offsetHeight;
  const exact = row.getBoundingClientRect().height;
  // Further apart only when the row is transformed, which layout ignores.
  return Math.abs(exact - rounded) < 1 ? exact : rounded;
}

/**
 * `<turbo-virtual-list>`: windows the rows of a server-rendered list. Only rows
 * near the viewport are in the DOM; the rest are fetched in pages from `src`.
 */
export class TurboVirtualListElement extends HTMLElement {
  static observedAttributes: string[] = ["keys", "version", "src"];

  #customSource: PageSource | null = null;
  #httpSource: PageSource | null = null;

  // Set by #start and valid until #stop.
  #list!: HTMLElement;
  #renderer!: Renderer;
  #cache!: RowCache;
  #loader!: PageLoader;
  #keys = new KeyList();
  /** Pages that did not bring every row expected of them; asking again would loop. */
  readonly #incomplete = new Set<number>();
  /** Aborted by #stop; null while the element leaves its markup alone. */
  #running: AbortController | null = null;
  /** Null until the scroller has a height. */
  #virtualizer: ListVirtualizer | null = null;

  /** Whether to hold the end of the list at the bottom of the viewport. */
  #atEnd = false;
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
    this.#cache.markAllStale();
    this.#forgetRequests();
    this.#render();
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
        const keys = this.#attempt(() => KeyList.parse(this.getAttribute("keys")));
        if (keys) this.#applyKeys(keys);
      }
    });
  }

  /** The element that scrolls. */
  get #scroller(): HTMLElement {
    return this;
  }

  get #opensAtEnd(): boolean {
    return this.getAttribute("anchor") === "end";
  }

  // ---- Lifecycle -----------------------------------------------------------

  #start(): void {
    const markup = this.#attempt(() => this.#readMarkup());
    if (!markup) return;
    const { list, renderer, keys, src } = markup;
    const pageSize = this.#number("page-size", 32);

    this.#list = list;
    this.#renderer = renderer;
    this.#keys = keys;
    this.#httpSource = src;
    this.#cache = new RowCache(pageSize * PAGES_CACHED);
    this.#loader = new PageLoader({
      source: { load: (...request) => this.source!.load(...request) },
      pageSize,
      onPage: (offset, page) => this.#pageArrived(offset, page, pageSize),
      // The placeholders stay.
      onError: () => {},
    });
    this.#incomplete.clear();
    this.#running = new AbortController();

    const restored = renderer.clear();
    for (const row of list.children) this.#cache.set(row.id, row.outerHTML);
    // A snapshot can be older than the server's rows.
    if (restored) this.#cache.markAllStale();

    list.style.boxSizing = "border-box";
    this.#scroller.style.overflowAnchor = "none";
    this.#openWhenShown(this.#running.signal);
  }

  #stop(): void {
    if (!this.#running) return;
    this.#running.abort();
    this.#running = null;
    this.#virtualizer = null;
    this.#loader.reset();
  }

  /** Checks everything the element needs before it touches the DOM. */
  #readMarkup(): { list: HTMLElement; renderer: Renderer; keys: KeyList; src: PageSource } {
    const keys = KeyList.parse(this.getAttribute("keys"));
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
    return { list, renderer, keys, src: new HttpPageSource(src) };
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

  /** Without a height there is no window to work out, nor an offset to open at. */
  #openWhenShown(signal: AbortSignal): void {
    if (this.#scroller.clientHeight > 0) {
      this.#open(signal);
      return;
    }
    const observer = new ResizeObserver(() => {
      if (this.#scroller.clientHeight === 0) return;
      observer.disconnect();
      this.#open(signal);
    });
    observer.observe(this.#scroller);
    signal.addEventListener("abort", () => observer.disconnect());
  }

  #open(signal: AbortSignal): void {
    this.#atEnd = this.#opensAtEnd;
    const virtualizer: ListVirtualizer = new Virtualizer(this.#options());
    // Before virtual-core's own listener, which renders: by then it has to be
    // known whether the reader has left the end.
    this.#scroller.addEventListener(
      "scroll",
      () => {
        this.#atEnd = this.#opensAtEnd && this.#isAtEnd(virtualizer);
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
      scrollToFn: elementScroll,
      observeElementRect,
      observeElementOffset,
      measureElement: heightOf,
      onChange: () => this.#render(),
      ...(this.#opensAtEnd && {
        anchorTo: "end",
        // So that the first render already mounts the last rows.
        initialOffset: (virtualizer) => this.#endOffset(virtualizer),
      }),
    };
  }

  /** The list's offset inside the scroller's content. */
  #scrollMargin(): number {
    const scroller = this.#scroller;
    const top = scroller.getBoundingClientRect().top + scroller.clientTop - scroller.scrollTop;
    return this.#list.getBoundingClientRect().top - top;
  }

  /**
   * The scroll offset at which the last row meets the bottom of the viewport.
   * virtual-core's own end is the scroller's, and reads as left once rows are added.
   */
  #endOffset(virtualizer: ListVirtualizer): number {
    const end = virtualizer.options.scrollMargin + virtualizer.getTotalSize();
    return Math.max(0, end - this.#scroller.clientHeight);
  }

  #isAtEnd(virtualizer: ListVirtualizer): boolean {
    return Math.abs(this.#scroller.scrollTop - this.#endOffset(virtualizer)) <= 1;
  }

  /** Takes over a new order or membership of rows. */
  #applyKeys(keys: KeyList): void {
    this.#keys = keys;
    this.#cache.dropAllExcept((key) => keys.has(key));
    this.#forgetRequests();
    this.#virtualizer?.setOptions(this.#options());
    this.#render();
  }

  /** Brings the DOM in line with the window. Safe to call at any time. */
  #render(): void {
    const virtualizer = this.#virtualizer;
    if (!virtualizer || this.#scroller.clientHeight === 0) return;
    // Measuring and scrolling report changes while a render is under way.
    this.#renderAgain = true;
    if (this.#rendering) return;
    this.#rendering = true;
    try {
      while (this.#renderAgain) {
        this.#renderAgain = false;
        this.#renderWindow(virtualizer);
      }
    } finally {
      this.#rendering = false;
    }
    this.#loadMissing(virtualizer);
  }

  #renderWindow(virtualizer: ListVirtualizer): void {
    const { rows, removed } = this.#renderer.render(
      virtualizer.getVirtualItems(),
      virtualizer.getTotalSize(),
      virtualizer.options.scrollMargin,
      (key) => this.#cache.get(key),
    );
    for (const key of removed) this.#cache.evicted(key);

    virtualizer.measureElement(null);
    for (const row of rows.values()) {
      if (!this.#renderer.isPlaceholder(row)) virtualizer.measureElement(row);
    }
    virtualizer._willUpdate();

    if (this.#atEnd && !this.#isAtEnd(virtualizer)) {
      virtualizer.scrollToOffset(this.#endOffset(virtualizer));
    }
  }

  // ---- Pages ---------------------------------------------------------------

  #loadMissing(virtualizer: ListVirtualizer): void {
    const pageSize = this.#number("page-size", 32);
    const offsets = new Set<number>();
    for (const { key, index } of virtualizer.getVirtualItems()) {
      const offset = index - (index % pageSize);
      if (!this.#cache.isFresh(key) && !this.#incomplete.has(offset)) offsets.add(offset);
    }
    this.#loader.want(offsets);
  }

  #pageArrived(offset: number, page: Page, pageSize: number): void {
    for (const { key, html } of page.rows) {
      if (this.#keys.has(key)) this.#cache.set(key, html);
    }
    const expected = this.#keys.keys.slice(offset, offset + pageSize);
    if (!expected.every((key) => this.#cache.isFresh(key))) this.#incomplete.add(offset);
    this.#render();
  }

  /** Call when earlier answers no longer count. */
  #forgetRequests(): void {
    this.#loader.reset();
    this.#incomplete.clear();
  }
}
