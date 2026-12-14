/* eslint-disable @typescript-eslint/no-explicit-any */
import { useState } from 'react'
import { fmtDur, MODEL_LABEL, MODEL_ORDER, useApi } from '../api/client'
import { ErrorBox, Loading, Seg } from '../components/common'
import { CountUp, Reveal, SplitHeading } from '../fx/motion'
import Model from './Model'
import Research from './Research'
import ResultsDetail, { COLORS } from './ResultsDetail'

const frac = (s?: string) => { const [a, b] = (s ?? '0/0').split('/').map(Number); return [a || 0, b || 0] }
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null }
const SHORT: Record<string, string> = { tgn: 'TGN + MLP (ours)', sage_lstm: 'GraphSAGE + LSTM', sage_static: 'Static GraphSAGE', rf: 'Random Forest', mlp_flow: 'Flow MLP' }
const WHAT: Record<string, string> = {
  tgn: 'Graph network with memory: learns from the timed sequence of conversations.',
  sage_lstm: 'Graph snapshots every 2 min, read in sequence by an LSTM.',
  sage_static: 'One graph snapshot at a time, no memory of the past.',
  rf: 'Classic machine learning on hand-made behaviour features.',
  mlp_flow: 'Looks at single connections only, no graph, no history.',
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

export default function Results() {
  const res = useApi<any>('/results')
  const lofo = useApi<any>('/results/lofo')
  const [view, setView] = useState<'lofo' | 'config_a' | 'config_b'>('lofo')
  if (res.isLoading || lofo.isLoading) return <div className="page"><Loading h={400} /></div>
  if (res.error) return <div className="page"><ErrorBox error={res.error} what="No results yet" /></div>
  const rows: Record<string, Row | null> = Object.fromEntries(MODEL_ORDER.map(m => [m, view === 'lofo' ? fromLofo(lofo.data?.[m]) : fromSplit(res.data.splits?.[view]?.[m])]))
  const fams = Object.keys(lofo.data?.tgn?.folds ?? {})
  const t = rows.tgn
  return (
    <div className="page" style={{ maxWidth: 1240 }}>
      <div style={{ margin: '24px 0 28px' }}>
        <span className="eyebrow">Results</span>
        <SplitHeading>How well does it work?</SplitHeading>
        <p className="muted" style={{ fontSize: 17, maxWidth: 760, marginTop: 12 }}>We judge each computer as a whole: did the model ever raise a red alert for it? Five models get exactly the same data and the same alert rule, and every test uses recordings the model never trained on.</p>
      </div>

      <div className="row" style={{ marginBottom: 18 }}>
        <Seg value={view} onChange={setView} label="Test" options={[{ v: 'lofo', l: 'Unseen malware families' }, { v: 'config_a', l: 'Split A' }, { v: 'config_b', l: 'Split B (reversed)' }]} />
        <span className="muted small">{view === 'lofo' ? 'Main test: each family is left out of training, then tested (6 rounds, summed).' : view === 'config_a' ? 'Train on 3 recordings, test on 7 others.' : 'Train on 5 recordings, test on 5 others.'}</span>
      </div>

      <Reveal className="score-grid" stagger={0.08} key={view}>
        {MODEL_ORDER.map(m => { const r = rows[m]; return (
          <div key={m} className={`score-card ${m === 'tgn' ? 'main' : ''}`}>
            <div className="model"><span className="sw" style={{ background: COLORS[m] }} />{SHORT[m]}</div>
            {r ? <>
              <div className="big-num" style={{ fontSize: 40 }}><CountUp to={r.tp} />/{r.pos}</div>
              <div className="big-label" style={{ marginTop: 4, marginBottom: 12 }}>infected computers caught</div>
              <div className="kv"><span>False alarms</span><b>{r.fp}/{r.neg}</b></div>
              <div className="kv"><span>Time to red alert</span><b>{fmtDur(r.delay)}</b></div>
              <div className="kv"><span>{view === 'lofo' ? 'Ranking quality (AP)' : 'Host PR-AUC'}</span><b>{r.ap == null ? '—' : r.ap.toFixed(2)}</b></div>
              <p className="small muted" style={{ marginTop: 10, marginBottom: 0 }}>{WHAT[m]}</p>
            </> : <p className="muted">Not evaluated</p>}
          </div>) })}
      </Reveal>

      {view === 'lofo' && fams.length > 0 && <Reveal className="panel section" style={{ padding: 24 }}>
        <h2 style={{ marginBottom: 6 }}>Family by family</h2>
        <p className="muted" style={{ marginBottom: 16 }}>Infected computers caught when that family was completely unseen during training. Greener = more caught.</p>
        <div className="table-wrap"><table className="t fam-table"><thead><tr><th>Model</th>{fams.map(f => <th key={f} className="num">{f}</th>)}</tr></thead>
          <tbody>{MODEL_ORDER.map(m => <tr key={m}><td style={{ fontWeight: m === 'tgn' ? 700 : 500 }}><span className="dot" style={{ background: COLORS[m], marginRight: 8 }} />{SHORT[m]}</td>
            {fams.map(f => { const v = rows[m]?.cells[f]; const [a, b] = frac(v); const p = b ? a / b : 0
              return <td key={f} className="num"><span className="heat" style={{ background: v ? `color-mix(in srgb, #8ED8BE ${Math.round(p * 100)}%, #FFE3D3)` : 'transparent' }}>{v ?? '—'}</span></td> })}</tr>)}</tbody></table></div>
      </Reveal>}

      <Reveal className="section"><div className="honest" style={{ marginTop: 0 }}>
        <b>In plain words.</b> {t ? <>Our TGN caught {t.tp} of {t.pos} infected computers with {t.fp} false alarms out of {t.neg} normal ones{view === 'lofo' ? ' on malware families it had never seen' : ''}. </> : null}
        The Random Forest baseline is equally strong or stronger on this small dataset, and the graph models (TGN and GraphSAGE) clearly beat the flow-only MLP — so the <i>behaviour over time</i> is what matters.
        Neris was the hardest family: the model ranked its bots correctly but its strict red threshold fired late or not at all.
      </div></Reveal>

      <h2 className="section" style={{ marginBottom: 4 }}>For examiners</h2>
      <p className="muted">Every detailed number, curve and design choice — folded away so the main page stays simple.</p>
      <details className="more"><summary>All metrics, curves, detection timing, efficiency and ablations</summary><div className="more-body"><ResultsDetail /></div></details>
      <details className="more"><summary>Model architecture, training curves and calibration</summary><div className="more-body"><Model /></div></details>
      <details className="more"><summary>Background, literature, research questions and limitations</summary><div className="more-body"><Research /></div></details>
      <p className="small muted" style={{ marginTop: 18 }}>{MODEL_LABEL.tgn}: all numbers above are read from the evaluation files produced by the training scripts.</p>
    </div>
  )
}
