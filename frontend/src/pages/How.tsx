/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useRef, useState } from 'react'
import { fmtN, useApi } from '../api/client'

const SNAP_S = 120, SEQ = 8   // base-paper-style model: 2-minute snapshots, the last 8 kept (scripts/train_graph_baselines.py)

/* Tab 2. One question: what does each model actually get to see? Answered by drawing the same real hour twice. */
export default function How() {
  const story = useApi<any>('/story')
  const res = useApi<any>('/results')
  const ds = useApi<any>('/dataset/summary')
  const C = res.data?.tgn_model?.config
  return (
    <div className="wrap v2">
      <section className="v2-hero tight">
        <h1 className="poster">Same traffic.{' '}<br />Two memories.</h1>
        <div className="v2-hero-side">
          <p>The base paper’s approach takes a picture of the network every 2 minutes and remembers the last {SEQ}. Ours keeps a running memory of every computer and updates it on every connection.</p>
          <p className="small muted">Drag the slider. Faded parts are what that model has already forgotten.</p>
        </div>
      </section>

      {story.data && <TwoMemories d={story.data} />}

      <section className="v2-sec">
        <h2>Inside our model</h2>
        <ol className="flowline">
          <li><b>A connection arrives</b><span>computer A → B at time t: bytes, packets, port, duration</span></li>
          <li><b>How long since each was last seen</b><span>{C ? `${C.time_dim}-number time code` : '…'}</span></li>
          <li><b>Update both memories</b><span>{C ? `${C.memory_dim} numbers per computer (GRU)` : '…'}</span></li>
          <li><b>Look at recent contacts</b><span>{C ? `attention over the last ${C.neighbours}` : '…'}</span></li>
          <li><b>Score every 2 minutes</b><span>{C ? `small classifier, ${C.mlp_hidden} hidden units → clear / suspicious / malicious` : '…'}</span></li>
        </ol>
        <p className="small muted">Every input is computed only from the past, never from later traffic. That is checked by an automated test.</p>
      </section>

      <section className="v2-sec">
        <h2>A fair test: the model never meets the family it is tested on</h2>
        <p className="lede">Six rounds, one per malware family. In each round that family’s recordings are removed from training and tuning, and the model is tested on them alone.</p>
        {res.data && ds.data && <FoldGrid res={res.data} ds={ds.data} />}
      </section>
    </div>
  )
}

function TwoMemories({ d }: { d: any }) {
  const box = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(900)
  const T = d.window_s as number
  const [now, setNow] = useState(Math.round(T * 0.75))
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setW(Math.max(280, Math.floor(e.contentRect.width))))
    if (box.current) ro.observe(box.current)
    return () => ro.disconnect()
  }, [])
  const narrow = w < 620
  const L = narrow ? 0 : 170, R = 8, W = w - L - R
  const x = (t: number) => L + (t / T) * W
  const all: number[] = d.bot.all, c2: number[] = d.bot.to_c2
  const blockNow = Math.floor(now / SNAP_S)
  const kept = (i: number) => i <= blockNow && i > blockNow - SEQ
  const nBlocks = Math.ceil(T / SNAP_S)
  const yA = narrow ? 44 : 40, yB = narrow ? 150 : 130, h = 44, H = yB + h + 40
  const seen = (t: number) => t <= now
  const inMemA = (t: number) => seen(t) && kept(Math.floor(t / SNAP_S))
  const tick = (t: number, y: number, on: boolean, red: boolean) =>
    <line key={`${y}-${t}`} x1={x(t)} x2={x(t)} y1={y + (red ? 2 : 10)} y2={y + h - (red ? 2 : 10)} stroke={red ? '#D94F3D' : '#26211C'} strokeWidth={red ? 2.5 : 1} strokeOpacity={on ? (red ? 1 : 0.35) : 0.06} />
  // ticks thinned to one per pixel column for speed; check-ins to the controller always drawn
  const thin = (arr: number[]) => { const s = new Set<number>(); return arr.filter(t => { const c = Math.round(x(t)); if (s.has(c)) return false; s.add(c); return true }) }
  const other = thin(all)
  const countA = c2.filter(inMemA).length, countB = c2.filter(seen).length
  return (
    <div className="v2-fig memfig" ref={box}>
      <svg width={w} height={H} viewBox={`0 0 ${w} ${H}`} className="rhythm" role="img" aria-label="The same hour of bot traffic as seen by the base paper approach and by our model">
        {/* lane A: snapshots */}
        <text className="lab" x={0} y={narrow ? yA - 12 : yA + 18}>Base paper approach</text>
        {!narrow && <text x={0} y={yA + 36}>2-min pictures, last {SEQ} kept</text>}
        {Array.from({ length: nBlocks }, (_, i) => <rect key={i} x={x(i * SNAP_S) + 0.5} y={yA} width={Math.max(1, x(Math.min(T, (i + 1) * SNAP_S)) - x(i * SNAP_S) - 1.5)} height={h}
          fill={kept(i) ? '#E9EEF4' : '#F5F5F3'} stroke={i === blockNow ? '#26211C' : 'none'} />)}
        {other.map(t => tick(t, yA, inMemA(t), false))}
        {c2.map(t => tick(t, yA, inMemA(t), true))}
        {/* lane B: running memory */}
        <text className="lab" x={0} y={narrow ? yB - 12 : yB + 18}>Ours</text>
        {!narrow && <text x={0} y={yB + 36}>updated on every connection</text>}
        <rect x={L} y={yB} width={Math.max(0, x(now) - L)} height={h} fill="#E9EEF4" />
        {other.map(t => tick(t, yB, seen(t), false))}
        {c2.map(t => tick(t, yB, seen(t), true))}
        <line x1={x(now)} x2={x(now)} y1={yA - 8} y2={yB + h + 8} stroke="#26211C" strokeWidth={1.5} />
        <text x={Math.min(x(now) + 6, w - 60)} y={yB + h + 24} style={{ fill: '#26211C', fontWeight: 600 }}>now: {Math.floor(now / 60)} min</text>
      </svg>
      <input className="v2-range" type="range" min={SNAP_S} max={T} step={10} value={now} onChange={e => setNow(+e.target.value)} aria-label="Move the current time" />
      <div className="mem-read">
        <div><b>{countA}</b> check-ins to the controller still in the base paper approach’s memory</div>
        <div><b className="ink">{countB}</b> in ours</div>
      </div>
    </div>
  )
}

function FoldGrid({ res, ds }: { res: any; ds: any }) {
  const scen: any[] = ds.profile?.scenarios ?? []
  const folds = Object.keys(res.splits ?? {}).filter(k => k.startsWith('lofo:'))
  const role = (fold: string, sid: string) => {
    const s = res.splits?.[fold]?.tgn?.split_def
    if (!s) return ''
    return s.test?.includes(sid) ? 'test' : s.val?.includes(sid) ? 'val' : s.train?.includes(sid) ? 'train' : ''
  }
  const total = scen.reduce((a, s) => a + (s.total_records ?? 0), 0)
  return (
    <div className="foldgrid">
      <table>
        <thead><tr><th />{scen.map(s => <th key={s.scenario}>{s.scenario}</th>)}</tr></thead>
        <tbody>{folds.map(f => <tr key={f}><td>{f.slice(5)} left out</td>{scen.map(s => { const r = role(f, s.scenario); return <td key={s.scenario} className={`fg ${r}`} title={r} /> })}</tr>)}</tbody>
      </table>
      <div className="legend-row"><span><i className="fg train" />trained on</span><span><i className="fg val" />alarm line tuned on</span><span><i className="fg test" />tested on, never seen before</span></div>
      <p className="small muted">{total ? fmtN(total) : '…'} flow records in all. S07 (Sogou) is never used to choose anything.</p>
    </div>
  )
}
