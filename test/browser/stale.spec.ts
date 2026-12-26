import { expect, test, type Page, type Route } from "@playwright/test";
import type { TurboVirtualListElement } from "../../src/turbo-virtual-list-element.ts";
import { expectPlace, type Fixture, goTo, openList, rowRequests } from "./helpers.ts";

/** An event of the element, as a listener on the document saw it. */
interface Seen {
  type: string;
  reason?: string;
  offset?: number;
  error?: string;
}

declare global {
  interface Window {
    seen: Seen[];
    /** How often Turbo has rendered the page or a frame. */
    renders: number;
    /** Elements that a refresh has to keep. */
    kept: Element[];
  }
}

const STALE_VERSION: Seen = { type: "turbo-virtual:stale", reason: "version" };

// The rows mounted around row-900 are on two pages, so each showing of them takes two requests.
const PAGES_AROUND_ROW_900 = 2;

const errors: Error[] = [];

test.beforeEach(({ page }) => {
  errors.length = 0;
  page.on("pageerror", (error) => errors.push(error));
});

test.afterEach(() => {
  expect(errors).toEqual([]);
});

/** Records the element's events and Turbo's renders from now on. */
const watch = (page: Page) =>
  page.evaluate(() => {
    window.seen = [];
    window.renders = 0;
    document.addEventListener("turbo-virtual:stale", (event) => {
      const { reason } = (event as CustomEvent<{ reason: string }>).detail;
      window.seen.push({ type: event.type, reason });
    });
    document.addEventListener("turbo-virtual:error", (event) => {
      const { offset, error } = (event as CustomEvent<{ offset: number; error: unknown }>).detail;
      window.seen.push({ type: event.type, offset, error: (error as Error).message });
    });
    document.addEventListener("turbo:render", () => window.renders++);
    document.addEventListener("turbo:frame-render", () => window.renders++);
  });

const seen = (page: Page) => page.evaluate(() => window.seen);

const renders = (page: Page) => page.evaluate(() => window.renders);

/** The paths of the refreshes requested from now on, of the page or its frame. */
function refreshRequests(page: Page): string[] {
  const paths: string[] = [];
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (["/", "/nested/list", "/frame"].includes(pathname)) paths.push(pathname);
  });
  return paths;
}

const text = ({ row }: Fixture, key: string) => row(key).locator(".t");

/** The host as the server renders it now, whatever the mode of the page. */
const hostHtml = (page: Page) =>
  page.evaluate(async () => {
    const source = await (await fetch(`/frame${location.search}`)).text();
    return new DOMParser().parseFromString(source, "text/html").querySelector("#list")!.outerHTML;
  });

test("a page with another version marks the list stale and reloads the frame", async ({ page }) => {
  const fixture = await openList(page, { mode: "frame" });
  await watch(page);
  const requests = refreshRequests(page);
  const { version } = await fixture.admin("move", { from: 1500, to: 10 });
  await goTo(page, "row-900");
  await expect(fixture.list).toHaveAttribute("version", version);
  await expect(fixture.row("row-900")).toHaveAttribute("data-index", "900");
  await expect(text(fixture, "row-900")).toHaveText("cards row-900 rev 0");
  await expectPlace(page, "row-900", 0);
  expect(await seen(page)).toEqual([STALE_VERSION]);
  expect(requests).toEqual(["/frame"]);
});

test("without a reloadable frame the page is refreshed", async ({ page }) => {
  const fixture = await openList(page);
  await watch(page);
  const requests = refreshRequests(page);
  const { version } = await fixture.admin("move", { from: 1500, to: 10 });
  await goTo(page, "row-900");
  await expect(fixture.list).toHaveAttribute("version", version);
  await expect(fixture.row("row-900")).toHaveAttribute("data-index", "900");
  await expect(text(fixture, "row-900")).toHaveText("cards row-900 rev 0");
  await expectPlace(page, "row-900", 0);
  await expect.poll(() => renders(page)).toBe(1);
  expect(await seen(page)).toEqual([STALE_VERSION]);
  expect(requests).toEqual(["/"]);
});

test("a page with a base URL is refreshed by a morph", async ({ page }) => {
  const fixture = await openList(page, { base: true });
  await goTo(page, "row-264", 30);
  await fixture.row("row-265").focus();
  await watch(page);
  const requests = refreshRequests(page);
  const url = page.url();
  await page.evaluate(() => {
    window.kept = [...document.querySelectorAll("#list, #rows > li")];
  });
  const { version } = await fixture.admin("move", { from: 1500, to: 10 });
  // Requests the rows in view, without scrolling.
  await invalidate(fixture);
  await expect(fixture.list).toHaveAttribute("version", version);
  await expect.poll(() => renders(page)).toBe(1);
  await expect(fixture.row("row-265")).toHaveAttribute("data-index", "265");
  await expectPlace(page, "row-264", 30);
  await expect(fixture.row("row-265")).toBeFocused();
  // A page rendered or loaded anew would have others.
  expect(
    await page.evaluate(
      () => window.kept.length > 10 && window.kept.every((element) => element.isConnected),
    ),
  ).toBe(true);
  expect(page.url()).toBe(url);
  expect(await seen(page)).toEqual([STALE_VERSION]);
  expect(requests).toEqual(["/nested/list"]);
});

test("a stale list does not keep the reader from leaving", async ({ page }) => {
  const fixture = await openList(page);
  await watch(page);
  const requests = refreshRequests(page);
  let leave = () => {};
  await page.route(
    (url) => url.pathname === "/other",
    async (route) => {
      await new Promise<void>((resolve) => (leave = resolve));
      await route.continue();
    },
  );
  const leaving = page.waitForRequest((request) => new URL(request.url()).pathname === "/other");
  await page.evaluate(() => window.Turbo.visit("/other"));
  await leaving;
  await fixture.admin("move", { from: 1500, to: 10 });
  await invalidate(fixture);
  await expect.poll(() => seen(page)).toEqual([STALE_VERSION]);
  leave();
  await expect(page.getByRole("link", { name: "Back to the list" })).toBeVisible();
  expect(requests).toEqual([]);
});

test("a stale list in a frame does without Turbo", async ({ page }) => {
  const fixture = await openList(page, { mode: "frame" });
  await watch(page);
  const requests = refreshRequests(page);
  // As when Turbo has not been loaded: the frame is an unknown element then.
  await page.evaluate(() => {
    Object.assign(window, { Turbo: undefined });
    Object.assign(document.querySelector("turbo-frame")!, { reload: undefined });
  });
  await fixture.admin("move", { from: 1500, to: 10 });
  await goTo(page, "row-900");
  await expect.poll(() => seen(page)).toEqual([STALE_VERSION]);
  await goTo(page, "row-600");
  expect(requests).toEqual([]);
});

for (const mode of ["frame", "page"] as const) {
  test(`a canceled stale event does nothing further (${mode})`, async ({ page }) => {
    const fixture = await openList(page, { mode });
    await watch(page);
    await fixture.list.evaluate((host) => {
      host.addEventListener("turbo-virtual:stale", (event) => event.preventDefault());
    });
    const requests = refreshRequests(page);
    const version = (await fixture.list.getAttribute("version"))!;
    await fixture.admin("move", { from: 1500, to: 10 });
    await goTo(page, "row-900");
    await expect.poll(() => seen(page)).toEqual([STALE_VERSION]);
    // More pages of the other version.
    await goTo(page, "row-600");
    expect(await seen(page)).toEqual([STALE_VERSION]);
    expect(requests).toEqual([]);
    await expect(fixture.list).toHaveAttribute("version", version);
  });
}

test("a page with other rows marks the list stale", async ({ page }) => {
  const fixture = await openList(page);
  await watch(page);
  const { version } = await fixture.admin("remove", { id: "row-500" });
  // The new version with the old keys, so that only the rows can tell.
  await fixture.list.evaluate((host, version) => host.setAttribute("version", version), version);
  await goTo(page, "row-900");
  await fixture.expectKeysMatchServer();
  await expect(fixture.row("row-900")).toHaveAttribute("data-index", "898");
  expect(await seen(page)).toEqual([{ type: "turbo-virtual:stale", reason: "rows" }]);
});

for (const { name, respond, rethrown } of [
  { name: "fails", respond: (route: Route) => route.abort(), rethrown: 1 },
  { name: "never arrives", respond: () => {}, rethrown: 0 },
]) {
  // In a frame: when a page refresh fails, Turbo loads the page anew.
  test(`a refresh that ${name} is not asked for again`, async ({ page }) => {
    const fixture = await openList(page, { mode: "frame" });
    await watch(page);
    const requests = refreshRequests(page);
    await page.route((url) => url.pathname === "/frame", respond);
    await fixture.admin("move", { from: 1500, to: 10 });
    await goTo(page, "row-900");
    await expect.poll(() => requests).toEqual(["/frame"]);
    await goTo(page, "row-600");
    await goTo(page, "row-1200");
    expect(await seen(page)).toEqual([STALE_VERSION]);
    expect(requests).toEqual(["/frame"]);
    // Turbo throws a frame's network error for nobody to catch.
    await expect.poll(() => errors.length).toBe(rethrown);
    errors.length = 0;
  });
}

test("a refresh that brings nothing new is not asked for again", async ({ page }) => {
  const fixture = await openList(page, { mode: "frame" });
  await watch(page);
  const outdated = `<turbo-frame id="frame">${await hostHtml(page)}</turbo-frame>`;
  const requests = refreshRequests(page);
  await page.route(
    (url) => url.pathname === "/frame",
    (route) => route.fulfill({ contentType: "text/html", body: outdated }),
  );
  await fixture.admin("move", { from: 1500, to: 10 });
  await goTo(page, "row-900");
  await expect.poll(() => renders(page)).toBe(1);
  await goTo(page, "row-600");
  await goTo(page, "row-1200");
  expect(await seen(page)).toEqual([STALE_VERSION]);
  expect(requests).toEqual(["/frame"]);
});

test("a list that goes stale again after a resync says so again", async ({ page }) => {
  const fixture = await openList(page);
  await watch(page);
  const first = await fixture.admin("move", { from: 1500, to: 10 });
  await goTo(page, "row-900");
  await expect(fixture.list).toHaveAttribute("version", first.version);
  await expect.poll(() => renders(page)).toBe(1);
  const second = await fixture.admin("move", { from: 1500, to: 10 });
  await goTo(page, "row-600");
  await expect(fixture.list).toHaveAttribute("version", second.version);
  expect(await seen(page)).toEqual([STALE_VERSION, STALE_VERSION]);
});

test("a morph replace of the host resyncs without a refresh", async ({ page }) => {
  const fixture = await openList(page);
  await goTo(page, "row-264", 30);
  await watch(page);
  const { version } = await fixture.admin("move", { from: 1500, to: 10 });
  await fixture.stream("replace", "list", await hostHtml(page), 'method="morph"');
  await expect(fixture.list).toHaveAttribute("version", version);
  await expect(fixture.row("row-264")).toHaveAttribute("data-index", "264");
  await expectPlace(page, "row-264", 30);
  await goTo(page, "row-900");
  await expect(text(fixture, "row-900")).toHaveText("cards row-900 rev 0");
  expect(await seen(page)).toEqual([]);
});

const invalidate = ({ list }: Fixture, key?: string) =>
  list.evaluate((host: TurboVirtualListElement, key) => host.invalidate(key), key);

test("invalidate(key) refetches a cached row", async ({ page }) => {
  const fixture = await openList(page);
  await goTo(page, "row-20");
  await expect(text(fixture, "row-20")).toHaveText("cards row-20 rev 0");
  await goTo(page, "row-900");
  await expect(fixture.row("row-20")).not.toBeAttached();
  // Without invalidate, the row comes from the cache.
  expect(await rowRequests(page, () => goTo(page, "row-20"))).toBe(0);
  await expect(text(fixture, "row-20")).toHaveText("cards row-20 rev 0");
  await goTo(page, "row-900");
  await expect(fixture.row("row-20")).not.toBeAttached();

  await fixture.admin("bump", { id: "row-20" });
  await invalidate(fixture, "row-20");
  await goTo(page, "row-20");
  await expect(text(fixture, "row-20")).toHaveText("cards row-20 rev 1");
});

test("invalidate(key) supersedes the request for its page", async ({ page }) => {
  const fixture = await openList(page);
  const { admin, heldRequests, list } = fixture;
  await admin("hold");
  const revealed = list.evaluate(
    async (host: TurboVirtualListElement) => (await host.reveal("row-900"))?.id,
  );
  await heldRequests(PAGES_AROUND_ROW_900);
  await admin("bump", { id: "row-900" });
  await invalidate(fixture, "row-900");
  // Only the row's own page is requested again.
  await heldRequests(PAGES_AROUND_ROW_900 + 1);
  await admin("release");
  expect(await revealed).toBe("row-900");
  await expect(text(fixture, "row-900")).toHaveText("cards row-900 rev 1");
});

test("invalidate() refetches every row", async ({ page }) => {
  const fixture = await openList(page);
  await goTo(page, "row-900");
  await fixture.admin("bump", { id: "row-900" });
  await fixture.admin("bump", { id: "row-1" });
  await invalidate(fixture);
  await expect(text(fixture, "row-900")).toHaveText("cards row-900 rev 1");
  await expectPlace(page, "row-900", 0);
  await goTo(page, "row-1");
  await expect(text(fixture, "row-1")).toHaveText("cards row-1 rev 1");
});

test("a failed page reports an error and can be retried", async ({ page }) => {
  const fixture = await openList(page);
  await watch(page);
  await fixture.admin("fail", { count: 1 });
  // In the middle of its page, so that no other is requested.
  const reveal = () =>
    fixture.list.evaluate(
      async (host: TurboVirtualListElement) => (await host.reveal("row-912"))?.id ?? null,
    );
  expect(await reveal()).toBeNull();
  await expect
    .poll(() => seen(page))
    .toEqual([
      {
        type: "turbo-virtual:error",
        offset: 896,
        error: expect.stringMatching(/offset=896 answered 500$/),
      },
    ]);
  const placeholders = page.locator("#rows > .placeholder");
  await expect(placeholders).not.toHaveCount(0);
  await expect(fixture.row("row-912")).not.toBeAttached();

  await fixture.list.evaluate((host: TurboVirtualListElement) => host.retry());
  await expect(placeholders).toHaveCount(0);
  await expect(text(fixture, "row-912")).toHaveText("cards row-912 rev 0");
  expect(await reveal()).toBe("row-912");
  expect(await seen(page)).toHaveLength(1);
});

test("a response from before a refresh is discarded", async ({ page }) => {
  const fixture = await openList(page);
  const { admin, heldRequests, list, refresh } = fixture;
  await watch(page);
  await admin("hold");
  const revealed = list.evaluate(
    async (host: TurboVirtualListElement) => (await host.reveal("row-900"))?.id,
  );
  await heldRequests(PAGES_AROUND_ROW_900);
  // The order stays the same, so neither version nor row ids can tell the old response.
  await admin("bump", { id: "row-900" });
  await refresh();
  // Both pages again, while the first responses are still held.
  await heldRequests(PAGES_AROUND_ROW_900 * 2);
  await admin("release");
  expect(await revealed).toBe("row-900");
  await expect(text(fixture, "row-900")).toHaveText("cards row-900 rev 1");
  await goTo(page, "row-20");
  await expect(fixture.row("row-900")).not.toBeAttached();
  await goTo(page, "row-900");
  await expect(text(fixture, "row-900")).toHaveText("cards row-900 rev 1");
  expect(await seen(page)).toEqual([]);
});

test("keys answers the order of the list", async ({ page }) => {
  const { admin, list, refresh } = await openList(page);
  const { keys } = await admin("move", { from: 1500, to: 10 });
  await refresh();
  await expect
    .poll(() => list.evaluate((host: TurboVirtualListElement) => host.keys))
    .toEqual(keys);
});
