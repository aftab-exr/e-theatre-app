import { test, expect, chromium } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import process from "node:process";
test("two separate browsers share a private screening", async () => {
  test.setTimeout(90000);
  const opts = { executablePath: process.env.CHROME_BIN };
  const one = await chromium.launch(opts),
    two = await chromium.launch(opts);
  try {
    const host = await one.newPage({ viewport: { width: 1320, height: 800 } }),
      guestContext = await two.newContext({
        viewport: { width: 375, height: 760 },
      }),
      guest = await guestContext.newPage();
    const origin = "http://127.0.0.1:8019";
    const file = test.info().outputPath("clip.webm");
    execFileSync("ffmpeg", [
      "-loglevel",
      "error",
      "-f",
      "lavfi",
      "-i",
      "testsrc2=size=160x90:rate=10",
      "-t",
      "40",
      "-c:v",
      "libvpx",
      "-threads",
      "1",
      "-f",
      "webm",
      file,
    ]);
    const clip = readFileSync(file);
    const btn = (p, name) => p.getByRole("button", { name, exact: true });
    async function fits(p) {
      expect(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBeTruthy();
    }
    for (const p of [host, guest]) {
      await p.route("https://media.example.org/test.webm", (route) => {
        const start = Number(
          route
            .request()
            .headers()
            .range?.match(/bytes=(\d+)/)?.[1] || 0,
        );
        return route.fulfill({
          status: 206,
          headers: {
            "accept-ranges": "bytes",
            "content-range":
              "bytes " + start + "-" + (clip.length - 1) + "/" + clip.length,
          },
          contentType: "video/webm",
          body: clip.subarray(start),
        });
      });
      await p.goto(origin);
      await p.getByText("Movie night.", { exact: false }).waitFor();
      await fits(p);
      await p.getByText("Get your ticket", { exact: false }).click();
      const name = "screen" + Date.now();
      await p.getByLabel("Username").fill(name);
      await p.getByLabel("Email").fill(name + "@example.org");
      for (const label of ["Password", "Confirm password"])
        await p.getByLabel(label, { exact: true }).fill("Movie-show-2939!");
      await btn(p, "Create account").click();
      await p.getByLabel("Search theatres").waitFor();
      await fits(p);
    }
    for (const p of [host, guest]) p.setDefaultTimeout(10000);
    await host.goto(origin + "/settings");
    await btn(host, "← Back").click();
    await expect(host).toHaveURL(origin + "/");
    await host.getByLabel("Search theatres").fill("Testing");
    await host.getByRole("link", { name: "Settings" }).click();
    await host.goBack();
    await expect(host.getByLabel("Search theatres")).toHaveValue("Testing");
    await btn(host, "+ Create theatre").click();
    await host.getByLabel("Theatre name").fill("Testing");
    await host
      .getByLabel("Video URL", { exact: false })
      .fill("https://media.example.org/test.webm");
    await host.getByLabel("Invite only").check();
    await btn(host, "Create").click();
    await host.getByText("Online", { exact: true }).waitFor();
    await host
      .context()
      .grantPermissions(["clipboard-read", "clipboard-write"]);
    await btn(host, "Copy invite").click();
    await host.getByText("Invitation copied").waitFor();
    const link = await host.evaluate(() => navigator.clipboard.readText());
    await btn(host, "Play").click();
    await expect
      .poll(() => host.locator("video").evaluate((v) => v.currentTime))
      .toBeGreaterThan(1);
    await guest.addInitScript(() => {
      const play = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function () {
        if (!window.blockedOnce) {
          window.blockedOnce = true;
          return Promise.reject(
            new DOMException("Gesture required", "NotAllowedError"),
          );
        }
        return play.call(this);
      };
      const NativeSocket = window.WebSocket;
      window.WebSocket = class extends NativeSocket {
        constructor(...args) {
          super(...args);
          if (this.url.includes("/ws/rooms/")) window.partySocket = this;
        }
      };
    });
    await guest.goto(link);
    await guest.getByText("Online", { exact: true }).waitFor();
    await expect(btn(guest, "Pause")).toHaveCount(0);
    expect(await guest.evaluate(() => location.hash)).toBe("");
    await btn(guest, "Enable playback").click();
    const playing = (p) => p.locator("video").evaluate((v) => !v.paused);
    const position = (p) => p.locator("video").evaluate((v) => v.currentTime);
    await expect.poll(() => playing(guest)).toBe(true);
    await expect
      .poll(async () =>
        Math.abs((await position(host)) - (await position(guest))),
      )
      .toBeLessThan(1);
    await guest.getByLabel("Volume").fill("0.3");
    expect(await host.locator("video").evaluate((v) => v.volume)).toBe(1);
    await guest.evaluate(() =>
      window.partySocket.send(JSON.stringify({ type: "pause", position: 0 })),
    );
    await expect(guest.getByText("Host only.")).toBeVisible();
    expect(await playing(host)).toBe(true);
    await expect
      .poll(() => guest.locator("video").evaluate((v) => v.currentTime))
      .toBeGreaterThan(1);
    await btn(host, "Pause").click();
    await expect
      .poll(() => guest.locator("video").evaluate((v) => v.paused))
      .toBe(true);
    await host.getByLabel("Timeline").fill("15");
    await expect
      .poll(() =>
        guest.locator("video").evaluate((v) => Math.round(v.currentTime)),
      )
      .toBe(15);
    await btn(host, "Play").click();
    await expect.poll(() => playing(guest)).toBe(true);
    await expect.poll(() => position(guest)).toBeGreaterThan(15.15);
    await btn(host, "Pause").click();
    await expect.poll(() => playing(guest)).toBe(false);
    await host.getByLabel("Timeline").fill("15");
    await expect.poll(() => position(guest)).toBeCloseTo(15, 1);
    await guest.getByLabel("Message").fill("hello cinema");
    await guest.evaluate(() => {
      window.beforeSettings = window.partySocket;
    });
    await btn(guest, "Menu").click();
    await guest.getByRole("link", { name: "Settings" }).click();
    expect(
      await guest.evaluate(() => JSON.stringify(history.state).includes("#")),
    ).toBe(false);
    await btn(guest, "← Back").click();
    expect(
      await guest.evaluate(() => window.beforeSettings === window.partySocket),
    ).toBe(true);
    await expect(guest.getByLabel("Message")).toHaveValue("hello cinema");
    expect(await guest.locator("video").evaluate((v) => v.volume)).toBeCloseTo(
      0.3,
    );
    await host.getByRole("link", { name: "Settings" }).click();
    await host.goBack();
    await expect(host.getByText("Online", { exact: true })).toBeVisible();
    await btn(guest, "Send").click();
    await host.getByText("hello cinema", { exact: false }).waitFor();
    for (const p of [host, guest]) {
      const message = p
        .getByRole("log")
        .locator("p")
        .filter({ hasText: "hello cinema" });
      await expect(message).toHaveCount(1);
      await expect(message.locator("b")).toHaveText(/^screen[0-9]+/);
      await expect(message.locator("small")).toHaveText(/\d/);
    }
    await btn(guest, "People (2)").click();
    await host.getByLabel("Message").fill("host reply");
    await btn(host, "Send").click();
    await expect(host.getByRole("log")).toContainText("host reply");
    await btn(guest, "Chat •").click();
    await expect(guest.getByRole("log")).toContainText("host reply");
    // Drop the sender acknowledgement after persistence and force a reconnect.
    await guest.evaluate(() => {
      window.partySocket.addEventListener(
        "message",
        (event) => {
          if (JSON.parse(event.data).ack) {
            event.stopImmediatePropagation();
            window.partySocket.close();
          }
        },
        { capture: true },
      );
    });
    await guest.getByLabel("Message").fill("saved before disconnect");
    await btn(guest, "Send").click();
    await expect(host.getByRole("log")).toContainText(
      "saved before disconnect",
    );
    await guest.getByText("Reconnecting…", { exact: true }).waitFor();
    await guest.getByText("Online", { exact: true }).waitFor();
    await expect
      .poll(() =>
        guest.locator("video").evaluate((v) => Math.round(v.currentTime)),
      )
      .toBe(15);
    await expect(guest.getByRole("log").locator("p")).toHaveCount(3);
    await expect(guest.getByLabel("Message")).toHaveValue("");
    await expect(guest.getByRole("log")).toContainText(
      "saved before disconnect",
    );
    const rename = (page, name) =>
      page.evaluate(async (name) => {
        const csrf = document.cookie.match(/csrftoken=([^;]+)/)[1];
        const res = await fetch("/api" + location.pathname + "/", {
          method: "PATCH",
          headers: { "Content-Type": "application/json", "X-CSRFToken": csrf },
          body: JSON.stringify({ name }),
        });
        return res.status;
      }, name);
    expect(await rename(guest, "forbidden")).toBe(403);
    expect(await rename(host, "Updated theatre")).toBe(200);
    await expect(
      guest.getByRole("heading", { name: "Updated theatre" }),
    ).toBeVisible();
    await expect.poll(() => position(guest)).toBeCloseTo(15, 1);
    await guest.reload();
    await guest.getByText("hello cinema", { exact: false }).waitFor();
    await fits(host);
    await fits(guest);
    if (process.env.LIVE_TEST === "1") {
      await host.evaluate(() => {
        navigator.mediaDevices.getDisplayMedia = async () => {
          const canvas = document.createElement("canvas");
          const ctx = canvas.getContext("2d");
          setInterval(() => {
            ctx.fillStyle = "blue";
            ctx.fillRect(0, 0, 300, 150);
            ctx.fillStyle = "white";
            ctx.fillText(String(Date.now()), 10, 50);
          }, 100);
          const stream = canvas.captureStream(10);
          const sound = new AudioContext(),
            out = sound.createMediaStreamDestination(),
            osc = sound.createOscillator();
          osc.connect(out);
          osc.start();
          stream.addTrack(out.stream.getAudioTracks()[0]);
          window.shared = stream;
          return stream;
        };
      });
      await btn(host, "Share screen").click();
      await btn(host, "Choose screen").click({ timeout: 15000 });
      await btn(guest, "Watch screen").click();
      await expect(guest.locator(".live audio")).toHaveCount(1, {
        timeout: 15000,
      });
      await expect
        .poll(
          () => guest.locator(".live video").evaluate((v) => v.videoWidth),
          { timeout: 15000 },
        )
        .toBeGreaterThan(0);
      await btn(host, "Stop live mode").click();
      await expect
        .poll(() =>
          host.evaluate(() =>
            window.shared.getTracks().every((t) => t.readyState === "ended"),
          ),
        )
        .toBe(true);
      await expect(guest.locator(".live video")).toHaveCount(0);
    } else {
      await expect(host.getByText(/LiveKit is not configured/)).toBeVisible();
    }
    const duplicate = await guest.context().newPage();
    await duplicate.goto(guest.url());
    await expect(duplicate.getByText("Online", { exact: true })).toBeVisible();
    await btn(host, "People (2)").click();
    host.on("dialog", (d) => d.accept());
    await btn(host, "Remove").click();
    await guest.getByText("The theatre closed or access ended.").waitFor();
    await expect(btn(host, "People (1)")).toBeVisible();
    await expect(btn(host, "Remove")).toHaveCount(0);
    await expect(duplicate).toHaveURL(origin + "/");
    await expect(guest).toHaveURL(origin + "/");
    await guest.goto(link);
    await expect(
      guest.getByText("You were removed from this theatre."),
    ).toBeVisible();
    await btn(host, "End theatre").click();
    await host.getByLabel("Search theatres").waitFor();
    await btn(host, "+ Create theatre").click();
    await host.getByLabel("Theatre name").fill("Closing test");
    await host
      .getByLabel("Video URL", { exact: false })
      .fill("https://media.example.org/test.webm");
    await btn(host, "Create").click();
    await expect(duplicate.getByText("Closing test")).toBeVisible();
    const oldLink = host.url();
    await guest.goto(oldLink);
    await expect(guest.getByText("Online", { exact: true })).toBeVisible();
    await btn(host, "Play").click();
    await btn(guest, "Enable playback").click();
    await expect.poll(() => playing(guest)).toBe(true);
    await guest.evaluate(() => {
      window.oldPlayer = document.querySelector("video");
    });
    await btn(host, "End theatre").click();
    for (const p of [guest, host]) await expect(p).toHaveURL(origin + "/");
    await expect(duplicate.getByText("Closing test")).toHaveCount(0);
    await expect
      .poll(() =>
        guest.evaluate(
          () => window.oldPlayer.paused && window.partySocket.readyState === 3,
        ),
      )
      .toBe(true);
    await guest.goto(oldLink);
    await expect(guest).toHaveURL(origin + "/");
    await host.goto(link);
    await expect(host).toHaveURL(origin + "/");
  } finally {
    await one.close();
    await two.close();
  }
});
