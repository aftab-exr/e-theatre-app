import { createHmac, randomBytes } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import process from "node:process";
import { expect } from "@playwright/test";

export const live = process.env.QA_LIVE === "1";
export const runId = randomBytes(6).toString("hex");
export const button = (p, name) => p.getByRole("button", { name, exact: true });
export async function fits(page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
}

// CI may supply a persistent dedicated QA identity. Local live runs keep a private
// file outside the app build context. No storage state or cookies are exported.
function account(role) {
  const file = "../.secrets/render-" + role + ".json";
  if (live && process.env.QA_SEED) {
    const seed = process.env.QA_SEED;
    if (seed.length < 32)
      throw Error("QA_SEED must be a random secret of at least 32 characters");
    const { name, password } = derive(seed, role);
    return { name, password, reuse: true, provision: true };
  }
  if (live && existsSync(file))
    return { ...JSON.parse(readFileSync(file)), reuse: true };
  const name = "etqa_" + role + "_" + randomBytes(6).toString("hex");
  const password = randomBytes(24).toString("hex") + "Qa!";
  return {
    name,
    password,
    save() {
      if (!live) return;
      mkdirSync("../.secrets", { recursive: true, mode: 0o700 });
      writeFileSync(file, JSON.stringify({ name, password }), {
        flag: "wx",
        mode: 0o600,
      });
    },
  };
}

function derive(seed, role) {
  const key = (tag) =>
    createHmac("sha256", seed)
      .update(role + tag)
      .digest("hex");
  return {
    name: "etqa_" + role + "_" + key("account").slice(0, 16),
    password: key("password") + "Qa!",
  };
}

async function password(page, label, value) {
  // Playwright's fill step includes its value in report titles.
  await page.getByLabel(label, { exact: true }).evaluate((input, secret) => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    ).set.call(input, secret);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }, value);
}

export async function authenticate(page, role, origin, checkAuth) {
  if (checkAuth && role === "host") {
    const guard = await page.context().newPage();
    await guard.goto(origin + "/profile");
    await expect(guard).toHaveURL(origin + "/login");
    await expect(guard.getByLabel("Username")).toBeVisible();
    await guard.close();
  }
  const credentials = account(role);
  const { name } = credentials;
  if (!/^etqa_(host|guest)_[a-f0-9]{12,16}$/.test(name))
    throw Error("Only dedicated QA identities are allowed");
  const enter = async (register, invalid = false) => {
    await page.goto(origin + (register ? "/register" : "/login"));
    await page.getByLabel("Username").fill(name);
    if (register) await page.getByLabel("Email").fill(name + "@example.org");
    await password(
      page,
      "Password",
      invalid ? "invalid-qa-attempt" : credentials.password,
    );
    if (register)
      await password(page, "Confirm password", credentials.password);
    const route = register ? "/auth/register/" : "/auth/login/";
    const response = page.waitForResponse(
      (r) => r.url() === origin + route && r.request().method() === "POST",
    );
    await button(page, register ? "Create account" : "Enter theatre").click();
    return (await response).status();
  };
  let register = !credentials.reuse;
  if (!register) {
    const status = await enter(false);
    if (credentials.provision && status === 400) register = true;
    else expect(status, "QA login").toBe(200);
  }
  if (register) {
    expect(await enter(true), "QA registration").toBe(200);
    credentials.save?.();
  }
  const search = page.getByLabel("Search theatres");
  await expect(search).toBeVisible();
  await page.reload();
  await expect(search).toBeVisible();
  if (checkAuth && role === "host") {
    await button(page, "Log out").click();
    await expect(
      page.getByText("Movie night.", { exact: false }),
    ).toBeVisible();
    await page.reload();
    await expect(page.getByRole("link", { name: "Log in" })).toBeVisible();
    expect(await enter(false, true)).toBe(400);
    await expect(page.getByRole("alert")).toContainText(/invalid/i);
    expect(await enter(false)).toBe(200);

    await expect(search).toBeVisible();
  }
  return { name, register };
}

export function observe(page, origin, problems, events) {
  page.on("pageerror", () => problems.push("uncaught exception"));
  page.on("console", (msg) => {
    if (
      msg.type() === "error" &&
      !msg.text().startsWith("Failed to load resource:") &&
      !msg
        .text()
        .includes("WebSocket is closed before the connection is established")
    )
      problems.push("console error");
  });
  page.on("requestfailed", (r) => {
    if (
      r.url().startsWith(origin + "/") &&
      r.failure()?.errorText !== "net::ERR_ABORTED"
    )
      problems.push("failed " + r.resourceType());
  });
  page.on("response", (r) => {
    if (!r.url().startsWith(origin + "/") || r.status() < 400) return;
    const path = new URL(r.url()).pathname;
    const expected =
      (path === "/auth/login/" && r.status() === 400) ||
      (path.startsWith("/api/rooms/") && [403, 404].includes(r.status()));
    if (!expected)
      problems.push("HTTP " + r.status() + " " + r.request().method());
  });
  page.on("websocket", (ws) => {
    if (!ws.url().includes("/ws/rooms/")) return;
    ws.on("framereceived", ({ payload }) => {
      const type = JSON.parse(String(payload)).type;
      if (
        [
          "chat",
          "state",
          "history",
          "presence",
          "closed",
          "error",
          "removed",
        ].includes(type)
      )
        events.add(type);
    });
  });
}

export async function visitInvite(page, url) {
  // Do not put private link fragments in navigation step titles or error messages.
  await page.evaluate((link) => location.assign(link), url);
  await page.waitForURL((u) => u.pathname === new URL(url).pathname);
}

export async function removeOwned(page, origin, created) {
  for (const [id, name] of created) {
    const result = await page.evaluate(
      async ({ origin, id, name }) => {
        const path = origin + "/api/rooms/" + id + "/";
        const response = await fetch(path);
        if (response.status === 404) return true;
        const room = await response.json();
        if (!response.ok || room.id !== id || room.name !== name) return false;
        return (
          await fetch(path, {
            method: "DELETE",
            headers: {
              "X-CSRFToken": document.cookie.match(/csrftoken=([^;]+)/)?.[1],
            },
          })
        ).ok;
      },
      { origin, id, name },
    );
    expect(result, "cleanup of this run's room").toBe(true);
  }
}
