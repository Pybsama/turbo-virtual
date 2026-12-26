import {
  elementScroll,
  observeElementOffset,
  observeElementRect,
  observeWindowOffset,
  observeWindowRect,
  type Virtualizer,
  type VirtualizerOptions,
  windowScroll,
} from "@tanstack/virtual-core";

type ScrollTarget = HTMLElement | Window;

/** virtual-core's window on a list, whichever scroller that is in. */
export type ListVirtualizer = Virtualizer<ScrollTarget, HTMLElement, string>;

/** Options of a {@link ListVirtualizer}. */
export type ListOptions = VirtualizerOptions<ScrollTarget, HTMLElement, string>;

/** Someone who is bringing a scroller to a place, over several renders. */
interface Seeker {
  /** Gives that up. */
  release(): void;
}

/** What the lists in one scroller have to know of each other. */
interface Shared {
  /** Where a list has last scrolled to; null once the reader has scrolled. */
  written: number | null;
  seeker: Seeker | null;
}

const sharedByTarget = new WeakMap<ScrollTarget, Shared>();

/** What the list scrolls in: its host, an ancestor of that, or the window. */
export class Scroller {
  /** Null for the window. */
  readonly #element: HTMLElement | null;
  readonly #shared: Shared;

  /**
   * Finds the scroller that the `scroller` attribute of `host` names.
   *
   * @throws When that is not a selector, or matches no ancestor.
   */
  static of(host: HTMLElement): Scroller {
    const selector = host.getAttribute("scroller");
    if (selector === null) return new Scroller(host);
    if (selector === "window") return new Scroller(null);
    const element = host.closest<HTMLElement>(selector);
    if (!element) throw new TypeError(`No ancestor matches scroller="${selector}"`);
    // The page scrolls by the window, whose events these do not get.
    const isPage = [document.documentElement, document.body].includes(element);
    return new Scroller(isPage ? null : element);
  }

  private constructor(element: HTMLElement | null) {
    this.#element = element;
    let shared = sharedByTarget.get(this.target);
    if (!shared) sharedByTarget.set(this.target, (shared = { written: null, seeker: null }));
    this.#shared = shared;
  }

  /** What scrolls, and what events of scrolling and of the reader arrive at. */
  get target(): ScrollTarget {
    return this.#element ?? window;
  }

  /** Px scrolled down. */
  get offset(): number {
    return this.#element ? this.#element.scrollTop : window.scrollY;
  }

  /** Whether the scroller is where a list has put it, this one or another. */
  get isWhereListPutIt(): boolean {
    const { written } = this.#shared;
    return written !== null && Math.abs(this.offset - written) <= 1;
  }

  /** Call after a list has scrolled. */
  noteListScroll(): void {
    this.#shared.written = this.offset;
  }

  /** Call when the reader has scrolled. */
  noteReaderScroll(): void {
    this.#shared.written = null;
  }

  /** Makes `seeker` the only one: two lists going to different places would never arrive. */
  startSeeking(seeker: Seeker): void {
    if (this.#shared.seeker !== seeker) this.#shared.seeker?.release();
    this.#shared.seeker = seeker;
  }

  /** Call when `seeker` has given up. */
  stopSeeking(seeker: Seeker): void {
    if (this.#shared.seeker === seeker) this.#shared.seeker = null;
  }

  /** Height of the visible area; 0 while the scroller is hidden. */
  get height(): number {
    return this.#element ? this.#element.clientHeight : window.innerHeight;
  }

  /** The top edge of the visible area, in client coordinates. */
  get top(): number {
    if (!this.#element) return 0;
    return this.#element.getBoundingClientRect().top + this.#element.clientTop;
  }

  /** The offset of `element` from the top of the scroller's content. */
  offsetOf(element: Element): number {
    return element.getBoundingClientRect().top - this.top + this.offset;
  }

  /** Reports changes in size to `observer`, except the window's: virtual-core sees to those. */
  observeSize(observer: ResizeObserver): void {
    if (this.#element) observer.observe(this.#element);
  }

  /** The options with which virtual-core works this scroller. */
  get options(): Pick<
    ListOptions,
    "getScrollElement" | "scrollToFn" | "observeElementRect" | "observeElementOffset"
  > {
    const options = this.#element
      ? {
          scrollToFn: elementScroll,
          observeElementRect,
          observeElementOffset,
        }
      : {
          scrollToFn: windowScroll,
          observeElementRect: observeWindowRect,
          observeElementOffset: observeWindowOffset,
        };
    // Each is typed for one kind of scroller, the virtualizer for either.
    return { getScrollElement: () => this.target, ...options } as Pick<
      ListOptions,
      "getScrollElement" | keyof typeof options
    >;
  }
}
