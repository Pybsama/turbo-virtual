import { expect, test } from "@playwright/test";
import { openList } from "./helpers.ts";

test("fixture page loads real Turbo and defines the element", async ({ page }) => {
  const { list } = await openList(page);
  await expect(list).toBeVisible();
  expect(await page.evaluate(() => customElements.get("turbo-virtual-list") !== undefined)).toBe(
    true,
  );
  expect(await page.evaluate(() => typeof window.Turbo.session.refresh)).toBe("function");
  await expect(page.locator("#rows > li").first()).toBeVisible();
});

test("the server renders the first page inline", async ({ request }) => {
  const html = await (await request.get("/?s=smoke-raw")).text();
  expect(html.match(/<li id="row-/g)).toHaveLength(32);
});
