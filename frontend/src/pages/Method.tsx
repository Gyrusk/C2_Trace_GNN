/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useRef, useState } from 'react'
import { fmtN, useApi } from '../api/client'
import { Reveal } from '../fx/motion'
import Model from './Model'

const SPLIT_CLR: Record<string, string> = { train: '#DCE7F3', val: '#ECEAE3', test: '#2F6FB3', auxiliary: '#F4F3EE', '': '#F4F3EE' }
const SPLIT_TXT: Record<string, string> = { train: 'Train', val: 'Tune', test: 'Test', auxiliary: 'Extra check', '': '' }

export default function Method() {
  const ds = useApi<any>('/dataset/summary')
  const res = useApi<any>('/results')
  const abl = useApi<any>('/results/ablations')
  const hist = useApi<Record<string, any[]>>('/training/history')
  const scen: any[] = ds.data?.profile?.scenarios ?? []
  const raw = scen.reduce((a, s) => a + (s.total_records ?? 0), 0)
  const kept = Object.values<any>(ds.data?.preprocess ?? {}).reduce((a, s) => a + (s.retained_events ?? 0), 0)
  const ck = Object.values<any>(ds.data?.checkpoints ?? {})
  const ckN = ck.reduce((a, s) => a + (s.checkpoints ?? 0), 0)
  const ckPos = ck.reduce((a, s) => a + (s.positive ?? 0), 0)
  const P = res.data?.tgn_model, C = P?.config

  const steps = [
    ['Raw flow logs', raw ? fmtN(raw) : '…', 'NetFlow records in 13 recordings — who connected to whom, when, how many bytes. No packet contents.'],
    ['Clean event stream', kept ? fmtN(kept) : '…', 'connections kept, ordered by the time they finished. Hosts renamed to anonymous ids.'],
    ['Temporal graph', '26', 'behaviour features per computer, each computed only from the past (tested automatically).'],
    ['TGN reads the stream', P ? fmtN(P.parameters) : '…', 'learned parameters. Every connection updates the memory of the two computers involved.'],
    ['Scored every 2 min', ckN ? fmtN(ckN) : '…', `checkpoints scored, ${ckPos ? fmtN(ckPos) : '…'} of them after an infection had started.`],
  ]

  const folds = Object.keys(res.data?.splits ?? {}).filter(k => k.startsWith('lofo:'))
  const roleOf = (fold: string, sid: string) => {
    const d = res.data?.splits?.[fold]?.tgn?.split_def
    if (!d) return ''
    return d.test?.includes(sid) ? 'test' : d.val?.includes(sid) ? 'val' : d.train?.includes(sid) ? 'train' : d.auxiliary?.includes(sid) ? 'auxiliary' : ''
  }

  const ab = Object.entries<any>(abl.data ?? {}).filter(([, a]) => a?.status === 'ok' && a.test?.host?.pr_auc_ap != null)
    .map(([k, a]) => ({ k, label: String(a.label).replace(/^TGN /, '').replace('+ MLP (full)', 'Full model'), ap: a.test.host.pr_auc_ap, det: a.test.host.detected }))
    .sort((a, b) => b.ap - a.ap)

  return (
    <div className="page">
      <div className="page-head">
        <h1>How it works</h1>
        <p className="muted">From raw network logs to a risk tier for every computer, and how we made sure the test is fair.</p>
      </div>

      <Reveal className="pipe" stagger={0.07}>
        {steps.map(([t, n, d], i) => <div className="pipe-step" key={i}><span className="pipe-i">{i + 1}</span><h3>{t}</h3><div className="num-l">{n}</div><p>{d}</p></div>)}
      </Reveal>

      <section className="sec">
        <div className="sec-head"><h2>Inside the model</h2><p>A Temporal Graph Network keeps a running memory for every computer. A small classifier reads that memory and outputs a threat score.</p></div>
        <div className="tile blue">
          <div className="arch">
            {[
              ['New connection', 'A → B at time t, with bytes, packets, duration, port', 'white'],
              ['Time encoding', `${C?.time_dim ?? '…'}-d · how long since each computer was last seen`, 'cream'],
              ['Memory update (GRU)', `${C?.memory_dim ?? '…'}-d memory per computer, updated after every connection`, 'lilac'],
              ['Attention over neighbours', `looks at the ${C?.neighbours ?? '…'} most recent contacts of the computer`, 'blush'],
              ['MLP classifier', `${C?.mlp_hidden ?? '…'} hidden units → threat score`, 'sage'],
            ].map(([h, d, c], i, a) => <div className="arch-wrap" key={i}><div className={`arch-box ${c}`}><b>{h}</b><span>{d}</span></div>{i < a.length - 1 && <span className="arch-arrow">→</span>}</div>)}
          </div>
          <div className="chips" style={{ marginTop: 22 }}>
            {P && <><span className="chip">Trained in <b>{Math.round(P.train_seconds)} s</b></span><span className="chip">Best epoch <b>{P.best_epoch}</b></span>
              <span className="chip"><b>{fmtN(P.test_events_per_second)}</b> events/s</span><span className="chip">Model file <b>{(P.bundle_bytes / 1048576).toFixed(1)} MB</b></span></>}
          </div>
        </div>
      </section>

      <section className="sec">
        <div className="sec-head"><h2>A fair test: leave one family out</h2><p>For each malware family, all its recordings are removed from training and threshold tuning. The model is then tested on that family only. Six rounds, one per family.</p></div>
        <div className="tile white">
          <div className="scroll-x">
            <table className="lofo">
              <thead><tr><th>Family left out</th>{scen.map(s => <th key={s.scenario}><span>{s.scenario}</span><small>{s.family}</small></th>)}</tr></thead>
              <tbody>{folds.map(f => <tr key={f}><td>{f.slice(5)}</td>{scen.map(s => { const r = roleOf(f, s.scenario); return <td key={s.scenario} title={SPLIT_TXT[r]} style={{ background: SPLIT_CLR[r], color: r === 'test' ? '#fff' : undefined }}>{r === 'test' ? 'Test' : r === 'val' ? 'Tune' : ''}</td> })}</tr>)}</tbody>
            </table>
          </div>
          <div className="legend-row">{['train', 'val', 'test', 'auxiliary'].map(k => <span key={k}><i style={{ background: SPLIT_CLR[k] }} />{SPLIT_TXT[k]}</span>)}</div>
          <p className="small muted" style={{ marginTop: 10 }}>Thresholds are chosen on the “Tune” recordings only. S07 (Sogou) is never used to pick anything — it is an extra check.</p>
        </div>
      </section>

      <section className="sec">
        <div className="bento b2">
          <div className="tile cream">
            <div className="tile-head"><h3>What each part contributes</h3></div>
            <p style={{ marginBottom: 18 }}>We switch off one part at a time and retrain. Score: ranking quality (average precision) on Split A test computers — higher is better.</p>
            <div className="bars">{ab.map(a => <div key={a.k} className={`bar-row ${a.k === 'full' ? 'ours' : ''}`}><span className="name">{a.label}</span><span className="track"><span className="fill" style={{ width: `${a.ap * 100}%` }} /></span><span className="val">{a.ap.toFixed(2)}</span></div>)}</div>
            <p className="small" style={{ marginTop: 16 }}>Honest reading: with only 20 infected test computers, differences under ~0.1 are within noise. Removing the per-computer behaviour features hurts most.</p>
          </div>
          <div className="tile lilac">
            <div className="tile-head"><h3>Training the TGN</h3></div>
            <p style={{ marginBottom: 12 }}>Ranking quality on training data (dashed) and on held-back tuning data (solid) per epoch. Training stops when tuning stops improving.</p>
            {hist.data?.tgn?.length ? <Curve rows={hist.data.tgn} /> : <p className="muted">No training history.</p>}
          </div>
        </div>
      </section>

      <details className="more" style={{ marginTop: 48 }}><summary>Full technical details (features, calibration, training curves of all models)</summary><div className="more-body"><Model /></div></details>
    </div>
  )
}

function Curve({ rows }: { rows: any[] }) {
  const ref = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(480)
  useEffect(() => { const ro = new ResizeObserver(([e]) => setW(Math.max(260, e.contentRect.width))); if (ref.current) ro.observe(ref.current); return () => ro.disconnect() }, [])
  const H = 230, L = 40, B = 30, T = 10, R = 10
  const vals = rows.flatMap(r => [r.val_ap, r.train_ap]).filter((v: any) => v != null)
  const lo = Math.max(0, Math.floor(Math.min(...vals) * 10) / 10), hi = 1
  const x = (i: number) => L + (rows.length === 1 ? 0 : (i / (rows.length - 1)) * (w - L - R))
  const y = (v: number) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B)
  const path = (k: string) => rows.map((r, i) => `${i ? 'L' : 'M'}${x(i)} ${y(r[k])}`).join(' ')
  const best = rows.reduce((b, r, i) => (r.val_ap > rows[b].val_ap ? i : b), 0)
  return (
    <div ref={ref} className="fig-card" style={{ padding: 12 }}>
      <svg width={w - 24} height={H} viewBox={`0 0 ${w - 24} ${H}`} className="rhythm">
        {[lo, (lo + hi) / 2, hi].map(v => <g key={v}><line x1={L} x2={w - 24 - R} y1={y(v)} y2={y(v)} stroke="#EEE9E0" /><text x={L - 6} y={y(v) + 4} textAnchor="end">{v.toFixed(2)}</text></g>)}
        {rows.map((r, i) => <text key={i} x={x(i)} y={H - 8} textAnchor="middle">{r.epoch}</text>)}
        <path d={path('train_ap')} fill="none" stroke="#9C93C9" strokeWidth={2} strokeDasharray="5 4" />
        <path d={path('val_ap')} fill="none" stroke="#2F6FB3" strokeWidth={2.5} />
        <circle cx={x(best)} cy={y(rows[best].val_ap)} r={5} fill="#2F6FB3" />
        <text x={x(best)} y={y(rows[best].val_ap) - 10} textAnchor="middle" style={{ fill: '#2F6FB3', fontWeight: 600 }}>kept: epoch {rows[best].epoch}</text>
      </svg>
    </div>
  )
}
