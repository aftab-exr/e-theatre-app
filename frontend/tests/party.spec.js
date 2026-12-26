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
      guest = await two.newPage({ viewport: { width: 375, height: 760 } });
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
    await guest.getByLabel("Message").fill("hello cinema");
    await btn(guest, "Send").click();
    await host.getByText("hello cinema", { exact: false }).waitFor();
    await guest.evaluate(() => window.partySocket.close());
    await guest.getByText("Reconnecting…", { exact: true }).waitFor();
    await guest.getByText("Online", { exact: true }).waitFor();
    await expect
      .poll(() =>
        guest.locator("video").evaluate((v) => Math.round(v.currentTime)),
      )
      .toBe(15);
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
    await btn(host, "People (2)").click();
    host.on("dialog", (d) => d.accept());
    await btn(host, "Remove").click();
    await guest.getByText("The theatre closed or access ended.").waitFor();
    await btn(host, "End theatre").click();
    await host.getByLabel("Search theatres").waitFor();
  } finally {
    await one.close();
    await two.close();
  }
});
