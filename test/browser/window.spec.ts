import { expect, test, type Page } from "@playwright/test";
import { mountedKeys, openList, place, rowRequests, toEnd } from "./helpers.ts";

const placeholders = (page: Page) => page.locator("#rows > .placeholder");

/** Scrolls the list to half its extent and waits for real rows there. */
async function scrollToMiddle(page: Page): Promise<void> {
  await page.locator("#list").evaluate((host) => {
    host.scrollTop = host.scrollHeight / 2;
  });
  // Past the 32 rows the server rendered inline.
  await expect
    .poll(async () => Number((await place(page))?.key.replace("row-", "")))
    .toBeGreaterThan(32);
  await expect(placeholders(page)).toHaveCount(0);
}

interface Changes {
  /** Attributes to set on the host, or to remove when null. */
  attributes?: Record<string, string | null>;
  /** Removes the id of one inline row. */
  dropRowId?: boolean;
}

/** Replaces the host with the server's markup for it, changed before it connects. */
async function connectFresh(page: Page, changes: Changes): Promise<void> {
  await page.evaluate(async ({ attributes = {}, dropRowId = false }) => {
    const html = await (await fetch(location.href)).text();
    const parsed = new DOMParser().parseFromString(html, "text/html");
    const host = document.importNode(parsed.querySelector("#list")!, true);
    for (const [name, value] of Object.entries(attributes)) {
      if (value === null) host.removeAttribute(name);
      else host.setAttribute(name, value);
    }
    if (dropRowId) host.querySelector("#row-5")!.removeAttribute("id");
    // A property, unlike an attribute, does not outlive the element.
    for (const row of host.querySelectorAll("li")) Object.assign(row, { inline: true });
    document.querySelector("#list")!.replaceWith(host);
  }, changes);
}

for (const n of [2000, 10000]) {
  test(`mounts only rows near the viewport at ${n} rows`, async ({ page }) => {
    await openList(page, { n });
    await scrollToMiddle(page);
    const mounted = await page.locator("#rows > *").count();
    expect(mounted).toBeGreaterThan(0);
    expect(mounted).toBeLessThanOrEqual(40);
  });
}

test("the node count does not grow with the list", async ({ page }) => {
  const counts: number[] = [];
  for (const n of [2000, 10000]) {
    await openList(page, { n });
    await scrollToMiddle(page);
    // The same place in both lists: a row's top edge at the top of the viewport.
    await expect
      .poll(async () => {
        const { offset } = (await place(page))!;
        await page.locator("#list").evaluate((host, offset) => {
          host.scrollTop -= offset;
        }, offset);
        return Math.abs(offset);
      })
      .toBeLessThan(1);
    await expect(placeholders(page)).toHaveCount(0);
    counts.push(await page.evaluate(() => document.querySelectorAll("*").length));
  }
  expect(counts[1]).toBe(counts[0]);
});

test("rows stay direct children of the list", async ({ page }) => {
  await openList(page);
  await scrollToMiddle(page);
  await expect(page.locator("#rows > li").first()).toBeAttached();
  await expect(page.locator("#rows > :not(li)")).toHaveCount(0);
});

test("scrolling shows the rows for that position", async ({ page }) => {
  const { row } = await openList(page);
  // The extent settles as rows are measured, so keep asking for the bottom.
  await expect
    .poll(async () => {
      await page.locator("#list").evaluate((host) => {
        host.scrollTop = host.scrollHeight;
      });
      return (await mountedKeys(page)).at(-1);
    })
    .toBe("row-2000");
  await expect(row("row-2000")).toBeInViewport();
  await expect(row("row-2000").locator(".t")).toHaveText("cards row-2000 rev 0");
});

// Fractional heights are common under browser zoom and relative line heights.
for (const height of ["auto", "43.6px"]) {
  test(`the scroll extent is exactly the list, row height ${height}`, async ({ page }) => {
    const { list } = await openList(page);
    await page.addStyleTag({ content: `#rows > li { height: ${height} }` });
    await toEnd(page);
    await expect
      .poll(() =>
        list.evaluate((host) => {
          host.scrollTop = host.scrollHeight;
          const last = document.getElementById("row-2000");
          if (!last) return Infinity;
          const bottom = host.getBoundingClientRect().top + host.clientTop + host.clientHeight;
          return Math.abs(last.getBoundingClientRect().bottom - bottom);
        }),
      )
      .toBeLessThanOrEqual(1);
  });
}

test("a thread opens at its end", async ({ page }) => {
  const { list, row } = await openList(page, { kind: "thread" });
  await expect(row("row-500")).toBeInViewport();
  await expect
    .poll(() =>
      list.evaluate((host) => Math.abs(host.scrollHeight - host.scrollTop - host.clientHeight)),
    )
    .toBeLessThanOrEqual(2);
});

test("a thread stays at its end when the viewport shrinks", async ({ page }) => {
  const { list, row } = await openList(page, { kind: "thread" });
  await expect(row("row-500")).toBeInViewport();
  await list.evaluate((host) => {
    host.style.height = "300px";
  });
  await expect
    .poll(() =>
      list.evaluate((host) => Math.abs(host.scrollHeight - host.scrollTop - host.clientHeight)),
    )
    .toBeLessThanOrEqual(2);
});

test("unloaded rows show the placeholder, then content", async ({ page }) => {
  const { admin, list } = await openList(page);
  await admin("delay", { ms: 400 });
  await list.evaluate((host) => {
    host.scrollTop = host.scrollHeight / 2;
  });
  await expect(placeholders(page).first()).toBeAttached();
  const top = await place(page);
  expect(top?.key).not.toBe("row-1");
  await expect(placeholders(page).filter({ visible: true }).first()).toBeVisible();

  await expect(placeholders(page)).toHaveCount(0);
  const { key } = (await place(page))!;
  await expect(page.locator(`[id="${key}"] .t`)).toHaveText(`cards ${key} rev 0`);
});

test("row heights are remembered", async ({ page }) => {
  const { list } = await openList(page, { kind: "thread" });
  await toEnd(page);
  await expect(placeholders(page)).toHaveCount(0);
  const before = (await place(page))!;

  // In steps shorter than the rows mounted above the viewport, so that each row
  // is measured before the reader reaches it and 3000 px up is really 3000 px.
  for (let step = 0; step < 10; step++) {
    await list.evaluate((host) => {
      host.scrollTop -= 300;
    });
    await expect
      .poll(() =>
        list.evaluate((host) => {
          const first = host.querySelector("#rows > :first-child")!;
          return host.getBoundingClientRect().top - first.getBoundingClientRect().top;
        }),
      )
      .toBeGreaterThan(300);
    await expect(placeholders(page)).toHaveCount(0);
  }
  await expect(page.locator("#row-500")).not.toBeAttached();

  // In one jump, over rows that are no longer mounted: only right from memory.
  await list.evaluate((host) => {
    host.scrollTop += 3000;
  });
  await expect
    .poll(async () => {
      const after = await place(page);
      return after?.key === before.key ? Math.abs(after.offset - before.offset) : after;
    })
    .toBeLessThanOrEqual(1);
});

const mistakes: Record<string, Changes> = {
  "malformed keys": { attributes: { keys: "{" } },
  "duplicate keys": { attributes: { keys: '["row-1","row-1"]' } },
  "a row without id": { dropRowId: true },
  "no src": { attributes: { src: null } },
};
for (const [name, changes] of Object.entries(mistakes)) {
  test(`bad keys leave the server markup alone: ${name}`, async ({ page }) => {
    await openList(page);
    const consoleErrors: string[] = [];
    const pageErrors: Error[] = [];
    page.on("console", (message) => {
      if (message.type() === "error") consoleErrors.push(message.text());
    });
    page.on("pageerror", (error) => pageErrors.push(error));

    await connectFresh(page, changes);

    await expect.poll(() => consoleErrors.length).toBe(1);
    // Scrolling would make a running element render.
    await page.locator("#list").evaluate(
      (host) =>
        new Promise((resolve) => {
          host.addEventListener("scroll", resolve, { once: true });
          host.scrollTop = 200;
        }),
    );
    expect(consoleErrors).toHaveLength(1);
    expect(consoleErrors[0]).toContain("turbo-virtual-list");
    await expect(page.locator("#rows > li")).toHaveCount(32);
    await expect(page.locator("#rows > [data-index]")).toHaveCount(0);
    expect(pageErrors).toEqual([]);
  });
}

for (const kind of ["cards", "thread"] as const) {
  test(`mounts when shown after connecting hidden: ${kind}`, async ({ page }) => {
    const { list, row } = await openList(page, { kind });
    await connectFresh(page, { attributes: { style: "display: none" } });
    await expect(page.locator("#rows > li")).toHaveCount(32);
    await expect(page.locator("#rows > [data-index]")).toHaveCount(0);

    await list.evaluate((host) => {
      host.style.display = "";
    });
    const edge = kind === "cards" ? "row-1" : "row-500";
    await expect(row(edge)).toHaveAttribute("data-index", kind === "cards" ? "0" : "499");
    await expect(row(edge)).toBeInViewport();
    expect(await page.locator("#rows > *").count()).toBeLessThanOrEqual(40);
  });
}

test("changed keys reorder the mounted rows", async ({ page }) => {
  const { list, row } = await openList(page);
  await expect(row("row-2")).toHaveAttribute("data-index", "1");
  await row("row-2").evaluate((element) => element.setAttribute("data-tagged", ""));
  await list.evaluate((host) => {
    const keys = JSON.parse(host.getAttribute("keys")!) as string[];
    host.setAttribute("keys", JSON.stringify([keys[1], keys[0], ...keys.slice(2)]));
  });
  await expect
    .poll(async () => (await mountedKeys(page)).slice(0, 3))
    .toEqual(["row-2", "row-1", "row-3"]);
  await expect(row("row-2")).toHaveAttribute("data-index", "0");
  await expect(row("row-2")).toHaveAttribute("data-tagged");
});

for (const kind of ["cards", "thread"] as const) {
  test(`the server's inline rows are kept: ${kind}`, async ({ page }) => {
    const { row } = await openList(page, { kind });
    const edge = kind === "cards" ? "row-1" : "row-500";
    const requests = await rowRequests(page, async () => {
      await connectFresh(page, {});
      await expect(row(edge)).toHaveAttribute("data-index", kind === "cards" ? "0" : "499");
      await expect(row(edge)).toBeInViewport();
    });
    expect(requests).toBe(0);
    expect(await row(edge).evaluate((element) => "inline" in element)).toBe(true);
  });
}

test("rows left by an earlier connection are shown and refetched", async ({ page }) => {
  const { admin, list, row } = await openList(page);
  await expect(row("row-1")).toHaveAttribute("data-index", "0");
  await admin("bump", { id: "row-1" });
  await list.evaluate((host) => {
    Object.assign(document.getElementById("row-1")!, { inline: true });
    host.parentElement!.append(host);
  });
  await expect(row("row-1").locator(".t")).toHaveText("cards row-1 rev 1");
  // Updated in place, and still marked as a windowed row.
  expect(await row("row-1").evaluate((element) => "inline" in element)).toBe(true);
  await expect(row("row-1")).toHaveAttribute("data-index", "0");
});
