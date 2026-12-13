import * as d3 from 'd3'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { fmtClock } from '../api/client'

/* Small D3 chart set. Each chart measures its container (ResizeObserver) and redraws on data change. */

function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null)
  const [w, setW] = useState(600)
  useEffect(() => {
    if (!ref.current) return
    const ro = new ResizeObserver(([e]) => setW(Math.max(200, Math.floor(e.contentRect.width))))
    ro.observe(ref.current)
    return () => ro.disconnect()
  }, [])
  return [ref, w]
}

const C = (v: string) => getComputedStyle(document.documentElement).getPropertyValue(v).trim()

function Frame({ height, children, draw, deps }: { height: number; children?: ReactNode; draw: (svg: d3.Selection<SVGSVGElement, unknown, null, undefined>, w: number, tip: HTMLDivElement) => void; deps: unknown[] }) {
  const [ref, w] = useWidth<HTMLDivElement>()
  const svg = useRef<SVGSVGElement>(null)
  const tip = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!svg.current || !tip.current) return
    const s = d3.select(svg.current); s.selectAll('*').remove()
    draw(s, w, tip.current)
  }, [w, ...deps]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div ref={ref} style={{ position: 'relative', width: '100%' }}>
      <svg ref={svg} className="chart" width={w} height={height} />
      <div ref={tip} className="tooltip" style={{ display: 'none' }} />
      {children}
    </div>
  )
}

function showTip(tip: HTMLDivElement, x: number, y: number, html: string) {
  tip.style.display = 'block'; tip.innerHTML = html; tip.style.left = `${x + 12}px`; tip.style.top = `${y - 10}px`
}

/* ---------- score trajectory with threshold band */
export function ScoreChart({ points, lower, upper, onset, height = 180, markT }: { points: { t: number; logit: number }[]; lower?: number; upper?: number; onset?: number | null; height?: number; markT?: number | null }) {
  return <Frame height={height} deps={[points, lower, upper, onset, markT]} draw={(s, w, tip) => {
    if (!points.length) { s.append('text').attr('x', 10).attr('y', 20).text('No model checkpoints for this host'); return }
    const m = { l: 44, r: 12, t: 10, b: 24 }
    const x = d3.scaleUtc().domain(d3.extent(points, p => new Date(p.t * 1000)) as [Date, Date]).range([m.l, w - m.r])
    const ys = points.map(p => p.logit).concat(lower ?? [], upper ?? [])
    const lo = Math.max(d3.min(ys)!, -30), hi = Math.min(d3.max(ys)!, 30)
    const y = d3.scaleLinear().domain([lo - 0.5, hi + 0.5]).nice().range([height - m.b, m.t])
    const clip = (v: number) => Math.max(lo - 0.5, Math.min(hi + 0.5, v))
    if (lower != null && upper != null) {
      s.append('rect').attr('x', m.l).attr('width', w - m.l - m.r).attr('y', y(clip(upper))).attr('height', Math.max(0, y(clip(lower)) - y(clip(upper)))).attr('fill', C('--warning-muted'))
      s.append('rect').attr('x', m.l).attr('width', w - m.l - m.r).attr('y', m.t).attr('height', Math.max(0, y(clip(upper)) - m.t)).attr('fill', C('--danger-muted'))
      for (const [v, c, l] of [[upper, '--danger', 'Malicious'], [lower, '--warning', 'Suspicious']] as const) {
        s.append('line').attr('x1', m.l).attr('x2', w - m.r).attr('y1', y(clip(v))).attr('y2', y(clip(v))).attr('stroke', C(c)).attr('stroke-dasharray', '4 3')
        s.append('text').attr('x', w - m.r - 4).attr('y', y(clip(v)) - 4).attr('text-anchor', 'end').text(l)
      }
    }
    s.append('g').attr('class', 'axis').attr('transform', `translate(0,${height - m.b})`).call(d3.axisBottom(x).ticks(Math.max(2, w / 110)).tickFormat(d => d3.utcFormat('%H:%M')(d as Date)))
    s.append('g').attr('class', 'axis').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(4))
    s.append('text').attr('x', 4).attr('y', m.t + 4).text('logit')
    if (onset) s.append('line').attr('x1', x(new Date(onset * 1000))).attr('x2', x(new Date(onset * 1000))).attr('y1', m.t).attr('y2', height - m.b).attr('stroke', C('--text')).attr('stroke-dasharray', '2 2')
    if (markT) s.append('line').attr('x1', x(new Date(markT * 1000))).attr('x2', x(new Date(markT * 1000))).attr('y1', m.t).attr('y2', height - m.b).attr('stroke', C('--accent'))
    const line = d3.line<{ t: number; logit: number }>().x(p => x(new Date(p.t * 1000))).y(p => y(clip(p.logit)))
    s.append('path').datum(points).attr('d', line).attr('fill', 'none').attr('stroke', C('--accent')).attr('stroke-width', 1.5)
    s.append('g').selectAll('circle').data(points.length < 400 ? points : []).join('circle').attr('cx', p => x(new Date(p.t * 1000))).attr('cy', p => y(clip(p.logit))).attr('r', 2)
      .attr('fill', p => upper != null && p.logit >= upper ? C('--danger') : lower != null && p.logit >= lower ? C('--warning') : C('--accent'))
    s.append('rect').attr('x', m.l).attr('y', m.t).attr('width', w - m.l - m.r).attr('height', height - m.t - m.b).attr('fill', 'transparent')
      .on('mousemove', (ev: MouseEvent) => {
        const [mx] = d3.pointer(ev); const t = x.invert(mx).getTime() / 1000
        const i = d3.bisector((p: { t: number }) => p.t).center(points, t); const p = points[i]
        showTip(tip, mx, y(clip(p.logit)), `${fmtClock(p.t)} · logit ${p.logit.toFixed(2)}`)
      }).on('mouseleave', () => { tip.style.display = 'none' })
  }} />
}

/* ---------- ROC / PR curves */
export interface Series { name: string; color: string; x: number[]; y: number[]; thr?: number[]; auc?: number | null; width?: number }
export function CurveChart({ series, kind, height = 280, marker }: { series: Series[]; kind: 'roc' | 'pr'; height?: number; marker?: { x: number; y: number; label: string } | null }) {
  return <Frame height={height} deps={[series, kind, marker]} draw={(s, w, tip) => {
    const m = { l: 44, r: 12, t: 10, b: 34 }
    const x = d3.scaleLinear().domain([0, 1]).range([m.l, w - m.r]); const y = d3.scaleLinear().domain([0, 1]).range([height - m.b, m.t])
    s.append('g').attr('class', 'grid').attr('transform', `translate(0,${height - m.b})`).call(d3.axisBottom(x).ticks(5).tickSize(-(height - m.t - m.b)).tickFormat(() => ''))
    s.append('g').attr('class', 'axis').attr('transform', `translate(0,${height - m.b})`).call(d3.axisBottom(x).ticks(5))
    s.append('g').attr('class', 'axis').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(5))
    s.append('text').attr('x', (w + m.l) / 2).attr('y', height - 4).attr('text-anchor', 'middle').text(kind === 'roc' ? 'False-positive rate' : 'Recall')
    s.append('text').attr('transform', `translate(11,${(height - m.b) / 2}) rotate(-90)`).attr('text-anchor', 'middle').text(kind === 'roc' ? 'True-positive rate' : 'Precision')
    if (kind === 'roc') s.append('line').attr('x1', x(0)).attr('y1', y(0)).attr('x2', x(1)).attr('y2', y(1)).attr('stroke', C('--border')).attr('stroke-dasharray', '3 3')
    for (const se of series) {
      const pts = se.x.map((v, i) => [v, se.y[i]] as [number, number])
      if (kind === 'pr') pts.sort((a, b) => a[0] - b[0])
      s.append('path').datum(pts).attr('fill', 'none').attr('stroke', se.color).attr('stroke-width', se.width ?? 1.5)
        .attr('d', (kind === 'pr' ? d3.line().curve(d3.curveStepAfter) : d3.line()).x(p => x(p[0])).y(p => y(p[1])))
    }
    if (marker) {
      s.append('circle').attr('cx', x(marker.x)).attr('cy', y(marker.y)).attr('r', 4).attr('fill', C('--danger'))
      s.append('text').attr('x', x(marker.x) + 6).attr('y', y(marker.y) + 12).text(marker.label)
    }
    s.append('rect').attr('x', m.l).attr('y', m.t).attr('width', w - m.l - m.r).attr('height', height - m.t - m.b).attr('fill', 'transparent')
      .on('mousemove', (ev: MouseEvent) => {
        const [mx, my] = d3.pointer(ev); const xv = x.invert(mx)
        const rows = series.map(se => { let best = 0; se.x.forEach((v, i) => { if (Math.abs(v - xv) < Math.abs(se.x[best] - xv)) best = i }); return `${se.name.slice(0, 22)}: ${se.y[best].toFixed(3)}${se.thr ? ` (logit ≥ ${se.thr[best].toFixed(2)})` : ''}` })
        showTip(tip, mx, my, `${kind === 'roc' ? 'FPR' : 'Recall'} ${xv.toFixed(2)}<br/>${rows.join('<br/>')}`)
      }).on('mouseleave', () => { tip.style.display = 'none' })
  }} />
}

/* ---------- horizontal bars */
export function BarH({ rows, height, max = 1, fmt = (v: number) => v.toFixed(3) }: { rows: { label: string; value: number | null; color: string; note?: string }[]; height?: number; max?: number; fmt?: (v: number) => string }) {
  const h = height ?? rows.length * 26 + 24
  return <Frame height={h} deps={[rows, max]} draw={(s, w) => {
    const m = { l: Math.round(Math.min(180, w * 0.42)), r: Math.round(Math.min(70, w * 0.16)), t: 6, b: 18 }
    const x = d3.scaleLinear().domain([0, max]).range([m.l, Math.max(m.l + 10, w - m.r)])
    const y = d3.scaleBand().domain(rows.map(r => r.label)).range([m.t, h - m.b]).padding(0.3)
    s.append('g').attr('class', 'axis').attr('transform', `translate(0,${h - m.b})`).call(d3.axisBottom(x).ticks(5))
    const g = s.append('g').selectAll('g').data(rows).join('g')
    g.append('text').attr('x', m.l - 8).attr('y', r => y(r.label)! + y.bandwidth() / 2 + 4).attr('text-anchor', 'end').text(r => r.label).style('fill', C('--text'))
    g.append('rect').attr('x', m.l).attr('y', r => y(r.label)!).attr('height', y.bandwidth()).attr('width', r => r.value == null ? 0 : Math.max(0, x(r.value) - m.l)).attr('fill', r => r.color)
    g.append('text').attr('x', r => r.value == null ? m.l + 4 : x(r.value) + 4).attr('y', r => y(r.label)! + y.bandwidth() / 2 + 4)
      .text(r => r.value == null ? 'not evaluated' : (r.note ?? fmt(r.value))).style('font-family', 'var(--font-mono)')
  }} />
}

/* ---------- histogram of logits (normal vs infected) with thresholds */
export function LogitHist({ edges, normal, infected, lower, upper, height = 200 }: { edges: number[]; normal: number[]; infected: number[]; lower: number; upper: number; height?: number }) {
  return <Frame height={height} deps={[edges, normal, infected, lower, upper]} draw={(s, w, tip) => {
    const m = { l: 44, r: 12, t: 10, b: 28 }
    const lo = edges[0], hi = edges[edges.length - 1]
    const x = d3.scaleLinear().domain([lo, hi]).range([m.l, w - m.r])
    const all = normal.map((v, i) => Math.max(v, infected[i]))
    const y = d3.scaleSymlog().domain([0, d3.max(all) || 1]).range([height - m.b, m.t])
    s.append('g').attr('class', 'axis').attr('transform', `translate(0,${height - m.b})`).call(d3.axisBottom(x).ticks(6))
    s.append('g').attr('class', 'axis').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(4, '~s'))
    s.append('text').attr('x', (w + m.l) / 2).attr('y', height - 2).attr('text-anchor', 'middle').text('model logit (checkpoints, symlog count)')
    const bw = (x(edges[1]) - x(edges[0]))
    for (const [arr, col, off] of [[normal, '--normal', 0], [infected, '--danger', bw / 2]] as const)
      s.append('g').selectAll('rect').data(arr).join('rect').attr('x', (_, i) => x(edges[i]) + off).attr('width', Math.max(1, bw / 2 - 1))
        .attr('y', v => y(v)).attr('height', v => height - m.b - y(v)).attr('fill', C(col)).attr('opacity', 0.85)
        .on('mousemove', (ev: MouseEvent, v) => { const [mx, my] = d3.pointer(ev, s.node()); showTip(tip, mx, my, `${v} checkpoints`) }).on('mouseleave', () => { tip.style.display = 'none' })
    for (const [v, c, l] of [[upper, '--danger', 'upper'], [lower, '--warning', 'lower']] as const) {
      if (v < lo || v > hi) { s.append('text').attr('x', v > hi ? w - m.r : m.l).attr('y', m.t + (c === '--danger' ? 10 : 22)).attr('text-anchor', v > hi ? 'end' : 'start').text(`${l} threshold ${v.toFixed(2)} (off-scale)`); continue }
      s.append('line').attr('x1', x(v)).attr('x2', x(v)).attr('y1', m.t).attr('y2', height - m.b).attr('stroke', C(c)).attr('stroke-dasharray', '4 3')
      s.append('text').attr('x', x(v) + 3).attr('y', m.t + 10).text(l)
    }
  }} />
}

/* ---------- reliability diagram */
export function Reliability({ bins, height = 220 }: { bins: { lo: number; hi: number; n: number; conf: number | null; acc: number | null }[]; height?: number }) {
  return <Frame height={height} deps={[bins]} draw={(s, w) => {
    const m = { l: 44, r: 12, t: 10, b: 30 }; const side = Math.min(w - m.l - m.r, height - m.t - m.b)
    const x = d3.scaleLinear().domain([0, 1]).range([m.l, m.l + side]); const y = d3.scaleLinear().domain([0, 1]).range([m.t + side, m.t])
    s.append('g').attr('class', 'axis').attr('transform', `translate(0,${m.t + side})`).call(d3.axisBottom(x).ticks(5))
    s.append('g').attr('class', 'axis').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(5))
    s.append('line').attr('x1', x(0)).attr('y1', y(0)).attr('x2', x(1)).attr('y2', y(1)).attr('stroke', C('--border')).attr('stroke-dasharray', '3 3')
    const pts = bins.filter(b => b.n > 0 && b.conf != null)
    s.append('g').selectAll('rect').data(pts).join('rect').attr('x', b => x(b.lo) + 1).attr('width', b => x(b.hi) - x(b.lo) - 2).attr('y', b => y(b.acc!)).attr('height', b => y(0) - y(b.acc!)).attr('fill', C('--accent-muted')).attr('stroke', C('--accent'))
    s.append('g').selectAll('text').data(pts).join('text').attr('x', b => (x(b.lo) + x(b.hi)) / 2).attr('y', b => y(b.acc!) - 3).attr('text-anchor', 'middle').text(b => b.n)
    s.append('text').attr('x', m.l + side / 2).attr('y', height - 2).attr('text-anchor', 'middle').text('mean predicted probability (bars: observed rate, labels: n)')
  }} />
}

/* ---------- per-host delay dot plot */
export function DelayDots({ rows, height }: { rows: { label: string; sus: number | null; mal: number | null }[]; height?: number }) {
  const h = height ?? rows.length * 18 + 40
  return <Frame height={h} deps={[rows]} draw={(s, w, tip) => {
    const m = { l: 120, r: 16, t: 8, b: 30 }
    const vals = rows.flatMap(r => [r.sus, r.mal]).filter((v): v is number => v != null)
    const x = d3.scaleSymlog().constant(60).domain([0, Math.max(60, d3.max(vals) ?? 60)]).range([m.l, w - m.r])
    const y = d3.scaleBand().domain(rows.map(r => r.label)).range([m.t, h - m.b]).padding(0.4)
    s.append('g').attr('class', 'axis').attr('transform', `translate(0,${h - m.b})`).call(d3.axisBottom(x).tickValues([0, 60, 300, 900, 3600, 4 * 3600, 24 * 3600].filter(v => v <= x.domain()[1])).tickFormat(v => { const n = +v; return n < 60 ? `${n}s` : n < 3600 ? `${n / 60}m` : `${n / 3600}h` }))
    s.append('text').attr('x', (w + m.l) / 2).attr('y', h - 2).attr('text-anchor', 'middle').text('time after reference onset (symlog)')
    const g = s.append('g').selectAll('g').data(rows).join('g').attr('transform', r => `translate(0,${y(r.label)! + y.bandwidth() / 2})`)
    g.append('text').attr('x', m.l - 6).attr('y', 4).attr('text-anchor', 'end').text(r => r.label).style('font-family', 'var(--font-mono)')
    g.append('line').attr('x1', r => r.sus != null ? x(r.sus) : m.l).attr('x2', r => r.mal != null ? x(r.mal) : r.sus != null ? x(r.sus) : m.l).attr('stroke', C('--border'))
    g.filter(r => r.sus != null).append('circle').attr('cx', r => x(r.sus!)).attr('r', 4).attr('fill', C('--warning'))
    g.filter(r => r.mal != null).append('circle').attr('cx', r => x(r.mal!)).attr('r', 4).attr('fill', C('--danger'))
    g.filter(r => r.mal == null).append('text').attr('x', w - m.r).attr('y', 4).attr('text-anchor', 'end').text('never Malicious')
    g.on('mousemove', (ev: MouseEvent, r) => { const [mx, my] = d3.pointer(ev, s.node()); showTip(tip, mx, my, `${r.label}: suspicious ${r.sus == null ? '—' : r.sus.toFixed(0) + ' s'}, malicious ${r.mal == null ? '—' : r.mal.toFixed(0) + ' s'}`) })
      .on('mouseleave', () => { tip.style.display = 'none' })
  }} />
}

/* ---------- training curves */
export function LineChart({ series, height = 200, ylabel, mark }: { series: { name: string; color: string; pts: [number, number][] }[]; height?: number; ylabel?: string; mark?: number | null }) {
  return <Frame height={height} deps={[series, mark]} draw={(s, w) => {
    const m = { l: 44, r: 12, t: 10, b: 28 }
    const all = series.flatMap(se => se.pts)
    if (!all.length) return
    const x = d3.scaleLinear().domain(d3.extent(all, p => p[0]) as [number, number]).range([m.l, w - m.r])
    const y = d3.scaleLinear().domain([0, (d3.max(all, p => p[1]) ?? 1) * 1.05]).nice().range([height - m.b, m.t])
    s.append('g').attr('class', 'axis').attr('transform', `translate(0,${height - m.b})`).call(d3.axisBottom(x).ticks(Math.min(10, all.length)).tickFormat(d3.format('d')))
    s.append('g').attr('class', 'axis').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(4))
    s.append('text').attr('x', (w + m.l) / 2).attr('y', height - 2).attr('text-anchor', 'middle').text('epoch')
    if (ylabel) s.append('text').attr('x', 4).attr('y', m.t + 4).text(ylabel)
    if (mark != null) s.append('line').attr('x1', x(mark)).attr('x2', x(mark)).attr('y1', m.t).attr('y2', height - m.b).attr('stroke', C('--text')).attr('stroke-dasharray', '2 2')
    for (const se of series) {
      s.append('path').datum(se.pts).attr('fill', 'none').attr('stroke', se.color).attr('stroke-width', 1.6).attr('d', d3.line().x(p => x(p[0])).y(p => y(p[1])))
      s.append('g').selectAll('circle').data(se.pts).join('circle').attr('cx', p => x(p[0])).attr('cy', p => y(p[1])).attr('r', 2.5).attr('fill', se.color)
    }
  }} />
}

/* ---------- activity bars (flows per 10 min) */
export function ActivityBars({ data, height = 90, markT }: { data: { t: number; flows: number; outgoing: number }[]; height?: number; markT?: number | null }) {
  return <Frame height={height} deps={[data, markT]} draw={(s, w, tip) => {
    if (!data.length) return
    const m = { l: 44, r: 12, t: 6, b: 20 }
    const x = d3.scaleUtc().domain([new Date(data[0].t * 1000), new Date((data[data.length - 1].t + 600) * 1000)]).range([m.l, w - m.r])
    const y = d3.scaleSymlog().domain([0, d3.max(data, d => d.flows) ?? 1]).range([height - m.b, m.t])
    s.append('g').attr('class', 'axis').attr('transform', `translate(0,${height - m.b})`).call(d3.axisBottom(x).ticks(Math.max(2, w / 110)).tickFormat(d => d3.utcFormat('%H:%M')(d as Date)))
    s.append('g').attr('class', 'axis').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(3, '~s'))
    const bw = Math.max(1, x(new Date(600_000)) - x(new Date(0)) - 1)
    s.append('g').selectAll('rect').data(data).join('rect').attr('x', d => x(new Date(d.t * 1000))).attr('width', bw).attr('y', d => y(d.flows)).attr('height', d => height - m.b - y(d.flows)).attr('fill', C('--graph-edge'))
      .on('mousemove', (ev: MouseEvent, d) => { const [mx, my] = d3.pointer(ev, s.node()); showTip(tip, mx, my, `${fmtClock(d.t)} · ${d.flows} flows (${d.outgoing} out)`) }).on('mouseleave', () => { tip.style.display = 'none' })
    s.append('g').selectAll('rect').data(data).join('rect').attr('x', d => x(new Date(d.t * 1000))).attr('width', bw).attr('y', d => y(d.outgoing)).attr('height', d => height - m.b - y(d.outgoing)).attr('fill', C('--accent')).attr('pointer-events', 'none').attr('opacity', 0.7)
    if (markT) s.append('line').attr('x1', x(new Date(markT * 1000))).attr('x2', x(new Date(markT * 1000))).attr('y1', m.t).attr('y2', height - m.b).attr('stroke', C('--danger'))
  }} />
}
