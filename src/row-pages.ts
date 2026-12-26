import type { KeyList } from "./key-list.ts";
import { PageLoader, type Page, type PageRow, type PageSource } from "./page-loader.ts";
import { RowCache } from "./row-cache.ts";

/** Pages kept beyond the rows that are mounted. */
const SPARE_PAGES = 10;

/** Configuration of {@link RowPages}. */
export interface RowPagesOptions {
  source: PageSource;
  pageSize: number;
  keys: KeyList;
  /** Called when a page has brought rows, or has failed. */
  onChange(): void;
}

/** The HTML of a list's rows: what is held, what is missing, and which pages to ask for. */
export class RowPages {
  readonly #pageSize: number;
  readonly #cache = new RowCache();
  readonly #loader: PageLoader;
  readonly #onChange: () => void;
  #keys: KeyList;
  /** Rows their own page did not bring; asking for it again would loop. */
  readonly #missing = new Set<string>();

  constructor({ source, pageSize, keys, onChange }: RowPagesOptions) {
    this.#pageSize = pageSize;
    this.#keys = keys;
    this.#onChange = onChange;
    this.#loader = new PageLoader({
      source,
      pageSize,
      onPage: (offset, page) => this.#arrived(offset, page),
      // The placeholders stay.
      onError: () => this.#onChange(),
    });
  }

  /** Whether any page is on its way. */
  get loading(): boolean {
    return this.#loader.pending > 0;
  }

  /** Whether there is no HTML for a row, as its page has failed or came without it. */
  unavailable(key: string): boolean {
    if (this.#cache.get(key) !== undefined) return false;
    return this.#missing.has(key) || this.#loader.failedAt(this.#pageOf(this.#keys.indexOf(key)));
  }

  /** The HTML of a row, fresh or stale. */
  get(key: string): string | undefined {
    return this.#cache.get(key);
  }

  /** Stores rows the server sent outside a page. */
  add(rows: Iterable<PageRow>): void {
    for (const { key, html } of rows) {
      if (!this.#keys.has(key)) continue;
      this.#cache.set(key, html);
      this.#missing.delete(key);
    }
  }

  /** States the rows mounted now, and requests the pages of those that are not fresh. */
  want(indexes: readonly number[]): void {
    // Mounted rows have to fit with room for the pages that arrive, or each page
    // would push out rows that are then requested again, without end.
    this.#cache.limit = indexes.length + SPARE_PAGES * this.#pageSize;
    const offsets = new Set<number>();
    for (const index of indexes) {
      const key = this.#keys.at(index);
      if (key === undefined || this.#cache.isFresh(key) || this.#missing.has(key)) continue;
      offsets.add(this.#pageOf(index));
    }
    this.#loader.want(offsets);
  }

  /** Call when rows leave the DOM. */
  evicted(keys: Iterable<string>): void {
    for (const key of keys) this.#cache.evicted(key);
  }

  /** Takes over a new order or membership, and gives up requests made for the old one. */
  replaceKeys(keys: KeyList): void {
    this.#keys = keys;
    this.#cache.dropAllExcept((key) => keys.has(key));
    this.reset();
  }

  /** Keeps all HTML for display, but requests it again when wanted. */
  markStale(): void {
    this.#cache.markAllStale();
    this.reset();
  }

  /** Aborts all requests and forgets what earlier answers lacked. */
  reset(): void {
    this.#loader.reset();
    this.#missing.clear();
  }

  /** The offset of the page that holds the row at `index`. */
  #pageOf(index: number): number {
    return index - (index % this.#pageSize);
  }

  #arrived(offset: number, page: Page): void {
    this.add(page.rows);
    for (const key of this.#keys.keys.slice(offset, offset + this.#pageSize)) {
      if (!this.#cache.isFresh(key)) this.#missing.add(key);
    }
    this.#onChange();
  }
}
