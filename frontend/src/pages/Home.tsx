/* eslint-disable @typescript-eslint/no-explicit-any */
import { gsap } from 'gsap'
import { ArrowRight, RotateCcw } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { fmtN, useApi, type Alerts } from '../api/client'
import { reducedMotion, Reveal } from '../fx/motion'

export const dur = (s: number | null | undefined) => s == null ? '—' : s < 90 ? `${Math.round(s)} s` : s < 5400 ? `${(s / 60).toFixed(1)} min` : `${(s / 3600).toFixed(1)} h`
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`

/* Tab 1. The question a visitor brings: can you tell a bot from a normal computer without reading its traffic?
   The page answers with one real hour of one real bot, then the three things this project adds. */
export default function Home() {
  const story = useApi<any>('/story')
  const al = useApi<Record<string, Alerts>>('/results/alerts?models=tgn,sage_lstm,rf')
  const ds = useApi<any>('/dataset/summary')
  const events = Object.values<any>(ds.data?.preprocess ?? {}).reduce((a, s) => a + (s.retained_events ?? 0), 0)
  const o = al.data?.tgn, b = al.data?.sage_lstm
  const d = story.data

  return (
    <div className="wrap v2">
      <section className="v2-hero">
        <h1 className="poster">A bot has to{' '}<br />phone home.{' '}<br /><span className="red">We listen for{' '}<br />the rhythm.</span></h1>
        <div className="v2-hero-side">
          <p>Malware on an infected computer keeps checking in with the server that controls it. The messages can be encrypted, but the timing cannot hide.</p>
          <p className="mono small">{events ? fmtN(events) : '…'} real connections · 13 recordings · 7 malware families · CTU-13, CTU Prague</p>
        </div>
      </section>

      {d && <RhythmFigure d={d} />}

      <section className="v2-new">
        <h2>What this project adds</h2>
        <Reveal className="new-rows" stagger={0.08}>
          <div className="new-row">
            <div className="new-num">{o && b ? <>{o.confirm_rule.caught}<small>/{o.confirm_rule.infected}</small></> : '…'}</div>
            <div><h3>A confirmation rule before raising the alarm</h3>
              <p>The alarm goes off only when a computer stays suspicious for several checks in a row. With it, our model caught {o ? o.confirm_rule.caught : '…'} of {o?.confirm_rule.infected ?? '…'} bots it had never seen
                (the snapshot GNN from the base paper: {b ?b.confirm_rule.caught : '…'}), with {o ? o.confirm_rule.false_alarms : '…'} false alarms out of {o?.confirm_rule.normal ?? '…'} normal computers. The price: the alert comes later.</p></div>
          </div>
          <div className="new-row">
            <div className="new-num">16<small> min → no limit</small></div>
            <div><h3>A memory that never resets</h3>
              <p>The snapshot GNN from the base paper looks at the network as 2-minute snapshots and remembers the last 8. Our model updates each computer’s memory on every single connection, with no cut-off.</p></div>
          </div>
          <div className="new-row">
            <div className="new-num word">when<br />where<br />who</div>
            <div><h3>Every alert explains itself</h3>
              <p>Instead of a bare label, each alert shows when the behaviour began, which server the computer kept calling, how regularly, and which other computers are involved.</p></div>
          </div>
        </Reveal>
        <div className="cta-row left">
          <Link className="btn primary" to="/how">How it works <ArrowRight size={16} /></Link>
          <Link className="btn" to="/demo">Try the live demo</Link>
        </div>
      </section>

      <footer className="foot"><span>C2-TRACE · behaviour-based detection of malware command-and-control traffic</span><span>Computers are shown as anonymous ids. No message contents are used.</span></footer>
    </div>
  )
}

/* One real bot vs one normal workstation over the same hour, with the stored (held-out) TGN scores. */
export function RhythmFigure({ d }: { d: any }) {
  const box = useRef<HTMLDivElement>(null)
  const clip = useRef<SVGRectElement>(null)
  const [w, setW] = useState(900)
  const [run, setRun] = useState(0)
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setW(Math.max(260, Math.floor(e.contentRect.width))))
    if (box.current) ro.observe(box.current)
    return () => ro.disconnect()
  }, [])
  const narrow = w < 560
  const L = narrow ? 4 : 150, R = narrow ? 4 : 12, W = w - L - R, T = d.window_s
  const x = (t: number) => L + (t / T) * W
  const rows = [{ y: narrow ? 40 : 34, label: 'Bot → its controller' }, { y: narrow ? 96 : 84, label: 'Everything else the bot sent' }, { y: narrow ? 152 : 134, label: 'A normal computer' }]
  const sTop = narrow ? 200 : 190, sH = 170, lo = -22, hi = 12
  const sy = (z: number) => sTop + (1 - (Math.max(lo, Math.min(hi, z)) - lo) / (hi - lo)) * sH
  const line = (pts: any[]) => pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)} ${sy(p.logit).toFixed(1)}`).join(' ')
  const H = sTop + sH + 34
  /* Thousands of connection ticks drawn as a handful of <path>s: ticks are counted per pixel column and columns with the
     same count share one path, drawn with the opacity that n overlapping ticks would have. */
  const ticks = (arr: number[], y: number, color: string, op: number) => {
    const cols = new Map<number, number>()
    for (const t of arr) { const c = Math.round(x(t) * 2) / 2; cols.set(c, (cols.get(c) ?? 0) + 1) }
    const groups = new Map<number, string[]>()
    for (const [c, n] of cols) { const k = Math.min(n, 12); const g = groups.get(k) ?? []; g.push(`M${c} ${y - 13}v26`); groups.set(k, g) }
    return [...groups].map(([n, segs]) => <path key={n} d={segs.join('')} stroke={color} strokeOpacity={1 - (1 - op) ** n} strokeWidth={1} fill="none" shapeRendering="crispEdges" />)
  }
  const tickEls = useMemo(() => [...ticks(d.bot.all, rows[1].y, '#26211C', 0.2), ...ticks(d.normal.all, rows[2].y, '#26211C', 0.2)].map((el, i) => <g key={i}>{el}</g>),
    [d, w])   // eslint-disable-line react-hooks/exhaustive-deps
  const normMax = Math.max(...d.normal.scores.map((s: any) => s.logit))
  useEffect(() => {   // replay: a playhead sweeps the hour and uncovers the traffic
    const el = clip.current
    if (!el) return
    if (reducedMotion()) { el.setAttribute('width', '100%'); return }
    const o = { p: 0 }
    const tw = gsap.to(o, { p: 100, duration: 5.5, ease: 'none', onUpdate: () => el.setAttribute('width', `${o.p}%`) })
    return () => { tw.kill(); el.setAttribute('width', '100%') }
  }, [run])
  return (
    <Reveal className="figure v2-fig">
      <div className="fig-top">
        <h2>A real bot checks in with its controller every {dur(d.bot.median_interval_s)}.</h2>
        <div className="fig-controls"><button className="btn" onClick={() => setRun(r => r + 1)}><RotateCcw size={15} /> Replay</button></div>
      </div>
      <div className="fig-card" ref={box}>
        <svg className="rhythm" width={w} height={H} viewBox={`0 0 ${w} ${H}`} role="img" aria-label={`One hour of traffic of ${d.bot.id} and a normal computer, with model scores`}>
          <defs><clipPath id="sweep"><rect ref={clip} x={0} y={0} width="100%" height={H} /></clipPath></defs>
          {rows.map(r => <g key={r.y}><line x1={L} x2={w - R} y1={r.y} y2={r.y} stroke="#EEE9E0" /><text className="lab" x={narrow ? L : 0} y={narrow ? r.y - 18 : r.y + 5}>{r.label}</text></g>)}
          <rect x={L} y={sTop} width={W} height={sy(d.thresholds.upper) - sTop} fill="#F6DDD7" />
          <rect x={L} y={sy(d.thresholds.upper)} width={W} height={sy(d.thresholds.lower) - sy(d.thresholds.upper)} fill="#F7EAD2" />
          {narrow && <text className="lab" x={L} y={sTop - 10}>Our model’s score (red = malicious)</text>}
          {L > 20 && <><text className="lab" x={0} y={sTop + 16}>Our model’s score</text>
            <text x={0} y={sTop + 34}>red = malicious</text><text x={0} y={sTop + 52}>amber = suspicious</text></>}
          <g clipPath="url(#sweep)">
            {tickEls}
            {d.bot.to_c2.map((t: number, i: number) => <circle key={i} cx={x(t)} cy={rows[0].y} r={7} fill="#D94F3D" />)}
            <path d={line(d.normal.scores)} fill="none" stroke="#26211C" strokeWidth={2} />
            <path d={line(d.bot.scores)} fill="none" stroke="#D94F3D" strokeWidth={2.5} />
            {d.first_malicious != null && <circle cx={x(d.first_malicious)} cy={sy(d.bot.scores.find((s: any) => s.t === d.first_malicious)?.logit ?? d.thresholds.upper)} r={6} fill="#fff" stroke="#D94F3D" strokeWidth={2.5} />}
          </g>
          <line x1={x(d.onset)} x2={x(d.onset)} y1={14} y2={sTop + sH} stroke="#26211C" strokeDasharray="3 4" strokeWidth={1} />
          <text x={x(d.onset) + 6} y={sTop + sH - 8} style={{ fill: '#26211C', fontSize: 12.5 }}>infection starts ({clock(d.onset)})</text>
          {(narrow ? [0, 20, 40, 60] : [0, 10, 20, 30, 40, 50, 60]).map(m => <text key={m} x={x(m * 60)} y={H - 6} textAnchor={m === 0 ? 'start' : m === 60 ? 'end' : 'middle'}>{m} min</text>)}
          <text x={w - R} y={sy(d.bot.scores[Math.floor(d.bot.scores.length / 2)].logit) - 10} textAnchor="end" style={{ fill: '#D94F3D', fontWeight: 600 }}>bot</text>
          <text x={w - R} y={sy(normMax) - 10} textAnchor="end" style={{ fill: '#26211C', fontWeight: 600 }}>normal computer</text>
        </svg>
      </div>
      <div className="fig-notes">
        <div><b>{d.first_malicious != null ? dur(d.first_malicious - d.onset) : '—'}</b>until the red alert</div>
        <div><b>{d.bot.to_c2.length} check-ins</b>to the same server in one hour</div>
        <div><b>{fmtN(d.bot.all.length)}</b>other connections hiding them</div>
      </div>
    </Reveal>
  )
}
