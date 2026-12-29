import { expect, test, type Page } from "@playwright/test";
import type { TurboVirtualListElement } from "../../src/turbo-virtual-list-element.ts";
import {
  expectPlace,
  type Fixture,
  goTo,
  type ListOptions,
  mountedKeys,
  openList,
  rowRequests,
  showRow,
} from "./helpers.ts";

const errors: Error[] = [];

test.beforeEach(({ page }) => {
  errors.length = 0;
  page.on("pageerror", (error) => errors.push(error));
});

test.afterEach(() => {
  expect(errors).toEqual([]);
});

/** Opens a list on a page that does not load Turbo, and waits for its first render. */
async function openWithoutTurbo(page: Page, options: ListOptions = {}): Promise<Fixture> {
  const fixture = await openList(page, { ...options, turbo: false });
  expect(await page.evaluate(() => window.Turbo)).toBeUndefined();
  await expect(fixture.row("row-1")).toHaveAttribute("data-index", "0");
  return fixture;
}

/** The mounted rows are real, and are the server's rows at their indexes, without a gap. */
async function expectRowsMatchServer(page: Page, { admin }: Fixture): Promise<void> {
  const { keys } = await admin("state");
  await expect(page.locator("#rows > .placeholder")).toHaveCount(0);
  await expect
    .poll(async () => {
      const rows = await page
        .locator("#rows > *")
        .evaluateAll((rows) => rows.map((row) => [Number(row.getAttribute("data-index")), row.id]));
      const first = Number(rows[0]![0]);
      const expected = rows.map((_, i) => [first + i, keys[first + i]]);
      return JSON.stringify(rows) === JSON.stringify(expected) ? "as on the server" : rows;
    })
    .toBe("as on the server");
}

/** Sets the server's order on the host, as an application's own script would. */
async function takeOrder({ list }: Fixture, keys: string[], version: string): Promise<void> {
  await list.evaluate(
    (host, [keys, version]) => {
      host.setAttribute("keys", keys);
      host.setAttribute("version", version);
    },
    [keys.join(" "), version] as const,
  );
}

const reveal = ({ list }: Fixture, key: string, focus = false) =>
  list.evaluate(
    async (host: TurboVirtualListElement, [key, focus]) => (await host.reveal(key, { focus }))?.id,
    [key, focus] as const,
  );

const isStale = ({ list }: Fixture) => list.evaluate((host: TurboVirtualListElement) => host.stale);

/** Records the reasons of the `turbo-virtual:stale` events from now on. */
async function staleReasons(page: Page): Promise<() => Promise<string[]>> {
  const reasons = await page.evaluateHandle(() => {
    const reasons: string[] = [];
    document.addEventListener("turbo-virtual:stale", (event) => {
      reasons.push((event as CustomEvent<{ reason: string }>).detail.reason);
    });
    return reasons;
  });
  return () => reasons.jsonValue();
}

test("without Turbo, only rows near the viewport are mounted", async ({ page }) => {
  const fixture = await openWithoutTurbo(page);
  await expectRowsMatchServer(page, fixture);
  const mounted = await mountedKeys(page);
  expect(mounted.length).toBeGreaterThan(0);
  expect(mounted.length).toBeLessThanOrEqual(40);
  expect((await fixture.admin("state")).count).toBe(2000);
});

test("without Turbo, scrolling fetches the rows for that position", async ({ page }) => {
  const fixture = await openWithoutTurbo(page);
  const text = fixture.row("row-900").locator(".t");
  const requests = await rowRequests(page, async () => {
    await showRow(page, 900);
    await expect(text).toHaveText("cards row-900 rev 0");
  });
  expect(requests).toBeGreaterThan(0);
  await expect(fixture.row("row-900")).toBeInViewport();
  await expectRowsMatchServer(page, fixture);
  await expect(fixture.row("row-1")).not.toBeAttached();
});

test("without Turbo, reveal shows a row far down the list", async ({ page }) => {
  const fixture = await openWithoutTurbo(page);
  expect(await reveal(fixture, "row-1500")).toBe("row-1500");
  await expect(fixture.row("row-1500")).toBeInViewport();
  await expectPlace(page, "row-1500", 0);
  await expectRowsMatchServer(page, fixture);
});

test("without Turbo, reveal can focus the row", async ({ page }) => {
  const fixture = await openWithoutTurbo(page);
  expect(await reveal(fixture, "row-1500", true)).toBe("row-1500");
  await expect(fixture.row("row-1500")).toBeFocused();
  await expect(fixture.row("row-1500")).toBeInViewport();
});

test("without Turbo, keys set by a script reorder the rows in place", async ({ page }) => {
  const fixture = await openWithoutTurbo(page);
  await goTo(page, "row-264", 30);
  await fixture.row("row-266").evaluate((row) => row.setAttribute("data-tagged", ""));
  // From below the reader's row to above it.
  const { keys, version } = await fixture.admin("move", { from: 265, to: 262 });
  await takeOrder(fixture, keys, version);
  await expect(fixture.row("row-266")).toHaveAttribute("data-index", "262");
  await expect(fixture.row("row-264")).toHaveAttribute("data-index", "264");
  await expectRowsMatchServer(page, fixture);
  await expectPlace(page, "row-264", 30);
  // Moved, not built again.
  await expect(fixture.row("row-266")).toHaveAttribute("data-tagged");
  expect(await isStale(fixture)).toBe(false);
});

test("without Turbo, a mounted row takes its new content", async ({ page }) => {
  const fixture = await openWithoutTurbo(page);
  await goTo(page, "row-900");
  await fixture.row("row-900").evaluate((row) => row.setAttribute("data-tagged", ""));
  await fixture.admin("bump", { id: "row-900" });
  await fixture.list.evaluate((host: TurboVirtualListElement) => host.invalidate("row-900"));
  await expect(fixture.row("row-900").locator(".t")).toHaveText("cards row-900 rev 1");
  await expect(fixture.row("row-900")).toHaveAttribute("data-tagged");
  await expectPlace(page, "row-900", 0);
});

test("without Turbo, a row that has focus takes its new content", async ({ page }) => {
  const fixture = await openWithoutTurbo(page);
  await goTo(page, "row-900");
  await fixture.row("row-900").focus();
  await fixture.admin("bump", { id: "row-900" });
  await fixture.list.evaluate((host: TurboVirtualListElement) => host.invalidate("row-900"));
  await expect(fixture.row("row-900").locator(".t")).toHaveText("cards row-900 rev 1");
  await expect(fixture.row("row-900")).toBeFocused();
});

test("without Turbo, a row with focus on a control inside stays as it is", async ({ page }) => {
  const fixture = await openWithoutTurbo(page);
  await goTo(page, "row-900");
  const input = fixture.row("row-900").locator("input");
  await input.focus();
  await page.keyboard.type("draft");
  await input.evaluate((element) => Object.assign(element, { original: true }));
  await fixture.admin("bump", { id: "row-900" });
  await fixture.admin("bump", { id: "row-901" });
  await fixture.list.evaluate((host: TurboVirtualListElement) => host.invalidate());
  await expect(fixture.row("row-901").locator(".t")).toHaveText("cards row-901 rev 1");
  await expect(fixture.row("row-900").locator(".t")).toHaveText("cards row-900 rev 0");
  await expect(input).toHaveValue("draft");
  expect(await input.evaluate((element) => "original" in element)).toBe(true);
  // Once focus has left the row, nothing in it is lost by the update.
  await fixture.row("row-901").focus();
  await expect(fixture.row("row-900").locator(".t")).toHaveText("cards row-900 rev 1");
});

test("without Turbo, a row that is itself being edited stays as it is", async ({ page }) => {
  const fixture = await openWithoutTurbo(page);
  await goTo(page, "row-900");
  const row = fixture.row("row-900");
  await row.evaluate((element) => element.setAttribute("contenteditable", ""));
  await row.focus();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("draft");
  await fixture.admin("bump", { id: "row-900" });
  await fixture.admin("bump", { id: "row-901" });
  await fixture.list.evaluate((host: TurboVirtualListElement) => host.invalidate());
  await expect(fixture.row("row-901").locator(".t")).toHaveText("cards row-901 rev 1");
  await expect(row).toHaveText("draft");
  await expect(row).toBeFocused();
});

test("without Turbo, a stale list says so until a script sets the new keys", async ({ page }) => {
  const fixture = await openWithoutTurbo(page);
  const reasons = await staleReasons(page);
  expect(await isStale(fixture)).toBe(false);
  const { keys, version } = await fixture.admin("move", { from: 1500, to: 10 });
  await showRow(page, 900);
  await expect.poll(reasons).toEqual(["version"]);
  expect(await isStale(fixture)).toBe(true);

  await takeOrder(fixture, keys, version);
  await expect.poll(() => isStale(fixture)).toBe(false);
  expect(await reveal(fixture, "row-1501")).toBe("row-1501");
  await expect(fixture.row("row-1501")).toHaveAttribute("data-index", "10");
  await expectRowsMatchServer(page, fixture);
  expect(await reasons()).toEqual(["version"]);
});

for (const mode of ["page", "frame"] as const) {
  test(`without Turbo, recover="auto" only says that the list is stale (${mode})`, async ({
    page,
  }) => {
    const fixture = await openWithoutTurbo(page, { mode, recover: true });
    const reasons = await staleReasons(page);
    const requests: string[] = [];
    page.on("request", (request) => requests.push(new URL(request.url()).pathname));
    await fixture.admin("move", { from: 1500, to: 10 });
    await showRow(page, 900);
    await expect.poll(reasons).toEqual(["version"]);

    // At once, not after the 10 s that it allows a refresh to take.
    const answer = await fixture.list.evaluate((host: TurboVirtualListElement) =>
      Promise.race([
        host.reveal("row-600"),
        new Promise((resolve) => setTimeout(resolve, 5000, "still waiting")),
      ]),
    );
    expect(answer).toBeNull();
    // It goes on showing rows.
    await showRow(page, 600);
    await expect(fixture.row("row-600").locator(".t")).toHaveText("cards row-600 rev 0");
    expect(await isStale(fixture)).toBe(true);
    expect(await reasons()).toEqual(["version"]);
    expect(requests.filter((path) => path !== "/rows")).toEqual([]);
  });
}
