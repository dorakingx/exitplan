import { expect, test } from "@playwright/test";

test("synthetic: single sales rejected, two-sale plan accepted, numbers match domain", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("Synthetic example — not a live market.")).toBeVisible();
  await expect(page.getByText("DEVNET · mock USDC")).toBeVisible();
  await page.getByRole("button", { name: "Compare plans" }).click();
  await expect(page.locator(".hero-num .num")).toHaveText("20.58");
  await expect(page.getByText("No single sale (with pair redemption) meets these limits.")).toBeVisible();
  const cancel = page.getByRole("row", { name: /Cancelled/ });
  await expect(cancel).toContainText("100.00");
  await expect(cancel).toContainText("−14.01");
  await expect(cancel).toContainText("over limit");
  await expect(cancel).toContainText("120.58");
  await expect(page.getByRole("row", { name: /Team A wins/ })).toContainText("185.58");
  await expect(page.getByText("Sell 35.00 Team A YES")).toBeVisible();
  await expect(page.getByText("Sell 35.00 Team B YES")).toBeVisible();
  // No signing affordance in synthetic mode
  await expect(page.getByRole("button", { name: /Sign/ })).toHaveCount(0);
});

test("synthetic: no-plan state and input validation", async ({ page }) => {
  await page.goto("/");
  const cash = page.getByLabel("Cash to receive now");
  await cash.fill("1000");
  await page.getByRole("button", { name: "Compare plans" }).click();
  await expect(page.getByText("No plan with these quantities and up to two sales meets your conditions.")).toBeVisible();
  await cash.fill("1.2345678");
  await expect(page.getByText("At most 6 decimal places are allowed")).toBeVisible();
  await expect(page.getByRole("button", { name: "Compare plans" })).toBeDisabled();
});

test("keyboard-only path reaches the result", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium");
  await page.goto("/");
  await page.getByLabel("Cash to receive now").focus();
  for (let i = 0; i < 5; i++) await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Compare plans" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator(".hero-num .num")).toHaveText("20.58");
});

test("live mode without a wallet explains what to do", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Live Devnet" }).click();
  await expect(page.getByRole("heading", { name: "Connect a Devnet wallet" })).toBeVisible();
  await expect(page.getByText(/No Solana wallet detected|Switch your wallet/).first()).toBeVisible();
});

test("reflow at 320 CSS px: no horizontal page scroll", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto("/");
  await page.getByRole("button", { name: "Compare plans" }).click();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
