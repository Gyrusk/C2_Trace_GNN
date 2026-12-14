// Runs inside the real C2-TRACE app during recording. The page clock is virtual (clock.js), so
// __frame(t) advances GSAP, Lenis, Sigma and React timers by exactly one video frame.
// Structure follows the TerrainMatch rig (cursor, camera crop, kinetic captions, white-dip cuts).
(() => {
  const VW = 1600, VH = 900, BASE = 600000;
  const DURATION = 66;
  window.__DURATION = DURATION;
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, k) => a + (b - a) * k;
  const ease = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
  const smooth = (x) => { x = clamp(x, 0, 1); return x * x * x * (x * (6 * x - 15) + 10); };
  const out = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : 1 - Math.pow(1 - x, 4));
  const back = (x) => { x = clamp(x, 0, 1); const c = 1.3; return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2); };
  const win = (t, a, b, fi = 0.4, fo = 0.4) => Math.min(out((t - a) / fi), 1 - ease((t - (b - fo)) / fo));
  const rnow = window.__realNow || Date.now;
  const setTimeoutReal = (fn, ms) => { const end = rnow() + ms; const spin = () => (rnow() >= end ? fn() : window.setTimeout(spin, 10)); spin(); };
  const wait = (ms) => new Promise((r) => setTimeoutReal(r, ms));
  const NOZOOM = !!window.__NOZOOM;
  const MINW = 720;
  let FRAC = 0;   // fractional scroll remainder, applied in the crop
  const BLUE = "#2F6FB3", RED = "#D94F3D", INK = "#26211C", PAPER = "#F4F3EE";

  // ------------------------------------------------------------------ overlay
  const css = document.createElement("style");
  css.textContent = `
    html, body { scrollbar-width: none; }
    ::-webkit-scrollbar { display: none; }
    *, *::before, *::after { caret-color: transparent !important; }
    #fx { position: fixed; left: 0; top: 0; width: ${VW}px; height: ${VH}px; pointer-events: none; z-index: 9000; transform-origin: 0 0;
      font-family: var(--font-sans); color: ${INK}; }
    .cue { position: absolute; display: flex; flex-direction: column; gap: 10px; }
    .cue.center { left: 0; right: 0; top: 50%; align-items: center; transform: translateY(-50%); text-align: center; }
    /* NOZOOM: every non-title caption sits in one subtitle strip, bottom centre, on a paper fade: never over content */
    .nz .cue.bl, .nz .cue.br, .nz .cue.tr, .nz .cue.tl { left: 0; right: 0; bottom: 30px; align-items: center; text-align: center; gap: 6px; }
    .nz .cue.bl .line, .nz .cue.br .line, .nz .cue.tr .line, .nz .cue.tl .line { background: none; box-shadow: none; padding: 0 .1em; }
    .nz .cue.bl .line.small, .nz .cue.br .line.small, .nz .cue.tr .line.small, .nz .cue.tl .line.small { font-size: .5em; }
    #band { position: absolute; left: 0; right: 0; bottom: 0; height: 200px; opacity: 0;
      background: linear-gradient(to top, rgba(244,243,238,.98) 0%, rgba(244,243,238,.96) 52%, rgba(244,243,238,0) 100%); }
    .line { background: #fff; border-radius: 16px; padding: .16em .46em .2em; font-weight: 600; letter-spacing: -.03em; line-height: 1.08;
      white-space: nowrap; box-shadow: 0 1px 2px rgba(38,33,28,.06), 0 22px 50px -22px rgba(38,33,28,.35); }
    .line.plain { background: none; box-shadow: none; padding: 0 .1em; }
    .line .w { display: inline-block; }
    .line .a { color: ${BLUE}; }
    .line .o { color: ${RED}; }
    .line.small { font-weight: 500; color: #5d564e; font-size: .42em; letter-spacing: -.01em; }
    .line.plain.small { font-size: .3em; }
    .line.code { font: 500 .36em var(--font-mono); background: ${INK}; color: #fff; letter-spacing: 0; padding: .6em 1.1em; }
    .line.big { font-size: 1.7em; letter-spacing: -.05em; }
    #cur { position: fixed; left: 0; top: 0; width: 30px; height: 30px; z-index: 9100; pointer-events: none; opacity: 0; transform-origin: 4px 3px; }
    #rip { position: fixed; z-index: 9099; width: 56px; height: 56px; margin: -28px 0 0 -28px; border-radius: 50%; border: 3px solid ${BLUE}; pointer-events: none; opacity: 0; }
    #cover { position: fixed; inset: 0; z-index: 9500; pointer-events: none; background: ${PAPER}; opacity: 0; }
    #cover .mk { position: absolute; left: 50%; top: 50%; transform: translate(-50%,-50%); }
    .tag.outline.mono[title="Measured renderer frame rate"] { display: none !important; }
    #veil { position: fixed; inset: 0; z-index: 8990; pointer-events: none; background: rgba(244,243,238,.9); backdrop-filter: blur(10px); opacity: 0; }`;
  document.head.appendChild(css);
  const mk = (tag, id, html = "", parent = document.body) => { const el = document.createElement(tag); if (id) el.id = id; el.innerHTML = html; parent.appendChild(el); return el; };
  const LOGO = (s) => `<svg width="${s}" height="${s}" viewBox="0 0 22 22"><path d="M5 16 L11 5 L17 15 Z" fill="none" stroke="${INK}" stroke-width="1.4" stroke-linejoin="round"/><circle cx="5" cy="16" r="3" fill="${PAPER}" stroke="${INK}" stroke-width="1.4"/><circle cx="11" cy="5" r="3" fill="${PAPER}" stroke="${INK}" stroke-width="1.4"/><circle cx="17" cy="15" r="3.4" fill="${RED}"/></svg>`;
  const veil = mk("div", "veil");
  const fx = mk("div", "fx");
  if (NOZOOM) fx.classList.add("nz");
  const cur = mk("div", "cur", `<svg width="30" height="30" viewBox="0 0 30 30"><path d="M4 3 L4 24 L9.6 18.8 L13.4 27 L17 25.4 L13.3 17.4 L21 17.2 Z" fill="${INK}" stroke="#fff" stroke-width="2" stroke-linejoin="round"/></svg>`);
  const rip = mk("div", "rip");
  const cover = mk("div", "cover", `<div class="mk">${LOGO(72)}</div>`);

  // ------------------------------------------------------------------ virtual time
  let skip = 0, T = 0;
  const vt = (t) => BASE + t * 1000 + skip;
  const anims = new WeakMap();
  function syncAnimations() {   // CSS transitions/animations follow the virtual clock too
    const now = window.__clock.now();
    for (const a of document.getAnimations()) {
      let s = anims.get(a);
      if (s === undefined) { const c = a.currentTime; s = now - (c > 0 && c < 5000 ? c : 0); anims.set(a, s); }
      const timing = a.effect && a.effect.getComputedTiming ? a.effect.getComputedTiming() : null;
      const end = timing ? timing.endTime : Infinity;
      const local = now - s;
      try { if (Number.isFinite(end) && local >= end) { if (a.playState !== "finished") a.finish(); } else { a.pause(); a.currentTime = local; } } catch {}
    }
  }
  async function tick(ms) {
    window.__clock.set(ms);
    await window.__clock.frame();
    await new Promise((r) => setTimeoutReal(r, 0));
    window.__clock.set(ms);
    syncAnimations();
  }
  async function settle(t, ready, minMs = 900) {   // hidden time (under a cover): let the page load and finish intros
    const start = skip;
    for (let i = 0; i < 600; i++) {
      skip += 33;
      await tick(vt(t));
      await wait(20);
      if (skip - start >= minMs && ready()) break;
    }
    await wait(120);
    await tick(vt(t));
  }
  async function until(ready, ms = 15000) {   // real-time wait, virtual clock frozen (network)
    const end = rnow() + ms;
    while (rnow() < end) { if (ready()) return true; await wait(30); await window.__clock.frame(); }
    console.warn("until: timed out");
    return false;
  }

  // ------------------------------------------------------------------ app control
  const nav = (path) => { history.pushState({}, "", path); window.dispatchEvent(new PopStateEvent("popstate")); };
  const byText = (sel, txt) => $$(sel).find((b) => b.textContent.trim().includes(txt));
  const btn = (txt) => byText("button", txt);
  const rect = (el, pad = 0) => { const r = el.getBoundingClientRect(); return { x: r.left - pad, y: r.top - pad, w: r.width + 2 * pad, h: r.height + 2 * pad }; };
  const centerOf = (el) => { const r = el.getBoundingClientRect(); return [r.left + r.width * 0.5, r.top + r.height * 0.55]; };
  const docY = (el) => el.getBoundingClientRect().top + scrollY;

  // ------------------------------------------------------------------ page camera (2D crop)
  const FULL = { x: 0, y: 0, w: VW };
  const SHOTS = [[0, FULL, 0, 0]];   // [t, rect | () => rect, blend seconds, slow zoom per second]
  let shotIdx = -1, from = FULL, to = FULL, cam = FULL;
  const fit = (r, margin = 1.12) => { const w = clamp(Math.max(r.w * margin, r.h * margin * VW / VH), MINW, VW); return { x: r.x + r.w / 2 - w / 2, y: r.y + r.h / 2 - (w * VH / VW) / 2, w }; };
  const clampRect = (r) => { const w = clamp(r.w, MINW, VW); return { x: clamp(r.x, 0, VW - w), y: clamp(r.y, 0, VH - w * VH / VW), w }; };
  function camera(t) {
    let i = 0;
    for (let k = 0; k < SHOTS.length; k++) if (SHOTS[k][0] <= t) i = k;
    if (i !== shotIdx) { shotIdx = i; from = { ...cam }; const s = SHOTS[i][1]; to = typeof s === "function" ? s() : s; if (!SHOTS[i][2]) from = { ...to }; }
    const [t0, , dur, drift] = SHOTS[i];
    const k = dur ? smooth((t - t0) / dur) : 1;
    // zoom about the fixed point (the spot that sits at the same place in both framings), so edges that
    // both framings share stay put and a push-in never swings sideways; pure pans fall back to a lerp
    const fa = clampRect(from), fb = clampRect(to);
    let w = Math.exp(Math.log(fa.w) + (Math.log(fb.w) - Math.log(fa.w)) * k);
    let x, y;
    if (Math.abs(fa.w - fb.w) > 0.5) {
      const u = (fb.x - fa.x) / (fa.w - fb.w), v = (fb.y - fa.y) / ((fa.w - fb.w) * VH / VW);
      x = fa.x + u * fa.w - u * w; y = fa.y + v * fa.w * VH / VW - v * w * VH / VW;
    } else { x = lerp(fa.x, fb.x, k); y = lerp(fa.y, fb.y, k); }
    // slow drift: zoom in gently about the frame centre
    const d = 1 + (drift || 0) * Math.max(0, t - t0 - (dur || 0));
    if (d > 1) { const cx = x + w / 2, cy = y + w * VH / VW / 2; w = Math.max(MINW, w / d); x = cx - w / 2; y = cy - w * VH / VW / 2; }
    x = clamp(x, 0, VW - w); y = clamp(y, 0, VH - w * VH / VW);
    cam = { x, y, w };
    fx.style.transform = `translate(${x}px, ${y + FRAC}px) scale(${w / VW})`;
  }
  // viewport coordinates of the crop, sub-pixel exact; the post pass (render.py) crops and resamples
  window.__camRect = () => ({ x: cam.x, y: cam.y + FRAC, w: cam.w });
  // NOZOOM (set by capture.mjs when NOZOOM=1, used for the README GIFs): no camera moves, every frame is the full
  // app view, and captions go to a bottom subtitle strip. The launch video keeps its push-ins (NOZOOM unset).
  const shot = NOZOOM ? () => {} : (t, r, dur = 1.2, drift = 0) => SHOTS.push([t, r, dur, drift]);

  // ------------------------------------------------------------------ scrolling (through Lenis)
  const SCROLLS = [];
  let scrollFrom = 0, scrollTo = 0, scrollIdx = -1;
  function scrolling(t) {
    let i = -1;
    for (let k = 0; k < SCROLLS.length; k++) if (SCROLLS[k][0] <= t) i = k;
    if (i < 0) return;
    const [t0, y, dur] = SCROLLS[i];
    if (i !== scrollIdx) { scrollIdx = i; scrollFrom = scrollY; scrollTo = clamp(typeof y === "function" ? y() : y, 0, document.documentElement.scrollHeight - VH); }
    const Yf = lerp(scrollFrom, scrollTo, dur ? smooth((t - t0) / dur) : 1);
    const Y = Math.floor(Yf);
    // Lenis is switched off for the recording (see __prepare): the director owns the scroll position outright,
    // whole pixels on the page, the fractional remainder in the crop, so every frame moves by exactly the curve
    window.scrollTo({ top: Y, behavior: "instant" });
    FRAC = Yf - Y;
  }
  const scroll = (t, y, dur = 1.0) => SCROLLS.push([t, y, dur]);

  // ------------------------------------------------------------------ cursor
  const PATH = [], CLICKS = [], curVis = [];
  const resolved = new Map();
  const pt = (i, t) => { const p = PATH[i]; if (!resolved.has(i) || t < p[0] + 0.05) { try { resolved.set(i, p[1]()); } catch { if (!resolved.has(i)) resolved.set(i, [800, 600]); } } return resolved.get(i); };
  function cursor(t) {
    const vis = curVis.some(([a, b]) => t >= a && t <= b);
    const fade = curVis.reduce((m, [a, b]) => Math.max(m, Math.min(clamp((t - a) / 0.25, 0, 1), clamp((b - t) / 0.25, 0, 1))), 0);
    cur.style.opacity = vis ? fade : 0;
    if (!vis || !PATH.length) { rip.style.opacity = 0; return; }
    let i = 0;
    while (i < PATH.length - 1 && PATH[i + 1][0] <= t) i++;
    let [x, y] = pt(i, t);
    if (i < PATH.length - 1) {
      const [t1] = PATH[i + 1], span = Math.min(0.7, t1 - PATH[i][0]);
      const k = smooth((t - (t1 - span)) / span);
      if (k > 0) { const [x2, y2] = pt(i + 1, t); x += (x2 - x) * k; y += (y2 - y) * k - Math.sin(k * Math.PI) * 22; }
    }
    const c = CLICKS.find((c) => t >= c && t < c + 0.6);
    const press = c != null ? 1 - 0.14 * Math.sin(clamp((t - c) / 0.18, 0, 1) * Math.PI) : 1;
    cur.style.transform = `translate(${x - 4}px, ${y - 3}px) scale(${press})`;
    if (c != null) { const k = (t - c) / 0.6; Object.assign(rip.style, { left: `${x}px`, top: `${y}px`, opacity: (1 - k) * 0.9, transform: `scale(${0.3 + out(k) * 1.1})` }); }
    else rip.style.opacity = 0;
  }
  const move = (t, where) => PATH.push([t, typeof where === "function" ? where : () => where]);
  const showCursor = (a, b) => curVis.push([a, b]);

  // ------------------------------------------------------------------ kinetic type
  const cues = [];
  function cue(t0, t1, lines, o = {}) {
    const el = document.createElement("div");
    el.className = `cue ${o.pos || "center"}`;
    el.style.fontSize = `${o.pos && NOZOOM ? 40 : (o.size || 52)}px`;
    fx.appendChild(el);
    cues.push({ t0, t1, lines, o, el, built: false });
  }
  const fmtWords = (txt) => txt.split(" ").map((w) => `<span class="${w.includes("*") ? "w a" : w.includes("^") ? "w o" : "w"}">${w.replace(/[*^]/g, "")}</span>`).join(" ");
  function drawCues(t) {
    // subtitle band: fades in 0.3 s before a strip caption and out with it
    let bandK = 0;
    for (const c of cues) if (c.o.pos) bandK = Math.max(bandK, Math.min(clamp((t - c.t0 + 0.3) / 0.4, 0, 1), clamp((c.t1 - t) / 0.4, 0, 1)));
    if (!NOZOOM) bandK = 0;
    let band = document.getElementById("band");
    if (!band) { band = document.createElement("div"); band.id = "band"; fx.prepend(band); }
    band.style.opacity = bandK;
    for (const c of cues) {
      if (t < c.t0 || t > c.t1) { c.el.style.display = "none"; continue; }
      if (!c.built) {
        const lines = typeof c.lines === "function" ? c.lines() : c.lines;
        c.el.innerHTML = lines.map((ln) => {
          const plain = c.o.plain ? " plain" : "";
          const cls = ln.startsWith("`") ? "line code" : ln.startsWith("~") ? `line small${plain}` : ln.startsWith("#") ? `line big${plain}` : `line${plain}`;
          return `<div class="${cls}">${ln.startsWith("`") ? ln.slice(1) : fmtWords(ln.replace(/^[~#]/, ""))}</div>`;
        }).join("");
        c.built = true;
      }
      c.el.style.display = "flex";
      const exit = ease((t - (c.t1 - 0.35)) / 0.35);
      c.el.style.opacity = 1 - exit;
      c.el.style.translate = `0 ${-16 * exit}px`;
      c.el.querySelectorAll(".line").forEach((ln, li) => {
        const lt = t - c.t0 - (c.o.stagger ?? 0.16) * li;
        const k = out(lt / 0.5);
        ln.style.clipPath = `inset(-30% ${(1 - k) * 100}% -30% 0 round 16px)`;
        ln.style.opacity = lt > 0 ? 1 : 0;
        ln.style.transform = `translateY(${(1 - k) * 16}px)`;
        ln.querySelectorAll(".w").forEach((w, wi) => {
          const wt = lt - 0.08 - wi * 0.045;
          w.style.opacity = clamp(wt / 0.22, 0, 1);
          w.style.transform = `translateY(${(1 - back(wt / 0.45)) * 0.45}em)`;
        });
      });
    }
  }

  // ------------------------------------------------------------------ transitions and actions
  const CUTS = [];
  function drawCover(t) {
    let o = 0;
    for (const [c] of CUTS) { const d = t - c; if (d > -0.3 && d < 0.45) o = Math.max(o, d < 0 ? out((d + 0.3) / 0.3) : 1 - smooth(d / 0.45)); }
    o = Math.max(o, clamp((t - (DURATION - 0.6)) / 0.6, 0, 1));   // final fade to paper
    cover.style.opacity = o;
    cover.querySelector(".mk").style.transform = `translate(-50%,-50%) scale(${0.86 + 0.14 * o})`;
    cover.querySelector(".mk").style.opacity = t > DURATION - 1 ? 0 : 1;
  }
  const VEILS = [];
  const drawVeil = (t) => { let o = 0; for (const [a, b] of VEILS) o = Math.max(o, a <= 0 && t < b - 0.4 ? 1 : win(t, a, b, 0.5, 0.5)); veil.style.opacity = clamp(o, 0, 1); };
  const ACTIONS = [];
  const at = (t, fn) => ACTIONS.push([t, fn]);
  const click = (t, el) => { CLICKS.push(t); at(t + 0.06, async () => { const e = typeof el === "function" ? el() : el; if (e) e.click(); else console.warn("click target missing at", t); }); };
  const replay = () => { const g = window.__gsap; if (!g) return; g.globalTimeline.getChildren(true, true, false).forEach((tw) => { const st = tw.scrollTrigger; if (st && st.vars && st.vars.scrub) return; if (tw.progress() > 0) tw.restart(true); }); };
  const cut = (t, fn) => { CUTS.push([t, fn]); SCROLLS.push([t, 0, 0]); at(t, async () => { scrollIdx = -1; FRAC = 0; window.scrollTo({ top: 0, behavior: "instant" }); await fn(); }); };

  // ------------------------------------------------------------------ data (all from the live API)
  const D = {};
  const fr = (s) => (s || "0/0").split("/").map(Number);
  const lofoSum = (L) => { let a = 0, b = 0, c = 0, d = 0; for (const f of Object.values(L.folds)) { if (f.status !== "ok") continue; const [x, y] = fr(f.detected), [u, v] = fr(f.false_positive_hosts); a += x; b += y; c += u; d += v; } return { tp: a, pos: b, fp: c, neg: d }; };
  const fmtN = (n) => n.toLocaleString("en-US");
  const dur = (s) => (s < 90 ? `${Math.round(s)} s` : `${(s / 60).toFixed(1)} min`);

  // ================================================================== SCRIPT
  // 0–4 hook
  VEILS.push([0, 4.3]);
  cue(0.35, 3.95, ["Malware can hide *what it says.", "It can't hide ^how it talks."], { size: 74, plain: true, stagger: 0.9 });

  // 4–14 the rhythm
  scroll(5.2, () => docY($(".figure")) - 74, 1.1);
  showCursor(6.2, 8.3);
  move(6.2, [1000, 620]);
  move(7.2, () => centerOf(btn("Replay the hour")));
  click(7.35, () => btn("Replay the hour"));
  move(8.3, () => centerOf(btn("Replay the hour")));
  const bottomAligned = (r, w) => ({ x: r.x + r.w / 2 - w / 2, y: r.y + r.h + 14 - w * VH / VW, w });
  shot(7.9, () => { const r = rect($(".fig-card")); return bottomAligned(r, Math.min(VW, r.w + 60)); }, 1.3, 0.003);
  cue(8.6, 10.9, ["~every red dot: the bot phoning its controller · blue: everything else it sent"], { pos: "tr", size: 60 });
  shot(10.6, () => { const r = rect($(".fig-card")); const w = r.w * 0.62; return { x: r.x - 8, y: r.y + r.h + 10 - w * VH / VW, w }; }, 1.3, 0.005);
  cue(11.0, 13.75, () => [`Red alert ^${dur(D.story.first_malicious - D.story.onset)} after infection`, "~the normal computer next to it stays calm"], { pos: "bl", size: 46 });

  // 14–24 how it works
  cut(14, async () => { nav("/method"); await settle(14, () => $$(".pipe-step").length === 5 && !!$("table.lofo td"), 900); replay(); });
  shot(14, FULL, 0);
  cue(14.6, 17.5, () => [`*${fmtN(D.events)} connections, in time order`, "~become one temporal graph · every computer scored every 2 minutes"], { pos: "br", size: 46 });
  scroll(17.2, () => docY($(".arch")) - 250, 1.0);
  cue(18.2, 20.75, () => ["A *Temporal Graph Network", `~memory for every computer · ${fmtN(D.params)} parameters · ${fmtN(D.eps)} events/s`], { pos: "br", size: 46 });
  scroll(20.5, () => docY($("table.lofo")) - 330, 1.0);
  shot(20.9, () => { const r = rect($("table.lofo").closest(".tile")); const w = Math.min(VW, r.w * 1.1); return { x: r.x + r.w / 2 - w / 2, y: r.y - 40, w }; }, 1.1, 0.003);
  cue(21.4, 23.75, ["Tested on malware families it has ^never seen", "~six rounds · each family held out of training and tuning"], { pos: "bl", size: 44 });

  // 24–40 live demo
  cut(24, async () => { nav("/demo"); await settle(24, () => !!btn("Run detection") && $$(".steps label.chip").length === 5 && !$(".steps label.chip.disabled"), 900); replay(); });
  shot(24, FULL, 0);
  cue(24.5, 27.4, ["Pick a slice of real traffic.", "~five models judge every computer in it · the labels stay hidden"], { pos: "br", size: 46 });
  showCursor(24.9, 29.6);
  move(24.9, [820, 760]);
  const chip = (txt) => () => byText(".steps label.chip", txt);
  move(25.5, () => centerOf(chip("Snapshot")())); click(25.6, chip("Snapshot"));
  move(26.2, () => centerOf(chip("Static")())); click(26.3, chip("Static"));
  move(26.9, () => centerOf(chip("Non-temporal")())); click(27.0, chip("Non-temporal"));
  move(27.8, () => centerOf(btn("Pick a random case"))); click(27.9, () => btn("Pick a random case"));
  move(28.8, () => centerOf(btn("Run detection"))); click(28.9, () => btn("Run detection"));
  move(29.6, () => centerOf(btn("Run detection")));
  shot(25.0, () => fit(rect($(".steps")), 1.04), 1.2);
  shot(31.1, FULL, 0.9);
  at(31.5, () => until(() => byText("h2", "Result ·") && $$(".section table.t tbody tr").length > 0));
  scroll(31.6, () => docY(byText("h2", "Result ·")) - 92, 1.1);
  cue(32.6, 35.2, () => [`${fmtN(D.demo.events_in_window)} connections · ${D.demo.results.tgn.hosts.length} computers judged`, "~now reveal who was really infected"], { pos: "br", size: 44 });
  showCursor(34.6, 36.4);
  move(34.6, [900, 700]);
  move(35.5, () => centerOf(btn("Reveal ground truth"))); click(35.6, () => btn("Reveal ground truth"));
  move(36.4, () => centerOf(byText("h2", "Result ·")));
  scroll(36.5, () => docY(byText(".panel", "Model comparison on this case")) - 260, 1.0);
  shot(36.9, () => fit(rect(byText(".panel", "Model comparison on this case")), 1.06), 1.0);
  cue(37.4, 39.75, () => { const r = D.demo.results; const n = r.tgn.caught + r.tgn.missed; return [`TGN caught *${r.tgn.caught}/${n} · flow-only MLP ^${r.mlp_flow.caught}/${n}`, "~same case, same rule, real recorded results"]; }, { pos: "tl", size: 44 });

  // 40–50 explore and investigate
  cut(40, async () => { nav("/explore"); await settle(40, () => $$("table.t tbody tr.click").length > 0 && !!$(".explorer canvas"), 1400); replay(); });
  shot(40, FULL, 0);
  shot(40.6, () => fit(rect(byText(".panel", "Communication graph")), 1.0), 1.6, 0.012);
  cue(41.0, 43.5, ["Explore any recording as a *live graph", "~every dot is a computer · every line a conversation"], { pos: "bl", size: 44 });
  shot(43.5, FULL, 0.9);
  showCursor(43.6, 45.9);
  move(43.6, [700, 700]);
  move(44.2, () => centerOf($("table.t tbody tr.click"))); click(44.3, () => $("table.t tbody tr.click"));
  at(44.5, () => until(() => !!btn("Open investigation"), 8000));
  move(45.2, () => centerOf(btn("Open investigation"))); click(45.3, () => btn("Open investigation"));
  move(45.9, () => centerOf(btn("Open investigation")));
  at(45.5, () => until(() => !!byText(".drawer h3", "Incident timeline"), 15000));
  // frame the drawer's final (settled) position flush right, from its own width, not a mid-slide rect
  // gentle push anchored to the right edge: the whole drawer stays in frame, the caption sits on the dimmed page
  shot(45.9, { x: VW - 1380, y: 0, w: 1380 }, 1.4, 0.004);
  cue(46.4, 49.75, ["Every alert comes with *its story", "~when it started · where it kept going back · who else it touched"], { pos: "bl", size: 46 });

  // 50–60 results
  cut(50, async () => { nav("/results"); await settle(50, () => !!$(".headline") && $$(".bar-row").length >= 20, 900); replay(); });
  shot(50, FULL, 0);
  shot(50.7, () => fit(rect($(".headline")), 1.06), 1.4, 0.004);
  shot(53.3, FULL, 1.0);
  scroll(53.3, () => docY($(".bento")) - 80, 1.1);
  cue(54.6, 59.7, () => ["We show the baselines too.", `~Random Forest ${D.rf.tp}/${D.rf.pos} · snapshot GraphSAGE+LSTM ${D.lstm.tp}/${D.lstm.pos} · flow-only MLP ${D.mlp.tp}/${D.mlp.pos}`], { pos: "br", size: 46 });

  // 60–66 outro
  cut(60, async () => { nav("/"); await settle(60, () => !!$(".rhythm"), 700); });
  shot(60, FULL, 0);
  VEILS.push([60.15, 67]);
  cue(60.5, 66.2, ["#C2-TRACE", "~behaviour-based detection of malware command-and-control traffic", "`.\\run.ps1", "~temporal graph networks · PyTorch · FastAPI · React · Sigma.js"], { size: 64, plain: true, stagger: 0.22 });

  ACTIONS.sort((a, b) => a[0] - b[0]);
  SCROLLS.sort((a, b) => a[0] - b[0]);
  SHOTS.sort((a, b) => a[0] - b[0]);
  let next = 0;

  window.__prepare = async () => {
    // no smooth-scroll library while recording: its own loop fights the scripted scroll by a pixel now and then
    if (window.__lenis) { window.__lenis.destroy(); window.__lenis = null; }
    document.documentElement.style.scrollBehavior = "auto";
    const j = (p, b) => fetch("/api" + p, b ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(b) } : undefined).then((r) => r.json());
    const [story, ds, res, lofo, cases] = await Promise.all([j("/story"), j("/dataset/summary"), j("/results"), j("/results/lofo"), j("/demo/cases")]);
    D.story = story;
    D.events = Object.values(ds.preprocess).reduce((a, s) => a + (s.retained_events || 0), 0);
    D.params = res.tgn_model.parameters; D.eps = Math.round(res.tgn_model.test_events_per_second);
    D.tgn = lofoSum(lofo.tgn); D.rf = lofoSum(lofo.rf); D.lstm = lofoSum(lofo.sage_lstm); D.mlp = lofoSum(lofo.mlp_flow);
    const CASE = cases.cases.find((c) => c.id === "S10-w03");
    D.demo = await j("/demo/run", { scenario: CASE.scenario, start: CASE.start, duration_s: Math.min(3600, CASE.duration_s), models: ["tgn", "rf", "sage_lstm", "sage_static", "mlp_flow"], mode: "replay" });
    // "Pick a random case" receives this real case so the take is repeatable
    const realFetch = window.fetch.bind(window);
    window.fetch = (u, o) => (String(u).includes("/demo/random") ? Promise.resolve(new Response(JSON.stringify(CASE), { headers: { "Content-Type": "application/json" } })) : realFetch(u, o));
    localStorage.setItem("c2trace.scenario", "S11"); localStorage.removeItem("c2trace.lastDemo"); sessionStorage.removeItem("c2trace.tally");
    for (const p of ["/method", "/demo", "/explore", "/results", "/"]) { nav(p); await settle(0, () => true, 900); }
    await settle(0, () => !!$(".rhythm") && !!$(".figure"), 1500);
    await document.fonts.ready;
    await settle(0, () => true, 400);
  };

  window.__frame = async (t) => {
    T = t;
    while (next < ACTIONS.length && ACTIONS[next][0] <= t + 1e-6) { await ACTIONS[next][1](); next++; }
    scrolling(t); camera(t);
    await tick(vt(t));
    drawCues(t); cursor(t); drawVeil(t); drawCover(t);
    await window.__clock.frame(); await window.__clock.frame();
  };
})();
