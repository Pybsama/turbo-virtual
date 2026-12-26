import { describe, expect, test, vi } from "vitest";
import { KeyList } from "./key-list.ts";
import type { Page } from "./page-loader.ts";
import { RowPages } from "./row-pages.ts";

const PAGE_SIZE = 2;

/** Pages of a list with keys a, b, c, d and version 1, whose source answers `answer`. */
function setup(version: string | null = "1") {
  const answer = vi.fn<(offset: number) => Promise<Page>>();
  const onStale = vi.fn();
  const pages = new RowPages({
    source: { load: answer },
    pageSize: PAGE_SIZE,
    keys: new KeyList(["a", "b", "c", "d"]),
    version,
    onChange: vi.fn(),
    onStale,
    onError: vi.fn(),
  });
  /** Has the page at `offset` loaded with this answer. */
  const load = async (offset: number, page: Page) => {
    answer.mockResolvedValueOnce(page);
    pages.want([offset]);
    await vi.waitFor(() => expect(pages.loading).toBe(false));
  };
  return { pages, answer, onStale, load };
}

const page = (keys: string, version: string | null = "1"): Page => ({
  rows: [...keys].map((key) => ({ key, html: `<li id="${key}"></li>` })),
  version,
});

describe("RowPages", () => {
  test.each([
    ["fits", page("ab"), []],
    ["has another version", page("ab", "2"), [["version"]]],
    ["has another version and other rows", page("bc", "2"), [["version"]]],
    ["has no version", page("ab", null), []],
    ["has no version and other rows", page("bc", null), [["rows"]]],
    ["lacks a row", page("a"), [["rows"]]],
    ["has a row too many", page("abc"), [["rows"]]],
    ["has its rows in another order", page("ba"), [["rows"]]],
    ["is empty", page(""), [["rows"]]],
  ])("checks a page that %s", async (_name, answer, reasons) => {
    const { load, onStale } = setup();
    await load(0, answer);
    expect(onStale.mock.calls).toEqual(reasons);
  });

  test("does not compare versions when its own is unknown", async () => {
    const { load, onStale } = setup(null);
    await load(0, page("ab", "2"));
    expect(onStale).not.toHaveBeenCalled();
  });

  test("reports a stale list once, until it has other keys or another version", async () => {
    const { pages, load, onStale } = setup();
    await load(0, page("ab", "2"));
    await load(2, page("cd", "2"));
    pages.replaceKeys(new KeyList(["a", "b", "c", "d"]), "1");
    pages.markStale();
    await load(0, page("ab", "2"));
    expect(onStale).toHaveBeenCalledTimes(1);

    pages.replaceKeys(new KeyList(["a", "b", "c", "d"]), "2");
    pages.markStale();
    await load(0, page("ab", "3"));
    expect(onStale).toHaveBeenCalledTimes(2);

    pages.replaceKeys(new KeyList(["b", "a", "c", "d"]), "2");
    pages.markStale();
    await load(0, page("ab", "2"));
    expect(onStale).toHaveBeenCalledTimes(3);
  });

  test("keeps the rows it knows of a page that does not fit", async () => {
    const { pages, load } = setup();
    await load(0, page("xb", "2"));
    expect(pages.get("b")).toBe('<li id="b"></li>');
    expect(pages.get("x")).toBeUndefined();
    expect(pages.unavailable("a")).toBe(true);
  });

  test("ignores the invalidation of a row it does not have", () => {
    const { pages, answer } = setup();
    answer.mockReturnValue(new Promise(() => {}));
    pages.want([0]);
    pages.invalidate("x");
    pages.want([0]);
    expect(answer).toHaveBeenCalledTimes(1);
  });
});
