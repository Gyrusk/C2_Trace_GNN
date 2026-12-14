import Graph from 'graphology'
import forceAtlas2 from 'graphology-layout-forceatlas2'
import { Maximize, Minus, Pause, Play, Plus } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import Sigma from 'sigma'
import type { GEdge, GNode } from '../api/client'

/* WebGL network renderer (Sigma.js + graphology).
   - Layout: ForceAtlas2 run once per scenario node-set and cached (positions survive re-renders).
   - Colours: neutral by default; tiers come from stored model predictions; ground truth only when the overlay is on.
   - Particles: a bounded number of dots replay recorded flow times along edges, drawn on a 2D canvas
     layer in the renderer's own frame loop (no React re-render per frame). Paused when hidden / reduced motion. */

const css = (v: string) => getComputedStyle(document.documentElement).getPropertyValue(v).trim()
const layoutCache = new Map<string, Record<string, { x: number; y: number }>>()

export interface GraphProps {
  nodes: GNode[]; edges: GEdge[]; layoutKey: string; showTruth: boolean; selected: string | null
  onSelect: (id: string | null) => void; onEdge?: (e: GEdge | null) => void; animate?: boolean; tFrom?: number; tTo?: number
}

export default function NetworkGraph({ nodes, edges, layoutKey, showTruth, selected, onSelect, onEdge, animate = true, tFrom, tTo }: GraphProps) {
  const box = useRef<HTMLDivElement>(null)
  const overlay = useRef<HTMLCanvasElement>(null)
  const sigmaRef = useRef<Sigma | null>(null)
  const [paused, setPaused] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  const [fps, setFps] = useState<number | null>(null)
  const pausedRef = useRef(paused); pausedRef.current = paused
  const sel = useRef(selected); sel.current = selected
  const truth = useRef(showTruth); truth.current = showTruth

  const graph = useMemo(() => {
    const g = new Graph({ type: 'directed', multi: false })
    const maxF = Math.max(1, ...nodes.map(n => n.flows))
    for (const n of nodes) g.addNode(n.id, { ...n, label: n.id.split('-')[1], size: 3 + 9 * Math.sqrt(n.flows / maxF), x: Math.random(), y: Math.random() })
    const maxE = Math.max(1, ...edges.map(e => e.flows))
    for (const e of edges) if (g.hasNode(e.source) && g.hasNode(e.target) && !g.hasEdge(e.source, e.target))
      g.addEdge(e.source, e.target, { size: 0.5 + 2.5 * Math.sqrt(e.flows / maxE), raw: e })
    const key = layoutKey + ':' + nodes.length
    const cached = layoutCache.get(key)
    if (cached) { g.forEachNode(n => { const p = cached[n]; if (p) g.mergeNodeAttributes(n, p) }) }
    else if (g.order > 0) {
      // deterministic seed positions on a circle, then FA2
      let i = 0; g.forEachNode(n => { const a = (2 * Math.PI * i++) / g.order; g.mergeNodeAttributes(n, { x: Math.cos(a), y: Math.sin(a) }) })
      forceAtlas2.assign(g, { iterations: 250, settings: { ...forceAtlas2.inferSettings(g), gravity: 1.2, scalingRatio: 6, barnesHutOptimize: g.order > 200 } })
      const pos: Record<string, { x: number; y: number }> = {}
      g.forEachNode((n, a) => { pos[n] = { x: a.x, y: a.y } }); layoutCache.set(key, pos)
    }
    return g
  }, [nodes, edges, layoutKey])

  useEffect(() => {
    if (!box.current) return
    const colors = { normal: css('--normal'), edge: css('--graph-edge'), danger: css('--danger'), warning: css('--warning'), accent: css('--accent'), text: css('--text') }
    const s = new Sigma(graph, box.current, {
      renderLabels: true, labelSize: 11, labelColor: { color: colors.text }, labelRenderedSizeThreshold: 9,
      defaultEdgeType: 'arrow', zIndex: true, labelFont: 'IBM Plex Mono',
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

    // particle layer driven by the renderer's frame loop
    const cv = overlay.current!; const ctx = cv.getContext('2d')!
    const parts: { e: string; t0: number }[] = []
    const edgeIds = graph.edges()
    const span = (tTo ?? 1) - (tFrom ?? 0)
    const times: { e: string; t: number }[] = []
    if (animate && span > 0) for (const e of edgeIds) for (const t of (graph.getEdgeAttribute(e, 'raw') as GEdge).recent) times.push({ e, t })
    times.sort((a, b) => a.t - b.t)
    let raf = 0, last = performance.now(), frames = 0, fpsT = last, ti = 0, simT = 0
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop)
      frames++; if (now - fpsT > 2000) { setFps(Math.round(frames * 1000 / (now - fpsT))); frames = 0; fpsT = now }
      const dt = now - last; last = now
      const w = box.current?.clientWidth ?? 0, h = box.current?.clientHeight ?? 0
      if (cv.width !== w * devicePixelRatio) { cv.width = w * devicePixelRatio; cv.height = h * devicePixelRatio; cv.style.width = w + 'px'; cv.style.height = h + 'px' }
      ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0); ctx.clearRect(0, 0, w, h)
      if (pausedRef.current || document.hidden || !times.length) return
      simT += dt / 12000 // the recorded window replays in ~12 s
      if (simT > 1) { simT = 0; ti = 0 }
      const tNow = (tFrom ?? 0) + simT * span
      while (ti < times.length && times[ti].t <= tNow) { if (parts.length < 120) parts.push({ e: times[ti].e, t0: now }); ti++ }
      ctx.fillStyle = colors.accent
      for (let i = parts.length - 1; i >= 0; i--) {
        const p = parts[i]; const k = (now - p.t0) / 900
        if (k >= 1 || !graph.hasEdge(p.e)) { parts.splice(i, 1); continue }
        const [a, b] = graph.extremities(p.e)
        if (sel.current && a !== sel.current && b !== sel.current) continue
        const pa = s.graphToViewport(graph.getNodeAttributes(a) as { x: number; y: number })
        const pb = s.graphToViewport(graph.getNodeAttributes(b) as { x: number; y: number })
        ctx.globalAlpha = 0.85; ctx.beginPath(); ctx.arc(pa.x + (pb.x - pa.x) * k, pa.y + (pb.y - pa.y) * k, 2.2, 0, 7); ctx.fill()
      }
      ctx.globalAlpha = 1
    }
    raf = requestAnimationFrame(loop)
    return () => { cancelAnimationFrame(raf); s.kill(); sigmaRef.current = null }
  }, [graph]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { sigmaRef.current?.refresh() }, [selected, showTruth])

  const cam = (f: (c: ReturnType<Sigma['getCamera']>) => void) => { const s = sigmaRef.current; if (s) f(s.getCamera()) }
  return (
    <div style={{ position: 'absolute', inset: 0 }}>
      <div ref={box} className="graph-canvas" data-lenis-prevent role="img" aria-label="Communication graph. Use the host list for keyboard access." />
      <canvas ref={overlay} style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }} />
      <div className="graph-tools">
        <button className="btn sm" onClick={() => cam(c => c.animatedZoom({ duration: 200 }))} aria-label="Zoom in"><Plus size={14} /></button>
        <button className="btn sm" onClick={() => cam(c => c.animatedUnzoom({ duration: 200 }))} aria-label="Zoom out"><Minus size={14} /></button>
        <button className="btn sm" onClick={() => { cam(c => c.animatedReset({ duration: 200 })); onSelect(null) }} aria-label="Reset view"><Maximize size={14} /> Reset</button>
        <button className="btn sm" onClick={() => setPaused(p => !p)} aria-label={paused ? 'Play traffic' : 'Pause traffic'}>{paused ? <Play size={14} /> : <Pause size={14} />}{paused ? 'Play' : 'Pause'}</button>
        {fps != null && !paused && <span className="tag outline mono" title="Measured renderer frame rate">{fps} fps</span>}
      </div>
    </div>
  )
}
