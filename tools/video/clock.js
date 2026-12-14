// Installed before the app's own scripts. Replaces the page clock with a virtual one so
// three.js, motion, d3 and the app's own timers advance exactly one video frame per capture.
(() => {
  let VT = 0;
  const q = [];
  const timers = new Map();
  let tid = 1e6;
  const realST = window.setTimeout.bind(window), realCT = window.clearTimeout.bind(window);
  const nativeRAF = window.requestAnimationFrame.bind(window);
  performance.now = () => VT;
  // GSAP's ticker reads Date.now, so it follows the virtual clock too
  const realNow = Date.now.bind(Date);
  window.__realNow = realNow;
  const epoch = realNow();
  Date.now = () => epoch + VT;
  window.requestAnimationFrame = (cb) => { q.push(cb); return q.length; };
  window.cancelAnimationFrame = () => {};
  // short timeouts stay real (React, loaders); long ones follow the virtual clock
  window.setTimeout = (fn, ms = 0, ...a) => {
    if (ms <= 20) return realST(fn, ms, ...a);
    const id = ++tid; timers.set(id, { due: VT + ms, fn: () => fn(...a) }); return id;
  };
  window.clearTimeout = (id) => { timers.has(id) ? timers.delete(id) : realCT(id); };
  window.setInterval = (fn, ms = 0) => {
    const id = ++tid; const tick = () => { timers.set(id, { due: VT + Math.max(ms, 16), fn: () => { tick(); fn(); } }); }; tick(); return id;
  };
  window.clearInterval = (id) => timers.delete(id);
  // Math.random can be pinned once by the director (the demo picks a flight at random)
  const rnd = Math.random;
  Math.random = () => { if (window.__nextRandom != null) { const v = window.__nextRandom; window.__nextRandom = null; return v; } return rnd(); };
  window.__clock = {
    now: () => VT,
    // a real rendering opportunity: ResizeObserver, animation events and paint happen here
    frame: () => new Promise((r) => { let done = false; nativeRAF(() => { if (!done) { done = true; r(); } }); realST(() => { if (!done) { done = true; r(); } }, 120); }),
    set(ms) {
      VT = Math.max(VT, ms);
      for (const [id, t] of [...timers]) if (t.due <= VT) { timers.delete(id); try { t.fn(); } catch (e) { console.error(e); } }
      const cbs = q.splice(0);
      for (const cb of cbs) { try { cb(VT); } catch (e) { console.error(e); } }
    },
  };
})();
