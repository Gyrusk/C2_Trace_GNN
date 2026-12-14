// Records the live C2-TRACE app (127.0.0.1:8765) with headless Chrome over the DevTools protocol.
//   node capture.mjs frames               -> every frame, full viewport at 2x, into frames/f_00000.jpg ... + frames/cams.json
//   node capture.mjs stills 3 12.5 ...    -> full-viewport PNGs at those times into stills/ + stills/cams.json
// The page clock is virtual (clock.js), so the timeline is stepped frame by frame, in order.
// The camera crop is NOT done by Chrome (its screenshot clip snaps to whole pixels, which judders on slow
// zooms); render.py crops each frame with sub-pixel accuracy from the logged camera rectangle.
import { spawn } from "node:child_process";
import { writeFileSync, mkdirSync, rmSync, readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const CHROME = ["C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"].find(existsSync);
const FPS = Number(process.env.FPS || 60), PORT = 9547, VW = 1600, VH = 900;
const [mode, ...rest] = process.argv.slice(2);
const stills = mode === "stills" ? rest.map(Number) : [];
const profile = join(here, "chrome-profile");
rmSync(profile, { recursive: true, force: true });

const chrome = spawn(CHROME, ["--headless=new", `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`,
  "--hide-scrollbars", `--window-size=${VW},${VH}`, "--no-first-run", "--no-default-browser-check", "--disable-extensions",
  "--force-color-profile=srgb", "--use-angle=d3d11", "--enable-gpu-rasterization", "--ignore-gpu-blocklist",
  "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows", "about:blank"], { stdio: "ignore" });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let target;
for (let i = 0; i < 80 && !target; i++) {
  try { target = (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).find((t) => t.type === "page"); } catch { await sleep(250); }
}
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r, { once: true }));
let id = 0; const pending = new Map();
ws.addEventListener("message", (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { const { res, rej } = pending.get(m.id); pending.delete(m.id); m.error ? rej(new Error(m.error.message)) : res(m.result); }
  if (m.method === "Runtime.exceptionThrown") console.log("PAGE ERROR", JSON.stringify(m.params.exceptionDetails).slice(0, 400));
  if (m.method === "Runtime.consoleAPICalled" && ["error", "warning"].includes(m.params.type)) console.log("CONSOLE", JSON.stringify(m.params.args).slice(0, 300));
});
const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })); });
const evaluate = async (expr) => {
  const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 800));
  return r.result.value;
};

await send("Page.enable");
await send("Runtime.enable");
await send("Emulation.setDeviceMetricsOverride", { width: VW, height: VH, deviceScaleFactor: 2, mobile: false });
await send("Page.addScriptToEvaluateOnNewDocument", { source: readFileSync(join(here, "clock.js"), "utf8") });
await send("Page.navigate", { url: "http://127.0.0.1:8765/" });
for (let i = 0; i < 200; i++) { if (await evaluate("!!document.querySelector('.hero h1') && !!window.__gsap").catch(() => false)) break; await sleep(150); }
await evaluate(`window.__NOZOOM = ${process.env.NOZOOM === "1"}`);
await evaluate(readFileSync(join(here, "film.js"), "utf8"));
await evaluate("__prepare().then(() => true)");
const DURATION = await evaluate("__DURATION");
const last = mode === "stills" ? Math.max(...stills) : DURATION;

const dir = join(here, mode === "frames" ? "frames" : "stills");
if (mode === "frames") rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });
const cams = {};
async function shot(file, f, fmt) {
  cams[f] = await evaluate("({ ...__camRect(), sy: scrollY })");
  const { data } = await send("Page.captureScreenshot", fmt === "jpeg" ? { format: "jpeg", quality: 95 } : { format: "png" });
  writeFileSync(file, Buffer.from(data, "base64"));
}
const want = new Set(stills.map((s) => Math.round(s * FPS)));
const total = Math.round(last * FPS) + (mode === "stills" ? 1 : 0);
const t0 = Date.now();
for (let f = 0; f < total; f++) {
  await evaluate(`__frame(${f / FPS}).then(() => true)`);
  if (mode === "frames") await shot(join(dir, `f_${String(f).padStart(5, "0")}.jpg`), f, "jpeg");
  else if (want.has(f)) await shot(join(dir, `s_${String(f).padStart(5, "0")}.png`), f, "png");
  if (f % 300 === 0) console.log("frame", f, `${((Date.now() - t0) / 1000).toFixed(0)}s`);
}
writeFileSync(join(dir, "cams.json"), JSON.stringify({ fps: FPS, vw: VW, vh: VH, dpr: 2, cams }));
console.log("done", total, "frames");
ws.close(); chrome.kill(); await sleep(500);
try { rmSync(profile, { recursive: true, force: true }); } catch {}
process.exit(0);
