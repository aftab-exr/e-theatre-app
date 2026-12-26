import { defineConfig } from "@playwright/test";
import process from "node:process";

const live = process.env.QA_LIVE === "1";
const production = "https://e-theatre-app.onrender.com";
const url = new URL(
  process.env.BASE_URL || (live ? production : "http://127.0.0.1:8019"),
);
if (
  url.username ||
  url.password ||
  (live
    ? url.origin !== production
    : !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
) {
  throw Error(
    "Use loopback for local QA or the approved Render origin with npm run e2e:live.",
  );
}
export default defineConfig({
  testDir: "./tests",
  testMatch: "**/*.spec.js",
  workers: 1,
  retries: 0,
  timeout: live ? 240000 : 90000,
  expect: { timeout: live ? 15000 : 7000 },
  reporter: [
    ...(live && process.env.CI
      ? [["./tests/summary.js"]]
      : [
          ["list"],
          [
            "html",
            {
              open: "never",
              outputFolder: process.env.QA_REPORT || "playwright-report",
            },
          ],
        ]),
  ],
  use: {
    baseURL: url.origin,
    headless: true,
    actionTimeout: live ? 20000 : 10000,
    navigationTimeout: live ? 90000 : 15000,
    launchOptions: { executablePath: process.env.CHROME_BIN },
    // Authenticated sessions must never enter network archives.
    trace: "off",
    video: live ? "off" : "retain-on-failure",
    screenshot: live ? "off" : "only-on-failure",
  },
});
