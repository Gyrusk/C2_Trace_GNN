import Graph from 'graphology'
import { Maximize, Minus, Pause, Play, Plus } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import Sigma from 'sigma'
import type { GEdge, GNode } from '../api/client'
import type { LayoutReq, LayoutResp } from './fa2.worker'

/* WebGL network renderer (Sigma.js + graphology).
   - Layout: ForceAtlas2 runs in a Web Worker once per scenario node-set and is cached (positions survive re-renders),
     so laying out a new recording never blocks the page.
   - Colours: neutral by default; tiers come from stored model predictions; ground truth only when the overlay is on.
   - Particles: a bounded number of dots replay recorded flow times along edges, drawn on a 2D canvas layer in one
     batched path per frame (no React re-render per frame). The layer is left alone on frames with nothing to draw,
     and paused when hidden / reduced motion. Motion is time-based, so it looks the same at 60, 144 or 240 Hz. */

type Pos = Record<string, { x: number; y: number }>
const css = (v: string) => getComputedStyle(document.documentElement).getPropertyValue(v).trim()
const layoutCache = new Map<string, Pos>()

let worker: Worker | null | undefined
const waiting = new Map<string, ((p: Pos) => void)[]>()
function layout(req: LayoutReq): Promise<Pos> {
  const hit = layoutCache.get(req.key)
  if (hit) return Promise.resolve(hit)
  if (worker === undefined) {
    try {
      worker = new Worker(new URL('./fa2.worker.ts', import.meta.url), { type: 'module' })
      worker.onmessage = (ev: MessageEvent<LayoutResp>) => {
        layoutCache.set(ev.data.key, ev.data.pos)
        for (const f of waiting.get(ev.data.key) ?? []) f(ev.data.pos)
        waiting.delete(ev.data.key)
      }
    } catch { worker = null }
  }
  if (!worker) {   // no worker support: lay out on the main thread (same algorithm and settings)
    return import('graphology-layout-forceatlas2').then(({ default: fa2 }) => {
      const g = new Graph({ type: 'directed', multi: false })
      req.nodes.forEach((n, i) => { const a = (2 * Math.PI * i) / req.nodes.length; g.addNode(n, { x: Math.cos(a), y: Math.sin(a) }) })
      for (const [s, t] of req.edges) if (g.hasNode(s) && g.hasNode(t) && !g.hasEdge(s, t)) g.addEdge(s, t)
      if (g.order > 0) fa2.assign(g, { iterations: 250, settings: { ...fa2.inferSettings(g), gravity: 1.2, scalingRatio: 6, barnesHutOptimize: g.order > 200 } })
      const pos: Pos = {}; g.forEachNode((n, a) => { pos[n] = { x: a.x, y: a.y } }); layoutCache.set(req.key, pos); return pos
    })
  }
  return new Promise(res => {
    const list = waiting.get(req.key)
    if (list) { list.push(res); return }
    waiting.set(req.key, [res]); worker!.postMessage(req)
  })
}

export interface GraphProps {
  nodes: GNode[]; edges: GEdge[]; layoutKey: string; showTruth: boolean; selected: string | null
  onSelect: (id: string | null) => void; onEdge?: (e: GEdge | null) => void; animate?: boolean; tFrom?: number; tTo?: number
}

export default function NetworkGraph({ nodes, edges, layoutKey, showTruth, selected, onSelect, onEdge, animate = true, tFrom, tTo }: GraphProps) {
  const box = useRef<HTMLDivElement>(null)
  const overlay = useRef<HTMLCanvasElement>(null)
  const fpsEl = useRef<HTMLSpanElement>(null)
  const sigmaRef = useRef<Sigma | null>(null)
  const [paused, setPaused] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  const pausedRef = useRef(paused); pausedRef.current = paused
  const sel = useRef(selected); sel.current = selected
  const truth = useRef(showTruth); truth.current = showTruth

  const key = layoutKey + ':' + nodes.length
  const [pos, setPos] = useState<{ key: string; pos: Pos } | null>(() => { const p = layoutCache.get(key); return p ? { key, pos: p } : null })
  useEffect(() => {
    let live = true
    const ids = nodes.map(n => n.id)
    layout({ key, nodes: ids, edges: edges.map(e => [e.source, e.target]) }).then(p => { if (live) setPos({ key, pos: p }) })
    return () => { live = false }
  }, [key, nodes, edges])
  const ready = pos?.key === key ? pos.pos : null

  const graph = useMemo(() => {
    if (!ready) return null
    const g = new Graph({ type: 'directed', multi: false })
    let maxF = 1; for (const n of nodes) if (n.flows > maxF) maxF = n.flows
    for (const n of nodes) { const p = ready[n.id] ?? { x: 0, y: 0 }; g.addNode(n.id, { ...n, label: n.id.split('-')[1], size: 3 + 9 * Math.sqrt(n.flows / maxF), x: p.x, y: p.y }) }
    let maxE = 1; for (const e of edges) if (e.flows > maxE) maxE = e.flows
    for (const e of edges) if (g.hasNode(e.source) && g.hasNode(e.target) && !g.hasEdge(e.source, e.target))
      g.addEdge(e.source, e.target, { size: 0.5 + 2.5 * Math.sqrt(e.flows / maxE), raw: e })
    return g
  }, [nodes, edges, ready])

  useEffect(() => {
    if (!box.current || !graph) return
    const colors = { normal: css('--normal'), edge: css('--graph-edge'), danger: css('--danger'), warning: css('--warning'), accent: css('--accent'), text: css('--text') }
    const s = new Sigma(graph, box.current, {
      renderLabels: true, labelSize: 11, labelColor: { color: colors.text }, labelRenderedSizeThreshold: 9,
      defaultEdgeType: 'arrow', zIndex: true, labelFont: 'IBM Plex Mono',
      hideEdgesOnMove: graph.size > 4000,   // very dense recordings: keep panning/zooming at full frame rate
      nodeReducer: (n, a) => {
        const r: Record<string, unknown> = { ...a, color: a.internal ? colors.normal : '#C9D6E8', zIndex: 0 }
        if (a.tier === 'malicious') { r.color = colors.danger; r.zIndex = 2 }
        else if (a.tier === 'suspicious') { r.color = colors.warning; r.zIndex = 1 }
        else if (a.scored) r.color = colors.accent
        if (truth.current && a.ground_truth === 'infected') { r.borderColor = colors.text; r.label = `${a.label} ●`; r.forceLabel = true }
        if (a.scored) r.forceLabel = true
        if (sel.current) {
          if (n === sel.current) { r.highlighted = true; r.zIndex = 3 }
          else if (!graph.areNeighbors(n, sel.current)) { r.color = '#EEF2F8'; r.label = '' }
        }
        return r
      },
      edgeReducer: (e, a) => {
        const r: Record<string, unknown> = { ...a, color: colors.edge }
        if (sel.current && !graph.extremities(e).includes(sel.current)) r.hidden = true
        else if (sel.current) r.color = colors.accent
        return r
      },
    })
    sigmaRef.current = s
    s.on('clickNode', ({ node }) => { onSelect(node); onEdge?.(null) })
    s.on('clickEdge', ({ edge }) => onEdge?.(graph.getEdgeAttribute(edge, 'raw')))
    s.on('clickStage', () => { onSelect(null); onEdge?.(null) })

    // particle layer: sized by a ResizeObserver (no layout reads inside the frame loop)
    const cv = overlay.current!; const ctx = cv.getContext('2d')!
    let w = 0, h = 0, dpr = 1
    const ro = new ResizeObserver(() => {
      dpr = window.devicePixelRatio || 1; w = box.current?.clientWidth ?? 0; h = box.current?.clientHeight ?? 0
      cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); cv.style.width = w + 'px'; cv.style.height = h + 'px'
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); drawn = true   // a resized canvas is cleared; repaint on the next frame
    })
    ro.observe(box.current)

    const span = (tTo ?? 1) - (tFrom ?? 0)
    const times: { a: string; b: string; t: number }[] = []
    if (animate && span > 0) graph.forEachEdge((_e, attr, a, b) => { for (const t of (attr.raw as GEdge).recent) times.push({ a, b, t }) })
    times.sort((p, q) => p.t - q.t)
    const parts: { a: string; b: string; t0: number }[] = []
    const xy = (n: string) => s.graphToViewport(graph.getNodeAttributes(n) as { x: number; y: number })
    let raf = 0, last = performance.now(), frames = 0, fpsT = last, ti = 0, simT = 0, drawn = false
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop)
      frames++
      if (now - fpsT > 1000) { if (fpsEl.current) fpsEl.current.textContent = `${Math.round(frames * 1000 / (now - fpsT))} fps`; frames = 0; fpsT = now }
      const dt = Math.min(now - last, 100); last = now   // clamp: no burst of dots after a stall or a hidden tab
      if (pausedRef.current || document.hidden || !times.length) { if (drawn) { ctx.clearRect(0, 0, w, h); drawn = false } parts.length = 0; return }
      simT += dt / 12000 // the recorded window replays in ~12 s
      if (simT > 1) { simT = 0; ti = 0 }
      const tNow = (tFrom ?? 0) + simT * span
      while (ti < times.length && times[ti].t <= tNow) { if (parts.length < 120) parts.push({ a: times[ti].a, b: times[ti].b, t0: now }); ti++ }
      if (!parts.length && !drawn) return   // nothing on screen and nothing new: leave the canvas alone
      ctx.clearRect(0, 0, w, h)
      ctx.beginPath()
      let n = 0
      for (let i = parts.length - 1; i >= 0; i--) {
        const p = parts[i]; const k = (now - p.t0) / 900
        if (k >= 1 || !graph.hasNode(p.a) || !graph.hasNode(p.b)) { parts[i] = parts[parts.length - 1]; parts.pop(); continue }
        if (sel.current && p.a !== sel.current && p.b !== sel.current) continue
        const pa = xy(p.a), pb = xy(p.b)
        const cx = pa.x + (pb.x - pa.x) * k, cy = pa.y + (pb.y - pa.y) * k
        if (cx < -4 || cy < -4 || cx > w + 4 || cy > h + 4) continue
        ctx.moveTo(cx + 2.2, cy); ctx.arc(cx, cy, 2.2, 0, 6.2832); n++
      }
      if (n) { ctx.fillStyle = colors.accent; ctx.globalAlpha = 0.85; ctx.fill(); ctx.globalAlpha = 1 }
      drawn = n > 0
    }
    raf = requestAnimationFrame(loop)
    return () => { cancelAnimationFrame(raf); ro.disconnect(); s.kill(); sigmaRef.current = null }
  }, [graph]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { sigmaRef.current?.refresh() }, [selected, showTruth])

  const cam = (f: (c: ReturnType<Sigma['getCamera']>) => void) => { const s = sigmaRef.current; if (s) f(s.getCamera()) }
  return (
    <div style={{ position: 'absolute', inset: 0 }}>
      <div ref={box} className="graph-canvas" data-lenis-prevent role="img" aria-label="Communication graph. Use the host list for keyboard access." />
      <canvas ref={overlay} style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }} />
      {!graph && <div className="graph-loading muted small" role="status">Laying out the graph…</div>}
      <div className="graph-tools">
        <button className="btn sm" onClick={() => cam(c => c.animatedZoom({ duration: 200 }))} aria-label="Zoom in"><Plus size={14} /></button>
        <button className="btn sm" onClick={() => cam(c => c.animatedUnzoom({ duration: 200 }))} aria-label="Zoom out"><Minus size={14} /></button>
        <button className="btn sm" onClick={() => { cam(c => c.animatedReset({ duration: 200 })); onSelect(null) }} aria-label="Reset view"><Maximize size={14} /> Reset</button>
        <button className="btn sm" onClick={() => setPaused(p => !p)} aria-label={paused ? 'Play traffic' : 'Pause traffic'}>{paused ? <Play size={14} /> : <Pause size={14} />}{paused ? 'Play' : 'Pause'}</button>
        {!paused && <span ref={fpsEl} className="tag outline mono" title="Measured renderer frame rate">… fps</span>}
      </div>
    </div>
  )
}
