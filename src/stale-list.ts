import { reportStale, type StaleDetail } from "./events.ts";
import { requestRefresh } from "./turbo-adapter.ts";

/** Has a list refreshed that is out of date: once, and not before Turbo is idle. */
export class StaleList {
  readonly #host: HTMLElement;
  /** `owed` while Turbo is too busy for it, `asked` from the request until it is over. */
  #refresh: "none" | "owed" | "asked" = "none";

  constructor(host: HTMLElement) {
    this.#host = host;
  }

  /** Whether a refresh is to come for the list being out of date. */
  get isBeingRefreshed(): boolean {
    return this.#refresh !== "none";
  }

  /** Call when the list is found out of date. Refreshes it unless a listener cancels that. */
  found(detail: StaleDetail): void {
    // Until the listeners have decided.
    this.#refresh = "asked";
    if (reportStale(this.#host, detail)) this.#request();
    else this.#refresh = "none";
  }

  /** Call when a refresh has been applied, whoever asked for it. */
  refreshed(): void {
    if (this.#refresh === "asked") this.#refresh = "none";
  }

  /**
   * Call when Turbo has become idle, with whether the list is still out of date.
   *
   * @returns Whether a refresh was to come until now, and no longer is.
   */
  turboIdle(isStale: boolean): boolean {
    if (this.#refresh === "none") return false;
    if (this.#refresh === "owed" && isStale) this.#request();
    else this.#refresh = "none";
    return this.#refresh === "none";
  }

  #request(): void {
    const outcome = requestRefresh(this.#host);
    this.#refresh = ({ started: "asked", busy: "owed", impossible: "none" } as const)[outcome];
  }
}
