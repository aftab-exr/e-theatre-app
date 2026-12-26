import { test, expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { readFileSync, rmSync } from "node:fs";
import process from "node:process";
import {
  authenticate,
  button as btn,
  fits,
  live,
  observe,
  removeOwned,
  runId,
  visitInvite,
} from "./qa.js";

for (const isPrivate of [true, false]) {
  test(
    isPrivate
      ? "private screening, chat and removal"
      : "public discovery, leave and end theatre",
    async ({ browser, baseURL: origin }, info) => {
      const hostContext = await browser.newContext({
        recordVideo: live
          ? undefined
          : {
              dir: info.outputPath("video"),
              size: { width: 640, height: 400 },
            },
        viewport: { width: 1320, height: 800 },
      });
      const guestContext = await browser.newContext({
        recordVideo: live
          ? undefined
          : {
              dir: info.outputPath("video"),
              size: { width: 640, height: 400 },
            },
        viewport: { width: 375, height: 760 },
      });
      const host = await hostContext.newPage(),
        guest = await guestContext.newPage();
      const created = new Map(),
        problems = [],
        events = new Set();
      const privateName = "QA private " + runId,
        publicName = "QA public " + runId,
        updatedName = "QA updated " + runId;
      host.on("response", async (response) => {
        if (
          response.url() !== origin + "/api/rooms/" ||
          response.request().method() !== "POST" ||
          response.status() !== 201
        )
          return;
        const room = await response.json();
        if ([publicName, privateName].includes(room.name))
          created.set(room.id, room.name);
      });
      try {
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
        let guestName;
        for (const p of [host, guest]) {
          observe(p, origin, problems, events);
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
                  "bytes " +
                  start +
                  "-" +
                  (clip.length - 1) +
                  "/" +
                  clip.length,
              },
              contentType: "video/webm",
              body: clip.subarray(start),
            });
          });
          const role = p === host ? "host" : "guest";
          const { register, name } = await test.step(
            role + " authentication",
            () => authenticate(p, role, origin, isPrivate),
          );
          if (p === guest) guestName = name;
          info.annotations.push({
            type: role,
            description: register
              ? "Registered test account"
              : "Reused test account",
          });
          await fits(p);
        }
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
        const playing = (p) => p.locator("video").evaluate((v) => !v.paused);
        host.on("dialog", (d) => d.accept());
        if (isPrivate) {
          let stalePresence,
            roomSocket,
            removing = false,
            suppressed = false,
            recovery;
          if (!live) {
            // Drop the first post-removal snapshot, retaining a real older frame.
            await host.routeWebSocket("**/ws/rooms/**", (client) => {
              roomSocket = client;
              const server = client.connectToServer();
              server.onMessage((data) => {
                const frame = JSON.parse(String(data));
                if (frame.type === "presence") {
                  if (frame.users.length === 2) stalePresence = data;
                  if (removing && frame.users.length === 1) {
                    // Keep the follow-up reply in flight while verifying the HTTP path.
                    if (suppressed) recovery = data;
                    suppressed = true;
                    return;
                  }
                }
                client.send(data);
              });
            });
          }
          await host.goto(origin + "/settings");
          await btn(host, "← Back").click();
          await expect(host).toHaveURL(origin + "/");
          if (!live) {
            const search = host.getByLabel("Search theatres");
            await search.fill("x".repeat(81));
            await expect(search).toHaveValue("x".repeat(80));
            await expect(host.getByText(/No theatres found/)).toBeVisible();
          }
          await host.getByLabel("Search theatres").fill(privateName);
          await expect(host.getByText(/No theatres found/)).toBeVisible();
          await host.getByRole("link", { name: "Settings" }).click();
          await host.goBack();
          await expect(host.getByLabel("Search theatres")).toHaveValue(
            privateName,
          );
          await btn(host, "+ Create theatre").click();
          await host.getByLabel("Theatre name").fill(privateName);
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
          const link = await host.evaluate(() =>
            navigator.clipboard.readText(),
          );
          await guest.goto(new URL(link).origin + new URL(link).pathname);
          await expect(
            guest.getByText(/fresh private invitation/),
          ).toBeVisible();
          await guest.goto(origin);
          await btn(host, "Play").click();
          await expect
            .poll(() => host.locator("video").evaluate((v) => v.currentTime))
            .toBeGreaterThan(1);
          const lobby = live ? null : await guestContext.newPage();
          if (lobby) {
            await lobby.goto(origin);
            await lobby.getByLabel("Search theatres").fill(privateName);
            await expect(lobby.getByText(/No theatres found/)).toBeVisible();
          }
          await visitInvite(guest, link);
          if (lobby) {
            await expect(lobby.getByText(privateName)).toBeVisible();
            await lobby.close();
          }
          await guest.getByText("Online", { exact: true }).waitFor();
          await expect(btn(guest, "Pause")).toHaveCount(0);
          expect(await guest.evaluate(() => location.hash)).toBe("");
          await btn(guest, "Enable playback").click();
          const position = (p) =>
            p.locator("video").evaluate((v) => v.currentTime);
          await expect.poll(() => playing(guest)).toBe(true);
          await expect
            .poll(async () =>
              Math.abs((await position(host)) - (await position(guest))),
            )
            .toBeLessThan(1);
          await guest.locator("video").evaluate((v) => (v.currentTime += 5));
          await expect
            .poll(
              async () =>
                Math.abs((await position(host)) - (await position(guest))),
              { timeout: 8000 },
            )
            .toBeLessThan(1);
          await btn(guest, "Fullscreen").click();
          await expect
            .poll(() =>
              guest.evaluate(() => Boolean(document.fullscreenElement)),
            )
            .toBe(true);
          await btn(guest, "Fullscreen").click();
          await expect
            .poll(() =>
              guest.evaluate(() => Boolean(document.fullscreenElement)),
            )
            .toBe(false);
          await guest.getByLabel("Volume").fill("0.3");
          expect(await host.locator("video").evaluate((v) => v.volume)).toBe(1);
          await guest.evaluate(() =>
            window.partySocket.send(
              JSON.stringify({ type: "pause", position: 0 }),
            ),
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
            await guest.evaluate(() =>
              JSON.stringify(history.state).includes("#"),
            ),
          ).toBe(false);
          await btn(guest, "← Back").click();
          expect(
            await guest.evaluate(
              () => window.beforeSettings === window.partySocket,
            ),
          ).toBe(true);
          await expect(guest.getByLabel("Message")).toHaveValue("hello cinema");
          expect(
            await guest.locator("video").evaluate((v) => v.volume),
          ).toBeCloseTo(0.3);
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
            await expect(message.locator("b")).toHaveText(guestName);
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
                headers: {
                  "Content-Type": "application/json",
                  "X-CSRFToken": csrf,
                },
                body: JSON.stringify({ name }),
              });
              return res.status;
            }, name);
          expect(await rename(guest, "forbidden")).toBe(403);
          expect(await rename(host, updatedName)).toBe(200);
          created.set(host.url().split("/").pop(), updatedName);

          await expect(
            guest.getByRole("heading", { name: updatedName }),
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
                () =>
                  guest.locator(".live video").evaluate((v) => v.videoWidth),
                { timeout: 15000 },
              )
              .toBeGreaterThan(0);
            await btn(host, "Stop live mode").click();
            await expect
              .poll(() =>
                host.evaluate(() =>
                  window.shared
                    .getTracks()
                    .every((t) => t.readyState === "ended"),
                ),
              )
              .toBe(true);
            await expect(guest.locator(".live video")).toHaveCount(0);
          } else if (!live) {
            await expect(
              host.getByText(/LiveKit is not configured/),
            ).toBeVisible();
          }
          const duplicate = await guest.context().newPage();
          await duplicate.route(
            "https://media.example.org/test.webm",
            (route) => route.fulfill({ contentType: "video/webm", body: clip }),
          );
          await duplicate.goto(guest.url());
          await expect(
            duplicate.getByText("Online", { exact: true }),
          ).toBeVisible();
          await btn(host, "People (2)").click();
          const removal = host.waitForResponse(
            (r) =>
              r.url().endsWith("/remove/") && r.request().method() === "POST",
          );
          removing = true;
          await btn(host, "Remove").click();
          const removed = await removal;
          expect(removed.status()).toBe(204);
          await expect(btn(host, "People (1)")).toBeVisible();
          await expect(btn(host, "Remove")).toHaveCount(0);
          await expect(duplicate).toHaveURL(origin + "/");
          await expect(guest).toHaveURL(origin + "/");
          await expect
            .poll(() => guest.evaluate(() => window.partySocket.readyState))
            .toBe(3);
          await expect(
            guest.getByText("The theatre closed or access ended."),
          ).toBeVisible();
          if (process.env.LIVE_TEST === "1") {
            expect(await removed.headerValue("x-media-cleanup")).toBeNull();
            const mediaStatus = await guest.evaluate(async (roomPath) => {
              const csrf = document.cookie.match(/csrftoken=([^;]+)/)[1];
              const response = await fetch("/api" + roomPath + "/media/", {
                method: "POST",
                headers: { "X-CSRFToken": csrf },
              });
              return response.status;
            }, new URL(link).pathname);
            expect(mediaStatus).toBe(404);
          }
          if (!live) {
            await expect.poll(() => suppressed).toBe(true);
            expect(stalePresence).toBeTruthy();
            // The stale frame can arrive before the recovery snapshot.
            roomSocket.send(stalePresence);
            // Wait for a subsequent socket event before checking for resurrection.
            await btn(host, "Chat").click();
            await host.getByLabel("Message").fill("after moderation");
            await btn(host, "Send").click();
            await expect(host.getByRole("log")).toContainText(
              "after moderation",
            );
            await expect(btn(host, "People (1)")).toBeVisible();
            await expect.poll(() => Boolean(recovery)).toBe(true);
            removing = false;
            roomSocket.send(recovery);
            roomSocket.send(stalePresence);
            await btn(host, "People (1)").click();
            await expect(btn(host, "Remove")).toHaveCount(0);
          }
          await visitInvite(guest, link);
          await expect(
            guest.getByText("You were removed from this theatre."),
          ).toBeVisible();
          await btn(host, "End theatre").click();
          await host.getByLabel("Search theatres").waitFor();
          await visitInvite(host, link);
          await expect(host).toHaveURL(origin + "/");
          for (const kind of ["chat", "error", "removed"])
            expect(events.has(kind), kind).toBe(true);
        } else {
          const duplicate = await guestContext.newPage();
          // Reproduce a dropped invalidation while keeping the lobby connection open.
          let ending = false,
            missed = false;
          const observer = live ? null : await guestContext.newPage();
          if (observer) {
            await observer.addInitScript(() => {
              delete window.BroadcastChannel;
            });
            await observer.goto(origin);
            await observer.getByLabel("Search theatres").fill(publicName);
            await duplicate.routeWebSocket("**/ws/lobby/", (client) => {
              const server = client.connectToServer();
              server.onMessage((data) => {
                if (ending && data === "changed" && !missed) {
                  missed = true;
                  return;
                }
                client.send(data);
              });
            });
          }
          await duplicate.goto(origin);
          await duplicate.getByLabel("Search theatres").fill(publicName);
          await expect(duplicate.getByText(/No theatres found/)).toBeVisible();
          await btn(host, "+ Create theatre").click();
          await host.getByLabel("Theatre name").fill(publicName);
          await host
            .getByLabel("Video URL", { exact: false })
            .fill("https://media.example.org/test.webm");
          await btn(host, "Create").click();
          await expect(duplicate.getByText(publicName)).toBeVisible();
          await expect(host.getByText("Online", { exact: true })).toBeVisible();
          if (observer)
            await expect(observer.getByText(publicName)).toBeVisible();
          const oldLink = host.url();
          await guest.goto(origin);
          await guest.getByLabel("Search theatres").fill(publicName);
          const ticket = guest
            .getByRole("link")
            .filter({ hasText: publicName });
          await expect(ticket).toHaveAttribute(
            "href",
            new URL(oldLink).pathname,
          );
          await ticket.click();
          await expect(btn(host, "People (2)")).toBeVisible();
          guest.once("dialog", (dialog) => dialog.accept());
          await btn(guest, "Leave").click();
          await expect(guest).toHaveURL(origin + "/");
          await expect(btn(host, "People (1)")).toBeVisible();
          await guest.goto(oldLink);
          await expect(
            guest.getByText("Online", { exact: true }),
          ).toBeVisible();
          await btn(host, "Play").click();
          await btn(guest, "Enable playback").click();
          await expect.poll(() => playing(guest)).toBe(true);
          await guest.evaluate(() => {
            window.oldPlayer = document.querySelector("video");
          });
          const deletion = host.waitForResponse(
            (r) =>
              r.request().method() === "DELETE" &&
              r.url() === origin + "/api" + new URL(oldLink).pathname + "/",
          );
          ending = true;
          await btn(host, "End theatre").click();
          expect((await deletion).status()).toBe(204);
          for (const p of [guest, host])
            await expect(p).toHaveURL(origin + "/");
          const discovery = await guestContext.request.get(
            origin + "/api/rooms/",
            { params: { q: publicName } },
          );
          expect(discovery.status()).toBe(200);
          expect(await discovery.json()).toEqual([]);
          if (observer) {
            await expect(observer.getByText(publicName)).toHaveCount(0);
            await expect.poll(() => missed).toBe(true);
          }
          await expect(duplicate.getByText(publicName)).toHaveCount(0);
          await expect
            .poll(() =>
              guest.evaluate(
                () =>
                  window.oldPlayer.paused &&
                  window.partySocket.readyState === 3,
              ),
            )
            .toBe(true);
          await guest.goto(oldLink);
          await expect(guest).toHaveURL(origin + "/");
          expect(events.has("closed")).toBe(true);
        }
        for (const kind of ["history", "state", "presence"])
          expect(events.has(kind), kind).toBe(true);
        expect(problems).toEqual([]);
      } finally {
        try {
          await removeOwned(host, origin, created);
        } finally {
          await guestContext.close();
          await hostContext.close();
          rmSync(info.outputPath("clip.webm"), { force: true });
          if (!live && info.status === info.expectedStatus) {
            rmSync(info.outputPath("video"), { recursive: true, force: true });
          } else if (!live) {
            for (const [label, page] of [
              ["host", host],
              ["guest", guest],
            ]) {
              const video = page.video();
              if (video)
                await info.attach(label, {
                  path: await video.path(),
                  contentType: "video/webm",
                });
            }
          }
        }
      }
    },
  );
}
