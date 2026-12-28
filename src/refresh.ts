import { captureFocus, type FocusRecord, type PinnedRows, restoreFocus } from "./focus.ts";
import type { KeyList } from "./key-list.ts";
import type { Place } from "./place.ts";
import type { ReaderPosition } from "./reader-position.ts";
import { parseRow } from "./renderer.ts";
import type { RowPages } from "./row-pages.ts";

/** The parts of the element that a refresh changes. */
export interface RefreshOptions {
  list: HTMLElement;
  pages: RowPages;
  pins: PinnedRows;
  position: ReaderPosition;
  isPlaceholder: (row: Element) => boolean;
  /** Called when the list has to be rendered again. */
  onChange: () => void;
}

/** Focus to bring back, and the row to bring it to. */
interface PendingFocus {
  /** The recorded row, or its neighbor once that has left the list. */
  key: string;
  record: FocusRecord;
}

/** Takes the list from the server's old rows to its new ones, with the reader left in place. */
export class Refresh {
  readonly #options: RefreshOptions;
  /** How the reader had it before anything changed. Null when no refresh is under way. */
  #before: { place: Place | null; focus: PendingFocus | null } | null = null;
  #rows: readonly string[] = [];
  /** Outlives the refresh when its row has yet to load. */
  #focus: PendingFocus | null = null;

  constructor(options: RefreshOptions) {
    this.#options = options;
  }

  /** Whether one has begun and not been applied. */
  get isUnderWay(): boolean {
    return this.#before !== null;
  }

  /** Notes where the reader is. Only the first call in a refresh counts. */
  begin(): void {
    if (this.#before) return;
    const { position } = this.#options;
    this.#before = {
      place: position.current,
      // Hiding the list takes focus away in any case.
      focus: position.isHidden ? null : this.#currentFocus(),
    };
  }

  /** The rows received and not yet applied. */
  get rows(): readonly string[] {
    return this.#rows;
  }

  /** Takes the HTML of the rows the server sent along. */
  receive(rows: readonly string[]): void {
    this.#rows = rows;
  }

  /** Ends the refresh without applying it. */
  abandon(): void {
    this.#before = null;
    this.#rows = [];
  }

  /** Takes over the new keys, their version and the rows. The caller renders afterwards. */
  apply(keys: KeyList, previous: KeyList, version: string): void {
    const { pages, pins, position } = this.#options;
    const { place = null, focus = null } = this.#before ?? {};
    pages.replaceKeys(keys, version);
    pages.markStale();
    pages.add(this.#rows.map((html) => ({ key: parseRow(html)?.id ?? "", html })));
    // The response can be from before the change that made the list stale, and its rows fit
    // its keys then too. So those in view are requested, as only a later page can tell.
    if (pages.isStale) pages.markStale();
    this.abandon();

    const placeKey = place && keys.survivor(place.key, previous);
    position.restore(place && placeKey !== null ? { key: placeKey, offset: place.offset } : null);

    const focusKey = focus && keys.survivor(focus.key, previous);
    this.#focus = focus && focusKey !== null ? { key: focusKey, record: focus.record } : null;
    // Moving a row can blur it, and once unpinned it would be updated.
    if (focusKey !== null && pins.keys.has(focusKey)) pins.hold(focusKey);
  }

  /** Call after a render, with the mounted rows. */
  afterRender(rows: ReadonlyMap<string, HTMLElement>): void {
    if (!this.#focus) return;
    const { pages, pins, isPlaceholder, onChange } = this.#options;
    const { key, record } = this.#focus;
    const row = rows.get(key);
    const active = document.activeElement;
    const hasMovedOn = active !== null && active !== document.body && active !== record.element;
    if (!hasMovedOn && !row) {
      if (pins.held === key) return;
      pins.hold(key);
      onChange();
      return;
    }
    const isReady = row !== undefined && !isPlaceholder(row);
    if (!hasMovedOn && !isReady && !pages.unavailable(key)) return;

    this.#focus = null;
    pins.hold(null);
    if (!hasMovedOn && isReady) restoreFocus(row, record, key === record.key);
    onChange();
  }

  #currentFocus(): PendingFocus | null {
    const record = captureFocus(this.#options.list);
    return record ? { key: record.key, record } : this.#focus;
  }
}
