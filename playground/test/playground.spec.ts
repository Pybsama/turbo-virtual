import { expect, test } from "@playwright/test";

test("the index lists the six scenarios, and the element is defined", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("turbo-virtual playground");
  await expect(page.locator("main a")).toHaveCount(6);
  expect(await page.evaluate(() => customElements.get("turbo-virtual-list") !== undefined)).toBe(
    true,
  );
  expect(await page.evaluate(() => typeof window.Turbo)).toBe("object");
});
