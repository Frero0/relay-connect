import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
const dir = await mkdtemp(join(tmpdir(), "connect-media-"));
const env = { ...process.env, CONNECT_STORAGE: dir, PORT: "0" };
const seed = spawnSync(
  process.execPath,
  ["--import", "tsx", "server/seed.ts"],
  { env, encoding: "utf8" },
);
assert.equal(seed.status, 0, seed.stderr);
let child;
const browser = await chromium.launch({
  headless: true,
  args: [
    "--use-fake-device-for-media-stream",
    "--use-fake-ui-for-media-stream",
    "--autoplay-policy=no-user-gesture-required",
  ],
  ...(existsSync("/usr/bin/google-chrome")
    ? { executablePath: "/usr/bin/google-chrome" }
    : {}),
});
async function until(check, timeout = 20000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw Error("Condition did not become true within timeout");
}
const errors = [];
let base;
try {
  child = spawn(process.execPath, ["dist/server/server/main.js"], {
    env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  base = await new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(Error("Server startup timed out")),
      15000,
    );
    child.stdout.on("data", (data) => {
      const match = String(data).match(/Relay Connect: (http:\/\/[^ ]+)/);
      if (match) {
        clearTimeout(timer);
        resolve(match[1]);
      }
    });
    child.stderr.on("data", (data) => process.stderr.write(data));
    child.on("error", reject);
  });
  const contexts = await Promise.all([
    browser.newContext({
      permissions: ["camera", "microphone"],
      viewport: { width: 1440, height: 1100 },
      locale: "it-IT",
    }),
    browser.newContext({
      permissions: ["camera", "microphone"],
      viewport: { width: 1280, height: 1000 },
    }),
    browser.newContext({ viewport: { width: 1100, height: 900 } }),
  ]);
  for (const c of contexts)
    await c.addInitScript(() => {
      window.__pcs = [];
      window.__streams = [];
      const nativeMedia = navigator.mediaDevices.getUserMedia.bind(
        navigator.mediaDevices,
      );
      navigator.mediaDevices.getUserMedia = async (constraints) => {
        const stream = await nativeMedia(constraints);
        window.__streams.push(stream);
        if (window.__holdMedia)
          await new Promise((resolve) => (window.__releaseMedia = resolve));
        return stream;
      };
      window.__ws = [];
      const NativeSocket = window.WebSocket;
      window.WebSocket = class extends NativeSocket {
        constructor(...args) {
          super(...args);
          window.__ws.push(this);
        }
      };

      const Native = window.RTCPeerConnection;
      window.RTCPeerConnection = class extends Native {
        constructor(...args) {
          super(...args);
          window.__pcs.push(this);
        }
      };
      navigator.mediaDevices.getDisplayMedia = async () => {
        const canvas = document.createElement("canvas");
        canvas.width = 640;
        canvas.height = 360;
        const ctx = canvas.getContext("2d");
        let frame = 0;
        const stream = canvas.captureStream(15);
        const timer = setInterval(() => {
          if (stream.getVideoTracks()[0].readyState === "ended") {
            clearInterval(timer);
            return;
          }
          ctx.fillStyle = "#263b70";
          ctx.fillRect(0, 0, 640, 360);
          ctx.fillStyle = "#b3c0ff";
          ctx.font = "30px sans-serif";
          ctx.fillText("Synthetic shared screen " + ++frame, 35, 180);
        }, 60);
        return stream;
      };
    });
  const [a, b, c] = await Promise.all(contexts.map((ctx) => ctx.newPage()));
  for (const p of [a, b, c]) {
    p.on("pageerror", (e) => errors.push(e.message));
    p.on("console", (m) => {
      if (m.type() === "error") errors.push(m.text());
    });
    await p.goto(base);
  }
  async function login(p, username) {
    await p.getByLabel("Username", { exact: true }).fill(username);
    await p.getByLabel("Password", { exact: true }).fill("Demo-only-pass-2026");
    await p.getByRole("button", { name: "Sign in", exact: true }).click();
    await p.getByRole("button", { name: /Studio/ }).click();
  }
  await login(a, "alex_demo");
  await login(b, "jamie_demo");
  await c
    .getByRole("button", { name: "New here? Create an account", exact: true })
    .click();
  await c.getByLabel("Username", { exact: true }).fill("casey_test");
  await c.getByLabel("Display name", { exact: true }).fill("Casey Test");
  await c.getByLabel("Password", { exact: true }).fill("Fixture-password-2026");
  await c
    .getByRole("button", { name: "Create local account", exact: true })
    .click();
  await c.getByRole("button", { name: /Studio/ }).click();
  await a
    .getByRole("button", { name: "Video call Jamie Chen", exact: true })
    .waitFor();
  await mkdir("docs/screenshots", { recursive: true });
  await a.screenshot({ path: "docs/screenshots/chat.png", fullPage: true });
  const editor = (p) =>
    p.getByRole("textbox", { name: "Write a message", exact: true });
  await editor(a).fill("A synthetic-media call review");
  await a.getByRole("button", { name: "Send", exact: true }).click();
  await b
    .locator(".bubble")
    .filter({ hasText: "A synthetic-media call review" })
    .waitFor();
  await b
    .locator("article")
    .filter({ hasText: "A synthetic-media call review" })
    .getByRole("button", { name: "Reply Alex Morgan", exact: true })
    .click();
  await editor(b).fill("Reply fixture for this review");
  await b.getByRole("button", { name: "Send", exact: true }).click();
  await a
    .locator(".quoted")
    .filter({ hasText: "A synthetic-media call review" })
    .waitFor();
  await a
    .getByLabel("Attach image", { exact: true })
    .setInputFiles(
      join(dir, "uploads", "00000000-0000-4000-8000-000000000001.webp"),
    );
  await a.getByRole("button", { name: "Send", exact: true }).click();
  await until(async () => (await b.locator(".image-button").count()) >= 2);
  await a.getByRole("button", { name: "Search history", exact: true }).click();
  await a
    .getByRole("textbox", { name: "Search history", exact: true })
    .fill("synthetic");
  await a.getByRole("button", { name: "Search", exact: true }).click();
  await a.locator(".results button").first().click();
  await a.locator("article.highlight").waitFor();
  await a.reload();
  await a.locator("article.highlight").waitFor();
  await a.getByRole("button", { name: "Jump to latest", exact: true }).click();
  await a
    .getByRole("button", { name: "Video call Jamie Chen", exact: true })
    .click();
  await a.getByRole("button", { name: "Enable preview", exact: true }).click();
  await a
    .getByRole("button", { name: "Start call", exact: true })
    .waitFor({ state: "visible" });
  await until(() =>
    a.getByRole("button", { name: "Start call", exact: true }).isEnabled(),
  );
  await a.screenshot({
    path: "docs/screenshots/preparation.png",
    fullPage: true,
  });
  await a.getByRole("button", { name: "Start call", exact: true }).click();
  await b.getByRole("button", { name: "Accept", exact: true }).click();
  await a.locator(".call-panel").waitFor();
  await b.locator(".call-panel").waitFor();
  async function received(p) {
    return p.evaluate(async () => {
      let bytes = 0,
        frames = 0,
        tracks = 0;
      for (const pc of window.__pcs) {
        if (pc.connectionState !== "connected") continue;
        tracks += pc
          .getReceivers()
          .filter((r) => r.track?.readyState === "live").length;
        for (const report of (await pc.getStats()).values())
          if (report.type === "inbound-rtp") {
            bytes += report.bytesReceived || 0;
            frames += report.framesDecoded || 0;
          }
      }
      return { bytes, frames, tracks };
    });
  }
  await a.waitForFunction(
    () => window.__pcs.some((pc) => pc.connectionState === "connected"),
    { timeout: 20000 },
  );
  await b.waitForFunction(
    () => window.__pcs.some((pc) => pc.connectionState === "connected"),
    { timeout: 20000 },
  );
  await until(async () => (await received(b)).frames >= 4);
  const first = await received(b);
  await until(async () => (await received(b)).bytes > first.bytes);
  assert.ok((await received(a)).tracks >= 2);
  console.log(
    "MEDIA_CHECK",
    await received(a),
    await received(b),
    await b.evaluate(() => window.__pcs.map((p) => p.connectionState)),
    await b.locator(".call-heading").allTextContents(),
  );
  assert.ok((await received(b)).frames > 0);
  const callRecord = await (await a.request.get(base + "/api/calls")).json();
  const activeId = callRecord.items[0].id;
  const interference = await c.evaluate(
    (id) =>
      new Promise((resolve) => {
        const ws = window.__ws.find((w) => w.readyState === 1);
        const listener = (e) => {
          if (String(e.data).startsWith("43123")) {
            ws.removeEventListener("message", listener);
            resolve(JSON.parse(String(e.data).slice(5))[0]);
          }
        };
        ws.addEventListener("message", listener);
        ws.send("42123" + JSON.stringify(["call:end", { id }]));
      }),
    activeId,
  );
  assert.equal(interference.error, "FORBIDDEN");
  await a.screenshot({
    path: "docs/screenshots/call-synthetic.png",
    fullPage: true,
  });
  await a.getByRole("button", { name: "Return to chat", exact: true }).click();
  await editor(a).fill("Chat stays usable during the call");
  await a.getByRole("button", { name: "Send", exact: true }).click();
  await b
    .locator(".bubble")
    .filter({ hasText: "Chat stays usable during the call" })
    .waitFor();
  await a.getByRole("button", { name: "Show call", exact: true }).click();
  await a.getByRole("button", { name: "Share screen", exact: true }).click();
  await a.getByRole("button", { name: "Stop sharing", exact: true }).waitFor();
  await b.waitForFunction(
    () => {
      const v = document.querySelector(".call-stage .stream video");
      return v?.videoWidth === 640 && v?.videoHeight === 360;
    },
    { timeout: 10000 },
  );
  assert.ok((await received(b)).bytes > first.bytes);
  await a.screenshot({
    path: "docs/screenshots/screen-synthetic.png",
    fullPage: true,
  });
  await a.getByRole("button", { name: "Stop sharing", exact: true }).click();
  await a.getByRole("button", { name: "End call", exact: true }).click();
  await a.locator(".call-panel").waitFor({ state: "hidden" });
  assert.ok(
    await a.evaluate(() =>
      window.__pcs.every((pc) => pc.connectionState === "closed"),
    ),
  );
  await a
    .getByRole("button", { name: "Audio call Jamie Chen", exact: true })
    .click();
  await a.getByRole("button", { name: "Enable preview", exact: true }).click();
  await a.getByRole("button", { name: "Start call", exact: true }).click();
  await b.getByRole("button", { name: "Accept", exact: true }).click();
  await a.waitForFunction(
    () => window.__pcs.some((pc) => pc.connectionState === "connected"),
    { timeout: 20000 },
  );
  await a.getByRole("button", { name: "Share screen", exact: true }).click();
  await b.waitForFunction(
    () => document.querySelector(".call-stage video")?.videoWidth === 640,
    { timeout: 10000 },
  );
  await a.getByRole("button", { name: "End call", exact: true }).click();
  assert.ok(
    await a.evaluate(() =>
      window.__streams.every((s) =>
        s.getTracks().every((t) => t.readyState === "ended"),
      ),
    ),
  );
  await a
    .getByRole("button", { name: "Audio call Jamie Chen", exact: true })
    .click();
  await a.evaluate(() => (window.__holdMedia = true));
  await a.getByRole("button", { name: "Enable preview", exact: true }).click();
  await until(() =>
    a.evaluate(() => typeof window.__releaseMedia === "function"),
  );
  await a.keyboard.press("Escape");
  await a.evaluate(() => {
    window.__holdMedia = false;
    window.__releaseMedia();
  });
  await until(() =>
    a.evaluate(() =>
      window.__streams.every((s) =>
        s.getTracks().every((t) => t.readyState === "ended"),
      ),
    ),
  );
  await editor(a).fill("Private Alice draft");
  await a.getByRole("button", { name: "Theme", exact: true }).click();
  await a.getByRole("button", { name: "Sign out", exact: true }).click();
  await login(a, "jamie_demo");
  assert.equal(await editor(a).inputValue(), "");
  await a.getByRole("button", { name: "Theme", exact: true }).click();
  await a.getByRole("button", { name: "Sign out", exact: true }).click();
  await login(a, "alex_demo");
  assert.equal(await editor(a).inputValue(), "Private Alice draft");
  await editor(a).fill("");
  await a.getByRole("button", { name: "Language", exact: true }).click();
  await a.reload();
  assert.equal(await a.locator("html").getAttribute("lang"), "it");
  await a.getByRole("button", { name: "Lingua", exact: true }).click();
  await a.setViewportSize({ width: 390, height: 844 });
  assert.ok(
    await a.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  );
  await a.screenshot({ path: "docs/screenshots/mobile.png", fullPage: true });
  assert.deepEqual(errors, []);
  console.log(
    "PASS authenticated three-client workspace; real WebRTC with synthetic audio/video, growing inbound bytes/decoded frames, synthetic screen received remotely including audio-first call; chat during call, teardown, language and mobile.",
  );
} finally {
  await browser.close();
  if (child && child.exitCode === null)
    await new Promise((resolve) => {
      child.once("exit", resolve);
      child.kill("SIGTERM");
    });
  await rm(dir, { recursive: true, force: true });
}
