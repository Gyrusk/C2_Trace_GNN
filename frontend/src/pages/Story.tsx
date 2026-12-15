/* eslint-disable @typescript-eslint/no-explicit-any */
import { gsap } from 'gsap'
import { ArrowRight, Binary, BrainCircuit, Database, FlaskConical, GitCompareArrows, Network, RotateCcw, ShieldCheck, Timer } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { fmtN, useApi } from '../api/client'
import { CountUp, reducedMotion, Reveal } from '../fx/motion'

export const frac = (s?: string) => { const [a, b] = (s ?? '0/0').split('/').map(Number); return [a || 0, b || 0] }
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null }
export const dur = (s: number | null | undefined) => s == null ? '—' : s < 90 ? `${Math.round(s)} s` : s < 5400 ? `${(s / 60).toFixed(1)} min` : `${(s / 3600).toFixed(1)} h`
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`

export function lofoSummary(L: any) {
  if (!L?.folds) return null
  const folds = Object.entries<any>(L.folds).filter(([, f]) => f.status === 'ok')
  let tp = 0, pos = 0, fp = 0, neg = 0
  for (const [, f] of folds) { const [a, b] = frac(f.detected); const [c, d] = frac(f.false_positive_hosts); tp += a; pos += b; fp += c; neg += d }
  return { tp, pos, fp, neg, folds, delay: median(folds.map(([, f]) => f.median_delay_malicious_s).filter((x: any) => x != null)) }
}

export default function Story() {
  const story = useApi<any>('/story')
  const ds = useApi<any>('/dataset/summary')
  const lofo = useApi<any>('/results/lofo')
  const res = useApi<any>('/results')
  const abl = useApi<any>('/results/ablations')
  const pre = Object.values<any>(ds.data?.preprocess ?? {})
  const events = pre.reduce((a, s) => a + (s.retained_events ?? 0), 0)
  const ckpts = Object.values<any>(ds.data?.checkpoints ?? {}).reduce((a, s) => a + (s.checkpoints ?? 0), 0)
  const tgn = lofoSummary(lofo.data?.tgn), rf = lofoSummary(lofo.data?.rf)
  const nModels = Object.keys(res.data?.splits?.config_a ?? {}).length
  const nAbl = Object.entries<any>(abl.data ?? {}).filter(([k, a]) => k !== 'full' && a?.status === 'ok').length
  const P = res.data?.tgn_model

  return (
    <div className="wrap">
      <section className="hero">
        <h1>We catch infected computers by the rhythm of their traffic.</h1>
        <p className="sub">A bot has to keep in touch with the attacker’s server. Even when the content is hidden, that habit shows in who it talks to and when. A temporal graph neural network learns to spot it.</p>
      </section>

      {story.data && <RhythmFigure d={story.data} />}

      <section className="sec">
        <div className="sec-head"><h2>What’s inside</h2><p>Every number below is read from the project’s own output files — nothing is typed in by hand.</p></div>
        <Reveal className="cards" stagger={0.05}>
          {[
            [Database, events ? fmtN(events) : '…', 'connections replayed in time order. A score at time t never sees anything after t.', 'Data engineering'],
            [Timer, ckpts ? fmtN(ckpts) : '…', 'moments where each computer is scored — every 2 minutes it is active.', 'Pipeline'],
            [BrainCircuit, P ? fmtN(P.parameters) : '…', 'parameters in our TGN, written from scratch in PyTorch: memory, GRU, time encoding, attention.', 'Deep learning'],
            [Binary, P ? `${fmtN(P.test_events_per_second)}/s` : '…', 'events the trained model processes per second on a laptop GPU.', 'Efficiency'],
            [FlaskConical, tgn ? String(tgn.folds.length) : '…', 'malware families tested “unseen”: removed from training and threshold tuning entirely.', 'Evaluation'],
            [GitCompareArrows, nModels ? String(nModels) : '…', 'models compared under exactly the same data, splits and alert rule.', 'Baselines'],
            [ShieldCheck, '3', 'risk tiers (clear, suspicious, malicious) with thresholds set on separate validation recordings.', 'Calibration'],
            [Network, nAbl ? String(nAbl) : '…', 'ablation runs that switch off one part of the model to measure what it contributes.', 'Analysis'],
          ].map(([I, v, t], i) => { const Icon = I as typeof Database; return (
            <div className="card" key={i}><Icon className="ic" strokeWidth={1.5} /><div className="num-l">{v as string}</div><p>{t as string}</p></div>) })}
        </Reveal>
      </section>

      <section className="sec">
        <div className="bento b3">
          <div className="tile blue">
            <div className="tile-head"><h2>Results</h2><Link className="more-link" to="/results">See all</Link></div>
            {tgn ? <>
              <div className="num-xl"><CountUp to={tgn.tp} />/{tgn.pos}</div>
              <p style={{ margin: '8px 0 18px' }}>infected computers caught from {tgn.folds.length} malware families the model had never seen.</p>
              <div className="chips"><span className="chip"><b>{tgn.fp}/{tgn.neg}</b> false alarms</span><span className="chip"><b>{dur(tgn.delay)}</b> typical time to alert</span></div>
            </> : <p>Results not available.</p>}
          </div>
          <div className="tile cream">
            <div className="tile-head"><h2>The data</h2><Link className="more-link" to="/explore">Explore</Link></div>
            <p style={{ marginBottom: 18 }}>13 recordings from a university network in 2011. Real computers were infected on purpose; every connection was logged and labelled.</p>
            <div className="chips">{Object.entries<any>(ds.data?.profile?.scenarios ? groupFamilies(ds.data) : {}).map(([f, n]) => <span key={f} className="chip">{f} <b>{n}</b></span>)}</div>
          </div>
          <div className="tile lilac">
            <div className="tile-head"><h2>Live demo</h2><Link className="more-link" to="/demo">Open</Link></div>
            <p style={{ marginBottom: 18 }}>Pick a random slice of recorded traffic, let five models judge every computer, then reveal who was really infected.</p>
          </div>
        </div>
        <div className="bento b2" style={{ marginTop: 16 }}>
          <div className="tile blush">
            <div className="tile-head"><h3>The honest comparison</h3><Link className="more-link" to="/results">Details</Link></div>
            {rf && tgn && <p>A Random Forest on our hand-built behaviour features caught <b>{rf.tp}/{rf.pos}</b> with <b>{rf.fp}/{rf.neg}</b> false alarms — on this small dataset it is as strong as the graph model ({tgn.tp}/{tgn.pos}, {tgn.fp}/{tgn.neg}). What the graph model adds: it learns behaviour straight from the connection stream, and its memory powers the investigation timeline.</p>}
          </div>
          <div className="tile sage">
            <div className="tile-head"><h3>What it can’t claim</h3><Link className="more-link" to="/method">Method</Link></div>
            <p>CTU-13 is from 2011 and one network. Labels mark botnet traffic, not confirmed command-and-control sessions. “Onset” is the first labelled malicious connection, not the moment of infection. Only 35 infected computers exist, so every rate has wide error bars.</p>
          </div>
        </div>
      </section>

      <section className="sec">
        <div className="tile white split">
          <div><h2>Every alert comes with its story.</h2>
            <p>An alert on its own is not enough for an analyst. C2-TRACE looks back through the stored scores and connections to estimate when the behaviour started, which destinations it kept returning to, and which other computers talked to the same places.</p>
            <Link className="btn primary" to="/explore">Investigate a computer <ArrowRight size={16} /></Link></div>
          {story.data && <div className="preview">
            {[[story.data.onset, 'First labelled malicious connection', 'tag outline'], [story.data.first_malicious, 'TGN score crosses the red line', 'tag malicious'],
              [story.data.bot.to_c2[1], `Check-in with ${story.data.bot.c2}`, 'tag accent'], [story.data.bot.to_c2[2], `Check-in with ${story.data.bot.c2}`, 'tag accent'], [story.data.bot.to_c2[3], 'Same destination again · interval ' + dur(story.data.bot.median_interval_s), 'tag accent']]
              .map(([t, l, c], i) => <div className="prow" key={i}><span className="mono">+{clock(t as number)}</span><span style={{ flex: 3 }}>{l as string}</span><span className={c as string}>{i === 1 ? 'alert' : i === 0 ? 'onset' : 'contact'}</span></div>)}
            <p className="small muted" style={{ margin: '8px 4px 0' }}>Timeline of {story.data.bot.id}, from the figure above.</p>
          </div>}
        </div>
      </section>

      <footer className="foot"><span>C2-TRACE · behaviour-based detection of malware command-and-control traffic</span><span>Data: CTU-13, Stratosphere Lab, CTU Prague (CC BY). Computers shown as anonymous ids.</span></footer>
    </div>
  )
}

function groupFamilies(ds: any): Record<string, number> {
  const out: Record<string, number> = {}
  for (const s of Object.values<any>(ds.profile.scenarios ?? {})) { const f = s.family ?? '?'; out[f] = (out[f] ?? 0) + 1 }
  return out
}

/* The hero figure: one real bot vs one normal workstation over the same hour, with the stored TGN scores. */
function RhythmFigure({ d }: { d: any }) {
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
  const rows = [{ y: narrow ? 40 : 34, label: 'Bot → its controller', short: 'to controller' }, { y: narrow ? 96 : 84, label: 'Everything else the bot sent', short: 'bot, all' }, { y: narrow ? 152 : 134, label: 'A normal workstation', short: 'normal' }]
  const sTop = narrow ? 200 : 190, sH = 170, lo = -22, hi = 12
  const sy = (z: number) => sTop + (1 - (Math.max(lo, Math.min(hi, z)) - lo) / (hi - lo)) * sH
  const line = (pts: any[]) => pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)} ${sy(p.logit).toFixed(1)}`).join(' ')
  const H = sTop + sH + 34
  /* Thousands of connection ticks become a handful of <path>s: ticks are counted per pixel column and the columns are
     grouped by count, each group drawn once with the opacity that n overlapping ticks would have (1 - (1-op)^n).
     Same picture as one <line> per connection, but ~10 elements to paint instead of ~6,500. */
  const ticks = (arr: number[], y: number, color: string, op: number) => {
    const cols = new Map<number, number>()
    for (const t of arr) { const c = Math.round(x(t) * 2) / 2; cols.set(c, (cols.get(c) ?? 0) + 1) }
    const groups = new Map<number, string[]>()
    for (const [c, n] of cols) { const k = Math.min(n, 12); const g = groups.get(k) ?? []; g.push(`M${c} ${y - 13}v26`); groups.set(k, g) }
    return [...groups].map(([n, segs]) => <path key={n} d={segs.join('')} stroke={color} strokeOpacity={1 - (1 - op) ** n} strokeWidth={1} fill="none" shapeRendering="crispEdges" />)
  }
  const tickEls = useMemo(() => [...ticks(d.bot.all, rows[1].y, '#2F6FB3', 0.18), ...ticks(d.normal.all, rows[2].y, '#26211C', 0.2)].map((el, i) => <g key={i}>{el}</g>),
    [d, w])   // eslint-disable-line react-hooks/exhaustive-deps
  const normMax = Math.max(...d.normal.scores.map((s: any) => s.logit))
  useEffect(() => {   // replay: a playhead sweeps the hour and uncovers the traffic (GSAP)
    const el = clip.current
    if (!el) return
    if (reducedMotion()) { el.setAttribute('width', '100%'); return }
    const o = { p: 0 }
    const tw = gsap.to(o, { p: 100, duration: 5.5, ease: 'none', onUpdate: () => el.setAttribute('width', `${o.p}%`) })
    return () => { tw.kill(); el.setAttribute('width', '100%') }
  }, [run])
  return (
    <Reveal className="figure">
      <div className="fig-top">
        <h2>A real bot checking in with its controller every {dur(d.bot.median_interval_s)}.</h2>
        <div className="fig-controls"><button className="btn" onClick={() => setRun(r => r + 1)}><RotateCcw size={15} /> Replay the hour</button></div>
      </div>
      <div className="fig-card" ref={box}>
        <svg className="rhythm" width={w} height={H} viewBox={`0 0 ${w} ${H}`} role="img" aria-label={`One hour of traffic of ${d.bot.id} and a normal workstation, with model scores`}>
          <defs><clipPath id="sweep"><rect ref={clip} x={0} y={0} width="100%" height={H} /></clipPath></defs>
          {rows.map(r => <g key={r.y}><line x1={L} x2={w - R} y1={r.y} y2={r.y} stroke="#EEE9E0" /><text className="lab" x={narrow ? L : 0} y={narrow ? r.y - 18 : r.y + 5}>{r.label}</text></g>)}
          <rect x={L} y={sTop} width={W} height={sy(d.thresholds.upper) - sTop} fill="#F6DDD7" />
          <rect x={L} y={sy(d.thresholds.upper)} width={W} height={sy(d.thresholds.lower) - sy(d.thresholds.upper)} fill="#F7EAD2" />
          {narrow && <text className="lab" x={L} y={sTop - 10}>Model’s threat score (red = malicious)</text>}
          {L > 20 && <><text className="lab" x={0} y={sTop + 16}>Model’s threat score</text>
            <text x={0} y={sTop + 34}>red = malicious</text><text x={0} y={sTop + 52}>amber = suspicious</text></>}
          <g clipPath="url(#sweep)">
            {tickEls}
            {d.bot.to_c2.map((t: number, i: number) => <circle key={i} cx={x(t)} cy={rows[0].y} r={7} fill="#D94F3D" />)}
            <path d={line(d.normal.scores)} fill="none" stroke="#26211C" strokeWidth={2} />
            <path d={line(d.bot.scores)} fill="none" stroke="#D94F3D" strokeWidth={2.5} />
            {d.first_malicious != null && <g><circle cx={x(d.first_malicious)} cy={sy(d.bot.scores.find((s: any) => s.t === d.first_malicious)?.logit ?? d.thresholds.upper)} r={6} fill="#fff" stroke="#D94F3D" strokeWidth={2.5} /></g>}
          </g>
          <line x1={x(d.onset)} x2={x(d.onset)} y1={14} y2={sTop + sH} stroke="#26211C" strokeDasharray="3 4" strokeWidth={1} />
          <text x={x(d.onset) + 6} y={sTop + sH - 8} style={{ fill: '#26211C', fontSize: 12.5 }}>infection visible ({clock(d.onset)})</text>
          {(narrow ? [0, 20, 40, 60] : [0, 10, 20, 30, 40, 50, 60]).map(m => <text key={m} x={x(m * 60)} y={H - 6} textAnchor={m === 0 ? 'start' : m === 60 ? 'end' : 'middle'}>{m} min</text>)}
          <text x={w - R} y={sy(d.bot.scores[Math.floor(d.bot.scores.length / 2)].logit) - 10} textAnchor="end" style={{ fill: '#D94F3D', fontWeight: 600 }}>bot</text>
          <text x={w - R} y={sy(normMax) - 10} textAnchor="end" style={{ fill: '#26211C', fontWeight: 600 }}>normal workstation</text>
        </svg>
      </div>
      <div className="fig-notes">
        <div><b>{d.first_malicious != null ? dur(d.first_malicious - d.onset) : '—'}</b>from the bot’s first malicious connection to the red alert.</div>
        <div><b>{d.bot.to_c2.length} check-ins</b>to the same server in the hour, spaced {dur(d.bot.median_interval_s)} apart (variation {Math.round(d.bot.interval_cv * 100)}%).</div>
        <div><b>{fmtN(d.normal.all.length)} vs {fmtN(d.bot.all.length)}</b>connections by the normal computer and the bot — volume alone doesn’t decide; the pattern does.</div>
      </div>
      <p className="fig-foot">Recording {d.scenario}, computers {d.bot.id} (infected) and {d.normal.id} (normal), scores from the held-out TGN. This is the most regular bot in the dataset, picked by a fixed rule (lowest variation in check-in timing among detected bots) — typical cases are on the Results page.</p>
    </Reveal>
  )
}
