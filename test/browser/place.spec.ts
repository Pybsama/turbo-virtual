import { expect, test, type Page } from "@playwright/test";
import type { TurboVirtualListElement } from "../../src/turbo-virtual-list-element.ts";
import { expectPlace, goTo, openList, place, toEnd, wheelAway } from "./helpers.ts";

type RevealOptions = Parameters<TurboVirtualListElement["reveal"]>[1];

// The rows mounted around row-900 are on two pages.
const PAGES_AROUND_ROW_900 = 2;

/** What `reveal` resolves with, as the row's id and text; it has to be in the document. */
const reveal = (page: Page, key: string, options?: RevealOptions) =>
  page.evaluate(
    async ([key, options]) => {
      const host = document.querySelector<TurboVirtualListElement>("#list")!;
      const row = await host.reveal(key, options);
      return row && { id: row.id, text: row.querySelector(".t")!.textContent, in: row.isConnected };
    },
    [key, options] as const,
  );

const rowNumber = async (page: Page) => Number((await place(page))?.key.replace("row-", ""));

/** Sets the list's `display` and waits until resize observers have seen the result. */
const setDisplay = (page: Page, display: "none" | "", scrollBy = 0) =>
  page.locator("#list").evaluate(
    async (host, [display, scrollBy]) => {
      if (scrollBy !== 0) {
        const scrolled = new Promise((resolve) => {
          host.addEventListener("scroll", resolve, { once: true });
        });
        host.scrollTop += scrollBy;
        await scrolled;
      }
      host.style.display = display;
      await new Promise<void>((resolve) => {
        // Created after the element's own observers, so it is called after them.
        const observer = new ResizeObserver(() => {
          if ((host.clientHeight === 0) !== (display === "none")) return;
          observer.disconnect();
          resolve();
        });
        observer.observe(host);
      });
    },
    [display, scrollBy] as const,
  );

test("reveal resolves with the mounted row at the top", async ({ page }) => {
  await openList(page);
  expect(await reveal(page, "row-900")).toEqual({
    id: "row-900",
    text: "cards row-900 rev 0",
    in: true,
  });
  await expectPlace(page, "row-900", 0);
});

test("reveal resolves null for an unknown key", async ({ page }) => {
  await openList(page);
  expect(await reveal(page, "row-9999")).toBeNull();
  await expectPlace(page, "row-1", -(await page.locator(".summary").boundingBox())!.height);
});

test("reveal with focus moves focus to the row", async ({ page }) => {
  const { row } = await openList(page);
  await reveal(page, "row-900", { focus: true });
  await expect(row("row-900")).toBeFocused();
  await expectPlace(page, "row-900", 0);
});

for (const align of ["center", "end"] as const) {
  test(`reveal aligns the row to the ${align} of the viewport`, async ({ page }) => {
    const { list, row } = await openList(page, { kind: "thread" });
    await reveal(page, "row-252", { align });
    await expect
      .poll(async () => {
        const viewport = (await list.boundingBox())!;
        const box = (await row("row-252").boundingBox())!;
        const above = box.y - viewport.y;
        const below = viewport.height - above - box.height;
        return Math.abs(align === "center" ? above - below : below);
      })
      .toBeLessThanOrEqual(1);
  });
}

test("reveal leaves the end of a thread", async ({ page }) => {
  const { list, row } = await openList(page, { kind: "thread" });
  await expect(row("row-500")).toBeInViewport();
  // Mounted already, so nothing but the reveal itself moves the reader.
  await reveal(page, "row-495");
  await expectPlace(page, "row-495", 0);
  await list.evaluate((host) => {
    host.style.height = "500px";
  });
  await expect.poll(() => list.evaluate((host) => host.clientHeight)).toBe(500);
  await expectPlace(page, "row-495", 0);
});

test("a row that cannot reach the top is revealed and then let go", async ({ page }) => {
  const { list, row } = await openList(page);
  expect(await reveal(page, "row-2000")).toMatchObject({ id: "row-2000" });
  await expect(row("row-2000")).toBeInViewport();
  await list.evaluate((host) => {
    host.scrollTop -= 3000;
  });
  await expect(row("row-2000")).not.toBeAttached();
});

test("a focused row stays mounted when scrolled away", async ({ page }) => {
  const { row } = await openList(page);
  await goTo(page, "row-264");
  const input = row("row-265").locator("input");
  await input.focus();
  await wheelAway(page);
  await expect(row("row-265")).toBeAttached();
  await expect(input).toBeFocused();
  await page.keyboard.type("draft");
  await expect(input).toHaveValue("draft");
});

test("a pinned row stays mounted", async ({ page }) => {
  const { list, row } = await openList(page);
  await row("row-10").evaluate((element) => element.setAttribute("data-turbo-virtual-pin", ""));
  await wheelAway(page);
  await expect(row("row-10")).toBeAttached();
  await expect(row("row-11")).not.toBeAttached();

  await goTo(page, "row-1");
  await list.evaluate((host) => host.setAttribute("pin", "[data-keep]"));
  await row("row-12").evaluate((element) => element.setAttribute("data-keep", ""));
  await wheelAway(page);
  await expect(row("row-12")).toBeAttached();
  await expect(row("row-10")).not.toBeAttached();
});

test("a pinned row is updated once it is no longer pinned", async ({ page }) => {
  const { admin, list, row } = await openList(page);
  await row("row-1").evaluate((element) => element.setAttribute("data-turbo-virtual-pin", ""));
  await admin("bump", { id: "row-1" });
  await admin("bump", { id: "row-2" });
  // Assigning a source requests the rows again.
  await list.evaluate((host: TurboVirtualListElement) => {
    host.source = null;
  });
  await expect(row("row-2").locator(".t")).toHaveText("cards row-2 rev 1");
  await expect(row("row-1").locator(".t")).toHaveText("cards row-1 rev 0");
  await row("row-1").evaluate((element) => element.removeAttribute("data-turbo-virtual-pin"));
  await expect(row("row-1").locator(".t")).toHaveText("cards row-1 rev 1");
});

test("moving focus inside a row does not update it", async ({ page }) => {
  const { admin, list, row } = await openList(page);
  const input = row("row-1").locator("input");
  await input.focus();
  await page.keyboard.type("draft");
  await admin("bump", { id: "row-1" });
  await admin("bump", { id: "row-2" });
  await list.evaluate((host: TurboVirtualListElement) => {
    host.source = null;
  });
  await expect(row("row-2").locator(".t")).toHaveText("cards row-2 rev 1");
  await row("row-1").locator("button").focus();
  await expect(input).toHaveValue("draft");
  await row("row-2").locator("button").focus();
  await expect(row("row-1").locator(".t")).toHaveText("cards row-1 rev 1");
});

test("the place is tracked while scrolling inside the mounted range", async ({ page }) => {
  const { list } = await openList(page);
  await goTo(page, "row-264", 30);
  const recorded = await list.evaluate(async (host: TurboVirtualListElement) => {
    for (const px of [7, 5]) {
      const scrolled = new Promise((resolve) => {
        host.addEventListener("scroll", resolve, { once: true });
      });
      host.scrollTop += px;
      await scrolled;
    }
    return host.place;
  });
  expect(recorded?.key).toBe("row-264");
  expect(Math.abs(recorded!.offset - 42)).toBeLessThanOrEqual(1);
});

for (const by of ["another reveal", "the wheel"] as const) {
  test(`a superseded reveal resolves null: ${by}`, async ({ page }) => {
    const { admin, heldRequests, list } = await openList(page);
    await admin("hold");
    const first = reveal(page, "row-900", { focus: true });
    await heldRequests(PAGES_AROUND_ROW_900);
    if (by === "the wheel") {
      await list.hover({ position: { x: 5, y: 300 } });
      await page.mouse.wheel(0, 10);
      expect(await first).toBeNull();
      await admin("release");
    } else {
      const second = reveal(page, "row-1500");
      expect(await first).toBeNull();
      await admin("release");
      expect(await second).toMatchObject({ id: "row-1500" });
    }
    await expect(page.locator("#rows > .placeholder")).toHaveCount(0);
    expect(await page.evaluate(() => document.activeElement?.tagName)).toBe("BODY");
  });
}

const endings: Record<string, (host: TurboVirtualListElement) => void> = {
  "the list disconnects": (host) => host.remove(),
  "src changes": (host) => host.setAttribute("src", `${host.getAttribute("src")}&other=1`),
  "its key leaves the list": (host) => {
    const keys = host
      .getAttribute("keys")!
      .split(/[\t\n\f\r ]+/)
      .filter(Boolean);
    host.setAttribute("keys", keys.filter((key) => key !== "row-900").join(" "));
  },
};
for (const [name, end] of Object.entries(endings)) {
  test(`a reveal resolves null when ${name}`, async ({ page }) => {
    const { admin, heldRequests, list } = await openList(page);
    await admin("hold");
    const revealed = reveal(page, "row-900");
    await heldRequests(PAGES_AROUND_ROW_900);
    await list.evaluate(end);
    expect(await revealed).toBeNull();
    await admin("release");
  });
}

test("a reveal resolves null when its page fails or lacks the row", async ({ page }) => {
  const { admin } = await openList(page);
  await admin("fail", { count: PAGES_AROUND_ROW_900 });
  expect(await reveal(page, "row-900")).toBeNull();
  // Known to have failed by now, so there is no request to wait for.
  expect(await reveal(page, "row-901")).toBeNull();
  await admin("remove", { id: "row-1500" });
  expect(await reveal(page, "row-1500")).toBeNull();
});

test("a reveal finds a row that is held although its page failed", async ({ page }) => {
  const { admin, row } = await openList(page, { kind: "thread" });
  await expect(row("row-500")).toBeInViewport();
  await admin("fail", { count: 1 });
  // On the same page as row-475, which the server rendered inline.
  expect(await reveal(page, "row-460")).toBeNull();
  await toEnd(page);
  await expect(row("row-475")).not.toBeAttached();

  expect(await reveal(page, "row-475", { focus: true })).toMatchObject({ id: "row-475" });
  await expect(row("row-475")).toBeFocused();
  await expectPlace(page, "row-475", 0);
});

test("a reveal in the same task as a scroll is not canceled by it", async ({ page }) => {
  const { list } = await openList(page);
  const id = await list.evaluate(async (host: TurboVirtualListElement) => {
    host.scrollTop += 50;
    return (await host.reveal("row-900"))?.id;
  });
  expect(id).toBe("row-900");
  await expectPlace(page, "row-900", 0);
});

for (const hidden of [false, true]) {
  const name = hidden ? "a reveal in a list hidden after" : "a reveal after";
  test(`${name} a little scrolling is not canceled by it`, async ({ page }) => {
    const { list } = await openList(page);
    await list.hover({ position: { x: 5, y: 300 } });
    // In the page, as rendering once the scrolling has ended would hide the mistake.
    await list.evaluate((host: TurboVirtualListElement, hidden) => {
      const revealed = new Promise<string | undefined>((resolve) => {
        const listener = async () => {
          if (host.scrollTop < 30) return;
          host.removeEventListener("scroll", listener);
          if (hidden) host.style.display = "none";
          const row = host.reveal("row-900");
          host.style.display = "";
          resolve((await row)?.id);
        };
        host.addEventListener("scroll", listener);
      });
      Object.assign(window, { revealed });
    }, hidden);
    for (let step = 1; step <= 3; step++) {
      await page.mouse.wheel(0, 10);
      // One event for each step: only the first makes the element render.
      if (step < 3) {
        await expect.poll(() => list.evaluate((host) => host.scrollTop)).toBe(step * 10);
      }
    }
    const id = await page.evaluate(() => (window as unknown as { revealed: unknown }).revealed);
    expect(id).toBe("row-900");
    await expectPlace(page, "row-900", 0);
  });
}

test("a reveal waits for a hidden list to be shown", async ({ page }) => {
  const { list } = await openList(page);
  await list.evaluate((host) => {
    host.style.display = "none";
  });
  const revealed = reveal(page, "row-900");
  await list.evaluate((host) => {
    host.style.display = "";
  });
  expect(await revealed).toMatchObject({ id: "row-900" });
  await expectPlace(page, "row-900", 0);
});

test("a pin added by the application counts at once", async ({ page }) => {
  const { list, row } = await openList(page);
  await goTo(page, "row-264");
  await list.evaluate((host) => {
    document.getElementById("row-270")!.setAttribute("data-turbo-virtual-pin", "");
    host.scrollTop += 60_000;
  });
  await expect.poll(() => rowNumber(page)).toBeGreaterThan(900);
  await expect(row("row-270")).toBeAttached();
});

for (const [where, long] of [
  ["in view", true],
  ["scrolled away", true],
  ["in view", false],
  ["scrolled away", false],
] as const) {
  test(`a hidden list keeps its pinned editor: ${where}, ${long ? "long" : "briefly"}`, async ({
    page,
  }) => {
    // Time still passes by itself; this allows skipping ahead.
    if (long) await page.clock.install();
    const { row } = await openList(page);
    await goTo(page, "row-264", 30);
    const input = row("row-265").locator("input");
    await input.focus();
    await page.keyboard.type("draft");
    await input.evaluate((element) => Object.assign(element, { original: true }));
    if (where === "scrolled away") await wheelAway(page);
    await expect(page.locator("#rows > .placeholder")).toHaveCount(0);
    const before = (await place(page))!;

    // Hidden while virtual-core still has to read the offset once more, which it does
    // some time after a scroll.
    await setDisplay(page, "none", long ? 1 : 0);
    if (long) {
      await page.clock.runFor(10_000);
      await expect.poll(() => page.evaluate(() => document.activeElement?.tagName)).toBe("BODY");
    }
    await setDisplay(page, "");
    await expectPlace(page, before.key, before.offset + (long ? 1 : 0));
    // Renders again, by which time hiding has taken the focus.
    await page.locator("#list").evaluate((host) => {
      host.scrollTop += 2000;
    });
    await expect.poll(async () => (await place(page))?.key).not.toBe(before.key);
    await expect(input).toHaveValue("draft");
    expect(await input.evaluate((element) => "original" in element)).toBe(true);
  });
}

test("a row growing above the viewport does not move the reader", async ({ page }) => {
  const { row } = await openList(page);
  await goTo(page, "row-264", 30);
  await row("row-262").evaluate((element) => {
    element.style.minHeight = "300px";
  });
  await expect.poll(async () => (await row("row-262").boundingBox())?.height).toBe(300);
  await expectPlace(page, "row-264", 30);
});

test("a render before the scroll event does not undo the scrolling", async ({ page }) => {
  const { row } = await openList(page);
  await goTo(page, "row-264", 30);
  await page.locator("#list").evaluate((host) => {
    // The pin causes the render, and the height a correction of the offset in it.
    const above = document.getElementById("row-262")!;
    above.setAttribute("data-turbo-virtual-pin", "");
    above.style.minHeight = "300px";
    host.scrollTop += 2000;
  });
  await expect.poll(async () => (await row("row-262").boundingBox())?.height).toBe(300);
  await expect.poll(() => rowNumber(page)).toBeGreaterThan(280);
});

for (const scroller of ["shared", "window"] as const) {
  test(`a reveal beside another list in one scroller: ${scroller}`, async ({ page }) => {
    await openList(page, { scroller, twin: true });
    // The first list measures rows on the way, and corrects the offset for them.
    await goTo(page, "t-row-100", 0, "list-2");
    await goTo(page, "row-900", 0);
    await goTo(page, "t-row-300", 0, "list-2");
  });

  test(`the later of two reveals in one scroller wins: ${scroller}`, async ({ page }) => {
    await openList(page, { scroller, twin: true });
    const found = await page.evaluate(() => {
      const [first, second] = ["list", "list-2"].map(
        (id) => document.getElementById(id) as TurboVirtualListElement,
      );
      return Promise.all([
        first!.reveal("row-900").then((row) => row?.id ?? null),
        second!.reveal("t-row-100").then((row) => row?.id ?? null),
      ]);
    });
    expect(found).toEqual([null, "t-row-100"]);
    await expectPlace(page, "t-row-100", 0, "list-2");
  });
}
