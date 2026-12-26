import { requestRefresh } from "./turbo-adapter.ts";

/** Detail of `turbo-virtual:stale`. */
export interface StaleDetail {
  /**
   * What gave it away in a page of rows: another `version` than the list's, or other
   * `rows` than the list has at that offset.
   */
  reason: "version" | "rows";
}

/** Detail of `turbo-virtual:error`. */
export interface LoadErrorDetail {
  /** Offset of the page that failed. */
  offset: number;
  /** What its source threw. */
  error: unknown;
}

/** Says that the list is out of date, and has it refreshed unless a listener cancels that. */
export function reportStale(host: HTMLElement, detail: StaleDetail): void {
  const event = new CustomEvent("turbo-virtual:stale", { bubbles: true, cancelable: true, detail });
  if (host.dispatchEvent(event)) requestRefresh(host);
}

/** Says that a page of rows could not be loaded. */
export function reportLoadError(host: HTMLElement, detail: LoadErrorDetail): void {
  host.dispatchEvent(new CustomEvent("turbo-virtual:error", { bubbles: true, detail }));
}
