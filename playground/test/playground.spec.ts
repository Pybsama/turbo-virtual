import {
  expect,
  test,
  type APIRequestContext,
  type APIResponse,
  type Locator,
  type Page,
} from "@playwright/test";
import { place } from "../../test/browser/helpers.ts";

const origin = "http://127.0.0.1:4610";

// Every page shows the one mailbox of the server.
test.beforeEach(async ({ request }) => {
  const response = await request.post("/mailbox/reset", {
    headers: { accept: "application/json" },
  });
  expect(response.status()).toBe(204);
});

/** Collects what the console has to complain about; Vite's own client aside. */
function complaints(page: Page): string[] {
  const found: string[] = [];
  page.on("console", (message) => {
    if (!["error", "warning"].includes(message.type())) return;
    if (!message.text().startsWith("[vite]")) found.push(message.text());
  });
  page.on("pageerror", (error) => found.push(error.message));
  return found;
}

/** The index in `keys` of the top row in view. */
async function topIndex(page: Page): Promise<number> {
  const key = (await place(page))?.key;
  return page.locator("#list").evaluate((host, key) => {
    return (host as HTMLElement & { keys: string[] }).keys.indexOf(key ?? "");
  }, key);
}

/** Scrolls with the wheel until the row at `index` or a later one is at the top, with content. */
async function scrollFarDown(page: Page, index = 200): Promise<void> {
  await page.locator("#list").hover({ position: { x: 5, y: 300 } });
  await expect
    .poll(async () => {
      const top = await topIndex(page);
      if (top < index) await page.mouse.wheel(0, 20_000);
      return top;
    })
    .toBeGreaterThanOrEqual(index);
  // The wheel can still be scrolling.
  let last: Awaited<ReturnType<typeof place>> = null;
  await expect
    .poll(async () => {
      const before = last;
      last = await place(page);
      return before !== null && before.key === last?.key && before.offset === last.offset;
    })
    .toBe(true);
  await expect(page.locator("#rows > :not([id])")).toHaveCount(0);
}

test("the index lists the six scenarios, and the element is defined", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("turbo-virtual playground");
  await expect(page.locator("main a")).toHaveCount(6);
  expect(await page.evaluate(() => customElements.get("turbo-virtual-list") !== undefined)).toBe(
    true,
  );
  expect(await page.evaluate(() => typeof window.Turbo)).toBe("object");
});

// Later tasks add their page here.
for (const path of ["/basic"]) {
  test(`${path} windows its list`, async ({ page }) => {
    const found = complaints(page);
    await page.goto(path);

    const list = page.locator("#list");
    const keys = await list.evaluate((host) => (host as HTMLElement & { keys: string[] }).keys);
    expect(keys.length).toBeGreaterThan(1000);
    expect(await page.locator("#rows > *").count()).toBeLessThan(150);

    await scrollFarDown(page);

    const top = (await place(page))!.key;
    expect(keys.indexOf(top)).toBeGreaterThanOrEqual(200);
    await expect(page.locator(`[id="${top}"] .subject`)).not.toBeEmpty();
    await expect(page.locator(`[id="${keys[0]}"]`)).not.toBeAttached();
    expect(await page.locator("#rows > *").count()).toBeLessThan(150);
    expect(found).toEqual([]);
  });
}

test("a message's text is never read as HTML", async ({ page }) => {
  await page.goto("/basic");
  await expect(page.locator("#msg_7 .subject")).toHaveText('Re: <b>bold</b> & "quoted"');
  await expect(page.locator("#msg_7 b")).toHaveCount(0);
});

test("go to a message reveals and focuses it", async ({ page }) => {
  const found = complaints(page);
  await page.goto("/basic");
  await page.getByLabel("Go to message").fill("msg_5000");
  await page.getByLabel("Align").selectOption("center");
  await page.getByRole("button", { name: "Go" }).click();

  await expect(page.locator("#msg_5000")).toBeInViewport();
  await expect(page.locator("#msg_5000")).toBeFocused();
  await expect(page.locator("#go-to-status")).toBeEmpty();
  await expect(page).toHaveURL("/basic");
  expect(found).toEqual([]);
});

test("go to a message that does not exist says so", async ({ page }) => {
  await page.goto("/basic");
  const field = page.getByLabel("Go to message");
  const status = page.getByRole("status");
  await field.fill("msg_0");
  await field.press("Enter");
  await expect(status).toHaveText("No such message");

  await field.fill("msg_2");
  await field.press("Enter");
  await expect(page.locator("#msg_2")).toBeFocused();
  await expect(status).toBeEmpty();
});

test("/rows answers only what the contract allows", async ({ page, request }) => {
  await page.goto("/basic");
  const version = await page.locator("#list").getAttribute("version");

  const first = await request.get("/rows?list=mailbox&offset=0");
  expect(first.status()).toBe(200);
  expect(first.headers()["content-type"]).toBe("text/html; charset=utf-8");
  expect(first.headers()["x-turbo-virtual-version"]).toBe(version);
  expect((await first.text()).match(/<li /g)).toHaveLength(32);

  const last = await request.get("/rows?list=mailbox&offset=9984");
  expect(last.status()).toBe(200);
  expect((await last.text()).match(/<li /g)).toHaveLength(16);

  const beyond = await request.get("/rows?list=mailbox&offset=10016");
  expect(beyond.status()).toBe(200);
  expect(beyond.headers()["x-turbo-virtual-version"]).toBe(version);
  expect(await beyond.text()).toBe("");

  for (const offset of ["", "&offset=", "&offset=-32", "&offset=abc", "&offset=5"]) {
    const response = await request.get(`/rows?list=mailbox${offset}`);
    expect(response.status(), offset).toBe(400);
  }
  for (const list of ["list=nope&", "list=toString&", ""]) {
    const response = await request.get(`/rows?${list}offset=0`);
    expect(response.status(), list).toBe(404);
  }
});

test("reset sends a form back to its page, and never to another origin", async ({ request }) => {
  const reset = async (referer?: string) => {
    const response = await request.post("/mailbox/reset", {
      headers: referer === undefined ? {} : { referer },
      form: {},
      maxRedirects: 0,
    });
    expect(response.status()).toBe(303);
    return response.headers()["location"];
  };
  expect(await reset(`${origin}/basic?announce=1`)).toBe("/basic?announce=1");
  expect(await reset()).toBe("/");
  expect(await reset("not a URL")).toBe("/");
  expect(await reset("http://example.com/basic")).toBe("/");
  expect(await reset("http://127.0.0.1:1/basic")).toBe("/");
  // A path that a browser would read as another host.
  expect(await reset(`${origin}//example.com/`)).toBe("/");
});

/** A request for a change, with headers of its own, that does not follow a redirect. */
function postFrom(
  request: APIRequestContext,
  path: string,
  headers: Record<string, string>,
): Promise<APIResponse> {
  return request.post(path, { headers, form: {}, maxRedirects: 0 });
}

test("reset refuses a page of another site", async ({ request }) => {
  const version = async () => {
    const rows = await request.get("/rows?list=mailbox&offset=0");
    return rows.headers()["x-turbo-virtual-version"];
  };
  const before = await version();
  const foreign: Record<string, string>[] = [
    { origin: "http://evil.example" },
    { origin: "null" },
    { origin: "https://127.0.0.1:4610" },
    { origin: "http://127.0.0.1:4600" },
    { origin: "http://localhost:4610" },
    { "sec-fetch-site": "cross-site" },
    { "sec-fetch-site": "same-site" },
    // A name that the other site has pointed at this machine.
    { host: "evil.example:4610", origin: "http://evil.example:4610" },
  ];
  for (const headers of foreign) {
    const name = JSON.stringify(headers);
    expect((await postFrom(request, "/mailbox/reset", headers)).status(), name).toBe(403);
    expect(await version(), name).toBe(before);
  }

  const own: Record<string, string>[] = [
    {},
    { origin },
    { host: "localhost:4610", origin: "http://localhost:4610" },
    { "sec-fetch-site": "same-origin" },
    { "sec-fetch-site": "none" },
  ];
  for (const headers of own) {
    const response = await postFrom(request, "/mailbox/reset", headers);
    expect(response.status(), JSON.stringify(headers)).toBe(303);
  }
});

test("a body that is too large is refused", async ({ request }) => {
  const response = await request.post("/mailbox/reset", {
    form: { note: "x".repeat(20_000) },
    maxRedirects: 0,
  });
  expect(response.status()).toBe(413);
});

test("an odd request path is passed on, not thrown over", async ({ request }) => {
  // Whole URLs: alone, a target with two slashes would name another host.
  for (const target of ["//", "///", "//[", "//foo"]) {
    const response = await request.get(`${origin}${target}`);
    expect(response.status(), target).toBeLessThan(500);
    expect(await response.text(), target).not.toContain("<h1>turbo-virtual playground</h1>");
  }
});

test("go to a message that could not be loaded does not call it missing", async ({ page }) => {
  await page.goto("/basic");
  await page.route("**/rows?*", (route) => route.abort());
  await page.getByLabel("Go to message").fill("msg_5000");
  await page.getByRole("button", { name: "Go" }).click();
  await expect(page.locator("#go-to-status")).toHaveText("Did not get there. Try again.");
});

/** Whether the list knows that it is out of date. */
function isStale(page: Page): Promise<boolean> {
  return page.locator("#list").evaluate((host) => (host as HTMLElement & { stale: boolean }).stale);
}

test("go to a message in a list that is out of date says so", async ({ page, request }) => {
  await page.goto("/basic");
  await request.post("/mailbox/reset", { headers: { accept: "application/json" } });
  await page.locator("#list").evaluate((host) => (host.scrollTop = 50_000));
  await expect.poll(() => isStale(page)).toBe(true);
  await page.getByLabel("Go to message").fill("msg_5000");
  await page.getByRole("button", { name: "Go" }).click();
  await expect(page.locator("#go-to-status")).toHaveText("This list is out of date.");
});

test("go to a message says nothing of an earlier try", async ({ page }) => {
  await page.goto("/basic");
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/rows?*", async (route) => {
    await released;
    await route.continue();
  });
  await page.getByLabel("Go to message").fill("msg_5000");
  const go = page.getByRole("button", { name: "Go" });
  await go.click();
  // The second try ends the first, which then has no row.
  await go.click();
  release();
  await expect(page.locator("#msg_5000")).toBeFocused();
  await expect(page.locator("#go-to-status")).toBeEmpty();
});

/** One value, or one list, of the status panel. */
function status(page: Page, name: string): Locator {
  return page.locator(`#status [data-status="${name}"]`);
}

test("the status panel follows the list", async ({ page }) => {
  const found = complaints(page);
  await page.goto("/basic");
  const list = page.locator("#list");

  await expect(status(page, "total")).toHaveText("10000");
  await expect(status(page, "version")).toHaveText((await list.getAttribute("version"))!);
  await expect(status(page, "stale")).toHaveText("no");
  await expect(status(page, "mounted")).toHaveText(/^[1-9]\d*$/);
  expect(Number(await status(page, "mounted").textContent())).toBeLessThan(150);
  await expect(status(page, "place")).toHaveText(/^msg_\d+ [+-]\d+ px$/);
  const first = (await place(page))!.key;

  await scrollFarDown(page);

  // Both are read each time, as the place can still change by a pixel.
  await expect
    .poll(async () => {
      const at = await list.evaluate(
        (host) => (host as HTMLElement & { place: { key: string; offset: number } }).place,
      );
      const offset = Math.round(at.offset);
      const expected = `${at.key} ${offset < 0 ? "-" : "+"}${Math.abs(offset)} px`;
      return (await status(page, "place").textContent()) === expected;
    })
    .toBe(true);
  await expect(status(page, "place")).not.toContainText(`${first} `);
  await expect(page.getByRole("heading", { name: "Observed requests" })).toBeVisible();
  await expect(
    status(page, "requests")
      .getByRole("listitem")
      .filter({ hasText: /^offset [1-9]\d*$/ }),
  ).not.toHaveCount(0);
  expect(await status(page, "requests").getByRole("listitem").count()).toBeLessThanOrEqual(10);
  expect(found).toEqual([]);
});

test("the status panel outlives a render and moves to the new list", async ({ page }) => {
  await page.goto("/basic");
  const events = status(page, "events").getByRole("listitem");

  await page.evaluate(() => window.Turbo.visit(location.href, { action: "replace" }));
  await expect(events.first()).toHaveText("render: morph");

  // A visit to another URL brings a new body, and with it a new list element.
  await page.evaluate(() => {
    (window as Window & { old?: Element }).old = document.getElementById("list")!;
    window.Turbo.visit("/basic?again");
  });
  await expect(events.first()).toHaveText("render: replace");
  await expect(events).toHaveText(["render: replace", "render: morph"]);
  expect(await page.evaluate(() => (window as Window & { old?: Element }).old!.isConnected)).toBe(
    false,
  );

  await scrollFarDown(page);
  await expect(status(page, "place")).toContainText((await place(page))!.key);
});

test("the status panel says when the list is out of date", async ({ page, request }) => {
  await page.goto("/basic");
  await expect(status(page, "stale")).toHaveText("no");
  await request.post("/mailbox/reset", { headers: { accept: "application/json" } });

  await page.locator("#list").evaluate((host) => (host.scrollTop = 50_000));
  await expect(status(page, "stale")).toHaveText("yes");
  await expect(status(page, "events").getByRole("listitem").first()).toHaveText("stale: version");
});

test("the status panel names a page of rows that failed", async ({ page }) => {
  await page.goto("/basic");
  await page.route("**/rows?*", (route) => route.abort());
  await page.locator("#list").evaluate((host) => (host.scrollTop = 50_000));
  await expect(status(page, "events").getByText(/^error at offset [1-9]\d*$/)).not.toHaveCount(0);
});
