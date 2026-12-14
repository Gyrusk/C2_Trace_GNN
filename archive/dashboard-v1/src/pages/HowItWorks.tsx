import { useMemo, useState } from 'react'
import { fmtBytes, fmtDur, fmtN, fmtTs, useApi, type GraphResp, type HostDetail, type HostTimeline } from '../api/client'
import { ScoreChart } from '../charts/Charts'
import { Loading, Panel, TierTag, useUi } from '../components/common'
import NetworkGraph from '../graph/NetworkGraph'

export default function HowItWorks() {
  const { scenario, showTruth } = useUi()
  const hosts = useApi<{ items: { id: string; tier: string | null; connections: number }[] }>(`/hosts?scenario=${scenario}&scope=scored&page_size=50`)
  const host = useMemo(() => hosts.data?.items.find(h => h.tier === 'malicious')?.id ?? hosts.data?.items[0]?.id ?? null, [hosts.data])
  const tl = useApi<HostTimeline>(host ? `/hosts/${host}/timeline?page_size=12` : null)
  const d = useApi<HostDetail>(host ? `/hosts/${host}` : null)
  const [step, setStep] = useState(1)
  const t0 = tl.data?.flows[0]?.avail_ts
  const g = useApi<GraphResp>(t0 ? `/graph?scenario=${scenario}&t_from=${t0 - 1}&t_to=${t0 + step * 120}&max_nodes=30` : null)
  const [sel, setSel] = useState<string | null>(null)
  const f = tl.data?.flows[0]
  return (
    <div className="page">
      <div className="page-head"><div><div className="caps">Method</div><h1>How it works</h1>
        <p>Four steps from recorded network flows to an investigated alert. Every widget below uses real records from scenario {scenario}{host ? <> and host <span className="mono">{host}</span></> : null}.</p></div></div>

      <div className="section"><h2>1 · From traffic records to events</h2>
        <p className="lede">Every network connection becomes a record describing who communicated, when it occurred, and how much data was exchanged. C2-TRACE starts from CTU-13's labelled bidirectional NetFlow records (no packets or payloads), and dates each event at the moment the flow closes — that is when its duration and byte counts become known.</p>
        <div className="grid g2">
          <Panel title="One real record (pseudonymised)">{f ? <table className="t small"><tbody>
            <tr><td>Flow start</td><td className="mono">{fmtTs(f.start_ts)}</td></tr><tr><td>Available (flow end)</td><td className="mono">{fmtTs(f.avail_ts)}</td></tr>
            <tr><td>Source → destination</td><td className="mono">{f.src_host} → {f.dst_host}</td></tr><tr><td>Protocol / ports</td><td className="mono">{f.proto} {f.sport ?? '—'} → {f.dport ?? '—'}</td></tr>
            <tr><td>Duration</td><td className="mono">{fmtDur(f.dur)}</td></tr><tr><td>Packets / bytes</td><td className="mono">{fmtN(f.tot_pkts)} / {fmtBytes(f.tot_bytes)} ({fmtBytes(f.src_bytes)} sent)</td></tr>
            <tr><td>State / direction</td><td className="mono">{f.state} {f.dir}</td></tr></tbody></table> : <Loading h={200} />}</Panel>
          <Panel title="The next records of this host">{tl.data ? <table className="t small"><thead><tr><th>Flow end</th><th>Destination</th><th className="num">Bytes</th></tr></thead><tbody>
            {tl.data.flows.slice(1, 9).map(x => <tr key={x.event_id}><td className="mono">{fmtTs(x.avail_ts).slice(11)}</td><td className="mono">{x.src_host === host ? x.dst_host : `← ${x.src_host}`}</td><td className="num">{fmtN(x.tot_bytes)}</td></tr>)}</tbody></table> : <Loading h={200} />}</Panel>
        </div></div>

      <div className="section"><h2>2 · Build a communication graph</h2>
        <p className="lede">Hosts become nodes and each flow becomes a timestamped edge. Move the slider to add two-minute steps of recorded history and watch the graph around the selected host grow.</p>
        <div className="row" style={{ marginBottom: 8 }}><span className="small muted">History shown:</span><input type="range" min={1} max={30} value={step} onChange={e => setStep(+e.target.value)} style={{ maxWidth: 360 }} aria-label="History length" /><span className="mono small">{step * 2} min</span>
          {g.data && <span className="muted small">{g.data.nodes.length} hosts · {fmtN(g.data.edges.reduce((a, e) => a + e.flows, 0))} flows</span>}</div>
        <Panel bodyClass=""><div style={{ position: 'relative', height: 340 }}>{g.data ? <NetworkGraph nodes={g.data.nodes} edges={g.data.edges} layoutKey={`how-${scenario}-${step}`} showTruth={showTruth} selected={sel} onSelect={setSel} tFrom={g.data.t_from} tTo={g.data.t_to} /> : <Loading h={340} />}</div></Panel>
      </div>

      <div className="section"><h2>3 · Learn how communication changes</h2>
        <p className="lede">A snapshot model looks at separate pictures of the network. The temporal graph network instead keeps a running memory for every host and updates it each time the host communicates.</p>
        <div className="grid g2">
          <Panel title="Snapshot model (baseline)"><svg viewBox="0 0 420 150" className="arch" width="100%" role="img" aria-label="Snapshot pipeline illustration">
            {[0, 1, 2, 3].map(i => <g key={i}><rect className="box" x={10 + i * 102} y={20} width={86} height={60} rx={4} /><text x={53 + i * 102} y={55} textAnchor="middle">window {i + 1}</text></g>)}
            <text x={210} y={110} textAnchor="middle">GraphSAGE on each fixed window → LSTM across windows</text>
            <text x={210} y={135} textAnchor="middle" style={{ fill: 'var(--text-secondary)', fontSize: 11 }}>events inside a window lose their order</text></svg>
            <p className="small muted">Architecture illustration.</p></Panel>
          <Panel title="Temporal graph network (proposed)"><svg viewBox="0 0 420 150" className="arch" width="100%" role="img" aria-label="TGN memory update illustration">
            <defs><marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0 10 5 0 10z" fill="#59635D" /></marker></defs>
            <rect className="box" x={10} y={25} width={100} height={50} rx={4} /><text x={60} y={47} textAnchor="middle">memory s(t⁻)</text><text x={60} y={64} textAnchor="middle" style={{ fontSize: 11 }}>previous state</text>
            <rect className="box" x={10} y={90} width={100} height={44} rx={4} /><text x={60} y={116} textAnchor="middle">new flow + Δt</text>
            <rect className="box acc" x={160} y={50} width={100} height={56} rx={4} /><text x={210} y={74} textAnchor="middle">message +</text><text x={210} y={92} textAnchor="middle">GRU update</text>
            <rect className="box" x={310} y={50} width={100} height={56} rx={4} /><text x={360} y={74} textAnchor="middle">memory s(t)</text><text x={360} y={92} textAnchor="middle" style={{ fontSize: 11 }}>after the event</text>
            <path className="arrow" d="M110 50 L158 70" /><path className="arrow" d="M110 112 L158 90" /><path className="arrow" d="M260 78 L308 78" /></svg>
            <p className="small muted">Architecture illustration. Embeddings then attend over each host's 15 most recent partners, with their memory, flow features and a cosine time encoding of how long ago each contact happened.</p></Panel>
        </div>
        {d.data?.score && <p className="small muted" style={{ marginTop: 8 }}>Attention weights are not presented as explanations of the decision; they are not a faithful causal attribution.</p>}
      </div>

      <div className="section"><h2>4 · Detect and investigate</h2>
        <p className="lede">The classifier turns the host representation into a score (logit). Two thresholds chosen on validation captures split it into Legitimate, Suspicious and Malicious. Classification is followed by investigation: the stored score history and flows are traced back to reconstruct what happened before the alert.</p>
        {d.data?.score ? <div className="grid g2">
          <Panel title={<>Score history · <span className="mono">{host}</span></>} right={<TierTag tier={d.data.score.tier} />}>
            <ScoreChart points={d.data.score.history} lower={d.data.score.thresholds.lower} upper={d.data.score.thresholds.upper} height={190} />
            <p className="small mono">lower {d.data.score.thresholds.lower.toFixed(2)} · upper {d.data.score.thresholds.upper.toFixed(2)} · latest {d.data.score.last_logit.toFixed(2)} ({d.data.score.fold} model)</p></Panel>
          <Panel title="What the investigation adds"><ol className="small" style={{ margin: 0, paddingLeft: 18, lineHeight: 1.8 }}>
            <li>Detection time and threat score from stored checkpoints</li><li>Look-back through the score history to estimate when behaviour became elevated</li>
            <li>Destinations contacted repeatedly, with first contact and interval regularity</li><li>Other hosts contacting the same destinations — flagged vs. merely related</li>
            <li>A chronological incident timeline and an exportable report</li></ol>
            <p className="small muted">Open any scored host in the Traffic Explorer to run it.</p></Panel>
        </div> : <Loading h={200} />}
      </div>
    </div>
  )
}
