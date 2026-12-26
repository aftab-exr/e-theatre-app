import { test, expect } from "@playwright/test";
import { fits, button, live } from "./qa.js";

test.use({ trace: live ? "off" : "retain-on-failure" });
test("landing, dark theme, responsive navigation and missing page", async ({
  page,
  baseURL,
}, info) => {
  if (!live)
    await page.route("**/auth/me/", (r) => r.fulfill({ json: { user: null } }));
  await page.goto(baseURL);
  await expect(page.getByText("Movie night.", { exact: false })).toBeVisible();
  await fits(page);
  await info.attach("landing", {
    body: await page.screenshot(),
    contentType: "image/png",
  });
  await button(page, "Toggle dark mode").click();
  await page.reload();
  await expect(page.locator(".app")).toHaveClass(/dark/);
  await page.setViewportSize({ width: 360, height: 740 });
  await fits(page);
  await button(page, "Menu").click();
  await page.getByRole("link", { name: "Log in" }).click();
  await expect(page.getByLabel("Username")).toBeVisible();
  await fits(page);
  await page.goto(baseURL + "/qa-missing");
  await expect(page.getByRole("heading")).toContainText("404");
  await page.getByRole("link", { name: "Back to lobby" }).click();
  await expect(page).toHaveURL(baseURL + "/");
});

if (!live)
  test("delayed or invalid session responses recover on Retry", async ({
    page,
    baseURL,
  }) => {
    let release;
    const wait = new Promise((resolve) => {
      release = resolve;
    });
    let request = 0;
    await page.route("**/auth/me/", async (route) => {
      await wait;
      if (++request === 1)
        return route.fulfill({
          status: 200,
          contentType: "text/html",
          body: "Starting",
        });
      if (request === 2) return route.fulfill({ json: {} });
      return route.fulfill({ json: { user: null } });
    });
    await page.goto(baseURL);
    await expect(page.getByText("Opening theatre…")).toBeVisible();
    release();
    for (let i = 0; i < 2; i++) {
      await expect(page.getByText(/Cannot reach/)).toBeVisible();
      await button(page, "Retry").click();
    }
    await expect(
      page.getByText("Movie night.", { exact: false }),
    ).toBeVisible();
  });

if (!live)
  test("logout cancels pending discovery before a stale 403 can reload navigation", async ({
    page,
    baseURL,
  }) => {
    await page.route("**/auth/me/", (r) =>
      r.fulfill({ json: { user: { username: "qa" } } }),
    );
    await page.route("**/auth/logout/", (r) =>
      r.fulfill({ json: { user: null } }),
    );
    await page.routeWebSocket("**/ws/lobby/", () => {});
    await page.addInitScript(() => {
      const original = window.fetch;
      window.fetch = (url, options) => {
        if (String(url).startsWith("/api/rooms/?")) {
          window.pendingDiscovery = true;
          return new Promise((resolve, reject) => {
            options.signal?.addEventListener("abort", () => {
              window.discoveryCancelled = true;
              reject(options.signal.reason);
            });
          });
        }
        return original(url, options);
      };
    });
    await page.goto(baseURL);
    await page.waitForFunction(() => window.pendingDiscovery);
    await button(page, "Log out").click();
    await expect(page.getByText(/Movie night/)).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => window.discoveryCancelled))
      .toBe(true);
  });
