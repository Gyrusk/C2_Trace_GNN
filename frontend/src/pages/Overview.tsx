import { ArrowRight } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { fmtDur, fmtN, fmtP, fmt3, MODEL_LABEL, useApi, type GraphResp, type HostDetail, type HostTimeline } from '../api/client'
import { ActivityBars, ScoreChart } from '../charts/Charts'
import { ErrorBox, Loading, Panel, Stat, TierTag, TruthTag, useUi } from '../components/common'
import NetworkGraph from '../graph/NetworkGraph'

interface Results { splits: Record<string, Record<string, { status: string; test?: { host: { tp: number; fp: number; positives: number; negatives: number; pr_auc_ap: number | null }; timing: { delay_malicious_s: { median: number | null; n: number } } } }>> }

export default function Overview() {
  const { scenario, showTruth, setShowTruth } = useUi()
  const sc = useApi<{ id: string; family: string; duration_s: number }[]>('/scenarios')
  const res = useApi<Results>('/results')
  const meta = sc.data?.find(s => s.id === scenario)
  const [frac, setFrac] = useState(1)
  const t0 = useApi<GraphResp>(`/graph?scenario=${scenario}&max_nodes=10`)
  const span = t0.data ? t0.data.scenario_end - t0.data.scenario_start : 0
  const tTo = t0.data ? t0.data.scenario_start + Math.max(0.02, frac) * span : undefined
  const tFrom = tTo != null && t0.data ? Math.max(t0.data.scenario_start, tTo - Math.min(span, 3 * 3600)) : undefined
  const g = useApi<GraphResp>(tTo ? `/graph?scenario=${scenario}&max_nodes=110&t_from=${tFrom}&t_to=${tTo}` : null)
  const [sel, setSel] = useState<string | null>(null)
  const scoredSel = g.data?.nodes.find(n => n.id === sel)
  const tgnA = res.data?.splits?.config_a?.tgn
  const lofo = useApi<Record<string, { detection_rate: { mean: number; folds: number } | null; normal_fpr: { mean: number } | null }>>('/results/lofo')
  const h = tgnA?.status === 'ok' ? tgnA.test!.host : null
  return (
    <div className="page" style={{ paddingBottom: 16 }}>
      <div className="overview">
        <div className="ov-left">
          <div className="caps">Network security research · CTU-13</div>
          <h1>C2-TRACE</h1>
          <p style={{ fontSize: 15 }}>Malware often has to phone home. We study the pattern of the communication, not just its contents.</p>
          <p className="muted small">A temporal graph network watches how hosts talk to each other over time, scores each host, and then reconstructs the history behind every alert.</p>
          <div className="caps" style={{ marginTop: 8 }}>Proposed model · Config A test split</div>
          {res.isLoading ? <Loading h={160} /> : h ? <>
            <Stat value={`${h.tp} of ${h.positives}`} label="infected test hosts reached the Malicious tier" />
            <Stat value={`${h.fp} of ${h.negatives}`} denom={fmtP(h.fp / Math.max(1, h.negatives))} label="normal test workstations falsely flagged" />
            <Stat value={fmt3(h.pr_auc_ap)} label="host-level PR-AUC (average precision)" />
            <Stat value={fmtDur(tgnA!.test!.timing.delay_malicious_s.median)} denom={`n=${tgnA!.test!.timing.delay_malicious_s.n}`} label="median time from first labelled malicious flow to Malicious" />
            {lofo.data?.tgn?.detection_rate && <p className="muted small">Held-out malware families (LOFO, {lofo.data.tgn.detection_rate.folds} folds): mean detection {fmtP(lofo.data.tgn.detection_rate.mean)}, mean normal-host FPR {fmtP(lofo.data.tgn.normal_fpr?.mean)}. <Link to="/results">All results</Link></p>}
          </> : <div className="note warn">Model results are not available yet — run the training pipeline. No placeholder numbers are shown.</div>}
          <Link to="/demo" className="btn primary" style={{ alignSelf: 'flex-start', marginTop: 8 }}>Start live demo <ArrowRight size={15} /></Link>
          <p className="muted small" style={{ marginTop: 'auto' }}>Data: CTU-13 (Garcia et al., Stratosphere Lab, CTU Prague), CC BY. Host addresses are pseudonymised.</p>
        </div>
        <section className="panel graph-box">
          {g.isLoading || t0.isLoading ? <div style={{ padding: 16 }}><Loading h={300} label="Loading graph" /></div> : <ErrorBox error={g.error ?? t0.error} what="Graph unavailable" />}
          {g.data && <NetworkGraph nodes={g.data.nodes} edges={g.data.edges} layoutKey={`${scenario}`} showTruth={showTruth} selected={sel} onSelect={setSel} tFrom={tFrom} tTo={tTo} />}
          <div className="graph-legend">
            <span className="legend-i"><span className="dot" style={{ background: 'var(--accent)' }} />scored workstation</span>
            <span className="legend-i"><span className="dot" style={{ background: 'var(--warning)' }} />Suspicious</span>
            <span className="legend-i"><span className="dot" style={{ background: 'var(--danger)' }} />Malicious</span>
            <span className="legend-i"><span className="dot" />internal</span>
            <span className="legend-i"><span className="dot" style={{ background: '#B7C0B9' }} />external</span>
            <label className="legend-i"><input type="checkbox" checked={showTruth} onChange={e => setShowTruth(e.target.checked)} /> show ground truth (●)</label>
            {g.data?.model && <span className="legend-i muted">tiers: {MODEL_LABEL[g.data.model] ?? g.data.model}, held-out</span>}
          </div>
          {sel && <Inspector id={sel} scored={!!scoredSel?.scored} />}
        </section>
      </div>
      <div className="row" style={{ marginTop: 10 }}>
        <span className="caps">{scenario} · {meta?.family}</span>
        <span className="muted small">{fmtDur(meta?.duration_s)} capture · showing the 3 h of traffic up to</span>
        <input type="range" min={0.05} max={1} step={0.01} value={frac} onChange={e => setFrac(+e.target.value)} style={{ flex: 1, minWidth: 160 }} aria-label="Timeline scrubber" />
        <span className="mono small">{tTo ? new Date(tTo * 1000).toISOString().slice(11, 16) : ''}</span>
        {g.data && <span className="muted small">{g.data.nodes.length} hosts · {fmtN(g.data.edges.reduce((a, e) => a + e.flows, 0))} flows</span>}
      </div>
      {sel && scoredSel?.scored ? <HostStrip id={sel} /> : <p className="muted small" style={{ marginTop: 8 }}>Select a scored workstation (green, amber or red) to see its communication timeline and model score.</p>}
    </div>
  )
}

function Inspector({ id, scored }: { id: string; scored: boolean }) {
  const d = useApi<HostDetail>(`/hosts/${id}`)
  const { showTruth } = useUi()
  return (
    <Panel className="inspector" title={<span className="mono">{id}</span>} right={d.data?.score ? <TierTag tier={d.data.score.tier} /> : <span className="tag outline">{scored ? '' : 'not scored'}</span>}>
      {d.isLoading ? <Loading h={100} /> : d.data && <div className="small grid" style={{ gap: 4 }}>
        <div>{d.data.internal ? 'Internal host' : 'External host'} · {fmtN(d.data.outgoing_flows)} out / {fmtN(d.data.incoming_flows)} in flows</div>
        <div>{fmtN(d.data.distinct_destinations)} distinct destinations{d.data.flows_per_hour ? ` · ${fmtN(d.data.flows_per_hour, 1)} out-flows/h` : ''}</div>
        {d.data.score && <div className="mono">max logit {d.data.score.max_logit.toFixed(2)} (upper {d.data.score.thresholds.upper.toFixed(2)})</div>}
        {showTruth && <div><TruthTag gt={d.data.ground_truth} /></div>}
        {d.data.top_destinations.slice(0, 3).map(t => <div key={t.id} className="mono muted">→ {t.id} × {t.contacts}</div>)}
        <Link to={`/explorer?host=${id}`} className="small">Open in Traffic Explorer</Link>
      </div>}
    </Panel>
  )
}

function HostStrip({ id }: { id: string }) {
  const tl = useApi<HostTimeline>(`/hosts/${id}/timeline?page_size=1`)
  const pts = useMemo(() => tl.data?.scores ?? [], [tl.data])
  return (
    <div className="grid g2 strip" style={{ height: 'auto' }}>
      <Panel title={<>Model score · <span className="mono">{id}</span></>} bodyClass="panel-body" >{tl.data ? <ScoreChart points={pts} lower={tl.data.thresholds?.lower} upper={tl.data.thresholds?.upper} height={120} /> : <Loading h={120} />}</Panel>
      <Panel title="Flows per 10 minutes (green = outgoing)">{tl.data ? <ActivityBars data={tl.data.activity} height={120} /> : <Loading h={120} />}</Panel>
    </div>
  )
}
