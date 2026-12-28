import { describe, expect, test, vi } from "vitest";
import { KeyList } from "./key-list.ts";
import type { Page, PageRequest } from "./page-loader.ts";
import { RowPages } from "./row-pages.ts";

const PAGE_SIZE = 2;

/** Pages of a list with keys a, b, c, d and version 1, whose source answers `answer`. */
function setup() {
  const answer = vi.fn<(request: PageRequest) => Promise<Page>>();
  const onStale = vi.fn();
  const onChange = vi.fn();
  const pages = new RowPages({
    source: { load: answer },
    pageSize: PAGE_SIZE,
    keys: new KeyList(["a", "b", "c", "d"]),
    version: "1",
    onChange,
    onStale,
    onError: vi.fn(),
  });
  /** Has the page at `offset` loaded with this answer. */
  const load = async (offset: number, page: Page) => {
    // Fresh rows would not be requested. As at a start from a snapshot: all are stale.
    pages.opened([], true);
    answer.mockResolvedValueOnce(page);
    pages.want([offset]);
    expect(pages.loading).toBe(true);
    await vi.waitFor(() => expect(pages.loading).toBe(false));
  };
  /** Applies a refresh that brings the same keys and version again. */
  const refreshUnchanged = () => {
    pages.refreshed(new KeyList(["a", "b", "c", "d"]), "1", []);
  };
  return { pages, answer, onStale, onChange, load, refreshUnchanged };
}

const page = (keys: string, version: string | null = "1"): Page => ({
  rows: keys.split("").map((key) => ({ key, html: `<li id="${key}"></li>` })),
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
    [
      "has a key with whitespace",
      { rows: [{ key: "a b", html: '<li id="a b"></li>' }], version: "1" },
      [["rows"]],
    ],
  ])("checks a page that %s", async (_name, answer, reasons) => {
    const { load, onStale } = setup();
    await load(0, answer);
    expect(onStale.mock.calls).toEqual(reasons);
  });

  test("reports a stale list once, until it has other keys or another version", async () => {
    const { pages, load, onStale } = setup();
    await load(0, page("ab", "2"));
    await load(2, page("cd", "2"));
    pages.refreshed(new KeyList(["a", "b", "c", "d"]), "1", []);
    await load(0, page("ab", "2"));
    expect(onStale).toHaveBeenCalledTimes(1);

    pages.refreshed(new KeyList(["a", "b", "c", "d"]), "2", []);
    await load(0, page("ab", "3"));
    expect(onStale).toHaveBeenCalledTimes(2);

    pages.refreshed(new KeyList(["b", "a", "c", "d"]), "2", []);
    await load(0, page("ab", "2"));
    expect(onStale).toHaveBeenCalledTimes(3);
  });

  test("reports a change again after one that was undone", async () => {
    const { load, onStale, refreshUnchanged } = setup();
    await load(0, page("ab", "2"));
    // The change was undone before the refresh was served.
    refreshUnchanged();
    await load(0, page("ab"));
    await load(2, page("cd", "3"));
    expect(onStale).toHaveBeenCalledTimes(2);
    refreshUnchanged();
    await load(0, page("ab"));
    // The first change once more, seen in the same page as before.
    await load(2, page("cd"));
    refreshUnchanged();
    await load(0, page("ab", "2"));
    expect(onStale).toHaveBeenCalledTimes(3);
  });

  test("does not take a page from before the refresh for a sign that all is well", async () => {
    const { load, onStale } = setup();
    await load(0, page("ab", "2"));
    await load(2, page("cd"));
    await load(2, page("cd", "2"));
    expect(onStale).toHaveBeenCalledTimes(1);
  });

  test("does not take a page without a version for a sign that all is well", async () => {
    const { load, onStale, refreshUnchanged } = setup();
    await load(0, page("bc", null));
    refreshUnchanged();
    await load(2, page("cd", null));
    await load(2, page("da", null));
    expect(onStale).toHaveBeenCalledTimes(1);
  });

  test("reports a page that never fits once, although others do", async () => {
    const { load, onStale, refreshUnchanged } = setup();
    for (let refresh = 0; refresh < 5; refresh++) {
      await load(0, page("ab"));
      await load(2, page("c"));
      refreshUnchanged();
    }
    expect(onStale).toHaveBeenCalledTimes(1);
  });

  test("keeps the rows it knows of a page that does not fit", async () => {
    const { pages, load } = setup();
    await load(0, page("xb", "2"));
    expect(pages.get("b")).toBe('<li id="b"></li>');
    expect(pages.get("x")).toBeUndefined();
    expect(pages.unavailable("a")).toBe(true);
  });

  test("confirms the rows of a page only once it is known to fit", async () => {
    const { pages, load, onStale, onChange } = setup();
    await load(0, page("ab", "2"));
    expect(onStale.mock.invocationCallOrder[0]).toBeLessThan(onChange.mock.invocationCallOrder[0]!);
    expect(pages.isConfirmed("a")).toBe(false);
    expect(pages.unavailable("a")).toBe(true);

    pages.refreshed(new KeyList(["b", "a", "c", "d"]), "2", []);
    // Not confirmed yet, but its page is about to be requested.
    expect(pages.isConfirmed("a")).toBe(false);
    expect(pages.unavailable("a")).toBe(false);
    await load(0, page("ba", "2"));
    expect(pages.isConfirmed("a")).toBe(true);
  });

  test("confirms no row once any page has shown the keys to be out of date", async () => {
    const { pages, load } = setup();
    await load(0, page("ab"));
    expect(pages.isConfirmed("b")).toBe(true);
    await load(2, page("cd", "2"));
    expect(pages.isConfirmed("b")).toBe(false);
    expect(pages.isRefuted).toBe(true);

    pages.refreshed(new KeyList(["a", "c", "d"]), "2", []);
    expect(pages.isRefuted).toBe(false);
    expect(pages.isConfirmed("a")).toBe(true);
  });

  test("leaves it open after a refresh that brings the same, until a page has come", async () => {
    const { pages, answer, load, onStale, refreshUnchanged } = setup();
    await load(0, page("ab", "2"));
    refreshUnchanged();
    expect(pages.isRefuted).toBe(true);
    answer.mockResolvedValueOnce(page("ab"));
    pages.want([0]);
    expect(pages.isRefuted).toBe(false);
    expect(pages.isConfirmed("a")).toBe(false);
    await vi.waitFor(() => expect(pages.isConfirmed("a")).toBe(true));

    await load(2, page("cd", "3"));
    refreshUnchanged();
    await load(0, page("ab"));
    // Not reported again, but no less a sign of a change.
    await load(2, page("cd", "3"));
    expect(onStale).toHaveBeenCalledTimes(2);
    expect(pages.isConfirmed("a")).toBe(false);
    expect(pages.isRefuted).toBe(true);
  });

  test("requests the rows of a refresh that may be from before the change", async () => {
    const { pages, answer, load } = setup();
    await load(0, page("ab", "2"));
    // The same keys and version again: the list stays stale, and these rows prove nothing.
    pages.refreshed(new KeyList(["a", "b", "c", "d"]), "1", page("ab").rows);
    expect(pages.get("a")).toBe('<li id="a"></li>');
    answer.mockResolvedValueOnce(page("ab"));
    pages.want([0]);
    expect(pages.loading).toBe(true);
    await vi.waitFor(() => expect(pages.loading).toBe(false));
  });

  test("takes the rows of a refresh that brings other keys as they are", () => {
    const { pages } = setup();
    pages.refreshed(new KeyList(["b", "a", "c", "d"]), "2", page("ba").rows);
    expect(pages.isConfirmed("a")).toBe(true);
    pages.want([0]);
    expect(pages.loading).toBe(false);
  });

  test("takes a page of another source for a sign that all is well", async () => {
    const { pages, load } = setup();
    await load(0, page("ab", "2"));
    pages.sourceChanged();
    await load(0, page("ab"));
    expect(pages.isConfirmed("a")).toBe(true);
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
