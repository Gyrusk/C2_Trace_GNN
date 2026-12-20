/* eslint-disable @typescript-eslint/no-explicit-any */
import { fmtDur, MODEL_ORDER, useApi } from '../api/client'
import { ErrorBox, Loading } from '../components/common'
import { Reveal } from '../fx/motion'
import ResultsDetail from './ResultsDetail'

const frac = (s?: string) => { const [a, b] = (s ?? '0/0').split('/').map(Number); return [a || 0, b || 0] }
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null }
const SHORT: Record<string, string> = { tgn: 'TGN (ours)', sage_lstm: 'GraphSAGE + LSTM', sage_static: 'Static GraphSAGE', rf: 'Random Forest', mlp_flow: 'Flow-only MLP' }

interface Row { tp: number; pos: number; fp: number; neg: number; delay: number | null; folds: [string, any][] }

function summarise(L: any): Row | null {
  if (!L?.folds) return null
  let tp = 0, pos = 0, fp = 0, neg = 0; const d: number[] = []
  const folds = Object.entries<any>(L.folds).filter(([, v]) => v.status === 'ok')
  for (const [, v] of folds) {
    const [a, b] = frac(v.detected), [c, e] = frac(v.false_positive_hosts)
    tp += a; pos += b; fp += c; neg += e
    if (v.median_delay_malicious_s != null) d.push(v.median_delay_malicious_s)
  }
  return { tp, pos, fp, neg, delay: median(d), folds }
}

function Bars({ rows, val, fmt, max = 1, title, note }: { rows: Record<string, Row | null>; val: (r: Row) => number; fmt: (r: Row) => string; max?: number; title: string; note: string }) {
  return (
    <div className="tile white">
      <div className="tile-head"><h3>{title}</h3><span className="small muted">{note}</span></div>
      <div className="bars">{MODEL_ORDER.map(m => { const r = rows[m]; return (
        <div key={m} className={`bar-row ${m === 'tgn' ? 'ours' : ''}`}><span className="name">{SHORT[m]}</span>
          <span className="track"><span className="fill" style={{ width: r ? `${Math.min(100, (val(r) / max) * 100)}%` : 0 }} /></span>
          <span className="val">{r ? fmt(r) : '—'}</span></div>) })}</div>
    </div>
  )
}

/* Tab 3: the main test only (malware families the model never saw), in three numbers and one comparison. */
export default function Results() {
  const lofo = useApi<any>('/results/lofo')
  if (lofo.isLoading) return <div className="page"><Loading h={400} /></div>
  if (lofo.error) return <div className="page"><ErrorBox error={lofo.error} what="No results yet" /></div>
  const rows: Record<string, Row | null> = Object.fromEntries(MODEL_ORDER.map(m => [m, summarise(lofo.data?.[m])]))
  const t = rows.tgn, rf = rows.rf
  // the family the TGN found hardest, with its ranking quality, for the honest takeaway
  const worst = t?.folds.map(([f, v]) => ({ f, v, rate: frac(v.detected)[0] / Math.max(1, frac(v.detected)[1]) })).sort((a, b) => a.rate - b.rate)[0]
  return (
    <div className="page">
      <div className="page-head">
        <h1>How well does it work?</h1>
        <p className="muted">Tested on malware families the model had never seen during training.</p>
      </div>

      {t && <div className="tile blue headline h3">
        <div><div className="num-xl">{t.tp}/{t.pos}</div><p>infected computers caught</p></div>
        <div><div className="num-xl">{t.fp}/{t.neg}</div><p>normal computers wrongly flagged</p></div>
        <div><div className="num-xl">{fmtDur(t.delay)}</div><p>typical time to the red alert</p></div>
      </div>}

      <Reveal className="bento b2" style={{ marginTop: 16 }}>
        <Bars rows={rows} title="Infected caught" note="higher is better" val={r => r.pos ? r.tp / r.pos : 0} fmt={r => `${r.tp}/${r.pos}`} />
        <Bars rows={rows} title="False alarms" note="lower is better" max={0.5} val={r => r.neg ? r.fp / r.neg : 0} fmt={r => `${r.fp}/${r.neg}`} />
      </Reveal>

      {t && rf && <div className="tile white takeaway">
        <h3>The honest takeaway</h3>
        <ul>
          <li>Models that remember each computer’s history clearly beat the one that judges single connections ({rows.mlp_flow ? `${rows.mlp_flow.tp}/${rows.mlp_flow.pos}` : '—'}).</li>
          <li>On this small dataset a Random Forest on our behaviour features did best ({rf.tp}/{rf.pos}).</li>
          {worst && worst.rate < 1 && <li>Most of our misses were {worst.f} bots ({worst.v.detected} caught). The model ranked them correctly (quality {worst.v.ckpt_ap?.toFixed(2)} of 1), but the alarm line, set on other families, was too strict.</li>}
        </ul>
      </div>}

      <details className="more" style={{ marginTop: 40 }}><summary>Full metrics for examiners</summary><div className="more-body"><ResultsDetail /></div></details>
    </div>
  )
}
