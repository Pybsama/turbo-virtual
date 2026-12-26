import { reportStale, type StaleDetail } from "./events.ts";
import { requestRefresh } from "./turbo-adapter.ts";

/** Has a list refreshed that is out of date: once, and not before Turbo is idle. */
export class StaleList {
  readonly #host: HTMLElement;
  /** Whether Turbo was busy when the refresh was due. */
  #isOwed = false;

  constructor(host: HTMLElement) {
    this.#host = host;
  }

  /** Call when the list is found out of date. Refreshes it unless a listener cancels that. */
  found(detail: StaleDetail): void {
    this.#isOwed = reportStale(this.#host, detail) && !requestRefresh(this.#host);
  }

  /** Call when Turbo has become idle, with whether the list is still out of date. */
  turboIdle(isStale: boolean): void {
    this.#isOwed = this.#isOwed && isStale && !requestRefresh(this.#host);
  }
}
