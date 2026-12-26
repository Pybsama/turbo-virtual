import type { Page, PageSource } from "./page-loader.ts";

/** Fetches pages of rows as HTML from a URL. */
export class HttpPageSource implements PageSource {
  readonly #src: URL;

  /** @param src - URL that answers rows; relative URLs resolve against the document. */
  constructor(src: string | URL) {
    this.#src = new URL(src, document.baseURI);
  }

  /**
   * Requests the page starting at `offset`. The server decides its length, so
   * `_limit` is not sent.
   *
   * @throws Error when the response status is not a success.
   */
  async load(offset: number, _limit: number, signal: AbortSignal): Promise<Page> {
    const url = new URL(this.#src);
    url.searchParams.set("offset", String(offset));
    const response = await fetch(url, { headers: { Accept: "text/html" }, signal });
    if (!response.ok) throw new Error(`${url} answered ${response.status}`);

    const template = document.createElement("template");
    template.innerHTML = await response.text();
    return {
      rows: [...template.content.children]
        .filter((row) => row.id !== "")
        .map((row) => ({ key: row.id, html: row.outerHTML })),
      version: response.headers.get("X-Turbo-Virtual-Version"),
    };
  }
}
