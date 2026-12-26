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

if (!live)
  test("discovery discards a late response and reconciles after reconnect", async ({
    page,
    baseURL,
  }) => {
    await page.route("**/auth/me/", (r) =>
      r.fulfill({ json: { user: { username: "qa" } } }),
    );
    let socket;
    await page.routeWebSocket("**/ws/lobby/", (ws) => {
      socket = ws;
    });
    await page.addInitScript(() => {
      const original = window.fetch;
      const oldRoom = {
        name: "Earlier room",
        id: "local",
        host__username: "qa",
      };
      window.fetch = async (url, options) => {
        if (!String(url).startsWith("/api/rooms/?"))
          return original(url, options);
        if (window.holdNext) {
          window.holdNext = false;
          // Simulate a transport whose response arrives despite cancellation.
          await new Promise((resolve) => {
            window.releaseOld = resolve;
          });
          return Response.json([oldRoom]);
        }
        return Response.json(window.ended ? [] : [oldRoom]);
      };
    });
    await page.goto(baseURL);
    const ticket = page.getByText("Earlier room");
    await expect(ticket).toBeVisible();
    await expect.poll(() => Boolean(socket)).toBe(true);
    await page.evaluate(() => {
      window.holdNext = true;
    });
    socket.send("changed");
    await page.waitForFunction(() => Boolean(window.releaseOld));
    await page.evaluate(() => {
      window.ended = true;
    });
    socket.send("changed");
    await expect(page.getByText(/No theatres found/)).toBeVisible();
    await page.evaluate(async () => {
      window.releaseOld();
      await new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      );
    });
    await expect(ticket).toHaveCount(0);
    await page.evaluate(() => {
      window.ended = false;
    });
    await socket.close({ code: 1012, reason: "restart" });
    await expect(ticket).toBeVisible();
  });
