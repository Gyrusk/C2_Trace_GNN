import { useEffect, useRef, useState } from 'react'
import { useApi, V2_MODELS, V2_NAME, V2_SUB, type AlertHost, type Alerts, type AlertTally } from '../api/client'
import { ErrorBox, Loading, Seg } from '../components/common'

const ALL = ['tgn', 'sage_lstm', 'rf', 'sage_static', 'mlp_flow']
const ALL_NAME: Record<string, string> = { ...V2_NAME, sage_static: 'Static GraphSAGE', mlp_flow: 'Flow-only MLP' }

/* One table: all five models on the same unseen-family test, both alarm rules. */
function FullMetrics() {
  const q = useApi<Record<string, Alerts>>(`/results/alerts?models=${ALL.join(',')}`)
  const lofo = useApi<Record<string, { ckpt_ap?: { mean: number } }>>('/results/lofo')
  if (!q.data) return <Loading h={160} />
  const f = (t: AlertTally) => `${t.caught}/${t.infected}`, fa = (t: AlertTally) => `${t.false_alarms}/${t.normal}`
  return (
    <div className="scroll-x">
      <table className="full">
        <thead>
          <tr><th rowSpan={2}>Model</th><th colSpan={3}>Normal alarm line</th><th colSpan={3}>Confirmation rule</th><th rowSpan={2}>Ranking quality</th></tr>
          <tr><th>caught</th><th>false alarms</th><th>typical alert</th><th>caught</th><th>false alarms</th><th>typical alert</th></tr>
        </thead>
        <tbody>{ALL.filter(m => q.data[m]).map(m => { const a = q.data[m]; return (
          <tr key={m} className={m === 'tgn' ? 'ours' : ''}>
            <td>{ALL_NAME[m]}</td>
            <td>{f(a.normal_rule)}</td><td>{fa(a.normal_rule)}</td><td>{mins(a.normal_rule.median_min)}</td>
            <td>{f(a.confirm_rule)}</td><td>{fa(a.confirm_rule)}</td><td>{mins(a.confirm_rule.median_min)}</td>
            <td>{lofo.data?.[m]?.ckpt_ap?.mean?.toFixed(2) ?? '—'}</td>
          </tr>) })}</tbody>
      </table>
      <p className="small muted" style={{ marginTop: 10 }}>All six unseen-family rounds pooled: 34 infected and 35 normal computers. Typical alert = median time from infection to alarm. Ranking quality = average precision of the 2-minute scores (1 is perfect).</p>
    </div>
  )
}

type Rule = 'confirm' | 'normal'
type KSel = 'val' | '1' | '2' | '3' | '4' | '5'
const FAMS = ['Neris', 'Rbot', 'Virut', 'DonBot/Menti', 'Murlo', 'NSIS.ay']
const mins = (m: number | null | undefined) => m == null ? '—' : m < 1.5 ? `${Math.round(m * 60)} s` : m < 90 ? `${m.toFixed(m < 10 ? 1 : 0)} min` : `${(m / 60).toFixed(1)} h`

/* alarm time (minutes after infection began, or after the computer was first scored) for one computer under a rule */
const alarm = (h: AlertHost, rule: Rule, k: KSel) => rule === 'normal' ? h.normal_min : h.confirm_min[(k === 'val' ? h.k_val : +k) - 1]
const tallyOf = (a: Alerts, rule: Rule, k: KSel): AlertTally => rule === 'normal' ? a.normal_rule : k === 'val' ? a.confirm_rule : a.confirm_by_k[k]

/* Tab 4. The question: on families it never saw, which bots did each model catch, and when? One line per computer answers it. */
export default function Results() {
  const q = useApi<Record<string, Alerts>>('/results/alerts?models=tgn,sage_lstm,rf')
  const [rule, setRule] = useState<Rule>('confirm')
  const [k, setK] = useState<KSel>('val')
  if (q.isLoading) return <div className="wrap v2"><Loading h={400} /></div>
  if (q.error || !q.data?.tgn) return <div className="wrap v2"><ErrorBox error={q.error} what="No results yet" /></div>
  const A = q.data
  const models = V2_MODELS.filter(m => A[m])
  const T = Object.fromEntries(models.map(m => [m, tallyOf(A[m], rule, k)])) as Record<string, AlertTally>
  const o = T.tgn, b = T.sage_lstm, rf = T.rf
  const asTested = rule === 'confirm' && k === 'val'

  return (
    <div className="wrap v2">
      <section className="v2-hero tight">
        <h1 className="poster mid">
          {o.caught} of {o.infected} bots caught.{' '}<br />
          {b && <span className="soft">Snapshot GNN: {b.caught}.</span>}
        </h1>
        <div className="v2-hero-side">
          <p>Each model was tested on malware families it had never seen, in six rounds. {asTested
            ? <>Here an alarm needs the computer to stay suspicious for several checks in a row; how many was chosen on tuning recordings only, never on the test.</>
            : rule === 'normal' ? <>Here the alarm goes off the first time a computer’s score crosses the red line.</>
              : <>What-if: every round uses {k} check{k === '1' ? '' : 's'} in a row. This was not tuned; it shows how the numbers move.</>}</p>
        </div>
      </section>

      <div className="rule-bar">
        <Seg value={rule} onChange={setRule} label="Alarm rule" options={[{ v: 'confirm', l: 'Confirmation rule (ours)' }, { v: 'normal', l: 'Normal alarm line' }]} />
        {rule === 'confirm' && <div className="k-pick"><span className="small muted">checks in a row</span>
          <Seg value={k} onChange={setK} label="Checks in a row" options={[{ v: 'val', l: 'as tuned' }, ...(['1', '2', '3', '4', '5'] as const).map(v => ({ v, l: v }))]} /></div>}
      </div>

      <div className="board">
        {models.map(m => { const t = T[m]; return (
          <div key={m} className={`board-col ${m}`}>
            <div className="board-name"><Glyph m={m} /> {V2_NAME[m]}<small>{V2_SUB[m]}</small></div>
            <div className="board-big">{t.caught}<small>/{t.infected}</small></div>
            <div className="board-lab">infected caught</div>
            <div className={`board-mid ${t.false_alarms ? 'fa' : ''}`}>{t.false_alarms}<small>/{t.normal}</small></div>
            <div className="board-lab">normal computers wrongly flagged</div>
            <div className="board-small mono">typical alert {mins(t.median_min)} after infection</div>
          </div>) })}
      </div>

      <section className="v2-sec">
        <h2>Every infected computer, one line</h2>
        <p className="lede">A line starts when the infection began. A mark shows when that model raised the alarm. No mark: missed.</p>
        <Lines A={A} models={models} rule={rule} k={k} />
      </section>

      <section className="v2-sec">
        <h2>Every normal computer, one square</h2>
        <p className="lede">Red: the model raised an alarm on a computer that was not infected.</p>
        <NormalGrid A={A} models={models} rule={rule} k={k} />
      </section>

      <section className="v2-sec honest">
        <h2>What these numbers do not say</h2>
        <ul>
          {rf && <li>With the normal alarm line, Random Forest catches more ({A.rf.normal_rule.caught}/{A.rf.normal_rule.infected}) than ours ({A.tgn.normal_rule.caught}/{A.tgn.normal_rule.infected}). Ours leads only with the confirmation rule.</li>}
          <li>The confirmation rule costs time: our typical alert moves from {mins(A.tgn.normal_rule.median_min)} to {mins(A.tgn.confirm_rule.median_min)} after infection.</li>
          <li>Our model ranks bots above normal computers almost perfectly; most misses come from an alarm line tuned on other families being too strict for the new one.</li>
          <li>Small test set: 34 infected and 35 normal computers. A difference of one or two computers is within noise.</li>
        </ul>
      </section>

      <details className="more" style={{ marginTop: 32 }}><summary>Full metrics</summary><div className="more-body"><FullMetrics /></div></details>
    </div>
  )
}

function Glyph({ m, size = 12 }: { m: string; size?: number }) {
  const s = size, r = s / 2
  return <svg width={s} height={s} viewBox={`0 0 ${s} ${s}`} aria-hidden="true" style={{ verticalAlign: '-1px' }}>
    {m === 'tgn' ? <circle cx={r} cy={r} r={r - 0.5} fill="#2F6FB3" /> : m === 'sage_lstm' ? <circle cx={r} cy={r} r={r - 1.5} fill="#fff" stroke="#26211C" strokeWidth={1.8} />
      : <rect x={1.5} y={1.5} width={s - 3} height={s - 3} fill="#A39C92" />}
  </svg>
}

function Lines({ A, models, rule, k }: { A: Record<string, Alerts>; models: readonly string[]; rule: Rule; k: KSel }) {
  const box = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(1000)
  const [hover, setHover] = useState<string | null>(null)
  useEffect(() => { const ro = new ResizeObserver(([e]) => setW(Math.max(300, Math.floor(e.contentRect.width)))); if (box.current) ro.observe(box.current); return () => ro.disconnect() }, [])
  const inf = A.tgn.hosts.filter(h => h.infected)
  const byModel = Object.fromEntries(models.map(m => [m, new Map(A[m].hosts.map(h => [`${h.family}|${h.id}`, h]))]))
  const narrow = w < 640
  const L = narrow ? 0 : 118, R = 10, W = w - L - R
  const MAX = 240
  const x = (m: number) => L + (Math.log1p(Math.min(m, MAX)) / Math.log1p(MAX)) * W
  const rowH = 13, famGap = narrow ? 22 : 12
  let y = 26
  const rows: { h: AlertHost; y: number }[] = [], heads: { f: string; y: number; n: number }[] = []
  for (const f of FAMS) {
    const hs = inf.filter(h => h.family === f)
    if (!hs.length) continue
    if (narrow) y += 12
    heads.push({ f, y, n: hs.length })
    for (const h of hs) { rows.push({ h, y }); y += rowH }
    y += famGap
  }
  const H = y + 14
  const ticks = [0, 1, 2, 5, 15, 30, 60, 120, 240]
  const off = { tgn: -3, sage_lstm: 0, rf: 3 } as Record<string, number>
  const hv = hover ? rows.find(r => `${r.h.family}|${r.h.id}` === hover) : null
  return (
    <div ref={box} className="v2-fig lines">
      <svg width={w} height={H} viewBox={`0 0 ${w} ${H}`} className="rhythm" role="img" aria-label="One line per infected computer with each model's alarm time">
        {ticks.map(t => <g key={t}><line x1={x(t)} x2={x(t)} y1={18} y2={H - 16} stroke="#EFEDE8" /><text x={x(t)} y={12} textAnchor="middle">{t === 0 ? 'infection' : t < 60 ? `${t} min` : `${t / 60} h`}</text></g>)}
        {heads.map(hd => narrow
          ? <text key={hd.f} className="lab" x={0} y={hd.y - 5}>{hd.f}</text>
          : <text key={hd.f} className="lab" x={0} y={hd.y + 8}>{hd.f}<tspan className="famn" dx={6}>{hd.n}</tspan></text>)}
        {rows.map(({ h, y: ry }) => {
          const key = `${h.family}|${h.id}`
          const caughtBy = models.filter(m => alarm(byModel[m].get(key) ?? h, rule, k) != null)
          return <g key={key} onMouseEnter={() => setHover(key)} onMouseLeave={() => setHover(null)}>
            <rect x={L} y={ry} width={W} height={rowH} fill={hover === key ? '#F4F6F9' : 'transparent'} />
            <line x1={x(0)} x2={x(h.span_min)} y1={ry + rowH / 2} y2={ry + rowH / 2} stroke={caughtBy.length ? '#CFCAC1' : '#E3B9B1'} strokeWidth={1.5} />
            {models.map(m => { const hm = byModel[m].get(key); const t = hm ? alarm(hm, rule, k) : null; if (t == null) return null
              const cx = x(Math.max(0, t)), cy = ry + rowH / 2 + off[m]
              return m === 'tgn' ? <circle key={m} cx={cx} cy={cy} r={4.2} fill="#2F6FB3" />
                : m === 'sage_lstm' ? <circle key={m} cx={cx} cy={cy} r={3.6} fill="#fff" stroke="#26211C" strokeWidth={1.5} />
                  : <rect key={m} x={cx - 3} y={cy - 3} width={6} height={6} fill="#A39C92" /> })}
          </g>
        })}
      </svg>
      <div className="lines-foot">
        <span className="legend">{models.map(m => <span key={m}><Glyph m={m} /> {V2_NAME[m]}</span>)}<span><i className="missline" /> missed by all three</span></span>
        <span className="mono small">{hv ? `${hv.h.id} · ${hv.h.family} · ${models.map(m => { const t = alarm(byModel[m].get(`${hv.h.family}|${hv.h.id}`) ?? hv.h, rule, k); return `${V2_NAME[m]}: ${t == null ? 'missed' : mins(t)}` }).join(' · ')}` : 'Point at a line for the exact times.'}</span>
      </div>
    </div>
  )
}

function NormalGrid({ A, models, rule, k }: { A: Record<string, Alerts>; models: readonly string[]; rule: Rule; k: KSel }) {
  const nor = A.tgn.hosts.filter(h => !h.infected)
  return (
    <div className="ngrid">
      {models.map(m => { const map = new Map(A[m].hosts.map(h => [`${h.family}|${h.id}`, h])); const fa = nor.filter(h => { const hm = map.get(`${h.family}|${h.id}`); return hm && alarm(hm, rule, k) != null }).length
        return <div key={m} className="ngrid-row">
          <span className="ngrid-name"><Glyph m={m} /> {V2_NAME[m]}</span>
          <span className="sq-row">{nor.map(h => { const hm = map.get(`${h.family}|${h.id}`); const bad = hm && alarm(hm, rule, k) != null
            return <i key={`${h.family}|${h.id}`} className={`sq ${bad ? 'bad' : ''}`} title={`${h.id} (${h.family} round): ${bad ? 'false alarm' : 'correctly left alone'}`} /> })}</span>
          <span className="ngrid-n mono">{fa} false alarm{fa === 1 ? '' : 's'}</span>
        </div> })}
    </div>
  )
}
