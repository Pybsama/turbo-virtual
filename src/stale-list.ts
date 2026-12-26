import { reportStale, type StaleDetail } from "./events.ts";
import { requestRefresh } from "./turbo-adapter.ts";

/** Ms after which nobody should wait for a refresh any longer. */
const PATIENCE = 10_000;

/**
 * Has a list refreshed that is out of date: once, and not before Turbo is idle. A refresh
 * that something cancels does not count, unlike one that fails or does not help.
 */
export class StaleList {
  readonly #host: HTMLElement;
  /**
   * `undecided` while listeners can cancel it, `owed` while Turbo is too busy for it, and
   * the signal of its request from then until it is over.
   */
  #refresh: "none" | "undecided" | "owed" | AbortSignal = "none";

  /** Whether the refresh takes so long that it may never come. */
  #isOverdue = false;
  readonly #onOverdue: () => void;
  #timer: ReturnType<typeof setTimeout> | undefined;

  /** @param onOverdue - Called when a refresh is no longer to be waited for. */
  constructor(host: HTMLElement, onOverdue: () => void) {
    this.#host = host;
    this.#onOverdue = onOverdue;
  }

  /** Whether a refresh is to come soon for the list being out of date. */
  get isBeingRefreshed(): boolean {
    return this.#refresh !== "none" && !this.#isOverdue;
  }

  /** Call when the list is found out of date. Refreshes it unless a listener cancels that. */
  found(detail: StaleDetail): void {
    this.#refresh = "undecided";
    this.#isOverdue = false;
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => {
      this.#isOverdue = true;
      this.#onOverdue();
    }, PATIENCE);
    if (reportStale(this.#host, detail)) this.#request();
    else this.#refresh = "none";
  }

  /**
   * Call when a refresh has been applied, whoever asked for it, with whether the list is
   * still out of date.
   */
  refreshed(isStale: boolean): void {
    if (this.#isRequested && !(isStale && this.#isCanceled)) this.#refresh = "none";
  }

  /**
   * Call when Turbo has become idle, with whether the list is still out of date.
   *
   * @returns Whether a refresh was to come until now, and no longer is.
   */
  turboIdle(isStale: boolean): boolean {
    if (this.#refresh === "none") return false;
    if (isStale && (this.#refresh === "owed" || this.#isCanceled)) this.#request();
    else this.#refresh = "none";
    return this.#refresh === "none";
  }

  get #isRequested(): boolean {
    return this.#refresh instanceof AbortSignal;
  }

  get #isCanceled(): boolean {
    return this.#refresh instanceof AbortSignal && this.#refresh.aborted;
  }

  #request(): void {
    const outcome = requestRefresh(this.#host);
    if (outcome === "impossible") this.#refresh = "none";
    else this.#refresh = outcome === "busy" ? "owed" : outcome;
  }
}
