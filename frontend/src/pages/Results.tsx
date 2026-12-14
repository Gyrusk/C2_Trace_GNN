/* eslint-disable @typescript-eslint/no-explicit-any */
import { useState } from 'react'
import { fmtDur, MODEL_ORDER, useApi } from '../api/client'
import { ErrorBox, Loading, Seg } from '../components/common'
import { CountUp, Reveal } from '../fx/motion'
import Research from './Research'
import ResultsDetail from './ResultsDetail'

const frac = (s?: string) => { const [a, b] = (s ?? '0/0').split('/').map(Number); return [a || 0, b || 0] }
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null }
const SHORT: Record<string, string> = { tgn: 'TGN + MLP (ours)', sage_lstm: 'GraphSAGE + LSTM', sage_static: 'Static GraphSAGE', rf: 'Random Forest', mlp_flow: 'Flow-only MLP' }
const WHAT: Record<string, string> = {
  tgn: 'Graph with memory over the timed stream of connections.',
  sage_lstm: 'Graph snapshots every 2 min, read in sequence.',
  sage_static: 'One graph snapshot, no memory of the past.',
  rf: 'Classic ML on hand-made behaviour features.',
  mlp_flow: 'Single connections only, no graph, no history.',
}

interface Row { tp: number; pos: number; fp: number; neg: number; delay: number | null; ap: number | null; cells: Record<string, string> }

function fromLofo(L: any): Row | null {
  if (!L?.folds) return null
  let tp = 0, pos = 0, fp = 0, neg = 0; const cells: Record<string, string> = {}; const d: number[] = []
  for (const [f, v] of Object.entries<any>(L.folds)) {
    if (v.status !== 'ok') continue
    const [a, b] = frac(v.detected), [c, e] = frac(v.false_positive_hosts)
    tp += a; pos += b; fp += c; neg += e; cells[f] = v.detected
    if (v.median_delay_malicious_s != null) d.push(v.median_delay_malicious_s)
  }
  return { tp, pos, fp, neg, delay: median(d), ap: L.ckpt_ap?.mean ?? null, cells }
}
function fromSplit(r: any): Row | null {
  if (r?.status !== 'ok') return null
  const h = r.test.host
  return { tp: h.tp, pos: h.positives, fp: h.fp, neg: h.negatives, delay: r.test.timing.delay_malicious_s.median, ap: h.pr_auc_ap, cells: {} }
}

function Bars({ rows, val, fmt, max = 1, note }: { rows: Record<string, Row | null>; val: (r: Row) => number | null; fmt: (r: Row) => string; max?: number; note: string }) {
  return (
    <div>
      <div className="bars">{MODEL_ORDER.map(m => { const r = rows[m]; const v = r ? val(r) : null; return (
        <div key={m} className={`bar-row ${m === 'tgn' ? 'ours' : ''}`}><span className="name">{SHORT[m]}</span>
          <span className="track"><span className="fill" style={{ width: v == null ? 0 : `${Math.min(100, (v / max) * 100)}%` }} /></span>
          <span className="val">{r ? fmt(r) : '—'}</span></div>) })}</div>
      <p className="small" style={{ marginTop: 14, marginBottom: 0 }}>{note}</p>
    </div>
  )
}

export default function Results() {
  const res = useApi<any>('/results')
  const lofo = useApi<any>('/results/lofo')
  const [view, setView] = useState<'lofo' | 'config_a' | 'config_b'>('lofo')
  if (res.isLoading || lofo.isLoading) return <div className="page"><Loading h={400} /></div>
  if (res.error) return <div className="page"><ErrorBox error={res.error} what="No results yet" /></div>
  const rows: Record<string, Row | null> = Object.fromEntries(MODEL_ORDER.map(m => [m, view === 'lofo' ? fromLofo(lofo.data?.[m]) : fromSplit(res.data.splits?.[view]?.[m])]))
  const fams = Object.keys(lofo.data?.tgn?.folds ?? {})
  const t = rows.tgn, rf = rows.rf
  const maxDelay = Math.max(...MODEL_ORDER.map(m => rows[m]?.delay ?? 0), 1)
  return (
    <div className="page">
      <div className="page-head">
        <h1>How well does it work?</h1>
        <p className="muted">Each computer is judged as a whole: did the model ever raise a red alert for it? Five models, same data, same alert rule, and every test uses recordings the model never trained on.</p>
        <Seg value={view} onChange={setView} label="Test" options={[{ v: 'lofo', l: 'Unseen families' }, { v: 'config_a', l: 'Split A' }, { v: 'config_b', l: 'Split B' }]} />
        <span className="muted small">{view === 'lofo' ? 'Main test: each family left out of training, then tested — 6 rounds, summed.' : view === 'config_a' ? 'Train on 3 recordings, test on 7 others.' : 'Reversed: train on 5 recordings, test on 5 others.'}</span>
      </div>

      {t && <div className="tile blue headline" key={view}>
        <div><div className="num-xl"><CountUp to={t.tp} />/{t.pos}</div><p>infected computers caught by our TGN</p></div>
        <div><div className="num-xl"><CountUp to={t.fp} />/{t.neg}</div><p>normal computers wrongly flagged</p></div>
        <div><div className="num-xl">{fmtDur(t.delay)}</div><p>typical time from first malicious connection to red alert</p></div>
        <div><div className="num-xl">{t.ap == null ? '—' : t.ap.toFixed(2)}</div><p>{view === 'lofo' ? 'ranking quality per 2-min checkpoint (AP, 1 = perfect)' : 'ranking quality per computer (PR-AUC, 1 = perfect)'}</p></div>
      </div>}

      <Reveal className="bento b2" style={{ marginTop: 16 }} key={'b' + view}>
        <div className="tile white"><div className="tile-head"><h3>Infected computers caught</h3></div>
          <Bars rows={rows} val={r => r.pos ? r.tp / r.pos : null} fmt={r => `${r.tp}/${r.pos}`} note="Longer is better." /></div>
        <div className="tile white"><div className="tile-head"><h3>False alarms on normal computers</h3></div>
          <Bars rows={rows} val={r => r.neg ? r.fp / r.neg : null} fmt={r => `${r.fp}/${r.neg}`} max={0.5} note="Shorter is better. Axis ends at 50%." /></div>
        <div className="tile white"><div className="tile-head"><h3>Ranking quality</h3></div>
          <Bars rows={rows} val={r => r.ap} fmt={r => r.ap == null ? '—' : r.ap.toFixed(2)} note="How well infected computers are ranked above normal ones, independent of the alert threshold. Longer is better." /></div>
        <div className="tile white"><div className="tile-head"><h3>Time to red alert</h3></div>
          <Bars rows={rows} val={r => r.delay} fmt={r => fmtDur(r.delay)} max={maxDelay} note="Median over caught computers. Shorter is better." /></div>
      </Reveal>

      {view === 'lofo' && fams.length > 0 && <section className="sec">
        <div className="sec-head"><h2>Family by family</h2><p>Infected computers caught when that family was completely unseen during training.</p></div>
        <div className="tile white"><div className="scroll-x"><table className="t fam-table"><thead><tr><th>Model</th>{fams.map(f => <th key={f} className="num">{f}</th>)}</tr></thead>
          <tbody>{MODEL_ORDER.map(m => <tr key={m}><td style={{ fontWeight: m === 'tgn' ? 700 : 500 }}>{SHORT[m]}<div className="small muted" style={{ fontWeight: 400 }}>{WHAT[m]}</div></td>
            {fams.map(f => { const v = rows[m]?.cells[f]; const [a, b] = frac(v); const p = b ? a / b : 0
              return <td key={f} className="num"><span className="heat" style={{ background: v ? `color-mix(in srgb, #9CC3EC ${Math.round(p * 100)}%, #ECEAE3)` : 'transparent' }}>{v ?? '—'}</span></td> })}</tr>)}</tbody></table></div>
          <p className="small muted" style={{ marginTop: 12 }}>Darker blue = more caught.</p></div>
      </section>}

      <section className="sec">
        <div className="bento b2">
          <div className="tile blush"><div className="tile-head"><h3>In plain words</h3></div>
            <p>{t ? <>Our TGN caught {t.tp} of {t.pos} infected computers with {t.fp} false alarms out of {t.neg} normal ones{view === 'lofo' ? ' on families it had never seen' : ''}. </> : null}
              {rf ? <>The Random Forest on our hand-made behaviour features did as well or better ({rf.tp}/{rf.pos}, {rf.fp}/{rf.neg}) — on a dataset this small, good features matter as much as the model. </> : null}
              Both behaviour-based approaches clearly beat the flow-only MLP, which sees each connection in isolation.</p></div>
          <div className="tile sage"><div className="tile-head"><h3>Where it struggles</h3></div>
            <p>Neris was the hardest family: its bots were ranked correctly (high ranking quality) but the strict red threshold fired late or not at all. Murlo’s recording produced the most false alarms. With 35 infected computers in total, every rate here has wide error bars — the detailed view shows 95% intervals.</p></div>
        </div>
      </section>

      <section className="sec">
        <div className="sec-head"><h2>For examiners</h2><p>Every metric, curve and design choice, folded away.</p></div>
        <details className="more"><summary>All metrics, confidence intervals, detection timing, efficiency and ablations</summary><div className="more-body"><ResultsDetail /></div></details>
        <details className="more"><summary>Background, literature, research questions and limitations</summary><div className="more-body"><Research /></div></details>
      </section>
    </div>
  )
}
